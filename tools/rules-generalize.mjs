/**
 * rules-generalize.mjs
 * 止めた決まりの行を、一般的な書き方に直す道具。
 * 名前・メール・電話番号などを〈人#1〉〈メール#2〉等の記号に置き換え、
 * 安いAI（llm-ask）に置き換え語だけをJSONで答えさせ、
 * 手元で差し込んで board-to-github.mjs の --overrides が読める形で出力する。
 *
 * 複数行をまとめて1回のAI呼び出しで処理する（--batch-size N、既定10、1〜20）。
 * 1回の指示文の文字数にも上限を置き（既定 24000 字）、超えるなら行を減らす。
 * 1行だけで上限を超える場合はそのまま単独で送る。
 * llm-ask が終了コード75（上限到達）を返すと、残りの行は deferred として
 * report.json に記録し、CLI も終了コード75で終わる。
 *
 * Usage:
 *   node tools/rules-generalize.mjs \
 *     --in <ボード書き出しフォルダ> \
 *     --held <held.jsonのあるフォルダ> \
 *     --out <上書き文面の出力先フォルダ> \
 *     [--limit N] [--only R-012,R-028] [--dry-run] [--provider deepseek] [--force] \
 *     [--batch-size N] [--prompt-max-chars N]
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkPublicText, loadNames } from './public-text-check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

// ── タブごとの公開用列の構成 ──
// idIndex: 行内のIDとして使う列のindex（null = 行番号を使う）
// fields: 公開用のフィールド名（出力JSONのキー）
// colIndices: ボードデータの列index
const TAB_CONFIG = {
  '決まり': { idIndex: 0, fields: ['name', 'body', 'usage'], colIndices: [1, 2, 3] },
  '必読': { idIndex: 0, fields: ['number', 'rule'], colIndices: [0, 1] },
  '憲法': { idIndex: 0, fields: ['number', 'rule'], colIndices: [0, 1] },
  '運用ナレッジ': { idIndex: null, fields: ['area', 'item', 'content'], colIndices: [0, 1, 2] },
  '業務の目次': { idIndex: null, fields: ['business', 'situation', 'wikiPages', 'ruleCol', 'unyoArea'], colIndices: [0, 1, 2, 3, 4] },
};

// 伏せ字の対応: kind → 記号
const MASK_MAP = {
  email: '〈メール〉',
  phone: '〈電話〉',
  private_url: '〈URL〉',
  url_unlisted: '〈URL〉',
  long_number: '〈番号〉',
  opaque_id: '〈番号〉',
  address: '〈住所〉',
  bank_account: '〈口座〉',
  person: '〈人〉',
  company: '〈会社〉',
  honorific: '〈相手〉',
};

function loadJSON(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

// ── 伏せ字置き換え ──
// checkPublicText の hits をもとに、text 内の該当部分を記号に置き換える。
function maskText(text, hits) {
  // index 降順で処理（前の置き換えで後ろの index がずれないように）
  const sorted = [...hits].sort((a, b) => b.index - a.index);
  let result = text;
  for (const hit of sorted) {
    const placeholder = MASK_MAP[hit.kind] || '〈非公開〉';
    const matchEnd = hit.index + hit.match.length;
    if (matchEnd <= result.length && result.slice(hit.index, matchEnd) === hit.match) {
      result = result.slice(0, hit.index) + placeholder + result.slice(matchEnd);
      continue;
    }
    // match が50字で切られて "..." が付いている場合 → 前方一致で探す
    if (hit.match.endsWith('...')) {
      const prefix = hit.match.slice(0, -3);
      const prefixEnd = hit.index + prefix.length;
      if (prefixEnd <= result.length && result.slice(hit.index, prefixEnd) === prefix) {
        let end = prefixEnd;
        while (end < result.length && /[a-zA-Z0-9_-]/.test(result[end])) end++;
        result = result.slice(0, hit.index) + placeholder + result.slice(end);
      }
    }
    // それでも一致しなければこのヒットは飛ばす（次の checkPublicText で再度検出される）
  }
  return result;
}

// ── タブデータから指定行の公開用テキストを抽出 ──
// 戻り値: { id, fields: { name, body, usage, ... } }
function extractRowFields(tabName, rowData, rowIndex) {
  const config = TAB_CONFIG[tabName];
  if (!config || !Array.isArray(rowData)) return null;

  const id = config.idIndex !== null
    ? String(rowData[config.idIndex] || '').trim()
    : `row-${rowIndex}`;
  if (!id && config.idIndex !== null) return null;

  const fields = {};
  for (let i = 0; i < config.fields.length; i++) {
    const colIdx = config.colIndices[i];
    fields[config.fields[i]] = colIdx !== undefined ? String(rowData[colIdx] || '').trim() : '';
  }
  return { id, fields };
}

// ── タブデータの行をIDで検索 ──
function findRowById(tabName, rows, id) {
  const config = TAB_CONFIG[tabName];
  if (!config) return null;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    if (config.idIndex !== null) {
      const rowId = String(row[config.idIndex] || '').trim();
      if (rowId === id) return extractRowFields(tabName, row, i);
    }
  }
  return null;
}

// ── held.json からタブごとのID一覧を得る ──
// 戻り値: Map<tab, Set<id>>
function groupHeldById(heldItems) {
  const map = new Map();
  for (const item of heldItems) {
    if (!map.has(item.tab)) map.set(item.tab, new Set());
    map.get(item.tab).add(item.id);
  }
  return map;
}

// ── タブデータ（先頭2行は注記・ヘッダー行として飛ばす） ──
function loadTabData(inputDir, tabName) {
  const data = loadJSON(path.join(inputDir, `tab-${tabName}.json`));
  if (!data || !Array.isArray(data)) return [];
  // 先頭2行は注記・ヘッダー
  return data.slice(2);
}

// ── タブごとの全行を取得 ──
function loadAllRows(inputDir) {
  const result = {};
  for (const tabName of Object.keys(TAB_CONFIG)) {
    result[tabName] = loadTabData(inputDir, tabName);
  }
  return result;
}

// ── フィールドを1つのテキストに結合 ──
function joinFields(fields) {
  return Object.values(fields).filter(Boolean).join('\n');
}

// ── 1テキストを伏せ、再検査 ──
// 戻り値: { maskedText, stillHasHits: boolean }
function maskAndCheck(text, names) {
  const result = checkPublicText(text, { names });
  if (result.hits.length === 0) {
    return { maskedText: text, stillHasHits: false };
  }
  const masked = maskText(result.text, result.hits);
  // もう一度検査
  const recheck = checkPublicText(masked, { names });
  return { maskedText: masked, stillHasHits: recheck.hits.length > 0 };
}

// ── 子プロセスの env を構築 ──
// ORGIAST_CALLER は必ず設定。ORGIAST_JOB と ORDER_ID が両方無ければ
// ORGIAST_JOB=bg:rules-generalize も設定する（既存の値は上書きしない）。
export function buildLlmEnv(parent = process.env) {
  const env = {
    ...parent,
    ORGIAST_CALLER: 'rules-generalize',
  };
  if (!env.ORGIAST_JOB && !env.ORDER_ID) {
    env.ORGIAST_JOB = 'bg:rules-generalize';
  }
  return env;
}

// ── AI呼び出し（llm-ask の子プロセス） ──
function callLlm(promptText, provider) {
  const tmpDir = os.tmpdir();
  const promptFile = path.join(tmpDir, `rules-generalize-prompt-${Date.now()}.txt`);
  try {
    fs.writeFileSync(promptFile, promptText, 'utf-8');
  } catch (e) {
    return { error: `prompt file write failed: ${e.message}` };
  }

  const args = [
    'tools/llm-ask.mjs',
    '--provider', provider || 'deepseek',
    '--category', 'summarize',
    '--prompt-file', promptFile,
  ];

  const spawned = spawnSync(process.execPath, args, {
    cwd: REPO_ROOT,
    encoding: 'utf-8',
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
    env: buildLlmEnv(),
  });

  // 中身を空にしてからリソースを解放（削除関数は使わない）
  try {
    fs.writeFileSync(promptFile, '', 'utf-8');
  } catch {
    // 空書き込みに失敗しても続行
  }

  if (spawned.error) {
    return { error: `llm-ask spawn error: ${spawned.error.message}` };
  }
  if (spawned.status !== 0) {
    const stderr = (spawned.stderr || '').slice(0, 200);
    if (spawned.status === 75) {
      return { error: `daily cap reached: ${stderr}`, status: 75 };
    }
    return { error: `llm-ask exit ${spawned.status}: ${stderr}` };
  }
  return { stdout: spawned.stdout || '' };
}

// ── 伏せ字を番号付きにする ──
// maskedFields の各フィールド内の 〈人〉〈メール〉… を 〈人#1〉〈メール#2〉… に置き換える。
// 番号は全フィールドを通して通し。
// 戻り値: { numberedFields, placeholderMap }
//   placeholderMap: { 1: { kind, original }, 2: ... }
function numberPlaceholders(maskedFields) {
  const placeholderMap = {};
  let counter = 0;
  const numberedFields = {};
  for (const [fieldName, text] of Object.entries(maskedFields)) {
    if (!text) { numberedFields[fieldName] = ''; continue; }
    numberedFields[fieldName] = text.replace(/〈([^〉]{1,6})〉/g, (match, kind) => {
      counter++;
      placeholderMap[counter] = { kind, original: match };
      return `〈${kind}#${counter}〉`;
    });
  }
  return { numberedFields, placeholderMap };
}

// ── 番号付き伏せ字に置き換え語を差し込む ──
// numberedFields: numberPlaceholders の出力
// replacements: { 1: '担当者', 2: '', ... }
// maxNum: 最大の番号（この番号まで replacement が揃っている必要がある）
// 戻り値: { fields: {...}, error: 'missing_number'|'not_string'|'has_newline'|'too_long'|'has_bracket', num }
//         または { fields: {...} } 成功
function applyReplacements(numberedFields, replacements, maxNum) {
  // すべての番号が揃っているか
  for (let i = 1; i <= maxNum; i++) {
    const val = replacements[i];
    if (val === undefined || val === null) {
      return { error: 'missing_number', num: i };
    }
    if (typeof val !== 'string') {
      return { error: 'not_string', num: i };
    }
    if (val.includes('\n')) {
      return { error: 'has_newline', num: i };
    }
    if (val.length > 20) {
      return { error: 'too_long', num: i };
    }
    if (/[〈《〉》]/.test(val)) {
      return { error: 'has_bracket', num: i };
    }
  }

  // 差し込む
  const result = {};
  for (const [fieldName, text] of Object.entries(numberedFields)) {
    if (!text) { result[fieldName] = ''; continue; }
    result[fieldName] = text.replace(/〈([^〉]{1,6})#(\d+)〉/g, (match, kind, numStr) => {
      const val = replacements[parseInt(numStr, 10)];
      // 人・相手・会社を空で消すと文が欠ける（例「のどちらの…」）ので、空なら「担当者」を入れる
      if (val.trim() === '' && ['人', '相手', '会社'].includes(kind)) return '担当者';
      return val;
    });
  }
  return { fields: result };
}

// ── 内部: 1行の準備（マスク・番号振り。AI呼び出しはしない） ──
// 戻り値: { status: 'ready'|'skipped'|'unmaskable'|'dry_run', ...data }
function prepareRow(tabName, id, rowFields, names, isDryRun) {
  const allText = joinFields(rowFields);
  const result = checkPublicText(allText, { names });

  if (result.hits.length === 0) {
    return { status: 'skipped', id, tab: tabName, reason: 'no hits (not held)' };
  }

  const config = TAB_CONFIG[tabName];
  const maskedFields = {};
  for (const fieldName of config.fields) {
    const original = rowFields[fieldName] || '';
    if (!original) { maskedFields[fieldName] = ''; continue; }
    const m = maskAndCheck(original, names);
    if (m.stillHasHits) {
      return { status: 'unmaskable', id, tab: tabName, kinds: [...new Set(result.hits.map(h => h.kind))] };
    }
    maskedFields[fieldName] = m.maskedText;
  }
  if (checkPublicText(joinFields(maskedFields), { names }).hits.length > 0) {
    return { status: 'unmaskable', id, tab: tabName, kinds: [...new Set(result.hits.map(h => h.kind))] };
  }

  if (isDryRun) {
    return { status: 'dry_run', id, tab: tabName, maskedFields };
  }

  const { numberedFields, placeholderMap } = numberPlaceholders(maskedFields);
  const maxNum = Object.keys(placeholderMap).length;
  return { status: 'ready', id, tab: tabName, numberedFields, maxNum };
}

// ── 内部: 準備済みの行にAIの応答を適用し検証 ──
// prepared: prepareRow の戻り値（status='ready'）
// replacements: { 1: '担当者', 2: '', ... }
// 戻り値: { status: 'done'|'still_held'|'error', ... }
function finishRow(tabName, id, prepared, replacements, names) {
  const { numberedFields, maxNum } = prepared;

  const applied = applyReplacements(numberedFields, replacements, maxNum);
  if (applied.error) {
    return { status: 'still_held', id, tab: tabName, kinds: ['bad_replacement'] };
  }

  if (/[〈《][^〉》]{1,6}[〉》]/.test(joinFields(applied.fields))) {
    return { status: 'still_held', id, tab: tabName, kinds: ['placeholder_left'] };
  }

  const responseText = joinFields(applied.fields);
  const checkResult = checkPublicText(responseText, { names });
  if (checkResult.hits.length > 0) {
    return {
      status: 'still_held',
      id,
      tab: tabName,
      kinds: [...new Set(checkResult.hits.map(h => h.kind))],
    };
  }

  return { status: 'done', id, tab: tabName, fields: applied.fields };
}

// 運用ナレッジなどのIDには原文が入るため、行の識別には連番だけを使う。
function buildBatchPrompt(rows) {
  const rowsText = rows.map(({ tab, numberedFields }, i) => {
    const fields = Object.entries(numberedFields).map(([k, v]) => `- ${k}: ${v}`).join('\n');
    return `--- 行 r${i + 1}（タブ: ${tab}）---\nフィールド:\n${fields}`;
  }).join('\n\n');

  return `あなたは会社の決まり・手順を一般的な書き方に直すアシスタントです。
以下の各行の伏せ字を、文脈に合う短い言い方に置き換える語だけを答えてください。

条件:
- 各行の番号の記号に対する置き換え語だけをJSONで返す。文章そのものは書き直さない
- 〈人〉〈相手〉〈会社〉→「社員」「お客様」「取引先」「外注先」「担当者」「代表」のどれか。分からなければ「担当者」
- 〈メール〉〈電話〉〈番号〉〈URL〉〈住所〉〈口座〉→ 役割の言い方（例: 「案件フォルダ」「会社の共通アドレス」「該当の書類」）か空文字（消す）
- 新しい事実を足さない。R番号（R-123）・ページ名・コマンド・ファイル名・コードは変えない
- 〈 〉《 》の記号を出力に残さない
- 改行なし・20文字以内

各行の内容:
${rowsText}

番号は行ごとに1から始まります。全行のキーを含め、各行の全番号に答えてください。
出力は次の形式のJSONだけにしてください。例: {"r1":{"1":"担当者","2":""},"r2":{"1":"取引先"}}`;
}

function parseBatchResponse(stdout) {
  try {
    const text = String(stdout).trim().replace(/^`{3}(?:json)?\s*/i, '').replace(/\s*`{3}$/, '');
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function processBatch(rows, prompt, provider, aiCall, names) {
  const { stdout = '', error, status } = aiCall(prompt, provider);
  if (status === 75) return { capped: true, responseChars: stdout.length };

  const response = error ? null : parseBatchResponse(stdout);
  const results = rows.map((row, i) => {
    const { tab, id } = row;
    if (!response) return { status: 'error', tab, id, error: error || 'failed to parse AI response' };
    const key = `r${i + 1}`;
    if (!Object.hasOwn(response, key)) {
      return { status: 'error', tab, id, error: 'missing row in AI response' };
    }
    const values = response[key];
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      return { status: 'error', tab, id, error: 'invalid row in AI response' };
    }
    return finishRow(tab, id, row, values, names);
  });
  return { results, responseChars: stdout.length };
}

export function processRow(tabName, id, rowFields, names, provider, isDryRun, aiCall) {
  const row = prepareRow(tabName, id, rowFields, names, isDryRun);
  if (row.status !== 'ready') return row;
  const batch = processBatch([row], buildBatchPrompt([row]), provider, aiCall || callLlm, names);
  return batch.capped ? { status: 'error', tab: tabName, id, error: 'daily cap reached' } : batch.results[0];
}

// ── 主処理 ──
export function generalize(inputDir, heldDir, outDir, options = {}) {
  const {
    limit: rawLimit = Infinity,
    only = null,
    dryRun = false,
    provider = 'deepseek',
    force = false,
    aiCall = null,
    batchSize = 10,
    promptMaxChars = 24000,
  } = options;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 20) {
    throw new RangeError('--batch-size は1〜20の整数で指定してください');
  }
  if (!Number.isSafeInteger(promptMaxChars) || promptMaxChars < 1) {
    throw new RangeError('--prompt-max-chars は正の整数で指定してください');
  }
  // null・NaN・0以下は「上限なし」（CLI で --limit を省くと null が来る）
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : Infinity;

  // 出力ディレクトリ
  fs.mkdirSync(outDir, { recursive: true });
  if (dryRun) fs.mkdirSync(path.join(outDir, 'dry-run'), { recursive: true });

  // 人名を読み込む
  const names = loadNames(REPO_ROOT);

  // held.json を読む
  const heldPath = path.join(heldDir, 'held.json');
  const heldItems = loadJSON(heldPath);
  const report = {
    done: [], still_held: [], unmaskable: [], skipped: [], errors: [], deferred: [],
    promptChars: 0, responseChars: 0, aiCalls: 0, batchSize, provider,
  };
  if (!Array.isArray(heldItems)) {
    writeReport(outDir, report);
    return report;
  }

  // only フィルター
  let onlySet = null;
  if (only) {
    onlySet = new Set(only.split(',').map(s => s.trim()).filter(Boolean));
  }

  // held をタブごとにグループ化
  const heldByTab = groupHeldById(heldItems);

  // ボードデータを読む
  const allRows = loadAllRows(inputDir);

  const { done, still_held: stillHeld, unmaskable, skipped, errors, deferred } = report;
  let processedCount = 0;
  let pending = [];
  let prompt = '';
  let capped = false;

  function record(rowResult) {
    const { tab: tabName, id } = rowResult;
    const outFile = path.join(outDir, `${tabName}-${id}.json`);
    // --force で done 以外になったら前回のファイルを .rejected に退避
    if (force && rowResult.status !== 'done' && fs.existsSync(outFile)) {
      const rejectedFile = outFile + '.rejected';
      fs.renameSync(outFile, rejectedFile);
    }

    switch (rowResult.status) {
      case 'done': {
        // 上書きJSONを書く
        const overrideData = { tab: tabName, id, fields: rowResult.fields, provider, checkedAt: new Date().toISOString() };
        fs.writeFileSync(outFile, JSON.stringify(overrideData, null, 2), 'utf-8');
        done.push({ tab: tabName, id });
        break;
      }
      case 'still_held': {
        stillHeld.push({ tab: tabName, id, kinds: rowResult.kinds });
        break;
      }
      case 'unmaskable': {
        unmaskable.push({ tab: tabName, id, kinds: rowResult.kinds });
        break;
      }
      case 'dry_run': {
        const dryFile = path.join(outDir, 'dry-run', `${tabName}-${id}.txt`);
        const dryContent = Object.entries(rowResult.maskedFields)
          .filter(([, v]) => v)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n');
        fs.writeFileSync(dryFile, dryContent, 'utf-8');
        done.push({ tab: tabName, id, dryRun: true });
        break;
      }
      case 'error': {
        errors.push({ tab: tabName, id, error: rowResult.error });
        break;
      }
      case 'skipped': {
        skipped.push({ tab: tabName, id, reason: rowResult.reason });
        break;
      }
    }
  }

  function flush() {
    if (!pending.length) return;
    report.aiCalls++;
    report.promptChars += prompt.length;
    const batch = processBatch(pending, prompt, provider, aiCall || callLlm, names);
    report.responseChars += batch.responseChars;
    if (batch.capped) {
      capped = true;
      for (const { tab, id } of pending) deferred.push({ tab, id });
    } else {
      batch.results.forEach(record);
    }
    pending = [];
    prompt = '';
  }

  for (const [tabName, idSet] of heldByTab) {
    const rows = allRows[tabName] || [];
    for (const id of idSet) {
      // --only フィルター
      if (onlySet && !onlySet.has(id)) continue;

      // --limit
      if (processedCount >= limit) break;

      // 既存ファイル（再開）
      const outFile = path.join(outDir, `${tabName}-${id}.json`);
      if (!force && fs.existsSync(outFile)) {
        skipped.push({ tab: tabName, id, reason: 'already exists' });
        continue;
      }

      processedCount++;

      // 行を探す
      let rowFields = null;
      const config = TAB_CONFIG[tabName];
      if (config && config.idIndex !== null) {
        const found = findRowById(tabName, rows, id);
        if (found) rowFields = found.fields;
      } else if (tabName === '運用ナレッジ' && !/^row-\d+$/.test(id)) {
        // 運用ナレッジの held の id は board-to-github と同じく「項目、なければ領域」
        const rowIdx = rows.findIndex(r => Array.isArray(r)
          && (String(r[1] || '').trim() || String(r[0] || '').trim()) === id);
        if (rowIdx >= 0) {
          const extracted = extractRowFields(tabName, rows[rowIdx], rowIdx);
          if (extracted) rowFields = extracted.fields;
        }
      } else {
        // idIndex が null（業務の目次など）は行番号で引く
        const rowIdx = parseInt(id.replace('row-', ''), 10);
        if (!isNaN(rowIdx) && rows[rowIdx]) {
          const extracted = extractRowFields(tabName, rows[rowIdx], rowIdx);
          if (extracted) rowFields = extracted.fields;
        }
      }

      if (!rowFields) {
        skipped.push({ tab: tabName, id, reason: 'row not found in board data' });
        continue;
      }

      const row = prepareRow(tabName, id, rowFields, names, dryRun);
      if (row.status !== 'ready') {
        record(row);
        continue;
      }

      // 説明・区切りも含めた実際の指示文で判定。単独で長い行は分割しない。
      let candidate = capped ? '' : buildBatchPrompt([...pending, row]);
      if (pending.length && candidate.length > promptMaxChars) {
        flush();
        candidate = buildBatchPrompt([row]);
      }
      if (capped) {
        deferred.push({ tab: tabName, id });
        continue;
      }
      pending.push(row);
      prompt = candidate;
      if (pending.length === batchSize || prompt.length >= promptMaxChars) flush();
    }
  }
  flush();
  if (capped) report.stopped = { reason: 'cap', deferred: deferred.length };

  writeReport(outDir, report);
  return report;
}

function writeReport(outDir, report) {
  // report から元の文字（match）を除いたものを書く
  const safeReport = {
    done: report.done.map(r => ({ tab: r.tab, id: r.id, ...(r.dryRun ? { dryRun: true } : {}) })),
    still_held: report.still_held.map(r => ({ tab: r.tab, id: r.id, kinds: r.kinds })),
    unmaskable: report.unmaskable.map(r => ({ tab: r.tab, id: r.id, kinds: r.kinds })),
    skipped: report.skipped,
    errors: report.errors,
    promptChars: report.promptChars,
    responseChars: report.responseChars,
    provider: report.provider,
    aiCalls: report.aiCalls,
    batchSize: report.batchSize,
    deferred: report.deferred,
    stopped: report.stopped,
  };
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(safeReport, null, 2), 'utf-8');
}

// ── CLI ──
function main() {
  const args = process.argv.slice(2);
  let inputDir = null;
  let heldDir = null;
  let outDir = null;
  let limit = null;
  let only = null;
  let dryRun = false;
  let provider = 'deepseek';
  let force = false;
  let batchSize, promptMaxChars;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--in' && args[i + 1]) inputDir = args[++i];
    else if (args[i] === '--held' && args[i + 1]) heldDir = args[++i];
    else if (args[i] === '--out' && args[i + 1]) outDir = args[++i];
    else if (args[i] === '--limit' && args[i + 1]) limit = parseInt(args[++i], 10);
    else if (args[i] === '--only' && args[i + 1]) only = args[++i];
    else if (args[i] === '--dry-run') dryRun = true;
    else if (args[i] === '--provider' && args[i + 1]) provider = args[++i];
    else if (args[i] === '--batch-size') batchSize = Number(args[++i]);
    else if (args[i] === '--prompt-max-chars') promptMaxChars = Number(args[++i]);
    else if (args[i] === '--force') force = true;
  }

  if (!inputDir || !heldDir || !outDir) {
    process.stderr.write(
      'Usage: node tools/rules-generalize.mjs --in <inputDir> --held <heldDir> --out <outDir> ' +
      '[--limit N] [--only R-012,R-028] [--dry-run] [--provider deepseek] [--force] [--batch-size N] [--prompt-max-chars N]\n'
    );
    process.exit(1);
  }

  try {
    const report = generalize(inputDir, heldDir, outDir, {
      limit, only, dryRun, provider, force, batchSize, promptMaxChars,
    });
    if (report.stopped) {
      process.stderr.write(`rules-generalize: 1日の上限に達したため ${report.stopped.deferred} 行を保留しました。\n`);
      process.exitCode = 75;
    }
  } catch (e) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exit(1);
  }
}

if (process.argv[1] && (process.argv[1].endsWith('rules-generalize.mjs') || process.argv[1].endsWith('rules-generalize'))) {
  main();
}