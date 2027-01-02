import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildEntry } from './claude-entry-build.mjs';

const source = fs.readFileSync(new URL('./backup-claude-to-drive.ps1', import.meta.url), 'utf8');

function parseExcludeDirs(text) {
  const match = text.replace(/^\s*#.*$/gm, '').match(/\$excludeDirs = @\(([\s\S]*?)\)/);
  assert.ok(match, '$excludeDirs の配列定義が見つからない');
  return [...match[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

test('$excludeDirs は再生成可能なキャッシュとブラウザプロファイルの揮発ディレクトリを除外する', () => {
  const dirs = parseExcludeDirs(source);
  for (const name of [
    'cache', 'shell-snapshots', 'statsig', '__pycache__', 'ide', 'node_modules', '.git',
    'backups', 'Network', 'Sessions', 'Sessions_Encrypted', 'GPUPersistentCache', 'GPUCache', 'Code Cache',
    'DawnGraphiteCache', 'DawnWebGPUCache', 'ShaderCache', 'GrShaderCache',
  ]) {
    assert.ok(dirs.includes(name), `${name} が $excludeDirs に無い`);
  }
  assert.equal(new Set(dirs).size, dirs.length, '$excludeDirs に重複がある');
});

test('$excludeDirs は短命な runner-lock ディレクトリを除外する', () => {
  const dirs = parseExcludeDirs(source);
  assert.ok(dirs.includes('*.runner-lock'), '*.runner-lock が $excludeDirs に無い');
});

test('DryRun の plan ログの excludedDirs= は $excludeDirs の実際の一覧と一致する', () => {
  const dirs = parseExcludeDirs(source);
  const plan = source.match(/plan robocopy=[^\r\n]*/);
  assert.ok(plan, 'plan robocopy のログ行が見つからない');
  const logged = plan[0].match(/excludedDirs=(.*?) (?=[A-Za-z]+=)/);
  assert.ok(logged, 'plan ログに excludedDirs= が無い');
  assert.deepEqual(logged[1].split(','), dirs);
});

test('robocopy は ERROR 2/3 の少数消失だけを許容し、両ミラーで警告して継続する', () => {
  const functionMatch = source.match(/function Test-RobocopyOnlyVanished[\s\S]*?\n\}/);
  assert.ok(functionMatch, 'Test-RobocopyOnlyVanished 関数が見つからない');
  const body = functionMatch[0];
  assert.match(body, /Code -notin @\(2, 3\)/, 'ERROR 2/3 だけを許容していない');
  assert.match(body, /errors\.Count -le 50/, '許容件数の上限 50 が無い');
  assert.match(body, /errors\.Count -gt 0/, 'ERROR 行が無い場合を許容している');

  const calls = source.match(/Test-RobocopyOnlyVanished -ExitCode/g) ?? [];
  assert.equal(calls.length, 2, '~/.claude と ~/.codex の両方で判定関数を使っていない');
  assert.match(source, /Invoke-GuardedMirror \$roboArgs\s+\$roboOutput = \$mirror.Lines/);
  assert.match(source, /Invoke-GuardedMirror \$codexRoboArgs\s+\$codexRoboOutput = \$mirror.Lines/);
  assert.match(source, /WARN robocopy-vanished target=~\/\.claude/);
  assert.match(source, /WARN robocopy-vanished target=~\/\.codex/);
});

test('robocopy の日時付き ERROR 行からコードを取得し、ERROR 2/3 以外は許容しない', () => {
  const functionMatch = source.match(/function Test-RobocopyOnlyVanished[\s\S]*?\n\}/);
  assert.ok(functionMatch, 'Test-RobocopyOnlyVanished 関数が見つからない');
  const patternMatch = functionMatch[0].match(/-match '([^']+)'/);
  assert.ok(patternMatch, 'ERROR 行の正規表現が見つからない');
  const errorPattern = new RegExp(patternMatch[1]);
  const lines = [
    '2026/12/03 15:41:20 ERROR 2 (0x00000002) Copying File C:\\Users\\user\\.claude\\routing-overrides.json.31348.0949bbd9f219.tmp',
    '2026/12/03 14:25:26 ERROR 2 (0x00000002) Accessing Destination Directory C:\\Users\\user\\.claude\\logs\\process-hygiene.log.runner-lock\\',
  ];

  assert.deepEqual(lines.map((line) => Number(errorPattern.exec(line)?.[1])), [2, 2]);

  const error5 = '2026/12/03 15:41:20 ERROR 5 (0x00000005) Copying File X';
  const codes = [...lines, error5].map((line) => Number(errorPattern.exec(line)?.[1]));
  assert.deepEqual(codes, [2, 2, 5]);
  assert.equal(codes.every((code) => [2, 3].includes(code)), false,
    'ERROR 5 を消失エラーとして許容している');
});

test('PowerShell 本体の見積り・下限・監視を境界値で検証する', (t) => {
  // AST から対象関数のみ読み込む。バックアップ本体は実行しない。
  const command = [
    "$ErrorActionPreference = 'Stop'",
    '$ast = [Management.Automation.Language.Parser]::ParseFile($env:BACKUP_TEST_SCRIPT, [ref]$null, [ref]$errors)',
    'if ($errors) { throw ($errors -join " ") }',
    '$ast.EndBlock.Statements | Where-Object Name -in Get-SpaceEstimate,Test-BackupSpace,Assert-WorkingSpace,Invoke-GuardedProcess,Get-LatestBackupZip | ForEach-Object { . ([scriptblock]::Create($_.Extent.Text)) }',
    '$zip = 13643284321L',
    '$estimate = Get-SpaceEstimate $zip 0',
    'if ($estimate.RequiredBytes -ne (3 * $zip + 10GB)) { throw "zip estimate" }',
    'if ((Get-SpaceEstimate $zip 27GB).RequiredBytes -ne (27GB + $zip + 10GB)) { throw "measured staging" }',
    'if ($null -ne (Get-SpaceEstimate 0 27GB)) { throw "missing zip" }',
    'if (Test-BackupSpace (55GB - 1) 40GB 15GB) { throw "below minimum" }',
    'if (!(Test-BackupSpace 55GB 40GB 15GB)) { throw "at minimum" }',
    'if (Test-BackupSpace 55GB 40GB 16GB) { throw "custom minimum" }',
    'if (Test-BackupSpace (50GB - 1) 40GB 5GB) { throw "margin" }',
    '$workingDrives = @([pscustomobject]@{ Name="C"; AvailableFreeSpace=5GB })',
    'Assert-WorkingSpace',
    '$workingDrives[0].AvailableFreeSpace--',
    'try { Assert-WorkingSpace; throw "did not abort" } catch { if ($_ -notmatch "space-abort") { throw } }',
    // 無出力の子を起動し、2 回目の空き照会で 5GB を割る。実ディスクには書き込まない。
    '$script:checks = 0',
    '$workingDrives = @([pscustomobject]@{ Name="C" })',
    '$workingDrives[0] | Add-Member ScriptProperty AvailableFreeSpace { $script:checks++; if ($script:checks -eq 1) { 6GB } else { 4GB } }',
    '$info = [Diagnostics.ProcessStartInfo]::new($env:BACKUP_TEST_NODE, "-e setTimeout(process.exit,20000)")',
    '$timer = [Diagnostics.Stopwatch]::StartNew()',
    'try { Invoke-GuardedProcess $info; throw "not stopped" } catch { if ($_ -notmatch "space-abort") { throw } }',
    'if ($script:checks -lt 2 -or $timer.Elapsed.TotalSeconds -ge 15) { throw "poll timeout" }',
    'function Test-Path { return $true }',
    'function Get-ChildItem($LiteralPath) { if ($LiteralPath -eq "drive") { @{Length=11;LastWriteTimeUtc=1}; @{Length=22;LastWriteTimeUtc=2} } elseif ($LiteralPath -eq "local") { @{Length=33;LastWriteTimeUtc=0} } }',
    'if ((Get-LatestBackupZip "empty" "./stage" "PC" "drive").Length -ne 22) { throw "Drive fallback" }',
    'if ((Get-LatestBackupZip "local" "./stage" "PC" "drive").Length -ne 33) { throw "local priority" }',
  ].join('\n');
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', '$errors = $null\n' + command], {
    encoding: 'utf8', timeout: 90000, windowsHide: true,
    env: { ...process.env, BACKUP_TEST_NODE: process.execPath, BACKUP_TEST_SCRIPT: fileURLToPath(new URL('./backup-claude-to-drive.ps1', import.meta.url)) },
  });
  if (result.error?.code === 'ENOENT') return t.skip('pwsh unavailable');
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('見積り不能・不足時は staging 作成前に skip、圧縮後は転送前に今回分だけ片付ける', () => {
  const start = source.indexOf('$ownedDir = New-Item');
  for (const reason of ['no-usable-zip', 'insufficient-space']) {
    const skip = source.indexOf('SKIP reason=' + reason);
    assert.ok(skip >= 0 && skip < start && source.slice(skip, start).includes('exit 2'));
  }
  assert.match(source, /\$MinFreeGB = 15/);
  assert.match(source, /mirror-complete[\s\S]*Test-BackupSpace \$zipDrive.AvailableFreeSpace[\s\S]*CreateFromDirectory/);
  assert.match(source, /Invoke-GuardedProcess \$info[\s\S]*?zip-created[\s\S]*?finally \{[\s\S]*?Remove-Item -LiteralPath \$ownedDir.FullName[\s\S]*?# Local fallback:/);
  assert.doesNotMatch(source, /Remove-Item -LiteralPath \$(stagingRoot|oldStagingDir)\b/);
});

test('ERROR 112 は消失ファイル判定より先に空き容量不足として throw する', () => {
  const claudeDiskFull = source.indexOf('Test-RobocopyDiskFull -Output $roboOutput');
  const claudeVanished = source.indexOf('Test-RobocopyOnlyVanished -ExitCode $robocopyCode');
  const codexDiskFull = source.indexOf('Test-RobocopyDiskFull -Output $codexRoboOutput');
  const codexVanished = source.indexOf('Test-RobocopyOnlyVanished -ExitCode $codexRobocopyCode');
  assert.ok(claudeDiskFull >= 0 && claudeDiskFull < claudeVanished);
  assert.ok(codexDiskFull >= 0 && codexDiskFull < codexVanished);
  assert.match(source, /空き容量不足で robocopy が失敗しました \(ERROR 112\)/);
});

test('robocopy エラー行と次行を最大5件ログへ残し、先頭要約を throw に含める', () => {
  assert.match(source, /function Get-RobocopyErrors/);
  assert.match(source, /errors\.Count -lt 5/);
  assert.match(source, /\$lines\[\$i \+ 1\]\.Trim\(\)/);
  assert.match(source, /if \(\$summary\.Length -gt 200\)/);
  assert.match(source, /robocopy-errors target=~\/\.claude exit=\{0\} first=\{1\}/);
  assert.match(source, /robocopy-errors target=~\/\.codex exit=\{0\} first=\{1\}/);
  assert.match(source, /\$robocopyErrors\[0\]\.Summary/);
  assert.match(source, /\$codexRoboErrors\[0\]\.Summary/);
  assert.match(source, /\(ERROR 112\)\$robocopyErrorHint/);
  assert.match(source, /\(ERROR 112\)\$codexRoboErrorHint/);
});

test('ステージング先ディスクの直近24時間の disk Event ID 7 を数える', () => {
  assert.match(source, /function Get-StagingDiskBadBlockCount/);
  assert.match(source, /Get-Partition -DriveLetter \$driveLetter -ErrorAction Stop/);
  assert.match(source, /ProviderName = 'disk'; Id = 7; StartTime = \$since/);
  assert.match(source, /AddHours\(-24\)/);
  assert.match(source, /Harddisk\{0\}\\\\/);
  assert.match(source, /catch \{\s*return \$null\s*\}/);
});

test('不良ブロックがあれば失敗理由の先頭へ交換またはステージング変更の案内を付ける', () => {
  assert.match(source, /\$badBlockCount = Get-StagingDiskBadBlockCount/);
  assert.match(source, /\$badBlockCount -ge 1/);
  assert.match(source, /ステージング先ディスク\(\{0\}:\)に不良ブロック 24h \{1\}件/);
  assert.match(source, /ディスク交換かステージング先の変更（環境変数 CLAUDE_BACKUP_STAGING）が必要 \/ \{2\}/);
});

// ---- rclone 経路の修正 検証テスト（backup-claude-to-drive.ps1） ----

/**
 * Parse-RcloneLine のアルゴリズムを JS で再現。
 * rclone ls の1行（例: "      2352990628 claude-019-2026-11-20.zip"）を
 * パースして { name, size } を返す。空行は null。
 */
function parseRcloneLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/\s+/, 2);
  if (parts.length < 2) return null;
  return { name: parts[1].trim(), size: Number(parts[0]) };
}

/**
 * Test-RcloneBackup のサイズ照合アルゴリズムを JS で再現。
 * rclone ls 出力（複数行）と期待サイズから検証結果を返す。
 */
function simulateRcloneVerify(lines, zipName, expectedSize) {
  for (const line of lines) {
    const parsed = parseRcloneLine(line);
    if (!parsed) continue;
    if (parsed.name !== zipName) continue;
    if (expectedSize > 0 && parsed.size !== expectedSize) return false;
    return true;
  }
  return false;
}

test('Send-ToRclone の rclone コマンドは copyto を使い $ZipName を宛先に含む', () => {
  const funcStart = source.indexOf('function Send-ToRclone {');
  assert.ok(funcStart >= 0, 'Send-ToRclone 関数定義が見つからない');
  // 次の "function " までが関数本体。なければ末尾まで。
  const funcEnd = source.indexOf('\nfunction ', funcStart + 1);
  const body = source.slice(funcStart, funcEnd >= 0 ? funcEnd : undefined);

  assert.ok(body.includes('copyto'), 'rclone コマンドが copy ではなく copyto を使っている');
  assert.ok(body.includes('$ZipName'), 'copyto の宛先に $ZipName が含まれている');
  assert.match(body, /& \$nodeExe \$copyHelper --timeout-ms \$RcloneCopyTimeoutMs \$rcloneExe \$ZipPath/);
  assert.match(body, /lib\\rclone-copy\.mjs/);
});

test('rclone copy timeout は既定6時間で呼び出し側から上書きできる', () => {
  assert.match(source, /\[long\]\$RcloneCopyTimeoutMs = 21600000/);
  assert.match(source, /\[ValidateRange\(1, \[long\]::MaxValue\)\]/);
});

test('Parse-RcloneLine: 先頭空白のサイズ右寄せ行を正しくパースする', () => {
  const parsed = parseRcloneLine('      2352990628 claude-019-2026-11-20.zip');
  assert.ok(parsed, 'パース結果が null でない');
  assert.equal(parsed.name, 'claude-019-2026-11-20.zip');
  assert.equal(parsed.size, 2352990628);
});

test('Parse-RcloneLine: 小さいサイズの行もパースできる', () => {
  const parsed = parseRcloneLine('          1234 claude-test-small.zip');
  assert.ok(parsed);
  assert.equal(parsed.name, 'claude-test-small.zip');
  assert.equal(parsed.size, 1234);
});

test('Parse-RcloneLine: サイズ0の行をパースできる', () => {
  const parsed = parseRcloneLine('             0 claude-empty-test.zip');
  assert.ok(parsed);
  assert.equal(parsed.name, 'claude-empty-test.zip');
  assert.equal(parsed.size, 0);
});

test('Parse-RcloneLine: 空行と空白のみの行は null を返す', () => {
  assert.equal(parseRcloneLine(''), null);
  assert.equal(parseRcloneLine('   '), null);
  assert.equal(parseRcloneLine('\t '), null);
});

test('Test-RcloneBackup: 名前一致・サイズ不一致で false を返す（size-mismatch）', () => {
  const lines = [
    '      2352990628 claude-019-2026-11-20.zip',
    '           42422 some-other-backup.zip',
  ];
  assert.equal(simulateRcloneVerify(lines, 'claude-019-2026-11-20.zip', 999), false,
    'サイズ不一致でも false になる');
  assert.equal(simulateRcloneVerify(lines, 'claude-019-2026-11-20.zip', 2352990628), true,
    'サイズ一致で true');
});

test('Test-RcloneBackup: ExpectedSize=0 のときは名前の有無だけで判定する（後方互換）', () => {
  const lines = [
    '      2352990628 claude-019-2026-11-20.zip',
  ];
  assert.equal(simulateRcloneVerify(lines, 'claude-019-2026-11-20.zip', 0), true,
    'ExpectedSize=0 ならサイズ不問で true');
  assert.equal(simulateRcloneVerify(lines, 'nonexistent.zip', 0), false,
    '名前が無ければ false');
});

test('Test-RcloneBackup: 先頭空白ありの rclone ls 出力行から name と size を取り出す Parse-RcloneLine が .ps1 に定義されている', () => {
  // ソースコードに Parse-RcloneLine 関数が定義されていることを確認
  assert.ok(source.includes('function Parse-RcloneLine'), '.ps1 に Parse-RcloneLine 関数が定義されている');
  assert.ok(source.includes('$trimmed = $Line.Trim()'), 'Parse-RcloneLine が Trim() を使っている');
  assert.ok(source.includes("-split '\\s+', 2"), 'Parse-RcloneLine が空白分割している');
  // Test-RcloneBackup が Parse-RcloneLine を呼んでいる
  assert.ok(source.includes('Parse-RcloneLine('), 'Test-RcloneBackup が Parse-RcloneLine を呼んでいる');
});

// ---- local-fallback 検証テスト ---- //

test('local-fallback: $localFallback 変数が定義されている', () => {
  assert.ok(source.includes('$localFallback'), '$localFallback が見つからない');
});

test('local-fallback: 環境変数を優先し、未指定なら USERPROFILE 配下の claude-backups を使う', () => {
  assert.ok(source.includes("$localBackupDir = if ($env:CLAUDE_BACKUP_LOCAL_DIR) { $env:CLAUDE_BACKUP_LOCAL_DIR } else { Join-Path $env:USERPROFILE 'claude-backups' }"));
});

test('local-fallback: 作業用ディレクトリの選択にも同じ保存先を渡す', () => {
  assert.ok(source.includes('$script:stagingDir = Resolve-StagingDir -LocalBackupDir ($localBackupDir.Trim())'));
  assert.ok(source.includes('param([string]$localBackupDir)'));
});

test('local-fallback: local-fallback=ok のログ行がある', () => {
  assert.ok(source.includes('local-fallback=ok'), 'local-fallback=ok のログ行が見つからない');
});

test('local-fallback: staging and zip stay under the writable configured backup directory', () => {
  assert.match(source, /\$candidate = Join-Path \$localBackupDir '\.claude-backup-staging'/);
  assert.match(source, /\$localZip = if \(\$localFallback\)[\s\S]*?Join-Path \$localBackupDir \('claude-\{0\}-\{1\}\.zip'/);
});

test('local-fallback: does not duplicate the multi-GB zip before verification', () => {
  const block = source.match(/# Local fallback: Drive\/rclone[^\n]*\n([\s\S]*?)\n  \} elseif \(\$useRclone\)/)?.[1] ?? '';
  assert.ok(block, 'local-fallback block not found');
  assert.doesNotMatch(block, /Copy-Item -LiteralPath \$localZip -Destination \$localZipDest/);
});

test('local-fallback: success cleanup does not delete the final zip', () => {
  assert.match(source, /if \(-not \$localFallback\) \{ Remove-Item -LiteralPath \$localZip -Force \}/);
  assert.doesNotMatch(source, /^  Remove-Item -LiteralPath \$localZip -Force$/m);
});

test('success: staging is cleared after backup completion and before the complete event', () => {
  const clear = source.indexOf("Clear-StagingContents -Path $script:stagingDir -Context 'post-run'");
  const complete = source.indexOf("Write-Event ('complete bytes=");
  assert.ok(clear >= 0, 'post-run staging cleanup が見つからない');
  assert.ok(complete >= 0, 'complete イベントが見つからない');
  assert.ok(clear < complete, 'post-run staging cleanup は complete イベントより前でなければならない');
});

test('failure: catch clears staging only outside DryRun', () => {
  const catchStart = source.lastIndexOf('} catch {\r\n  $reason');
  assert.ok(catchStart >= 0, 'top-level catch block が見つからない');
  const catchBlock = source.slice(catchStart);
  assert.match(catchBlock, /if \(-not \$DryRun -and \$script:stagingDir\) \{[\s\S]*?Clear-StagingContents -Path \$script:stagingDir -Context 'post-run-failed'/);
  assert.match(catchBlock, /WARN clear-staging-post-run=failed reason=/);
});

test('local-fallback: ローテーション（Remove-Item）を新規追加していない（Drive/rclone パスのみ）', () => {
  // retention 削除は既存の Drive パスと rclone パスのみ — local fallback ブロックに Remove-Item が無いことを確認する
  const localFallbackBlock = source.match(/# Local fallback: Drive\/rclone[^\n]*\n([\s\S]*?)\} elseif \(\$useRclone\)/);
  assert.ok(localFallbackBlock, 'local-fallback ブロックが見つからない');
  const block = localFallbackBlock[1];
  // ディレクトリ作成 (New-Item) と zip コピー (Copy-Item) は許容するが Remove-Item は禁止
  assert.ok(!block.includes('Remove-Item'), 'local-fallback 内に Remove-Item が見つかる（ローテーション禁止）');
});

test('local-fallback: 不存ドライブなら従来どおり失敗（Stop-DriveNotAvailable にフォールスルー）する', () => {
  const match = source.match(/localFallback = \$false[\s\S]*?Stop-DriveNotAvailable/);
  assert.ok(match, 'ドライブ不在時の Stop-DriveNotAvailable へのフォールスルーが見つからない');
});

const restorePath = fileURLToPath(new URL('./restore-claude-from-drive.ps1', import.meta.url));
const restoreScript = fs.readFileSync(restorePath, 'utf8');
const example = buildEntry('例文', fs.readFileSync(new URL('../rules/constitution.md', import.meta.url), 'utf8'));

test('rules-ref の世代と初回控えを収録し、復元先の退避前に現行世代の全ファイルを確認する', () => {
  for (const script of [source, restoreScript]) assert.ok(script.startsWith('\uFEFF'));
  assert.ok(!parseExcludeDirs(source).includes('rules-ref'));
  assert.match(source, /Invoke-GuardedMirror \$roboArgs[\s\S]+Copy-EntryBackups \$claudeDir \$stagingClaudeDir[\s\S]+CreateFromDirectory/);
  assert.match(restoreScript, /Assert-EntryReferences \$sourceClaude\s+Backup-And-Move \$sourceClaude/);
  const check = restoreScript.match(/function Assert-EntryReferences[\s\S]*?\n\}/)[0];
  assert.match(check, /'line-map\.json'/);
  assert.match(check, /'organization\.md'/);
  assert.match(check, /foreach \(\$name in \$map\.files\)/);
  assert.doesNotMatch(restoreScript, /(?<!\r)\n/);
  assert.match(check, /必須ファイルの検証に失敗/);
});

test('PowerShell の控え保存と復元前検証は通常・入口を通し、旧世代だけ・一部欠落を拒否する', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'entry-backup-'));
  const put = (name, text) => {
    const file = path.join(home, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  put('plain/CLAUDE.md', '例文');
  put('valid/rules-ref/backups/' + example.backup + '.md', '例文');
  put('valid/rules-ref/backups/other.md', '除外');
  const rejected = ['stale', 'partial', 'missingScene', 'missingEmpty', 'badName', 'badRow', 'edited', 'badHash', 'oldMarker'];
  for (const kind of ['valid', 'oldScenes', 'empty', ...rejected]) {
    let entry = example.entry;
    if (kind === 'edited') entry += '手編集';
    if (kind === 'badHash') entry = entry.replace(/[a-f0-9]{64} -->/, '0'.repeat(64) + ' -->');
    if (kind === 'oldMarker') entry = entry.replace(/ [a-f0-9]{64} -->/, ' -->');
    put(kind + '/CLAUDE.md', entry);
    const dir = kind + '/rules-ref/' + (kind === 'stale' ? '0'.repeat(64) : example.generation) + '/';
    const refs = { ...example.refs };
    const rows = structuredClone(example.map);
    if (kind === 'oldScenes') {
      refs['legacy.md'] = refs['other.md'];
      delete refs['other.md'];
      delete refs['messages.md'];
      rows[0].file = 'legacy.md';
    }
    if (kind === 'empty') {
      refs['other.md'] = '';
      rows.length = 0;
    }
    const files = Object.keys(refs);
    if (kind === 'badName') files.push('../escape.md');
    if (kind === 'badRow') rows[0].file = '..\\escape.md';
    put(dir + 'line-map.json', JSON.stringify({ files, rows }));
    for (const [file, body] of Object.entries(refs)) {
      if (kind === 'partial' && file === 'organization.md') continue;
      if (kind === 'missingScene' && file === 'other.md') continue;
      if (kind === 'missingEmpty' && file === 'messages.md') continue;
      put(dir + file, body);
    }
  }
  // 実際のバックアップ、送信、プロファイル置換は実行しない。
  const command = `
    $ErrorActionPreference = 'Stop'
    foreach ($scriptPath in @($env:BACKUP_SCRIPT, $env:RESTORE_SCRIPT)) {
      $errors = $null
      $ast = [Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$null, [ref]$errors)
      if ($errors) { throw ($errors -join ' ') }
      $ast.EndBlock.Statements | Where-Object Name -in Copy-EntryBackups,Assert-EntryReferences |
        ForEach-Object { . ([scriptblock]::Create($_.Extent.Text)) }
    }
    Copy-EntryBackups plain stage
    Copy-EntryBackups valid stage
    $copies = @(Get-ChildItem stage/rules-ref/backups -File)
    if ($copies.Count -ne 1 -or $copies[0].Name -ne $env:EXPECTED_FILE) { throw 'backup' }
    Assert-EntryReferences plain
    Assert-EntryReferences valid
    Assert-EntryReferences oldScenes
    Assert-EntryReferences empty
    foreach ($kind in @(${rejected.map(name => `'${name}'`).join(', ')})) {
      try { Assert-EntryReferences $kind; throw "accepted $kind" }
      catch { if ($_ -notmatch '必須ファイルの検証に失敗') { throw } }
    }
    exit 0`;
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true, encoding: 'utf8', cwd: home, timeout: 30000,
    env: { ...process.env, HOME: home, USERPROFILE: home, EXPECTED_FILE: example.backup + '.md',
      BACKUP_SCRIPT: fileURLToPath(new URL('./backup-claude-to-drive.ps1', import.meta.url)), RESTORE_SCRIPT: restorePath },
  });
  if (result.error?.code === 'ENOENT') return t.skip('pwsh unavailable');
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});
