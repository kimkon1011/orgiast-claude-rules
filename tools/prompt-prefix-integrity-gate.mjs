#!/usr/bin/env node
/**
 * prompt-prefix-integrity-gate.mjs — X-0022: 先頭1文字の差でキャッシュ全ミス防止
 *
 * Anthropic Prompt Caching は先頭（プレフィックス）のバイト一致がキャッシュヒットの条件。
 * タイムスタンプ・リクエストID・担当者名などの可変データを先頭に置くと毎回キャッシュミスになる。
 *
 * 本ツールはプロンプトの先頭領域を検査し：
 *   1. 可変データ（時刻・日付・ID・担当者名）が先頭に埋め込まれていないか
 *   2. ツール・部材リストが固定順序を保っているか
 *   3. 可変データは末尾にのみ配置されているか
 * を検証する。違反があれば修正案ととも報告する。
 *
 * 使い方:
 *   node tools/prompt-prefix-integrity-gate.mjs --check <prompt.txt|prompt.json>
 *   node tools/prompt-prefix-integrity-gate.mjs --check-dir <dir> [--recurse]
 *   node tools/prompt-prefix-integrity-gate.mjs --report
 *
 * オプション:
 *   --check <file>         単一プロンプトファイルを検証
 *   --check-dir <dir>     ディレクトリ内の全プロンプトを検証
 *   --recurse              サブディレクトリも再帰的に検証
 *   --report               全検査結果のサマリレポート
 *   --threshold <N>        先頭何文字を検査対象とするか (default: 200)
 *   --strict               order固定のアサートを厳格に（リスト途中の変更も警告）
 */
import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

// ── Constants ──────────────────────────────────────────────

/** デフォルトの先頭検査領域（バイト一致が要求される範囲） */
const DEFAULT_THRESHOLD = 200;

/** 可変データ検出パターン */
const VARIABLE_PATTERNS = [
  // 日時系 — JavaScript の \b は日本語非対応のため \b は使わない
  { pattern: /\d{4}[-/]\d{1,2}[-/]\d{1,2}/,                   label: '日付 (YYYY-MM-DD/YYYY/MM/DD)' },
  { pattern: /\d{4}年\d{1,2}月\d{1,2}日/,                     label: '日付 (YYYY年M月D日)' },
  { pattern: /\b\d{1,2}:\d{2}(:\d{2})?\b/,                    label: '時刻 (HH:MM または HH:MM:SS)' },
  { pattern: /\d{1,2}時\d{2}分/,                                label: '時刻 (H時MM分)' },
  // ID系
  { pattern: /[Rr][Ee][Qq][-\s]?\d+/i,                          label: 'リクエストID (REQ-xxx)' },
  { pattern: /[Ii][Dd][-\s]?\d+[-\s]?\w*/i,                     label: 'リクエストID (ID-xxx)' },
  { pattern: /(?:session|req|request)[-_]?[a-z0-9]{6,}/i,       label: 'セッション/リクエストID' },
  { pattern: /uuid[:_]?[\da-f]{8}[-][\da-f]{4}[-][\da-f]{4}/i, label: 'UUID' },
  { pattern: /[a-f0-9]{8}[-][a-f0-9]{4}[-][a-f0-9]{4}[-][a-f0-9]{4}[-][a-f0-9]{12}/i, label: 'UUIDフル形式' },
  { pattern: /(?:estimate|見積)[-_]?\d+/i,                      label: '見積ID' },
  { pattern: /(?:caption|キャプション)[-_]?\d+/i,              label: 'キャプションID' },
  // 担当者名（敬称含む）
  { pattern: /[\[\(]?\s*(?:担当|担当者|責任者|窓口|対応者)\s*[:：]?\s*\S{1,10}\s*[\]\)]?/, label: '担当者名パターン' },
  // 案件名・企業名の埋め込み（先頭領域では不適切）
  { pattern: /【案件名】/,                                        label: '案件名（動的データ）' },
  { pattern: /【クライアント/,                                    label: 'クライアント情報（動的データ）' },
];

/** リスト系パターン — 先頭領域で順序固定が期待される */
const LIST_ITEM_PATTERNS = [
  /^[-*]\s+\S+/m,   // Markdown 箇条書き
  /^\d+[.)]\s+\S+/m, // 番号付きリスト
];

/** 固定順序が期待される部材リストのキーワード */
const ORDERED_LISTS = [
  '標準備品', '標準装備', '標準備品', '基本装備',
  'standard materials', 'standard equipment',
  'ツール', 'tool', 'tools',
  '施工手順', 'construction procedure', '手順',
];

// ── プロンプト種別判定 ─────────────────────────────────────

const PROMPT_TYPES = [
  { key: 'estimate',   patterns: [/見積/i, /estimate/i, /積算/i, /見積書/i] },
  { key: 'caption',    patterns: [/キャプション/i, /caption/i, /altテキスト/i, /alt text/i] },
  { key: 'proposal',   patterns: [/提案/i, /proposal/i, /企画/i] },
  { key: 'construction', patterns: [/施工/i, /construction/i, /工事/i, /設置/i] },
  { key: 'general',    patterns: [] }, // fallback
];

export function detectPromptType(text) {
  const header = text.slice(0, 500);
  for (const t of PROMPT_TYPES) {
    if (t.patterns && t.patterns.find(p => p.test(header))) return t.key;
  }
  return 'general';
}

// ── 先頭領域の可変データ検査 ──────────────────────────────

/**
 * テキストの先頭 N 文字に可変データ（時刻・ID・氏名）が含まれていないか検査する。
 * @param {string} text — 検査対象のプロンプト全文
 * @param {number} threshold — 先頭何文字を検査するか
 * @returns {{ ok: boolean, violations: Array<{line: number, label: string, match: string, suggestion?: string}>, prefixSnippet: string }}
 */
export function checkPrefixIntegrity(text, threshold = DEFAULT_THRESHOLD) {
  const violations = [];
  const prefix = text.slice(0, threshold);

  // 可変パターンを全て検査
  for (const { pattern, label } of VARIABLE_PATTERNS) {
    let match;
    // マルチラインフラグを外し、先頭(DEFAULT_THRESHOLD 文字)だけでマッチさせる
    const re = new RegExp(pattern.source, pattern.flags.replace(/[mu]/g, ''));
    while ((match = re.exec(prefix)) !== null) {
      const pos = match.index;
      // 先頭 200 文字以内の位置を特定
      const line = text.slice(0, pos).split('\n').length;
      const matchText = match[0].slice(0, 60);
      const suggestion = suggestFix(label, matchText);
      violations.push({ line, column: pos % 80 + 1, label, match: matchText, suggestion });
      // 同一パターンの重複報告を避けるため最初の1件のみ
      break;
    }
  }

  // リスト順序の固定性検査（先頭領域で箇条書きがあれば可変順序の可能性をチェック）
  const listCheck = checkListOrder(prefix);
  violations.push(...listCheck.violations);

  return {
    ok: violations.length === 0,
    violations,
    prefixLength: prefix.length,
    estimatedTokens: Math.ceil(prefix.length / 4),
    promptType: detectPromptType(text),
    prefixSnippet: prefix.slice(0, 120) + (prefix.length > 120 ? '...' : ''),
  };
}

// ── リスト順序固定性検査 ────────────────────────────────────

/**
 * 先頭領域のリスト項目が固定順序かどうかを大まかに検査する。
 * テンプレート変数（{{...}}）や可変プレースホルダーを含む行を動的とみなす。
 */
export function checkListOrder(text) {
  const violations = [];
  const lines = text.split('\n');
  let inListBlock = false;
  let listItems = [];
  let hasVariableItem = false;

  for (let i = 0; i < Math.min(lines.length, 80); i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // リスト項目検出
    if (/^[-*\d+.)]\s/.test(trimmed) || /^[•·●]\s/.test(trimmed)) {
      if (!inListBlock) {
        listItems = [];
        hasVariableItem = false;
        inListBlock = true;
      }
      const hasVar = /{{.*?}}/.test(trimmed);
      if (hasVar) hasVariableItem = true;
      listItems.push({ line: i + 1, text: trimmed, hasVariable: hasVar });
    } else {
      if (inListBlock && listItems.length >= 2) {
        // リストブロック終了 — 可変項目を含むリストを警告
        if (hasVariableItem) {
          const orderedKeywords = ORDERED_LISTS.find(k => text.slice(0, text.indexOf(lines[i - 1])).includes(k));
          if (!orderedKeywords) {
            violations.push({
              line: listItems[0].line,
              label: '可変順序リスト',
              match: listItems.slice(0, 3).map(it => it.text.slice(0, 40)).join(' | '),
              suggestion: 'リスト項目を固定順序にし、テンプレート変数（{{...}}）は項目内容内でのみ使う。可変項目は末尾ブロックに移動。',
            });
          }
        }
        inListBlock = false;
        listItems = [];
        hasVariableItem = false;
      }
    }
  }

  return { violations };
}

// ── 修正提案 ────────────────────────────────────────────────

function suggestFix(label, matchText) {
  const suggestions = {
    '日付':              '日付を先頭から削除し、末尾の「開催日・提出期限」ブロックに移動',
    '時刻':              '時刻を先頭から削除し、末尾の可変ブロックに移動',
    'リクエストID':      'リクエストIDは先頭に置かず、ログ・メタデータとして別途管理',
    'UUID':              'UUIDは先頭に置かず、末尾の可変ブロックに配置',
    '見積ID':            '見積IDは本文末尾の識別子ブロックに移動',
    'キャプションID':    'キャプションIDは本文末尾の識別子ブロックに移動',
    '担当者名':          '担当者名は先頭から削除し、末尾の制作者情報ブロックに移動',
    '案件名':            '案件名（動的データ）は先頭から削除し、末尾の案件情報ブロックに配置',
    'クライアント':      'クライアント情報は先頭から削除し、末尾の案件固有ブロックに配置',
  };

  for (const [key, suggestion] of Object.entries(suggestions)) {
    if (label.includes(key)) return suggestion;
  }
  return `「${matchText.slice(0, 30)}」を先頭領域から末尾の可変ブロックに移動`;
}

// ── 冷却策: プレフィックス安定化提案 ────────────────────────

/**
 * 違反があった場合の修正案を生成し、プレフィックスを安定化したバージョンを返す。
 * @param {string} text — 元のプロンプト
 * @param {number} threshold — 先頭検査領域
 * @returns {{ original: string, fixed: string, changes: string[] }}
 */
export function stabilizePrefix(text, threshold = DEFAULT_THRESHOLD) {
  const result = checkPrefixIntegrity(text, threshold);
  if (result.ok) return { original: text, fixed: text, changes: [] };

  const changes = [];
  let fixed = text;

  // 可変データ行を先頭から取り除いて末尾に移動
  const lines = fixed.split('\n');
  const variableLines = [];
  const keptLines = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inPrefix = fixed.slice(0, fixed.indexOf(line) + line.length).length <= threshold;
    if (!inPrefix) {
      keptLines.push(line);
      continue;
    }
    let isVariable = false;
    for (const { pattern, label } of VARIABLE_PATTERNS) {
      if (pattern.test(line) && variableLines.length < 3) {
        variableLines.push(line);
        changes.push(`L${i + 1}: ${label} — 可変行を末尾に移動`);
        isVariable = true;
        break;
      }
    }
    if (!isVariable) keptLines.push(line);
  }

  fixed = [...keptLines, '', '--- 以下、可変データ（整理済み） ---', ...variableLines].join('\n');

  // 追加で、テンプレート変数行が先頭領域にあれば警告
  let adjustedThreshold = threshold;
  const prefix = fixed.slice(0, adjustedThreshold);
  if (/{{.*?}}/.test(prefix)) {
    changes.push('先頭領域にテンプレート変数（{{...}}）を検出。固定プレフィックス内で解決すること。');
  }

  return { original: text, fixed, changes };
}

// ── ディレクトリ一括検証 ────────────────────────────────────

/**
 * ディレクトリ内の全プロンプトファイルを検証。
 * @param {string} dirPath — 検証対象ディレクトリ
 * @param {boolean} recurse — サブディレクトリを再帰的に検証
 * @param {number} threshold — 先頭検査文字数
 * @returns {Array<{file: string, ok: boolean, violations: Array, promptType: string}>}
 */
export function checkDirectory(dirPath, recurse = false, threshold = DEFAULT_THRESHOLD) {
  const results = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory() && recurse) {
      results.push(...checkDirectory(fullPath, recurse, threshold));
    } else if (entry.isFile() && /\.(txt|md|json|mjs)$/i.test(entry.name)) {
      try {
        const content = fs.readFileSync(fullPath, 'utf8').toString();
        const result = checkPrefixIntegrity(content, threshold);
        results.push({ file: fullPath, ...result });
      } catch (e) {
        results.push({ file: fullPath, ok: false, violations: [{ label: 'IOエラー', match: e.message.slice(0, 100) }], promptType: 'unknown' });
      }
    }
  }

  return results;
}

// ── レポート生成 ────────────────────────────────────────────

/**
 * 全検査結果のサマリレポートを生成。
 * @param {Array} results — checkDirectory または checkPrefixIntegrity の結果配列
 * @returns {string} Markdown レポート
 */
export function generateReport(results) {
  if (!Array.isArray(results)) results = [results];

  const total = results.length;
  const passed = results.filter(r => r.ok).length;
  const failed = total - passed;

  const lines = [];
  lines.push('# Prompt Prefix Integrity Gate — 検査レポート');
  lines.push('');
  lines.push(`生成日時: ${new Date().toISOString()}`);
  lines.push(`対象ファイル数: ${total}`);
  lines.push(`✅ 合格: ${passed}`);
  lines.push(`❌ 違反: ${failed}`);
  lines.push('');

  if (passed > 0) {
    lines.push('## ✅ 合格ファイル');
    lines.push('');
    for (const r of results.filter(r => r.ok)) {
      lines.push(`- ${r.file || '(標準入力)'} [${r.promptType || detectPromptType(r.prefixSnippet || '')}]`);
    }
    lines.push('');
  }

  if (failed > 0) {
    lines.push('## ❌ 違反ファイル');
    lines.push('');
    for (const r of results.filter(r => !r.ok)) {
      const fileLabel = r.file || '(標準入力)';
      lines.push(`### ${fileLabel}`);
      lines.push(`- 種別: ${r.promptType || 'unknown'}`);
      lines.push(`- 先頭長: ${r.prefixLength} chars (~${r.estimatedTokens} tokens)`);
      lines.push(`- 違反数: ${r.violations.length}`);
      lines.push('');
      for (const v of r.violations) {
        const lineInfo = v.line ? ` L${v.line}` : '';
        lines.push(`  ${lineInfo} \`${v.label}\`: "${v.match.slice(0, 60)}"`);
        if (v.suggestion) lines.push(`    → ${v.suggestion}`);
      }
      lines.push('');
    }
    lines.push('## 💡 是正手順');
    lines.push('');
    lines.push('1. 可変データ（日付・時刻・ID・担当者名）を先頭200文字から削除する');
    lines.push('2. ツール・部材リストを固定順序にし、テンプレート変数を使わない');
    lines.push('3. 可変データは末尾の専用ブロックにまとめて配置する');
    lines.push('4. 全ての可変データの後ろに配置することで、先頭プレフィックスを一定に保つ');
    lines.push('');
    lines.push('### 推奨構成');
    lines.push('');
    lines.push('```');
    lines.push('【固定プレフィックス（キャッシュ対象）】');
    lines.push('ロール定義（固定）');
    lines.push('標準仕様・ガイドライン（固定）');
    lines.push('安全基準・遵守事項（固定）');
    lines.push('標準備品・部材リスト（固定順序）');
    lines.push('制作会社情報（固定）');
    lines.push('');
    lines.push('【可変データ（キャッシュ非対象）】');
    lines.push('案件名・展示会情報');
    lines.push('クライアント情報');
    lines.push('特別要件');
    lines.push('開催日・提出期限');
    lines.push('```');
  }

  lines.push('---');
  lines.push('_X-0022: 先頭1文字の差でキャッシュ全ミス — Prompt Prefix Integrity Gate_');
  return lines.join('\n');
}

// ── CLI ─────────────────────────────────────────────────────

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  const thresholdIdx = args.indexOf('--threshold');
  const threshold = thresholdIdx >= 0 && args[thresholdIdx + 1] ? parseInt(args[thresholdIdx + 1], 10) || DEFAULT_THRESHOLD : DEFAULT_THRESHOLD;

  if (args.includes('--check')) {
    const fileIdx = args.indexOf('--check');
    const filePath = fileIdx + 1 < args.length && !args[fileIdx + 1].startsWith('--') ? args[fileIdx + 1] : '';
    if (!filePath) { console.error('Usage: node tools/prompt-prefix-integrity-gate.mjs --check <file>'); process.exit(2); }
    const text = fs.readFileSync(path.resolve(filePath), 'utf8');
    const result = checkPrefixIntegrity(text, threshold);
    const report = generateReport([{ file: filePath, ...result }]);
    console.log(report);
    process.exitCode = result.ok ? 0 : 2;
  } else if (args.includes('--check-dir')) {
    const dirIdx = args.indexOf('--check-dir');
    const dirPath = dirIdx + 1 < args.length && !args[dirIdx + 1].startsWith('--') ? args[dirIdx + 1] : '';
    if (!dirPath) { console.error('Usage: node tools/prompt-prefix-integrity-gate.mjs --check-dir <dir>'); process.exit(2); }
    const recurse = args.includes('--recurse');
    const results = checkDirectory(path.resolve(dirPath), recurse, threshold);
    const report = generateReport(results);
    console.log(report);
    process.exitCode = results.filter(r => !r.ok).length > 0 ? 2 : 0;
  } else if (args.includes('--report')) {
    // ツール自体の自己診断用 — あらかじめ用意されたテストデータで検査
    const sampleViolation = '【案件名】株式会社A様\n2026-12-04 の見積提案を生成します。標準仕様に従い、...';
    const result = checkPrefixIntegrity(sampleViolation);
    const report = generateReport([{ file: '(自己診断: 違反サンプル)', ...result }]);

    const cleanPrefix = [
      'あなたは展示会ブースのプロジェクトマネージャー兼デザイナーです。',
      '以下のデザインガイドラインに従って提案を生成してください。',
      '常に安全基準を最優先します。',
      '',
      '【標準小間仕様】',
      '- サイズ: 2.7m×6m（1小間）',
      '- パネル高さ: 最大2.5m（天吊り不可）',
      '- 構造材: アルミフレーム（パイプ径28mm/48mm）',
      '- 床材: 標準グレーカーペット',
      '- 照明: LEDスポットライト×4基まで標準',
      '- 電気容量: 1小間あたり標準15A',
    ].join('\n');
    const cleanResult = checkPrefixIntegrity(cleanPrefix);
    const cleanReport = generateReport([{ file: '(自己診断: 正常サンプル)', ...cleanResult }]);
    console.log(report);
    console.log('\n' + cleanReport);
    process.exitCode = 0;
  } else {
    console.log(`Prompt Prefix Integrity Gate — X-0022

使い方:
  node tools/prompt-prefix-integrity-gate.mjs --check <file> [--threshold N]
  node tools/prompt-prefix-integrity-gate.mjs --check-dir <dir> [--recurse] [--threshold N]
  node tools/prompt-prefix-integrity-gate.mjs --report

--threshold N  先頭何文字を検査対象とするか (default: ${DEFAULT_THRESHOLD})
`);
    process.exitCode = 0;
  }
}