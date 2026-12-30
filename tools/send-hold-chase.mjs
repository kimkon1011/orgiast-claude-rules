#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { acquireLock } from './lib/progress-file-lock.mjs';
import { directory, homeDir, pcName, listOpen, show, updateOpen, sentMatch, closeResent, hash, party } from './lib/send-hold.mjs';
import { isAiRecipient } from './lib/pre-send-reply-check.mjs';
import { inform, repairText, checkAll, paced, delegate, ask, ledger } from './lib/send-hold-actions.mjs';
import { readSentRegistry, afterSendCleanup } from './send-consistency-check.mjs';
import { sendMessage, listMessages } from './beeper-api.mjs';

const eligible = r => !r.manualOnly && !r.passed && !r.pending && !r.delegatedAt && r.attempts < 2 &&
  r.checks.length === 1 && r.checks[0] === 'unverified-claim-check' &&
  r.party === 'ai' && party(r.channel,r.to) === 'ai';
function plan(r, ctx) {
  const { now, config, home } = ctx;
  const age = (now - Date.parse(r.createdAt)) / 60000;
  if (age >= config.askMinutes) {
    if (r.party === 'ai' || isAiRecipient([r.to],ctx.routesConfig)) return r.infoId ? 'wait' : 'info';
    return 'ask';
  }
  if (r.ownerPc !== pcName()) return 'wait';
  if (age >= config.delegateMinutes && !r.delegatedAt) return paced(home,now,config) ? 'paced' : 'delegate';
  if (age >= config.repairMinutes && eligible(r)) return 'repair';
  return 'wait';
}
function log(ctx, id, event) {
  const at = new Date(ctx.now).toISOString();
  const day = new Date(ctx.now + 9*3600000).toISOString().slice(0,10);
  const dir = path.join(ctx.home,'.claude','logs');
  fs.mkdirSync(dir,{recursive:true});
  fs.appendFileSync(path.join(dir,'send-hold-chase-' + day + '.log'),JSON.stringify({at,id,event}) + '\n');
}
function reconcile(row, ctx) {
  let match;
  try { match = readSentRegistry(ctx.home).find(sent => sentMatch(row,sent)); }
  catch (error) {
    // 送信記録を確認できないときは自動送信しない。金さんへの相談は続ける。
    if (!ctx.dryRun) log(ctx,row.id,'送信台帳読込失敗');
    return null;
  }
  if (match && !ctx.dryRun) closeResent(row.id,match.messageId,ctx.home,match.at);
  return Boolean(match);
}
async function readBack(row, ctx) {
  const { read = listMessages, home, cleanup = afterSendCleanup } = ctx;
  const { items } = await read(row.to,{limit:50});
  const p = row.pending;
  const message = items.find(m => m.id && m.isSender === true && !m.isDeleted && typeof m.text === 'string' &&
    hash(m.text) === p.bodyHash && (m.id === p.receipt || Date.parse(m.timestamp) >= p.startedAt - 2000));
  if (!message) return false;
  closeResent(row.id,message.id,home);
  const result = await cleanup({channel:row.channel,to:row.to,text:message.text,draftId:row.id,dedupeKey:row.id,
    sentMessageId:message.id},{home,stdout:()=>{}});
  if (!result?.ok) log(ctx,row.id,'送信後の台帳登録失敗');
  return true;
}
async function repair(row, ctx) {
  const { home, send = sendMessage, check = checkAll } = ctx;
  const id = row.id;
  if (!updateOpen(id,r => {
    if (!eligible(r)) return false;
    r.attempts++;
    r.lastResult = '修正失敗';
  },home)) return;
  const fixed = await repairText(row.text,ctx.choose);
  if (!fixed || !await check(row,fixed,home,ctx.checkDeps)) return;
  // POST の結果が不明なら、以後は読み戻しだけを繰り返す。
  const reserved = updateOpen(id,r => {
    if (r.passed || r.pending || r.blocks !== row.blocks || r.manualOnly || party(r.channel,r.to) !== 'ai') return false;
    r.pending = { channel:r.channel,to:r.to,bodyHash:hash(fixed),startedAt:Date.now() };
    r.lastPass = { result:'再検査合格', check:'全5検査', bodyHash:r.pending.bodyHash, at:new Date().toISOString() };
    r.lastResult = '全検査合格・送信結果未確認';
  },home);
  if (!reserved || reconcile(reserved,ctx) !== false || show(id,home).state !== 'held') return;
  const receipt = await send(row.to,fixed);
  const pending = updateOpen(id,r => { r.pending.receipt = receipt?.pendingMessageID; },home);
  if (pending) await readBack(pending,ctx);
}
async function escalate({ids:group,action}, ctx) {
  const rows = group.map(id => show(id,ctx.home)).filter(r => r.state === 'held' && !reconcile(r,ctx));
  if (!rows.length) return;
  if (action === 'info') {
    const infoId = await inform(rows,ctx.home,ctx.addItem);
    for (const r of rows) updateOpen(r.id,row => { row.infoId = infoId; },ctx.home);
    return;
  }
  const inboxId = await (ctx.ask || ask)(rows,ctx.home,ctx.addItem);
  if (!inboxId) throw Error('ask IDなし');
  for (const r of rows) updateOpen(r.id,row => {
    row.state = 'escalated';
    row.closedAt = new Date(ctx.now).toISOString();
    row.evidence = { inboxId };
  },ctx.home);
  try { await (ctx.ledger || ledger)(rows,inboxId); }
  catch { log(ctx,inboxId,'追いかけ台帳登録失敗'); }
}
async function processRows(ctx) {
  const actions = [], groups = new Map();
  for (const row of listOpen(ctx.home)) {
    const { id } = row;
    try {
      let action = plan(row,ctx);
      const sent = reconcile(row,ctx);
      if (sent) action = 'resent';
      else if (sent === null && action !== 'ask' && action !== 'info') action = 'registry-error';
      else if (row.pending && !ctx.dryRun) {
        try { if (await readBack(row,ctx)) action = 'resent'; }
        catch { log(ctx,id,'読み戻し失敗'); }
      }
      if (row.pending && action === 'wait') action = 'readback';
      actions.push({id,action,readback:Boolean(row.pending)});
      if (ctx.dryRun) continue;
      log(ctx,id,action);
      if (action === 'ask' || action === 'info') {
        const key = JSON.stringify([action,row.channel,row.to || id,row.caseId || '']);
        if (!groups.has(key)) groups.set(key,{action,ids:[]});
        groups.get(key).ids.push(id);
      } else if (action === 'repair') {
        await repair(row,ctx);
        log(ctx,id,show(id,ctx.home).state === 'resent' ? '送信確認' : show(id,ctx.home).lastResult);
      } else if (action === 'delegate') {
        const claimed = updateOpen(id,r => {
          if (r.delegatedAt) return false;
          r.delegatedAt = new Date(ctx.now).toISOString();
          r.delegation = '起動結果不明';
        },ctx.home);
        if (!claimed) continue;
        const ok = await (ctx.delegate || delegate)(claimed,ctx.home);
        updateOpen(id,r => { r.delegation = ok ? '依頼済み' : '起動または作業失敗'; },ctx.home);
      } else if (action === 'paced') updateOpen(id,r => { r.delegation = '使用量調整中'; },ctx.home);
    } catch (e) {
      if (ctx.dryRun) throw e;
      log(ctx,id,'処理失敗 ' + (e.code || e.name));
    }
  }
  for (const group of groups.values()) {
    try { await escalate(group,ctx); }
    catch (e) { log(ctx,group.ids,'代表の受信箱への登録失敗 ' + (e.code || e.name)); }
  }
  return actions;
}
export async function chase(options = {}) {
  const home = options.home || homeDir();
  if (!listOpen(home).length) return [];
  const config = JSON.parse(fs.readFileSync(new URL('../config/send-hold.json',import.meta.url),'utf8'));
  const ctx = { now:Date.now(), ...options, home, config };
  if (ctx.dryRun) return processRows(ctx);
  const release = acquireLock(path.join(directory(home),'.chase.lock'));
  if (!release) return [];
  try { return await processRows(ctx); } finally { release(); }
}
if (isEntry(import.meta.url)) {
  const {values} = parseArgs({options:{'dry-run':{type:'boolean'},json:{type:'boolean'}}});
  const actions = await chase({dryRun:values['dry-run']});
  if (values.json || values['dry-run']) console.log(JSON.stringify(actions));
}
