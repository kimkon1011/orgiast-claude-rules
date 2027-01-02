import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pcSelected } from './pc-number.mjs';

export const privateRepo = 'kimkon1011/orgiast-rules';
export const publicRepo = path.resolve(import.meta.dirname, '../..');
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = /^[a-f0-9]{64}$/;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function sourceConfig({ repo = publicRepo, env = process.env, hostname, home = env.ORGIAST_HOME || os.homedir() } = {}) {
  const config = JSON.parse(decoder.decode(fs.readFileSync(path.join(repo, 'config/rules-source.json'))));
  return {
    selected: pcSelected(config, { env, hostname, mapPath: path.join(repo, 'fleet-pc-map.json') }),
    readerEnabled: config.readerEnabled === true,
    repo: config.repo, base: path.join(home, '.claude', 'orgiast-rules-copy'),
  };
}

function safeName(name) {
  return typeof name === 'string' && name.length > 0 && !/[\x00-\x1f<>:"/\\|?*]/.test(name) &&
    !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
}

function safeVersion(version) {
  return safeName(version) && /^[\p{L}\p{N}]/u.test(version) && !['proposals', 'current.json', 'status.json'].includes(version.toLowerCase());
}

export function parseManifest(bytes) {
  const { version, algorithm, files } = JSON.parse(decoder.decode(bytes));
  if (!safeVersion(version) ||
      algorithm !== 'SHA-256' || !files || typeof files !== 'object' || Array.isArray(files)) throw Error('manifest');
  const names = new Set();
  for (const [name, hash] of Object.entries(files)) {
    const key = name.normalize().toLowerCase();
    if (names.has(key) || !/^(?:INDEX\.md|(?:rules|portable-knowhow|protocols|archive|reserved)\/.+\.md)$/.test(name)
        || !name.split('/').every(safeName) || typeof hash !== 'string' || !digest.test(hash)) throw Error('manifest');
    names.add(key);
  }
  if (!files['INDEX.md'] || !Object.keys(files).some(n => /^rules\/R-\d+\.md$/.test(n))) throw Error('empty');
  // 生成元では版の末尾にファイル一覧のハッシュ先頭12桁を付ける。
  const suffix = version.match(/-([a-f0-9]{12})$/);
  if (suffix && !sha256(JSON.stringify(files)).startsWith(suffix[1])) throw Error('version');
  return { version, files, manifestSha256: sha256(bytes) };
}

// 非公開側の生成形式では本文の後に背景と出所があり、旧リンクを含む本文は囲われる。
export function privateBody(text) {
  const scene = text.indexOf('**使う場面**: ');
  if (scene < 0 || !text.startsWith('# R-')) return text;
  const start = text.indexOf('\n\n', scene);
  const end = text.lastIndexOf('\n\n## 背景\n\n');
  if (start < 0 || end < start || !text.includes('\n\n## 出所\n\n', end)) throw Error('incomplete-rule');
  return text.slice(start + 2, end).replace(/^~~~~~~text\n([\s\S]*)\n~~~~~~$/, '$1');
}

// 取得直後、保存後、読み出し時、復元時で同じ検証を行う。
export function verifyCopy(contents, expected) {
  const info = parseManifest(contents.get('manifest.json'));
  if (expected && (info.version !== expected.version || info.manifestSha256 !== expected.manifestSha256)) throw Error('identity');
  if (contents.size !== Object.keys(info.files).length + 1) throw Error('inventory');
  for (const [name, hash] of Object.entries(info.files)) {
    const bytes = contents.get(name);
    if (!bytes || sha256(bytes) !== hash) throw Error('integrity');
    const text = decoder.decode(bytes).replaceAll('\r\n', '\n');
    const body = /^rules\/R-\d+\.md$/.test(name) ? privateBody(text) : text;
    if (!body.trim()) throw Error('empty');
    if (name === 'INDEX.md') {
      for (const [, id] of text.matchAll(/\[R-\d+\]\((?:\.\/)?rules\/(R-\d+)\.md\)/g)) {
        if (!contents.has('rules/' + id + '.md')) throw Error('missing-rule');
      }
    }
  }
  return info;
}

export function regularFile(file) {
  if (!fs.lstatSync(file).isFile()) throw Error('file');
  return fs.readFileSync(file);
}

export function readCurrent(base) {
  if (!fs.lstatSync(base).isDirectory()) throw Error('directory');
  const data = JSON.parse(regularFile(path.join(base, 'current.json')));
  if (data.repo !== privateRepo || !safeVersion(data.version) || !digest.test(data.manifestSha256) ||
      !/^[0-9a-f]{40}$/.test(data.commit) || new Date(data.lastSuccessAt).toISOString() !== data.lastSuccessAt) throw Error('pointer');
  return data;
}

export function lastSuccess(base, current) {
  try {
    const status = JSON.parse(regularFile(path.join(base, 'status.json')));
    if (new Date(status.lastSuccessAt).toISOString() === status.lastSuccessAt &&
        (!current || status.lastSuccessAt > current.lastSuccessAt)) return status.lastSuccessAt;
  } catch { /* 初回または状態ファイルの破損 */ }
  return current?.lastSuccessAt ?? null;
}

export function directoryFiles(dir) {
  const contents = new Map();
  function visit(prefix) {
    const folder = path.join(dir, prefix);
    if (!fs.lstatSync(folder).isDirectory()) throw Error('directory');
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) visit(name + '/');
      else contents.set(name, regularFile(path.join(dir, name)));
    }
  }
  visit('');
  return contents;
}

export function readCopy(dir, expected) {
  const contents = directoryFiles(dir);
  verifyCopy(contents, expected);
  return contents;
}

export function resolveSource(options = {}) {
  const fallback = reason => ({
    root: path.join(options.repo ?? publicRepo, 'kimari'), source: 'public',
    ...(options.reader && reason ? { reason } : {}),
  });
  let stage = 'config';
  try {
    const { selected, repo, base, readerEnabled } = sourceConfig(options);
    if (options.reader === 'build' && !readerEnabled) return fallback();
    if (!selected) return fallback('pc-not-selected');
    if (repo !== privateRepo) return fallback('wrong-origin');
    stage = 'pointer';
    const current = readCurrent(base);
    stage = 'copy';
    const dir = path.join(base, current.version);
    const contents = readCopy(dir, current);
    return {
      root: path.join(dir, 'rules'), source: 'private', contents,
      ...(options.reader ? { version: current.version, lastSuccessAt: lastSuccess(base, current) } : {}),
    };
  } catch (error) {
    if (stage === 'config') return fallback(error.code === 'ENOENT' && options.reader === 'build' ? null : 'invalid-config');
    return fallback(stage === 'pointer' && error.code === 'ENOENT' ? 'copy-missing' : 'copy-invalid');
  }
}

export function rulesRoot(options = {}) {
  const { root, source } = resolveSource(options);
  return { root, source };
}

export function readRule(id, options = {}) {
  if (typeof id !== 'string' || !/^R-\d+$/.test(id)) throw Error('invalid R number');
  const { root, contents } = resolveSource(options);
  if (contents) return contents.get('rules/' + id + '.md')?.toString('utf8') ?? null;
  const file = path.join(root, id + '.md');
  return fs.existsSync(file) ? regularFile(file).toString('utf8') : null;
}
