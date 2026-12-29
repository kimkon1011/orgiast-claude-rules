#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { loadRegistry, loadState, checkText, checkPlan, probe, unseal, render } from './lib/route-registry.mjs';

export async function main(args = process.argv.slice(2)) {
  const get = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
  const registry = loadRegistry(), state = loadState(), options = { registry, state };
  const output = result => console.log(args.includes('--json') ? JSON.stringify(result) : JSON.stringify(result, null, 2));
  if (args[0] === 'check') {
    const text = get('--text') ?? (get('--text-file') ? fs.readFileSync(get('--text-file'), 'utf8') : undefined);
    if (text === undefined) throw new Error('--text または --text-file が必要です');
    const result = checkText(text, options); output(result); return result.decision === 'STOP' ? 2 : 0;
  }
  if (args[0] === 'plan') {
    const account = get('--account'), op = get('--op'), route = get('--route');
    if (!account || !['send', 'draft', 'read'].includes(op) || !route) throw new Error('--account / --op send|draft|read / --route が必要です');
    const result = checkPlan({ account, op, route }, options); output(result); return result.decision === 'STOP' ? 2 : 0;
  }
  if (args[0] === 'probe') { const result = await probe({ ...options, apply: args.includes('--apply') }); output(result); return result.ok ? 0 : 1; }
  if (args[0] === 'unseal') { output(unseal({ ...options, id: get('--id') })); return 0; }
  if (args[0] === 'render') { console.log(render(options)); return 0; }
  if (args[0] === 'canary') {
    const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/route-registry/cases.json', import.meta.url), 'utf8'));
    const failures = fixture.cases.filter(c => { const r = checkText(c.text, options); return r.decision !== c.decision || (c.kind && r.kind !== c.kind); });
    output({ ok: !failures.length, total: fixture.cases.length, failures: failures.map(c => c.id) }); return failures.length ? 1 : 0;
  }
  throw new Error('usage: route-registry check|plan|probe|unseal|render|canary');
}
if (isEntry(import.meta.url)) main().then(code => { process.exitCode = code; }).catch(error => { console.error(error.message); process.exitCode = 1; });
