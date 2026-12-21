#!/usr/bin/env node
/**
 * X-0131: 1目標から7ステップワークフロー実行プロンプト
 *
 * 1つの目標を入力として、以下の7ステップを実行するプロンプトを生成する:
 *   1. Goal Clarification（目標の明確化）
 *   2. Success Criteria（成功基準の定義）
 *   3. Hidden Constraints（隠れた制約の顕在化）
 *   4. Problem Decomposition（複雑問題の分解）
 *   5. Task Mapping（タスクと依存関係のマッピング）
 *   6. Impact/Effort Prioritization（インパクト×工数で優先順位付け）
 *   7. Execution Plan（実行計画の生成）
 *
 * 使い方:
 *   node tools/x0131-7step-workflow.mjs --goal "展示会ブースのウェブサイト改善"
 *   node tools/x0131-7step-workflow.mjs --file goal.txt
 *   node tools/x0131-7step-workflow.mjs --stdin
 *   node tools/x0131-7step-workflow.mjs --sample
 *   node tools/x0131-7step-workflow.mjs --goal "..." --json
 *
 * オプション:
 *   --goal <text>     目標を直接指定
 *   --file <path>     ファイルから目標を読み取る
 *   --stdin           標準入力から目標を読み取る
 *   --sample          サンプル目標で出力
 *   --json            JSON形式で出力
 *   --step <n>        特定のステップだけのプロンプトを出力（1-7）
 *   --list-steps      ステップ一覧を出力
 */
import { readFileSync } from 'node:fs';
import { isEntry } from './is-entry.mjs';

const STEPS = [
  {
    id: 1,
    name: 'Goal Clarification',
    label: '目標の明確化',
    description: '目標の範囲・対象・非対象を確定する',
    prompt: `## Step 1: 目標の明確化（Goal Clarification）

与えられた目標に対して、以下の質問に答えて「確定した目標文」を1〜3行で出力してください。

### 検討項目
- この目標の「改善」とは具体的に何を指すのか？（デザイン刷新？コンバージョン率向上？SEO？）
- どの範囲が対象か？（特定のページ？全ページ？特定の機能？）
- スコープ外（対象としないもの）は何か？
- この目標の背後にある本来の目的は何か？

### 出力形式
\`\`\`
## 確定目標
{1〜3行の確定した目標文}

## スコープ
- 対象: {対象範囲}
- 非対象: {スコープ外のもの}

## 本来の目的
{この目標の背後にある真の目的}
\`\`\``,
  },
  {
    id: 2,
    name: 'Success Criteria',
    label: '成功基準の定義',
    description: 'measurable な成功基準を列挙する',
    prompt: `## Step 2: 成功基準の定義（Success Criteria）

確定した目標に対して、成功を測定する基準を列挙してください。

### 検討項目
- 数値目標（KPI）はあるか？（直帰率、CV率、滞在時間、Lighthouseスコア等）
- 品質基準は？（アクセシビリティ対応、モバイル対応、読み込み速度等）
- タイムラインは？（いつまでに完了する必要があるか）
- 完了条件は？（何をもって「完了」とするか）

### 出力形式
\`\`\`
## 成功基準
- [ ] {基準1（可能なら数値目標付き）}
- [ ] {基準2}
- [ ] {基準3}
...

## タイムライン
{期限やマイルストーン}
\`\`\``,
  },
  {
    id: 3,
    name: 'Hidden Constraints',
    label: '隠れた制約の顕在化',
    description: '時間・予算・リソース・技術・組織の制約を洗い出す',
    prompt: `## Step 3: 隠れた制約の顕在化（Hidden Constraints）

目標達成にあたっての制約を洗い出してください。明示されていない「隠れた制約」も積極的に推定して列挙してください。

### 検討項目
- 時間制約: デプロイ可能な頻度、リリース期限、承認プロセスの所要時間
- 技術制約: 使用可能な技術スタック、現行構成の制限、互換性要件
- リソース制約: 担当者のスキセット、稼働可能時間、AIエージェントの制限
- 組織制約: 必要な承認フロー、関係者、報告ライン
- 予算制約: 追加費用の可否、クラウド費用の上限
- 外部制約: 法規制、アクセシビリティ要件、クライアント指定

### 出力形式
\`\`\`
## 制約一覧
| カテゴリ | 制約 | 影響度 | 対応方針 |
|---------|------|--------|---------|
| {時間} | {制約内容} | 高/中/低 | {対応方針} |
...

## 特に注意すべき制約
{リスクが高い制約をピックアップ}
\`\`\``,
  },
  {
    id: 4,
    name: 'Problem Decomposition',
    label: '複雑問題の分解',
    description: '目標を実装可能なサブプロブレムに分割する',
    prompt: `## Step 4: 複雑問題の分解（Problem Decomposition）

目標を実装可能なサブプロブレムに分解してください。

### ルール
- MECE（Mutually Exclusive, Collectively Exhaustive）になるまで分割する
- 各サブプロブレムは「1回のAIセッションで完了できる」サイズに細分化する
- サブプロブレム間の依存関係を明記する
- 大きすぎるサブプロブレムはさらに分割する

### 出力形式
\`\`\`
## サブプロブレム一覧
### SP-1: {サブプロブレム名}
- 説明: {詳細説明}
- 依存: {依存するサブプロブレムID（なければ「なし」）}
- 推定工数: {小/中/大}
- 担当可能AI: {Claude/Codex/Gemini等}

### SP-2: {サブプロブレム名}
...
\`\`\``,
  },
  {
    id: 5,
    name: 'Task Mapping',
    label: 'タスクと依存関係のマッピング',
    description: '各サブプロブレムを具体的なタスクに展開し、依存関係を可視化する',
    prompt: `## Step 5: タスクと依存関係のマッピング（Task Mapping）

各サブプロブレムを具体的なタスクに展開し、依存関係を明確にしてください。

### ルール
- 1タスク = 1ファイルの変更 or 1つの明確な作業単位
- 各タスクに依存タスクIDを明記する
- 並行実行可能なタスクを明示する
- 各タスクに推定工数を記入する

### 出力形式
\`\`\`
## タスク一覧
| ID | タスク名 | 説明 | 属するSP | 依存タスク | 推定工数(h) | 並行可否 |
|----|---------|------|---------|-----------|------------|---------|
| T1 | {タスク名} | {簡潔な説明} | SP-1 | なし | 2 | 可 |
| T2 | {タスク名} | {簡潔な説明} | SP-1 | T1 | 1 | 不可 |
| T3 | {タスク名} | {簡潔な説明} | SP-2 | なし | 3 | 可 |
...

## 依存関係サマリー
- クリティカルパス: {最長依存チェーン}
- 並行実行可能なグループ: {並行可能なタスクグループ}
\`\`\``,
  },
  {
    id: 6,
    name: 'Impact/Effort Prioritization',
    label: 'インパクト×工数で優先順位付け',
    description: '各タスクをインパクトと工数の2軸で評価し、P0〜P3でランク付けする',
    prompt: `## Step 6: インパクト×工数で優先順位付け（Prioritization）

各タスクを「インパクト（成功基準への貢献度）」と「工数（実装コスト）」の2軸で評価し、優先順位を決定してください。

### 評価基準
| 優先度 | 条件 | アクション |
|--------|------|-----------|
| P0 | 高インパクトかつ低工数 | 最初にやる |
| P1 | 高インパクトかつ中工数 | 早期着手 |
| P2 | 中インパクト | 計画的に実施 |
| P3 | 低インパクトまたは高工数 | 後回し・保留 |

### 出力形式
\`\`\`
## 優先順位付きタスク
| 優先度 | ID | タスク名 | インパクト | 工数(h) | インパクト/工数比 | 判断理由 |
|--------|----|---------|-----------|---------|-----------------|---------|
| P0 | T1 | {タスク名} | 高 | 2 | 高 | {判断理由} |
| P0 | T3 | {タスク名} | 高 | 3 | 中 | {判断理由} |
| P1 | T2 | {タスク名} | 高 | 5 | 中 | {判断理由} |
...

## 優先順位サマリー
- P0（即着手）: {タスク数}件
- P1（早期着手）: {タスク数}件
- P2（計画的）: {タスク数}件
- P3（後回し）: {タスク数}件
\`\`\``,
  },
  {
    id: 7,
    name: 'Execution Plan',
    label: '実行計画の生成',
    description: '全タスクをフェーズに分割し、タイムライン付きの実行計画を生成する',
    prompt: `## Step 7: 実行計画の生成（Execution Plan）

全タスクをフェーズに分割し、タイムライン付きの実行計画を生成してください。

### フェーズ構成（目安）
- Phase 0: 準備・計測（ベースライン計測、環境準備）
- Phase 1: P0タスク（即効性の高い改善）
- Phase 2: P1タスク（構造的改善）
- Phase 3: P2タスク（品質向上）
- Phase 4: 検証・調整（全改善の効果測定、調整）

### 出力形式
\`\`\`
## 実行計画

### Phase 0: {フェーズ名}（{期間}）
| タスク | 担当 | 時間 | 完了条件 |
|--------|------|------|---------|
| {タスク名} | {AI/人間} | {時間} | {完了条件} |

### Phase 1: {フェーズ名}（{期間}）
...

## 全体サマリー
- 総タスク数: {N}件
- 総推定工数: {N}時間
- 完了目標: {日付}
- クリティカルパス: {最長依存チェーン}
\`\`\``,
  },
];

/**
 * 全ステップの一覧を出力する
 */
export function listSteps(format = 'text') {
  if (format === 'json') return STEPS;
  return STEPS.map(s => `Step ${s.id}: ${s.label} — ${s.description}`).join('\n');
}

/**
 * 指定ステップのプロンプトを生成する
 */
export function stepPrompt(goal, stepId) {
  const step = STEPS.find(s => s.id === stepId);
  if (!step) throw new Error(`Unknown step: ${stepId}. Valid: 1-7`);
  return `# X-0131 7ステップワークフロー — ${step.label}\n\n## 目標\n${goal}\n\n${step.prompt}`;
}

/**
 * 7ステップ全体のプロンプトを生成する
 */
export function generateFullPrompt(goal) {
  const lines = [
    '# X-0131: 1目標から7ステップワークフロー実行プロンプト',
    '',
    `## 目標`,
    goal,
    '',
    '## 指示',
    '上記の目標に対して、以下の7ステップを順番に実行し、',
    '最後に優先順位付き実行計画を出力してください。',
    '各ステップの出力は次のステップの入力として使ってください。',
    '',
    '---',
    '',
  ];
  for (const step of STEPS) {
    lines.push(`### Step ${step.id}: ${step.label}`);
    lines.push('');
    lines.push(step.description);
    lines.push('');
    lines.push(step.prompt.trim());
    lines.push('');
    lines.push('---');
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * 7ステップ全体の出力をJSONで生成する
 */
export function generateFullPromptJSON(goal) {
  return {
    title: 'X-0131: 1目標から7ステップワークフロー実行プロンプト',
    goal,
    steps: STEPS.map(step => ({
      id: step.id,
      name: step.name,
      label: step.label,
      description: step.description,
      prompt: stepPrompt(goal, step.id),
    })),
  };
}

/**
 * サンプル目標の出力を生成する
 */
export function generateSample() {
  const sampleGoal = '展示会ブースのウェブサイトを改善して、問い合わせ数を増やす';
  const prompt = generateFullPrompt(sampleGoal);
  return prompt;
}

function main() {
  const args = process.argv.slice(2);
  const opts = {};

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--goal':
        opts.goal = args[++i];
        break;
      case '--file':
        opts.file = args[++i];
        break;
      case '--stdin':
        opts.stdin = true;
        break;
      case '--sample':
        opts.sample = true;
        break;
      case '--json':
        opts.json = true;
        break;
      case '--step':
        opts.step = parseInt(args[++i], 10);
        break;
      case '--list-steps':
        opts.listSteps = true;
        break;
      default:
        console.error(`Unknown option: ${args[i]}`);
        process.exit(1);
    }
  }

  // --list-steps
  if (opts.listSteps) {
    if (opts.json) {
      console.log(JSON.stringify(listSteps('json'), null, 2));
    } else {
      console.log(listSteps());
    }
    return;
  }

  // --sample
  if (opts.sample) {
    const output = generateSample();
    if (opts.json) {
      console.log(JSON.stringify({ title: 'X-0131 Sample', goal: '展示会ブースのウェブサイトを改善して、問い合わせ数を増やす', prompt: output }, null, 2));
    } else {
      console.log(output);
    }
    return;
  }

  // 目標の取得
  let goal;
  if (opts.goal) {
    goal = opts.goal;
  } else if (opts.file) {
    goal = readFileSync(opts.file, 'utf-8').trim();
  } else if (opts.stdin) {
    goal = readFileSync('/dev/stdin', 'utf-8').trim();
  } else {
    console.error('目標を指定してください: --goal / --file / --stdin / --sample');
    console.error('使い方: node tools/x0131-7step-workflow.mjs --goal "..."');
    process.exit(1);
  }

  if (!goal) {
    console.error('目標が空です');
    process.exit(1);
  }

  // 特定ステップ or 全体
  if (opts.step) {
    if (opts.step < 1 || opts.step > 7) {
      console.error('--step は 1〜7 の値を指定してください');
      process.exit(1);
    }
    const output = stepPrompt(goal, opts.step);
    if (opts.json) {
      console.log(JSON.stringify({ goal, step: opts.step, prompt: output }, null, 2));
    } else {
      console.log(output);
    }
    return;
  }

  // 全体出力
  if (opts.json) {
    console.log(JSON.stringify(generateFullPromptJSON(goal), null, 2));
  } else {
    console.log(generateFullPrompt(goal));
  }
}

if (isEntry(import.meta.url)) {
  main();
}