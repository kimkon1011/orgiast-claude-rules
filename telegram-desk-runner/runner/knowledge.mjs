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

// INDEX.md の Markdown 表をパースして [name, terms, files, refs] の配列を返す。
// INDEX.md の列順: 業務, こんなとき, 読む決まり, 読む手順, 運用ナレッジ
// board の列順: name, terms, files, refs → col3(読む手順) を files、col2(読む決まり) を refs に割り当てる。
function parseIndexTable(content) {
  const lines = content.split('\n');
  const headerIdx = lines.findIndex(l => l.trim().startsWith('| 業務'));
  if (headerIdx < 0) return null;
  const dataLines = lines.slice(headerIdx + 2).filter(l => l.trim().startsWith('|'));
  const rows = dataLines.map(l => {
    const cells = l.split('|').slice(1, -1).map(c => c.trim());
    if (cells.length < 2 || !cells[0] || cells[0].startsWith('---')) return null;
    // Markdown リンク [text](url) → text
    const stripLinks = s => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    // 読む手順は「、」区切り。pages() は「・」区切りを読むので合わせる
    // 「ー」は空欄の印
    const blank = s => /^[ー\-－—]?$/.test(s.trim()) ? '' : s;
    return [cells[0], cells[1], blank(stripLinks(cells[3] || '')).split(/\s*、\s*/).filter(s => blank(s)).join('・'), blank(stripLinks(cells[2] || ''))];
  }).filter(Boolean);
  // board と同じく先頭に見出し行を置く（knowledge() は「業務」の行を見出しとして探す）
  return rows.length ? [['業務', 'こんなとき', '', ''], ...rows] : null;
}

// kimari/R-xxx.md を読んで本文を返す。控え・一般化注記・不存在のときは null。
export async function readRFromRulesRepo(rulesRepo, id) {
  let content;
  try {
    content = await readFile(join(rulesRepo, 'kimari', id + '.md'), 'utf8');
  } catch { return null; }
  const trimmed = content.trim();
  // 控え（未移行）
  // 生成器の控えは「# R-xxx\n\n（この行は非公開のため未移行）」の形
  if (trimmed.replace(/^#[^\n]*\n*/, '').trim() === '（この行は非公開のため未移行）') return null;
  // 一般化の注記を含む
  if (trimmed.startsWith('> 公開用に、') || trimmed.includes('\n> 公開用に、')) return null;
  return content;
}

export async function knowledge(task, options = {}) {
  const base = options.base ?? home;
  const wiki = join(base, 'nightly-repo/portable-knowhow');
  const rulesRepo = options.rulesRepo ?? process.env.RULES_REPO_DIR ?? join(base, 'nightly-repo');
  const tabs = ['必読', '憲法', '業務の目次', '決まり'];
  const names = (await readdir(wiki).catch(() => [])).filter(n => n.endsWith('.md')).map(n => n.slice(0,-3))
    .sort((a,b) => b.length - a.length);
  const warnings = [];

  // 遅延読み込み用の board キャッシュ
  const boardData = {};
  async function ensureBoard(tab) {
    if (!(tab in boardData)) boardData[tab] = await board(tab, options);
    return boardData[tab];
  }

  // --- GitHub の写しを試す ---
  let ghVersion = null;
  let ghIndexRows = null;
  let ghMustRows = null;
  let ghKenpoRows = null;
  let useGitHub = false;

  try {
    let sha, date;
    if (options.gitInfo) {
      const info = await options.gitInfo(rulesRepo);
      sha = info.sha; date = info.date;
    } else {
      const { execFile } = await import('node:child_process');
      const { promisify } = await import('node:util');
      const result = await promisify(execFile)('git', ['log', '-1', '--format=%h %cI'], {
        cwd: rulesRepo, timeout: 10000,
      });
      [sha, date] = result.stdout.trim().split(' ');
    }
    ghVersion = sha ? `GitHub ${sha}` : null;

    const indexContent = await readFile(join(rulesRepo, 'INDEX.md'), 'utf8');
    ghIndexRows = parseIndexTable(indexContent);

    if (ghIndexRows && ghIndexRows.length > 0) {
      useGitHub = true;
      if (date) {
        const age = Date.now() - Date.parse(date);
        if (age > 72 * 3600_000) warnings.push('GitHub 72時間超');
      }
      try {
        const hitsu = await readFile(join(rulesRepo, 'kimari/hitsudoku.md'), 'utf8');
        ghMustRows = [[hitsu]];
      } catch {}
      try {
        const kenpo = await readFile(join(rulesRepo, 'kimari/kenpo.md'), 'utf8');
        ghKenpoRows = [[kenpo]];
      } catch {}
    }
  } catch {}

  // --- must / constitution / index を構築 ---
  let must, constitution, index;

  if (useGitHub) {
    if (ghMustRows) {
      must = { rows: ghMustRows, version: ghVersion || '版不明', warning: '' };
    } else {
      must = await ensureBoard('必読');
      if (must.warning) warnings.push('必読 ' + must.warning);
    }
    if (ghKenpoRows) {
      constitution = { rows: ghKenpoRows, version: ghVersion || '版不明', warning: '' };
    } else {
      constitution = await ensureBoard('憲法');
      if (constitution.warning) warnings.push('憲法 ' + constitution.warning);
    }
    index = { rows: ghIndexRows, version: ghVersion || '版不明', warning: '' };
  } else {
    const copies = await Promise.all(tabs.map(tab => board(tab, options)));
    [must, constitution, index] = copies;
    boardData['決まり'] = copies[3];
    warnings.push(...copies.flatMap((c,i) => c.warning ? [tabs[i] + ' ' + c.warning] : []));
  }

  // --- 検証 ---
  const header = index.rows.findIndex(r => r[0] === '業務');
  if (header < 0) warnings.push('目次または決まりの形式不正');
  else if (!useGitHub && !boardData['決まり']?.rows.some(r => /^R-\d+$/.test(r[0]) && r[2])) {
    warnings.push('目次または決まりの形式不正');
  }
  if (!must.rows.some(r => r.some(c => c.trim()))) warnings.push('必読の本文なし');
  if (!constitution.rows.some(r => r.some(c => c.trim()))) warnings.push('憲法の本文なし');

  // --- マッチング ---
  const query = normalize(task);
  const entries = index.rows.slice(header + 1).filter(r => r[0] && r.length >= 2).map(([name, terms, files='', refs='']) => {
    const words = unique([name, ...terms.split(/[、,，]/)].map(normalize));
    return { name, terms, score: words.filter(w => w && w !== 'ー' && query.includes(w)).length,
      ids: refs.match(/R-\d+/g) ?? [], pages: pages(files.trim(), names) };
  });
  const common = e => e.name.includes('全業務共通');
  const matched = entries.filter(e => !common(e) && e.score).sort((a,b) => b.score-a.score).slice(0,3);
  const selected = matched.concat(entries.filter(common));
  const ids = unique(['R-146', ...selected.flatMap(e => e.ids)]);
  const files = unique([...selected.flatMap(e => e.pages), 'hot']);
  const sections = [];
  const add = (key, label, location, version, body) => {
    sections.push({ key, label, location, text: body && '\n## ' + label + '（' + version + '）\n' + body + '\n' });
  };

  // --- 必読セクション ---
  add(null, '必読', useGitHub ? 'GitHub kimari/hitsudoku.md' : '作戦ボード「必読」', must.version, must.rows.map(r => r.join('\t')).join('\n'));
  add(null, '憲法', constitution.version.startsWith('GitHub') ? 'GitHub kimari/kenpo.md' : '作戦ボード「憲法」', constitution.version, constitution.rows.map(r => r.join('\t')).join('\n'));

  // --- マッチなしの案内 ---
  if (!matched.length) {
    const instruction = useGitHub
      ? 'INDEX.md（' + join(rulesRepo, 'INDEX.md') + '）で業務の行を選び、kimari/R-xxx.md と portable-knowhow の該当ページを読んでください。一般化・未移行の決まりは、作戦ボード『決まり』タブの同じR番号を node "'
        + join(base, 'nightly-repo/tools/board-cache.mjs') + '" get --tab "決まり" --json で読んでください。\n'
      : '一覧から業務を選び、node "' + join(base,'nightly-repo/tools/board-cache.mjs') + '" get --tab "業務の目次" --json で該当行を確認し、同じコマンドの「決まり」タブで該当R番号の本文と ' + wiki + ' の該当ページを読んでください。\n';
    add(null, '業務の目次', useGitHub ? join(rulesRepo, 'INDEX.md') : '作戦ボード「業務の目次」', index.version, instruction + entries.map(e => e.name + '\t' + e.terms).join('\n'));
  }

  // --- R-xxx セクション ---
  const rulesVersion = useGitHub ? (ghVersion || '版不明') : (boardData['決まり']?.version || '版不明');

  for (const id of ids) {
    let body, name, location;

    if (useGitHub) {
      const ghContent = await readRFromRulesRepo(rulesRepo, id);
      if (ghContent) {
        const nameMatch = ghContent.match(/^# R-\d+\s+(.+)$/m);
        name = nameMatch ? nameMatch[1] : '';
        body = ghContent;
        location = 'GitHub kimari/' + id + '.md';
      } else {
        // board にフォールバック
        const rulesData = await ensureBoard('決まり');
        const row = rulesData.rows.find(r => r[0] === id);
        name = row?.[1] || '';
        body = row?.[2];
        location = '作戦ボード「決まり」';
        if (!body?.trim()) warnings.push(id + ' 欠落');
      }
    } else {
      const row = boardData['決まり']?.rows.find(r => r[0] === id);
      if (!row?.[2]?.trim()) warnings.push(id + ' 欠落');
      name = row?.[1] || '';
      body = row?.[2];
      location = '作戦ボード「決まり」';
    }

    add(id, id + ' ' + name, location, rulesVersion, body);
  }

  // --- Wiki ページ ---
  for (const page of files) {
    const external = /^(Growi|作戦ボード)/.test(page);
    const path = join(wiki, page + '.md');
    const body = !external && names.includes(page) && await readFile(path, 'utf8').catch(() => '');
    if (!body && !external) warnings.push(page + ' 欠落');
    add(page, page, external ? page : path, index.version, body);
  }

  // --- 索引 ---
  const indexes = [];
  for (const name of ['shared-memory/MEMORY.md','knowledge/production-sales/00_INDEX.md']) {
    const path = join(base,name);
    if (await readFile(path,'utf8').catch(() => '')) indexes.push(path);
  }

  // --- 版 ---
  const version = useGitHub
    ? (ghVersion || '版不明')
    : unique([must.version, constitution.version, index.version, (boardData['決まり']?.version || '')].filter(Boolean)).join(' / ');

  // --- 本文を組み立て ---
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
