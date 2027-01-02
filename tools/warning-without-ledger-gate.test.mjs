import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateWarningWithoutLedger as gate } from './warning-without-ledger-gate.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LIGHT_GATES, run } from './stop-gate-runner.mjs';

test('⑦ 警告・先送り・制限による中断は単独なら差し戻す', () => {
  for (const text of ['期限が迫っています', '期限が切れました', '手続きが必要です', '要対応', '明日追います',
    '明日確認します', '様子を見ます', '再ログインは金さんの承認が必要', '確認待ち',
    '金さんのブラウザ承認が必要です', '制限のため止めました', 'ゲートのため見送り',
    '期限が迫っており余裕がありません。', '制限のため、いったん止めました']) {
    assert.equal(gate(text).decision, 'block', text);
    for (const withId of [text + ' RL-123', 'RL-a12。' + text, text + '。\nRL-abc-2']) {
      assert.equal(gate(withId).decision, 'pass', withId);
    }
  }
});

test('前後1文までの実行証拠だけを認める', () => {
  for (const evidence of ['https://github.com/org/project/pull/77', '送信ID: a-1', '受付番号 342', 'messageID=789',
    '実測 24,200円', '読み戻し結果 2件', '読み戻し: OK', '\x60RL-001\x60']) {
    assert.equal(gate(evidence + '。明日追います。').decision, 'pass', evidence);
    assert.equal(gate('明日追います。' + evidence).decision, 'pass', evidence);
  }
  for (const text of ['RL-12。別件。確認待ち', '明日追います。実測予定', '確認待ち。受付番号は未取得', '確認待ち。「RL-44」',
    '明日追います。\n> RL-123', '明日追います。RL-123。別件。要対応', '明日追います。読み戻し']) {
    assert.equal(gate(text).decision, 'block', text);
  }
});

test('⑧ 引用・コード・事故経緯・質問・完了報告は通す', () => {
  for (const text of ['「『明日追います』と書いた」', '> 要対応', '~~~md\n明日追います\n~~~',
    '\x60明日追います\x60', '“要対応”', '## 事故の説明\n明日追います。', '### 事実\n期限が切れました',
    '【経緯】\n確認待ち', '## 決まり\n承認が必要です', '承認が必要ですか？', '期限が切れましたか?',
    '期限切れを解消しました。', '受付を完了しました。', '確認待ちはありません。', '期限が迫っていたため更新済みです。',
    '確認待ち 0件', '要対応の項目はありません。', '事実\n明日確認します。', '期限切れのため再発行しました。']) {
    assert.equal(gate(text).decision, 'pass', text);
  }
  assert.equal(gate('## 事故\n要対応\n## 現在\n明日確認します。').decision, 'block');
});

test('実runnerは最終メッセージだけに軽い指摘を返し、作業を止めない', async t => {
  assert.ok(LIGHT_GATES.includes('warning-without-ledger-gate'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-stop-'));
  const previous = process.env.ORGIAST_HOME;
  process.env.ORGIAST_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.ORGIAST_HOME;
    else process.env.ORGIAST_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const options = { mode: 'off', policyOptions: { home, hostname: 'kim-PC', notify: async () => ({ delivered: 'test' }) } };
  const check = text => run({ session_id: 'rl-stop', last_assistant_message: text },
    { assistantText: '要対応', humanText: '', raw: '' }, options);
  const normal = await check('期限が迫っています。');
  assert.match(normal.systemMessage, /warning-without-ledger-gate/);
  assert.equal(normal.record.verdict, 'pass');
  // Exercise LIGHT_GATES even when the central keep-deny list is unavailable.
  options.policyOptions.keepDenyFile = path.join(home, 'missing.json');
  const warning = await check('期限が迫っています。');
  assert.ok(warning.record.warned.includes('warning-without-ledger-gate'));
  assert.match(warning.systemMessage, /警告・先送りで終わっています/);
  assert.equal(warning.record.verdict, 'pass');
  const fixed = await check('期限が迫っています。RL-123');
  assert.equal(fixed.record.verdict, 'pass');
  assert.doesNotMatch(fixed.systemMessage || '', /warning-without-ledger-gate/);
});
