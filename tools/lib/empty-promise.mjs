const DRAFT_LABEL = '(?:返信案|文面|差し替え文面|下書き|送信文|案文)';
const OTHER_QUOTE_SUFFIX = /(?:と来ています|との依頼|とのこと|と連絡があり)/;
const PROMISE_PATTERNS = [
  /確認して(?:すぐ)?(?:こちらから)?返します/,
  /確認(?:して|し|の上|でき次第|次第|後).{0,12}(?:返します|返信します|(?:ご)?連絡(?:します|いたします)|お知らせ(?:します|いたします)|報告します|共有します|お送りします|お伝えします|(?:ご)?回答(?:します|いたします))/,
  // 単独の確認・調査予告も約束として扱う。
  /(?:確認します|確認いたします|調べます|調べてみます|お調べします|問い合わせます)(?:$|[、。\s）)])/,
  /追って(?:ご)?連絡/,
  /後ほど(?:ご)?(?:連絡|返信|回答|報告)/,
  /改めて(?:ご)?連絡(?:します|いたします)/,
  /分かり次第(?:、)?(?:ご)?(?:連絡|報告|回答)(?:します|いたします)?/,
  /折り返し(?:ご)?連絡/,
];
const DUE = /\d{1,2}[\/月]\d{1,2}日?|\d{1,2}時|\d{1,2}:\d{2}|本日中|今日中|明日中|今週中|午前中|午後中|本日\d|明日\d|\d+分(?:後|以内)|\d+時間以内/;
const DRAFT_FALSE_DUE = /すぐ|至急|早急|分かり次第|でき次第|近日|後日|改めて|追って|週明け以降/;
const REPORT_DUE = /次回|次の回|次の見回り|解除後の最初の回|以降の回/;
const STARTED = /送りました|送信しました|依頼しました|依頼済|問い合わせ(?:済|ました)|聞きました|走らせています|実行中|起動しました|起動を確認しました|開始しました|指示を出しました|指示を入れ|登録しました|台帳に登録|followup-ledger|チケット|確認中です|確認をいただいて|確認に.{0,6}(?:時間|お時間)をいただいて|担当.{0,10}(?:確認|対応)(?:中|しています)/;
const BLOCKER = /制限|上限|解除|待ち|未着|営業時間外|閉まって|回答待ち|返事待ち|休み/;
const NON_PROMISE = /確認(?:しました|済み|済)|調べました|問い合わせました|確認(?:して)?ください|ご確認いただけますか|確認できません|確認しません|調べません|問い合わせません/;
const CONDITIONAL = /(?:場合(?:は|、)|たら|れば|際は)/;
const REQUEST = /(?:教えて|お知らせ|送って|ご連絡|返信)(?:[^。！？!?]{0,20})(?:ください|いただければ)/;

export function extractDrafts(text) {
  const body = String(text ?? '');
  const drafts = [];
  const labelled = new RegExp(`${DRAFT_LABEL}(?:（[^）]*）)?(?:[^\n「]{0,40})?(?:[：:]\s*|\s*\n\s*)「`, 'g');
  for (const match of body.matchAll(labelled)) {
    const start = match.index + match[0].length - 1;
    const close = body.indexOf('」', start + 1);
    if (close < 0) continue;
    const end = close + 1;
    const value = body.slice(start, end);
    const after = body.slice(end, end + 20);
    if (OTHER_QUOTE_SUFFIX.test(after)) continue;
    drafts.push({ text: value, start, end });
  }
  const signed = /「[^」]*(?:AI.{0,6}(?:代理|送信)|株式会社オージャスト)[^」]*」/gis;
  for (const match of body.matchAll(signed)) {
    const start = match.index;
    const end = start + match[0].length;
    if (OTHER_QUOTE_SUFFIX.test(body.slice(end, end + 20))) continue;
    if (!drafts.some(item => item.start === start && item.end === end)) drafts.push({ text: match[0], start, end });
  }
  return drafts.sort((a, b) => a.start - b.start);
}

function sentenceRanges(text) {
  const ranges = [];
  const re = /[^。！？!?\n]+[。！？!?]?/g;
  for (const match of String(text ?? '').matchAll(re)) {
    const leading = match[0].match(/^\s*/)?.[0].length || 0;
    const value = match[0].trim();
    if (value) ranges.push({ sentence: value, start: match.index + leading, end: match.index + match[0].length });
  }
  return ranges;
}

function quoteRanges(text) {
  const ranges = [];
  const opens = { '「': '」', '『': '』' };
  const stack = [];
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (opens[char]) stack.push({ char, start: index });
    else if (char === '」' || char === '』') {
      const open = stack.at(-1);
      if (open && opens[open.char] === char) {
        stack.pop();
        ranges.push({ start: open.start, end: index + 1 });
      }
    }
  }
  return ranges;
}

function isOtherQuote(body, range) {
  const before = body.slice(Math.max(0, range.start - 30), range.start);
  const around = body.slice(Math.max(0, range.start - 20), Math.min(body.length, range.end + 25));
  return (/「[^」]*$/.test(before) && /」(?:と来ています|との依頼|とのこと|と連絡があり)/.test(around))
    || /(?:様|さん|相手|先方)から[「『][^」』]*(?:確認して返します|確認します)/.test(around);
}

export function detectPromises(text, { outbound = false } = {}) {
  const body = String(text ?? '');
  const drafts = outbound ? [{ text: body, start: 0, end: body.length }] : extractDrafts(body);
  const ranges = sentenceRanges(body);
  const quotes = quoteRanges(body);
  const started = STARTED.test(body);
  const promises = [];
  for (let index = 0; index < ranges.length; index++) {
    const range = ranges[index];
    const sentence = range.sentence;
    const draft = drafts.find(item => range.start >= item.start && range.end <= item.end + 1);
    const inDraft = Boolean(draft);
    const promiseMatches = PROMISE_PATTERNS.flatMap(re => {
      const match = re.exec(sentence);
      return match ? [{ start: range.start + match.index, end: range.start + match.index + match[0].length }] : [];
    });
    const unquotedSentence = [...sentence];
    for (const quote of quotes) {
      if (drafts.some(item => quote.start === item.start && quote.end === item.end)) continue;
      const start = Math.max(quote.start, range.start) - range.start;
      const end = Math.min(quote.end, range.end) - range.start;
      for (let position = Math.max(0, start); position < Math.min(unquotedSentence.length, end); position++) unquotedSentence[position] = ' ';
    }
    const hasUnquotedPromise = PROMISE_PATTERNS.some(re => re.test(unquotedSentence.join('')));
    if (NON_PROMISE.test(sentence) || isOtherQuote(body, range) || promiseMatches.length === 0 || (!inDraft && !outbound && !hasUnquotedPromise)) continue;
    const scope = inDraft ? draft.text : ranges.slice(Math.max(0, index - 1), index + 2).map(item => item.sentence).join(' ');
    const dueSource = scope.replace(DRAFT_FALSE_DUE, '');
    const hasDue = DUE.test(dueSource) || (!inDraft && REPORT_DUE.test(scope));
    const hasStarted = started;
    const hasBlocker = BLOCKER.test(scope);
    const previous = ranges[index - 1]?.sentence || '';
    const conditional = CONDITIONAL.test(sentence)
      || (CONDITIONAL.test(previous) && REQUEST.test(previous));
    const empty = inDraft
      ? !hasDue || (!outbound && !hasStarted)
      : !hasStarted && !(hasDue && hasBlocker);
    promises.push({ sentence, inDraft, hasDue, hasStarted, hasBlocker, verdict: conditional ? 'CONDITIONAL' : empty ? 'EMPTY' : 'OK' });
  }
  const empty = promises.filter(item => item.verdict === 'EMPTY');
  return { promises, empty, hard: empty.some(item => item.inDraft) };
}

export function promiseFixHint(item) {
  return item?.inDraft
    ? 'この約束はまだ誰も着手していません。調べられることは今調べ、結果を文面に入れて出し直してください。相手の回答待ちなど今できない場合だけ、誰に・いつ聞いたかを確かめ、文面に『○月○日○時までに』と期限を書き、followup-ledger に期限つきで登録してから出してください。'
    : '「確認します」で閉じず、今確認して結果を書いてください。今できない場合は、できない理由と再開の時刻を書いてください。';
}
