import fs from 'node:fs';
import { checkPremise } from './premise-check.mjs';

export const OUTBOUND_PREMISE_PROMPT = fs.readFileSync(new URL('./outbound-premise-prompt.txt', import.meta.url), 'utf8').trim();

const patterns = [
  ['schedule', /ずらせ|ずらす(?:こと)?[もが]?可能|前後(?:でも|しても)?(?:可|構いません|大丈夫)|近い日程|別の日程|別日|日程.*?(?:調整|変更)[がもは]?(?:可|できます)/u],
  ['alternative', /代替[案日]/u],
  ['budget', /予算.*?(?:調整|相談)[がもは]?(?:可|できます)/u],
  ['quantity', /数量.*?(?:増減|変更)[がもは]?(?:可|できます)/u],
  ['spec', /(?:サイズ|仕様).*?(?:変更|調整)[がもは]?(?:可|できます)/u],
  ['general', /柔軟に対応/u],
];

export function findFlexibilityPremises(body) {
  const findings = [];
  for (const sentence of String(body ?? '').match(/[^。！？!?\r\n]+[。！？!?]?/gu) || []) {
    // 否定の効く節だけを除き、同じ文の別の提案は検査する。
    const clauses = sentence.split(/[、,]|(?<=ませんが|ないが|不可ですが)/u)
      .filter(part => !/ずらせ(?:ません|ない|ず|るわけでは)|ずらすことはできません|(?:でき|出来)(?:ません|ない|ず)|不可|不可能|(?:可|可能)(?:では|じゃ)(?:ない|ありません)|対応しかね|対応いたしかね|対応しません|認められません|お断り|不要/u.test(part));
    const found = patterns.find(([, pattern]) => pattern.test(clauses.join('')));
    if (found) findings.push({ sentence: sentence.trim(), kind: found[0] });
  }
  return findings;
}

export async function checkOutboundPremise({ body, sources = [], judge, ack }) {
  const findings = findFlexibilityPremises(body);
  if (!findings.length) return { decision: 'pass', reason: '', findings };
  const quotes = findings.map(f => '『' + f.sentence + '』').join('、');
  let result;
  if (sources.some(s => String(s?.text ?? s ?? '').trim())) {
    result = await checkPremise({
      action: '社外宛メール本文。次の前提が出典で裏付けられるか: ' + quotes,
      threadText: '', extraSources: sources, judge, prompt: OUTBOUND_PREMISE_PROMPT,
    });
    if (result.results.some(r => r.verdict === 'PASS') && !result.results.some(r => r.verdict === 'STOP')) return { decision: 'pass', reason: '', findings, result };
  }
  const reason = '本文に相手が言っていない可能性のある前提があります: ' + quotes +
    '。お客様の発言の出典を --premise-source <ファイル> で渡すか、文を消してください。' +
    (result?.unmeasured ? '判定を取得できませんでした。' : '');
  const blocked = { decision: 'block', reason, findings, result };
  return typeof ack === 'string' && [...ack.trim()].length >= 10
    ? { ...blocked, decision: 'pass', acknowledged: ack.trim() } : blocked;
}
