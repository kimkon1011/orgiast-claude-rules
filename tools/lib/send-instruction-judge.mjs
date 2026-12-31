const REVIEW = /文面|文案|下書き|案を|見せて|確認させて|チェックして|送る前に|添削|どう[？?]|レビュー/;
const ACTION = /送って|送信して|聞いてもらえ|聞いて|伝えて|連絡して|確認してもらって|確認して(?:もらえ|ください)?|お願いして|頼んで|返信して|返して/;
const CHANNELS = [[/LINE|ライン/i, 'line'], [/メール/, 'mail'], [/Messenger/i, 'messenger'], [/Beeper/i, 'beeper']];
const ITEM_RULES = { amount: /金額|額|いくら|給与|月給|時給|単価|費用|見積/, date: /日付|日時|いつ|何日|期限/, quantity: /台数|人数|個数|数量/ };
const CONDITIONAL = /分かれば|わかれば|可能なら|もしあれば/;

const result = fields => ({ kind: 'none', recipientName: null, recipientCount: 0, channel: null,
  requestedItems: [], conditionalItems: [], deadlineToday: false, reasons: [], ...fields });
const unique = xs => [...new Set(xs)];

export function judgeInstruction(text, { config = {}, deadlineToday = false } = {}) {
  const source = String(text || '').trim();
  const channel = CHANNELS.find(([pattern]) => pattern.test(source))?.[1] || null;
  if (REVIEW.test(source)) {
    const reviewGroup = source.match(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーA-Za-z0-9]+グループ)に/iu)?.[1];
    const reviewName = source.match(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーA-Za-z0-9・ ]{1,30}?)(?:さん|様)(?:に|へ)/u)?.[1]?.replace(/^.*の/, '').trim();
    return result({ kind: 'review_request', recipientName: reviewGroup || reviewName || null, recipientCount: reviewGroup ? 2 : reviewName ? 1 : 0,
      channel, deadlineToday: Boolean(deadlineToday), reasons: ['送信前の文面確認を求めています'] });
  }
  const group = source.match(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーA-Za-z0-9]+グループ)に/iu);
  const broad = /(?:みんな|全員)(?:に|へ)/.test(source);
  const recipientSegment = source.match(/^(.{1,80}?)(?:に|へ)/u)?.[1] || '';
  const people = [...recipientSegment.matchAll(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ーA-Za-z0-9・ ]{1,30}?)(?:さん|様)/gu)]
    .map(m => m[1].replace(/^.*?[、,と]/, '').replace(/^.*の/, '').trim()).filter(Boolean);
  let recipientName = group?.[1] || (broad ? source.match(/(みんな|全員)(?:に|へ)/)?.[1] : people[0]) || null;
  const recipientCount = group || broad ? 2 : unique(people).length;
  const verb = source.match(ACTION);
  const content = verb && (source.slice(0, verb.index).replace(/^[\s\S]*?(?:さん|様|グループ)(?:に|へ)/, '').trim().length >= 5
    || source.slice(verb.index + verb[0].length).trim().length >= 10 || /(?:かを|件を|と|について)/.test(source));
  if (!recipientName || !verb || !content) return result({ channel, recipientName, recipientCount, deadlineToday: Boolean(deadlineToday), reasons: ['宛先・依頼動詞・伝える内容のいずれかが不足しています'] });
  const requestedItems = Object.entries(ITEM_RULES).filter(([, pattern]) => pattern.test(source)).map(([name]) => name);
  const clauses = source.split(/[。\n、]/);
  const conditionalItems = requestedItems.filter(item => clauses.some(clause => ITEM_RULES[item].test(clause) && CONDITIONAL.test(clause)));
  return result({ kind: 'send_instruction', recipientName, recipientCount, channel, requestedItems,
    conditionalItems, deadlineToday: Boolean(deadlineToday || /今日|本日|今日中|支払日|給料日|給与|振込|締切|締め切り/.test(source)),
    reasons: [recipientCount > 1 ? '複数またはグループ宛ての送信指示です' : '1人の相手・行為・内容がそろった送信指示です'] });
}

export function classifyRecipient(name, { channel, recipientCount = 1, config = {} } = {}) {
  if (recipientCount > 1) return /グループ/.test(String(name || '')) ? 'group' : 'multi';
  if (/グループ/.test(String(name || ''))) return 'group';
  const wanted = String(name || '').replace(/さん|様|\s/g, '');
  const matches = (config.internalPeople || []).filter(person => [person.name, ...(person.aliases || [])]
    .some(alias => {
      const value = String(alias).replace(/さん|様|\s/g, '');
      return value === wanted || (wanted.length >= 1 && value.startsWith(wanted));
    }));
  return matches.length === 1 ? 'internal_1to1' : 'external';
}

export function decideMode(judged, recipientClass, { channel = judged.channel, unverifiedFacts = [], newCommitments = false } = {}) {
  const reasons = [];
  if (judged.kind === 'review_request') return { mode: 'present_first', reasons: ['文面確認の依頼です'] };
  if (judged.kind !== 'send_instruction') return { mode: 'ask', reasons: ['送信指示として確定できません'] };
  if (['external', 'group', 'multi'].includes(recipientClass)) reasons.push('社外・グループ・複数宛てです');
  if (channel === 'mail') reasons.push('メール送信です');
  if (newCommitments) reasons.push('新しい約束・条件を含みます');
  const requiredMissing = unverifiedFacts.filter(item => judged.requestedItems.includes(item) && !judged.conditionalItems.includes(item));
  if (requiredMissing.length) reasons.push(`必須項目を確認できません: ${requiredMissing.join(',')}`);
  if (reasons.length) return { mode: 'present_first', reasons };
  const omitted = unverifiedFacts.filter(item => judged.conditionalItems.includes(item));
  return { mode: 'send_now', reasons: omitted.length ? omitted.map(item => `確かめられない${item}は書かずに送る`) : ['社内1対1チャットの明示的な送信指示です'] };
}

const numbers = text => unique(String(text).match(/(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:円|万円|千円|%|人|個|台)?/g) || []);
const dates = text => unique(String(text).match(/(?:\d{4}[年/-])?\d{1,2}[月/-]\d{1,2}日?|\d{1,2}月\d{1,2}日/g) || []);
const firstAddressee = text => String(text).split(/\r?\n/).find(line => line.trim())?.match(/(.+?(?:さん|様|御中))/)?.[1]?.trim() || '';
const sentenceRetention = (original, revised) => {
  const sentences = String(original).split(/[。！？\n]+/).map(s => s.trim()).filter(Boolean);
  return !sentences.length ? 0 : sentences.filter(s => String(revised).includes(s)).length / sentences.length;
};

export function judgeCorrection({ instruction, original, revised, recipientClass, channel, factsVerified }) {
  const addedNumbers = numbers(revised).filter(value => !numbers(original).includes(value));
  const addedDates = dates(revised).filter(value => !dates(original).includes(value));
  const reasons = [];
  if (firstAddressee(original) !== firstAddressee(revised)) reasons.push('宛名が変わっています');
  if (addedNumbers.length && !instruction.requestedItems.includes('amount')) reasons.push('指示にない数値が追加されています');
  if (addedDates.length && !instruction.requestedItems.includes('date')) reasons.push('指示にない日付が追加されています');
  if (!factsVerified) reasons.push('追加事実を確認できていません');
  if (recipientClass !== 'internal_1to1') reasons.push('社内1対1ではありません');
  if (channel === 'mail') reasons.push('メールです');
  if (sentenceRetention(original, revised) < 0.7) reasons.push('元の文の70%以上が保持されていません');
  return { action: reasons.length ? 're_present' : 'fix_and_send', reasons: reasons.length ? reasons : ['指示範囲内の確認済み補足で趣旨も維持されています'], addedNumbers, addedDates };
}

const jstParts = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).reduce((o, p) => (o[p.type] = p.value, o), {});
export function deadlinePolicy({ mode, deadlineToday, presentedAt, now, deadlineAt, posts = [] }) {
  if (mode === 'send_now') return { action: 'send_now', provisionalDeadline: null, reasons: ['承認待ちを作らず送信します'] };
  if (mode !== 'present_first' || !deadlineToday) return { action: 'none', provisionalDeadline: null, reasons: [] };
  const parts = jstParts(now), quiet = Number(parts.hour) >= 23 || Number(parts.hour) < 7;
  const provisionalDeadline = deadlineAt || new Date(`${parts.year}-${parts.month}-${parts.day}T15:00:00+09:00`).toISOString();
  const reasons = deadlineAt ? [] : ['当日15:00 JSTを仮の期限にします'];
  if (quiet || !presentedAt) return { action: 'none', provisionalDeadline, reasons: [...reasons, ...(quiet ? ['23:00〜07:00 JSTは通知しません'] : [])] };
  const elapsed = (Date.parse(now) - Date.parse(presentedAt)) / 60000;
  if (elapsed >= 60 && !posts.some(p => (p.action || p.stage || p) === 'kim-inbox')) return { action: 'kim-inbox', provisionalDeadline, reasons };
  if (elapsed >= 30 && !posts.some(p => (p.action || p.stage || p) === 'repost' && (!p.at || Date.parse(p.at) >= Date.parse(presentedAt) + 30 * 60000))) return { action: 'repost', provisionalDeadline, reasons };
  return { action: 'none', provisionalDeadline, reasons };
}
