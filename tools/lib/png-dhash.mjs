import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const paeth = (a, b, c) => { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

export function decodePng(input) {
  try {
    const data = Buffer.isBuffer(input) ? input : readFileSync(input);
    if (data.length < 8 || !data.subarray(0, 8).equals(SIGNATURE)) return null;
    let offset = 8; let width; let height; let bitDepth; let colorType; let interlace; const idat = [];
    while (offset + 12 <= data.length) {
      const length = data.readUInt32BE(offset); const type = data.toString('ascii', offset + 4, offset + 8); const chunk = data.subarray(offset + 8, offset + 8 + length); offset += length + 12;
      if (type === 'IHDR') { width = chunk.readUInt32BE(0); height = chunk.readUInt32BE(4); bitDepth = chunk[8]; colorType = chunk[9]; interlace = chunk[12]; }
      else if (type === 'IDAT') idat.push(chunk);
      else if (type === 'IEND') break;
    }
    const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 })[colorType];
    if (!width || !height || bitDepth !== 8 || interlace !== 0 || !channels) return null;
    const raw = inflateSync(Buffer.concat(idat)); const stride = width * channels; const pixels = Buffer.alloc(stride * height); let source = 0;
    for (let y = 0; y < height; y += 1) {
      const filter = raw[source++];
      if (filter > 4 || source + stride > raw.length) return null;
      for (let x = 0; x < stride; x += 1) {
        const value = raw[source++]; const left = x >= channels ? pixels[y * stride + x - channels] : 0; const up = y ? pixels[(y - 1) * stride + x] : 0; const upperLeft = y && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
        const predictor = filter === 1 ? left : filter === 2 ? up : filter === 3 ? Math.floor((left + up) / 2) : filter === 4 ? paeth(left, up, upperLeft) : 0;
        pixels[y * stride + x] = (value + predictor) & 255;
      }
    }
    return { width, height, colorType, channels, pixels };
  } catch { return null; }
}

const grayAt = (decoded, x, y) => {
  const i = (y * decoded.width + x) * decoded.channels;
  if (decoded.colorType === 0 || decoded.colorType === 4) return decoded.pixels[i];
  return Math.round(decoded.pixels[i] * 0.299 + decoded.pixels[i + 1] * 0.587 + decoded.pixels[i + 2] * 0.114);
};

export function pngDHash(input) {
  const decoded = decodePng(input); if (!decoded) return null;
  const sample = [];
  for (let y = 0; y < 8; y += 1) for (let x = 0; x < 9; x += 1) {
    const sx = Math.min(decoded.width - 1, Math.floor((x + 0.5) * decoded.width / 9));
    const sy = Math.min(decoded.height - 1, Math.floor((y + 0.5) * decoded.height / 8));
    sample.push(grayAt(decoded, sx, sy));
  }
  let hash = 0n;
  for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) hash = (hash << 1n) | BigInt(sample[y * 9 + x] > sample[y * 9 + x + 1]);
  return hash;
}

export function hammingDistance(a, b) {
  if (a == null || b == null) return null;
  let value = BigInt(a) ^ BigInt(b); let count = 0;
  while (value) { count += Number(value & 1n); value >>= 1n; }
  return count;
}
