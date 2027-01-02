import { checkedKimariFile, GENERALIZED_NOTE } from '../board-to-github.mjs';
import { publicBody } from '../private-rules-compare.mjs';
import { loadRequiredNames } from '../public-text-check.mjs';
import { privateBody, resolveSource } from './rules-source.mjs';

const normalize = text => text.replaceAll('\r\n', '\n');

const listedBody = text => publicBody(text.replace(/\r\n?/g, '\n')).replace(/\n+$/, '');

function fields(id, bytes) {
  const text = normalize(bytes.toString('utf8'));
  const header = /^# (R-\d+) ([^\r\n]+)\n\n\*\*使う場面\*\*: ([^\r\n]*)\n\n/.exec(text);
  // privateBody は旧形式なら全文を返す。境界を特定できない写しは掲載しない。
  if (!header || header[1] !== id) throw Error('header');
  const body = privateBody(text);
  if (/^## (?:背景|出所)\s*$/m.test(body)) throw Error('metadata');
  return { name: header[2], usage: header[3], body };
}

// 掲載パスは公開側だけで確定済み。すべての検査が終わるまで本文を差し替えない。
export function readerSource(publicFiles, { root, home, now, previewPrivate }) {
  const lists = { adopted: [], changed: [], held: [], generalized: [], publicOnly: [], privateOnly: [] };
  const replacements = new Map();
  const finish = (source, version, reason) => {
    const counts = Object.fromEntries(Object.entries(lists).map(([key, list]) => [key, list.length]));
    return { source, version, counts, ...(reason && { reason }), ...(previewPrivate && { lists }) };
  };
  const fallback = reason => {
    lists.adopted = [];
    lists.changed = [];
    return finish('public', null, reason);
  };
  const copy = resolveSource({ repo: root, home, reader: previewPrivate ? 'preview' : 'build' });
  if (!copy.contents) return fallback(copy.reason);
  if (now() - Date.parse(copy.lastSuccessAt) > 48 * 3600_000) return fallback('copy-stale');

  const published = new Map();
  for (const file of publicFiles.keys()) {
    const id = /^kimari\/(R-\d+)\.md$/.exec(file)?.[1];
    if (id) published.set(id, file);
  }
  const active = new Map();
  const unpublished = new Set();
  for (const [file, bytes] of copy.contents) {
    const match = /^(rules|archive|reserved)\/(R-\d+)\.md$/.exec(file);
    if (!match) continue;
    const [, dir, id] = match;
    if (dir === 'rules') active.set(id, bytes);
    if (!published.has(id)) unpublished.add(id);
  }
  lists.publicOnly = [...published.keys()].filter(id => !active.has(id));
  lists.privateOnly = [...active.keys()].filter(id => !published.has(id)).sort();
  if (lists.publicOnly.length * 100 > published.size * 2) return fallback('too-many-public-only');

  let roster;
  try { roster = loadRequiredNames(root, home); }
  catch { return fallback('names-unavailable'); }
  for (const [id, file] of published) {
    if (!active.has(id)) continue;
    const original = normalize(publicFiles.get(file)).replace(/\n$/, '');
    let rule;
    try { rule = fields(id, active.get(id)); }
    catch { return fallback('copy-invalid'); }
    if (original.includes(GENERALIZED_NOTE) || original.includes('未移行')) {
      if (publicBody(original) !== rule.body) lists.generalized.push(id);
      continue;
    }
    try {
      const { content, hits } = checkedKimariFile(id, rule.name, rule.body, rule.usage, roster);
      const kinds = new Set(hits.map(hit => hit.kind));
      // 公開済みの番号の本文にも、非公開だけの番号への参照を追加しない。
      if (content?.match(/R-\d+/g)?.some(ref => unpublished.has(ref))) kinds.add('private_reference');
      if (kinds.size) lists.held.push({ id, kinds: [...kinds] });
      else {
        replacements.set(file, content);
        lists.adopted.push(id);
        if (listedBody(publicFiles.get(file)) !== listedBody(content)) lists.changed.push(id);
      }
    } catch { return fallback('check-failed'); }
  }
  for (const [file, content] of replacements) publicFiles.set(file, content);
  return finish('private', copy.version);
}
