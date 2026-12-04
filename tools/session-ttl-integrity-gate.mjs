#!/usr/bin/env node
/**
 * セッションTTL・モデル整合性ゲート（X-0021）
 *
 * 検出:
 * 1. セッションJSONLログからモデル切替の検出（同一セッション内でモデルが変わったか）
 * 2. セッション開始時のTTL設定の妥当性検証
 * 3. 同一セッション内でのTTL変更検出
 *
 * 使用方法:
 *   node tools/session-ttl-integrity-gate.mjs --session-log <path-to-jsonl>
 *   node tools/session-ttl-integrity-gate.mjs --check-ttl <ttl-seconds> --expected-min <seconds>
 *   node tools/session-ttl-integrity-gate.mjs --session-log <path> --json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

export const GATE_CONTRACT = {
  name: 'session-ttl-integrity-gate',
  remedies: [
    { kind: 'repo-file', ref: 'rules/session-ttl-integrity.md', section: 'session-ttl-integrity' },
  ],
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

/**
 * JSONLの1行をパースする（空行・コメント行をスキップ）
 * @param {string} line
 * @returns {object|null}
 */
function parseJsonlLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

/**
 * JSONLファイルから全レコードを読み込む
 * @param {string} filePath
 * @returns {object[]}
 */
export function readJsonl(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const text = fs.readFileSync(filePath, 'utf8');
  return text.split(/\r?\n/).map(parseJsonlLine).filter(Boolean);
}

/**
 * モデル名の正規化（エイリアスを統一）
 * @param {string} model
 * @returns {string}
 */
export function normalizeModel(model) {
  if (!model) return '';
  const m = String(model).toLowerCase().trim();
  // Anthropic models (version-specific patterns first, before generic Claude matches)
  if (/opus/.test(m) && /5[\s.\-]?5/.test(m)) return 'opus-5.5';
  if (/sonnet/.test(m) && /5[\s.\-]?5/.test(m)) return 'sonnet-5.5';
  if (/haiku/.test(m) && /5[\s.\-]?5/.test(m)) return 'haiku-5.5';
  if (/fable/.test(m) && /5[\s.\-]?2/.test(m)) return 'fable-5.2';
  // Generic Anthropic
  if (/claude/.test(m) && /opus/.test(m)) return 'claude-opus';
  if (/claude/.test(m) && /sonnet/.test(m)) return 'claude-sonnet';
  if (/claude/.test(m) && /haiku/.test(m)) return 'claude-haiku';
  // DeepSeek
  if (/deepseek/.test(m) && /v4/.test(m)) return 'deepseek-v4';
  if (/deepseek/.test(m)) return 'deepseek';
  // Gemini
  if (/gemini/.test(m) && /flash/.test(m)) return 'gemini-flash';
  if (/gemini/.test(m)) return 'gemini';
  // Others
  if (/gpt/.test(m) && /oss/.test(m)) return 'gpt-oss';
  if (/kimi/.test(m)) return 'kimi';
  if (/glm/.test(m)) return 'glm';
  if (/grok/.test(m)) return 'grok';
  if (/codex/.test(m)) return 'codex';
  // Keep original if unknown
  return m;
}

/**
 * JSONLレコードからモデル名を抽出する
 * @param {object} record
 * @returns {string|null}
 */
export function extractModel(record) {
  if (!record) return null;
  // Common fields across different JSONL formats
  return record.model
    || record.model_name
    || record.provider_model
    || (record.metadata?.model)
    || (record.response?.model)
    || null;
}

/**
 * JSONLレコードからTTL/キャッシュ寿命に関する情報を抽出する
 * @param {object} record
 * @returns {{ ttl: number|null, type: string }|null}
 */
export function extractTtlInfo(record) {
  if (!record) return null;
  // Direct TTL field
  if (record.ttl != null) {
    return { ttl: Number(record.ttl), type: 'ttl' };
  }
  // Cache control
  if (record.cache_control?.ttl != null) {
    return { ttl: Number(record.cache_control.ttl), type: 'cache_control.ttl' };
  }
  // max_age
  if (record.max_age != null) {
    return { ttl: Number(record.max_age), type: 'max_age' };
  }
  // Metadata
  if (record.metadata?.ttl != null) {
    return { ttl: Number(record.metadata.ttl), type: 'metadata.ttl' };
  }
  if (record.metadata?.cache_ttl != null) {
    return { ttl: Number(record.metadata.cache_ttl), type: 'metadata.cache_ttl' };
  }
  return null;
}

/**
 * JSONLレコードからタイムスタンプを抽出する
 * @param {object} record
 * @returns {number|null}
 */
export function extractTimestamp(record) {
  if (!record) return null;
  const raw = record.timestamp || record.ts || record.created_at || record.created
    || record.metadata?.timestamp || record.metadata?.ts
    || null;
  if (!raw) return null;
  const ms = typeof raw === 'number' ? raw : Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * セッションJSONLからモデル切替を検出する
 * @param {object[]} records - JSONLレコードの配列
 * @returns {{ switched: boolean, models: string[], transitions: { from: string, to: string, at: number|null }[] }}
 */
export function detectModelSwitches(records) {
  const models = [];
  const transitions = [];
  let previous = null;
  let previousTs = null;

  for (const record of records) {
    const model = normalizeModel(extractModel(record));
    if (!model) continue;

    if (!models.includes(model)) models.push(model);

    if (previous != null && model !== previous) {
      transitions.push({
        from: previous,
        to: model,
        at: extractTimestamp(record) || previousTs,
      });
    }
    previous = model;
    previousTs = extractTimestamp(record) || previousTs;
  }

  return {
    switched: transitions.length > 0,
    models: [...new Set(models)],
    transitions,
  };
}

/**
 * セッションJSONLからTTL変更を検出する
 * @param {object[]} records
 * @returns {{ changed: boolean, ttls: { value: number, at: number|null }[], changes: { from: number, to: number, at: number|null }[] }}
 */
export function detectTtlChanges(records) {
  const ttls = [];
  const changes = [];
  let previous = null;
  let previousTs = null;

  for (const record of records) {
    const info = extractTtlInfo(record);
    if (!info) continue;

    const ts = extractTimestamp(record) || previousTs;
    ttls.push({ value: info.ttl, at: ts });

    if (previous != null && info.ttl !== previous) {
      changes.push({
        from: previous,
        to: info.ttl,
        at: ts,
      });
    }
    previous = info.ttl;
    previousTs = ts;
  }

  return {
    changed: changes.length > 0,
    ttls,
    changes,
  };
}

/**
 * TTL設定の妥当性を検証する
 * @param {number} ttlSeconds - 設定されているTTL（秒）
 * @param {number} expectedMinSeconds - 期待される最小TTL（秒）
 * @returns {{ valid: boolean, reason: string|null }}
 */
export function validateTtl(ttlSeconds, expectedMinSeconds = 300) {
  if (ttlSeconds == null || !Number.isFinite(ttlSeconds)) {
    return { valid: false, reason: 'TTLが未設定です' };
  }
  if (ttlSeconds < 60) {
    return { valid: false, reason: `TTLが短すぎます（${ttlSeconds}秒）。最低60秒必要です` };
  }
  if (ttlSeconds < expectedMinSeconds) {
    return { valid: false, reason: `TTLが期待値より短いです（現在: ${ttlSeconds}秒、期待: ${expectedMinSeconds}秒以上）` };
  }
  return { valid: true, reason: null };
}

/**
 * セッションログ全体を検査する
 * @param {string} jsonlPath - JSONLファイルのパス
 * @param {{ expectedMinTtl?: number }} [options]
 * @returns {{
 *   passed: boolean,
 *   modelSwitch: { switched: boolean, models: string[], transitions: object[] },
 *   ttlChange: { changed: boolean, ttls: object[], changes: object[] },
 *   ttlValidation: { valid: boolean, reason: string|null }|null,
 *   violations: string[],
 * }}
 */
export function inspectSessionLog(jsonlPath, options = {}) {
  const { expectedMinTtl } = options;
  const records = readJsonl(jsonlPath);
  const violations = [];

  const modelSwitch = detectModelSwitches(records);
  const ttlChange = detectTtlChanges(records);

  if (modelSwitch.switched) {
    for (const t of modelSwitch.transitions) {
      violations.push(
        `モデル切替を検出: ${t.from} → ${t.to}（${t.at ? new Date(t.at).toISOString() : '時刻不明'}）。同一セッション内でのモデル切替は禁止されています。新スレッドを開始してください。`,
      );
    }
  }

  if (ttlChange.changed) {
    for (const c of ttlChange.changes) {
      violations.push(
        `TTL変更を検出: ${c.from}秒 → ${c.to}秒（${c.at ? new Date(c.at).toISOString() : '時刻不明'}）。同一セッション内でのTTL変更は禁止されています。`,
      );
    }
  }

  // TTL検証（最初のTTL設定のみ）
  let ttlValidation = null;
  if (expectedMinTtl != null && ttlChange.ttls.length > 0) {
    const firstTtl = ttlChange.ttls[0].value;
    ttlValidation = validateTtl(firstTtl, expectedMinTtl);
    if (!ttlValidation.valid) {
      violations.push(ttlValidation.reason);
    }
  }

  return {
    passed: violations.length === 0,
    modelSwitch,
    ttlChange,
    ttlValidation,
    violations,
  };
}

function printReport(report) {
  const lines = ['# セッションTTL・モデル整合性レポート'];
  lines.push('');
  lines.push(`結果: ${report.passed ? '✅ 合格' : '❌ 違反あり'}`);
  lines.push('');

  if (report.modelSwitch.switched) {
    lines.push('## モデル切替');
    lines.push(`使用モデル: ${report.modelSwitch.models.join(', ')}`);
    for (const t of report.modelSwitch.transitions) {
      lines.push(`- ${t.from} → ${t.to}（${t.at ? new Date(t.at).toISOString() : '時刻不明'}）`);
    }
    lines.push('');
  }

  if (report.ttlChange.changed) {
    lines.push('## TTL変更');
    for (const c of report.ttlChange.changes) {
      lines.push(`- ${c.from}秒 → ${c.to}秒（${c.at ? new Date(c.at).toISOString() : '時刻不明'}）`);
    }
    lines.push('');
  }

  if (report.ttlValidation) {
    lines.push('## TTL検証');
    lines.push(`最初のTTL設定: ${report.ttlChange.ttls[0]?.value ?? '不明'}秒`);
    lines.push(`判定: ${report.ttlValidation.valid ? '✅ 適切' : '❌ ' + report.ttlValidation.reason}`);
    lines.push('');
  }

  if (report.violations.length > 0) {
    lines.push('## 違反一覧');
    for (const v of report.violations) {
      lines.push(`- ❌ ${v}`);
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('ルール: rules/session-ttl-integrity.md');
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = {
    sessionLog: null,
    checkTtl: null,
    expectedMin: 300,
    json: false,
    repoRoot: repoRoot,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--session-log') opts.sessionLog = argv[++i];
    else if (a === '--check-ttl') opts.checkTtl = Number(argv[++i]);
    else if (a === '--expected-min') opts.expectedMin = Number(argv[++i]);
    else if (a === '--json') opts.json = true;
    else if (a === '--repo-root') opts.repoRoot = argv[++i];
  }
  return opts;
}

export function main(argv = process.argv.slice(2), { print = console.log, exitImpl = process.exit } = {}) {
  const opts = parseArgs(argv);

  // --check-ttl のみのモード
  if (opts.checkTtl != null) {
    const result = validateTtl(opts.checkTtl, opts.expectedMin);
    if (opts.json) {
      print(JSON.stringify(result, null, 2));
    } else {
      print(`TTL: ${opts.checkTtl}秒 → ${result.valid ? '✅ 適切' : '❌ ' + result.reason}`);
    }
    exitImpl(result.valid ? 0 : 1);
    return result;
  }

  // --session-log モード
  if (opts.sessionLog) {
    const report = inspectSessionLog(opts.sessionLog, { expectedMinTtl: opts.expectedMin });
    if (opts.json) {
      print(JSON.stringify(report, null, 2));
    } else {
      print(printReport(report));
    }
    exitImpl(report.passed ? 0 : 1);
    return report;
  }

  // 引数なし → ヘルプ
  print(`使用方法:
  node tools/session-ttl-integrity-gate.mjs --session-log <path> [--expected-min <秒>] [--json]
  node tools/session-ttl-integrity-gate.mjs --check-ttl <秒> [--expected-min <秒>] [--json]

引数:
  --session-log <path>  セッションJSONLファイルを検査する
  --check-ttl <秒>      TTL値の単体検証
  --expected-min <秒>   期待する最小TTL（デフォルト: 300 = 5分）
  --json                JSON形式で出力する
`);
  return null;
}

if (isEntry(import.meta.url)) {
  main();
}