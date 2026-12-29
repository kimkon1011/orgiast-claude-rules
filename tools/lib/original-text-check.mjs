import { createHash } from 'node:crypto';

const DRAFT = /下書き|返信|文面|文案|本文|メール|LINE|DM|メッセージ|先方用版|送付版|お客様に伝え|先方に伝え|(?:申込|提出|対応|返信|送付|振替|設定)案/u;
const CORE_DRAFT = /下書き|返信|文面|文案|本文|メール|メッセージ|先方用版|送付版|お客様に伝え|先方に伝え|(?:申込|提出|対応|返信|送付|振替|設定)案/u;
const DECISION = /決める点|判断(?:が要る点|が必要|が残|を求)|(?:送って|送信して|出して|返信して|伝えて|使って|進めて)(?:も)?よい(?:か|ですか)|(?:送り|送信し|返信し)ますか|でよい(?:か|ですか)|判断をお願い|承認をお願い|承認(?:して|いただけ)(?:ますか|れば)|(?:文面|文案)の承認|送信可否|提出可否|実施可否|どちら(?:にする|で進める)か|決めてください|推奨[=:：＝]\s*(?:はい|承認|送る|送信|実施)|この(?:文面|内容)で(?:送|出)|その文面でよければ/u;
const CROSS_DECISION = /決める点|(?:して|で)よい(?:か|ですか)|(?:送り|送信し)ますか|承認いただければ|どちら(?:にする|で進める)か|選んでください|推奨[=:：＝]\s*(?:はい|承認|送る|送信|実施)/u;
const CLAIM = /下書き|原文|文面|本文|返信|メール|約束|伝え|送ります|お送り|ご連絡/u;
const PROMISE = /お送りします|ご連絡いたします|いたします|お支払|お届け|までに|以降|円/u;
const DEFAULT_USER = 'seisaku-team@orgiast.jp';
const sha = text => createHash('sha256').update(text).digest('hex');
const kimSpeech = text => /<!--[^>]*sender=(?:@kimkon1011|金さん|金功勇)|^\s*(?:発言者|送信者)[:：]\s*(?:金さん|金功勇)|^\s*金さんの発言[:：]/mu.test(text);
const DRAFT_WORD = /下書き|文面|文案|返信|本文|メール|LINE|メッセージ/u;
const futureDecision = text => {
  const source = originalPlainText(text);
  return sentences(source).some(sentence => {
    if (/送信可否|選んでください/u.test(sentence) && !DRAFT_WORD.test(sentence.replace(/(?:楽天|Yahoo!?|Gmail)メール|メール(?:の確認|アドレス|ログイン)/giu, ''))) return false;
    return DECISION.test(sentence) || CROSS_DECISION.test(sentence);
  });
};

export function originalPlainText(text) {
  return String(text ?? '').replace(/<!--[^]*?-->/g, '').replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (raw, n) => {
      const value = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
      return value <= 0x10ffff ? String.fromCodePoint(value) : raw;
    })
    .replace(/\r\n?/g, '\n');
}
const normalized = text => originalPlainText(text).normalize('NFKC')
  .replace(/\([月火水木金土日](?:曜日|曜)?\)/gu, '').replace(/\s+/gu, '');
const sentences = text => originalPlainText(text).match(/[^。！？\n]+[。！？]?/gu)?.map(s => s.trim()).filter(Boolean) || [];
const withoutSource = text => originalPlainText(text).split('\n').filter(line => !/【原文】|ボード版/u.test(line)).join('\n');
function claimSentences(text) {
  const source = withoutSource(text), claims = [];
  const quotes = [...source.matchAll(/「[^」]+」/gu)].map(m => [m.index, m.index + m[0].length]);
  for (const m of source.matchAll(/[^。！？\n]+[。！？]?/gu)) {
    if (CLAIM.test(m[0])) claims.push(m[0].trim());
    else for (const [start, end] of quotes) {
      const a = Math.max(start, m.index), b = Math.min(end, m.index + m[0].length);
      if (a < b && source.slice(a, b).replace(/[「」\s]/gu, '')) claims.push(source.slice(a, b).trim());
    }
  }
  return claims;
}

export function extractFacts(text) {
  const facts = [];
  for (const sentence of sentences(text)) {
    let source = '';
    const positions = [];
    for (let i = 0; i < sentence.length; i++) {
      const normalizedChar = sentence[i].normalize('NFKC');
      source += normalizedChar;
      for (let j = 0; j < normalizedChar.length; j++) positions.push(i);
    }
    const urls = [...sentence.matchAll(/https?:\/\/[^\s」<>]+/giu)].map(m => [m.index, m.index + m[0].length]);
    const add = (type, match, key, qualifier = '') => {
      if (!urls.some(([a, b]) => positions[match.index] >= a && positions[match.index] < b)) facts.push({ type, key, qualifier,
        raw: sentence.slice(positions[match.index], positions[match.index + match[0].length - 1] + 1), sentence });
    };
    const dates = /(?<![\d/:.-])(?:(\d{4})\s*[-/年]\s*)?(\d{1,2})\s*(?:月|\/|-)\s*(\d{1,2})(?:\s*日)?(?![\d/])/gu;
    for (const m of source.matchAll(dates)) {
      const month = Number(m[2]), day = Number(m[3]);
      if (!month || month > 12 || !day || day > new Date(2000, month, 0).getDate()) continue;
      if (!m[1] && m[0].includes('-')) continue;
      const after = source.slice(m.index + m[0].length).replace(/\s/g, '').slice(0, 10);
      const nearby = source.slice(Math.max(0, m.index - 10), m.index + m[0].length + 10);
      if (!m[1] && m[0] === '1/2' && !/日|月|期限|締切|まで|以降|予定|発送|到着/u.test(nearby)) continue;
      if (/分数|分の|倍|ずつ/u.test(nearby) && !m[1] && m[0].includes('/')) continue;
      const q = after.match(/までに?|迄|締切|以降|以後|から|より後/u)?.[0];
      add('date', m, `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, q ? /まで|迄|締切/u.test(q) ? 'まで' : '以降' : '');
    }
    for (const m of source.matchAll(/(?:税別\s*)?(?:[¥￥]\s*([\d,]+(?:\.\d+)?)|([\d,]+(?:\.\d+)?)\s*(万)?\s*円)/gu)) {
      const value = Number((m[1] || m[2]).replace(/,/g, '')) * (m[3] ? 10000 : 1);
      if (Number.isSafeInteger(value)) add('amount', m, String(value));
    }
    for (const m of source.matchAll(/(?<![\d:])([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?![\d:])/gu)) add('time', m, `${m[1].padStart(2, '0')}:${m[2]}`);
    for (const m of source.matchAll(/([\d,]+)\s*(セット|部|枚|名|個|台|本|件|社)/gu)) add('quantity', m, `${Number(m[1].replace(/,/g, ''))}${m[2]}`);
  }
  return facts;
}

export function splitItems(text) {
  let source = originalPlainText(text);
  source = source.split('\n').map(line => {
    const marks = [...line.matchAll(/[(（]\d+[)）]/gu)];
    return marks.length > 1 ? line.replace(/\s*(?=[(（]\d+[)）])/gu, '\n') : line;
  }).join('\n');
  const parts = [], lines = source.split('\n');
  let current = [], blanks = 0;
  const flush = () => { const value = current.join('\n').trim(); if (value) parts.push(value); current = []; };
  for (const line of lines) {
    const heading = /^\s*(?:\d+\.(?!\d)\s*|\d+-\d+(?![\d-])|[(（]\d+[)）]|#{1,6}\s|【(?!原文】)[^】]+】|[-*]\s*$)/u.test(line);
    if (heading || (!line.trim() && blanks >= 1)) flush();
    current.push(line);
    blanks = line.trim() ? 0 : blanks + 1;
  }
  flush();
  return parts.map((text, index) => ({ index, label: text.match(/^(?:\d+\.|\d+-\d+|[(（]\d+[)）]|【[^】]+】|#{1,6}\s+[^\n]+)/u)?.[0] || `項目${index + 1}`, text }));
}

function findFullTextBlocks(text) {
  const plain = originalPlainText(text), lines = plain.split('\n'), blocks = [];
  const add = (startLine, endLine, requireFiveLines = true) => {
    if (endLine < startLine || (requireFiveLines && endLine - startLine + 1 < 5)) return;
    if (blocks.some(block => startLine >= block.startLine && endLine <= block.endLine)) return;
    blocks.push({ startLine, endLine, text: lines.slice(startLine, endLine + 1).join('\n') });
  };
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(?:[-—―]{2,}|~{3,})\s*$/u.test(lines[i])) {
      const end = lines.findIndex((line, index) => index > i && /^\s*(?:[-—―]{2,}|~{3,})\s*$/u.test(line));
      if (end > i) { add(i, end); i = end; }
    }
  }
  for (let i = 0; i < lines.length;) {
    if (!/^\s*>/u.test(lines[i])) { i++; continue; }
    let end = i;
    while (end + 1 < lines.length && /^\s*>/u.test(lines[end + 1])) end++;
    add(i, end); i = end + 1;
  }
  for (let i = 0; i < lines.length; i++) {
    if (!/(?:^\s*[^\n]{1,60}様\s*$|お世話になっております)/u.test(lines[i])) continue;
    const signature = /(?:株式会社|有限会社|合同会社|一般社団法人|一般財団法人|オージャスト|(?:TEL|電話|E-?mail|メール)\s*[：:])/iu;
    const end = lines.findIndex((line, index) => index > i && signature.test(line));
    if (end >= 0) add(i, Math.min(lines.length - 1, end + 1), false);
  }
  for (const match of plain.matchAll(/(?:文案全文|文面全文|文案|文面|本文|訂正文|返信案|送る文)(?:（[^）\n]*）|\([^\)\n]*\))?\s*[:：]?\s*「([^」]+)」/gu)) {
    const quoted = match[1], quotedLines = quoted.split('\n');
    if (quoted.replace(/\s/gu, '').length < 40 && quotedLines.length < 5) continue;
    const startLine = plain.slice(0, match.index).split('\n').length - 1;
    const endLine = startLine + match[0].split('\n').length - 1;
    blocks.push({ startLine, endLine, text: quoted, raw: match[0], quoted: true });
  }
  return blocks.sort((a, b) => a.startLine - b.startLine);
}

function itemLineRanges(text, items) {
  const lines = originalPlainText(text).split('\n');
  let cursor = 0;
  return items.map(item => {
    const itemLines = item.text.split('\n');
    while (cursor < lines.length && lines[cursor].trim() !== itemLines[0].trim()) cursor++;
    const startLine = cursor, endLine = Math.min(lines.length - 1, cursor + itemLines.length - 1);
    cursor = endLine + 1;
    return { ...item, startLine, endLine };
  });
}

function withoutBlocks(item, blocks) {
  let value = item.text.split('\n').filter((line, offset) => !blocks.some(block => !block.quoted && item.startLine + offset >= block.startLine && item.startLine + offset <= block.endLine)).join('\n');
  for (const block of blocks.filter(block => block.quoted && block.raw)) value = value.replace(block.raw, '全文提示');
  return value;
}

export function isDraftApprovalItem(itemText) {
  if (kimSpeech(itemText)) return false;
  const text = originalPlainText(itemText);
  if (/判断が要る点はありません|判断は不要|判断が要る点[:：]\s*なし/u.test(text)) return false;
  if (/判断をお願いする形になります|条件が決まれば下書きを用意|承認待ちのままです/u.test(text)) return false;
  const hasFullText = findFullTextBlocks(text).some(block => block.quoted);
  if (!hasFullText && !parseOriginalRefs(text).length && /(?:用意|作成)できます|作りましょうか|用意しますので/u.test(text)) return false;
  if (/送った文面|送信した文面|実際に送った文面|送りました|送信を?[^。\n]*取り違え/u.test(text)
    && !/(?:今|これから|改めて)[^。\n]*(?:送って|送信して|返信して)(?:も)?よい(?:か|ですか)|(?:今|これから|改めて)[^。\n]*(?:送り|送信し|返信し)ますか/u.test(text)) return false;
  if (/監査|見回り/u.test(text) && !/(?:送って|送信して|返信して)(?:も)?よい(?:か|ですか)|(?:送り|送信し|返信し)ますか|承認(?:して|いただけ)/u.test(text)
    && /(?:照合|優先)[^。\n]*すること/u.test(text)) return false;
  if (!CORE_DRAFT.test(text) && !/(?:送って|送信して|返信して)(?:も)?よい(?:か|ですか)|(?:送り|送信し|返信し)ますか/u.test(text)) return false;
  const paragraphs = text.split(/\n\s*\n/gu);
  if (paragraphs.some((paragraph, index) => DRAFT.test(paragraph) && (futureDecision(paragraph)
    || futureDecision(paragraphs[index - 1] || '') || futureDecision(paragraphs[index + 1] || '')))) return true;
  return DRAFT.test(text) && futureDecision(text);
}

export function parseOriginalRefs(itemText) {
  const text = originalPlainText(itemText), refs = [];
  const add = ref => { if (!refs.some(r => r.kind === ref.kind && r.user === ref.user && r.id === ref.id)) refs.push(ref); };
  for (const line of text.split('\n').filter(line => line.includes('【原文】'))) {
    const pattern = /gmail:(?:([^\s:：]+@[^\s:：]*):)?([\w-]+)|(?:doc|drive):[\w-]+|file:(?:"[^"]+"|[^\n]+?)(?=\s+(?:gmail|doc|drive|file|beeper):|$)|beeper:[^\s]+#[^\s]+/gu;
    for (const m of line.matchAll(pattern)) {
      const raw = m[0].replace(/[、。）」`]+$/u, ''), kind = raw.slice(0, raw.indexOf(':'));
      let id = kind === 'gmail' ? m[2] : raw.slice(kind.length + 1).replace(/^"|"$/g, '').trim();
      if (kind === 'file' && !/^(?:[A-Za-z]:[\\/]|\/|\\\\)/u.test(id)) continue;
      add({ kind, user: kind === 'gmail' ? m[1] || DEFAULT_USER : null, id, raw });
    }
  }
  for (const m of text.matchAll(/https?:\/\/(?:docs\.google\.com\/document\/d\/([\w-]+)|drive\.google\.com\/(?:file\/d\/([\w-]+)|(?:open|uc)\?id=([\w-]+)))/gu)) {
    add({ kind: m[1] ? 'doc' : 'drive', user: null, id: m[1] || m[2] || m[3], raw: m[0] });
  }
  return refs;
}

export function compareWithOriginal(itemText, originalText) {
  const original = extractFacts(originalText), claimed = extractFacts(claimSentences(itemText).join('\n'));
  const all = extractFacts(withoutSource(itemText));
  const same = (a, b) => a.type === b.type && a.key === b.key;
  const notInOriginal = claimed.filter(f => !original.some(o => same(f, o)));
  const qualifierMismatch = claimed.filter(f => f.qualifier && original.some(o => same(f, o) && o.qualifier)
    && !original.some(o => same(f, o) && o.qualifier === f.qualifier))
    .map(f => ({ ...f, original: original.find(o => same(f, o) && o.qualifier) }));
  const lines = originalPlainText(originalText).split('\n').map(normalized).filter(Boolean);
  const presentation = normalized(withoutSource(itemText));
  const fullTextIncluded = lines.length > 0 && lines.filter(line => presentation.includes(line)).length / lines.length >= 0.95;
  const omitted = fullTextIncluded ? [] : original.filter(f => ['date', 'amount', 'time'].includes(f.type) && PROMISE.test(f.sentence) && !all.some(a => same(f, a)));
  return { notInOriginal, omitted, qualifierMismatch, fullTextIncluded };
}

export function buildCorrection(item, ref, originalText, mismatches) {
  const wrong = claimSentences(item.text).join('\n');
  const claimed = extractFacts(wrong), original = extractFacts(originalText);
  const affected = [...claimed, ...mismatches.omitted, ...mismatches.qualifierMismatch];
  let relevant = original.filter(f => affected.some(a => a.type === f.type && a.key === f.key) && PROMISE.test(f.sentence));
  if (!relevant.length || mismatches.notInOriginal.length) relevant = original.filter(f => PROMISE.test(f.sentence));
  const corrected = [...new Set(relevant.map(f => f.sentence))].map(s => `「${s}」`).join('');
  return { id: `OC-${sha(ref.raw + wrong).slice(0, 10)}`, ref, label: item.label, wrong, corrected,
    originalSha256: sha(originalText), facts: { original: relevant, claimed, ...mismatches } };
}

function repeatsCorrection(text, refs, correction) {
  const canonical = value => normalized(value).replace(/(\d{1,2})月(\d{1,2})日/gu, '$1/$2').replace(/送れるか|送ります/gu, '送る');
  const claim = canonical(claimSentences(text).join('\n')), wrong = canonical(correction.wrong);
  // 原文の訂正文をすべて字面のまま含む提示は、訂正後の正しい提示として扱う。
  const corrected = [...String(correction.corrected).matchAll(/「([^」]+)」/gu)].map(m => canonical(m[1])).filter(Boolean);
  if (corrected.length && corrected.every(sentence => canonical(text).includes(sentence))) return false;
  if (wrong && claim.includes(wrong)) return true;
  const quotes = [...String(correction.wrong).matchAll(/「([^」]+)」/gu)].map(m => canonical(m[1]));
  if (quotes.some(q => q && claim.includes(q))) return true;
  if (!refs.some(ref => ref.kind === correction.ref?.kind && ref.id === correction.ref.id && ref.user === correction.ref.user)) return false;
  const facts = extractFacts(claimSentences(text).join('\n'));
  const same = (a, b) => a.type === b.type && a.key === b.key;
  return (correction.facts?.notInOriginal || []).some(wrong => facts.some(f => same(f, wrong)))
    || (correction.facts?.qualifierMismatch || []).some(wrong => facts.some(f => same(f, wrong) && f.qualifier === wrong.qualifier))
    || ((correction.facts?.claimed || []).some(old => facts.some(f => same(f, old)))
      && (correction.facts?.omitted || []).some(missing => !extractFacts(withoutSource(text)).some(f => same(f, missing))));
}

export async function checkOriginalText(text, { resolveOriginal, corrections = [], mode = 'presend' } = {}) {
  const findings = [], items = [];
  if (kimSpeech(text)) return { ok: true, findings, items };
  const blocks = findFullTextBlocks(text);
  const split = itemLineRanges(text, splitItems(text));
  for (const item of split) {
    const approvalText = withoutBlocks(item, blocks);
    const unverified = /原文未確認/u.test(approvalText) && DRAFT.test(approvalText);
    if (!isDraftApprovalItem(approvalText) && !unverified) continue;
    const refs = parseOriginalRefs(item.text), row = { ...item, refs, comparisons: [], corrections: [] };
    items.push(row);
    const findingKeys = new Set();
    const add = (code, message, severity = 'reject') => {
      const normalizedMessage = message.replace(/\s*\n\s*/g, ' '), key = `${code}\0${normalizedMessage}`;
      if (findingKeys.has(key)) return;
      findingKeys.add(key);
      findings.push({ code, severity, message: normalizedMessage, item: item.label });
    };
    for (const correction of corrections) if (repeatsCorrection(item.text, refs, correction)) add('ORIG_KNOWN_WRONG_SUMMARY', `台帳の要約は原文で訂正済みです。訂正文: ${correction.corrected}`);
    const adjacentBlocks = blocks.filter(block => {
      if (block.startLine <= item.endLine && block.endLine >= item.startLine) return true;
      if (block.endLine < item.startLine) return !split.some(other => other !== item && (other.endLine < block.startLine || other.startLine > block.endLine) && /^\s*(?:\d+\.(?!\d)|\d+-\d+|[(（]\d+[)）])/u.test(other.label)
        && other.startLine > block.endLine && other.endLine < item.startLine);
      return !split.some(other => other !== item && (other.endLine < block.startLine || other.startLine > block.endLine) && /^\s*(?:\d+\.(?!\d)|\d+-\d+|[(（]\d+[)）])/u.test(other.label)
        && other.startLine > item.endLine && other.endLine < block.startLine);
    });
    if (!refs.length && !adjacentBlocks.length) {
      if (unverified) {
        if (/決める点|よいか|よいですか|してよい|承認|推奨|判断をお願い/u.test(item.text)) add('ORIG_UNVERIFIED_DECISION', '原文未確認のまま決める点にしない');
        else add('ORIG_UNVERIFIED_NOTED', '原文未確認として報告されています', 'warn');
      } else add('ORIG_NO_SOURCE', '原文の場所を【原文】gmail:…／doc:… で書き、原文の全文から引用してください');
      continue;
    }
    const sources = [];
    for (const block of adjacentBlocks) sources.push({ ref: { kind: 'inline', id: `lines-${block.startLine + 1}-${block.endLine + 1}`, raw: 'メッセージ内の全文', quoted: block.quoted }, text: block.text });
    if (!refs.length) add('ORIG_FULLTEXT_NO_REF', '全文提示です。原文の場所を【原文】で書くと送信前の一致確認が確実になります', 'warn');
    for (const ref of refs) {
      try {
        const result = await resolveOriginal(ref);
        const original = typeof result === 'string' ? result : result?.text;
        if (!original?.trim()) throw new Error('原文が空です');
        sources.push({ ref, text: original });
      } catch (error) {
        // 接続先の応答本文や資格情報は差し戻しに転記しない。
        const reason = error?.safeReason || (/原文が空/u.test(error?.message) ? '原文が空です' : '取得失敗（権限・接続・参照先を確認してください）');
        add('ORIG_UNREADABLE', `原文を読めません（${ref.kind}、${mode}）: ${reason}`);
      }
    }
    const combined = sources.map(s => s.text).join('\n');
    for (const source of sources) {
      const comparisonText = source.ref.kind === 'inline' ? approvalText : item.text;
      const comparison = compareWithOriginal(comparisonText, source.text);
      // 複数の原文のどれかにある事実は「原文に無い」とは扱わない。
      const across = compareWithOriginal(comparisonText, combined);
      comparison.notInOriginal = across.notInOriginal;
      comparison.qualifierMismatch = across.qualifierMismatch;
      if (source.ref.kind === 'inline') {
        comparison.fullTextIncluded = true; comparison.omitted = [];
        if (source.ref.quoted) { comparison.notInOriginal = []; comparison.qualifierMismatch = []; }
      }
      row.comparisons.push({ ref: source.ref, ...comparison });
      for (const fact of comparison.notInOriginal) add('ORIG_FACT_NOT_IN_SOURCE', `提示の事実 ${fact.key} が原文にありません。原文：「${sentences(source.text).filter(s => PROMISE.test(s)).join('」「')}」`);
      for (const fact of comparison.qualifierMismatch) add('ORIG_QUALIFIER_MISMATCH', `提示の ${fact.key}（${fact.qualifier}）は原文と異なります。原文：「${fact.original.sentence}」`);
      for (const fact of comparison.omitted) add('ORIG_FACT_OMITTED', `原文にある${fact.type === 'date' ? '日付' : fact.type === 'amount' ? '金額' : '時刻'} ${fact.key}${fact.qualifier ? `（${fact.qualifier}）` : ''}が提示にありません。原文：「${fact.sentence}」`);
      if (comparison.notInOriginal.length || comparison.qualifierMismatch.length || comparison.omitted.length) row.corrections.push(buildCorrection(item, source.ref, source.text, comparison));
    }
    if (row.corrections.length) row.correction = row.corrections[0];
  }
  return { ok: findings.every(f => f.severity !== 'reject'), findings, items };
}

export function formatOriginalFinding(row) { return `${row.code}: ${row.message}（${row.item}）`; }
export function renderCorrectedPresentation(item, correction) {
  const decisions = sentences(item.text).filter(s => DECISION.test(s));
  const kept = decisions.map(s => {
    s = s.replace(/「[^」]*」/gu, '原文のとおり');
    if (s.startsWith(item.label)) s = s.slice(item.label.length).trim();
    if (!extractFacts(s).length) return s;
    return s.match(/(?:送らないで|送信しないで|送って|送るで|削除して|消して)(?:よいか|よいですか)[^。]*。?|承認[^。]*。?|判断をお願い[^。]*。?/u)?.[0] || '';
  }).filter(Boolean);
  return `${item.label} 原文（${correction.ref.raw}）の約束：${correction.corrected}\n${kept.join('\n') || '決める点：原文の内容について判断をお願いします。'}\n【原文】${correction.ref.raw}`;
}
