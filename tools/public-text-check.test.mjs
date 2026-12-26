import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkPublicText, loadNames, loadRomajiNames } from './public-text-check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

// ── メールアドレス ──
test('checkPublicText: メールアドレスを検出する', () => {
  const r = checkPublicText('連絡先: test@example.com', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'email'));
  assert.equal(r.hits.length, 1);
});

test('checkPublicText: 自社ドメインのメールアドレスも検出する', () => {
  const r = checkPublicText('メール: test@orgiast.jp', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'email'));
});

// ── 電話番号 ──
test('checkPublicText: 電話番号（ハイフン区切り）を検出する', () => {
  const r = checkPublicText('電話: 03-1234-5678', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'phone'));

  const r2 = checkPublicText('TEL: 090-1234-5678', { names: [] });
  assert.ok(r2.hits.some(h => h.kind === 'phone'));
});

test('checkPublicText: 電話番号（10〜11桁連続）を検出する', () => {
  const r = checkPublicText('電話: 09012345678', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'phone'));
});

test('checkPublicText: 電話番号（国際形式 +81）を検出する', () => {
  const r = checkPublicText('Phone: +81-3-1234-5678', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'phone'));
});

test('checkPublicText: 日付（20261225）を電話番号と誤検出しない', () => {
  const r = checkPublicText('日付: 20261225', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'phone'));
});

test('checkPublicText: 日付+時刻（20261225-1500）を電話番号と誤検出しない', () => {
  const r = checkPublicText('時刻: 20261225-1500', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'phone'));
});

// ── URL ──
test('checkPublicText: private_url を検出する', () => {
  const r = checkPublicText('https://docs.google.com/spreadsheets/d/1a2b3c4d5e6f7g8h9i0j/edit', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'private_url'));
});

test('checkPublicText: Google Drive URL のIDを検出する', () => {
  const r = checkPublicText('https://drive.google.com/file/d/1a2b3c4d5e6f7g8h9i0j1k2l3m4n5o6p/view', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'private_url'));
});

// ── 長いID ──
test('checkPublicText: long_number を検出する', () => {
  const r = checkPublicText('account: 1234567890123456', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'long_number'));
});

test('checkPublicText: opaque_id を検出する（英字と数字の両方）', () => {
  const r = checkPublicText('token: a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'opaque_id'));
});

test('checkPublicText: 英小文字とハイフンだけの長い語は opaque_id にしない', () => {
  // ファイル名・記憶の名前（英小文字・ハイフン・アンダースコアだけ）
  const r = checkPublicText('name: feedback-handoff-regret-root-cause-every-time', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'opaque_id'));
});

test('checkPublicText: 純粋な数字のみの長文字列は long_number になる', () => {
  const r = checkPublicText('number: 12345678901234567890', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'long_number'));
  assert.ok(!r.hits.some(h => h.kind === 'opaque_id'));
});

// ── 住所 ──
test('checkPublicText: 郵便番号を address として検出する', () => {
  const r = checkPublicText('〒100-0001', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'address'));
});

test('checkPublicText: 都道府県+市区町村を address として検出する', () => {
  const r = checkPublicText('大阪府大阪市北区', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'address'));
});

// ── 会社名 ──
test('checkPublicText: 会社名（株式会社）を検出する', () => {
  const r = checkPublicText('株式会社山田商事', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'company'));
});

test('checkPublicText: 合同会社を検出する', () => {
  const r = checkPublicText('合同会社テストサンプル', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'company'));
});

test('checkPublicText: 「合うよう」「場合も」を company と誤検出しない', () => {
  const r = checkPublicText('間に合うよう', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'company'));

  const r2 = checkPublicText('場合も', { names: [] });
  assert.ok(!r2.hits.some(h => h.kind === 'company'));
});

test('checkPublicText: 自社名（オージャスト）を含む会社名は許容する', () => {
  const r = checkPublicText('株式会社オージャスト', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'company'));
});

// ── 敬称 ──
test('checkPublicText: 敬称付き名前を検出する', () => {
  const r = checkPublicText('山田太郎様', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 一般語の敬称は検出しない', () => {
  const r = checkPublicText('お客様', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 担当者様は検出しない', () => {
  const r = checkPublicText('担当者様', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 皆様は検出しない', () => {
  const r = checkPublicText('皆様', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

// ── 敬称の改善 ──
test('checkPublicText: 「山田商事様」（カタカナ＋漢字＋様）を検出する', () => {
  const r = checkPublicText('山田商事様', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 「田中様」（漢字2文字＋様）を検出する', () => {
  const r = checkPublicText('田中様', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 「医療法人山田会様」を検出する', () => {
  const r = checkPublicText('医療法人山田会様', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 「東京事務所・田中様」（・区切り＋様）を検出する', () => {
  const r = checkPublicText('東京事務所・田中様', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 文中の「SNT様と」を検出する（様＋文字続き）', () => {
  const r = checkPublicText('SNT様とルネサス様のどちら', { names: [] });
  const honorifics = r.hits.filter(h => h.kind === 'honorific');
  assert.ok(honorifics.length >= 2);
});

test('checkPublicText: 「仕様」を敬称と誤検出しない', () => {
  const r = checkPublicText('仕様書を確認', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 「同様」を敬称と誤検出しない', () => {
  const r = checkPublicText('同様に進める', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 「様式」を敬称と誤検出しない（様＋式）', () => {
  const r = checkPublicText('申請様式はこちら', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 「様子」を敬称と誤検出しない（様＋子）', () => {
  const r = checkPublicText('様子を見る', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: 「担当者様」を敬称と誤検出しない', () => {
  const r = checkPublicText('担当者様へ', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

// ── URL許可リスト ──
test('checkPublicText: 許可リストにないURLを url_unlisted として検出する', () => {
  const r = checkPublicText('https://example-company.co.jp', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'url_unlisted'));
});

test('checkPublicText: *.vercel.app のURLを url_unlisted として検出する', () => {
  const r = checkPublicText('https://my-app.vercel.app', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'url_unlisted'));
});

test('checkPublicText: 許可リストにあるURLは検出しない（github rules repo）', () => {
  const r = checkPublicText('https://github.com/kimkon1011/orgiast-claude-rules/blob/main/x.md', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'url_unlisted'));
});

test('checkPublicText: プレースホルダIDのGoogle Docs URLは検出しない', () => {
  const r = checkPublicText('https://docs.google.com/spreadsheets/d/<ID>/edit', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'url_unlisted'));
});

test('checkPublicText: 実在形の長いIDを含むGoogle Docs URLは private_url として検出する', () => {
  const r = checkPublicText('https://docs.google.com/spreadsheets/d/1a2b3c4d5e6f7g8h9i0j/edit', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'private_url'));
});

test('checkPublicText: 許可リストにない裸のドメインを url_unlisted として検出する', () => {
  const r = checkPublicText('取引先: example-company.co.jp', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'url_unlisted'));
});

// ── カタカナ代表名の置き換え ──
test('checkPublicText: キム・コンヨンを代表に置き換える', () => {
  const r = checkPublicText('キム・コンヨンの指示', { names: [] });
  assert.equal(r.text, '代表の指示');
});

test('checkPublicText: キムコンヨン（空白なし）を代表に置き換える', () => {
  const r = checkPublicText('キムコンヨンの指示', { names: [] });
  assert.equal(r.text, '代表の指示');
});

test('checkPublicText: 戸籍の名字つきの代表名を代表に置き換える', () => {
  const r = checkPublicText('正式名義は野村 功勇を使う', { names: [] });
  assert.equal(r.text, '正式名義は代表を使う');
});

test('checkPublicText: 建物名＋部屋番号を address として止める', () => {
  const r = checkPublicText('山田ハイツ301で受け取る', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'address'));
});

test('checkPublicText: 「全仕様」「人間と同様」は敬称として当てない', () => {
  const r = checkPublicText('注文確定は全仕様を確かめる。社内の人間と同様に扱う。', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'honorific'));
});

test('checkPublicText: コンヨン（名字なし）を代表に置き換える', () => {
  const r = checkPublicText('コンヨンに確認', { names: [] });
  assert.equal(r.text, '代表に確認');
});

// ── 人名 ──
test('checkPublicText: 人名を検出する', () => {
  const names = ['山田太郎', '鈴木花子'];
  const r = checkPublicText('担当: 山田太郎', { names });
  assert.ok(r.hits.some(h => h.kind === 'person'));
});

// ── 置き換え ──
test('checkPublicText: 金功勇を代表に置き換え、hits に入れない', () => {
  const r = checkPublicText('金功勇の指示', { names: ['金功勇'] });
  assert.equal(r.text, '代表の指示');
  assert.ok(!r.hits.some(h => h.kind === 'person' && h.match === '金功勇'));
  assert.ok(!r.hits.some(h => h.match === '代表'));
});

test('checkPublicText: 金 功勇（空白あり）も代表に置き換える', () => {
  const r = checkPublicText('金 功勇の指示', { names: [] });
  assert.equal(r.text, '代表の指示');
});

test('checkPublicText: 金さんを代表に置き換える', () => {
  const r = checkPublicText('金さんの指示', { names: [] });
  assert.equal(r.text, '代表の指示');
});

test('checkPublicText: kim さんを代表に置き換える', () => {
  const r = checkPublicText('kim さんの指示', { names: [] });
  assert.equal(r.text, '代表の指示');
});

// ── 許容パターン ──
test('checkPublicText: オージャストは許容する', () => {
  const r = checkPublicText('株式会社オージャスト', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'company'));
});

test('checkPublicText: R-番号は許容する', () => {
  const r = checkPublicText('R-001 スケジュールの原則', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'opaque_id' && h.match.includes('R-001')));
});

test('checkPublicText: PC番号は許容する', () => {
  const r = checkPublicText('担当PC: 011', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'long_number'));
});

test('checkPublicText: AIサービス名は許容する', () => {
  const r = checkPublicText('Claude Code と Gemini と Grok を使う', { names: [] });
  assert.equal(r.hits.length, 0);
});

test('checkPublicText: 問題のないテキストは空の hits', () => {
  const r = checkPublicText('これは公開可能なテキストです。', { names: [] });
  assert.equal(r.hits.length, 0);
});

test('checkPublicText: github.com/kimkon1011/orgiast-claude-rules は許容する', () => {
  const r = checkPublicText('リポジトリ: https://github.com/kimkon1011/orgiast-claude-rules', { names: [] });
  assert.equal(r.hits.length, 0);
});

test('checkPublicText: 複数の問題を検出する', () => {
  const text = '連絡先: test@example.com, 電話: 03-1234-5678';
  const r = checkPublicText(text, { names: [] });
  assert.ok(r.hits.length >= 2);
});

// ── 口座番号 ──
test('checkPublicText: 口座番号（口座と同じ行の7桁数字）を検出する', () => {
  const r = checkPublicText('普通口座: 1234567', { names: [] });
  assert.ok(r.hits.some(h => h.kind === 'bank_account'));
});

test('checkPublicText: 口座の語がない行の7桁数字は検出しない', () => {
  const r = checkPublicText('番号: 1234567', { names: [] });
  assert.ok(!r.hits.some(h => h.kind === 'bank_account'));
});

// ── loadNames ──
test('loadNames が配列を返す', () => {
  const names = loadNames(REPO_ROOT);
  assert.ok(Array.isArray(names));
  const configDir = path.join(REPO_ROOT, 'config');
  if (fs.existsSync(configDir)) {
    assert.ok(names.length > 0);
  }
});

test('loadNames の要素は文字列で2文字以上', () => {
  const names = loadNames(REPO_ROOT);
  for (const n of names) {
    assert.equal(typeof n, 'string');
    assert.ok(n.length >= 2);
  }
});

test('loadNames に「ふわ」「グロボ」「代表」「金さん」を含まない', () => {
  const names = loadNames(REPO_ROOT);
  assert.ok(!names.includes('ふわ'));
  assert.ok(!names.includes('グロボ'));
  assert.ok(!names.includes('代表'));
  assert.ok(!names.includes('金さん'));
});

test('loadNames に ASCII だけの名前を含まない', () => {
  const names = loadNames(REPO_ROOT);
  for (const n of names) {
    assert.ok(!/^[a-zA-Z0-9\s_.@+-]+$/.test(n), `ASCII-only name found: ${n}`);
  }
});

// ── CLI ──
test('CLI: ファイル指定で exit 1（問題あり）', async () => {
  const { spawnSync } = await import('node:child_process');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pctest-'));
  const tmpFile = path.join(tmpDir, 'test.md');
  fs.writeFileSync(tmpFile, '連絡先: test@example.com\n電話: 03-1234-5678', 'utf-8');

  const result = spawnSync('node', [
    'tools/public-text-check.mjs',
    tmpFile,
  ], { cwd: process.cwd(), encoding: 'utf-8' });

  assert.equal(result.status, 1);
  const output = JSON.parse(result.stdout);
  assert.ok(Array.isArray(output));
  assert.ok(output.length >= 1);
  for (const item of output) {
    assert.ok(item.kind);
    assert.ok(item.file);
    assert.ok(item.line);
    assert.equal(item.match, undefined);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('CLI: 問題なしは exit 0', async () => {
  const { spawnSync } = await import('node:child_process');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pctest-'));
  const tmpFile = path.join(tmpDir, 'test.md');
  fs.writeFileSync(tmpFile, '公開可能なテキストです。', 'utf-8');

  const result = spawnSync('node', [
    'tools/public-text-check.mjs',
    tmpFile,
  ], { cwd: process.cwd(), encoding: 'utf-8' });

  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).length, 0);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('CLI: フォルダを再帰的に検査する', async () => {
  const { spawnSync } = await import('node:child_process');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pctest-'));
  const subDir = path.join(tmpDir, 'sub');
  fs.mkdirSync(subDir, { recursive: true });

  fs.writeFileSync(path.join(tmpDir, 'clean.md'), '公開可能なテキスト', 'utf-8');
  fs.writeFileSync(path.join(subDir, 'secret.md'), '連絡先: test@example.com', 'utf-8');

  const result = spawnSync('node', [
    'tools/public-text-check.mjs',
    tmpDir,
  ], { cwd: process.cwd(), encoding: 'utf-8' });

  assert.equal(result.status, 1);
  const output = JSON.parse(result.stdout);
  assert.ok(output.some(item => item.file.endsWith('secret.md')));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('CLI: match 文字列を出力に含まない', async () => {
  const { spawnSync } = await import('node:child_process');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pctest-'));
  const tmpFile = path.join(tmpDir, 'test.md');
  fs.writeFileSync(tmpFile, 'test@example.com', 'utf-8');

  const result = spawnSync('node', [
    'tools/public-text-check.mjs',
    tmpFile,
  ], { cwd: process.cwd(), encoding: 'utf-8' });

  assert.equal(result.status, 1);
  const output = JSON.parse(result.stdout);
  assert.equal(output.length, 1);
  assert.equal(output[0].kind, 'email');
  assert.ok(output[0].file);
  assert.equal(typeof output[0].line, 'number');
  assert.equal(output[0].match, undefined);
  assert.equal(output[0].index, undefined);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('checkPublicText: 名簿の氏名（漢字4文字）の名字だけの書き方も person として止める', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ptc-surname-'));
  fs.mkdirSync(path.join(tmp, 'config'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'config', 'staff-locations.json'), JSON.stringify({ people: [{ names: ['山田太郎'] }, { names: ['東邦一郎'] }] }));
  fs.writeFileSync(path.join(tmp, 'config', 'internal-senders.json'), JSON.stringify({}));
  const names = loadNames(tmp);
  assert.ok(names.includes('山田'));
  assert.ok(!names.includes('東邦'), '自社グループ名を名字として止めない');
  const r = checkPublicText('確認してから山田に依頼する', { names });
  assert.ok(r.hits.some(h => h.kind === 'person'));
});

// ── loadRomajiNames ──
test('loadRomajiNames: config から @orgiast.jp の@の前を抽出し、除外語を除く', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ptc-romaji-'));
  fs.mkdirSync(path.join(tmp, 'config'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'config', 'a.json'), JSON.stringify({ email: 'yamada@orgiast.jp', info: 'info@orgiast.jp' }));
  const names = loadRomajiNames(tmp);
  assert.ok(names.includes('yamada'));
  assert.ok(!names.includes('info'), 'info は除外語');
  assert.ok(!names.includes('kim'), 'kim は除外語');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('loadRomajiNames: config が無ければ空配列', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ptc-romaji-'));
  const names = loadRomajiNames(tmp);
  assert.ok(Array.isArray(names));
  assert.equal(names.length, 0);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── romajiNames 検出 ──
test('checkPublicText: romajiNames の語を person として検出する（英字に挟まれていない）', () => {
  const r = checkPublicText('memory/feedback-signer-yamada.md を読む', { names: [], romajiNames: ['yamada'] });
  assert.ok(r.hits.some(h => h.kind === 'person' && h.match === 'yamada'));
});

test('checkPublicText: romajiNames で前後に英字がある語は検出しない', () => {
  const r1 = checkPublicText('yamadax に確認', { names: [], romajiNames: ['yamada'] });
  assert.ok(!r1.hits.some(h => h.kind === 'person'));

  const r2 = checkPublicText('myamada に確認', { names: [], romajiNames: ['yamada'] });
  assert.ok(!r2.hits.some(h => h.kind === 'person'));
});

test('checkPublicText: メールアドレス内の romajiNames は email だけで person を重ねない', () => {
  const r = checkPublicText('連絡先 yamada@orgiast.jp', { names: [], romajiNames: ['yamada'] });
  assert.ok(r.hits.some(h => h.kind === 'email'));
  const personHits = r.hits.filter(h => h.kind === 'person');
  assert.equal(personHits.length, 0);
});

test('checkPublicText: romajiNames を渡さないときは自動読込（モジュールのリポジトリの config から）', () => {
  const r = checkPublicText('yamada に確認', { names: [] });
  // romajiNames 未指定 → loadRomajiNames が走るが、このリポジトリの config に yamada は無いので空
  // 配列が返ることとエラーにならないことだけ確認
  assert.ok(Array.isArray(r.hits));
});

test('checkPublicText: romajiNames でドット入りの語（tanaka.t）を検出する', () => {
  const r = checkPublicText('tanaka-t に確認', { names: [], romajiNames: ['tanaka-t'] });
  assert.ok(r.hits.some(h => h.kind === 'person' && h.match === 'tanaka-t'));
});

test('readPrivateNames: リポジトリ外の一覧の名前とローマ字名を検査に足す', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ptc-private-'));
  const file = path.join(tmp, 'names.json');
  fs.writeFileSync(file, JSON.stringify({ names: ['架空花子'], romaji: ['Kakuu'] }));
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(path.join(repo, 'config'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'config', 'staff-locations.json'), JSON.stringify({ people: [{ names: ['Taro Yamadax'] }] }));
  const prev = process.env.PUBLIC_TEXT_PRIVATE_NAMES;
  process.env.PUBLIC_TEXT_PRIVATE_NAMES = file;
  try {
    assert.ok(loadNames(repo).includes('架空花子'));
    const romaji = loadRomajiNames(repo);
    assert.ok(romaji.includes('kakuu'), 'リポジトリ外の一覧のローマ字名');
    assert.ok(romaji.includes('yamadax'), '名簿の英字表記の語');
    const r = checkPublicText('memory/project-kakuu-fee.md を読む', { names: [], romajiNames: romaji });
    assert.ok(r.hits.some(h => h.kind === 'person'));
  } finally {
    if (prev === undefined) delete process.env.PUBLIC_TEXT_PRIVATE_NAMES; else process.env.PUBLIC_TEXT_PRIVATE_NAMES = prev;
  }
});
