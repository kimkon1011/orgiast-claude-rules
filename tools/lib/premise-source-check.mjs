import { originalPlainText, parseOriginalRefs } from './original-text-check.mjs';

export const PREMISE_EXAMPLE = '【前提】<前提の文>\n【根拠】tldv:<会議ID> 「記録からの引用」';

export const norm = s => originalPlainText(String(s ?? '')).normalize('NFKC').replace(/[\s「」『』]/gu, '');

const RELAY_MARKERS = [
  /[一-龥ぁ-んァ-ヶA-Za-z0-9]+さんの(案|提案)/u,
  /担当(者)?の案/u,
  /見回り/u,
  /グロボ/u,
  /0\d\d ?の(案|提案)/u,
  /案\d/u,
];

export function detectTarget(text) {
  const plain = originalPlainText(text);
  const marker = RELAY_MARKERS.some(pattern => pattern.test(plain));
  const recommended = plain.includes('推奨');
  return { target: marker && recommended, recommended, marker };
}

export function isRelayedProposal(text) {
  return detectTarget(text).target;
}

const DATE_KEY = /\d{1,2}月\d{1,2}日|\d{1,2}\/\d{1,2}|\d{1,2}日/gu;
const WEEKDAY = /(?:月|火|水|木|金|土|日)曜日?/u;
const PLAN_WORDS = ['打合せ', '打ち合わせ', '会議', 'ミーティング', 'MTG', '相談', '確認', '提出', '決定', '判断'];
const STATE_PATTERNS = [
  /ことになって(?:いる|います)/u,
  /決まって(?:いる|います)/u,
  /予定(?:です)?/u,
  /済み/u,
];

function splitSentences(text) {
  return text.split('\n').flatMap(line => line.split(/(?<=。)/u)).map(s => s.trim()).filter(Boolean);
}

function stripQuoted(text) {
  return text.replace(/「[^」]*」/gu, '「」');
}

function candidateBodyLines(text) {
  return originalPlainText(text)
    .split('\n')
    .filter(line => !line.includes('【前提】') && !line.includes('【根拠】'))
    .map(stripQuoted)
    .join('\n');
}

export function extractPremiseCandidates(text) {
  const body = candidateBodyLines(text);
  const candidates = [];
  for (const sentence of splitSentences(body)) {
    const hasDate = DATE_KEY.test(sentence) || WEEKDAY.test(sentence);
    DATE_KEY.lastIndex = 0;
    const planWords = PLAN_WORDS.filter(word => sentence.includes(word));
    if (hasDate && planWords.length) candidates.push({ type: 'date', sentence, planWords });
    else if (STATE_PATTERNS.some(pattern => pattern.test(sentence))) candidates.push({ type: 'state', sentence, planWords });
  }
  return candidates;
}

const TLDV_ID = /[A-Za-z0-9]/u;

export function parsePremiseRef(line) {
  if (!line.includes('【根拠】')) return null;
  const after = line.slice(line.indexOf('【根拠】') + 4);
  const quote = /「([^」]*)」/u.exec(after)?.[1] ?? null;
  const source = stripQuoted(after);
  let match = /(?:^|[\s　])tldv:([A-Za-z0-9][A-Za-z0-9_-]*)/u.exec(source);
  if (match && TLDV_ID.test(match[1])) return { ref: { kind: 'tldv', id: match[1], user: null, raw: `tldv:${match[1]}` }, quote };
  match = /gmail:(?:([^\s:：]+@[^\s:：]*):)?([\w-]+)/u.exec(source);
  if (match) return { ref: { kind: 'gmail', id: match[2], user: match[1] || null, raw: match[0] }, quote };
  match = /(doc|drive):([\w-]+)/u.exec(source);
  if (match) return { ref: { kind: match[1], id: match[2], user: null, raw: match[0] }, quote };
  match = /file:("([^"]+)"|(\S+))/u.exec(source);
  if (match) {
    const id = match[2] ?? match[3];
    if (/^(?:[A-Za-z]:[\\/]|\/|\\\\)/u.test(id)) return { ref: { kind: 'file', id, user: null, raw: match[0] }, quote };
  }
  match = /beeper:([^\s#]+)#(\S+)/u.exec(source);
  if (match) return { ref: { kind: 'beeper', id: `${match[1]}#${match[2]}`, user: null, raw: match[0] }, quote };
  return { ref: null, quote };
}

export function parsePremises(text) {
  const lines = originalPlainText(text).split('\n');
  const premises = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes('【前提】')) continue;
    const statement = line.slice(line.indexOf('【前提】') + 4).trim();
    if (!statement) continue;
    let basisLine = line.includes('【根拠】') ? line : null;
    if (!basisLine && i + 1 < lines.length && lines[i + 1].includes('【根拠】')) basisLine = lines[i + 1];
    const parsed = basisLine ? parsePremiseRef(basisLine) : null;
    const unverifiedMatch = /（未確認：([^）]*)）/u.exec(statement);
    premises.push({
      statement: statement.replace(/（未確認：[^）]*）/u, '').trim(),
      rawStatement: statement,
      unverified: Boolean(unverifiedMatch),
      unverifiedReason: unverifiedMatch?.[1] ?? null,
      ref: parsed?.ref ?? null,
      quote: parsed?.quote ?? null,
    });
  }
  return premises;
}

const SYSTEM = [
  'あなたは提示文の前提が記録の本文に裏づけられているかを判定する。',
  '前提・引用・記録本文を読み、記録が前提を支持するなら SUPPORTED、記録が前提と矛盾するなら CONTRADICTED、どちらとも言えないなら UNKNOWN と1語だけ返す。',
].join('\n');

function buildJudgePrompt(premise, quote, sourceText) {
  let excerpt = sourceText;
  if (quote) {
    const index = sourceText.indexOf(quote);
    if (index >= 0 && sourceText.length > 3200) {
      const start = Math.max(0, index - 1500);
      excerpt = sourceText.slice(start, Math.min(sourceText.length, index + quote.length + 1500));
    }
  }
  if (excerpt.length > 3200) excerpt = excerpt.slice(0, 3200);
  return `【前提】${premise}\n【引用】${quote ?? '（なし）'}\n【記録本文】\n${excerpt}`;
}

function readVerdict(stdout) {
  const match = /\b(SUPPORTED|CONTRADICTED|UNKNOWN)\b/u.exec(String(stdout ?? ''));
  return match ? match[1] : 'UNKNOWN';
}

export async function checkPremiseSources(text, { resolveSource, judge, providers = ['deepseek', 'kimi'] } = {}) {
  const { target, recommended, marker } = detectTarget(text);
  if (!target) return { ok: true, target: false, recommended, marker, findings: [], premises: [] };

  const premises = parsePremises(text);
  const findings = [];
  const push = (code, severity, message, premise) => findings.push({ code, severity, message, premise });
  const flagged = new Set();

  if (!premises.length) {
    if (recommended) {
      push('PREM_NO_BLOCK', 'reject', '他者の案に推奨を付けながら【前提】ブロックがありません。前提を【前提】/【根拠】の形で書いてください。');
      return { ok: false, target, recommended, findings, premises };
    }
    return { ok: true, target, recommended, findings, premises };
  }

  const premiseNorms = premises.map(p => norm(p.statement));
  premises.forEach((premise) => {
    if (premise && typeof premise === 'object') {
      try {
        premise.quoteFound = null;
        premise.verdicts = [];
        premise.status = 'unverified';
      } catch { /* ignore */ }
    }
  });
  const premiseRecords = premises;
  for (const candidate of extractPremiseCandidates(text)) {
    let listed = false;
    if (candidate.type === 'date') {
      const keys = (candidate.sentence.match(DATE_KEY) || []).map(norm);
      for (const pn of premiseNorms) {
        if (keys.every(key => pn.includes(key)) && candidate.planWords.some(word => pn.includes(norm(word)))) { listed = true; break; }
      }
    } else {
      const head = norm(candidate.sentence).slice(0, 20);
      listed = head.length > 0 && premiseNorms.some(pn => pn.includes(head));
    }
    if (!listed) push('PREM_UNLISTED', 'reject', `本文の予定・前提の文が【前提】に挙がっていません: ${candidate.sentence.slice(0, 80)}`);
  }

  for (const [premiseIndex, premise] of premises.entries()) {
    const record = premiseRecords[premiseIndex];
    let grounded = true;
    if (premise.unverified) {
      grounded = false;
      if (recommended && !flagged.has(premise)) {
        push('PREM_UNVERIFIED_RECOMMENDED', 'reject', `未確認の前提（${premise.unverifiedReason ?? '理由不明'}）の上に推奨を置いていませんか: ${premise.statement.slice(0, 60)}`, premise.statement);
        flagged.add(premise);
      } else {
        push('PREM_UNVERIFIED_RECOMMENDED', 'warn', `未確認の前提があります: ${premise.statement.slice(0, 60)}`, premise.statement);
      }
      continue;
    }
    if (!premise.ref) {
      record.status = 'no-source';
      push('PREM_NO_SOURCE', 'reject', `前提に【根拠】の参照がありません: ${premise.statement.slice(0, 60)}`, premise.statement);
      flagged.add(premise);
      continue;
    }
    let source;
    try {
      source = await resolveSource(premise.ref);
    } catch (error) {
      record.status = 'unreadable';
      push('PREM_SOURCE_UNREADABLE', 'reject', `記録を読めません（${premise.ref.raw}）: ${error.safeReason || error.message}`, premise.statement);
      flagged.add(premise);
      continue;
    }
    const sourceText = typeof source === 'string' ? source : source?.text ?? '';
    if (!sourceText.trim()) {
      record.status = 'unreadable';
      push('PREM_SOURCE_UNREADABLE', 'reject', `記録が空です（${premise.ref.raw}）`, premise.statement);
      flagged.add(premise);
      continue;
    }
    if (!premise.quote) {
      record.status = 'no-source';
      push('PREM_NO_SOURCE', 'reject', `根拠に記録からの引用「」がありません: ${premise.statement.slice(0, 60)}`, premise.statement);
      flagged.add(premise);
      continue;
    }
    const quoteNorm = norm(premise.quote), sourceNorm = norm(sourceText);
    if (!quoteNorm || !sourceNorm.includes(quoteNorm)) {
      record.quoteFound = false;
      record.status = 'quote-not-found';
      push('PREM_QUOTE_NOT_FOUND', 'reject', `引用が記録に見つかりません: 「${premise.quote.slice(0, 60)}」`, premise.statement);
      flagged.add(premise);
      continue;
    }
    record.quoteFound = true;
    const prompt = buildJudgePrompt(premise.statement, premise.quote, sourceText);
    const verdicts = [];
    for (const provider of providers) {
      if (!judge) { verdicts.push('UNKNOWN'); continue; }
      try {
        const raw = await judge(provider, SYSTEM, prompt);
        const verdict = readVerdict(raw);
        verdicts.push(verdict);
        record.verdicts.push({ provider, verdict, raw: String(raw ?? '').slice(0, 200) });
      } catch (error) {
        verdicts.push('UNKNOWN');
        record.verdicts.push({ provider, verdict: 'UNKNOWN', raw: `error: ${String(error?.safeReason || error?.message || error).slice(0, 100)}` });
      }
    }
    if (verdicts.length && verdicts.every(v => v === 'CONTRADICTED')) {
      record.status = 'contradicted';
      push('PREM_CONTRADICTED', 'reject', `記録が前提と矛盾します: ${premise.statement.slice(0, 60)}`, premise.statement);
      flagged.add(premise);
      continue;
    }
    if (!verdicts.every(v => v === 'SUPPORTED')) grounded = false;
    else record.status = 'supported';
    if (!grounded && recommended && !flagged.has(premise)) {
      push('PREM_UNVERIFIED_RECOMMENDED', 'reject', `前提の裏づけが不十分なまま推奨を置いていませんか: ${premise.statement.slice(0, 60)}`, premise.statement);
      flagged.add(premise);
    } else if (!grounded && !recommended) {
      push('PREM_UNVERIFIED_RECOMMENDED', 'warn', `前提の裏づけが不十分です: ${premise.statement.slice(0, 60)}`, premise.statement);
    }
  }

  return { ok: !findings.some(f => f.severity === 'reject'), target, recommended, findings, premises };
}

export function formatPremiseFinding(row) {
  const head = row.severity === 'warn' ? '警告' : '差し戻し';
  return `${row.code}（${head}）: ${row.message}`;
}

export { parseOriginalRefs };
