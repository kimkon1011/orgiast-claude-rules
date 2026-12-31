import { corrections, currentTurnEntries, meta } from './state-claim-evidence.mjs';

export const GATE_CONTRACT = {"name": "unverified-checkable-fact-gate", "remedies": [{"kind": "repo-file", "ref": "tools/gate-remedies.md", "section": "unverified-checkable-fact-gate"}]};

const T1 = /未確認|不明|分かりません|わかりません|分からない|わからない|要確認|確認(?:が)?(?:取れて|でき)(?:い)?ない|確証(?:が)?ない|定かでない|把握していない|把握できていない/;
const T2 = /(?:さん|様|税理士|会計士|社労士|司法書士|弁護士|銀行|保険会社|担当者|先方|お客様)(?:に|へ)[^。\n]{0,30}(?:確認|聞|問い合わせ|照会|教えて|ご教示)|確認(?:文|事項|項目|依頼|メール)[^。\n]{0,20}(?:入れ|追加|加え|含め|載せ)/;
const GMAIL_T2 = /ご確認|お教え|ご教示|教えて/;
const SUBJECT = /契約|保険|共済|加入|掛金|積立|決算|貸借対照表|損益|申告|残高|預金|口座|証券|明細|請求|領収|見積|注文|発注|納品|登記|開始(?:時期|日|月)|存続|解約|満期|金額|日付|期限|締切|支払|入金|振込|前払|借入|返済|給与|報酬|退職金/;
const NARRATIVE = /(?:未確認|不明|要確認)(?:と|に|のまま)[^。\n]{0,12}(?:し|書い|提示し|扱っ|表示し|報告し|回答し|答え)た|(?:入れ|加え|含め|載せ|聞こうと|確認しようと)(?:る|よう)?(?:提案を?し|とし)た|提案した|事故\s*\d+|再発防止/;
const FUTURE = /間に合う(?:か|かどうか)|(?:した|する|の)場合|これから|今後|見込み|予測|予想|になるか|されるか|できるか(?:どうか)?は/;
const GMAIL_ACTION = /create_draft|update_draft|send_message|reply|forward/i;
const SEARCH_TOOL = /Google_Drive__search_files|Google_Drive__read_file_content|Google_Drive__download_file_content|Gmail__search_threads|Gmail__get_thread|Gmail__get_message/i;

function toolBlocks(entries) {
  return entries.filter(e => e?.type === 'assistant').flatMap(e => Array.isArray(e.message?.content) ? e.message.content : []).filter(b => b?.type === 'tool_use');
}

function stringValues(value, key = '') {
  if (typeof value === 'string') return /body|text|content/i.test(key) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(v => stringValues(v, key));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => stringValues(v, k));
  return [];
}

function stripExcluded(text) {
  let inFence = false;
  return String(text || '').split(/\r?\n/).map(line => {
    if (/^\s*```/.test(line)) { inFence = !inFence; return ''; }
    if (inFence || /^\s*>/.test(line)) return '';
    return line.replace(/「[^」]*」|『[^』]*』/g, '');
  }).filter(Boolean);
}

function currentGmailLines(transcriptRaw) {
  return toolBlocks(currentTurnEntries(transcriptRaw)).filter(b => GMAIL_ACTION.test(String(b.name || '')))
    .flatMap(b => stringValues(b.input)).flatMap(text => String(text).split(/\r?\n/));
}

function suspiciousLines(text, transcriptRaw) {
  const response = stripExcluded(text).map(line => ({ line: line.trim(), gmail: false }));
  const gmail = currentGmailLines(transcriptRaw).map(line => ({ line: line.trim(), gmail: true }));
  return [...response, ...gmail].filter(({ line, gmail }) => line && !meta.test(line) && !corrections.test(line)
    && !NARRATIVE.test(line) && SUBJECT.test(line)
    && (T2.test(line) || (gmail && (T1.test(line) || GMAIL_T2.test(line))) || (!gmail && T1.test(line) && !FUTURE.test(line))));
}

function searchInputs(transcriptRaw) {
  const inputs = [];
  for (const line of String(transcriptRaw || '').split(/\r?\n/)) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    for (const block of toolBlocks([entry])) {
      const name = String(block.name || '');
      const serialized = JSON.stringify(block.input ?? {});
      if (SEARCH_TOOL.test(name) || (/Bash|PowerShell/i.test(name) && /drive|gdrive|rclone|gmail|googleapis/i.test(String(block.input?.command || '')))) inputs.push(serialized);
    }
  }
  return inputs;
}

function validEscape(text) {
  return [...String(text || '').matchAll(/\[UNVERIFIED-OK:\s*([^\]]+)\]/g)].some(m => m[1].replace(/\s/g, '').length >= 8);
}

function evidence(text, transcriptRaw) {
  const line = String(text || '').split(/\r?\n/).find(v => /^\s*(?:[-*+]\s*)?探した場所[：:]/.test(v));
  if (!line) return { ok: false, missing: '探した場所' };
  const terms = [...line.matchAll(/「([^」]+)」|"([^"]+)"/g)].map(m => m[1] || m[2]);
  const inputs = searchInputs(transcriptRaw);
  return terms.some(term => inputs.some(input => input.includes(term)))
    ? { ok: true } : { ok: false, missing: '探した記録の実在' };
}

export function judge({ text, transcriptRaw } = {}) {
  try {
    const found = suspiciousLines(text, transcriptRaw);
    if (!found.length || validEscape(text)) return { triggered: false, missing: [], lines: [] };
    const checked = evidence(text, transcriptRaw);
    return { triggered: !checked.ok, missing: checked.ok ? [] : [checked.missing], lines: found.map(v => v.line) };
  } catch {
    return { triggered: false, missing: [], lines: [] };
  }
}

export function formatReason(result) {
  const lines = (result?.lines || []).slice(0, 3).map(line => `- ${String(line).slice(0, 80)}`).join('\n');
  return `[UNVERIFIED-CHECKABLE] 次の行を止めました:\n${lines}\n未確認と書く前・第三者への確認文に入れる前に、Drive（search_files で fullText contains '<語>'）と Gmail を検索する。\n例: 探した場所: Drive「<検索語>」n件、Gmail「<検索語>」n件\n文書やメールに存在しない情報だけ [UNVERIFIED-OK: <8文字以上の理由>] を使えます。`;
}

export function evaluate(ctx = {}) {
  try {
    const result = judge(ctx);
    return result.triggered ? { decision: 'block', reason: formatReason(result), code: 'UNVERIFIED-CHECKABLE' }
      : { decision: 'pass', reason: '', code: 'UNVERIFIED-CHECKABLE' };
  } catch {
    return { decision: 'pass', reason: '', code: 'UNVERIFIED-CHECKABLE' };
  }
}
