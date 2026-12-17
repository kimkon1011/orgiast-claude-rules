#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const QUESTION_RE = /^(how|what|why|which|best)\s/i;
const BOOTH_RE = /\b(booth|exhibition|trade\s*show|expo|stand)\b/i;

export function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (c === ',' && !quoted) { row.push(field); field = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; if (row.some(Boolean)) rows.push(row); row = [];
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function extractQuestionQueries(csv) {
  const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
  const headers = (rows.shift() || []).map(x => x.trim().toLowerCase());
  const q = headers.findIndex(x => ['query', 'queries', 'top queries', 'keys'].includes(x));
  const ix = name => headers.indexOf(name);
  if (q < 0) throw new Error('GSC CSVにquery/Top queries/keys列がありません');
  return rows.map(r => ({
    query: (r[q] || '').trim(), clicks: Number(r[ix('clicks')] || 0),
    impressions: Number(r[ix('impressions')] || 0), position: Number(r[ix('position')] || 0),
  })).filter(x => QUESTION_RE.test(x.query) && BOOTH_RE.test(x.query));
}

export function slugify(query) {
  return query.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}

export function classify(query) {
  const q = query.toLowerCase();
  if (/alternative|instead of|vs\b|versus/.test(q)) return 'alternative';
  if (/^best\s/.test(q)) return 'best-list';
  if (/cost|price|budget|how much/.test(q)) return 'price';
  return 'guide';
}

export function buildManifest(rows, baseUrl = 'https://www.orgiast.jp') {
  const seen = new Set();
  return rows.sort((a,b) => b.impressions - a.impressions).filter(r => {
    const key = r.query.toLowerCase().replace(/\s+/g, ' '); if (seen.has(key)) return false; seen.add(key); return true;
  }).map(r => ({ ...r, type: classify(r.query), slug: slugify(r.query), url: `${baseUrl}/booth/questions/${slugify(r.query)}/` }));
}

export function validatePage(page) {
  const errors = [];
  if (!page.query || !QUESTION_RE.test(page.query)) errors.push('query-regex');
  if (!page.answer || page.answer.trim().length < 40) errors.push('direct-answer');
  if (!page.price || !/\d/.test(page.price)) errors.push('price');
  if (!page.cta || !page.cta.href || !page.cta.label) errors.push('cta');
  if (page.type === 'alternative' && (!Array.isArray(page.alternatives) || page.alternatives.length < 2)) errors.push('alternatives');
  if (page.type === 'best-list' && (!Array.isArray(page.items) || page.items.length < 3)) errors.push('best-list');
  return errors;
}

export function renderDiscovery(manifest, baseUrl = 'https://www.orgiast.jp') {
  const urls = manifest.map(x => x.url);
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`;
  return { sitemap, indexNow: { host: new URL(baseUrl).host, keyLocation: `${baseUrl}/indexnow-key.txt`, urlList: urls } };
}

function main() {
  const args = process.argv.slice(2); const get = key => args[args.indexOf(key) + 1];
  const input = get('--gsc-csv'), out = get('--out');
  if (!input || !out) throw new Error('Usage: node tools/x0106-gsc-question-pages.mjs --gsc-csv <Queries.csv> --out <dir>');
  const manifest = buildManifest(extractQuestionQueries(fs.readFileSync(input, 'utf8')));
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ regex: QUESTION_RE.source, pages: manifest }, null, 2) + '\n');
  const discovery = renderDiscovery(manifest);
  fs.writeFileSync(path.join(out, 'sitemap-x0106.xml'), discovery.sitemap);
  fs.writeFileSync(path.join(out, 'indexnow.json'), JSON.stringify(discovery.indexNow, null, 2) + '\n');
  console.log(JSON.stringify({ input, matched: manifest.length, out }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
