import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// テンポラリディレクトリを作成
function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'board-test-'));
}

// テスト用の入力JSONを作成
function createTestInput(tmpDir) {
  // tabs.json
  fs.writeFileSync(path.join(tmpDir, 'tabs.json'), JSON.stringify([
    { title: '決まり', gid: 123, rows: 10 },
    { title: '業務の目次', gid: 456, rows: 5 },
  ]));

  // tab-決まり.json
  fs.writeFileSync(path.join(tmpDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
    ['R-001', 'テストルール1', 'これはテストのルール本文です。', '全業務共通', '背景: テスト用', '旧正本から移行'],
    ['R-002', '公開できない情報を含むルール', '連絡先: test@example.com', '社外送信', '背景: 機密情報', '新設'],
    ['R-003', 'もう一つのテストルール', '別のテストルールの本文です。', '購入・発注', '背景: 購入用', '旧正本から移行'],
  ]));

  // tab-業務の目次.json
  fs.writeFileSync(path.join(tmpDir, 'tab-業務の目次.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['業務', 'こんなとき', '読むWikiページ', '読む決まり（R-番号）・正本の節（「」）', '読む運用ナレッジの領域'],
    ['社外送信', 'メール送信', '04_メール送信の作法', '決まり R-001（テストルール1）', 'メール送信'],
    ['購入', '発注', '07_中古品の探し方', '決まり R-003（もう一つのテストルール）・「旧正本の節A」', '購入'],
    ['全業務', '共通', '', '決まり R-002（公開できないルール）', ''],
  ]));

  // tab-必読.json
  fs.writeFileSync(path.join(tmpDir, 'tab-必読.json'), JSON.stringify([
    ['注記: テスト用'],
    ['番号', '決まり'],
    ['1', '最初にこのタブを読む'],
    ['2', '仕事の前に業務の目次を確認する'],
  ]));

  // tab-憲法.json
  fs.writeFileSync(path.join(tmpDir, 'tab-憲法.json'), JSON.stringify([
    ['注記: テスト用'],
    ['番号', '決まり', '金さんの直し'],
    ['1', '目的は経常利益3億円', ''],
    ['2', '手間が一番高いコスト', ''],
  ]));

  // tab-運用ナレッジ.json
  fs.writeFileSync(path.join(tmpDir, 'tab-運用ナレッジ.json'), JSON.stringify([
    ['領域', '項目', '内容', '担当PC', '最終更新', '根拠'],
    ['カフェ', '体制', '保奈美さんと岡崎さんの2人', '015', '2026-12-11', '金さん明示'],
  ]));
}

test('board-to-github: 正常な生成', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  createTestInput(inputDir);

  // portable-knowhow のスタブを作成
  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });
  fs.writeFileSync(path.join(pkDir, '04_メール送信の作法.md'), '# test');
  fs.writeFileSync(path.join(pkDir, '07_中古品の探し方.md'), '# test');

  const { generate } = await import('./board-to-github.mjs');
  const stats = generate(inputDir, outputDir, heldDir);

  // 統計の検証
  assert.equal(stats.kimariTotal, 3);
  assert.equal(stats.kimariOutput, 2); // R-002 はメールアドレスを含むので held
  assert.equal(stats.kimariHeld, 1);
  assert.equal(stats.gyomuRowCount, 3);
  // 最終検査は0件
  assert.equal(stats.finalScanHits, 0);
});

test('board-to-github: 決まりファイルの内容', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  createTestInput(inputDir);

  const { generate } = await import('./board-to-github.mjs');
  generate(inputDir, outputDir, heldDir);

  // R-001.md が生成されている
  const r1Path = path.join(outputDir, 'kimari', 'R-001.md');
  assert.ok(fs.existsSync(r1Path));
  const r1Content = fs.readFileSync(r1Path, 'utf-8');
  assert.ok(r1Content.includes('# R-001 テストルール1'));
  assert.ok(r1Content.includes('テストのルール本文'));
  assert.ok(!r1Content.includes('背景')); // 背景列は出さない
  assert.ok(!r1Content.includes('旧正本')); // 移行元は出さない

  // R-002.md は生成されない（held になる）
  const r2Path = path.join(outputDir, 'kimari', 'R-002.md');
  assert.ok(!fs.existsSync(r2Path));

  // R-003.md が生成されている
  const r3Path = path.join(outputDir, 'kimari', 'R-003.md');
  assert.ok(fs.existsSync(r3Path));
});

test('board-to-github: held.json の出力（新形式）', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  createTestInput(inputDir);

  const { generate } = await import('./board-to-github.mjs');
  generate(inputDir, outputDir, heldDir);

  const heldPath = path.join(heldDir, 'held.json');
  assert.ok(fs.existsSync(heldPath));
  const held = JSON.parse(fs.readFileSync(heldPath, 'utf-8'));
  assert.equal(held.length, 1);
  assert.equal(held[0].tab, '決まり');
  assert.equal(held[0].id, 'R-002');
  assert.ok(held[0].kinds.includes('email'));
  assert.ok(typeof held[0].count === 'number');
  // match 文字列を含まない
  assert.equal(held[0].match, undefined);
  assert.equal(held[0].reasons, undefined);
});

test('board-to-github: INDEX.md の内容', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  createTestInput(inputDir);

  // portable-knowhow のスタブ
  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });
  fs.writeFileSync(path.join(pkDir, '04_メール送信の作法.md'), '# test');
  fs.writeFileSync(path.join(pkDir, '07_中古品の探し方.md'), '# test');

  const { generate } = await import('./board-to-github.mjs');
  generate(inputDir, outputDir, heldDir);

  const indexPath = path.join(outputDir, 'INDEX.md');
  assert.ok(fs.existsSync(indexPath));
  const indexContent = fs.readFileSync(indexPath, 'utf-8');

  // 入口の3行
  assert.ok(indexContent.includes('INDEX.md'));
  assert.ok(indexContent.includes('kimari/'));
  assert.ok(indexContent.includes('portable-knowhow/'));

  // R-001 へのリンク（出力されたのでリンク）
  assert.ok(indexContent.includes('[R-001](kimari/R-001.md)'));

  // R-002 は未移行（held になったので）
  assert.ok(indexContent.includes('R-002（未移行）'));

  // R-003 へのリンク（出力されたのでリンク）
  assert.ok(indexContent.includes('[R-003](kimari/R-003.md)'));

  // 旧正本の節
  assert.ok(indexContent.includes('旧正本の節'));
  assert.ok(indexContent.includes('旧正本の節A'));

  // Wikiページへのリンク
  assert.ok(indexContent.includes('[04_メール送信の作法](portable-knowhow/04_メール送信の作法.md)'));
});

test('board-to-github: 2回実行で同じ結果', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir1 = path.join(tmpDir, 'output1');
  const outputDir2 = path.join(tmpDir, 'output2');
  const heldDir1 = path.join(tmpDir, 'held1');
  const heldDir2 = path.join(tmpDir, 'held2');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir1, { recursive: true });
  fs.mkdirSync(outputDir2, { recursive: true });
  fs.mkdirSync(heldDir1, { recursive: true });
  fs.mkdirSync(heldDir2, { recursive: true });

  createTestInput(inputDir);

  // portable-knowhow のスタブ
  const pkDir = path.join(outputDir1, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });
  fs.writeFileSync(path.join(pkDir, '04_メール送信の作法.md'), '# test');
  fs.writeFileSync(path.join(pkDir, '07_中古品の探し方.md'), '# test');
  const pkDir2 = path.join(outputDir2, 'portable-knowhow');
  fs.mkdirSync(pkDir2, { recursive: true });
  fs.writeFileSync(path.join(pkDir2, '04_メール送信の作法.md'), '# test');
  fs.writeFileSync(path.join(pkDir2, '07_中古品の探し方.md'), '# test');

  const { generate } = await import('./board-to-github.mjs');
  const stats1 = generate(inputDir, outputDir1, heldDir1);
  const stats2 = generate(inputDir, outputDir2, heldDir2);

  // 統計が同じ
  assert.equal(stats1.kimariTotal, stats2.kimariTotal);
  assert.equal(stats1.kimariOutput, stats2.kimariOutput);
  assert.equal(stats1.kimariHeld, stats2.kimariHeld);
  assert.equal(stats1.gyomuRowCount, stats2.gyomuRowCount);

  // 生成ファイルが同じ
  const files1 = fs.readdirSync(path.join(outputDir1, 'kimari')).sort();
  const files2 = fs.readdirSync(path.join(outputDir2, 'kimari')).sort();
  assert.deepEqual(files1, files2);

  for (const f of files1) {
    const c1 = fs.readFileSync(path.join(outputDir1, 'kimari', f), 'utf-8');
    const c2 = fs.readFileSync(path.join(outputDir2, 'kimari', f), 'utf-8');
    assert.equal(c1, c2);
  }
});

test('board-to-github: 背景列を出力しない', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  createTestInput(inputDir);

  const { generate } = await import('./board-to-github.mjs');
  generate(inputDir, outputDir, heldDir);

  const r1Content = fs.readFileSync(path.join(outputDir, 'kimari', 'R-001.md'), 'utf-8');
  // 背景（5列目）の文字は出力しない
  assert.ok(!r1Content.includes('テスト用'));
  // 使う場面は出力する
  assert.ok(r1Content.includes('全業務共通'));
});

test('board-to-github: 業務の目次で止めた行は「非公開のため未移行」', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  // 機密情報を含む業務の目次行を作成
  fs.writeFileSync(path.join(inputDir, 'tabs.json'), JSON.stringify([
    { title: '決まり', gid: 123, rows: 10 },
    { title: '業務の目次', gid: 456, rows: 5 },
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-業務の目次.json'), JSON.stringify([
    ['注記: テスト用'],
    ['業務', 'こんなとき', '読むWikiページ', '読む決まり', '運用ナレッジ'],
    ['社外送信', 'test@example.comを含む', '04_メール送信の作法', '', ''],
  ]));

  const { generate } = await import('./board-to-github.mjs');
  generate(inputDir, outputDir, heldDir);

  const indexContent = fs.readFileSync(path.join(outputDir, 'INDEX.md'), 'utf-8');
  // 止めた行に「非公開のため未移行」が入っている
  assert.ok(indexContent.includes('非公開のため未移行'));

  // held.json に業務の目次のエントリがある
  const held = JSON.parse(fs.readFileSync(path.join(heldDir, 'held.json'), 'utf-8'));
  assert.ok(held.some(h => h.tab === '業務の目次'));
});
