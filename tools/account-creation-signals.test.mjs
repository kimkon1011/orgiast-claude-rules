import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectCreationInText, mergeWithRecentContext, detectCreationInMail, detectCreationInToolUses } from './lib/account-creation-signals.mjs';
import { loadAccountConfig } from './lib/ai-account-ledger.mjs';
const config = loadAccountConfig();
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/account-ledger/fuwa-20261212.json', import.meta.url), 'utf8')).messages;

test('実発言は作成報告だけを検知し、別名と同一送り手の10分文脈でドメインを補完する', () => {
  for (const id of ['real-031838', 'real-040654', 'real-055017', 'real-091505']) assert.deepEqual(detectCreationInText(fixture.find(m => m.id === id).text, config), []);
  const m = fixture.find(m => m.id === 'real-040948');
  const event = detectCreationInText(m.text, config)[0];
  assert.equal(event.domain, 'beds24.com'); assert.equal(event.username, 'testowner01');
  const unresolved = detectCreationInText(m.text, { serviceAliases: {} }).map(e => ({ ...e, at: m.timestamp, senderName: m.senderName }));
  assert.equal(unresolved[0].domain, null);
  assert.equal(mergeWithRecentContext(unresolved, fixture)[0].domain, 'beds24.com');
  assert.equal(mergeWithRecentContext(unresolved, fixture.map(x => ({ ...x, senderName: '別人' })))[0].domain, null);
  assert.equal(mergeWithRecentContext(unresolved, fixture.map(x => ({ ...x, timestamp: '2026-12-12T00:00:00Z' })))[0].domain, null);
});

test('否定・失敗・依頼・予定・条件文・施設登録は作成にしない', () => {
  for (const text of ['アカウント作成はできませんでした', 'アカウントを作成してください', '明日アカウントを作成する予定です', 'アカウントを作成しましたが失敗しました', 'アカウントを作成しましたか、確認をお願いします', 'アカウントを作成します。', 'アカウントを作成すれば使えます', '施設登録が完了しました', '法人認証の提出を完了しました', '申込を開始しました']) assert.equal(detectCreationInText(text, config).length, 0, text);
});

test('日本語・英語の肯定文、href、ユーザー名を検知しBrowser行単独は検知しない', () => {
  for (const text of ['アカウントは作成できました', 'アカウントを作成しました', '会員登録が完了しました', 'ユーザー登録しました', 'トライアルアカウントを開設しました', 'サインアップ完了', 'account created', 'signed up']) assert.equal(detectCreationInText(text, config).length, 1, text);
  const event = detectCreationInText('<p><a href="https://control.beds24.com/signup">アカウントを作成しました</a>（ログインID: "user+1@example.com"）</p>', config)[0];
  assert.equal(event.domain, 'beds24.com'); assert.equal(event.username, 'user+1@example.com');
  assert.equal(detectCreationInText('Browser: Xアカウント作成とインスタ定期配信設定 (完了) https://search.google.com/x', config).length, 0);
  assert.equal(detectCreationInText('Beds24のアカウントを作成しました（ユーザー名「testowner01」）', config)[0].username, 'testowner01');
});

test('事故33の実文から楽天の作成・ドメイン・登録メールを検知する', () => {
  const text = '楽天の登録が完了し、購入準備も整いました。 1. 会員登録：完了（mailto:lahaina.ushimado@gmail.com lahaina.ushimado@gmail.com、野村 功勇でサインイン確認済み）…';
  const events = detectCreationInText(text, config);
  assert.equal(events.length, 1);
  assert.equal(events[0].domain, 'rakuten.co.jp');
  assert.equal(events[0].signupEmail, 'lahaina.ushimado@gmail.com');
});

test('区切り文字はアカウント系だけに適用する', () => {
  for (const text of ['会員登録：完了', 'アカウント作成: 完了', 'ユーザー登録 → 完了']) assert.equal(detectCreationInText(text, config).length, 1, text);
  for (const text of ['購入準備：完了', 'ファイル登録：完了']) assert.equal(detectCreationInText(text, config).length, 0, text);
});

test('メールは強い件名だけを検知し広告を除外する', () => {
  const mail = subject => detectCreationInMail({ from: 'Mock <no-reply@mail.mock-signup.test>', subject });
  for (const subject of ['Welcome to our December sale', 'ニュースレター登録のご案内（キャンペーン）', 'Welcome to X newsletter', '今週のお知らせ']) assert.equal(mail(subject), null);
  for (const subject of ['ファイル登録完了', '予約登録完了', '利用登録完了', 'パートナーシップ登録完了']) assert.equal(mail(subject), null, subject);
  for (const subject of ['【弥生】弥生ID登録完了のお知らせ', '【TOYOTAアカウント】登録完了のお知らせ', 'Welcome to TurboScribe! 🚀', 'Your account has been created', 'メールアドレスの確認（verify your email）', '会員登録が完了しました', 'confirm your registration', 'your account is ready', 'login details', 'アカウント登録完了のお知らせ', 'ご登録ありがとう', '初期パスワード']) assert.equal(mail(subject).domain, 'mock-signup.test', subject);
});

test('ブラウザ系tool_useのsignup URLだけを拾いクエリは残さない', () => {
  assert.deepEqual(detectCreationInToolUses([{ name: 'Bash', input: { text: 'https://example.com/signup' } }]), []);
  assert.deepEqual(detectCreationInToolUses([{ name: 'browser', input: { url: 'https://example.com/login' } }]), []);
  for (const key of ['url', 'URL', 'text']) {
    const signal = detectCreationInToolUses([{ name: 'mcp__chrome_navigate', input: { [key]: 'https://app.example.co.jp/signup?token=test-secret' } }])[0];
    assert.equal(signal.domain, 'example.co.jp'); assert.equal(signal.signal, 'signup-url'); assert.ok(!signal.url.includes('test-secret'));
  }
});
