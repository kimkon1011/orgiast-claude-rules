import { describe, it } from 'node:test';
import assert from 'node:assert';
import { cases, runCase } from './internal-ack-cases.mjs';

describe('internal-ack', () => {
  for (const c of cases) {
    it(c.title, () => {
      const result = runCase(c);
      if (!result.pass) {
        assert.fail(result.failures.join('\n'));
      }
    });
  }
});

// 不変条件: 出す一次返事の本文は、必ず範囲内（受領・次の動き・返す時刻だけ）。範囲外の語が件名・次の動きに入っても安全な固定文になる。
import { planInternalAck, isAckOnlyText } from './lib/internal-ack.mjs';
describe('ackText invariant', () => {
  it('out-of-scope topic/nextAction never leaks into ackText', () => {
    const r = planInternalAck({
      now: '2026-12-01T12:10:00+09:00', pickedAt: '2026-12-01T11:52:00+09:00',
      message: { ts: '2026-12-01T11:52:00+09:00', senderName: '佐藤優奈', text: 'x', hasAttachment: false, repeatCount: 0 },
      chat: { title: '佐藤優奈 確認DMへ', isInsider: true, isMessageRequest: false },
      proxy: { running: true, owner: 'proxy', lastOkTs: '2026-12-01T12:08:00+09:00' },
      ackAlreadySentAt: null, draftText: null, topic: '支払い250万円', nextAction: '立替で払います',
    });
    assert.notEqual(r.ackText, null);
    assert.equal(isAckOnlyText(r.ackText), true);
    assert.equal(/支払|円|立替/.test(r.ackText), false);
  });
});
