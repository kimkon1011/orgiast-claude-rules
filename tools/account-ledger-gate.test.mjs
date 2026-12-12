import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateAccountLedger } from './lib/account-ledger-gate.mjs';
import { main } from './ai-account-ledger.mjs';

test('Stopゲートは無関係ならpass、signupのみwarn、signup＋作成文でblock、add→prove後pass', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-gate-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = { ledgerDir: dir, config: { stores: ['secure-vault'], serviceAliases: {} } };
  const toolUses = [{ name: 'browser_navigate', input: { url: 'https://mock-signup.test/signup' } }];
  assert.equal(evaluateAccountLedger(base).decision, 'pass');
  assert.equal(evaluateAccountLedger({ ...base, toolUses }).decision, 'warn');
  const input = { ...base, toolUses, assistantText: 'アカウントを作成しました' };
  const blocked = evaluateAccountLedger(input);
  assert.equal(blocked.decision, 'block'); assert.equal(blocked.code, 'ACCOUNT-LEDGER'); assert.match(blocked.reason, /mock-signup.test.*add.*prove/);
  const call = args => main([...args, '--dir', dir], { output: () => {}, now: '2026-12-12T04:00:00Z' });
  assert.equal(call(['add', '--service', 'Mock', '--domain', 'mock-signup.test', '--username', 'mockuser', '--created-by', 'agent']), 0);
  assert.equal(evaluateAccountLedger(input).decision, 'block');
  assert.equal(call(['prove', '--domain', 'mock-signup.test', '--store', 'secure-vault', '--proof', '一覧1件', '--fresh-signin-context', '新規ブラウザで成功']), 0);
  assert.equal(evaluateAccountLedger(input).decision, 'pass');
});

test('Stopゲートのoff/warn指定と作成文のみ', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-gate-mode-')), previous = process.env.ACCOUNT_LEDGER_GATE;
  t.after(() => { fs.rmSync(dir, { recursive: true, force: true }); if (previous == null) delete process.env.ACCOUNT_LEDGER_GATE; else process.env.ACCOUNT_LEDGER_GATE = previous; });
  const input = { ledgerDir: dir, assistantText: 'アカウントを作成しました' };
  delete process.env.ACCOUNT_LEDGER_GATE;
  assert.equal(evaluateAccountLedger(input).decision, 'warn');
  process.env.ACCOUNT_LEDGER_GATE = 'warn'; assert.equal(evaluateAccountLedger(input).decision, 'warn');
  process.env.ACCOUNT_LEDGER_GATE = 'off'; assert.equal(evaluateAccountLedger(input).decision, 'pass');
});

test('作成文のみ（Bash/Readのみ）はwarn', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-gate-text-only-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = evaluateAccountLedger({
    ledgerDir: dir, config: { stores: ['secure-vault'], serviceAliases: {} },
    assistantText: 'ふわが Beds24 のアカウントを作成しました（ユーザー名「testowner01」）',
    toolUses: [{ name: 'Bash', input: { command: 'echo ok' } }, { name: 'Read', input: { file_path: '/tmp/x' } }]
  });
  assert.equal(result.decision, 'warn');
});

test('作成文＋ブラウザ操作（mcp__claude-in-chrome__navigate）はblock', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-gate-block-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const result = evaluateAccountLedger({
    ledgerDir: dir, config: { stores: ['secure-vault'], serviceAliases: {} },
    assistantText: 'ふわが Beds24 のアカウントを作成しました（ユーザー名「testowner01」）',
    toolUses: [{ name: 'mcp__claude-in-chrome__navigate', input: { url: 'https://beds24.com/' } }]
  });
  assert.equal(result.decision, 'block');
});
