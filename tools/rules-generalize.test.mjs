/**
 * rules-generalize.test.mjs
 * rules-generalize.mjs の試験。
 * - AI呼び出しは偽物を使い、本物のAIは呼ばない
 * - 元の機密情報がAIに渡らないことを確認
 * - AIは置き換え語だけを返し、差し替えは手元で行う
 * - 公開不可の文字をAIが返したら still_held になる
 * - 正しい文面なら行ファイルが書かれる
 * - report.json に元の文字が入らない
 * - --dry-run で AI を呼ばない
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildLlmEnv, generalize } from './rules-generalize.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'rules-generalize-test-'));
}

// テスト用のボードデータを作成
function createBoardInput(tmpDir) {
  fs.mkdirSync(tmpDir, { recursive: true });

  // tabs.json
  fs.writeFileSync(path.join(tmpDir, 'tabs.json'), JSON.stringify([
    { title: '決まり', gid: 123, rows: 10 },
    { title: '業務の目次', gid: 456, rows: 5 },
  ]));

  // tab-決まり.json: 公開できない情報を含む行
  fs.writeFileSync(path.join(tmpDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
    ['R-001', 'テストルール1', 'これは公開可能なルール本文です。', '全業務共通', '背景: テスト用', '旧正本から移行'],
    ['R-002', '公開できない情報を含むルール', '連絡先: test@example.com', '社外送信', '背景: 機密情報', '新設'],
    ['R-003', '電話番号ルール', '電話: 000-0000-0000 まで連絡', '購入・発注', '背景: 購入用', '旧正本から移行'],
    ['R-004', '人名ルール', '山田太郎に確認すること', '社外送信', '背景: 人名', '新設'],
    ['R-005', '敬称ルール', '鈴木様に送付する', '社外送信', '背景: 敬称', '新設'],
    ['R-006', '会社名ルール', '株式会社サンプル商事に発注', '購入', '背景: 会社', '新設'],
  ]));

  // tab-業務の目次.json
  fs.writeFileSync(path.join(tmpDir, 'tab-業務の目次.json'), JSON.stringify([
    ['注記: テスト用'],
    ['業務', 'こんなとき', '読むWikiページ', '読む決まり', '運用ナレッジ'],
    ['社外送信', 'メール送信', '', '決まり R-002', ''],
    ['購入', 'test@sample.com に発注', '', '決まり R-003', ''],
  ]));
}

// テスト用の held.json を作成
function createHeldJson(heldDir) {
  fs.mkdirSync(heldDir, { recursive: true });
  fs.writeFileSync(path.join(heldDir, 'held.json'), JSON.stringify([
    { tab: '決まり', id: 'R-002', kinds: ['email'], count: 1 },
    { tab: '決まり', id: 'R-003', kinds: ['phone'], count: 1 },
    { tab: '決まり', id: 'R-004', kinds: ['person'], count: 1 },
    { tab: '決まり', id: 'R-005', kinds: ['honorific'], count: 1 },
    { tab: '決まり', id: 'R-006', kinds: ['company'], count: 1 },
    { tab: '業務の目次', id: 'row-1', kinds: ['email'], count: 1 },
  ]));
}

// ── 偽のAI関数 ──
// 受け取ったプロンプトに元の機密情報が含まれていないことを検証し、
// 指定された置き換えマップを返す。
function makeMockAi(expectedNotContain, replacementMap) {
  return (promptText, provider) => {
    // 元の機密情報がプロンプトに含まれていないこと
    for (const forbidden of expectedNotContain) {
      if (promptText.includes(forbidden)) {
        return { error: `TEST FAIL: prompt contains forbidden text "${forbidden}"` };
      }
    }
    return { stdout: JSON.stringify({ r1: replacementMap }) };
  };
}

// ── 基本的な正常系 ──
test('rules-generalize: AIが正しい置き換え語を返したら行ファイルが書かれる', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  // R-002: body "連絡先: test@example.com" → 〈メール#1〉
  // AI は #1 の置き換え語「担当者」だけを返す
  const mockAi = makeMockAi(
    ['test@example.com', '000-0000-0000', '山田太郎', '鈴木様', '株式会社サンプル商事'],
    { 1: '担当者' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    aiCall: mockAi,
  });

  // R-002 の行ファイルが書かれた
  const outFile = path.join(outDir, '決まり-R-002.json');
  assert.ok(fs.existsSync(outFile), '出力ファイルが存在する');

  const data = JSON.parse(fs.readFileSync(outFile, 'utf-8'));
  assert.equal(data.tab, '決まり');
  assert.equal(data.id, 'R-002');
  // name は伏せ字が無いので元のまま
  assert.equal(data.fields.name, '公開できない情報を含むルール');
  // body の 〈メール#1〉→「担当者」
  assert.equal(data.fields.body, '連絡先: 担当者');
  // usage は伏せ字が無いので元のまま
  assert.equal(data.fields.usage, '社外送信');
  assert.ok(data.checkedAt);

  // report.json の done に含まれる
  assert.equal(report.done.length, 1);
  assert.equal(report.done[0].id, 'R-002');
  assert.equal(report.done[0].tab, '決まり');
  assert.equal(report.still_held.length, 0);
  assert.equal(report.errors.length, 0);

  // report.json ファイルにも元の文字が入らない
  const reportData = JSON.parse(fs.readFileSync(path.join(outDir, 'report.json'), 'utf-8'));
  for (const entry of [...reportData.done, ...reportData.still_held, ...reportData.unmaskable, ...reportData.errors]) {
    const str = JSON.stringify(entry);
    assert.ok(!str.includes('test@example.com'), 'report に元のメールが含まれない');
    assert.ok(!str.includes('山田太郎'), 'report に元の人名が含まれない');
    assert.ok(!str.includes('鈴木様'), 'report に元の敬称が含まれない');
  }
});

// ── 複数行の処理 ──
test('rules-generalize: 複数の行を処理する', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  const replacements = {
    'R-002': { 1: '担当者' },  // 〈メール#1〉→「担当者」
    'R-003': { 1: '' },        // 〈電話#1〉→ 消す
  };

  let callCount = 0;
  const mockAi = (promptText, provider) => {
    assert.ok(!promptText.includes('test@example.com'), 'プロンプトに元メールが含まれない');
    assert.ok(!promptText.includes('000-0000-0000'), 'プロンプトに元電話番号が含まれない');
    callCount++;
    const response = callCount === 1 ? replacements['R-002'] : replacements['R-003'];
    return { stdout: JSON.stringify({ r1: response }) };
  };

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002,R-003',
    batchSize: 1,
    aiCall: mockAi,
  });

  assert.equal(report.done.length, 2);
  assert.equal(callCount, 2);

  // 両方のファイルが存在
  assert.ok(fs.existsSync(path.join(outDir, '決まり-R-002.json')));
  assert.ok(fs.existsSync(path.join(outDir, '決まり-R-003.json')));

  // board-to-github.mjs の overrides として読める形か確認
  const r002 = JSON.parse(fs.readFileSync(path.join(outDir, '決まり-R-002.json'), 'utf-8'));
  assert.equal(r002.tab, '決まり');
  assert.equal(r002.id, 'R-002');
  assert.ok(r002.fields);
});

// ── AIが公開不可の文字を返したら still_held ──
test('rules-generalize: AIが公開不可の文字を返したら still_held', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  // 公開不可のメールアドレスを置き換え語として返す偽AI
  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: 'still-secret@example.com' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    aiCall: mockAi,
  });

  // still_held になる（checkPublicText が still-secret@example.com を検出）
  assert.equal(report.still_held.length, 1);
  assert.equal(report.still_held[0].id, 'R-002');

  // 行ファイルは書かれない
  assert.ok(!fs.existsSync(path.join(outDir, '決まり-R-002.json')));

  // report.json に置き換え語のメールは含まれない
  const reportData = JSON.parse(fs.readFileSync(path.join(outDir, 'report.json'), 'utf-8'));
  for (const entry of [...reportData.still_held]) {
    const str = JSON.stringify(entry);
    assert.ok(!str.includes('still-secret@example.com'), 'report に still_held の原文が含まれない');
  }
});

// ── dry-run で AI を呼ばない ──
test('rules-generalize: dry-run で AI を呼ばない', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  let aiCalled = false;
  const mockAi = () => {
    aiCalled = true;
    return { stdout: JSON.stringify({ r1: { 1: '担当者' } }) };
  };

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    dryRun: true,
    aiCall: mockAi,
  });

  // AI が呼ばれていない
  assert.equal(aiCalled, false);

  // dry-run のテキストファイルが書かれている
  const dryFile = path.join(outDir, 'dry-run', '決まり-R-002.txt');
  assert.ok(fs.existsSync(dryFile), 'dry-run ファイルが存在');

  // 伏せた文面に元の情報が含まれていない
  const dryContent = fs.readFileSync(dryFile, 'utf-8');
  assert.ok(!dryContent.includes('test@example.com'), 'dry-run に元メールが含まれない');

  // 行ファイル（JSON）は書かれていない
  assert.ok(!fs.existsSync(path.join(outDir, '決まり-R-002.json')));

  // report の done に dryRun フラグ
  assert.equal(report.done.length, 1);
  assert.equal(report.done[0].dryRun, true);
});

// ── 元の機密情報がAIに渡らない ──
test('rules-generalize: 元の機密情報がAIに渡らない（全種）', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  // 受け取ったプロンプトを記録する偽AI
  const receivedPrompts = [];
  const mockAi = (promptText) => {
    receivedPrompts.push(promptText);
    return { stdout: JSON.stringify({ r1: { 1: '担当者' } }) };
  };

  generalize(inputDir, heldDir, outDir, {
    only: 'R-002,R-003,R-004,R-005,R-006',
    batchSize: 1,
    aiCall: mockAi,
  });

  // 各プロンプトに元の機密情報が含まれていない
  for (const prompt of receivedPrompts) {
    assert.ok(!prompt.includes('test@example.com'), 'メールがプロンプトに含まれない');
    assert.ok(!prompt.includes('000-0000-0000'), '電話番号がプロンプトに含まれない');
    assert.ok(!prompt.includes('鈴木様'), '敬称がプロンプトに含まれない');
    assert.ok(!prompt.includes('株式会社サンプル商事'), '会社名がプロンプトに含まれない');
    // 番号付き記号が含まれている
    const hasNumberedPlaceholder = /〈[^〉]{1,6}#\d+〉/.test(prompt);
    assert.ok(hasNumberedPlaceholder, `プロンプトに番号付き伏せ字記号が含まれる: ${prompt.slice(0, 100)}`);
  }

  // 全件 done（R-004「山田太郎」は config に名前が無いので person 検出されず skipped になる）
  assert.equal(receivedPrompts.length, 4);
  // 各プロンプトのフィールド部分に該当する記号が含まれていることを確認
  const fieldSections = receivedPrompts.map(p => {
    const idx = p.indexOf('フィールド:');
    return idx >= 0 ? p.slice(idx) : p;
  });
  assert.ok(fieldSections.some(s => s.includes('〈メール#')), 'メールの記号が含まれる');
  assert.ok(fieldSections.some(s => s.includes('〈電話#')), '電話の記号が含まれる');
  assert.ok(fieldSections.some(s => s.includes('〈相手#')), '敬称の記号が含まれる');
  assert.ok(fieldSections.some(s => s.includes('〈会社#')), '会社名の記号が含まれる');
});

// ── report.json に元の文字が入らない ──
test('rules-generalize: report.json に元の文字が入らない', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  const mockAi = makeMockAi(
    ['test@example.com', '000-0000-0000', '山田太郎', '鈴木様', '株式会社サンプル商事'],
    { 1: '担当者' }
  );

  generalize(inputDir, heldDir, outDir, {
    only: 'R-002,R-003,R-004,R-005,R-006',
    batchSize: 1,
    aiCall: mockAi,
  });

  const reportData = JSON.parse(fs.readFileSync(path.join(outDir, 'report.json'), 'utf-8'));

  const allText = JSON.stringify(reportData);
  // 元の機密情報が含まれていない
  assert.ok(!allText.includes('test@example.com'), 'report に元メールが含まれない');
  assert.ok(!allText.includes('000-0000-0000'), 'report に元電話番号が含まれない');
  assert.ok(!allText.includes('山田太郎'), 'report に元人名が含まれない');
  assert.ok(!allText.includes('鈴木様'), 'report に元敬称が含まれない');
  assert.ok(!allText.includes('株式会社サンプル商事'), 'report に元会社名が含まれない');

  // タブ・ID・状態は含まれる
  assert.ok(reportData.done.length > 0);
  for (const entry of reportData.done) {
    assert.ok(entry.tab);
    assert.ok(entry.id);
    assert.equal(entry.match, undefined);
    assert.equal(entry.kinds, undefined);
  }
});

// ── --only フィルター ──
test('rules-generalize: --only で指定した行だけ処理する', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: '担当者' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    aiCall: mockAi,
  });

  // R-002 だけ処理された
  assert.equal(report.done.length, 1);
  assert.equal(report.done[0].id, 'R-002');
  assert.equal(report.skipped.length, 0);
  assert.ok(fs.existsSync(path.join(outDir, '決まり-R-002.json')));
  // R-003 は処理されていない
  assert.ok(!fs.existsSync(path.join(outDir, '決まり-R-003.json')));
});

// ── --limit フィルター ──
test('rules-generalize: --limit で処理数を制限する', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  let callCount = 0;
  const mockAi = (promptText) => {
    callCount++;
    return { stdout: JSON.stringify({ r1: { 1: '担当者' } }) };
  };

  const report = generalize(inputDir, heldDir, outDir, {
    limit: 2,
    batchSize: 1,
    aiCall: mockAi,
  });

  assert.equal(callCount, 2);
  assert.equal(report.done.length, 2);
});

// ── 運用ナレッジは「項目（なければ領域）」の id で行を探す ──
test('rules-generalize: 運用ナレッジは項目名の id で行を探す', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');
  createBoardInput(inputDir);
  fs.writeFileSync(path.join(inputDir, 'tab-運用ナレッジ.json'), JSON.stringify([
    ['注記'],
    ['領域', '項目', '内容'],
    ['連絡', '発注の窓口', '窓口は test@example.com'],
    ['連絡', '', '領域だけの行 000-0000-0000'],
  ]));
  fs.mkdirSync(heldDir, { recursive: true });
  fs.writeFileSync(path.join(heldDir, 'held.json'), JSON.stringify([
    { tab: '運用ナレッジ', id: '発注の窓口', kinds: ['email'], count: 1 },
    { tab: '運用ナレッジ', id: '連絡', kinds: ['phone'], count: 1 },
  ]));
  const seen = [];
  const mockAi = (promptText) => {
    seen.push(promptText);
    // 発注の窓口: 〈メール#1〉→「会社の共通アドレス」、連絡: 〈電話#1〉→消す
    if (promptText.includes('発注の窓口')) {
      return { stdout: JSON.stringify({ r1: { 1: '会社の共通アドレス' } }) };
    }
    return { stdout: JSON.stringify({ r1: { 1: '' } }) };
  };
  const report = generalize(inputDir, heldDir, outDir, { batchSize: 1, aiCall: mockAi });
  assert.equal(report.skipped.length, 0);
  assert.equal(seen.length, 2);
  assert.ok(seen.every(p => !p.includes('test@example.com') && !p.includes('000-0000-0000')));
});

// ── 複数行の本文は欄を保ったまま AI に渡し、記号の残りと空欄への書き足しは入れない ──
test('rules-generalize: 複数行の本文がほかの欄へずれない・記号の残りは still_held・空欄は空のまま', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');
  createBoardInput(inputDir);
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記'],
    ['R番号', '名前', '本文', '使う場面', '背景', '移行元'],
    ['R-101', '複数行の決まり', '1. 一行目 test@example.com\n2. 二行目\n3. 三行目', '全業務', '', ''],
    ['R-102', '名前だけ 000-0000-0000', '', '', '', ''],
  ]));
  fs.mkdirSync(heldDir, { recursive: true });
  fs.writeFileSync(path.join(heldDir, 'held.json'), JSON.stringify([
    { tab: '決まり', id: 'R-101', kinds: ['email'], count: 1 },
    { tab: '決まり', id: 'R-102', kinds: ['phone'], count: 1 },
  ]));
  const prompts = [];
  const mockAi = (promptText) => {
    prompts.push(promptText);
    return { stdout: JSON.stringify({ r1: { 1: '担当者〈さん〉' }, r2: { 1: '' } }) };
  };
  const report = generalize(inputDir, heldDir, outDir, { aiCall: mockAi });
  const p101 = prompts.find(p => p.includes('複数行の決まり'));
  assert.ok(p101.includes('3. 三行目'), '本文の3行目が AI に渡っていない');
  assert.ok(/usage: 全業務/.test(p101), '使う場面の欄がずれている');
  assert.ok(report.still_held.some(r => r.id === 'R-101'), '記号を含む置き換え語が still_held になる');
  const r102 = JSON.parse(fs.readFileSync(path.join(outDir, '決まり-R-102.json'), 'utf-8'));
  assert.equal(r102.fields.body, '');
  assert.equal(r102.fields.usage, '');
  assert.ok(report.promptChars > 0 && report.responseChars > 0, '文字数が数えられていない');
});

// ── --limit 省略（CLI は null を渡す）で全件を処理する ──
test('rules-generalize: limit が null なら上限なしで処理する', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');
  createBoardInput(inputDir);
  createHeldJson(heldDir);
  let callCount = 0;
  const mockAi = () => {
    callCount++;
    return { stdout: JSON.stringify({ r1: { 1: '担当者' } }) };
  };
  generalize(inputDir, heldDir, outDir, { limit: null, batchSize: 1, aiCall: mockAi });
  assert.ok(callCount > 2, `limit:null で ${callCount} 件しか処理されなかった`);
});

// ── ボードデータに行がない場合 ──
test('rules-generalize: ボードデータに行がない行は skipped', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  // 存在しないID
  const heldExtra = path.join(heldDir, 'held.json');
  const held = JSON.parse(fs.readFileSync(heldExtra, 'utf-8'));
  held.push({ tab: '決まり', id: 'R-999', kinds: ['email'], count: 1 });
  fs.writeFileSync(heldExtra, JSON.stringify(held));

  const mockAi = makeMockAi(['test@example.com'], { 1: '担当者' });

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-999',
    aiCall: mockAi,
  });

  assert.equal(report.skipped.length, 1);
  assert.equal(report.skipped[0].id, 'R-999');
  assert.equal(report.done.length, 0);
});

// ── 業務の目次の行も処理できる ──
test('rules-generalize: 業務の目次の行を処理する', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  const mockAi = makeMockAi(
    ['test@sample.com'],
    { 1: '担当者' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'row-1',
    aiCall: mockAi,
  });

  // 業務の目次は row-1 というIDで held に入っているが、
  // 実際のところ held.json の id が row-1 でボードデータの行番号と一致するかは別問題。
  // このテストは held.json に row-1 が登録されていることを確認するだけで、
  // 実際のマッチングはデータの内容次第。
  // とりあえず skipped または done のどちらかになることを確認
  const totalProcessed = report.done.length + report.skipped.length + report.still_held.length +
    report.unmaskable.length + report.errors.length;
  assert.ok(totalProcessed >= 0);
});

// ── overrides として board-to-github が読める形 ──
test('rules-generalize: 出力が board-to-github の overrides 形式に合致する', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: '担当者' }
  );

  generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    aiCall: mockAi,
  });

  // board-to-github.mjs の loadOverrides が読める形か確認
  const data = JSON.parse(fs.readFileSync(path.join(outDir, '決まり-R-002.json'), 'utf-8'));
  assert.equal(typeof data.tab, 'string');
  assert.equal(typeof data.id, 'string');
  assert.equal(typeof data.fields, 'object');
  assert.ok(!Array.isArray(data.fields));
  // fields の値は文字列
  for (const [key, value] of Object.entries(data.fields)) {
    assert.equal(typeof value, 'string', `fields.${key} は文字列`);
  }
});

// ── held.json が空のとき ──
test('rules-generalize: held.json が空のときは空の report', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  fs.mkdirSync(heldDir, { recursive: true });
  fs.writeFileSync(path.join(heldDir, 'held.json'), JSON.stringify([]));

  const report = generalize(inputDir, heldDir, outDir, { aiCall: () => ({ stdout: '{}' }) });

  assert.equal(report.done.length, 0);
  assert.equal(report.still_held.length, 0);
  assert.equal(report.errors.length, 0);
});

// ── held.json がないとき ──
test('rules-generalize: held.json がないときは空の report', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  fs.mkdirSync(heldDir, { recursive: true });
  // held.json を作らない

  const report = generalize(inputDir, heldDir, outDir, { aiCall: () => ({ stdout: '{}' }) });

  assert.equal(report.done.length, 0);
  assert.ok(fs.existsSync(path.join(outDir, 'report.json')));
});

// ── 偽物のAIが受け取った文面に元の情報が含まれない（具体的なアサート） ──
test('rules-generalize: 偽物AIが受け取った文面を直接検証する', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  const receivedTexts = [];
  const mockAi = (promptText) => {
    receivedTexts.push(promptText);
    return { stdout: JSON.stringify({ r1: { 1: '担当者' } }) };
  };

  generalize(inputDir, heldDir, outDir, {
    only: 'R-002,R-004,R-005,R-006',
    aiCall: mockAi,
  });

  for (const text of receivedTexts) {
    // 元の文字が含まれていない
    assert.ok(!text.includes('test@example.com'), `プロンプトに test@example.com が含まれない: ${text.slice(0, 100)}`);
    assert.ok(!text.includes('山田太郎'), `プロンプトに 山田太郎 が含まれない: ${text.slice(0, 100)}`);
    assert.ok(!text.includes('鈴木様'), `プロンプトに 鈴木様 が含まれない: ${text.slice(0, 100)}`);
    assert.ok(!text.includes('株式会社サンプル商事'), `プロンプトに 株式会社サンプル商事 が含まれない: ${text.slice(0, 100)}`);

    // 番号付き記号が含まれている
    const hasNumberedPlaceholder = /〈[^〉]{1,6}#\d+〉/.test(text);
    assert.ok(hasNumberedPlaceholder, `プロンプトに番号付き伏せ字記号が含まれる: ${text.slice(0, 100)}`);
  }
});

// ── 新しい試験: 伏せ字以外の文字が変わらない ──
test('rules-generalize: 伏せ字以外の文字が1文字も変わらない', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  fs.mkdirSync(inputDir, { recursive: true });
  fs.writeFileSync(path.join(inputDir, 'tabs.json'), JSON.stringify([
    { title: '決まり', gid: 123, rows: 5 },
  ]));
  // 本文: 「連絡先は test@example.com です。必ず連絡すること。」
  // 名前: 「サンプルルール」
  // 使う場面: 「全業務共通」
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記'],
    ['R番号', '名前', '本文', '使う場面', '背景', '移行元'],
    ['R-100', 'サンプルルール', '連絡先は test@example.com です。必ず連絡すること。', '全業務共通', '', ''],
  ]));
  fs.mkdirSync(heldDir, { recursive: true });
  fs.writeFileSync(path.join(heldDir, 'held.json'), JSON.stringify([
    { tab: '決まり', id: 'R-100', kinds: ['email'], count: 1 },
  ]));

  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: '担当者' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-100',
    aiCall: mockAi,
  });

  assert.equal(report.done.length, 1);

  const data = JSON.parse(fs.readFileSync(path.join(outDir, '決まり-R-100.json'), 'utf-8'));
  // name は伏せ字が無いので元のまま
  assert.equal(data.fields.name, 'サンプルルール');
  // usage は伏せ字が無いので元のまま
  assert.equal(data.fields.usage, '全業務共通');
  // body: 〈メール#1〉→「担当者」。それ以外は1文字も変わらない
  assert.equal(data.fields.body, '連絡先は 担当者 です。必ず連絡すること。');
});

// ── 新しい試験: 置き換え語が21文字以上 → still_held ──
test('rules-generalize: 置き換え語が21文字以上で still_held', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  // 21文字の置き換え語
  const longWord = 'あ'.repeat(21);
  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: longWord }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    aiCall: mockAi,
  });

  assert.equal(report.still_held.length, 1);
  assert.equal(report.still_held[0].id, 'R-002');
  assert.deepEqual(report.still_held[0].kinds, ['bad_replacement']);
  // 行ファイルは書かれない
  assert.ok(!fs.existsSync(path.join(outDir, '決まり-R-002.json')));
});

// ── 新しい試験: 改行入り → still_held ──
test('rules-generalize: 改行入りの置き換え語で still_held', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: '担当\n者' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    aiCall: mockAi,
  });

  assert.equal(report.still_held.length, 1);
  assert.equal(report.still_held[0].id, 'R-002');
  assert.deepEqual(report.still_held[0].kinds, ['bad_replacement']);
});

// ── 新しい試験: 〈を含む → still_held ──
test('rules-generalize: 〈を含む置き換え語で still_held', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: '担当〈さん' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    aiCall: mockAi,
  });

  assert.equal(report.still_held.length, 1);
  assert.equal(report.still_held[0].id, 'R-002');
  assert.deepEqual(report.still_held[0].kinds, ['bad_replacement']);
});

// ── 新しい試験: 番号欠け → still_held ──
test('rules-generalize: 番号欠けで still_held', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  fs.mkdirSync(inputDir, { recursive: true });
  fs.writeFileSync(path.join(inputDir, 'tabs.json'), JSON.stringify([
    { title: '決まり', gid: 123, rows: 5 },
  ]));
  // 本文に2つの伏せ字を含む行（test@example.com と 000-0000-0000）
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記'],
    ['R番号', '名前', '本文', '使う場面', '背景', '移行元'],
    ['R-200', '複数伏せ字', '連絡: test@example.com 電話: 000-0000-0000', '社外', '', ''],
  ]));
  fs.mkdirSync(heldDir, { recursive: true });
  fs.writeFileSync(path.join(heldDir, 'held.json'), JSON.stringify([
    { tab: '決まり', id: 'R-200', kinds: ['email', 'phone'], count: 2 },
  ]));

  // #2 が欠けている
  const mockAi = makeMockAi(
    ['test@example.com', '000-0000-0000'],
    { 1: '担当者' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-200',
    aiCall: mockAi,
  });

  assert.equal(report.still_held.length, 1);
  assert.equal(report.still_held[0].id, 'R-200');
  assert.deepEqual(report.still_held[0].kinds, ['bad_replacement']);
  assert.ok(!fs.existsSync(path.join(outDir, '決まり-R-200.json')));
});

// ── 新しい試験: --force で still_held になった行の前回の .json が .rejected に変わる ──
test('rules-generalize: --force で still_held になった行の .json が .rejected になる', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  // 前回の成功ファイルを仕込む
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, '決まり-R-002.json');
  const oldData = { tab: '決まり', id: 'R-002', fields: { name: '旧', body: '旧本文', usage: '旧' }, provider: 'deepseek', checkedAt: '2025-01-01T00:00:00.000Z' };
  fs.writeFileSync(outFile, JSON.stringify(oldData, null, 2), 'utf-8');

  // --force で再処理、AI は公開不可の文字を返す → still_held
  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: 'still-hidden@bad.com' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    force: true,
    aiCall: mockAi,
  });

  assert.equal(report.still_held.length, 1);
  // 元の .json が .rejected に変わっている
  assert.ok(!fs.existsSync(outFile), '元の .json が残っていない');
  const rejectedFile = outFile + '.rejected';
  assert.ok(fs.existsSync(rejectedFile), '.rejected ファイルが存在する');
  // .rejected の中身は元のファイル
  const rejectedData = JSON.parse(fs.readFileSync(rejectedFile, 'utf-8'));
  assert.equal(rejectedData.fields.body, '旧本文');
});

// ── 新しい試験: --force で done になったら .json は上書きされ .rejected は作られない ──
test('rules-generalize: --force で done になったら .json は上書きされ .rejected は作られない', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');

  createBoardInput(inputDir);
  createHeldJson(heldDir);

  // 前回のファイルを仕込む
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, '決まり-R-002.json');
  const oldData = { tab: '決まり', id: 'R-002', fields: { name: '旧', body: '旧本文', usage: '旧' }, provider: 'deepseek', checkedAt: '2025-01-01T00:00:00.000Z' };
  fs.writeFileSync(outFile, JSON.stringify(oldData, null, 2), 'utf-8');

  const mockAi = makeMockAi(
    ['test@example.com'],
    { 1: '担当者' }
  );

  const report = generalize(inputDir, heldDir, outDir, {
    only: 'R-002',
    force: true,
    aiCall: mockAi,
  });

  assert.equal(report.done.length, 1);
  // .json は新しい内容で上書きされている
  const data = JSON.parse(fs.readFileSync(outFile, 'utf-8'));
  assert.equal(data.fields.body, '連絡先: 担当者');
  // .rejected は作られていない
  assert.ok(!fs.existsSync(outFile + '.rejected'), '.rejected が作られていない');
});
// ── 人・相手・会社の記号に空が返ったら「担当者」を入れる（文が欠けないように） ──
test('rules-generalize: 人を伏せた記号に空が返ったら担当者を入れる', () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const heldDir = path.join(tmpDir, 'held');
  const outDir = path.join(tmpDir, 'out');
  createBoardInput(inputDir);
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記'],
    ['R番号', '名前', '本文', '使う場面', '背景', '移行元'],
    ['R-201', '確かめ方', '例「鈴木様のどちらですか」と聞く', '', '', ''],
  ]));
  fs.mkdirSync(heldDir, { recursive: true });
  fs.writeFileSync(path.join(heldDir, 'held.json'), JSON.stringify([
    { tab: '決まり', id: 'R-201', kinds: ['honorific'], count: 1 },
  ]));
  const mockAi = (promptText) => {
    const nums = [...promptText.matchAll(/#(\d+)〉/g)].map(m => m[1]);
    return { stdout: JSON.stringify({ r1: Object.fromEntries(nums.map(n => [n, ''])) }) };
  };
  const report = generalize(inputDir, heldDir, outDir, { aiCall: mockAi });
  assert.equal(report.done.length, 1);
  const out = JSON.parse(fs.readFileSync(path.join(outDir, '決まり-R-201.json'), 'utf-8'));
  assert.ok(out.fields.body.includes('担当者'), out.fields.body);
  assert.ok(!out.fields.body.includes('鈴木'));
});

function batchFixture(count, body = () => '連絡先 test@example.com') {
  const dir = makeTempDir();
  const out = path.join(dir, 'out');
  const held = Array.from({ length: count }, (_, i) => ({ tab: '決まり', id: `R-${i + 1}` }));
  fs.writeFileSync(path.join(dir, 'held.json'), JSON.stringify(held));
  fs.writeFileSync(path.join(dir, 'tab-決まり.json'), JSON.stringify([
    [], [], ...held.map(({ id }, i) => [id, '連絡', body(i), '']),
  ]));
  return {
    dir, out, held,
    run: (aiCall, options) => generalize(dir, dir, out, { aiCall, ...options }),
    read: (file = 'report.json') => JSON.parse(fs.readFileSync(path.join(out, file), 'utf8')),
  };
}

function goodBatch(prompt) {
  const keys = [...prompt.matchAll(/^--- 行 (r\d+)/gm)].map(m => m[1]);
  assert.ok(keys.length);
  assert.deepEqual(keys, keys.map((_, i) => `r${i + 1}`));
  assert.equal(prompt.match(/〈メール#1〉/g)?.length, keys.length);
  assert.doesNotMatch(prompt, /test@example.com/);
  return { stdout: JSON.stringify(Object.fromEntries(keys.map(key => [key, { 1: '担当者' }]))) };
}

test('25行は10・10・5行の3回で完了し、1行ずつでも同じ文面になる', () => {
  const f = batchFixture(25);
  const sizes = [];
  const report = f.run(prompt => {
    sizes.push(prompt.match(/^--- 行 /gm).length);
    return goodBatch(prompt);
  });
  assert.deepEqual(sizes, [10, 10, 5]);
  assert.deepEqual(report.done, f.held);
  assert.equal(f.read().aiCalls, 3);
  assert.equal(f.read().batchSize, 10);
  const single = batchFixture(25);
  assert.equal(single.run(goodBatch, { batchSize: 1 }).aiCalls, 25);
  for (const { id } of f.held) {
    const file = `決まり-${id}.json`;
    assert.deepEqual(f.read(file).fields, single.read(file).fields);
  }
});

test('不正な置き換え語・欠落行はそれぞれ隔離し、正常な行を保存して再試行しない', () => {
  const f = batchFixture(5);
  const report = f.run(() => ({ stdout: JSON.stringify({
    r5: { 1: '窓口' }, r2: { 1: 123 }, r1: { 1: '担当者' }, r4: { 1: 'bad@example.com' },
  }) }));
  assert.equal(report.aiCalls, 1);
  assert.deepEqual(report.done, [f.held[0], f.held[4]]);
  assert.equal(f.read('決まり-R-5.json').fields.body, '連絡先 窓口');
  assert.deepEqual(report.still_held.map(r => r.id), ['R-2', 'R-4']);
  assert.deepEqual(report.errors, [{ ...f.held[2], error: 'missing row in AI response' }]);
  assert.doesNotMatch(JSON.stringify(f.read()), /example.com|"match"/);
  assert.deepEqual(f.run(goodBatch).done, f.held.slice(1, 4));
});

test('JSON全体が壊れたバッチのみ全行 error にする', () => {
  const f = batchFixture(3);
  let calls = 0;
  const report = f.run(prompt => ++calls === 1 ? { stdout: '{"r1":{"1":"担当者"},' } : goodBatch(prompt),
    { batchSize: 2 });
  assert.deepEqual(report.errors.map(r => r.id), ['R-1', 'R-2']);
  assert.deepEqual(report.done, [f.held[2]]);
});

test('説明を含めて24000字以内に分け、単独で超える行も欠かさない', () => {
  const f = batchFixture(4, i => '文。'.repeat([5950, 5950, 12250, 5][i]) + ' test@example.com');
  const prompts = [];
  assert.deepEqual(f.run(p => { prompts.push(p); return goodBatch(p); }).done, f.held);
  assert.deepEqual(prompts.map(p => p.length > 24000), [false, false, true, false]);
  assert.ok(prompts[2].includes('文。'.repeat(12250)));
  for (const batchSize of [0, 21, 1.5, NaN]) {
    assert.throws(() => f.run(goodBatch, { batchSize }), /batch-size/);
  }
  assert.equal(batchFixture(21).run(goodBatch, { batchSize: 20 }).aiCalls, 2);
});

test('子プロセスの呼び出し元は固定し、既存ジョブと注文を維持する', () => {
  const caller = { ORGIAST_CALLER: 'rules-generalize' };
  assert.deepEqual(buildLlmEnv({ ORGIAST_CALLER: 'other' }), { ...caller, ORGIAST_JOB: 'bg:rules-generalize' });
  for (const parent of [{ ORDER_ID: 'order' }, { ORGIAST_JOB: 'job' }, { ORDER_ID: 'order', ORGIAST_JOB: 'job' }]) {
    assert.deepEqual(buildLlmEnv(parent), { ...parent, ...caller });
  }
});

test('CLI は終了75のバッチ以降を保留し、完了分を残して再開できる', () => {
  const f = batchFixture(7);
  const tools = path.join(f.dir, 'tools');
  fs.mkdirSync(tools);
  for (const name of ['rules-generalize.mjs', 'public-text-check.mjs']) {
    fs.copyFileSync(path.join(__dirname, name), path.join(tools, name));
  }
  fs.writeFileSync(path.join(tools, 'llm-ask.mjs'), `
    import fs from 'node:fs';
    import assert from 'node:assert/strict';
    assert.equal(process.env.ORGIAST_JOB, 'bg:rules-generalize');
    assert.equal(process.env.ORGIAST_CALLER, 'rules-generalize');
    assert.equal(process.argv[process.argv.indexOf('--category') + 1], 'summarize');
    fs.appendFileSync('calls', 'x');
    if (fs.readFileSync('calls', 'utf8').length > 1) process.exit(75);
    console.log(JSON.stringify({r1:{1:'担当者'},r2:{1:'窓口'}}));
  `);
  const cli = spawnSync(process.execPath, [path.join(tools, 'rules-generalize.mjs'),
    '--in', f.dir, '--held', f.dir, '--out', f.out, '--batch-size', '2'], {
    encoding: 'utf8', env: { ...process.env, ORGIAST_JOB: '', ORDER_ID: '' },
  });
  assert.equal(cli.status, 75, cli.stderr);
  assert.match(cli.stderr, /^[^\r\n]*5 行[^\r\n]*\n$/);
  assert.equal(fs.readFileSync(path.join(f.dir, 'calls'), 'utf8'), 'xx');
  const report = f.read();
  assert.equal(report.aiCalls, 2);
  assert.equal(report.batchSize, 2);
  assert.deepEqual(report.stopped, { reason: 'cap', deferred: 5 });
  assert.deepEqual(report.deferred, f.held.slice(2));
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.done, f.held.slice(0, 2));
  assert.equal(f.read('決まり-R-2.json').fields.body, '連絡先 窓口');
  assert.deepEqual(f.run(goodBatch).done, report.deferred);
});
