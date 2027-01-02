/**
 * board-to-github.mjs
 * 作戦ボードのJSONからGitHub公開リポジトリ用のMarkdownファイルを生成する。
 *
 * Usage:
 *   node tools/board-to-github.mjs --in <入力フォルダ> --out <出力先> --held <非公開出力先> [--overrides <上書きフォルダ>]
 *
 * --in:  board JSON のあるフォルダ（tabs.json, tab-*.json）
 * --out: 生成先ディレクトリ（リポジトリ直下）
 * --held: 非公開情報を出力するフォルダ（リポジトリ外）
 * --overrides: （任意）上書きJSONのあるフォルダ。各JSONは {tab, id, fields} の形。
 *   決まりのfields: name, body, usage
 *   必読のfields: number, rule
 *   憲法のfields: number, rule
 *   運用ナレッジのfields: area, item, content
 *   業務の目次のfields: business, situation, wikiPages, ruleCol, unyoArea
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPublicText, loadNames } from './public-text-check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

// portable-knowhow のページ一覧を取得
function getPortableKnowhowPages() {
  const dir = path.join(REPO_ROOT, 'portable-knowhow');
  if (!fs.existsSync(dir)) return new Set();
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.md'));
  return new Set(files.map(f => f.replace(/\.md$/, '')));
}

// テキスト内のR-番号を抽出
function extractRuleRefs(text) {
  const refs = new Set();
  const regex = /R-(\d{3,4})/g;
  let m;
  while ((m = regex.exec(text)) !== null) {
    refs.add(`R-${m[1]}`);
  }
  return refs;
}

// テキスト内のportable-knowhowページ名を抽出
function extractWikiPageNames(text) {
  const pages = new Set();
  const regex = /(\d{2}_[^\s・。、\n]+)/g;
  let m;
  while ((m = regex.exec(text)) !== null) {
    pages.add(m[1]);
  }
  return pages;
}

// JSONを読み込む
function loadJSON(filePath) {
  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    return null;
  }
  const raw = fs.readFileSync(filePath, 'utf-8');
  try {
    return JSON.parse(raw);
  } catch (e) {
    console.error(`JSON parse error in ${filePath}: ${e.message}`);
    return null;
  }
}

// 公開検査（新API）
function publicCheck(text, names) {
  return checkPublicText(text, { names });
}

// overrides を読み込む
function loadOverrides(dir) {
  const result = new Map();
  if (!dir || !fs.existsSync(dir)) return result;
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  for (const f of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
      const key = `${data.tab}::${data.id}`;
      result.set(key, data.fields || {});
    } catch (e) {
      console.error(`Override file ${f}: ${e.message}`);
    }
  }
  return result;
}

// 決まりファイルを1つ生成
export const GENERALIZED_NOTE = '> 公開用に、人・会社の名前と番号・宛先を一般的な言い方に直しています。具体的な名前・宛先が要るときは、作戦ボード「決まり」タブの同じR番号を見てください。';

function generateKimariFile(rNumber, name, body, usageScene, generalized = false) {
  const lines = [
    `# ${rNumber} ${name}`,
    '',
    `**使う場面**: ${usageScene || '全業務共通'}`,
    '',
  ];
  if (generalized) lines.push(GENERALIZED_NOTE, '');
  lines.push(body, '');
  return lines.join('\n');
}

// 閲覧用の写しも、同じ単位で検査し、検査後の文字列だけで組み立てる。
export function checkedKimariFile(rNumber, name, body, usageScene, { names, romajiNames }, generalized = false) {
  const result = checkPublicText(name + '\n' + usageScene + '\n' + body, { names, romajiNames });
  if (result.hits.length) return { hits: result.hits };
  const lines = result.text.split('\n');
  const content = generateKimariFile(rNumber, lines[0] || name, lines.slice(2).join('\n') || body,
    lines[1] || usageScene, generalized);
  return { hits: [], content };
}

// 決まりの列D（本文）からR-番号をパース
function parseRuleRefsFromColumnD(colD) {
  const refs = [];
  const regex = /決まり\s+(R-\d{3,4})/g;
  let m;
  while ((m = regex.exec(colD)) !== null) {
    refs.push(m[1]);
  }
  return refs;
}

// portable-knowhow ページ名をパース（カンマ・「・」区切り）
function parseWikiPages(colC) {
  if (!colC || !colC.trim()) return [];
  return colC.split(/[・,]/).map(s => s.trim()).filter(s => s.length > 0);
}

// 「」で囲まれた正本の節を抽出
function extractOldSourceSections(colD) {
  const sections = [];
  const regex = /「([^」]+)」/g;
  let m;
  while ((m = regex.exec(colD)) !== null) {
    const content = m[1];
    if (/R-\d{3,4}/.test(content)) continue;
    sections.push(content);
  }
  return sections;
}

export function generate(inputDir, outputDir, heldDir, overridesDir) {
  // タブ一覧
  const tabs = loadJSON(path.join(inputDir, 'tabs.json'));
  if (!tabs) throw new Error('tabs.json not found');

  // 各タブのデータ
  const kimariData = loadJSON(path.join(inputDir, 'tab-決まり.json'));
  const gyomuData = loadJSON(path.join(inputDir, 'tab-業務の目次.json'));
  const hitsudokuData = loadJSON(path.join(inputDir, 'tab-必読.json'));
  const kenpoData = loadJSON(path.join(inputDir, 'tab-憲法.json'));
  const unyoData = loadJSON(path.join(inputDir, 'tab-運用ナレッジ.json'));

  if (!kimariData) throw new Error('tab-決まり.json not found');
  if (!gyomuData) throw new Error('tab-業務の目次.json not found');

  // 人名を読み込む
  const names = loadNames(REPO_ROOT);

  // overrides を読み込む
  const overrides = loadOverrides(overridesDir);

  const portableKnowhowPages = getPortableKnowhowPages();
  const kimariDir = path.join(outputDir, 'kimari');
  fs.mkdirSync(kimariDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  // 前回の .generated.json を読む
  const generatedJsonPath = path.join(kimariDir, '.generated.json');
  let prevGeneratedFiles = [];
  if (fs.existsSync(generatedJsonPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(generatedJsonPath, 'utf-8'));
      prevGeneratedFiles = prev.files || [];
    } catch {
      // 壊れていれば無視
    }
  }

  // 既存の R-数字.md ファイルを集める
  const existingRFiles = fs.existsSync(kimariDir)
    ? fs.readdirSync(kimariDir).filter(f => /^R-\d{3,4}\.md$/.test(f))
    : [];

  // 今回生成したファイルを追跡
  const thisRunFiles = [];

  const heldItems = [];
  // heldByKind: 種類ごとの単位数
  const heldByKind = {};

  function addHeld(tab, id, result) {
    const kinds = [...new Set(result.hits.map(h => h.kind))];
    heldItems.push({ tab, id, kinds, count: result.hits.length });
    for (const k of kinds) {
      heldByKind[k] = (heldByKind[k] || 0) + 1;
    }
  }

  // ── 決まりの処理 ──
  // 先頭2行は注記・見出し
  const kimariRows = kimariData.slice(2);
  // 列: 0=R番号, 1=名前, 2=本文, 3=使う場面, 4=背景(出さない), 5=移行元(出さない)
  // fields: name, body, usage

  let kimariTotal = 0;
  let kimariOutput = 0;
  let kimariHeld = 0;

  for (let i = 0; i < kimariRows.length; i++) {
    const row = kimariRows[i];
    if (!Array.isArray(row) || row.length < 3) continue;

    let rNumber = String(row[0] || '').trim();
    let name = String(row[1] || '').trim();
    let body = String(row[2] || '').trim();
    let usageScene = String(row[3] || '').trim();

    if (!rNumber || !name) continue;
    kimariTotal++;

    // overrides を適用（決まり: name, body, usage）
    const overrideKey = `決まり::${rNumber}`;
    if (overrides.has(overrideKey)) {
      const ov = overrides.get(overrideKey);
      if (ov.name !== undefined) name = String(ov.name).trim();
      if (ov.body !== undefined) body = String(ov.body).trim();
      if (ov.usage !== undefined) usageScene = String(ov.usage).trim();
    }

    const result = checkedKimariFile(rNumber, name, body, usageScene, { names }, overrides.has(overrideKey));
    if (result.hits.length > 0) {
      kimariHeld++;
      addHeld('決まり', rNumber, result);
      continue;
    }

    const { content } = result;
    const fileName = `${rNumber}.md`;
    fs.writeFileSync(path.join(kimariDir, fileName), content, 'utf-8');
    thisRunFiles.push(fileName);
    kimariOutput++;
  }

  // ── 必読 ──
  // 列: 0=番号, 1=決まり
  // fields: number, rule
  let hitsudokuOutput = 0;
  let hitsudokuHeld = 0;
  if (hitsudokuData && hitsudokuData.length > 2) {
    const rows = hitsudokuData.slice(2);
    const lines = ['# 必読（全AIが毎回読む）', ''];
    const heldIds = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || row.length < 2) continue;
      let num = String(row[0] || '').trim();
      let rule = String(row[1] || '').trim();
      if (!num && !rule) continue;

      // タブ一覧ブロック
      if (num === 'タブ一覧' || (num === '' && rule.startsWith('タブ一覧'))) {
        lines.push('## タブ一覧');
        lines.push('');
        if (rule && rule !== 'タブ一覧') lines.push(rule);
        continue;
      }
      // 置き場所ブロック
      if (num === '置き場所' || (num === '' && rule.startsWith('置き場所'))) {
        lines.push('## 置き場所');
        lines.push('');
        if (rule && rule !== '置き場所') lines.push(rule);
        continue;
      }
      // 毎回効かせる再発防止
      if (num === '毎回効かせる再発防止' || (num === '' && rule.startsWith('毎回効かせる再発防止'))) {
        lines.push('## 毎回効かせる再発防止');
        lines.push('');
        if (rule && rule !== '毎回効かせる再発防止') lines.push(rule);
        continue;
      }

      // overrides を適用（必読: number, rule）
      const id = num || `row-${i}`;
      const overrideKey = `必読::${id}`;
      if (overrides.has(overrideKey)) {
        const ov = overrides.get(overrideKey);
        if (ov.number !== undefined) num = String(ov.number).trim();
        if (ov.rule !== undefined) rule = String(ov.rule).trim();
      }

      // 通常の行: 単位として検査
      const unitText = num && rule ? `${num}. ${rule}` : rule;
      const result = publicCheck(unitText, names);

      if (result.hits.length > 0) {
        hitsudokuHeld++;
        heldIds.push(num || `row-${i}`);
        addHeld('必読', num || `row-${i}`, result);
        continue;
      }

      hitsudokuOutput++;
      // 置き換え後の文字列を使う
      const replacedLines2 = result.text.split('\n');
      const replacedLine = replacedLines2[0] || unitText;
      if (num && rule) {
        lines.push(`**${num}**. ${replacedLine.replace(/^\*\*\d+\*\*\.\s*/, '')}`);
        lines.push('');
      } else {
        lines.push(replacedLine);
        lines.push('');
      }
    }

    const content = lines.join('\n').trim() + '\n';
    fs.writeFileSync(path.join(outputDir, 'kimari', 'hitsudoku.md'), content, 'utf-8');
    thisRunFiles.push('hitsudoku.md');
  }

  // ── 憲法 ──
  // 列: 0=番号, 1=決まり
  // fields: number, rule
  let kenpoOutput = 0;
  let kenpoHeld = 0;
  if (kenpoData && kenpoData.length > 2) {
    const rows = kenpoData.slice(2);
    const lines = ['# 憲法（全AIが毎回読む1ページ）', ''];
    const heldIds = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || row.length < 2) continue;
      let num = String(row[0] || '').trim();
      let rule = String(row[1] || '').trim();
      if (!num && !rule) continue;

      // overrides を適用（憲法: number, rule）
      const id = num || `row-${i}`;
      const overrideKey = `憲法::${id}`;
      if (overrides.has(overrideKey)) {
        const ov = overrides.get(overrideKey);
        if (ov.number !== undefined) num = String(ov.number).trim();
        if (ov.rule !== undefined) rule = String(ov.rule).trim();
      }

      // 単位として検査
      const unitText = num && rule ? `${num}. ${rule}` : rule;
      const result = publicCheck(unitText, names);

      if (result.hits.length > 0) {
        kenpoHeld++;
        heldIds.push(num || `row-${i}`);
        addHeld('憲法', num || `row-${i}`, result);
        continue;
      }

      kenpoOutput++;
      const replacedLines2 = result.text.split('\n');
      const replacedLine = replacedLines2[0] || unitText;
      if (num && rule) {
        lines.push(`**${num}**. ${replacedLine.replace(/^\*\*\d+\*\*\.\s*/, '')}`);
        lines.push('');
      } else {
        lines.push(replacedLine);
        lines.push('');
      }
    }

    const content = lines.join('\n').trim() + '\n';
    fs.writeFileSync(path.join(outputDir, 'kimari', 'kenpo.md'), content, 'utf-8');
    thisRunFiles.push('kenpo.md');
  }

  // ── 運用ナレッジ ──
  // 列: 0=領域, 1=項目, 2=内容
  // fields: area, item, content
  let unyoOutput = 0;
  let unyoHeld = 0;
  if (unyoData && unyoData.length > 2) {
    const rows = unyoData.slice(2);
    const lines = ['# 運用ナレッジ（会社の事実・既定値）', ''];
    const heldIds = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row) || row.length < 3) continue;
      let area = String(row[0] || '').trim();
      let item = String(row[1] || '').trim();
      let content = String(row[2] || '').trim();
      if (!area && !item) continue;

      // overrides を適用（運用ナレッジ: area, item, content）
      const id = item || area || `row-${i}`;
      const overrideKey = `運用ナレッジ::${id}`;
      if (overrides.has(overrideKey)) {
        const ov = overrides.get(overrideKey);
        if (ov.area !== undefined) area = String(ov.area).trim();
        if (ov.item !== undefined) item = String(ov.item).trim();
        if (ov.content !== undefined) content = String(ov.content).trim();
      }

      // 単位: 領域＋項目＋内容
      const unitText = [area, item, content].filter(Boolean).join('\n');
      const result = publicCheck(unitText, names);

      if (result.hits.length > 0) {
        unyoHeld++;
        heldIds.push(id);
        addHeld('運用ナレッジ', id, result);
        continue;
      }

      unyoOutput++;
      // 置き換え後の文字列を使う
      const replacedLines2 = result.text.split('\n');
      const replacedArea = replacedLines2[0] || area;
      const replacedItem = replacedLines2[1] || item;
      const replacedContent = replacedLines2.slice(2).join('\n') || content;

      if (replacedArea && replacedArea !== area) {
        lines.push(`## ${replacedArea}`);
        lines.push('');
      } else if (area) {
        lines.push(`## ${area}`);
        lines.push('');
      }
      if (replacedItem && replacedItem !== item) {
        lines.push(`### ${replacedItem}`);
        lines.push('');
      } else if (item) {
        lines.push(`### ${item}`);
        lines.push('');
      }
      if (replacedContent) {
        lines.push(replacedContent);
        lines.push('');
      }
    }

    const fullContent = lines.join('\n').trim() + '\n';
    fs.writeFileSync(path.join(outputDir, 'kimari', 'unyo-knowledge.md'), fullContent, 'utf-8');
    thisRunFiles.push('unyo-knowledge.md');
  }

  // ── 業務の目次（INDEX.md） ──
  const gyomuRows = gyomuData.slice(2);
  const indexLines = [
    '# 業務の目次',
    '',
    '**置き場**:',
    '- **入口**: この INDEX.md（業務の目次）',
    '- **決まりの正本**: `kimari/`（R-番号ごとのファイル）',
    '- **手順書の正本**: `portable-knowhow/`（公開・鍵不要）',
    '',
    '**初めて読むAIへ**: これはオージャストの全AI共通の決まりと手順の正本で、公開の GitHub（kimkon1011/orgiast-claude-rules）にあり、ログインも鍵も要りません。表のリンク（例 `kimari/R-059.md`）は、頭に `https://raw.githubusercontent.com/kimkon1011/orgiast-claude-rules/main/` を付けて開いてください（例 https://raw.githubusercontent.com/kimkon1011/orgiast-claude-rules/main/kimari/R-059.md ）。「（未移行）」の決まりは作戦ボード「決まり」タブの同じR番号にあります。',
    '',
    '**どの業務でも、返事・実行の前に**: 届いたスレッドを読み戻し、発言がどのメッセージへの返信かを確かめる。続けて届いた短い発言はつないで読む。別のチャットの似た話で対象を決めない（[R-064](kimari/R-064.md)）。',
    '',
    '**読む順**: 業務の行を探す → 読む決まり → 読む手順 → 運用ナレッジ',
    '',
    '| 業務 | こんなとき | 読む決まり | 読む手順 | 運用ナレッジ |',
    '|---|---|---|---|---|',
  ];

  let gyomuRowCount = 0;
  let gyomuHeld = 0;
  let gyomuOutput = 0;
  let linkCount = 0;
  let missingPageCount = 0;

  for (let i = 0; i < gyomuRows.length; i++) {
    const row = gyomuRows[i];
    if (!Array.isArray(row) || row.length < 4) continue;
    let business = String(row[0] || '').trim();
    let situation = String(row[1] || '').trim();
    let wikiPages = String(row[2] || '').trim();
    let ruleCol = String(row[3] || '').trim();
    let unyoArea = String(row[4] || '').trim();

    if (!business) continue;

    gyomuRowCount++;

    // overrides を適用（業務の目次: business, situation, wikiPages, ruleCol, unyoArea）
    const overrideKey = `業務の目次::row-${i}`;
    if (overrides.has(overrideKey)) {
      const ov = overrides.get(overrideKey);
      if (ov.business !== undefined) business = String(ov.business).trim();
      if (ov.situation !== undefined) situation = String(ov.situation).trim();
      if (ov.wikiPages !== undefined) wikiPages = String(ov.wikiPages).trim();
      if (ov.ruleCol !== undefined) ruleCol = String(ov.ruleCol).trim();
      if (ov.unyoArea !== undefined) unyoArea = String(ov.unyoArea).trim();
    }

    // 単位: 行全体
    const unitText = [business, situation, wikiPages, ruleCol, unyoArea].filter(Boolean).join('\n');
    const result = publicCheck(unitText, names);

    if (result.hits.length > 0) {
      gyomuHeld++;
      addHeld('業務の目次', `row-${i}`, result);
      indexLines.push(`| ${business} | ー | （この行は非公開のため未移行） | ー | ー |`);
      continue;
    }

    gyomuOutput++;

    // 決まりの列 → R-番号を抽出してリンク
    const ruleRefs = parseRuleRefsFromColumnD(ruleCol);
    const ruleLinks = ruleRefs.map(ref => {
      linkCount++;
      const filePath = `kimari/${ref}.md`;
      // 既存ファイルが無ければ未移行
      if (!fs.existsSync(path.join(outputDir, filePath)) && !fs.existsSync(path.join(kimariDir, `${ref}.md`))) {
        return `${ref}（未移行）`;
      }
      return `[${ref}](${filePath})`;
    }).join('、') || '（なし）';

    // 「」の旧正本の節
    const oldSections = extractOldSourceSections(ruleCol);
    const oldSectionText = oldSections.length > 0
      ? '（旧正本の節: ' + oldSections.join('、') + '）'
      : '';

    // Wikiページ → リンク
    const pageNames = parseWikiPages(wikiPages);
    const pageLinks = pageNames.map(p => {
      linkCount++;
      const matchedPage = findWikiPage(p, portableKnowhowPages);
      if (matchedPage) {
        return `[${p}](portable-knowhow/${matchedPage}.md)`;
      }
      missingPageCount++;
      return `${p}（ページなし）`;
    }).join('、') || '';

    // 運用ナレッジ
    const unyoText = unyoArea || '';

    const combinedRules = [ruleLinks, oldSectionText].filter(Boolean).join(' ');
    const businessCell = business;
    const situationCell = situation || 'ー';
    const rulesCell = combinedRules || '（なし）';
    const wikiCell = pageLinks || '（なし）';
    const unyoCell = unyoText || '（なし）';

    const escapePipe = (s) => s.replace(/\|/g, '\\|');
    indexLines.push(`| ${escapePipe(businessCell)} | ${escapePipe(situationCell)} | ${escapePipe(rulesCell)} | ${escapePipe(wikiCell)} | ${escapePipe(unyoCell)} |`);
  }

  const indexContent = indexLines.join('\n') + '\n';
  fs.writeFileSync(path.join(outputDir, 'INDEX.md'), indexContent, 'utf-8');

  // ── 古いファイルを未移行の1行で上書き ──
  const toStub = new Set();

  // 前回の .generated.json にあったが今回生成しなかった R-*.md ファイル
  for (const f of prevGeneratedFiles) {
    if (/^R-\d{3,4}\.md$/.test(f) && !thisRunFiles.includes(f)) {
      toStub.add(f);
    }
  }

  // 既存の R-*.md ファイルで今回生成しなかったもの
  for (const f of existingRFiles) {
    if (!thisRunFiles.includes(f)) {
      toStub.add(f);
    }
  }

  for (const f of toStub) {
    const stubContent = `# ${f.replace(/\.md$/, '')}\n\n（この行は非公開のため未移行）\n`;
    fs.writeFileSync(path.join(kimariDir, f), stubContent, 'utf-8');
  }

  // ── .generated.json を出力 ──
  fs.writeFileSync(generatedJsonPath, JSON.stringify({
    files: [...new Set(thisRunFiles)].sort(),
    stubbed: [...toStub].sort(),
  }, null, 2), 'utf-8');

  // ── held.json を出力 ──
  if (heldItems.length > 0) {
    fs.writeFileSync(
      path.join(heldDir, 'held.json'),
      JSON.stringify(heldItems, null, 2),
      'utf-8'
    );
  }

  // ── 書き出した全ファイルへ最終検査 ──
  let finalScanHits = 0;
  const writtenFiles = [];

  // kimari フォルダ内の全 md ファイル
  if (fs.existsSync(kimariDir)) {
    const files = fs.readdirSync(kimariDir).filter(f => f.endsWith('.md'));
    for (const f of files) {
      writtenFiles.push(path.join(kimariDir, f));
    }
  }

  // INDEX.md
  const indexPath = path.join(outputDir, 'INDEX.md');
  if (fs.existsSync(indexPath)) {
    writtenFiles.push(indexPath);
  }

  for (const filePath of writtenFiles) {
    const content = fs.readFileSync(filePath, 'utf-8');
    const result = publicCheck(content, names);
    finalScanHits += result.hits.length;
  }

  // ── 統計 ──
  const stats = {
    kimariTotal,
    kimariOutput,
    kimariHeld,
    heldByKind,
    tabs: {
      '決まり': { output: kimariOutput, held: kimariHeld },
      '必読': { output: hitsudokuOutput, held: hitsudokuHeld },
      '憲法': { output: kenpoOutput, held: kenpoHeld },
      '運用ナレッジ': { output: unyoOutput, held: unyoHeld },
      '業務の目次': { output: gyomuOutput, held: gyomuHeld },
    },
    gyomuRowCount,
    linkCount,
    missingPageCount,
    finalScanHits,
  };

  // 標準出力へJSONで統計を出力
  process.stdout.write(JSON.stringify(stats, null, 2) + '\n');

  // 最終検査で1件でも見つかったら終了コード 1
  if (finalScanHits > 0) {
    process.exit(1);
  }

  return stats;
}

function findWikiPage(pageName, pageSet) {
  // 完全一致
  if (pageSet.has(pageName)) return pageName;
  // 前方一致（番号違いなど）
  const prefix = pageName.replace(/^\d{2}_/, '');
  for (const p of pageSet) {
    if (p === pageName) return p;
    if (p.endsWith(pageName)) return p;
    if (pageName.endsWith(p)) return pageName;
    // 番号なしで検索
    const pClean = p.replace(/^\d{2}_/, '');
    if (pClean === prefix || prefix === pClean) return p;
  }
  return null;
}

// ── CLI ──
function main() {
  const args = process.argv.slice(2);
  let inputDir = null;
  let outputDir = null;
  let heldDir = null;
  let overridesDir = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--in' && args[i + 1]) inputDir = args[++i];
    else if (args[i] === '--out' && args[i + 1]) outputDir = args[++i];
    else if (args[i] === '--held' && args[i + 1]) heldDir = args[++i];
    else if (args[i] === '--overrides' && args[i + 1]) overridesDir = args[++i];
  }

  if (!inputDir || !outputDir || !heldDir) {
    process.stderr.write('Usage: node tools/board-to-github.mjs --in <inputDir> --out <outputDir> --held <heldDir> [--overrides <overridesDir>]\n');
    process.exit(1);
  }

  try {
    generate(inputDir, outputDir, heldDir, overridesDir);
  } catch (e) {
    process.stderr.write(`Error: ${e.message}\n`);
    process.exit(1);
  }
}

if (process.argv[1] && (process.argv[1].endsWith('board-to-github.mjs') || process.argv[1].endsWith('board-to-github'))) {
  main();
}