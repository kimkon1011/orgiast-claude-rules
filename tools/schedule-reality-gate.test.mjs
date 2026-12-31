import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lintScheduleLines, captureHook, dataDir } from './schedule-autopilot.mjs';
import { evaluate } from './schedule-reality-gate.mjs';
const bad = '【予定】\n- 12/30 夜：本文で比べた候補をリストに反映し、10件で費用を測ります\n- 12/31：全件の判定を終えます';
for (const [text, ok] of [
  [bad, false],
  ['【予定】\n- 12/31 2:15 の回から、ノウハウ集のまとめ直しが本格的に始まります（定時タスク）', true],
  ['【予定】2026-11-24 09:00｜第5便の送信｜種別:送信｜担当:kim｜金さん判断:この文面で送ってよいか', true],
  ['【予定】2026-12-31 15:00｜015の返事を確認｜担当:015｜待つ理由:015の返事待ち', true],
  ['【予定】2026-12-31 15:00｜重複統合案を作る｜担当:000', false],
  ['作業は完了しました', true],
  ['【予定】\n1. 下書きする\n・修正する\n\n- 通常の箇条書き', false],
  ['【予定】\n- 担当:kim｜作業\n【結果】\n- 完了', true],
]) test(`lint ${text}`, () => assert.equal(lintScheduleLines(text).ok, ok));
test('same reply blocks twice then passes; legitimate reply passes immediately', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-gate-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const input = { session_id: 'test', last_assistant_message: bad };
  assert.equal(evaluate(input, home).decision, 'block');
  assert.equal(evaluate(input, home).decision, 'block');
  assert.deepEqual(evaluate(input, home), {});
  assert.deepEqual(evaluate({ last_assistant_message: '【予定】定時タスク' }, home), {});
});
test('capture rejects without writing ledger and records each rejected line', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-capture-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  assert.equal((await captureHook({ home, raw: JSON.stringify({ last_assistant_message: bad }) })).captured, 0);
  assert.equal(fs.readFileSync(path.join(dataDir(home), 'autopilot-rejected.jsonl'), 'utf8').trim().split('\n').length, 2);
});
