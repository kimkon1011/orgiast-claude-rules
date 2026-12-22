#!/usr/bin/env node
// 実送信しないため、kim の送信承認照合フックは通さない。
// Windows は --register-daily で登録。他の席は cron から --daily を実行する。
// --dry-run は認証のみ実測し、下書き・ゲート・削除を模擬する。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { buildRawMessage, createDraft, deleteDraft, probeScopes, mintDwdToken, DEFAULT_USER, GMAIL_COMPOSE_SCOPE } from './gmail-draft.mjs';
import { gwsFetch } from './lib/gws-proxy.mjs';
import { assertSendConsistency } from './send-consistency-check.mjs';
import { locations, publish, writeJson } from './send-consistency-fleet.mjs';

const user = DEFAULT_USER;
const to = 'send-path-probe@example.com';
const text = '送信経路の点検用です。';
const dry = {
  createDraft: async () => ({ id:'probe_mock' }),
  assertSendConsistency: async () => ({ ok:true, findings:[] }),
  getDraft: async () => ({ id:'probe_mock' }),
  deleteDraft: async ({id}) => ({ id, deleted:true }),
};
async function getDraft({ id, getToken = mintDwdToken, fetchImpl = gwsFetch }) {
  const token = await getToken({ user, scope:GMAIL_COMPOSE_SCOPE, fetchImpl });
  const res = await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/drafts/' + id + '?format=minimal', {
    headers:{ Authorization:'Bearer ' + token }, signal:AbortSignal.timeout(25000),
  });
  if (!res.ok) throw Error('DRAFT_READ_FAILED');
  return res.json();
}
async function notify(status, home, dir, deps) {
  const file = path.join(dir, 'notified.json');
  let last = {};
  try { last = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const now = Date.parse(status.at);
  const codes = status.blocking.filter(code => !(now - last[code] < 86400000));
  if (!codes.length) return;
  const add = deps.addItem ?? (await import('./kim-inbox.mjs')).addItem;
  const item = await add(home, {
    source:'send-path-probe', kind:'info', forceKind:true,
    text:'送信経路プローブ失敗: ' + status.pc + ' ' + codes.join(', '),
    dedupeKey:['send-path-probe',status.pc,...codes, status.at.slice(0,10)].join('-'),
  }, { localOnly:true, drain:false });
  if (item?.status === 'suppressed') throw Error('kim-inbox 登録失敗');
  for (const code of codes) last[code] = now;
  writeJson(file, last);
}
export async function runProbe(deps = {}) {
  const { home, local, pc, gbReports } = locations(deps);
  const dir = path.join(local, 'send-path-probe');
  const clock = () => new Date(typeof deps.now === 'function' ? deps.now() : deps.now ?? Date.now()).toISOString();
  const at = clock();
  const subject = '送信経路点検 ' + pc + ' ' + at;
  const api = { createDraft, assertSendConsistency, getDraft, deleteDraft, ...(deps.dryRun ? dry : {}), ...deps };
  const auth = { user, fetchImpl:deps.fetchImpl, getToken:deps.getToken };
  const steps = [], blocking = new Set(), warnings = new Set();
  async function step(name, fn) {
    try {
      const result = await fn();
      steps.push({ name, ok:true, detail:deps.dryRun && name !== 'scopes' ? 'mock' : 'OK' });
      return result;
    } catch (error) {
      const codes = (error.findings || []).filter(f => f.severity !== 'warning').map(f => f.code);
      if (!codes.length) codes.push(error.code || name.toUpperCase() + '_FAILED');
      for (const code of codes) blocking.add(code);
      for (const f of error.findings || []) if (f.severity === 'warning') warnings.add(f.code);
      steps.push({ name, ok:false, detail:codes.join(', ') });
    }
  }
  const ready = await step('scopes', async () => {
    const scopes = await (deps.probeScopes ?? probeScopes)({ user, mintToken:deps.getToken, fetchImpl:deps.fetchImpl });
    if (scopes.length !== 3 || scopes.some(s => !s.ok)) {
      const failed = scopes.filter(s => !s.ok).map(s => s.scope.split('.').at(-1));
      throw Object.assign(Error(), { code:['DWD',...failed,'FAILED'].join('_') });
    }
    return true;
  });
  const draft = ready && await step('create', async () => {
    const raw = buildRawMessage({ from:user, to, subject, body:text });
    // createDraft の承認カードは業務用台帳から隔離する。
    const created = await api.createDraft({ ...auth, raw, home:dir });
    if (typeof created?.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(created.id)) throw Error('invalid draft');
    return created;
  });
  if (draft) {
    const draftId = draft.id;
    try {
      await step('consistency', async () => {
        const result = await api.assertSendConsistency({ channel:'gmail', account:user, to, subject, text, draftId, draftReadAt:clock() },
          { home, gbReports, env:deps.env, getToken:deps.getToken, fetchImpl:deps.fetchImpl, ...deps.consistencyDeps });
        for (const f of result.findings || []) if (f.severity === 'warning') warnings.add(f.code);
        if (!result.ok) throw Object.assign(Error(), { findings:result.findings });
      });
    } finally {
      await step('delete', async () => {
        const current = await api.getDraft({ ...auth, id:draftId });
        if (current.id !== draftId || (draft.messageId && current.message?.id !== draft.messageId)) {
          throw Object.assign(Error(), { code:'DRAFT_ID_MISMATCH' });
        }
        const removed = await api.deleteDraft({ ...auth, id:draftId });
        if (!removed?.deleted || removed.id !== draftId) throw Error('delete failed');
      });
    }
  }
  const status = { at, pc, ok:!blocking.size, steps, blocking:[...blocking], warnings:[...warnings] };
  const save = deps.writeJson ?? writeJson;
  if (deps.dryRun) {
    await save(path.join(dir,'dry-run.json'), status);
    return status;
  }
  await save(path.join(dir,'status.json'), status);
  try { await save(path.join(gbReports,'send-path-probe',pc + '.json'), status); }
  finally { if (!status.ok) await notify(status, home, dir, deps); }
  return status;
}

export function registerDaily(run = execFileSync) {
  const command = '"' + process.execPath + '" "' + fileURLToPath(import.meta.url) + '" --daily';
  run('schtasks.exe', ['/create','/tn','OrgiastSendPathProbe','/sc','daily','/st','07:15','/tr',command], { windowsHide:true });
  run('schtasks.exe', ['/query','/tn','OrgiastSendPathProbe'], { windowsHide:true });
}
if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && !['--register-daily','--daily','--dry-run'].includes(args[0]))) throw Error('引数が不正です');
  if (args[0] === '--register-daily') registerDaily();
  else {
    if (args[0] === '--daily') {
      try { publish(); } catch (error) { console.warn('警告: 送信状況の公開失敗', error.code); }
    }
    const status = await runProbe({ dryRun:args[0] === '--dry-run' });
    console.log(JSON.stringify(status));
    if (!status.ok) process.exitCode = 1;
  }
}
