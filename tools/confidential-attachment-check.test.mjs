import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runCli } from './confidential-attachment-check.mjs';
import { installedMupdf, syntheticPdf } from './test-fixtures/confidential-attachment.mjs';

test('CLI の実プロセス: exit 0 / 2 / 3 と複数 --file', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-cli-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text, code] of [['customer.txt', '御見積書 項目 単価 数量 小計 合計 税込', 0], ['internal.txt', '原価 利益率', 2], ['broken.xlsx', 'broken zip', 3]]) {
    fs.writeFileSync(path.join(dir, name), text);
    const child = spawnSync(process.execPath, [fileURLToPath(new URL('./confidential-attachment-check.mjs', import.meta.url)), '--file', path.join(dir, name), '--json'], { encoding: 'utf8', cwd: dir, windowsHide: true });
    assert.equal(child.status, code, child.stderr); assert.equal(JSON.parse(child.stdout).ok, code === 0);
  }
});
test('CLI --draft は readonly だけでネストした全添付を取得する', async () => {
  const scopes = [], urls = [], outputs = [];
  const code = await runCli({ argv: ['--draft', 'draft1', '--user', 'seisaku-team@orgiast.jp', '--json'], deps: {
    stdout: value => outputs.push(JSON.parse(value)), getToken: async options => { scopes.push(options.scope); return 'synthetic-token'; },
    fetchImpl: async (url, options) => { urls.push(url); assert.equal(options.method, 'GET'); return new Response(JSON.stringify(url.includes('/attachments/') ? { data: Buffer.from('原価').toString('base64url') } : { message: { id: 'msg1', payload: { parts: [{ parts: [{ filename: 'a.txt', body: { attachmentId: 'att1' } }, { filename: 'b.txt', body: { data: Buffer.from('項目').toString('base64url') } }] }] } } })); },
  } });
  assert.equal(code, 2); assert.deepEqual(scopes, ['https://www.googleapis.com/auth/gmail.readonly']); assert.equal(urls.length, 2); assert.equal(outputs[0].results.length, 2);
});

test('CLI --draft は Gmail 添付 413 を too_large 扱いにせず fail-closed の exit 3', async () => {
  const outputs = [];
  const code = await runCli({ argv: ['--draft', 'draft1', '--json'], deps: {
    stdout: value => outputs.push(JSON.parse(value)), getToken: async () => 'synthetic-token',
    config: { ...JSON.parse(fs.readFileSync(new URL('../config/confidential-attachment.json', import.meta.url), 'utf8')), users: ['kim@orgiast.jp'] },
    fetchImpl: async url => {
      if (url.includes('/attachments/')) throw Object.assign(new Error('gws HTTP 413'), { status: 413 });
      return new Response(JSON.stringify({ message: { id: 'msg1', payload: { parts: [{ filename: 'large.pdf', body: { attachmentId: 'att-large', size: 7340032 } }] } } }));
    },
  } });
  assert.equal(code, 3); assert.equal(outputs[0].errorKind, 'attachment_unreadable');
});

test('CLI の実プロセス: no_text / garbled は exit 3', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-uninspected-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [kind, text] of [['no_text', ' \n\t'], ['garbled', '\uFFFD\uFFFD\u0000']]) {
    const file = path.join(dir, 'synthetic.txt'); fs.writeFileSync(file, text);
    const child = spawnSync(process.execPath, [fileURLToPath(new URL('./confidential-attachment-check.mjs', import.meta.url)), '--file', file, '--json'], { encoding: 'utf8', cwd: dir, windowsHide: true });
    assert.equal(child.status, 3, child.stderr); assert.equal(JSON.parse(child.stdout).unreadable[0].kind, kind);
  }
});
test('CLI の合成 PDF 実プロセス: 社内用 exit 2 / お客様用 exit 0', async t => {
  const mupdf = await installedMupdf(); if (!mupdf) return t.skip('mupdf 未導入: PDF 生成のみ省略');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-pdf-cli-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [text, code] of [['原価 利益率 発注先', 2], ['御見積書 項目 単価 数量 小計 合計 税込', 0]]) {
    const file = path.join(dir, 'synthetic.pdf'); fs.writeFileSync(file, syntheticPdf(mupdf, text));
    const child = spawnSync(process.execPath, [fileURLToPath(new URL('./confidential-attachment-check.mjs', import.meta.url)), '--file', file, '--json'], { encoding: 'utf8', windowsHide: true });
    assert.equal(child.status, code, `${child.stdout}\n${child.stderr}`); assert.equal(JSON.parse(child.stdout).unreadable.length, 0);
  }
});
