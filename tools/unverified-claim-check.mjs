#!/usr/bin/env node
import { track, cliTarget } from './lib/send-hold.mjs';
// 確かめずに断定しない検査（kim 2026-11-30 GB-239）。否定・肯定どちらの断定にも「どこで確かめたか」を要求する。
// 使い方: node tools/unverified-claim-check.mjs --file <報告・委任文・下書き>。pass は exit 0、差し戻しは exit 2。
import fs from 'node:fs';
import { judge as judgeSearchTarget, formatIssue } from './lib/search-target-check.mjs';
import { isEntry } from './is-entry.mjs';
import { judge as judgeCapabilityDenial } from './lib/capability-denial-check.mjs';
import { splitSentences } from './lib/split-sentences.mjs';

export const REJECT_NOTE = '確かめずに答えると、誤りを見つけて直す手間をユーザーに押しつけます（ユーザーの負担を軽視する重大な誤り）。金さんには出さず、実物で確かめてから出し直す。';

const NEGATIVE = /(できません|できない|ありません|ないです|届かない|届きません|連絡手段が(?:ない|ありません)|道は(?:ない|ありません)|見つかりません|見つからない|見つかりませんでした|わかりません|分かりません|不可能|使えません|使えない|存在しない|存在しません|間に合いません|間に合わない)/;
const POSITIVE = /(間に合う|間に合います|送れた|送れました|送信できた|送信完了|送信済み|確認できました|届きました|ゲートは[^、。]{1,15}(?:です|だ|になります)|空いています|連絡済み|手配済み)/;
const UNVERIFIED = /(未確認|確かめられて(?:い)?ません|確認していません|未確定|かもしれません|かもしれない|可能性|と言われ|と聞いて|確認してください|確認します|確認中)/;
const MARKER = /(確かめた先\s*[:：]|根拠\s*[:：]|\[確認\s*[:：]|\[CLAIM-EVIDENCE\s*[:：])/;
const SOURCE = /(Beeper|LINE|Discord|Gmail|Drive|ドライブ|メモリ|メモ|記憶|履歴|受信記録|追跡|送信証明|設定ファイル|ログ|台帳|公式ページ|公式|出発ボード|搭乗券|チャット|カレンダー|freee|シート|トラッカー)/;
const VERB = /(で確認|を確認|確認しました|確認済|を見た|を見て|で見|を読み|を直接読|照会|で検索|を検索|を探し|で探し|探しました|検索しました|とある)/;
const SOURCE_NAMES = ['Beeper', 'LINE', 'Discord', 'Gmail', 'Drive', 'ドライブ', 'freee', '台帳', 'カレンダー', 'シート', 'メモリ', 'チャット', 'ログ', '受信記録', '追跡', '送信証明'];
const NOT_FOUND = /(見つかりません|見つからない|見つかりませんでした)/;
const SEND_OK = /(送れた|送れました|送信できた|送信完了|送信済み)/;
const SECOND_PROOF = /(送信証明|受信確認|追跡|着信|先方[^。]{0,10}確認|相手[^。]{0,10}確認)/;
const MEMORY = /(記憶|メモリ|メモ)/;

const stripQuotes = s => s.replace(/[『「][^』」]*[』」]/g, '');
export { splitSentences } from './lib/split-sentences.mjs';

function distinctSources(s) {
  return SOURCE_NAMES.filter(n => s.includes(n)).length;
}
function quotedTermCount(s) {
  let n = 0;
  for (const m of s.matchAll(/[『「]([^』」]*)[』」]/g)) n += m[1].split(/[／/、,，・]/).filter(t => t.trim()).length;
  const lst = s.match(/探した語\s*[:：]\s*([^）)。]+)/);
  if (lst) n += lst[1].split(/[／/、,，・\s]/).filter(Boolean).length;
  return n;
}
function hasEvidence(sentence, ctx) {
  const scope = [sentence, ...ctx].join('\n');
  if (MARKER.test(scope)) return true;
  return [sentence, ...ctx].some(s => SOURCE.test(s) && VERB.test(s));
}

export function judge(text) {
  const sentences = splitSentences(text);
  const claims = [], reasons = [];
  sentences.forEach((raw, i) => {
    if (/[？?]$/.test(raw) || UNVERIFIED.test(raw)) return;
    const body = stripQuotes(raw);
    const neg = NEGATIVE.test(body), pos = POSITIVE.test(body);
    if (!neg && !pos) return;
    const ctx = [sentences[i - 1], sentences[i + 1]].filter(Boolean);
    const ev = hasEvidence(raw, ctx);
    const evSentence = ev ? [raw, ...ctx].find(s => (SOURCE.test(s) && VERB.test(s)) || MARKER.test(s)) : null;
    claims.push({ kind: neg ? 'negative' : 'positive', sentence: raw, evidence: evSentence || null });
    // 記憶・メモの向きの広げ解釈
    if (MEMORY.test(body) || MEMORY.test(raw)) {
      const q = raw.match(/[『「]([^』」]*)[』」]/);
      const a = q && q[1].match(/([^\s、。]{1,10}?)からは/);
      const c = body.match(/([^\s、。『』]{1,10}?)から([^\s、。『』]{1,10}?)へ/);
      if (a && c && c[2] === a[1]) {
        reasons.push(`記憶の向きを逆に広げています（メモは「${a[1]}から」の話、断定は「${c[1]}から${c[2]}へ」）: ${raw}`);
        return;
      }
    }
    if (!ev) { reasons.push(`根拠なし: ${raw}`); return; }
    if (neg && NOT_FOUND.test(body)) {
      const scope = [raw, ...ctx.filter(s => SOURCE.test(s))].join('\n');
      if (!MARKER.test(scope) && distinctSources(scope) < 2 && quotedTermCount(scope) < 3) reasons.push(`検索範囲が狭いまま断定: ${raw}`);
    }
    if (pos && SEND_OK.test(body) && !SECOND_PROOF.test([raw, ...ctx].join('\n'))) reasons.push(`送信履歴だけでは不十分（送信証明・受信確認・追跡が必要）: ${raw}`);
  });
  return { verdict: reasons.length ? 'rejected' : 'pass', reasons, claims, note: reasons.length ? REJECT_NOTE : '' };
}

export function main(argv = process.argv.slice(2), io = {}) {
  const i = argv.indexOf('--file');
  if (i < 0 || !argv[i + 1]) throw new Error('--file <path> が必要です');
  const text = fs.readFileSync(argv[i + 1], 'utf8');
  const r = judge(text);
  for (const issue of judgeSearchTarget(text).issues) (io.stderr || console.error)(`[注意] ${formatIssue(issue)}`);
  const capability = judgeCapabilityDenial(text);
  const target = cliTarget(argv);
  const record = ok => target.to && track({ ...target, check:'unverified-claim-check', home:io.home, text,
    reasons:[...r.reasons,...capability.reasons], manualOnly:capability.verdict !== 'pass' }, ok, io.stderr);
  if (r.verdict === 'pass' && capability.verdict === 'pass') { record(true); (io.stdout || console.log)('確かめずに断定: なし（合格）'); return 0; }
  const blocks = [];
  if (r.verdict === 'rejected') blocks.push(`[UNVERIFIED-CLAIM] 差し戻し: ${r.note}\n` + r.reasons.map(x => `- ${x}`).join('\n'));
  if (capability.verdict === 'rejected') blocks.push('[CAPABILITY-DENIAL]\n' + capability.reasons.map(x => x.startsWith('- ') ? x : `- ${x}`).join('\n'));
  (io.stderr || console.error)(blocks.join('\n'));
  record(false);
  return 2;
}
if (isEntry(import.meta.url)) {
  try { process.exitCode = main(); } catch (e) { console.error(e.message); process.exitCode = 2; }
}
