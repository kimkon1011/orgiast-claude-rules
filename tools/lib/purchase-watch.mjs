import { createHash } from 'node:crypto';

const hour = 3600000;
const ms = value => typeof value === 'string' ? Date.parse(value) : +value;
const iso = value => new Date(value).toISOString();
export const jst = value => iso(ms(value) + 9 * hour).slice(0, 16).replace('T', ' ');
const split = text => text.match(/[^。！？!?\n]+[。！？!?]*/g)?.map(s => s.trim()).filter(Boolean) ?? [];
const model = /\b[A-Z]{1,4}-?[A-Z]?\d{3,4}[A-Z]{0,3}(?:-\d+)?\b/g;
const number = /(?:注文番号|注文ID|取引ID|取引番号|受注番号|オーダー番号)[^0-9A-Za-z]{0,8}([0-9A-Za-z][0-9A-Za-z-]{6,})/;
const completed = /購入が完了|注文が確定|注文を確定|注文しました|購入しました|注文できました/;
const pending = config => new RegExp([config.notOrdered].flat().join('|'));

export function plainText(html) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(html ?? '').replace(/<\/?(?:p|div|li)\b[^>]*>/gi, '\n\n').replace(/<br\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(\w+|#\d+|#x[\da-f]+);/gi, (raw, key) => {
      const n = Number(key.slice(1).replace(/^x/i, '0x'));
      return key.startsWith('#') && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entities[key] ?? raw;
    }).trim();
}

const isModel = value => /^[A-Z]{1,4}-?[A-Z]?\d{3,4}[A-Z]{0,3}(?:-\d+)?$/.test(value);
function sameItem(a,b) {
  if (a === b) return true;
  if (!isModel(a) || !isModel(b)) return false;
  if (a.length > b.length) [a,b] = [b,a];
  return b.startsWith(a) && /^[A-Z]{1,2}$/.test(b.slice(a.length));
}

function mentions(sentence, config) {
  let words = [...sentence.matchAll(new RegExp(config.itemWords.join('|'), 'gi'))].map(match => {
    const [word] = match;
    return {
      end: match.index + word.length,
      item: word.replace(/^(プリンタ|ブロワ|モニタ)ー?$/, '$1ー').replace(/^ssd$/i, 'SSD').replace(/^chromebook$/i, 'Chromebook'),
      codes: []
    };
  });
  const capacity = w => w.item === 'SSD' || w.item === 'メモリ';
  if (/\d+ ?[GT]B/i.test(sentence) && words.some(w => w.item !== words[0].item)) words = words.filter(w => !capacity(w));
  const masked = sentence.replace(new RegExp(number,'g'), s => ' '.repeat(s.length));
  const codes = [...masked.matchAll(model)].filter(([code]) => !/^SSD\d+[GT]B$/.test(code) && !config.modelStop.some(p => code.startsWith(p)));
  for (const match of codes) {
    const word = words.findLast(w => w.end <= match.index);
    if (!word) continue;
    const gap = sentence.slice(word.end, match.index);
    if (Array.from(gap).length <= 20 && !/[、と]/.test(gap)) word.codes.push(match[0]);
  }
  return { words, codes: codes.map(m => m[0]) };
}

export function extractItems(sentence, config) {
  const {words,codes} = mentions(sentence,config);
  return [...new Set([...words.map(w => w.item), ...codes])];
}

export function resolveDeadline(text, ts) {
  return deadlineIn(split(plainText(text)),ts);
}

function deadlineIn(sentences,ts) {
  const today = jst(ts).slice(0, 10).split('-').map(Number);
  for (const s of sentences) {
    if (!/販売期間|セール|価格|販売|注文|売り切り/.test(s)) continue;
    const times = /(?:(?:(\d{4})年)?(\d{1,2})[月/](\d{1,2})日?|本日)?\s*(\d{1,2})[:：時](\d{2})分?/dg;
    for (const match of s.matchAll(times)) {
      const start = match.indices[4][0], end = match.indices[0][1];
      // A Unicode code point occupies at most two UTF-16 units.
      const before = Array.from(s.slice(Math.max(0,start-30),start)).slice(-15).join('');
      const after = Array.from(s.slice(end,end+30)).slice(0,15).join('');
      const cue = /締切|締め切り|期限|終了|終わ|過ぎ/;
      if (!/^.{0,9}まで/u.test(after) && !cue.test(before) && !cue.test(after)) continue;
      const [y, m, d, h, min] = match.slice(1).map((v, i) => Number(v ?? today[i]));
      const at = iso(Date.UTC(y, m - 1, d, h - 9, min));
      const local = new Date(ms(at) + 9 * hour);
      if (local.getUTCMonth() + 1 !== m || local.getUTCDate() !== d || h > 23 || min > 59) continue;
      const suffix = after.match(/^\s*まで/)?.[0] ?? '';
      return { at, text: match[0].trim() + suffix, ...(/終わ|終了|過ぎ/.test(before+' '+after) && { ended: true }) };
    }
  }
  return null;
}

function barriers(s) {
  const types = [];
  if (/ログイン|サインイン|パスワード/.test(s) && /止ま|待ち|できません|効きません/.test(s)) types.push('login');
  if (/カード/.test(s) && /入力/.test(s) && /お願い|引き継|待ち|止ま|ください/.test(s)) types.push('card');
  if (/アクセスが集中|混雑|開けません|表示できません/.test(s)) types.push('access');
  if (/ロック|凍結/.test(s) && /アカウント/.test(s) && !/心配はありません|されていません/.test(s)) types.push('locked');
  if (/個人用の?アカウント/.test(s) && !/使っていません|使っていない|使用していません/.test(s)) types.push('account');
  if (/販売期間.*(終わ|終了|過ぎ)|売り切れ|在庫切れ|在庫なし/.test(s)) types.push('gone');
  return types;
}

const needsInput = s => /引き継いで/.test(s) || (/パスワード/.test(s) && /入力/.test(s) && /お願い|ください|いただ/.test(s));
function affirmative(s, pattern) {
  const match = s.match(pattern);
  if (!match || /[?？]/.test(s)) return false;
  const tail = s.slice(match.index + match[0].length).split(/[、,（(]/)[0];
  const conditional = /^ら|たら|なら|場合|れば|たとき|た時|かどうか|かも|でしょうか|^か|ましたか|たか[。！!]?$/;
  const indirect = /ようです|との連絡|そうだ|そうです|らしい|とのこと|と聞|と言|と報告|との話/;
  const future = /予定|見込|つもり|してください|します|する|したい|してから|しよう|次第/;
  const negative = /ません|いない|なかった|ではない|じゃない|できない|しておらず|せず|しない|できず|できていな|していな/;
  return ![conditional, indirect, future, negative].some(re => re.test(tail));
}

const purchase = /取引ID|取引番号|受注番号|オーダー番号|購入|注文|発注|カート|支払|カード|販売|在庫|楽天|Amazon|ヤフー|ショップ|店舗|届け先|お届け/i;
const paragraphBreak = /\n(?:[ \t　]*\n)+|\n(?=[ \t　]*(?:[-*+]\s|[・●○■◆▶①-⑳]|[0-9０-９]+[.)．）]\s*|[（(]\d+[）)]))/;
function requested(s) {
  if (!/購入|注文|発注|買っ|買う|手配/.test(s) || /しないで|しなくて|してくれた|しましたか|してほしくない/.test(s)) return false;
  if (/リストアップ|調べて|確認して|見積|比較/.test(s)) {
    const execution = /(?:購入|注文|発注|手配)(?:作業|手続き)?(?:を|も|まで|は)?\s*(?:して|お願い|おねがい|頼|進めて|ください)|買って/g;
    return [...s.matchAll(execution)].some(m => !/^(?:よいか|いいか|良いか|いるか|あるか|もいいか|もよいか|いたか|ないか|いないか|くれたか|ほしいか|できるか)/.test(s.slice(m.index+m[0].length)));
  }
  return /進めて|お願い|おねがい|頼|買って|くれ|して(?!い(?:る|ます|ない)|た)/.test(s);
}

const pastPending = /未(?:購入|注文)(?:だった|でした|であった|のままでした)|(?:注文(?:自体)?|購入)(?:が|は)?(?:まだ)?(?:完了|確定|成立)して(?:い?ませんでした|いなかった)/g;

function received(s) {
  const receipt = /届きました|届いた|受け取りました/;
  if (!affirmative(s,receipt)) return false;
  if (/届いていない|届いていません|届かなかった|受け取っていない|聞いた|聞きました|によると|との|らしい|そうで|ようで|わけで|訳で|という|かどうか|と聞|と報告|と連絡/.test(s)) return false;
  // A preceding completed action can mention a photo, but the receipt must concern the item.
  const subject = s.split(/(?:確認し|見て|確認して)[、,]/).find(t => receipt.test(t));
  if (/写真|画像|メッセージ|返信|書類|書面|メール|通知|領収書|請求書|納品書|見積書|伝票|資料/.test(subject)) return false;
  return /(?:届きました|届いた|受け取りました)(?:よね?|ね|ので|ため|[、,。！!\s]|$)/.test(subject);
}

const unknown = '品目未特定';
const promise = /注文番号が(?:取れ|出|届い|確認でき).*?たら.*?(?:報告|お知らせ|連絡|書き)|(?:注文|発注|購入)を?(?:実行中|進めています|開始しました|再開)/;
const failure = /注文は(?:成立|完了|確定)していない|注文が(?:通って|入って)いない|注文確認メールが(?:存在しない|届いていない|ない|見当たらない)/;
const approval = /^(?:(?:はい|了解|承認|では|それでは|これで|それで|これを|それを|このまま|そのまま|この内容で|上記で|今すぐ|早速|お願いします)[、。,\s]*)*(?:発注する|注文する|購入する|発注して(?:ください)?)[。！!\s]*$/;

const assignment = s => /発注/.test(s) && /(?:[0-9０-９]+号?|\bPC|\bAI|担当者?)\s*(?:へ|に).*発注|\bPR\b|指示|ルール|タスク|調査|作業/i.test(s);
const inquiry = /(?:購入|注文|発注|手配)(?:状況|済み?|した[かの？?]|予定|履歴|確認|番号|してくれた|しましたか)|どうなった/;
const unbought = /買ってないんじゃない/;

function author(m, config, text = '') {
  if (!m.fromKim) return m;
  const head = Array.from(text.slice(0,400)).slice(0,200).join('');
  const names = [...config.aiNames,'AI'];
  const delegated = /AIが代理で送信/i.test(head) || names.some(name => head.includes(name+'経由')) ||
    [...head.matchAll(/[（(][^（）()\n]*\d[^（）()\n]*・([^（）()\n]+)から[）)]/g)].some(([,name]) => names.includes(name));
  return delegated ? {...m,fromKim:false,ai:true} : m;
}

function genericItems(s, config) {
  const pattern = /(?:^|[、。・（）：\s])([^、。・（）：\s]{2,40})(?:（[^（）]*）)?(?:を|の|は)(?:追加|再|もう)?(?:購入|注文|発注|どうなった|買ってないんじゃない)/gu;
  const items = new Set();
  let unspecified = false;
  for (const [,item] of s.matchAll(pattern)) {
    if (/^[^\p{L}\p{N}]|で|など|着|新品|中古|[0-9０-９](?:[-－./年月日〜～]|週間|日間|か月)/u.test(item) ||
        config.genericStopSites?.some(site => item.toLowerCase().includes(site.toLowerCase()))) {
      unspecified = true;
      continue;
    }
    if (Array.from(item).length > 20 || config.genericStop?.includes(item) || /^[\d０-９,，.]+$|(?:る|した|して|ます|たい|った|ったら|買う|頼む|ない|進めて|お願いして)$/.test(item)) continue;
    if (!/^[0-9０-９]+(?:台|個|件|つ)目$/.test(item)) items.add(item);
  }
  return {items:[...items].map(item => ({item,codes:[]})),unspecified};
}

// Persist facts for long messages so truncating the preview cannot join unrelated paragraphs.
function analyze(m, config, text = plainText(m.text)) {
  const blocks = text.replace(/\r\n?/g,'\n').split(paragraphBreak).filter(s => s.trim());
  const incomplete = pending(config);
  const approvalWait = config.approvalWait && new RegExp(config.approvalWait);
  const itemWord = new RegExp(config.itemWords.join('|'),'i');
  const promising = !number.test(text) && promise.test(text);
  const approved = m.fromKim && Array.from(text).length <= 30 && approval.test(text);
  const foreign = config.otherProjects.find(p => text.includes(p));
  const parts = blocks.flatMap((block, para) => {
    const explicit = config.projects.find(p => block.includes(p));
    const other = explicit ? undefined : config.otherProjects.find(p => block.includes(p)) ?? foreign;
    const sentences = split(block).filter(s => !assignment(s));
    const wait = itemWord.test(block) && approvalWait?.exec(sentences.join(' '));
    const blocksOrder = s => incomplete.test(s) || /入力待ち|止まって/.test(s);
    const blocked = sentences.some(blocksOrder);
    const rows = sentences.map(s => {
      const units = [...s.matchAll(/([0-9０-９]+)(?:台|個|件|つ)目/g)];
      const ordinal = u => Number(u[1].normalize('NFKC'));
      const claimAt = s.search(completed);
      const claimUnit = units.findLast(u => u.index < claimAt) ?? units[0];
      const {words,codes} = mentions(s,config);
      let subjects = words.length ? words.map(({item,codes}) => ({item,codes})) : codes.map(item => ({item,codes:[]}));
      const asking = inquiry.test(s);
      const forgot = unbought.test(s);
      const request = m.fromKim && !asking && (requested(s) || approved || /(?:を|の)(?:追加|再)?(?:購入|注文|発注)する[。！!]*$/.test(s));
      const claim = affirmative(s,completed);
      // Reuse the same literal name on a later receipt, without opening a case from it.
      const terse = m.fromKim && !asking && /を(?:注文|購入|発注)[。！!]*$/.test(s);
      const {items:generic,unspecified} = !subjects.length && (request || promising || claim || asking || forgot || terse)
        ? genericItems(s,config) : {items:[]};
      if (generic.length) subjects = generic;
      const walls = barriers(s), input = needsInput(s);
      const deadline = /\d[:：時]/.test(s) && deadlineIn([s],m.ts);
      const orders = [...s.matchAll(new RegExp(number,'g'))].map(m => m[1]);
      return { para, subjects, other, explicit, blocked,
        ...(blocksOrder(s) && { blocksOrder:true }),
        ...(units.length && { units:units.map(ordinal), claimUnit:claim && ordinal(claimUnit) }),
        ...(/準備|承認|これから|続けて|次に/.test(s) && { preparing:true }),
        cancel: m.fromKim && /やめ|中止|不要|見送|キャンセル|取り止め|現場で買|現地で買|こちらで買/.test(s)
          && !/[?？]|しない|しません|やめない|やめません|ではない|しなくて/.test(s),
        request, unnamedRequest: (request && forgot) || (unspecified && (request || terse)),
        followUp: !m.ai && (asking || forgot), generic: !!generic.length, promised: promising && promise.test(s),
        failed: failure.test(s) && !/[?？]|いないか|ない場合|ないとは限らない/.test(s),
        incomplete: incomplete.test(s.replace(pastPending,'')),
        walls, input, ping: asking || forgot || /届|進捗|まだ|いつ|いかが/.test(s), deadline,
        ...((walls.length || input || deadline) && {quote:Array.from(s).slice(0,60).join('')}),
        prices: [...s.matchAll(/([\d,]{4,})円/g)].map(([,v]) => Number(v.replaceAll(',',''))).filter(Boolean),
        claim, orders,
        delivered: received(s) };
    });
    if (wait) {
      let offset = 0;
      const row = rows[sentences.findIndex(s => (offset += s.length + 1) > wait.index)];
      row.input = row.incomplete = row.approvalWait = true;
      row.quote = Array.from(wait[0]).slice(0,60).join('');
      for (const r of rows) r.blocked = true;
    }
    return rows;
  });
  return { parts, approved, paragraphCount: blocks.length, purchaseContext: purchase.test(text),
    excerpt: Array.from(text).slice(0,40).join(''), project: config.projects.find(p => text.includes(p)) };
}

export function candidateMessage(m, config) {
  const text = plainText(m.text);
  m = author(m,config,text);
  const facts = analyze(m,config,text);
  if (!facts.approved && !facts.parts.some(p => p.unnamedRequest || p.followUp || p.promised || p.failed || p.subjects.length || p.walls.length || p.input || p.claim || p.orders.length || p.deadline)) return null;
  const chars = Array.from(text);
  return { ...m, text: chars.slice(0,200).join(''), sender: config.aiNames.includes(m.sender) ? m.sender : '',
    ...(chars.length > 200 && { facts }) };
}

export function candidateText(text, config) {
  return candidateMessage({text,ts:0},config)?.text ?? '';
}

function newCase(m, project, item, index) {
  const id = createHash('sha256').update(JSON.stringify([m.chatID, m.id, item, index])).digest('hex').slice(0, 20);
  return { id, project, item, aliases: [], status: 'open', openedAt: m.ts, lastAt: m.ts, chatID: m.chatID,
    evidence: [], walls: [], humanInput: [], pings: [], deadlines: [], prices: [], claimsWithoutNumber: [] };
}

const compatible = (a,b) => !a || !b || a === b;
const names = c => [c.baseItem ?? c.item,...c.aliases];
const has = (c,item) => names(c).some(n => sameItem(n,item));
const activity = c => c.activity ??= { [c.chatID]: { last: c.lastAt, item: c.lastItemAt ?? c.lastAt } };

function merge(a,b) {
  a.mergedIds = [...new Set([...(a.mergedIds ?? []),b.id,...(b.mergedIds ?? [])])];
  a.project ??= b.project;
  if (b.unitHistory) (a.unitHistory ??= []).push(...b.unitHistory);
  for (const key of ['promised','failed','numberReported']) {
    if (b[key] && (!a[key] || ms(b[key].at) < ms(a[key].at))) a[key] = b[key];
  }
  if (isModel(a.item) && !isModel(b.item)) [a.item,b.item] = [b.item,a.item];
  a.aliases = [...new Set([...a.aliases,...names(b)])].filter(n => n !== a.item && isModel(n));
  for (const key of ['evidence','walls','humanInput','pings','deadlines','prices','claimsWithoutNumber']) {
    const sorted = [...a[key],...b[key]].sort((x,y) => ms(x.at)-ms(y.at));
    a[key] = [...new Map(sorted.map(x => [JSON.stringify(x),x])).values()];
  }
  for (const [chat,t] of Object.entries(activity(b))) {
    const old = activity(a)[chat];
    if (!old) activity(a)[chat] = t;
    else for (const k of ['last','item']) if (ms(t[k]) > ms(old[k])) old[k] = t[k];
  }
}

export function createReducer(config, initial = []) {
  const cases = structuredClone(initial);
  const requestOnly = new Set(config.requestOnlyItems);
  const possibleItem = new RegExp(config.itemWords.join('|'),'i');
  const possibleModel = new RegExp(model.source);
  const earlyUnits = [];
  function push(m) {
    const text = m.facts ? m.text : plainText(m.text);
    if (!m.facts && !possibleItem.test(text) && !possibleModel.test(text) && !purchase.test(text) && !/どうなった|買って/.test(text)) return;
    m = author(m,config,text);
    const ai = m.ai ?? (!m.fromKim && config.aiNames.some(n => m.sender === n || m.chatName?.includes(n)));
    const { parts, approved, paragraphCount, purchaseContext, excerpt, project: mentioned } = m.facts ?? analyze(m,config,text);
    const project = config.projects.find(p => m.chatName?.includes(p)) ?? mentioned ?? null;
    const targets = new Map();
    // Older saved long messages only retained sentence-level incompletion.
    const blocked = new Set(parts.filter(p => p.blocked ?? p.incomplete).map(p => p.para));
    const first = parts.findIndex(p => p.subjects.length);
    // Assign leading sentences to the first item in their own paragraph.
    const subjects = new Map();
    parts.forEach((p,i) => {
      if (p.subjects.length && !subjects.has(p.para)) subjects.set(p.para,i);
    });
    const owner = [];
    for (const [i,p] of parts.entries()) {
      if (p.subjects.length) subjects.set(p.para,i);
      owner.push(subjects.get(p.para));
    }
    // Keep ordinals local to the item that owns the sentence.
    const cutoff = ms(m.ts) - 14 * 24 * hour;
    while (earlyUnits.length && ms(earlyUnits[0].at) < cutoff) earlyUnits.shift();
    const unitFacts = new Map();
    for (const [i,p] of parts.entries()) {
      const key = owner[i];
      if (!p.units || parts[key]?.subjects.length > 1) continue;
      const list = unitFacts.get(key) ?? [];
      const preparing = p.preparing || parts.some((q,j) => owner[j] === key && !q.units && q.preparing);
      for (const unit of p.units) list.push({unit, preparing, at:m.ts, id:m.id, chatID:m.chatID});
      unitFacts.set(key,list);
    }
    // Attribute each promise to its paragraph before considering other paragraphs.
    const promised = new Set();
    const explicitItem = parts.findIndex(q => q.subjects.length && !q.generic);
    if (ai) for (const [i,p] of parts.entries()) {
      if (!p.promised) continue;
      const local = owner[i];
      if (local !== undefined && !parts[local].generic) promised.add(local);
      else promised.add(explicitItem >= 0 ? explicitItem : local ?? first);
    }
    const failed = ai && parts.some(p => p.failed);
    const numberedReport = ai && parts.some(p => p.orders?.length || p.order);
    const completion = numberedReport && parts.some(p => p.claim);
    const room = cases.filter(c => c.status === 'open' && activity(c)[m.chatID]);
    const available = c => compatible(project,c.project) && !parts.some(p => p.other && p.other !== c.project);
    const unresolved = room.filter(c => c.item === unknown && !c.interrupted && available(c));
    const outstanding = room.filter(c => c.promised && !c.interrupted && available(c));
    const pendingApproval = unresolved.findLast(c => c.approval && ms(m.ts)-ms(c.openedAt) <= hour);
    const recentUnknown = room.filter(c => c.item === unknown && available(c))
      .sort((a,b) => ms(activity(b)[m.chatID].last)-ms(activity(a)[m.chatID].last))[0];
    const age = recentUnknown ? ms(m.ts)-ms(activity(recentUnknown)[m.chatID].last) : Infinity;
    const identify = ai && first >= 0 && (promised.size && age <= hour ? recentUnknown :
      pendingApproval ?? (completion && unresolved.length === 1 && unresolved[0]));
    const identifyAt = promised.values().next().value ?? first;
    for (const [i,p] of parts.entries()) {
      const group = p.other ?? p.explicit ?? project;
      const belongs = candidate => (p.other || config.otherProjects.includes(candidate))
        ? candidate === group : compatible(group,candidate);
      for (const {item,codes} of p.subjects) {
        const canOpen = (m.fromKim && p.request) || promised.has(i) || (ai && (
          requestOnly.has(item)
            ? parts.some((q,j) => owner[j] === i && q.approvalWait)
            : parts.slice(Math.max(0,i-2),i+3).some(q =>
              q.para === p.para && q.other === p.other && q.incomplete) ||
              parts.some(q => q.para === p.para && q.approvalWait)
        ));
        if ((!requestOnly.has(item) || canOpen || completion) && identify && identify.item === unknown && i === identifyAt && belongs(identify.project) &&
            (promised.size || pendingApproval || !room.some(c => c !== identify && has(c,item) && belongs(c.project)))) {
          identify.item = item;
          delete identify.interrupted;
          delete identify.label;
          delete identify.approval;
        }
        const facts = unitFacts.get(i) ?? [];
        const matching = cases.filter(c => c.status === 'open' && belongs(c.project) &&
          (!c.unit || (c.chatID === m.chatID && (!facts.length || facts.some(f => f.unit === c.unit)))) &&
          (has(c,item) || (isModel(c.item) && codes.some(code => has(c,code)))));
        let c = matching.sort((a,b) => ms(b.lastAt)-ms(a.lastAt))[0];
        if (!c && !(m.fromKim && p.cancel) && canOpen) {
          c = newCase(m,group,item,i);
          cases.push(c);
        }
        if (!c) {
          for (const f of facts) earlyUnits.push({...f,item,group});
          continue;
        }
        for (let j = earlyUnits.length-1; j >= 0; j--) {
          const f = earlyUnits[j];
          if (f.chatID === m.chatID && belongs(f.group) && has(c,f.item)) {
            (c.unitHistory ??= []).push(f);
            earlyUnits.splice(j,1);
          }
        }
        c.project ??= group;
        if (!c.unit && !isModel(item) && isModel(c.item)) {
          c.aliases.push(c.item);
          c.item = item;
        }
        for (const code of codes) if (!c.aliases.includes(code)) c.aliases.push(code);
        // A newly learned code may connect several previously independent histories.
        let other;
        while ((other = cases.find(b => b !== c && b.unit === c.unit && b.status === 'open' && belongs(b.project) && compatible(c.project,b.project) &&
          (isModel(c.item) || isModel(b.item) || c.item === b.item) && names(b).some(n => has(c,n))))) {
          if (ms(other.openedAt) < ms(c.openedAt) ||
              (ms(other.openedAt) === ms(c.openedAt) && cases.indexOf(other) < cases.indexOf(c))) [c,other] = [other,c];
          merge(c,other);
          cases.splice(cases.indexOf(other),1);
          targets.set(c,[...(targets.get(c) ?? []),...(targets.get(other) ?? [])]);
          targets.delete(other);
        }
        if (!targets.has(c)) targets.set(c,[]);
        targets.get(c).push(i);
      }
    }
    const unnamedRequest = m.fromKim && (approved || parts.some(p => p.unnamedRequest && !p.cancel));
    const followUp = !ai && parts.some(p => p.followUp);
    if (first < 0 && (unnamedRequest || followUp || (ai && purchaseContext))) {
      const recent = room.filter(c => ms(m.ts)-ms(activity(c)[m.chatID].last) <= hour);
      let c = recent.length === 1 && available(recent[0]) ? recent[0] : null;
      if (followUp && room.length === 1 && available(room[0])) {
        c = room[0];
      } else if (unnamedRequest || promised.size) {
        if (age <= 24*hour) c = recentUnknown;
        else if (unnamedRequest || !c) {
          c = newCase(m,project,unknown,0);
          c.label = excerpt;
          cases.push(c);
        }
        if (approved) c.approval = true;
      } else if (followUp) {
        c = null;
      } else if (completion && unresolved.length === 1) {
        c = unresolved[0];
      } else if ((failed || numberedReport) && !c && outstanding.length === 1) {
        c = outstanding[0];
      } else if (failed && room.length === 1 && available(room[0])) {
        c = room[0];
      } else if (c && !failed && !(numberedReport && c.promised) && ms(m.ts)-ms(activity(c)[m.chatID].item) > hour) c = null;
      if (c && !(completion && c.interrupted)) targets.set(c,[]);
    }
    for (const c of unresolved) {
      if (c.item === unknown && [...targets.keys()].some(other => other !== c)) c.interrupted = true;
    }
    // Count all claims, including items that have no open case.
    const claimed = new Set(parts.flatMap((p,i) => p.claim ?
      (parts[owner[i]]?.subjects ?? []).map(t => t.item) : []));
    const numbered = parts.flatMap((p,i) => (p.orders ?? (p.order ? [p.order] : [])).map(value => ({p,i,value})));
    const unique = claimed.size === 1 && numbered.length === 1;
    // Prefer a claim in the number's paragraph, then the preceding paragraph
    // (the common heading + list layout), then the following one.
    for (const entry of numbered) {
      const {p,i} = entry;
      if (unique) continue;
      for (const para of [p.para,p.para-1,p.para+1]) {
        const candidates = parts.filter((q,j) => q.claim && q.para === para &&
          (owner[i] === undefined || owner[i] === owner[j]));
        if (candidates.length) {
          entry.claim = candidates.at(para > p.para ? 0 : -1);
          break;
        }
      }
    }
    for (const [c,indices] of targets) {
      const matches = indices.map(i => parts[i]);
      const whole = !matches.length || (paragraphCount <= 3 && targets.size === 1 &&
        parts.every(p => p.subjects.every(t => has(c,t.item))));
      const relevant = parts.filter((p,i) => (!p.other || p.other === c.project) && (!p.explicit || p.explicit === c.project) &&
        (whole || indices.includes(owner[i])));
      const signal = { at:m.ts, id:m.id };
      const keys = new Set(indices);
      if (whole) keys.add(undefined);
      const facts = [...keys].flatMap(i => unitFacts.get(i) ?? []);
      if (facts.length || c.unitHistory) {
        c.unitHistory = [...(c.unitHistory ?? []),...facts].filter(f => ms(f.at) >= cutoff);
      }
      const historyHere = (c.unitHistory ?? []).filter(f => f.chatID === m.chatID);
      const eligible = p => !c.unit || !p.claimUnit || p.claimUnit === c.unit;
      // A pending sibling must not veto an explicitly numbered, distinct unit.
      const blockedHere = new Set(blocked);
      for (const p of relevant) {
        if (!p.claim || !p.claimUnit || !eligible(p)) continue;
        const pendingRows = parts.filter(q => q.para === p.para && (q.blocksOrder || q.approvalWait));
        if (pendingRows.length && pendingRows.every(q => relevant.includes(q) && q.units?.length &&
            q.units.some(n => n !== p.claimUnit && facts.some(f => f.unit === n && f.preparing)) &&
            (!q.units.includes(p.claimUnit) || (q === p && q.approvalWait && !q.blocksOrder))) &&
            !parts.some(q => q.para === p.para && q.failed)) blockedHere.delete(p.para);
      }
      const promisedHere = promised.has(-1) || indices.some(i => promised.has(i));
      const failedHere = failed && relevant.some(p => p.failed);
      if (promisedHere) c.promised ??= signal;
      if (failedHere) c.failed ??= signal;
      // A number alone fulfills the promise, but existing completion rules still apply.
      const reported = numberedReport && c.promised && relevant.some(p => !blockedHere.has(p.para) && (p.orders?.length || p.order));
      if (reported) c.numberReported ??= signal;
      const before = c.walls.length + c.deadlines.length + c.humanInput.length;
      if (ai) {
        const seen = new Set();
        for (const {walls,quote} of relevant) for (const type of walls) {
          if (!seen.has(type)) c.walls.push({ ...signal,type,quote });
          seen.add(type);
        }
        const wait = relevant.find(p => p.input || p.walls.includes('card'));
        if (wait) c.humanInput.push({...signal,quote:wait.quote});
      }
      for (const {deadline,quote} of relevant) if (deadline) c.deadlines.push({ ...signal,deadline,quote });
      const ping = !ai && c.evidence.length > 0 && (matches.length ? matches.some(p => p.ping) : followUp);
      if (ping) c.pings.push(signal);
      if (matches.length) {
        for (const value of relevant.flatMap(p => p.prices)) {
          const price = { ...signal,value };
          if (c.prices.length < 2) c.prices.push(price);
          else c.prices[c.prices.length-1] = price;
        }
      }
      const claims = relevant.filter(p => p.claim && eligible(p) && !blockedHere.has(p.para));
      const entry = numbered.find(({p,i,claim}) => !blockedHere.has(p.para) && (!p.other || p.other === c.project) &&
        (!p.explicit || p.explicit === c.project) && (owner[i] === undefined || indices.includes(owner[i])) &&
        (unique ? claims.length : claims.includes(claim)));
      const order = entry?.value;
      const clear = matches.filter(p => !blocked.has(p.para));
      const orderSubject = matches.some(p => !blockedHere.has(p.para));
      if (m.fromKim && clear.some(p => p.cancel)) c.status = 'cancelled';
      else if (!ai && clear.some(p => p.delivered)) c.status = 'delivered';
      else if (order && (orderSubject || (!matches.length && (c.item === unknown || ms(m.ts)-ms(c.lastAt) <= hour/2)))) {
        c.status = 'ordered';
        c.orderNumber = order;
        const done = (entry.claim ?? claims[0]).claimUnit;
        if (done) for (const unit of new Set(historyHere.filter(f => f.preparing).map(f => f.unit))) {
          if (unit === done) continue;
          const baseItem = c.baseItem ?? c.item;
          const item = baseItem + ' ' + unit + '台目';
          if (cases.some(b => b.status === 'open' && b.chatID === m.chatID && compatible(b.project,c.project) && b.item === item)) continue;
          const mentions = historyHere.filter(f => f.unit === unit).sort((a,b) => ms(a.at)-ms(b.at));
          const first = mentions[0];
          const next = newCase({...m,id:first.id,ts:first.at},c.project,item,0);
          Object.assign(next,{unit,baseItem,aliases:[...c.aliases],lastAt:m.ts});
          const ids = new Set(mentions.map(f => f.id));
          next.evidence = c.evidence.filter(e => ids.has(e.id));
          next.evidence.push({...signal,chatName:m.chatName ?? '',excerpt});
          next.humanInput = c.humanInput.filter(e => ids.has(e.id));
          c.humanInput = c.humanInput.filter(e => !ids.has(e.id));
          cases.push(next);
        }
      } else if (claims.length && !order) c.claimsWithoutNumber.push(signal);
      else if (!matches.length && !unnamedRequest && !ping && !promisedHere && !failedHere && !reported && before === c.walls.length + c.deadlines.length + c.humanInput.length) continue;
      const history = activity(c);
      history[m.chatID] = {last:m.ts,item:matches.length ? m.ts : history[m.chatID].item};
      c.chatID = m.chatID;
      c.lastAt = m.ts;
      c.evidence.push({...signal,chatName:m.chatName ?? '',excerpt});
    }
  }
  return {push,cases:() => cases};
}

export function reduceCases(messages, config, initial = []) {
  const reducer = createReducer(config,initial);
  for (const m of [...messages].sort((a,b) => ms(a.ts)-ms(b.ts))) reducer.push(m);
  return reducer.cases();
}

export function evaluateCase(c, now, config, pingOffset = 0) {
  if (c.status !== 'open') return [];
  const alerts = [];
  const add = (type, fields, suffix = '') => alerts.push({ type, key: c.id + ':' + type + suffix, ...fields });
  const triggers = [];
  function trigger(at, reason, quote) {
    if (ms(now) >= ms(at)) triggers.push({ at: iso(at), reason, quote });
  }
  trigger(ms(c.openedAt) + config.switchAfterHours * hour, `開始から${config.switchAfterHours}時間`);
  if (c.promised && !c.orderNumber && !c.numberReported) {
    const hours = config.promiseHours ?? 3;
    const due = ms(c.promised.at) + hours * hour;
    if (ms(now) >= due) {
      add('PROMISED',{at:c.promised.at,hours:Math.floor((ms(now)-ms(c.promised.at))/hour)});
      trigger(due, `番号の約束から${hours}時間`);
    }
  }
  if (c.failed) trigger(c.failed.at,'注文が成立していないと判明');
  if (c.humanInput.length) {
    const { at,quote } = c.humanInput[0];
    add('NOT_READY', { at, quote, reason: '人の入力が無いと終わらない買い方で始めている' });
    trigger(ms(at) + config.humanWaitHours * hour, `入力待ち${config.humanWaitHours}時間`,quote);
  }
  const labels = { login: 'ログイン', card: 'カード入力', locked: 'アカウントロック',
    access: 'アクセス障害', account: '個人用アカウント', gone: '販売終了・在庫切れ' };
  for (const type of new Set(c.walls.map(w => w.type))) {
    const walls = c.walls.filter(w => w.type === type);
    let last = -Infinity, count = 0;
    for (const { at,quote } of walls) {
      if (ms(at) - last < hour / 2) continue;
      last = ms(at);
      if (++count === config.sameWallCount) {
        trigger(at, `${labels[type]}で${count}回停止`,quote);
        break;
      }
    }
    if (['locked','gone'].includes(type)) trigger(walls[0].at, labels[type],walls[0].quote);
    if (type === 'account') add('ACCOUNT', { at: walls[0].at,quote:walls[0].quote });
  }
  if (triggers.length) {
    const quotes = new Set(triggers.map(t => t.quote).filter(Boolean));
    // A single new wall can justify an update even before it repeats.
    const latest = c.walls.at(-1);
    if (latest?.quote) quotes.add(latest.quote);
    add('SWITCH', { quotes:[...quotes], reasons:triggers.map(t => t.reason), dueAt:triggers.map(t => t.at).sort()[0] });
  }
  for (const [at, {deadline,quote}] of new Map(c.deadlines.map(d => [d.deadline.at, d]))) {
    const left = ms(at) - ms(now);
    if (left <= config.deadlineLeadHours * hour || deadline.ended) {
      add('DEADLINE', { at, quote, level: left <= 0 || deadline.ended ? 'passed' : 'near',
        switchBy: iso(ms(at) - Math.max(3 * hour, left * 0.2)) }, ':' + at);
    }
  }
  for (let i = pingOffset; i < c.pings.length; i++) {
    const p = c.pings[i];
    add('ASKED', p, ':' + p.id);
  }
  if (c.claimsWithoutNumber.length) add('CLAIM', c.claimsWithoutNumber.at(-1));
  return alerts;
}

function indexSent(state) {
  const index = new Map();
  for (const [key,sent] of Object.entries(state.sent ?? {})) {
    const [id,type] = key.split(':');
    if (!index.has(id)) index.set(id,[]);
    index.get(id).push({...sent,type,suffix:key.slice(id.length)});
  }
  return index;
}

export function recordNotification(plan,state,at) {
  state.sent ??= {};
  for (const alert of plan.alerts) {
    const previous = state.sent[alert.key];
    state.sent[alert.key] = {at,count:(alert.previousCount ?? 0)+1,level:alert.level,
      ...(previous?.at && {previousAt:previous.at})};
  }
}

function changedSince(c,at) {
  const since = ms(at);
  if (c.pings.length && ms(c.pings.at(-1).at) > since) return true;
  for (const [events,key] of [[c.walls,w => w.type],[c.deadlines,d => d.deadline.at]]) {
    const known = new Set();
    for (const event of events) {
      const value = key(event);
      if (known.has(value)) continue;
      if (ms(event.at) > since) return true;
      known.add(value);
    }
  }
  return false;
}

export function planNotifications(cases, state, now, config, {render = true} = {}) {
  const plans = [];
  const index = indexSent(state);
  const knownItem = new RegExp('^(?:'+config.itemWords.join('|')+')$','i');
  const local = jst(now);
  const night = local.slice(11,13) >= '23' || local.slice(11,13) < '07';
  for (const c of cases) {
    if (c.status !== 'open') continue;
    const history = [c.id,...(c.mergedIds ?? [])].flatMap(id => index.get(id) ?? []);
    const isToday = at => at && jst(at).slice(0,10) === local.slice(0,10);
    const today = history.filter(s => isToday(s.at));
    const count = new Set(today.flatMap(s => [s.at,s.previousAt]).filter(isToday)).size;
    if (count >= 2) continue;
    const asked = Math.max(-Infinity,...history.filter(s => s.type === 'ASKED' && s.at).map(s => ms(s.at)));
    const stale = ms(now) - ms(c.lastAt) > config.staleDays * 24 * hour;
    // Pings are chronological, including after a merge. Skip the suppressed prefix.
    const offset = asked === -Infinity ? 0 : c.pings.findLastIndex(p => ms(p.at)-asked <= 4*hour)+1;
    const candidates = stale ? [{ type: 'STALE', key: c.id + ':STALE', at: c.lastAt }] : evaluateCase(c, now, config, offset);
    const alerts = candidates.filter(a => {
      const deadline = a.type === 'DEADLINE';
      if (night && !(deadline && ms(a.at)-ms(now) <= 6*hour)) return false;
      if (a.type === 'ASKED' && ms(a.at)-asked <= 4*hour) return false;
      const passed = deadline && a.level === 'passed';
      if (count && !passed && today.some(s => s.type === a.type)) return false;
      const sent = history.filter(s => s.suffix === a.key.slice(c.id.length)).sort((a,b) => ms(b.at)-ms(a.at))[0];
      if (!sent) return true;
      a.previousCount = sent.count ?? 1;
      if (passed) return sent.level === 'near' || (!sent.level && ms(sent.at) < ms(a.at));
      if (a.type !== 'SWITCH') return false;
      const intervals = config.switchIntervalsHours ?? [24,24,48];
      if (!knownItem.test(c.item)) {
        // Old IDs can each have a sent record from before the merge.
        const repeats = history.filter(h => h.type === 'SWITCH').reduce((n,h) => n+(h.count ?? 1),0);
        if (repeats >= 2) return false;
        a.finalRepeat = true;
        return ms(now)-ms(sent.at) >= intervals[0]*hour;
      }
      const hours = intervals[a.previousCount-1];
      if (hours === undefined) {
        const last = Math.max(...history.filter(h => h.at).map(h => ms(h.at)));
        return changedSince(c,last);
      }
      a.finalRepeat = a.previousCount === intervals.length;
      return ms(now) - ms(sent.at) >= hours * hour;
    });
    if (alerts.length) plans.push({ case: c, alerts, recommendation: recommendation(c), ...(render && {text:renderAlert(alerts, c, now, config)}) });
  }
  return plans;
}

function fact(a) {
  switch (a.type) {
    case 'SWITCH': return `${jst(a.dueAt)} 切り替え条件に到達（${a.reasons.join('、')}）`;
    case 'DEADLINE': return `${jst(a.at)} 販売期限${a.level === 'passed' ? '超過・未注文' : '（' + jst(a.switchBy) + 'までに切り替え）'}`;
    case 'NOT_READY': return `${jst(a.at)} ${a.reason}`;
    case 'ASKED': return `${jst(a.at)} 進捗の問い合わせあり`;
    case 'PROMISED': return `${jst(a.at)} 『注文番号が取れたら報告』と書いてから${a.hours}時間、番号なし`;
    case 'CLAIM': return `${jst(a.at)} 完了の報告に注文番号なし`;
    case 'ACCOUNT': return `${jst(a.at)} 個人用アカウントへの言及あり`;
    case 'STALE': return `${jst(a.at)} 以降、動きなし。継続の要否を確認`;
  }
}

function recommendation(c) {
  const types = c.walls.map(w => w.type);
  return c.humanInput.length || types.some(t => ['login','locked','card'].includes(t)) ? 3
    : types.length && types.every(t => ['gone','access'].includes(t)) ? 1 : 2;
}

const completionRules = [
  '完了の条件: 注文番号とお届け予定日を実物（注文確認メールか注文履歴）で確かめて、このチャットに書く',
  '', '未注文のあいだ、頼んだ人へ「注文済み」「手配済み」と書かない'
];
const disclaimer = 'この道具は社外送信・購入・支払いを行いません。';

const sourceHint = '発言の本文は、このチャットの発言IDで確かめる';
const footer = quotes => ['',disclaimer,...(quotes ? [] : ['',sourceHint]),''];

export function renderBundle(plans, now, config, {quotes = true} = {}) {
  if (plans.length === 1) return renderAlert(plans[0].alerts,plans[0].case,now,config,{quotes});
  const sections = plans.map(({alerts,case:c},i) => '## '+(i+1)+'. '+renderAlert(alerts,c,now,config,{bundled:true,quotes}));
  return ['# 購入が止まっています（'+plans.length+'件）','',...sections,
    '## 共通の注意事項','',...completionRules,...footer(quotes)].join('\n');
}

export function renderAlert(alert, c, now, config, {bundled = false, quotes = true} = {}) {
  const alerts = [alert].flat();
  const elapsed = Math.floor((ms(now) - ms(c.openedAt)) / hour);
  const choice = recommendation(c);
  const options = ['人の入力なしで払える別の店（保存済みカード・承認済みウォレット・代金引換）で注文する',
    '購買依頼フォームで購買担当に頼む', '使う本人が現地か通販で買い、立替精算にする'];
  return [
    `【購入が止まっています】${c.project ?? '案件未指定'} ${c.item}${quotes && c.label ? `「${c.label}」` : ""}（注文番号なし・${Math.floor(elapsed / 24)}日${elapsed % 24}時間）`,
    '', '起きている事実（JST）', ...alerts.map(a =>
      '- ' + fact(a) + (a.finalRepeat ? '（これが最後の再掲）' : '') +
      (quotes ? a.quotes ?? [a.quote] : []).filter(Boolean).map(q => `「${q}」`).join('')),
    '', '買い方を替える（待たない）', ...options.map((s,i) => `${i+1}. ${s}`),
    `推奨: ${choice}. ${options[choice-1]}${choice === 3 ? '（使う人が社外・現場にいて急ぐとき最短）' : ''}`,
    '', `${config.requesterLabel ?? '依頼者'}へ聞くなら1回だけ: 「${options[choice-1]}」に切り替えてよいですか？（はい／いいえ）`,
    ...(bundled ? [] : ['',...completionRules]),
    ...(alerts.some(a => a.type === 'ASKED') ? ['最初の一文を「まだ注文できていません」にする'] : []),
    '', '根拠（JST）', ...c.evidence.slice(-6).map(e => `- ${jst(e.at)} ${e.chatName ?? ''} 発言ID ${e.id}` + (quotes ? ` 「${e.excerpt ?? ''}」` : '')),
    ...(bundled ? [''] : footer(quotes))
  ].join('\n');
}
