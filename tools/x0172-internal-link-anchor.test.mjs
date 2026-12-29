import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  extractTitle,
  parseHtmlTitle,
  classifyUrl,
  hasLeadingContext,
  buildAnchor,
  resolveLocalPath,
  transformMarkdown,
  scanMarkdownFiles,
  run,
  toCsv,
} from './x0172-internal-link-anchor.mjs';

function tmpDir(prefix = 'x0172-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// ── タイトル抽出 ────────────────────────────────────────────────

test('extractTitle: 先頭 h1 を返す', () => {
  const md = '# 展示会ブース事例集\n\n本文\n';
  assert.equal(extractTitle(md), '展示会ブース事例集');
});

test('extractTitle: コードフェンス内の h1 は無視する', () => {
  const md = '```\n# これはコード\n```\n\n# 本物のタイトル\n';
  assert.equal(extractTitle(md), '本物のタイトル');
});

test('extractTitle: frontmatter の title にフォールバックする', () => {
  const md = '---\ntitle: "イベント実績ページ"\n---\n\n本文のみ\n';
  assert.equal(extractTitle(md), 'イベント実績ページ');
});

test('extractTitle: タイトルが無ければ null', () => {
  assert.equal(extractTitle('本文だけ\n'), null);
});

test('parseHtmlTitle: h1 を優先し title にフォールバックする', () => {
  assert.equal(parseHtmlTitle('<html><head><title>T</title></head><body><h1>H1 見出し</h1></body></html>'), 'H1 見出し');
  assert.equal(parseHtmlTitle('<html><head><title>ページ名</title></head></html>'), 'ページ名');
  assert.equal(parseHtmlTitle('<html></html>'), null);
});

test('parseHtmlTitle: 実体参照をデコードする', () => {
  assert.equal(parseHtmlTitle('<title>A &amp; B</title>'), 'A & B');
});

// ── URL 分類・アンカー生成 ──────────────────────────────────────

test('classifyUrl: local / external / other を判別する', () => {
  assert.equal(classifyUrl('./cases.md'), 'local');
  assert.equal(classifyUrl('../a/b.md#x'), 'local');
  assert.equal(classifyUrl('https://example.com/a'), 'external');
  assert.equal(classifyUrl('mailto:a@b.c'), 'other');
});

test('resolveLocalPath: 相対・ルート絶対を解決する', () => {
  const base = path.resolve('/tmp/x/docs');
  const root = path.resolve('/tmp/x');
  assert.equal(resolveLocalPath('./a.md#frag', base, root), path.resolve(base, './a.md'));
  assert.equal(resolveLocalPath('/cases/b.md', base, root), path.join(root, 'cases', 'b.md'));
});

test('hasLeadingContext: 行頭・箇条書きのみは false', () => {
  assert.equal(hasLeadingContext(''), false);
  assert.equal(hasLeadingContext('- '), false);
  assert.equal(hasLeadingContext('  1. '), false);
  assert.equal(hasLeadingContext('展示会ブースの実績は'), true);
});

test('buildAnchor: 文脈なしは → 詳細 を付ける', () => {
  assert.equal(buildAnchor('事例集', false), '→ 詳細: 事例集');
  assert.equal(buildAnchor('事例集', true), '事例集');
});

// ── 変換 ────────────────────────────────────────────────────────

test('transformMarkdown: ローカルリンクを h1 タイトルに置換する', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'case.md'), '# ブース施工事例\n', 'utf8');
  const content = '導入事例は[詳しくはこちら](./case.md)をご覧ください。\n';

  const { content: out, changes } = await transformMarkdown(content, {
    rootDir: dir,
    baseDir: dir,
  });

  assert.equal(out, '導入事例は[ブース施工事例](./case.md)をご覧ください。\n');
  assert.equal(changes.length, 1);
  assert.equal(changes[0].resolved, true);
  assert.equal(changes[0].newAnchor, 'ブース施工事例');
});

test('transformMarkdown: 文脈なしは → 詳細 プレフィックスを付ける', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'case.md'), '# 展示会実績\n', 'utf8');
  const content = '- [詳しくはこちら](./case.md)\n';

  const { content: out, changes } = await transformMarkdown(content, { rootDir: dir, baseDir: dir });
  assert.equal(out, '- [→ 詳細: 展示会実績](./case.md)\n');
  assert.equal(changes[0].newAnchor, '→ 詳細: 展示会実績');
});

test('transformMarkdown: 存在しないローカルリンクは変更せず unresolved にする', async () => {
  const dir = tmpDir();
  const content = '詳細は[詳しくはこちら](./missing.md)をご覧ください。\n';
  const { content: out, changes } = await transformMarkdown(content, { rootDir: dir, baseDir: dir });

  assert.equal(out, content);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].resolved, false);
  assert.equal(changes[0].reason, 'missing-target');
});

test('transformMarkdown: 既に適切なリンクは壊さない', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'case.md'), '# 事例\n', 'utf8');
  const content = 'こちらは[ブース施工事例](./case.md)です。\n';
  const { content: out, changes } = await transformMarkdown(content, { rootDir: dir, baseDir: dir });
  assert.equal(out, content);
  assert.equal(changes.length, 0);
});

test('transformMarkdown: コードフェンス・インラインコード内は変換しない', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'case.md'), '# 事例\n', 'utf8');
  const content = [
    '```',
    '[詳しくはこちら](./case.md)',
    '```',
    'インライン `[詳しくはこちら](./case.md)` もそのまま。',
    '',
  ].join('\n');

  const { content: out, changes } = await transformMarkdown(content, { rootDir: dir, baseDir: dir });
  assert.equal(out, content);
  assert.equal(changes.length, 0);
});

test('transformMarkdown: title-map で外部 URL を解決する', async () => {
  const dir = tmpDir();
  const titleMap = new Map([['https://example.com/case', '外部の事例記事']]);
  const content = '実績は[詳しくはこちら](https://example.com/case)をご覧ください。\n';

  const { content: out, changes } = await transformMarkdown(content, {
    rootDir: dir,
    baseDir: dir,
    titleMap,
  });
  assert.equal(out, '実績は[外部の事例記事](https://example.com/case)をご覧ください。\n');
  assert.equal(changes[0].kind, 'external');
});

test('transformMarkdown: --fetch-title 相当は注入した fetch で解決する', async () => {
  const dir = tmpDir();
  const fakeFetch = async () => ({ ok: true, text: async () => '<title>取得したタイトル</title>' });
  const content = '- [詳しくはこちら](https://example.com/x)\n';

  const { content: out, changes } = await transformMarkdown(content, {
    rootDir: dir,
    baseDir: dir,
    fetchTitle: true,
    fetchImpl: fakeFetch,
  });
  assert.equal(out, '- [→ 詳細: 取得したタイトル](https://example.com/x)\n');
  assert.equal(changes[0].resolved, true);
});

test('transformMarkdown: 外部 URL で title-map も fetch も無ければ unresolved', async () => {
  const dir = tmpDir();
  const content = '詳細は[詳しくはこちら](https://example.com/x)をご覧ください。\n';
  const { content: out, changes } = await transformMarkdown(content, { rootDir: dir, baseDir: dir });
  assert.equal(out, content);
  assert.equal(changes[0].resolved, false);
  assert.equal(changes[0].reason, 'no-title-map');
});

test('transformMarkdown: 同一行の複数リンクを処理する', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'a.md'), '# A 記事\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'b.md'), '# B 記事\n', 'utf8');
  const content = 'Aは[詳しくはこちら](./a.md)、Bは[詳しくはこちら](./b.md)。\n';

  const { content: out, changes } = await transformMarkdown(content, { rootDir: dir, baseDir: dir });
  assert.equal(out, 'Aは[A 記事](./a.md)、Bは[B 記事](./b.md)。\n');
  assert.equal(changes.length, 2);
});

test('transformMarkdown: アングルブラケット URL を保持する', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'case space.md'), '# スペース入り\n', 'utf8');
  const content = '- [詳しくはこちら](<./case space.md>)\n';
  const { content: out } = await transformMarkdown(content, { rootDir: dir, baseDir: dir });
  assert.equal(out, '- [→ 詳細: スペース入り](<./case space.md>)\n');
});

// ── 掃引・dry-run / apply / report ─────────────────────────────

function makeSite() {
  const dir = tmpDir('x0172-site-');
  fs.mkdirSync(path.join(dir, 'blog'));
  fs.writeFileSync(path.join(dir, 'blog', 'case.md'), '# ブース施工事例\n', 'utf8');
  fs.writeFileSync(
    path.join(dir, 'index.md'),
    '導入事例は[詳しくはこちら](./blog/case.md)をご覧ください。\n',
    'utf8'
  );
  return dir;
}

test('scanMarkdownFiles: .md を再帰的に集める', () => {
  const dir = makeSite();
  const files = scanMarkdownFiles(dir).map((f) => path.relative(dir, f).split(path.sep).join('/'));
  assert.deepEqual(files.sort(), ['blog/case.md', 'index.md']);
});

test('run dry-run: ファイルを変更しない', async () => {
  const dir = makeSite();
  const before = fs.readFileSync(path.join(dir, 'index.md'), 'utf8');
  const report = await run({ rootDir: dir, mode: 'dry-run' });

  assert.equal(report.total_changes, 1);
  assert.equal(report.changes[0].resolved, true);
  assert.equal(fs.readFileSync(path.join(dir, 'index.md'), 'utf8'), before);
});

test('run apply: ファイルを書き換える', async () => {
  const dir = makeSite();
  const report = await run({ rootDir: dir, mode: 'apply' });

  assert.equal(report.applied, 1);
  const after = fs.readFileSync(path.join(dir, 'index.md'), 'utf8');
  assert.equal(after, '導入事例は[ブース施工事例](./blog/case.md)をご覧ください。\n');
});

test('run: unresolved を report に分けて載せる', async () => {
  const dir = tmpDir('x0172-unres-');
  fs.writeFileSync(path.join(dir, 'a.md'), '詳細は[詳しくはこちら](./nope.md)参照。\n', 'utf8');
  const report = await run({ rootDir: dir, mode: 'report' });
  assert.equal(report.total_changes, 0);
  assert.equal(report.unresolved.length, 1);
  assert.equal(report.unresolved[0].reason, 'missing-target');
});

test('toCsv: ヘッダと行を出力しカンマをエスケープする', async () => {
  const dir = makeSite();
  const report = await run({ rootDir: dir, mode: 'report' });
  const csv = toCsv(report);
  const lines = csv.split('\n');
  assert.equal(lines[0], 'file,line,url,kind,resolved,reason,title,new_anchor');
  assert.ok(lines[1].includes('ブース施工事例'));
});

// ── CLI（サブプロセス） ────────────────────────────────────────

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(__dirname, 'x0172-internal-link-anchor.mjs');

test('CLI --report --format json が JSON を出力する', () => {
  const dir = makeSite();
  const res = spawnSync('node', [CLI, dir, '--report', '--format', 'json'], { encoding: 'utf8' });
  assert.equal(res.status, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.mode, 'report');
  assert.equal(parsed.total_changes, 1);
  assert.equal(parsed.changes[0].title, 'ブース施工事例');
});
