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

test('board-to-github: .generated.json が書かれる', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  createTestInput(inputDir);

  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });
  fs.writeFileSync(path.join(pkDir, '04_メール送信の作法.md'), '# test');
  fs.writeFileSync(path.join(pkDir, '07_中古品の探し方.md'), '# test');

  const { generate } = await import('./board-to-github.mjs');
  generate(inputDir, outputDir, heldDir);

  const genPath = path.join(outputDir, 'kimari', '.generated.json');
  assert.ok(fs.existsSync(genPath), '.generated.json が存在する');
  const gen = JSON.parse(fs.readFileSync(genPath, 'utf-8'));
  assert.ok(Array.isArray(gen.files), 'files が配列');
  assert.ok(Array.isArray(gen.stubbed), 'stubbed が配列');
  // R-001 と R-003 は公開可能 → generated
  assert.ok(gen.files.includes('R-001.md'), 'R-001.md が files に含まれる');
  assert.ok(gen.files.includes('R-003.md'), 'R-003.md が files に含まれる');
  // R-002 は held（test@example.com）→ files に含まれない
  assert.ok(!gen.files.includes('R-002.md'), 'R-002.md は files に含まれない');
  // 初回実行なので stubbed は空
  assert.equal(gen.stubbed.length, 0, '初回の stubbed は空');
});

test('board-to-github: 止めた行のファイルを未移行で上書き', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  // 1回目の入力: R-002 は公開可能な内容
  fs.writeFileSync(path.join(inputDir, 'tabs.json'), JSON.stringify([
    { title: '決まり', gid: 123, rows: 10 },
    { title: '業務の目次', gid: 456, rows: 5 },
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
    ['R-001', 'テストルール1', 'これはテストのルール本文です。', '全業務共通', '背景: テスト用', '旧正本から移行'],
    ['R-002', '公開できるルール', '公開可能なルール本文です。', '社外送信', '背景: 通常', '新設'],
    ['R-003', 'もう一つのテストルール', '別のテストルールの本文です。', '購入・発注', '背景: 購入用', '旧正本から移行'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-業務の目次.json'), JSON.stringify([
    ['注記: テスト用'],
    ['業務', 'こんなとき', '読むWikiページ', '読む決まり', '運用ナレッジ'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-必読.json'), JSON.stringify([
    ['注記: テスト用'],
    ['番号', '決まり'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-憲法.json'), JSON.stringify([
    ['注記: テスト用'],
    ['番号', '決まり'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-運用ナレッジ.json'), JSON.stringify([
    ['領域', '項目', '内容', '担当PC', '最終更新', '根拠'],
  ]));

  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });

  const { generate } = await import('./board-to-github.mjs');

  // 1回目: 全行公開可能 → 3ファイル生成
  generate(inputDir, outputDir, heldDir);

  // R-002.md が生成されている
  const r2Path = path.join(outputDir, 'kimari', 'R-002.md');
  assert.ok(fs.existsSync(r2Path), '1回目: R-002.md が存在');
  let r2Content = fs.readFileSync(r2Path, 'utf-8');
  assert.ok(r2Content.includes('公開できるルール'), '1回目: R-002.md に正しい内容');

  // 2回目の入力: R-002 に公開できない情報を追加
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
    ['R-001', 'テストルール1', 'これはテストのルール本文です。', '全業務共通', '背景: テスト用', '旧正本から移行'],
    ['R-002', '公開できない情報を含むルール', '連絡先: test@example.com', '社外送信', '背景: 機密情報', '新設'],
    ['R-003', 'もう一つのテストルール', '別のテストルールの本文です。', '購入・発注', '背景: 購入用', '旧正本から移行'],
  ]));

  // 2回目: R-002 が held → R-002.md は未移行で上書き
  generate(inputDir, outputDir, heldDir);

  // R-002.md はまだ存在する（削除しない）
  assert.ok(fs.existsSync(r2Path), '2回目: R-002.md は削除されない');
  r2Content = fs.readFileSync(r2Path, 'utf-8');
  assert.ok(r2Content.includes('非公開のため未移行'), '2回目: R-002.md は未移行の1行');

  // .generated.json の stubbed に R-002.md が入っている
  const genPath = path.join(outputDir, 'kimari', '.generated.json');
  const gen = JSON.parse(fs.readFileSync(genPath, 'utf-8'));
  assert.ok(gen.stubbed.includes('R-002.md'), 'stubbed に R-002.md');
});

test('board-to-github: ボードから消えた行も未移行で上書き', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  // 1回目の入力: R-001, R-002, R-003 すべて公開可能
  fs.writeFileSync(path.join(inputDir, 'tabs.json'), JSON.stringify([
    { title: '決まり', gid: 123, rows: 10 },
    { title: '業務の目次', gid: 456, rows: 5 },
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
    ['R-001', 'テストルール1', 'これはテストのルール本文です。', '全業務共通', '背景: テスト用', '旧正本から移行'],
    ['R-002', 'ルール2', '公開可能なルールです。', '社外送信', '背景: 通常', '新設'],
    ['R-003', 'ルール3', 'もう一つの公開可能なルールです。', '購入', '背景: 購入用', '旧正本から移行'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-業務の目次.json'), JSON.stringify([
    ['注記: テスト用'],
    ['業務', 'こんなとき', '読むWikiページ', '読む決まり', '運用ナレッジ'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-必読.json'), JSON.stringify([
    ['注記: テスト用'],
    ['番号', '決まり'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-憲法.json'), JSON.stringify([
    ['注記: テスト用'],
    ['番号', '決まり'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-運用ナレッジ.json'), JSON.stringify([
    ['領域', '項目', '内容', '担当PC', '最終更新', '根拠'],
  ]));

  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });

  const { generate } = await import('./board-to-github.mjs');

  // 1回目: 3ファイル生成
  generate(inputDir, outputDir, heldDir);

  assert.ok(fs.existsSync(path.join(outputDir, 'kimari', 'R-003.md')), '1回目: R-003.md が存在');

  // 2回目の入力: R-003 をボードから消す
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
    ['R-001', 'テストルール1', 'これはテストのルール本文です。', '全業務共通', '背景: テスト用', '旧正本から移行'],
    ['R-002', 'ルール2', '公開可能なルールです。', '社外送信', '背景: 通常', '新設'],
  ]));

  // 2回目: R-003 がボードから消えたので未移行で上書き
  generate(inputDir, outputDir, heldDir);

  const r3Path = path.join(outputDir, 'kimari', 'R-003.md');
  assert.ok(fs.existsSync(r3Path), '2回目: R-003.md は削除されない');
  const r3Content = fs.readFileSync(r3Path, 'utf-8');
  assert.ok(r3Content.includes('非公開のため未移行'), '2回目: R-003.md は未移行の1行');
});

test('board-to-github: ファイル数が減らない', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });

  // 1回目: 2行
  fs.writeFileSync(path.join(inputDir, 'tabs.json'), JSON.stringify([
    { title: '決まり', gid: 123, rows: 10 },
    { title: '業務の目次', gid: 456, rows: 5 },
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
    ['R-001', 'ルール1', '公開可能なルールです。', '全業務共通', '背景: テスト用', '旧正本から移行'],
    ['R-002', 'ルール2', '別の公開可能なルールです。', '社外送信', '背景: 通常', '新設'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-業務の目次.json'), JSON.stringify([
    ['注記: テスト用'],
    ['業務', 'こんなとき', '読むWikiページ', '読む決まり', '運用ナレッジ'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-必読.json'), JSON.stringify([
    ['注記: テスト用'],
    ['番号', '決まり'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-憲法.json'), JSON.stringify([
    ['注記: テスト用'],
    ['番号', '決まり'],
  ]));
  fs.writeFileSync(path.join(inputDir, 'tab-運用ナレッジ.json'), JSON.stringify([
    ['領域', '項目', '内容', '担当PC', '最終更新', '根拠'],
  ]));

  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });

  const { generate } = await import('./board-to-github.mjs');

  // 1回目: 2ファイル生成
  generate(inputDir, outputDir, heldDir);

  const kimariDir = path.join(outputDir, 'kimari');
  const files1 = fs.readdirSync(kimariDir).filter(f => f.endsWith('.md'));
  assert.equal(files1.length, 2, '1回目: 2ファイル');

  // 2回目の入力: 1行だけ
  fs.writeFileSync(path.join(inputDir, 'tab-決まり.json'), JSON.stringify([
    ['注記: テスト用データ'],
    ['R番号', '名前', '本文', '使う場面', '決定・出典・背景', '移行元・移行日'],
    ['R-001', 'ルール1', '公開可能なルールです。', '全業務共通', '背景: テスト用', '旧正本から移行'],
  ]));

  // 2回目: 1ファイルだけ生成されるが、R-002.md は未移行で残る
  generate(inputDir, outputDir, heldDir);

  const files2 = fs.readdirSync(kimariDir).filter(f => f.endsWith('.md'));
  assert.ok(files2.length >= 2, '2回目: ファイル数が減らない（2以上）');
  assert.ok(files2.includes('R-002.md'), '2回目: R-002.md が残っている');
  const r2Content = fs.readFileSync(path.join(kimariDir, 'R-002.md'), 'utf-8');
  assert.ok(r2Content.includes('非公開のため未移行'), '2回目: R-002.md は未移行');
});

test('board-to-github: overrides で止められた行が公開される', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  const overridesDir = path.join(tmpDir, 'overrides');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });
  fs.mkdirSync(overridesDir, { recursive: true });

  createTestInput(inputDir);

  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });
  fs.writeFileSync(path.join(pkDir, '04_メール送信の作法.md'), '# test');
  fs.writeFileSync(path.join(pkDir, '07_中古品の探し方.md'), '# test');

  // R-002 の上書き: test@example.com を含まない一般化した文面
  fs.writeFileSync(path.join(overridesDir, 'r002-override.json'), JSON.stringify({
    tab: '決まり',
    id: 'R-002',
    fields: {
      name: '公開情報を含むルール',
      body: '連絡先は各担当者へ問い合わせてください。',
      usage: '社外送信',
    },
  }));

  const { generate } = await import('./board-to-github.mjs');
  generate(inputDir, outputDir, heldDir, overridesDir);

  // R-002.md が生成されている（overrides で test@example.com が除去された）
  const r2Path = path.join(outputDir, 'kimari', 'R-002.md');
  assert.ok(fs.existsSync(r2Path), 'overrides で R-002.md が生成された');
  const r2Content = fs.readFileSync(r2Path, 'utf-8');
  assert.ok(r2Content.includes('公開情報を含むルール'), 'override された名前');
  assert.ok(r2Content.includes('連絡先は各担当者へ'), 'override された本文');
  assert.ok(!r2Content.includes('test@example.com'), '公開不可の文字が残っていない');
  assert.ok(r2Content.includes('作戦ボード「決まり」タブの同じR番号'), '一般化した行には具体名の在りかの注記が付く');
  const r1Content = fs.readFileSync(path.join(outputDir, 'kimari', 'R-001.md'), 'utf-8');
  assert.ok(!r1Content.includes('作戦ボード「決まり」タブの同じR番号'), '一般化していない行には注記を付けない');

  // held.json に R-002 のエントリがない（公開された）
  const heldPath = path.join(heldDir, 'held.json');
  if (fs.existsSync(heldPath)) {
    const held = JSON.parse(fs.readFileSync(heldPath, 'utf-8'));
    assert.ok(!held.some(h => h.tab === '決まり' && h.id === 'R-002'), 'R-002 は held に含まれない');
  }
});

test('board-to-github: overrides でも公開してはいけない文字は止める', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  const overridesDir = path.join(tmpDir, 'overrides');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });
  fs.mkdirSync(overridesDir, { recursive: true });

  createTestInput(inputDir);

  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });
  fs.writeFileSync(path.join(pkDir, '04_メール送信の作法.md'), '# test');
  fs.writeFileSync(path.join(pkDir, '07_中古品の探し方.md'), '# test');

  // overrides にも公開不可のメールアドレスが含まれている
  fs.writeFileSync(path.join(overridesDir, 'r002-bad-override.json'), JSON.stringify({
    tab: '決まり',
    id: 'R-002',
    fields: {
      body: '連絡先は override@example.com まで',
    },
  }));

  const { generate } = await import('./board-to-github.mjs');
  generate(inputDir, outputDir, heldDir, overridesDir);

  // R-002.md は生成されない（held のまま）
  const r2Path = path.join(outputDir, 'kimari', 'R-002.md');
  assert.ok(!fs.existsSync(r2Path), 'override でも公開不可の文字があれば held');

  // held.json に R-002 のエントリがある
  const heldPath = path.join(heldDir, 'held.json');
  assert.ok(fs.existsSync(heldPath));
  const held = JSON.parse(fs.readFileSync(heldPath, 'utf-8'));
  assert.ok(held.some(h => h.tab === '決まり' && h.id === 'R-002'), 'R-002 は held');
});

test('board-to-github: overrides を使っても最終検査を通る', async () => {
  const tmpDir = makeTempDir();
  const inputDir = path.join(tmpDir, 'input');
  const outputDir = path.join(tmpDir, 'output');
  const heldDir = path.join(tmpDir, 'held');
  const overridesDir = path.join(tmpDir, 'overrides');
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(heldDir, { recursive: true });
  fs.mkdirSync(overridesDir, { recursive: true });

  createTestInput(inputDir);

  const pkDir = path.join(outputDir, 'portable-knowhow');
  fs.mkdirSync(pkDir, { recursive: true });
  fs.writeFileSync(path.join(pkDir, '04_メール送信の作法.md'), '# test');
  fs.writeFileSync(path.join(pkDir, '07_中古品の探し方.md'), '# test');

  // R-002 の clean な上書き
  fs.writeFileSync(path.join(overridesDir, 'r002-clean.json'), JSON.stringify({
    tab: '決まり',
    id: 'R-002',
    fields: {
      name: '公開ルール',
      body: '公開可能な本文です。',
      usage: '全業務共通',
    },
  }));

  const { generate } = await import('./board-to-github.mjs');
  const stats = generate(inputDir, outputDir, heldDir, overridesDir);

  // 最終検査が通っている
  assert.equal(stats.finalScanHits, 0, '最終検査0件');
  assert.equal(stats.kimariOutput, 3, '全3件出力');
  assert.equal(stats.kimariHeld, 0, 'held 0件');
});