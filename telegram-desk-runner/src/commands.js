export const runnerVersion = '2b';
export const limits = Object.freeze({ ping:10000, status:30000, recover:150000, 'log-tail':10000, 'sync-now':600000, 'poke-runner':10000 });

export function validCommand(kind, args = {}) {
  if (typeof kind !== 'string' || !Object.hasOwn(limits,kind)
      || !args || typeof args !== 'object' || Array.isArray(args)) return false;
  if (kind === 'recover') return Object.keys(args).every(k => k === 'diagnoseOnly' && typeof args[k] === 'boolean');
  if (kind !== 'log-tail') return Object.keys(args).length === 0;
  return Object.keys(args).every(k => k === 'name' || k === 'lines')
    && ['runner','sync','fleet-agent'].includes(args.name)
    && (args.lines === undefined || Number.isInteger(args.lines) && args.lines >= 1 && args.lines <= 200);
}

export function redact(text, env = process.env) {
  if (!text) return text;
  const mask = '[伏せ字]';
  const values = Object.entries(env).filter(([k,v]) => v && /^(?:WORKER_URL|.*_(?:SECRET|TOKEN|KEY))$/i.test(k))
    .map(([,v]) => v).sort((a,b) => b.length-a.length);
  for (const value of values) text = text.replaceAll(value,mask);
  return text.replace(/Bearer\s+\S+/gi,mask)
    .replace(/(?:sk-|ghp_|github_pat_|xox)[\w.-]{8,}/gi,mask)
    .replace(/[\w.!#$%&'*+/=?^`{|}~-]{1,128}@[\w.-]+\.[\w-]+/g,mask);
}

export function tail(text,limit = 4000) {
  const note = '［長いため末尾だけを表示］\n';
  if (!text || text.length <= limit) return text;
  const chars = Array.from(text);
  return chars.length <= limit ? text : note + chars.slice(note.length-limit).join('');
}
