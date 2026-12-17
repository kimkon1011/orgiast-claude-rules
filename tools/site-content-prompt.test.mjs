import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSiteContentPrompt } from './site-content-prompt.mjs';

const common = {
  audience: '展示会への出展を検討している企業担当者',
  facts: ['サービス名: Re:ブース', '運営会社: 株式会社オージャスト'],
  callToAction: '無料相談へ案内する',
};

test('ブース説明は役割、出力形式、確認手順を固定順で含む', () => {
  const prompt = buildSiteContentPrompt('booth-description', {
    ...common,
    title: 'Re:ブースの説明',
  });

  const role = prompt.indexOf('## 1. 役割');
  const format = prompt.indexOf('## 4. 出力形式');
  const verification = prompt.indexOf('## 5. 確認手順');
  assert.equal(role, 0);
  assert.ok(role < format && format < verification);
  assert.match(prompt, /見出し\|本文\|CTA/);
  assert.match(prompt, /入力事実と1文ずつ照合/);
  assert.match(prompt, /推測で補わず「要確認」/);
});

test('イベント案内は日時・会場の照合と案内用の出力契約を含む', () => {
  const prompt = buildSiteContentPrompt('event-guide', {
    ...common,
    title: '製造業向け展示会のご案内',
    facts: [...common.facts, '会期: 2027-02-03〜05', '会場: 東京ビッグサイト'],
  });

  assert.match(prompt, /概要\|日時・会場\|対象者\|参加方法\|CTA/);
  assert.match(prompt, /日時・曜日・会場・申込条件/);
  assert.match(prompt, /2027-02-03〜05/);
});

test('必須入力不足と未対応コンテンツ種別を拒否する', () => {
  assert.throws(
    () => buildSiteContentPrompt('booth-description', { ...common, title: '' }),
    /title/,
  );
  assert.throws(
    () => buildSiteContentPrompt('other', { ...common, title: 'x' }),
    /未対応のtype/,
  );
});

test('同じ入力から同じプロンプトを再現する', () => {
  const input = { ...common, title: 'Re:ブースの説明' };
  assert.equal(
    buildSiteContentPrompt('booth-description', input),
    buildSiteContentPrompt('booth-description', input),
  );
});
