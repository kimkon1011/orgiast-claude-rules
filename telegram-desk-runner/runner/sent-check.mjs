const sources = ['chat', 'followup-ledger', 'request-form', 'other-sessions'];
const question = /送ってよい|送ってもよい|送信してよい|送りますか|まだ送[っれ]ていません|未送信|まだ送っていない/;
const filled = value => typeof value === 'string' && value.trim().length > 0;

export const missingCheck = 'sent-check.json に送信済みかどうかと4経路の確認場所・結果を記録してください';
export const alreadySent = '登録・送信済みです。再承認を求めず result.json で現状を報告してください';

export function needsSentCheck({ approval, result }) {
  return approval?.action === 'send' || question.test(result?.content ?? '');
}

export function sentCheckIssue({ approval }, check) {
  if (typeof check?.alreadySent !== 'boolean' || !Array.isArray(check.searched)
    || !check.searched.every(entry => filled(entry?.where) && filled(entry?.found))
    || !sources.every(source => check.searched.some(entry => entry.source === source))) return missingCheck;
  if (check.alreadySent && approval?.action === 'send') return alreadySent;
}
