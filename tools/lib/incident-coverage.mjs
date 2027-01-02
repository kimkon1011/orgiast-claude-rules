import fs from 'node:fs';
import path from 'node:path';

export function parseIncidentList(text) {
  const list = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*(\d+)(?:\\)?\.\s+(?:(\d{4}-\d{2}-\d{2})\s*[、,]\s*)?([^：:]+?)(?:[：:].*)?\s*$/);
    if (match) list.push({ no: Number(match[1]), date: match[2] || '', title: match[3].trim() });
  }
  const warnings = [];
  const seen = new Set();
  for (const item of list) {
    if (seen.has(item.no)) warnings.push(`番号 ${item.no} が重複しています`);
    seen.add(item.no);
  }
  if (seen.size) for (let no = 1; no <= Math.max(...seen); no++) if (!seen.has(no)) warnings.push(`番号 ${no} が欠番です`);
  Object.defineProperty(list, 'warnings', { value: warnings, enumerable: false });
  return list;
}

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

export function checkCoverage({ list, coverage, repoRoot, now = new Date(), listModifiedTime = now }) {
  const current = new Date(now);
  const modified = new Date(listModifiedTime);
  const fixtureFile = path.join(repoRoot, 'tools', 'fixtures', 'human-ask-incidents', 'incidents.json');
  const fixtureData = fs.existsSync(fixtureFile) ? readJson(fixtureFile) : {};
  const fixtures = new Set([...(fixtureData.incidents || []), ...(fixtureData.negatives || [])].map(x => x.id));
  const rtFile = path.join(repoRoot, 'recurrence-prevention', 'regression-test-list.md');
  const rtText = fs.existsSync(rtFile) ? fs.readFileSync(rtFile, 'utf8') : '';
  const rows = [];
  const present = new Set(list.map(x => String(x.no)));
  for (const item of list) {
    const entry = coverage.entries?.[String(item.no)];
    let status;
    let evidence = [];
    if (!entry) {
      const graceEnd = modified.getTime() + Number(coverage.graceHours || 0) * 3_600_000;
      status = current.getTime() > graceEnd ? 'overdue' : 'uncovered';
      evidence = [`対応表なし（猶予 ${coverage.graceHours || 0} 時間）`];
    } else {
      const covers = Array.isArray(entry.covers) ? entry.covers : [];
      const orders = covers.filter(x => x.type === 'order');
      const resolved = covers.filter(x => ['fixture', 'test', 'rt'].includes(x.type));
      const broken = [];
      for (const cover of resolved) {
        if (cover.type === 'fixture') {
          let ids = fixtures;
          if (cover.path) {
            try {
              const data = readJson(path.resolve(repoRoot, cover.path));
              ids = new Set((data.cases || data.incidents || []).map(x => x.id));
            } catch { ids = new Set(); broken.push(`fixture:${cover.path}`); }
          }
          for (const id of cover.ids || []) if (!ids.has(id)) broken.push(`fixture:${id}`);
        }
        if (cover.type === 'test' && !fs.existsSync(path.resolve(repoRoot, cover.path || ''))) broken.push(`test:${cover.path || ''}`);
        if (cover.type === 'rt' && !new RegExp(`^##\\s+${String(cover.id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`, 'm').test(rtText)) broken.push(`rt:${cover.id}`);
      }
      evidence = covers.flatMap(x => x.type === 'fixture' ? (x.ids || []).map(id => `fixture:${id}`) : [`${x.type}:${x.id || x.path || ''}`]);
      if (broken.length) { status = 'broken'; evidence = broken.map(x => `未解決 ${x}`); }
      else if (resolved.length) status = 'covered';
      else if (orders.length) status = orders.some(x => !x.due || current.getTime() > new Date(x.due).getTime()) ? 'overdue' : 'pending';
      else { status = 'broken'; evidence = ['covers が空です']; }
    }
    rows.push({ no: item.no, label: entry?.label || item.title, status, evidence, orders: entry?.covers?.filter(x => x.type === 'order') || [] });
  }
  // 連番中の null は未登録。事故リストにあるときだけ上で uncovered / overdue として扱う。
  for (const [no, entry] of Object.entries(coverage.entries || {})) if (entry !== null && !present.has(no)) rows.push({ no: Number(no), label: entry.label, status: 'orphan', evidence: ['事故リストに番号なし'], orders: [] });
  rows.sort((a, b) => a.no - b.no || a.status.localeCompare(b.status));
  const counts = Object.fromEntries(['covered', 'pending', 'overdue', 'uncovered', 'broken', 'orphan'].map(status => [status, rows.filter(x => x.status === status).length]));
  const listMax = list.length ? Math.max(...list.map(x => x.no)) : 0;
  const coverageNumbers = Object.keys(coverage.entries || {}).map(Number).filter(Number.isFinite);
  const coverageMax = coverageNumbers.length ? Math.max(...coverageNumbers) : 0;
  return { rows, counts, ok: counts.overdue === 0 && counts.broken === 0 && listMax >= coverageMax };
}
