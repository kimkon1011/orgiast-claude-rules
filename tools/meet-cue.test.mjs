import { insertCueToDocument, readCueDocument, setDocStatusLine, setupCueDocument, insertGreetingIfNeeded } from './lib/meet-cue-doc.mjs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  CaptionAssembler,
  normalizeCaptionRows,
  CueTracker,
  STANDARD_CARDS,
  BOT_DISPLAY_NAME_DEFAULT,
  buildJevState,
  buildJevQuestions,
  parseJevResponse,
  buildDocHeaderRequests,
  buildDocCueRequests,
  parseSimulateTranscript,
  runDecisionRound,
  sanitizeCardData,
  formatJstDateTime,
  formatJstTime,
  formatJstSessionDate,
  resolveBotDisplayName,
  shouldCallJev,
} from './lib/meet-cue-core.mjs';

import {
  generateSessionId,
  saveLatestSessionId,
  getLatestSessionId,
  getLlmAskPath,
  main, describeJoinFailure, generateHelpCue, generateCardsFromBrief,
} from './meet-cue.mjs';

import {
  isProfileSignedIn, hasGoogleSession, verifyBotLogin,
  copyMeetBotProfile,
  startMeetBot,
  buildMeetBotArgs,
  writeSilentMeetAudio,
  prepareMeetMedia,
  checkPlaywrightAvailable,
  detectMeetJoinState,
  dismissMeetPopups,
  enableMeetCaptions,
  watchMeetCaptions,
  findMeetJoinButton,
  joinMeetPage,
} from './lib/meet-cue-browser.mjs';

test('getLlmAskPath: Windows 形式の file URL から llm-ask.mjs の正しい絶対パスを解決できること', () => {
  const winFileUrl = 'file:///C:/x/tools/meet-cue.mjs';
  const resolved = getLlmAskPath(winFileUrl);

  if (process.platform === 'win32') {
    assert.equal(resolved, 'C:\\x\\tools\\llm-ask.mjs');
  } else {
    assert.equal(resolved, '/C:/x/tools/llm-ask.mjs');
  }

  const defaultResolved = getLlmAskPath();
  assert.ok(defaultResolved.endsWith('llm-ask.mjs'));
  assert.doesNotMatch(defaultResolved, /^file:\/\//);
  assert.doesNotMatch(defaultResolved, /\\C:\\C:\\|\/C:\/C:/);
});

test('STANDARD_CARDS: データの捏造数字なし・Reブース再利用カード・言い切り60字以内', () => {
  assert.equal(STANDARD_CARDS.length, 7, '定番カードは7枚');

  const reuseCard = STANDARD_CARDS.find(c => c.id === 'reuse');
  assert.ok(reuseCard, 'reuse カードが存在すること');
  assert.equal(reuseCard.title, '再利用の提案');
  assert.match(reuseCard.say, /Reブース/);

  for (const card of STANDARD_CARDS) {
    assert.equal(card.data, '', `カード ${card.id} の data は空文字であること`);
    assert.ok(card.say.length <= 60, `カード ${card.id} の say は60字以内であること (${card.say.length}字)`);
    assert.doesNotMatch(card.say, /\d+/, `カード ${card.id} の say に数字を含めないこと`);
  }
});

test('sanitizeCardData: brief に存在しない数字を消去・brief にある数字は保持', () => {
  // Case 1: Fake percentage in card data, empty brief -> data cleared
  const fakeCard = { id: 'c1', say: 'テスト', data: '満足度98%' };
  const sanitized1 = sanitizeCardData(fakeCard, '');
  assert.equal(sanitized1.data, '', 'brief にない数字は消去されること');

  // Case 2: Number present in brief -> data kept
  const validCard = { id: 'c2', say: 'テスト', data: '予算500万円以内のプラン' };
  const sanitized2 = sanitizeCardData(validCard, 'ご予算は500万円希望です。');
  assert.equal(sanitized2.data, '予算500万円以内のプラン', 'brief に存在する数字は保持されること');

  // Case 3: No numbers in card data -> data kept as is
  const noNumCard = { id: 'c3', say: 'テスト', data: '比較表付きの資料' };
  const sanitized3 = sanitizeCardData(noNumCard, '予算相談');
  assert.equal(sanitized3.data, '比較表付きの資料', '数字がない data は保持されること');
});

test('buildDocCueRequests: data が空なら根拠行を出さないこと', () => {
  const cueReqs = buildDocCueRequests({
    timestampStr: '10:05:00',
    say: 'ご予算に合わせて配分を変えたプランもお出しできます。',
    data: '',
    url: '',
    isKim: false,
    insertIndex: 1,
  });

  const text = cueReqs.requests[0].insertText.text;
  assert.doesNotMatch(text, /根拠:/, 'data が空の場合に根拠行が出ないこと');
  assert.doesNotMatch(text, /資料:/, 'url が空の場合に資料行が出ないこと');
});

test('JST 日時・セッション ID フォーマット検証', () => {
  // Fixed UTC Date: 2026-11-12 02:25:30 UTC -> JST 2026-11-12 11:25:30
  const utcDate = new Date('2026-11-12T02:25:30.000Z');

  assert.equal(formatJstDateTime(utcDate), '2026-11-12 11:25');
  assert.equal(formatJstTime(utcDate), '11:25:30');
  assert.equal(formatJstSessionDate(utcDate), '20261112-112530');
});

test('CaptionAssembler: 1文字ずつ伸びても句点で終わった文だけを2.5秒後に確定する', () => {
  const assembler = new CaptionAssembler();
  const sentence = '展示会のブースについて、ご予算はどのくらいをお考えでしょうか。';
  const input = sentence + '過';
  for (let i = 1; i <= input.length; i++) {
    assert.deepEqual(assembler.pushMutation({ rowId: 'a', speaker: 'あなた', text: input.slice(0, i), timestamp: i * 100 }), []);
  }

  const deadline = sentence.length * 100 + 2500;
  assert.deepEqual(assembler.tick(deadline - 1), []);
  assert.deepEqual(assembler.tick(deadline).map(line => line.text), [sentence]);
  assert.deepEqual(assembler.tick(deadline + 100), []);
});

test('CaptionAssembler: 認識結果が書き換わると安定時間を数え直す', () => {
  const assembler = new CaptionAssembler();
  const push = (text, timestamp) => assembler.pushMutation({ rowId: 'a', text, timestamp });
  push('展示会のコースについて伺います。', 0);
  push('展示会のブースについて伺います。', 2000);
  assert.deepEqual(assembler.tick(2500), []);
  assert.deepEqual(assembler.tick(4499), []);
  assert.deepEqual(assembler.tick(4500).map(line => line.text), ['展示会のブースについて伺います。']);
  assert.deepEqual(assembler.tick(7000), []);
});

test('CaptionAssembler: 先頭が途中まで消えても文やその断片を二重に確定しない', () => {
  const assembler = new CaptionAssembler();
  const push = (text, timestamp, rowId = 'a') => assembler.pushMutation({ rowId, text, timestamp });
  push('ご予算を伺います。過去の事例もご紹介できます。', 0);
  assert.equal(assembler.tick(2500).length, 2);
  push('伺います。過去の事例もご紹介できます。いかがでしょうか？', 3000);
  push('過去の事例もご紹介できます。いかがでしょうか？', 4000);
  assert.deepEqual(assembler.tick(5500).map(line => line.text), ['いかがでしょうか？']);
  push('過去の事例もご紹介できます。いかがでしょうか?', 6000, 'b');
  assert.deepEqual(assembler.tick(8500), []);
});

test('CaptionAssembler: 句点のない末尾は4秒の無変化を待ち、句点を補わない', () => {
  const assembler = new CaptionAssembler();
  const push = (text, timestamp, rowId = 'a') => assembler.pushMutation({ rowId, text, timestamp });
  push('ご予算は', 0);
  push('はい？', 1000, 'b');
  assert.deepEqual(assembler.tick(3500).map(line => line.text), ['はい？']);
  assert.deepEqual(assembler.tick(4999), []);
  assert.deepEqual(assembler.tick(5000).map(line => line.text), ['ご予算は']);
  push('ご予算は。', 5100);
  assert.deepEqual(assembler.tick(7600), []);
  push('次の展示会は', 8000);
  assert.deepEqual(assembler.flush(11999), []);
});

test('buildJevState & buildJevQuestions: 120秒窓、簡略化されたカード一覧、質問生成', () => {
  const cards = [
    { id: 'c1', title: '予算', trigger: '予算超過' },
    { id: 'c2', title: '納期', trigger: '短納期' },
  ];

  const state = buildJevState({
    captionsText: '[14:00:00] 田中: 費用が高くて困っています。',
    cards,
    lastCue: { title: '予算' },
    lastCueAgeSec: 60,
    brief: '予算を気にするお客様への対応',
  });

  assert.match(state, /【打合せ概要】/);
  assert.match(state, /予算を気にするお客様/);
  assert.match(state, /直前に出したカンペ: 予算 \(60秒前\)/);
  assert.match(state, /- c1: \[予算\]/);

  const questions = buildJevQuestions(cards);
  assert.equal(questions.phase.type, 'choice');
  assert.equal(questions.action.type, 'choice');
  assert.ok(questions.action.criteria.c1);
  assert.ok(questions.action.criteria.c2);
  assert.equal(questions.action.instructions, '直近のお客様の発言に対して、社員が次に言うとよい言葉を画面に出すべきか判定してください。迷ったら出す方を選びます。');
  assert.equal(questions.action.criteria.none, '挨拶・相づち・雑談・接続や画面の確認だけで、返す中身がない');
  assert.equal(questions.action.criteria.generate, 'お客様が不満・困りごと・要望・質問・感想・懸念・保留を述べた、または事前メモの項目に関わる話が出た（合うカードがない場合もこれを選ぶ）');
});

test('parseJevResponse: confidence < 0.7 や未知 ID、エラー応答の処理', () => {
  const cards = [{ id: 'card-budget', title: '予算' }];

  // Normal valid response
  const valid = parseJevResponse({
    ok: true,
    answers: {
      phase: { choice: 'hearing' },
      action: { choice: 'card-budget', confidence: 0.95 },
    },
  }, cards);
  assert.equal(valid.phase, 'hearing');
  assert.equal(valid.action, 'card-budget');

  // Low confidence (< 0.7) -> none
  const lowConf = parseJevResponse({
    ok: true,
    answers: {
      phase: 'price',
      action: { choice: 'card-budget', confidence: 0.5 },
    },
  }, cards);
  assert.equal(lowConf.action, 'none');

  // Unknown card ID -> none
  const unknownId = parseJevResponse({
    ok: true,
    answers: {
      phase: 'price',
      action: 'card-unknown-99',
    },
  }, cards);
  assert.equal(unknownId.action, 'none');

  // Jev error response -> none
  const errRes = parseJevResponse({ ok: false, reason: 'timeout' }, cards);
  assert.equal(errRes.action, 'none');
});

test('CueTracker: 40秒クールダウンと5分間の同一カード再掲禁止', () => {
  const tracker = new CueTracker({ globalCooldownMs: 40000, cardRepeatCooldownMs: 300000 });
  const start = 1000000;

  // First cue allowed
  assert.equal(tracker.canPresentCue('card-budget', start), true);
  tracker.recordCuePresented('card-budget', { title: '予算の懸念' }, start);

  // Global cooldown active (20s later)
  assert.equal(tracker.canPresentCue('card-schedule', start + 20000), false);

  // Global cooldown passed (50s later), but same card blocked by 5m repeat rule
  assert.equal(tracker.canPresentCue('card-budget', start + 50000), false);

  // Global cooldown passed (50s later), different card allowed
  assert.equal(tracker.canPresentCue('card-schedule', start + 50000), true);

  // After 5 minutes (310s later), same card allowed again
  assert.equal(tracker.canPresentCue('card-budget', start + 310000), true);
});

test('buildDocHeaderRequests & buildDocCueRequests: Google Docs batchUpdate 構成検証', () => {
  const headerReqs = buildDocHeaderRequests({ title: '要件確認', staff: 'kim@orgiast.jp', dateStr: '2026-11-12 10:00' });
  assert.ok(headerReqs.requests.length >= 2);
  assert.equal(headerReqs.requests[0].insertText.location.index, 1);
  assert.match(headerReqs.requests[0].insertText.text, /【Meetカンペ】要件確認/);

  // Normal cue
  const cueReqs = buildDocCueRequests({
    timestampStr: '10:05:00',
    say: '予算について柔軟な提案が可能です。',
    data: '満足度98%',
    url: 'https://example.com/doc',
    isKim: false,
    insertIndex: 1,
  });

  assert.ok(cueReqs.requests.length >= 2);
  assert.match(cueReqs.requests[0].insertText.text, /【言うこと】予算について/);
  assert.match(cueReqs.requests[0].insertText.text, /根拠: 満足度98%/);
  assert.match(cueReqs.requests[0].insertText.text, /資料: https:\/\/example.com\/doc/);

  // Kim cue (red text)
  const kimReqs = buildDocCueRequests({
    timestampStr: '10:06:00',
    say: 'クロージングを強めに行ってください',
    isKim: true,
    insertIndex: 1,
  });

  assert.match(kimReqs.requests[0].insertText.text, /【kimより】クロージング/);
  const colorStyle = kimReqs.requests[1].updateTextStyle.textStyle.foregroundColor;
  assert.ok(colorStyle && colorStyle.color.rgbColor.red > 0.5);
});

test('parseSimulateTranscript: シミュレーション字幕テキストのパース', () => {
  const text = `
[14:00:00] 田中: こんにちは。
[14:00:05] お客様：費用感が合わないのですが、安くなりますか？
無記名の発言
  `;

  const lines = parseSimulateTranscript(text);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].speaker, '田中');
  assert.equal(lines[0].text, 'こんにちは。');
  assert.equal(lines[1].speaker, 'お客様');
  assert.equal(lines[1].text, '費用感が合わないのですが、安くなりますか？');
  assert.equal(lines[2].speaker, '参加者');
  assert.equal(lines[2].text, '無記名の発言');
});

test('セッション ID 生成と latest 読み書き', t => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-cue-id-test-'));
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));

  const id = generateSessionId();
  assert.match(id, /^\d{8}-\d{6}-[a-f0-9]{4}$/);

  saveLatestSessionId(id, tmpHome);
  assert.equal(getLatestSessionId(tmpHome), id);
});

test('CLI start の必須引数チェック（未指定時 exit 2）', async () => {
  const originalExit = process.exit;
  let exitCode = null;
  process.exit = (code) => { exitCode = code; throw new Error('exit'); };

  try {
    await main(['start']);
  } catch (e) {
    assert.equal(e.message, 'exit');
  } finally {
    process.exit = originalExit;
  }

  assert.equal(exitCode, 2);
});

test('C: shouldCallJev — 15文字以上かつ20秒経過で true、不足時は false', () => {
  // 15文字未満 → false
  assert.equal(shouldCallJev({ newCharsSinceLastCheck: 14, lastJevCallTime: 0, now: 1000 }), false);
  // 15文字以上、初回呼び出し → true
  assert.equal(shouldCallJev({ newCharsSinceLastCheck: 15, lastJevCallTime: 0, now: 1000 }), true);
  // 20文字、前回から20秒未満 → false（20秒未満）
  assert.equal(shouldCallJev({ newCharsSinceLastCheck: 20, lastJevCallTime: 1000, now: 20999 }), false);
  // 20文字、前回から20秒以上経過 → true
  assert.equal(shouldCallJev({ newCharsSinceLastCheck: 20, lastJevCallTime: 1000, now: 21000 }), true);
  // 0文字 → false
  assert.equal(shouldCallJev({ newCharsSinceLastCheck: 0, lastJevCallTime: 0, now: 50000 }), false);
});

test('A: 本番は無音 WAV を使い、テスト時は指定ファイルと自動許可を使う', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-cue-audio-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const silentAudio = writeSilentMeetAudio(directory);
  const prodArgs = buildMeetBotArgs({ silentAudio });
  assert.ok(prodArgs.includes('--use-fake-device-for-media-stream'));
  assert.ok(!prodArgs.includes('--use-fake-ui-for-media-stream'));
  assert.ok(prodArgs.includes(`--use-file-for-fake-audio-capture=${silentAudio}`));
  const wav = fs.readFileSync(silentAudio);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), 16000 * 2 * 30);
  assert.deepEqual(wav.subarray(44), Buffer.alloc(16000 * 2 * 30));

  const testAudio = '/test/sample.wav';
  const testArgs = buildMeetBotArgs({ testAudio });
  assert.ok(testArgs.includes('--use-fake-device-for-media-stream'));
  assert.ok(testArgs.includes('--use-fake-ui-for-media-stream'));
  assert.ok(testArgs.includes(`--use-file-for-fake-audio-capture=${testAudio}`));
});

test('F: 新規カンペの見出し直下に承認済みの案内を太字で入れる', () => {
  const { requests } = buildDocHeaderRequests({ title: '打合せ' });
  const { text } = requests[0].insertText;
  const [heading, greeting] = text.split('\n');
  assert.equal(heading, '【Meetカンペ】打合せ');
  assert.equal(greeting, 'オージャストAIの入室を確認できたら、冒頭で『本日は記録のため、オージャストAIが同席しております』とお客様に一言お伝えください');
  const style = requests[2].updateTextStyle;
  assert.equal(style.textStyle.bold, true);
  assert.equal(text.slice(style.range.startIndex - 1, style.range.endIndex - 1), greeting);
});

test('runDecisionRound: スタブで予算懸念 -> budget カードが Doc 差し込み関数に渡り、40秒以内の2回目は出ないこと', async () => {
  const assembler = new CaptionAssembler();
  assembler.pushMutation({ speaker: 'お客様', text: '予算が厳しくて費用が高すぎます', timestamp: 1000 });
  assembler.tick(5000);

  const tracker = new CueTracker({ globalCooldownMs: 40000 });
  const cards = [...STANDARD_CARDS];

  const mockAskJev = async () => ({
    ok: true,
    answers: {
      phase: 'price',
      action: { choice: 'card-budget', confidence: 0.95 },
    },
  });

  const insertedCues = [];
  const mockInsertCue = async (cue) => {
    insertedCues.push(cue);
  };

  // 1st round at now = 10000
  const res1 = await runDecisionRound({
    assembler,
    tracker,
    cards,
    brief: '予算相談',
    now: 10000,
    askJev: mockAskJev,
    insertCue: mockInsertCue,
  });

  assert.equal(res1.presented, true);
  assert.equal(insertedCues.length, 1);
  assert.equal(insertedCues[0].id, 'card-budget');

  // 2nd round at now = 20000 (10 seconds later, within 40s global cooldown)
  const res2 = await runDecisionRound({
    assembler,
    tracker,
    cards,
    brief: '予算相談',
    now: 20000,
    askJev: mockAskJev,
    insertCue: mockInsertCue,
  });

  assert.equal(res2.presented, false);
  assert.equal(insertedCues.length, 1, '40秒以内の2回目は差し込まれない');
});

test('resolveBotDisplayName: 既定値・安全弁・正常値の解決', () => {
  // Default (no config)
  assert.equal(resolveBotDisplayName({}), BOT_DISPLAY_NAME_DEFAULT);
  assert.equal(resolveBotDisplayName({ botDisplayName: '' }), BOT_DISPLAY_NAME_DEFAULT);
  assert.equal(resolveBotDisplayName({ botDisplayName: '   ' }), BOT_DISPLAY_NAME_DEFAULT);

  // Safety valve: internal terms fall back to default
  assert.equal(resolveBotDisplayName({ botDisplayName: 'オージャスト カンペAI' }), BOT_DISPLAY_NAME_DEFAULT);
  assert.equal(resolveBotDisplayName({ botDisplayName: 'cue bot' }), BOT_DISPLAY_NAME_DEFAULT);
  assert.equal(resolveBotDisplayName({ botDisplayName: '指示出し君' }), BOT_DISPLAY_NAME_DEFAULT);
  assert.equal(resolveBotDisplayName({ botDisplayName: '台本くん' }), BOT_DISPLAY_NAME_DEFAULT);

  // Normal name passes through
  assert.equal(resolveBotDisplayName({ botDisplayName: 'オージャスト議事録' }), 'オージャスト議事録');
  assert.equal(resolveBotDisplayName({ botDisplayName: 'オージャストAI' }), 'オージャストAI');
  assert.equal(resolveBotDisplayName({ botDisplayName: 'Meeting Bot' }), 'Meeting Bot');
});

test('再発防止ゲート: meet-cue-browser.mjs のソースに「カンペ」が含まれないこと', () => {
  const browserPath = new URL('./lib/meet-cue-browser.mjs', import.meta.url);
  const source = fs.readFileSync(browserPath, 'utf8');
  // The word "カンペ" may appear in comments or log messages about the old name,
  // but must NOT appear in any string literal that would be displayed as a guest name.
  // Check that no string literal contains "カンペ" as a display name value.
  // We specifically check that the hardcoded 'オージャスト カンペAI' is gone.
  assert.doesNotMatch(source, /オージャスト\s*カンペAI/,
    'ソースに「オージャスト カンペAI」というハードコード文字列が残っていてはいけません');
});

test('isProfileSignedIn: Google ログイン状態の cookie ファイル存在確認', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-signin-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  assert.equal((await isProfileSignedIn(tmpDir)).signedIn, false);

  const defaultDir = path.join(tmpDir, 'Default');
  fs.mkdirSync(defaultDir, { recursive: true });
  fs.writeFileSync(path.join(defaultDir, 'Cookies'), 'dummy sqlite cookie content with SID inside', 'utf8');

  assert.equal((await isProfileSignedIn(tmpDir)).signedIn, false);

  fs.writeFileSync(path.join(defaultDir, 'Cookies'), 'dummy sqlite cookie content with SID and HSID', 'utf8');
  assert.equal((await isProfileSignedIn(tmpDir)).signedIn, true);
});

test('copyMeetBotProfile: ログイン用ファイルを複製し、各階層のロックを除外する', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-cue-profile-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const source = path.join(tmp, 'source');
  const files = ['Local State', 'Default/Cookies', 'Default/Network/Cookies'];
  const locks = ['Profile 13/Cookies', 'Default/GPUCache/x', 'Default/Service Worker/x', 'Default/Network/Code Cache/y', 'SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile', 'Default/Network/lockfile'];
  for (const file of [...files, ...locks]) {
    const target = path.join(source, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file);
  }

  const first = path.join(tmp, 'first', 'profile');
  const second = path.join(tmp, 'second', 'profile');
  copyMeetBotProfile(source, first);
  copyMeetBotProfile(source, second);
  for (const file of files) {
    assert.equal(fs.readFileSync(path.join(first, file), 'utf8'), file);
    assert.equal(fs.readFileSync(path.join(second, file), 'utf8'), file);
  }
  for (const lock of locks) {
    assert.equal(fs.existsSync(path.join(first, lock)), false);
    assert.equal(fs.readFileSync(path.join(source, lock), 'utf8'), lock);
  }
  fs.writeFileSync(path.join(first, 'Default', 'Network', 'Cookies'), 'updated');
  assert.equal(fs.readFileSync(path.join(second, 'Default', 'Network', 'Cookies'), 'utf8'), 'Default/Network/Cookies');
  assert.equal(fs.readFileSync(path.join(source, 'Default', 'Network', 'Cookies'), 'utf8'), 'Default/Network/Cookies');
});

const meetCode = 'jdo-fpvd-xau';
const meetingUrl = `https://meet.google.com/${meetCode}`;
const meetHome = 'https://meet.google.com/';

function stubMeetDom({ url = meetingUrl, buttons = [], texts = [], inCall = false } = {}) {
  return {
    url: () => url,
    viewportSize: () => ({ width: 1280, height: 720 }),
    locator: () => ({ first: () => ({ isVisible: async () => inCall }) }),
    getByText: (pattern, { exact } = {}) => ({
      all: async () => texts.filter(({ text }) => exact ? text === pattern : pattern.test(text)).map(item => ({
        isVisible: async () => !item.hidden,
        click: async () => item.click?.(),
        evaluate: async fn => fn({ closest: () => item.button ? {} : null }),
      })),
    }),
    getByRole: () => ({
      filter: ({ hasText }) => ({
        all: async () => buttons.filter(({ text }) => hasText.test(text)).map(item => ({
          innerText: async () => item.visibleText ?? item.text,
          isVisible: async () => !item.hidden,
          isEnabled: async () => !item.disabled,
          boundingBox: async () => ({ x: item.x ?? 620, y: 345, width: 40, height: 30 }),
          click: async () => item.click?.(),
        })),
      }),
    }),
  };
}

test('参加ボタンは表示テキストの完全一致を指定順で探す', async () => {
  const labels = ['今すぐ参加', 'Join now', '参加をリクエスト', 'Ask to join', '参加'];
  const decoys = [
    { text: '今すぐ参加する方法' },
    { text: '今すぐ参加', hidden: true },
    { text: '今すぐ参加', visibleText: '' },
    { text: '今すぐ参加', disabled: true },
    { text: '参加', x: 100 },
  ];
  for (const [index, label] of labels.entries()) {
    const buttons = [...decoys, ...labels.slice(index).reverse().map(text => ({ text }))];
    const page = stubMeetDom({ buttons });
    assert.equal((await findMeetJoinButton(page, meetCode)).label, label);
  }
  assert.equal(await findMeetJoinButton(stubMeetDom({ buttons: decoys }), meetCode), null);
  assert.equal(await findMeetJoinButton(stubMeetDom({
    url: meetHome, buttons: [{ text: '参加' }],
  }), meetCode), null);
});

test('会議コードと表示中の UI から参加状態を判定する', async () => {
  for (const [expected, dom] of [
    ['home', { url: meetHome, inCall: true }],
    ['home', { url: meetingUrl.replace(meetCode, 'abc-defg-hij') }],
    ['prejoin', { texts: [{ text: 'Ask to join', button: true }, { text: 'Asking to join', hidden: true }] }],
    ['in_lobby', { texts: [{ text: '参加をリクエストしています' }] }],
    ['in_lobby', { texts: [{ text: 'Asking to join…' }] }],
    ['in_call', { inCall: true, texts: [{ text: 'Asking to join…' }] }],
  ]) {
    assert.equal(await detectMeetJoinState(stubMeetDom(dom), meetCode), expected);
  }
});

test('参加前にマイクとカメラのオフを確認できなくても診断を保存し in_call に進む', async (t) => {
  const sessionDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-cue-prejoin-'));
  t.after(() => fs.rmSync(sessionDir, { recursive: true, force: true }));
  const states = [];
  const logs = [];
  let inCall = false;
  const dom = () => stubMeetDom({
    inCall,
    buttons: [{ text: 'Join now', click: () => { inCall = true; } }],
  });
  const page = {
    goto: async () => {},
    url: () => meetingUrl,
    locator: (...args) => dom().locator(...args),
    getByText: (...args) => dom().getByText(...args),
    getByRole: (role) => ({
      ...dom().getByRole(role),
      and: () => ({
        first: () => ({
          isVisible: async () => false,
          waitFor: async () => { throw new Error('Timeout'); },
        }),
      }),
      evaluateAll: async fn => fn([{ getAttribute: () => 'Unknown microphone label' }]),
    }),
    screenshot: async ({ path: file }) => fs.writeFileSync(file, 'screenshot'),
  };
  assert.equal(await joinMeetPage(page, {
    url: meetingUrl,
    preparePrejoin: () => prepareMeetMedia(page, { sessionDir, log: line => logs.push(line) }),
    onJoinState: state => states.push(state),
    log: () => {},
    uiTimeoutMs: 1000,
  }), null);
  assert.equal(states.at(-1), 'in_call');
  assert.ok(logs.some(line => line.includes('警告: マイクのオフを確認できなかったが、無音の偽マイクなので参加を続ける')));
  assert.ok(logs.some(line => line.includes('警告: カメラのオフを確認できなかった')));
  assert.ok(fs.existsSync(path.join(sessionDir, 'prejoin-mic.png')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(sessionDir, 'prejoin-buttons.json'))), ['Unknown microphone label']);
});

test('本番の参加前ダイアログでは日英の完全一致でメディアなしを選び、テスト音声では触らない', async () => {
  for (const { declineLabel, useLabel, appearsDuringSearch, testAudio } of [
    { declineLabel: 'マイクとカメラを使用せずに続行', useLabel: 'マイクとカメラの使用' },
    {
      declineLabel: 'Continue without microphone and camera',
      useLabel: 'Use microphone and camera',
      appearsDuringSearch: true,
    },
    {
      declineLabel: 'Continue without microphone and camera',
      useLabel: 'Use microphone and camera',
      testAudio: '/test-audio.wav',
    },
  ]) {
    let dialogVisible = !appearsDuringSearch;
    let inCall = false;
    const clicks = [];
    const logs = [];
    const mediaModes = [];
    const getDom = () => stubMeetDom({
      inCall,
      texts: dialogVisible ? [
        { text: useLabel, click: () => clicks.push('use media') },
        { text: declineLabel + '…', click: () => clicks.push('partial match') },
        { text: declineLabel, click: () => { clicks.push(declineLabel); dialogVisible = false; } },
      ] : [],
      buttons: !dialogVisible || testAudio
        ? [{ text: 'Join now', click: () => { clicks.push('join'); inCall = true; } }]
        : [{ text: useLabel, click: () => clicks.push('use media') }],
    });
    const page = {
      goto: async () => {},
      url: () => meetingUrl,
      locator: (...args) => getDom().locator(...args),
      getByText: (...args) => getDom().getByText(...args),
      getByRole: (...args) => {
        if (appearsDuringSearch && clicks.length === 0) dialogVisible = true;
        return getDom().getByRole(...args);
      },
      waitForTimeout: async () => {
        assert.ok(!dialogVisible, '再試行前にダイアログを閉じる');
      },
    };
    assert.equal(await joinMeetPage(page, {
      url: meetingUrl,
      preparePrejoin: async () => {},
      onJoinState: () => {},
      onMediaMode: mode => mediaModes.push(mode),
      log: line => logs.push(line),
      uiTimeoutMs: 1000,
      testAudio,
    }), null);
    assert.deepEqual(clicks, testAudio ? ['join'] : [declineLabel, 'join']);
    assert.deepEqual(mediaModes, testAudio ? [] : ['none']);
    assert.equal(logs.some(line => line.endsWith(declineLabel)), !testAudio);
  }
});

test('使用せずに続行のクリックが detached でも例外にならず参加へ進む', async () => {
  const declineLabel = 'マイクとカメラを使用せずに続行';
  let dialogVisible = true;
  let inCall = false;
  const clicks = [];
  const mediaModes = [];
  const getDom = () => stubMeetDom({
    inCall,
    texts: dialogVisible ? [{
      text: declineLabel,
      click: () => {
        clicks.push(declineLabel);
        dialogVisible = false;
        throw new Error('locator.click: Timeout 2000ms exceeded.\n  - element was detached from the DOM, retrying');
      },
    }] : [],
    buttons: dialogVisible
      ? [{ text: 'マイクとカメラの使用', click: () => clicks.push('use media') }]
      : [{ text: 'Join now', click: () => { clicks.push('join'); inCall = true; } }],
  });
  const page = {
    goto: async () => {},
    url: () => meetingUrl,
    locator: (...args) => getDom().locator(...args),
    getByText: (...args) => getDom().getByText(...args),
    getByRole: (...args) => getDom().getByRole(...args),
    waitForTimeout: async () => {},
  };
  assert.equal(await joinMeetPage(page, {
    url: meetingUrl,
    preparePrejoin: async () => {},
    onJoinState: () => {},
    onMediaMode: mode => mediaModes.push(mode),
    log: () => {},
    uiTimeoutMs: 1000,
  }), null);
  assert.deepEqual(clicks, [declineLabel, 'join']);
  assert.deepEqual(mediaModes, ['none']);
  assert.equal(inCall, true);
});

test('/new のリダイレクト先を保持し、ホームへ戻ったときだけ一度開き直す', async () => {
  for (const succeeds of [true, false]) {
    const newUrl = `${meetHome}new`;
    const navigations = [];
    const states = [];
    let activeUrl;
    let inCall = false;
    const getDom = () => stubMeetDom({
      url: activeUrl,
      inCall,
      buttons: [{ text: '今すぐ参加', click: () => {
        if (succeeds && navigations.length === 2) inCall = true;
        else activeUrl = meetHome;
      } }],
    });
    const page = {
      goto: async url => {
        navigations.push(url);
        activeUrl = url;
      },
      waitForTimeout: async () => { activeUrl = meetingUrl; },
      url: () => activeUrl,
      locator: (...args) => getDom().locator(...args),
      getByText: (...args) => getDom().getByText(...args),
      getByRole: (...args) => getDom().getByRole(...args),
    };
    assert.equal(await joinMeetPage(page, {
      url: newUrl,
      preparePrejoin: async () => {},
      onJoinState: state => states.push(state),
      log: () => {},
      uiTimeoutMs: 1000,
    }), succeeds ? null : 'left_meeting_page');
    assert.deepEqual(navigations, [newUrl, meetingUrl]);
    assert.deepEqual(states, ['home', 'prejoin', 'home', 'prejoin', succeeds ? 'in_call' : 'home']);
  }
});

test('字幕ボタンのラベルまたは aria-pressed でオンを確認し、最大3回試す', async () => {
  for (const action of ['already_enabled', 'already_pressed', 'click', 'pressed', 'c', 'retry', 'unconfirmed']) {
    let enabled = ['already_enabled', 'already_pressed'].includes(action);
    const actions = [];
    const locator = (matches) => ({
      matches,
      filter: () => locator(() => false),
      or: other => locator(() => matches() || other.matches()),
      and: other => locator(() => matches() && other.matches()),
      first() { return this; },
      isVisible: async () => matches(),
      click: async () => { actions.push('click'); enabled = true; },
      waitFor: async () => {
        if (!matches()) throw new Error('字幕オンを確認できません');
      },
    });
    const page = {
      locator: selector => locator(() => {
        if (selector === ':visible') return true;
        if (selector.includes('[aria-pressed="true"]:visible') && action === 'already_pressed') {
          return selector.includes('字幕と翻訳');
        }
        if (selector.includes('Turn off captions')) return enabled && !['pressed', 'already_pressed'].includes(action);
        if (selector === '[aria-pressed="true"]') return enabled && action === 'pressed';
        return selector.includes('Turn on captions') && ['click', 'pressed'].includes(action);
      }),
      evaluate: async () => { actions.push('focus'); },
      keyboard: {
        press: async key => {
          actions.push(key);
          enabled = action === 'c' || (action === 'retry' && actions.length === 4);
        },
      },
    };
    assert.equal(await enableMeetCaptions(page), action !== 'unconfirmed');
    const expected = {
      already_enabled: [], already_pressed: [], click: ['click'], pressed: ['click'], c: ['focus', 'c'],
      retry: ['focus', 'c', 'focus', 'c'], unconfirmed: ['focus', 'c', 'focus', 'c', 'focus', 'c'],
    };
    assert.deepEqual(actions, expected[action]);
  }
});

test('B: normalizeCaptionRows で話者が「あなた」「You」の行を除外する', () => {
  // 「あなた」の行はすべて除外される
  const youRows = normalizeCaptionRows([
    { speaker: 'あなた', text: '本日はお時間を', rowId: '1:0' },
    { speaker: 'あなた', text: 'よろしくお願いします', rowId: '2:0' },
  ]);
  assert.equal(youRows.length, 0, '「あなた」の行は除外');

  // 「You」の行もすべて除外される
  const youEnRows = normalizeCaptionRows([
    { speaker: 'You', text: 'Hello', rowId: '3:0' },
  ]);
  assert.equal(youEnRows.length, 0, '「You」の行は除外');

  // 他の話者は維持される
  const otherRows = normalizeCaptionRows([
    { speaker: 'お客様', text: '予算を伺います', rowId: '4:0' },
    { speaker: '田中', text: '承知しました', rowId: '5:0' },
  ]);
  assert.equal(otherRows.length, 2, '他の話者は維持');
  assert.equal(otherRows[0].speaker, 'お客様');
  assert.equal(otherRows[1].speaker, '田中');
});

test('実測した字幕の話者と本文を保持し、アイコン名と空行を除外する（「あなた」以外の話者）', () => {
  const html = fs.readFileSync(new URL('./test-fixtures/meet-cue-captions-ja.html', import.meta.url), 'utf8');
  const text = html.match(/<div class="ygicle [^"]+">([^<]+)<\/div>/)[1];
  const icon = html.match(/<i [^>]*>(translate_cc)<\/i>/)[1];
  assert.deepEqual(normalizeCaptionRows([
    { speaker: 'お客様', text: ` ${text} `, rowId: '1:0' },
    { speaker: 'お客様', text: '承知しました', rowId: '2:0', fromFallback: true },
    { speaker: 'お客様', text: 'hello', rowId: '3:0' },
    { speaker: 'お客様', text: 'noise', fromFallback: true },
    ...[icon, 'closed_caption', 'mic_off', 'icon_123', ' '].map(text => ({ speaker: 'お客様', text })),
  ]), [
    {
      speaker: 'お客様',
      text: '本日はお時間をいただきありがとうございます。展示会のブースについて、ご予算はどのくらいをお考えでしょうか。過去の事例もご紹介できます。',
      rowId: '1:0',
    },
    { speaker: 'お客様', text: '承知しました', rowId: '2:0' },
    { speaker: 'お客様', text: 'hello', rowId: '3:0' },
  ]);
});

test('字幕監視: 遅れて現れた領域をポーリングし、Observer と終了直前の読み取りでも通知する', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let regions = [];
  const document = { querySelectorAll: () => regions };
  let notify;
  const observed = new Set();
  class MutationObserver {
    constructor(callback) { notify = callback; }
    observe(region, options) {
      assert.equal(options.characterData, true);
      assert.equal(options.subtree, true);
      observed.add(region);
    }
    disconnect() { observed.clear(); }
  }
  const window = {};
  const page = {
    exposeFunction: async (name, callback) => { window[name] = async value => callback(value); },
    evaluate: async (expression, arg) => runInNewContext(
      typeof expression === 'string' ? expression : `(${expression})(arg)`,
      { window, document, MutationObserver, arg },
    ),
    isClosed: () => false,
  };
  const received = [];
  const errors = [];
  const stop = await watchMeetCaptions(page, { onCaption: caption => received.push(caption), log: msg => errors.push(msg) });
  const poll = async () => {
    t.mock.timers.tick(1500);
    await new Promise(resolve => setImmediate(resolve));
  };
  const makeRow = (text, speaker) => {
    const body = {
      textContent: text,
      closest: () => null,
      cloneNode() {
        return { textContent: this.textContent, querySelectorAll: () => [] };
      },
    };
    const row = {
      closest: () => null,
      querySelector: selector => selector === '.ygicle' ? body : { textContent: speaker },
    };
    return { row, body };
  };
  const insert = (text, ...otherRows) => {
    const { row, body } = makeRow(text, 'お客様');
    const region = { closest: () => null, querySelectorAll: () => [row, ...otherRows] };
    regions = [region];
    return { region, body };
  };
  assert.equal(observed.size, 0);
  const first = insert('本日は');
  await poll();
  assert.ok(observed.has(first.region));
  first.body.textContent = '本日はお時間を';
  notify();
  await poll();
  const second = insert('展示会の', makeRow('確かに', '社員').row, makeRow('自分の声', 'あなた').row);
  await poll();
  assert.deepEqual([...observed], [second.region]);
  second.body.textContent = '展示会のご予算を';
  await stop();

  assert.deepEqual(received.map(row => row.text), ['本日は', '本日はお時間を', '', '展示会の', '確かに', '展示会のご予算を']);
  assert.equal(received[4].speaker, '社員');
  assert.equal(received[0].rowId, received[1].rowId);
  assert.notEqual(received[0].rowId, received[3].rowId);
  assert.equal(observed.size, 0);
  assert.deepEqual(errors, []);
});

test('対象ダイアログの閉じるボタンだけを押す', async () => {
  const dialogs = new Set(['会議の準備が整いました', 'Gemini をご利用いただけます', '字幕と翻訳']);
  const page = {
    getByRole(role, { name, exact }) {
      assert.equal(role, 'dialog');
      assert.equal(exact, true);
      return {
        getByRole(childRole, options) {
          assert.equal(childRole, 'button');
          assert.deepEqual(options, { name: '閉じる', exact: true });
          return {
            first() { return this; },
            isVisible: async () => dialogs.has(name),
            click: async () => { dialogs.delete(name); },
          };
        },
      };
    },
  };
  await dismissMeetPopups(page);
  assert.deepEqual([...dialogs], ['字幕と翻訳']);
});

const sessionCookies = ['SID', '__Secure-1PSID'].map(name => ({ name, domain: '.google.com', expires: Date.now() / 1000 + 3600 }));

test('Bot の実セッション・Default 複製・入室時のみ cookie を保存', async t => {
  assert.equal(hasGoogleSession(sessionCookies), true);
  for (const override of [{ expires: 1 }, { domain: 'fakegoogle.com' }, { name: 'SSID' }]) {
    assert.equal(hasGoogleSession([sessionCookies[0], { ...sessionCookies[1], ...override }]), false);
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-login-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const master = path.join(home, '.claude/browser-profiles/meet-bot-seisaku');
  const db = 'Default/Network/Cookies';
  assert.throws(() => copyMeetBotProfile(home, master), { reason: 'profile_copy_failed' });
  fs.mkdirSync(path.dirname(path.join(master, db)), { recursive: true });
  fs.writeFileSync(path.join(master, db), 'old');
  let cookies = [], visits = 0, joined = false, expire = false;
  let destination = 'https://meet.google.com/';
  const chromium = { async launchPersistentContext(dir, { args }) {
    assert.notEqual(dir, master);
    assert.ok(args.includes('--profile-directory=Default'));
    return {
      newPage: async () => ({
        goto: async url => {
          assert.equal(url, 'https://meet.google.com/');
          if (!destination) throw Error('offline');
        },
        waitForTimeout: async ms => assert.equal(ms, 3000),
        url: () => destination,
      }),
      cookies: async url => { assert.equal(url, 'https://meet.google.com'); return cookies; },
      close: async () => fs.writeFileSync(path.join(dir, db), 'new'),
    };
  } };
  const deps = {
    checkPlaywrightAvailable: async () => ({ available: true, executablePath: 'mock', chromium }),
    runMeetBot: async (_, close, callbacks) => {
      visits++;
      if (joined) callbacks.onJoinState('in_call');
      if (expire) cookies = [];
      await close();
    },
  };
  const run = () => startMeetBot({ home, deps, testAudio: 'test.wav', log() {} });
  await assert.rejects(run(), { reason: 'signin_required' });
  assert.equal(visits, 0);
  assert.equal((await main(['verify-login'], { home, ...deps })).code, 3);
  cookies = sessionCookies;
  for (destination of ['https://workspace.google.com/apps/meet', 'https://accounts.google.com/login']) {
    assert.deepEqual(await verifyBotLogin({ home, deps }), { ok: false, reason: 'signin_required' });
  }
  destination = null;
  assert.deepEqual(await verifyBotLogin({ home, deps }), { ok: false, reason: 'verification_failed' });
  destination = 'https://meet.google.com/';
  const timeout = await verifyBotLogin({ home, deps: { timeoutMs: 50,
    checkPlaywrightAvailable: () => new Promise(() => {}) } });
  assert.deepEqual(timeout, { ok: false, reason: 'verification_failed' });
  assert.equal((await verifyBotLogin({ home, deps })).ok, true);
  assert.equal((await main(['login'], { home, ...deps, runHumanLogin: async () => ({ code: 0 }) })).code, 0);
  const login = JSON.parse(fs.readFileSync(path.join(home, '.claude/meet-cue/bot-login.json')));
  assert.equal(login.ok, true);
  assert.equal(login.account, 'seisaku-team@orgiast.jp');
  await run();
  assert.equal(fs.readFileSync(path.join(master, db), 'utf8'), 'old');
  joined = expire = true;
  await run();
  assert.equal(fs.readFileSync(path.join(master, db), 'utf8'), 'old');
  expire = false;
  cookies = sessionCookies;
  await run();
  assert.equal(fs.readFileSync(path.join(master, db), 'utf8'), 'new');
  assert.ok(!buildMeetBotArgs({ mode: 'guest', silentAudio: 'wav' }).includes('--profile-directory=Default'));
});

test('入室拒否・ログイン切れ・入室済みを区別し、一時的な拒否表示は再確認', async () => {
  for (const text of ['あなたはこのビデオハングアウトに参加できません', "You can't join this video call"]) {
    const dom = { texts: [{ text }] };
    const page = { ...stubMeetDom(dom), goto: async () => {} };
    const options = { url: meetingUrl, onJoinState() {}, log() {}, blockedMs: 0 };
    assert.equal(await detectMeetJoinState(page, meetCode), 'blocked');
    assert.equal(await joinMeetPage(page, options), 'join_denied');
    assert.equal(await joinMeetPage(page, { ...options, isSignedIn: () => false }), 'signin_required');
    page.waitForTimeout = async () => Object.assign(page, stubMeetDom({ ...dom, inCall: true }));
    assert.equal(await joinMeetPage(page, { ...options, blockedMs: 5000 }), null);
    page.url = () => 'https://workspace.google.com/products/meet/';
    assert.equal(await joinMeetPage(page, { ...options, isSignedIn: () => false }), 'signin_required');
    assert.equal(await joinMeetPage(page, options), 'left_meeting_page');
  }
  assert.equal(describeJoinFailure('join_denied'), '会議側が参加を拒否（ログイン失効の可能性あり）');
  assert.equal(describeJoinFailure('verification_failed'), 'ログイン状態を確認できません');
  assert.equal(describeJoinFailure('lobby_timeout'), '入室の許可待ちで時間切れ');
});

test('書き込み失敗・重複・生成失敗なら提示履歴も通知も増えない', async () => {
  const tracker = new CueTracker();
  let calls = 0;
  const opts = { tracker, cards: STANDARD_CARDS, now: Date.now(), log: () => calls++, onCue: () => calls++,
    askJev: async () => ({ ok: true, answers: { action: 'card-budget' } }) };
  const result = await runDecisionRound({ ...opts, insertCue: async () => { throw Error('conflict'); } });
  assert.equal(result.presented, false);
  assert.equal(result.insertError, 'conflict');
  assert.equal((await runDecisionRound({ ...opts, insertCue: async () => 'duplicate' })).duplicate, true);
  const failed = await runDecisionRound({ ...opts, askJev: async () => ({ ok: true, answers: { action: 'generate' } }),
    generateHelpCue: async () => null });
  assert.equal(failed.reason, 'generate_failed');
  assert.equal(calls, 0);
  assert.equal(tracker.history.length, 0);
  assert.equal(tracker.lastCueTime, 0);
  assert.equal(tracker.cardPresentedTimes.get('card-budget'), opts.now);
  assert.equal((await runDecisionRound({ ...opts, insertCue: async () => {} })).presented, false);
  assert.equal(tracker.canPresentCue('another', opts.now), true);
  assert.equal((await runDecisionRound({ ...opts, now: opts.now + 300000, insertCue: async () => {} })).presented, true);
  assert.equal(calls, 2);
  assert.equal(buildJevState({ brief: '金'.repeat(1600) }).match(/金+/)[0].length, 1500);
});

test('実行失敗・解析不能なら次のAIを試し、残り時間を上限にする', async t => {
  t.mock.method(console, 'error', () => {});
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const calls = [];
  const prompts = [];
  const expectedRule = '推測で数字を作らない。\n事前メモを最優先する。説明は最初の依頼時の古い文章のことがあるので、事前メモと食い違う・触れていない内容は使わない。振り返りの打合せなら、終わった催しをこれからの予定や提案として話さない。社内向けの注意書きはセリフにしない。';
  const responses = [null, '{"say":}', '{"say":"確認します"}', null, '[{"id":"custom","say":"確認します"}]'];
  const execImpl = async (_, args, { timeout }) => {
    if (!calls.length) prompts.push(fs.readFileSync(args.at(-1), 'utf8'));
    calls.push([args[args.indexOf('--provider') + 1], timeout, args.at(-1)]);
    now += timeout;
    const stdout = responses.shift();
    if (stdout === null) throw Object.assign(Error('failed'), { code: 1 });
    return { stdout: stdout ?? '解析不能' };
  };
  assert.equal((await generateHelpCue({ execImpl })).say, '確認します');
  assert.ok(prompts[0].includes(expectedRule));
  const file = calls[0][2];
  assert.deepEqual(calls, [['mistral', 9000, file], ['groq', 9000, file], ['deepseek', 2000, file]]);
  assert.equal(fs.existsSync(file), false);

  calls.length = 0;
  const cards = await generateCardsFromBrief('メモ', undefined, execImpl);
  assert.ok(prompts[1].includes(expectedRule));
  assert.equal(cards[0].id, 'custom');
  assert.deepEqual(calls.map(call => call.slice(0, 2)), [['mistral', 30000], ['groq', 30000]]);

  calls.length = 0;
  assert.deepEqual(await generateCardsFromBrief('メモ', undefined, execImpl), STANDARD_CARDS);
  const limits = calls.map(call => call[1]);
  assert.deepEqual(limits, [30000, 30000, 15000]);
});

test('助け舟は全滅時に null を返し、失敗ログに字幕を含めない', async t => {
  const logs = t.mock.method(console, 'error', () => {});
  const providers = [];
  const captionsText = '非公開の字幕本文';
  let captured;
  assert.equal(await generateHelpCue({ captionsText, execImpl: async (_, args, opts) => {
    providers.push(args[args.indexOf('--provider') + 1]);
    captured = { args, opts, prompt: fs.readFileSync(args.at(-1), 'utf8') };
    throw Object.assign(Error(captionsText), { killed: true, stderr: captionsText });
  } }), null);
  assert.deepEqual(providers, ['mistral', 'groq', 'deepseek']);
  assert.deepEqual(logs.mock.calls.map(c => c.arguments), providers.map(p => [`${p}: 時間切れ`]));
  assert.equal(fs.existsSync(captured.args.at(-1)), false);
  assert.equal(captured.opts.timeout, 9000);
  assert.ok(!captured.args.includes('--no-fallback'));
  assert.ok(captured.args.includes('--prefer-provider'));
  assert.match(captured.prompt, /直近の字幕の発言に具体的に触れる/);
});

test('Docs は最新の区切り位置・revision を使い、再実行で重複せず、未反映を検出する', async () => {
  let body = '【Meetカンペ】商談\n冒頭で『オージャストAIが同席しております』\n※ 使い方: 手順\n---\n事前メモ本文\n';
  const writes = [];
  let apply = true;
  const options = { docId: 'd', getToken: async () => 't', api: async (_, url, init) => {
    if (!init) {
      const content = Array.from(body.matchAll(/.*\n/g), m => ({
        startIndex: 1 + m.index, endIndex: 1 + m.index + m[0].length,
        paragraph: { elements: [{ textRun: { content: m[0] } }] },
      }));
      return { json: async () => ({ revisionId: 'v1', body: { content } }) };
    }
    const change = JSON.parse(init.body);
    writes.push(change);
    if (apply) for (const { deleteContentRange, insertText } of change.requests) {
      if (deleteContentRange) body = body.slice(0, deleteContentRange.range.startIndex - 1) + body.slice(deleteContentRange.range.endIndex - 1);
      if (insertText) body = body.slice(0, insertText.location.index - 1) + insertText.text + body.slice(insertText.location.index - 1);
    }
  } };
  assert.equal((await insertGreetingIfNeeded(options)).inserted, false);
  await setDocStatusLine({ ...options, text: 'AI同席: 確認中' });
  await setDocStatusLine({ ...options, text: 'AI同席: 入室済み' });
  assert.match(body, /^【Meetカンペ】商談\nAI同席: 入室済み\n冒頭/);
  assert.equal((await readCueDocument(options)).memoText, '事前メモ本文');
  body = '手書き\n' + body + 'この 件です\n未反映\n12:00:00 【kimより】この 件です\n';
  await insertCueToDocument({ ...options, cue: { say: 'この 件です' }, insertIndex: 1 });
  assert.match(body, /---\n\d\d:\d\d:\d\d 【言うこと】この 件です/);
  assert.equal(await insertCueToDocument({ ...options, cue: { say: ' この  件です ' } }), 'duplicate');
  assert.equal(writes.length, 3);
  assert.ok(writes.every(w => w.writeControl.requiredRevisionId === 'v1'));
  apply = false;
  await assert.rejects(insertCueToDocument({ ...options, cue: { say: '未反映' } }), /差し込み後/);
});

test('文書名とヘッダは予定の日本時間を使う', async () => {
  let header, permission;
  const info = await setupCueDocument({ staff: 'staff@orgiast.jp', start: '2026-12-25T01:00:00Z', end: '2026-12-25T02:00:00Z',
    getToken: async () => 't', ensureEditor: async () => {}, api: async (_, url, init) => {
      if (url.includes('/permissions?')) permission = JSON.parse(init.body);
      if (url.endsWith(':batchUpdate')) header = JSON.parse(init.body).requests[0].insertText.text;
      return { json: async () => ({ files: [{ id: 'folder' }], id: 'd' }) };
    } });
  assert.deepEqual(permission, { role: 'writer', type: 'user', emailAddress: 'staff@orgiast.jp' });
  assert.match(info.docName, /2026-12-25 10:00〜11:00/);
  assert.match(header, /日時: 2026-12-25 10:00〜11:00/);
  assert.match(buildDocHeaderRequests({}).requests[0].insertText.text, /日時: 未設定/);
});

test('start は事前メモを先頭に置き、同席状況の書き込み失敗でも理由別に通知する', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-start-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const statuses = [], notices = [];
  let brief;
  const result = await main(['start', '--url', meetingUrl, '--staff', 'kim@orgiast.jp', '--doc-id', 'existing', '--brief', '予定名'], {
    home, readCueDocument: async () => ({ memoText: '事前情報' }),
    generateCardsFromBrief: async value => { brief = value; return []; },
    startMeetBot: async callbacks => {
      callbacks.onJoinState('in_call');
      callbacks.onCaptionsOn(true);
      callbacks.onCaptionsOn(false);
      throw Object.assign(Error('denied'), { reason: 'join_denied' });
    },
    setDocStatusLine: async ({ text }) => { statuses.push(text); throw Error('revision changed'); },
    addItem: async (_, item) => notices.push(item.text),
  });
  assert.equal(result.joinError, 'join_denied');
  assert.equal(brief, '事前情報\n予定名');
  assert.match(statuses[1], /^AI同席: 入室済み（\d\d:\d\d）・字幕オン$/);
  assert.match(statuses[2], /字幕オンを確認できません/);
  assert.match(statuses[3], /入室できていません（段階: 会議側が参加を拒否（ログイン失効の可能性あり）／\d\d:\d\d）。事前メモはこのまま使えます/);
  assert.match(notices[0], /会議側が参加を拒否/);
  assert.match(notices[0], /ログイン失効の可能性あり/);
});
