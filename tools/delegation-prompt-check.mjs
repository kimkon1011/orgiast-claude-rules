#!/usr/bin/env node
import { track, cliTarget } from './lib/send-hold.mjs';
// 委任文（他AI・グロボ・ふわ・サブエージェントへの指示文）を検査する
// 探す→広げて再捜索→それでも無ければ聞く の順序と広い検索語を要求する
//
// 使い方:
//   node tools/delegation-prompt-check.mjs --file <指示文.txt>
//   node tools/delegation-prompt-check.mjs --text "指示文の文字列"
//
// 終了コード: 0=pass, 2=block, 1=エラー

import { readFile } from 'node:fs/promises';
import { judge as judgeSearchTarget, formatIssue } from './lib/search-target-check.mjs';
import { isEntry } from './is-entry.mjs';
import { countProviderNames } from './lib/search-widen-terms.mjs';

// 並行禁止パターン
const PARALLEL_PATTERNS = [
  /並行して(よい|良い|構わない|問題ない|差し支えない|可)/,
  /並行して(送|聞|質問)/,
  /(送信|質問).{0,12}並行/,
  /探しながら(送|聞|質問)/,
  /同時に(送|聞|質問)/,
  /(送信|質問).{0,8}(と同時|ながら)/,
];

// 順序パターン: 探す→広げて再捜索→聞く の順序が書かれているか
const ORDER_PATTERNS = [
  // 探す→広げる→聞く の順序
  /探.{0,20}(広げ|再.{0,4}探|見つから).{0,40}(聞|質問|尋)/,
  // 広げて探し直す
  /(範囲|語).{0,8}(広げ|増や|追加).{0,20}(探|検索)/,
  // 見つからなければ聞く
  /見つから.{0,6}(なければ|なけれ|なかっ|ない).{0,20}(聞|質問|尋)/,
  // 推測で絞らない
  /推測.{0,8}(絞|決|限定)/,
  // 広い検索語
  /(広い|複数|多様).{0,8}(検索|探|語)/,
];

// 広い検索語の指示パターン
const WIDE_TERM_PATTERNS = [
  /場所.{0,4}(名|住所)/,
  /用途.{0,4}(の)?言葉/,
  /主要事業者/,
  /事業者.{0,4}(複数|全部|各社|一覧)/,
  /表記ゆれ/,
  /略称/,
  /英字/,
  /別アカウント/,
  /別.{0,4}(保存|保管|場所)/,
];

// 事業者名を1社に絞っているか（検出用）
const SINGLE_PROVIDER_HINT = /(?:は|を|で|が)\s*[^。、\n]{0,30}(?:のみ|だけ|に絞|に限)/;

export function judge(text) {
  const reasons = [];
  const warnings = [];

  // 1. 並行禁止チェック
  for (const re of PARALLEL_PATTERNS) {
    if (re.test(text)) {
      reasons.push('質問・送信と捜索を並行させる文言がある');
      break;
    }
  }

  // 2. 順序（探す→広げて再捜索→聞く）が書かれているか
  const hasOrder = ORDER_PATTERNS.some((re) => re.test(text));
  if (!hasOrder) {
    reasons.push('探す→広げて再捜索→聞く の順序が書かれていない');
  }

  // 3. 広い検索語の指示があるか
  const hasWideTerms = WIDE_TERM_PATTERNS.some((re) => re.test(text));
  if (!hasWideTerms) {
    reasons.push('広い検索語（場所・用途・主要事業者複数・表記ゆれ・別アカウント）の指示が無い');
  }

  // 3b. 標準リストの Beeper全チャット（全サービス・個人・グループ）が書かれているか
  const hasBeeperAll = /Beeper/i.test(text) && /全(サービス|チャット|部のチャット)/.test(text) &&
    /(個人|グループ)/.test(text);
  if (!hasBeeperAll) {
    reasons.push('探す場所に「Beeper全チャット（LINE・Messenger・Discord・WhatsAppなど全サービス、個人・グループすべて）」が書かれていない');
  }

  // 4. 「推測で絞らない／決めつけない」趣旨
  const hasNoGuess = /推測.{0,20}(絞|決めつけ|決|限定)/.test(text);
  if (!hasNoGuess) {
    warnings.push('「推測で絞らない／決めつけない」趣旨が無い');
  }

  // 5. 事業者名を1社に絞る指示がないか
  if (SINGLE_PROVIDER_HINT.test(text)) {
    warnings.push('事業者名を1社に絞る指示がないか確認');
  }

  if (reasons.length === 0) {
    const result = { verdict: 'pass', reasons: ['全項目合格'] };
    if (warnings.length > 0) result.warnings = warnings;
    return result;
  }
  const result = { verdict: 'block', reasons };
  if (warnings.length > 0) result.warnings = warnings;
  return result;
}

// CLI
if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  let text = '';

  const fileIndex = args.indexOf('--file');
  if (fileIndex !== -1 && args[fileIndex + 1]) {
    try {
      text = await readFile(args[fileIndex + 1], 'utf8');
    } catch (err) {
      console.error(`ファイル読み取りエラー: ${err.message}`);
      process.exit(1);
    }
  }

  const textIndex = args.indexOf('--text');
  if (textIndex !== -1 && args[textIndex + 1]) {
    text = args[textIndex + 1];
  }

  if (!text) {
    console.error('使い方: node tools/delegation-prompt-check.mjs --file <指示文.txt>');
    console.error('または: node tools/delegation-prompt-check.mjs --text "指示文の文字列"');
    process.exit(1);
  }

  const result = judge(text);
  for (const issue of judgeSearchTarget(text).issues) console.error(`[注意] ${formatIssue(issue)}`);
  console.log(JSON.stringify(result, null, 2));
  const target = cliTarget(args);
  if (target.to || target.channel || target.holdId) track({ ...target, text, check:'delegation-prompt-check', reasons:result.reasons }, result.verdict !== 'block');
  if (result.verdict === 'block') {
    process.exit(2);
  }
}
