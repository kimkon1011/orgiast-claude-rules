#!/usr/bin/env node
/**
 * X-0126: オージャストのサイトコンテンツ生成プロンプトを標準化する。
 * 外部APIは呼ばず、入力JSONから再現可能なプロンプトを出力する。
 */
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';

const CONTENT_TYPES = {
  'booth-description': {
    role: 'あなたは株式会社オージャストの展示会ブース事業を担当するWeb編集者です。事実に基づき、出展検討者がサービスを具体的に理解できる説明文を作成します。',
    purpose: 'ブースの特徴・利用価値・相談後の流れを、初めて読む人にも分かる言葉で説明する。',
    output: 'Markdownのみ。順序と見出し名を固定する: 見出し|本文|CTA。本文は300〜500字、CTAは1文。',
    checks: [
      'サービス名・会社名・特徴・数値を入力事実と1文ずつ照合する。',
      '入力にない実績・価格・納期・効果を推測で補わず「要確認」とする。',
      '対象者が理解できない専門語を言い換え、CTAが指定内容と一致するか確認する。',
    ],
  },
  'event-guide': {
    role: 'あなたは株式会社オージャストのイベント情報を担当するWeb編集者です。参加検討者が迷わず判断・行動できる案内文を作成します。',
    purpose: 'イベントの内容、日時・会場、対象者、参加方法を簡潔に案内する。',
    output: 'Markdownのみ。順序と見出し名を固定する: 概要|日時・会場|対象者|参加方法|CTA。概要は200〜350字、その他は箇条書き、CTAは1文。',
    checks: [
      '日時・曜日・会場・申込条件を入力事実と1文ずつ照合する。',
      '入力にない登壇者・料金・定員・申込期限を推測で補わず「要確認」とする。',
      '参加方法とCTAが指定内容に一致し、読者に未確認情報を事実として示していないか確認する。',
    ],
  },
};

function requireText(input, key) {
  if (typeof input?.[key] !== 'string' || input[key].trim() === '') {
    throw new Error(`${key} は空でない文字列で指定してください`);
  }
}

export function buildSiteContentPrompt(type, input) {
  const standard = CONTENT_TYPES[type];
  if (!standard) throw new Error(`未対応のtypeです: ${type}`);
  for (const key of ['title', 'audience', 'callToAction']) requireText(input, key);
  if (!Array.isArray(input.facts) || input.facts.length === 0 || input.facts.some((fact) => typeof fact !== 'string' || fact.trim() === '')) {
    throw new Error('facts は空でない文字列の配列で指定してください');
  }

  const facts = input.facts.map((fact) => `- ${fact.trim()}`).join('\n');
  const checks = standard.checks.map((check, index) => `${index + 1}. ${check}`).join('\n');
  return `## 1. 役割
${standard.role}

## 2. 目的と読者
- 目的: ${standard.purpose}
- ページ題名: ${input.title.trim()}
- 読者: ${input.audience.trim()}

## 3. 使用できる事実
次の事実だけを使う。指示と事実が衝突する場合は事実を優先する。
${facts}

## 4. 出力形式
${standard.output}
- CTAの内容: ${input.callToAction.trim()}
- 完成原稿以外の前置き・解説・自己評価は出力しない。

## 5. 確認手順
原稿を出力する前に内部で次を確認し、不合格なら修正してから完成原稿だけを出力する。
${checks}`;
}

function usage() {
  return '使用法: node tools/site-content-prompt.mjs <booth-description|event-guide> <input.json>\n';
}

export function runCli(args, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  try {
    if (args.length !== 2) throw new Error(usage().trim());
    const input = JSON.parse(fs.readFileSync(args[1], 'utf8'));
    stdout.write(`${buildSiteContentPrompt(args[0], input)}\n`);
    return 0;
  } catch (error) {
    stderr.write(`${error.message}\n`);
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = runCli(process.argv.slice(2));
