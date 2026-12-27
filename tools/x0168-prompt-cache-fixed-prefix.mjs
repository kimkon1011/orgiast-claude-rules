#!/usr/bin/env node
// tools/x0168-prompt-cache-fixed-prefix.mjs
// X-0168 プロンプトキャッシュ先頭固定でコスト11倍抑制
// システムプロンプトの構造を分析し、固定prefix/可変suffixを分類、
// キャッシュ節約見積を提供するCLIツール。
//
// 使い方:
//   node tools/x0168-prompt-cache-fixed-prefix.mjs <prompt-file> [options]
//   node tools/x0168-prompt-cache-fixed-prefix.mjs --estimate-only --prefix <text> --suffix <text>
//   node tools/x0168-prompt-cache-fixed-prefix.mjs --validate-prefix <prefix-text>

import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

// ---------- 定数 ----------

// Anthropic Opus 5.5 単価 (2026-12 時点、USD per MTok)
const RATES = {
  input: 15,          // $15/MTok 入力
  cacheRead: 1.5,     // $1.50/MTok キャッシュ読み取り (90%割引)
  cacheWrite: 18.75,  // $18.75/MTok キャッシュ書き込み (25%割増)
  output: 60,         // $60/MTok 出力
};

const USD_TO_JPY = 150; // 換算レート

// 変数パターン正規表現
const PATTERNS = {
  templateVar: /\$\{[^}]+\}/g,          // ${variableName}
  datePattern: /\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g,  // 2026-12-17
  timePattern: /\b\d{1,2}:\d{2}(:\d{2})?\b/g,       // 14:30
  dateTimeISO: /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/g, // ISO 8601
  jsDateNew: /\bnew\s+Date\s*\(/g,      // new Date(...)
  jsToISO: /\.toISOString\s*\(/g,       // .toISOString()
  jsToLocale: /\.toLocale(?:Date|Time)String\s*\(/g, // .toLocaleString()
  dateFns: /\bformat\s*\([^)]*,\s*['"]/g, // date-fns format()
  momentPattern: /\bmoment\s*\(/g,       // moment()
  dayjsPattern: /\bdayjs\s*\(/g,        // dayjs()
};

// ---------- 構造分析 ----------

/**
 * プロンプトテキストをセクションに分割し、各セクションの安定性を分析する。
 * @param {string} text - 分析するプロンプトテキスト
 * @returns {Array<{title: string, content: string, tokens: number, isStable: boolean, dynamicPatterns: string[], startLine: number}>}
 */
export function analyzePrompt(text) {
  if (!text || typeof text !== 'string') return [];

  const lines = text.split('\n');
  const sections = [];
  let currentTitle = '(先頭)';
  let currentLines = [];
  let currentStartLine = 1;

  // 見出しで分割 (Markdown見出し)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headingMatch = line.match(/^#{1,6}\s+(.+)/);
    if (headingMatch) {
      if (currentLines.length > 0) {
        // 前のセクションを保存
        sections.push({
          title: currentTitle,
          content: currentLines.join('\n'),
          tokens: estimateTokens(currentLines.join('\n')),
          startLine: currentStartLine,
        });
      }
      currentTitle = headingMatch[1].trim();
      currentLines = [];
      currentStartLine = i + 1;
    }
    currentLines.push(line);
  }
  // 最後のセクション
  if (currentLines.length > 0) {
    sections.push({
      title: currentTitle,
      content: currentLines.join('\n'),
      tokens: estimateTokens(currentLines.join('\n')),
      startLine: currentStartLine,
    });
  }

  // 各セクションの安定性を分析
  return sections.map((sec) => {
    const patterns = findDynamicPatterns(sec.content);
    const stableRatio = computeStableRatio(sec.content);
    return {
      ...sec,
      isStable: patterns.length === 0 && stableRatio > 0.9,
      dynamicPatterns: patterns,
      stableRatio,
    };
  });
}

/**
 * テキスト内の動的パターンを検出する。
 * @param {string} text
 * @returns {string[]} 検出されたパターン名の配列
 */
export function findDynamicPatterns(text) {
  const found = [];
  for (const [name, re] of Object.entries(PATTERNS)) {
    re.lastIndex = 0;
    if (re.test(text)) {
      found.push(name);
    }
  }
  return found;
}

/**
 * テキストの安定比率を計算する (動的でない文字数の割合)。
 * @param {string} text
 * @returns {number} 0.0〜1.0
 */
export function computeStableRatio(text) {
  if (!text || text.length === 0) return 1.0;

  let dynamicChars = 0;
  let remaining = text;

  // ${...} テンプレート変数を除去
  remaining = remaining.replace(/\$\{[^}]+\}/g, (m) => { dynamicChars += m.length; return ''; });

  // 日付パターンを除去
  remaining = remaining.replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, (m) => { dynamicChars += m.length; return ''; });

  // 時刻パターンを除去
  remaining = remaining.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, (m) => { dynamicChars += m.length; return ''; });

  // ISO 8601 を除去
  remaining = remaining.replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[^ ]*/g, (m) => { dynamicChars += m.length; return ''; });

  const totalChars = text.length;
  return totalChars > 0 ? (totalChars - dynamicChars) / totalChars : 1.0;
}

/**
 * テキストの推定トークン数を計算する (4文字≒1トークンの概算)。
 * @param {string} text
 * @returns {number}
 */
export function estimateTokens(text) {
  if (!text || typeof text !== 'string') return 0;
  // 日本語: 約2文字/token、英語: 約4文字/token の混合概算
  // 簡易的に 3文字/token で近似
  return Math.ceil(text.length / 3);
}

/**
 * プロンプトを固定prefixと可変suffixに分割する推奨構成を提案する。
 * @param {Array} sections - analyzePrompt() の戻り値
 * @returns {{prefix: string, suffix: string, prefixTokens: number, suffixTokens: number, sections: {stable: Array, dynamic: Array}}}
 */
export function suggestRecomposition(sections) {
  if (!sections || sections.length === 0) {
    return { prefix: '', suffix: '', prefixTokens: 0, suffixTokens: 0, sections: { stable: [], dynamic: [] } };
  }

  const stable = [];
  const dynamic = [];

  for (const sec of sections) {
    if (sec.isStable) {
      stable.push(sec);
    } else {
      dynamic.push(sec);
    }
  }

  const prefix = stable.map((s) => s.content).join('\n');
  const suffix = dynamic.map((s) => s.content).join('\n');
  const prefixTokens = estimateTokens(prefix);
  const suffixTokens = estimateTokens(suffix);

  return { prefix, suffix, prefixTokens, suffixTokens, sections: { stable, dynamic } };
}

// ---------- キャッシュ節約見積 ----------

/**
 * キャッシュ節約を見積もる。
 * @param {object} options
 * @param {number} options.prefixTokens - 固定prefixの推定トークン数
 * @param {number} options.suffixTokens - 可変suffixの推定トークン数
 * @param {number} options.numCalls - 送信回数 (既定: 20)
 * @param {number} options.outputTokens - 出力トークン数/回 (既定: 1000)
 * @returns {object} 見積結果
 */
export function estimateCacheSavings({ prefixTokens, suffixTokens, numCalls = 20, outputTokens = 1000 } = {}) {
  if (prefixTokens + suffixTokens === 0) {
    return {
      withCache: 0, withoutCache: 0, savings: 0, savingsPercent: 0,
      hitRate: 0, details: {},
    };
  }

  const totalInputPerCall = prefixTokens + suffixTokens;

  // キャッシュ無し (prefix が毎回変動 → 毎回フル入力 + キャッシュ書き込み)
  const noCacheInputCost = totalInputPerCall * numCalls * RATES.input / 1e6;
  const noCacheWriteCost = totalInputPerCall * 1 * RATES.cacheWrite / 1e6; // 初回のみ書き込み相当
  const noCacheOutputCost = outputTokens * numCalls * RATES.output / 1e6;
  const withoutCache = noCacheInputCost + noCacheWriteCost + noCacheOutputCost;

  // キャッシュ有り (prefix 固定 → 初回書き込み + 2回目以降ヒット)
  const hitRate = Math.min(prefixTokens / Math.max(totalInputPerCall, 1) * 0.95, 0.95);
  const cacheWriteTokens = totalInputPerCall; // 初回書き込み
  const cacheReadCalls = Math.max(0, numCalls - 1);
  const cacheReadTokens = prefixTokens * cacheReadCalls; // prefix部分のみヒット
  const freshInputTokens = suffixTokens * numCalls; // suffixは毎回フル入力

  const withCacheInputCost = freshInputTokens * RATES.input / 1e6;
  const withCacheReadCost = cacheReadTokens * RATES.cacheRead / 1e6;
  const withCacheWriteCost = cacheWriteTokens * RATES.cacheWrite / 1e6;
  const withCacheOutputCost = outputTokens * numCalls * RATES.output / 1e6;
  const withCache = withCacheInputCost + withCacheReadCost + withCacheWriteCost + withCacheOutputCost;

  const savings = withoutCache - withCache;
  const savingsPercent = withoutCache > 0 ? (savings / withoutCache) * 100 : 0;

  // 円換算
  const withoutCacheJPY = withoutCache * USD_TO_JPY;
  const withCacheJPY = withCache * USD_TO_JPY;
  const savingsJPY = savings * USD_TO_JPY;

  return {
    withCache: Math.round(withCacheJPY),
    withoutCache: Math.round(withoutCacheJPY),
    savings: Math.round(savingsJPY),
    savingsPercent: Math.round(savingsPercent),
    hitRate: Math.round(hitRate * 100),
    details: {
      prefixTokens,
      suffixTokens,
      totalTokensPerCall: totalInputPerCall,
      numCalls,
      outputTokens,
      cacheReadCalls,
      freshInputPerCall: suffixTokens,
    },
  };
}

// ---------- 安定性検証 ----------

/**
 * 指定されたprefixテキストが固定 (安定) か検証する。
 * @param {string} prefixText
 * @returns {{isStable: boolean, warnings: string[], stableRatio: number}}
 */
export function validatePrefix(prefixText) {
  if (!prefixText || prefixText.length === 0) {
    return { isStable: true, warnings: ['prefixが空です'], stableRatio: 1.0 };
  }

  const patterns = findDynamicPatterns(prefixText);
  const stableRatio = computeStableRatio(prefixText);
  const warnings = [];

  if (patterns.includes('templateVar')) {
    warnings.push(`テンプレート変数 (\${...}) がprefixに含まれています。末尾へ移動してください。`);
  }
  if (patterns.includes('datePattern')) {
    warnings.push(`日付リテラル (YYYY-MM-DD) がprefixに含まれています。末尾へ移動してください。`);
  }
  if (patterns.includes('timePattern')) {
    warnings.push(`時刻リテラル (HH:MM) がprefixに含まれています。末尾へ移動してください。`);
  }
  if (patterns.includes('jsDateNew')) {
    warnings.push(`new Date() がprefixに含まれています。末尾へ移動してください。`);
  }
  if (patterns.includes('jsToISO')) {
    warnings.push(`.toISOString() がprefixに含まれています。末尾へ移動してください。`);
  }
  if (patterns.includes('jsToLocale')) {
    warnings.push(`日付フォーマットメソッドがprefixに含まれています。末尾へ移動してください。`);
  }

  if (stableRatio < 0.9) {
    warnings.push(`安定比率が ${(stableRatio * 100).toFixed(0)}% と低いです。固定テキストの割合を増やしてください。`);
  }

  return {
    isStable: warnings.length === 0,
    warnings,
    stableRatio,
  };
}

// ---------- レポート生成 ----------

/**
 * 分析結果をテキストレポートとして整形する。
 * @param {object} result - 分析結果
 * @returns {string} 整形されたテキスト
 */
export function formatReport(result) {
  const { analysis, recomposition, savings, validation } = result;
  const lines = [];

  lines.push('=== プロンプトキャッシュ構造分析 ===\n');

  if (analysis && analysis.length > 0) {
    const totalTokens = analysis.reduce((s, sec) => s + sec.tokens, 0);
    lines.push(`📊 推定プロンプトサイズ: ${totalTokens.toLocaleString()} トークン\n`);

    if (recomposition) {
      const { stable, dynamic } = recomposition.sections;
      lines.push(`🔹 固定 prefix 候補 (${recomposition.prefixTokens.toLocaleString()} トークン / ${totalTokens > 0 ? ((recomposition.prefixTokens / totalTokens) * 100).toFixed(1) : 0}%)`);
      for (const sec of stable) {
        lines.push(`  ✓ ${sec.title} (${sec.tokens.toLocaleString()} tokens) — 安定`);
      }

      lines.push(`\n🔸 可変 suffix (${recomposition.suffixTokens.toLocaleString()} トークン / ${totalTokens > 0 ? ((recomposition.suffixTokens / totalTokens) * 100).toFixed(1) : 0}%)`);
      for (const sec of dynamic) {
        const warns = sec.dynamicPatterns.map((p) => {
          const labels = { templateVar: '${...}', datePattern: '日付', timePattern: '時刻', dateTimeISO: 'ISO日時', jsDateNew: 'new Date()', jsToISO: '.toISOString()', jsToLocale: '日付フォーマット', dateFns: 'date-fns', momentPattern: 'moment()', dayjsPattern: 'dayjs()' };
          return labels[p] || p;
        });
        lines.push(`  ⚠ ${sec.title} — ${warns.join(', ')} → 末尾へ移動推奨`);
      }
    }
  }

  if (savings) {
    lines.push(`\n💰 キャッシュ節約見積 (${savings.details.numCalls}回送信想定)`);
    lines.push(`  固定prefix無し: 約 ${savings.withoutCache.toLocaleString()} 円 (毎回キャッシュミス)`);
    lines.push(`  固定prefix有り: 約 ${savings.withCache.toLocaleString()} 円 (キャッシュヒット率 ${savings.hitRate}%)`);
    lines.push(`  節約額: 約 ${savings.savings.toLocaleString()} 円 / ${savings.savingsPercent}%削減`);
  }

  if (validation && validation.warnings.length > 0) {
    lines.push(`\n⚠️ prefix検証警告 (${validation.warnings.length}件):`);
    for (const w of validation.warnings) {
      lines.push(`  • ${w}`);
    }
  }

  if (recomposition && recomposition.suffix.trim()) {
    lines.push(`\n💡 推奨: 可変セクションをプロンプト末尾に移動してください`);
  }

  return lines.join('\n');
}

// ---------- CLI ----------

export function parseArgs(argv) {
  const opts = {
    file: null,
    json: false,
    estimateOnly: false,
    validatePrefix: null,
    prefix: '',
    suffix: '',
    numCalls: 20,
    output: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--json':
        opts.json = true;
        break;
      case '--estimate-only':
        opts.estimateOnly = true;
        break;
      case '--validate-prefix':
        opts.validatePrefix = i + 1 < argv.length ? argv[++i] : '';
        break;
      case '--prefix':
        opts.prefix = i + 1 < argv.length ? argv[++i] : '';
        break;
      case '--suffix':
        opts.suffix = i + 1 < argv.length ? argv[++i] : '';
        break;
      case '--num-calls': {
        const n = parseInt(argv[i + 1] ?? '', 10);
        if (Number.isFinite(n)) { opts.numCalls = n; i++; }
        break;
      }
      case '--output':
        opts.output = i + 1 < argv.length ? argv[++i] : null;
        break;
      case '--help':
        opts.help = true;
        break;
      default:
        if (!a.startsWith('--') && !opts.file) {
          opts.file = a;
        }
        break;
    }
  }

  return opts;
}

function printUsage(stream) {
  stream.write(
    [
      '使い方: node tools/x0168-prompt-cache-fixed-prefix.mjs <prompt-file> [options]',
      '',
      '  システムプロンプトの構造を分析し、固定prefixと可変suffixを分類、',
      '  キャッシュ節約見積を提供する。',
      '',
      '  <prompt-file>          分析するプロンプトファイルのパス',
      '',
      '  --json                 機械可読 JSON で出力',
      '  --estimate-only        キャッシュ節約見積のみ計算',
      '  --validate-prefix <txt> 指定テキストが固定prefixとして適格か検証',
      '  --prefix <text>        固定prefixテキスト (estimate-only時)',
      '  --suffix <text>        可変suffixテキスト (estimate-only時)',
      '  --num-calls N          想定送信回数 (既定: 20)',
      '  --output <path>        分析レポートの出力先 (省略時はstdout)',
      '  --help                 このヘルプを表示して終了',
      '',
    ].join('\n'),
  );
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    printUsage(process.stdout);
    return 0;
  }

  let result = {};

  // --validate-prefix モード
  if (opts.validatePrefix !== null) {
    const validation = validatePrefix(opts.validatePrefix);
    result = { validation };
    if (opts.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      process.stdout.write(formatReport(result) + '\n');
    }
    return validation.isStable ? 0 : 1;
  }

  // --estimate-only モード
  if (opts.estimateOnly) {
    const prefixTokens = estimateTokens(opts.prefix);
    const suffixTokens = estimateTokens(opts.suffix);
    const savings = estimateCacheSavings({ prefixTokens, suffixTokens, numCalls: opts.numCalls });
    result = { savings, recomposition: { prefixTokens, suffixTokens } };
    if (opts.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      process.stdout.write(formatReport(result) + '\n');
    }
    return 0;
  }

  // ファイル分析モード
  if (!opts.file) {
    process.stderr.write('エラー: プロンプトファイルを指定してください (--help で使い方を表示)\n');
    return 1;
  }

  let text;
  try {
    text = fs.readFileSync(opts.file, 'utf8');
  } catch (err) {
    process.stderr.write(`エラー: ファイル "${opts.file}" を読み込めません: ${err.message}\n`);
    return 1;
  }

  const analysis = analyzePrompt(text);
  const recomposition = suggestRecomposition(analysis);
  const prefixText = recomposition.prefix;
  const validation = validatePrefix(prefixText);
  const savings = estimateCacheSavings({ prefixTokens: recomposition.prefixTokens, suffixTokens: recomposition.suffixTokens, numCalls: opts.numCalls });

  result = { analysis, recomposition, savings, validation };

  if (opts.json) {
    const output = JSON.stringify(result, null, 2);
    if (opts.output) {
      fs.writeFileSync(opts.output, output, 'utf8');
    } else {
      process.stdout.write(output + '\n');
    }
  } else {
    const report = formatReport(result);
    if (opts.output) {
      fs.writeFileSync(opts.output, report, 'utf8');
    } else {
      process.stdout.write(report + '\n');
    }
  }

  return validation.isStable ? 0 : 1;
}

// 直接実行
if (isEntry(import.meta.url)) {
  process.exitCode = main();
}