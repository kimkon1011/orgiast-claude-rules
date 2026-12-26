/**
 * rules-generalize.mjs
 * 止めた決まりの行を、一般的な書き方に直す道具。
 * 名前・メール・電話番号などを〈人#1〉〈メール#2〉等の記号に置き換え、
 * 安いAI（llm-ask）に置き換え語だけをJSONで答えさせ、
 * 手元で差し込んで board-to-github.mjs の --overrides が読める形で出力する。
 *
 * Usage:
 *   node tools/rules-generalize.mjs \
 *     --in <ボード書き出しフォルダ> \
 *     --held <held.jsonのあるフォルダ> \
 *     --out <上書き文面の出力先フォルダ> \
 *     [--limit N] [--only R-012,R-028] [--dry-run] [--provider deepseek] [--force]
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
    return { error: `llm-ask exit ${spawned.status}: ${spawned.stderr?.slice(0, 200)}` };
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

// ── AIへの指示文を作る（置き換え語だけを答えさせる） ──
function buildLlmPrompt(tabName, id, numberedFields) {
  const fieldDescriptions = TAB_CONFIG[tabName].fields.map((f, i) =>
    `- ${f}: ${numberedFields[f] || ''}`
  ).join('\n');

  return `あなたは会社の決まり・手順を一般的な書き方に直すアシスタントです。
以下の伏せ字を、文脈に合う短い言い方に置き換える語だけを答えてください。

条件:
- 各番号の記号に対する置き換え語だけをJSONで返す。文章そのものは書き直さない
- 〈人〉〈相手〉〈会社〉→「社員」「お客様」「取引先」「外注先」「担当者」「代表」のどれか。分からなければ「担当者」
- 〈メール〉〈電話〉〈番号〉〈URL〉〈住所〉〈口座〉→ 役割の言い方（例: 「案件フォルダ」「会社の共通アドレス」「該当の書類」）か空文字（消す）
- 新しい事実を足さない。R番号（R-123）・ページ名・コマンド・ファイル名・コードは変えない
- 〈 〉《 》の記号を出力に残さない
- 改行なし・20文字以内

入力のタブ: ${tabName}
入力のID: ${id}

フィールド:
${fieldDescriptions}

出力は以下のJSON形式だけを返してください。余計な説明やマークは付けないでください。
{"1":"担当者","2":"","3":"お客様"}`;
}

// ── AIの応答（置き換えマップ）をパース ──
// 戻り値: { 1: '担当者', 2: '', 3: 'お客様' } | null
function parseReplacementResponse(stdout) {
  const jsonMatch = String(stdout || '').match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]);
    if (typeof parsed !== 'object' || parsed === null) return null;
    // 数値キーだけ取り出す（文字列キーも許容）
    const result = {};
    for (const [key, value] of Object.entries(parsed)) {
      const num = parseInt(key, 10);
      if (Number.isFinite(num) && !isNaN(num)) {
        result[num] = String(value ?? '');
      }
    }
    return Object.keys(result).length > 0 ? result : null;
  } catch {
    return null;
  }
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

// ── 1行を処理 ──
// 戻り値: { status: 'done'|'still_held'|'unmaskable'|'skipped'|'error', id, tab, fields?, kinds? }
// aiCall: 外部から注入するAI呼び出し関数（試験用）。fn(promptText, provider) → { stdout?, error? }
function processRow(tabName, id, rowFields, names, provider, isDryRun, aiCall) {
  // 1. 公開用テキストを結合して検査
  const allText = joinFields(rowFields);
  const result = checkPublicText(allText, { names });

  // hits がなければそもそも held ではなかった（飛ばす）
  if (result.hits.length === 0) {
    return { status: 'skipped', id, tab: tabName, reason: 'no hits (not held)' };
  }

  // 2. 欄ごとに伏せる（欄を改行でつないで割り直すと、複数行の本文がほかの欄へずれるため）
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
  // 欄をまたいだ組み合わせでも当たらないことを確かめる
  if (checkPublicText(joinFields(maskedFields), { names }).hits.length > 0) {
    return { status: 'unmaskable', id, tab: tabName, kinds: [...new Set(result.hits.map(h => h.kind))] };
  }

  // 3. dry-run なら伏せた文面だけ返す
  if (isDryRun) {
    return { status: 'dry_run', id, tab: tabName, maskedFields };
  }

  // 4. 伏せ字に番号を振る
  const { numberedFields, placeholderMap } = numberPlaceholders(maskedFields);
  const maxNum = Object.keys(placeholderMap).length;

  // 5. AI に送る（注入された関数があればそれを使う）
  const prompt = buildLlmPrompt(tabName, id, numberedFields);
  const aiFn = aiCall || callLlm;
  const aiResult = aiFn(prompt, provider);

  if (aiResult.error) {
    return { status: 'error', id, tab: tabName, error: aiResult.error };
  }

  // 6. AI の応答をパース（置き換えマップ）
  const replacements = parseReplacementResponse(aiResult.stdout);
  if (!replacements) {
    return { status: 'error', id, tab: tabName, error: 'failed to parse AI response' };
  }

  // 7. 置き換え語を差し込む（検証込み）
  const applied = applyReplacements(numberedFields, replacements, maxNum);
  if (applied.error) {
    return { status: 'still_held', id, tab: tabName, kinds: ['bad_replacement'] };
  }

  // 8. 伏せ字の記号（〈…〉《…》）が残っていれば公開しない
  if (/[〈《][^〉》]{1,6}[〉》]/.test(joinFields(applied.fields))) {
    return { status: 'still_held', id, tab: tabName, kinds: ['placeholder_left'] };
  }

  // 9. 差し込み結果を検査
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

// ── 主処理 ──
export function generalize(inputDir, heldDir, outDir, options = {}) {
  const {
    limit: rawLimit = Infinity,
    only = null,
    dryRun = false,
    provider = 'deepseek',
    force = false,
    aiCall = null,
  } = options;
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
  if (!heldItems || !Array.isArray(heldItems)) {
    const report = { done: [], still_held: [], unmaskable: [], skipped: [], errors: [], promptChars: 0, responseChars: 0 };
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

  const done = [];
  const stillHeld = [];
  const unmaskable = [];
  const skipped = [];
  const errors = [];
  let promptChars = 0;
  let responseChars = 0;
  let processedCount = 0;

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

      // 送った文字数・受けた文字数を数える（費用の見積もり用）
      const countingAi = (promptText, prov) => {
        promptChars += String(promptText || '').length;
        const r = (aiCall || callLlm)(promptText, prov);
        responseChars += String(r?.stdout || '').length;
        return r;
      };
      const rowResult = processRow(tabName, id, rowFields, names, provider, dryRun, countingAi);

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
  }

  const report = {
    done,
    still_held: stillHeld,
    unmaskable,
    skipped,
    errors,
    promptChars,
    responseChars,
    provider,
  };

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

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--in' && args[i + 1]) inputDir = args[++i];
    else if (args[i] === '--held' && args[i + 1]) heldDir = args[++i];
    else if (args[i] === '--out' && args[i + 1]) outDir = args[++i];
    else if (args[i] === '--limit' && args[i + 1]) limit = parseInt(args[++i], 10);
    else if (args[i] === '--only' && args[i + 1]) only = args[++i];
    else if (args[i] === '--dry-run') dryRun = true;
    else if (args[i] === '--provider' && args[i + 1]) provider = args[++i];
    else if (args[i] === '--force') force = true;
  }

  if (!inputDir || !heldDir || !outDir) {
    process.stderr.write(
      'Usage: node tools/rules-generalize.mjs --in <inputDir> --held <heldDir> --out <outDir> ' +
      '[--limit N] [--only R-012,R-028] [--dry-run] [--provider deepseek] [--force]\n'
    );
    process.exit(1);
  }

  try {
    generalize(inputDir, heldDir, outDir, { limit, only, dryRun, provider, force });
  } catch (e) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exit(1);
  }
}

if (process.argv[1] && (process.argv[1].endsWith('rules-generalize.mjs') || process.argv[1].endsWith('rules-generalize'))) {
  main();
}