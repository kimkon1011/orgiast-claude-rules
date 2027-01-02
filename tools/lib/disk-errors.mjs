// ディスクのハード故障の兆しを System イベントログ(ProviderName='disk')から読む
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// Windows PowerShell 5.1 で動く文法のみ。三項演算子・?? は不可
export const diskErrorScript = String.raw`[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$cap = 300
$ids = @(7, 51, 153)
$rows = @{}
$capById = @{}
foreach ($targetId in $ids) {
  try {
    $events = Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='disk';Id=$targetId;StartTime=(Get-Date).AddHours(-24)} -MaxEvents $cap -ErrorAction Stop
    $list = @($events)
    if ($list.Count -ge $cap) { $capById[[string]$targetId] = $true }
    foreach ($ev in $list) {
      $disk = $null
      if ($ev.Properties.Count -ge 1) {
        $m = [regex]::Match([string]$ev.Properties[0].Value, 'Harddisk(\d+)')
        if ($m.Success) { $disk = [int]$m.Groups[1].Value }
      }
      $key = 'null'
      if ($disk -ne $null) { $key = [string]$disk }
      $key = $key + '|' + [string]$ev.Id
      $last = $ev.TimeCreated.ToUniversalTime().ToString('o')
      if ($rows.ContainsKey($key)) {
        $rows[$key].count += 1
        if ($last -gt $rows[$key].last) { $rows[$key].last = $last }
      } else {
        $rows[$key] = @{ disk = $disk; id = [int]$ev.Id; count = 1; last = $last }
      }
    }
  } catch {
    if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') {
      # 該当なしはこの Id だけ0件として続ける
    } else {
      @{ error = $true; message = $_.Exception.Message } | ConvertTo-Json -Depth 4 -Compress
      exit 0
    }
  }
}
$out = @()
foreach ($r in $rows.Values) {
  $rowCapped = $false
  $idKey = [string]$r.id
  if ($capById.ContainsKey($idKey)) { $rowCapped = $capById[$idKey] }
  $out += @{ disk = $r.disk; id = $r.id; count = $r.count; last = $r.last; capped = $rowCapped }
}
@{ error = $false; rows = @($out) } | ConvertTo-Json -Depth 4 -Compress`;

// ドライブ文字だけを読む（イベント件数とは別に呼ぶ）
export const diskLettersScript = String.raw`[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$rows = @()
foreach ($p in (Get-Partition -ErrorAction SilentlyContinue)) {
  $ch = [char]$p.DriveLetter
  if ($ch -ge 'A' -and $ch -le 'Z') {
    $rows += @{ disk = [int]$p.DiskNumber; letter = [string]$ch }
  }
}
@{ rows = @($rows) } | ConvertTo-Json -Depth 4 -Compress`;

const UNKNOWN = { status: 'unknown', faults: [], detail: 'ディスクエラーの確認失敗' };
const IDS = [7, 51, 153];

// 解析済みオブジェクトを故障の兆しの有無にまとめる。letters は {"0":["D"]} の形
export function summarizeDiskErrors(value, letters = {}) {
  if (!value || typeof value !== 'object' || value.error === true) return UNKNOWN;
  if (!Array.isArray(value.rows)) return UNKNOWN;
  if (letters === null || typeof letters !== 'object' || Array.isArray(letters)) return UNKNOWN;
  const byDisk = new Map();
  for (const row of value.rows) {
    if (!row || typeof row !== 'object') return UNKNOWN;
    if (!IDS.includes(row.id)) return UNKNOWN;
    if (!Number.isInteger(row.count) || row.count < 1) return UNKNOWN;
    const disk = row.disk === null ? null : row.disk;
    if (disk !== null && !Number.isInteger(disk)) return UNKNOWN;
    const rowCapped = row.capped === true;
    const key = disk === null ? 'null' : String(disk);
    if (!byDisk.has(key)) {
      const ls = disk === null ? [] : letters[String(disk)];
      byDisk.set(key, {
        disk,
        letters: Array.isArray(ls) ? ls.filter((l) => typeof l === 'string') : [],
        counts: {},
        cappedIds: {},
        last: null,
      });
    }
    const d = byDisk.get(key);
    d.counts[row.id] = (d.counts[row.id] || 0) + row.count;
    if (rowCapped) d.cappedIds[row.id] = true;
    if (typeof row.last === 'string' && (d.last === null || row.last > d.last)) d.last = row.last;
  }
  const faults = [];
  const parts = [];
  for (const d of byDisk.values()) {
    const n7 = d.counts[7] || 0;
    const n51 = d.counts[51] || 0;
    const n153 = d.counts[153] || 0;
    // Id 7/51 は1件以上、153 は10件以上で故障の兆し
    if (n7 < 1 && n51 < 1 && n153 < 10) continue;
    const capped = d.cappedIds[7] === true || d.cappedIds[51] === true || d.cappedIds[153] === true;
    faults.push({ disk: d.disk, letters: d.letters, counts: { 7: n7, 51: n51, 153: n153 }, last: d.last, capped });
    const name = d.disk === null ? 'ディスク番号不明' : `Harddisk${d.disk}`;
    const drive = d.letters.length > 0 ? `（${d.letters.map((l) => `${l}:`).join('・')}）` : '（ドライブ不明）';
    const evs = IDS.filter((id) => d.counts[id] > 0).map((id) => `Event ${id}=${d.counts[id]}件${d.cappedIds[id] === true ? '以上' : ''}`);
    let lastIso = null;
    if (d.last !== null) {
      try {
        const t = new Date(d.last);
        if (!Number.isNaN(t.getTime())) lastIso = t.toISOString().replace(/\.\d+Z$/, 'Z');
      } catch {
        // last が読めなくても例外にしない
      }
    }
    const head = d.disk === null ? name : `${name}${drive}`;
    parts.push(lastIso ? `${head} ${evs.join(' ')} 最新 ${lastIso}` : `${head} ${evs.join(' ')}`);
  }
  if (faults.length === 0) return { status: 'ok', faults: [], detail: '直近24時間に故障の兆しなし' };
  return { status: 'fault', faults, detail: parts.join('／') };
}

export const isolationGuide =
  '決まり R-1686：交換を待つ前に今すぐ切り離しを始める。①この部品を使う物を洗い出す（ページファイル・キャッシュ（ブラウザ・npm・Google Drive）・検索の索引・Defender のスキャン・同期・自動タスク・TEMP と PATH・AIの作業フォルダ・開いているプロセス・リンク）②元の値を控え、元に戻せる方法で正常な側へ向ける（削除・chkdsk・再起動・オフライン化は金さんの承認後だけ）③応答時間とエラー件数を前後で測って報告する';

const stdoutOf = (out) => (typeof out === 'string' ? out : out.stdout);

// ドライブ文字の一覧を読む。失敗・時間切れ・壊れた JSON は {} として続ける
async function readLetters(call, limit) {
  try {
    const out = await call('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', diskLettersScript], limit);
    const value = JSON.parse(stdoutOf(out));
    if (!value || typeof value !== 'object' || !Array.isArray(value.rows)) return {};
    const letters = {};
    for (const row of value.rows) {
      if (!row || typeof row !== 'object') continue;
      if (!Number.isInteger(row.disk) || typeof row.letter !== 'string') continue;
      const key = String(row.disk);
      if (!letters[key]) letters[key] = [];
      if (!letters[key].includes(row.letter)) letters[key].push(row.letter);
    }
    return letters;
  } catch {
    return {};
  }
}

// call(file, args, limit) で PowerShell を2本同時に実行し、結果をまとめる
export async function readDiskErrors(call, limit = 20000) {
  // 同時に読む。どちらの例外も未処理の拒否にしない
  try {
    const [out, letters] = await Promise.all([
      call('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', diskErrorScript], limit),
      readLetters(call, limit),
    ]);
    return summarizeDiskErrors(JSON.parse(stdoutOf(out)), letters);
  } catch {
    return UNKNOWN;
  }
}

export async function collectDiskErrors({ platform = process.platform } = {}) {
  if (platform !== 'win32') return { status: 'skipped', faults: [], detail: 'skipped' };
  const call = (file, args, limit) =>
    execFileAsync(file, args, { timeout: limit, windowsHide: true, maxBuffer: 4194304 });
  return readDiskErrors(call, 60000);
}
