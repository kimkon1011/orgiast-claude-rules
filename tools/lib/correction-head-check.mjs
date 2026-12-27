import { extractFacts, originalPlainText } from './original-text-check.mjs';

const ADMISSION_RE = /間違っていました|誤っていました|誤りでした|間違いでした|誤りがありました|間違えていました|誤[:：]|正[:：]|正しくは/;
const ADMISSION_HEAD_RE = /間違っていました|誤っていました|誤りでした|間違いでした|誤りがありました|間違えていました/;
const SELF_RE = /私|ふわ|わたし|自分/;
const HEAD_WHEN_RE = /\d{1,2}:\d{2}|\d{1,2}\/\d{1,2}|\d{1,2}日|前の|先ほどの|さきほどの|先の/;
const EUPHEMISM_RE = /^(補足|更新|追記|実際は|確認しました|改めて)/;
const DIFF_BOTH_RE = /誤[:：][\s\S]*正[:：]|正[:：][\s\S]*誤[:：]/;
const DIFF_PHRASE_RE = /と(書き|お伝えし|報告し)ましたが[\s\S]*正しくは/;
const CHALLENGE_RE = /違う(?:よね|の|でしょ|んじゃ|[？?])|違いますよね|間違(?:え|い|って)|まちが|ごまかし|誤魔化|本当に[？?]?|ほんと(?:に)?[？?]|嘘|じゃない[？?]|では[？?]/;

const FINDING_MESSAGES = {
  CORR_NO_ADMISSION: '冒頭文に「間違っていました」等の訂正の認めがありません。',
  CORR_NO_SELF: '冒頭文に主語（私・ふわ・わたし・自分）がありません。自分の誤りとして主語を書いてください。',
  CORR_NO_WHICH: '冒頭文にどの報告の訂正か（日時または「前の報告」等）がありません。',
  CORR_NO_DIFF: '本文に「誤：…／正：…」（または「…と書きましたが、正しくは…」）の対比がありません。',
  CORR_EUPHEMISM_HEAD: '冒頭が「補足」「更新」「追記」「実際は」「確認しました」「改めて」等のぼかし表現で始まっています。訂正は「間違っていました」で始めてください。'
};

export function firstSentence(text) {
  const plain = originalPlainText(text || '');
  const lines = plain.split('\n');
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const joined = lines.slice(i).join('\n');
  let s = joined.replace(/^\s*【[^】]*】\s*/, '');
  let m;
  while ((m = s.match(/^[^、。\n]{1,8}さん[、,]\s*/))) s = s.slice(m[0].length);
  const end = s.indexOf('。');
  return end >= 0 ? s.slice(0, end + 1) : (s.split('\n')[0] || '');
}

function commonNoun(a, b) {
  const words = text => (text || '').match(/[ァ-ヶー\u4e00-\u9fff]{2,}/g) || [];
  const bw = new Set(words(b));
  return words(a).some(w => bw.has(w));
}

function dayFacts(text) {
  const plain = originalPlainText(text || '');
  const sentences = plain.split(/[。！？\n]/).filter(s => s.trim());
  const out = [];
  for (const sentence of sentences) {
    const re = /(?<![\d/月])(\d{1,2})\s*日/gu;
    let m;
    while ((m = re.exec(sentence)) !== null) {
      out.push({ type: 'day', key: String(Number(m[1])), sentence });
    }
  }
  return out;
}

export function detectCorrection(text, { kimText = '', prevText = '' } = {}) {
  const reasons = [];
  const head = firstSentence(text);
  // ① 訂正語
  if (ADMISSION_RE.test(text || '')) reasons.push('keyword');
  // ② 金さんが事実を疑う直前の発言
  if (kimText && CHALLENGE_RE.test(kimText)) {
    reasons.push('kim-challenge');
  }
  // kim-challenge だけの場合、冒頭が前回報告の肯定なら訂正ではない
  if (reasons.length === 1 && reasons[0] === 'kim-challenge'
    && /合っています|合ってます|間違いありません|その通り|そのとおり|変わりません|正しいです|はい、?(?:そう|その)/u.test(head)) {
    reasons.pop();
  }
  // ③ 前回報告との事実の食い違い
  if (prevText) {
    const prev = extractFacts(prevText).filter(f => ['date', 'time', 'amount'].includes(f.type)).concat(dayFacts(prevText));
    const cur = extractFacts(text).filter(f => ['date', 'time', 'amount'].includes(f.type)).concat(dayFacts(text));
    const diff = prev.some(p => cur.some(c => c.type === p.type && c.key !== p.key && commonNoun(p.sentence, c.sentence)));
    if (diff) reasons.push('fact-diff');
  }
  return { isCorrection: reasons.length > 0, reasons };
}

function templateWhen(text, prevText) {
  const src = `${prevText || ''}\n${text || ''}`;
  const md = src.match(/\d{1,2}\/\d{1,2}/);
  const mt = src.match(/\d{1,2}:\d{2}/);
  const when = [md?.[0], mt?.[0]].filter(Boolean).join(' ');
  return when || '○月○日 ○:○○';
}

export function checkCorrectionHead(text, { kimText = '', prevText = '' } = {}) {
  const { isCorrection, reasons } = detectCorrection(text, { kimText, prevText });
  const template = `私（ふわ）の${templateWhen(text, prevText)}の報告は間違っていました。誤：<…>／正：<…>。根拠：<一次記録>。`;
  if (!isCorrection) return { ok: true, isCorrection: false, reasons, findings: [], template };
  const head = firstSentence(text);
  const findings = [];
  if (EUPHEMISM_RE.test(head)) findings.push({ code: 'CORR_EUPHEMISM_HEAD', severity: 'reject', message: FINDING_MESSAGES.CORR_EUPHEMISM_HEAD });
  if (!ADMISSION_HEAD_RE.test(head)) findings.push({ code: 'CORR_NO_ADMISSION', severity: 'reject', message: FINDING_MESSAGES.CORR_NO_ADMISSION });
  if (!SELF_RE.test(head)) findings.push({ code: 'CORR_NO_SELF', severity: 'reject', message: FINDING_MESSAGES.CORR_NO_SELF });
  if (!HEAD_WHEN_RE.test(head)) findings.push({ code: 'CORR_NO_WHICH', severity: 'warn', message: FINDING_MESSAGES.CORR_NO_WHICH });
  if (!(DIFF_BOTH_RE.test(text || '') || DIFF_PHRASE_RE.test(text || ''))) findings.push({ code: 'CORR_NO_DIFF', severity: 'reject', message: FINDING_MESSAGES.CORR_NO_DIFF });
  const ok = !findings.some(f => f.severity === 'reject');
  return { ok, isCorrection, reasons, findings, template };
}
