import { isDraftApprovalItem, originalPlainText, splitItems } from './original-text-check.mjs';
import { detectJudgmentKinds } from './judgment-gate.mjs';

const DRAFT = /文案|文面|下書き|本文|メール|\bLINE\b/iu;
const DOCUMENT = /バッチ|資料|リスト|見積|契約|申請|提案書/u;
const ASK = /(?:送って|送信して|出して)(?:も)?よい(?:です)?か|承認|判断|選んで|決めて|OK(?:です)?か|可否/iu;
const POINTER = /参照|にあります|をご覧|詳細は|別紙|ファイル|上記|下記|前のメッセージ/u;
const GOOGLE = /^https:\/\/(?:docs\.google\.com\/(?:document|spreadsheets|presentation)\/d\/|drive\.google\.com\/(?:file\/d\/|open\?id=))[\w-]+/iu;
const URL = /(?<![\w.-])https?:\/\/[^\s<>"'`）)、。「」【】]+/giu;
const LOCAL = /[a-z]:[\\/]|\\\\|~\/|\/(?:Users|home)\/|hidden_files\/|\bfile:|[^\s/]\/[^\s/]+\.(?:md|txt|pdf|docx|xlsx|pptx|json|html|csv)\b/iu;

function isApproval(text) {
  if (isDraftApprovalItem(text)) return true;
  if (!DRAFT.test(text) && !DOCUMENT.test(text)) return false;
  // 既に承認した内容の報告や、選定・原因分析での自己判断を依頼に数えない。
  const request = text
    .replace(/承認(?:済み?|を?いただいた|どおり|しました|されました|[がは]?(?:完了|不要))|判断(?:済み?|しました|は不要|を出します)/gu, '')
    .replace(/承認バッチ(?:の処理|を処理|を実行)(?:が?完了|済み?|しました)/gu, '');
  if (!ASK.test(request)) return false;
  const kinds = detectJudgmentKinds(request);
  if (kinds.length && !ASK.test(request.replace(/私の判断|私が判断|判断ミス|誤判断/gu, ''))) return false;
  return true;
}

function needsInline(text) {
  // メールやLINEで受け取った資料の承認と、これから送る文面の承認を区別する。
  return DRAFT.test(text.replace(/(?:メール|\bLINE\b)(?:で(?:届いた|受け取った|受信した)|アドレス)/giu, ''));
}

// splitItems は【見出し】や番号で分割する。全文の見出しとフェンス内の番号は本文として保つ。
const FENCE = /(```|~~~)(?:[\w-]*[ \t]*\n)?([\s\S]*?)\1/gu;
function approvalItems(text) {
  const blocks = [];
  const source = originalPlainText(String(text ?? '').replace(/<(https?:\/\/[^<>\s]+)>/giu, '$1'))
    .replace(FENCE, block => `\uE000${blocks.push(block) - 1}\uE001`)
    .replace(/【全文】/gu, '全文：');
  return splitItems(source).map(item => ({
    ...item, text: item.text.replace(/\uE000(\d+)\uE001/gu, (match, i) => blocks[i] ?? match),
  }));
}

function hasInline(text) {
  // URL 単独を見出しやフェンスで囲っても送信本文にはならない。
  const longEnough = body => {
    const content = body.trim().replace(/^\[[^\]]*\]\((https?:\/\/[^)]+)\)$/iu, '$1');
    return /\S/u.test(content.replace(URL, '')) && [...content.replace(/\s/gu, '')].length >= 40;
  };
  for (const match of text.matchAll(FENCE)) if (longEnough(match[2])) return true;
  const paragraphs = text.replace(FENCE, '').split(/全文[：:]/u);
  return paragraphs.slice(1).some(body => longEnough(body.split(/\n\s*【原文】/u, 1)[0]));
}

export function checkApprovalFulltext(text) {
  const findings = [];
  for (const item of approvalItems(text)) {
    const source = item.text;
    const withoutUrls = source.replace(URL, ' ');
    if (!isApproval(withoutUrls)) continue;
    const add = (code, message) => findings.push({ code, severity: 'reject', item: item.label, message: `${item.label}：${message}。` });
    const draft = needsInline(withoutUrls);
    const local = LOCAL.test(withoutUrls);
    const remedy = draft ? '送る文面の全文をこの項目に ``` で囲んで貼ってください'
      : 'この項目に全文を貼るか、Google ドライブの全文URLを載せてください';
    if (local) add('FULLTEXT_LOCAL_PATH', `ローカルパスを外し、${remedy}`);
    if (hasInline(source)) continue;
    if (source.match(URL)?.some(url => GOOGLE.test(url))) {
      if (draft) add('FULLTEXT_DRAFT_NEEDS_INLINE', `URLだけではなく、${remedy}`);
    } else if (POINTER.test(withoutUrls)) {
      add('FULLTEXT_POINTER_ONLY', `場所の案内に代えて、${remedy}`);
    } else if (!local) {
      add('FULLTEXT_MISSING', remedy);
    }
  }
  return { ok: findings.length === 0, findings };
}

export function formatApprovalFulltextFindings(result) {
  if (result.ok) return '承認の全文チェック: 合格';
  const codes = [...new Set(result.findings.map(row => row.code))];
  return `【様式差し戻し・全文】${codes.join('・')}: ${result.findings.map(row => row.message).join('\n')}`;
}
