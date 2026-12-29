import test from 'node:test';
import assert from 'node:assert/strict';
import { runSelftest, testMeetingUrl, exitCode, padSpeech, botArgs } from './meet-cue-selftest.mjs';

const calendarId = 'seisaku-team@orgiast.jp';
const url = 'https://meet.google.com/abc-defg-hij';
const docUrl = 'https://docs.google.com/document/d/doc/edit';
const link = '📝カンペ（社内用）: ' + docUrl;
const event = { id: 'e', summary: '【テスト】社内', hangoutLink: url, organizer: { email: calendarId },
  attendees: [{ email: calendarId }], start: { dateTime: '2026-12-25T01:00:00Z' }, end: { dateTime: '2026-12-25T02:00:00Z' } };
const memo = 'テスト用事前メモ';
const cue = { say: '次回は一括でお届けします。' };
const stages = ['login', 'event', 'doc', 'audio', 'join', 'captions', 'cues', 'reflect', 'rerun'];

function fixture(fail, changes = {}) {
  let now = 0, description = '', body = '', gets = 0;
  const log = [], stopped = [], calls = [];
  const deps = {
    now: () => now, sleep: async ms => { now += ms; }, log: line => log.push(line),
    verifyBotLogin: async () => ({ ok: fail !== 'login', reason: 'signin_required' }),
    getEvent: async () => {
      gets++;
      return { ...event, description, ...changes, ...(fail === 'event' && { summary: '商談' }) };
    },
    setupCueDocument: async args => {
      calls.push('setup');
      assert.equal(args.start, event.start.dateTime);
      assert.equal(args.end, event.end.dateTime);
      return { docId: 'doc' };
    },
    appendMemo: async id => { assert.equal(id, 'doc'); body = memo; },
    appendUrl: async args => {
      assert.equal(args.docUrl, docUrl);
      description = fail === 'doc' ? link.replace('/doc/', '/other/') : link;
    },
    readCueDocument: async ({ docId }) => {
      assert.equal(docId, 'doc');
      return { text: body, memoText: memo };
    },
    createAudio: async () => {
      if (fail === 'audio') throw Error('音声なし');
      return 'speaker.wav';
    },
    startMeetBot: async args => {
      assert.equal(args.url, url);
      assert.equal(args.testAudio, 'speaker.wav');
      calls.push('speaker');
      return { stop: async () => stopped.push('speaker') };
    },
    launch: async args => {
      assert.equal(args.docId, 'doc');
      assert.equal(args.url, url);
      assert.equal(args.staff, calendarId);
      assert.match(args.sessionId, /^\d{8}-\d{6}-[a-f0-9]{4}$/);
      calls.push('child');
      if (fail !== 'reflect') body += '\n12:00:00 【言うこと】' + cue.say;
      return {
        read(file) {
          if (file === 'session.json') return fail === 'join' ? '' : '{"joinState":"in_call"}';
          if (file === 'transcript.jsonl') return fail === 'captions' ? '' : '{"text":"納品"}\n';
          if (file === 'cues.jsonl') return fail === 'cues' ? '{"cue":' : JSON.stringify({ cue }) + '\n';
          assert.fail(file);
        },
        stop: async () => stopped.push('child'),
      };
    },
    insertCue: async args => {
      calls.push('duplicate');
      assert.deepEqual(args, { cue, docId: 'doc' });
      if (fail === 'rerun') body += cue.say;
      return 'duplicate';
    },
  };
  return { deps, log, calls, stopped, gets: () => gets, setBody: value => { body = value; },
    run: signal => runSelftest({ eventId: 'e', calendarId, signal }, deps) };
}

test('主催者のみで新規作成、同じ文書を再取得し二重挿入を検証する', async () => {
  const f = fixture();
  const r = await f.run();
  assert.equal(r.ok, true, r.error);
  assert.equal(exitCode(r), 0);
  assert.equal(r.stage, 'rerun');
  assert.equal(r.docUrl, docUrl);
  assert.equal(r.docId, 'doc');
  assert.deepEqual(r.cues, [cue]);
  assert.equal(r.captionLines, 1);
  assert.equal(r.cueCount, 1);
  assert.ok(r.startedAt && r.joinedAt && r.firstCaptionAt && r.firstCueAt);
  assert.deepEqual(f.log.map(line => line.split(']')[0].slice(1)), stages);
  assert.equal(f.gets(), 4);
  assert.deepEqual(f.calls, ['setup', 'speaker', 'child', 'duplicate']);
  assert.deepEqual(f.stopped.sort(), ['child', 'speaker']);
});

test('参加者なしで既存文書を再利用し、予定・メモを追記しない', async () => {
  const f = fixture(null, { attendees: [], description: link });
  f.setBody(memo);
  f.deps.appendMemo = f.deps.appendUrl = () => assert.fail('追記禁止');
  const result = await f.run();
  assert.ok(result.ok, result.error);
  assert.deepEqual(f.calls, ['speaker', 'child', 'duplicate']);
  assert.equal(testMeetingUrl({ ...event, hangoutLink: '', conferenceData: { entryPoints: [{ entryPointType: 'video', uri: url }] } }), url);
});

for (const [name, changes] of Object.entries({
  外部参加者: { attendees: [{ email: 'guest@example.com' }] },
  他の社員: { attendees: [{ email: 'staff@orgiast.jp' }] },
  参加者省略: { attendeesOmitted: true }, 件名不一致: { summary: 'テスト' },
  URLなし: { hangoutLink: '' }, 別ドメイン: { hangoutLink: 'https://other.example/meet.google.com/abc-defg-hij' },
})) test(name + 'なら作成・入室前に中止', async () => {
  const f = fixture(null, changes);
  const result = await f.run();
  assert.equal(result.stage, 'event');
  assert.equal(exitCode(result), 2);
  assert.deepEqual(f.calls, []);
});

for (const [i, stage] of stages.entries()) test(stage + ' の失敗を記録し、起動済みのものだけ終了する', async () => {
  const f = fixture(stage);
  const r = await f.run();
  assert.equal(r.ok, false);
  assert.equal(r.stage, stage, r.error);
  assert.ok(r.error);
  assert.equal(exitCode(r), i === 0 ? 3 : i === 1 ? 2 : 1);
  assert.deepEqual(f.stopped.sort(), i >= 4 ? ['child', 'speaker'] : []);
  assert.equal(f.log.length, i + 1);
  if (['join', 'captions', 'cues'].includes(stage)) assert.equal(f.deps.now(), stage === 'join' ? 120000 : 90000);
});

test('子の起動失敗でも話者を終了し、終了失敗も報告する', async () => {
  const f = fixture();
  f.deps.launch = () => { throw Error('起動不可'); };
  assert.equal((await f.run()).stage, 'join');
  assert.deepEqual(f.stopped, ['speaker']);
  const g = fixture();
  const launch = g.deps.launch;
  g.deps.launch = async args => ({ ...await launch(args), stop() { throw Error('停止不可'); } });
  const r = await g.run();
  assert.equal(r.ok, false);
  assert.match(r.error, /停止不可/);
  assert.deepEqual(g.stopped, ['speaker']);
});

test('割り込み時にも両方を停止する', async () => {
  const f = fixture('captions');
  const controller = new AbortController();
  f.deps.sleep = async () => controller.abort(Error('中断'));
  assert.equal((await f.run(controller.signal)).error, '中断');
  assert.deepEqual(f.stopped.sort(), ['child', 'speaker']);
});

test('事前メモ消失、ID差し替え、案内行の重複、duplicate以外の戻り値を検出', async () => {
  for (const mode of ['memo', 'id', 'link', 'insert']) {
    const f = fixture();
    const get = f.deps.getEvent;
    f.deps.getEvent = async () => {
      const current = await get();
      if (f.gets() === 3 && mode === 'memo') f.setBody(cue.say);
      if (f.gets() === 3 && mode === 'id') current.description = link.replace('/doc/', '/other/');
      if (f.gets() === 4 && mode === 'link') current.description += '\n' + link;
      return current;
    };
    if (mode === 'insert') f.deps.insertCue = async () => ({});
    const r = await f.run();
    assert.equal(r.stage, ['memo', 'id'].includes(mode) ? 'reflect' : 'rerun');
    assert.equal(r.ok, false);
    assert.deepEqual(f.stopped.sort(), ['child', 'speaker']);
  }
});

test('16kHz 16bit mono WAVに5秒分の無音を追加し、サイズを更新する', () => {
  const wav = Buffer.alloc(46);
  wav.write('RIFF'); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24);
  wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(2, 40); wav.writeInt16LE(101, 44);
  const out = padSpeech(wav);
  assert.equal(out.readUInt32LE(4), out.length - 8);
  assert.equal(out.readUInt32LE(40), 160002);
  assert.equal(out.readInt16LE(44), 101);
  assert.deepEqual(out.subarray(46), Buffer.alloc(160000));
  wav.writeUInt16LE(2, 22);
  assert.throws(() => padSpeech(wav), /mono/);
});

test('本番の start を同じ文書、4分上限、6秒間隔で起動する', () => {
  const [script, ...args] = botArgs({ sessionId: 's', staff: calendarId, docId: 'doc', url, briefFile: 'brief.txt' });
  assert.ok(script.endsWith('meet-cue.mjs'));
  assert.deepEqual(args, ['start', '--session-id', 's', '--url', url, '--staff', calendarId, '--doc-id', 'doc',
    '--brief-file', 'brief.txt', '--max-minutes', '4', '--interval-sec', '6']);
});
