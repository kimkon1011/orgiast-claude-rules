const PROGRESS_RE = /(?:進めて(?:い|おり)ます|対応中|対応しています|復旧中|手配中|調整中|着手しています|取り掛かっています|作業中|進行中)/;
const DONE_RE = /(?:(?:指示|依頼|連絡|返信|送信|配置|登録|共有|手配|伝達)(?:を)?(?:しました|済み|済|を出しました)|伝えました|送りました|出しました|置きました|確認済み)/;
const NEGATIVE_RE = /(?:していません|ていませんでした|送っていません|まだ[^。\n]{0,30}(?:ていません|していません)|未実行|未送信|何も送っていません)/;
const FUTURE_RE = /(?:します|進めます|行います|予定です|つもりです|明日|次回|\d{1,2}時回で)/;
const OTHER_SUBJECT_RE = /(?:^|[、：:])[^、。\n]{0,24}(?:さん|様|グロボ|お客様|\d{3})が[^、。\n]{0,100}(?:しました|済み|済|送りました|伝えました|進めています|担当)/;

function sentences(text) {
  return String(text ?? '').replace(/\r/g, '').split(/(?<=[。！？!?])|\n/).map(s => s.trim()).filter(Boolean);
}

function draftRanges(text) {
  const ranges = [];
  const re = /(?:返信案|文面|下書き|送信文|案文)[^「」\n]{0,20}「([^」]*)」/g;
  for (const m of String(text).matchAll(re)) ranges.push(m[1]);
  const proxy = /「([^」]*（AIが代理で送信しています）[^」]*)」/g;
  for (const m of String(text).matchAll(proxy)) ranges.push(m[1]);
  return ranges;
}

function isOtherQuote(sentence) {
  return /(?:から|より)「[^」]+」(?:と返事が)?来ています|「[^」]+」とのこと|(?:言っています|返事が来ています)/.test(sentence);
}

function draftSentenceBody(sentence) {
  const value = sentence.replace(/[。！？!?]+$/, '');
  const quoted = value.match(/^(?:返信案|文面|下書き|送信文|案文)[^「\n]{0,30}「([\s\S]*?)」?$/);
  return quoted ? quoted[1].replace(/[。！？!?]+$/, '') : value;
}

function targetsOf(sentence) {
  const targets = [];
  const seen = new Set();
  const pcRe = /(?:PC\s*)?(\d{3})(?=の|へ|に|側|PC)/g;
  const outsideQuotes = sentence.replace(/「[^」]*」/g, '');
  for (const m of outsideQuotes.matchAll(pcRe)) { const key = `pc:${m[1]}`; if (!seen.has(key)) { seen.add(key); targets.push({ type: 'pc', id: m[1] }); } }
  const chatRe = /([^\s、。！？：:\n]{1,50}(?:さん|様|社)|グロボ)(?=へ|に|宛て|側)/g;
  for (const m of sentence.matchAll(chatRe)) {
    let group = m[1].replace(/^[・「『【（(]+/u, '');
    if (group.includes('から')) group = group.slice(group.lastIndexOf('から') + 2);
    for (let name of group.split('と')) {
      name = name.replace(/^[・「『【（(]+|[」』】）)]+$/gu, '');
      if (!name || /[・]|承認|済み/u.test(name) || !/(?:さん|様|社)$|^グロボ$/u.test(name)) continue;
      const key = `chat:${name}`;
      if (!seen.has(key)) { seen.add(key); targets.push({ type: 'chat', name }); }
    }
  }
  return targets;
}

export function detectClaims(text, { outbound = false } = {}) {
  const drafts = draftRanges(text);
  const claims = [];
  for (const sentence of sentences(text)) {
    const inDraft = outbound || drafts.some(draft => draft.replace(/[。！？!?]+$/, '').includes(draftSentenceBody(sentence)));
    if (NEGATIVE_RE.test(sentence) || FUTURE_RE.test(sentence) || isOtherQuote(sentence) || OTHER_SUBJECT_RE.test(sentence)) continue;
    const kind = PROGRESS_RE.test(sentence) ? 'PROGRESS' : DONE_RE.test(sentence) ? 'DONE' : null;
    if (kind) claims.push({ sentence, kind, inDraft, targets: targetsOf(sentence) });
  }
  return { claims };
}

function hasDue(value) { return /(?:明日|本日|次回|\d{1,2}[時:：]|\d{1,2}月\d{1,2}日)/.test(value); }

export function detectUnexecutedPlans(text) {
  const value = String(text ?? '').replace(/\r/g, '');
  const numbered = /^\s*(?:\d+[.．)]|[①-⑳])\s*/m.test(value);
  const chunks = numbered ? value.split(/(?=^\s*(?:\d+[.．)]|[①-⑳])\s*)/m) : [value];
  const out = [];
  for (const chunk of chunks) {
    if (numbered) {
      if (!/(?:判断が要る点\s*[：:]\s*なし|判断は不要|金さんに今お願いすることはありません)/.test(chunk)) continue;
      const line = chunk.split('\n').find(x => /^\s*対応案\s*[：:]/.test(x));
      if (!line || hasDue(line)) continue;
      const plan = line.replace(/^\s*対応案\s*[：:]\s*/, '').trim();
      const verifiedDone = detectClaims(chunk).claims.some(c => c.kind === 'DONE' && /\[証跡[：:]/.test(c.sentence));
      if (!verifiedDone) out.push({ sentence: line.trim(), item: plan });
      continue;
    }
    const paragraphs = chunk.split(/\n\s*\n/.test(chunk) ? /\n\s*\n/ : /\n/).map(p => p.trim()).filter(Boolean);
    for (let i = 0; i < paragraphs.length; i += 1) {
      const line = paragraphs[i].split('\n').find(x => /^\s*対応案\s*[：:]/.test(x));
      if (!line || hasDue(line)) continue;
      const following = paragraphs.slice(i + 1, i + 3);
      const decisionIndex = following.findIndex(p => /(?:判断が要る点\s*[：:]\s*なし|判断は不要|金さんに今お願いすることはありません)/.test(p));
      if (decisionIndex < 0 || following.slice(0, decisionIndex).some(p => /^\s*対応案\s*[：:]/m.test(p))) continue;
      const scope = [paragraphs[i], ...following.slice(0, decisionIndex + 1)].join('\n\n');
      const plan = line.replace(/^\s*対応案\s*[：:]\s*/, '').trim();
      const verifiedDone = detectClaims(scope).claims.some(c => c.kind === 'DONE' && /\[証跡[：:]/.test(c.sentence));
      if (!verifiedDone) out.push({ sentence: line.trim(), item: plan });
    }
  }
  return out;
}
