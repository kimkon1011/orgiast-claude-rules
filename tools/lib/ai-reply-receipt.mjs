const required = {
  request: ['送信元', '宛先', '依頼ID', '返し先', '期限', '届かないときの次の経路'],
  result: ['送信元', '宛先', '依頼ID'],
  receipt: ['送信元', '宛先', '依頼ID', '受領'],
};
const receiptPattern = /^(受け取った|使えた|使えない)(?:（[^（）]+）|\([^()]+\))?$/u;
const nonempty = value => typeof value === 'string' && value.trim() !== '';

export function parseFields(text) {
  if (typeof text !== 'string') throw new TypeError('本文は文字列で指定してください');
  const entries = [];
  for (const [, key, value] of text.matchAll(/【([^【】\r\n]+)】([^【\r\n]*)/gu)) {
    entries.push([key, value.trim()]);
  }
  return Object.fromEntries(entries);
}

function validate(kind, fields) {
  if (!Object.hasOwn(required, kind)) throw new Error('様式の種類が不正です');
  const missing = required[kind].filter(key => !fields[key]);
  const ok = missing.length === 0 && (kind !== 'receipt' || receiptPattern.test(fields.受領));
  return { ok, missing };
}

export function checkFormat(kind, text) {
  return validate(kind, parseFields(text));
}

function timestamp(value) {
  // Date.parse が翌月に繰り上げる存在しない日付も除く。時差の省略時は協定世界時。
  const match = typeof value === 'string' &&
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.exec(value);
  const time = match && Date.parse(match[2] ? value : value + 'Z');
  if (!Number.isFinite(time) || new Date(match[1]).toISOString().slice(0, 10) !== match[1]) {
    throw new Error('日時が不正です');
  }
  return time;
}

function timeline(items, now) {
  return items.map(item => ({ ...item, time: timestamp(item?.at) }))
    .filter(item => item.time <= now).sort((a, b) => a.time - b.time);
}

const normalize = text => text.trim().replace(/\r\n?/g, '\n');

function failure(attempt, request, routes) {
  if (!routes.has(attempt.chat)) return 'WRONG_CHAT';
  if (attempt.sendStatus !== 'SUCCESS') return 'SEND_FAILED';
  const { sentText, readbackText } = attempt;
  if (!nonempty(readbackText) || !nonempty(sentText) ||
      normalize(readbackText) !== normalize(sentText)) return 'READBACK_MISSING';
  const fields = parseFields(sentText);
  if (!validate('result', fields).ok || fields.送信元 !== request.to ||
      fields.宛先 !== request.from || fields.依頼ID !== request.id) return 'FORMAT_NG';
  return null;
}

const guidance = {
  NOT_RETURNED: ['結果が未返送です', '返し先へ直接送る'],
  HUMAN_RELAY: ['人を経由しています', '人に運ばせず返し先へ直接送る'],
  FILE_ONLY: ['ファイルに置いただけです', '返し先へ直接送る'],
  WRONG_CHAT: ['送信先が指定経路と違います', '指定の返し先へ直接送る'],
  SEND_FAILED: ['送信が成功していません', '送信状況を確認して再試行する'],
  READBACK_MISSING: ['読み戻しで本文の一致を確認できません', '送信先で本文を読み戻して照合する'],
  FORMAT_NG: ['結果の様式か送信元・宛先・依頼IDが不正です', '結果を修正して直接送る'],
  RECEIVED_NOT_USABLE: ['依頼主が使えないと回答しました', '依頼主のAIが出した新しい依頼・URLで続ける。無ければ依頼主のAIへ直接、出し直しを頼む'],
  RECEIVED_WAIT_USE: ['受領後の利用が未確認です', '依頼主のAIに使えたか確認する'],
  SENT_UNCONFIRMED: ['送信後60秒未満で受領未確認です', '送信から60秒後に受領を確認する'],
  RECEIPT_OVERDUE: ['送信から60秒以上、受領未確認です', '次の未送信経路で送る'],
  UNDELIVERED: ['全経路で受領未確認です', '未達として追いかけ台帳に次の確認時刻を書く。人に運ばせない'],
  DONE: ['必要な受領を確認しました', 'なし'],
};

export function judgeDelivery({ request, needsUse, attempts, inbound, now }) {
  if (!request || !['id', 'from', 'to', 'replyChat'].every(key => nonempty(request[key])) ||
      !Array.isArray(request.backupRoutes) || !request.backupRoutes.every(nonempty)) {
    throw new Error('依頼の必須項目が不足しています');
  }
  if (typeof needsUse !== 'boolean' || !Array.isArray(attempts) || !Array.isArray(inbound) ||
      attempts.some(a => !['direct', 'human', 'file'].includes(a?.route))) {
    throw new Error('利用確認の要否、送信試行、受信記録を確認してください');
  }
  const end = timestamp(now);
  const history = timeline(attempts, end);
  const routes = new Set([request.replyChat, ...request.backupRoutes]);
  const firstSent = new Map();
  let lastSent;
  let lastFailure;
  for (const attempt of history) {
    if (attempt.route !== 'direct') continue;
    lastFailure = failure(attempt, request, routes);
    if (lastFailure) continue;
    if (!firstSent.has(attempt.chat)) firstSent.set(attempt.chat, attempt.time);
    lastSent = attempt.time;
  }

  const reasons = [];
  function verdict(state, next = guidance[state][1]) {
    return { state, complete: state === 'DONE', reasons: [...reasons, guidance[state][0]], next };
  }

  let latest;
  for (const message of timeline(inbound, end)) {
    const fields = parseFields(message.text);
    if (fields.送信元 !== request.from) {
      reasons.push(fields.送信元 ? '送信元が依頼主と異なるため除外しました' : '送信元が無いため除外しました');
      continue;
    }
    if (!validate('receipt', fields).ok || fields.宛先 !== request.to ||
        fields.依頼ID !== request.id || !firstSent.has(message.chat) ||
        message.time < firstSent.get(message.chat)) continue;
    latest = receiptPattern.exec(fields.受領)[1];
  }
  if (latest === '使えない') return verdict('RECEIVED_NOT_USABLE');
  if (latest === '受け取った' && needsUse) return verdict('RECEIVED_WAIT_USE');
  if (latest) return verdict('DONE');
  if (lastSent !== undefined) {
    if (end - lastSent < 60_000) return verdict('SENT_UNCONFIRMED');
    for (const chat of routes) {
      if (!firstSent.has(chat)) return verdict('RECEIPT_OVERDUE', '次の経路「' + chat + '」で送る');
    }
    return verdict('UNDELIVERED');
  }
  if (lastFailure) return verdict(lastFailure);
  if (!history.length) return verdict('NOT_RETURNED');
  return verdict(history.at(-1).route === 'human' ? 'HUMAN_RELAY' : 'FILE_ONLY');
}

const received = new Set(['RECEIVED_WAIT_USE', 'RECEIVED_NOT_USABLE']);
const pending = new Set(['SENT_UNCONFIRMED', 'RECEIPT_OVERDUE', 'UNDELIVERED']);

export function checkClaim(text, judgement) {
  if (typeof text !== 'string') throw new TypeError('報告文は文字列で指定してください');
  const reasons = [];
  if (!judgement.complete) {
    // 否定や確認中の表現だけを取り除き、同じ報告内の別の言い切りは検査する。
    const assertions = text.replace(/未完了/gu, '').replace(
      /完了|届いた|届きました|使えた|送った|送りました|送信済み?|返しました/gu,
      (word, index, report) => {
        const after = report.slice(index + word.length).trimStart();
        if (/^か(?:どうか)?[はがを]?\s*(?:未確認|不明|確認中|確認できてい(?:ない|ません)|[？?]|$)/u.test(after)) return '';
        if (/^(?:して(?:いない|いません|ません)|し(?:ない|ません)|では(?:ない|ありません)|とは言え(?:ない|ません)|でき(?:ない|ません)|[？?])/u.test(after)) return '';
        return word;
      },
    );
    if (/完了|使えた/u.test(assertions)) reasons.push('完了または利用成功は確認できていません');
    if (!received.has(judgement.state)) {
      if (/届いた|届きました/u.test(assertions)) reasons.push('到着は確認できていません');
      if (/送った|送りました|送信済み?|返しました/u.test(assertions)) {
        if (!pending.has(judgement.state)) reasons.push('有効な送信がありません');
        else if (!/受領未確認/u.test(text)) reasons.push('受領未確認と明記してください');
      }
    }
  }
  return { ok: reasons.length === 0, reasons };
}
