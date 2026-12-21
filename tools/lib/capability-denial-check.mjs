// 事故#104（成功経路を調べず、AI自身の能力を広く否定した）の再発防止。
import { splitSentences } from '../unverified-claim-check.mjs';
import { findLimits, loadLimits } from './ai-capability-limits.mjs';
import { findRoutes, formatRoutes } from './ai-success-routes.mjs';

const DENIAL = /(できない|できません|不可能|対応できません|対応できない|行えません|行えない|入力できません|入力できない|操作できません|操作できない|私の側では|こちらでは|AI側では|ブラウザ側では)/;
const AI_SUBJECT = /(私(?:の側)?|こちら(?:側)?|AI(?:側)?|ブラウザ側|システム上こちらでは)/;
const EXCLUDED_HISTORY = /(事故|#1|再発防止|と述べた|と言った)/;
const EVIDENCE = /\[CAPABILITY-EVIDENCE:\s*([^\]\n]+?)\s*=>\s*([^\]\n]*\S)\s*\]/;

function normalize(value) {
  return String(value).replace(/[\s　の・（）()]/g, '');
}

function limitMatchesCannot(sentence, limit) {
  const text = normalize(sentence);
  const cannot = normalize(limit.cannot);
  const cannotCore = normalize(String(limit.cannot).split(/[（(]/, 1)[0]);
  if (cannot && (text.includes(cannot) || cannot.includes(text.replace(/(?:こちら|私|AI|ブラウザ側|システム上)/g, '')))) return true;
  if (cannotCore && text.includes(cannotCore)) return true;
  return /トークン/.test(sentence) && /6桁/.test(sentence) && /トークン/.test(limit.cannot) && /6桁/.test(limit.cannot);
}

function relatedLimits(scope) {
  const direct = findLimits(scope);
  const exact = loadLimits().filter(limit => limitMatchesCannot(scope, limit));
  return [...new Map([...direct, ...exact].map(limit => [limit.id, limit])).values()];
}

function includedCanDo(sentence, limit) {
  const text = normalize(sentence);
  return (limit.canDo ?? []).find(value => {
    const canDo = normalize(value);
    if (text.includes(canDo)) return true;
    if (value === '金額の入力') return /金額.*入力でき/.test(sentence);
    if (value === '振込先の入力') return /振込先.*入力でき/.test(sentence);
    return false;
  });
}

export function judge(text) {
  const sentences = splitSentences(text);
  const reasons = [], denials = [], routes = [];
  sentences.forEach((sentence, index) => {
    if (!DENIAL.test(sentence) || !AI_SUBJECT.test(sentence)) return;
    if (/[？?]$/.test(sentence) || EXCLUDED_HISTORY.test(sentence)) return;
    const context = [sentences[index - 1], sentence, sentences[index + 1]].filter(Boolean).join('\n');
    const denial = { sentence, context };
    denials.push(denial);
    if (EVIDENCE.test(context)) return;
    const foundRoutes = findRoutes(context);
    const foundLimits = relatedLimits(context);
    denial.routes = foundRoutes;
    denial.limits = foundLimits;
    routes.push(...foundRoutes);
    const broad = foundLimits.map(limit => ({ limit, canDo: includedCanDo(sentence, limit) })).find(value => value.canDo);
    if (broad) {
      reasons.push(`台帳では「${broad.canDo}」はできます。否定の範囲が広すぎます: ${sentence}`);
      return;
    }
    if (foundRoutes.length && !foundLimits.some(limit => limitMatchesCannot(sentence, limit))) {
      reasons.push(`成功経路があるのに「できない」と言っています: ${sentence}`);
      reasons.push(...formatRoutes(foundRoutes).split('\n').filter(Boolean));
      return;
    }
    if (!foundRoutes.length && !foundLimits.length) {
      reasons.push(`実測していない能力の否定です（成功経路台帳にも能力台帳にも記録がありません）: ${sentence}`);
    }
  });
  return {
    verdict: reasons.length ? 'rejected' : 'pass',
    reasons,
    denials,
    routes: [...new Map(routes.map(route => [route.id, route])).values()],
  };
}
