#!/usr/bin/env node
/**
 * booth-task-classifier.mjs — ブースタスクの分類（X-0199）
 *
 * ブース提案ワークフローのタスクを「定型ジョブ（routine）」
 * または「意匠・構造判断（design）」に分類する。
 * 定型ジョブはオープンウェイト（安価モデル）、設計判断は現行モデル（Opus）へルーティングするための判断材料。
 *
 * 使い方:
 *   node tools/booth-task-classifier.mjs --task "部材リストを転記して"          # → routine
 *   node tools/booth-task-classifier.mjs --task "ブースのレイアウトを考えて"    # → design
 *   node tools/booth-task-classifier.mjs --task "..." --json                    # JSON出力
 *   node tools/booth-task-classifier.mjs --list-tasks                           # 定義一覧
 *   node tools/booth-task-classifier.mjs --help                                 # ヘルプ
 */
import { isEntry } from './is-entry.mjs';

// ─── 定型ジョブ（オープンウェイト）のキーワード ────────────────────────────
const ROUTINE_KEYWORDS = [
  // 転記・抽出
  '転記', '写し', '書き写し', 'コピー', '移し替え', 'リスト化',
  '抽出', '一覧化', '表にまとめ', 'pick', 'copy',
  // 表記ゆれ・修正
  '表記ゆれ', '統一', '修正', 'typo', 'スペル', '誤字', '脱字',
  'チェック', '確認', '校正', 'proofread',
  // 要約・整理
  '要約', 'サマリ', 'まとめて', '整理', '分類', '仕分け',
  'summarize', 'digest', 'organize',
  // フォーマット変換
  'フォーマット', '変換', 'CSV', 'JSON', '整形', 'format',
  // チェックリスト
  'チェックリスト', 'checklist', '確認項目', '漏れチェック',
  // 定型データ入力
  '入力', 'データ入力', '登録', 'fill', 'form',
  // 計算
  '計算', '合計', '集計', 'calculate', 'sum',
];

// ─── 意匠・構造判断（現行モデル固定）のキーワード ──────────────────────────
const DESIGN_KEYWORDS = [
  // デザイン・意匠
  'デザイン', 'design', '意匠', 'レイアウト', 'layout',
  'コンセプト', 'concept', 'テーマ', 'theme',
  'カラー', '配色', 'color scheme',
  'グラフィック', 'graphic', 'ビジュアル', 'visual',
  '素材選定', 'material', '質感', 'texture',
  // 構造・施工
  '構造', 'structure', '施工', 'construction',
  '法規', 'regulation', '基準', 'standard',
  '安全', 'safety', '耐荷重', 'load',
  // 企画・戦略
  '企画', 'planning', '戦略', 'strategy',
  'ゾーニング', 'zoning', '導線', 'traffic flow',
  '最適化', 'optimize', '改善案', 'improvement',
  // 判断・決定
  '判断', 'judgment', '決定', 'decision',
  '選定', 'selection', '評価', 'evaluation',
  '提案', 'proposal', '見積', 'estimate',
];

/**
 * ブースタスクを分類する
 * @param {string} task - タスクの説明
 * @param {object} [options]
 * @param {number} [options.minLength=5] - 最小文字数（これ以下はroutine扱い）
 * @returns {{ category: 'routine'|'design'|'mixed', reason: string, scores: { routine: number, design: number }, keywords: { routine: string[], design: string[] } }}
 */
export function classifyBoothTask(task, options = {}) {
  const { minLength = 5 } = options;
  const text = String(task || '').trim();

  if (text.length < minLength) {
    return {
      category: 'routine',
      reason: `タスクが短い（${text.length}文字 < ${minLength}）ため定型扱い`,
      scores: { routine: 1, design: 0 },
      keywords: { routine: [], design: [] },
    };
  }

  const textLower = text.toLowerCase();

  // キーワードマッチ
  const routineHits = ROUTINE_KEYWORDS.filter(kw => textLower.includes(kw.toLowerCase()) || text.includes(kw));
  const designHits = DESIGN_KEYWORDS.filter(kw => textLower.includes(kw.toLowerCase()) || text.includes(kw));

  const scores = { routine: routineHits.length, design: designHits.length };

  // 分類ロジック
  if (scores.routine > 0 && scores.design === 0) {
    return {
      category: 'routine',
      reason: `定型キーワード ${scores.routine}件（${routineHits.join(', ')}）に一致。意匠キーワード無し`,
      scores,
      keywords: { routine: routineHits, design: [] },
    };
  }
  if (scores.design > 0 && scores.routine === 0) {
    return {
      category: 'design',
      reason: `意匠キーワード ${scores.design}件（${designHits.join(', ')}）に一致。定型キーワード無し`,
      scores,
      keywords: { routine: [], design: designHits },
    };
  }
  if (scores.design > 0 && scores.routine > 0) {
    // 両方にヒット → 多い方を優先
    if (scores.design >= scores.routine * 2) {
      return {
        category: 'design',
        reason: `意匠キーワードが定型の2倍以上（${scores.design} vs ${scores.routine}）。意匠扱い`,
        scores,
        keywords: { routine: routineHits, design: designHits },
      };
    }
    if (scores.routine >= scores.design * 2) {
      return {
        category: 'routine',
        reason: `定型キーワードが意匠の2倍以上（${scores.routine} vs ${scores.design}）。定型扱い`,
        scores,
        keywords: { routine: routineHits, design: designHits },
      };
    }
    return {
      category: 'mixed',
      reason: `定型${scores.routine}件と意匠${scores.design}件が混在。上位判断が必要`,
      scores,
      keywords: { routine: routineHits, design: designHits },
    };
  }

  // デフォルト: routine（コスト優先）
  return {
    category: 'routine',
    reason: `キーワード一致無し（定型=${scores.routine}, 意匠=${scores.design}）。デフォルト定型扱い`,
    scores,
    keywords: { routine: [], design: [] },
  };
}

/**
 * 分類結果からルーティング先情報を返す
 * @param {'routine'|'design'|'mixed'} category
 * @returns {{ lane: string, provider: string, model: string, description: string }}
 */
export function routeForCategory(category) {
  const ROUTES = {
    routine: {
      lane: 'llm-ask',
      provider: 'deepseek',
      model: 'deepseek/deepseek-v4-flash',
      description: 'オープンウェイト（定型ジョブ）',
    },
    design: {
      lane: 'claude',
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      description: '現行モデル（意匠・構造判断）',
    },
    mixed: {
      lane: 'claude',
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      description: '混在のため上位モデルで処理',
    },
  };
  return ROUTES[category] || ROUTES.routine;
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

function printUsage() {
  console.log(`使い方: node tools/booth-task-classifier.mjs [オプション]

オプション:
  --task <文>        タスクの説明（必須または --task-file）
  --task-file <path>  タスク説明が書かれたファイル
  --json              JSON形式で出力
  --list-tasks        定義済みキーワード一覧を表示
  --route-only        ルーティング先のみ表示
  --help              このヘルプを表示
`);
}

function printKeywordList() {
  console.log('=== 定型ジョブ（routine）キーワード ===');
  for (const kw of ROUTINE_KEYWORDS) {
    const group = kw.includes('転') || kw.includes('写') || kw.includes('抽出') || kw.includes('一覧') || kw.includes('リスト') || kw.includes('pick') || kw.includes('copy') ? '転記・抽出' :
      kw.includes('表記') || kw.includes('統一') || kw.includes('修正') || kw.includes('typo') || kw.includes('スペル') || kw.includes('誤字') || kw.includes('脱字') || kw.includes('チェック') || kw.includes('確認') || kw.includes('校正') ? '表記ゆれ・修正' :
      kw.includes('要約') || kw.includes('サマリ') || kw.includes('まとめ') || kw.includes('整理') || kw.includes('分類') || kw.includes('仕分') ? '要約・整理' :
      kw.includes('フォーマット') || kw.includes('変換') || kw.includes('CSV') || kw.includes('JSON') || kw.includes('整形') || kw.includes('format') ? 'フォーマット変換' :
      kw.includes('チェックリスト') || kw.includes('checklist') ? 'チェックリスト' :
      kw.includes('入力') || kw.includes('fill') || kw.includes('form') ? '定型データ入力' :
      '計算';
    console.log(`  [${group}] ${kw}`);
  }
  console.log('\n=== 意匠・構造判断（design）キーワード ===');
  for (const kw of DESIGN_KEYWORDS) {
    const group = kw.includes('デザイン') || kw.includes('意匠') || kw.includes('レイアウト') || kw.includes('コンセプト') || kw.includes('カラー') || kw.includes('グラフィック') || kw.includes('素材') || kw.includes('質感') ? 'デザイン・意匠' :
      kw.includes('構造') || kw.includes('施工') || kw.includes('法規') || kw.includes('安全') || kw.includes('耐荷重') ? '構造・施工' :
      kw.includes('企画') || kw.includes('戦略') || kw.includes('ゾーニング') || kw.includes('導線') || kw.includes('最適化') ? '企画・戦略' :
      '判断・決定';
    console.log(`  [${group}] ${kw}`);
  }
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help')) {
    printUsage();
    process.exit(0);
  }

  if (args.includes('--list-tasks')) {
    printKeywordList();
    process.exit(0);
  }

  // タスク文の取得
  let taskText = '';
  const taskIdx = args.indexOf('--task');
  if (taskIdx >= 0 && taskIdx + 1 < args.length) {
    taskText = args[taskIdx + 1];
  }
  const fileIdx = args.indexOf('--task-file');
  if (fileIdx >= 0 && fileIdx + 1 < args.length) {
    const { readFileSync } = await import('node:fs');
    taskText = readFileSync(args[fileIdx + 1], 'utf-8').trim();
  }

  if (!taskText) {
    console.error('エラー: --task または --task-file でタスクを指定してください');
    printUsage();
    process.exit(1);
  }

  const jsonOutput = args.includes('--json');
  const routeOnly = args.includes('--route-only');

  const classification = classifyBoothTask(taskText);

  if (routeOnly) {
    const route = routeForCategory(classification.category);
    if (jsonOutput) {
      console.log(JSON.stringify({ category: classification.category, route }, null, 2));
    } else {
      console.log(`分類: ${classification.category}`);
      console.log(`ルーティング先: ${route.provider}/${route.model}`);
      console.log(`説明: ${route.description}`);
    }
    process.exit(0);
  }

  if (jsonOutput) {
    console.log(JSON.stringify({
      task: taskText,
      classification,
      route: routeForCategory(classification.category),
    }, null, 2));
  } else {
    console.log(`タスク: ${taskText.slice(0, 80)}${taskText.length > 80 ? '...' : ''}`);
    console.log(`分類: ${classification.category}`);
    console.log(`理由: ${classification.reason}`);
    console.log(`スコア: routine=${classification.scores.routine}, design=${classification.scores.design}`);
    if (classification.keywords.routine.length > 0) {
      console.log(`定型キーワード: ${classification.keywords.routine.join(', ')}`);
    }
    if (classification.keywords.design.length > 0) {
      console.log(`意匠キーワード: ${classification.keywords.design.join(', ')}`);
    }
    const route = routeForCategory(classification.category);
    console.log(`\nルーティング先: ${route.provider}/${route.model} (${route.description})`);
  }
}

if (isEntry(import.meta.url)) {
  main().catch(err => {
    console.error('エラー:', err.message);
    process.exit(1);
  });
}
