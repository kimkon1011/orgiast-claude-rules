const DAY = 86_400_000;
const str = value => String(value ?? '').trim();
const unique = values => [...new Set(values.filter(Boolean))];
const EDGE_PUNCTUATION = /^[\s　／/・、。]+|[\s　／/・、。]+$/gu;

export function cleanName(value) {
  const trimmed = str(value).normalize('NFKC').replace(EDGE_PUNCTUATION, '').trim();
  return trimmed.split(/[／/]/u, 1)[0].replace(EDGE_PUNCTUATION, '').trim();
}

export function normalizeName(value) {
  return cleanName(value).replace(/\s+/gu, '')
    .replace(/株式会社|\(株\)|有限会社|合同会社|一般社団法人|様|さま|御中/gu, '')
    .replace(/アンド|＆/gu, '&').toLowerCase();
}

export function aliasesOf(name) {
  const normalized = normalizeName(name);
  const prefix = normalized.split(/[&・]/u)[0];
  return unique([normalized, prefix.length >= 3 ? prefix : '']);
}

export function extractCodes(text) {
  return unique([...str(text).matchAll(/\b(\d{6}[A-Z]{3,5})(?:_\d+)?\b/g)].map(match => match[1]));
}

export function extractNames(text) {
  const input = str(text);
  const part = '[^\\s、。，．,.!?！？;:；：()（）\\[\\]{}「」『』|]';
  const names = [];
  for (const match of input.matchAll(new RegExp(`株式会社(${part}{2,15})`, 'gu'))) names.push(match[1]);
  for (const match of input.matchAll(new RegExp(`(${part}{2,15}?)株式会社`, 'gu'))) names.push(match[1]);
  for (const match of input.matchAll(new RegExp(`(${part}{2,15}?)(?:合同会社|有限会社)`, 'gu'))) names.push(match[1]);
  for (const match of input.matchAll(/(?<![A-Za-z0-9ァ-ヺー・])([ァ-ヺー・]{4,})[\p{Script=Han}]{0,3}様/gu)) names.push(match[1]);
  return unique(names);
}

export function isCompanyLike(value, config = {}) {
  const name = cleanName(value);
  const normalized = normalizeName(name);
  const ignored = new Set(['', '不明', ...(config.selfNames ?? []), ...(config.ignoreNames ?? [])].map(normalizeName));
  if (name.length < 2 || name.length > 30 || name.includes('\\') || [...ignored].some(item => item && normalized.includes(item))) return false;
  if (/^(?:GB-?\d|t\d{3,4}[a-z]?\b|fleet|test|lane|main-|grobo|cafe-app|igarashi|deadline|task-|onegai|irai|internal-|ports\/|C\d{3,})/iu.test(name)) return false;
  if (/^mailから/u.test(name)) return false;
  return !/^[a-z\d_-]+$/iu.test(name);
}

export function serialToIso(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const time = Date.UTC(1899, 11, 30) + Math.floor(value) * DAY;
    return Number.isFinite(new Date(time).getTime()) ? new Date(time).toISOString().slice(0, 10) : null;
  }
  const match = str(value).match(/^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/u);
  const parsed = match ? new Date(`${match[1]}T00:00:00Z`) : null;
  return parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === match[1] ? match[1] : null;
}

export function jstDate(now) {
  return new Date(new Date(now).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

function sections(text) {
  const matches = [...str(text).matchAll(/^## ([^\r\n]*).*$/gm)];
  return matches.map((match, i) => ({ heading: match[1], text: str(text).slice(match.index, matches[i + 1]?.index) }));
}

function records(table) {
  const [header = [], ...rows] = table;
  return rows.map(row => Object.fromEntries(header.map((name, i) => [str(name), row[i] ?? ''])));
}

export function buildUniverse({ now, master = [], deadline = [], ledger = [], openWork = '', summaries = {}, config = {} }) {
  const today = jstDate(now);
  const days = value => value ? (Date.parse(`${value}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY : null;
  const inRange = (due, min, max) => due !== null && days(due) >= min && days(due) <= max;
  const ignored = new Set(['', '不明', ...(config.selfNames ?? []), ...(config.ignoreNames ?? [])].map(normalizeName));
  const names = new Map();
  const codeMap = new Map();
  const root = node => node.parent ? (node.parent = root(node.parent)) : node;
  const validName = name => !ignored.has(normalizeName(name)) && !/^\d{6}[a-z]{3,5}(?:_\d+)?$/i.test(cleanName(name));
  function register(name, preferred) {
    if (!validName(name)) return null;
    name = cleanName(name);
    const aliases = aliasesOf(name).filter(alias => !ignored.has(alias));
    let node = preferred ? root(preferred) : aliases.map(alias => names.get(alias)).find(Boolean);
    node = node ? root(node) : { key: normalizeName(name), displayName: str(name), aliases: new Set(), codes: new Set(), sources: [], reasons: new Set(), owners: new Set(), masterRegistered: false };
    for (const alias of aliases) {
      const existing = names.has(alias) ? root(names.get(alias)) : null;
      if (existing && existing !== node) {
        for (const key of ['aliases', 'codes', 'reasons', 'owners']) for (const value of existing[key]) node[key].add(value);
        node.sources.push(...existing.sources);
        node.masterRegistered ||= existing.masterRegistered;
        existing.parent = node;
      }
      names.set(alias, node);
      node.aliases.add(alias);
    }
    return node;
  }
  function addCodes(node, codes) {
    if (!node) return;
    for (const code of codes) { root(node).codes.add(code); codeMap.set(code, node); }
  }
  for (const [canonical, aliases] of Object.entries(config.aliases ?? {})) {
    const node = register(canonical);
    if (!node) continue;
    for (const alias of aliases) {
      const codes = extractCodes(alias);
      if (codes.length) { addCodes(node, codes); root(node).aliases.add(normalizeName(alias)); }
      else register(alias, node);
    }
  }
  const masterRows = master.slice(1).map((row, index) => ({ row, index, state: str(row[1]), due: serialToIso(row[12]) }))
    .filter(item => item.state === '確定' && inRange(item.due, -7, 90));
  // 今回のマスタ取り込み対象だけを案件・コードの辞書にする。
  for (const { row } of masterRows) {
    const companyNames = [row[2], row[9]].filter(validName);
    let node = companyNames.length ? register(companyNames[0]) : null;
    for (const name of companyNames.slice(1)) node = register(name, node);
    addCodes(node, extractCodes(row[8]));
  }
  const deadlines = records(deadline).filter(row => str(row['状態']) === '未完了');
  const requests = records(ledger).filter(row => !['完了', '済', '完了報告済み・金さん確認待ち'].includes(str(row['状態'])));
  function seedCompanyNames(explicit, text) {
    const plain = str(explicit).replace(/\b\d{6}[A-Z]{3,5}(?:_\d+)?\b/g, '').trim();
    if (/(?:株式会社|合同会社|有限会社)/u.test(plain) && isCompanyLike(plain, config)) register(plain);
    for (const name of extractNames(text)) if (isCompanyLike(name, config)) register(name);
  }
  for (const row of deadlines) {
    const due = serialToIso(row['期限日']);
    const company = cleanName(row['会社']);
    if (inRange(due, -14, 14) && (/(?:株式会社|合同会社|有限会社)/u.test(company) || /^[ァ-ヺー・]{4,}様$/u.test(company))) seedCompanyNames(company, company);
  }
  for (const row of requests) {
    const due = serialToIso(row['返答期限']);
    const project = cleanName(row['案件']);
    if (inRange(due, -14, 14) && /(?:株式会社|合同会社|有限会社)/u.test(project)) seedCompanyNames('', project);
  }

  function resolve(text) {
    const found = new Set();
    const normalized = normalizeName(text);
    for (const [alias, node] of names) if (normalized.includes(alias)) found.add(root(node));
    for (const code of extractCodes(text)) if (codeMap.has(code)) found.add(root(codeMap.get(code)));
    return [...found];
  }
  function attach(nodes, source, reason, owner, registered = false) {
    for (const candidate of nodes) {
      const node = root(candidate);
      node.sources.push(source);
      if (reason) node.reasons.add(reason);
      for (const pc of str(owner).match(/\b\d{3}\b/g) ?? []) node.owners.add(pc);
      node.masterRegistered ||= registered;
    }
  }
  for (const { row, index: i, state, due } of masterRows) {
    const nodes = resolve(`${row[2]} ${row[9]} ${row[8]}`);
    attach(nodes, { kind: 'master', id: String(i + 2), text: `${str(row[2])} ${str(row[8])} ${str(row[10])} ${state}`, due },
      state === '確定' && inRange(due, -7, 90) ? `マスタ 確定：納品日 ${due}` : null, null, true);
  }
  let unmatchedDeadlineRows = 0;
  for (const row of deadlines) {
    const text = [row['会社'], row['件名'], row['やること']].map(str).join(' ');
    const nodes = resolve(text), due = serialToIso(row['期限日']);
    if (!nodes.length) unmatchedDeadlineRows++;
    attach(nodes, { kind: 'deadline', id: str(row['ID']), text, due },
      inRange(due, -30, 14) ? `期限台帳 ${str(row['ID'])}：期限 ${due}` : null);
  }
  for (const row of requests) {
    const text = [row['案件'], row['依頼内容']].map(str).join(' '), due = serialToIso(row['返答期限']);
    const state = str(row['状態']);
    const must = inRange(due, -30, 14);
    attach(resolve(text), { kind: 'ledger', id: str(row['依頼ID']), text, due },
      must ? `依頼台帳 ${str(row['依頼ID'])}：${state}／返答期限 ${due}` : null, row['担当PC']);
  }
  let header = null;
  for (const line of str(openWork).split(/\r?\n/)) {
    if (!/^\s*\|/u.test(line)) { header = null; continue; }
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map(str);
    if (cells.includes('件名') && cells.includes('状態')) { header = cells; continue; }
    if (!header || cells.every(cell => /^[:\s-]*$/.test(cell))) continue;
    const row = Object.fromEntries(header.map((name, i) => [name, cells[i] ?? '']));
    if (/完了|終了/u.test(row['状態'])) continue;
    attach(resolve(row['件名']), { kind: 'openWork', id: row['#'], text: row['件名'], due: serialToIso(row['次回確認']) },
      `共通台帳 ${row['#']}：未完`, row['担当']);
  }
  for (const [pc, text] of Object.entries(summaries)) {
    for (const section of sections(text)) {
      const match = section.heading.match(/(\d{4})-?(\d{2})-?(\d{2})/);
      const date = match ? serialToIso(`${match[1]}-${match[2]}-${match[3]}`) : null;
      if (!date || days(date) < -7) continue;
      const nodes = resolve(section.text).filter(node => node.sources.length);
      const mustText = [section.heading, ...section.text.split(/\r?\n/u).filter(line => /^\s*\|/u.test(line))].join('\n');
      const mustNodes = new Set(resolve(mustText).map(root));
      for (const node of nodes) attach([node], { kind: 'summary', id: `summary-${pc}：${section.heading}`, text: section.text, due: null },
        mustNodes.has(root(node)) ? `summary-${pc} 見出し・表の直近言及：${section.heading}` : null, pc);
    }
  }
  const cases = [...new Set([...names.values()].map(root))].filter(node => node.sources.length).map(node => ({
    key: node.key, displayName: node.displayName, codes: [...node.codes].sort(), aliases: [...node.aliases].sort(),
    owners: [...node.owners].sort(), must: node.reasons.size > 0, reasons: [...node.reasons],
    nextDue: node.sources.map(source => source.due).filter(Boolean).sort()[0] ?? null,
    masterRegistered: node.masterRegistered, sources: node.sources,
  })).sort((a, b) => a.key.localeCompare(b.key, 'ja'));
  return { cases, unmatchedDeadlineRows, generatedAt: new Date(now).toISOString(), stats: {
    cases: cases.length, must: cases.filter(item => item.must).length,
    masterRows: master.slice(1).length, deadlineRows: deadlines.length, ledgerRows: requests.length,
  } };
}

export function findCoverage({ universe, nightlyOrdersText, orderFiles = {}, date, cutoff }) {
  const start = Date.parse(`${date}T20:00:00+09:00`);
  const end = start + 10 * 3_600_000;
  const cutoffTime = cutoff ? Date.parse(cutoff) : Infinity;
  if (!Number.isFinite(start) || Number.isNaN(cutoffTime)) throw new Error('Invalid coverage date/cutoff');
  const candidates = nightlyOrdersText == null ? [] : [{ where: `nightly-orders-${date}.md`, text: normalizeName(nightlyOrdersText) }];
  for (const [pc, text] of Object.entries(orderFiles)) {
    for (const section of sections(text)) {
      const match = section.heading.match(/\b(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})-\d{3}-/);
      if (!match) continue;
      const time = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00+09:00`);
      if (time >= start && time <= end && time <= cutoffTime) candidates.push({ where: `order-${pc}.md：${section.heading}`, text: normalizeName(section.text) });
    }
  }
  const covered = [], uncovered = [];
  for (const item of universe.cases.filter(item => item.must)) {
    const needles = unique([...item.aliases, ...item.codes].map(normalizeName));
    const where = candidates.filter(candidate => needles.some(needle => candidate.text.includes(needle))).map(candidate => candidate.where);
    if (where.length) covered.push({ key: item.key, where });
    else uncovered.push(item);
  }
  return { covered, uncovered, ordersFileMissing: nightlyOrdersText == null };
}

const cell = value => str(Array.isArray(value) ? value.join('、') : value).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
const table = (headers, rows) => [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(row => `| ${row.map(cell).join(' | ')} |`)].join('\n');
function frontMatter(universe, sourcesMeta = {}) {
  return `---\nrole: cache\ncanonical: 案件一覧マスタ 14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY／期限台帳 1iR9gzpFZxPpNIlPLekkT9ls4YYJyhUmEio4sUU-5okQ／依頼台帳 1-aTeXKH0EYATi-SnSAIeRH3gGTki9YUMiTntTAQa-2U／gb-reports open-work-shared.md・summary-*.md\ngenerated_at: ${sourcesMeta.generatedAt ?? universe.generatedAt}\n---\n\n`;
}
function sourceNotes(sourcesMeta = {}) {
  return Object.entries(sourcesMeta.files ?? {}).map(([name, file]) => `- ${cell(name)}：${cell(file.id)}／${cell(file.modifiedTime ?? '')}`).join('\n');
}
export function renderUniverseMd({ universe, date, sourcesMeta }) {
  const rows = must => universe.cases.filter(item => item.must === must).map(item => [item.displayName, item.codes, item.owners, item.nextDue, item.reasons, item.masterRegistered ? 'あり' : '案件マスタ未登録']);
  const headers = ['案件', 'コード', '担当PC', '次の期日', '理由', 'マスタ登録'];
  return frontMatter(universe, sourcesMeta) + `# 今夜の案件一覧 ${date}\n\n## must（指示か対象外の理由が必須）\n\n${table(headers, rows(true))}\n\n## 参考\n\n${table(headers, rows(false))}\n\n${sourceNotes(sourcesMeta)}\n\n期限台帳で案件に結び付かなかった未完了行：${universe.unmatchedDeadlineRows} 件\n`;
}
export function renderCoverageMd({ coverage, universe, date, sourcesMeta, fetchErrors = [] }) {
  const conclusion = fetchErrors.length ? '判定不能' : coverage.uncovered.length ? `抜け ${coverage.uncovered.length} 件：${coverage.uncovered.map(item => item.displayName).join('、')}` : '抜け 0 件';
  const errors = fetchErrors.map(error => `取得失敗：${cell(typeof error === 'string' ? error : error.name)}`).join('\n');
  return frontMatter(universe, sourcesMeta) + `${conclusion}\n\n${errors}\n\n${table(['案件', '担当PC', '次の期日', 'must の理由', 'マスタ登録'], coverage.uncovered.map(item => [item.displayName, item.owners, item.nextDue, item.reasons, item.masterRegistered ? 'あり' : '案件マスタ未登録']))}\n\nnightly-orders-${date}.md：${coverage.ordersFileMissing ? 'Drive に無い' : 'あり'}\n\n照合済み：${coverage.covered.length} 件\n\n${sourceNotes(sourcesMeta)}\n`;
}
