import fs from 'node:fs';

let counter = 0;
const delays = [25, 50, 100, 200, 400, 800];

export function writeFileDurableSync(file, data, { mode, platform = process.platform } = {}) {
  const bytes = typeof data === 'string' ? Buffer.from(data) : data;
  const tmp = `${file}.${process.pid}.${++counter}.tmp`;
  const fd = fs.openSync(tmp, 'wx', mode);
  try {
    try {
      for (let offset = 0; offset < bytes.length;) {
        const written = fs.writeSync(fd, bytes, offset, bytes.length - offset);
        if (!written) throw new Error(`No progress writing ${tmp}`);
        offset += written;
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    for (let attempt = 0; ; attempt++) {
      try { return fs.renameSync(tmp, file); }
      catch (error) {
        if (platform !== 'win32' || !['EPERM', 'EBUSY'].includes(error.code) || attempt >= delays.length) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delays[attempt]);
      }
    }
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

export function writeJsonDurableSync(file, value, { space, mode } = {}) {
  writeFileDurableSync(file, JSON.stringify(value, null, space) + '\n', { mode });
}

export function parseStateJson(file, text, fallback) {
  if (/[^\0\s]/.test(text)) return JSON.parse(text);
  const backup = `${file}.corrupt-${new Date().toISOString().replace(/[^a-z0-9]/gi, '')}`;
  fs.renameSync(file, backup);
  console.error(`破損した状態ファイルを退避しました: ${backup}`);
  return fallback;
}
