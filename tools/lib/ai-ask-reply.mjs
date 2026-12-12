import { activeHandoffApproval, KIM_OWN_AI_CHATS } from './kim-ai-handoff-approval.mjs';
import { redactSecrets } from './need-resolver.mjs';
import { promiseFixHint } from './empty-promise.mjs';

export const KIND_LABELS = { ASK_KIM: '金さんへの依頼', ASK_OTHER: '人への依頼', PROPOSE_ASK_OTHER: '人へ回す提案', GIVEUP: '経路を残したままの断念', DEFLECT_FACT: '調べられる事実の丸投げ', GUESS: '未確認の推測', EMPTY_PROMISE: '空約束（未着手の「確認して返します」）' };
export const REPLY_HEADER = '【自動差し戻し（機械判定）・金さんは対応不要です】';
export const REPLY_FOOTER = '上の経路を全部試し、経路ごとの結果を1行ずつこのチャットに書いてから続けてください。金さんに求めてよいのは、社外送信・支払い・削除・権限変更の はい/いいえ と、スマホに出る承認だけです。';

export function scopedApproval(approvals, chatID, scope = 'ai-ask-interceptor') {
  if (!KIM_OWN_AI_CHATS[chatID]) return null;
  return activeHandoffApproval((approvals || []).filter(a => (Array.isArray(a?.scope) ? a.scope : [a?.scope]).includes(scope)), chatID);
}

export function buildReturnText(entries) {
  return [REPLY_HEADER, ...entries.map(({ row, resolution }) => {
    const time = new Date(row.at).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
    const checked = resolution.routes.filter(x => x.status !== 'manual').map(x => `${x.label}: ${x.status} ${x.evidence}`);
    if (resolution.resolved && resolution.value != null) checked.push(`取得結果: ${row.need === 'otp' ? resolution.value : JSON.stringify(resolution.masked)}`);
    const manual = resolution.routes.filter(x => x.status === 'manual').map((x, i) => `${i + 1}. ${x.label}`);
    const promise = row.kinds.includes('EMPTY_PROMISE') ? promiseFixHint({ inDraft: true }) : '';
    const routes = row.kinds.some(kind => kind !== 'EMPTY_PROMISE')
      ? `\nこちらで先に当たった結果：${checked.join('\n') || '自動取得の経路なし'}\nまだ当たっていない経路：${manual.join('\n') || 'なし'}` : '';
    return `ふわの ${time} の発言を「${row.kinds.map(k => KIND_LABELS[k]).join('、')}」と判定しました：「${redactSecrets(row.quote).slice(0, 60)}」${promise ? `\n${promise}` : ''}${routes}`;
  }), REPLY_FOOTER].join('\n');
}
