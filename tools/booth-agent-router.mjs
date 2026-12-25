#!/usr/bin/env node
// booth-agent-router.mjs — 少数エージェント3層ルーティング（X-0178）
// 4エージェントのリレーを使い3層モデルルーティングを実装。
// 単純テキストは安価モデル（DeepSeek）、複雑な提案は高性能モデル（Gemini）にルーティング。

import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOLS_DIR = __dirname;

// ─── Complexity Classification ───────────────────────────────────────────────
// Layer 1: タスクの複雑度を分類する（キーワードベース）

const COMPLEXITY_KEYWORDS = {
  simple: [
    'こんにちは', 'ありがとう', 'お願い', '確認', '教えて',
    'hello', 'thank', 'please', 'check', 'help',
    '挨拶', 'greeting', 'faq', 'よくある質問',
    'keyword', 'キーワード', '抽出', 'extract',
  ],
  complex: [
    '提案', 'proposal', 'design', 'デザイン', '企画', 'planning',
    '見積', 'estimate', 'quote', '見積もり', '概算',
    'レイアウト', 'layout', 'コンセプト', 'concept',
    '比較', 'comparison', '分析', 'analysis',
    '戦略', 'strategy', '最適化', 'optimize',
    '仕様', 'spec', 'specification', '詳細設計',
    '予算配分', 'budget allocation', 'スケジュール',
    'カスタマイズ', 'customize', '最適案',
  ],
};

const COMPLEXITY_THRESHOLD = {
  simpleWeight: 0.6,   // simpleキーワードの割合がこれを超える → simple
  complexWeight: 0.4,  // complexキーワードの割合がこれを超える → complex
};

/**
 * タスクの複雑度を分類する
 * @param {string} task - タスクの説明または入力テキスト
 * @param {object} [options]
 * @param {number} [options.minLength=10] - 最小文字数（これ以下はsimple扱い）
 * @returns {{ level: 'simple'|'complex', reason: string, scores: { simple: number, complex: number } }}
 */
export function classifyComplexity(task, options = {}) {
  const { minLength = 10 } = options;
  const text = String(task || '').trim().toLowerCase();

  if (text.length < minLength) {
    return {
      level: 'simple',
      reason: `タスクが短い（${text.length}文字 < ${minLength}）ためsimple扱い`,
      scores: { simple: 1, complex: 0 },
    };
  }

  let simpleHits = 0;
  let complexHits = 0;

  for (const kw of COMPLEXITY_KEYWORDS.simple) {
    if (text.includes(kw.toLowerCase())) simpleHits++;
  }
  for (const kw of COMPLEXITY_KEYWORDS.complex) {
    if (text.includes(kw.toLowerCase())) complexHits++;
  }

  const totalHits = simpleHits + complexHits || 1; // avoid div by zero
  const simpleRatio = simpleHits / totalHits;
  const complexRatio = complexHits / totalHits;

  if (simpleRatio >= COMPLEXITY_THRESHOLD.simpleWeight && simpleRatio > complexRatio) {
    return {
      level: 'simple',
      reason: `simpleキーワード比率 ${(simpleRatio * 100).toFixed(0)}%（${simpleHits}件）が閾値を超えた`,
      scores: { simple: simpleHits, complex: complexHits },
    };
  }
  if (complexRatio >= COMPLEXITY_THRESHOLD.complexWeight) {
    return {
      level: 'complex',
      reason: `complexキーワード比率 ${(complexRatio * 100).toFixed(0)}%（${complexHits}件）が閾値を超えた`,
      scores: { simple: simpleHits, complex: complexHits },
    };
  }

  // デフォルト: simple（コスト優先）
  return {
    level: 'simple',
    reason: `明確なcomplexキーワードが無いためsimple扱い（simple=${simpleHits}, complex=${complexHits}）`,
    scores: { simple: simpleHits, complex: complexHits },
  };
}

// ─── Model Router (Layers 2 & 3) ─────────────────────────────────────────────

const MODEL_CONFIG = {
  simple: {
    provider: 'deepseek',
    model: 'deepseek/deepseek-v4-flash',
    description: '安価モデル（DeepSeek v4 Flash）',
    costRank: 1,
  },
  complex: {
    provider: 'gemini',
    model: 'gemini-3.6-flash',
    description: '高性能モデル（Gemini 3.6 Flash）',
    costRank: 3,
  },
};

/**
 * 複雑度に応じてルーティング先のモデル設定を返す
 * @param {'simple'|'complex'} level
 * @returns {{ provider: string, model: string, description: string, costRank: number }}
 */
export function routeForComplexity(level) {
  return MODEL_CONFIG[level] || MODEL_CONFIG.simple;
}

/**
 * llm-ask.mjs を呼び出してLLM応答を得る
 * @param {string} prompt - プロンプト
 * @param {object} options
 * @param {'simple'|'complex'} [options.complexity='simple']
 * @param {string} [options.system] - システムプロンプト
 * @param {number} [options.maxTokens=2000]
 * @param {number} [options.timeout=60000]
 * @returns {{ success: boolean, text: string, model: string, provider: string }}
 */
export function callLlm(prompt, options = {}) {
  const {
    complexity = 'simple',
    system = '',
    maxTokens = 2000,
    timeout = 60000,
  } = options;

  const route = routeForComplexity(complexity);
  const llmAskPath = path.join(TOOLS_DIR, 'llm-ask.mjs');

  if (!existsSync(llmAskPath)) {
    return {
      success: false,
      text: `llm-ask.mjs が見つかりません: ${llmAskPath}`,
      model: route.model,
      provider: route.provider,
    };
  }

  const args = [
    llmAskPath,
    '--provider', route.provider,
    '--model', route.model,
    '--category', 'general',
    '--max', String(maxTokens),
  ];
  if (system) args.push('--system', system);
  // プロンプトが長い場合はファイル経由
  let promptFile;
  if (prompt.length > 1000) {
    const tmpFile = path.join(os.tmpdir(), `booth-agent-prompt-${randomUUID()}.txt`);
    try {
      writeFileSync(tmpFile, prompt, { flag: 'wx', mode: 0o600 });
      promptFile = tmpFile;
      args.push('--prompt-file', tmpFile);
    } catch {
      // ファイル作成不可の場合は直接渡す
      args.push(prompt);
    }
  } else {
    args.push(prompt);
  }

  let result;
  try {
    result = spawnSync(process.execPath, args, {
      windowsHide: true,
      timeout,
      maxBuffer: 10 * 1024 * 1024,
      encoding: 'utf-8',
      env: { ...process.env },
    });
  } finally {
    if (promptFile) rmSync(promptFile, { force: true });
  }

  if (result.status === 0 && result.stdout) {
    return {
      success: true,
      text: result.stdout.trim(),
      model: route.model,
      provider: route.provider,
    };
  }

  const errorText = result.stderr || result.stdout || '不明なエラー';
  return {
    success: false,
    text: `LLM呼び出し失敗 (exit=${result.status}): ${errorText.trim().slice(0, 500)}`,
    model: route.model,
    provider: route.provider,
  };
}

// ─── 4-Agent Pipeline ────────────────────────────────────────────────────────

const AGENTS = [
  {
    id: 'planning',
    name: '企画',
    description: 'ブース企画・要件分析',
    systemPrompt: `あなたは展示会ブース制作の企画エージェントです。
与えられたクライアント情報・イベント情報・要件から、最適なブース企画案を考えてください。
以下の項目を含めて回答してください：
1. ブースのコンセプト（1行）
2. 推奨サイズとレイアウトの考え方
3. 必要な設備・什器の一覧
4. 来場者導線の計画`,
  },
  {
    id: 'design_verify',
    name: 'デザイン検証',
    description: 'デザインの実現性検証',
    systemPrompt: `あなたは展示会ブースのデザイン検証エージェントです。
企画案をもとに、デザインの実現性を検証してください。
以下の観点で評価・提案してください：
1. 構造的な実現性（サイズ・高さ制限・壁面構成）
2. グラフィック・サイン計画
3. 映像・デジタル機器の配置
4. 予算に対する現実性`,
  },
  {
    id: 'estimate',
    name: '見積',
    description: 'コスト見積もり',
    systemPrompt: `あなたは展示会ブースの見積エージェントです。
企画案とデザイン検証結果をもとに、概算見積もりを提示してください。
以下の項目を含めてください：
1. 企画・設計費
2. 構造部材費
3. グラフィック・サイン費
4. 映像・デジタル機器費
5. 施工・運営費
6. 合計と予算対比`,
  },
  {
    id: 'proposal',
    name: '提案統合',
    description: '最終提案の統合',
    systemPrompt: `あなたは展示会ブース提案の統合エージェントです。
企画・デザイン検証・見積の結果を統合し、クライアント向けの最終提案をまとめてください。
以下の構成で提案書を作成してください：
1. エグゼクティブサマリー
2. ブースコンセプト
3. レイアウト計画
4. デザイン要素
5. 見積もり概算
6. スケジュール案
7. 期待効果`,
  },
];

/**
 * 4エージェントパイプラインを実行する
 * @param {object} input - 入力
 * @param {string} input.client - クライアント名
 * @param {string} input.event - イベント名
 * @param {string} [input.budget] - 予算
 * @param {string} [input.size] - ブースサイズ
 * @param {string} [input.requirements] - 要件
 * @param {object} [options]
 * @param {'simple'|'complex'} [options.complexity] - 強制指定（省略時は自動分類）
 * @param {boolean} [options.dryRun=false] - 実際にLLMを呼ばずにプロンプトを表示
 * @returns {Promise<object>}
 */
export async function executeAgentPipeline(input, options = {}) {
  const { dryRun = false } = options;
  const results = [];
  let currentContext = `クライアント: ${input.client || '未設定'}
イベント: ${input.event || '未設定'}
予算: ${input.budget || '未設定'}
サイズ: ${input.size || '未設定'}
要件: ${input.requirements || '未設定'}
`;

  // 全体の複雑度を分類（先頭エージェントの結果で判断）
  const taskText = `${input.client || ''} ${input.event || ''} ${input.budget || ''} ${input.requirements || ''}`;
  const complexity = options.complexity || classifyComplexity(taskText).level;

  for (const agent of AGENTS) {
    const prompt = `【${agent.name}エージェント】\n${agent.description}\n\n## 現在のコンテキスト\n${currentContext}\n\n## 指示\n${agent.systemPrompt}\n\n上記の観点で回答してください。`;

    if (dryRun) {
      const dryRoute = routeForComplexity(complexity);
      results.push({
        agentId: agent.id,
        agentName: agent.name,
        prompt,
        complexity,
        model: dryRoute.model,
        provider: dryRoute.provider,
        success: true,
        output: `[DRY RUN] ${agent.name} would call ${dryRoute.provider}/${dryRoute.model}`,
      });
    } else {
      const response = callLlm(prompt, {
        complexity,
        system: `あなたは展示会ブース制作の${agent.name}エージェントです。`,
        maxTokens: 3000,
      });

      const output = response.success ? response.text : `[ERROR] ${response.text}`;
      results.push({
        agentId: agent.id,
        agentName: agent.name,
        complexity,
        model: response.model,
        provider: response.provider,
        success: response.success,
        output,
      });
      currentContext += `\n### ${agent.name}エージェントの出力\n${output.slice(0, 2000)}\n`;
    }
  }

  return {
    input,
    complexity,
    agents: results,
    finalProposal: results.find(r => r.agentId === 'proposal')?.output || '',
    summary: `4エージェントパイプライン完了（複雑度: ${complexity}、使用モデル: ${routeForComplexity(complexity).model}）`,
  };
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

function printUsage() {
  console.log(`使い方: node tools/booth-agent-router.mjs [オプション]

オプション:
  --client <名>        クライアント名
  --event <名>         イベント名
  --budget <金額>      予算（万円）
  --size <サイズ>      ブースサイズ（3x3 / 3x6 / 6x6 / 6x9）
  --requirements <文>  要件
  --complexity <level> 複雑度を強制指定（simple / complex）
  --dry-run            実際にLLMを呼ばずに確認
  --classify-only      複雑度分類のみ表示
  --route-only         ルーティング先のみ表示
  --json               JSON形式で出力
  --help               このヘルプを表示
`);
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help')) {
    printUsage();
    process.exit(0);
  }

  const getArg = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
  };

  const input = {
    client: getArg('--client') || 'サンプル株式会社',
    event: getArg('--event') || 'ものづくりワールド 2027',
    budget: getArg('--budget') || '300',
    size: getArg('--size') || '3x6',
    requirements: getArg('--requirements') || '商談重視・実機デモ',
  };

  const complexityOverride = getArg('--complexity');
  const dryRun = args.includes('--dry-run');
  const jsonOutput = args.includes('--json');
  const classifyOnly = args.includes('--classify-only');
  const routeOnly = args.includes('--route-only');

  if (classifyOnly) {
    const taskText = `${input.client} ${input.event} ${input.budget} ${input.requirements}`;
    const result = classifyComplexity(taskText);
    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`複雑度: ${result.level}`);
      console.log(`理由: ${result.reason}`);
      console.log(`スコア: simple=${result.scores.simple}, complex=${result.scores.complex}`);
    }
    process.exit(0);
  }

  if (routeOnly) {
    const taskText = `${input.client} ${input.event} ${input.budget} ${input.requirements}`;
    const complexity = complexityOverride || classifyComplexity(taskText).level;
    const route = routeForComplexity(complexity);
    if (jsonOutput) {
      console.log(JSON.stringify({ complexity, route }, null, 2));
    } else {
      console.log(`複雑度: ${complexity}`);
      console.log(`ルーティング先: ${route.provider}/${route.model}`);
      console.log(`説明: ${route.description}`);
    }
    process.exit(0);
  }

  // パイプライン実行
  const result = await executeAgentPipeline(input, {
    complexity: complexityOverride,
    dryRun,
  });

  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`少数エージェント3層ルーティング — 実行結果`);
    console.log(`${'='.repeat(60)}`);
    console.log(`入力: ${input.client} / ${input.event}`);
    console.log(`複雑度: ${result.complexity}`);
    console.log(`使用モデル: ${routeForComplexity(result.complexity).provider}/${routeForComplexity(result.complexity).model}`);
    console.log(`\n--- エージェントパイプライン ---`);
    for (const agent of result.agents) {
      console.log(`\n【${agent.agentName}】${agent.success !== false ? '' : ' [ERROR]'}`);
      console.log(`モデル: ${agent.provider}/${agent.model}`);
      console.log(agent.output.slice(0, 500) + (agent.output.length > 500 ? '\n...(続く)' : ''));
    }
    console.log(`\n${'='.repeat(60)}`);
    console.log(result.summary);
  }
}

if (process.argv[1] && (process.argv[1].endsWith('booth-agent-router.mjs') || process.argv[1].endsWith('booth-agent-router'))) {
  main().catch(err => {
    console.error('エラー:', err.message);
    process.exit(1);
  });
}
