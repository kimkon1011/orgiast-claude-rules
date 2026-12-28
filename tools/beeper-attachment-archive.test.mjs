import test from 'node:test';
import assert from 'node:assert/strict';
import { attachmentKey, extractInvoiceLinks, isInvoiceCandidate, isLikelyMissingAttachment, recordInvoiceCandidate, recordInvoiceLink, runArchive } from './beeper-attachment-archive.mjs';

test('extractInvoiceLinks extracts target links correctly and ignores general links without invoice words', () => {
  const text = `
    Misoca: https://app.misoca.jp/invoices/dummy123。
    Misoca sub: https://invoice.misoca.jp/123
    Freee invoice host: https://invoice.freee.co.jp/789
    Freee path: https://secure.freee.co.jp/invoices/456
    Board: https://board.jp/estimates/1
    Drive 請求書: https://drive.google.com/file/d/xxx/view
    Docs 請求書: https://docs.google.com/document/d/yyy/edit
    General with invoice word: https://example.com/pay 請求書
    Duplicate: https://app.misoca.jp/invoices/dummy123
  `;
  assert.deepEqual(extractInvoiceLinks('ニュースです https://example.com/news'), []);
  assert.deepEqual(extractInvoiceLinks('資料です https://drive.google.com/file/d/zzz/view'), []);
  assert.deepEqual(extractInvoiceLinks('請求書の件です\nあれこれ\nそれから\nhttps://example.com/news'), []);
  assert.deepEqual(extractInvoiceLinks('請求書はこちら\nhttps://example.com/pay'), ['https://example.com/pay']);
  assert.deepEqual(extractInvoiceLinks('請求書 https://matrix.to/#/@a:b'), []);
  const links = extractInvoiceLinks(text);
  assert.deepEqual(links, [
    'https://app.misoca.jp/invoices/dummy123',
    'https://invoice.misoca.jp/123',
    'https://invoice.freee.co.jp/789',
    'https://secure.freee.co.jp/invoices/456',
    'https://board.jp/estimates/1',
    'https://drive.google.com/file/d/xxx/view',
    'https://docs.google.com/document/d/yyy/edit',
    'https://example.com/pay',
  ]);
});

test('extractInvoiceLinks ignores distant invoice words across HTML lines', () => {
  for (const separator of ['<br>', '<BR />', '</p><p class="line">']) {
    const body = ['請求について', '別件の資料', '<a href="https://docs.google.com/spreadsheets/d/x">共有表</a>',
      'https://forms.gle/abc https://example.org/guide.pdf https://secure.freee.co.jp/settings'].join(separator);
    assert.deepEqual(extractInvoiceLinks(body), []);
  }
});

test('extractInvoiceLinks ignores estimates, delivery slips and receipts', () => {
  for (const label of ['見積書', '納品書', '領収書']) {
    assert.deepEqual(extractInvoiceLinks(label + '\nhttps://docs.google.com/spreadsheets/d/x'), []);
  }
});

test('extractInvoiceLinks returns one clean URL for repeated HTML and plain links', () => {
  const url = 'https://kashispace.com/owner_admin/login?rsvid=152195';
  assert.deepEqual(extractInvoiceLinks(`<a href="${url}">${url}</a>`), []);
  assert.deepEqual(extractInvoiceLinks(`請求書 <a href="${url}">${url}</a> "${url}" ${url}</a`), [url]);
});

test('extractInvoiceLinks keeps invoice services and linked labels, decoding entities once', () => {
  assert.deepEqual(extractInvoiceLinks('<a href="https://app.misoca.jp/123">確認</a><br>https://invoice.freee.co.jp/456<br>https://secure.freee.co.jp/invoices/789'),
    ['https://app.misoca.jp/123', 'https://invoice.freee.co.jp/456', 'https://secure.freee.co.jp/invoices/789']);
  const docs = 'https://docs.google.com/document/d/x?a=1&b=2';
  assert.deepEqual(extractInvoiceLinks('請求書はこちら\n' + docs), [docs]);
  assert.deepEqual(extractInvoiceLinks('<p>請求書はこちら</p>\n<p>' + docs + '</p>'), [docs]);
  assert.deepEqual(extractInvoiceLinks('請求書はこちら<br>\n' + docs), [docs]);
  assert.deepEqual(extractInvoiceLinks('<p><b>請求書</b>はこちら</p><p><a href="https://docs.google.com/document/d/x?a=1&amp;b=2">確認</a></p>'), [docs]);
});

test('extractInvoiceLinks checks each occurrence without passing invoice URL words to unrelated links', () => {
  const url = 'https://docs.google.com/document/d/x';
  assert.deepEqual(extractInvoiceLinks(`${url}<br>別件<br>請求書はこちら<br>${url}`), [url]);
  assert.deepEqual(extractInvoiceLinks(`https://invoice.freee.co.jp/123<br>${url}`), ['https://invoice.freee.co.jp/123']);
});

test('recordInvoiceLink deduplicates and forms valid ledger row without guessing amount', async () => {
  const rows = [];
  const cache = new Set();
  const sheets = {
    get: async () => rows.map(row => [row[0]]),
    append: async (_spreadsheet, _range, appended) => { rows.push(...appended); },
  };
  const args = {
    chat: { id: 'chat-id' },
    message: { id: 'msg-1', text: '請求書の件です。' },
    sender: '牛尾農場',
    timestamp: Date.parse('2026-12-04T02:00:00Z'),
    url: 'https://app.misoca.jp/invoices/dummy123',
    isQuote: false,
    sheets,
    cache,
  };
  assert.equal(await recordInvoiceLink(args), true);
  assert.equal(await recordInvoiceLink(args), false);
  assert.equal(rows.length, 1);
  assert.equal(rows[0][17], '依頼中');
  assert.match(rows[0][5], /自動で支払・完了処理はしない/);
  assert.doesNotMatch(rows[0][25], /本文記載:/);
});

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

test('runArchive dryRun collects Misoca links and linkedMessageID quotes without Drive/Sheets writes', async () => {
  const now = Date.parse('2026-12-05T07:23:00Z');
  const quoteMsg = {
    id: 'msg-parent',
    timestamp: Date.parse('2026-12-04T01:00:00Z'),
    isSender: false,
    text: '請求書リンクです https://app.misoca.jp/invoices/dummy999',
    attachments: [],
  };
  const replyMsg = {
    id: 'msg-reply',
    timestamp: Date.parse('2026-12-04T02:00:00Z'),
    isSender: false,
    linkedMessageID: 'msg-parent',
    text: 'ご確認ください https://secure.freee.co.jp/invoices/dummy888',
    attachments: [],
  };

  const result = await runArchive({
    now,
    home: 'C:\\temp\\beeper-archive-link-test',
    stateFile: 'C:\\temp\\beeper-archive-link-test\\state.json',
    dryRun: true,
  }, {
    getAccounts: async () => [{ accountID: 'line-account', network: 'LINE' }],
    listChats: async () => ({ items: [{ id: 'chat-1', accountID: 'line-account', network: 'LINE', type: 'single', title: '牛尾農場', lastActivity: now }], hasMore: false }),
    listMessages: async () => ({ items: [replyMsg, quoteMsg], hasMore: false }),
    downloadAttachment: async () => { throw new Error('dry run must not download'); },
    getDriveToken: async () => { throw new Error('dry run must not authenticate'); },
    driveApi: async () => { throw new Error('dry run must not write Drive'); },
    createSheetsClient: () => { throw new Error('dry run must not access Sheets'); },
  });

  assert.equal(result.status, 'ok');
  assert.equal(result.linkCandidates.length, 2);
  assert.deepEqual(result.linkCandidates.map(c => c.url).sort(), [
    'https://app.misoca.jp/invoices/dummy999',
    'https://secure.freee.co.jp/invoices/dummy888',
  ]);
});

test('runArchive dryRun picks up the quoted original message link when it is outside the scanned messages', async () => {
  const now = Date.parse('2026-12-05T07:23:00Z');
  const replyMsg = {
    id: 'msg-reply',
    timestamp: Date.parse('2026-12-04T02:00:00Z'),
    isSender: false,
    linkedMessageID: 'msg-old-parent',
    text: '先日の件です',
    attachments: [],
  };
  const parent = {
    id: 'msg-old-parent',
    timestamp: Date.parse('2026-10-06T01:00:00Z'),
    isSender: false,
    text: '請求書です https://app.misoca.jp/invoices/dummy777',
    attachments: [],
  };
  const result = await runArchive({
    now,
    home: 'C:\\temp\\beeper-archive-link-test',
    stateFile: 'C:\\temp\\beeper-archive-link-test\\state.json',
    dryRun: true,
  }, {
    getAccounts: async () => [{ accountID: 'line-account', network: 'LINE' }],
    listChats: async () => ({ items: [{ id: 'chat-1', accountID: 'line-account', network: 'LINE', type: 'single', title: '牛尾農場', lastActivity: now }], hasMore: false }),
    listMessages: async () => ({ items: [replyMsg], hasMore: false }),
    getMessage: async (_chatId, id) => (id === 'msg-old-parent' ? parent : null),
    createSheetsClient: () => { throw new Error('dry run must not access Sheets'); },
  });
  assert.equal(result.linkCandidates.length, 1);
  assert.equal(result.linkCandidates[0].url, 'https://app.misoca.jp/invoices/dummy777');
  assert.equal(result.linkCandidates[0].isQuote, true);
  assert.equal(result.unresolvedQuotes.length, 0);
});

test('runArchive records an unresolved quote instead of failing', async () => {
  const now = Date.parse('2026-12-05T07:23:00Z');
  const result = await runArchive({
    now,
    home: 'C:\\temp\\beeper-archive-link-test',
    stateFile: 'C:\\temp\\beeper-archive-link-test\\state.json',
    dryRun: true,
  }, {
    getAccounts: async () => [{ accountID: 'line-account', network: 'LINE' }],
    listChats: async () => ({ items: [{ id: 'chat-1', accountID: 'line-account', network: 'LINE', type: 'single', title: '牛尾農場', lastActivity: now }], hasMore: false }),
    listMessages: async () => ({ items: [{ id: 'r', timestamp: now - 1000, isSender: false, linkedMessageID: 'gone', text: 'どうぞ', attachments: [] }], hasMore: false }),
    getMessage: async () => null,
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.unresolvedQuotes.length, 1);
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
