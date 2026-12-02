#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultConfig = JSON.parse(await readFile(path.join(root, 'config/shipping-fares.json'), 'utf8'));
const limits = {
  sagawaSmall: [[60,2],[80,5],[100,10],[140,20],[160,30]],
  sagawaLarge: [170,180,200,220,240,260],
  yamato: [[60,2],[80,5],[100,10],[120,15],[140,20],[160,25],[180,30],[200,30]],
  japanPost: [[60,2],[80,5],[100,10],[120,15],[140,20],[160,25],[170,25]]
};

function regionOf(table, prefecture) {
  return Object.entries(table).find(([, values]) => values.includes(prefecture))?.[0];
}
function rate(config, carrier, size, from, to, region) {
  const key = `${carrier}:${size}:${from}:${to}`;
  if (Object.hasOwn(config.contractRates || {}, key)) return { amount: config.contractRates[key], contract: true };
  const data = config.carriers[carrier];
  if (carrier === 'japanPost') return data.rates[region]?.[size] == null ? null : { amount: data.rates[region][size], contract: false };
  const index = data.regions.indexOf(region);
  return index < 0 || data.rates[size]?.[index] == null ? null : { amount: data.rates[size][index], contract: false };
}
function unavailable(carrier, reason, extra = {}) { return { carrier, available: false, reason, ...extra }; }

export function classifyPackage(pkg, carrier, { config = defaultConfig, from, to, toBusiness = false } = {}) {
  const sum = pkg.l + pkg.w + pkg.h;
  const longest = Math.max(pkg.l, pkg.w, pkg.h);
  const regionMap = carrier === 'japanPost' ? config.regions.sagawa : config.regions[carrier];
  const destinationRegion = regionOf(regionMap, to);
  if (from !== '埼玉県' || !destinationRegion) return unavailable(carrier, '運賃表なし（公式表を config に足してから使う）', { sum });
  let size;
  if (carrier === 'sagawa') {
    const small = limits.sagawaSmall.find(([s, kg]) => sum <= s && pkg.kg <= kg);
    if (small) size = small[0];
    else {
      if (sum > 260) return unavailable(carrier, `3辺${sum}cm>260cm`, { sum });
      if (pkg.kg > 50) return unavailable(carrier, `重さ${pkg.kg}kg>50kg`, { sum });
      size = limits.sagawaLarge.find(s => sum <= s) || 170;
    }
  } else if (carrier === 'yamato') {
    if (sum > 200) return unavailable(carrier, `3辺${sum}cm>200cm`, { sum });
    if (longest > 170) return unavailable(carrier, `1辺${longest}cm>170cm`, { sum });
    if (pkg.kg > 30) return unavailable(carrier, `重さ${pkg.kg}kg>30kg`, { sum });
    size = limits.yamato.find(([s, kg]) => sum <= s && pkg.kg <= kg)?.[0];
  } else {
    if (sum > 170) return unavailable(carrier, `3辺${sum}cm>170cm`, { sum });
    if (pkg.kg > 30) return unavailable(carrier, `重さ${pkg.kg}kg>30kg`, { sum });
    if (pkg.kg > 25) return unavailable(carrier, '25kg超は重量ゆうパック（運賃表なし）', { sum });
    size = limits.japanPost.find(([s, kg]) => sum <= s && pkg.kg <= kg)?.[0];
  }
  const found = rate(config, carrier, size, from, to, destinationRegion);
  if (!found) return unavailable(carrier, '運賃表なし（公式表を config に足してから使う）', { sum, size });
  return { carrier, available: true, size, sum, fare: found.amount, contract: found.contract,
    service: carrier === 'sagawa' ? (size <= 160 ? '飛脚宅配便' : '飛脚ラージサイズ宅配便') : config.carriers[carrier].name,
    note: carrier === 'sagawa' && toBusiness ? '時間帯指定不可（指定日のみ）' : '' };
}

function expand(packages) {
  return packages.flatMap((pkg, pi) => Array.from({ length: pkg.count ?? 1 }, (_, ci) => ({ ...pkg, count: 1, _id: `${pi}-${ci}` })));
}
function estimateExpanded(packages, opts) {
  const multiplier = opts.roundTrip ? 2 : 1;
  const carriers = ['sagawa', 'yamato', 'japanPost'].map(key => {
    const items = packages.map(pkg => ({ name: pkg.name, ...classifyPackage(pkg, key, opts) }));
    const available = items.every(x => x.available);
    return { key, name: opts.config.carriers[key].name, available, items,
      total: available ? items.reduce((n, x) => n + x.fare, 0) * multiplier : null };
  });
  const eligible = carriers.filter(x => x.available && x.total != null);
  return { carriers, cheapest: eligible.sort((a,b) => a.total-b.total)[0] || null };
}
function flat(p) { return p.h <= Math.min(p.l, p.w) / 3; }
function fits(a, b) {
  const aa = [a.l,a.w].sort((x,y)=>y-x), bb = [b.l,b.w].sort((x,y)=>y-x);
  return aa[0] <= bb[0] && aa[1] <= bb[1];
}
function stack(group) {
  const base = group.reduce((a,b) => (fits(a,b) ? b : a));
  if (!group.every(p => flat(p) && fits(p, base))) return null;
  return { name: group.map(p=>p.name).join('＋'), l: base.l, w: base.w, h: group.reduce((n,p)=>n+p.h,0), kg: group.reduce((n,p)=>n+p.kg,0), count: 1, members: group.map(p=>p._id) };
}
function partitions(items) {
  const result=[];
  function visit(i, groups) {
    if (i === items.length) { result.push(groups.map(g=>[...g])); return; }
    for (const group of groups) { group.push(items[i]); visit(i+1,groups); group.pop(); }
    groups.push([items[i]]); visit(i+1,groups); groups.pop();
  }
  visit(0,[]); return result;
}
function consolidation(packages, original, opts) {
  if (packages.length > 16 || packages.length < 2 || !packages.some(flat)) return null;
  let best = null;
  for (const grouping of partitions(packages)) {
    if (grouping.every(g => g.length === 1)) continue;
    const stacked = grouping.map(stack);
    if (stacked.some(x => !x)) continue;
    const result = estimateExpanded(stacked, opts);
    if (!result.cheapest || result.cheapest.total >= original.cheapest?.total) continue;
    if (!best || result.cheapest.total < best.total) best = { total: result.cheapest.total, carrier: result.cheapest.name, packages: stacked, detail: result,
      note: '重ねて1梱包にするには、倉庫で外箱に入れるかストレッチフィルム＋PPバンドで一体にする。まとめ方は運送会社の受付条件で確かめる' };
  }
  return best;
}

export function estimateShipping(input, { config = defaultConfig } = {}) {
  const unit = input.unit || 'cm';
  if (!Array.isArray(input.packages) || !input.packages.length) throw Object.assign(Error('荷物が無い'), { exitCode: 3 });
  const packages = input.packages.map(p => {
    for (const key of ['l','w','h']) if (!Number.isFinite(Number(p[key]))) throw Object.assign(Error(`寸法（${key}）が無い：倉庫の実測か備品台帳の値を入れる`), { exitCode: 3 });
    if (!Number.isFinite(Number(p.kg))) throw Object.assign(Error('重さ（kg）が無い：倉庫の実測か備品台帳の値を入れる'), { exitCode: 3 });
    if (!Number.isInteger(Number(p.count ?? 1)) || Number(p.count ?? 1) < 1) throw Object.assign(Error('個数は1以上の整数で入れる'), { exitCode: 3 });
    const factor = unit === 'mm' ? .1 : 1;
    return { ...p, l:Number(p.l)*factor, w:Number(p.w)*factor, h:Number(p.h)*factor, kg:Number(p.kg), count:Number(p.count ?? 1) };
  });
  if (!['cm','mm'].includes(unit)) throw Object.assign(Error('--unit は mm または cm'), { exitCode: 3 });
  const expanded = expand(packages), opts = { config, from:input.from, to:input.to, roundTrip:!!input.roundTrip, toBusiness:!!input.toBusiness };
  const normal = estimateExpanded(expanded, opts);
  const impossible = expanded.some(pkg => !['sagawa','yamato','japanPost'].some(c => classifyPackage(pkg,c,opts).available));
  const suggestion = consolidation(expanded, normal, opts);
  let exitCode = impossible || !normal.cheapest ? 3 : 0, shortage = null;
  if (!exitCode && input.estimateCost != null && Number(input.estimateCost) < normal.cheapest.total) {
    shortage = normal.cheapest.total - Number(input.estimateCost); exitCode = 2;
  }
  return { from:input.from, to:input.to, roundTrip:!!input.roundTrip, packages, ...normal, suggestion, estimateCost:input.estimateCost ?? null, shortage, impossible, exitCode };
}

export function formatResult(r) {
  const lines = [`${r.from} → ${r.to}${r.roundTrip?'（往復）':'（片道）'}`];
  for (const carrier of r.carriers) {
    lines.push(`${carrier.name}: ${carrier.available ? `${carrier.total.toLocaleString()}円` : '利用不可'}`);
    for (const item of carrier.items) lines.push(`  ${item.name}: ${item.available ? `${item.service} ${item.size}サイズ ${item.fare.toLocaleString()}円${item.contract?'（契約運賃）':''}${item.note?`／${item.note}`:''}` : `宅配不可（${item.reason}）`}`);
  }
  if (r.impossible || !r.cheapest) lines.push('宅配便では送れない：路線便（西濃・福山）・チャーターの見積が必要');
  else lines.push(`最安: ${r.cheapest.name} ${r.cheapest.total.toLocaleString()}円`);
  if (r.shortage != null) lines.push(`見積の送料が実際の運賃より ${r.shortage.toLocaleString()}円少ない（見積 ${Number(r.estimateCost).toLocaleString()}円／最安 ${r.cheapest.total.toLocaleString()}円 ${r.cheapest.name}）`);
  if (r.suggestion) {
    lines.push(`まとめ梱包の提案: ${r.suggestion.carrier} ${r.suggestion.total.toLocaleString()}円`);
    for (const p of r.suggestion.packages) if (p.members.length > 1) lines.push(`  ${p.name}を重ねる（${p.l}×${p.w}×${p.h}cm=${p.l+p.w+p.h}cm）`);
    if (r.shortage != null && r.suggestion.total <= r.estimateCost) lines.push('まとめ梱包の最安なら見積額内に収まる');
    lines.push(r.suggestion.note);
  }
  return lines.join('\n');
}
function parseArgs(args) {
  const out={};
  for(let i=0;i<args.length;i++) {
    const a=args[i]; if(a==='--round-trip') out.roundTrip=true; else if(a==='--json') out.json=true; else if(a==='--to-business') out.toBusiness=true;
    else if(a.startsWith('--')) out[a.slice(2).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=args[++i];
  } return out;
}
export async function main({ args=process.argv.slice(2), log=console.log, error=console.error }={}) {
  try {
    const o=parseArgs(args); const packages=o.packages?JSON.parse(o.packages):JSON.parse(await readFile(o.file,'utf8'));
    const r=estimateShipping({ ...o, packages, estimateCost:o.estimateCost==null?null:Number(o.estimateCost) });
    log(o.json?JSON.stringify(r,null,2):formatResult(r)); return r.exitCode;
  } catch(e) { error(`エラー: ${e.message}`); return e.exitCode || 3; }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode=await main();
