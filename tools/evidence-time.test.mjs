import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectEvidence, main } from './evidence-time.mjs';

const original = 'Screenshot_20261226_160709_Chrome.jpg';
const expected = '2026-12-26T16:07:09+09:00';
const empty = Buffer.alloc(0);

// IFD0 に DateTime と ExifIFDPointer、子に撮影日時と時差を置く。
function jpeg(order = 'II', date = '2026:12:26 16:07:09', zone) {
  const buf = Buffer.alloc(128);
  const endian = order === 'II' ? 'LE' : 'BE';
  const short = (i, n) => buf['writeUInt16' + endian](n, i);
  const long = (i, n) => buf['writeUInt32' + endian](n, i);
  function field(i, tag, value, offset) {
    short(i, tag);
    short(i + 2, value ? 2 : 4);
    long(i + 4, value ? value.length + 1 : 1);
    long(i + 8, offset);
    if (value) buf.write(value, offset);
  }
  buf.write(order);
  short(2, 42);
  long(4, 8);
  short(8, 2);
  field(10, 0x0132, '2026:12:25 10:00:00', 72);
  field(22, 0x8769, null, 38);
  short(38, date ? (zone ? 2 : 1) : 0);
  if (date) field(40, 0x9003, date, 92);
  if (zone) field(52, 0x9011, zone, 112);
  return Buffer.concat([Buffer.from([255, 216, 255, 225, 0, buf.length + 8]), Buffer.from('Exif\0\0'), buf, Buffer.from([255, 217])]);
}

test('II/MM、撮影日時を優先し時差を反映、無ければ DateTime', () => {
  for (const buf of [jpeg(), jpeg('MM', '2026:12:26 07:07:09', '+00:00')]) {
    const result = inspectEvidence(buf, original);
    assert.equal(result.code, 0);
    assert.deepEqual(result.times.map(t => t.time), [expected, expected]);
    assert.equal(result.times[0].source, 'EXIF DateTimeOriginal');
  }
  assert.equal(inspectEvidence(jpeg('MM', null), 'x').times[0].time, '2026-12-25T10:00:00+09:00');
});
test('食い違いは2分ちょうどまで許容', () => {
  assert.equal(inspectEvidence(jpeg(), 'IMG_20261226_160909.jpg').code, 0);
  assert.equal(inspectEvidence(jpeg(), 'IMG_20261226_160910.jpg').code, 2);
});
test('破損したJPEGでも名前は照合する', () => {
  const buf = jpeg();
  for (let i = 0; i < buf.length; i++) assert.equal(inspectEvidence(buf.subarray(0, i), original).code, 0);
  buf.writeUInt32LE(0xffffffff, 16);
  assert.equal(inspectEvidence(buf, 'x').code, 3);
});
test('日本時間の名前とUTCのPXL', () => {
  for (const name of [original, 'Screenshot 2026-12-26 160709.jpg', 'スクリーンショット 2026-12-26 160709.png', 'IMG_20261226_160709', 'PXL_20261226_070709.jpg'])
    assert.equal(inspectEvidence(empty, name).times[0].time, expected);
});
test('PDFの作成時刻と存在しない日時', () => {
  const pdf = raw => inspectEvidence(Buffer.from('%PDF-1.4\n/CreationDate (D:' + raw + ')'), 'x.pdf');
  for (const raw of ["20261226160709+09'00'", '20261226070709Z']) assert.equal(pdf(raw).times[0].time, expected);
  assert.equal(pdf('20260229160709Z').code, 3);
  for (const name of ['IMG_20260431_160709', 'PXL_20261226_240000', 'Screenshot_20261226_126000'])
    assert.equal(inspectEvidence(empty, name).code, 3);
});
test('CLIの元ファイル名・文例・複数ファイルの終了コード・更新時刻の不使用', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-time-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'chat.jpg'), conflict = path.join(dir, 'IMG_20261226_180000.jpg');
  fs.writeFileSync(file, empty);
  fs.writeFileSync(conflict, jpeg());
  const lines = [], log = line => lines.push(line);
  assert.equal(main([file, '--name', original, '--json'], log), 0);
  const [row] = JSON.parse(lines.pop());
  assert.equal(row.times[0].example, '12月26日16時07分の時点で完了しておりました');
  assert.match(row.note, /受付時刻/);
  assert.equal(main([conflict], log), 2);
  assert.equal(main([file, conflict], log), 3);
  assert.match(lines.join('\n'), /更新日時や受信時刻は完了時刻の代わりにならない/);
  assert.equal(main([file, conflict, '--name', original], log), 1);
});
