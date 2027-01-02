import { activeHandoffApproval, KIM_OWN_AI_CHATS } from './kim-ai-handoff-approval.mjs';
import { redactSecrets } from './need-resolver.mjs';
import { promiseFixHint } from './empty-promise.mjs';
import { buildClaimNotice } from './claim-gate.mjs';

export const KIND_LABELS = { PARK: '道具の停止を人待ちにする', TOOL_STALL: '道具の停止', UNSTORED_ACCOUNT: 'AI作成アカウントの保存漏れ', UNBACKED_CLAIM: '証跡のない進行・完了報告', PLAN_UNEXECUTED: '未実行の対応案', ASK_KIM: '金さんへの依頼', ASK_OTHER: '人への依頼', PROPOSE_ASK_OTHER: '人へ回す提案', GIVEUP: '経路を残したままの断念', DEFLECT_FACT: '調べられる事実の丸投げ', GUESS: '未確認の推測', EMPTY_PROMISE: '空約束（未着手の「確認して返します」）' };
export const REPLY_HEADER = '【自動差し戻し（機械判定）・金さんは対応不要です】';
export const REPLY_FOOTER = '上の経路を全部試し、経路ごとの結果を1行ずつこのチャットに書いてから続けてください。金さんに求めてよいのは、社外送信・支払い・削除・権限変更の はい/いいえ と、スマホに出る承認だけです。';

export function scopedApproval(approvals, chatID, scope = 'ai-ask-interceptor') {
  if (!KIM_OWN_AI_CHATS[chatID]) return null;
  return activeHandoffApproval((approvals || []).filter(a => (Array.isArray(a?.scope) ? a.scope : [a?.scope]).includes(scope)), chatID);
}

export function buildReturnText(entries) {
  return [REPLY_HEADER, ...entries.map(({ row, resolution }) => {
    if (row.kinds.includes('STOP_AS_STATUS') && row.kinds.every(kind => kind === 'STOP_AS_STATUS')) return '止める理由（7つ）の無い途中停止です。状態として報告せず、担当PCへ続行指示を出します。';
    if (row.kinds.includes('APPROVED_SEND_DEFERRED')) return '承認済みの送信が先の日時の予約に入っています。担当PCが今すぐ送ります。時刻を金さん・先方が指定した場合だけ、その原文を付けて残します。';
    if (row.kinds.includes('HUMAN_INPUT_UNINVENTORIED')) return '本人入力に分類する前に、担当PCが AI 側経路を棚卸しします。棚卸しの記録がある項目だけを金さんへ出します。';
    if (row.kinds.includes('CLAIM_GATE')) return redactSecrets(buildClaimNotice({ ...row, decision: 'BLOCK' }));
    const planRoute = resolution?.routes?.find(route => route.id === 'credential-plan');
    const planFirst = planRoute && planRoute.status !== 'found' ? '1. 先に段取り表を作る（credential-plan）。続いて既存の順序：' : '';
    const time = new Date(row.at).toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
    if (row.kinds.some(kind => ['PARK', 'TOOL_STALL'].includes(kind))) {
      const tool = row.tool || row.service || '道具';
      return redactSecrets(`${tool} の停止を、人の作業待ちにしないでください。①エラーがどのアカウント・ワークスペース・ホストのものかを確かめる ②別アカウント（seisaku-team@ 等）・既存のブラウザセッション・別PCで生きている認証の複製・API で試す ③試した経路と結果をこのチャットに書く ④解消したら『${tool} 復旧を確認（確かめ方）』と書く。本人にしかできない一点は、①〜③を終えてから1回だけ。`);
    }
    if (row.kinds.includes('UNSTORED_ACCOUNT')) return redactSecrets(`${time} に作成を検知した ${row.service || row.domain || 'サービス未特定'}（${row.domain || 'ドメイン未特定'}／${row.username || 'ユーザー名未特定'}）の保存の証拠が台帳にありません。不足：${(row.missing || ['台帳カード']).join('、')}
今すぐ次の順で行ってください。${planFirst}1. パスワードを作業中ブラウザのメール（初期パスワード・再設定）から自分で取得 2. Secure Vault に保存 3. credentials の一覧で ${row.domain || '対象ドメイン'} が1件以上あることを確認 4. 作成時と別の新しいブラウザで、保存ログインだけでサインインできることを確認 5. Drive の gb-reports/ai-account-ledger/${row.filename || '対象カード.md'} に記入（パスワードの値は書かない）。金さんへの入力カード・入力依頼は出さない。`);
    if (row.kinds.includes('UNBACKED_CLAIM')) return `まだ実物で確かめられない作業を『進めています／済みです』と書いています：『${redactSecrets(row.claimSentence || row.quote)}』。判断の要らない社内の作業なら、先に実行し、order の読み戻しや送信の着信を確かめてから、[証跡: order-<PC>#<指示ID>] や [証跡: beeper#<id>] を付けて書き直してください。実行していないなら『まだ実行していません』と書き、返信案には実行済みの事実だけを書いてください。`;
    if (row.kinds.includes('PLAN_UNEXECUTED')) return `『判断が要る点：なし』の対応案を、実行しないまま報告しています。判断が要らないなら、今実行して、実行済みとして（証跡つきで）報告し直してください。`;
    const checked = resolution.routes.filter(x => x.status !== 'manual').map(x => `${x.label}: ${x.status} ${x.evidence}`);
    if (planFirst) checked.unshift('今すぐ次の順で行ってください。1. 先に段取り表を作る（credential-plan）。続いて下の既存の経路を順に試す。');
    if (resolution.resolved && resolution.value != null) checked.push(`取得結果: ${row.need === 'otp' ? resolution.value : JSON.stringify(resolution.masked)}`);
    const manual = resolution.routes.filter(x => x.status === 'manual').map((x, i) => `${i + 1}. ${x.label}`);
    const promise = row.kinds.includes('EMPTY_PROMISE') ? promiseFixHint({ inDraft: true }) : '';
    const routes = row.kinds.some(kind => kind !== 'EMPTY_PROMISE')
      ? `\nこちらで先に当たった結果：${checked.join('\n') || '自動取得の経路なし'}\nまだ当たっていない経路：${manual.join('\n') || 'なし'}` : '';
    return `ふわの ${time} の発言を「${row.kinds.map(k => KIND_LABELS[k]).join('、')}」と判定しました：「${redactSecrets(row.quote).slice(0, 60)}」${promise ? `\n${promise}` : ''}${routes}`;
  }), REPLY_FOOTER].join('\n');
}
