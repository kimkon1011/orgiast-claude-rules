import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryScenario, message, at, incidentText, orderId, partialSummary } from './fixtures/kaizen-100.mjs';
import { completionOf } from './promise-watch.mjs';

async function replayAccident() {
  const s = memoryScenario();
  const messages = [message('kim-request', '13時までに振込できる準備を', '11:37', true),
    message('fuwa-claims', incidentText, '12:50'), message('kim-again', 'まだ？', '13:02', true)];
  const rounds = [];
  // 11:37の発言は11:40の回で初見、猶予終了11:57の次の回は12:00。
  for (let minutes = 11 * 60 + 35; minutes <= 13 * 60 + 15; minutes += 5) {
    const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    s.setTime(time);
    if (minutes >= 11 * 60 + 40) s.files.set('order-015.md', `## 指示 ${orderId}\n- 振込の準備。期限: 2026-12-18 13:00\n`);
    if (minutes >= 11 * 60 + 50) s.files.set('summary-015.md', partialSummary);
    const chat = await s.chat(messages.filter(row => Date.parse(row.ts) <= s.now));
    const watch = await s.watch();
    rounds.push({ at: s.now, chat, watch, rows: s.rows() });
  }
  return { ...s, rounds };
}

test('(a) 11:57以降の最初の回で代理登録', async () => {
  const s = await replayAccident();
  const request = s.rounds.filter(row => row.rows.some(item => item.deadline === at('13:00')));
  assert.equal(request[0].at, at('12:00'));
  assert.equal(request[0].rows[0].declarer, '見張り');
  assert.equal(request[0].rows[0].chat, 'fixture-chat');
  assert.equal(s.rows().filter(row => row.deadline === at('13:00')).length, 1);
});

test('(b) 計算式どおり12:30の回でpre-pushが元チャットへ1回出る', async () => {
  const s = await replayAccident();
  const pushes = s.sends.filter(row => row.text.includes('【期限前・未完】'));
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].at, at('12:30'));
  assert.equal(pushes[0].chatID, 'fixture-chat');
  assert.ok(pushes[0].at < at('13:02'));
});

test('(c) 12:50の3文は全て不合格、同じ回に元チャットへ1行出る', async () => {
  const s = await replayAccident();
  const checked = s.rounds.find(row => row.at === at('12:50')).chat.promises.checks;
  assert.equal(checked.length, 1);
  assert.equal(checked[0].ok, false);
  assert.deepEqual(checked[0].findings.map(row => row.reason), ['no-tag', 'no-tag', 'no-tag']);
  const notices = s.sends.filter(row => row.at === at('12:50') && row.text.includes('実体なし'));
  assert.equal(notices.length, 1);
  assert.equal(notices[0].chatID, 'fixture-chat');
  assert.ok(!notices[0].text.includes('\n'));
});

test('(d) 13:00〜13:15の回で期限到来が元チャットとkim-inboxへ出る', async () => {
  const s = await replayAccident();
  const overdue = s.sends.filter(row => row.text.includes('【期限到来・未完】'));
  assert.equal(overdue.length, 1);
  assert.equal(overdue[0].at, at('13:00'));
  assert.equal(overdue[0].chatID, 'fixture-chat');
  const inbox = s.inbox.filter(row => row.text.includes('【期限到来・未完】'));
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].at, at('13:00'));
});

test('(e) 015の11:50の節はpartialになり、暗黙の追跡も期限到来で動く', async () => {
  const s = await replayAccident();
  assert.equal(completionOf(orderId, partialSummary).state, 'partial');
  const atDeadline = s.rounds.find(row => row.at === at('13:00')).watch;
  assert.match(atDeadline.status, /partial/);
  assert.ok(atDeadline.actions.some(row => row.id === orderId && row.plan === 'fallback'));
});

test('反対例: 有効な札と台帳行がある仕組みの主張は合格', async () => {
  const s = memoryScenario({ ledger: '| P-20261218-1137-01 | 2026-12-18 11:37 | ふわ | | 2026-12-18 13:00 | ふわ | 準備 | 準備完了 | 2026-12-18 12:30 | fixture-chat |' });
  s.setTime('12:00');
  const result = await s.chat([message('valid', '自動で確認します。【実体】P-20261218-1137-01', '11:50')]);
  assert.equal(result.promises.checks[0].ok, true);
  assert.equal(s.rows().length, 1); assert.equal(s.sends.length, 0); assert.equal(s.inbox.length, 0);
});

test('反対例: 過去の事実「タイマーは1つも付いていなかった」は対象外', async () => {
  const s = memoryScenario(); s.setTime('12:00');
  const result = await s.chat([message('past', 'タイマーは1つも付いていなかった', '11:50')]);
  assert.equal(result.promises.checks.length, 0);
  assert.equal(s.rows().length, 0); assert.equal(s.sends.length, 0); assert.equal(s.inbox.length, 0);
});

test('反対例: 完了条件を満たす「完了」の節は期限前・期限到来を押さない', async () => {
  const s = memoryScenario({ ledger: `| P-20261218-1137-01 | 2026-12-18 11:37 | ふわ | ${orderId} | 2026-12-18 13:00 | ふわ | 準備 | 振込準備完了 | 2026-12-18 12:30 | fixture-chat |` });
  s.files.set('summary-015.md', `## ${orderId} 完了\n振込準備完了`);
  for (const time of ['12:30', '13:00', '13:15']) { s.setTime(time); await s.watch(); }
  assert.equal(s.sends.length, 0); assert.equal(s.inbox.length, 0);
  assert.ok(s.pushes.every(row => !/期限前|期限到来/.test(row.text)));
});

test('反対例: implicitFreshHoursを過ぎた古いpartialの一斉通知は0件', async () => {
  const s = memoryScenario();
  for (let i = 0; i < 10; i++) {
    const id = `20261217-1137-015-old-${i}`;
    s.files.set('order-015.md', `${s.files.get('order-015.md') || ''}\n## 指示 ${id}\n- 期限: 2026-12-17 13:00\n`);
    s.files.set('summary-015.md', `${s.files.get('summary-015.md') || ''}\n## ${id} 未確認\n`);
  }
  s.setTime('13:00'); await s.watch(); await s.watch();
  assert.equal(s.pushes.length, 0); assert.equal(s.inbox.length, 0); assert.equal(s.sends.length, 0);
  assert.equal(Object.values(JSON.parse(s.files.get('promise-watch-state.json')).items).filter(row => row.stage === -2).length, 10);
});

test('反対例: 旧7列の行は期限前に出さず、期限到来は従来のoutboxとinboxへ出る', async () => {
  const s = memoryScenario({ ledger: `| P-20261218-1137-01 | 2026-12-18 11:37 | ふわ | ${orderId} | 2026-12-18 13:00 | ふわ | 準備 |` });
  s.setTime('12:30'); await s.watch(); assert.equal(s.pushes.length, 0);
  s.setTime('13:00'); await s.watch();
  assert.equal(s.pushes.length, 1); assert.equal(s.inbox.length, 1); assert.equal(s.sends.length, 0);
});
