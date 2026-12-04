import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { main, judge, HOOK_MATCHER, checkExternalLinks, assertExternalLinks, externalBodyFileMain } from './share-before-send-gate.mjs';
import { extractShareLinks, getOwnOAuthToken, judgeShareSend } from './lib/share-perm-live.mjs';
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
  return { dir, ledgerPath, offlinePath, home: dir, ...liveMocks([]), checkExternal: async () => ({ decision: 'block', checks: [] }) };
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
  assert.match((await judge(message(), opts)).reason, /--to <相手のメール>/);
});
test('ledger never proves recipient access', async t => {
  const opts = fixture(t);
  for (const [age, decision] of [[0, 'block'], [30 * 86400000, 'block'], [31 * 86400000, 'block'], [-1000, 'block']]) {
    const now = Date.now(); fs.writeFileSync(opts.ledgerPath, JSON.stringify({ ts: new Date(now - age).toISOString(), fileId: 'file123', emails: ['a@example.com'], role: 'commenter' }));
    assert.equal((await judge(gmail('employee@orgiast.jp'), { ...opts, now })).decision, decision);
  }
});
test('all linked files need evidence', async t => {
  const opts = fixture(t);
  fs.writeFileSync(opts.ledgerPath, JSON.stringify({ ts: new Date().toISOString(), fileId: 'file123', emails: ['a@example.com'] }));
  assert.equal((await judge(message(url + ' https://drive.google.com/file/d/other/view'), opts)).decision, 'block');
});
test('transcript share_file or share CLI calls never prove live access', async t => {
  const opts = fixture(t); const transcript_path = path.join(opts.dir, 'transcript');
  for (const [block, decision] of [
    [{ type: 'tool_use', name: 'mcp__claude_ai_Google_Drive__share_file', input: { file_id: 'file123', email: 'a@example.com' } }, 'block'],
    [{ type: 'tool_use', name: 'Bash', input: { command: 'node tools/drive-share.mjs --id file123 --to a@example.com' } }, 'block'],
    [{ type: 'tool_use', name: 'PowerShell', input: { command: 'node tools/gdoc-publish.mjs --update file123 --share a@example.com' } }, 'block'],
    [{ type: 'text', text: 'mcp__claude_ai_Google_Drive__share_file file123' }, 'block'],
    [{ type: 'tool_use', name: 'Bash', input: { command: 'node tools/drive-share.mjs --id file123 --to a@example.com --dry' } }, 'block'],
  ]) {
    fs.writeFileSync(transcript_path, JSON.stringify({ type: 'assistant', message: { content: [block] } }));
    assert.equal((await judge({ ...gmail('employee@orgiast.jp'), transcript_path }, opts)).decision, decision);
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
test('all requested tools match and self-only Gmail needs live access', async t => {
  const opts = fixture(t);
  for (const name of ['mcp__claude_ai_Discord_1__reply_message', 'mcp__claude_ai_Discord__send_message', 'mcp__claude_ai_Gmail__forward', 'mcp__claude_ai_Gmail_2__update_draft', 'Bash', 'PowerShell']) assert.match(name, new RegExp(`^(?:${HOOK_MATCHER})$`));
  const input = { tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { to: 'kim@orgiast.jp', body: url } };
  assert.equal((await judge(input, opts)).decision, 'block');
  const own = { ...opts, ...liveMocks([{ type: 'user', role: 'owner', emailAddress: 'kim@orgiast.jp' }]) };
  assert.equal((await judge(input, own)).decision, 'pass');
  input.tool_input.cc = 'other@example.com'; assert.equal((await judge(input, opts)).decision, 'block');
});
test('CLI malformed input fails open; unreadable send body and missing ledger deny', t => {
  const opts = fixture(t);
  const run = (input, home = opts.dir) => spawnSync(process.execPath, ['--import', pathToFileURL(opts.offlinePath).href, 'tools/share-before-send-gate.mjs'], { input, encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, USERPROFILE: home } });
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
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(opts.offlinePath).href, 'tools/share-before-send-gate.mjs'], { input: JSON.stringify(message()), encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: opts.dir, USERPROFILE: opts.dir } });
  assert.equal(result.status, 0); assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
});
// Live permission tests replace the obsolete ledger and delegated/anonymous
// authorization expectations above. All API and token calls are mocks.
const gmail = (to, body = url, extra = {}) => ({ tool_name: 'mcp__claude_ai_Gmail__send_message', tool_input: { to, body, ...extra } });
function liveMocks(permissions = [], meta = { mimeType: 'application/vnd.google-apps.document' }) {
  return {
    getToken: async () => 'mock-token',
    fetchImpl: async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer mock-token');
      assert.ok(url.startsWith('https://www.googleapis.com/drive/v3/files/'));
      assert.equal(options.redirect, 'error');
      return Response.json(url.includes('/permissions?') ? { permissions } : meta);
    },
  };
}
const live = (permissions, recipients = ['employee@orgiast.jp'], meta) =>
  judgeShareSend({ text: url, recipients, channel: 'Gmail', deps: liveMocks(permissions, meta) });
test('live personal user permission matches ignoring case; no permission blocks with individual guidance', async () => {
  assert.equal((await live([{ type: 'user', role: 'reader', emailAddress: 'EMPLOYEE@ORGIAST.JP' }])).decision, 'pass');
  const result = await live([{ type: 'user', role: 'owner', emailAddress: 'other@orgiast.jp' }]);
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /drive-share\.mjs --id file123 --to employee@orgiast\.jp/);
  assert.doesNotMatch(result.reason, /anyone|syain@/);
});
test('anyone reader passes known recipient, but unknown Discord/Beeper blocks before token request', async () => {
  const perms = [{ type: 'anyone', role: 'reader' }];
  assert.equal((await live(perms)).decision, 'pass');
  for (const tool_name of ['mcp__claude_ai_Discord__send_dm', 'mcp__beeper__send_message']) {
    const r = await judge({ ...message(), tool_name }, { ...liveMocks(perms), getToken: () => assert.fail('unknown recipient') });
    assert.equal(r.decision, 'block');
    assert.match(r.reason, /宛先個人のメールが特定できない/);
  }
});
test('API 403, 500, malformed JSON, token error and timeout fail closed', async () => {
  const base = liveMocks();
  for (const deps of [
    { ...base, fetchImpl: async () => new Response('', { status: 403 }) },
    { ...base, fetchImpl: async () => new Response('', { status: 500 }) },
    { ...base, fetchImpl: async () => new Response('bad json') },
    { ...base, getToken: async () => { throw Error('secret-token'); } },
    { ...base, timeoutMs: 15, fetchImpl: async () => new Promise(() => {}) },
  ]) {
    const r = await judge(gmail('employee@orgiast.jp'), deps);
    assert.equal(r.decision, 'block');
    assert.doesNotMatch(r.reason, /secret-token/);
  }
});
test('external personal permission passes without public fallback; absent permission blocks', async () => {
  const input = gmail('client@example.com');
  assert.equal((await judge(input, { ...liveMocks([{ type: 'user', role: 'commenter', emailAddress: 'client@example.com' }]), checkExternal: () => assert.fail('personal share sufficient') })).decision, 'pass');
  assert.equal((await judge(input, { ...liveMocks(), checkExternal: async () => ({ decision: 'block' }) })).decision, 'block');
});
test('domain permission matches; group membership is unknown except exact group address', async () => {
  assert.equal((await live([{ type: 'domain', role: 'reader', domain: 'ORGIAST.JP' }])).decision, 'pass');
  const group = [{ type: 'group', role: 'reader', emailAddress: 'staff@orgiast.jp' }];
  assert.equal((await live(group)).decision, 'block');
  assert.equal((await live(group, ['staff@orgiast.jp'])).decision, 'pass');
});
test('shared drive and unknown external permissions never use public fallback', async () => {
  for (const deps of [
    liveMocks([{ type: 'anyone', role: 'reader' }], { mimeType: 'application/pdf', driveId: 'shared' }),
    { ...liveMocks(), fetchImpl: async () => new Response('', { status: 403 }) },
  ]) assert.equal((await judge(gmail('client@example.com'), { ...deps, checkExternal: () => assert.fail('unknown must not fall back') })).decision, 'block');
});
test('storage links block without token access; ordinary URL passes', async () => {
  for (const link of ['https://www.dropbox.com/s/test/doc', 'https://www.dropbox.com/scl/fi/test/doc', 'https://dl.dropboxusercontent.com/s/test', 'https://1drv.ms/u/s!test', 'https://onedrive.live.com/?id=test', 'https://org.sharepoint.com/:x:/s/test', 'https://app.box.com/s/test', 'https://mega.nz/file/test']) {
    assert.notEqual(extractShareLinks(link).length, 0);
    assert.equal((await judge(gmail('employee@orgiast.jp', link), { getToken: () => assert.fail('unsupported') })).decision, 'block');
  }
  assert.equal((await judge(gmail('employee@orgiast.jp', 'https://example.com'), { getToken: () => assert.fail('no link') })).decision, 'pass');
});
test('permission pages, multiple recipients and multiple files must all be checked', async () => {
  const users = ['employee@orgiast.jp', 'second@orgiast.jp'];
  const seen = [];
  const deps = { getToken: async () => 'mock', fetchImpl: async url => {
    seen.push(url);
    if (!url.includes('/permissions?')) return Response.json({ mimeType: 'application/pdf' });
    if (!url.includes('pageToken=next')) return Response.json({ permissions: [{ type: 'user', role: 'reader', emailAddress: users[0] }], nextPageToken: 'next' });
    return Response.json({ permissions: url.includes('/other/') ? [] : [{ type: 'user', role: 'reader', emailAddress: users[1] }] });
  }};
  const result = await judgeShareSend({ text: url + ' https://drive.google.com/file/d/other/view', recipients: users, deps });
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /--id other --to second@orgiast\.jp/);
  assert.equal(seen.length, 6);
});
test('revoked or expired permissions do not pass', async () => {
  assert.equal((await live([{ type: 'user', role: 'reader', emailAddress: 'employee@orgiast.jp', deleted: true }, { type: 'anyone', role: 'reader', expirationTime: '2000-01-01T00:00:00Z' }])).decision, 'block');
});
test('own OAuth refresh uses default clasp credentials only, leaves file unchanged', async t => {
  const opts = fixture(t);
  const file = path.join(opts.dir, '.clasprc.json');
  const contents = JSON.stringify({ tokens: { default: { client_id: 'mock-id', client_secret: 'mock-secret', refresh_token: 'mock-refresh' }, alternate: { refresh_token: 'unused' } } });
  fs.writeFileSync(file, contents);
  const token = await getOwnOAuthToken({ home: opts.dir, fetchImpl: async (url, options) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    assert.equal(options.method, 'POST');
    assert.equal(options.body.get('refresh_token'), 'mock-refresh');
    assert.equal(options.body.get('grant_type'), 'refresh_token');
    return Response.json({ access_token: 'mock-access' });
  }});
  assert.equal(token, 'mock-access');
  assert.equal(fs.readFileSync(file, 'utf8'), contents);
  await assert.rejects(getOwnOAuthToken({ home: opts.dir, fetchImpl: async () => new Response('secret-response', { status: 401 }) }), /本人OAuthの取得に失敗/);
});
test('lib has no alternate credential path', () => {
  const src = fs.readFileSync(new URL('./lib/share-perm-live.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /impersonate|getDriveToken|gws-proxy|private_key/);
});
test('expanded shell and connector routes deny unknown recipients, support explicit email', async t => {
  const opts = fixture(t);
  const pattern = new RegExp('^(?:' + HOOK_MATCHER + ')$');
  for (const tool_name of ['mcp__beeper__send_message', 'mcp__claude_ai_Slack_2__send_message', 'mcp__claude_ai_Gmail_4__send_draft']) {
    assert.match(tool_name, pattern);
    assert.equal((await judge({ tool_name, tool_input: { body: url } }, opts)).decision, 'block');
  }
  for (const name of ['beeper-api.mjs', 'line-send.ps1', 'messenger.mjs', 'slack-send.mjs', 'send-text.ps1', 'discord-post.ps1']) {
    const tool_name = name.endsWith('.ps1') ? 'PowerShell' : 'Bash';
    const input = { tool_name, tool_input: { command: 'node tools/' + name + ' sendMessage --body "' + url + '"' } };
    assert.equal((await judge(input, opts)).decision, 'block');
    input.tool_input.command += ' --to-email employee@orgiast.jp';
    assert.equal((await judge(input, { ...opts, ...liveMocks([{ type: 'user', role: 'reader', emailAddress: 'employee@orgiast.jp' }]) })).decision, 'pass');
  }
});
test('main emits deny JSON on target exception without error message leakage', async t => {
  const logs = [];
  t.mock.method(console, 'log', value => logs.push(value));
  await main({ read: async () => JSON.stringify(message()), evaluate: async () => { throw Error('secret-response'); } });
  assert.equal(JSON.parse(logs[0]).hookSpecificOutput.permissionDecision, 'deny');
  assert.doesNotMatch(logs[0], /secret-response/);
});
const pdfUrl = 'https://drive.google.com/file/d/pdf123/view';
function externalMocks({ mime = 'application/pdf', permissions = [{ type: 'anyone', role: 'reader', allowFileDiscovery: false }], anonymous, apiStatus = 200 } = {}) {
  return {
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
test('own OAuth permission pagination checks every page', async () => {
  const subjects = [];
  const deps = externalMocks();
  deps.getToken = async options => { subjects.push(options); return 'token'; };
  deps.apiFetch = async url => Response.json(!url.includes('/permissions?') ? { mimeType: 'application/pdf', owners: [{ emailAddress: 'owner@orgiast.jp' }] } : url.includes('pageToken=next') ? { permissions: [{ type: 'anyone', role: 'reader', allowFileDiscovery: false }] } : { permissions: [{ type: 'user', role: 'owner' }], nextPageToken: 'next' });
  assert.equal((await checkExternalLinks(pdfUrl, deps)).decision, 'pass');
  assert.equal(subjects.length, 1);
  assert.equal(Object.hasOwn(subjects[0], 'impersonate'), false);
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
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(opts.offlinePath).href, 'tools/share-before-send-gate.mjs', '--external-body-file', file], { encoding: 'utf8', env: { ...process.env, USERPROFILE: opts.dir } });
  assert.equal(result.status, 2); assert.equal(JSON.parse(result.stdout).decision, 'block');
});
test('hook denial for an external non-Google file keeps its reason on stdout and exits normally', async t => {
  const opts = fixture(t); const file = path.join(opts.dir, 'external body.txt');
  fs.writeFileSync(file, 'https://drive.google.com/file/d/video123/view');
  const input = { tool_name: 'PowerShell', cwd: process.cwd(), tool_input: { command: `node tools/gmail-draft.mjs --to maono@example.com --body-file "${file}"` } };
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(opts.offlinePath).href, 'tools/share-before-send-gate.mjs'], { encoding: 'utf8', input: JSON.stringify(input), env: { ...process.env, USERPROFILE: opts.dir } });
  assert.equal(result.status, 0, result.stderr);
  const denial = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(denial.permissionDecision, 'deny');
  assert.ok(denial.permissionDecisionReason);
  assert.match(denial.permissionDecisionReason, /--id video123 --to maono@example\.com/);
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

test('registered dispatcher matcher is synchronized with the expanded gate', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('./hook-dispatch-manifest.json', import.meta.url), 'utf8'));
  const entry = manifest.hooks?.PreToolUse?.find(x => x.command?.includes('share-before-send-gate.mjs')) ??
    manifest.events?.PreToolUse?.find(x => x.command?.includes('share-before-send-gate.mjs'));
  assert.ok(entry);
  assert.equal(entry.matcher, HOOK_MATCHER);
});
test('external public-only links retain three checks and failed public check gives personal guidance', async () => {
  const deps = liveMocks([{ type: 'anyone', role: 'reader' }]);
  const input = gmail('client@example.com');
  assert.equal((await judge(input, { ...deps, checkExternal: body => checkExternalLinks(body, externalMocks()) })).decision, 'pass');
  const r = await judge(input, { ...deps, checkExternal: body => checkExternalLinks(body, externalMocks({ permissions: [] })) });
  assert.equal(r.decision, 'block');
  assert.match(r.reason, /--to client@example\.com/);
  assert.doesNotMatch(r.reason, /anyone/);
});

test('mixed personal/public links only need the external three checks for public-only files', async () => {
  const body = url + '\n' + pdfUrl;
  const personal = [{ type: 'user', role: 'reader', emailAddress: 'client@example.com' }];
  const publicShare = [{ type: 'anyone', role: 'reader' }];
  const deps = { getToken: async () => 'mock', fetchImpl: async u => Response.json(!u.includes('/permissions?') ? { mimeType: 'application/pdf' } : { permissions: u.includes('/file123/') ? personal : publicShare }) };
  const result = await judge(gmail('client@example.com', body), { ...deps, checkExternal: text => {
    assert.equal(text, pdfUrl);
    return checkExternalLinks(text, externalMocks());
  } });
  assert.equal(result.decision, 'pass');
});
test('unsupported storage also blocks the standalone external gate', async () => {
  assert.equal((await checkExternalLinks('https://1drv.ms/u/s!test', { getToken: () => assert.fail('unsupported storage') })).decision, 'block');
});
test('combined shell commands cannot borrow a recipient from another send command', async () => {
  const input = { tool_name: 'Bash', tool_input: { command: 'node tools/gmail-draft.mjs --to employee@orgiast.jp --body hello; node tools/discord-dm.mjs user --body ' + url } };
  assert.equal((await judge(input, { getToken: () => assert.fail('ambiguous recipient') })).decision, 'block');
});
