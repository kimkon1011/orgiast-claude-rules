import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { isInternalBeeperChat } from './lib/internal-senders.mjs';
import { checkSendApproval } from './lib/send-approval-gate.mjs';

const config = { approvalChatIDs: ['approval'], approvalReadLimit: 10, kimSenderIDs: ['kim'], fuwaSenderPrefix: '@muse' };
const run = chatID => checkSendApproval({ chatID, text: '本文', config, env: {},
  consumedPath: path.join(os.tmpdir(), `staff-dm-${process.pid}-${Math.random()}.jsonl`),
  readChat: async () => ({ accountID: 'line.x', title: 'someone' }), readMessages: async () => [] });

test('社内スタッフの個別LINEは承認ゲートを通る', async () => {
  for (const id of ['2816', '!0gxpYLXyZnakfyQ3q5sp:beeper.local']) {
    assert.equal(isInternalBeeperChat(id), true);
    assert.equal((await run(id)).decision, 'pass');
  }
});

test('登録していないチャットは今までどおり止まる', async () => {
  const result = await run('2817');
  result.release?.();
  assert.equal(result.decision, 'block');
  assert.equal(result.code, 'NO_SHOWN_BODY');
});
