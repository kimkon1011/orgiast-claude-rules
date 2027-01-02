#!/usr/bin/env node
export const GATE_CONTRACT = {"name":"send-unblock","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"send-unblock"}]};
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import {
  emptyTickets, createTicket, proposeTicket, confirmTicket, classifyTier, isOverrideQuote, isKim,
  approveTicket, canSend, sentTicket, verifyTicket, withdrawTicket, updateRoute, routeVerdict, bestRoute,
  sweep, runSweep, nextStepsOutput, bodyHash,
  claimSend, overrideEvidence, ticketId,
} from './lib/send-unblock.mjs';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
const iso = now => new Date(now).toISOString();

export function ticketsHome(env = process.env) {
  return env.SEND_UNBLOCK_HOME || path.join(env.ORGIAST_HOME || os.homedir(), '.claude', 'send-unblock');
}

export function loadTickets(dir) {
  try {
    const state = readJson(path.join(dir, 'tickets.json'));
    if (!state.items || state.version !== 1) throw Error('チケット形式不正');
    return state;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return emptyTickets();
  }
}

export function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content, { mode: 0o600 });
  fs.renameSync(temp, file);
}

export async function withTicketLock(dir, fn) {
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, 'tickets.lock');
  let fd;
  try { fd = fs.openSync(lock, 'wx'); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const recovery = `${lock}.recovery`;
    let recoveryFd;
    try {
      recoveryFd = fs.openSync(recovery, 'wx');
      let dead = false;
      try {
        const owner = readJson(lock);
        if (Number.isSafeInteger(owner.pid) && owner.pid > 0) {
          try { process.kill(owner.pid, 0); } catch (probe) { dead = probe.code === 'ESRCH'; }
        }
      } catch { /* Incomplete lock */ }
      if (!dead) throw Error('send-unblockを別の実行が更新中です（tickets.lock）');
      fs.renameSync(lock, `${lock}.abandoned.${Date.now()}.${process.pid}`);
      fd = fs.openSync(lock, 'wx');
    } finally {
      if (recoveryFd !== undefined) { fs.closeSync(recoveryFd); fs.unlinkSync(recovery); }
    }
  }
  fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  try { return await fn(); } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

export const HELP = `send-unblock: 止めたAIが送信まで担う手順と常時検出
  start --key <id> [--ledger-id] [--draft-id] [--to a,b] --gate <name> --code <CODE[,CODE]> --reason <text> [--owner <seat>] [--route-extra <name[,name]>]
  propose <id> --fix <text> [--body-file <f>] --by <名前>
  confirm <id> --channel <c> --shown-msg <msgID> [--codes A,B] --at <ISO>
  approve <id> --by <名前> --at <ISO> --chat <chatID> --msg <msgID> --quote <金さんの発言> [--write-ledger]
  can-send <id> --recipient <addr> --sent-count <n> [--by <name>] [--trigger card|chat|ledger|other] [--now <ISO>] [--claim-ttl <min>]
  sent <id> --recipient <addr> --message-id <mid> [--trigger card|chat|ledger|other]
  verify <id> --count <addr>=<n> [...]
  withdraw <id> --reason <text> --by <名前>
  route <id> --name <n> --state ok|ng [--evidence <text>] --by <名前> [--eta-minutes <n>]
  routes <id>
  report <id>
  status [--json]
  watch --once [--now <ISO>] [--ledger <state.json>] [--stale-minutes 30] [--route-check-minutes 10]
環境: SEND_UNBLOCK_HOME（チケット保存ディレクトリ・既定 ~/.claude/send-unblock）`;

function parse(argv) {
  const values = new Set(['key', 'ledger-id', 'draft-id', 'to', 'gate', 'code', 'reason', 'owner', 'fix', 'body-file', 'by',
    'channel', 'shown-msg', 'at', 'chat', 'msg', 'quote', 'recipient', 'message-id', 'trigger', 'name', 'state',
    'evidence', 'now', 'ledger', 'codes', 'claim-ttl', 'route-extra', 'sent-count', 'eta-minutes', 'stale-minutes', 'route-check-minutes']);
  const multiValues = new Set(['count']);
  const flags = new Set(['help', 'once', 'json', 'write-ledger']);
  const a = { command: argv[0], id: !argv[1]?.startsWith('--') ? argv[1] : undefined };
  let i = 1 + (a.id ? 1 : 0);
  for (; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (flags.has(key)) a[key] = true;
    else if (values.has(key) && argv[i + 1] && !argv[i + 1].startsWith('--')) a[key] = argv[++i];
    else if (multiValues.has(key)) {
      a[key] = a[key] || [];
      if (argv[i + 1] && !argv[i + 1].startsWith('--')) a[key].push(argv[++i]);
    }
    else throw Error(`不明な引数: ${argv[i]}`);
  }
  return a;
}

export async function main(argv = process.argv.slice(2)) {
  try {
    if (!argv.length || argv.includes('--help')) { console.log(HELP); return 0; }
    const a = parse(argv);
    const home = ticketsHome(process.env);
    const now = a.now || new Date().toISOString();
    if (!Number.isFinite(Date.parse(now))) throw Error('日時が不正です');

    if (a.command === 'status') {
      const tickets = loadTickets(home);
      if (a.json) { console.log(JSON.stringify(tickets, null, 2)); return 0; }
      const items = Object.values(tickets.items);
      if (!items.length) { console.log('チケットなし'); return 0; }
      for (const t of items) {
        console.log(`${t.id}: ${t.stage} owner=${t.owner} gate=${t.gate} codes=${t.codes.join(',')} updated=${t.updatedAt}`);
      }
      return 0;
    }

    if (a.command === 'watch') {
      const tickets = loadTickets(home);
      let ledger = {};
      if (a.ledger) { try { ledger = readJson(a.ledger); } catch { /* missing ledger ok */ } }
      const cfg = { staleMinutes: parseInt(a['stale-minutes'] || '30'), routeCheckMinutes: parseInt(a['route-check-minutes'] || '10'), claimTtlMinutes: 10 };
      await withTicketLock(home, async () => {
        await runSweep({
          tickets, ledger, now, cfg,
          writeOutbox: async (name, text) => {
            const outboxDir = path.join(home, 'outbox');
            fs.mkdirSync(outboxDir, { recursive: true });
            fs.writeFileSync(path.join(outboxDir, name), text, 'utf8');
          },
          saveTickets: async t => writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(t)),
        }).then(actions => {
          for (const action of actions) console.log(JSON.stringify({ ...action, at: iso(now) }));
        });
      });
      return 0;
    }

    return await withTicketLock(home, async () => {
      const tickets = loadTickets(home);

      if (a.command === 'start') {
        if (!a.key) throw Error('--keyが必要です');
        const id = ticketId(a.key);
        let ticket = tickets.items[id];
        if (!ticket || ticket.stage === 'verified' || ticket.stage === 'withdrawn' || ticket.stage === 'duplicate') {
          const recipients = a.to ? a.to.split(',').map(s => s.trim()).filter(Boolean) : [];
          const codes = a.code ? a.code.split(',').map(s => s.trim()).filter(Boolean) : [];
          const extraRoutes = a['route-extra'] ? a['route-extra'].split(',').map(s => s.trim()).filter(Boolean) : [];
          ticket = createTicket({
            key: a.key, ledgerId: a['ledger-id'] || null, draftId: a['draft-id'] || null,
            recipients, owner: a.owner || 'fuwa', gate: a.gate, codes, reason: a.reason || '',
            now, extraRoutes,
          });
          tickets.items[id] = ticket;
        }
        console.log(nextStepsOutput(ticket));
        writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
        return 0;
      }

      const ticket = tickets.items[a.id];
      if (!ticket) throw Error('チケットIDがありません');

      if (a.command === 'propose') {
        if (!a.fix || !a.by) throw Error('--fixと--byが必要です');
        let fixedBodyHash = null;
        if (a['body-file']) {
          const body = fs.readFileSync(a['body-file'], 'utf8');
          fixedBodyHash = bodyHash(body);
        }
        tickets.items[a.id] = proposeTicket(ticket, { fix: a.fix, by: a.by, at: now, fixedBodyHash });
        writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
        console.log(`proposed: ${a.id}`);
        return 0;
      }

      if (a.command === 'confirm') {
        if (!a.channel || !a['shown-msg'] || !a.at) throw Error('--channel・--shown-msg・--atが必要です');
        const codes = a.codes ? a.codes.split(',').map(s => s.trim()).filter(Boolean) : null;
        tickets.items[a.id] = confirmTicket(ticket, { channel: a.channel, shownMessageID: a['shown-msg'], at: a.at, codes });
        writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
        console.log(`confirm_requested: ${a.id}`);
        return 0;
      }

      if (a.command === 'approve') {
        if (!a.by || !a.at || !a.chat || !a.msg || !a.quote) throw Error('--by・--at・--chat・--msg・--quoteが必要です');
        const tierRaw = classifyTier(a.quote, ticket, a.at);
        // Check condition (c): --by must be kim for override
        const tier = tierRaw === 'override' && isKim(a.by) ? 'override' : 'normal';
        tickets.items[a.id] = approveTicket(ticket, {
          tier, by: a.by, at: a.at, chatID: a.chat, messageID: a.msg, quote: a.quote,
          acknowledged: tier === 'override' ? (ticket.confirm?.listedCodes || ticket.codes) : [],
        });
        // Write override evidence to ledger if requested
        if (tier === 'override' && a['write-ledger'] && ticket.ledgerId) {
          const evidence = overrideEvidence(tickets.items[a.id]);
          console.log(JSON.stringify({ override: evidence }));
          const ledgerDir = process.env.SEND_LEDGER_HOME || path.join(process.env.ORGIAST_HOME || os.homedir(), '.claude', 'send-ledger');
          try {
            const ledgerFile = path.join(ledgerDir, 'state.json');
            const ledger = readJson(ledgerFile);
            if (ledger.items?.[ticket.ledgerId]) {
              ledger.items[ticket.ledgerId].override = evidence;
              writeAtomic(ledgerFile, JSON.stringify(ledger, null, 2));
            }
          } catch { /* 台帳が無い・読めない場合はチケット側の根拠だけ残す */ }
        }
        writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
        console.log(`approved (${tier}): ${a.id} requiresRecheck=${tier === 'normal'}`);
        return 0;
      }

      if (a.command === 'can-send') {
        if (!a.recipient) throw Error('--recipientが必要です');
        const sentCount = a['sent-count'] !== undefined ? parseInt(a['sent-count']) : undefined;
        const claimTtl = parseInt(a['claim-ttl'] || '10');
        const result = canSend(ticket, a.recipient, sentCount, claimTtl, now);
        if (!result.ok) {
          console.log(result.reason);
          const exitCodes = { NO_SENT_COUNT: 2, NOT_APPROVED: 2, RECIPIENT_NOT_APPROVED: 2,
            ALREADY_RECORDED: 3, ALREADY_SENT: 3, INTENT_ALREADY_SENT: 3, CLAIM_ACTIVE: 3 };
          return exitCodes[result.code] || 2;
        }
        // Record the claim
        if (a.by && a.trigger) {
          tickets.items[a.id] = claimSend(ticket, a.recipient, a.by, a.trigger, now);
          writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
        }
        console.log('送信可');
        return 0;
      }

      if (a.command === 'sent') {
        if (!a.recipient || !a['message-id']) throw Error('--recipient・--message-idが必要です');
        if (ticket.sent[a.recipient]) {
          const s = ticket.sent[a.recipient];
          console.log(`送信済み（${s.messageId}・${s.at}・${s.trigger}）`);
          return 3;
        }
        tickets.items[a.id] = sentTicket(ticket, a.recipient, a['message-id'], a.trigger || 'other', now);
        writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
        console.log(`sent: ${a.id} -> ${a.recipient}`);
        return 0;
      }

      if (a.command === 'verify') {
        if (!a.count || !a.count.length) throw Error('--count addr=n [...] が必要です');
        const counts = {};
        for (const entry of a.count) {
          const [addr, n] = entry.split('=');
          if (addr && n !== undefined) counts[addr.trim()] = parseInt(n);
        }
        const result = verifyTicket(ticket, counts, now);
        tickets.items[a.id] = result.ticket;
        writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
        if (result.verdict === 'duplicate') {
          const dups = ticket.recipients.filter(r => (counts[r] || 0) >= 2);
          console.log(`二重送信: ${dups.map(r => `${r} ${counts[r]}通`).join(', ')}`);
          return 4;
        }
        if (result.verdict === 'incomplete') {
          console.log('未確認の宛先あり');
          return 2;
        }
        console.log('verified: 各宛先1通');
        return 0;
      }

      if (a.command === 'withdraw') {
        if (!a.reason || !a.by) throw Error('--reasonと--byが必要です');
        tickets.items[a.id] = withdrawTicket(ticket, a.reason, a.by, now);
        writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
        console.log(`withdrawn: ${a.id}`);
        return 0;
      }

      if (a.command === 'route') {
        if (!a.name || !a.state || !a.by) throw Error('--name・--state・--byが必要です');
        if (a.state === 'ng' && !a.evidence) { console.log('ngには--evidenceが必要です'); return 2; }
        try {
          tickets.items[a.id] = updateRoute(ticket, a.name, a.state, a.evidence || null, a.by, now);
          if (a['eta-minutes']) tickets.items[a.id].routes[a.name].etaMinutes = parseInt(a['eta-minutes']);
          writeAtomic(path.join(home, 'tickets.json'), JSON.stringify(tickets));
          console.log(`route updated: ${a.id} ${a.name}=${a.state}`);
          return 0;
        } catch (e) {
          if (e.code === 'NG_NO_EVIDENCE') { console.log(e.message); return 2; }
          console.log(e.message);
          return 2;
        }
      }

      if (a.command === 'routes') {
        const verdict = routeVerdict(ticket);
        if (verdict.verdict === 'ready') {
          console.log(`最速経路: ${verdict.best}。今すぐ金さんへ提示し実行する`);
          return 0;
        }
        if (verdict.verdict === 'unchecked') {
          console.log(`未確認: ${verdict.unchecked.join(', ')}。確かめていない経路を『無い』と扱わない`);
          return 2;
        }
        console.log('全経路不可（証拠つき）');
        for (const [name, evidence] of Object.entries(verdict.ngEvidence || {})) {
          console.log(`  ${name}: ${evidence}`);
        }
        return 5;
      }

      if (a.command === 'report') {
        if (!ticket.verify) {
          console.log('送信済みフォルダの実物で数えてから報告する');
          return 2;
        }
        const lastSentAt = Math.max(...Object.values(ticket.sent).map(s => new Date(s.at).getTime()));
        if (new Date(ticket.verify.at).getTime() < lastSentAt) {
          console.log('送信済みフォルダの実物で数えてから報告する');
          return 2;
        }
        const counts = ticket.verify.counts;
        const dups = ticket.recipients.filter(r => (counts[r] || 0) >= 2);
        const lines = [];
        for (const r of ticket.recipients) {
          lines.push(`${r} ${counts[r] || 0}通（送信済みフォルダの実数・${ticket.verify.at}）`);
        }
        if (dups.length) {
          lines.push(`二重送信あり: ${dups.map(r => `${r} ${counts[r]}通`).join(', ')}`);
          console.log(lines.join('\n'));
          return 4;
        }
        lines.push('各宛先1通');
        console.log(lines.join('\n'));
        return 0;
      }

      throw Error(`不明なコマンド: ${a.command}`);
    });
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}

if (isEntry(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(e => { console.error(e.message); process.exitCode = 1; });
}
