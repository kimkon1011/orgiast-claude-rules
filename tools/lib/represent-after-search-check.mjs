import { originalPlainText, splitItems } from './original-text-check.mjs';
import { checkApprovalFulltext } from './approval-fulltext-check.mjs';

const REPORT = /(?:調査し|検索し|照合し|調べ|確かめ|探し|差し戻され)(?:た|ました)(?!い|ら|場合|後に)|(?:調べ|確かめ)、[^。\n]+(?:でした|ました|判明)|確認した(?:結果|ところ)|(?:調査|確認|検索|照合|検査)の結果|当た(?:った|りました)|\d+\s*件中|ヒット|記録(?:が|は|も)?(?:なし|無し|ありません|見つかりません|見つからなかった)|【探した範囲】|(?:返事|返信|回答)を読(?:んだ|みました)/u;
const PRESENTED = /確認依頼|承認バッチ|承認待ち|文案|下書き|見積(?!書?の控え)|AW-|(?:台帳\s*)?#\d+|\bv[1-9]\b|社内確認|案[（(]/iu;
const HEADER = /【(?:出し直し|最新版|再提示)】|(?:出し直し|最新版)[：:]/u;
const REFLECTION = /【反映】[ \t]*[^【\s]/u;
const OLD_MARK = /差し替え済み|旧版|\d+時(?:\d+分)?の版は無効/u;
export const REPRESENT_REASON = '結果を反映して出し直し R-1691';
const LABEL = `【差し戻し・${REPRESENT_REASON}】`;

export const isFindingsReport = text => originalPlainText(text).normalize('NFKC').split(/[。!\n]/u)
  .some(sentence => !sentence.trimEnd().endsWith('?') && REPORT.test(sentence));
export const mentionsPresented = text => PRESENTED.test(originalPlainText(text).normalize('NFKC'));

function readBlock(text) {
  const heading = HEADER.exec(text);
  if (!heading) return null;
  const before = text.slice(0, heading.index).trimEnd();
  const rest = text.slice(heading.index + heading[0].length);
  const block = rest.split(/【(?!(?:反映|探した範囲|未確認の範囲)】)[^】\n]+】/u, 1)[0];
  const reflected = REFLECTION.test(block) || REFLECTION.test(before.split('\n').at(-1));
  // 調査の根拠URLや【反映】の文字数は最新版そのものに含めない。
  const body = block.replace(/【(?:反映|探した範囲|未確認の範囲)】[^\n]*/gu, '').trim();
  return { before, body, reflected };
}

function fullText(body) {
  // 共通検査が承認依頼として判定できるように、引用もフェンス形式にそろえる。
  const content = [];
  for (const match of body.matchAll(/```(?:[\w-]*[ \t]*\n)?([\s\S]*?)```|(?:^[ \t]*>[^\n]*(?:\n|$))+/gmu)) {
    const text = (match[1] ?? match[0].replace(/^[ \t]*>[ \t]?/gmu, '')).trim();
    if (text) content.push(text);
  }
  const inline = content.some(text => [...text.replace(/\s/gu, '')].length >= 80
    && checkApprovalFulltext('資料の承認\n```\n' + text + '\n```').ok);
  const linked = [...body.matchAll(/(?<![\w.-])https:\/\/(?:docs|drive)\.google\.com\/[^\s<>」）)]+/giu)]
    .some(([url]) => checkApprovalFulltext('資料の承認 ' + url).ok);
  return inline || linked;
}

function presentedCount(before) {
  // 「メールを16件検索」など、調査した資料の件数は依頼の件数ではない。
  for (const phrase of before.split(/[。、!?\n]/u)) {
    if (!mentionsPresented(phrase)) continue;
    for (const match of phrase.matchAll(/(\d+)\s*件/gu)) {
      const left = phrase.slice(0, match.index);
      const right = phrase.slice(match.index + match[0].length);
      if (/(?:メール|記録|検索結果|ヒット)(?:を|が|は|の|全|計|\s)*$/u.test(left)
        || /^\s*(?:の)?(?:メール|記録|ヒット|検索結果|検索した)/u.test(right)) continue;
      if (Number(match[1]) >= 2) return Number(match[1]);
    }
  }
  return 0;
}

export function checkRepresentAfterSearch(text) {
  const source = originalPlainText(String(text ?? '').replace(/<(https:\/\/[^<>\s]+)>/giu, '$1')).normalize('NFKC');
  const word = source.match(PRESENTED)?.[0];
  if (!word || !isFindingsReport(source)) return { ok: true, findings: [], skipped: true };
  const findings = [];
  const reject = (code, message) => findings.push({ code, severity: 'reject', message });
  const block = readBlock(source);
  if (!block) {
    reject('REPRESENT_MISSING', '調べた結果が、出した物（' + word + '）に関わっています。同じ返信の中に、結果を反映した最新版を【出し直し】として全文（文書は Google ドライブの全文URL）で入れてください（R-1691）');
    return { ok: false, findings };
  }
  if (!block.reflected) reject('REPRESENT_NO_REFLECTION', '最新版の冒頭に【反映】欄（何を調べたか／変わった点、無ければ『変更なし』と理由）を書いてください');
  if (!fullText(block.body)) reject('REPRESENT_POINTER_ONLY', '【出し直し】に最新版の全文を80字以上のコードブロックか引用で入れるか、文書のGoogle ドライブの全文URLを載せてください。');
  const count = presentedCount(block.before);
  if (count >= 2) {
    const excluded = /^[ \t>・-]*(?:残り\s*(\d+)\s*件\s*[:：]?\s*)?対象外\s*\([ \t]*[^\s()][^()\n]*\)/mu;
    const reason = block.body.match(excluded);
    const items = block.body.replace(excluded, '').replace(/^[ \t]*>[ \t]?/gmu, '').replace(/^[ \t]*```[\w-]*[ \t]*\n?/gmu, '');
    const shown = splitItems(items).length;
    if (shown < count && (!reason || (reason[1] && shown + Number(reason[1]) < count))) {
      reject('REPRESENT_ITEMS_DROPPED', '【出し直し】に' + count + '件すべてを載せるか、省いた分は「残り' + (count - shown) + '件：対象外（理由）」と書いてください。');
    }
  }
  if (!OLD_MARK.test(source)) findings.push({ code: 'REPRESENT_OLD_NOT_MARKED', severity: 'warn', message: '前の版に「差し替え済み」または「旧版」と明記してください。' });
  return { ok: !findings.some(row => row.severity === 'reject'), findings };
}

export function formatRepresentFindings(result) {
  const rows = result.findings.filter(row => result.ok || row.severity === 'reject');
  if (!rows.length) return result.skipped ? '出し直し検査の対象外' : '出し直し検査に合格';
  return (result.ok ? '【注意】' : LABEL) + rows.map(row => row.code).join('・') + ': ' + rows.map(row => row.message).join('／');
}

// 照合の予算切れと「別件」を区別する。判定待ちの間だけ発言を残し、次のページでも再試行する。
export async function watchRepresentations(item, fresh, all, { now, config, decisions, pushRows }) {
  const grace = (config.representGraceMinutes ?? 10) * 60000;
  const pending = item.representPending ?? [];
  for (const message of fresh) {
    if (message.chatID !== item.chatID || Date.parse(message.ts) <= Date.parse(item.firstSeenAt)
      || item.representPushedFor?.includes(message.id)) continue;
    pending.push({ id: message.id, ts: message.ts, text: message.text, replies: [], checked: [] });
  }
  if (!pending.length) return;
  item.representPending = [];
  for (const report of pending) {
    const start = Date.parse(report.ts), end = start + grace;
    for (const message of all) {
      const at = Date.parse(message.ts);
      if (message.fromKim || message.chatID !== item.chatID || at < start || at > Math.min(now, end)
        || report.checked.includes(message.id)) continue;
      // 結果の報告そのものを出し直しと誤認しない。同じ返信に最新版がある場合だけ照合する。
      if (message.id === report.id && !HEADER.test(message.text)) continue;
      report.checked.push(message.id);
      report.replies.push({ id: message.id, ts: message.ts, text: message.text });
    }
    if (!report.matched) {
      const verdict = await decisions.findings(item, { id: report.id, ts: report.ts, chatID: item.chatID, text: report.text });
      if (!verdict) { item.representPending.push(report); continue; }
      if (!verdict.match) continue;
      report.matched = true;
      delete report.text;
    }
    let presented = false;
    while (report.replies.length) {
      const verdict = await decisions.sameAsk(item, { ...report.replies[0], chatID: item.chatID });
      if (!verdict) break;
      if (verdict.match) { presented = true; break; }
      report.replies.shift();
    }
    if (presented) continue;
    if (now < end || report.replies.length) { item.representPending.push(report); continue; }
    pushRows.set(`represent:${item.id}:${report.id}`, { item, reason: REPRESENT_REASON });
    (item.representPushedFor ??= []).push(report.id);
  }
}
