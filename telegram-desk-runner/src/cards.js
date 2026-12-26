import { record, alternateNote } from './history.js';
import { recordIncident } from './incidents.js';
import { randomUUID } from 'node:crypto';
import { ticket, changeStatus, nextUpdatedAt, FINAL, HUMAN } from './ledger.js';
import { digest, visible, sensitive } from './text.js';
import { queue, resolveWait } from './outbox.js';

const handback = ['貼って送って','コピーして送って','ご自身で送って','そちらで送って','手動で送って',
  '取り下げてよいですか','取り下げてよろしいですか'];

export function findHandbackPhrases(text) {
  return handback.filter(phrase => text.includes(phrase));
}

export function markHandback(row, text) {
  const phrases = findHandbackPhrases(text);
  if (!phrases.length) return;
  row.handbackWarning = true;
  row.handbackPhrases = [...new Set([...(row.handbackPhrases ?? []), ...phrases])];
}

export function requestHeading(source, now) {
  const ms = Date.parse(source.sentAt);
  const stamp = new Date(ms + 9 * 3600_000).toISOString().slice(5,16).replace('-', '/').replace('T', ' ');
  const minutes = (now - ms) / 60_000;
  const delay = minutes >= 120 ? '（約' + Math.round(minutes / 60) + '時間後のお返事です）'
    : minutes > 60 ? '（' + Math.floor(minutes) + '分後のお返事です）' : '';
  return 'ご依頼（' + stamp + '）' + delay + '：' + source.preview;
}

export function withHeading(text, heading, name) {
  if (!heading || text.split('\n', 2).includes(heading)) return text;
  const title = '【' + name + '】';
  if (text.startsWith(title)) return [title, heading, text.slice(title.length).replace(/^\n/, '')].filter(Boolean).join('\n');
  if (text.startsWith(name + '\n')) return name + '\n' + heading + text.slice(name.length);
  return heading + '\n' + text;
}

const choices = {
  completion: { yes: '済にする', edit: '直す' },
  approval: { yes: 'はい', edit: '直す', no: 'いいえ' },
  stopped: { yes: '再開する', no: '見送る' },
  human: { yes: '確認しました', edit: '直す' },
};
const waitStatuses = { completion: FINAL, approval: '承認待ち', stopped: '停止中', human: HUMAN };
const invalid = 'このボタンは無効です';
const actionNames = {
  send: '送信', pay: '支払い', delete: '削除', contract: '契約', permission: '権限変更',
};

function revision(row) {
  return digest(JSON.stringify([row.task, row.doneWhen, row.dueAt, row.caseName]));
}

export function waitForReply(tx, row, kind, text, action) {
  const { chatId, id: ticketId } = row;
  const completion = kind === 'completion';
  if (!completion && !tx.get('sharedTopics', chatId)) {
    tx.put('sharedTopics', chatId, { creating: true });
    queue(tx, { type: 'topic', chatId, name: '未決' });
  }
  const nonce = randomUUID();
  const bodyHash = digest(text);
  const wait = { kind, action, ticketId, chatId, nonce, bodyHash, text,
    revision: revision(row), messageIds: [], ready: false };
  tx.put('waits', ticketId, wait);
  const buttons = Object.entries(choices[kind]).map(([key, label]) =>
    ({ text: label, callback_data: nonce + ':' + key }));
  if (!completion) queue(tx, { type: 'message', chatId, ticketId, wait: nonce, notice: true,
    card: { silent: true, text: '未決に返事待ちがあります' } });
  queue(tx, { type: 'message', chatId, ticketId, wait: nonce, report: completion ? evidenceHash(row) : undefined,
    card: { text, reply_markup: { inline_keyboard: [buttons] } } });
  return { bodyHash };
}

export function askApproval(tx, row, { action, body } = {}) {
  if (typeof action !== 'string' || !Object.hasOwn(actionNames, action)) throw new Error('許可されていない操作です');
  if (typeof body !== 'string' || !body.trim() || sensitive(body)) {
    throw new Error('承認本文が空か認証情報を含みます');
  }
  tx.remove('decisions', row.id);
  markHandback(row, body);
  record(row, 'ai', 'approval-asked', body);
  tx.put('rows', row.id, row);
  changeStatus(tx, row.id, '承認待ち');
  return waitForReply(tx, row, 'approval', body, action);
}

export function currentCard(tx, job) {
  if (job.wait) {
    const wait = tx.get('waits', job.ticketId);
    if (wait?.nonce !== job.wait) return false;
    if (wait.kind === 'completion') {
      const row = ticket(tx, job.ticketId);
      if (row.status !== FINAL || job.report !== evidenceHash(row) || !matchesCompletion(row, wait.text)) return false;
    }
    // 分割の途中も必ず、承認依頼を作成した時の全文から送信する。
    if (!job.notice) {
      if (digest(wait.text) !== wait.bodyHash) throw new Error('確認本文の変更を検出しました');
      job.card.text = wait.text;
    }
    return true;
  }
  if (!job.report) return true;
  const row = ticket(tx, job.ticketId);
  if (job.report !== evidenceHash(row) || row.status !== FINAL) return false;
  job.card = completionCard(row);
  return true;
}

export function pendingApproval(tx, chatId, id) {
  const wait = tx.get('waits', id);
  if (wait?.kind !== 'approval' || wait.chatId !== chatId || !wait.ready || !wait.messageIds.length
      || !tx.get('sharedTopics', chatId)?.threadId || !tx.get('leases', id)) return;
  const row = tx.get('rows', id);
  if (row?.chatId === chatId && row.status === '承認待ち' && revision(row) === wait.revision
      && digest(wait.text) === wait.bodyHash) return wait;
}

export function pressApproval(tx, event) {
  const [nonce, choice, extra] = event.data.split(':');
  const wait = tx.list('waits').find(w => w.nonce === nonce);
  if (wait?.kind === 'ask' || !wait?.ready || extra !== undefined || !Object.hasOwn(choices[wait.kind], choice)
      || wait.chatId !== event.chatId
      || (wait.kind === 'completion' ? tx.get('threads', wait.ticketId)
        : tx.get('sharedTopics', wait.chatId)?.threadId) !== event.threadId
      || wait.messageIds.at(-1) !== event.messageId) return invalid;
  const { ticketId: id, kind, bodyHash, action } = wait;
  const row = ticket(tx, id);
  if (row.status !== waitStatuses[kind]) return invalid;
  if (kind === 'completion') {
    if (revision(row) !== wait.revision || digest(wait.text) !== bodyHash || event.displayHash !== wait.lastHash
        || row.lastJobResult !== evidenceHash(row) || row.evidenceKind !== '実物照合済み'
        || !matchesCompletion(row, wait.text)) return invalid;
    const done = choice === 'yes';
    record(row, 'owner', done ? 'done' : 'fix', choices[kind][choice], event.receivedAt);
    if (!done) recordIncident(tx,row,'手直し','直す',Date.parse(event.receivedAt) || Date.now());
    // 正本列への変換で照合記録や補足を落とさず、所有者の押下だけで確定する。
    tx.put('rows', id, { ...row, updatedAt: nextUpdatedAt(tx),
      status: done ? '済' : '修正待ち', statusReason: done ? '金さんが済にした' : '直す' });
    const result = done ? '済にしました' : '直したいところを、このトピックに書いてください';
    resolveWait(tx, id, result);
    if (!done) queue(tx, { type: 'message', chatId: row.chatId, ticketId: id, card: { text: result, silent: true } });
    return result;
  }
  const lease = tx.get('leases', id);
  if (kind === 'approval' && !lease) return invalid;
  if (revision(row) !== wait.revision || digest(wait.text) !== bodyHash || event.displayHash !== wait.lastHash) {
    resolveWait(tx, id, '内容が変わったため無効です');
    if (kind === 'approval') askApproval(tx, row, { action, body: wait.text });
    else waitForReply(tx, row, kind, kind === 'human' ? humanCard(row).text : stoppedCard(row).text);
    return '内容が変わりました。もう一度ご確認ください';
  }

  let result, status;
  if (kind === 'approval') {
    tx.put('decisions', id, { token: lease.token, action, bodyHash, choice, revision: wait.revision });
    if (choice === 'yes') {
      // 印が消えた場合やPC停止中も、担当が回答を取得するまでは回収しない。
      lease.awaitingPickup = true;
      tx.put('leases', id, lease);
      status = '作業中';
      result = '承認しました';
      if (action !== 'send') {
        const text = 'ここで止まっています：承認は受け付けましたが、この窓口は'
          + actionNames[action] + 'を実行できません。実行はされていません。担当のPCの Claude Code に指示が必要です。';
        queue(tx, { type: 'message', chatId: row.chatId, ticketId: id, card: { text } });
      }
    } else tx.remove('leases', id);
  } else if (choice === 'yes') {
    status = kind === 'human' ? '確認受領' : '依頼中';
    result = kind === 'human' ? '確認を受け取りました' : '再開を受け付けました';
  }
  status ??= choice === 'edit' ? '修正待ち' : '見送り';
  result ??= choice === 'edit' ? '依頼のトピックに修正内容をお送りください' : '見送りました';
  if (kind === 'approval') record(row, 'owner', 'approval-answered', choices[kind][choice], event.receivedAt);
  if (choice === 'edit' || kind !== 'approval') {
    record(row, 'owner', choice === 'edit' ? 'fix' : kind === 'human' ? 'done' : 'stopped', choices[kind][choice], event.receivedAt);
  }
  tx.put('rows', id, row);
  changeStatus(tx, id, status, choices[kind][choice]);
  resolveWait(tx, id, '【' + (row.topicName || row.caseName) + '】' + result);
  return result;
}

export function approvalResult(tx, lease, expectedHash, now) {
  const row = ticket(tx, lease?.id);
  const live = tx.get('leases', row.id);
  const wait = tx.get('waits', row.id);
  const decision = tx.get('decisions', row.id);
  const pending = wait?.kind === 'approval' && live?.token === lease.token;
  const record = pending ? wait : decision;
  if (!record || (!pending && decision.token !== lease.token)
      || record.revision !== revision(row) || (expectedHash != null && expectedHash !== record.bodyHash)) {
    throw new Error('対象の承認がありません');
  }
  const choice = pending ? 'pending' : decision.choice;
  if (choice === 'yes' && (live?.token !== lease.token || (!live.awaitingPickup && live.expires <= now()) || row.status !== '作業中')) {
    throw new Error('作業権がありません');
  }
  return { approved: choice === 'yes', bodyHash: record.bodyHash, action: record.action, choice };
}

export function evidenceHash(row) {
  const fields = [row.id, row.caseName, row.task, row.doneWhen, row.dueAt, row.evidenceKind, row.evidence];
  if (row.emergency) fields.push(row.emergencyOwner,row.runPc,row.emergency);
  if (row.alternate) fields.push(alternateNote);
  if (row.rulesUsed) fields.push(row.rulesUsed,row.rulesVersion,row.rulesWarning);
  if (row.verification || row.resultNote) fields.push(row.verification, row.resultNote);
  return digest(JSON.stringify(fields));
}

const completionHint = '\n返事や質問への答えは、このメッセージに「返信」して書いてください（番号は不要です）';

function matchesCompletion(row, text) {
  const body = completionBody(row);
  // 返信案内を付ける前に発行したカードも、当時の全文と一致すれば有効。
  return text === body + completionHint || text === body;
}

export function completionCard(row) {
  return { text: completionBody(row) + completionHint };
}

function completionBody(row) {
  if (row.status !== FINAL || row.evidenceKind !== '実物照合済み'
      || !row.evidence?.trim() || row.lastJobResult !== evidenceHash(row)) {
    throw new Error('検証済みの証拠が必要です');
  }
  if (sensitive(row.evidence, { allowPath: true })) throw new Error('認証情報は表示できません');
  return ['できました', row.evidence, row.resultNote, row.emergency && (row.emergencyOwner + "の代わりに" + row.runPc + "で作業しました"), row.alternate && alternateNote, row.rulesWarning && '決まりの写しが古いか、一部欠けたまま作業しました', '依頼：' + row.caseName].filter(Boolean).join('\n');
}

export function humanCard(row) {
  if (row.status !== HUMAN || !row.evidence?.trim()) throw new Error('確認対象が必要です');
  return { text: HUMAN + '\n' + row.task + '\n' + visible(row.evidence, '実物をご確認ください')
    + (row.attachments?.length && row.resultNote ? '\n' + row.resultNote : '') };
}

export function stoppedCard(row, topic = false) {
  const stopped = row.history?.findLast(h => h.who === 'system' && h.kind === 'stopped');
  const reason = stopped?.text ?? row.statusReason;
  const next = stopped?.sendInterrupted
    ? '二重送信を避けるため自動では再送しません。『再開する』を押すと送信済みかを確かめてから進めます'
    : (stopped?.noFix ? '原因を直せないまま同じ理由で2回止まったので、繰り返すのをやめました。'
      : stopped?.retryLimit ? '自動の再開を2回しても直らなかったので止めました。' : '')
      + (row.statusReason === '利用待機' ? 'ログインし直してから' : '')
      + (topic ? '「未決」の「再開する」を押すか、このトピックに指示を書いてください' : '「再開する」を押すと作業を続けます');
  return { text: (topic ? 'ここで止まりました：' : '止まった\n') + (row.topicName || row.caseName)
    + '\n理由：' + reason + '\n次の手：' + next };
}
