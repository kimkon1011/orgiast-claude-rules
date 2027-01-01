import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { judge, APPROVAL_MISSING_REASON, BODY_NOT_SHOWN_REASON, CONTEXT_REASON } from './mail-send-approval-gate.mjs';
import { SECRETARY_BOOKING_URL_REASON } from './lib/secretary-booking-url.mjs';
import { bodyHash } from './lib/send-approval.mjs';
import { writeContextMarker } from './lib/send-context.mjs';
import { approved as ledgerFixture, clock as ledgerClock, scenario } from './test-fixtures/send-ledger/helpers.mjs';
import { sendTargets as ledgerTargets } from './mail-send-approval-gate.mjs';

test('send-ledger execute passes headless only for approved verified unused entry', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-ledger-gate-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude', 'send-ledger'); fs.mkdirSync(dir, { recursive: true });
  const { state, entry } = await ledgerFixture();
  const input = { tool_name: 'Bash', tool_input: { command: `node tools/send-ledger.mjs execute ${entry.id}` } };
  const env = { ORGIAST_HOME: home, CLAUDE_HEADLESS: '1' };
  const save = () => fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state));
  save();
  assert.equal(judge(input, { home, env, requireContext: true }).decision, 'pass'); assert.match(judge(input, { home, env }).reason, new RegExp(entry.id));
  for (const status of ['blocked', 'sent_verified', 'executing', 'sent_unverified', 'needs_full_text']) {
    entry.status = status; save(); assert.equal(judge(input, { home, env }).decision, 'block', status);
  }
  entry.status = 'approved'; entry.approval.verifiedAt = null; save(); assert.equal(judge(input, { home, env }).decision, 'block');
  entry.approval.verifiedAt = ledgerClock('08:00'); entry.sendAttemptAt = ledgerClock('08:00'); save(); assert.equal(judge(input, { home, env }).decision, 'block');
  delete state.items[entry.id]; save(); assert.equal(judge(input, { home, env }).decision, 'block');
  fs.writeFileSync(path.join(dir, 'state.json'), '{'); assert.equal(judge(input, { home, env }).decision, 'block');
  assert.equal(ledgerTargets({ tool_name: 'Bash', tool_input: { command: 'rg "send-ledger.mjs execute sl-test" tools' } }).length, 0);
  assert.equal(ledgerTargets({ tool_name: 'Bash', tool_input: { command: `node tools/send-ledger.mjs execute ${entry.id} --dry-run` } }).length, 0);
});

test('send-ledger body approval binds all recipients and preserves legacy behavior when corrupt', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-ledger-body-gate-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'isolated-ledger'); fs.mkdirSync(dir);
  const { state, entry } = await ledgerFixture(); fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state));
  const env = { ORGIAST_HOME: home, SEND_LEDGER_HOME: dir, CLAUDE_HEADLESS: '1' };
  const target = { to: entry.to, body: entry.bodyText, subject: entry.subject };
  assert.equal(judge({}, { home, env, targets: [target] }).decision, 'pass');
  for (const change of [{ to: [...entry.to, 'extra@example.test'] }, { body: entry.bodyText + '。' }, { cc: 'extra@example.test' }, { subject: 'other' }])
    assert.equal(judge({}, { home, env, targets: [{ ...target, ...change }] }).decision, 'block');
  fs.writeFileSync(path.join(dir, 'state.json'), '{');
  const legacy = path.join(home, '.claude', 'send-approvals'); fs.mkdirSync(legacy, { recursive: true });
  fs.writeFileSync(path.join(legacy, `${bodyHash(target.body)}.json`), JSON.stringify({ bodyHash: bodyHash(target.body), approvedAt: ledgerClock('08:00'), kimQuote: '送って' }));
  assert.equal(judge({}, { home, env, targets: [target] }).decision, 'pass');
});

test('live Gmail hook reserves a ledger match after checks and rejects the second send', async t => {
  const { judgeLive } = await import('./mail-send-approval-gate.mjs');
  const { reserveApprovals, writeAtomic } = await import('./send-ledger.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-ledger-live-gate-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'ledger'), { state, entry } = await ledgerFixture();
  const save = async current => writeAtomic(path.join(dir, 'state.json'), JSON.stringify(current)); await save(state);
  let checks = 0, reservations = 0;
  const options = { home, env: { ORGIAST_HOME: home, SEND_LEDGER_HOME: dir, CLAUDE_HEADLESS: '1' },
    loadDraft: async () => ({ to: entry.to, cc: entry.cc, from: entry.from, subject: entry.subject, body: entry.bodyText }),
    consistencyCheck: async () => { checks++; }, reserveLedger: async ids => { reservations++; await reserveApprovals(ids, { dir, deps: { save }, now: ledgerClock('08:00') }); } };
  const input = { tool_name: 'Bash', tool_input: { command: `node tools/gmail-draft.mjs --send fixture --user ${entry.from}` } };
  assert.equal((await judgeLive(input, options)).decision, 'pass'); assert.equal(checks, 1); assert.equal(reservations, 1);
  assert.equal((await judgeLive(input, options)).decision, 'block'); assert.equal(reservations, 1);
});

// Tests run inside a headless environment; clear so normal judge calls treat as attended.
const _origHeadless = process.env.CLAUDE_HEADLESS;
const _origJob = process.env.ORGIAST_HEADLESS_JOB;
delete process.env.CLAUDE_HEADLESS;
delete process.env.ORGIAST_HEADLESS_JOB;
test.after(() => {
  if (_origHeadless === undefined) delete process.env.CLAUDE_HEADLESS;
  else process.env.CLAUDE_HEADLESS = _origHeadless;
  if (_origJob === undefined) delete process.env.ORGIAST_HEADLESS_JOB;
  else process.env.ORGIAST_HEADLESS_JOB = _origJob;
});

function createFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-gate-test-'));
  const transcriptPath = path.join(tmpDir, 'transcript.jsonl');

  return {
    tmpDir,
    transcriptPath,
    writeTranscript(entries) {
      const content = entries.map(e => JSON.stringify(e)).join('\n');
      fs.writeFileSync(transcriptPath, content, 'utf8');
    },
    cleanup() {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  };
}

test('mail-send-approval-gate: non-matching tools pass', () => {
  const res = judge({ tool_name: 'Write', tool_input: { file_path: 'test.txt' } });
  assert.equal(res.decision, 'pass');
});

test('mail-send-approval-gate: create_draft passes', () => {
  const res = judge({ tool_name: 'mcp__claude_ai_Gmail__create_draft', tool_input: { body: 'Draft body' } });
  assert.equal(res.decision, 'pass');
});

test('mail-send-approval-gate: internal notification shell tools pass', () => {
  const res = judge({ tool_name: 'Bash', tool_input: { command: 'node tools/fleet-mail.mjs --send' } });
  assert.equal(res.decision, 'pass');
});

test('mail-send-approval-gate: blocks send when body not displayed in assistant message', () => {
  const fix = createFixture();
  try {
    fix.writeTranscript([
      { type: 'user', message: { role: 'user', content: '送信して' } }
    ]);

    const res = judge({
      tool_name: 'mcp__claude_ai_Gmail__send_message',
      tool_input: { body: 'こんにちは。見積書を送付いたします。' },
      transcript_path: fix.transcriptPath
    });

    assert.equal(res.decision, 'block');
    assert.equal(res.reason, BODY_NOT_SHOWN_REASON);
  } finally {
    fix.cleanup();
  }
});

test('mail-send-approval-gate: blocks send when displayed but user approval missing', () => {
  const fix = createFixture();
  try {
    fix.writeTranscript([
      { type: 'assistant', message: { role: 'assistant', content: '以下の本文で送ります:\nこんにちは。見積書を送付いたします。' } },
      { type: 'user', message: { role: 'user', content: 'ちょっと待って' } }
    ]);

    const res = judge({
      tool_name: 'mcp__claude_ai_Gmail__send_message',
      tool_input: { body: 'こんにちは。見積書を送付いたします。' },
      transcript_path: fix.transcriptPath
    });

    assert.equal(res.decision, 'block');
  } finally {
    fix.cleanup();
  }
});

test('mail-send-approval-gate: passes send when body displayed and user approves', () => {
  const fix = createFixture();
  try {
    fix.writeTranscript([
      { type: 'assistant', message: { role: 'assistant', content: '以下の本文で送信します:\nこんにちは。見積書を送付いたします。' } },
      { type: 'user', message: { role: 'user', content: '送ってよいです。' } }
    ]);

    const res = judge({
      tool_name: 'mcp__claude_ai_Gmail__send_message',
      tool_input: { body: 'こんにちは。見積書を送付いたします。' },
      transcript_path: fix.transcriptPath
    });

    assert.equal(res.decision, 'pass');
  } finally {
    fix.cleanup();
  }
});

test('mail-send-approval-gate: HUMAN-ONLY tag is ignored for body display check', () => {
  const shown = 'こんにちは。見積書を送付いたします。';
  const withTag = `${shown}\n[HUMAN-ONLY: 電話は人のみ]\n`;
  assert.equal(judge({
    tool_name: 'mcp__claude_ai_Gmail__send_message',
    tool_input: { body: withTag },
    transcript: [
      { type: 'assistant', content: `以下の本文で送信します:\n${shown}` },
      { type: 'user', content: '送って' },
    ],
  }).decision, 'pass');
  assert.deepEqual(judge({
    tool_name: 'mcp__claude_ai_Gmail__send_message',
    tool_input: { body: withTag },
    transcript: [
      { type: 'assistant', content: '以下の本文で送信します:\nこんにちは。' },
      { type: 'user', content: '送って' },
    ],
  }), { decision: 'block', reason: BODY_NOT_SHOWN_REASON });
});

import { judgeLive as realJudgeLive } from './mail-send-approval-gate.mjs';
const judgeLive=(input,deps={})=>realJudgeLive(input,{consistencyCheck:async()=>({ok:true}),...deps});
const evidence = body => [{type:'assistant',content:body},{type:'user',content:'送ってよいです。'}];

test('メール承認は送信対象ごとのToと本文冒頭の宛名だけを照合する', () => {
  const body = '木下 大輔様\n\nお世話になっております。\n佐藤様に確認しました。';
  const run = content => judge({ tool_name: 'mcp__claude_ai_Gmail__send_message',
    tool_input: { to: 'kinoshita@example.test', body },
    transcript: [{ type: 'assistant', content: body }, { type: 'user', content }] }, { env: {} }).decision;
  assert.equal(run('木下さんに送って'), 'pass');
  assert.equal(run('kinoshita@example.testへ送って'), 'pass');
  assert.equal(run('佐藤さんに送って'), 'block');
  assert.equal(run('別の人に送って'), 'block');
});

test('unapproved send is denied without collecting remote consistency history', async () => {
  let checks = 0;
  const result = await realJudgeLive({
    tool_name: 'mcp__claude_ai_Gmail__send_message',
    tool_input: { to: 'fixture@example.test', body: 'unapproved' }, transcript: [],
  }, { requireContext: false, consistencyCheck: async () => { checks++; } });
  assert.equal(result.decision, 'block');
  assert.equal(result.reason, APPROVAL_MISSING_REASON);
  assert.equal(checks, 0);
});
test('unknown body, no transcript and draft ID without readback all block', () => {
  for (const input of [
    {tool_name:'mcp__claude_ai_Gmail__reply',tool_input:{}},
    {tool_name:'mcp__claude_ai_Gmail__forward',tool_input:{body:'x'}},
    {tool_name:'Bash',tool_input:{command:'node tools/gmail-draft.mjs --send draft123'}}
  ]) assert.equal(judge(input).decision,'block');
});
test('middle-only changes and revoked approval block', () => {
  const body = 'a'.repeat(200) + 'original' + 'z'.repeat(100);
  assert.equal(judge({tool_name:'mcp__claude_ai_Gmail__send_message',tool_input:{body:body.replace('original','edited')},transcript:evidence(body)}).decision,'block');
  assert.equal(judge({tool_name:'mcp__claude_ai_Gmail__send_message',tool_input:{body},transcript:[...evidence(body),{type:'user',content:'送ってはいけない'}]}).decision,'block');
});
test('real draft readback is used, not a shell-supplied substitute body', async () => {
  const input = {tool_name:'Bash',tool_input:{command:'node tools/gmail-draft.mjs --send draft123 --body "approved"'},transcript:evidence('approved')};
  let target;
  assert.equal((await judgeLive(input,{loadDraft:async t => { target=t; return 'approved'; }, requireContext:false})).decision,'pass');
  assert.equal(target.draftId,'draft123');
  assert.equal(target.user,'seisaku-team@orgiast.jp');
  assert.equal((await judgeLive(input,{loadDraft:async () => 'changed'})).decision,'block');
  assert.equal((await judgeLive(input,{loadDraft:async () => { throw Error('403'); }})).decision,'block');
});
test('--ack-consistency は otherPcState取得不能だけを記録付きで許容する', async () => {
  const input={tool_name:'Bash',tool_input:{command:'node tools/gmail-draft.mjs --send draft123 --ack-consistency "全PC収集不能を確認"'},transcript:evidence('approved')};
  const writes=[];
  const result=await realJudgeLive(input,{requireContext:false,loadDraft:async()=>({body:'approved',to:'customer@example.com',subject:'件名',threadId:'thread1'}),consistencyDeps:{collect:async input=>({...input,unverified:['otherPcState']}),readRecentSent:async()=>[]},appendLedger:(file,line)=>writes.push({file,line})});
  assert.equal(result.decision,'pass');
  assert.equal(writes.length,1);
  assert.equal(JSON.parse(writes[0].line).reason,'全PC収集不能を確認');
});
test('--ack-consistency があっても重複・日付系は止める', async () => {
  const input={tool_name:'Bash',tool_input:{command:'node tools/gmail-draft.mjs --send draft123 --ack-consistency acknowledged'},transcript:evidence('approved')};
  for(const code of ['DUP_SENT_BY_USER','DUP_OTHER_DRAFT','DATE_WEEKDAY_MISMATCH','DATE_PAST']) {
    const result=await realJudgeLive(input,{requireContext:false,loadDraft:async()=>({body:'approved',to:'customer@example.com',subject:'件名'}),consistencyCheck:async()=>{throw Object.assign(Error(code),{findings:[{code}]});}});
    assert.equal(result.decision,'block',code);
  }
});
test('notifications do not exempt another send in the same shell', async () => {
  const result = await judgeLive({tool_name:'Bash',tool_input:{command:'node tools/kim-inbox.mjs --add; node tools/gmail-draft.mjs --send draft1'},transcript:[]},{loadDraft:async () => 'body'});
  assert.equal(result.decision,'block');
});
test('draft creation and forward-draft creation stay allowed', () => {
  for (const command of ['node tools/gmail-draft.mjs --to a@b.com --body x','node tools/gmail-draft.mjs --forward msg --to a@b.com']) assert.equal(judge({tool_name:'Bash',tool_input:{command}}).decision,'pass');
});

test('seisaku-mail send と send workflow は同じ承認ゲートの対象', () => {
  const body = '社外向け本文';
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'seisaku-gate-'));
  fs.writeFileSync(path.join(cwd, 'body.txt'), body);
  try {
    for (const command of [
      'node tools/seisaku-mail.mjs send --to customer@example.com --subject test --body-file body.txt --yes',
      `gh workflow run seisaku-mail.yml -f mode=send -f body_b64=${Buffer.from(body).toString('base64')}`,
      `gh workflow run seisaku-mail.yml --field=mode=send --raw-field=body_b64=${Buffer.from(body).toString('base64')}`,
    ]) {
      assert.equal(judge({ tool_name: 'Bash', cwd, tool_input: { command } }).decision, 'block');
      assert.equal(judge({ tool_name: 'Bash', cwd, tool_input: { command }, transcript: evidence(body) }).decision, 'pass');
    }
    assert.equal(judge({ tool_name: 'Bash', cwd, tool_input: { command: 'node tools/seisaku-mail.mjs draft --to customer@example.com --subject test --body-file body.txt' } }).decision, 'pass');
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
});

test('send CLI names used only as data do not trigger the approval gate', () => {
  const heredocReadOnly = `cat <<'EOF' > /tmp/readline.mjs
import { loadSecrets } from '/repo/tools/line-group-send.mjs';
// Supabase channel_messages GET only
EOF
node /tmp/readline.mjs`;
  const grepReadOnly = 'ls ~/.claude/*.env; grep -n "line-send.env|SUPABASE_URL" /c/Users/user/.claude/nightly-repo/tools/line-group-send.mjs';
  for (const command of [heredocReadOnly, grepReadOnly]) {
    assert.equal(judge({ tool_name: 'Bash', tool_input: { command } }).decision, 'pass');
  }
});

test('秘書の空き日程URLは承認済みでも社外送信を止める', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'secretary-url-'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'secretary-url-body-'));
  t.after(() => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(cwd, { recursive: true, force: true }); });
  const body = '11月20日 10:00\nhttps://claude-pc.tailc5d751.ts.net/secretary/book\n';
  fs.writeFileSync(path.join(cwd, 'body.txt'), body, 'utf8');
  const hash = bodyHash(body);
  fs.mkdirSync(path.join(home, '.claude', 'send-approvals'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'send-approvals', `${hash}.json`), JSON.stringify({ approvedAt: '2026-11-17T03:00:00Z', kimQuote: 'この本文で送って', bodyHash: hash }));
  const line = judge({ tool_name: 'Bash', cwd, tool_input: { command: 'node tools/line-group-send.mjs --group test --text-file body.txt' } }, { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home }, home });
  assert.deepEqual(line, { decision: 'block', reason: SECRETARY_BOOKING_URL_REASON });
  const gmail = judge({
    tool_name: 'mcp__claude_ai_Gmail__send_message',
    tool_input: { body },
    transcript: [{ type: 'assistant', content: body }, { type: 'user', content: '送って' }],
  });
  assert.equal(gmail.decision, 'block');
  assert.equal(gmail.reason, SECRETARY_BOOKING_URL_REASON);
});

test('executed LINE send still requires approval', () => {
  const input = { tool_name: 'Bash', tool_input: { command: 'node tools/line-group-send.mjs --group X --text-file f' } };
  assert.equal(judge(input).decision, 'block');
});

test('headless LINE send blocks, matching marker passes, and dry-run passes', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-marker-'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'line-body-'));
  t.after(() => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(cwd, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(cwd, 'body.txt'), '社外向け本文\n', 'utf8');
  const input = { tool_name: 'Bash', cwd, tool_input: { command: 'node tools/line-group-send.mjs --group test --text-file body.txt' } };
  const env = { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home };
  assert.equal(judge(input, { env, home }).decision, 'block');
  const reason = judge(input, { env, home }).reason;
  assert.match(reason, /from-order --file <この指示の prompt.txt>/);
  assert.match(reason, /send-ledger\.mjs block <id> --reason/);
  assert.match(reason, /金さんに操作.*求める選択肢は書かない（事故48）/);
  const hash = bodyHash('社外向け本文\n');
  fs.mkdirSync(path.join(home, '.claude', 'send-approvals'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'send-approvals', `${hash}.json`), JSON.stringify({ approvedAt: '2026-11-09T12:00:00Z', kimQuote: 'この本文で送って', bodyHash: hash }));
  assert.equal(judge(input, { env, home }).decision, 'pass');
  fs.writeFileSync(path.join(cwd, 'body.txt'), '改変本文', 'utf8');
  assert.equal(judge(input, { env, home }).decision, 'block');
  assert.equal(judge({ ...input, tool_input: { command: `${input.tool_input.command} --dry-run` } }, { env, home }).decision, 'pass');
});

test('recorded approval passes Fuwa and Dot Beeper handoffs without per-send approval', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kim-ai-handoff-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  const approvalFile = path.join(home, '.claude', 'kim-ai-handoff-approvals.json');
  const fuwa = '!YwWznACGzuXQ7e5dcBjZ:beeper.local';
  const dot = '!LJGzVBvBS4q30enMdUNd:beeper.local';
  const record = overrides => ({
    approvalId: 'handoff-test', approvedAt: '2026-12-03T09:39:00+09:00', approver: 'kim',
    to: [fuwa, dot], source: '記録: EVIDENCE.md', expiresAt: null, revokedAt: null, ...overrides,
  });
  const input = chat => ({ tool_name: 'Bash', tool_input: { command: `node tools/beeper-send.mjs --chat "${chat}" --body "引き継ぎ本文"` } });
  const write = value => fs.writeFileSync(approvalFile, JSON.stringify([value]), 'utf8');

  write(record({}));
  assert.equal(judge(input(fuwa), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home }, home }).decision, 'pass');
  assert.equal(judge(input(fuwa), { env: { ORGIAST_HOME: home }, home }).decision, 'pass');
  assert.equal(judge(input(dot), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home }, home }).decision, 'pass');

  write(record({ revokedAt: '2026-12-03T10:00:00+09:00' }));
  assert.equal(judge(input(fuwa), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home }, home }).decision, 'block');
  write(record({ expiresAt: '2000-01-01T00:00:00Z' }));
  assert.equal(judge(input(fuwa), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home }, home }).decision, 'block');

  const external = '!external:beeper.local';
  write(record({ to: [external] }));
  assert.equal(judge(input(external), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home }, home }).decision, 'block');
  assert.equal(judge(input(external), { env: { ORGIAST_HOME: home }, home }).decision, 'block');

  write(record({ to: [fuwa, external] }));
  assert.equal(judge(input(fuwa), {
    targets: [
      { channel: 'beeper', to: fuwa, body: '引き継ぎ本文' },
      { channel: 'beeper', to: external, body: '社外向け本文' },
    ],
    env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home }, home,
  }).decision, 'block');

  fs.rmSync(approvalFile);
  assert.equal(judge(input(fuwa), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: home }, home }).decision, 'block');
  assert.equal(judge(input(fuwa), { env: { ORGIAST_HOME: home }, home }).decision, 'block');
});

test('other outbound send CLIs are covered in headless sessions', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'other-send-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cwd, 'body.txt'), '本文', 'utf8');
  const options = { env: { ORGIAST_HEADLESS_JOB: 'auto-progress:scheduled-start' }, home: cwd };
  for (const command of [
    'node tools/line-channel.mjs --to C1 --body-file body.txt --send',
    'node tools/beeper-send.mjs --chat c1 --body-file body.txt --queue-id q --receipt r',
  ]) assert.equal(judge({ tool_name: 'Bash', cwd, tool_input: { command } }, options).decision, 'block');
  // discord-dm is internal and exempt from the approval gate even in headless mode
  assert.equal(judge({ tool_name: 'Bash', cwd, tool_input: { command: 'node tools/discord-dm.mjs vendor --body-file body.txt' } }, options).decision, 'pass');
});

function internalBeeperFixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'internal-beeper-gate-'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'internal-beeper-body-'));
  const chat = '!internal-test:beeper.local';
  const body = '社内向け一次返事';
  fs.mkdirSync(path.join(home, 'config'), { recursive: true });
  fs.writeFileSync(path.join(home, 'config', 'internal-senders.json'), JSON.stringify({ beeperInternalChats: [{ chatId: chat, name: '社内テスト' }] }));
  fs.writeFileSync(path.join(cwd, 'body.txt'), body, 'utf8');
  t.after(() => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(cwd, { recursive: true, force: true }); });
  const input = command => ({ tool_name: 'Bash', cwd, tool_input: { command } });
  const command = target => `node tools/beeper-send.mjs --chat "${target}" --body-file body.txt --queue-id q --receipt r --internal-opt-in`;
  return { home, cwd, chat, body, input, command };
}

test('社内Beeper opt-inは有効な履歴整合性マーカーがあればpassする', t => {
  const f = internalBeeperFixture(t);
  writeContextMarker({ channel: 'beeper', target: f.chat, text: f.body, latest: null, reason: 'fixture', home: f.home });
  assert.deepEqual(judge(f.input(f.command(f.chat)), { home: f.home, requireContext: true }), { decision: 'pass', internalOptIn: true });
});

test('社内Beeper opt-inはheadlessでも有効な履歴整合性マーカーがあればpassする', t => {
  const f = internalBeeperFixture(t);
  writeContextMarker({ channel: 'beeper', target: f.chat, text: f.body, latest: null, reason: 'fixture', home: f.home });
  assert.deepEqual(judge(f.input(f.command(f.chat)), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: f.home }, home: f.home, requireContext: true }), { decision: 'pass', internalOptIn: true });
});

test('社内Beeper opt-inでもjudgeLiveの送信整合性チェックは必ず走る', async t => {
  const f = internalBeeperFixture(t);
  writeContextMarker({ channel: 'beeper', target: f.chat, text: f.body, latest: null, reason: 'fixture', home: f.home });
  let checks = 0;
  const result = await realJudgeLive(f.input(f.command(f.chat)), {
    env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: f.home }, home: f.home,
    consistencyCheck: async () => { checks++; return { ok: true }; },
  });
  assert.deepEqual(result, { decision: 'pass', internalOptIn: true });
  assert.equal(checks, 1);
});

test('社内Beeper opt-inでも履歴整合性マーカーが無ければblockする', t => {
  const f = internalBeeperFixture(t);
  assert.deepEqual(judge(f.input(f.command(f.chat)), { home: f.home, requireContext: true }), { decision: 'block', reason: CONTEXT_REASON });
});

test('未登録Beeper chatのopt-inは従来どおりblockする', t => {
  const f = internalBeeperFixture(t);
  assert.equal(judge(f.input(f.command('!external:beeper.local')), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: f.home }, home: f.home }).decision, 'block');
});

test('社内Beeper chatでもopt-in無しは従来どおりblockする', t => {
  const f = internalBeeperFixture(t);
  const command = `node tools/beeper-send.mjs --chat "${f.chat}" --body-file body.txt --queue-id q --receipt r`;
  assert.equal(judge(f.input(command), { env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: f.home }, home: f.home }).decision, 'block');
});

test('社内opt-inと社外targetの混在は従来どおりblockする', t => {
  const f = internalBeeperFixture(t);
  assert.equal(judge(f.input(f.command(f.chat)), {
    targets: [
      { channel: 'beeper', to: f.chat, body: f.body, internalOptIn: true },
      { channel: 'beeper', to: '!external:beeper.local', body: '社外本文' },
    ],
    env: { CLAUDE_HEADLESS: '1', ORGIAST_HOME: f.home }, home: f.home,
  }).decision, 'block');
});

import { draftBody } from './mail-send-approval-gate.mjs';
test('live MIME body retains quotes and forwarding content, excludes attachments',()=>{
  const data=s=>Buffer.from(s).toString('base64url');
  const body='ご確認ください\n\n> 引用された契約内容\n---------- Forwarded message ---------\n全文';
  assert.equal(draftBody({mimeType:'multipart/mixed',parts:[{mimeType:'text/plain',body:{data:data(body)}},{mimeType:'text/plain',filename:'secret.txt',body:{data:data('attachment')}}]}),body);
});

const multilineBody = '宛名\n\n本文の中間行\n末尾';
function judgeShown(shown, approval = '送って', body = multilineBody) {
  return judge({
    tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { body },
    transcript: [{ type: 'assistant', content: shown }, { type: 'user', content: approval }]
  });
}
for (const prefix of ['> ', '>> ', '> > ']) {
  test(`body displayed with ${prefix} blockquote passes`, () => {
    assert.equal(judgeShown(multilineBody.split('\n').map(line => prefix + line).join('\n')).decision, 'pass');
  });
}
test('body displayed inside code fences passes', () => {
  assert.equal(judgeShown('```text\n' + multilineBody + '\n```').decision, 'pass');
});
test('normalization applies to draft and assistant, including line endings and blank lines', () => {
  const draft = '```text\r\n> > 宛名  \r\n> > \r\n> > \r\n> > 本文の中間行\t\r\n> > 末尾\r\n```';
  assert.equal(judgeShown(multilineBody, 'おくって', draft).decision, 'pass');
  assert.equal(judgeShown(draft).decision, 'pass');
});
test('changed middle line and partial body return body-not-shown reason', () => {
  for (const shown of [multilineBody.replace('本文の中間行', '変更した中間行'), '宛名\n\n末尾']) {
    assert.deepEqual(judgeShown(shown), { decision: 'block', reason: BODY_NOT_SHOWN_REASON });
  }
});
test('ambiguous latest turn returns approval-missing reason', () => {
  assert.deepEqual(judgeShown(multilineBody, '了解'), { decision: 'block', reason: APPROVAL_MISSING_REASON });
});
test('quoted draft and reaffirmation question pass together', () => {
  assert.equal(judgeShown(multilineBody.split('\n').map(line => '> ' + line).join('\n'), '送ってといったのに、送られない理由はなに？').decision, 'pass');
});
test('body displayed before an intervening human turn does not authorize sending', () => {
  const transcript = [...evidence(multilineBody), { type: 'user', content: '送って' }];
  assert.deepEqual(judge({ tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { body: multilineBody }, transcript }), { decision: 'block', reason: BODY_NOT_SHOWN_REASON });
});

test('discord-dm passes without approval in attended and unattended sessions', () => {
  // discord-dm is never added to sendTargets, so gate always passes
  for (const command of [
    'node tools/discord-dm.mjs 田中太郎 --body "こんにちは"',
    'node tools/discord-dm.mjs vendor --body-file msg.txt',
    'node tools/discord-dm.mjs vendor --body-file msg.txt --dry-run',
  ]) assert.equal(judge({ tool_name: 'Bash', tool_input: { command } }).decision, 'pass');
});

test('台帳の承認があっても伏せ字は拒否し、確定した送料の注記は通す', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'placeholder-ledger-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { SEND_LEDGER_HOME: home, CLAUDE_HEADLESS: '1' };
  for (const [body, expected] of [['URLは [REDACTED]', 'block'], ['送料は500円（別途請求）です。', 'pass']]) {
    const { state, entry } = await ledgerFixture(scenario({ body }));
    fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify(state));
    for (const target of [{ ledgerEntryId: entry.id }, { to: entry.to, subject: entry.subject, body }]) {
      const result = judge({}, { targets: [target], env, home });
      assert.equal(result.decision, expected);
      if (expected === 'block') assert.match(result.reason, /伏せ字/);
    }
  }
});
