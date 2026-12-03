import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { checkAnyoneOnDrive, checkLiveLinks, judge, HOOK_MATCHER, checkExternalLinks, assertExternalLinks, externalBodyFileMain, main, sharedUrls } from './share-before-send-gate.mjs';
import { recordEvidence, main as evidenceMain } from './share-evidence.mjs';
import { assertCuramaLinks } from './curama-share-gate-adapter.mjs';
import { runHook } from './gate-hook-runner.mjs';
import { dispatch } from './hook-dispatch.mjs';
const url = 'https://docs.google.com/document/d/file123/edit';
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'share-gate-'));
  t.after(() => { if (process.env.KEEP_TEST_ARTIFACTS !== '1') fs.rmSync(dir, { recursive: true, force: true }); });
  fs.mkdirSync(path.join(dir, '.claude'));
  const ledgerPath = path.join(dir, '.claude/share-ledger.jsonl'); fs.writeFileSync(ledgerPath, '');
  const offlinePath = path.join(dir, 'offline.mjs');
  fs.writeFileSync(offlinePath, "globalThis.fetch = async () => new Response('', { status: 403 });\n");
  return { dir, ledgerPath, offlinePath, checkExternal: async () => ({ decision: 'block', checks: [] }) };
}
const message = (body = url) => ({ tool_name: 'mcp__claude_ai_Discord__send_dm', tool_input: { recipient_id: 'other', content: body } });
test('Google Forms public response URL passes without share evidence', async t => {
  const opts = fixture(t);
  const formsUrl = 'https://docs.google.com/forms/d/e/1FAIpQLScJdyNl1ryrNXvshdF1yVaOjDueiWmObdcPVydj1m-DhPjWTw/viewform?usp=pp_url&entry.1172257432=abc';
  assert.equal((await judge(message(formsUrl), opts)).decision, 'pass');
  // 通常のフォーム編集URLは引き続きブロック対象
  assert.equal((await judge(message('https://docs.google.com/forms/d/1x29rPbBs6ha4FU2w3_JKFdL7p88tkIY31l1_DP1j3qY/edit'), opts)).decision, 'block');
});
test('no link passes; Google link without evidence blocks', async t => {
  const opts = fixture(t);
  assert.equal((await judge(message('hello'), opts)).decision, 'pass');
  assert.equal((await judge(message(), opts)).decision, 'block');
  assert.match((await judge(message(), opts)).reason, /--id file123 --to/);
  assert.match((await judge(message(), opts)).reason, /--to syain@orgiast\.jp で全社員に共有/);
});
test('recent ledger passes, old or future timestamps do not', async t => {
  const opts = fixture(t);
  for (const [age, decision] of [[0, 'pass'], [30 * 86400000, 'pass'], [31 * 86400000, 'block'], [-1000, 'block']]) {
    const now = Date.now(); fs.writeFileSync(opts.ledgerPath, JSON.stringify({ ts: new Date(now - age).toISOString(), fileId: 'file123', emails: ['a@example.com'], role: 'commenter' }));
    assert.equal((await judge(message(), { ...opts, now })).decision, decision);
  }
});
test('all linked files need evidence', async t => {
  const opts = fixture(t);
  fs.writeFileSync(opts.ledgerPath, JSON.stringify({ ts: new Date().toISOString(), fileId: 'file123', emails: ['a@example.com'] }));
  assert.equal((await judge(message(url + ' https://drive.google.com/file/d/other/view'), opts)).decision, 'block');
});
test('transcript share_file or share CLI tool calls pass, prose and dry run do not', async t => {
  const opts = fixture(t); const transcript_path = path.join(opts.dir, 'transcript');
  for (const [block, decision] of [
    [{ type: 'tool_use', name: 'mcp__claude_ai_Google_Drive__share_file', input: { file_id: 'file123', email: 'a@example.com' } }, 'pass'],
    [{ type: 'tool_use', name: 'Bash', input: { command: 'node tools/drive-share.mjs --id file123 --to a@example.com' } }, 'pass'],
    [{ type: 'tool_use', name: 'PowerShell', input: { command: 'node tools/gdoc-publish.mjs --update file123 --share a@example.com' } }, 'pass'],
    [{ type: 'text', text: 'mcp__claude_ai_Google_Drive__share_file file123' }, 'block'],
    [{ type: 'tool_use', name: 'Bash', input: { command: 'node tools/drive-share.mjs --id file123 --to a@example.com --dry' } }, 'block'],
  ]) {
    fs.writeFileSync(transcript_path, JSON.stringify({ type: 'assistant', message: { content: [block] } }));
    assert.equal((await judge({ ...message(), transcript_path }, opts)).decision, decision);
  }
});
test('Bash and PowerShell body-file paths including spaces and relative cwd block', async t => {
  const opts = fixture(t); fs.writeFileSync(path.join(opts.dir, 'body text.txt'), url);
  for (const tool_name of ['Bash', 'PowerShell']) {
    const input = { tool_name, cwd: opts.dir, tool_input: { command: 'node tools/discord-dm.mjs user --body-file "body text.txt"' } };
    assert.equal((await judge(input, opts)).decision, 'block');
    input.tool_input.command = 'node tools/discord-dm.mjs user --body-file="body text.txt"';
    assert.equal((await judge(input, opts)).decision, 'block');
  }
});
test('all requested tools match and self-only Gmail passes', async t => {
  const opts = fixture(t);
  for (const name of ['mcp__claude_ai_Discord_1__reply_message', 'mcp__claude_ai_Discord__send_message', 'mcp__claude_ai_Gmail__forward', 'mcp__claude_ai_Gmail_2__update_draft', 'Bash', 'PowerShell']) assert.match(name, new RegExp(`^(?:${HOOK_MATCHER})$`));
  const input = { tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { to: 'kim@orgiast.jp', body: url } };
  assert.equal((await judge(input, opts)).decision, 'pass');
  input.tool_input.cc = 'other@example.com'; assert.equal((await judge(input, opts)).decision, 'block');
});
test('CLI malformed input retains legacy handling; unreadable body and missing ACL deny', t => {
  const opts = fixture(t);
  const run = (input, home = opts.dir) => spawnSync(process.execPath, ['--import', pathToFileURL(opts.offlinePath).href, 'tools/share-before-send-gate.mjs'], { input, encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home } });
  for (const raw of ['{broken']) {
    const result = run(raw); assert.equal(result.status, 0); assert.equal(result.stdout, ''); assert.equal(result.stderr.trim().split('\n').length, 1);
  }
  fs.writeFileSync(opts.ledgerPath, 'bad json');
  const deny = r => JSON.parse(r.stdout).hookSpecificOutput.permissionDecision;
  assert.equal(deny(run(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'node tools/discord-dm.mjs user --body-file /does-not-exist' } }))), 'deny');
  assert.equal(deny(run(JSON.stringify(message()))), 'deny');
  assert.equal(deny(run(JSON.stringify(message()), path.join(opts.dir, 'no-ledger'))), 'deny');
});
test('CLI emits PreToolUse denial', t => {
  const opts = fixture(t);
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(opts.offlinePath).href, 'tools/share-before-send-gate.mjs'], { input: JSON.stringify(message()), encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: opts.dir } });
  assert.equal(result.status, 0); assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
});
// ── anyone-link check tests ──
test('anyone-public file passes with checkAnyone returning true', async t => {
  const opts = fixture(t);
  const r = await judge(message(), { ...opts, checkAnyone: async () => true });
  assert.equal(r.decision, 'pass');
  // 台帳に anyone-with-link が記録されている
  const ledger = fs.readFileSync(opts.ledgerPath, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert.ok(ledger.some(e => e.fileId === 'file123' && e.emails.includes('anyone-with-link') && e.via === 'anyone-link-check'));
});
test('non-public file blocks with checkAnyone returning false', async t => {
  const opts = fixture(t);
  const r = await judge(message(), { ...opts, checkAnyone: async () => false });
  assert.equal(r.decision, 'block');
  assert.match(r.reason, /--id file123 --to/);
});
test('checkAnyone failure blocks with failure reason', async t => {
  const opts = fixture(t);
  const r = await judge(message(), { ...opts, checkAnyone: async () => { throw new Error('API error'); } });
  assert.equal(r.decision, 'block');
  assert.match(r.reason, /リンク公開かの確認に失敗/);
});
test('DWD owner permissions success passes using the owner subject', async t => {
  const opts = fixture(t);
  const subjects = [];
  const fetchImpl = async url => url.includes('/permissions?')
    ? Response.json({ permissions: [{ type: 'anyone', role: 'reader' }] })
    : Response.json({ owners: [{ emailAddress: 'owner@orgiast.jp' }] });
  const checkAnyone = id => checkAnyoneOnDrive(id, {
    getToken: async ({ impersonate }) => { subjects.push(impersonate); return 'token'; }, fetchImpl,
  });
  assert.equal((await judge(message(), { ...opts, checkAnyone })).decision, 'pass');
  assert.deepEqual(subjects, ['seisaku-team@orgiast.jp', 'owner@orgiast.jp']);
});
test('DWD failure and anonymous success passes', async t => {
  const opts = fixture(t);
  const fetchImpl = async url => url.startsWith('https://www.googleapis.com/')
    ? new Response(JSON.stringify({ error: { message: 'forbidden' } }), { status: 403 })
    : new Response('', { status: url.includes('/file/d/') ? 200 : 404 });
  const checkAnyone = id => checkAnyoneOnDrive(id, { getToken: async () => 'token', fetchImpl });
  assert.equal((await judge(message(), { ...opts, checkAnyone })).decision, 'pass');
});
test('all methods failure blocks and exposes HTTP statuses', async t => {
  const opts = fixture(t);
  const fetchImpl = async url => new Response('', { status: url.includes('googleapis.com') ? 403 : 404 });
  const checkAnyone = id => checkAnyoneOnDrive(id, { getToken: async () => 'token', fetchImpl });
  const r = await judge(message(), { ...opts, checkAnyone });
  assert.equal(r.decision, 'block');
  assert.match(r.reason, /dwd-files\.get=HTTP 403/);
  assert.match(r.reason, /anonymous-file=HTTP 404/);
  assert.match(r.reason, /anonymous-folder=HTTP 404/);
});

test('owner confirms limited file returns false and blocks', async t => {
  const opts = fixture(t);
  const fetchImpl = async url => {
    assert.ok(url.startsWith('https://www.googleapis.com/'));
    return Response.json(url.includes('/permissions?')
      ? { permissions: [{ type: 'user', role: 'owner' }, { type: 'group', role: 'reader' }] }
      : { owners: [{ emailAddress: 'seisaku-team@orgiast.jp' }] });
  };
  const checkAnyone = id => checkAnyoneOnDrive(id, { getToken: async () => 'token', fetchImpl });
  assert.equal(await checkAnyone('file123'), false);
  assert.equal((await judge(message(), { ...opts, checkAnyone })).decision, 'block');
});

test('permissions 403 falls back to anonymous folder without credentials or redirects', async () => {
  const fetchImpl = async (url, options) => {
    if (url.includes('/permissions?')) return new Response('', { status: 403 });
    if (url.startsWith('https://www.googleapis.com/')) return Response.json({ owners: [{ emailAddress: 'owner@orgiast.jp' }] });
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, 'manual');
    return url.includes('/file/d/')
      ? new Response('', { status: 302, headers: { location: 'https://accounts.google.com/ServiceLogin' } })
      : new Response('', { status: 200 });
  };
  assert.equal(await checkAnyoneOnDrive('file123', { getToken: async () => 'token', fetchImpl }), true);
});

test('GWS failures retain HTTP status and login locations do not pass even with 200', async t => {
  const opts = fixture(t);
  const checkAnyone = id => checkAnyoneOnDrive(id, {
    getToken: async () => 'orgiast-server-side-gws',
    apiFetch: async () => { throw Object.assign(new Error('channel gws: HTTP 403'), { status: 403 }); },
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers, undefined);
      return new Response('', { status: 200, headers: { location: 'https://accounts.google.com/ServiceLogin' } });
    },
  });
  const result = await judge(message(), { ...opts, checkAnyone });
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /dwd-files\.get=HTTP 403/);
});

test('token endpoint HTTP status survives token error without leaking its message', async () => {
  await assert.rejects(checkAnyoneOnDrive('file123', {
    getToken: async ({ fetchImpl, signal }) => {
      await fetchImpl('https://oauth2.googleapis.com/token', { signal });
      throw new Error('sensitive token response');
    },
    fetchImpl: async url => new Response('', { status: url.includes('oauth2') ? 401 : 404 }),
  }), error => {
    assert.match(error.message, /reader-token=HTTP 401/);
    assert.doesNotMatch(error.message, /sensitive/);
    return true;
  });
});

test('one deadline covers token and subsequent requests and blocks on timeout', async t => {
  const opts = fixture(t);
  let sharedSignal;
  const checkAnyone = id => checkAnyoneOnDrive(id, {
    timeoutMs: 20,
    getToken: async ({ signal }) => { sharedSignal = signal; return 'token'; },
    fetchImpl: async (_url, { signal }) => {
      assert.equal(signal, sharedSignal);
      signal.throwIfAborted();
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    },
  });
  const result = await judge(message(), { ...opts, checkAnyone });
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /dwd-files\.get=timeout/);
  assert.match(result.reason, /anonymous-folder=timeout/);
});

const pdfUrl = 'https://drive.google.com/file/d/pdf123/view';
function externalMocks({ mime = 'application/pdf', permissions = [{ type: 'anyone', role: 'reader', allowFileDiscovery: false }], anonymous, apiStatus = 200 } = {}) {
  return {
    evidence: [],
    getToken: async () => 'private-api-token',
    apiFetch: async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer private-api-token');
      if (apiStatus !== 200) return new Response('', { status: apiStatus });
      return Response.json(url.includes('/permissions?') ? { permissions } : { mimeType: mime, owners: [{ emailAddress: 'seisaku-team@orgiast.jp' }] });
    },
    fetchImpl: async (url, options) => {
      assert.equal(options.headers, undefined);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'manual');
      return anonymous ? anonymous(url, options) : new Response('<title>File - Google Drive</title>', { headers: { 'content-type': 'text/html' } });
    },
  };
}
test('external Google native documents and PDF pass all three checks', async () => {
  for (const mime of ['application/pdf', 'application/vnd.google-apps.presentation', 'application/vnd.google-apps.spreadsheet', 'application/vnd.google-apps.document']) {
    assert.equal((await checkExternalLinks(pdfUrl, externalMocks({ mime }))).decision, 'pass');
  }
});
test('external Office, archive, shortcut and unknown MIME types block', async () => {
  for (const mime of ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/msword', 'application/zip', 'application/vnd.google-apps.shortcut', undefined]) {
    const deps = externalMocks({ mime: mime ?? 'unknown' });
    deps.fetchImpl = async () => { assert.fail('must block before anonymous fetch'); };
    assert.equal((await checkExternalLinks(pdfUrl, deps)).decision, 'block');
  }
});
test('external video and folder pass with anyone reader and anonymous HTTP 200', async () => {
  for (const [link, mime] of [
    ['https://drive.google.com/file/d/video123/view', 'video/mp4'],
    ['https://drive.google.com/drive/folders/folder123', 'application/vnd.google-apps.folder'],
  ]) {
    const result = await checkExternalLinks(link, externalMocks({ mime }));
    assert.equal(result.decision, 'pass');
    assert.equal(result.checks[0].httpStatus, 200);
  }
});
test('external folder with anyone writer blocks', async () => {
  const result = await checkExternalLinks('https://drive.google.com/drive/folders/folder123', externalMocks({
    mime: 'application/vnd.google-apps.folder',
    permissions: [{ type: 'anyone', role: 'writer', allowFileDiscovery: false }],
  }));
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /anyoneWithLink reader/);
});
test('external video without anyone permission blocks', async () => {
  const result = await checkExternalLinks('https://drive.google.com/file/d/video123/view', externalMocks({ mime: 'video/mp4', permissions: [] }));
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /anyoneWithLink reader/);
});
test('other external MIME types still block with the format reason', async () => {
  const result = await checkExternalLinks(pdfUrl, externalMocks({ mime: 'application/zip' }));
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /Google形式・PDF・動画・フォルダのいずれかが必要です（application\/zip）/);
});
test('each URL is checked even for the same file; Office rendering/exports are blocked', async () => {
  for (const suffix of ['?rtpof=true', '?rtpof=TRUE', '/export/pptx', '?exportFormat=xlsx', '?format=docx']) {
    const result = await checkExternalLinks(`${pdfUrl}\n${pdfUrl}${suffix}`, externalMocks());
    assert.equal(result.decision, 'block'); assert.equal(result.checks.length, 2);
    assert.equal(result.checks[0].ok, true); assert.equal(result.checks[1].ok, false);
  }
});
test('individual, domain, public-writer and discoverable shares cannot pass external gate', async () => {
  for (const permissions of [[], [{ type: 'user', role: 'reader' }], [{ type: 'domain', role: 'reader' }], [{ type: 'anyone', role: 'writer', allowFileDiscovery: false }], [{ type: 'anyone', role: 'reader', allowFileDiscovery: true }]]) {
    assert.match((await checkExternalLinks(pdfUrl, externalMocks({ permissions }))).reason, /anyoneWithLink reader/);
  }
});
test('permission API errors fail closed even if anonymous HTTP would succeed', async () => {
  const deps = externalMocks({ apiStatus: 403 });
  deps.fetchImpl = async () => assert.fail('no anonymous fallback for missing metadata/permissions');
  assert.match((await checkExternalLinks(pdfUrl, deps)).reason, /HTTP 403/);
});
test('anonymous non-200, login redirect and 200 login page all block', async () => {
  for (const response of [
    () => new Response('', { status: 403 }),
    () => new Response('', { status: 302, headers: { location: 'https://accounts.google.com/ServiceLogin' } }),
    () => new Response('', { status: 200, headers: { location: 'https://accounts.google.com/ServiceLogin' } }),
    () => new Response('<title>Sign in - Google Accounts</title>'),
    () => new Response('<form action="https://accounts.google.com/ServiceLogin"></form>'),
  ]) assert.equal((await checkExternalLinks(pdfUrl, externalMocks({ anonymous: response }))).decision, 'block');
});
test('normal viewer sign-in link does not make a public document a login page', async () => {
  const anonymous = () => new Response('<title>Proposal - Google Drive</title><a href="https://accounts.google.com/ServiceLogin">Sign in</a>');
  assert.equal((await checkExternalLinks(pdfUrl, externalMocks({ anonymous }))).decision, 'pass');
});
test('anonymous redirect chain stays credential-free and rejects non-Google/loops', async () => {
  const target = 'https://drive.usercontent.google.com/download?id=pdf123';
  const anonymous = url => url === pdfUrl ? new Response('', { status: 302, headers: { location: target } }) : new Response('%PDF-test', { headers: { 'content-type': 'application/pdf' } });
  const pass = await checkExternalLinks(pdfUrl, externalMocks({ anonymous }));
  assert.equal(pass.decision, 'pass'); assert.equal(pass.checks[0].finalUrl, target);
  for (const location of ['https://example.com', pdfUrl]) {
    assert.equal((await checkExternalLinks(pdfUrl, externalMocks({ anonymous: () => new Response('', { status: 302, headers: { location } }) }))).decision, 'block');
  }
});
test('owner permission pagination checks every page', async () => {
  const subjects = [];
  const deps = externalMocks();
  deps.getToken = async ({ impersonate }) => { subjects.push(impersonate); return 'token'; };
  deps.apiFetch = async url => Response.json(!url.includes('/permissions?') ? { mimeType: 'application/pdf', owners: [{ emailAddress: 'owner@orgiast.jp' }] } : url.includes('pageToken=next') ? { permissions: [{ type: 'anyone', role: 'reader', allowFileDiscovery: false }] } : { permissions: [{ type: 'user', role: 'owner' }], nextPageToken: 'next' });
  assert.equal((await checkExternalLinks(pdfUrl, deps)).decision, 'pass');
  assert.deepEqual(subjects, ['seisaku-team@orgiast.jp', 'owner@orgiast.jp']);
});
test('external timeout and secret-bearing errors block without exposing credentials', async () => {
  const deps = externalMocks();
  deps.getToken = async () => { throw Error('private-api-token'); };
  const result = await checkExternalLinks(pdfUrl, deps);
  assert.equal(result.decision, 'block'); assert.doesNotMatch(result.reason, /private-api-token/);
  const timeout = externalMocks({ anonymous: (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })) });
  assert.match((await checkExternalLinks(pdfUrl, { ...timeout, timeoutMs: 20 })).reason, /タイムアウト/);
});
test('external gate bypasses stale ledger and checks all links in Gmail bodies', async t => {
  const opts = fixture(t);
  fs.writeFileSync(opts.ledgerPath, JSON.stringify({ ts: new Date().toISOString(), fileId: 'pdf123', emails: ['anyone-with-link'] }));
  const input = { tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { to: 'client@example.com', body: `${pdfUrl}\n${url}` } };
  const seen = [];
  const result = await judge(input, { ...opts, checkExternal: text => { seen.push(text); return checkExternalLinks(text, externalMocks({ permissions: [] })); } });
  assert.equal(result.decision, 'block'); assert.equal(result.checks.length, 2); assert.equal(seen.length, 1);
});
test('external CLI exits nonzero for invalid file/links and does not send anything', async t => {
  const opts = fixture(t); const file = path.join(opts.dir, 'outbound.txt');
  fs.writeFileSync(file, pdfUrl);
  assert.equal(await externalBodyFileMain(['--external-body-file', file], externalMocks()), 0);
  assert.equal(await externalBodyFileMain(['--external-body-file', file], externalMocks({ permissions: [] })), 2);
  assert.equal(await externalBodyFileMain(['--external-body-file', path.join(opts.dir, 'missing')], externalMocks()), 2);
  await assert.rejects(assertExternalLinks(pdfUrl, externalMocks({ permissions: [] })), /SHARE-BEFORE-SEND/);
  assert.equal((await checkExternalLinks('本文だけ', { getToken: () => assert.fail('no API needed') })).decision, 'pass');
});
test('curama adapter reads the actual textarea and prevents the send continuation', async () => {
  let sent = false;
  const page = { locator(selector) { assert.equal(selector, 'textarea[placeholder="メッセージを入力"]'); return { inputValue: async () => pdfUrl }; } };
  await assert.rejects(async () => { await assertCuramaLinks(page, externalMocks({ permissions: [] })); sent = true; }, /anyoneWithLink/);
  assert.equal(sent, false);
  assert.equal((await assertCuramaLinks(page, externalMocks())).decision, 'pass');
});
test('external shell body files are checked and unreadable files fail closed', async t => {
  const opts = fixture(t); const file = path.join(opts.dir, 'external body.txt'); fs.writeFileSync(file, pdfUrl);
  for (const tool_name of ['Bash', 'PowerShell']) {
    const input = { tool_name, tool_input: { command: `node tools/gmail-draft.mjs --to client@example.com --body-file "${file}"` } };
    assert.equal((await judge(input, { ...opts, checkExternal: text => checkExternalLinks(text, externalMocks()) })).decision, 'pass');
    input.tool_input.command = 'node tools/gmail-draft.mjs --to client@example.com --body-file does-not-exist';
    assert.equal((await judge(input, opts)).decision, 'block');
  }
  fs.writeFileSync(file, 'https://drive.google.com/file/d/video123/view');
  const mp4 = await judge({ tool_name: 'PowerShell', cwd: process.cwd(), tool_input: { command: `node tools/gmail-draft.mjs --to maono@example.com --body-file "${file}"` } },
    { ...opts, checkExternal: text => checkExternalLinks(text, externalMocks({ mime: 'video/mp4' })) });
  assert.equal(mp4.decision, 'pass');
  fs.writeFileSync(file, pdfUrl);
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(opts.offlinePath).href, 'tools/share-before-send-gate.mjs', '--external-body-file', file], { encoding: 'utf8' });
  assert.equal(result.status, 2); assert.equal(JSON.parse(result.stdout).decision, 'block');
});
test('hook denial for an external non-Google file keeps its reason on stdout and exits normally', async t => {
  const opts = fixture(t); const file = path.join(opts.dir, 'external body.txt');
  fs.writeFileSync(file, 'https://drive.google.com/file/d/video123/view');
  const input = { tool_name: 'PowerShell', cwd: process.cwd(), tool_input: { command: `node tools/gmail-draft.mjs --to maono@example.com --body-file "${file}"` } };
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(opts.offlinePath).href, 'tools/share-before-send-gate.mjs'], { encoding: 'utf8', input: JSON.stringify(input) });
  assert.equal(result.status, 0, result.stderr);
  const denial = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(denial.permissionDecision, 'deny');
  assert.ok(denial.permissionDecisionReason);
  assert.match(denial.permissionDecisionReason, /https:\/\/drive\.google\.com\/file\/d\/video123\/view/);
  // Exercise the registered policy wrapper before dispatcher aggregation: with
  // exit 2 the wrapper used to replace the JSON reason with the empty stderr.
  const wrapped = await runHook(path.resolve('tools/share-before-send-gate.mjs'), JSON.stringify(input), {
    executeImpl: () => result,
    policyOptions: { home: opts.dir, manifest: { gates: { 'share-before-send-gate': { rollout: 'deny', legacy: true } } }, notify: async () => ({ delivered: 'mock' }) },
  });
  const merged = await dispatch('PreToolUse', JSON.stringify(input), {
    home: opts.dir, overloaded: false,
    manifest: { events: { PreToolUse: [{ name: 'share-before-send-gate.mjs', matcher: HOOK_MATCHER, critical: true }] } },
    execute: () => wrapped,
  });
  assert.equal(merged.status, 0);
  assert.deepEqual(merged.payload.hookSpecificOutput, denial);
});

test('external mp4 and folder body files pass for both shells', async t => {
  const opts = fixture(t); const file = path.join(opts.dir, 'external body.txt');
  for (const [link, mime] of [
    ['https://drive.google.com/file/d/video123/view', 'video/mp4'],
    ['https://drive.google.com/drive/folders/folder123', 'application/vnd.google-apps.folder'],
  ]) {
    fs.writeFileSync(file, link);
    for (const tool_name of ['Bash', 'PowerShell']) {
      const result = await judge({ tool_name, tool_input: { command: `node tools/gmail-draft.mjs --to maono@example.com --body-file "${file}"` } },
        { ...opts, checkExternal: text => checkExternalLinks(text, externalMocks({ mime })) });
      assert.equal(result.decision, 'pass');
      assert.equal(result.checks[0].ok, true);
    }
  }
});

test('live ACL requires every explicit Google recipient and ignores expired grants', async () => {
  const recipients = ['first@orgiast.jp', 'second@orgiast.jp'];
  const first = { type: 'user', emailAddress: recipients[0], role: 'reader' };
  const second = { type: 'user', emailAddress: recipients[1].toUpperCase(), role: 'commenter' };
  assert.equal((await checkLiveLinks(pdfUrl, recipients, externalMocks({ permissions: [first, second] }))).decision, 'pass');
  for (const permissions of [[first], [first, { ...second, expirationTime: '2000-01-01T00:00:00Z' }], [first, { ...second, deleted: true }]]) {
    assert.equal((await checkLiveLinks(pdfUrl, recipients, externalMocks({ permissions }))).decision, 'block');
  }
});
test('live ACL prefers files.get permissions and applies domain grants only to that domain', async () => {
  const calls = [];
  const deps = externalMocks();
  deps.apiFetch = async url => {
    calls.push(url);
    assert.equal(url.includes('/permissions?'), false);
    return Response.json({
      mimeType: 'application/pdf',
      owners: [{ emailAddress: 'seisaku-team@orgiast.jp' }],
      permissions: [{ type: 'domain', domain: 'ORGIAST.JP', role: 'reader' }],
    });
  };
  assert.equal((await checkLiveLinks(pdfUrl, ['member@orgiast.jp'], deps)).decision, 'pass');
  assert.equal((await checkLiveLinks(pdfUrl, ['outside@example.com'], deps)).decision, 'block');
  assert.equal(calls.length, 2);
});
test('live ACL falls back to permissions list only when files.get omits permissions', async () => {
  const calls = [];
  const deps = externalMocks();
  deps.apiFetch = async url => {
    calls.push(url);
    return Response.json(url.includes('/permissions?')
      ? { permissions: [userPermission('a@example.com')] }
      : { mimeType: 'application/pdf', owners: [{ emailAddress: 'seisaku-team@orgiast.jp' }] });
  };
  assert.equal((await checkLiveLinks(pdfUrl, ['a@example.com'], deps)).decision, 'pass');
  assert.equal(calls.some(url => url.includes('/permissions?')), true);
});

test('live hook uses current ACL for internal recipients, even with a stale share record', async t => {
  const opts = fixture(t);
  fs.writeFileSync(opts.ledgerPath, JSON.stringify({ ts: new Date().toISOString(), fileId: 'file123', emails: ['anyone-with-link'] }));
  const checkLive = (text, recipients) => checkLiveLinks(text, recipients, externalMocks({ permissions: [
    { type: 'user', emailAddress: 'first@orgiast.jp', role: 'reader' },
  ] }));
  const input = { tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { to: 'first@orgiast.jp', body: url } };
  assert.equal((await judge(input, { ...opts, checkLive })).decision, 'pass');
  input.tool_input.cc = 'second@orgiast.jp';
  assert.equal((await judge(input, { ...opts, checkLive })).decision, 'block');
  assert.equal((await judge(message(), { ...opts, checkLive })).decision, 'block');
});

const day = 86400000;
const knownNow = Date.parse('2026-12-03T00:00:00Z');
const evidenceRow = (recipient, age = 0, key = 'pdf123') => ({ ts: new Date(knownNow - age * day).toISOString(), key, recipient, role: 'reader', source: 'manual' });
function liveDependencies(overrides = {}) {
  return { ...externalMocks({ permissions: [] }), now: knownNow, chatRecipients: {}, ...overrides };
}
const userPermission = emailAddress => ({ type: 'user', role: 'reader', emailAddress });
test('all email audiences use the same live ACL, including external and kim-only', async () => {
  for (const to of ['member@orgiast.jp', 'client@example.com', 'kim@orgiast.jp']) {
    for (const action of ['send_message', 'create_draft', 'reply', 'forward', 'update_draft']) {
      const input = { tool_name: `mcp__claude_ai_Gmail__${action}`, tool_input: { to, body: pdfUrl } };
      const deps = liveDependencies(externalMocks({ permissions: [userPermission(to)] }));
      assert.equal((await judge(input, { ...deps, checkLive: checkLiveLinks })).decision, 'pass');
      input.tool_input.cc = 'missing@example.com';
      const result = await judge(input, { ...deps, checkLive: checkLiveLinks });
      assert.equal(result.decision, 'block');
      assert.match(result.reason, /開けない宛先: missing@example.com/);
      assert.match(result.reason, /share-evidence\.mjs grant --id pdf123 --to missing@example.com --role reader/);
      delete input.tool_input.cc;
      input.tool_input.bcc = 'hidden@example.com';
      assert.equal((await judge(input, { ...deps, checkLive: checkLiveLinks })).decision, 'block');
    }
  }
});
test('thread-inferred recipients are unknown; supplied reply/forward/update recipients are checked', async () => {
  for (const action of ['reply', 'forward', 'update_draft']) {
    const input = { tool_name: `mcp__claude_ai_Gmail__${action}`, tool_input: { thread_id: 'thread', body: pdfUrl } };
    assert.equal((await judge(input, { ...liveDependencies(), checkLive: checkLiveLinks })).decision, 'block');
  }
});
test('Iwata regression: unrelated legacy share record never proves an internal recipient', async t => {
  const opts = fixture(t);
  const id = '1F7a2QkntN4EeCppjghkZTqKw8EJd3NmDsUGiYWJlimM';
  fs.writeFileSync(opts.ledgerPath, JSON.stringify({ ts: new Date().toISOString(), fileId: id, emails: ['other@orgiast.jp'] }));
  const input = { tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { to: 'iwata@orgiast.jp', body: `https://docs.google.com/spreadsheets/d/${id}/edit` } };
  const result = await judge(input, { ...opts, ...liveDependencies(externalMocks({ mime: 'application/vnd.google-apps.spreadsheet', permissions: [userPermission('other@orgiast.jp')] })), checkLive: checkLiveLinks });
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /iwata@orgiast.jp/);
  assert.match(result.reason, /share-evidence\.mjs grant/);
});
test('API 500, timeout and missing authentication require evidence for every recipient within seven days', async () => {
  const recipients = ['a@example.com', 'b@example.com'];
  for (const failure of [
    { apiFetch: async () => new Response('', { status: 500 }) },
    { apiFetch: async url => url.includes('/permissions?') ? new Response('', { status: 403 }) : Response.json({ mimeType: 'application/pdf' }) },
    { getToken: async () => null },
    { getToken: async () => new Promise(() => {}), timeoutMs: 10 },
    { apiFetch: async () => new Promise(() => {}), timeoutMs: 10 },
  ]) {
    const deps = liveDependencies(failure);
    const blocked = await checkLiveLinks(pdfUrl, recipients, deps);
    assert.equal(blocked.decision, 'block'); assert.match(blocked.reason, /確認できない＝止める/);
    for (const age of [0, 7]) assert.equal((await checkLiveLinks(pdfUrl, recipients, { ...deps, evidence: recipients.map(x => evidenceRow(x, age)) })).decision, 'pass');
    assert.equal((await checkLiveLinks(pdfUrl, recipients, { ...deps, evidence: recipients.map(x => evidenceRow(x, 8)) })).decision, 'block');
    assert.equal((await checkLiveLinks(pdfUrl, recipients, { ...deps, evidence: [evidenceRow(recipients[0])] })).decision, 'block');
  }
});
test('exhausted deadline cannot turn invalid Office URLs into an evidence pass', async () => {
  const deps = liveDependencies({ getToken: async () => new Promise(() => {}), timeoutMs: 10, evidence: [evidenceRow('a@example.com')] });
  const result = await checkLiveLinks(`${pdfUrl}\n${pdfUrl}?format=xlsx`, ['a@example.com'], deps);
  assert.equal(result.decision, 'block');
  assert.equal(result.checks[0].ok, true);
  assert.equal(result.checks[1].ok, false);
});
test('live ACL rejection wins over fresh email, chat and anyone evidence', async () => {
  for (const recipient of ['a@example.com', 'chat:beeper:test', 'anyone']) {
    const deps = liveDependencies({ chat: 'beeper:test', evidence: [evidenceRow(recipient)] });
    assert.equal((await checkLiveLinks(pdfUrl, ['a@example.com'], deps)).decision, 'block');
  }
  for (const invalid of [{ deleted: true }, { view: 'published' }, { expirationTime: '2020-01-01' }, { expirationTime: 'bad' }]) {
    const deps = liveDependencies(externalMocks({ permissions: [{ ...userPermission('a@example.com'), ...invalid }] }));
    assert.equal((await checkLiveLinks(pdfUrl, ['a@example.com'], deps)).decision, 'block');
  }
  const empty = liveDependencies({ evidence: [evidenceRow('a@example.com')], apiFetch: async url => Response.json(url.includes('/permissions?') ? {} : { mimeType: 'application/pdf' }) });
  assert.equal((await checkLiveLinks(pdfUrl, ['a@example.com'], empty)).decision, 'block');
});
test('Beeper resolves a saved mapping and permits chat evidence only when live ACL is unavailable', async t => {
  const opts = fixture(t), home = opts.dir;
  const input = { tool_name: 'mcp__beeper__send_message', tool_input: { chatID: 'CaseID', text: pdfUrl } };
  const deps = { ...externalMocks({ permissions: [userPermission('a@example.com')] }), home };
  const unknown = await judge(input, { ...deps, checkLive: checkLiveLinks });
  assert.equal(unknown.decision, 'block');
  assert.match(unknown.reason, /相手のメールアドレスの指定が必要/);
  assert.match(unknown.reason, /link-chat --chat "beeper:CaseID"/);
  await evidenceMain(['link-chat', '--chat', 'beeper:CaseID', '--to', 'a@example.com'], { home });
  assert.equal((await judge(input, { ...deps, checkLive: checkLiveLinks })).decision, 'pass');
  recordEvidence({ id: pdfUrl, to: 'chat:beeper:CaseID' }, { home });
  delete deps.evidence;
  deps.getToken = async () => null;
  assert.equal((await judge(input, { ...deps, checkLive: checkLiveLinks })).decision, 'pass');
  input.tool_input.chatID = 'OtherID';
  assert.equal((await judge(input, { ...deps, checkLive: checkLiveLinks })).decision, 'block');
});
test('public reader passes with unknown Beeper recipients; Forms stay excluded from individual ACL proof', async () => {
  const input = { tool_name: 'mcp__beeper__send_message', tool_input: { chatID: 'unknown', text: pdfUrl } };
  assert.equal((await judge(input, { ...liveDependencies(externalMocks()), checkLive: checkLiveLinks })).decision, 'pass');
  // Live checks retain the pre-existing block for unverified response/short Forms URLs.
  assert.equal((await checkLiveLinks('https://docs.google.com/forms/d/e/public/viewform https://forms.gle/test', [], { getToken: () => assert.fail('no file ID to query') })).decision, 'block');
  const deps = liveDependencies(externalMocks({ mime: 'application/vnd.google-apps.form', permissions: [userPermission('a@example.com')] }));
  assert.equal((await checkLiveLinks(url, ['a@example.com'], deps)).decision, 'block');
});
test('Dropbox, OneDrive, SharePoint and Box require scoped evidence, never an API request', async () => {
  const links = [
    'https://www.dropbox.com/s/abc/file.pdf', 'https://www.dropbox.com/scl/fi/abc/file.pdf?rlkey=test',
    'https://www.dropbox.com/sh/abc', 'https://dl.dropboxusercontent.com/s/abc/file.pdf', 'https://db.tt/abc',
    'https://1drv.ms/x/s/abc', 'https://onedrive.live.com/?id=abc', 'https://example.sharepoint.com/:x:/s/abc',
    'https://app.box.com/s/abc', 'https://example.box.com/s/abc',
  ];
  const noNetwork = { getToken: () => assert.fail('no auth'), fetchImpl: () => assert.fail('no fetch'), apiFetch: () => assert.fail('no API') };
  for (const link of links) {
    assert.equal(sharedUrls(link).length, 1);
    assert.equal((await checkLiveLinks(link, ['a@example.com', 'b@example.com'], { ...noNetwork, evidence: [] })).decision, 'block');
    for (const age of [0, 30]) {
      const evidence = ['a@example.com', 'b@example.com'].map(x => evidenceRow(x, age, link));
      assert.equal((await checkLiveLinks(link, ['a@example.com', 'b@example.com'], { ...noNetwork, evidence, now: knownNow })).decision, 'pass');
    }
    assert.equal((await checkLiveLinks(link, ['a@example.com'], { ...noNetwork, evidence: [evidenceRow('a@example.com', 31, link)], now: knownNow })).decision, 'block');
    for (const recipient of ['chat:beeper:test', 'anyone']) assert.equal((await checkLiveLinks(link, [], { ...noNetwork, evidence: [evidenceRow(recipient, 0, link)], now: knownNow, chat: 'beeper:test', chatRecipients: {} })).decision, 'pass');
  }
  assert.equal(sharedUrls('https://dropbox.com.attacker.test/s/abc https://box.com.attacker.test/s/abc').length, 0);
});
test('shell body files and actual destination arguments reach live recipient checks', async t => {
  const opts = fixture(t); fs.writeFileSync(path.join(opts.dir, 'body text.txt'), pdfUrl);
  const deps = liveDependencies({ chatRecipients: { 'beeper:chat': ['a@example.com'], 'line:group': ['a@example.com'], 'discord:person': ['a@example.com'] } });
  for (const command of [
    'node tools/beeper-send.mjs --chat chat --body-file "body text.txt"',
    'node tools/line-group-send.mjs --group group --text-file "body text.txt"',
    'node tools/discord-dm.mjs person --body-file "body text.txt"',
    'powershell -File tools/discord-post.ps1 -Chat person -BodyFile "body text.txt"',
    'node tools/gmail-draft.mjs --to a@example.com --cc b@example.com --bcc c@example.com --body-file "body text.txt"',
    `node -e "import('./tools/beeper-api.mjs').then(m => m.sendMessage('chat', '${pdfUrl}'))"`,
  ]) {
    const seen = [];
    const result = await judge({ tool_name: 'PowerShell', cwd: opts.dir, tool_input: { command } }, { ...deps, checkLive: (text, recipients, context) => { seen.push({ text, recipients, context }); return checkLiveLinks(text, recipients, context); } });
    assert.equal(result.decision, 'block'); assert.equal(seen.length, 1);
    assert.ok(seen[0].text.includes(pdfUrl));
    assert.ok(seen[0].recipients.includes('a@example.com'));
    if (command.includes('gmail-draft')) assert.deepEqual(seen[0].recipients, ['a@example.com', 'b@example.com', 'c@example.com']);
  }
  for (const command of [`node tools/beeper-send.mjs --body-file "body text.txt"`, `node tools/line-group-send.mjs --text-file "body text.txt"`, `node tools/discord-webhook-post.mjs --body-file "body text.txt"`, `node -e "import('./tools/beeper-api.mjs').then(m => m.sendMessage(chatID, '${pdfUrl}'))"`]) {
    const result = await judge({ tool_name: 'Bash', cwd: opts.dir, tool_input: { command } }, { ...deps, checkLive: () => assert.fail('unknown shell target must block') });
    assert.equal(result.decision, 'block'); assert.match(result.reason, /チャットIDを取得できません/);
  }
});
test('Discord and Slack MCP resolve channel/user identifiers', async () => {
  for (const [tool_name, tool_input, chat] of [
    ['mcp__claude_ai_Discord__send_message', { channel_id: 'channel' }, 'discord:channel'],
    ['mcp__claude_ai_Discord__send_dm', { user_id: 'user' }, 'discord:user'],
    ['mcp__claude_ai_Slack_1__reply', { channel: 'channel' }, 'slack:channel'],
  ]) {
    const deps = liveDependencies({ ...externalMocks({ permissions: [userPermission('a@example.com')] }), chatRecipients: { [chat]: ['a@example.com'] } });
    assert.equal((await judge({ tool_name, tool_input: { ...tool_input, text: pdfUrl } }, { ...deps, checkLive: checkLiveLinks })).decision, 'pass');
  }
});
test('main denies unexpected exceptions, but keeps malformed JSON legacy handling', async () => {
  const logs = [], errors = [];
  const dependencies = { log: x => logs.push(JSON.parse(x)), errorLog: x => errors.push(x) };
  await main({ ...dependencies, read: async () => JSON.stringify(message()), judgeImpl: async () => { throw Error('untrusted details'); } });
  assert.equal(logs[0].hookSpecificOutput.permissionDecision, 'deny');
  assert.doesNotMatch(JSON.stringify(logs), /untrusted details/);
  logs.length = 0;
  await main({ ...dependencies, read: async () => '{broken' });
  assert.equal(logs.length, 0); assert.equal(errors.length, 1);
  await main({ ...dependencies, read: async () => { throw Error('input failure'); } });
  assert.equal(logs[0].hookSpecificOutput.permissionDecision, 'deny');
});
test('manifest matcher equals exported matcher and includes Beeper and Slack', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('./hook-dispatch-manifest.json', import.meta.url)));
  const matches = Object.values(manifest.events).flat().filter(row => row.command?.includes('share-before-send-gate.mjs'));
  assert.equal(matches.length, 1); assert.equal(matches[0].matcher, HOOK_MATCHER);
  for (const name of ['mcp__beeper__send_message', 'mcp__claude_ai_Slack__send_message', 'mcp__claude_ai_Slack_2__post_message', 'mcp__claude_ai_Slack__reply']) assert.match(name, new RegExp(`^(?:${HOOK_MATCHER})$`));
});

test('Beeper sendMessage enforces the exact chat mapping before the mocked send', async t => {
  const { sendMessage } = await import('./beeper-api.mjs');
  const { writePreSendPass } = await import('./lib/pre-send-marker.mjs');
  const home = fixture(t).dir;
  const chatID = 'mock-chat';
  await evidenceMain(['link-chat', '--chat', `beeper:${chatID}`, '--to', 'a@example.com'], { home });
  let sent = 0;
  const options = {
    env: { ORGIAST_HOME: home }, token: 'mock',
    fetchImpl: async () => { sent++; return Response.json({ id: 'mock-message' }); },
    shareDependencies: externalMocks({ permissions: [userPermission('a@example.com')] }),
  };
  writePreSendPass({ chatID, text: pdfUrl, home });
  assert.equal((await sendMessage(chatID, pdfUrl, {}, options)).id, 'mock-message');
  assert.equal(sent, 1);
  writePreSendPass({ chatID, text: pdfUrl, home });
  options.shareDependencies = externalMocks({ permissions: [] });
  await assert.rejects(sendMessage(chatID, pdfUrl, {}, options), /開けない宛先: a@example.com/);
  assert.equal(sent, 1);
});
