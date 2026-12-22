export const ACK_PICKUP_SLA_MS = 30 * 60 * 1000;

export function classifyAudience({ chatTitle, isInsider, isMessageRequest }) {
  if (!chatTitle && !isInsider) return 'unknown';
  if (chatTitle) {
    if (chatTitle.includes('クライアント')) return 'external';
    if (chatTitle.includes('西林') || chatTitle.includes('イルミ')) return 'external';
  }
  if (isMessageRequest === true) return 'unknown';
  if (isInsider !== true) return 'unknown';
  return 'internal';
}

export function isAckOnlyText(text) {
  if (!text) return false;
  const scopeFalsePatterns = [
    /[0-9]+(?:円|万円|¥)/,
    /税抜|税込/,
    /承認します|決定|進めてください|採用|不採用|合格|不合格/,
    /申し訳|お詫び|陳謝/,
    /転送|社外|先方に送/,
    /支払|振込|決済|立替/,
    /削除/
  ];
  for (const pat of scopeFalsePatterns) {
    if (pat.test(text)) return false;
  }
  const timePattern = /\d+時まで|\d+:\d+まで|\d+分以内/;
  if (!timePattern.test(text)) return false;
  return true;
}

export function buildAckText({ senderName, topic, nextAction, dueAtJst }) {
  const candidate = `${senderName}さん、受け取りました。${topic}は、${nextAction}。${dueAtJst}までに結果を返します。`;
  // Check for out-of-scope words in the candidate itself
  const scopeCheck = isAckOnlyText(candidate);
  if (!scopeCheck) {
    const err = new Error('ACK_OUT_OF_SCOPE');
    err.code = 'ACK_OUT_OF_SCOPE';
    throw err;
  }
  return candidate;
}

export function safeAckText(senderName, dueAtJst) {
  return `${senderName}さん、受け取りました。ご連絡の内容を確認します。${dueAtJst}までに結果を返します。`;
}

export function checkLedgerRow(row) {
  const problems = [];
  if (!row) return { ok: false, problems: ['row is null/undefined'] };
  const statusWaiting = ['待ち', '確認待ち', '催促待ち'];
  const hasWaitingStatus = statusWaiting.some(s => row.status && row.status.includes(s));
  if (hasWaitingStatus && !row.ackSentAt && !row.dueAt) {
    problems.push('一次返事も期限も無い放置');
  }
  if (row.kind === 'confirm-wait' && row.status && row.status.includes('確認待ち') && !row.resumeCondition) {
    problems.push('再開条件なし');
  }
  if (row.conditionMet === true && !row.contactedAt && !row.returnBy) {
    problems.push('条件が揃ったが次の連絡の返す時刻が残っていない');
  }
  return { ok: problems.length === 0, problems };
}

export function planInternalAck(input, options = { enabled: false }) {
  const { now, pickedAt, message, chat, proxy, ackAlreadySentAt, draftText, topic, nextAction } = input;
  const enabled = options.enabled === true;
  const mode = enabled ? 'enabled-dry-run' : 'dry-run';

  const nowDate = new Date(now);
  const pickedDate = pickedAt ? new Date(pickedAt) : new Date(message.ts);
  const msgDate = new Date(message.ts);

  // Determine audience
  const audience = classifyAudience({ chatTitle: chat?.title, isInsider: chat?.isInsider, isMessageRequest: chat?.isMessageRequest });

  const reasons = [];

  // Determine dueAt
  let dueAtDate;
  if (message.repeatCount >= 1) {
    dueAtDate = new Date(pickedDate.getTime());
  } else {
    dueAtDate = new Date(pickedDate.getTime() + ACK_PICKUP_SLA_MS);
  }
  const dueAt = dueAtDate.toISOString();

  // Determine returnBy: next 30-minute tick after dueAt
  const returnByDate = new Date(dueAtDate);
  const minutes = returnByDate.getMinutes();
  const remainder = minutes % 30;
  if (remainder !== 0) {
    returnByDate.setMinutes(minutes + (30 - remainder));
  }
  returnByDate.setSeconds(0, 0);
  const returnBy = returnByDate.toISOString();

  // Format dueAtJst for ack text
  const jstOffset = 9 * 60;
  const dueAtJst = new Date(dueAtDate.getTime() + jstOffset * 60 * 1000);
  const jstHours = dueAtJst.getUTCHours().toString().padStart(2, '0');
  const jstMinutes = dueAtJst.getUTCMinutes().toString().padStart(2, '0');
  const dueAtJstStr = `${jstHours}:${jstMinutes}`;

  // Build returnBy JST for ack text
  const returnByJst = new Date(returnByDate.getTime() + jstOffset * 60 * 1000);
  const returnByHours = returnByJst.getUTCHours().toString().padStart(2, '0');
  const returnByMinutes = returnByJst.getUTCMinutes().toString().padStart(2, '0');
  const returnByJstStr = `${returnByHours}:${returnByMinutes}`;

  // Determine if ack was already sent
  let action;
  if (ackAlreadySentAt) {
    action = 'ack_already_sent';
  } else if (nowDate > dueAtDate) {
    action = 'ack_overdue';
  } else {
    action = 'ack_due';
  }

  // External / unknown handling
  let ackText = null;
  let needsKimApproval = false;
  let requiresPatrolPickup = false;
  let inspectAttachment = false;

  if (audience === 'external' || audience === 'unknown') {
    action = 'blocked_external';
    needsKimApproval = true;
    ackText = null;
    if (chat?.title) {
      reasons.push(`外部または不明な相手: chat title が "${chat.title}"`);
    } else {
      reasons.push('外部または不明な相手');
    }
  } else {
    // Internal case
    // Check if draftText exists and is out of scope
    if (draftText && !isAckOnlyText(draftText)) {
      action = 'blocked_out_of_scope';
      needsKimApproval = true;
      // Build ack text anyway (only ack text, not full draft)
      try {
        ackText = buildAckText({
          senderName: message.senderName,
          topic,
          nextAction,
          dueAtJst: returnByJstStr
        });
      } catch {
        // 件名・次の動きに範囲外の語が入った場合は、安全な固定文にする（範囲外の語を含む文は絶対に出さない）
        ackText = safeAckText(message.senderName, returnByJstStr);
      }
      reasons.push('定型の受領だけは出せる。本文の返事案は金さんの承認待ち');
    } else {
      try {
        ackText = buildAckText({
          senderName: message.senderName,
          topic,
          nextAction,
          dueAtJst: returnByJstStr
        });
      } catch {
        ackText = safeAckText(message.senderName, returnByJstStr);
      }
    }
  }

  // Attachment handling
  if (message.hasAttachment) {
    requiresPatrolPickup = true;
    inspectAttachment = true;
  }

  // Proxy fallback
  let fallbackBy = 'proxy';
  let reportProxyDownToKim = false;
  const proxyRunning = proxy && proxy.running === true;
  const proxyHasOwner = proxy && proxy.owner !== null;
  const proxyRecent = proxy && proxy.lastOkTs && (nowDate.getTime() - new Date(proxy.lastOkTs).getTime()) <= 15 * 60 * 1000;
  if (!proxyRunning || !proxyHasOwner || !proxyRecent) {
    fallbackBy = 'patrol';
    reportProxyDownToKim = true;
  }

  return {
    audience,
    mode,
    sent: false,
    action,
    dueAt,
    returnBy,
    ackText,
    needsKimApproval,
    ackMayProceed: audience === 'internal' && ackText !== null,
    requiresPatrolPickup,
    inspectAttachment,
    fallbackBy,
    reportProxyDownToKim,
    reasons
  };
}
