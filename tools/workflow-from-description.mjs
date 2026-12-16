#!/usr/bin/env node
/**
 * workflow-from-description.mjs
 *
 * X-0107: コードネイティブ再現可能自動化
 * ワークフローを1文で記述すると、構造化されたワークフローコードを生成する。
 * 既存の self-verify-workflow の実行エンジンと互換性のある出力。
 *
 * 使い方:
 *   node tools/workflow-from-description.mjs "展示会ブースの図面が更新されたら、部材リストを再生成する"
 *   node tools/workflow-from-description.mjs --file desc.txt
 *   node tools/workflow-from-description.mjs --stdin
 *   node tools/workflow-from-description.mjs "..." --json
 *   node tools/workflow-from-description.mjs "..." --run
 *   node tools/workflow-from-description.mjs --sample
 *
 * オプション:
 *   --json          JSON形式で出力
 *   --run           生成後、生成したワークフローを即時実行（self-verify-workflow互換）
 *   --file <path>   ファイルから記述を読み込む
 *   --stdin         標準入力から記述を読み込む
 *   --sample        サンプルワークフローを生成
 *   --out <path>    ワークフローファイルを指定パスに書き出す
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { isEntry } from './is-entry.mjs';

// ─── 型定義（JSDoc） ─────────────────────────────────────────────

/**
 * @typedef {Object} WorkflowStep
 * @property {string} id - ステップID（kebab-case）
 * @property {string} description - ステップの説明
 * @property {number} [maxRetries=3] - 最大リトライ回数
 * @property {number} [timeout=60] - タイムアウト（秒）
 * @property {string[]} [dependsOn] - 依存するステップID
 */

/**
 * @typedef {Object} WorkflowDefinition
 * @property {string} id - ワークフローID
 * @property {string} description - ワークフローの説明（元の1文）
 * @property {'schedule'|'event'|'manual'} triggerType - トリガータイプ
 * @property {string} [triggerDetail] - トリガーの詳細
 * @property {WorkflowStep[]} steps - ワークフローステップ
 * @property {number} [globalMaxRetries=3] - 全体の最大リトライ回数
 */

// ─── ワークフローパターン定義 ─────────────────────────────────

/**
 * ワークフローの記述からステップを抽出するルールベースパーサー。
 * 自然言語のパターンを認識して構造化する。
 */
const TRIGGER_PATTERNS = [
  { regex: /毎(週|日|月)(\S+)?(\d+)?(時|日)/, type: 'schedule' },
  { regex: /(\d+)時/, type: 'schedule' },
  { regex: /毎(週|日|月)/, type: 'schedule' },
  { regex: /更新(され|した)/, type: 'event' },
  { regex: /アップロード/, type: 'event' },
  { regex: /決定/, type: 'event' },
  { regex: /通知/, type: 'event' },
  { regex: /届い/, type: 'event' },
];

const ACTION_PATTERNS = [
  { keyword: '生成', description: 'データを生成' },
  { keyword: '更新', description: 'データを更新' },
  { keyword: '集計', description: 'データを集計' },
  { keyword: '照合', description: 'データを照合' },
  { keyword: '通知', description: '通知を送信' },
  { keyword: '作成', description: 'リソースを作成' },
  { keyword: '保存', description: 'データを保存' },
  { keyword: 'メール', description: 'メールを送信' },
  { keyword: '報告', description: 'レポートを作成' },
  { keyword: 'チェック', description: '状態をチェック' },
  { keyword: '確認', description: '状態を確認' },
  { keyword: '発注', description: '発注を実行' },
  { keyword: 'Slack', description: 'Slackに通知' },
];

// ─── コア関数 ──────────────────────────────────────────────────

/**
 * 1文の自然語言語からワークフロー定義を生成する
 * @param {string} description - ワークフローの説明（1文）
 * @returns {WorkflowDefinition}
 */
export function generateWorkflow(description) {
  const id = generateId(description);
  const triggerType = detectTriggerType(description);
  const triggerDetail = extractTriggerDetail(description, triggerType);
  const rawSteps = extractSteps(description);

  // 依存関係を自動設定（前のステップに依存）
  const steps = rawSteps.map((step, i) => ({
    ...step,
    dependsOn: i > 0 ? [rawSteps[i - 1].id] : undefined,
  }));

  return {
    id,
    description,
    triggerType,
    triggerDetail,
    steps,
    globalMaxRetries: 3,
  };
}

/**
 * ワークフロー定義から実行可能なワークフローコード（文字列）を生成する
 * @param {WorkflowDefinition} wf - ワークフロー定義
 * @returns {string} - 実行可能なJavaScriptコード
 */
export function generateWorkflowCode(wf) {
  const stepHandlers = wf.steps.map((step, i) => {
    const handlerName = `step${i + 1}_${step.id.replace(/-/g, '_')}`;
    return `
async function ${handlerName}(ctx) {
  console.log('[${step.id}] ${step.description}');
  // TODO: 実際の処理を実装
  ctx.results['${step.id}'] = { status: 'completed', timestamp: new Date().toISOString() };
  return ctx;
}`;
  }).join('\n');

  const stepConfigs = wf.steps.map((step, i) => {
    const handlerName = `step${i + 1}_${step.id.replace(/-/g, '_')}`;
    return `    { id: '${step.id}', handler: ${handlerName}, maxRetries: ${step.maxRetries ?? 3}, timeout: ${step.timeout ?? 60}${step.dependsOn ? `, dependsOn: [${step.dependsOn.map(d => `'${d}'`).join(', ')}]` : ''} }`;
  }).join(',\n');

  return `#!/usr/bin/env node
/**
 * workflows/${wf.id}.workflow.mjs
 * 自動生成: workflow-from-description.mjs
 * 元の記述: ${wf.description}
 *
 * X-0107: コードネイティブ再現可能自動化
 */

${stepHandlers}

export const workflow = {
  id: '${wf.id}',
  description: '${wf.description}',
  triggerType: '${wf.triggerType}',
  triggerDetail: ${wf.triggerDetail ? `'${wf.triggerDetail}'` : 'undefined'},
  globalMaxRetries: ${wf.globalMaxRetries ?? 3},
  steps: [
${stepConfigs}
  ],
};

// ─── 直接実行 ──────────────────────────────────────────────────
import { isEntry } from '../is-entry.mjs';

if (isEntry(import.meta.url)) {
  const ctx = { results: {} };
  let lastResult = ctx;
  for (const step of workflow.steps) {
    console.log('▶ 実行:', step.id);
    let lastError;
    for (let attempt = 0; attempt <= (step.maxRetries ?? 3); attempt++) {
      try {
        lastResult = await step.handler(lastResult);
        break;
      } catch (err) {
        lastError = err;
        console.warn('  ⚠ リトライ', attempt + 1, '/', (step.maxRetries ?? 3) + 1, ':', err.message);
        if (attempt < (step.maxRetries ?? 3)) {
          await new Promise(r => setTimeout(r, Math.min(1000 * Math.pow(2, attempt), 10000)));
        }
      }
    }
    if (lastError) {
      console.error('✗ ステップ失敗:', step.id, lastError);
      process.exit(1);
    }
    console.log('✓ 完了:', step.id);
  }
  console.log('\\nワークフロー完了:', workflow.id);
  console.log(JSON.stringify(lastResult.results, null, 2));
}
`;
}

/**
 * ワークフロー定義をself-verify-workflow互換のJSON設定に変換
 * @param {WorkflowDefinition} wf
 * @returns {Object}
 */
export function toSelfVerifyConfig(wf) {
  return {
    id: wf.id,
    description: wf.description,
    maxRetries: wf.globalMaxRetries,
    checkpointPath: `.checkpoints/${wf.id}.json`,
    phases: wf.steps.map((step, i) => ({
      name: step.id,
      description: step.description,
      assertion: { type: 'contains', expected: 'completed' },
      dependsOn: step.dependsOn,
    })),
  };
}

// ─── 内部関数 ──────────────────────────────────────────────────

function generateId(description) {
  // 日本語の先頭キーワードからIDを生成
  const cleaned = description
    .replace(/^(毎週|毎日|毎月|毎年)/, '')
    .replace(/[^\w\sァ-ヶー一-龠]/g, '')
    .trim();
  const words = cleaned.split(/[、。\s]+/).filter(Boolean);
  const key = words.length > 0 ? words[0] : 'workflow';
  // 先頭3単語からID生成
  const idBase = [key, words[1], words[2]].filter(Boolean).join('-');
  return idBase
    .toLowerCase()
    .replace(/[^a-z0-9ァ-ヶー一-龠-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 50);
}

function detectTriggerType(description) {
  for (const pattern of TRIGGER_PATTERNS) {
    if (pattern.regex.test(description)) return pattern.type;
  }
  return 'manual';
}

function extractTriggerDetail(description, triggerType) {
  if (triggerType === 'schedule') {
    const match = description.match(/毎(週|日|月)(\S+)?(\d+)?時/);
    if (match) return match[0];
  }
  if (triggerType === 'event') {
    const parts = description.split(/[、。]/);
    if (parts.length > 0) return parts[0].trim();
  }
  return undefined;
}

function extractSteps(description) {
  // 句読点や接続詞で分割してアクションを抽出
  const segments = description.split(/[、。、]/).filter(Boolean);
  const steps = [];

  for (const segment of segments) {
    for (const pattern of ACTION_PATTERNS) {
      if (segment.includes(pattern.keyword)) {
        // 既に同じ説明のステップがないか確認
        if (!steps.some(s => s.description === pattern.description)) {
          steps.push({
            id: `${segment.replace(/[^a-z0-9ァ-ヶー一-龠]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase().substring(0, 30) || pattern.keyword}`,
            description: segment.trim().substring(0, 80) || pattern.description,
            maxRetries: 3,
            timeout: 60,
          });
        }
        break;
      }
    }
  }

  // アクションが見つからなかった場合、全体を1ステップとして扱う
  if (steps.length === 0) {
    steps.push({
      id: 'execute',
      description: description.substring(0, 80),
      maxRetries: 3,
      timeout: 60,
    });
  }

  return steps;
}

// ─── サンプル ──────────────────────────────────────────────────

function getSample() {
  return generateWorkflow(
    '毎週月曜9時に、進行中の全ブース案件の進捗を部材発注状況・図面承認状態・搬入スケジュールの3軸で集計し、遅延案件があれば担当者にSlack通知する'
  );
}

// ─── CLI ────────────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {};

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--json': opts.json = true; break;
      case '--run': opts.run = true; break;
      case '--sample': opts.sample = true; break;
      case '--stdin': opts.stdin = true; break;
      case '--file':
        opts.file = args[++i];
        break;
      case '--out':
        opts.out = args[++i];
        break;
      case '--help':
        opts.help = true;
        break;
      default:
        if (!opts.description) opts.description = args[i];
        break;
    }
  }

  return opts;
}

function showHelp() {
  console.log(`
workflow-from-description.mjs — X-0107 コードネイティブ再現可能自動化

ワークフローを1文で記述すると、構造化されたワークフローコードを生成します。

使い方:
  node tools/workflow-from-description.mjs "1文でワークフローを記述"
  node tools/workflow-from-description.mjs --file desc.txt
  node tools/workflow-from-description.mjs --stdin
  node tools/workflow-from-description.mjs "..." --json
  node tools/workflow-from-description.mjs "..." --run
  node tools/workflow-from-description.mjs --sample

オプション:
  --json          JSON形式で出力
  --run           生成後、生成したワークフローを即時実行
  --file <path>   ファイルから記述を読み込む
  --stdin         標準入力から記述を読み込む
  --sample        サンプルワークフローを生成
  --out <path>    ワークフローファイルを指定パスに書き出す
  --help          このヘルプを表示
`);
}

async function main() {
  const opts = parseArgs();

  if (opts.help) {
    showHelp();
    return;
  }

  let description;

  if (opts.sample) {
    description = getSample().description;
  } else if (opts.file) {
    description = readFileSync(opts.file, 'utf-8').trim();
  } else if (opts.stdin) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    description = Buffer.concat(chunks).toString('utf-8').trim();
  } else if (opts.description) {
    description = opts.description.trim();
  } else {
    showHelp();
    process.exit(1);
  }

  const wf = generateWorkflow(description);

  if (opts.json) {
    console.log(JSON.stringify(wf, null, 2));
    return;
  }

  const code = generateWorkflowCode(wf);

  if (opts.out) {
    writeFileSync(opts.out, code, 'utf-8');
    console.log(`ワークフローを書き出しました: ${opts.out}`);
    return;
  }

  console.log('// ─── ワークフロー定義 ───');
  console.log(JSON.stringify(wf, null, 2));
  console.log('\n// ─── 生成コード ───');
  console.log(code);
}

// ─── エントリーポイント ─────────────────────────────────────────

if (isEntry(import.meta.url)) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
