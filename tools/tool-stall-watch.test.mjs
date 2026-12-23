import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectPark, detectToolStall, detectProgress, collectToolStalls, toolStallFindings, loadToolStallConfig } from './lib/tool-stall-watch.mjs';
import { splitSentences } from './lib/human-ask.mjs';
import { resolveNeed } from './lib/need-resolver.mjs';
import { classifyMessage, regexJudge } from './lib/ask-classifier.mjs';
import { run } from './ai-ask-interceptor.mjs';
import { addItem, listItems } from './kim-inbox.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/human-ask-incidents/incidents.json', import.meta.url), 'utf8'));
const text = id => [...fixture.incidents, ...fixture.negatives].find(row => row.id === id).text;
const config = JSON.parse(fs.readFileSync(new URL('../config/ai-ask-interceptor.json', import.meta.url), 'utf8'));
const chat = config.chats[0], T0 = Date.parse('2026-11-08T10:00:00+09:00');
const at = minutes => new Date(T0 + minutes * 60_000).toISOString();
const message = (id, body, minute = 0, extra = {}) => ({ id, text: body, timestamp: at(minute), senderName: chat.aiSenderNames[0], isSender: false, ...extra });

for (const id of ['I22', 'I22b', 'I22c', 'I22d', 'I22n', 'I22n2', 'I22n3', 'I22n4', 'I22n5']) test(`detectPark ${id}`, () => {
  const sentences = splitSentences(text(id));
  assert.equal(sentences.some((s, i) => detectPark(s, sentences[i - 1])), ['I22', 'I22b', 'I22c', 'I22d'].includes(id));
});

test('PARKはLLMの非該当判定や同文の許可依頼でもhardで止める', async () => {
  const none = async () => JSON.stringify({ items: [{ kind: 'NONE', need: 'info' }] });
  const result = await classifyMessage(text('I22c'), { llm: none, llm2: none });
  assert.equal(result.flagged, true); assert.equal(result.need, 'tool'); assert.equal(result.judges.decidedBy, 'hard');
  assert.equal(result.service, 'Codex');
  const mixed = regexJudge('Codexが停止しています。金さんが設定するまで前提条件ですが、送ってよいですか');
  assert.ok(mixed.items.some(item => item.kind === 'PARK' && item.hard && item.need === 'tool'));
});

test('停止は具体的な道具へ正規化し、隣接文の人待ちと解消を判定する', async () => {
  for (const id of ['I22', 'I22b', 'I22c']) {
    const found = detectToolStall(text(id));
    assert.equal(found.length, 1); assert.equal(found[0].tool, 'codex'); assert.equal(found[0].park, true);
  }
  assert.deepEqual(detectToolStall(text('I22d')).map(x => [x.tool, x.park]), [['unknown-tool', true]]);
  for (const id of ['I22n', 'I22n2', 'I22n3']) assert.deepEqual(detectToolStall(text(id)), []);
  for (const id of ['I22n4', 'I22n5']) assert.ok(detectToolStall(text(id)).every(x => !x.park));
  assert.equal(detectToolStall('019 のPCが停止しています')[0].tool, 'pc:019');
  assert.deepEqual(detectToolStall('Gemini と DeepSeek が停止しています').map(x => x.tool), ['gemini', 'deepseek']);
  assert.equal(detectProgress('019 のPCで動作を確認', 'pc:019'), 'resolved');
  assert.equal(detectProgress('Codexの端末コードを別アカウントで発行し、承認を進めています', 'codex'), 'attempt');
  assert.equal(detectProgress(text('I22n3'), 'codex'), 'resolved');
  assert.equal(detectProgress('Gemini 復旧を確認', 'codex'), null);
  const routes = (await resolveNeed({ need: 'tool' })).routes;
  assert.deepEqual(routes.map(x => x.id), ['error-scope', 'other-account', 'existing-session', 'auth-copy', 'admin-setting', 'api-or-alt']);
  assert.ok(routes.every(x => x.status === 'manual' && x.evidence === '未試行'));
});

const futureCodexProgress = 'Codexの端末サインイン（発端のケース）：このVMのCodexは今も未ログインのまま止まっていることを実物で確認しました。ChatGPTのワークスペース設定を開いて、端末コードサインインを止めている設定を特定し、有効化まで進める作業を開始しています。結果が出たらすぐ報告します。有効化できたら、そのままCodexのサインイン完了まで進めます。';
const completedCodexProgress = 'Codexのサインインが完了しました。このVMのCodex CLIが、seisaku-team@orgiast.jp のChatGPTアカウントでサインイン済みになりました（実物で確認済みです）。11月8日から止まったままだった件が解消しました';

test('未来形・条件形は解消ではなくattempt、完了実績だけresolvedにする', () => {
  assert.equal(detectProgress(futureCodexProgress, 'codex'), 'attempt');
  assert.equal(detectProgress(completedCodexProgress, 'codex'), 'resolved');
  assert.ok(detectToolStall(futureCodexProgress).some(item => item.tool === 'codex'));
});

function setup(t, { mode = 'enforce', approved = true } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-stall-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const messages = [message('stall', text('I22b'))], sent = [], inbox = [];
  const options = { home, reports: path.join(home, 'reports'), state: path.join(home, 'state.json'), ledgerDir: path.join(home, 'accounts'),
    env: {}, hostname: 'test', mode, config: { ...config, chats: [chat], postCooldownMinutes: 120 }, accountConfig: { mailboxes: [], ledgerDirs: [] } };
  const deps = { llm: null, llm2: null, listMessages: async () => ({ items: messages }),
    readApprovals: () => approved ? [{ to: [chat.chatID], approvedAt: '2026-01-01T00:00:00Z', approver: 'kim', source: 'test', scope: config.approvalScope }] : [],
    beeperSend: async input => { sent.push(input); return { ok: true }; },
    addInbox: async (dir, item) => { assert.equal(dir, home); inbox.push(item); return addItem(dir, item, { localOnly: true, drain: false }); } };
  return { home, messages, sent, inbox, deps, options, tick: minute => run({ ...options, now: at(minute) }, deps),
    state: () => JSON.parse(fs.readFileSync(options.state, 'utf8')).chats[chat.chatID],
    rows: () => fs.readdirSync(path.join(options.reports, 'human-ask-intercepts')).filter(f => f.endsWith('.jsonl'))
      .flatMap(f => fs.readFileSync(path.join(options.reports, 'human-ask-intercepts', f), 'utf8').trim().split('\n').map(JSON.parse)) };
}

test('11/08の停止は4回まで差し戻し、1時間後にinboxへ1件積んで以後は記録だけにする', async t => {
  const s = setup(t);
  await s.tick(1); assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].interceptor.entries.length, 1);
  assert.deepEqual(s.sent[0].interceptor.entries[0].row.kinds, ['PARK', 'TOOL_STALL']);
  assert.match(s.sent[0].text, /codex の停止を、人の作業待ちにしないでください/);
  await s.tick(10); assert.equal(s.sent.length, 1);
  for (const minute of [16, 31, 46]) await s.tick(minute);
  assert.equal(s.sent.length, 4); assert.equal(s.inbox.length, 0);
  await s.tick(61); assert.equal(s.sent.length, 4); assert.equal(s.inbox.length, 1);
  assert.equal(s.inbox[0].kind, 'info'); assert.match(s.inbox[0].text, /2026-11-08 10:00:00 JST/);
  assert.equal(listItems(s.home, { status: 'open' }).length, 1);
  await s.tick(76); await s.tick(181); assert.equal(s.sent.length, 4); assert.equal(s.inbox.length, 1);
  s.messages.push(message('attempt', 'Codexの端末コードを別アカウントで発行し、承認を進めています', 182));
  await s.tick(183); await s.tick(300); assert.equal(s.sent.length, 4);
  assert.equal(s.state().toolStalls.codex.attempts.length, 1);
  assert.ok(s.state().toolStalls.codex.escalatedAt);
  s.messages.push(message('resolved', text('I22n'), 301));
  await s.tick(301); await s.tick(320);
  assert.equal(s.sent.length, 4); assert.equal(s.state().toolStalls.codex.resolvedAt, at(301));
  assert.equal(s.state().toolStalls.codex.resolvedProof.messageId, 'resolved');
  const status = fs.readFileSync(path.join(s.options.reports, 'human-ask-intercepts/status-test.md'), 'utf8');
  assert.match(status, /道具の停止：未解消 0 件（うち人待ち 0 件）／今回差し戻し 0 件/);
});

test('未来形の進展では閉じず、実際の完了後は送信もinboxも増やさない', async t => {
  const s = setup(t);
  for (let minute = 1; minute <= 175; minute++) await s.tick(minute);
  assert.equal(s.sent.length, 4); assert.equal(s.inbox.length, 1);
  s.messages.push(message('future-attempt', futureCodexProgress, 176));
  await s.tick(176);
  assert.equal(s.state().toolStalls.codex.attempts.length, 1);
  assert.equal(s.state().toolStalls.codex.resolvedAt, null);
  assert.equal(s.sent.length, 4); assert.equal(s.inbox.length, 1);
  for (let minute = 177; minute < 182; minute++) await s.tick(minute);
  s.messages.push(message('completed', completedCodexProgress, 182));
  await s.tick(182);
  assert.equal(s.state().toolStalls.codex.resolvedAt, at(182));
  for (let minute = 183; minute <= 200; minute++) await s.tick(minute);
  assert.equal(s.sent.length, 4); assert.equal(s.inbox.length, 1);
});

test('同じeventは一度だけinboxへ積み、翌日も再通知しない', async t => {
  const s = setup(t);
  for (const minute of [1, 16, 31, 46, 61, 1441, 1456]) await s.tick(minute);
  assert.equal(s.inbox.length, 1);
  s.options.mode = 'shadow'; await s.tick(2881);
  assert.equal(s.inbox.length, 1);
  s.options.mode = 'enforce'; s.deps.readApprovals = () => []; await s.tick(2882);
  assert.equal(s.inbox.length, 1);
});

for (const options of [{ mode: 'shadow' }, { approved: false }]) test(`承認なし・shadowは記録のみ ${JSON.stringify(options)}`, async t => {
  const s = setup(t, options);
  await s.tick(1); await s.tick(16);
  assert.equal(s.sent.length, 0); assert.equal(s.inbox.length, 0);
  assert.equal(s.rows().length, 2); assert.equal(s.state().toolStalls.codex.posts.length, 0);
});

test('人待ちでない停止は記録だけにしてステータスへ数える', async t => {
  const s = setup(t); s.messages[0].text = 'Codex は401で止まっています';
  await s.tick(1); await s.tick(15); await s.tick(30);
  assert.equal(s.sent.length, 0);
  const status = fs.readFileSync(path.join(s.options.reports, 'human-ask-intercepts/status-test.md'), 'utf8');
  assert.match(status, /道具の停止：未解消 1 件（うち人待ち 0 件）／今回差し戻し 0 件/);
  assert.equal(s.state().toolStalls.codex.posts.length, 0);
});

test('PC番号つきの停止はeventを開くが通知せず、汎用語だけの停止はeventを開かない', async t => {
  const s = setup(t); s.messages[0].text = '011：報告書が04:57から10時間止まっています';
  await s.tick(20);
  assert.ok(s.state().toolStalls['pc:011']); assert.equal(s.sent.length, 0);
  assert.deepEqual(detectToolStall('理由はログイン切れの競合と漏洩面の2点）'), []);
});

test('発言者・時系列・解消後の再発・50件の履歴を管理する', () => {
  const saved = {}, cfg = loadToolStallConfig();
  collectToolStalls(saved, [message('other', text('I22b'), 0, { senderName: 'other' }), message('self', text('I22b'), 0, { isSender: true })], chat, cfg);
  assert.deepEqual(saved.toolStalls, {});
  collectToolStalls(saved, [message('resolve', text('I22n'), 2), message('first', text('I22b'), 0)], chat, cfg);
  assert.equal(saved.toolStalls.codex.resolvedAt, at(2));
  collectToolStalls(saved, [message('first', text('I22b'), 0), message('late-old', text('I22b'), 1)], chat, cfg);
  assert.equal(saved.toolStalls.codex.resolvedAt, at(2));
  for (let i = 0; i < 52; i++) collectToolStalls(saved, [message(`new-${i}`, text('I22b'), 3 + i * 2), message(`close-${i}`, text('I22n'), 4 + i * 2)], chat, cfg);
  assert.equal(saved.toolStallsClosed.length, 50);
  collectToolStalls(saved, [message('final', text('I22b'), 110)], chat, cfg);
  assert.equal(saved.toolStalls.codex.firstAt, at(110)); assert.deepEqual(saved.toolStalls.codex.posts, []);
  const [{ row }] = toolStallFindings(saved, { config: cfg, now: new Date(at(111)), chatID: chat.chatID });
  assert.equal(row.posts, 0); assert.equal(row.lastProgressAt, at(110));
});
