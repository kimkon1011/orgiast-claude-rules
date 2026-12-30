import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, formatReason } from './user-task-delegation-stop-gate.mjs';

const incident = '西林さんへ以下を送ります。\n\n西林様\nお世話になっております。\nテグスを追加で購入していただけますでしょうか。費用はご請求いただければお支払いいたします。';

test('事故応答を模した下書きを block する', () => {
  const result = judge(incident);
  assert.equal(result.triggered, true);
  assert.ok(result.missing.some(finding => finding.code === 'OWN_TASK_DELEGATED'));
  assert.ok(result.missing.some(finding => finding.code === 'COST_SHIFTED'));
  const reason = formatReason(result.missing);
  assert.match(reason, /指示ID 20261213-0630-018-tegus-delegate-recurrence/);
  assert.match(reason, /購入・手配・支払い・予約・調査は相手に頼まず AI が自分で行い/);
});

test('下書きを含まない通常の技術報告は block しない', () => {
  assert.deepEqual(judge('テストを実行し、全11件が成功しました。購入処理の実装は変更していません。'), { triggered: false, missing: [] });
});

test('返却時期を尋ねるだけの下書きは通る', () => {
  assert.deepEqual(judge('西林様\n残った材料の返却時期をお知らせいただけますでしょうか。'), { triggered: false, missing: [] });
});

test('ORGIAST_USER_TASK_GATE=0 で通る', t => {
  const previous = process.env.ORGIAST_USER_TASK_GATE;
  process.env.ORGIAST_USER_TASK_GATE = '0';
  t.after(() => previous === undefined ? delete process.env.ORGIAST_USER_TASK_GATE : process.env.ORGIAST_USER_TASK_GATE = previous);
  assert.deepEqual(judge(incident), { triggered: false, missing: [] });
});

test('目印のないコードフェンス・引用ブロックは下書きとして扱わない', () => {
  for (const text of [
    '技術例です。\n```text\n購入していただけますでしょうか。\n```',
    '過去ログの引用です。\n> 購入していただけますでしょうか。',
  ]) assert.deepEqual(judge(text), { triggered: false, missing: [] });
});

test('目印付きのコードフェンス・引用ブロックは検査する', () => {
  for (const text of [
    '```text\n【送信文】\n西林様\nテグスを購入していただけますでしょうか。\n```',
    '> 返信案\n> 西林様\n> テグスを購入していただけますでしょうか。',
  ]) assert.equal(judge(text).triggered, true);
});
