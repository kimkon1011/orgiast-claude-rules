import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { PDF_RENDER_DIR, installMupdf } from '../pdf-page-check.mjs';

export const loadConfig = () => JSON.parse(fs.readFileSync(new URL('../../config/confidential-attachment.json', import.meta.url), 'utf8'));
export const sha256 = data => createHash('sha256').update(data).digest('hex');
const normalize = value => String(value ?? '').normalize('NFKC').replace(/\s/gu, '').toLowerCase();
const MAX_XML = 64 * 1024 * 1024;
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
const xmlText = value => value.replace(/<[^>]*>/gu, '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/giu, (match, entity) => {
  if (entity.startsWith('#')) return String.fromCodePoint(entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[entity] ?? match;
});

// 中央ディレクトリのサイズ・方式を使う。展開先ファイルは作らず、暗号化・ZIP64・過大な展開は未計測にする。
export function extractOfficeText(data) {
  const bytes = Buffer.from(data);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50 && i + 22 + bytes.readUInt16LE(i + 20) === bytes.length) { end = i; break; }
  }
  if (end < 0) throw new Error('ZIP の中央ディレクトリがありません');
  const count = bytes.readUInt16LE(end + 10), directorySize = bytes.readUInt32LE(end + 12);
  let offset = bytes.readUInt32LE(end + 16), total = 0, found = false;
  if (bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6) || bytes.readUInt16LE(end + 8) !== count || count === 0xffff || offset + directorySize !== end) throw new Error('分割 ZIP / ZIP64 は未対応です');
  const texts = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50) throw new Error('ZIP の中央ディレクトリが壊れています');
    const flags = bytes.readUInt16LE(offset + 8), method = bytes.readUInt16LE(offset + 10);
    const checksum = bytes.readUInt32LE(offset + 16), packed = bytes.readUInt32LE(offset + 20), size = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28), extraLength = bytes.readUInt16LE(offset + 30), commentLength = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const next = offset + 46 + nameLength + extraLength + commentLength;
    if (next > end) throw new Error('ZIP エントリの範囲が不正です');
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    offset = next;
    if (flags & 1) throw new Error('暗号化 ZIP は読めません');
    if (!/^(?:xl\/(?:sharedStrings|workbook)\.xml|xl\/worksheets\/[^/]+\.xml|word\/document\.xml|ppt\/slides\/[^/]+\.xml|content\.xml)$/u.test(name)) continue;
    found = true; total += size;
    if (total > MAX_XML || local + 30 > end || bytes.readUInt32LE(local) !== 0x04034b50) throw new Error('ZIP の展開サイズまたはヘッダが不正です');
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    if (start + packed > end) throw new Error('ZIP 本文の範囲が不正です');
    const compressed = bytes.subarray(start, start + packed);
    const unpacked = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed, { maxOutputLength: MAX_XML - total + size }) : null;
    if (!unpacked || unpacked.length !== size) throw new Error('ZIP の圧縮方式またはサイズが不正です');
    if (crc32(unpacked) !== checksum) throw new Error('ZIP の CRC が一致しません');
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(unpacked);
    if (!/<[A-Za-z_][^>]*>/u.test(xml)) throw new Error('Office XML の本文が不正です');
    texts.push(xmlText(xml));
    // workbook のシート名と ODS の表名は属性に入っている。
    if (name === 'xl/workbook.xml' || name === 'content.xml') for (const match of xml.matchAll(/\b(?:table:)?name\s*=\s*(["'])(.*?)\1/gsu)) texts.push(xmlText(match[2]));
  }
  if (offset !== end || !found) throw new Error('対応する Office XML がありません');
  return texts.join('\n');
}

let mupdfPromise;
async function defaultMupdf() {
  if (!mupdfPromise) mupdfPromise = (async () => {
    const entry = path.join(PDF_RENDER_DIR, 'node_modules/mupdf/dist/mupdf.js');
    if (!fs.existsSync(entry)) installMupdf();
    return import(pathToFileURL(entry).href);
  })();
  return mupdfPromise;
}

async function extractPdf(data, deps) {
  let mupdf;
  try { mupdf = await (deps.loadMupdf ?? defaultMupdf)(); }
  catch {
    const result = (deps.pdftotext ?? spawnSync)('pdftotext', ['-enc', 'UTF-8', '-', '-'], { input: data, encoding: 'utf8', timeout: 30000, maxBuffer: MAX_XML, windowsHide: true });
    if (result.status !== 0 || result.error) return { readable: false, kind: 'pdf', reason: 'mupdf / pdftotext で PDF を読めません' };
    const pages = String(result.stdout).split('\f');
    if (!pages.at(-1)?.trim()) pages.pop();
    const emptyPages = pages.flatMap((page, index) => page.trim() ? [] : [index + 1]);
    const readable = pages.some(page => page.trim());
    return { text: pages.join('\f'), readable, kind: 'pdf', ...(emptyPages.length ? { emptyPages } : {}) };
  }
  const doc = mupdf.Document.openDocument(data, 'application/pdf');
  const pages = [];
  try {
    if (doc.needsPassword?.()) throw new Error('暗号化 PDF は読めません');
    for (let i = 0; i < doc.countPages(); i++) {
      const page = doc.loadPage(i); let structured;
      try { structured = page.toStructuredText(); pages.push(structured.asText()); }
      finally { structured?.destroy(); page.destroy(); }
    }
  } finally { doc.destroy(); }
  const emptyPages = pages.flatMap((text, index) => text.trim() ? [] : [index + 1]);
  const readable = pages.some(text => text.trim());
  return { text: pages.join('\n'), readable: Boolean(readable), kind: 'pdf', ...(emptyPages.length ? { emptyPages } : {}) };
}

export function classifyExtractedText(result) {
  if (typeof result.text !== 'string') return result;
  if (!result.text.replace(/\s/gu, '').length) return { ...result, readable: false, kind: 'no_text', reason: '抽出できる文字がありません（OCR 未実施）' };
  const chars = Array.from(result.text);
  // 改行・タブ・改ページは抽出テキストの正常な区切りなので文字化けに数えない。
  const bad = chars.filter(char => char === '\uFFFD' || /\p{Cc}/u.test(char) && !/\s/u.test(char)).length;
  if (bad / chars.length >= 0.3) return { ...result, readable: false, kind: 'garbled', reason: '抽出文字の30%以上が置換文字・制御文字です' };
  return result;
}

export async function extractText({ name = '', data, mimeType, type }, deps = {}) {
  let kind = 'unsupported';
  try {
    const bytes = Buffer.from(data), ext = path.extname(name).toLowerCase(), mime = String(mimeType ?? type ?? '').split(';')[0].toLowerCase();
    if (ext === '.pdf' || mime === 'application/pdf' || bytes.subarray(0, 5).toString() === '%PDF-') {
      kind = 'pdf';
      const result = await (deps.extractPdf ?? extractPdf)(bytes, deps);
      return classifyExtractedText(typeof result === 'string' ? { text: result, readable: true, kind } : { kind, ...result });
    }
    if (/^\.(xlsx|docx|pptx|ods)$/u.test(ext) || /officedocument|opendocument/u.test(mime)) {
      kind = 'office'; const text = await (deps.extractOffice ?? extractOfficeText)(bytes);
      return classifyExtractedText({ readable: true, kind, text });
    }
    if (ext === '.zip' || /zip/u.test(mime) || bytes.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]))) return { readable: false, kind: 'zip', reason: '一般 ZIP 内の全ファイルは検査できません。展開して個別に確認してください' };
    if (/^\.(csv|txt|tsv|html?|xml|ics|vcf|md|json)$/u.test(ext) || /^text\//u.test(mime)) {
      kind = 'text'; const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return classifyExtractedText({ readable: true, kind, text: /html|xml/u.test(mime + ext) ? xmlText(text) : text });
    }
    if (/^\.(png|jpe?g|gif|webp|bmp|tiff?|heic|avif)$/u.test(ext) || /^image\//u.test(mime)) return { readable: false, kind: 'not_text', reason: '画像は文字抽出の対象外です' };
    return { readable: false, kind, reason: 'この添付形式は文字抽出に未対応です' };
  } catch { return { readable: false, kind: deps.extractErrorKind ?? kind, reason: '添付の解析に失敗しました（破損・暗号化・未対応形式等）' }; }
}

export function findMarkers(text, name, config = loadConfig()) {
  const body = normalize(text), filename = normalize(name), hits = [];
  for (const word of config.strongWords) if (body.includes(normalize(word))) hits.push({ word, where: 'body' });
  for (const pair of config.pairWords) if (pair.every(word => body.includes(normalize(word)))) for (const word of pair) if (!hits.some(hit => hit.word === word && hit.where === 'body')) hits.push({ word, where: 'body' });
  for (const word of config.filenameWords) if (filename.includes(normalize(word))) hits.push({ word, where: 'filename' });
  return { hits };
}

export async function checkAttachments(attachments, { config = loadConfig(), deps = {} } = {}) {
  const results = [], blocked = [], unreadable = [], skipped = [];
  for (const attachment of attachments) {
    if (attachment.uninspected) {
      const item = { name: attachment.name, sha256: null, readable: false, hits: [], ...attachment.uninspected };
      results.push(item); unreadable.push(item); continue;
    }
    let digest;
    try { digest = sha256(attachment.data); } catch { /* 取得失敗も未計測として返す */ }
    const base = { name: attachment.name, sha256: digest ?? null };
    if (digest && config.allowSha256.some(value => value.toLowerCase() === digest)) {
      const item = { ...base, hits: [], readable: false, kind: 'allowlisted', reason: 'allowSha256', allowed: true };
      results.push(item); skipped.push(item); continue;
    }
    let extracted;
    try {
      const key = digest && JSON.stringify([digest, path.extname(attachment.name ?? '').toLowerCase(), attachment.mimeType ?? attachment.type]);
      let pending = key && deps.extractionCache?.get(key);
      if (!pending) {
        pending = Promise.resolve().then(() => (deps.extractText ?? extractText)(attachment, deps));
        if (key) deps.extractionCache?.set(key, pending);
      }
      extracted = await pending;
    }
    catch { extracted = { readable: false, kind: deps.extractErrorKind, reason: '添付の文字抽出に失敗しました' }; }
    const allowedByFilename = (config.allowFilenamePatterns ?? []).some(pattern => new RegExp(pattern, 'u').test(attachment.name ?? ''));
    const item = { ...base, readable: extracted.readable === true, kind: extracted.kind, ...(extracted.reason ? { reason: extracted.reason } : {}), ...(extracted.emptyPages?.length ? { emptyPages: extracted.emptyPages } : {}), ...(allowedByFilename ? { allowedByFilename: true, hits: [] } : findMarkers(extracted.text ?? '', attachment.name, config)) };
    results.push(item);
    if (item.hits.length) blocked.push(item);
    if (!item.readable) (item.kind === 'not_text' ? skipped : unreadable).push(item);
  }
  return { results, blocked, unreadable, skipped, ok: blocked.length === 0 && unreadable.length === 0 };
}
