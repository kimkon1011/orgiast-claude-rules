import { withTema } from './test-fixtures/tema-record.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { loadConfig as loadAttachmentConfig } from './lib/confidential-attachment.mjs';
import {
  GMAIL_COMPOSE_SCOPE, DEFAULT_USER, buildRawMessage, buildForwardRaw, guardRecipients,
  renderChatDisplay, classifyTokenError, probeScopes, createDraft, deleteDraft, runCli, sendDraft,
  assertGmailBodySendable, updateDraft, mintDwdToken,
} from './gmail-draft.mjs';

const ledger = { domains: ['orgiast.jp', 'toho-kogyo.com'], addresses: ['staff@gmail.com'] };
const input = { from: DEFAULT_USER, to: 'customer@example.com', subject: '制作のお見積り', body: 'こんにちは。\nよろしくお願いします。' };
const args = ['--to', input.to, '--subject', input.subject, '--body', input.body];
const response = (value, status = 200) => new Response(JSON.stringify(value), { status });
const originalMessage = subject => Buffer.from([
  'From: 顧客 <customer@example.com>', 'Date: Sun, 25 Oct 2026 10:00:00 +0900',
  `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`, 'To: seisaku-team@orgiast.jp',
  'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
  Buffer.from('元メール本文').toString('base64'),
].join('\r\n')).toString('base64url');

test('社外宛ての原価入り添付は作成・更新前に停止し、理由指定でも上書きできない', async () => {
  for (const operation of [[], ['--update', 'r-draft']]) for (const extra of [[], ['--ack-attachment', '合成の確認理由']]) {
    const result = await cli([...operation, ...args, '--attach', '資料.txt', ...extra, '--json'], { readAttachment: () => Buffer.from('売上 原価 利益 利益率 発注先') });
    assert.equal(result.code, 2); assert.equal(result.calls + result.tokens, 0);
    const report = JSON.parse(result.output[0]); assert.equal(report.errorKind, 'confidential_attachment'); assert.equal(report.attachmentCheck.blocked.length, 1);
  }
});
test('社内宛ては添付検査の対象外、通常作成の既存 internal_recipient ゲートは維持する', async () => {
  const result = await cli(['--to', 'staff@orgiast.jp', '--subject', '資料', '--body', '本文', '--attach', '資料.txt', '--json'], {
    readAttachment: () => Buffer.from('原価'), attachmentDeps: { extractText: () => { assert.fail('社内宛てを検査しない'); } },
  });
  assert.equal(result.code, 3); assert.equal(JSON.parse(result.output[0]).errorKind, 'internal_recipient'); assert.equal(result.calls + result.tokens, 0);
});
test('読めない作成添付は理由なしで止まり、理由ありで作成可。画像は skipped', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-attachment-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const [name, ack, code] of [['broken.xlsx', false, 2], ['broken.xlsx', true, 0], ['photo.png', false, 0]]) {
    let created = 0;
    const result = await cli([...args, '--attach', name, ...(ack ? ['--ack-attachment', '添付を人が確認した合成テスト'] : []), '--json'], {
      home, readAttachment: () => Buffer.from('broken'), getToken: async () => 't', fetchImpl: async () => { created++; return response({ id: 'synthetic-draft', message: { id: 'synthetic-message' } }); },
    });
    assert.equal(result.code, code); assert.equal(created, code === 0 ? 1 : 0);
    const report = JSON.parse(result.output.at(-1));
    if (ack) assert.equal(report.attachmentCheck.acknowledgedReason, '添付を人が確認した合成テスト');
    if (name === 'photo.png') assert.equal(report.attachmentCheck.skipped.length, 1);
  }
});
test('--send は attachments.get の本文で原価入りを止め、禁止件名は社内宛ても止める', async () => {
  for (const marked of [false, true]) {
    const calls = [];
    const draft = { message: { id: 'synthetic-message', threadId: 'synthetic-thread', payload: { headers: [
      { name: 'To', value: marked ? 'staff@orgiast.jp' : 'customer@example.com' }, { name: 'Subject', value: (marked ? loadAttachmentConfig().subjectPrefix : '') + '合成資料' },
    ], parts: [{ filename: '資料.txt', body: { attachmentId: 'synthetic-attachment' } }] } } };
    const result = await cli(['--send', 'synthetic-draft', '--json'], { getToken: async () => 't', fetchImpl: async (url, options) => {
      calls.push(url); assert.notEqual(options.method, 'POST'); return response(url.includes('/attachments/') ? { data: Buffer.from('原価').toString('base64url') } : draft);
    } });
    assert.equal(result.code, 2); assert.equal(JSON.parse(result.output[0]).errorKind, marked ? 'confidential_subject_marked' : 'confidential_attachment');
    assert.equal(calls.filter(url => url.includes('/attachments/')).length, marked ? 0 : 1);
  }
});
test('--send の読めない添付は理由ありの場合だけ送信可、503/413 の取得失敗は理由があっても停止', async () => {
  for (const [ack, failureStatus, expected] of [[false, 0, 2], [true, 0, 0], [true, 503, 2], [true, 413, 2]]) {
    let sent = 0;
    const draft = { message: { id: 'synthetic-message', threadId: 'synthetic-thread', payload: { headers: [{ name: 'To', value: 'customer@example.com' }, { name: 'Subject', value: '合成資料' }], parts: [{ filename: 'broken.xlsx', body: { attachmentId: 'synthetic-attachment' } }] } } };
    const result = await cli(['--send', 'synthetic-draft', ...(ack ? ['--ack-attachment', '人が内容を確認した合成テスト'] : []), '--json'], { getToken: async () => 't', fetchImpl: async url => {
      if (url.endsWith('/drafts/send')) { sent++; return response({ id: 'synthetic-sent', threadId: 'synthetic-thread' }); }
      if (url.includes('/attachments/')) return response({ data: Buffer.from('broken').toString('base64url') }, failureStatus || 200);
      return response(draft);
    } });
    assert.equal(result.code, expected); assert.equal(sent, expected === 0 ? 1 : 0);
  }
});
test('--ack-attachment は空白理由と check/delete/forward との併用を拒否する', async () => {
  for (const argv of [[...args, '--ack-attachment', '  '], ['--check', '--ack-attachment', '理由'], ['--delete', 'd', '--ack-attachment', '理由'], ['--forward', 'm', '--to', 'staff@orgiast.jp', '--ack-attachment', '理由']]) {
    const result = await cli([...argv, '--json']); assert.equal(result.code, 2); assert.equal(result.calls + result.tokens, 0);
  }
});

test('文字なし・文字化けPDFは作成 / --send とも ack-attachment 無しで止まる', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-uninspected-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const [text, kind] of [[' \n', 'no_text'], ['\uFFFD\u0000\uFFFD', 'garbled']]) for (const sending of [false, true]) for (const ack of [false, true]) {
    let writes = 0;
    const draft = { message: { id: 'synthetic-message', payload: { headers: [{ name: 'To', value: 'customer@example.com' }, { name: 'Subject', value: '合成資料' }], parts: [{ filename: 'synthetic.pdf', body: { attachmentId: 'synthetic-attachment' } }] } } };
    const result = await cli([...(sending ? ['--send', 'synthetic-draft'] : [...args, '--attach', 'synthetic.pdf']), ...(ack ? ['--ack-attachment', '人が内容を確認した合成テスト'] : []), '--json'], {
      home, readAttachment: () => Buffer.from('synthetic-pdf'), attachmentDeps: { extractPdf: () => text }, getToken: async () => 'synthetic-token',
      fetchImpl: async (url, options) => {
        if (options.method === 'POST') { writes++; return response({ id: 'synthetic-result', threadId: 'synthetic-thread', message: { id: 'synthetic-message' } }); }
        if (url.includes('/attachments/')) return response({ data: Buffer.from('synthetic-pdf').toString('base64url') });
        return response(draft);
      },
    });
    assert.equal(result.code, ack ? 0 : 2, `${kind} sending=${sending} ack=${ack}: ${result.output.join('\n')}`); assert.equal(writes, ack ? 1 : 0);
    const report = JSON.parse(result.output.at(-1));
    if (!ack) { assert.equal(report.errorKind, 'attachment_unreadable'); assert.equal(report.unreadable[0].kind, kind); }
    else assert.equal(report.attachmentCheck.acknowledgedReason, '人が内容を確認した合成テスト');
  }
});

test('forward MIME は件名・識別ヘッダ・本文・message/rfc822 添付を保持し Fwd を重ねない', () => {
  for (const [sourceSubject, expected] of [['日本語件名', 'Fwd: 日本語件名'], ['Fwd: 済み', 'Fwd: 済み']]) {
    const raw = buildForwardRaw({ from: DEFAULT_USER, to: 'staff@orgiast.jp', messageId: 'msg_123', preface: '確認してください', originalRaw: originalMessage(sourceSubject) });
    const mime = Buffer.from(raw, 'base64url').toString('utf8');
    assert.match(mime, /X-Orgiast-Forward: msg_123/u);
    assert.match(mime, /Content-Type: message\/rfc822/u);
    assert.match(mime, /filename="=\?UTF-8\?B\?/u);
    const subjectLine = mime.match(/^Subject: ([\s\S]*?)\r\n(?! )/mu)[1].replace(/\r\n /gu, '');
    const decodedSubject = subjectLine.replace(/=\?UTF-8\?B\?([^?]+)\?=/gu, (_m, value) => Buffer.from(value, 'base64').toString());
    assert.equal(decodedSubject, expected);
    assert.ok(mime.includes(Buffer.from('確認してください\r\n\r\n---------- Forwarded message ---------').toString('base64').slice(0, 30)));
  }
});

test('forward CLI は内部宛を拒否せず raw 取得後に下書きを作る', async () => {
  const requests = [];
  const result = await cli(['--forward', 'msg_123', '--to', 'staff@orgiast.jp', '--body', '前置き', '--json'], {
    getToken: async () => 't', fetchImpl: async (url, options = {}) => {
      requests.push(url);
      if (url.includes('/messages/msg_123?format=raw')) return response({ raw: originalMessage('日本語件名') });
      const mime = Buffer.from(JSON.parse(options.body).message.raw, 'base64url').toString('utf8');
      assert.match(mime, /To: staff@orgiast.jp/u);
      return response({ id: 'forward-draft', message: { id: 'm' } });
    },
  });
  assert.equal(result.code, 0);
  assert.equal(requests.length, 2);
  assert.equal(JSON.parse(result.output[0]).id, 'forward-draft');
});

test('forward は構築後25MB超を too_large で停止する', async () => {
  const huge = Buffer.from(`Subject: large\r\nContent-Type: text/plain\r\n\r\n${'x'.repeat(19 * 1024 * 1024)}`).toString('base64url');
  const result = await cli(['--forward', 'msg', '--to', 'staff@orgiast.jp', '--json'], { fetchMessageRaw: async () => huge });
  assert.equal(result.code, 1);
  assert.equal(JSON.parse(result.output[0]).errorKind, 'too_large');
});

async function cli(argv, overrides = {}) {
  const output = [];
  let calls = 0;
  let tokens = 0;
  const code = await runCli({ argv, deps: {
    searchImpl: async () => ({ messages: [] }),
    consistencyCheck: async () => ({ ok: true }), cleanup: async () => ({ ok: true }),
    preSendCheck: async () => ({ ok: true, findings: [] }),
    stdout: text => output.push(text), loadLedger: () => ledger,
    fetchImpl: async () => { calls++; throw new Error('unexpected fetch'); },
    getToken: async () => { tokens++; throw new Error('unexpected token'); },
    mintToken: async () => { tokens++; throw new Error('unexpected mint'); },
    readState: () => { throw new Error('no cached state'); },
    inspectDraft: async () => ({ ok: true, findings: [], llm: { provider: null, error: null } }),
    skipContextCheck: true,
    acquireDedupe: async () => ({ recordSuccess() {}, release() {} }),
    ...overrides,
  } });
  return { code, output, calls, tokens };
}

test('MIME は CRLF、日本語 B エンコード、Cc は省略できる', () => {
  const raw = buildRawMessage(input);
  assert.match(raw, /^[A-Za-z0-9_-]+$/u);
  const decoded = Buffer.from(raw, 'base64url').toString('utf8');
  const [headers, body] = decoded.split('\r\n\r\n');
  assert.deepEqual(headers.split('\r\n').map(s => s.split(':')[0]),
    ['From', 'To', 'Subject', 'MIME-Version', 'Content-Type', 'Content-Transfer-Encoding']);
  assert.match(headers, new RegExp(`From: ${DEFAULT_USER}\\r\\nTo: customer@example.com\\r\\nSubject: =\\?UTF-8\\?B\\?`));
  assert.equal(Buffer.from(headers.match(/=\?UTF-8\?B\?([^?]*)\?=/u)[1], 'base64').toString(), input.subject);
  assert.equal(Buffer.from(body, 'base64').toString(), input.body.replace(/\n/gu, '\r\n'));
  assert.equal(decoded.replace(/\r\n/gu, '').includes('\n'), false);
  assert.match(headers, /Content-Type: text\/plain; charset="UTF-8"/u);
  assert.match(headers, /Content-Transfer-Encoding: base64/u);
});

test('Cc と長い日本語件名・本文を折り返して復元できる', () => {
  const subject = '日本語😀'.repeat(50);
  const decoded = Buffer.from(buildRawMessage({ ...input, subject, cc: ['a@example.com', 'b@example.com'], body: 'あ'.repeat(200) }), 'base64url').toString();
  assert.match(decoded, /\r\nCc: a@example.com, b@example.com\r\nSubject:/u);
  const words = [...decoded.matchAll(/=\?UTF-8\?B\?([^?]*)\?=/gu)];
  assert.ok(words.every(m => m[0].length <= 75));
  assert.equal(words.map(m => Buffer.from(m[1], 'base64').toString()).join(''), subject);
  assert.ok(decoded.split('\r\n\r\n')[1].split('\r\n').every(s => s.length <= 76));
});

test('添付は multipart/mixed、RFC 2047 ファイル名、推定 MIME type で格納', () => {
  const decoded = Buffer.from(buildRawMessage({ ...input, attachments: [{ name: '見積書.pdf', data: Buffer.from('%PDF') }] }), 'base64url').toString();
  assert.match(decoded, /Content-Type: multipart\/mixed/u);
  assert.match(decoded, /Content-Type: application\/pdf/u);
  assert.match(decoded, /filename="=\?UTF-8\?B\?/u);
  assert.match(decoded, /JVBERg==/u);
});

test('To に外部宛があれば社内 Cc/Bcc を許可し、なければブロック', () => {
  for (const fields of [{ to: 'STAFF@ORGIAST.JP' }, { to: 'staff@toho-kogyo.com' }, { to: 'staff@gmail.com' }, { to: 'staff@orgiast.jp', cc: 'staff@gmail.com' }]) {
    const result = guardRecipients({ ...input, ...fields }, ledger);
    assert.equal(result.blocked, true);
    assert.ok(result.internal.length);
    assert.ok(result.chatDisplay.includes(input.subject));
    assert.ok(result.chatDisplay.includes(input.body));
  }
  assert.deepEqual(guardRecipients(input, ledger), { blocked: false, internal: [] });
  assert.equal(guardRecipients({ ...input, cc: 'staff@orgiast.jp' }, ledger).blocked, false);
  assert.equal(guardRecipients({ ...input, bcc: 'staff@gmail.com' }, ledger).blocked, false);
  assert.equal(guardRecipients({ ...input, to: 'staff@orgiast.jp', cc: 'staff@gmail.com' }, ledger).blocked, true);
  assert.equal(guardRecipients({ ...input, to: 'staff@orgiast.jp', cc: 'customer@example.com' }, ledger).blocked, true);
  assert.equal(guardRecipients({ ...input, to: ['staff@orgiast.jp', 'customer@example.com'] }, ledger).blocked, false);
  assert.equal(guardRecipients({ ...input, to: 'staff@gmail.com' }, ledger).blocked, true);
  assert.equal(guardRecipients({ ...input, to: 'customer@example.com', cc: undefined }, ledger).blocked, false);
  assert.equal(renderChatDisplay(input), `宛先：${input.to}\n用件：${input.subject}\n本文：\n${input.body}`);
});

test('ヘッダ注入や曖昧な宛先は拒否する', () => {
  for (const fields of [{ to: 'a@example.com\r\nBcc: staff@orgiast.jp' }, { cc: 'invalid' }, { subject: 'x\nBcc: staff@orgiast.jp' }, { from: 'a@example.com,b@example.com' }, { to: 'Name <a@example.com>' }]) {
    assert.throws(() => buildRawMessage({ ...input, ...fields }));
  }
});

test('トークンエラーを分類する', () => {
  for (const error of ['unauthorized_client', 'invalid_grant', 'invalid_client']) assert.equal(classifyTokenError({ error }), 'scope_not_delegated');
  for (const json of [{ error: 'unknown' }, {}, null]) assert.equal(classifyTokenError(json), 'error');
});

test('スコープごとの失敗を保持し後続も試す・秘密の例外は出力しない', async () => {
  const scopes = ['https://www.googleapis.com/auth/gmail.readonly', GMAIL_COMPOSE_SCOPE, 'https://www.googleapis.com/auth/gmail.send'];
  const seen = [];
  const results = await probeScopes({ user: DEFAULT_USER, keyPath: 'unused', scopes, mintToken: async options => {
    seen.push(options);
    if (options.scope === GMAIL_COMPOSE_SCOPE) throw Object.assign(new Error('SECRET assertion'), { tokenError: true, detail: { error: 'unauthorized_client', error_description: 'SECRET access_token' } });
    return 'SECRET token';
  } });
  assert.deepEqual(results.map(r => r.ok), [true, false, true]);
  assert.equal(results[1].errorKind, 'scope_not_delegated');
  assert.deepEqual(seen.map(o => o.scope), scopes);
  assert.ok(seen.every(o => o.user === DEFAULT_USER && o.keyPath === 'unused'));
  assert.equal(JSON.stringify(results).includes('SECRET'), false);
});

test('下書き POST の URL・認証・raw・戻り値', async () => {
  let calls = 0;
  const result = await createDraft({ user: DEFAULT_USER, raw: 'RAW', getToken: async options => {
    assert.deepEqual(options, { user: DEFAULT_USER, scope: GMAIL_COMPOSE_SCOPE }); return 't';
  }, fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer t');
    assert.deepEqual(JSON.parse(options.body), { message: { raw: 'RAW' } });
    return response({ id: 'draft', message: { id: 'message', threadId: 'thread' } });
  } });
  assert.equal(calls, 1);
  assert.deepEqual(result, { id: 'draft', messageId: 'message', threadId: 'thread' });
});

test('CLI の内部宛は通常・dry-run・JSON すべて認証も fetch もゼロ', async () => {
  for (const flags of [[], ['--dry-run'], ['--json'], ['--json', '--dry-run']]) {
    const result = await cli(['--to', 'staff@orgiast.jp', '--cc', 'staff@gmail.com', '--subject', input.subject, '--body', input.body, ...flags]);
    assert.equal(result.code, 3);
    assert.equal(result.calls, 0);
    assert.equal(result.tokens, 0);
    assert.equal(result.output.length, 1);
    if (flags.includes('--json')) {
      const report = JSON.parse(result.output[0]);
      assert.equal(report.action, 'chat-display');
      assert.equal(report.user, DEFAULT_USER);
      assert.deepEqual(report.internal, ['staff@orgiast.jp', 'staff@gmail.com']);
      assert.ok(report.chatDisplay.includes(input.body));
    } else assert.ok(result.output[0].includes(input.body));
  }
});

test('dry-run はキーなしで raw とヘッダを返し user 指定も反映', async () => {
  for (const extra of [[], ['--user', 'shared@orgiast.jp']]) {
    const result = await cli([...args, '--dry-run', '--json', ...extra]);
    assert.equal(result.code, 0);
    assert.equal(result.calls + result.tokens, 0);
    const report = JSON.parse(result.output[0]);
    assert.equal(report.user, extra[1] ?? DEFAULT_USER);
    assert.ok(report.headers.includes(`From: ${report.user}`));
    assert.ok(report.raw);
  }
});

test('ブース件名の dry-run は佐藤さんをCCし追加をJSONで報告する', async () => {
  const result = await cli(['--to', 'customer@example.com', '--subject', '展示会ブースのご提案', '--body', 'test', '--dry-run', '--json']);
  assert.equal(result.code, 0);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.boothCcAdded, 'satou@orgiast.jp');
  assert.match(report.headers, /Cc: satou@orgiast\.jp/u);
});

test('請求書件名の dry-run は経理をCCし追加をJSONで報告する', async () => {
  const result = await cli(['--to', 'customer@example.com', '--subject', '請求書のご送付', '--body', 'test', '--dry-run', '--json']);
  assert.equal(result.code, 0);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.invoiceCcAdded, 'keiri2@orgiast.jp');
  assert.match(report.headers, /Cc: keiri2@orgiast\.jp/u);
});

test('--booth と請求書件名の併用で佐藤さんと経理の両方をCCする', async () => {
  const result = await cli(['--to', 'customer@example.com', '--subject', '請求書（展示会ブース）', '--body', 'test', '--booth', '--dry-run', '--json']);
  assert.equal(result.code, 0);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.boothCcAdded, 'satou@orgiast.jp');
  assert.equal(report.invoiceCcAdded, 'keiri2@orgiast.jp');
  assert.match(report.headers, /Cc: .*satou@orgiast\.jp/u);
  assert.match(report.headers, /Cc: .*keiri2@orgiast\.jp/u);
});

test('--check は3スコープの認証のみ。Gmail API を呼ばない', async () => {
  const seen = [];
  const result = await cli(['--check', '--json'], { mintToken: async ({ scope }) => {
    seen.push(scope);
    if (scope === GMAIL_COMPOSE_SCOPE) throw Object.assign(new Error('secret'), { errorKind: 'scope_not_delegated' });
    return 't';
  } });
  assert.equal(result.code, 1);
  assert.equal(result.calls, 0);
  assert.equal(seen.length, 3);
  assert.ok(seen[2].endsWith('/gmail.send'));
  assert.deepEqual(JSON.parse(result.output[0]).results.map(r => r.ok), [true, false, true]);
  const human = await cli(['--check'], { mintToken: async () => { throw Object.assign(new Error(), { errorKind: 'scope_not_delegated' }); } });
  assert.match(human.output[0], /NG .*gmail.compose scope_not_delegated/u);
  assert.match(human.output[0], /Admin Console/u);
});

test('CLI 通常実行は共有アカウントで下書き作成し JSON を1個出す', async () => {
  let requests = 0;
  const result = await cli([...args, '--json'], {
    getToken: async ({ user }) => { assert.equal(user, DEFAULT_USER); return 't'; },
    fetchImpl: async (_url, options) => {
      requests++;
      assert.match(Buffer.from(JSON.parse(options.body).message.raw, 'base64url').toString(), /From: seisaku-team@orgiast.jp/u);
      return response({ id: 'd', message: { id: 'm', threadId: 'th' } });
    },
  });
  assert.equal(result.code, 0);
  assert.equal(requests, 1);
  assert.equal(result.output.length, 1);
  assert.equal(JSON.parse(result.output[0]).id, 'd');
});

test('引数・body-file の設定エラーは2、内容を漏らさず無通信', async () => {
  for (const argv of [[], [...args, '--body-file', 'missing'], [...args, '--unknown'], [...args, '--user'], ['--check', ...args], ['--to', input.to, '--subject', 'x', '--body-file', 'missing']]) {
    const result = await cli([...argv, '--json'], { readFile: () => { throw new Error('SECRET'); } });
    assert.equal(result.code, 2);
    assert.equal(result.calls + result.tokens, 0);
    assert.equal(result.output.length, 1);
    assert.equal(result.output[0].includes('SECRET'), false);
  }
  const fromFile = await cli(['--to', input.to, '--subject', 'x', '--body-file', 'body.txt', '--dry-run', '--json'], { readFile: p => { assert.equal(p, 'body.txt'); return 'ファイル本文'; } });
  assert.equal(fromFile.code, 0);
});

test('SA キー欠落はサーバ経路へ、JSON 破損は設定エラー（秘密を漏らさない）', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmail-draft-test-'));
  try {
    for (const content of [null, '{ "private_key": "SECRET', '{}']) {
      const keyPath = path.join(dir, 'key.json');
      if (content !== null) fs.writeFileSync(keyPath, content);
      const results = await probeScopes({ keyPath, scopes: [GMAIL_COMPOSE_SCOPE], fetchImpl:async()=>Response.json({emailAddress:'seisaku-team@orgiast.jp'}) });
      if (content === null) assert.equal(results[0].ok, true);
      else assert.equal(results[0].errorKind, 'configuration_error');
      assert.equal(JSON.stringify(results).includes('SECRET'), false);
    }
    const result = await cli(['--check', '--json'], { mintToken: async () => { throw Object.assign(new Error('SECRET'), { errorKind: 'configuration_error' }); } });
    assert.equal(result.code, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('API 失敗・例外・不正応答は秘密を表示せず失敗する', async () => {
  for (const fetchImpl of [async () => response({ error: { message: 'SECRET' } }, 403), async () => { throw new Error('SECRET access_token assertion'); }, async () => response({})]) {
    const result = await cli([...args, '--json'], { getToken: async () => 'SECRET', fetchImpl });
    assert.equal(result.code, 1);
    assert.equal(result.output[0].includes('SECRET'), false);
    assert.equal(JSON.parse(result.output[0]).ok, false);
  }
});

test('deleteDraft は compose スコープで DELETE し、204 を成功として返す', async () => {
  const requests = [];
  const result = await deleteDraft({ user: DEFAULT_USER, id: 'draft-123',
    getToken: async options => {
      assert.deepEqual(options, { user: DEFAULT_USER, scope: GMAIL_COMPOSE_SCOPE });
      return 't';
    },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response(null, { status: 204 });
    },
  });
  assert.deepEqual(result, { deleted: true, id: 'draft-123' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts/draft-123');
  assert.equal(requests[0].options.method, 'DELETE');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer t');
  assert.equal(requests[0].options.body, undefined);
});

test('deleteDraft の404は例外ではなく not_found を返す', async () => {
  const result = await deleteDraft({ id: 'missing', getToken: async () => 't',
    fetchImpl: async () => new Response(null, { status: 404 }),
  });
  assert.deepEqual(result, { deleted: false, id: 'missing', errorKind: 'not_found' });
});

test('CLI --delete と作成用引数・check・dry-run は排他で、設定エラー2・無通信', async () => {
  for (const extra of [
    ['--to', input.to], ['--cc', input.to], ['--subject', 'x'], ['--body', 'x'],
    ['--body-file', 'unused'], ['--check'], ['--dry-run'], args,
  ]) {
    const result = await cli(['--delete', 'draft', ...extra, '--json']);
    assert.equal(result.code, 2);
    assert.equal(result.calls + result.tokens, 0);
    assert.equal(result.output.length, 1);
    assert.equal(JSON.parse(result.output[0]).errorKind, 'configuration_error');
  }
});

test('CLI --delete は宛先ガード不要で JSON を1個出し、送信 URL を呼ばない', async () => {
  for (const status of [204, 404]) {
    const requests = [];
    const result = await cli(['--delete', 'draft', '--user', 'shared@orgiast.jp', '--json'], {
      loadLedger: () => { throw new Error('recipient guard must not run'); },
      mintToken: async options => {
        assert.equal(options.user, 'shared@orgiast.jp');
        assert.equal(options.scope, GMAIL_COMPOSE_SCOPE);
        return 't';
      },
      getToken: undefined,
      fetchImpl: async (url, options) => {
        requests.push({ url, method: options.method });
        return new Response(null, { status });
      },
    });
    assert.equal(result.code, 0);
    assert.equal(result.output.length, 1);
    assert.deepEqual(JSON.parse(result.output[0]), {
      action: 'delete', user: 'shared@orgiast.jp', ok: true, deleted: status === 204, id: 'draft',
      ...(status === 404 ? { errorKind: 'not_found' } : {}),
    });
    assert.equal(requests.some(r => r.url.includes('/send')), false);
    assert.deepEqual(requests, [{ url: 'https://gmail.googleapis.com/gmail/v1/users/me/drafts/draft', method: 'DELETE' }]);
  }
});

test('削除の API・認証・通信エラーは秘密を漏らさず例外／CLI終了1になる', async () => {
  for (const [fetchImpl, getToken, kind] of [
    [async () => response({ error: 'SECRET' }, 401), async () => 'SECRET', 'unauthorized'],
    [async () => response({ error: 'SECRET' }, 403), async () => 'SECRET', 'forbidden_no_access'],
    [async () => response({ error: 'SECRET' }, 500), async () => 'SECRET', 'error'],
    [async () => response({}), async () => 'SECRET', 'error'],
    [async () => { throw new Error('SECRET'); }, async () => 'SECRET', 'error'],
    [async () => { assert.fail('fetch after token failure'); }, async () => { throw new Error('SECRET'); }, 'error'],
  ]) {
    await assert.rejects(deleteDraft({ id: 'draft', fetchImpl, getToken }), error => {
      assert.equal(error.errorKind, kind);
      assert.equal(error.message.includes('SECRET'), false);
      return true;
    });
    const result = await cli(['--delete', 'draft', '--json'], { fetchImpl, getToken });
    assert.equal(result.code, 1);
    assert.equal(result.output.length, 1);
    assert.equal(result.output[0].includes('SECRET'), false);
    const report = JSON.parse(result.output[0]);
    assert.equal(report.ok, false);
    assert.equal(report.deleted, false);
    assert.equal(report.id, 'draft');
    assert.equal(report.errorKind, kind);
  }
});

test('削除 ID の欠落・重複・不正なパスは認証前に設定エラーになる', async () => {
  for (const argv of [
    ['--delete'], ['--delete', ''], ['--delete', '../messages/send'],
    ['--delete', '..'], ['--delete', 'draft?alt=media'], ['--delete', 'a', '--delete', 'b'],
  ]) {
    const result = await cli([...argv, '--json']);
    assert.equal(result.code, 2);
    assert.equal(result.calls + result.tokens, 0);
  }
});

test('返信ヘッダと threadId を作成 API に渡す・注入を拒否する', async () => {
  const result = await cli([...args, '--thread-id', 'thread123', '--in-reply-to', '<original@example.com>', '--json'], {
    getToken: async () => 't', fetchImpl: async (_url, options) => {
      if (options.method === 'GET') return response({ messages: [{ payload: { headers: [{ name: 'Message-ID', value: '<original@example.com>' }] } }] });
      const { message } = JSON.parse(options.body);
      assert.equal(message.threadId, 'thread123');
      const raw = Buffer.from(message.raw, 'base64url').toString();
      assert.match(raw, /In-Reply-To: <original@example.com>\r\nReferences: <original@example.com>/);
      return response({ id: 'draft' });
    },
  });
  assert.equal(result.code, 0);
  for (const flags of [['--in-reply-to', '<x@y>\r\nBcc: a@b.com'], ['--thread-id', '../send']]) {
    const bad = await cli([...args, ...flags]);
    assert.equal(bad.code, 2);
    assert.equal(bad.calls + bad.tokens, 0);
  }
});
const draftHeaders = (extra, to = 'Customer <customer@example.com>') => ({ message: { payload: { headers: [
  { name: 'To', value: to }, { name: 'Subject', value: '確認' }, ...extra,
] } } });

test('送信前照合blockはdrafts/sendを呼ばずfindingsを返す', async () => {
  let sends = 0, checked = 0;
  const result = await cli(['--send', 'draft', '--json'], {
    getToken: async () => 'fixture',
    fetchImpl: async url => { if (url.endsWith('/drafts/send')) sends++; return response(draftHeaders([])); },
    preSendCheck: async () => { checked++; return { ok: false, findings: [{ code: 'DONE_REINSTRUCTED', fix: 'その文を削る' }] }; },
  });
  assert.equal(result.code, 2); assert.equal(checked, 1); assert.equal(sends, 0);
  assert.equal(JSON.parse(result.output.at(-1)).errorKind, 'pre_send_reply_blocked');
});
test('既存のブース営業下書きは佐藤さんのCC欠落時に送信を停止する', async () => {
  let calls = 0;
  const result = await cli(['--send', 'draft', '--json'], {
    getToken: async () => 't',
    fetchImpl: async () => { calls++; return response(draftHeaders([{ name: 'Subject', value: '展示会ブースのご提案' }])); },
  });
  assert.equal(result.code, 2);
  assert.equal(calls, 1);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.errorKind, 'booth_cc_missing');
  assert.equal(report.boothCcAdded, 'satou@orgiast.jp');
});

test('既存の請求書下書きは経理CC欠落時に送信を停止する', async () => {
  let calls = 0;
  const result = await cli(['--send', 'draft', '--json'], {
    getToken: async () => 't',
    fetchImpl: async () => { calls++; return response(draftHeaders([{ name: 'Subject', value: '請求書のご送付' }])); },
  });
  assert.equal(result.code, 2);
  assert.equal(calls, 1);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.errorKind, 'invoice_cc_missing');
  assert.equal(report.invoiceCcAdded, 'keiri2@orgiast.jp');
});

test('請求書添付のみの下書きも経理CC欠落時に送信を停止する', async () => {
  const draft = {
    message: {
      payload: {
        headers: [
          { name: 'To', value: 'customer@example.com' },
          { name: 'Subject', value: '資料送付' },
        ],
        parts: [
          { mimeType: 'text/plain', body: { data: Buffer.from('本文').toString('base64url') } },
          { filename: '請求書_202611.pdf', body: { attachmentId: 'att1' } },
        ],
      },
    },
  };
  const result = await cli(['--send', 'draft', '--json'], {
    getToken: async () => 't',
    attachmentDeps: { extractPdf: async () => '御見積書 項目 単価 数量 合計 税込' },
    fetchImpl: async url => response(url.includes('/attachments/') ? { data: Buffer.from('synthetic-pdf').toString('base64url') } : draft),
  });
  assert.equal(result.code, 2);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.errorKind, 'invoice_cc_missing');
  assert.equal(report.invoiceCcAdded, 'keiri2@orgiast.jp');
});
test('--send は秘書の空き日程URLを承認上書きでも送らない', async () => {
  const data = Buffer.from('11月20日 10:00\nhttps://claude-pc.tailc5d751.ts.net/secretary/book').toString('base64url');
  const draft = { message: { threadId: 't', payload: { mimeType: 'text/plain', body: { data }, headers: [{ name: 'To', value: 'customer@example.com' }] } } };
  let calls = 0;
  const blocked = await cli(['--send', 'draft', '--json'], {
    getToken: async () => 't', fetchImpl: async () => { calls++; return response(draft); },
  });
  assert.equal(blocked.code, 2);
  assert.equal(JSON.parse(blocked.output[0]).errorKind, 'secretary_booking_url');
  assert.equal(calls, 1);
  const acked = await cli(['--send', 'draft', '--ack-consistency', '例外', '--json'], {
    getToken: async () => 't', fetchImpl: async () => response(draft),
  });
  assert.equal(acked.code, 2);
  assert.equal(JSON.parse(acked.output[0]).errorKind, 'secretary_booking_url');
  calls = 0;
  const plain = Buffer.from('11月20日 10:00はいかがでしょうか。').toString('base64url');
  const ok = await cli(['--send', 'draft', '--json'], {
    getToken: async () => 't',
    fetchImpl: async () => { calls++; return calls === 1 ? response({ message: { threadId: 't', payload: { mimeType: 'text/plain', body: { data: plain }, headers: [{ name: 'To', value: 'customer@example.com' }] } } }) : response({ id: 'sent', threadId: 'thread' }); },
  });
  assert.equal(ok.code, 0);
});
test('整合性 block は送信せず、ack 理由がある時だけ ledger に残して送る', async () => {
  const blocked = await cli(['--send','draft','--json'], { inspectDraft: async()=>({ok:false,findings:[{severity:'block'}],llm:{}}), getToken:async()=> 't', fetchImpl:async()=>response(draftHeaders([])) });
  assert.equal(blocked.code,2); assert.equal(blocked.calls,0);
  const ledger=[]; let calls=0;
  const acked = await cli(['--send','draft','--ack-consistency','緊急対応','--json'], { inspectDraft: async()=>({ok:false,findings:[{severity:'block'}],llm:{}}), appendLedger:(_p,s)=>ledger.push(s), getToken:async()=> 't', fetchImpl:async()=>{calls++; return calls===1?response(draftHeaders([])):response({id:'sent',threadId:'thread'})} });
  assert.equal(acked.code,0); assert.match(ledger[0],/緊急対応/u);
});
test('X-Orgiast-Forward ありは整合性チェックを呼ばずに送る', async () => {
  let inspected = 0; let calls = 0;
  const result = await cli(['--send', 'draft', '--json'], {
    inspectDraft: async () => { inspected++; return { ok: false, findings: [{ severity: 'block' }], llm: {} }; },
    getToken: async () => 't', fetchImpl: async () => ++calls === 1
      ? response(draftHeaders([{ name: 'X-Orgiast-Forward', value: 'msg_123' }]))
      : response({ id: 'sent', threadId: 'thread' }),
  });
  assert.equal(result.code, 0); assert.equal(inspected, 0); assert.equal(calls, 2);
  assert.equal(JSON.parse(result.output[0]).consistency, 'skipped_forward');
});
test('X-Orgiast-Forward なしは従来どおり整合性チェックを呼ぶ', async () => {
  let inspected = 0;
  const result = await cli(['--send', 'draft', '--json'], {
    inspectDraft: async () => { inspected++; return { ok: false, findings: [{ severity: 'block' }], llm: {} }; },
    readState: () => { throw new Error('no cache'); },
    getToken: async () => 't', fetchImpl: async () => response(draftHeaders([])),
  });
  assert.equal(result.code, 2); assert.equal(inspected, 1);
  assert.equal(JSON.parse(result.output[0]).errorKind, 'consistency_block');
});
test('送信は指定アカウントの下書きを取得後 compose で送信し JSON を返す', async () => {
  const requests = [];
  const scopes = [];
  const result = await cli(['--send', 'draft-123', '--user', 'shared@orgiast.jp', '--json'], {
    skipContextCheck: true,
    getToken: async options => {
      scopes.push(options.scope);
      assert.equal(options.user, 'shared@orgiast.jp');
      return 't';
    },
    fetchImpl: async (url, options) => {
      requests.push(url);
      if (requests.length === 1) { assert.match(url, /drafts\/draft-123\?format=full$/); return response(draftHeaders([])); }
      assert.match(url, /drafts\/send$/);
      assert.equal(options.method, 'POST');
      assert.deepEqual(JSON.parse(options.body), { id: 'draft-123' });
      return response({ id: 'sent', threadId: 'thread' });
    },
  });
  assert.equal(result.code, 0);
  assert.equal(requests.length, 2);
  // readonly + compose（draft取得）+ compose（draftBody/整合性チェック）
  assert.equal(scopes[0], 'https://www.googleapis.com/auth/gmail.readonly');
  assert.ok(scopes.slice(1).every(s => s === 'https://www.googleapis.com/auth/gmail.compose'));
  assert.deepEqual(JSON.parse(result.output[0]), { action: 'send', user: 'shared@orgiast.jp', ok: true, cleanup: { ok: true }, sentMessageId: 'sent', threadId: 'thread', to: 'Customer <customer@example.com>', subject: '確認' });
});
test('送信前に To/Cc/Bcc の内部宛を拒否する（表示名・大小文字・台帳アドレス）', async () => {
  for (const name of ['To', 'cC', 'BCC']) {
    for (const value of ['Staff <STAFF@ORGIAST.JP>', 'staff@gmail.com']) {
      let calls = 0;
      const result = await cli(['--send', 'draft', '--json'], { getToken: async () => 't', fetchImpl: async () => {
        calls++; return response(draftHeaders([{ name, value }], name.toLowerCase() === 'to' ? value : 'staff@orgiast.jp'));
      } });
      assert.equal(result.code, 3);
      assert.equal(calls, 1);
      assert.equal(JSON.parse(result.output[0]).errorKind, 'internal_recipient');
    }
  }
});
test('送信前の再検査は外部 To + 内部 Cc を許可する', async () => {
  let calls = 0;
  const result = await cli(['--send', 'draft', '--json'], { getToken: async () => 't', fetchImpl: async () => {
    calls++;
    return calls === 1 ? response(draftHeaders([{ name: 'Cc', value: 'staff@orgiast.jp' }])) : response({ id: 'sent', threadId: 'thread' });
  } });
  assert.equal(result.code, 0);
  assert.equal(calls, 2);
});
test('送信前の再検査は外部 To + 内部 Bcc と、外部・内部混在 To を許可する', async () => {
  for (const headers of [
    [{ name: 'Bcc', value: 'staff@gmail.com' }],
    [{ name: 'To', value: 'customer@example.com, staff@orgiast.jp' }],
  ]) {
    let calls = 0;
    const result = await cli(['--send', 'draft', '--json'], { getToken: async () => 't', fetchImpl: async () => {
      calls++;
      return calls === 1 ? response(draftHeaders(headers)) : response({ id: 'sent', threadId: 'thread' });
    } });
    assert.equal(result.code, 0);
    assert.equal(calls, 2);
  }
});
test('送信前の再検査は内部 To + 外部 Cc を拒否する', async () => {
  let calls = 0;
  const result = await cli(['--send', 'draft', '--json'], { getToken: async () => 't', fetchImpl: async () => {
    calls++;
    return response(draftHeaders([{ name: 'Cc', value: 'customer@example.com' }], 'staff@orgiast.jp'));
  } });
  assert.equal(result.code, 3);
  assert.equal(calls, 1);
});
test('X-Orgiast-Forward 付き下書きだけ内部宛へ送信できる', async () => {
  let calls = 0;
  const result = await cli(['--send', 'draft', '--json'], { getToken: async () => 't', fetchImpl: async () => {
    calls++;
    return calls === 1 ? response(draftHeaders([{ name: 'To', value: 'staff@orgiast.jp' }, { name: 'X-Orgiast-Forward', value: 'msg_123' }])) : response({ id: 'sent', threadId: 'thread' });
  } });
  assert.equal(result.code, 0);
  assert.equal(calls, 2);
});
test('送信引数の不正・競合は無通信、宛先不明・取得失敗では送らない', async () => {
  for (const flags of [['--send'], ['--send', '../send'], ['--send', 'd', '--delete', 'd'], ['--send', 'd', '--check'], ['--send', 'd', '--dry-run'], ['--send', 'd', ...args], ['--send', 'd', '--thread-id', 't']]) {
    const result = await cli([...flags, '--json']);
    assert.equal(result.code, 2);
    assert.equal(result.calls + result.tokens, 0);
  }
  for (const resp of [() => response({}, 404), () => response({}), () => response({ message: { payload: { headers: [] } } })]) {
    let calls = 0;
    const result = await cli(['--send', 'd', '--json'], { getToken: async () => 't', fetchImpl: async () => { calls++; return resp(); } });
    assert.equal(result.code, 1);
    assert.equal(calls, 1);
  }
});
test('送信 API の失敗は再試行せず秘密を出さない', async () => {
  let calls = 0;
  const result = await cli(['--send', 'd', '--json'], { getToken: async () => 'SECRET', fetchImpl: async () => {
    calls++; return calls === 1 ? response(draftHeaders([])) : response({ error: 'SECRET' }, 403);
  } });
  assert.equal(result.code, 1);
  assert.equal(calls, 2);
  assert.equal(result.output[0].includes('SECRET'), false);
});

test('正当な仕事が通る: gmail-draft は別本文の2通目を許可し、同文は理由なしで exit 4', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gmail-dedupe-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const ledgerFile = path.join(home, '.claude', 'send-ledger.jsonl');
  let calls = 0;
  const send = (id, text, ...flags) => cli(['--send', id, '--json', ...flags], {
    home, acquireDedupe: undefined, getToken: async () => 't', fetchImpl: async url => {
      if (url.endsWith('/drafts/send')) { calls++; return response({ id: 'sent', threadId: 'thread' }); }
      const draft = draftHeaders([]);
      Object.assign(draft.message.payload, { mimeType: 'text/plain', body: { data: Buffer.from(text).toString('base64url') } });
      return response(draft);
    },
  });
  assert.equal((await send('first', '資料をお送りします。')).code, 0);
  const followup = '追加で会場の地図をお送りします。';
  assert.equal((await send('second', followup)).code, 0);
  const duplicate = await send('third', followup);
  assert.equal(duplicate.code, 4);
  assert.equal(calls, 2);
  assert.match(JSON.parse(duplicate.output[0]).error, /同じ宛先へ同じ本文を/u);
  const allowed = await send('third', followup, '--allow-repeat', '訂正版');
  assert.equal(allowed.code, 0);
  assert.equal(JSON.parse(fs.readFileSync(ledgerFile, 'utf8').trim().split(/\r?\n/u).at(-1)).allowRepeatReason, '訂正版');
});

test('--send の getLatest は DRAFT メッセージを最新履歴から除外し、threadId 無し時の検索クエリに -in:drafts を指定する', async () => {
  let capturedLatest = null, finalReadAt;
  let searchedUrl = null;
  const result = await cli(['--send', 'draft-123', '--json'], {
    skipContextCheck: false,
    getToken: async () => 't',
    inspectDraft: async () => ({ ok: true, findings: [] }),
    assertContextApproved: async (opts) => {
      capturedLatest = await opts.getLatest();
      return { checkedAt: '2026-11-27T10:00:00Z' };
    },
    consistencyCheck: async input => {
      finalReadAt = input.draftReadAt;
      return { ok: true };
    },
    fetchImpl: async (url) => {
      if (url.includes('/drafts/draft-123')) {
        return response({
          message: {
            payload: {
              headers: [
                { name: 'To', value: 'customer@example.com' },
                { name: 'Subject', value: '確認' },
              ],
            },
          },
        });
      }
      if (url.includes('/messages?q=')) {
        searchedUrl = url;
        return response({ messages: [{ id: 'msg-1', threadId: 'thread-99' }] });
      }
      if (url.includes('/threads/thread-99')) {
        return response({
          messages: [
            { id: 'msg-1', internalDate: '1700000000000', labelIds: ['INBOX'] },
            { id: 'msg-draft', internalDate: '1800000000000', labelIds: ['DRAFT'] },
          ],
        });
      }
      if (url.includes('/drafts/send')) {
        return response({ id: 'sent-1', threadId: 'thread-99' });
      }
      return response({});
    },
  });
  assert.equal(result.code, 0);
  assert.equal(finalReadAt, '2026-11-27T10:00:00Z');
  assert.ok(searchedUrl.includes(encodeURIComponent('(from:customer@example.com OR to:customer@example.com) -in:drafts')));
  assert.deepEqual(capturedLatest, { id: 'msg-1', at: new Date(1700000000000).toISOString() });
});

test('--send の履歴承認不足は理由と確認コマンドを返し、送信しない', async () => {
  const requests = [];
  const message = '送信前の履歴整合性チェックが必要です: 承認マーカーがありません\n実行: node tools/send-context-check.mjs --channel gmail';
  const result = await cli(['--send', 'draft-123', '--json'], {
    skipContextCheck: false,
    getToken: async () => 't',
    assertContextApproved: async () => {
      throw Object.assign(new Error(message), { code: 'SEND_CONTEXT_REQUIRED' });
    },
    fetchImpl: async (url) => {
      requests.push(url);
      if (url.includes('/drafts/draft-123?format=full')) return response({
        message: {
          threadId: 'thread-99',
          payload: { headers: [{ name: 'To', value: 'customer@example.com' }] },
        },
      });
      throw new Error(`unexpected fetch: ${url}`);
    },
  });
  assert.equal(result.code, 2);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.errorKind, 'send_context_required');
  assert.equal(report.error, message);
  assert.match(report.error, /send-context-check/u);
  assert.equal(requests.some(url => url.includes('/drafts/send')), false);
});

test('--send の履歴チェック対象スレッドを特定できない場合は送信しない', async () => {
  const requests = [];
  const result = await cli(['--send', 'draft-123', '--json'], {
    skipContextCheck: false,
    getToken: async () => 't',
    fetchImpl: async (url) => {
      requests.push(url);
      if (url.includes('/drafts/draft-123?format=full')) return response({
        message: { payload: { headers: [{ name: 'Subject', value: '宛先なし' }] } },
      });
      throw new Error(`unexpected fetch: ${url}`);
    },
  });
  assert.equal(result.code, 2);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.errorKind, 'send_context_required');
  assert.match(report.error, /対象スレッドを特定できません/u);
  assert.equal(requests.some(url => url.includes('/drafts/send')), false);
});

const replyMessage = (id, subject, references, labelIds = []) => ({ labelIds, payload: { headers: [
  { name: 'message-id', value: id }, { name: 'sUbJeCt', value: subject },
  ...(references ? [{ name: 'References', value: references }] : []),
] } });

test('スレッド取得で最後の非 DRAFT へ返信し、References と件名を引き継ぐ', async () => {
  for (const trailingDraft of [false, true]) {
    for (const subject of ['日程調整', 'Re: 日程調整', 're: 日程調整']) {
      for (const explicit of [false, true]) {
        const requests = [];
        const scopes = [];
        const messages = [replyMessage('<old@example.com>', '古い件名'),
          replyMessage('<parent@example.com>', subject, '<root@example.com> <old@example.com>')];
        if (trailingDraft) messages.push(replyMessage('<draft@example.com>', '下書き', '', ['DRAFT']));
        const result = await cli(['--to', input.to, '--body', input.body, '--thread-id', 'thread123', '--json',
          ...(explicit ? ['--subject', '指定件名'] : [])], {
          getToken: async options => { scopes.push(options.scope); assert.equal(options.user, DEFAULT_USER); return 't'; },
          fetchImpl: async (url, options) => {
            requests.push(url);
            if (requests.length === 1) {
              const parsed = new URL(url);
              assert.equal(parsed.pathname, '/gmail/v1/users/me/threads/thread123');
              assert.equal(parsed.searchParams.get('format'), 'metadata');
              assert.deepEqual(parsed.searchParams.getAll('metadataHeaders'), ['Message-ID', 'References', 'Subject']);
              assert.equal(options.method, 'GET');
              assert.equal(options.headers.Authorization, 'Bearer t');
              return response({ messages });
            }
            assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts');
            const { message } = JSON.parse(options.body);
            assert.equal(message.threadId, 'thread123');
            const raw = Buffer.from(message.raw, 'base64url').toString();
            assert.ok(raw.includes('In-Reply-To: <parent@example.com>\r\n'));
            assert.ok(raw.includes('References: <root@example.com> <old@example.com> <parent@example.com>\r\n'));
            const decodedSubject = [...raw.matchAll(/=\?UTF-8\?B\?([^?]*)\?=/gu)].map(m => Buffer.from(m[1], 'base64').toString()).join('');
            assert.equal(decodedSubject, explicit ? '指定件名' : /^re:/i.test(subject) ? subject : `Re: ${subject}`);
            return response({ id: 'draft' });
          },
        });
        assert.equal(result.code, 0);
        assert.equal(requests.length, 2);
        assert.deepEqual(scopes, ['https://www.googleapis.com/auth/gmail.readonly', GMAIL_COMPOSE_SCOPE]);
      }
    }
  }
});

test('thread-id の dry-run は認証・APIなしで予定ヘッダを表示する', async () => {
  for (const json of [false, true]) {
    const result = await cli(['--to', input.to, '--body', input.body, '--thread-id', 'thread123', '--dry-run', ...(json ? ['--json'] : [])]);
    assert.equal(result.code, 0);
    assert.equal(result.calls + result.tokens, 0);
    const report = json ? JSON.parse(result.output[0]) : { headers: result.output[0] };
    assert.ok(report.headers.includes('In-Reply-To: (取得予定)'));
    assert.ok(report.headers.includes('References:'));
    assert.ok(result.output[0].includes('thread123'));
    if (json) assert.equal(report.threadId, 'thread123');
  }
});

test('thread-id なしは取得を行わず従来と同一の MIME を POST する', async () => {
  let calls = 0;
  const result = await cli([...args, '--json'], {
    getToken: async () => 't', fetchImpl: async (url, options) => {
      calls++;
      assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts');
      assert.deepEqual(JSON.parse(options.body), { message: { raw: buildRawMessage(input) } });
      return response({ id: 'draft' });
    },
  });
  assert.equal(result.code, 0);
  assert.equal(calls, 1);
});

test('スレッド返信も内部宛は認証前に停止する', async () => {
  const result = await cli(['--to', 'staff@orgiast.jp', '--body', '本文', '--thread-id', 'thread123']);
  assert.equal(result.code, 3);
  assert.equal(result.calls + result.tokens, 0);
});

test('--send は messages.list と threads.get に readonly スコープのトークンを使い、drafts 操作に compose スコープを使う', async () => {
  const scopes = [];
  const requests = [];
  const result = await cli(['--send', 'draft-123', '--json'], {
    skipContextCheck: false,
    getToken: async ({ scope }) => {
      scopes.push(scope);
      return `token-${scope}`;
    },
    inspectDraft: async () => ({ ok: true, findings: [] }),
    assertContextApproved: async (opts) => {
      await opts.getLatest();
    },
    fetchImpl: async (url) => {
      requests.push(url);
      if (url.includes('/drafts/draft-123?format=full')) {
        return response({
          message: {
            payload: {
              headers: [
                { name: 'To', value: 'customer@example.com' },
                { name: 'Subject', value: '確認' },
              ],
            },
          },
        });
      }
      if (url.includes('/messages?q=')) {
        return response({ messages: [{ id: 'msg-1', threadId: 'thread-99' }] });
      }
      if (url.includes('/threads/thread-99')) {
        return response({
          messages: [
            { id: 'msg-1', internalDate: '1700000000000', labelIds: ['INBOX'] },
          ],
        });
      }
      if (url.includes('/drafts/send')) {
        return response({ id: 'sent-1', threadId: 'thread-99' });
      }
      return response({});
    },
  });
  assert.equal(result.code, 0);
  // getToken は readonly → compose（draft取得）→ compose（draftBody）の順
  assert.equal(scopes[0], 'https://www.googleapis.com/auth/gmail.readonly');
  assert.ok(scopes.slice(1).every(s => s === 'https://www.googleapis.com/auth/gmail.compose'));
  // messages.list と threads.get は readonly トークン
  const readUrls = requests.filter(u => u.includes('/messages?q=') || u.includes('/threads/'));
  assert.ok(readUrls.length >= 2);
  // drafts 操作は compose トークン
  const composeUrls = requests.filter(u => u.includes('/drafts/'));
  assert.ok(composeUrls.length >= 2);
});

test('--send の getLatest が threads.get 403 で httpStatus を含むエラーを投げる', async () => {
  const result = await cli(['--send', 'draft-123', '--json'], {
    skipContextCheck: false,
    getToken: async () => 't',
    inspectDraft: async () => ({ ok: true, findings: [] }),
    assertContextApproved: async (opts) => {
      try {
        await opts.getLatest();
        assert.fail('should have thrown');
      } catch (e) {
        assert.equal(e.httpStatus, 403);
        assert.match(e.message, /threads.get 403/u);
        throw e;
      }
    },
    fetchImpl: async (url) => {
      if (url.includes('/drafts/draft-123')) {
        return response({
          message: {
            payload: {
              headers: [
                { name: 'To', value: 'customer@example.com' },
                { name: 'Subject', value: '確認' },
              ],
            },
          },
        });
      }
      if (url.includes('/messages?q=')) {
        return response({ messages: [{ id: 'msg-1', threadId: 'thread-99' }] });
      }
      if (url.includes('/threads/thread-99')) {
        return new Response(JSON.stringify({ error: 'insufficient permissions' }), { status: 403 });
      }
      return response({});
    },
  });
  assert.equal(result.code, 1);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.ok, false);
  assert.match(report.error, /（HTTP 403）$/u);
  assert.equal(report.detail, 'threads.get 403');
});

test('--send は compose トークンで threads.get を呼ばず、readonly トークンで呼ぶ', async () => {
  const composeTokenCalls = [];
  const readonlyTokenCalls = [];
  const result = await cli(['--send', 'draft-123', '--json'], {
    skipContextCheck: false,
    getToken: async ({ scope }) => {
      if (scope === 'https://www.googleapis.com/auth/gmail.compose') return 'compose-token';
      if (scope === 'https://www.googleapis.com/auth/gmail.readonly') return 'readonly-token';
      return 'other-token';
    },
    inspectDraft: async () => ({ ok: true, findings: [] }),
    assertContextApproved: async (opts) => {
      await opts.getLatest();
    },
    fetchImpl: async (url, options) => {
      const auth = options?.headers?.Authorization;
      if (url.includes('/drafts/draft-123?format=full')) {
        assert.equal(auth, 'Bearer compose-token');
        composeTokenCalls.push(url);
        return response({
          message: {
            payload: {
              headers: [
                { name: 'To', value: 'customer@example.com' },
                { name: 'Subject', value: '確認' },
              ],
            },
          },
        });
      }
      if (url.includes('/messages?q=')) {
        assert.equal(auth, 'Bearer readonly-token');
        readonlyTokenCalls.push(url);
        return response({ messages: [{ id: 'msg-1', threadId: 'thread-99' }] });
      }
      if (url.includes('/threads/thread-99')) {
        assert.equal(auth, 'Bearer readonly-token');
        readonlyTokenCalls.push(url);
        return response({
          messages: [
            { id: 'msg-1', internalDate: '1700000000000', labelIds: ['INBOX'] },
          ],
        });
      }
      if (url.includes('/drafts/send')) {
        assert.equal(auth, 'Bearer compose-token');
        composeTokenCalls.push(url);
        return response({ id: 'sent-1', threadId: 'thread-99' });
      }
      return response({});
    },
  });
  assert.equal(result.code, 0);
  assert.ok(composeTokenCalls.length >= 2);
  assert.ok(readonlyTokenCalls.length >= 2);
});

test('--from 指定時は From ヘッダがエイリアス・DWD sub は --user のまま（dry-run）', async () => {
  const result = await cli(['--to', 'customer@example.com', '--subject', 'test', '--body', 'test', '--from', 'keiri2@orgiast.jp', '--dry-run', '--json']);
  assert.equal(result.code, 0);
  assert.equal(result.calls + result.tokens, 0);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.user, DEFAULT_USER);
  assert.equal(report.from, 'keiri2@orgiast.jp');
  assert.match(report.headers, /From: keiri2@orgiast\.jp/u);
});

test('--from 未指定時は従来どおり JSON に from を追加しない（回帰）', async () => {
  const result = await cli([...args, '--dry-run', '--json']);
  assert.equal(result.code, 0);
  assert.equal(result.calls + result.tokens, 0);
  const report = JSON.parse(result.output[0]);
  assert.equal(report.user, DEFAULT_USER);
  assert.equal(Object.hasOwn(report, 'from'), false);
  assert.ok(report.headers.includes(`From: ${DEFAULT_USER}`));
});

test('--from の社外ドメイン・複数アドレスは configError で無通信', async () => {
  for (const fromValue of ['a@gmail.com', 'a@example.com', 'keiri2@orgiast.jp,other@orgiast.jp']) {
    const result = await cli(['--to', 'customer@example.com', '--subject', 'test', '--body', 'test', '--from', fromValue, '--dry-run', '--json']);
    assert.equal(result.code, 2);
    assert.equal(JSON.parse(result.output[0]).errorKind, 'configuration_error');
    assert.equal(result.calls + result.tokens, 0);
  }
});

test('返信先なし・Message-ID 欠落・ヘッダ注入・取得失敗なら下書きを作らない', async () => {
  for (const [thread, status] of [
    [{ messages: [] }, 200],
    [{ messages: [replyMessage('<draft@example.com>', '件名', '', ['DRAFT'])] }, 200],
    [{ messages: [{ payload: { headers: [] } }] }, 200],
    [{ messages: [replyMessage('<parent@example.com>', '件名', '<root@example.com>\r\nBcc: evil@example.com')] }, 200],
    [{ messages: [replyMessage('<parent@example.com>\r\nBcc: evil@example.com', '件名')] }, 200],
    [{ error: 'SECRET' }, 403],
  ]) {
    let calls = 0;
    const result = await cli(['--to', input.to, '--body', input.body, '--thread-id', 'thread123', '--json'], {
      getToken: async () => 't', fetchImpl: async () => { calls++; return response(thread, status); },
    });
    assert.notEqual(result.code, 0);
    assert.equal(calls, 1);
    assert.equal(result.output[0].includes('SECRET'), false);
  }
});

test('送信前ガード: 人へ作業を戻す文面は止める', () => {
  assert.throws(
    () => assertGmailBodySendable(withTema('くらしのマーケットの仮押さえ先の確認をお願いします。'), { env: {} }),
    (error) => error.code === 'HANDBACK_BLOCKED',
  );
  assert.equal(assertGmailBodySendable('西林様へ送り先確認のメールを送済みです。', { env: {} }), '西林様へ送り先確認のメールを送済みです。');
});

test('送信前ガード: HUMAN-ONLY タグ付きは通るが、タグを外すまで送れない', () => {
  const body = withTema('[HUMAN-ONLY: 現地作業] 11/29 9:00に現場で鍵の受け取りをお願いします。');
  assert.throws(
    () => assertGmailBodySendable(body, { env: {} }),
    (error) => error.code === 'HANDBACK_TAG_UNSTRIPPED' && error.stripped.includes('現場で鍵の受け取り'),
  );
  const plain = assertGmailBodySendable('担当の金が11/29 9:00に現場で鍵を受け取ります。', { env: {} });
  assert.equal(plain, '担当の金が11/29 9:00に現場で鍵を受け取ります。');
});

test('送信前ガード: ORGIAST_HANDBACK_GUARD=0 で無効', () => {
  assert.equal(
    assertGmailBodySendable('確認をお願いします', { env: { ORGIAST_HANDBACK_GUARD: '0' } }),
    '確認をお願いします',
  );
});

test('update は body-file・指定user・宛先・件名・CCをPUTで置換し送信しない', async () => {
  const requests = [];
  const result = await cli(['--update', 'r-draft', '--to', 'customer@example.com', '--cc', 'copy@example.com', '--subject', '展示会ブースの確認', '--body-file', 'body.txt', '--user', 'shared@orgiast.jp', '--json'], {
    readFile: p => { assert.equal(p, 'body.txt'); return '新しい本文\n末尾\n'; },
    getToken: async ({ user, scope }) => { assert.equal(user, 'shared@orgiast.jp'); assert.equal(scope, GMAIL_COMPOSE_SCOPE); return 't'; },
    fetchImpl: async (url, options) => {
      requests.push([url, options.method]);
      const mime = Buffer.from(JSON.parse(options.body).message.raw, 'base64url').toString();
      assert.match(mime, /From: shared@orgiast.jp/);
      assert.match(mime, /To: customer@example.com/);
      assert.match(mime, /Cc: copy@example.com, satou@orgiast.jp/);
      assert.equal(Buffer.from(mime.split('\r\n\r\n')[1], 'base64').toString(), '新しい本文\r\n末尾\r\n');
      const words = [...mime.matchAll(/=\?UTF-8\?B\?([^?]*)\?=/gu)];
      assert.equal(words.map(m => Buffer.from(m[1], 'base64').toString()).join(''), '展示会ブースの確認');
      return response({ id: 'r-draft', message: { id: 'new-message', threadId: 'thread' } });
    },
  });
  assert.equal(result.code, 0);
  assert.deepEqual(requests, [['https://gmail.googleapis.com/gmail/v1/users/me/drafts/r-draft', 'PUT']]);
  const { recipientHistory, outboundPremise, ...report } = JSON.parse(result.output[0]);
  assert.equal(recipientHistory.decision, 'pass');
  assert.equal(outboundPremise.decision, 'pass');
  assert.deepEqual(report, { action: 'update-draft', user: 'shared@orgiast.jp', ok: true, boothCcAdded: 'satou@orgiast.jp', id: 'r-draft', messageId: 'new-message', threadId: 'thread' });
});

test('update は内部宛と差し戻し本文とHUMAN-ONLYタグを認証前に拒否', async () => {
  for (const [to, body, code] of [['staff@orgiast.jp', '本文', 3], [input.to, '確認してください', 4], [input.to, '[HUMAN-ONLY: 現地作業] 本文', 4]]) {
    const result = await cli(['--update', 'r-draft', '--to', to, '--subject', '件名', '--body', body, '--json'], { env: {} });
    assert.equal(result.code, code);
    assert.equal(result.calls + result.tokens, 0);
  }
});

test('update は不正ID・操作混在・必須引数不足を無通信で拒否', async () => {
  for (const argv of [
    ['--update', '../draft', ...args], ['--update', '', ...args], ['--update'],
    ...['--send', '--delete', '--forward'].map(flag => ['--update', 'd', flag, 'other', ...args]),
    ['--update', 'd', '--check', ...args], ['--update', 'd', '--to', input.to, '--body', '本文'],
    ['--update', 'd', '--subject', '件名', '--body', '本文'], ['--update', 'd', ...args, '--body-file', 'x'],
  ]) {
    const result = await cli([...argv, '--json']);
    assert.equal(result.code, 2, JSON.stringify(argv));
    assert.equal(result.calls + result.tokens, 0);
  }
  for (const id of [undefined, null, '', '../draft', 'a?x=1']) assert.throws(() => updateDraft({ id }), /設定/);
});

test('update dry-run は無通信で置換予定を返す', async () => {
  const result = await cli(['--update', 'r-draft', ...args, '--dry-run', '--json']);
  assert.equal(result.code, 0);
  assert.equal(result.calls + result.tokens, 0);
  assert.ok(JSON.parse(result.output[0]).raw);
});

test('update のAPI失敗は作成へ切り替えず既存エラー分類を保つ', async () => {
  for (const [status, kind] of [[401, 'unauthorized'], [403, 'forbidden_no_access'], [404, 'error'], [500, 'error']]) {
    let count = 0;
    const result = await cli(['--update', 'r-draft', ...args, '--json'], {
      getToken: async () => 't', fetchImpl: async (_url, options) => { count++; assert.equal(options.method, 'PUT'); return response({ error: 'SECRET' }, status); },
    });
    assert.equal(result.code, 1); assert.equal(count, 1);
    assert.equal(JSON.parse(result.output[0]).errorKind, kind);
    assert.ok(!result.output[0].includes('SECRET'));
  }
});

test('認証はリレー優先、未配備はGWS、鍵ありは従来JWTを維持', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmail-draft-relay-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keyPath = path.join(dir, 'key.json'), statePath = path.join(dir, 'relay.json');
  const options = { user: DEFAULT_USER, scope: GMAIL_COMPOSE_SCOPE, keyPath, statePath };
  assert.equal(await mintDwdToken({ ...options, fetchImpl: () => assert.fail('通信禁止') }), 'orgiast-server-side-gws');
  const webAppUrl = `https://script.google.com/macros/s/${randomUUID()}/exec`;
  fs.writeFileSync(statePath, JSON.stringify({ user: DEFAULT_USER, secret: 'fixture-secret', webAppUrl }));
  const previous = process.env.GOOGLE_SA_KEY;
  delete process.env.GOOGLE_SA_KEY;
  try {
    assert.equal(await mintDwdToken({ ...options, fetchImpl: async (url, init) => {
      assert.equal(url, webAppUrl); assert.equal(init.method, 'POST');
      return response({ ok: true, user: DEFAULT_USER, accessToken: 'relay-token', expiresInSec: 300 });
    } }), 'relay-token');
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    fs.writeFileSync(keyPath, JSON.stringify({ client_email: 'sa@example.com', private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }) }));
    assert.equal(await mintDwdToken({ ...options, fetchImpl: async (url, init) => {
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      const jwt = new URLSearchParams(init.body).get('assertion');
      const claims = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url'));
      assert.equal(claims.sub, DEFAULT_USER); assert.equal(claims.scope, GMAIL_COMPOSE_SCOPE);
      return response({ access_token: 'dwd-token' });
    } }), 'dwd-token');
  } finally { if (previous === undefined) delete process.env.GOOGLE_SA_KEY; else process.env.GOOGLE_SA_KEY = previous; }
});

test('--send は社外顧客への質問を差し戻しと誤検知しない', async () => {
  const draft = {
    message: {
      payload: {
        headers: [
          { name: 'To', value: 'customer@example.com' },
          { name: 'Subject', value: '日程の確認' },
        ],
        body: { data: Buffer.from('ご都合を教えていただけますでしょうか。').toString('base64url') },
      },
    },
  };
  const result = await cli(['--send', 'draft-external', '--json'], {
    fetchImpl: async (url, options = {}) => {
      if (url.includes('/drafts/draft-external?format=full')) return response(draft);
      if (url.endsWith('/drafts/send')) return response({ id: 'sent-external', threadId: 'thread-external' });
      throw new Error(`unexpected fetch: ${url} ${options.method ?? 'GET'}`);
    },
    getToken: async () => 'token',
  });
  assert.equal(result.code, 0);
  assert.equal(JSON.parse(result.output.at(-1)).sentMessageId, 'sent-external');
});

test('社外宛の履歴と前提を確認してから drafts/send を呼ぶ', async () => {
  const urls = [];
  const pass = async () => ({ decision: 'pass' });
  const block = async () => ({ decision: 'block', reason: '要修正' });
  const options = {
    id: 'draft', ledger, getToken: async () => 'mock', consistencyCheck: pass, cleanup: pass,
    draft: { message: { payload: { headers: [{ name: 'To', value: input.to }], body: { data: Buffer.from(input.body).toString('base64url') } } } },
    acquireDedupe: async () => ({ recordSuccess() {}, release() {} }),
    fetchImpl: async url => { urls.push(url); return response({ id: 'sent', threadId: 't' }); },
    recipientHistoryCheck: pass, premiseCheck: pass,
  };
  await assert.rejects(sendDraft({ ...options, recipientHistoryCheck: block }), { errorKind: 'recipient_history', message: '要修正' });
  await assert.rejects(sendDraft({ ...options, premiseCheck: block }), { errorKind: 'outbound_premise' });
  assert.deepEqual(urls, []);
  await sendDraft(options);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /drafts\/send$/);
});

test('作成・更新・dry-run は警告して両結果を JSON に残す', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'history-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const op of [[], ['--update', 'draft'], ['--dry-run']]) {
    const warnings = [];
    const r = await cli([...op, ...args, '--json'], { home, stderr: s => warnings.push(s),
      getToken: async () => 'mock', fetchImpl: async () => response({ id: 'draft' }),
      searchImpl: async () => { throw Error('offline'); },
    });
    assert.equal(r.code, 0, r.output.join());
    const report = JSON.parse(r.output[0]);
    assert.equal(report.recipientHistory.decision, 'block');
    assert.equal(report.outboundPremise.decision, 'pass');
    assert.match(warnings[0], /⚠ 送信時に止まります/);
  }
});

test('dry-run は出典をすべて読み込み、例外の理由を別々に記録する', async () => {
  const ackRecipient = '相手先の指定で共通窓口へ連絡します';
  const ackPremise = '先ほどお客様から電話で確認しました';
  const r = await cli(['--to', 'info@kinotec.example', '--body', '別日でも可能です。', '--subject', '日程',
    '--premise-source', 'first', '--premise-source', 'second', '--ack-recipient', ackRecipient,
    '--ack-premise', ackPremise, '--dry-run', '--json'], {
    searchImpl: async () => ({ messages: [{ from: '木下 <kinoshita@kinotec.example>' }] }),
    readFile: file => file + 'の本文',
    judge: async (_, __, prompt) => JSON.stringify({ verdict: /firstの本文.*secondの本文/s.test(prompt) ? 'STOP' : 'PASS' }),
  });
  assert.equal(r.code, 0);
  const report = JSON.parse(r.output[0]);
  assert.equal(report.recipientHistory.acknowledged, ackRecipient);
  assert.equal(report.outboundPremise.acknowledged, ackPremise);
});
