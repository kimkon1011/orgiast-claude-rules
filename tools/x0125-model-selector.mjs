#!/usr/bin/env node

import { fileURLToPath } from 'node:url';

const MODEL_NAMES = {
  astra: 'GPT-6.3 Astra',
  'claude-opus': 'Claude Opus 5.5',
  'gemini-neon': 'Gemini 4 Neon',
};

const MODEL_DESCRIPTIONS = {
  astra: 'タスクを最小限のコードで実装するプログラマ',
  'claude-opus': 'UXと保守性を考慮してコードを設計するシニアエンジニア',
  'gemini-neon': '高速にプロトタイプを生成するフルスタックエンジニア',
};

const CATEGORIES = [
  {
    id: 'ui-implementation',
    keywords: ['ui', 'ページ', '画面', 'コンポーネント', 'component', 'page', 'screen', 'レイアウト', 'layout', 'フォーム', 'form'],
    model: 'claude-opus',
    reason: 'UXへの配慮と全体設計が重要なUI実装です。',
    characteristics: ['ux-sensitive', 'visual', 'multi-component'],
  },
  {
    id: 'prototype',
    keywords: ['プロトタイプ', '試作', 'prototype', 'mockup', 'スキャフォールド', 'scaffold', '検証', 'poc'],
    model: 'gemini-neon',
    reason: '初期生成の速度が重要なプロトタイプです。',
    characteristics: ['rapid', 'exploratory', 'iterative'],
  },
  {
    id: 'batch-processing',
    keywords: ['画像変換', 'ファイル整理', 'image', 'resize', 'バッチ処理', 'cron'],
    model: 'gemini-neon',
    reason: '反復的な大量生成・処理に向くバッチタスクです。',
    characteristics: ['batch', 'repeatable', 'no-ui'],
  },
  {
    id: 'data-processing',
    keywords: ['csv', 'json', '変換', '集計', 'バッチ', 'batch', 'pipeline', 'etl', 'データ', 'data', 'import', 'export'],
    model: 'astra',
    reason: '範囲が明確なデータ処理で、小規模な単機能実装に適しています。',
    characteristics: ['simple', 'batch', 'no-ui'],
  },
  {
    id: 'script',
    keywords: ['スクリプト', 'script', 'ツール', 'tool', 'cli', 'コマンド', 'command', '自動化', 'automation'],
    model: 'astra',
    reason: 'スコープの狭いスクリプト実装です。',
    characteristics: ['focused', 'automation', 'no-ui'],
  },
  {
    id: 'review',
    keywords: ['レビュー', 'review', '検証', 'verify', '品質', 'quality', 'audit'],
    model: 'claude-opus',
    reason: '複数の観点を俯瞰するメタ認知が重要なレビューです。',
    characteristics: ['analytical', 'quality-sensitive', 'cross-cutting'],
  },
  {
    id: 'api-wrapper',
    keywords: ['api', 'ラッパー', 'wrapper', '連携', 'integration', 'クライアント', 'client'],
    model: 'claude-opus',
    reason: '境界設計とインターフェースの一貫性が必要なAPI連携です。',
    characteristics: ['integration', 'interface-sensitive', 'maintainable'],
  },
];

const DEFAULT_CATEGORY = {
  id: 'default',
  model: 'claude-opus',
  reason: '特定カテゴリに限定されないため、汎用的な設計力を優先します。',
  characteristics: ['general', 'ambiguous'],
};

function findCategory(task) {
  const normalized = task.toLocaleLowerCase('ja');
  return CATEGORIES.find(({ keywords }) => keywords.some((keyword) => normalized.includes(keyword))) ?? DEFAULT_CATEGORY;
}

export function classifyTask(task) {
  if (typeof task !== 'string' || task.trim() === '') throw new TypeError('task must be a non-empty string');
  const category = findCategory(task);
  return { classification: category.id, characteristics: [...category.characteristics] };
}

export function recommendModel(task) {
  const category = findCategory(task);
  const alternatives = Object.entries(MODEL_NAMES)
    .filter(([id]) => id !== category.model)
    .map(([id, name]) => ({ model: id, name }));
  return {
    recommendation: category.model,
    reason: category.reason,
    classification: category.id,
    alternatives,
  };
}

function normalizeModel(model) {
  const aliases = { opus: 'claude-opus', claude: 'claude-opus', gemini: 'gemini-neon', neon: 'gemini-neon', gpt: 'astra' };
  const normalized = aliases[model] ?? model;
  if (!Object.hasOwn(MODEL_DESCRIPTIONS, normalized)) throw new Error(`不明なモデルです: ${model}`);
  return normalized;
}

export function generatePrompt(task, model) {
  const modelId = normalizeModel(model);
  return `# 役割
あなたは${MODEL_DESCRIPTIONS[modelId]}です。

# タスク
${task}

# 出力形式
- コードのみ（説明不要）
- エラー処理を含める
- 1ファイルに収める

# 制約
- 外部ライブラリは極力使わない
- 使う場合は理由をコメントに書く
- TODO/仮実装/省略は禁止`;
}

function argumentValue(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function printSamples() {
  const rows = [
    ['タスク例', '分類', '推奨モデル'],
    ['出展者一覧UI', 'ui-implementation', 'claude-opus'],
    ['CSVを集計', 'data-processing', 'astra'],
    ['画像変換', 'batch-processing', 'gemini-neon'],
  ];
  const widths = rows[0].map((_, index) => Math.max(...rows.map((row) => row[index].length)));
  return rows.map((row) => row.map((cell, index) => cell.padEnd(widths[index])).join(' | ')).join('\n');
}

export function runCli(args = process.argv.slice(2)) {
  if (args.includes('--sample')) {
    process.stdout.write(`${printSamples()}\n`);
    return 0;
  }

  const task = argumentValue(args, '--task');
  if (!task) throw new Error('--task を指定してください');

  if (args.includes('--promptgen')) {
    const model = argumentValue(args, '--model');
    if (!model) throw new Error('--promptgen には --model が必要です');
    process.stdout.write(`${generatePrompt(task, model)}\n`);
    return 0;
  }

  const output = args.includes('--classify-only') ? classifyTask(task) : recommendModel(task);
  process.stdout.write(`${JSON.stringify(output)}\n`);
  return 0;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  try {
    process.exitCode = runCli();
  } catch (error) {
    process.stderr.write(`エラー: ${error.message}\n`);
    process.exitCode = 1;
  }
}
