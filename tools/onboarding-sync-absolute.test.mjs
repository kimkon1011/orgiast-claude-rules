import { readCanonicalFile } from './rules-canon.mjs';
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { extractAbsoluteRules, placeAbsoluteBlock, mirrorAbsoluteRules, build, makeIndex, applyOnboardingDocuments, COMMON_INDEX_MAX_BYTES, CLAUDE_GROWTH_MAX_BYTES, ABSOLUTE_BEGIN, ABSOLUTE_END } from './onboarding-sync.mjs';
import { ABSOLUTE_RULES_SYSTEM } from './lib/absolute-rules.mjs';
import { TEMA_RULE_HEADINGS } from './lib/tema-rules.mjs';
import { CARD_NOTICE } from './lib/approval-cards.mjs';
const onboarding = readCanonicalFile(new URL('../ONBOARDING.md', import.meta.url), 'utf8');
test('ONBOARDING の絶対ルール節を抜き出す（スピード最重視が先頭、バッファ20%が続く）', () => {
  const rules = extractAbsoluteRules(onboarding);
  assert.match(rules, /^# 🛑 絶対ルール/);
  const speed = rules.indexOf('スピードの経済価値を最重視。早ければ後で間違いを訂正でき、手配先も見つかり、安い方法を選べる。遅いと人探しが困難、間違えても止める時間がなく、人間の心的ストレスも高くなり、問題解決が圧倒的に困難になる。受けたら即着手、前倒しで進める。'), buffer = rules.indexOf('すべて前倒し・バッファ20%以上');
  assert.ok(speed > 0 && buffer > speed);
  assert.ok(!rules.includes('人の手間はAIの効率より優先'), '次の節は含めない');
  assert.match(rules, /BEGIN: 一回にまとめる/);
  assert.match(rules, /訪問に限らず、印刷・発送・依頼・判断カードにも同じく適用する/);
  assert.match(rules, /000は会社の業務に使う/); // stale strict-PC paragraph quarantined
  assert.doesNotMatch(rules, /担当外のPCでは再開しない/); // conflicting paragraph quarantined in CONFLICTS.md
  assert.match(rules, /手続き代行の即時開始ルール/);
  assert.match(rules, /検証をユーザーに任せること自体が差し戻しにあたる/);
  assert.match(rules, /手順相談の形でも、説明や「代行しましょうか」の確認で終わらせず/);
  assert.match(rules, /期限確認と訪問集約/);
  assert.match(rules, /間に合わない選択肢.*最初から出さない/);
  assert.match(rules, /訪問しなくて済む道を先に調べる/);
  assert.match(rules, /同じ方法を繰り返さない。作業中のブラウザでGmailなどの受信トレイを直接開き/);
  assert.match(rules, /コードをチャットに書かないことはそのまま守る。「取得できない」で止まらない/);
  assert.match(rules, /空港・フライト案内の検証ルール/);
  assert.match(rules, /フライトトラッカー（FlightAware など）のゲートは未確定として扱い/);
  assert.match(rules, /コンコースをまたいで変わったら/);
  assert.match(rules, /ユーザーが現地で見た情報を最優先する/);
  assert.match(rules, /公式マップで裏を取り/);
assert.match(rules, /再送分も含めて通算2回まで/);
  assert.match(rules, /3回目の参照は送らない/);
  assert.match(rules, /先送りしない/);
  assert.match(rules, /「実績のある経路」と過信しない/);
  assert.match(rules, /動く前にもう一度確かめる/);
  assert.match(rules, /所在確認と現地作業の割り振り/);
  assert.match(rules, /わからない人には割り振らない/);
  assert.match(rules, /店を離れる作業/);
  assert.match(rules, /追記6・2026-11-27/);
  assert.match(rules, /verification_code/);
  assert.match(rules, /両経路が尽きた後の最終手段/);
  assert.match(rules, /当該タスク内でのみ一時的に使い/);
  assert.match(rules, /条件保持ルール/);
  assert.match(rules, /条件を満たさない選択肢は提示しない/);
  assert.match(rules, /最上位の解釈原則/);
  assert.match(rules, /長期的利益の最大化に照らして解釈する/);
  assert.match(rules, /000は会社の業務に使う/);
  assert.match(rules, /佐藤さんは承認者ではない/);
  assert.ok(!rules.includes(['すべて佐藤優奈さん', 'に取る'].join('')));
  for (const heading of Object.values(TEMA_RULE_HEADINGS)) assert.ok(rules.includes(heading), `${heading} が絶対ルールの抽出結果に含まれる`);
  assert.ok(rules.includes(CARD_NOTICE), `${CARD_NOTICE} が絶対ルールの抽出結果に含まれる`);
  const mirrored = readCanonicalFile(new URL('../rules/absolute-rules.md', import.meta.url), 'utf8');
  assert.match(mirrored, /追記6・2026-11-27/);
});
test('BEGIN/END 内の見出しでは切れず、外の見出しで切れる', () => {
  const sample = '### 🛑 絶対ルール\nA\n<!-- BEGIN: x -->\n## 内側\nB\n<!-- END: x -->\n### 外側\nC';
  const rules = extractAbsoluteRules(sample);
  assert.match(rules, /## 内側/); assert.match(rules, /B/); assert.doesNotMatch(rules, /外側|C/);
});
test('ABSOLUTE_RULES_SYSTEM に認証コードと空港案内のルールを含む', () => {
  assert.match(ABSOLUTE_RULES_SYSTEM, /受信トレイを直接開き/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /コンコースをまたいで/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /通算2回まで/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /3回目の参照は送らない/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /先送りしない/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /実績のある経路/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /動く前にもう一度確かめる/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /verification_code/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /両経路が尽きた後の最終手段/);
  assert.match(ABSOLUTE_RULES_SYSTEM, /当該タスク内でのみ一時的に使い/);
});
test('絶対ルールはファイル最上部に1つだけ置かれ、再実行で増えない', () => {
  const rules = extractAbsoluteRules(onboarding);
  const local = '応答は必ず日本語\n\n';
  let text = build(local, makeIndex(onboarding), '2026-11-26').updated;
  text = placeAbsoluteBlock(text, rules);
  assert.ok(text.startsWith(ABSOLUTE_BEGIN));
  assert.ok(text.indexOf('応答は必ず日本語') > text.indexOf(ABSOLUTE_END));
  const again = placeAbsoluteBlock(build(text, makeIndex(onboarding), '2026-11-26').updated, rules);
  assert.equal(again, text);
  assert.equal(again.split(ABSOLUTE_BEGIN).length, 2);
});
test('Codex/Gemini の設定フォルダがある PC だけ AGENTS.md / GEMINI.md の先頭へ反映', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-'));
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'AGENTS.md'), '# local codex rules\n');
  const rules = extractAbsoluteRules(onboarding);
  assert.deepEqual(mirrorAbsoluteRules(home, rules).map(f => path.basename(f)), ['AGENTS.md']);
  const agents = readCanonicalFile(path.join(home, '.codex', 'AGENTS.md'), 'utf8');
  assert.ok(agents.startsWith(ABSOLUTE_BEGIN)); assert.match(agents, /# local codex rules/);
  assert.equal(fs.existsSync(path.join(home, '.gemini')), false);
  assert.deepEqual(mirrorAbsoluteRules(home, rules), []);
});

test('applyOnboardingDocuments は先頭ブロックを差し込み、索引を compact に保つ', () => {
  const current = '個人メモ\n' + 'x'.repeat(40 * 1024);
  const result = applyOnboardingDocuments(current, onboarding, '2026-11-27');
  assert.ok(result.updated.startsWith(ABSOLUTE_BEGIN));
  assert.match(result.updated, /手順相談の形でも、説明や「代行しましょうか」の確認で終わらせず/);
  assert.match(result.updated, /手続き代行の即時開始ルール/);
  assert.ok(Buffer.byteLength(result.index) < COMMON_INDEX_MAX_BYTES);
  assert.ok(Buffer.byteLength(result.updated) < Buffer.byteLength(current) + CLAUDE_GROWTH_MAX_BYTES);
  assert.ok(Buffer.byteLength(result.updated) < 200 * 1024);
});
test('applyOnboardingDocuments rejects an oversized common-rule index', () => {
  const chunk = '### 見出し\n' + 'あ'.repeat(200) + '。\n';
  const huge = chunk.repeat(Math.ceil(COMMON_INDEX_MAX_BYTES / 100) + 10);
  assert.throws(() => applyOnboardingDocuments('small', huge, '2026-11-27'), /index too large/);
});

test('大阪の割り振りを絶対ルール・配布文で統一し、再発事例を保存する', async (t) => {
  const { readRuleSource, convergeRuleNotices } = await import('./rules-canon.mjs');
  const rules = extractAbsoluteRules(readRuleSource('ONBOARDING.md'));
  const mirror = readRuleSource('rules/absolute-rules.md');
  for (const text of [rules, mirror, ABSOLUTE_RULES_SYSTEM, extractAbsoluteRules(onboarding)]) {
    assert.match(text, /大阪の作業は原則カフェスタッフへ。.*なっちゃん（野村那津子）には店を離れる作業.*だけ頼む。郵送は岡崎さん・澤口さんへ。/);
  }
  assert.match(rules, /再発事例: 2026-11-27.*なっちゃんだけ、という前提/);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'location-rules-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const only = ['.claude/CLAUDE.md'];
  const file = path.join(home, only[0]);
  convergeRuleNotices({ home });
  const fresh = fs.readFileSync(file, 'utf8');
  const previous = fresh.split('大阪のカフェ・事務所・東邦鋼業')[0];
  const old = fs.readFileSync(new URL('../RULES-MASTER.md', import.meta.url), 'utf8').match(/^- 大阪のカフェ、大阪事務所、東邦鋼業は同じ場所.*$/m)[0];
  for (const body of [previous, ABSOLUTE_BEGIN + '\n' + old + '\n' + previous + ABSOLUTE_END + '\n個別の指示\n']) {
    fs.writeFileSync(file, body);
    convergeRuleNotices({ home, only });
    const updated = fs.readFileSync(file, 'utf8');
    assert.equal(updated.split('大阪の作業は原則カフェスタッフへ').length, 2);
    assert.ok(!updated.includes(old));
    if (body.includes(ABSOLUTE_BEGIN)) assert.ok(updated.endsWith('個別の指示\n'));
    assert.deepEqual(convergeRuleNotices({ home, only }).changed, []);
  }
});
