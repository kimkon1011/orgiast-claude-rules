#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { parseArgs, promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { isEntry } from './is-entry.mjs';
import { getDriveToken, driveApi } from './lib/drive-auth.mjs';
import { verifyBotLogin, startMeetBot } from './lib/meet-cue-browser.mjs';
import { extractCueDocIds, extractMeetInfo } from './lib/meet-cue-resolve.mjs';
import { getDocsToken, setupCueDocument, readCueDocument, insertCueToDocument } from './lib/meet-cue-doc.mjs';
import { generateSessionId } from './meet-cue.mjs';
import { appendCueUrlToDescription, meetCueBaseDir } from './meet-cue-scheduler.mjs';

const memo = 'テスト用事前メモ';
const dialogue = [
  '納品が二回に分かれたので、会場での受け取りが大変でした。次回は一度にまとめて届けてほしいです。',
  '初日のカード印刷に時間がかかって、お客様を待たせてしまいました。次はどう改善しますか。',
];
const labels = {
  login: 'Botのログインを確認', event: '社内テスト予定の安全性を確認', doc: '予定とカンペ文書を照合',
  audio: '日本語のテスト音声を作成', join: '話者とカンペBotが入室', captions: '確定字幕を待機',
  cues: '指示の生成を待機', reflect: '予定から文書を開いて指示とメモを確認', rerun: '再挿入と重複の有無を確認',
};

export function testMeetingUrl(event) {
  if (!event.summary?.includes('【テスト】')) throw Error('件名に【テスト】がありません');
  const owner = event.organizer?.email?.toLowerCase();
  if (event.attendeesOmitted || event.attendees?.some(a =>
    !(owner && a.email ? a.email.toLowerCase() === owner : a.organizer === true))) {
    throw Error('主催者以外の参加者がいるか、全参加者を確認できません');
  }
  const url = extractMeetInfo(event)?.meetUrl;
  if (!url || !/^https:\/\/meet\.google\.com\/[a-z0-9-]+\/?(?:[?#].*)?$/i.test(url)) throw Error('Meet URL がありません');
  return url;
}

async function calendarToken(calendarId) {
  return getDriveToken({ impersonate: calendarId, scope: 'https://www.googleapis.com/auth/calendar.events' });
}

async function getEvent({ calendarId, eventId }) {
  const url = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId);
  return (await driveApi(await calendarToken(calendarId), url)).json();
}

async function appendMemo(docId) {
  await driveApi(await getDocsToken(), 'https://docs.googleapis.com/v1/documents/' + encodeURIComponent(docId) + ':batchUpdate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: [{ insertText: { endOfSegmentLocation: {}, text: '\n' + memo + '\n' } }] }),
  });
}

const execute = promisify(execFile);
export async function createAudio(run = execute) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-cue-selftest-'));
  const wav = path.join(dir, 'speaker.wav');
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
  $s.SelectVoice('Microsoft Haruka Desktop')
  $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,
    [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
    [System.Speech.AudioFormat.AudioChannel]::Mono)
  $s.SetOutputToWaveFile($env:MEET_TEST_WAV, $format)
  $s.Speak($env:MEET_TEST_LINES)
} finally { $s.Dispose() }
`;
  await run('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true, timeout: 60000, env: { ...process.env, MEET_TEST_WAV: wav, MEET_TEST_LINES: dialogue.join('\n') },
  });
  fs.writeFileSync(wav, padSpeech(fs.readFileSync(wav)));
  return wav;
}

export function padSpeech(wav) {
  // System.Speech の fmt チャンクは拡張情報を含む場合がある。
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') throw Error('WAV 形式が不正です');
  let pcm = false;
  for (let i = 12; i + 8 <= wav.length;) {
    const tag = wav.toString('ascii', i, i + 4), size = wav.readUInt32LE(i + 4);
    const end = i + 8 + size;
    if (end > wav.length) break;
    if (tag === 'fmt ' && size >= 16) {
      pcm = wav.readUInt16LE(i + 8) === 1 && wav.readUInt16LE(i + 10) === 1 &&
        wav.readUInt32LE(i + 12) === 16000 && wav.readUInt16LE(i + 22) === 16;
    }
    if (tag === 'data' && pcm && size) {
      const silence = Buffer.alloc(16000 * 2 * 5);
      const result = Buffer.concat([wav.subarray(0, end), silence, wav.subarray(end)]);
      result.writeUInt32LE(result.length - 8, 4);
      result.writeUInt32LE(size + silence.length, i + 4);
      return result;
    }
    i = end + size % 2;
  }
  throw Error('16kHz 16bit mono の音声がありません');
}

export function botArgs({ sessionId, url, staff, docId, briefFile }) {
  return [fileURLToPath(new URL('./meet-cue.mjs', import.meta.url)),
    'start', '--session-id', sessionId, '--url', url, '--staff', staff, '--doc-id', docId,
    '--brief-file', briefFile, '--max-minutes', '4', '--interval-sec', '6'];
}

function launch({ sessionId, url, staff, docId, brief }) {
  const dir = path.join(meetCueBaseDir(), sessionId);
  fs.mkdirSync(meetCueBaseDir(), { recursive: true });
  fs.mkdirSync(dir); // 既存セッションのログを読み違えない
  const briefFile = path.join(dir, 'selftest-brief.txt');
  fs.writeFileSync(briefFile, brief);
  const child = spawn(process.execPath, botArgs({ sessionId, url, staff, docId, briefFile }),
    { windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] });
  let failure;
  const exited = new Promise(resolve => {
    child.once('error', error => { failure = error; resolve(); });
    child.once('exit', code => { failure = Error('カンペBotが終了しました (' + code + ')'); resolve(); });
  });
  return {
    read(file) {
      if (failure) throw failure;
      try { return fs.readFileSync(path.join(dir, file), 'utf8'); }
      catch (e) { if (e.code === 'ENOENT') return ''; throw e; }
    },
    async stop() {
      if (failure || !child.pid) return;
      if (process.platform === 'win32') {
        // Windows の child.kill() だけでは配下のブラウザが残る。
        try { await execute('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }); }
        catch (error) { if (!failure) { child.kill(); throw error; } }
      } else {
        child.kill('SIGTERM');
        await Promise.race([exited, sleep(5000, null, { ref: false })]);
        if (!failure) child.kill('SIGKILL');
      }
      await exited;
    },
  };
}

function rows(raw) {
  // 書き込み途中の末尾は次の読み取りで処理する。
  return raw.split('\n').slice(0, -1).filter(line => line.trim()).map(line => JSON.parse(line));
}

function matchingDoc(event, docId) {
  const ids = extractCueDocIds(event.description);
  if (!ids.length || ids.some(id => id !== docId)) throw Error('予定のカンペ文書IDが一致しません');
  return ids[0];
}

function checkCounts(text, cues) {
  for (const { say } of cues) {
    if (text.split(say).length !== 2) throw Error('指示の出現数が1回ではありません');
  }
}

const defaults = {
  verifyBotLogin, getEvent, setupCueDocument, appendMemo,
  appendUrl: async args => appendCueUrlToDescription({ ...args, token: await calendarToken(args.calendarId) }),
  createAudio, startMeetBot, launch, readCueDocument, insertCue: insertCueToDocument,
  now: Date.now, sleep, log: console.log,
};

export async function runSelftest({ eventId, calendarId, signal }, overrides = {}) {
  const d = { ...defaults, ...overrides };
  const iso = () => new Date(d.now()).toISOString();
  const result = { ok: false, stage: null, startedAt: iso(), joinedAt: null, firstCaptionAt: null, firstCueAt: null,
    captionLines: 0, cueCount: 0, cues: [], docId: null, docUrl: null, sessionId: null, error: null };
  const stage = name => {
    result.stage = name;
    d.log('[' + name + '] ' + labels[name]);
    signal?.throwIfAborted();
  };
  const get = () => d.getEvent({ eventId, calendarId });
  let speaker, child;
  async function waitFor(ms, read) {
    const deadline = d.now() + ms;
    while (true) {
      signal?.throwIfAborted();
      const value = read();
      if (value) return value;
      const left = deadline - d.now();
      if (left <= 0) throw Error(labels[result.stage] + 'で時間切れ');
      await d.sleep(Math.min(1000, left), undefined, { signal });
    }
  }
  try {
    stage('login');
    const login = await d.verifyBotLogin();
    if (!login.ok) throw Error(login.reason || 'verification_failed');
    stage('event');
    const event = await get();
    const url = testMeetingUrl(event);
    stage('doc');
    const ids = [...new Set(extractCueDocIds(event.description))];
    if (ids.length > 1) throw Error('複数のカンペ文書があります');
    const docId = result.docId = ids[0] || (await d.setupCueDocument({
      title: event.summary, staff: calendarId, start: event.start?.dateTime, end: event.end?.dateTime,
    })).docId;
    if (!docId) throw Error('文書IDがありません');
    const docUrl = result.docUrl = 'https://docs.google.com/document/d/' + docId + '/edit';
    if (!ids.length) {
      await d.appendMemo(docId);
      await d.appendUrl({ event, calendarId, docUrl });
    }
    const linked = await get();
    matchingDoc(linked, docId);
    if (testMeetingUrl(linked) !== url) throw Error('Meet URL が変わりました');
    const before = await d.readCueDocument({ docId });
    const expectedMemo = before.text.includes(memo) ? memo : ids.length ? before.memoText : null;
    if (!expectedMemo || !before.text.includes(expectedMemo)) throw Error('事前メモがありません');
    stage('audio');
    const testAudio = await d.createAudio();
    stage('join');
    speaker = await d.startMeetBot({ url, testAudio, maxMinutes: 7 });
    signal?.throwIfAborted();
    result.sessionId = generateSessionId();
    child = await d.launch({ sessionId: result.sessionId, url, staff: calendarId, docId,
      brief: '納品の一括配送と初日のカード印刷の待ち時間について、具体的な改善策を提案する。' });
    await waitFor(120000, () => {
      const state = JSON.parse(child.read('session.json') || '{}');
      if (state.joinError) throw Error(state.joinError);
      return state.joinState === 'in_call';
    });
    result.joinedAt = iso();
    stage('captions');
    const captions = () => rows(child.read('transcript.jsonl')).length;
    result.captionLines = await waitFor(90000, captions);
    result.firstCaptionAt = iso();
    stage('cues');
    await waitFor(90000, () => {
      result.captionLines = captions();
      result.cues = rows(child.read('cues.jsonl')).map(row => row.cue);
      result.cueCount = result.cues.length;
      return result.cueCount;
    });
    result.firstCueAt = iso();
    if (result.cues.some(c => !c?.say?.trim())) throw Error('指示の本文がありません');
    stage('reflect');
    const current = await get();
    const { text } = await d.readCueDocument({ docId: matchingDoc(current, docId) });
    if (!text.includes(expectedMemo)) throw Error('事前メモが消えました');
    if (!result.cues.every(c => text.includes('【言うこと】' + c.say))) throw Error('指示が反映されていません');
    stage('rerun');
    checkCounts(text, result.cues);
    for (const cue of result.cues) {
      if (await d.insertCue({ docId, cue }) !== 'duplicate') throw Error('再挿入が重複扱いになりません');
    }
    const after = await d.readCueDocument({ docId });
    checkCounts(after.text, result.cues);
    if (!after.text.includes(expectedMemo)) throw Error('再挿入後に事前メモが消えました');
    const finalEvent = await get();
    matchingDoc(finalEvent, docId);
    if (finalEvent.description.split('📝カンペ（社内用）').length !== 2) throw Error('カンペの案内行が重複しています');
    result.ok = true;
  } catch (error) {
    result.error = error.message;
  } finally {
    const stopped = await Promise.allSettled([child, speaker].map(async resource => resource?.stop()));
    for (const item of stopped) if (item.status === 'rejected') {
      result.ok = false;
      result.error = [result.error, '終了処理失敗 ' + item.reason.message].filter(Boolean).join(' / ');
    }
  }
  return result;
}

export function exitCode(result) {
  return result.ok ? 0 : result.stage === 'login' ? 3 : result.stage === 'event' ? 2 : 1;
}

if (isEntry(import.meta.url)) {
  const { values } = parseArgs({ options: {
    'event-id': { type: 'string' }, calendar: { type: 'string' }, 'json-out': { type: 'string' },
  } });
  if (!values['event-id'] || !values.calendar) {
    console.error('使い方: node tools/meet-cue-selftest.mjs --event-id <id> --calendar seisaku-team@orgiast.jp [--json-out <path>]');
    process.exitCode = 2;
  } else {
    const controller = new AbortController();
    const interrupt = () => controller.abort(Error('中断されました'));
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    const result = await runSelftest({ eventId: values['event-id'], calendarId: values.calendar, signal: controller.signal });
    const json = JSON.stringify(result, null, 2);
    console.log(json);
    if (values['json-out']) fs.writeFileSync(values['json-out'], json + '\n');
    process.exitCode = exitCode(result);
  }
}
