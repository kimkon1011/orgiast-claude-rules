import { activeHandoffApproval, KIM_OWN_AI_CHATS } from './kim-ai-handoff-approval.mjs';
import { redactSecrets } from './need-resolver.mjs';

export const KIND_LABELS = { UNSTORED_ACCOUNT: 'AI作成アカウントの保存漏れ', ASK_KIM: '金さんへの依頼', ASK_OTHER: '人への依頼', PROPOSE_ASK_OTHER: '人へ回す提案', GIVEUP: '経路を残したままの断念', DEFLECT_FACT: '調べられる事実の丸投げ', GUESS: '未確認の推測' };
export const REPLY_HEADER = '【自動差し戻し（機械判定）・金さんは対応不要です】';
export const REPLY_FOOTER = '上の経路を全部試し、経路ごとの結果を1行ずつこのチャットに書いてから続けてください。金さんに求めてよいのは、社外送信・支払い・削除・権限変更の はい/いいえ と、スマホに出る承認だけです。';

export function scopedApproval(approvals, chatID, scope = 'ai-ask-interceptor') {
  if (!KIM_OWN_AI_CHATS[chatID]) return null;
  return activeHandoffApproval((approvals || []).filter(a => (Array.isArray(a?.scope) ? a.scope : [a?.scope]).includes(scope)), chatID);
}

export function buildReturnText(entries) {
  return [REPLY_HEADER, ...entries.map(({ row, resolution }) => {
    const time = new Date(row.at).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
    if (row.kinds.includes('UNSTORED_ACCOUNT')) return redactSecrets(`${time} に作成を検知した ${row.service || row.domain || 'サービス未特定'}（${row.domain || 'ドメイン未特定'}／${row.username || 'ユーザー名未特定'}）の保存の証拠が台帳にありません。不足：${(row.missing || ['台帳カード']).join('、')}
今すぐ次の順で行ってください。1. パスワードを作業中ブラウザのメール（初期パスワード・再設定）から自分で取得 2. Secure Vault に保存 3. credentials の一覧で ${row.domain || '対象ドメイン'} が1件以上あることを確認 4. 作成時と別の新しいブラウザで、保存ログインだけでサインインできることを確認 5. Drive の gb-reports/ai-account-ledger/${row.filename || '対象カード.md'} に記入（パスワードの値は書かない）。金さんへの入力カード・入力依頼は出さない。`);
    const checked = resolution.routes.filter(x => x.status !== 'manual').map(x => `${x.label}: ${x.status} ${x.evidence}`);
    if (resolution.resolved && resolution.value != null) checked.push(`取得結果: ${row.need === 'otp' ? resolution.value : JSON.stringify(resolution.masked)}`);
    const manual = resolution.routes.filter(x => x.status === 'manual').map((x, i) => `${i + 1}. ${x.label}`);
    return `ふわの ${time} の発言を「${row.kinds.map(k => KIND_LABELS[k]).join('、')}」と判定しました：「${redactSecrets(row.quote).slice(0, 60)}」\nこちらで先に当たった結果：${checked.join('\n') || '自動取得の経路なし'}\nまだ当たっていない経路：${manual.join('\n') || 'なし'}`;
  }), REPLY_FOOTER].join('\n');
}
