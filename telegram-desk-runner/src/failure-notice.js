export const shareCauses = {
  timeout:'Driveへの要求が時間切れになりました',
  auth:'Driveの認証に失敗しました',
  permission:'共有先の権限を確認できないか、アクセスが拒否されました',
  quota:'Driveの利用上限に達しました',
  network:'Driveとの通信に失敗しました',
  file:'ファイルの読み書きに失敗しました',
  other:'記録なし',
};

const retry = '作業役が次の保存で未送信分を小分けで送り直します。続く場合は受信箱の修理依頼を回収したAIが直します。';
export const shareActions = {
  timeout:retry, network:retry, quota:retry, file:retry,
  auth:'受信箱の修理依頼を回収したAIが、そのPCのDrive認証（~/.claude/nightly-repo/tools/lib/drive-auth.mjs）でトークンが取れるか確かめて直します。',
  permission:'受信箱の修理依頼を回収したAIが共有先フォルダの権限を読み取って原因の項目を特定し、権限変更が必要なら承認を求めます。',
  other:'受信箱の修理依頼を回収したAIが同じ条件で再現し、原因を特定して直します。',
};

export function failureNotice(event, cause, action) {
  const lines = [event,cause,action].map(value => value?.replace(/[\r\n\u2028\u2029]+/g,' ').trim());
  if (lines.some(line => !line)) throw Error('発生内容・原因・対処が必要です');
  return lines[0]+'\n原因：'+lines[1]+'\n対処：'+lines[2];
}
