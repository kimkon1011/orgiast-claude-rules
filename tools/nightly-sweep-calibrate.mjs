import { readFile, readdir } from 'node:fs/promises';
import { resolve, join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildUniverse, findCoverage } from './lib/case-universe.mjs';

const NOW = '2026-12-12T21:00:00+09:00';
const DATE = '2026-12-12';
const CUTOFF = '2026-12-12T21:10:00+09:00';

const read = file => readFile(file, 'utf8');
const pcFrom = name => name.match(/(?:summary|order)-(\d{3})\.md$/u)?.[1];

export async function calibrate(folder) {
  const root = resolve(folder);
  const sheets = JSON.parse(await read(join(root, 'sheets-20261213.json')));
  const config = JSON.parse(await read(new URL('../config/nightly-case-aliases.json', import.meta.url)));
  const summaries = {};
  for (const name of await readdir(root)) {
    const pc = pcFrom(name);
    if (pc && name.startsWith('summary-')) summaries[pc] = await read(join(root, name));
  }
  const orderFiles = {};
  const ordersDir = join(root, 'orders');
  for (const name of await readdir(ordersDir)) {
    const pc = pcFrom(name);
    if (pc) orderFiles[pc] = await read(join(ordersDir, name));
  }
  const universe = buildUniverse({ now: NOW, ...sheets, openWork: await read(join(root, 'open-work-shared.md')), summaries, config });
  const nightlyOrdersText = await read(join(root, `nightly-orders-${DATE}.reconstructed.md`));
  const cutoff = findCoverage({ universe, nightlyOrdersText, orderFiles, date: DATE, cutoff: CUTOFF });
  const all = findCoverage({ universe, nightlyOrdersText, orderFiles, date: DATE });
  return { universe, cutoff, all };
}

function itemLine(item) {
  return `${item.key}\t${item.codes.join('、') || '-'}\t${item.owners.join('、') || '-'}\t${item.reasons[0] ?? '-'}`;
}

export function render(result) {
  const must = result.universe.cases.filter(item => item.must);
  const reference = result.universe.cases.filter(item => !item.must);
  const lines = [`must: ${must.length}`, `reference: ${reference.length}`, '', 'must list (key\tcode\towner\treason):', ...must.map(itemLine)];
  for (const [label, coverage] of [[`cutoff ${CUTOFF}`, result.cutoff], ['cutoff none', result.all]]) {
    lines.push('', `${label} uncovered: ${coverage.uncovered.length}`, ...coverage.uncovered.map(itemLine));
  }
  return lines.join('\n');
}

async function main() {
  const folder = process.argv[2];
  if (!folder) throw new Error(`Usage: node ${basename(process.argv[1])} <calibration-folder>`);
  console.log(render(await calibrate(folder)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error.stack ?? error); process.exitCode = 1; });
