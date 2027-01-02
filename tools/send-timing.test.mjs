import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateSendTimingText, findApprovedUnsent, parseSendTimeSource } from './lib/send-timing.mjs';
import { specOf, evaluateSpec, validateSpec } from './lib/conditional-next.mjs';
import { regexJudge } from './lib/ask-classifier.mjs';
import { evaluateGates } from './stop-gate-runner.mjs';
import { loadConditionalData, processConditionalRow } from './followup-ledger.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = path.join(root, 'tools/fixtures/send-timing');
const ledger = JSON.parse(fs.readFileSync(path.join(fixture, 'ledger.json')));
const id = 'ki-20261229062613-31b0';
const inbox = { [id]: JSON.parse(fs.readFileSync(path.join(fixture, 'inbox', `${id}.json`))) };
const spec = specOf(ledger.items[0]);
const cases = JSON.parse(fs.readFileSync(path.join(fixture, 'cases.json'))).cases;
const good = [
  '2027/01/02 11:15 JST に送信済み。1/4 09:00 の予約送信は取り消した',
  '### なぜ予約送信にしたか（原因）\n- 12/30 の段取りで 1/4 09:00 に送ると決めてしまった',
  '休み明けの最初の営業日（1/4）に送る場合、発行日は 1/4 以降へずれる',
  '[送信時刻: 金さん指定「1/4の朝に送って」] 1/4 09:00 に予約送信した',
  '[送信時刻: 先方指定「1月5日以降にご連絡ください」] 1/5 09:00 に送る',
  '```\n1/4 09:00 の予約送信に入れた\n```',
  '> 1/4 09:00 の予約送信に入れた',
  '1/4 に送信しない。',
];
test('事故の台帳と承認を再生し、両方の問題と16.5時間を検出', () => {
  const findings = findApprovedUnsent({ items: ledger.items, inbox, now: '2027-01-01T06:15:00Z', maxLatencyHours: 2 });
  assert.deepEqual(findings.map(x => x.kind), ['APPROVED_UNSENT', 'DEFERRED_WITHOUT_SOURCE']);
  assert.ok(Math.abs(findings[0].hours - 16.49) < 0.02);
  assert.equal(findApprovedUnsent({ items: [{ ...ledger.items[0], status: '完了' }], inbox, now: '2027-01-01T06:15:00Z' }).length, 0);
});
test('manual_evidence の既存行は承認を検知し、新規登録は自動検知と指定元を必須にする', () => {
  assert.equal(evaluateSpec(spec, { kimInbox: inbox }).met, true);
  assert.match(validateSpec(spec).errors.join(' '), /kim_inbox_answered/);
  const auto = { ...spec, detect: [{ kind: 'kim_inbox_answered', pattern: id }] };
  assert.match(validateSpec(auto).errors.join(' '), /指定元/);
  assert.equal(validateSpec({ ...auto, thenAction: '[送信時刻: 金さん指定「1/4の朝に送って」] 2027-01-04 09:00 に返信' }).ok, true);
  assert.equal(evaluateSpec(auto, { kimInbox: inbox }).hits[0].at, inbox[id].answeredAt);
});
test('既存行の承認を模擬データから読み、起動指示で古い時刻を無効と明記', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-mock-'));
  const oldAdapter = process.env.FOLLOWUP_ADAPTER, oldFile = process.env.FOLLOWUP_MOCK_FILE;
  t.after(() => { if (oldAdapter === undefined) delete process.env.FOLLOWUP_ADAPTER; else process.env.FOLLOWUP_ADAPTER = oldAdapter; if (oldFile === undefined) delete process.env.FOLLOWUP_MOCK_FILE; else process.env.FOLLOWUP_MOCK_FILE = oldFile; fs.rmSync(dir, { recursive: true, force: true }); });
  const file = path.join(dir, 'mock.json'); fs.writeFileSync(file, JSON.stringify({ kimInbox: inbox }));
  process.env.FOLLOWUP_ADAPTER = 'mock'; process.env.FOLLOWUP_MOCK_FILE = file;
  const row = structuredClone(ledger.items[0]), copy = specOf(row);
  const ctx = { store: { items: [row], history: [] }, alerts: [], escalations: [], dryRun: true, now: new Date('2027-01-01T06:15:00Z') };
  assert.equal((await loadConditionalData(row, copy, ctx)).kimInbox[id].status, 'answered');
  await processConditionalRow(row, copy, ctx);
  assert.equal(copy.state, '起動済み'); assert.match(ctx.escalations[0].body, /出典のない送信時刻は無効/);
});
test('実文は違反、説明・取消・指定・仮定・コードは通す', () => {
  for (const c of cases) { assert.ok(evaluateSendTimingText(c.text).violations.length, c.id); assert.ok(regexJudge(c.text).items.some(i => i.kind === 'APPROVED_SEND_DEFERRED' && i.hard && i.need === 'action'), c.id); }
  for (const text of good) { assert.equal(evaluateSendTimingText(text).violations.length, 0, text); assert.ok(!regexJudge(text).items.some(i => i.kind === 'APPROVED_SEND_DEFERRED'), text); }
  assert.deepEqual(parseSendTimeSource('[送信時刻: 先方指定「1月5日以降にご連絡ください」]'), [{ source: 'counterparty', quote: '1月5日以降にご連絡ください' }]);
  assert.equal(parseSendTimeSource('[送信時刻: 金さん指定「朝」]').length, 0);
  assert.equal(evaluateSendTimingText('[送信時刻: 金さん指定「1/4の朝に送って」]\n1/4 に送る').violations.length, 0);
});
test('015実記録は先送り表現に絞り、過去の送信やメールの事実を通す', () => {
  const text = fs.readFileSync(path.join(fixture, 'summary-015-head1500.md'), 'utf8');
  const violations = evaluateSendTimingText(text).violations;
  assert.ok(violations.length > 0 && violations.length <= 7, `violations: ${violations.length}`);
  for (const fragment of ['この1通だけ', '送信日時 | **2027/01/02', '12/28 17:32 のスレッド', '12/26 以降のバトンズ宛て送信は0件', '週次レポートのメール', '1/3 なし KS=0', '振込の確認メール', 'CLEAN の部屋は当社の']) {
    assert.ok(!violations.some(v => v.sentence.includes(fragment)), fragment);
  }
  for (const fact of ['社外送信：この1通だけ（金さん 12/31 22:32 承認済みの文面）。', '送信日時 | **2027/01/02 11:15 JST**', '（12/28 17:32 のスレッドへの返信）', '12/26 以降のバトンズ宛て送信は0件', '週次レポートのメール（seisaku-team@・12/28）', '1/3 なし KS=0 メール=0／異常なし', '振込の確認メールが 1/1 21:05 時点で0通', 'CLEAN の部屋は当社の 11/24 18:28 の送信が最後']) {
    assert.equal(evaluateSendTimingText(fact).violations.length, 0, fact);
  }
});
test('Stop gate と off 切り替え', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-gate-')); const old = process.env.APPROVED_SEND_TIMING_GATE;
  t.after(() => { if (old === undefined) delete process.env.APPROVED_SEND_TIMING_GATE; else process.env.APPROVED_SEND_TIMING_GATE = old; fs.rmSync(dir, { recursive: true, force: true }); });
  delete process.env.APPROVED_SEND_TIMING_GATE;
  const text = cases[0].text; const ctx = { assistantText: text, finalText: text, humanText: '', turnText: '', transcriptRaw: '', input: {}, sessionId: 'test' };
  const result = await evaluateGates(ctx, { home: dir });
  assert.ok(result.results.some(r => r.name === 'approved-send-timing-gate' && r.code === 'APPROVED-SEND-TIMING'));
  process.env.APPROVED_SEND_TIMING_GATE = 'off'; assert.equal((await result.retry('approved-send-timing-gate')).decision, 'pass');
});
test('CLI の再生と0件の書き出し', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-watch-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = path.join(root, 'tools/approved-send-watch.mjs'); const env = { ...process.env, ORGIAST_HOME: dir };
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { env, encoding: 'utf8' });
  const result = run('scan', '--json', '--ledger', path.join(fixture, 'ledger.json'), '--inbox-dir', path.join(fixture, 'inbox'), '--now', '2027-01-01T06:15:00Z');
  assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).length, 1);
  const empty = path.join(dir, 'empty.json'); fs.writeFileSync(empty, JSON.stringify({ items: [] }));
  const zero = run('scan', '--write', '--ledger', empty, '--inbox-dir', dir, '--now', '2027-01-01T06:15:00Z');
  assert.equal(zero.status, 0, zero.stderr); assert.match(fs.readFileSync(path.join(dir, 'gb-reports/approved-send-watch/ALERT.md'), 'utf8'), /0件/);
  const tagged = structuredClone(ledger), taggedSpec = specOf(tagged.items[0]);
  taggedSpec.thenAction = '[送信時刻: 金さん指定「1/4の朝に送って」] 1/4 09:00 に返信';
  tagged.items[0].note = `[COND]${JSON.stringify(taggedSpec)}[/COND]`;
  const taggedFile = path.join(dir, 'tagged.json'); fs.writeFileSync(taggedFile, JSON.stringify(tagged));
  const specified = run('scan', '--write', '--json', '--ledger', taggedFile, '--inbox-dir', path.join(fixture, 'inbox'), '--now', '2027-01-01T06:15:00Z');
  assert.equal(specified.status, 0, specified.stderr); assert.equal(JSON.parse(specified.stdout)[0].timeSources[0].source, 'kim');
  assert.match(fs.readFileSync(path.join(dir, 'gb-reports/approved-send-watch/ALERT.md'), 'utf8'), /時刻指定あり/);
});
