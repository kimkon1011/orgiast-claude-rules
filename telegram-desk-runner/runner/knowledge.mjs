import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const home = join(homedir(), '.claude');
export const regressionFile = process.env.REGRESSION_CASES_PATH || join(home, 'telegram-desk/regression-cases.jsonl');
const unique = values => [...new Set(values)];
const normalize = s => s.normalize('NFKC').toLowerCase().trim();
const limit = 60_000;

export async function board(tab, { base = home, get, now = Date.now() } = {}) {
  try {
    const lines = [];
    if (get) lines.push(...(await get(tab)).split(/\r?\n/));
    else {
      const { main } = await import(pathToFileURL(join(base, 'nightly-repo/tools/board-cache.mjs')));
      await main(['get', '--tab', tab, '--json'], {
        dir: process.env.BOARD_CACHE_DIR || join(base, '../gb-reports/board-cache'),
        now: new Date(now), log: line => lines.push(line),
      });
    }
    const version = lines[0].match(/version=(.*?) fetchedAt=/)?.[1]?.split(/[（\n]/)[0];
    const age = now - Date.parse(lines[0].match(/fetchedAt=(\S+)/)?.[1]);
    const rows = JSON.parse(lines.slice(1).join('\n'));
    if (!Array.isArray(rows) || !rows.length) throw Error();
    const valid = rows.filter(r => Array.isArray(r) && r.every(c => ['number','string','boolean'].includes(typeof c)));
    return { rows: valid.map(r => r.map(String)), version: version || '版不明',
      warning: !version || !Number.isFinite(age) || valid.length !== rows.length ? '形式不正'
        : age > 72 * 3600_000 ? '72時間超' : '' };
  } catch { return { rows: [], version: '版不明', warning: '欠落または破損' }; }
}

// 中黒は「空港・フライト」などファイル名の一部にもなる。
function pages(cell, names) {
  const result = [];
  while (cell) {
    const page = names.find(n => cell === n || cell.startsWith(n + '・'))
      || (/^(Growi|作戦ボード)/.test(cell) ? cell.split(/・(?=\d+_)/)[0] : cell.split('・')[0]);
    result.push(page.trim());
    cell = cell.slice(page.length + 1).trim();
  }
  return result.filter(Boolean);
}

export async function knowledge(task, options = {}) {
  const base = options.base ?? home;
  const wiki = join(base, 'nightly-repo/portable-knowhow');
  const tabs = ['必読', '業務の目次', '決まり'];
  const copies = await Promise.all(tabs.map(tab => board(tab, options)));
  const [must, index, rules] = copies;
  const names = (await readdir(wiki).catch(() => [])).filter(n => n.endsWith('.md')).map(n => n.slice(0,-3))
    .sort((a,b) => b.length - a.length);
  const warnings = copies.flatMap((c,i) => c.warning ? [tabs[i] + ' ' + c.warning] : []);
  const header = index.rows.findIndex(r => r[0] === '業務');
  if (header < 0 || !rules.rows.some(r => /^R-\d+$/.test(r[0]) && r[2])) warnings.push('目次または決まりの形式不正');
  if (!must.rows.some(r => r.some(c => c.trim()))) warnings.push('必読の本文なし');
  const query = normalize(task);
  const entries = index.rows.slice(header + 1).filter(r => r[0] && r.length >= 2).map(([name, terms, files='', refs='']) => {
    const words = unique([name, ...terms.split(/[、,，]/)].map(normalize));
    return { name, terms, score: words.filter(w => w && w !== 'ー' && query.includes(w)).length,
      ids: refs.match(/R-\d+/g) ?? [], pages: pages(files.trim(), names) };
  });
  const common = e => e.name.includes('全業務共通');
  const matched = entries.filter(e => !common(e) && e.score).sort((a,b) => b.score-a.score).slice(0,3);
  const selected = matched.concat(entries.filter(common));
  const ids = unique(selected.flatMap(e => e.ids));
  const files = unique([...selected.flatMap(e => e.pages), 'hot']);
  const sections = [];
  const add = (key, label, location, version, body) => {
    sections.push({ key, label, location, text: body && '\n## ' + label + '（' + version + '）\n' + body + '\n' });
  };
  add(null, '必読', '作戦ボード「必読」', must.version, must.rows.map(r => r.join('\t')).join('\n'));
  if (!matched.length) add(null, '業務の目次', '作戦ボード「業務の目次」', index.version,
    '一覧から業務を選び、node "' + join(base,'nightly-repo/tools/board-cache.mjs') + '" get --tab "業務の目次" --json で該当行を確認し、同じコマンドの「決まり」タブで該当R番号の本文と ' + wiki + ' の該当ページを読んでください。\n'
    + entries.map(e => e.name + '\t' + e.terms).join('\n'));
  for (const id of ids) {
    const row = rules.rows.find(r => r[0] === id);
    if (!row?.[2]?.trim()) warnings.push(id + ' 欠落');
    add(id, id + ' ' + (row?.[1] || ''), '作戦ボード「決まり」', rules.version, row?.[2]);
  }
  for (const page of files) {
    const external = /^(Growi|作戦ボード)/.test(page);
    const path = join(wiki, page + '.md');
    const body = !external && names.includes(page) && await readFile(path, 'utf8').catch(() => '');
    if (!body && !external) warnings.push(page + ' 欠落');
    add(page, page, external ? page : path, index.version, body);
  }
  const indexes = [];
  for (const name of ['shared-memory/MEMORY.md','knowledge/production-sales/00_INDEX.md']) {
    const path = join(base,name);
    if (await readFile(path,'utf8').catch(() => '')) indexes.push(path);
  }
  const version = unique(copies.map(c => c.version)).join(' / ');
  let text = (warnings.length ? '注意：' + warnings.join('、') + '\n' : '') + '# ' + version + '\n';
  if (indexes.length) text += '必要に応じて参照する索引\n' + indexes.join('\n') + '\n';
  const omitted = [];
  const allowed = [];
  const tail = '\n## 未収録（必要な箇所を手元の写しで確認）\n';
  // 先に全件の参照先を予約してから、優先順に本文と入れ替える。
  const links = sections.map(s => '- ' + s.label + ' → ' + s.location + '\n');
  let reserve = tail.length + links.join('').length;
  for (const [i,s] of sections.entries()) {
    if (s.text && text.length + s.text.length + reserve - links[i].length <= limit) {
      text += s.text;
      reserve -= links[i].length;
      if (s.key) allowed.push(s.key);
    } else omitted.push(links[i]);
  }
  if (omitted.length) text += tail + omitted.join('');
  if (text.length > limit) text = text.slice(0,limit-60) + '\n一覧も上限超過。作戦ボード「業務の目次」で残りを確認。';
  return { text, version, warnings, indexes, allowed, optional: !matched.length || !allowed.length,
    scenes: selected.map(e => e.name), ids, pages: files };
}

export function validUsed(used, info) {
  return Array.isArray(used) && (used.length > 0 || info.optional)
    && used.every(s => typeof s === 'string' && info.allowed.includes(s));
}

export async function checkCases(path = regressionFile, options = {}) {
  const lines = await readFile(path,'utf8').catch(e => { if (e.code !== 'ENOENT') throw e; return ''; });
  const results = [];
  for (const line of lines.split('\n').filter(Boolean)) {
    const { id, input, mustHappen, mustNotHappen } = JSON.parse(line);
    const refs = s => [...(s.match(/R-\d+/g) ?? []), ...Array.from(s.matchAll(/Wiki「([^」]+)」/g), m => m[1])];
    const required = refs(mustHappen), forbidden = refs(mustNotHappen);
    if (!required.length && !forbidden.length) continue;
    const { allowed } = await knowledge(input, options);
    results.push({ id, passed: required.every(r => allowed.includes(r)) && forbidden.every(r => !allowed.includes(r)) });
  }
  return results;
}

export function recordChecks(store, results) {
  return store.transaction(tx => {
    for (const { id, passed } of results) {
      const incident = tx.get('incidents',id);
      if (!['対策','試験合格'].includes(incident?.status)) continue;
      const status = passed ? '試験合格' : '対策';
      if (incident.status !== status) incident.history.push(status);
      incident.status = status;
      tx.put('incidents',id,incident);
    }
  },{ buckets:['incidents'] });
}

if (import.meta.main) {
  const [, , mode, task] = process.argv;
  if (mode === '--dry' && task) {
    const { scenes, ids, pages, text, warnings, version } = await knowledge(task);
    console.log(JSON.stringify({ scenes, ids, pages, length: text.length, warnings, version }));
  } else if (mode === '--check') {
    const results = await checkCases();
    if (task === '--record') {
      const { configuredStore } = await import('../src/store/index.js');
      const store = configuredStore(process.env);
      try { await recordChecks(store,results); } finally { await store.close(); }
    }
    console.log(JSON.stringify(results));
    if (results.some(r => !r.passed)) process.exitCode = 1;
  } else throw Error('--dry <依頼文> または --check');
}
