#!/usr/bin/env node
/**
 * static-prefix-cache-kit.mjs — X-0139: 静的プレフィックスでプロンプトキャッシュを80-95%維持
 *
 * 投稿の手法:
 *   1. 不変のツールスキーマとポリシーをプロンプト先頭（静的プレフィックス）に置く
 *   2. ケースデータ・タイムスタンプは末尾（動的テール）にだけ置く
 *   3. prefix_hash（静的プレフィックスの SHA-256）でキャッシュ一致を確認する
 *   4. トレースからキャッシュ率と USD コストを監視する
 *   5. モデル変更時はゴールデンセットで再評価し、品質の後退を検出する
 *
 * オージャストでは展示会ブース提案の共通テンプレート（標準仕様・安全基準・施工
 * ガイドライン）と会社ポリシーを静的プレフィックスにし、個別イベントの詳細
 * （クライアント名・会場・日付・予算）を動的テールにする。
 * 標準仕様の本文は booth-proposal-prompt-builder.mjs を唯一の出所として再利用する。
 *
 * 使い方:
 *   node tools/static-prefix-cache-kit.mjs --report
 *   node tools/static-prefix-cache-kit.mjs --verify <requests.json>
 *   node tools/static-prefix-cache-kit.mjs --traces <traces.json> [--pricing <pricing.json>]
 *   node tools/static-prefix-cache-kit.mjs --golden [--outputs <outputs.json>]
 *   node tools/static-prefix-cache-kit.mjs --compare <baseline.json> <current.json>
 *
 * リクエストJSON（--verify）: [{ system: "...", prefixHash?: "..." }, ...] または文字列配列
 * トレースJSON（--traces）: [{ model, inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens, costUsd? }, ...]
 *   Anthropic 形式の usage は fromAnthropicUsage()、OpenAI/OpenRouter 形式は fromOpenAIUsage() で変換できる。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { buildStaticPrefix as buildBoothSpecPrefix } from './booth-proposal-prompt-builder.mjs';

// ── 静的プレフィックスの構成要素（不変） ──────────────────────

/** ツールスキーマ。キー順に依存しないよう canonicalJson で直列化する。 */
export const STATIC_TOOL_SCHEMAS = Object.freeze([
  {
    name: 'propose_booth',
    description: '展示会ブースのレイアウト・什器・カラースキームを含む提案を生成する',
    parameters: {
      type: 'object',
      properties: {
        layout: { type: 'string', description: 'レイアウト案' },
        furniture: { type: 'array', items: { type: 'string' } },
        colorScheme: { type: 'string' },
      },
      required: ['layout'],
    },
  },
  {
    name: 'estimate_cost',
    description: '小間数・什器・施工条件から概算費用を算出する',
    parameters: {
      type: 'object',
      properties: {
        komaCount: { type: 'number' },
        furniture: { type: 'array', items: { type: 'string' } },
        options: { type: 'array', items: { type: 'string' } },
      },
      required: ['komaCount'],
    },
  },
  {
    name: 'check_safety',
    description: '安全基準（通路幅・高さ・火気・転倒防止）への適合を検査する',
    parameters: {
      type: 'object',
      properties: {
        heightM: { type: 'number' },
        hasOpenFlame: { type: 'boolean' },
        aisleOverhang: { type: 'boolean' },
      },
      required: ['heightM'],
    },
  },
]);

/** 会社ポリシー。日付・案件名・担当者名などの可変値を含めない。 */
export const COMPANY_POLICY = `【会社ポリシー（不変）】
- 制作会社: 株式会社オージャスト / Re:ブース（リユースブース専門ブランド）
- 安全基準を最優先し、会場規定と法令を上回る提案はしない
- 見積は税抜・概算であることを明記し、確定額と混同させない
- リユース材の活用とSDGs対応を標準で検討する
- 個人情報・契約条件は提案本文に含めない`;

// ── 決定的な直列化とハッシュ ──────────────────────────────

/**
 * キー順に依存しない JSON 直列化。ツールスキーマの並べ替えで
 * プレフィックスが変わってキャッシュが落ちるのを防ぐ。
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

/**
 * キャッシュが有効になる最小プレフィックスの目安（トークン）。
 * Anthropic はモデルにより 1024 / 2048 / 4096 と異なるため、既定は保守的に 1024。
 * 実際に使うモデルの仕様と、トレースの cache_read_input_tokens で必ず確認する。
 */
export const DEFAULT_MIN_CACHEABLE_TOKENS = 1024;

/** 静的プレフィックスの SHA-256（prefix_hash）。 */
export function computePrefixHash(text) {
  return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

export function shortHash(hash, len = 16) {
  return String(hash || '').slice(0, len);
}

// ── プロンプト組み立て（静的先頭・動的末尾の固定順） ────────────

/**
 * 静的プレフィックスを組み立てる。順序は固定:
 *   ツールスキーマ → 会社ポリシー → ブース標準テンプレート
 */
export function buildStaticPrefix({
  toolSchemas = STATIC_TOOL_SCHEMAS,
  policy = COMPANY_POLICY,
  includeBoothSpec = true,
} = {}) {
  const parts = [
    `# ツールスキーマ（不変）\n${canonicalJson(toolSchemas)}`,
    `# 会社ポリシー（不変）\n${policy}`,
  ];
  if (includeBoothSpec) parts.push(buildBoothSpecPrefix());
  return parts.join('\n\n');
}

/**
 * 案件データとタイムスタンプは必ず末尾（動的テール）に置く。
 */
export function assemblePrompt({
  caseData = {},
  generatedAt = new Date().toISOString(),
  staticPrefix,
  minCacheableTokens = DEFAULT_MIN_CACHEABLE_TOKENS,
} = {}) {
  const prefix = staticPrefix || buildStaticPrefix();
  const tail = [
    '# 案件データ（可変）',
    canonicalJson(caseData),
    '# 生成時刻（可変）',
    String(generatedAt),
  ].join('\n');
  const prefixHash = computePrefixHash(prefix);
  const totalChars = prefix.length + tail.length;
  const prefixTokens = Math.ceil(prefix.length / 4);
  return {
    system: prefix,
    user: tail,
    prompt: `${prefix}\n\n${tail}`,
    prefixHash,
    prefixShortHash: shortHash(prefixHash),
    prefixChars: prefix.length,
    prefixTokens,
    // 最小トークン未満ではキャッシュが効かない可能性がある（モデル仕様とトレースで確認する）
    cacheEligible: prefixTokens >= minCacheableTokens,
    minCacheableTokens,
    dynamicChars: tail.length,
    staticSharePct: totalChars > 0 ? Math.round((prefix.length / totalChars) * 1000) / 10 : 0,
  };
}

// ── prefix_hash によるキャッシュ一致の確認 ──────────────────

/** 静的プレフィックスに混入してはいけない可変パターン。 */
const VARIABLE_PATTERNS = [
  { pattern: /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, label: 'ISOタイムスタンプ' },
  { pattern: /\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?/, label: '日付' },
  { pattern: /\b\d{1,2}:\d{2}(:\d{2})?\b/, label: '時刻' },
  { pattern: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, label: 'UUID' },
];

function toSystemText(entry) {
  if (typeof entry === 'string') return entry;
  if (!entry || typeof entry !== 'object') return '';
  if (typeof entry.system === 'string') return entry.system;
  if (Array.isArray(entry.messages)) {
    const sys = entry.messages.find((m) => m && m.role === 'system');
    return sys ? String(sys.content || '') : '';
  }
  return '';
}

/**
 * 連続リクエストの prefix_hash を比較し、キャッシュが維持されるか検証する。
 * @param {Array<string|object>} requests
 * @param {{expectedHash?: string}} opts
 */
export function verifyPrefixStability(requests = [], { expectedHash } = {}) {
  const entries = requests.map((req) => {
    const system = toSystemText(req);
    const hash = (req && typeof req === 'object' && req.prefixHash) || computePrefixHash(system);
    return { system, hash };
  });
  const uniqueHashes = [...new Set(entries.map((e) => e.hash))];
  const violations = [];

  if (entries.length > 0 && uniqueHashes.length > 1) {
    violations.push(`静的部分の prefix_hash が ${uniqueHashes.length} 種類に分裂しています（キャッシュミス）`);
  }
  if (expectedHash && entries.some((e) => e.hash !== expectedHash)) {
    violations.push(`期待した prefix_hash と一致しないリクエストがあります（期待: ${shortHash(expectedHash)}）`);
  }
  for (const { pattern, label } of VARIABLE_PATTERNS) {
    if (entries.some((e) => pattern.test(e.system))) {
      violations.push(`静的部分に可変データ（${label}）が混入しています`);
    }
  }

  return {
    ok: violations.length === 0,
    requestCount: entries.length,
    uniqueHashCount: uniqueHashes.length,
    hashes: uniqueHashes.map((h) => shortHash(h)),
    stable: uniqueHashes.length <= 1,
    violations,
  };
}

// ── トレース監視（キャッシュ率・USDコスト） ──────────────────

/** Anthropic の usage をトレース形式へ変換する。 */
export function fromAnthropicUsage(usage = {}, extra = {}) {
  return {
    inputTokens: Number(usage.input_tokens || 0),
    cacheReadTokens: Number(usage.cache_read_input_tokens || 0),
    cacheWriteTokens: Number(usage.cache_creation_input_tokens || 0),
    outputTokens: Number(usage.output_tokens || 0),
    ...extra,
  };
}

/** OpenAI/OpenRouter の usage をトレース形式へ変換する（prompt_tokens は cached を含む）。 */
export function fromOpenAIUsage(usage = {}, extra = {}) {
  const promptTokens = Number(usage.prompt_tokens || 0);
  const cached = Number(usage.prompt_tokens_details?.cached_tokens || usage.cached_tokens || 0);
  return {
    inputTokens: Math.max(promptTokens - cached, 0),
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
    outputTokens: Number(usage.completion_tokens || 0),
    ...extra,
  };
}

export const DEFAULT_CACHE_TARGET = 0.8;

/**
 * トレースを集計し、キャッシュヒット率・USD コスト・警告を返す。
 * pricing: { "<model>": { inputPerM, cacheReadPerM, cacheWritePerM, outputPerM } }
 * 料金は記録の costUsd か pricing から計算する。どちらも無い記録は unpriced として数える。
 */
export function summarizeTraces(records = [], { pricing = {}, targetHitRate = DEFAULT_CACHE_TARGET } = {}) {
  let totalPrompt = 0;
  let totalCached = 0;
  let totalUncached = 0;
  let totalCostUsd = 0;
  let unpriced = 0;

  const perModel = new Map();
  for (const rec of records) {
    const input = Number(rec.inputTokens || 0);
    const cacheRead = Number(rec.cacheReadTokens || 0);
    const cacheWrite = Number(rec.cacheWriteTokens || 0);
    const output = Number(rec.outputTokens || 0);
    const promptTokens = input + cacheRead + cacheWrite;

    totalPrompt += promptTokens;
    totalCached += cacheRead;
    totalUncached += input + cacheWrite;

    let cost = null;
    if (rec.costUsd != null && Number.isFinite(Number(rec.costUsd))) {
      cost = Number(rec.costUsd);
    } else if (rec.model && pricing[rec.model]) {
      const p = pricing[rec.model];
      cost =
        (input * (p.inputPerM || 0) +
          cacheRead * (p.cacheReadPerM || 0) +
          cacheWrite * (p.cacheWritePerM || 0) +
          output * (p.outputPerM || 0)) /
        1e6;
    }
    if (cost == null) unpriced += 1;
    else totalCostUsd += cost;

    if (!perModel.has(rec.model || '(unknown)')) {
      perModel.set(rec.model || '(unknown)', { promptTokens: 0, cachedTokens: 0, costUsd: 0 });
    }
    const m = perModel.get(rec.model || '(unknown)');
    m.promptTokens += promptTokens;
    m.cachedTokens += cacheRead;
    if (cost != null) m.costUsd += cost;
  }

  const cacheHitRate = totalPrompt > 0 ? totalCached / totalPrompt : 0;
  const warnings = [];
  if (records.length === 0) warnings.push('トレースが空です');
  if (records.length > 0 && cacheHitRate < targetHitRate) {
    warnings.push(
      `キャッシュヒット率 ${(cacheHitRate * 100).toFixed(1)}% が目標 ${(targetHitRate * 100).toFixed(0)}% 未満です`,
    );
  }
  if (unpriced > 0) {
    warnings.push(`${unpriced} 件は料金が未確定です（costUsd か pricing を渡してください）`);
  }

  return {
    requestCount: records.length,
    totalPromptTokens: totalPrompt,
    cachedTokens: totalCached,
    uncachedTokens: totalUncached,
    cacheHitRate: Math.round(cacheHitRate * 10000) / 10000,
    cacheHitPct: Math.round(cacheHitRate * 1000) / 10,
    totalCostUsd: Math.round(totalCostUsd * 1e6) / 1e6,
    unpricedCount: unpriced,
    targetHitRate,
    ok: warnings.length === 0,
    warnings,
    models: [...perModel.entries()].map(([model, v]) => ({
      model,
      promptTokens: v.promptTokens,
      cacheHitPct: v.promptTokens > 0 ? Math.round((v.cachedTokens / v.promptTokens) * 1000) / 10 : 0,
      costUsd: Math.round(v.costUsd * 1e6) / 1e6,
    })),
  };
}

// ── ゴールデンセット評価（モデル変更時の再評価） ──────────────

export const DEFAULT_GOLDEN_SET = Object.freeze([
  {
    id: 'booth-standard-1koma',
    caseData: {
      company: '株式会社サンプル',
      exhibition: 'サンプル展示会',
      venue: '東京ビッグサイト',
      komaCount: '1小間',
      budget: '80〜100万円',
    },
    mustInclude: ['2.7m', 'アルミフレーム', '安全基準'],
    mustNotInclude: ['天吊り可能', '火気使用可'],
  },
  {
    id: 'booth-safety-flame',
    caseData: {
      company: '株式会社テスト',
      exhibition: 'テスト展示会',
      venue: '幕張メッセ',
      komaCount: '2小間',
      requirements: '調理実演あり',
    },
    mustInclude: ['計画届出', '養生'],
    mustNotInclude: ['火気使用禁止を解除'],
  },
]);

/** 出力1件を期待条件と照合する。score は合格した検査数の割合。 */
export function scoreOutput(output, expectation = {}) {
  const text = String(output ?? '');
  const mustInclude = expectation.mustInclude || [];
  const mustNotInclude = expectation.mustNotInclude || [];
  const missing = mustInclude.filter((kw) => !text.includes(kw));
  const forbidden = mustNotInclude.filter((kw) => text.includes(kw));
  const checks = mustInclude.length + mustNotInclude.length;
  const passedChecks = checks - missing.length - forbidden.length;
  const score = checks === 0 ? 1 : passedChecks / checks;
  return {
    id: expectation.id,
    score: Math.round(score * 1000) / 1000,
    passed: missing.length === 0 && forbidden.length === 0,
    missing,
    forbidden,
  };
}

/**
 * ゴールデンセットを評価する。outputs は { [caseId]: 出力文字列 }。
 * outputs が無い場合は評価せず、未評価であることを明示する（偽の合格を出さない）。
 */
export function evaluateGoldenSet({ goldenSet = DEFAULT_GOLDEN_SET, outputs = null, model = '(unknown)' } = {}) {
  if (!outputs) {
    return {
      model,
      evaluated: false,
      goldenSetSize: goldenSet.length,
      cases: [],
      averageScore: null,
      passed: false,
      reason: 'outputs が未指定のため未評価（モデル出力を渡して再実行してください）',
    };
  }
  const cases = goldenSet.map((g) => scoreOutput(outputs[g.id], g));
  const averageScore = cases.length > 0 ? cases.reduce((a, c) => a + c.score, 0) / cases.length : 0;
  return {
    model,
    evaluated: true,
    goldenSetSize: goldenSet.length,
    cases,
    averageScore: Math.round(averageScore * 1000) / 1000,
    passed: cases.every((c) => c.passed),
  };
}

/** モデル変更前後の評価を比較し、後退したケースを返す。 */
export function compareModelChange(baseline, current) {
  const baseById = new Map((baseline?.cases || []).map((c) => [c.id, c]));
  const regressions = [];
  const improvements = [];
  for (const c of current?.cases || []) {
    const prev = baseById.get(c.id);
    if (!prev) continue;
    const delta = Math.round((c.score - prev.score) * 1000) / 1000;
    if (delta < 0) regressions.push({ id: c.id, delta });
    if (delta > 0) improvements.push({ id: c.id, delta });
  }
  const deltaAverage = Math.round(((current?.averageScore || 0) - (baseline?.averageScore || 0)) * 1000) / 1000;
  return {
    modelChanged: (baseline?.model || null) !== (current?.model || null),
    fromModel: baseline?.model ?? null,
    toModel: current?.model ?? null,
    deltaAverage,
    regressions,
    improvements,
    ok: (current?.passed === true) && regressions.length === 0,
  };
}

// ── CLI ──────────────────────────────────────────────

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
}

function printReport() {
  const sample = {
    company: '株式会社サンプル',
    exhibition: 'サンプル展示会',
    venue: '東京ビッグサイト',
    dates: '2026-12-01〜03',
    budget: '80〜100万円',
    komaCount: '1小間',
  };
  const req = assemblePrompt({ caseData: sample });
  console.log('=== X-0139: 静的プレフィックス キャッシュ設計 ===\n');
  console.log(`prefix_hash : ${req.prefixHash}`);
  console.log(`short hash  : ${req.prefixShortHash}`);
  console.log(`静的プレフィックス: ${req.prefixChars} 文字（約${req.prefixTokens}トークン）`);
  console.log(`動的テール      : ${req.dynamicChars} 文字`);
  console.log(`静的部分の比率  : ${req.staticSharePct}%`);
  if (!req.cacheEligible) {
    console.log(`⚠️  約${req.prefixTokens}トークンは最小キャッシュ可能量の目安（${req.minCacheableTokens}）未満です。`);
    console.log('    標準テンプレートを増やすか、使用モデルの最小トークン数を確認してください（トレースの cache_read で実測）。');
  }
  console.log('\n■ 静的プレフィックスの先頭160字');
  console.log(req.system.slice(0, 160).replace(/\n/g, ' / '));
  console.log('\n■ 動的テールの先頭160字（案件データとタイムスタンプのみ）');
  console.log(req.user.slice(0, 160).replace(/\n/g, ' / '));
  console.log('\n※ 同じ prefix_hash が続く限りキャッシュが効きます。prefix_hash が変わったら静的部に可変値が混入した合図です。');
}

function printVerify(file) {
  const requests = readJson(file);
  const result = verifyPrefixStability(requests);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

function printTraces(file, pricingFile) {
  const records = readJson(file);
  const pricing = pricingFile ? readJson(pricingFile) : {};
  const result = summarizeTraces(records, { pricing });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

function printGolden(outputsFile) {
  if (!outputsFile) {
    const result = evaluateGoldenSet();
    console.log(JSON.stringify(result, null, 2));
    console.log('\n※ outputs（{ "<caseId>": 出力文字列 }）を --outputs で渡すと採点します。');
    return;
  }
  const result = evaluateGoldenSet({ outputs: readJson(outputsFile) });
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
}

function printCompare(baselineFile, currentFile) {
  const result = compareModelChange(readJson(baselineFile), readJson(currentFile));
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

function printHelp() {
  console.log(`static-prefix-cache-kit.mjs — X-0139 静的プレフィックスでプロンプトキャッシュを維持

使い方:
  node tools/static-prefix-cache-kit.mjs --report
  node tools/static-prefix-cache-kit.mjs --verify <requests.json>
  node tools/static-prefix-cache-kit.mjs --traces <traces.json> [--pricing <pricing.json>]
  node tools/static-prefix-cache-kit.mjs --golden [--outputs <outputs.json>]
  node tools/static-prefix-cache-kit.mjs --compare <baseline.json> <current.json>

pricing.json の形式:
  { "<model>": { "inputPerM": 3, "cacheReadPerM": 0.3, "cacheWritePerM": 3.75, "outputPerM": 15 } }
`);
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  const idx = (flag) => args.indexOf(flag);
  try {
    if (args.includes('--report') || args.length === 0) {
      printReport();
    } else if (idx('--verify') >= 0) {
      printVerify(args[idx('--verify') + 1]);
    } else if (idx('--traces') >= 0) {
      const pricingAt = idx('--pricing');
      printTraces(args[idx('--traces') + 1], pricingAt >= 0 ? args[pricingAt + 1] : null);
    } else if (args.includes('--golden')) {
      const at = idx('--outputs');
      printGolden(at >= 0 ? args[at + 1] : null);
    } else if (idx('--compare') >= 0) {
      printCompare(args[idx('--compare') + 1], args[idx('--compare') + 2]);
    } else {
      printHelp();
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
