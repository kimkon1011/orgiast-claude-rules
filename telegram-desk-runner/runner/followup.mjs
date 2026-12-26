import { join } from 'node:path';
import { homedir } from 'node:os';
import { withoutDeskKeys } from './engine.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { nextBusinessDay } from '../src/vendor/jp-business-days.mjs';
import { toFollowupRow } from '../src/sync-followup.mjs';
import { completionCard } from '../src/cards.js';
import { verifiedReceipt } from '../src/evidence.js';
import { FINAL, HUMAN } from '../src/ledger.js';
import { sensitive } from '../src/text.js';

const execute = promisify(execFile);
const cliPath = join(process.env.ORGIAST_HOME || homedir(),'.claude/nightly-repo/tools/followup-ledger.mjs');

// followup-ledger.mjs の STATUSES のみ。詳細な状態は reason に残す。
export const ledgerStatuses = Object.freeze({
  依頼中: '依頼中', 作業中: '依頼中', 承認待ち: '承認待ち', 修正待ち: '承認待ち',
  見送り: '止まった', 停止中: '止まった', [HUMAN]: '承認待ち', 確認受領: '完了', [FINAL]: '完了',
});

const tema = `[TEMA-CHECK]
候補: AIが代行して自動転記／人が手動で転記
選択: 自動転記
手順数: 利用者の操作0回
読む量: 追加の本文0通
追加連絡: 送らずに済ませる
前提: 依頼票の所在と期限を確認
AI代行: ランナーが転記し、人には頼まない
[/TEMA-CHECK]`;

const hidden = value => sensitive(value) || value.split(/\r?\n/).some(line => sensitive(line));

function proof(ticket) {
  if (!ticket.evidence?.trim() || hidden(ticket.evidence)) return;
  if (ticket.status === '確認受領') {
    if (ticket.evidenceKind !== '目視' || ticket.statusReason !== '確認しました') return;
    return { 'evidence-kind': 'reply-text', evidence: '本人が目視確認しました。' + ticket.evidence };
  }
  try {
    completionCard(ticket); // 原文・条件・証拠・照合記録を含むハッシュも検査
    const kind = ticket.verification?.method === 'text' ? 'text' : 'url';
    verifiedReceipt({ kind, verification: ticket.verification });
    if (kind === 'url') return { 'evidence-kind': 'public-url', evidence: ticket.evidence };
    // CLI の reply-text は10文字以上。短い回答にも照合の事実を添える。
    const evidence = [...ticket.evidence.trim()].length < 10 ? '照合した回答の全文です。' + ticket.evidence : ticket.evidence;
    return { 'evidence-kind': 'reply-text', evidence };
  } catch {
    return;
  }
}

// SQLite に原票や認証情報を置かず、転記に必要な値だけを確定する。
export function ledgerFields(ticket, now) {
  const done = ticket.status === '済' && ticket.statusReason === '金さんが済にした';
  const source = done ? { ...ticket, status: FINAL } : ticket;
  const row = toFollowupRow(source);
  if (!Object.hasOwn(ledgerStatuses, row.status)) throw new Error('未対応の状態です');
  const redact = hidden(row.task);
  const safe = text => redact || hidden(text) ? '非表示' : text;
  const today = new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
  const due = row.dueAt || nextBusinessDay(today) + 'T18:00:00+09:00';
  const check = now + Math.max(0, Date.parse(due) - now) * 0.8;
  let status = ledgerStatuses[row.status];
  const evidence = status === '完了' && !redact && proof(source);
  const unverified = status === '完了' && !evidence;
  if (unverified) status = '止まった';
  return {
    // 新規の「止まった」で別の受信箱へも依頼が送られないよう、通知先も手動にする。
    id: 'tg-' + row.id, to: 'Claude Code', channel: 'manual', escalate: 'manual', kind: 'ai',
    'owner-ai': 'Claude Code', 'requested-by': '金功勇', 'requested-at': row.requestedAt,
    task: redact ? '非表示' : row.task, 'done-when': safe(row.doneWhen), case: safe(row.caseName),
    status, reason: done && evidence ? row.statusReason : [row.status, safe(row.statusReason), unverified && '証拠の確認が必要'].filter(Boolean).join('／'),
    due, 'next-check-at': new Date(check).toISOString(),
    note: ['Telegram', safe(row.note), ticket.rulesUsed && safe('参照証拠 ' + JSON.stringify([ticket.rulesVersion,ticket.rulesUsed])), !row.dueAt && '仮の期限'].filter(Boolean).join('／'),
    'tema-check': tema, ...evidence,
  };
}

export function createLedgerWriter({ cli = cliPath, ownerPc = process.env.FOLLOWUP_PC || process.env.COMPUTERNAME } = {}) {
  const env = Object.fromEntries(Object.entries(withoutDeskKeys()).filter(([key]) =>
    !/^(TICK_SECRET|TELEGRAM_BOT_TOKEN|TELEGRAM_WEBHOOK_SECRET|DATABASE_URL|ANTHROPIC_.*|.*API_KEY)$/i.test(key)));
  return async (fields, signal) => {
    // 共有シートの鍵を握ったまま固まる障害のあいだ、写しだけを止める（待ち行は残る）。
    if (process.env.RUNNER_LEDGER === 'off') throw Object.assign(new Error('台帳への写しを止めています'), { code: 'PAUSED' });
    if (!ownerPc?.trim()) throw Object.assign(new Error('担当PCが未設定です'), { code: 'NO_PC' });
    // CLI の parseArgs は --名前=値 に対応。本文が -- で始まっても別のフラグにしない。
    const args = [cli, 'add', '--upsert'];
    for (const [key, value] of Object.entries({ ...fields, 'owner-pc': ownerPc.trim() })) {
      args.push('--' + key + '=' + value);
    }
    const { stdout } = await execute(process.execPath, args, {
      shell: false, windowsHide: true, timeout: 600_000, killSignal: 'SIGKILL', signal, env,
    });
    return stdout;
  };
}
