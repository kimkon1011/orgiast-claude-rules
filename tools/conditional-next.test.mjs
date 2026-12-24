#!/usr/bin/env node
// 条件つき次の手（「Aが決まったらBをする」）の10テスト。ローカル・模擬データ・一時ディレクトリのみ。外部送信なし。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { main, loadLocalStore, toIsoJst } from './followup-ledger.mjs';
import { validateSpec, specOf, checkStatusAgainstLedger, evaluateDetect, evaluateSpec, findUnwatchedOutageRows } from './lib/conditional-next.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMA = '[TEMA-CHECK]\n候補: AI代行 / 本人作業\n選択: AI代行\n紙理由: なし\n手順数: 1\n読む量: 1通\n追加連絡: 次の連絡にまとめる\n前提: 所在=確認済み / 期限=確認済み / 順番=アシスタント確認済み\nAI代行: 不可\n[/TEMA-CHECK]';

function setup(name, mock = {}) {
  const dir = fs.mkdtempSync(path.join(path.dirname(__dirname), `.condnext-test-${name}-`));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mockFile = path.join(dir, 'mock.json');
  fs.writeFileSync(mockFile, JSON.stringify({ replies: {}, fail: {}, sent: [], ...mock }, null, 2));
  const config = {
    spreadsheetId: '', url: '', owner: 'seisaku-team@orgiast.jp', approvalChannelId: 'x', approverUserIds: ['a'],
    approvalTimeoutMinutes: 120, quietHours: { start: '00:00', end: '00:00', tz: 'Asia/Tokyo' },
    alertFile: path.join(dir, 'ALERT.md'), pcAliases: { '000': 'kim-PC' },
  };
  const env = {
    HOME: dir, USERPROFILE: dir, ORGIAST_HOME: dir, FOLLOWUP_ADAPTER: 'mock', FOLLOWUP_MOCK_FILE: mockFile,
    FOLLOWUP_LEDGER_HOME: dir, FOLLOWUP_PC: 'test-pc', FOLLOWUP_NO_SCAN: '1',
  };
  const setMock = (patch) => fs.writeFileSync(mockFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(mockFile, 'utf8')), ...patch }, null, 2));
  const readMock = () => JSON.parse(fs.readFileSync(mockFile, 'utf8'));
  const store = () => loadLocalStore(path.join(dir, 'ledger.json'));
  const row = (id) => store().items.find((r) => r.id === id);
  return { dir, config, env, setMock, readMock, store, row };
}

async function withEnv(env, fn) {
  const prev = { ...process.env };
  Object.assign(process.env, env);
  try { return await fn(); } finally {
    for (const k of Object.keys(process.env)) if (!(k in prev)) delete process.env[k];
    Object.assign(process.env, prev);
  }
}

const J = (iso) => new Date(iso);
const run = (t, args, now) => main(args, { config: t.config, storeMode: 'local', now: J(now) });
const quiet = async (fn) => { const e = console.error; const l = console.log; console.error = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.log = l; } };

function humanArgs(id, now, extra = []) {
  return ['add', '--store', 'local', '--id', id, '--to', '折口さん', '--channel', 'manual', '--task', '日程確定', '--done-when', '日程が確定',
    '--owner-ai', 'test-ai', '--owner-pc', 'test-pc', '--requested-at', now, '--due', '2026-12-02T18:00:00+09:00', '--tema-check', TEMA, ...extra];
}
function condArgs(id, now, o = {}) {
  return ['add', '--store', 'local', '--id', id, '--channel', o.channel || 'beeper', '--chat', o.chat ?? 'abe-chat', '--owner-ai', 'test-ai', '--owner-pc', 'test-pc',
    '--interval', '0', '--requested-at', now, '--tema-check', TEMA, '--case', o.caseName || 'naito-case',
    '--after', o.after ?? '折口さんの日程が確定', '--then', o.then ?? '内藤さんへ12/3 17-19時の前後で相談を連絡',
    '--detect', o.detect ?? 'message_match:ご変更承りました', '--due', o.due ?? '2026-12-02T18:00:00+09:00',
    ...(o.depends ? ['--depends-on', o.depends] : []), ...(o.mode ? ['--mode', o.mode] : [])];
}
const infoSpawns = (t) => (t.readMock().spawns || []).filter((s) => s.args.includes('--kind') && s.args.includes('info'));
const askSpawns = (t) => (t.readMock().spawns || []).filter((s) => s.args.includes('--kind') && s.args.includes('ask'));

test('1 内藤ケース: 折口確定の模擬メッセージで内藤への次の手が起動し kim-inbox に報告される', async () => {
  const t = setup('t1');
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T21:58:00+09:00';
    assert.equal(await quiet(() => run(t, humanArgs('ORIKUCHI', t0), t0)) ?? 0, 0);
    await quiet(() => run(t, condArgs('NAITO', t0, { depends: 'ORIKUCHI' }), t0));
    assert.equal(specOf(t.row('NAITO')).state, '待機中');
    // 22:36 阿部さんの提案（まだ確定ではない）→ 起動しない
    t.setMock({ replies: { 'abe-chat': [{ id: 'm1', at: '2026-11-28T22:36:00+09:00', from: '阿部', text: '12/10 12:00はいかがでしょうか', isSelf: false }] } });
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T22:40:00+09:00'));
    assert.equal(specOf(t.row('NAITO')).state, '待機中');
    assert.equal(infoSpawns(t).length, 0);
    // 23:07 確定（自分の発言では成立しない。先方の発言のみ）
    t.setMock({ replies: { 'abe-chat': [
      { id: 'm1', at: '2026-11-28T22:36:00+09:00', from: '阿部', text: '12/10 12:00はいかがでしょうか', isSelf: false },
      { id: 'm2', at: '2026-11-28T22:54:00+09:00', from: 'kim', text: 'ご変更承りました と言われたら確定', isSelf: true },
      { id: 'm3', at: '2026-11-28T23:07:00+09:00', from: '阿部', text: 'ご変更承りました。12/10(木)12:00で承ります', isSelf: false }] } });
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T23:10:00+09:00'));
    const s = specOf(t.row('NAITO'));
    assert.equal(s.state, '起動済み');
    const infos = infoSpawns(t);
    assert.equal(infos.length, 1);
    assert.match(infos[0].body, /内藤さんへ12\/3 17-19時/);
    assert.match(infos[0].body, /条件成立/);
    assert.ok(infos[0].args.some((a) => /:fired$/.test(a)));
    // 二重起動しない
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T23:30:00+09:00'));
    assert.equal(infoSpawns(t).length, 1);
  });
});

test('2 返信待ち: 先方の返事が来たら次の手が起きる／自分の発言では起きない', async () => {
  const t = setup('t2');
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T10:00:00+09:00';
    await quiet(() => run(t, condArgs('REPLY', t0, { detect: 'message_match:承知|OK|大丈夫です', after: '内藤さんが日程に返事', then: 'カレンダーを12/10へ移動' }), t0));
    t.setMock({ replies: { 'abe-chat': [{ id: 's1', at: '2026-11-28T10:05:00+09:00', from: 'kim', text: 'OKです、ご確認ください', isSelf: true }] } });
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T10:10:00+09:00'));
    assert.equal(specOf(t.row('REPLY')).state, '待機中', '自分の発言では成立しない');
    t.setMock({ replies: { 'abe-chat': [{ id: 'r1', at: '2026-11-28T11:00:00+09:00', from: '内藤', text: '大丈夫です', isSelf: false }] } });
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T11:01:00+09:00'));
    assert.equal(specOf(t.row('REPLY')).state, '起動済み');
    assert.match(infoSpawns(t)[0].body, /カレンダーを12\/10へ移動/);
    assert.equal(t.row('REPLY').status, '依頼中', '次の手が完了するまで行は開いたまま（放置されない）');
  });
});

test('3 中断した作業: STATUSに待ち事項があり台帳に条件つき行が無い→警告、行を入れると解消', async () => {
  const t = setup('t3');
  const work = path.join(t.dir, 'naito-case');
  fs.mkdirSync(work);
  fs.writeFileSync(path.join(work, 'STATUS.txt'), '状態: 停止\n理由: 内藤さんへは未送信。折口さんの日程が決まったら連絡する。金さん待ち\n次の一手: 確定後に内藤さんへ\n期限: なし\n');
  await withEnv(t.env, async () => {
    const before = await quiet(() => run(t, ['wait-check', '--store', 'local', '--status', work, '--strict'], '2026-11-28T22:10:00+09:00'));
    assert.equal(before, 4, '台帳に無いので警告（strictで非0）');
    const t0 = '2026-11-28T22:15:00+09:00';
    await quiet(() => run(t, condArgs('NAITO', t0, { caseName: 'naito-case' }), t0));
    const after = await quiet(() => run(t, ['wait-check', '--store', 'local', '--status', work, '--strict'], '2026-11-28T22:20:00+09:00'));
    assert.equal(after, 0, '条件つき行を入れると解消');
  });
  const r = checkStatusAgainstLedger({ key: 'x', text: '状態: 停止\n金さん待ち\n台帳: NAITO', rows: [{ id: 'NAITO', status: '依頼中' }] });
  assert.equal(r.ok, true, '台帳: <ID> の明記でも合格');
  assert.equal(checkStatusAgainstLedger({ key: 'x', text: '状態: 完了\n理由: 全部済み', rows: [] }).wait, false);
});

test('4 片方だけクローズ: 折口行を完了しようとすると内藤の未起動で止まり、--ack-dependent で通る', async () => {
  const t = setup('t4');
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T21:58:00+09:00';
    await quiet(() => run(t, humanArgs('ORIKUCHI', t0), t0));
    await quiet(() => run(t, condArgs('NAITO', t0, { depends: 'ORIKUCHI' }), t0));
    assert.equal(await quiet(() => run(t, ['complete', '--store', 'local', '--id', 'ORIKUCHI'], t0)), 3);
    assert.equal(t.row('ORIKUCHI').status, '依頼中');
    // 未起動の条件つき行を stop しようとしても止まる
    assert.equal(await quiet(() => run(t, ['stop', '--store', 'local', '--id', 'NAITO', '--reason', 'やめる'], t0)), 3);
    assert.equal(await quiet(() => run(t, ['complete', '--store', 'local', '--id', 'ORIKUCHI', '--ack-dependent'], t0)), 0);
    assert.equal(t.row('ORIKUCHI').status, '完了');
    // ledger_complete で自動起動する被依存は止めない
    await quiet(() => run(t, humanArgs('A2', t0), t0));
    await quiet(() => run(t, condArgs('B2', t0, { detect: 'ledger_complete:A2', depends: 'A2' }), t0));
    assert.equal(await quiet(() => run(t, ['complete', '--store', 'local', '--id', 'A2'], t0)), 0);
  });
});

test('5 条件達成なのに起動漏れ: check が遅れても次回に即起動し起動遅延を記録', async () => {
  const t = setup('t5');
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T21:58:00+09:00';
    await quiet(() => run(t, condArgs('LATE', t0), t0));
    t.setMock({ replies: { 'abe-chat': [{ id: 'm', at: '2026-11-28T23:07:00+09:00', from: '阿部', text: 'ご変更承りました', isSelf: false }] } });
    // check が回らないまま 6時間後
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-29T05:07:00+09:00'));
    const s = specOf(t.row('LATE'));
    assert.equal(s.state, '起動済み');
    assert.equal(s.delayMin, 360);
    assert.match(t.row('LATE').statusReason, /起動遅延 360分/);
    assert.match(infoSpawns(t)[0].body, /起動遅延 360分/);
  });
});

test('6 期限切れ: 条件が期限までに成立しなければエスカレーション（放置しない）', async () => {
  const t = setup('t6');
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T21:58:00+09:00';
    await quiet(() => run(t, condArgs('EXP', t0, { due: '2026-11-29T12:00:00+09:00' }), t0));
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-29T11:00:00+09:00'));
    assert.equal(specOf(t.row('EXP')).state, '待機中');
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-29T12:30:00+09:00'));
    assert.equal(specOf(t.row('EXP')).state, '期限切れ');
    assert.equal(t.row('EXP').status, 'エスカレーション');
    assert.match(t.row('EXP').statusReason, /条件つき次の手が期限切れ/);
    assert.equal(askSpawns(t).length, 1);
    assert.equal(infoSpawns(t).length, 0);
  });
});

test('7 複数依存: all は全部揃うまで待ち、any はどれか1つで起動', async () => {
  const t = setup('t7');
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T09:00:00+09:00';
    await quiet(() => run(t, humanArgs('X1', t0), t0));
    await quiet(() => run(t, condArgs('ALL', t0, { detect: 'message_match:承りました;;ledger_complete:X1', mode: 'all', depends: 'X1' }), t0));
    await quiet(() => run(t, condArgs('ANY', t0, { detect: 'message_match:承りました;;ledger_complete:X1', mode: 'any', depends: 'X1' }), t0));
    t.setMock({ replies: { 'abe-chat': [{ id: 'm', at: '2026-11-28T10:00:00+09:00', from: '阿部', text: '承りました', isSelf: false }] } });
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T10:05:00+09:00'));
    assert.equal(specOf(t.row('ALL')).state, '待機中', 'all: 片方だけでは起動しない');
    assert.equal(specOf(t.row('ANY')).state, '起動済み', 'any: 片方で起動');
    await quiet(() => run(t, ['complete', '--store', 'local', '--id', 'X1'], '2026-11-28T10:10:00+09:00'));
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T10:20:00+09:00'));
    assert.equal(specOf(t.row('ALL')).state, '起動済み', 'all: 両方揃って起動');
  });
});

test('8 カレンダー確定: calendar_event の作成/移動（模擬JSON）で成立', async () => {
  const t = setup('t8b', { calendarEvents: [{ eventId: 'e0', summary: '別件', start: '2026-12-01T10:00:00+09:00' }] });
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T21:58:00+09:00';
    const args = ['add', '--store', 'local', '--id', 'CAL2', '--channel', 'manual', '--owner-ai', 'test-ai', '--owner-pc', 'test-pc', '--interval', '0', '--requested-at', t0, '--tema-check', TEMA,
      '--after', '折口さんの予定が12/10 12:00に移動', '--then', '内藤さんの12/3予定を前後に調整', '--detect', 'calendar_event:折口.*2026-12-10T12:00', '--due', '2026-12-02T18:00:00+09:00'];
    assert.equal(await quiet(() => run(t, args, t0)) ?? 0, 0);
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T22:00:00+09:00'));
    assert.equal(specOf(t.row('CAL2')).state, '待機中');
    t.setMock({ calendarEvents: [{ eventId: 'e1', summary: '折口さん 面談', start: '2026-12-10T12:00:00+09:00', updated: '2026-11-28T23:30:00+09:00' }] });
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T23:40:00+09:00'));
    assert.equal(specOf(t.row('CAL2')).state, '起動済み');
    assert.match(specOf(t.row('CAL2')).hits[0].evidence, /calendar e1/);
  });
});

test('9 メール返信: gmail_thread（模擬）で成立', async () => {
  const t = setup('t9', { gmailMessages: [{ threadId: 'th0', subject: 'Re: 別件', snippet: '了解', date: '2026-11-28T09:00:00+09:00' }] });
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T10:00:00+09:00';
    const args = ['add', '--store', 'local', '--id', 'MAIL', '--channel', 'manual', '--owner-ai', 'test-ai', '--owner-pc', 'test-pc', '--interval', '0', '--requested-at', t0, '--tema-check', TEMA,
      '--after', '先方から日程の返信メール', '--then', '返信内容を台帳に転記し見積を更新', '--detect', 'gmail_thread:12/10でお願いします', '--due', '2026-12-02T18:00:00+09:00'];
    await quiet(() => run(t, args, t0));
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T10:30:00+09:00'));
    assert.equal(specOf(t.row('MAIL')).state, '待機中');
    t.setMock({ gmailMessages: [{ threadId: 'th1', subject: 'Re: 日程の件', snippet: '12/10でお願いします', from: 'abe@example.com', date: '2026-11-28T11:00:00+09:00' }] });
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T11:05:00+09:00'));
    assert.equal(specOf(t.row('MAIL')).state, '起動済み');
    // manual_evidence: cond-confirm で成立
    const args2 = args.map((a) => (a === 'MAIL' ? 'MAN' : a === 'gmail_thread:12/10でお願いします' ? 'manual_evidence:電話で確認' : a));
    await quiet(() => run(t, args2, '2026-11-28T11:10:00+09:00'));
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T11:11:00+09:00'));
    assert.equal(specOf(t.row('MAN')).state, '待機中');
    await quiet(() => run(t, ['cond-confirm', '--store', 'local', '--id', 'MAN', '--evidence', '11/28 11:12 金さんが電話で確認'], '2026-11-28T11:12:00+09:00'));
    await quiet(() => run(t, ['check', '--store', 'local'], '2026-11-28T11:13:00+09:00'));
    assert.equal(specOf(t.row('MAN')).state, '起動済み');
  });
});

test('10 条件文が曖昧: 「決まったら」だけ・検知方法なし・期限なし・不正は登録拒否（台帳に入らない）', async () => {
  const t = setup('t10');
  await withEnv(t.env, async () => {
    const t0 = '2026-11-28T10:00:00+09:00';
    const base = ['add', '--store', 'local', '--channel', 'manual', '--owner-ai', 'test-ai', '--owner-pc', 'test-pc', '--requested-at', t0, '--tema-check', TEMA];
    const cases = [
      ['AMB1', ['--after', '折口さんが決まったら', '--then', '内藤さんへ連絡', '--detect', 'message_match:決まったら', '--due', '2026-12-02T18:00:00+09:00', '--chat', 'c1']],
      ['AMB2', ['--after', '決まったら', '--then', '内藤さんへ連絡', '--due', '2026-12-02T18:00:00+09:00']],
      ['AMB3', ['--after', '返事が来たら', '--then', '連絡', '--detect', 'message_match:.*', '--due', '2026-12-02T18:00:00+09:00', '--chat', 'c1']],
      ['AMB4', ['--after', '返事', '--then', '連絡', '--detect', 'message_match:承りました', '--chat', 'c1']],
      ['AMB5', ['--after', '返事', '--then', '連絡', '--detect', 'telepathy:承りました', '--due', '2026-12-02T18:00:00+09:00']],
      ['AMB6', ['--after', '返事', '--then', '連絡', '--detect', 'message_match:承りました', '--due', '2026-12-02T18:00:00+09:00']],
      ['AMB7', ['--after', '返事', '--then', '', '--detect', 'ledger_complete:X', '--due', '2026-12-02T18:00:00+09:00']],
    ];
    for (const [id, rest] of cases) {
      const code = await quiet(() => run(t, [...base, '--id', id, ...rest], t0));
      assert.equal(code, 2, `${id} は拒否される`);
      assert.equal(t.row(id), undefined, `${id} は台帳に入らない`);
    }
    // 具体的な条件は通る
    assert.equal(validateSpec({ condition: 'c', thenAction: 't', detect: 'message_match:ご変更承りました', due: '2026-12-02T18:00:00+09:00' }).ok, true);
  });
});

test('11 route_ok 検知: validate・evaluate・findUnwatchedOutageRows・WAIT_WORDS', () => {
  // validate: 不正IDは拒否、正しいIDは受理
  assert.equal(validateSpec({ condition: 'c', thenAction: 't', detect: 'route_ok:', due: '2026-12-02T18:00:00+09:00' }).ok, false, '空パターンは拒否');
  assert.equal(validateSpec({ condition: 'c', thenAction: 't', detect: 'route_ok:不正なID!', due: '2026-12-02T18:00:00+09:00' }).ok, false, '不正文字!は拒否');
  assert.equal(validateSpec({ condition: 'c', thenAction: 't', detect: 'route_ok:keyserve@011NEXT', due: '2026-12-02T18:00:00+09:00' }).ok, true, '正しいIDは受理');
  // エラーメッセージの確認
  const vr = validateSpec({ condition: 'c', thenAction: 't', detect: 'route_ok:bad id!', due: '2026-12-02T18:00:00+09:00' });
  assert.ok(vr.errors.some(e => e.includes('route_ok の経路IDが不正')), '不正IDのエラーメッセージ');
  assert.ok(vr.errors.some(e => e.includes('bad id!')), 'エラーに実際のパターンが含まれる');

  // evaluateDetect: up → met
  const fresh = { updatedAt: '2026-12-17T10:00:00Z', staleMinutes: 60, routes: { 'keyserve@011NEXT': { state: 'up', upSince: '2026-12-17T09:30:00Z', consecutiveOk: 2 } } };
  const r1 = evaluateDetect({ kind: 'route_ok', pattern: 'keyserve@011NEXT' }, { routeHealth: fresh, now: '2026-12-17T10:30:00Z' });
  assert.equal(r1.met, true);
  assert.match(r1.evidence, /keyserve@011NEXT up since/);
  assert.match(r1.evidence, /連続成功 2回/);

  // down → not met
  const downRoutes = { updatedAt: '2026-12-17T10:00:00Z', staleMinutes: 60, routes: { 'keyserve@011NEXT': { state: 'down' } } };
  assert.equal(evaluateDetect({ kind: 'route_ok', pattern: 'keyserve@011NEXT' }, { routeHealth: downRoutes, now: '2026-12-17T10:30:00Z' }).met, false, 'downは未成立');

  // 存在しないID → not met
  assert.equal(evaluateDetect({ kind: 'route_ok', pattern: 'unknown@route' }, { routeHealth: fresh, now: '2026-12-17T10:30:00Z' }).met, false, '存在しないIDは未成立');

  // 状態が古い（stale）→ not met（updatedAt 08:00, now 10:00 = 120min > staleMinutes 60）
  const stale = { updatedAt: '2026-12-17T08:00:00Z', staleMinutes: 60, routes: { 'keyserve@011NEXT': { state: 'up', upSince: '2026-12-17T07:30:00Z', consecutiveOk: 2 } } };
  assert.equal(evaluateDetect({ kind: 'route_ok', pattern: 'keyserve@011NEXT' }, { routeHealth: stale, now: '2026-12-17T10:00:00Z' }).met, false, '古い状態は未成立');

  // routeHealth が無い → not met
  assert.equal(evaluateDetect({ kind: 'route_ok', pattern: 'keyserve@011NEXT' }, {}).met, false, 'routeHealthなしは未成立');

  // mode:any で route_ok が up なら成立（他の detect が未成立でも）
  const anyData = {
    routeHealth: { updatedAt: '2026-12-17T10:00:00Z', staleMinutes: 60, routes: { 'keyserve@011NEXT': { state: 'up', upSince: '2026-12-17T09:30:00Z', consecutiveOk: 2 }, 'direct@011NEXT': { state: 'down' } } },
    now: '2026-12-17T10:30:00Z',
    messages: [],
  };
  const es = evaluateSpec({ detect: [{ kind: 'route_ok', pattern: 'keyserve@011NEXT' }, { kind: 'message_match', pattern: '承りました' }], mode: 'any' }, anyData);
  assert.equal(es.met, true, 'any: 片方の route_ok が up なら成立');

  // findUnwatchedOutageRows
  const rows = [
    { id: 'OUT1', status: '依頼中', task: 'HTTP 500 の障害', updatedAt: '2026-12-17T09:00:00Z', note: '' },
    { id: 'OUT2', status: '依頼中', task: '通常作業', statusReason: '障害で止まっている', updatedAt: '2026-12-17T09:00:00Z', note: '' },
    { id: 'OUT3', status: '完了', task: 'HTTP 500 の障害', updatedAt: '2026-12-17T09:00:00Z', note: '' },
    { id: 'OUT4', status: '依頼中', task: '復旧待ちのため送れていない', updatedAt: '2026-12-17T09:00:00Z', note: '' },
    { id: 'WATCHED', status: '依頼中', task: '復旧待ち', updatedAt: '2026-12-17T09:00:00Z', note: '[COND]{"state":"待機中","detect":[{"kind":"route_ok","pattern":"keyserve@011NEXT"}]}[/COND]' },
  ];
  const found = findUnwatchedOutageRows(rows, { now: '2026-12-17T12:00:00Z' });
  assert.equal(found.length, 3, '障害語あり+route_okなし=3行検出');
  assert.ok(found.some(f => f.id === 'OUT1'), 'OUT1: HTTP 500 の障害');
  assert.ok(found.some(f => f.id === 'OUT2'), 'OUT2: 障害で止まっている');
  assert.ok(found.some(f => f.id === 'OUT4'), 'OUT4: 復旧待ちのため送れていない');
  assert.ok(!found.some(f => f.id === 'OUT3'), 'OUT3: 完了行は除外');
  assert.ok(!found.some(f => f.id === 'WATCHED'), 'WATCHED: route_ok あり行は除外');

  // 古い行（days より前）は除外
  const oldRow = [{ id: 'OLD', status: '依頼中', task: '障害で停止', updatedAt: '2026-12-01T09:00:00Z', note: '' }];
  const foundOld = findUnwatchedOutageRows(oldRow, { now: '2026-12-17T12:00:00Z', days: 7 });
  assert.equal(foundOld.length, 0, '7日より古い行は除外');

  // WAIT_WORDS 経由: checkStatusAgainstLedger で障害語が待ち扱いになる
  const wr = checkStatusAgainstLedger({ text: 'keyserve 500 のため送れていない' });
  assert.equal(wr.wait, true, '障害語が WAIT_WORDS で待ち扱い');
});
