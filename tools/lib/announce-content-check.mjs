import { checkMeetingLinkConflict, extractMeetingLinks, extractEventDates } from './meeting-link-check.mjs';

const time = /\d{1,2}(?:[:：]\d{2}|時(?:\d{1,2}分)?)/;
const excluded = { decision: 'not-applicable', message: '対象外' };

export function checkAnnouncementContent(text, { chatType }) {
  if (chatType !== 'group' || /^(訂正|お詫び|ありがとうございました。?$)/.test(text.trim())) return excluded;
  const links = extractMeetingLinks(text);
  if (!links.length && !(/ご案内|開催|開きます|お知らせ|参加はこちら/.test(text)
      && extractEventDates(text).length && time.test(text))) return excluded;

  let body = text;
  for (const { url } of links) body = body.replaceAll(url, '');
  body = body.replace(/https?:\/\/[!-~]+/g, '')
    .replace(/ミーティング\s*ID\s*[:：]?\s*[\d -]+|パスコード\s*[:：]?\s*[\w.-]+/gi, '')
    .replace(/\d{1,2}(?:月\d{1,2}日|\/\d{1,2})|明日|今日|明後日|[（(][日月火水木金土][)）]/g, '')
    .replace(new RegExp(time.source, 'g'), '')
    .replace(/日時|形式|オンライン|Zoom|(?:Google )?Meet|Teams|参加無料|申込は?不要(?:です)?/gi, '')
    .replace(/途中参加|途中退出|よろしくお願い(?:いた)?します|(?:このメッセージは)?AIが代理で送信(?:しています)?/g, '')
    .replace(/[\s（）：:〜・／()]/g, '');
  if ([...body].length >= 40 && /テーマ|内容|について|シェアします|話します|お話し|講師|登壇|ディスカッション|アジェンダ|コミュニティ/.test(body)) {
    return { decision: 'ok', message: '内容あり' };
  }
  return {
    decision: 'missing',
    message: 'グループへの会の案内に、会の内容（誰が・何について話す会か）が書かれていません。主催者の案内文から内容を1〜2文で入れてから送ってください。',
  };
}

// CLI と中継で同じ順序・同じ確認条件を使う。送信承認はこの後に別途必要。
export async function checkBeforeAnnouncement({ env, chatID, meetingLinkConfirmed, announceContentConfirmed, log, ...opts }) {
  function check(mode, reason, confirmation, status, detail, extra = {}) {
    const value = confirmation?.trim() || '';
    const confirmed = [...value].length >= 10;
    const blocked = !confirmed && mode !== 'warn';
    log({ reason, status: blocked ? status : 200, mode: mode || 'block', blocked,
      ...(confirmed && { confirmation: value.replace(/https?:\/\/\S+/gi, '[URL]') }),
      ...(extra.existing && { keys: [...extra.existing, ...extra.outgoing].map(link => link.key) }) });
    if (blocked) return { status, body: { message: reason, detail, ...extra } };
  }
  if (env.MEETING_LINK_GATE !== 'off') {
    const result = await checkMeetingLinkConflict(opts);
    if (result.decision === 'unknown') log({ reason: 'meeting-link-unknown', detail: result.reason });
    if (result.decision === 'conflict') {
      const stop = check(env.MEETING_LINK_GATE, 'meeting-link-conflict', meetingLinkConfirmed,
        409, result.message, { existing: result.existing, outgoing: result.outgoing });
      if (stop) return stop;
    }
  }
  // 案内の候補だけ宛先を取得し、一般の返信に追加の通信を発生させない。
  if (env.ANNOUNCE_CONTENT_GATE === 'off' ||
      checkAnnouncementContent(opts.text, { chatType: 'group' }).decision !== 'missing') return;
  let chat;
  try { chat = await opts.readChat(chatID); } catch { /* 未確認として記録 */ }
  if (!chat?.type) { log({ reason: 'announce-content-unknown' }); return; }
  const result = checkAnnouncementContent(opts.text, { chatType: chat.type });
  if (result.decision === 'missing') {
    return check(env.ANNOUNCE_CONTENT_GATE, 'announce-content-missing', announceContentConfirmed, 422, result.message);
  }
}
