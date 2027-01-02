import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

const pages = {
  'for-fuwa.md': ['ふわ', '共通'],
  'for-grobo.md': ['グロボ', '共通'],
  'for-claude-code.md': ['Claude Code', '特定PC', '共通'],
  'for-people.md': ['人向け'],
};
const audiences = new Set(['業務', ...Object.values(pages).flat()]);
const notice = 'ここに無い決まりも有効。仕事を始める前に [INDEX.md](../INDEX.md) の業務の目次から該当する決まりを読む';
const source = /^(?:\*\*)?出典(?:\*\*)?\s*[:：]/;

function description(lines) {
  let inMetadata = false;
  let text = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (text && (!line || line.startsWith('#') || line === '---')) break;
    if (line === '---') {
      inMetadata = !inMetadata;
      continue;
    }
    if (inMetadata || !line || line.startsWith('>') || line.startsWith('**使う場面**') || source.test(line)) continue;
    text += line.replace(/^#{1,6}\s+/, '');
    if (line.startsWith('#') || text.includes('。') || [...text].length >= 80) break;
  }
  // 出典とメタデータしかない正本（R-1197 など）は番号だけをリンクする。
  return [...text.match(/^[^。]*。?/)[0]].slice(0, 80).join('');
}

function label(id, markdown) {
  const [first, ...body] = markdown.split(/\r?\n/);
  const heading = first.trim().match(/^#\s+(.+)$/)?.[1] ?? '';
  const title = heading.replace(/^R-\d+(?:\s+|$)/, '').trim();
  if (!title) throw new Error(`${id}.md の1行目に題名がありません`);
  const text = source.test(title) ? description(body) : title;
  // リンクの区切り・HTML・Markdown の装飾を文字として表示する。
  const safe = text.replace(/[&<>[\]\\`]/g, c => `&#${c.charCodeAt(0)};`);
  return `${id} ${safe}`.trimEnd();
}

export function build({ root = process.cwd(), write = false } = {}) {
  const config = JSON.parse(readFileSync(path.join(root, 'config/rule-audience.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('rule-audience.json にはR番号ごとの分類を指定してください');
  }
  const dir = path.join(root, 'kimari');
  const ids = Object.keys(config).sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
  const rules = ids.map(id => {
    const audience = config[id];
    if (!audiences.has(audience)) throw new Error(`${id} の分類が不明です: ${audience}`);
    const file = path.join(dir, id + '.md');
    if (!/^R-\d+$/.test(id) || !lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`正本がありません: ${id}.md`);
    }
    const title = label(id, readFileSync(file, 'utf8'));
    return { audience, link: `- [${title}](${id}.md)` };
  });

  const changes = new Map();
  for (const [name, groups] of Object.entries(pages)) {
    const links = rules.filter(r => groups.includes(r.audience)).map(r => r.link);
    const expected = [notice, '', ...links, ''].join('\n');
    const file = path.join(dir, name);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.nlink > 1)) throw new Error(`出力先が通常ファイルではありません: ${name}`);
    if (!stat || readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== expected) {
      changes.set(name, expected);
    }
  }
  if (write) {
    for (const [name, content] of changes) writeFileSync(path.join(dir, name), content);
  }
  return [...changes.keys()].map(name => 'kimari/' + name);
}

if (isEntry(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length && !['--check', '--write'].includes(args[0]))) {
      throw new Error('使い方: node tools/rule-audience-build.mjs [--check | --write]');
    }
    const write = args[0] === '--write';
    const changed = build({ write });
    if (changed.length) {
      console.log(changed.join('\n'));
      if (!write) {
        console.error('入口を更新してください: node tools/rule-audience-build.mjs --write');
        process.exitCode = 1;
      }
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
