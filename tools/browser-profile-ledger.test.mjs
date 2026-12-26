#!/usr/bin/env node
/**
 * browser-profile-ledger.test.mjs — ブラウザプロフィール台帳のテスト
 * 一時フォルダの台帳だけを使い、すべての export 関数と CLI を検証する。
 */
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeStatus,
  extractClaims,
  findBinding,
  readLedger,
  renderLedger,
  resolveLedger,
  writeLedger,
} from './browser-profile-ledger.mjs';

// ---------------------------------------------------------------------------
// 補助: 一時台帳の作成と CLI 呼び出し
// ---------------------------------------------------------------------------
function tempDir() {
  const dir = path.join(os.tmpdir(), `bpl-test-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function makeLedger(dir, bindings) {
  const ledger = { version: 1, bindings: bindings || [] };
  const file = path.join(dir, 'ledger.json');
  writeLedger(file, ledger);
  return file;
}

function makeBinding(overrides) {
  return {
    account: 'seisaku-team@orgiast.jp',
    surface: 'muse-cloud',
    profileId: 'pe5da56036cae',
    purpose: 'メール作業',
    boundAt: '2026-12-12T13:58:00+09:00',
    boundBy: '014',
    events: [],
    ...overrides,
  };
}

function cli(args, ledgerFile) {
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'browser-profile-ledger.mjs');
  const result = spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, BROWSER_PROFILE_LEDGER: ledgerFile },
    encoding: 'utf8',
    cwd: path.dirname(script),
  });
  return { code: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

// ===========================================================================
// テスト
// ===========================================================================
describe('browser-profile-ledger', () => {
  // -------------------------------------------------------
  // 1. signin のみ → unverified、理由に stage1〜4 が足りない
  // -------------------------------------------------------
  it('1: signin only → unverified', () => {
    const binding = makeBinding({
      events: [{ at: '2026-12-12T13:58:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: 'サインイン確認' }],
    });
    const result = computeStatus(binding, new Date('2026-12-13T00:00:00+09:00'));
    assert.strictEqual(result.status, 'unverified');
    assert.ok(result.reasons.some((r) => r.includes('stage1') && r.includes('stage2') && r.includes('stage3') && r.includes('stage4')));
  });

  // -------------------------------------------------------
  // 2. signin + stage1〜4 pass (stage4 >= +61分) → established
  // -------------------------------------------------------
  it('2: signin + all stages (stage4+61min) → established', () => {
    const binding = makeBinding({
      events: [
        { at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: 'サインイン' },
        { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '確立した窓を開いたまま別実行で確認' },
        { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '窓を閉じて確認' },
        { at: '2026-12-12T13:20:00+09:00', event: 'stage3', result: 'pass', by: 'ふわ', evidence: 'ブラウザ終了→起動で確認' },
        { at: '2026-12-12T14:05:00+09:00', event: 'stage4', result: 'pass', by: 'ふわ', evidence: '1時間後確認' },
      ],
    });
    const result = computeStatus(binding, new Date('2026-12-13T00:00:00+09:00'));
    assert.strictEqual(result.status, 'established');
    assert.deepStrictEqual(result.reasons, []);
  });

  // -------------------------------------------------------
  // 3. stage4 が signin+30分 → unverified（数えない）
  // -------------------------------------------------------
  it('3: stage4 at +30min → unverified (not counted)', () => {
    const binding = makeBinding({
      events: [
        { at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: 'サインイン' },
        { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '' },
        { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '' },
        { at: '2026-12-12T13:20:00+09:00', event: 'stage3', result: 'pass', by: 'ふわ', evidence: '' },
        { at: '2026-12-12T13:30:00+09:00', event: 'stage4', result: 'pass', by: 'ふわ', evidence: '30分後→数えないはず' },
      ],
    });
    const result = computeStatus(binding, new Date('2026-12-13T00:00:00+09:00'));
    assert.strictEqual(result.status, 'unverified');
    assert.ok(result.reasons.some((r) => r.includes('stage4')));
    assert.ok(result.reasons.includes('stage4 は signin から60分以上あと'));
  });

  // -------------------------------------------------------
  // 4. established のあとに fail → broken、resolve は exit 3
  // -------------------------------------------------------
  it('4: established → fail → broken, resolve returns 3', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, [
      makeBinding({
        events: [
          { at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: 'サインイン' },
          { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:20:00+09:00', event: 'stage3', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T14:05:00+09:00', event: 'stage4', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T20:00:00+09:00', event: 'fail', result: 'fail', by: 'ふわ', evidence: 'セッション切れ' },
        ],
      }),
    ]);

    // API test
    const ledger = readLedger(ledgerFile);
    const cs = computeStatus(ledger.bindings[0], new Date('2026-12-13T00:00:00+09:00'));
    assert.strictEqual(cs.status, 'broken');

    // CLI test
    const res = cli(['resolve', '--account', 'seisaku-team@orgiast.jp', '--surface', 'muse-cloud'], ledgerFile);
    assert.strictEqual(res.code, 3);
    assert.ok(res.stdout.includes('DWD'));

    fs.rmSync(dir, { recursive: true });
  });

  // -------------------------------------------------------
  // 5. resolve --profile default (forbidden) → 4
  // -------------------------------------------------------
  it('5: resolve with forbidden profile → exit 4', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, [
      makeBinding({
        forbiddenProfiles: ['default'],
        events: [
          { at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:20:00+09:00', event: 'stage3', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T14:05:00+09:00', event: 'stage4', result: 'pass', by: 'ふわ', evidence: '' },
        ],
      }),
    ]);

    const res = cli(['resolve', '--account', 'seisaku-team@orgiast.jp', '--surface', 'muse-cloud', '--profile', 'default'], ledgerFile);
    assert.strictEqual(res.code, 4);
    assert.ok(res.stdout.includes('pe5da56036cae'));

    fs.rmSync(dir, { recursive: true });
  });

  it('computeStatus ignores events later than now', () => {
    const binding = makeBinding({ events: [
      { at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T13:20:00+09:00', event: 'stage3', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T14:05:00+09:00', event: 'stage4', result: 'pass', by: 'ふわ', evidence: '' },
    ] });
    const result = computeStatus(binding, new Date('2026-12-12T13:30:00+09:00'));
    assert.strictEqual(result.status, 'unverified');
    assert.ok(result.reasons[0].includes('stage4'));
  });

  // -------------------------------------------------------
  // 6. resolve with wrong profile → 4; no binding → 5
  // -------------------------------------------------------
  it('6: resolve with wrong profile → 4; no binding → 5', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, [
      makeBinding({
        events: [{ at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '' }],
      }),
    ]);

    // different profile
    const res1 = cli(['resolve', '--account', 'seisaku-team@orgiast.jp', '--surface', 'muse-cloud', '--profile', 'other'], ledgerFile);
    assert.strictEqual(res1.code, 4);

    // non-existent binding
    const res2 = cli(['resolve', '--account', 'nobody@example.com', '--surface', 'unknown'], ledgerFile);
    assert.strictEqual(res2.code, 5);

    fs.rmSync(dir, { recursive: true });
  });

  // -------------------------------------------------------
  // 7. evidence のコード・URL伏せ、空 evidence → error
  // -------------------------------------------------------
  it('7: evidence sanitization and empty evidence', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, [
      makeBinding({ events: [{ at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '初期' }] }),
    ]);

    // record with code and url
    const res1 = cli(['record', '--account', 'seisaku-team@orgiast.jp', '--surface', 'muse-cloud',
      '--event', 'note', '--evidence', 'コード 123456 https://accounts.google.com/x', '--by', 'テスト'], ledgerFile);
    assert.strictEqual(res1.code, 0);

    const ledger = readLedger(ledgerFile);
    const lastEv = ledger.bindings[0].events[ledger.bindings[0].events.length - 1];
    assert.ok(!lastEv.evidence.includes('123456'), '数字が残っている: ' + lastEv.evidence);
    assert.ok(!lastEv.evidence.includes('accounts.google.com'), 'URL が残っている: ' + lastEv.evidence);

    // empty evidence → exit 2
    const res2 = cli(['record', '--account', 'seisaku-team@orgiast.jp', '--surface', 'muse-cloud',
      '--event', 'stage1', '--evidence', '', '-by', 'テスト'], ledgerFile);
    assert.strictEqual(res2.code, 2);

    fs.rmSync(dir, { recursive: true });
  });

  // -------------------------------------------------------
  // 8. check-claim: unverified → 2, established → 0, negation → 0
  // -------------------------------------------------------
  it('8: check-claim logic', () => {
    const dir = tempDir();

    // unverified binding
    const ledgerFile = makeLedger(dir, [
      makeBinding({
        events: [{ at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '' }],
      }),
    ]);

    // claim with unverified → exit 2
    const res1 = cli(['check-claim', '--text', 'セッションはプロフィールに保存され、以後は入り直し不要です'], ledgerFile);
    assert.strictEqual(res1.code, 2);

    // denial → exit 0
    const res2 = cli(['check-claim', '--text', '保存されたかは未確認です'], ledgerFile);
    assert.strictEqual(res2.code, 0);

    // now make it established
    const ledger2 = readLedger(ledgerFile);
    ledger2.bindings[0].events.push(
      { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T13:20:00+09:00', event: 'stage3', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T14:05:00+09:00', event: 'stage4', result: 'pass', by: 'ふわ', evidence: '' },
    );
    writeLedger(ledgerFile, ledger2);

    // same claim → exit 0
    const res3 = cli(['check-claim', '--text', 'セッションはプロフィールに保存され、以後は入り直し不要です'], ledgerFile);
    assert.strictEqual(res3.code, 0);

    // targeted account claim
    const res4 = cli(['check-claim', '--text', 'seisaku-team@orgiast.jp は入り直し不要'], ledgerFile);
    assert.strictEqual(res4.code, 0);

    fs.rmSync(dir, { recursive: true });
  });

  // -------------------------------------------------------
  // 9. seed-20261212 は2回実行しても増えない。状態を確認
  // -------------------------------------------------------
  it('9: seed-20261212 idempotent, muse-cloud broken, chrome-014 unverified', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, []);

    // 1st seed
    const res1 = cli(['seed-20261212'], ledgerFile);
    assert.strictEqual(res1.code, 0);

    const ledger1 = readLedger(ledgerFile);
    const mc = findBinding(ledger1, 'seisaku-team@orgiast.jp', 'muse-cloud');
    const ch = findBinding(ledger1, 'seisaku-team@orgiast.jp', 'chrome-014');
    assert.ok(mc);
    assert.ok(ch);
    const mcEventCount1 = mc.events.length;

    // 2nd seed
    const res2 = cli(['seed-20261212'], ledgerFile);
    assert.strictEqual(res2.code, 0);

    const ledger2 = readLedger(ledgerFile);
    const mc2 = findBinding(ledger2, 'seisaku-team@orgiast.jp', 'muse-cloud');
    assert.strictEqual(mc2.events.length, mcEventCount1);

    // verify statuses
    const mcStatus = computeStatus(mc2, new Date('2026-12-13T00:00:00+09:00'));
    assert.strictEqual(mcStatus.status, 'broken');

    const ch2 = findBinding(ledger2, 'seisaku-team@orgiast.jp', 'chrome-014');
    const chStatus = computeStatus(ch2, new Date('2026-12-13T00:00:00+09:00'));
    assert.strictEqual(chStatus.status, 'unverified');

    fs.rmSync(dir, { recursive: true });
  });

  // -------------------------------------------------------
  // 10. render の md に見出し・状態の語が出る
  // -------------------------------------------------------
  it('10: render outputs table with headings and status words', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, [
      makeBinding({
        events: [
          { at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: 'テスト' },
          { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:20:00+09:00', event: 'stage3', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T14:05:00+09:00', event: 'stage4', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T20:00:00+09:00', event: 'fail', result: 'fail', by: 'ふわ', evidence: '' },
        ],
      }),
      makeBinding({ surface: 'chrome-014', profileId: 'Default', events: [] }),
    ]);

    const outFile = path.join(dir, 'ledger.md');
    renderLedger(ledgerFile, outFile);

    const md = fs.readFileSync(outFile, 'utf8');
    assert.ok(md.includes('ブラウザプロフィール台帳'));
    assert.ok(md.includes('手で直さない'));
    assert.ok(md.includes('段階1'));
    assert.ok(md.includes('段階4'));
    assert.ok(md.includes('|'));
    assert.ok(md.includes('broken'));
    assert.ok(md.includes('unverified'));
    assert.ok(md.includes('muse-cloud'));
    assert.ok(md.includes('chrome-014'));

    fs.rmSync(dir, { recursive: true });
  });

  // -------------------------------------------------------
  // resolve established → exit 0 with profileId
  // -------------------------------------------------------
  it('resolve established returns exit 0', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, [
      makeBinding({
        events: [
          { at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T13:20:00+09:00', event: 'stage3', result: 'pass', by: 'ふわ', evidence: '' },
          { at: '2026-12-12T14:05:00+09:00', event: 'stage4', result: 'pass', by: 'ふわ', evidence: '' },
        ],
      }),
    ]);

    const res = cli(['resolve', '--account', 'seisaku-team@orgiast.jp', '--surface', 'muse-cloud'], ledgerFile);
    assert.strictEqual(res.code, 0);
    assert.strictEqual(res.stdout, 'pe5da56036cae');

    fs.rmSync(dir, { recursive: true });
  });

  it('resolve --json preserves unverified exit code 3', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, [makeBinding({
      events: [{ at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '' }],
    })]);
    const res = cli(['resolve', '--account', 'seisaku-team@orgiast.jp', '--surface', 'muse-cloud', '--json'], ledgerFile);
    assert.strictEqual(res.code, 3);
    assert.strictEqual(JSON.parse(res.stdout).status, 'unverified');
    fs.rmSync(dir, { recursive: true });
  });

  it('render lists partial completed stages', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, [makeBinding({ events: [
      { at: '2026-12-12T13:00:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T13:05:00+09:00', event: 'stage1', result: 'pass', by: 'ふわ', evidence: '' },
      { at: '2026-12-12T13:10:00+09:00', event: 'stage2', result: 'pass', by: 'ふわ', evidence: '' },
    ] })]);
    const outFile = path.join(dir, 'ledger.md');
    renderLedger(ledgerFile, outFile);
    const md = fs.readFileSync(outFile, 'utf8');
    assert.ok(md.includes('stage1・stage2'));
    assert.ok(md.includes('stage3→stage4'));
    fs.rmSync(dir, { recursive: true });
  });

  // -------------------------------------------------------
  // extractClaims: detects claim and skips negation
  // -------------------------------------------------------
  it('extractClaims identifies claims and skips negations', () => {
    const c1 = extractClaims('セッションはプロフィールに保存され、以後は入り直し不要です');
    assert.strictEqual(c1.length, 1);

    // negation
    const c2 = extractClaims('保存されたかは未確認です');
    assert.strictEqual(c2.length, 0);

    // mixed (negation in different sentence → the first sentence is still a claim)
    const c3 = extractClaims('ログイン状態を保持しています。まだ持続テスト前です。');
    assert.strictEqual(c3.length, 1);

    // multiple sentences
    const c4 = extractClaims('ログインしたままです。持続テストは実施済み。');
    assert.strictEqual(c4.length, 1);
  });

  // -------------------------------------------------------
  // resolveLedger path resolution
  // -------------------------------------------------------
  it('resolveLedger: env var takes priority', () => {
    process.env.BROWSER_PROFILE_LEDGER = '/custom/path/ledger.json';
    assert.strictEqual(resolveLedger(), path.resolve('/custom/path/ledger.json'));
    delete process.env.BROWSER_PROFILE_LEDGER;
  });

  it('resolveLedger: explicit arg overrides env', () => {
    process.env.BROWSER_PROFILE_LEDGER = '/env/path.json';
    assert.strictEqual(resolveLedger('/explicit/path.json'), path.resolve('/explicit/path.json'));
    delete process.env.BROWSER_PROFILE_LEDGER;
  });

  // -------------------------------------------------------
  // bind CLI operation
  // -------------------------------------------------------
  it('bind and record via CLI', () => {
    const dir = tempDir();
    const ledgerFile = path.join(dir, 'ledger.json');
    // start with empty ledger
    writeLedger(ledgerFile, { version: 1, bindings: [] });

    // bind
    const res1 = cli(['bind', '--account', 'test@example.com', '--surface', 'web', '--profile', 'p123', '--purpose', 'テスト', '--forbid', 'default', '--by', 'tester'], ledgerFile);
    assert.strictEqual(res1.code, 0);

    const ledger1 = readLedger(ledgerFile);
    assert.ok(findBinding(ledger1, 'test@example.com', 'web'));
    assert.strictEqual(findBinding(ledger1, 'test@example.com', 'web').profileId, 'p123');

    const resUpdate = cli(['bind', '--account', 'TEST@example.com', '--surface', 'web', '--profile', 'p456', '--by', 'tester'], ledgerFile);
    assert.strictEqual(resUpdate.code, 0);
    const updated = readLedger(ledgerFile);
    assert.strictEqual(updated.bindings.length, 1);
    assert.strictEqual(updated.bindings[0].account, 'test@example.com');
    assert.strictEqual(updated.bindings[0].events.at(-1).evidence, 'bind: p123 -> p456');

    // record
    const res2 = cli(['record', '--account', 'test@example.com', '--surface', 'web', '--event', 'signin', '--evidence', 'ログイン確認', '--by', 'tester'], ledgerFile);
    assert.strictEqual(res2.code, 0);

    const ledger2 = readLedger(ledgerFile);
    assert.strictEqual(ledger2.bindings[0].events.length, 2);

    fs.rmSync(dir, { recursive: true });
  });

  // -------------------------------------------------------
  // --help output
  // -------------------------------------------------------
  it('--help shows usage and exits 0', () => {
    const dir = tempDir();
    const ledgerFile = makeLedger(dir, []);
    const res = cli(['--help'], ledgerFile);
    assert.strictEqual(res.code, 0);
    assert.ok(res.stdout.includes('使い方'));
    fs.rmSync(dir, { recursive: true });
  });
});
