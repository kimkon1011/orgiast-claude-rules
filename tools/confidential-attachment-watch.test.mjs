import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runWatch, markSubject, runCli } from './confidential-attachment-watch.mjs';
import { loadConfig } from './lib/confidential-attachment.mjs';
import { decodeMimeSubject } from './lib/confidential-attachment-gmail.mjs';

const config = loadConfig(), response = data => new Response(JSON.stringify(data));
function setup(t, { to = 'customer@example.com', text = '原価 利益率', files = [], subject = '合成資料', failure = false, rename = true } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'confidential-watch-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const calls = [], inbox = [];
  const rawBytes = Buffer.concat([Buffer.from('From: seisaku-team@orgiast.jp\r\nSubject: =?UTF-8?B?5ZCI5oiQ?=\r\n\t=?UTF-8?B?6LOH5paZ?=\r\nTo: customer@example.com\r\nX-Keep: exact\r\n\r\n'), Buffer.from([0, 128, 255, 13, 10])]);
  const message = { id: 'message1', threadId: 'thread1', payload: { headers: [{ name: 'To', value: to }, { name: 'Subject', value: subject }], parts: [{ filename: '資料.txt', body: { attachmentId: 'attachment1' } }] } };
  const deps = { home, config, hostname: 'test-host', now: '2026-12-14T01:00:00Z', stderr: () => {}, loadLedger: () => ({ domains: ['orgiast.jp'], addresses: [] }),
    getToken: async () => 'synthetic-token', getDriveToken: async options => { assert.equal(options.impersonate, 'seisaku-team@orgiast.jp'); return 'synthetic-drive-token'; },
    addItem: async (_home, options) => { inbox.push(options); return { id: 'inbox1' }; },
    extractDeps: { extractPdf: bytes => bytes.toString('utf8') },
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, ...options });
      if (failure) return responseError();
      if (/\/drafts\?/u.test(url)) return response({ drafts: [{ id: 'draft1' }] });
      if (/\/messages\?/u.test(url)) return response({ messages: [{ id: 'message1' }] });
      if (url.includes('/attachments/')) return response({ data: Buffer.from(text).toString('base64url') });
      if (url.includes('format=raw')) return response({ message: { ...message, raw: rawBytes.toString('base64url') } });
      if (options.method === 'POST' && url.includes('/drafts')) { message.payload.headers[1].value = config.subjectPrefix + subject; return response({ id: 'new-draft-id', message: { id: 'updated-message', threadId: 'thread1', payload: message.payload } }); }
      if (options.method === 'DELETE' && url.includes('/drafts/')) return new Response(null, { status: 204 });
      if (url.includes('/messages/message1?format=full')) return response(message);
      if (url.includes('/messages/message1?format=metadata')) return response({ id: message.id, payload: { headers: message.payload.headers } });
      if (url.includes('format=full')) return response({ id: 'draft1', message });
      throw new Error(`unexpected ${url}`);
    },
    driveApi: async (_token, url, options = {}) => {
      calls.push({ url, ...options });
      if (failure) throw new Error('合成の Drive 取得失敗');
      if (options.method === 'PATCH') { assert.equal(rename, true); return response({ id: 'file1' }); }
      if (url.includes('alt=media')) return new Response(Buffer.from('原価 利益率'));
      return response({ files });
    },
  };
  return { deps, calls, inbox, home, rawBytes, message };
}
function responseError() { return new Response('{}', { status: 503 }); }

test('文字なし・文字化けは未検査一覧に出し、watch の状態を保存して再取得しない', async t => {
  for (const [text, kind] of [[' \n', 'no_text'], ['\uFFFD\u0000\uFFFD', 'garbled']]) {
    const fixture = setup(t, { text, files: [{ id: 'blank-file', name: 'estimate.pdf', version: '1', modifiedTime: 'synthetic-version' }] });
    fixture.message.payload.parts[0].filename = 'blank.pdf';
    const drive = fixture.deps.driveApi;
    let downloads = 0;
    fixture.deps.driveApi = async (...args) => {
      if (args[1].includes('alt=media')) { downloads++; return new Response(Buffer.from(text)); }
      return drive(...args);
    };
    for (let run = 0; run < 2; run++) {
      const result = await runWatch({ deps: fixture.deps });
      assert.equal(result.ok, true); assert.doesNotMatch(result.status, /未計測/); assert.match(result.status, /未検査（文字なし・文字化け・取得不可・抽出失敗）: 1件/);
      assert.match(result.status, /合成資料.*blank.pdf/); assert.match(result.status, /estimate.pdf/);
      for (const stage of Object.values(result.stages)) { assert.equal(stage.errors.length, 0); assert.equal(stage.uninspected[0].kind, kind); }
    }
    assert.equal(downloads, 1); assert.equal(fixture.calls.filter(call => call.url.includes('/attachments/')).length, 1);
    const state = JSON.parse(fs.readFileSync(path.join(fixture.home, '.claude/state/confidential-attachment-watch.json')));
    assert.ok(Object.keys(state.processed).length); assert.equal(state.drive['blank-file'].done, true);
    assert.equal(fixture.inbox.length, 0); assert.equal(fixture.calls.some(call => ['PUT', 'PATCH'].includes(call.method)), false);
    const audit = await runWatch({ auditSent: true, deps: fixture.deps });
    assert.equal(audit.ok, true); assert.equal(Object.values(audit.stages)[0].uninspected[0].kind, kind); assert.doesNotMatch(audit.status, /未計測/);
  }
});

test('未検査の添付と本物のヒットを同時に表示する', async t => {
  const fixture = setup(t, { text: '原価' });
  fixture.message.payload.parts.push({ filename: 'blank.txt', body: { data: Buffer.from(' ').toString('base64url') } });
  const result = await runWatch({ dryRun: true, deps: fixture.deps });
  const stage = Object.values(result.stages)[0];
  assert.equal(result.ok, true); assert.equal(stage.hits.length, 1); assert.equal(stage.uninspected.length, 1);
  assert.match(result.status, /ヒット: 1/); assert.match(result.status, /blank.txt/); assert.doesNotMatch(result.status, /未計測/);
});

test('Gmail 413・直接取得鍵なしは too_large として状態保存し、再取得せず未計測にしない', async t => {
  for (const auditSent of [false, true]) {
    const fixture = setup(t); let attachmentGets = 0;
    fixture.message.payload.parts[0] = { filename: 'large-design.pdf', mimeType: 'application/pdf', body: { attachmentId: 'large-attachment', size: 7340032 } };
    const base = fixture.deps.fetchImpl;
    fixture.deps.fetchImpl = async (url, options) => {
      if (url.includes('/attachments/')) { attachmentGets++; throw Object.assign(new Error('gws response HTTP 413'), { status: 413 }); }
      return base(url, options);
    };
    fixture.deps.localTokenOptions = { keyPath: path.join(fixture.home, 'missing-service-account.json') };
    const first = await runWatch({ auditSent, deps: fixture.deps });
    const second = await runWatch({ auditSent, deps: fixture.deps });
    for (const result of [first, second]) {
      const stage = Object.values(result.stages)[0]; assert.equal(result.ok, true); assert.equal(stage.errors.length, 0);
      assert.equal(stage.uninspected[0].kind, 'too_large'); assert.equal(stage.uninspected[0].size, 7340032);
      assert.match(result.status, /large-design\.pdf.*大きすぎて取得不可（7168 KB）/); assert.doesNotMatch(result.status, /未計測/);
    }
    assert.equal(attachmentGets, 1);
    const state = JSON.parse(fs.readFileSync(path.join(fixture.home, '.claude/state/confidential-attachment-watch.json')));
    assert.ok(Object.values(state.attachments).some(item => item.attachmentId === 'large-attachment' && item.size === 7340032));
  }
});

test('Gmail 添付の 5xx は errors、抽出例外は extract_error の未検査', async t => {
  const failed = setup(t), failedBase = failed.deps.fetchImpl;
  failed.deps.fetchImpl = async (url, options) => url.includes('/attachments/') ? new Response('{}', { status: 503 }) : failedBase(url, options);
  const failure = await runWatch({ deps: failed.deps }); assert.equal(failure.ok, false); assert.equal(Object.values(failure.stages)[0].errors.length, 1); assert.match(failure.status, /未計測/);

  const broken = setup(t); broken.message.payload.parts[0].filename = 'broken.pdf';
  broken.deps.extractDeps = { extractPdf: () => { throw new Error('synthetic mupdf failure'); } };
  const extracted = await runWatch({ deps: broken.deps }); const stage = Object.values(extracted.stages)[0];
  assert.equal(extracted.ok, true); assert.equal(stage.errors.length, 0); assert.equal(stage.uninspected[0].kind, 'extract_error'); assert.doesNotMatch(extracted.status, /未計測/);
});

test('audit-sent はメタデータで社外宛てを選び、2並列・重複取得/抽出の共有・全体max・stderr進捗を守る', async t => {
  const fixture = setup(t), { deps } = fixture;
  deps.config = { ...config, users: ['first@example.invalid', 'second@example.invalid'] };
  const calls = [], progress = []; let active = 0, peak = 0, extraction = 0;
  deps.stderr = value => progress.push(value);
  deps.extractDeps = { extractPdf: async bytes => { extraction++; return bytes.toString(); } };
  deps.fetchImpl = async (url, options) => {
    assert.equal(options.method, 'GET'); calls.push(url); active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 5)); active--;
    const parsed = new URL(url);
    if (parsed.pathname.endsWith('/messages')) return response({ messages: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map(id => ({ id })), nextPageToken: 'next' });
    if (url.includes('/attachments/')) return response({ data: Buffer.from('原価 合成').toString('base64url') });
    const id = parsed.pathname.split('/').at(-1);
    const headers = [{ name: 'Subject', value: `合成資料 ${id}` }, { name: 'To', value: id === 'm1' ? 'staff@orgiast.jp' : 'customer@example.com' }];
    return response({ id, payload: { headers, ...(parsed.searchParams.get('format') === 'full' ? { parts: [{ filename: id === 'm3' ? '別名.pdf' : '合成.pdf', body: { attachmentId: id === 'm4' ? 'different-id-same-bytes' : 'shared-id' } }] } : {}) } });
  };
  const result = await runWatch({ auditSent: true, days: 60, max: 5, deps });
  assert.equal(result.ok, true); assert.equal(result.limitReached, true); assert.match(result.status, /残りは未走査/);
  assert.equal(calls.some(url => url.includes('/m1?format=full') || url.includes('/m6?')), false);
  assert.equal(calls.filter(url => url.includes('format=metadata')).length, 5);
  assert.equal(calls.filter(url => url.includes('/attachments/')).length, 2); assert.equal(extraction, 1);
  assert.equal(peak, 2); assert.equal(Object.keys(result.stages).length, 1); assert.equal(Object.values(result.stages)[0].hits.length, 4);
  assert.ok(progress.some(value => /完了 5\/5件/.test(value)));
  assert.equal(fs.existsSync(path.join(fixture.home, '.claude/state/confidential-attachment-watch.json')), false);
});

test('--max は CLI で受け付け、非整数・非監査指定を無通信で拒否する', async t => {
  const fixture = setup(t), outputs = []; fixture.deps.stdout = value => outputs.push(JSON.parse(value));
  assert.equal(await runCli({ argv: ['--audit-sent', '--max', '1', '--json'], deps: fixture.deps }), 0);
  assert.equal(outputs[0].max, 1);
  for (const argv of [['--max', '1'], ['--audit-sent', '--max', '0'], ['--audit-sent', '--max', '1.5'], ['--audit-sent', '--max', 'NaN']]) {
    const calls = fixture.calls.length;
    assert.equal(await runCli({ argv, deps: fixture.deps }), 3); assert.equal(fixture.calls.length, calls);
  }
});

test('下書きをバックアップし、POST→GET→DELETE で件名だけを変えた下書きに作り直す', async t => {
  const fixture = setup(t), { deps, calls, inbox, home, rawBytes } = fixture;
  const result = await runWatch({ deps }); assert.equal(result.ok, true);
  const post = calls.find(call => call.method === 'POST'); assert.ok(post);
  const updated = JSON.parse(post.body).message; assert.equal(updated.threadId, 'thread1');
  const bytes = Buffer.from(updated.raw, 'base64url'), source = bytes.toString('latin1');
  const subject = source.match(/^Subject: ([\s\S]*?)(?:\r\n(?![ \t]))/mu)[1];
  assert.equal(decodeMimeSubject(subject), config.subjectPrefix + '合成資料');
  assert.equal((source.match(/^Subject:/gmu) ?? []).length, 1);
  assert.deepEqual(bytes.subarray(bytes.indexOf('\r\n\r\n')), rawBytes.subarray(rawBytes.indexOf('\r\n\r\n')));
  assert.ok(source.includes('X-Keep: exact'));
  const backupDir = path.join(home, '.claude/state/confidential-attachment-watch/backup');
  assert.deepEqual(fs.readFileSync(path.join(backupDir, fs.readdirSync(backupDir)[0])), rawBytes);
  assert.equal(inbox.length, 1); assert.match(inbox[0].text, /取り消し方: バックアップ/); assert.match(inbox[0].text, /customer@example.com/);
  const outbox = fs.readFileSync(path.join(home, 'gb-reports/push-outbox/confidential-attachment-draft1.md'), 'utf8');
  assert.match(outbox, /送らないでください/); assert.match(outbox, /旧下書き: draft1/); assert.match(outbox, /新下書き: new-draft-id/); assert.match(outbox, /バックアップ:/);
  assert.match(result.status, /旧ID: draft1/); assert.match(result.status, /新ID: new-draft-id/); assert.match(result.status, /バックアップ:/);
  const fetched = calls.filter(call => call.url.includes('/attachments/')).length;
  const second = await runWatch({ deps }); assert.equal(second.ok, true); assert.equal(inbox.length, 1);
  assert.equal(calls.filter(call => call.url.includes('/attachments/')).length, fetched);
  assert.equal(calls.some(call => call.method === 'PUT'), false);
  assert.deepEqual(calls.filter(call => ['POST', 'DELETE'].includes(call.method)).map(call => call.method), ['POST', 'DELETE']);
});
test('社内宛てのみは取得・変更・報告しない。Bcc の社外宛ては対象', async t => {
  const fixture = setup(t, { to: 'staff@orgiast.jp' });
  await runWatch({ deps: fixture.deps }); assert.equal(fixture.inbox.length, 0); assert.equal(fixture.calls.some(call => call.url.includes('/attachments/') || call.method === 'PUT'), false);
  fixture.message.payload.headers.push({ name: 'Bcc', value: 'customer@example.com' });
  await runWatch({ deps: fixture.deps }); assert.equal(fixture.inbox.length, 1);
});
test('新しい下書きの件名が読み戻しで不一致なら新下書きだけを削除し、元を残す', async t => {
  const fixture = setup(t), base = fixture.deps.fetchImpl;
  fixture.deps.fetchImpl = async (url, options = {}) => {
    if (url.includes('/drafts/new-draft-id?format=full')) {
      fixture.calls.push({ url, ...options });
      return response({ id: 'new-draft-id', message: { ...fixture.message, payload: { ...fixture.message.payload, headers: fixture.message.payload.headers.map(header => header.name === 'Subject' ? { ...header, value: '不一致' } : header) } } });
    }
    return base(url, options);
  };
  const result = await runWatch({ deps: fixture.deps });
  const stage = Object.values(result.stages)[0];
  assert.equal(result.ok, false); assert.match(stage.errors[0].error, /件名確認が不一致/);
  assert.deepEqual(fixture.calls.filter(call => ['POST', 'DELETE'].includes(call.method)).map(call => [call.method, new URL(call.url).pathname.split('/').at(-1)]), [['POST', 'drafts'], ['DELETE', 'new-draft-id']]);
  assert.equal(fixture.inbox.length, 0);
  const state = JSON.parse(fs.readFileSync(path.join(fixture.home, '.claude/state/confidential-attachment-watch.json')));
  assert.ok(Object.values(state.actions)[0].backup); assert.equal(Object.values(state.actions)[0].oldId, 'draft1');
  assert.equal(Object.keys(state.processed).length, 0);
});
test('Drive の全ドライブ・時間条件で PDF を検査して改名、元名を保存する', async t => {
  const fixture = setup(t, { to: 'staff@orgiast.jp', files: [{ id: 'file1', name: '御見積書_合成.pdf', version: '1', capabilities: { canRename: true } }, { id: 'file2', name: config.renamePrefix + '見積.pdf', capabilities: { canRename: true } }] });
  const result = await runWatch({ deps: fixture.deps }); assert.equal(result.ok, true);
  const patches = fixture.calls.filter(call => call.method === 'PATCH'); assert.equal(patches.length, 1); assert.equal(JSON.parse(patches[0].body).name, config.renamePrefix + '御見積書_合成.pdf');
  const search = new URL(fixture.calls.find(call => call.url.includes('corpora=')).url);
  assert.equal(search.searchParams.get('corpora'), 'allDrives'); assert.equal(search.searchParams.get('includeItemsFromAllDrives'), 'true'); assert.equal(search.searchParams.get('supportsAllDrives'), 'true');
  assert.match(search.searchParams.get('q'), /createdTime > .* or modifiedTime >/);
  const state = JSON.parse(fs.readFileSync(path.join(fixture.home, '.claude/state/confidential-attachment-watch.json'))); assert.equal(state.drive.file1.originalName, '御見積書_合成.pdf');
});
test('Drive PATCH 403 は renameBlocked として一度だけ報告し、errors や未計測にしない', async t => {
  const fixture = setup(t, { to: 'staff@orgiast.jp', files: [{ id: 'file1', name: 'estimate.pdf', version: '1', modifiedTime: 'v1', capabilities: { canRename: true } }] });
  const base = fixture.deps.driveApi;
  fixture.deps.driveApi = async (...args) => {
    if (args[2]?.method === 'PATCH') throw Object.assign(new Error('GWS request rejected'), { status: 403 });
    return base(...args);
  };
  const first = await runWatch({ deps: fixture.deps }); const stage = first.stages['Drive PDF'];
  assert.equal(first.ok, true); assert.equal(stage.errors.length, 0); assert.equal(stage.hits[0].renameBlocked, true);
  assert.match(first.status, /改名できず/); assert.doesNotMatch(first.status, /未計測/);
  assert.equal(fixture.inbox.length, 1); assert.match(fixture.inbox[0].text, /estimate\.pdf/); assert.match(fixture.inbox[0].text, /drive\.google\.com\/file\/d\/file1\/view/);
  const patches = fixture.calls.filter(call => call.method === 'PATCH').length;
  const second = await runWatch({ deps: fixture.deps });
  assert.equal(second.ok, true); assert.equal(fixture.inbox.length, 1); assert.equal(fixture.calls.filter(call => call.method === 'PATCH').length, patches);
  const state = JSON.parse(fs.readFileSync(path.join(fixture.home, '.claude/state/confidential-attachment-watch.json')));
  assert.equal(state.drive.file1.renameBlocked, true); assert.equal(state.drive.file1.done, true);
});
test('Drive media は 413 後だけ config.users の主体で直接 GET を一度試す', async t => {
  const fixture = setup(t, { to: 'staff@orgiast.jp', files: [{ id: 'file1', name: 'estimate.pdf', version: '1', capabilities: { canRename: true } }] });
  const base = fixture.deps.driveApi; let localTokens = 0, direct = 0;
  fixture.deps.driveApi = async (...args) => {
    if (args[1].includes('alt=media')) throw Object.assign(new Error('channel gws: HTTP 413'), { status: 413 });
    return base(...args);
  };
  fixture.deps.getLocalGoogleToken = async options => { localTokens++; assert.equal(options.impersonate, 'seisaku-team@orgiast.jp'); assert.equal(options.scope, 'https://www.googleapis.com/auth/drive'); return 'local-token'; };
  fixture.deps.directFetch = async (url, options) => { direct++; assert.match(url, /files\/file1\?alt=media/); assert.equal(options.method, 'GET'); assert.equal(new Headers(options.headers).get('authorization'), 'Bearer local-token'); return new Response('原価 利益率'); };
  const result = await runWatch({ dryRun: true, deps: fixture.deps });
  assert.equal(result.ok, true); assert.equal(Object.values(result.stages).at(-1).hits.length, 1); assert.deepEqual([localTokens, direct], [1, 1]);
});
test('Drive media は鍵なし・signal なしで元エラーを保ち、kim@ config では直接取得しない', async t => {
  for (const users of [['seisaku-team@orgiast.jp'], ['kim@orgiast.jp']]) {
    const fixture = setup(t, { to: 'staff@orgiast.jp', files: [{ id: 'file1', name: 'estimate.pdf', version: '1', capabilities: { canRename: true } }] });
    fixture.deps.config = { ...config, users };
    const base = fixture.deps.driveApi;
    fixture.deps.driveApi = async (...args) => args[1].includes('alt=media') ? Promise.reject(Object.assign(new Error('original 413'), { status: 413 })) : base(...args);
    fixture.deps.getLocalGoogleToken = async () => null;
    fixture.deps.directFetch = async () => assert.fail('直接取得は禁止');
    const result = await runWatch({ dryRun: true, deps: fixture.deps });
    const driveStage = result.stages['Drive PDF']; assert.equal(result.ok, false); assert.equal(driveStage.errors[0].error, 'original 413');
  }
});
test('dry-run / audit-sent は変更 API・バックアップ・状態・報告を書かない', async t => {
  for (const mode of [{ dryRun: true }, { auditSent: true, days: 14 }]) {
    const fixture = setup(t, { files: [{ id: 'file1', name: 'quote.pdf', capabilities: { canRename: true } }] });
    const result = await runWatch({ ...mode, deps: fixture.deps }); assert.equal(result.ok, true); assert.ok(Object.values(result.stages).some(stage => stage.hits.length));
    assert.equal(fixture.calls.some(call => call.method && call.method !== 'GET'), false); assert.equal(fixture.inbox.length, 0);
    assert.equal(fs.existsSync(path.join(fixture.home, 'gb-reports')), false); assert.equal(fs.existsSync(path.join(fixture.home, '.claude/state/confidential-attachment-watch.json')), false);
    if (mode.auditSent) { assert.equal(fixture.calls.some(call => call.url.includes('/drive/')), false); assert.ok(fixture.calls.some(call => new URL(call.url).searchParams.get('q') === 'in:sent has:attachment newer_than:14d')); }
  }
});
test('取得失敗時は 0 件と言わず未計測、Drive 段も試し、ロックを解放する', async t => {
  const fixture = setup(t, { failure: true });
  const result = await runWatch({ deps: fixture.deps }); assert.equal(result.ok, false);
  const status = fs.readFileSync(result.statusFile, 'utf8'); assert.match(status, /未計測/); assert.doesNotMatch(status, /件数: 0|ヒット: 0/);
  assert.equal(Object.keys(result.stages).length, 2); assert.equal(fs.existsSync(path.join(fixture.home, '.claude/state/confidential-attachment-watch.json.lock')), false);
});
test('同時実行を止める / help は認証不要', async t => {
  const fixture = setup(t), lock = path.join(fixture.home, '.claude/state/confidential-attachment-watch.json.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true }); fs.writeFileSync(lock, String(process.pid));
  await assert.rejects(runWatch({ deps: fixture.deps }), /実行中/); assert.equal(fixture.calls.length, 0);
  const output = []; assert.equal(await runCli({ argv: ['--help'], deps: { stdout: text => output.push(text) } }), 0); assert.match(output[0], /--audit-sent/);
});
test('既に禁止件名なら二重付与せず、件名以外は変えない', () => {
  const raw = Buffer.from('Subject: test\nX-Keep: yes\n\nbody').toString('base64url');
  assert.equal(markSubject(raw, config.subjectPrefix + 'test', config.subjectPrefix), raw);
  assert.match(Buffer.from(markSubject(raw, 'test', config.subjectPrefix), 'base64url').toString(), /X-Keep: yes\n\nbody$/);
});

test('作り直しで messageId が変わり、報告が失敗しても元のバックアップと新IDで再開する', async t => {
  const fixture = setup(t), baseFetch = fixture.deps.fetchImpl, baseInbox = fixture.deps.addItem;
  let first = true;
  fixture.deps.fetchImpl = async (url, options) => {
    const result = await baseFetch(url, options);
    return result;
  };
  fixture.deps.addItem = async (...args) => { if (first) { first = false; throw new Error('合成の報告失敗'); } return baseInbox(...args); };
  assert.equal((await runWatch({ deps: fixture.deps })).ok, false);
  assert.equal((await runWatch({ deps: fixture.deps })).ok, true);
  assert.equal(fixture.inbox.length, 1); assert.match(fixture.inbox[0].text, /取り消し方: バックアップ/);
  assert.equal(fixture.calls.filter(call => call.url.includes('/attachments/')).length, 1);
  assert.equal(fixture.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(fixture.calls.some(call => call.method === 'PUT'), false);
  await runWatch({ deps: fixture.deps }); assert.equal(fixture.inbox.length, 1);
});
test('検査設定の変更ではキャッシュを使わず再検査し、dry-run も毎回取得する', async t => {
  const fixture = setup(t, { text: '御見積書 項目' });
  await runWatch({ deps: fixture.deps }); await runWatch({ deps: fixture.deps });
  assert.equal(fixture.calls.filter(call => call.url.includes('/attachments/')).length, 1);
  fixture.deps.config = { ...config, strongWords: [...config.strongWords, '項目'] };
  await runWatch({ deps: fixture.deps }); assert.equal(fixture.inbox.length, 1);
  await runWatch({ dryRun: true, deps: fixture.deps });
  assert.equal(fixture.calls.filter(call => call.url.includes('/attachments/')).length, 3);
});
test('取得失敗は未計測、失敗した下書きの後も次を検査し、抽出失敗は未検査にする', async t => {
  const fixture = setup(t), base = fixture.deps.fetchImpl;
  fixture.deps.fetchImpl = async (url, options) => {
    if (/\/drafts\?/u.test(url)) return response({ drafts: [{ id: 'failed-draft' }, { id: 'draft1' }] });
    if (url.includes('/failed-draft')) return responseError();
    return base(url, options);
  };
  const result = await runWatch({ deps: fixture.deps }); assert.equal(result.ok, false); assert.equal(fixture.inbox.length, 1); assert.match(result.status, /未計測/);
  const unreadable = setup(t); unreadable.message.payload.parts[0].filename = 'broken.xlsx';
  const scanned = await runWatch({ deps: unreadable.deps }); assert.equal(scanned.ok, true); assert.equal(Object.values(scanned.stages)[0].uninspected[0].kind, 'extract_error'); assert.doesNotMatch(scanned.status, /未計測/); assert.equal(unreadable.inbox.length, 0);
});
test('Drive 改名権限なしを報告し、PATCH せず次回も権限を確認する', async t => {
  const fixture = setup(t, { to: 'staff@orgiast.jp', files: [{ id: 'file1', name: 'estimate.pdf', version: '1', capabilities: { canRename: false } }] });
  const result = await runWatch({ deps: fixture.deps }); assert.equal(result.ok, false); assert.match(result.status, /改名権限/);
  assert.equal(fixture.inbox.length, 1); assert.equal(fixture.calls.some(call => call.method === 'PATCH'), false);
  await runWatch({ deps: fixture.deps }); assert.equal(fixture.inbox.length, 1);
});
test('Gmail / Drive の次ページも検査し、全ドライブ検索未完了は未計測', async t => {
  const fixture = setup(t, { to: 'staff@orgiast.jp' }), base = fixture.deps.fetchImpl;
  let gmailPages = 0, drivePages = 0;
  fixture.deps.fetchImpl = async (url, options) => {
    if (/\/drafts\?/u.test(url)) { gmailPages++; return response(new URL(url).searchParams.has('pageToken') ? { drafts: [{ id: 'draft1' }] } : { drafts: [], nextPageToken: 'page2' }); }
    return base(url, options);
  };
  fixture.deps.driveApi = async (_token, url) => {
    drivePages++; return response(new URL(url).searchParams.has('pageToken') ? { files: [], incompleteSearch: true } : { files: [], nextPageToken: 'page2' });
  };
  const result = await runWatch({ deps: fixture.deps }); assert.equal(gmailPages, 2); assert.equal(drivePages, 2); assert.equal(result.ok, false); assert.match(result.status, /全ドライブの検索が未完了/);
});
test('状態ファイル破損を 0 件扱いせず、元の状態を上書きしない', async t => {
  const fixture = setup(t), file = path.join(fixture.home, '.claude/state/confidential-attachment-watch.json');
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'broken');
  const result = await runWatch({ deps: fixture.deps }); assert.equal(result.ok, false); assert.match(fs.readFileSync(result.statusFile, 'utf8'), /未計測/); assert.equal(fs.readFileSync(file, 'utf8'), 'broken'); assert.equal(fixture.calls.length, 0);
});
