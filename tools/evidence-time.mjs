#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { isEntry } from './is-entry.mjs';

const note = '撮影・作成の時刻なので「この時刻までに完了」の意味。完了画面であることを目で確かめる。画面内に受付時刻があればそちらを優先';
const missing = '更新日時や受信時刻は完了時刻の代わりにならない';
const pad = n => String(n).padStart(2, '0');

function time(digits, zone = '+09:00') {
  if (!/^\d{14}$/.test(digits) || !/^(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(zone)) return;
  const [, y, m, d, h, min, s] = digits.match(/(....)(..)(..)(..)(..)(..)/);
  const date = y + '-' + m + '-' + d;
  if (+y === 0 || +h > 23 || +min > 59 || +s > 59) return;
  const day = new Date(date);
  if (!Number.isFinite(+day) || !day.toISOString().startsWith(date)) return;
  return Date.parse(date + 'T' + h + ':' + min + ':' + s + zone);
}

// オフセットは TIFF 先頭から。APP1 の外側は参照しない。
function tiff(buf) {
  const order = buf.toString('ascii', 0, 2);
  if (buf.length < 8 || !['II', 'MM'].includes(order)) return;
  const u16 = i => order === 'II' ? buf.readUInt16LE(i) : buf.readUInt16BE(i);
  const u32 = i => order === 'II' ? buf.readUInt32LE(i) : buf.readUInt32BE(i);
  if (u16(2) !== 42) return;
  const fields = new Map();
  function directory(start) {
    if (start < 8 || start + 2 > buf.length) return;
    const end = start + 2 + 12 * u16(start);
    if (end > buf.length) return;
    for (let i = start + 2; i < end; i += 12) {
      const tag = u16(i), type = u16(i + 2), count = u32(i + 4), offset = u32(i + 8);
      if (tag === 0x8769 && type === 4 && count === 1) fields.set(tag, offset);
      if (type === 2 && [0x9003, 0x0132, 0x9011].includes(tag) && count <= 32 && offset + count <= buf.length)
        fields.set(tag, buf.toString('latin1', offset, offset + count).split('\0')[0]);
    }
  }
  directory(u32(4));
  if (fields.has(0x8769)) directory(fields.get(0x8769));
  for (const tag of [0x9003, 0x0132]) {
    const raw = fields.get(tag);
    if (!/^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/.test(raw)) continue;
    const at = time(raw.replace(/\D/g, ''), fields.get(0x9011));
    if (Number.isFinite(at)) return { source: tag === 0x9003 ? 'EXIF DateTimeOriginal' : 'EXIF DateTime', at };
  }
}

function jpeg(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return;
  let i = 2;
  while (i + 3 < buf.length && buf[i++] === 0xff) {
    while (buf[i] === 0xff) i++;
    const marker = buf[i++];
    if (marker === 0xda || marker === 0xd9 || i + 2 > buf.length) break;
    const size = buf.readUInt16BE(i);
    if (size < 2 || i + size > buf.length) break;
    if (marker === 0xe1 && buf.toString('latin1', i + 2, i + 8) === 'Exif\0\0') {
      const result = tiff(buf.subarray(i + 8, i + size));
      if (result) return result;
    }
    i += size;
  }
}

function pdf(buf) {
  if (!buf || buf.toString('latin1', 0, 5) !== '%PDF-') return;
  const m = buf.toString('latin1').match(/\/CreationDate\s*\(D:(\d{14})(Z|[+-]\d\d'\d\d')\)/);
  if (m) return time(m[1], m[2].replace("'", ':').replace("'", ''));
}

function filename(name) {
  const m = basename(name).normalize('NFKC').match(/^(Screenshot|スクリーンショット|IMG|PXL)[ _](\d{4}-?\d\d-?\d\d)[ _](\d{6})(?!\d)/i);
  if (m) return time(m[2].replaceAll('-', '') + m[3], /^PXL$/i.test(m[1]) ? 'Z' : '+09:00');
}

function describe({ source, at }) {
  const d = new Date(at + 9 * 3600000);
  const example = `${d.getUTCMonth() + 1}月${d.getUTCDate()}日${d.getUTCHours()}時${pad(d.getUTCMinutes())}分の時点で完了しておりました`;
  return { source, time: d.toISOString().slice(0, 19) + '+09:00', example };
}

export function inspectEvidence(buf, name) {
  const exif = jpeg(buf), fileTime = filename(name);
  const times = [exif, { source: 'PDF /CreationDate', at: pdf(buf) }, { source: 'ファイル名', at: fileTime }]
    .filter(row => Number.isFinite(row?.at)).map(describe);
  const conflict = exif && Math.abs(exif.at - fileTime) > 120000;
  const code = !times.length ? 3 : conflict ? 2 : 0;
  return { code, times, note: code === 3 ? missing : code === 2 ? 'EXIF とファイル名が2分を超えて食い違います。' + note : note };
}

export function main(args = process.argv.slice(2), log = console.log) {
  const files = [];
  let name, json = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') json = true;
    else if (args[i] === '--name') name = args[++i] ?? '';
    else files.push(args[i]);
  }
  if (!files.length || (name !== undefined && (!name || files.length !== 1))) {
    log('使い方 node tools/evidence-time.mjs <file>... [--json] [--name <元のファイル名>（1ファイルのみ）]');
    return 1;
  }
  const results = files.map(file => {
    let buf;
    try { buf = readFileSync(file); }
    catch (err) { return { file, code: 3, times: [], note: err.code + ' ' + missing }; }
    return { file, ...inspectEvidence(buf, name ?? file) };
  });
  if (json) log(JSON.stringify(results, null, 2));
  else for (const { file, times, note } of results) {
    log(file);
    for (const t of times) log(`${t.source} ${t.time} 「${t.example}」`);
    log(note);
  }
  return Math.max(...results.map(r => r.code));
}

if (isEntry(import.meta.url)) process.exitCode = main();
