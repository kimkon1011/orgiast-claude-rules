import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { checkApprovalFulltext, formatApprovalFulltextFindings } from './lib/approval-fulltext-check.mjs';
import { checkOriginalText } from './lib/original-text-check.mjs';

const dir = 'tools/fixtures/approval-fulltext';
const cases = JSON.parse(fs.readFileSync(`${dir}/cases.json`, 'utf8'));
for (const { name, text, expect } of cases) test(name, () => {
  const result = checkApprovalFulltext(text);
  assert.equal(result.ok, !expect.block);
  assert.deepEqual(result.findings.map(row => row.code), expect.codes);
  for (const row of result.findings) {
    assert.equal(row.severity, 'reject');
    assert.ok(row.message.startsWith(`${row.item}：`));
  }
});

test('原文の一文を正しく引用してもローカル参照だけでは全文提示にならない', async () => {
  const { text } = cases.find(row => row.name === '原文参照と抜き出しだけ');
  const original = await checkOriginalText(text, {
    resolveOriginal: async () => 'お世話になっております。資料を明日お送りします。引き続きよろしくお願いいたします。',
  });
  assert.equal(original.items.length, 1);
  assert.equal(original.ok, true);
  assert.equal(checkApprovalFulltext(text).ok, false);
});

test('ローカルパスは有効な全文URLがあっても項目ごとに差し戻す', () => {
  const paths = ['C:/docs', 'D:\\docs', '\\\\server\\share', '~/docs', '/Users/a', '/home/a', 'hidden_files/a', 'file:abc',
    ...['md', 'txt', 'pdf', 'docx', 'xlsx', 'pptx', 'json', 'html', 'csv'].map(ext => `控え/資料.${ext}`)];
  const result = checkApprovalFulltext(paths.map((p, i) => `2-${i + 1} 資料の承認 https://drive.google.com/open?id=abcd ${p}`).join('\n'));
  assert.deepEqual(result.findings.map(row => [row.code, row.item]), paths.map((_, i) => ['FULLTEXT_LOCAL_PATH', `2-${i + 1}`]));
  assert.match(formatApprovalFulltextFindings(result), /^【様式差し戻し・全文】FULLTEXT_LOCAL_PATH: 2-1：/);
});

test('資料はGoogleの指定URLだけを許可し、送る文面はリンクを見出しで囲っても差し戻す', () => {
  const url = 'https://docs.google.com/document/d/long-document-id/edit';
  for (const other of [url.replace('https:', 'http:'), url.replace('.com/', '.com.example/'), `https://example.org/?link=${url}`]) {
    assert.deepEqual(checkApprovalFulltext(`資料の承認をお願いします。${other}`).findings.map(row => row.code), ['FULLTEXT_MISSING']);
  }
  assert.equal(checkApprovalFulltext(`資料の承認をお願いします。[全文](${url})`).ok, true);
  for (const word of ['文案', '文面', '下書き', '本文', 'メール', 'LINE']) {
    const result = checkApprovalFulltext(`${word}を送ってよいか。\n【全文】[こちら](${url})`);
    assert.deepEqual(result.findings.map(row => row.code), ['FULLTEXT_DRAFT_NEEDS_INLINE']);
  }
});

test('CLI は合格0、差し戻し2、引数の誤り1、eval全件一致0', () => {
  const cli = (...args) => spawnSync(process.execPath, ['tools/approval-fulltext-check.mjs', ...args], { encoding: 'utf8', windowsHide: true });
  assert.equal(cli('--text', '作業完了です。').status, 0);
  const blocked = cli('--text', '文案の承認をお願いします。', '--json');
  assert.equal(blocked.status, 2);
  assert.equal(JSON.parse(blocked.stdout).findings[0].code, 'FULLTEXT_MISSING');
  assert.equal(cli('--file', 'tools/fixtures/original-text/prod-73314.md').status, 0);
  assert.equal(cli('--file', 'tools/fixtures/original-text/prod-73665.md').status, 2);
  assert.equal(cli('--text', '文案', '--file', 'x').status, 1);
  const evaluation = cli('eval', '--dir', dir);
  assert.equal(evaluation.status, 0, evaluation.stdout);
  assert.ok(evaluation.stdout.includes(`${cases.length}/${cases.length} PASS`));
});
