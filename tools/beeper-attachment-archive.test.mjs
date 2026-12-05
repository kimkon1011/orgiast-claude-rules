import test from 'node:test';
import assert from 'node:assert/strict';
import { attachmentKey, isInvoiceCandidate, isLikelyMissingAttachment, recordInvoiceCandidate, runArchive } from './beeper-attachment-archive.mjs';

test('marks explicit invoice text and a contextual follow-up with no attachment', () => {
  assert.equal(isLikelyMissingAttachment({ text: 'こないだの請求書です', attachments: [] }), true);
  assert.equal(isLikelyMissingAttachment({ text: 'このぶんです', attachments: [] }, [{ text: '請求書の件です' }]), true);
  assert.equal(isLikelyMissingAttachment({ text: '今日は晴れです', attachments: [] }, [{ text: '請求書の件です' }]), false);
  assert.equal(isLikelyMissingAttachment({ text: '請求書です', attachments: [{ fileName: 'invoice.pdf' }] }), false);
});

test('invoice matching is based on explicit text/name signals, not guessed content', () => {
  assert.equal(isInvoiceCandidate({ fileName: 'invoice.pdf' }), true);
  assert.equal(isInvoiceCandidate({ fileName: 'scan.jpg', messageText: '振込金額 12,000円' }), true);
  assert.equal(isInvoiceCandidate({ fileName: 'image.jpg', messageText: '資料を送ります' }), false);
});

test('attachment identity is stable across polling', () => {
  const attachment = { id: 'mxc://local/a', fileName: 'image.jpg' };
  assert.equal(attachmentKey('chat', 'message', attachment, 0), attachmentKey('chat', 'message', attachment, 0));
  assert.notEqual(attachmentKey('chat', 'message', attachment, 0), attachmentKey('chat', 'other-message', attachment, 0));
});

test('invoice ledger record deduplicates and remains pending', async () => {
  const rows = [];
  const cache = new Set();
  const sheets = {
    get: async () => rows.map(row => [row[0]]),
    append: async (_spreadsheet, _range, appended) => { rows.push(...appended); },
  };
  const args = {
    key: 'a'.repeat(64),
    chat: { id: 'chat-id' },
    message: { id: 'message-id' },
    sender: '取引先',
    timestamp: Date.parse('2026-12-04T02:00:00Z'),
    fileName: '2026-12-04_invoice.pdf',
    fileUrl: 'https://drive.google.com/file/d/test/view',
    sheets,
    cache,
  };
  assert.equal(await recordInvoiceCandidate(args), true);
  assert.equal(await recordInvoiceCandidate(args), false);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][17], '依頼中');
  assert.match(rows[0][5], /自動で支払・完了処理はしない/);
});

test('dry-run records attachment gaps and plans files without Drive writes', async () => {
  const now = Date.parse('2026-12-05T07:23:00Z');
  const image = {
    id: 'm1',
    timestamp: Date.parse('2026-12-04T02:00:00Z'),
    isSender: false,
    type: 'IMAGE',
    text: '',
    attachments: [{ id: 'a1', fileName: 'image.jpg', mimeType: 'image/jpeg' }],
  };
  const invoice = {
    id: 'm2',
    timestamp: Date.parse('2026-12-04T02:01:00Z'),
    isSender: false,
    type: 'TEXT',
    text: 'こないだの請求書です。',
    attachments: [],
  };
  const followup = {
    id: 'm3',
    timestamp: Date.parse('2026-12-04T02:02:00Z'),
    isSender: false,
    type: 'TEXT',
    text: 'このぶんです',
    attachments: [],
  };
  const result = await runArchive({
    now,
    home: 'C:\\temp\\beeper-archive-test',
    stateFile: 'C:\\temp\\beeper-archive-test\\state.json',
    dryRun: true,
  }, {
    getAccounts: async () => [{ accountID: 'line-account', network: 'LINE' }],
    listChats: async () => ({ items: [{ id: 'chat', accountID: 'line-account', network: 'LINE', type: 'single', title: '牛尾農場', lastActivity: now }], hasMore: false }),
    listMessages: async () => ({ items: [followup, invoice, image], hasMore: false }),
    downloadAttachment: async () => { throw new Error('dry run must not download'); },
    getDriveToken: async () => { throw new Error('dry run must not authenticate'); },
    driveApi: async () => { throw new Error('dry run must not write Drive'); },
    createSheetsClient: () => { throw new Error('dry run must not access Sheets'); },
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.saved.length, 1);
  assert.equal(result.saved[0].sender, '牛尾農場');
  assert.equal(result.saved[0].name, '2026-12-04_image.jpg');
  assert.equal(result.gaps.length, 2);
  assert.equal(result.failures.length, 0);
});

test('excludes bot chat networks already excluded by inbound-router', async () => {
  const now = Date.now();
  const result = await runArchive({
    now,
    home: 'C:\\temp\\beeper-archive-test',
    stateFile: 'C:\\temp\\beeper-archive-test\\state.json',
    dryRun: true,
  }, {
    getAccounts: async () => [{ accountID: 'bot-account', network: 'Grok Bot' }],
    listChats: async () => ({ items: [{ id: 'bot-chat', accountID: 'bot-account', network: 'grokbot', type: 'single', title: 'Bot', lastActivity: now }], hasMore: false }),
    listMessages: async () => { throw new Error('excluded chats must not be read'); },
  });
  assert.equal(result.scannedChats, 0);
  assert.equal(result.saved.length, 0);
});
