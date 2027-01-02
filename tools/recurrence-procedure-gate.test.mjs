import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { evaluateRecurrenceProcedure as check, GATE_CONTRACT } from './recurrence-procedure-gate.mjs';
import { evaluateHandoffRegret } from './handoff-regret-gate.mjs';
import { applyStopRunnerPolicy, run } from './stop-gate-runner.mjs';
import { ledgerFile } from './lib/stop-recheck.mjs';
import { findBrokenRawUrl } from './url-format-guard.mjs';
import { judge as judgeAccount } from './url-account-gate.mjs';

const example = fs.readFileSync(new URL('./gate-remedies.md', import.meta.url), 'utf8')
  .replaceAll('\r', '').split('## recurrence-procedure-gate\n')[1].split('```text\n')[1].split('\n```')[0];
const fields = example.slice(example.indexOf('型:'));
const name = GATE_CONTRACT.name;

test('見本は手渡し後の操作成功時にも両ゲートとURL検査を通る', () => {
  const raw = [
    [{ type: 'text', text: '[手渡し判定]\n/tmp/example.md' }],
    [{ type: 'tool_use', name: 'Edit', id: 'edit', input: { file_path: '/tmp/example.md' } }],
    [{ type: 'tool_result', tool_use_id: 'edit', content: 'ok' }],
  ].map((content, i) => JSON.stringify({ type: i === 2 ? 'user' : 'assistant', message: { content } })).join('\n');
  assert.equal(evaluateHandoffRegret(raw, fields).decision, 'block');
  assert.equal(evaluateHandoffRegret(raw, example).decision, 'pass');
  assert.equal(check(example).decision, 'pass');
  assert.equal(findBrokenRawUrl(example).decision, 'pass');
  assert.deepEqual(judgeAccount(example).missing, []);
});

for (const title of ['**再発防止**', '## 再発防止', '[再発防止]', '再発防止:', '再発防止：', '- **再発防止：**']) {
  test(title + ' は型だけ・ゲートだけなら差し戻し、6行なら通す', () => {
    for (const one of ['型: 確認漏れ型', 'ゲート: check']) {
      const result = check(title + '\n' + one);
      assert.equal(result.decision, 'block');
      assert.equal(result.missing.length, 5);
      assert.ok(result.reason.includes('kimari/R-180.md・kimari/R-081.md・kimari/R-117.md を開いてから書き直す'));
      for (const key of result.missing) assert.ok(result.reason.includes(key));
    }
    assert.equal(check(title + '\r\n' + fields.replaceAll(':', '：')).decision, 'pass');
  });
}

test('足したゲートと未追加を1行に並べた報告・「足します」のカタログを許す', () => {
  const report = '**再発防止**\n- 型：手順省略型\n- 横展開：4か所を確認\n- ゲート：待機試験を追加済み。別の型は未追加です（理由：書式が未統一。次：突き合わせの検査）\n- カタログ：事故の型の一覧に3行足します\n- 効きの確認：1/27 に差し戻しの回数を数える\n- 正本：e85fc5c';
  assert.equal(check(report).decision, 'pass');
});

test('既存型・検索0件・理由と次のある未追加・コミットを許す', () => {
  const report = '## 再発防止\n- **型:** 検査漏れ型\n- 横展開：０件\n- ゲート: 未追加（理由: 形式が未確定／次: 仕様を決める）\n- カタログ: 既存型の count +1\n- 効きの確認: 7日後に再発件数を集計\n- 正本: abc123F';
  assert.equal(check(report).decision, 'pass');
});

test('1行ずつ欠落・不正値を検出し、引用や別節から補わない', () => {
  const invalid = { 型: ['なし'], 横展開: ['全箇所'], ゲート: ['未追加', '未追加（理由: 未確定／次: ）', 'なし'],
    カタログ: ['未追記', '参照のみ'], 効きの確認: ['来週', '件数を集計'], 正本: ['abcdef', 'R-180 未読'] };
  for (const [key, values] of Object.entries(invalid)) {
    const line = fields.split('\n').find(s => s.startsWith(key + ':'));
    for (const replacement of ['', '> ' + line, '```\n' + line + '\n```', ...values.map(v => key + ': ' + v)]) {
      assert.deepEqual(check(example.replace(line, replacement) + '\n## 別件\n' + line).missing, [key], replacement);
    }
  }
  assert.equal(check('再発防止:\n型: 例\n' + example).decision, 'block');
});

test('名詞・ユーザー引用・コード・通常の報告は対象外', () => {
  for (const text of ['再発防止リストを確認', '[再発防止] を引用', 'ユーザー：「例\n再発防止:\n」', '## 再発防止策', '再発防止の手順', '「再発防止:」という発言',
    '> **再発防止**\n> 型: 例', 'ユーザー発言：\n> ## 再発防止', '本文中の[再発防止]', '`再発防止:`',
    '````md\n```\n## 再発防止\n````', '~~~\n[再発防止]\n~~~', '    再発防止:', '完了']) {
    assert.equal(check(text).decision, 'pass', text);
  }
});

test('実設定のStopは最終応答だけを検査し、書き直し2回後に残存違反を記録する', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'procedure-'));
  const old = process.env.ORGIAST_HOME;
  process.env.ORGIAST_HOME = home;
  t.after(() => {
    if (old === undefined) delete process.env.ORGIAST_HOME;
    else process.env.ORGIAST_HOME = old;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const options = { mode: 'off', policyOptions: { home, hostname: 'test', notify: async () => ({}), refresh: async () => {} } };
  const raw = ['user', 'assistant'].map(type => JSON.stringify({ type, message: { role: type, content: [{ type: 'text', text: '再発防止:' }] } })).join('\n');
  async function stop(text, active, session = 'retry') {
    const input = { session_id: session, last_assistant_message: text, stop_hook_active: active };
    return applyStopRunnerPolicy(await run(input, { raw, humanText: '報告' }, options), options);
  }
  for (const text of ['完了しました。', example]) {
    const result = await stop(text, false, 'normal');
    assert.notEqual(result.decision, 'block', result.reason);
    assert.ok(!result.record.blockedBy.includes(name));
  }
  for (const [i, line] of ['型: 例', 'ゲート: 検査', '横展開: 2件'].entries()) {
    const result = await stop('## 再発防止\n' + line, i > 0);
    assert.ok(result.record.blockedBy.includes(name));
    assert.equal(result.decision === 'block', i < 2);
  }
  const rows = fs.readFileSync(ledgerFile(home), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(rows.some(row => row.ts && row.verdict === 'pass_after_cap' && row.blockedBy.includes(name)));
  assert.equal((await stop('再発防止:', false, 'fix')).decision, 'block');
  assert.notEqual((await stop(example, true, 'fix')).decision, 'block');
  const steps = '1. close-session.mjs\n2. ✕\n3. /clear';
  assert.notEqual((await stop(steps, false, 'close')).decision, 'block');
  assert.equal((await stop('再発防止:\n' + steps, false, 'close-bad')).decision, 'block');
});

// T9: delegation exemption
test('T9: [再発防止] 委譲: 指示ID → 6項目なしで pass', () => {
  const delegation = '【再発防止】委譲: 20270103-0010-000-kaizen-x';
  assert.equal(check(delegation).decision, 'pass');
});

test('T9: 委譲なし・6項目なし → 従来どおり block', () => {
  const empty = '【再発防止】';
  const result = check(empty);
  assert.equal(result.decision, 'block');
  assert.equal(result.code, 'RECURRENCE-PROCEDURE');
  assert.equal(result.missing.length, 6);
});

test('T9: 委譲があっても他節は検査する', () => {
  const text = '## 別件\n【再発防止】委譲: 20270103-0010-000-kaizen-x\n## 別の再発防止\n型: 例';
  // The second [再発防止] has a delegation so should pass
  assert.equal(check(text).decision, 'pass');
});

test('全PCの共通Stopに配線し、独立した二重登録をしない', () => {
  const read = file => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
  const entry = read('./fleet-scope.json').entries.find(row => row.path === 'tools/' + name + '.mjs');
  assert.equal(entry.scope, 'fleet');
  const step = read('./setup-manifest.json').items.find(row => row.id === entry.step);
  assert.equal(step.spec.hookScript, 'stop-gate-runner.mjs');
  assert.equal(step.spec.hookEvent, 'Stop');
  const hooks = read('./hook-dispatch-manifest.json').events.Stop;
  assert.equal(hooks.filter(h => h.command.includes(step.spec.hookScript)).length, 1);
  assert.ok(!hooks.some(h => h.command.includes(name)));
});
