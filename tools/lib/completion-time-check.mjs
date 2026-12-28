import { plain } from './first-sentence-answer.mjs';
import { isOwnMessage } from './newer-inbound.mjs';

const groups = {
  pay: /振込|振り込|支払|送金|入金|返金|納付|精算/,
  submit: /提出|申請|届出|申込|申し込/,
  ship: /発送|出荷|納品|投函|郵送|配送/,
  cancel: /解約|取消|取り消|キャンセル/,
  book: /予約|手配|発注|注文/,
};
const fix = '証跡から実際の完了時刻を確かめて書く（node tools/evidence-time.mjs <証跡ファイル>）。連絡より後に完了したなら、その時刻をそのまま書く。時刻を作らない。分からなければ『本日◯時◯分の時点で完了を確認しました』と、確かめた時刻を書く';
const reminder = /(?:確認でき|届い|入っ|され)て(?:おり|い)ません|できていません|確認が取れません|まだ|未だ|いつ(?!も(?!ら)|でも)|至急|どうなって|(?:いただ|頂)けそう|\?/;
const after = /連絡を?(?:(?:いただいた|頂いた|受けた|もらった)(?:あと|後)|受けて|いただいてから|頂いてから)|連絡後/;
const before = /連絡(?:を?(?:いただく|頂く|受ける|もらう)|より|の)?前|連絡以前|連絡を?(?:いただいた|頂いた|受けた)時点で(?:は)?既に/;
const clean = text => plain(text).normalize('NFKC').replace(/「[^」]*」|『[^』]*』/g, '').replace(/(?<!\d) | (?!\d)/g, '');

function claims(sentence, action) {
  const start = sentence.search(action);
  if (start < 0) return false;
  // 完了報告に続く「のでご確認ください」は行為の依頼ではない。
  const part = sentence.slice(start).split(/(?<=ました|済みです|おります)(?:ので|、)/)[0];
  if (/ません|ていない|ておらず|できず|未完了|予定|ください|下さい|でしょうか|ましたか|たら|次第|ますか|ですか|\?|いただきました|頂きました|ありがとう/.test(part)) return false;
  if (/完了(?:を?(?:いた|致)?します|する|した場合|してから|を待)|済みなら/.test(part)) return false;
  // 「承認完了画面を添付しました」は、それ自体では完了報告にならない。
  const claim = part.replace(/(?:添付|送付|連絡|お願い|確認|案内|受領|拝見|認識|理解|承知|準備|検討)(?:を)?(?:いた|致)?(?:しました|しております)/g, '');
  return /完了(?!画面|通知|メール|の?スクリーンショット)|済み|済です|しました|込みました|払いました|(?:いた|致)しております/.test(claim);
}

function recent(messages, end) {
  let last = -Infinity;
  const rows = [];
  for (const m of messages || []) {
    const at = new Date(m.at ?? m.timestamp ?? m.sentAt ?? NaN).getTime();
    if (!(at <= end && end - at <= 72 * 3600000)) continue;
    if (isOwnMessage(m) || ['self', 'internal'].includes(m.party) || m.side === 'internal') last = Math.max(last, at);
    else {
      const text = clean(m.text || m.body);
      if (reminder.test(text)) rows.push({ at, text });
    }
  }
  return rows.filter(m => m.at > last).sort((a, b) => b.at - a.at);
}

const jst = 9 * 3600000;
// 受信・予定に付いた日付も除く。同じ文の別の時刻は照合に残す。
const datedClock = /(?<!\d)(?:(?:\d{4}[年/])?\d{1,2}(?:月|\/)\d{1,2}日?\s*)?(?:[01]?\d|2[0-3])(?:時(?!間)(?:[0-5]?\d分)?|:[0-5]\d)(?!\d)/g;
const contactTime = /^(?:の|に(?:いただいた|頂いた|受けた|もらった))ご?連絡/;
const scheduleTime = /^(?:から|に)?の?(?:打ち合わせ|打合せ|会議|開始|予定)/;

function timing(lines, now) {
  lines = lines.map(line => line.replace(datedClock, (clock, index) => {
    const rest = line.slice(index + clock.length);
    return contactTime.test(rest) || scheduleTime.test(rest) ? '' : clock;
  }));
  const today = new Date(now + jst);
  const year = today.getUTCFullYear(), month = today.getUTCMonth(), day = today.getUTCDate();
  const midnight = Date.UTC(year, month, day);
  let date = midnight;
  for (const line of lines) {
    const d = line.match(/(?<!\d)(?:(\d{4})[年/])?(\d{1,2})(?:月|\/)(\d{1,2})(?!\d)日?/);
    if (!d) continue;
    const candidate = Date.UTC(+(d[1] || year), d[2] - 1, +d[3]);
    if (new Date(candidate).getUTCMonth() === d[2] - 1 && +d[3] > 0) { date = candidate; break; }
  }
  for (const line of lines) {
    const t = line.match(/(?<!\d)([01]?\d|2[0-3])(?:時(?!間)(?:([0-5]?\d)分)?|:([0-5]\d))(?!\d|まで|以内|締切|が期限)/);
    if (t) return { known: true, at: date - jst + (+t[1] * 60 + Number(t[2] || t[3] || 0)) * 60000 };
  }
  return { known: Number.isFinite(date) && date !== midnight };
}

function evidence(line) {
  return /画面|スクリーンショット|控え|受付番号|明細|完了通知/.test(line)
    || (/添付/.test(line) && !/請求書|見積書/.test(line));
}

export function checkCompletionTime({ text, messages = [], now = Date.now() }) {
  const end = new Date(now).getTime();
  const lines = clean(text).split(/(?<=[。!?])|[\r\n]+/).filter(Boolean);
  const nudges = recent(messages, end);
  const hasEvidence = lines.some(evidence);
  const found = new Map();
  for (const [group, action] of Object.entries(groups)) {
    const nudge = nudges.find(m => action.test(m.text));
    lines.forEach((sentence, i) => {
      if (!claims(sentence, action)) return;
      const nearby = [sentence, lines[i - 1], lines[i + 1]].filter(Boolean);
      const { known, at } = timing(nearby, end);
      const add = (code, message, warning = false) => {
        if (!found.has(code)) found.set(code, { code, sentence, message, fix,
          ...(warning && { severity: 'warning' }), ...(nudge && { nudge }) });
      };
      if (nudge && at > nudge.at && nearby.some(s => before.test(s))) {
        add('COMPLETION_TIME_CONTRADICTS_NUDGE', '記載の完了時刻はご連絡より後です');
      } else if (!known && !nearby.some(s => after.test(s))) {
        if (nudge) add('COMPLETION_TIME_MISSING', '催促への完了報告に完了時刻がありません');
        else if (hasEvidence) add('EVIDENCE_TIME_MISSING', '証跡を示す完了報告に完了時刻がありません', group !== 'pay');
      }
    });
  }
  return [...found.values()];
}
