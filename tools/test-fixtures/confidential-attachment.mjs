// 合成データ専用。業務ファイル・メールは読み込まない。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { PDF_RENDER_DIR } from '../pdf-page-check.mjs';

export function syntheticZip(entries, { compressed = true, encrypted = false } = {}) {
  const local = [], central = []; let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name), bytes = Buffer.from(text), packed = compressed ? deflateRawSync(bytes) : bytes;
    let crc = 0xffffffff;
    for (const byte of bytes) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
    crc = (crc ^ 0xffffffff) >>> 0;
    const header = Buffer.alloc(30); header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(encrypted ? 1 : 0, 6); header.writeUInt16LE(compressed ? 8 : 0, 8); header.writeUInt32LE(crc, 14); header.writeUInt32LE(packed.length, 18); header.writeUInt32LE(bytes.length, 22); header.writeUInt16LE(nameBytes.length, 26);
    const directory = Buffer.alloc(46); directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(encrypted ? 1 : 0, 8); directory.writeUInt16LE(compressed ? 8 : 0, 10); directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(packed.length, 20); directory.writeUInt32LE(bytes.length, 24); directory.writeUInt16LE(nameBytes.length, 28); directory.writeUInt32LE(offset, 42);
    local.push(header, nameBytes, packed); central.push(directory, nameBytes); offset += header.length + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22), count = Object.keys(entries).length;
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

export async function installedMupdf() {
  const entry = path.join(PDF_RENDER_DIR, 'node_modules/mupdf/dist/mupdf.js');
  if (!fs.existsSync(entry)) return null;
  return import(pathToFileURL(entry).href);
}

export function syntheticPdf(mupdf, text) {
  const doc = new mupdf.PDFDocument();
  try {
    const sourceFont = new mupdf.Font('ja');
    let font;
    try { font = doc.addCJKFont(sourceFont, 'ja'); } finally { sourceFont.destroy(); }
    const utf16 = Buffer.from(text, 'utf16le'); utf16.swap16();
    const page = doc.addPage([0, 0, 595, 842], 0, { Font: { F1: font } }, `BT /F1 12 Tf 30 780 Td <${utf16.toString('hex')}> Tj ET`);
    doc.insertPage(-1, page);
    const saved = doc.saveToBuffer('');
    try { return Buffer.from(saved.asUint8Array()); } finally { saved.destroy(); }
  } finally { doc.destroy(); }
}
