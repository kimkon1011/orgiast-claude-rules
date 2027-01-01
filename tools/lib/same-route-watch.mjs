import { createHash } from 'node:crypto';
import { jst } from './purchase-watch.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
const stamp = at => jst(at).replace(/[-:]/g, '').replace(' ', '-');
const days = (a,b) => 1 + (Date.parse(b) - Date.parse(a)) / 86400000;

function routeOf(sender, text, config) {
  const routes = Object.entries(config.routes);
  const saved = routes.some(([pattern,name]) => name === 'saved-login' && new RegExp(pattern,'i').test(text));
  for (const part of [sender, text]) {
    for (const [pattern,name] of routes) {
      const match = part.match(new RegExp(pattern,'i'));
      if (match && name !== 'saved-login') return name.replace('<番号>',match[1] ?? match[2]) + (saved ? '+saved-login' : '');
    }
  }
  const actor = config.aiNames.find(n => sender.includes(n) || text.includes(n));
  return (actor ?? 'unknown') + (saved ? '+saved-login' : '');
}

export function extractObservation({ at, text = '', sender = '', source, ref }, config) {
  const keys = config.targetKeys;
  const url = text.match(new RegExp(keys.url,'i'))?.[0];
  const plain = text.replace(/https?:\/\/[^\s。、）]+/gi,' ');
  const service = [...keys.services].sort((a,b) => b.length-a.length)
    .find(n => text.toLowerCase().includes(n.toLowerCase()));
  const id = plain.match(new RegExp(keys.id))?.[0];
  const parsed = url && URL.canParse(url) ? new URL(url) : null;
  const detail = id ?? (parsed ? parsed.host + parsed.pathname : plain.match(new RegExp(keys.job,'i'))?.[0]?.toLowerCase());
  // 共通リストにはサービス名のない行もある。行番号で別の作業と区別する。
  const targetKey = [service,detail].filter(Boolean).join(':') || text.match(/^\|\s*(\d+)\s*\|/)?.[1]?.replace(/^/,'#');
  if (!targetKey) return null;
  const done = config.done.some(word => plain.includes(word));
  let wall = null;
  for (const [kind,patterns] of Object.entries(config.walls)) {
    const word = plain.match(new RegExp(patterns.map(p => /^\d+$/.test(p) ? `(?<!\\d)${p}(?!\\d)` : p).join('|'),'i'))?.[0];
    if (word) { wall = { kind, word }; break; }
  }
  if (!wall && !done) return null;
  at = new Date(at).toISOString();
  return { at, day:jst(at).slice(0,10), targetKey, wall, route:routeOf(sender,text,config), done,
    ref:String(ref ?? digest([source,at,text,sender])).replace(/[\r\n]/g,' ') };
}

export function evaluateCase(c, config) {
  const { deterministicRepeat, otherDistinctDays, level3Days } = config.thresholds;
  const seen = new Set();
  let first;
  for (const [i,o] of c.observations.entries()) {
    seen.add(o.day);
    if (c.wall.kind === 'deterministic' ? i+1 >= deterministicRepeat : seen.size >= otherDistinctDays) {
      first = o.day;
      break;
    }
  }
  if (!first) return 0;
  const last = c.observations.at(-1).day;
  if (first === last) return 1;
  return days(c.observations[0].day,last) >= level3Days ? 3 : 2;
}

export function reduceCases(observations, config, prevState = []) {
  const cases = structuredClone(prevState.cases ?? (Array.isArray(prevState) ? prevState : []));
  const seen = new Set(cases.flatMap(c => c.observations.map(o => digest([o.at,o.ref]))));
  for (const c of cases) if (c.resolvedAt) seen.add(digest([c.resolvedAt,c.resolvedRef]));
  for (const o of observations.filter(Boolean).sort((a,b) => a.at.localeCompare(b.at))) {
    const key = digest([o.at,o.ref]);
    if (seen.has(key)) continue;
    seen.add(key);
    const open = cases.filter(c => c.status === 'open');
    let target = o.targetKey;
    if (/^\d+$/.test(target)) {
      const matches = new Set(open.filter(c => c.targetKey.endsWith(':'+target)).map(c => c.targetKey));
      if (matches.size === 1) target = [...matches][0];
    }
    const related = open.filter(c => c.targetKey === target);
    if (related.some(c => c.observations.at(-1).at > o.at)) continue;
    const changed = related.some(c => c.route !== o.route && o.route !== 'unknown');
    if (o.done || changed) {
      for (const c of related) Object.assign(c,{status:'resolved',reason:o.done ? '完了' : '経路変更',resolvedAt:o.at,resolvedRef:o.ref});
      if (o.done || target !== o.targetKey) continue;
    }
    let c = related.find(c => c.status === 'open' && c.route === o.route && c.wall.kind === o.wall.kind);
    if (!c) {
      c = { id:digest([target,o.route,o.wall.kind,key]), targetKey:target, route:o.route, wall:o.wall,
        status:'open', level:0, observations:[], transitions:[] };
      cases.push(c);
    }
    c.observations.push({at:o.at,day:o.day,ref:o.ref});
    const level = evaluateCase(c,config);
    // 3暦日目に段2と段3を同時に通る場合も両方残す。
    while (c.level < level) c.transitions.push({level:++c.level,at:o.at,count:c.observations.length});
  }
  return cases;
}

export function planActions(cases, state, now, config) {
  const actions = [];
  state.sent ??= {};
  for (const c of cases) {
    if (c.status !== 'open') continue;
    const base = c.route.split('+')[0];
    const pc = base.match(/^claude-code-(\d{3})$/)?.[1] ?? config.defaultOwnerPc;
    const ladder = config.ladder.map(s => s.replace('<担当PC>',pc));
    const next = ladder[Math.min(ladder.length-1,ladder.indexOf(base)+1)];
    for (const {level,at,count} of c.transitions) {
      const key = c.id + '-' + level;
      if (state.sent[key]) continue;
      const observations = c.observations.slice(0,count);
      const n = days(observations[0].day,observations.at(-1).day);
      const label = `${c.targetKey}（${c.route}・${c.wall.word}）`;
      const evidence = observations.map(o => `${jst(o.at)} JST ${o.ref}`).join('、');
      const info = {key,level,at};
      if (level === 1) {
        const file = `order-fuwa-from-watch-${stamp(at)}-${c.id}.md`;
        const body = `${label} 同じ経路の再試行を止める。\n次の段: ${next}\n決定的な壁なら同じURLを再試行せず、入口（トップ・一覧）から辿り直してURL/IDを取り直す。\nClaude Code 側で実行するときは node tools/retry-gate.mjs try を通す。\n根拠: ${evidence}\n`;
        actions.push({...info,type:'order-fuwa',file,body});
      } else if (level === 2) {
        const id = `${stamp(at)}-${pc}-same-route-${c.id}`;
        const body = `---\n## 指示 ${id}（same-route-watch）\n指示ID: ${id}\n${label} グロボ経路で実行（R-1635・必読22）。既存の承認条件を維持し、node tools/retry-gate.mjs try を通す。\n根拠: ${evidence}\n`;
        actions.push({...info,type:'order-pc',pc,body},
          {...info,type:'kim-inbox',line:`${label} 同じ経路${n}日。処理が進まず、${pc}のClaude Codeからグロボへ依頼。`});
      } else {
        actions.push({...info,type:'kim-inbox',line:`事故候補 ${label} 同じ経路${n}日。`});
      }
      state.sent[key] = new Date(now).toISOString();
    }
  }
  return actions;
}

export function renderBundle(cases, now) {
  return [`# 同じ経路の見張り ${jst(now)} JST`,...cases.map(c =>
    `- ${c.targetKey} 段${c.level} ${c.reason ?? '継続中'}\n  ${c.route}・${c.wall.word} ${c.observations.length}件（最終 ${jst(c.observations.at(-1).at)}）`),''].join('\n');
}
