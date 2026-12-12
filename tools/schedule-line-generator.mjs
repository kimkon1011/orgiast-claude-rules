#!/usr/bin/env node
/**
 * schedule-line-generator.mjs — X-0065: スケジュール表に確認・修正・休業の3行を追加
 */

import { parseArgs } from 'node:util';

// ---- 利用手順とプロンプトテンプレート ----

export const PROMPT_1_GENERATE_SCHEDULE = `【案件スケジュール表生成】

以下の案件条件に基づいて、スケジュール表を作成してください。

## 案件条件
- 案件名: {PROJECT_NAME}
- 開始予定日: {START_DATE}
- 納期: {DEADLINE}
- 主要マイルストーン: {MILESTONES}

## 出力形式
Markdown テーブルで以下の列を含むスケジュール表:
| フェーズ | 作業内容 | 担当 | 予定開始日 | 予定終了日 | 所要日数 |

## 注記
- 各フェーズは現実的な工期を反映してください
- 夜間作業・休日作業の想定は含めないでください
- 重要な待機期間（先方確認、外注納期など）は明記してください`;

export const PROMPT_2_ADD_BUFFER_LINES = `【スケジュール表に確認・修正・休業の3行を追加】

上記のスケジュール表に、以下の3行を追加してください：

1. **先方の社内確認** - クライアント側で提案や成果物を内部確認する期間
2. **修正の往復** - クライアント確認後の修正指摘への対応期間
3. **先方の休業期間** - GW・夏季休暇・年末年始など、先方が対応できない期間

## 条件
- 各行の「所要日数」は **空欄** にしてください
- 各行に予定開始日・予定終了日の欄を含めてください
- 私が過去の同様な案件の実績で埋めます

## 出力形式
Markdown テーブル形式で、元のテーブルに以下の3行を追加したバージョンを返してください（位置は現実的な順序で）`;

export const PHASE_3_USAGE_PATTERN = `【過去案件実績から空欄を埋める手順】

1. 手元の過去ブース案件（またはその他の類似案件）をスプレッドシートで開く
2. その案件の実績から：
   - 先方社内確認: 何日かかったか
   - 修正往復: 何回・何日かかったか
   - 先方休業: どの期間が該当したか
3. 生成されたスケジュール表の3行の「所要日数」欄に実績を入力
4. 納期が変わる場合は、全体の日程を再調整`;

export function getUsageGuide() {
  return {
    title: 'AIニュース提案 X-0065: スケジュール表に確認・修正・休業の3行を空欄追加',
    phases: [
      {
        phase: 1,
        title: '初期スケジュール表の生成',
        prompt: PROMPT_1_GENERATE_SCHEDULE,
      },
      {
        phase: 2,
        title: '確認・修正・休業の3行を追加',
        prompt: PROMPT_2_ADD_BUFFER_LINES,
      },
      {
        phase: 3,
        title: '過去案件実績から空欄を埋める',
        guide: PHASE_3_USAGE_PATTERN,
      },
    ],
  };
}

export function validatePrompts() {
  const prompts = [
    { name: 'PROMPT_1', content: PROMPT_1_GENERATE_SCHEDULE },
    { name: 'PROMPT_2', content: PROMPT_2_ADD_BUFFER_LINES },
  ];

  const results = [];
  for (const { name, content } of prompts) {
    const checks = {
      name,
      hasTable: /テーブル|表格|markdown/i.test(content),
      hasDates: /日付|開始|終了|予定/i.test(content),
      hasDuration: /日数|所要|期間/i.test(content),
      isNonEmpty: content.trim().length > 0,
    };
    checks.valid = Object.values(checks).slice(1).every(v => v);
    results.push(checks);
  }

  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean' },
      'prompt-1': { type: 'boolean' },
      'prompt-2': { type: 'boolean' },
      validate: { type: 'boolean' },
    },
  });

  if (values.help || (!values['prompt-1'] && !values['prompt-2'] && !values.validate)) {
    console.log('Usage: node tools/schedule-line-generator.mjs [--prompt-1] [--prompt-2] [--validate]');
    process.exit(0);
  }

  if (values['prompt-1']) {
    console.log(PROMPT_1_GENERATE_SCHEDULE);
  }

  if (values['prompt-2']) {
    console.log(PROMPT_2_ADD_BUFFER_LINES);
  }

  if (values.validate) {
    const results = validatePrompts();
    for (const result of results) {
      console.log(`${result.name}: ${result.valid ? '✓' : '✗'}`);
    }
  }
}
