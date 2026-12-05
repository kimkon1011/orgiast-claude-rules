const COMPLETED_PAST_END = /(?:した|しました|済み|済|完了|いたしました)[\s。．.!！?？]*$/u;
const FUTURE_OR_REQUEST_CUE = /(?:予定|します|する|お願い|ください|までに|明日|来週|今後)/u;

export const TASK_EXTRACTION_RULES = '商談報告・日報・作業報告にある「〜した」「〜しました」「〜済み」「〜依頼した」など実施済みの記述はitemsに入れず、「〜予定」「明日〜する」「〜します」など今後の予定は残す。具体的な作業内容・相手・成果物がない励ましや呼びかけ（「どんどん進めましょう」「頑張りましょう」等）はitemsに入れない。';

export function isCompletedPastEvidence(evidence) {
  const value = String(evidence || '').trim();
  return COMPLETED_PAST_END.test(value) && !FUTURE_OR_REQUEST_CUE.test(value);
}
