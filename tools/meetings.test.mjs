import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getMeetings, setConfigPath, resetConfigPath, validateConfig } from './meetings.mjs';

// --- ヘルパー ---

const SAMPLE_MEETINGS = [
  { name: 'daily', title: 'デイリースクラム', schedule: '0 9 * * 1-5', description: '進捗共有', available: true },
  { name: 'weekly', title: '週次レビュー', schedule: '0 10 * * 5', description: '', available: true },
  { name: 'retro', title: '振り返り会', schedule: '0 11 * * 5', description: '改善点の共有', available: false },
  { name: 'client', title: 'クライアント定例', schedule: '0 14 * * 1', available: true },
];

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meetings-test-'));
  const configPath = path.join(dir, 'meetings-config.json');
  setConfigPath(configPath);
  return { dir, configPath };
}

function after(t, { dir, configPath }, meetings = SAMPLE_MEETINGS) {
  fs.writeFileSync(configPath, JSON.stringify({ meetings }), 'utf-8');
  t.after(() => {
    resetConfigPath();
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

// --- テスト ---

test('getMeetings() — 全件取得（フィルタなし）', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings();
  assert.equal(result.length, 4);
  assert.equal(result[0].name, 'daily');
  assert.equal(result[3].name, 'client');
});

test('getMeetings({}) — 空フィルタは全件', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings({});
  assert.equal(result.length, 4);
});

test('getMeetings({ available: true }) — 利用可能な会議のみ', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings({ available: true });
  assert.equal(result.length, 3);
  assert(result.every((m) => m.available === true));
});

test('getMeetings({ available: false }) — 利用不可の会議のみ', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings({ available: false });
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'retro');
});

test('getMeetings({ name: "daily" }) — 名前でフィルタ', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings({ name: 'daily' });
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'daily');
  assert.equal(result[0].title, 'デイリースクラム');
});

test('getMeetings({ name: "nonexistent" }) — 該当なし', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings({ name: 'nonexistent' });
  assert.equal(result.length, 0);
});

test('getMeetings({ available: true, name: "daily" }) — 複合フィルタ', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings({ available: true, name: 'daily' });
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'daily');
  assert.equal(result[0].available, true);
});

test('description undefined → （未設定）に置換', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings();
  // client は description が undefined
  const client = result.find((m) => m.name === 'client');
  assert.equal(client.description, '（未設定）');
});

test('description 空文字 → （未設定）に置換', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings();
  // weekly は description が空文字
  const weekly = result.find((m) => m.name === 'weekly');
  assert.equal(weekly.description, '（未設定）');
});

test('description 正常値 → そのまま', (t) => {
  const env = fixture();
  after(t, env);
  const result = getMeetings();
  // daily と retro は description が正常
  const daily = result.find((m) => m.name === 'daily');
  assert.equal(daily.description, '進捗共有');
  const retro = result.find((m) => m.name === 'retro');
  assert.equal(retro.description, '改善点の共有');
});

test('設定ファイルが存在しない → 空配列', (t) => {
  const env = fixture();
  // configPath を設定したがファイルを作成しない
  t.after(() => {
    resetConfigPath();
    fs.rmSync(env.dir, { recursive: true, force: true });
  });
  const result = getMeetings();
  assert.deepEqual(result, []);
});

test('設定ファイルのJSONが壊れている → 例外', (t) => {
  const env = fixture();
  fs.writeFileSync(env.configPath, 'invalid json{', 'utf-8');
  t.after(() => {
    resetConfigPath();
    fs.rmSync(env.dir, { recursive: true, force: true });
  });
  assert.throws(() => getMeetings(), /JSON/);
});

test('validateConfig — 正常な設定', () => {
  validateConfig({ meetings: [{ name: 'a', title: 'A', schedule: '0 9 * * *' }] });
  // 例外が投げられなければOK
});

test('validateConfig — null', () => {
  assert.throws(() => validateConfig(null), /ルート/);
});

test('validateConfig — meetings が配列でない', () => {
  assert.throws(() => validateConfig({ meetings: 'not-array' }), /配列/);
});

test('validateConfig — name 欠落', () => {
  assert.throws(
    () => validateConfig({ meetings: [{ title: 'A', schedule: '0 9 * * *' }] }),
    /name/
  );
});

test('validateConfig — title 欠落', () => {
  assert.throws(
    () => validateConfig({ meetings: [{ name: 'a', schedule: '0 9 * * *' }] }),
    /title/
  );
});

test('validateConfig — schedule 欠落', () => {
  assert.throws(
    () => validateConfig({ meetings: [{ name: 'a', title: 'A' }] }),
    /schedule/
  );
});

test('validateConfig — available が真偽値でない', () => {
  assert.throws(
    () => validateConfig({ meetings: [{ name: 'a', title: 'A', schedule: '0 9 * * *', available: 42 }] }),
    /真偽値/
  );
});

test('getMeetings は呼び出しごとに設定ファイルを再読み込みする', (t) => {
  const env = fixture();
  // まず1件の設定を書く
  fs.writeFileSync(env.configPath, JSON.stringify({ meetings: [{ name: 'only', title: 'Only', schedule: '0 9 * * *', available: true }] }), 'utf-8');
  t.after(() => {
    resetConfigPath();
    fs.rmSync(env.dir, { recursive: true, force: true });
  });

  const first = getMeetings();
  assert.equal(first.length, 1);

  // 設定を追加して再読み込み
  fs.writeFileSync(env.configPath, JSON.stringify({
    meetings: [
      { name: 'only', title: 'Only', schedule: '0 9 * * *', available: true },
      { name: 'second', title: 'Second', schedule: '0 10 * * *', available: false },
    ],
  }), 'utf-8');

  const second = getMeetings();
  assert.equal(second.length, 2);
});