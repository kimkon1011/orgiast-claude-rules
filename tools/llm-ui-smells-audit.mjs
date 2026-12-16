#!/usr/bin/env node
/**
 * LLM UI Smells Audit Tool
 *
 * AI生成UIから「AI臭」を検出するCLIツール。
 * LLM UI Smells（BIREP定義の8アンチパターン）に基づき、
 * HTML/CSS/JSXコードをスキャンして問題箇所を報告する。
 *
 * Usage:
 *   node tools/llm-ui-smells-audit.mjs --file <path>       # ファイルを監査
 *   node tools/llm-ui-smells-audit.mjs --stdin             # 標準入力から読み取り
 *   node tools/llm-ui-smells-audit.mjs --dir <path>        # ディレクトリ内の全HTML/CSS/JSXを監査
 *   node tools/llm-ui-smells-audit.mjs --file <path> --json # JSON出力（CI向け）
 *   node tools/llm-ui-smells-audit.mjs --help              # ヘルプ表示
 *
 * Output:
 *   デフォルト: 人間可読なレポート
 *   --json:     CIパイプライン向けJSON（exit code = 問題数）
 */

import { readFileSync, existsSync, statSync, readdirSync } from 'fs';
import { join, extname } from 'path';

// ─── 8つのLLM UI Smells 検出パターン ───────────────────────────

const SMELLS = [
  {
    id: 'purple-gradient',
    name: '汎用パープル／グラデーション',
    description: '#6366f1/#8b5cf6系の紫グラデーションやオーロラ背景',
    severity: 'high',
    patterns: [
      /#6366f1/gi,
      /#8b5cf6/gi,
      /#7c3aed/gi,
      /#a78bfa/gi,
      /#c084fc/gi,
      /indigo-\d{2,3}/g,
      /purple-\d{2,3}/g,
      /linear-gradient.*purple/gi,
      /linear-gradient.*indigo/gi,
      /aurora/gi,
      /blur.*backdrop/gi,
    ],
  },
  {
    id: 'emoji-decoration',
    name: '絵文字の過剰装飾',
    description: 'ヘッダー・ボタン・ナビゲーションの🚀✨💡等の絵文字',
    severity: 'medium',
    patterns: [
      /[\u{1F680}\u{2728}\u{1F4A1}\u{26A1}\u{1F525}\u{1F389}\u{1F31F}\u{2B50}\u{1F4AF}\u{1F3C6}\u{1F396}\u{1F3C5}\u{1F947}]/gu,
    ],
  },
  {
    id: 'pulsing-badge',
    name: '点滅バッジ・疑似テレメトリ',
    description: '静的要素に常時 LIVE/ACTIVE バッジや点滅ドット',
    severity: 'medium',
    patterns: [
      /class="[^"]*(pulse|animate-pulse|blink|glow|live-indicator)[^"]*"/gi,
      /class='[^']*(pulse|animate-pulse|blink|glow|live-indicator)[^']*'/gi,
      /LIVE|ACTIVE|●.*(オンライン|接続中)/gi,
      /green.*dot|status.*dot.*green/gi,
      /radar.*scan|scanning/gi,
    ],
  },
  {
    id: 'eyebrow-label',
    name: '等幅フォントのアイブロウ',
    description: '見出し上部の等幅大文字ラベル（01 // OVERVIEW 等）',
    severity: 'low',
    patterns: [
      /\d{2}\s*\/\/\s*[A-Z]{2,}/g,
      /\d{2}\s*—\s*[A-Z]{2,}/g,
      /class="[^"]*(eyebrow|overline|mono-label|section-tag)[^"]*"/gi,
      /font-family.*mono.*uppercase/gi,
      /text-xs.*uppercase.*tracking-widest/gi,
    ],
  },
  {
    id: 'card-inception',
    name: '過剰なカードネスト',
    description: 'すべてを丸角影付きカードで囲む過剰なカード入れ子',
    severity: 'medium',
    patterns: [
      /rounded-(xl|2xl|3xl).*shadow/g,
      /class="[^"]*(card|panel).*rounded.*shadow[^"]*"/gi,
      /grid.*grid-cols-(1|2|3).*gap.*card/gi,
      /rounded-(xl|2xl).*bg-white.*shadow/g,
    ],
  },
  {
    id: 'context-leakage',
    name: 'コンテキストリーク',
    description: '技術スタックやプロンプト情報がUIに露出',
    severity: 'high',
    patterns: [
      /(100%|完全).*(クライアント|ローカル|WASM|WebAssembly)/gi,
      /(React|Next\.?js|Hugo|Neovim|Tailwind)で(構築|制作|記述)/gi,
      /built with (React|Next|Hugo|Vue)/gi,
      /powered by (React|Next|Hugo)/gi,
      /(local|client).*(only|side|storage|処理)/gi,
      /プライバシー.*保護.*(local|ローカル)/gi,
      /no.*(server|backend|database)/gi,
      /made with (❤|love).*(AI|Claude|GPT)/gi,
    ],
  },
  {
    id: 'marketing-copy',
    name: '誇張マーケティングコピー',
    description: '「高める」「解き放つ」「加速する」等の中身のない表現',
    severity: 'medium',
    patterns: [
      /(劇的|圧倒的|革新的|最先端|驚異的)(に|な)/gi,
      /(高める|解き放つ|加速する|最大化|最適化)/gi,
      /シームレス.*(体験|連携|統合)/gi,
      /直感的.*(操作|インターフェース|UI)/gi,
      /(elevate|supercharge|unleash|revolutionize|transform|empower)/gi,
      /(seamless|intuitive|cutting-edge|game-changer|next-gen)/gi,
      /生産性を.*向上/gi,
      /(あなた|チーム|企業)の.*(を|が).*(変える|変革|革新)/gi,
    ],
  },
  {
    id: 'indie-overcorrection',
    name: '「上品なAI」の罠',
    description: 'クリーム背景＋セリフ体＋//装飾という別テンプレート',
    severity: 'low',
    patterns: [
      /#FBF9F5|#f5f0eb|#faf5ef|#f8f4ef/gi,
      /font-family.*(Fraunces|Playfair|Crimson|Garamond)/gi,
      /\/\/.*(section|feature|about|hero)/gi,
      /bg-\[#FBF9F5\]|bg-\[#f5f0eb\]/gi,
      /class="[^"]*(indie|artisan|handcrafted|bespoke)[^"]*"/gi,
    ],
  },
];

// ─── スキャン結果の型 ────────────────────────────────

/**
 * @typedef {Object} SmellFinding
 * @property {string} smellId
 * @property {string} smellName
 * @property {string} description
 * @property {'high'|'medium'|'low'} severity
 * @property {string} match
 * @property {number} line
 * @property {number} column
 */

/**
 * @typedef {Object} AuditResult
 * @property {string} file
 * @property {SmellFinding[]} findings
 * @property {number} totalFindings
 * @property {number} highCount
 * @property {number} mediumCount
 * @property {number} lowCount
 * @property {{[smellId: string]: number}} breakdown
 */

// ─── スキャン関数 ────────────────────────────────────

/**
 * コード内のLLM UI Smellsをスキャンする
 * @param {string} code - 監査対象のコード
 * @param {string} filePath - ファイルパス（報告用）
 * @returns {AuditResult}
 */
export function scanSmells(code, filePath = '<stdin>') {
  /** @type {SmellFinding[]} */
  const findings = [];
  const lines = code.split('\n');

  for (const smell of SMELLS) {
    for (const pattern of smell.patterns) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Reset lastIndex for global regex
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(line)) !== null) {
          findings.push({
            smellId: smell.id,
            smellName: smell.name,
            description: smell.description,
            severity: smell.severity,
            match: match[0].trim().substring(0, 80),
            line: i + 1,
            column: match.index + 1,
          });
        }
      }
    }
  }

  // 重複除去（同じ行・同じsmellIdの複数マッチは最初の1件だけ残す）
  const unique = [];
  const seen = new Set();
  for (const f of findings) {
    const key = `${f.smellId}:${f.line}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(f);
    }
  }

  const breakdown = {};
  for (const f of unique) {
    breakdown[f.smellId] = (breakdown[f.smellId] || 0) + 1;
  }

  return {
    file: filePath,
    findings: unique,
    totalFindings: unique.length,
    highCount: unique.filter(f => f.severity === 'high').length,
    mediumCount: unique.filter(f => f.severity === 'medium').length,
    lowCount: unique.filter(f => f.severity === 'low').length,
    breakdown,
  };
}

/**
 * ディレクトリ内の全HTML/CSS/JSX/TSXファイルをスキャン
 * @param {string} dirPath
 * @returns {AuditResult[]}
 */
export function scanDirectory(dirPath) {
  const results = [];
  const extensions = new Set(['.html', '.htm', '.css', '.jsx', '.tsx', '.js', '.ts']);

  function walk(currentPath) {
    const entries = readdirSync(currentPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(currentPath, entry.name);
      if (entry.isDirectory()) {
        // Skip node_modules, .git, dist, build
        if (!['node_modules', '.git', 'dist', 'build', '.next', 'out'].includes(entry.name)) {
          walk(fullPath);
        }
      } else if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase())) {
        try {
          const code = readFileSync(fullPath, 'utf-8');
          results.push(scanSmells(code, fullPath));
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  walk(dirPath);
  return results;
}

// ─── 出力フォーマット ─────────────────────────────────

/**
 * 人間可読なレポートを生成
 * @param {AuditResult|AuditResult[]} results
 * @returns {string}
 */
export function formatReport(results) {
  const arr = Array.isArray(results) ? results : [results];
  const totalFindings = arr.reduce((s, r) => s + r.totalFindings, 0);
  const totalHigh = arr.reduce((s, r) => s + r.highCount, 0);
  const totalMedium = arr.reduce((s, r) => s + r.mediumCount, 0);
  const totalLow = arr.reduce((s, r) => s + r.lowCount, 0);

  let output = '';

  output += '══════════════════════════════════════════════\n';
  output += '  LLM UI Smells 監査レポート\n';
  output += '══════════════════════════════════════════════\n\n';

  output += `  ファイル数: ${arr.length}\n`;
  output += `  総問題数: ${totalFindings}\n`;
  output += `  高優先度: ${totalHigh}\n`;
  output += `  中優先度: ${totalMedium}\n`;
  output += `  低優先度: ${totalLow}\n\n`;

  // AI臭スコア（簡易版）
  const score = Math.min(10, Math.round((totalFindings / Math.max(1, arr.length)) * 2));
  output += `  AI臭スコア: ${score}/10`;
  if (score <= 2) output += ' ✅ 良好';
  else if (score <= 5) output += ' ⚠️ 注意';
  else output += ' 🔴 要改善';
  output += '\n\n';

  for (const result of arr) {
    if (result.findings.length === 0) continue;

    output += `── ${result.file} ──\n`;
    output += `   問題数: ${result.totalFindings} (高${result.highCount} / 中${result.mediumCount} / 低${result.lowCount})\n\n`;

    // Smell種別ごとにグループ化
    const groups = {};
    for (const f of result.findings) {
      if (!groups[f.smellId]) groups[f.smellId] = [];
      groups[f.smellId].push(f);
    }

    for (const [smellId, items] of Object.entries(groups)) {
      const smell = SMELLS.find(s => s.id === smellId);
      const severity = smell?.severity || 'unknown';
      const sevLabel = severity === 'high' ? '🔴' : severity === 'medium' ? '🟡' : '🟢';

      output += `  ${sevLabel} ${smell?.name || smellId} (${items.length}件)\n`;
      for (const item of items.slice(0, 5)) {
        output += `     L${item.line}: ${item.match}\n`;
      }
      if (items.length > 5) {
        output += `     ... 他${items.length - 5}件\n`;
      }
      output += '\n';
    }
  }

  return output;
}

/**
 * JSON形式で出力
 * @param {AuditResult|AuditResult[]} results
 * @returns {string}
 */
export function formatJson(results) {
  const arr = Array.isArray(results) ? results : [results];
  const summary = {
    files: arr.length,
    totalFindings: arr.reduce((s, r) => s + r.totalFindings, 0),
    highCount: arr.reduce((s, r) => s + r.highCount, 0),
    mediumCount: arr.reduce((s, r) => s + r.mediumCount, 0),
    lowCount: arr.reduce((s, r) => s + r.lowCount, 0),
    results: arr,
  };
  return JSON.stringify(summary, null, 2);
}

// ─── CLIエントリポイント ─────────────────────────────

function showHelp() {
  console.log(`
LLM UI Smells Audit Tool

AI生成UIから「AI臭」を検出するCLIツール。
LLM UI Smells（BIREP定義の8アンチパターン）に基づき、
HTML/CSS/JSXコードをスキャンして問題箇所を報告する。

使用方法:
  node tools/llm-ui-smells-audit.mjs --file <path>       ファイルを監査
  node tools/llm-ui-smells-audit.mjs --stdin             標準入力から読み取り
  node tools/llm-ui-smells-audit.mjs --dir <path>        ディレクトリ内の全HTML/CSS/JSXを監査
  node tools/llm-ui-smells-audit.mjs --file <path> --json JSON出力（CI向け）
  node tools/llm-ui-smells-audit.mjs --help              このヘルプを表示

出力:
  デフォルト: 人間可読なレポート
  --json:     CIパイプライン向けJSON（exit code = 問題数）

LLM UI Smells 8項目:
  1. 🔴 汎用パープル／グラデーション - #6366f1系の紫乱用
  2. 🟡 絵文字の過剰装飾 - 🚀✨💡等
  3. 🟡 点滅バッジ・疑似テレメトリ - LIVE/ACTIVE
  4. 🟢 等幅フォントのアイブロウ - 01 // OVERVIEW
  5. 🟡 過剰なカードネスト - 丸角影カードの入れ子
  6. 🔴 コンテキストリーク - 技術情報の露出
  7. 🟡 誇張マーケティングコピー - 劇的・革新的
  8. 🟢 「上品なAI」の罠 - クリーム背景＋セリフ体
`);
}

function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    showHelp();
    process.exit(0);
  }

  const useJson = args.includes('--json');
  const fileIndex = args.indexOf('--file');
  const dirIndex = args.indexOf('--dir');
  const useStdin = args.includes('--stdin');

  if (fileIndex !== -1 && args[fileIndex + 1]) {
    const filePath = args[fileIndex + 1];
    if (!existsSync(filePath)) {
      console.error(`Error: File not found: ${filePath}`);
      process.exit(1);
    }
    const code = readFileSync(filePath, 'utf-8');
    const result = scanSmells(code, filePath);
    if (useJson) {
      console.log(formatJson(result));
    } else {
      console.log(formatReport(result));
    }
    process.exit(result.totalFindings > 0 ? Math.min(result.totalFindings, 255) : 0);
  }

  if (dirIndex !== -1 && args[dirIndex + 1]) {
    const dirPath = args[dirIndex + 1];
    if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
      console.error(`Error: Directory not found: ${dirPath}`);
      process.exit(1);
    }
    const results = scanDirectory(dirPath);
    if (useJson) {
      console.log(formatJson(results));
    } else {
      console.log(formatReport(results));
    }
    const total = results.reduce((s, r) => s + r.totalFindings, 0);
    process.exit(total > 0 ? Math.min(total, 255) : 0);
  }

  if (useStdin) {
    const chunks = [];
    process.stdin.on('data', chunk => chunks.push(chunk));
    process.stdin.on('end', () => {
      const code = Buffer.concat(chunks).toString('utf-8');
      const result = scanSmells(code);
      if (useJson) {
        console.log(formatJson(result));
      } else {
        console.log(formatReport(result));
      }
      process.exit(result.totalFindings > 0 ? Math.min(result.totalFindings, 255) : 0);
    });
    return;
  }

  // Default: show help
  showHelp();
  process.exit(0);
}

if (process.argv[1]?.endsWith('llm-ui-smells-audit.mjs')) {
  main();
}
