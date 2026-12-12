#!/usr/bin/env node
/**
 * X-0087: ルールファイル生成ツール
 *
 * タスクの説明から、ルールファーストサイクルに必要な3ファイルを生成する:
 * 1. CLAUDE.md またはルールファイル（制約・判断基準）
 * 2. テストファイル（done定義のスケルトン）
 * 3. summary.md（再開用テンプレート）
 *
 * 使用例:
 *   node tools/x0087-rule-file-first.mjs --task "展示会ブース見積API" --dir ./my-project
 *   node tools/x0087-rule-file-first.mjs --task "サイト改修" --dir ./site --json
 */

import fs from 'node:fs';
import path from 'node:path';

const VERSION = '1.0.0';

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { task: '', dir: process.cwd(), json: false };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--task':
        opts.task = args[++i] || '';
        break;
      case '--dir':
        opts.dir = args[++i] || process.cwd();
        break;
      case '--json':
        opts.json = true;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
      case '--version':
        console.log(VERSION);
        process.exit(0);
      default:
        // positional: treat as task
        if (!opts.task) opts.task = args[i];
    }
  }

  if (!opts.task) {
    console.error('エラー: --task または引数でタスク名を指定してください');
    console.error('使用例: node tools/x0087-rule-file-first.mjs --task "展示会ブース見積"');
    process.exit(1);
  }

  return opts;
}

function printHelp() {
  console.log(`
x0087-rule-file-first.mjs — ルールファーストサイクルの3ファイルを生成

使用法:
  node tools/x0087-rule-file-first.mjs --task "<タスク名>" [--dir <出力先>] [--json]

オプション:
  --task <タスク名>   タスクの説明（必須）
  --dir <パス>        出力先ディレクトリ（デフォルト: カレントディレクトリ）
  --json              JSON形式で出力（ファイルは作成しない）
  --help, -h          このヘルプを表示
  --version           バージョンを表示

例:
  node tools/x0087-rule-file-first.mjs --task "展示会ブース見積API"
  node tools/x0087-rule-file-first.mjs --task "サイト改修" --dir ./site --json
`);
}

function sanitizeName(name) {
  return name
    .replace(/[^a-zA-Z0-9぀-ゟ゠-ヿ一-鿿_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
}

function generateRuleFile(task) {
  const safeName = sanitizeName(task);
  return `# ${task} — プロジェクトルール

## 制約
- TODO: 変更していいファイル・ディレクトリ
- TODO: 変更してはいけないファイル・ディレクトリ
- TODO: 従うべきコーディング規約

## アーキテクチャ判断基準
- TODO: 使用する技術スタック
- TODO: データの流れ
- TODO: エラーハンドリング方針

## doneの定義
- [ ] テストが全て通っている
- [ ] 各変更を一文で説明できる
- [ ] ルールファイルに沿っている

## 命名規則
- TODO: ファイル名
- TODO: 関数名
- TODO: 変数名
`;
}

function generateTestFile(task) {
  const safeName = sanitizeName(task);
  return `import assert from 'node:assert';
import { describe, it } from 'node:test';

// TODO: 実際の実装に合わせてインポートを修正
// import { yourFunction } from './your-module.mjs';

describe('${task}', () => {
  it('TODO: 正常系のテストケースを定義する', () => {
    // Arrange
    const input = 'TODO';
    const expected = 'TODO';

    // Act
    // const result = yourFunction(input);

    // Assert
    // assert.strictEqual(result, expected);
  });

  it('TODO: 異常系のテストケースを定義する', () => {
    // Arrange
    const badInput = null;

    // Act / Assert
    // assert.throws(() => yourFunction(badInput));
  });
});
`;
}

function generateSummaryFile(task) {
  return `# ${task} — セッションサマリー

## セッション情報
- 開始日時: ${new Date().toISOString().slice(0, 16).replace('T', ' ')}
- タスク: ${task}

## 完了
- TODO: このセッションで完了したこと

## 残り
- TODO: 次セッションでやること

## 保留・判断待ち
- TODO: 外部からの判断が必要な事項

## 次のアクション
1. TODO: 最初のアクション
`;
}

export function generateAll(task) {
  return {
    ruleFile: generateRuleFile(task),
    testFile: generateTestFile(task),
    summaryFile: generateSummaryFile(task),
    meta: {
      version: VERSION,
      generatedAt: new Date().toISOString(),
      task,
    },
  };
}

function main() {
  const opts = parseArgs();
  const result = generateAll(opts.task);

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const dir = opts.dir;
  const safeName = sanitizeName(opts.task);

  // CLAUDE.md
  const rulePath = path.join(dir, `CLAUDE-${safeName}.md`);
  fs.writeFileSync(rulePath, result.ruleFile, 'utf-8');
  console.log(`✅ ルールファイル作成: ${rulePath}`);

  // Test file
  const testPath = path.join(dir, `${safeName}.test.mjs`);
  fs.writeFileSync(testPath, result.testFile, 'utf-8');
  console.log(`✅ テストファイル作成: ${testPath}`);

  // Summary
  const summaryPath = path.join(dir, `${safeName}-summary.md`);
  fs.writeFileSync(summaryPath, result.summaryFile, 'utf-8');
  console.log(`✅ サマリーファイル作成: ${summaryPath}`);
}

// Run if executed directly
if (process.argv[1] && (process.argv[1].endsWith('x0087-rule-file-first.mjs') || process.argv[1].endsWith('x0087-rule-file-first'))) {
  main();
}