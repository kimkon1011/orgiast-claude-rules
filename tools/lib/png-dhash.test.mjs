import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { decodePng, pngDHash, hammingDistance, pngColourProfile, colourHistogramDistance } from './png-dhash.mjs';

function makePng({ width = 9, height = 8, colorType = 6, reverse = false } = {}) {
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 })[colorType];
  const raw = Buffer.alloc((width * channels + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * channels + 1); raw[row] = y % 5;
    const reconstructed = Buffer.alloc(width * channels);
    for (let x = 0; x < width; x += 1) {
      const gray = reverse ? 255 - x * 28 : x * 28;
      for (let c = 0; c < channels; c += 1) reconstructed[x * channels + c] = (c === 3 || (colorType === 4 && c === 1)) ? 255 : gray;
    }
    for (let x = 0; x < reconstructed.length; x += 1) {
      const left = x >= channels ? reconstructed[x - channels] : 0;
      const up = y ? pixelRows[y - 1][x] : 0;
      const upperLeft = y && x >= channels ? pixelRows[y - 1][x - channels] : 0;
      const filter = raw[row];
      const paeth = (a, b, c) => { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
      const predictor = filter === 1 ? left : filter === 2 ? up : filter === 3 ? Math.floor((left + up) / 2) : filter === 4 ? paeth(left, up, upperLeft) : 0;
      raw[row + 1 + x] = (reconstructed[x] - predictor + 256) & 255;
    }
    pixelRows.push(reconstructed);
  }
  function chunk(type, body) { const header = Buffer.alloc(8); header.writeUInt32BE(body.length); header.write(type, 4); return Buffer.concat([header, body, Buffer.alloc(4)]); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = colorType;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const pixelRows = [];

test('PNG decoder restores 8-bit grayscale/RGB/gray-alpha/RGBA pixels', () => {
  for (const colorType of [0, 2, 4, 6]) {
    pixelRows.length = 0;
    const decoded = decodePng(makePng({ colorType }));
    assert.equal(decoded.width, 9);
    assert.equal(decoded.height, 8);
    assert.equal(decoded.colorType, colorType);
    assert.equal(decoded.pixels[0], 0);
    assert.equal(decoded.pixels[(8 * decoded.channels)], 224);
  }
});

test('dHash is identical for the same image and far apart for opposite gradients', () => {
  pixelRows.length = 0; const forward = makePng({ colorType: 2 });
  pixelRows.length = 0; const reverse = makePng({ colorType: 2, reverse: true });
  const a = pngDHash(forward);
  assert.equal(hammingDistance(a, pngDHash(forward)), 0);
  assert.ok(hammingDistance(a, pngDHash(reverse)) >= 60);
});

test('non-PNG and unsupported PNG return null without throwing', () => {
  assert.equal(pngDHash(Buffer.from([0xff, 0xd8, 0xff])), null);
  pixelRows.length = 0; const interlaced = Buffer.from(makePng()); interlaced[28] = 1;
  assert.equal(decodePng(interlaced), null);
});

test('colour histogram separates solid red and blue and identical images have zero distance', () => {
  const solid = ([r, g, b]) => {
    const width = 9; const height = 8; const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) { const i = y * (width * 3 + 1) + 1 + x * 3; raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; }
    const chunk = (type, body) => { const header = Buffer.alloc(8); header.writeUInt32BE(body.length); header.write(type, 4); return Buffer.concat([header, body, Buffer.alloc(4)]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  };
  const red = pngColourProfile(solid([255, 0, 0])); const blue = pngColourProfile(solid([0, 0, 255]));
  assert.equal(colourHistogramDistance(red, red), 0);
  assert.ok(colourHistogramDistance(red, blue) > 1.5);
});
