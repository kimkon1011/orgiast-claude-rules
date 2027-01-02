import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readerSource } from './lib/kimari-reader-source.mjs';
import { isEntry } from './is-entry.mjs';

export const folders = ['kimari', 'portable-knowhow', 'protocols', 'rules'];
const headers = {
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
};

// This function is emitted verbatim. Keep it independent of Node APIs.
async function middleware(request) {
  const deny = () => new Response(null, { status: 404, headers });
  const key = process.env.READER_KEY;
  const url = new URL(request.url);
  const match = /^\/k\/([^/]+)\/(.+)$/.exec(url.pathname);
  if (!key || !match || !['GET', 'HEAD'].includes(request.method)) return deny();
  let supplied, file;
  try {
    supplied = decodeURIComponent(match[1]);
    file = decodeURIComponent(match[2]);
  } catch { return deny(); }
  if (!files.has(file)) return deny();

  // Compare fixed-size digests without branching on length or matching prefixes.
  const digest = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(key), digest(supplied)]);
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= a[i] ^ b[i];
  if (diff !== 0) return deny();

  url.pathname = '/' + file.split('/').map(encodeURIComponent).join('/');
  url.search = '';
  return new Response(null, { headers: { ...headers, 'x-middleware-rewrite': url.href } });
}

function namesFrom(file, required) {
  if (!file && required) throw new Error('名簿なし');
  if (!file) return [];
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) {
    if (error.code === 'ENOENT') {
      if (required) throw new Error('名簿なし', { cause: error });
      return [];
    }
    throw new Error('伏せ字名簿を読み込めません');
  }
  const names = Array.isArray(data) ? data : data?.names;
  if (!Array.isArray(names) || names.some(name => typeof name !== 'string')) {
    throw new Error('伏せ字名簿の形式が不正です');
  }
  return names.filter(name => name.trim()).sort((a, b) => b.length - a.length);
}

const repoLink = /https?:\/\/(?:github\.com\/kimkon1011\/orgiast-claude-rules\/blob|raw\.githubusercontent\.com\/kimkon1011\/orgiast-claude-rules)\/main\/([^\s?#<>"'`]+?\.md)(?![\w./-])/gi;

// Keep adjacent numbers separate and leave dates and rule identifiers alone.
const phone = new RegExp([
  /(?:0120|0800)[ .ー－-]?\d{3}[ .ー－-]?\d{3,4}/,
  /(?:\+81[ .-]?(?:\(0\)[ .-]?)?\d{1,4}|\(?0\d{1,4})[() .ー－-]{0,2}\d{1,4}[) .ー－-]{0,2}\d{4}/,
  /(?:\+\d{1,3}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/,
  /\+\d{9,15}/,
  /０[０-９]{1,4}[（） ー－-]{0,2}[０-９]{1,4}[） ー－-]{0,2}[０-９]{4}/,
].map(pattern => `(?<![0-9０-９])${pattern.source}(?![0-9０-９])`).join('|'), 'g');

function render(body, file, paths, names) {
  if (file === 'INDEX.md') {
    body = body.replace('（公開・鍵不要）', '（合言葉付き）')
      .replace(/^\*\*初めて読むAIへ\*\*: .*raw\.githubusercontent\.com.*?(?=「（未移行）」|$)/m,
        '**初めて読むAIへ**: 表のリンクはこの目次のURLを基準に相対パスで開いてください。合言葉を転載しないでください。');
  }
  body = body.replace(repoLink, (url, target) => {
    let decoded;
    try { decoded = decodeURIComponent(target); } catch { return url; }
    return paths.has(decoded) ? path.posix.relative(path.posix.dirname(file), decoded)
      .split('/').map(encodeURIComponent).join('/') : url;
  });
  body = body
    .replace(/([?&](?:amp;)?)([\w.%-]+)=([^&#\s<>"'`]+)/gi, (whole, sep, key, value) => {
      let decoded;
      try { decoded = decodeURIComponent(key); } catch { return whole; }
      if (!/(?:token|key|secret)$/i.test(decoded)) return whole;
      return sep + key + '=（非表示）' + (value.match(/[)\]]+$/)?.[0] ?? '');
    })
    .replace(/[\w.!#$%&'*+/=?^_`{|}~-]+@[\w-]+(?:\.[\w-]+)+/g, '（メール）')
    .replace(phone, '（電話）');
  for (const name of names) body = body.replaceAll(name, '（名前）');
  return body;
}

const stat = file => lstatSync(file, { throwIfNoEntry: false });
const json = value => JSON.stringify(value, null, 2) + '\n';

export function build({
  root = process.cwd(), out = '.reader-out', maskFile = process.env.KIMARI_READER_MASK_FILE,
  requireMask = false, dryRun = false, previewPrivate = false, reportSource = false,
  home = process.env.ORGIAST_HOME, now = Date.now,
} = {}) {
  const dest = path.resolve(root, out);
  const names = namesFrom(maskFile, requireMask);
  const paths = new Set(['INDEX.md']);
  if (!stat(path.join(root, 'INDEX.md'))?.isFile()) throw new Error('INDEX.md が必要です');
  for (const dir of folders) {
    const base = path.join(root, dir);
    if (!stat(base)?.isDirectory()) continue;
    for (const item of readdirSync(base, { withFileTypes: true })) {
      if (item.isFile() && /^[^.][^/\\\r\n]*\.md$/.test(item.name)) paths.add(dir + '/' + item.name);
    }
  }
  const list = [...paths].sort();
  const inputs = new Map(list.map(file => [file, readFileSync(path.join(root, file), 'utf8')]));
  const summary = readerSource(inputs, { root, home, now, previewPrivate });
  const output = new Map();
  for (const [file, body] of inputs) {
    output.set('public/' + file, render(body, file, paths, names));
  }
  if (previewPrivate) return summary;
  output.set('public/index.txt', list.join('\n') + '\n');
  output.set('middleware.js', `export const config = { runtime: 'edge' };
const headers = ${JSON.stringify(headers)};
const files = new Set(${JSON.stringify([...list, 'index.txt'])});
export default ${middleware.toString()}
`);
  output.set('package.json', json({ private: true, type: 'module' }));
  output.set('vercel.json', json({
    framework: null, outputDirectory: 'public',
    headers: [
      { source: '/(.*)', headers: Object.entries(headers).map(([key, value]) => ({ key, value })) },
      { source: '/(.*)\\.md', headers: [{ key: 'Content-Type', value: 'text/markdown; charset=utf-8' }] },
    ],
  }));
  output.set('HANDOVER.md', `# 閲覧サイトの引き継ぎ

Vercel の kimkon-s-projects / orgiast-kimari-reader を使用する。
READER_KEY は本番環境変数。照合用の控えは %USERPROFILE%/.claude/private/kimari-reader-key.txt に置き、値を記録・表示しない。

000 の %USERPROFILE%/.claude/nightly-repo で origin/main との同期を確認する。
private/kimari-reader-mask.json（.claude 配下）を用意し、次の順で予定確認、再生成と変更時の再公開を行う。

    node tools/kimari-reader-sync.mjs --dry-run
    node tools/kimari-reader-sync.mjs --json

合言葉変更などで同じ内容を再公開するときは、承認後にこのフォルダで次を実行し、docs/kimari-reader.md に沿って確認する。

    vercel deploy --prod --yes --scope kimkon-s-projects

ロックは %USERPROFILE%/.claude/telegram-desk/reader-site.lock、
自動公開の記録は %USERPROFILE%/.claude/telegram-desk/reader-site-deploy.json。
`);
  const hash = createHash('sha256').update(JSON.stringify([...output])).digest('hex');
  output.set('.build-hash', hash + '\n');

  // Never deploy leftovers from an earlier build, or overwrite an unrelated directory.
  if (!dryRun) mkdirSync(dest, { recursive: true });
  const allowed = new Set(['public', '.vercel', '.gitignore', ...output.keys()]);
  if (stat(dest) && (!stat(dest).isDirectory() || readdirSync(dest).some(name => !allowed.has(name)))) {
    throw new Error('専用の出力フォルダを指定してください');
  }
  let stale = false;
  function inspect(dir) {
    for (const item of readdirSync(path.join(dest, dir), { withFileTypes: true })) {
      const file = dir + '/' + item.name;
      if (item.isDirectory() && dir === 'public' && folders.includes(item.name)) inspect(file);
      else if (!item.isFile() || !output.has(file)) stale = true;
    }
  }
  const pub = path.join(dest, 'public');
  if (stat(pub)?.isDirectory()) inspect('public');
  else if (stat(pub)) throw new Error('public がディレクトリではありません');
  if (stale && !dryRun) renameSync(pub, path.join(mkdtempSync(dest + '-backup-'), 'public'));
  let changed = stale;
  for (const [file, body] of output) {
    const target = path.join(dest, file);
    if (dryRun && stale && file.startsWith('public/')) continue;
    if (stat(target)) {
      if (!stat(target).isFile() || stat(target).nlink > 1) throw new Error('出力先が通常ファイルではありません');
      if (readFileSync(target, 'utf8') === body) continue;
    }
    changed = true;
    if (dryRun) continue;
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
  const result = { changed, files: list.length, hash };
  // 切のときは従来の CLI の JSON も変えない。同期側は常に内訳を受け取る。
  if (!reportSource && summary.source === 'public' && !summary.reason) return result;
  return { ...result, ...summary };
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2).filter(arg => arg !== '--json');
  const previewPrivate = args.length === 1 && args[0] === '--preview-private';
  if (previewPrivate) args.shift();
  if (args[0] === '--out' && args[1]) args.shift();
  if (args.length > 1 || args[0]?.startsWith('-')) throw new Error('usage: [--out DIR | --preview-private] [--json]');
  const result = build({ out: args[0], previewPrivate });
  const detail = result.reason ? '（公開版を使用・' + result.reason + '）' : '';
  console.log(previewPrivate || process.argv.includes('--json') ? JSON.stringify(result)
    : `${result.changed ? '生成完了' : '変更なし'} (${result.files} 件)` + detail);
}
