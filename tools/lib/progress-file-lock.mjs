import fs from 'node:fs';
import path from 'node:path';

const EMPTY_LOCK_STALE_MS = 60_000;

export function acquireLock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let n = 0; n < 2; n++) {
    try {
      const fd = fs.openSync(file, 'wx', 0o600);
      fs.writeFileSync(fd, String(process.pid)); fs.closeSync(fd);
      return () => fs.unlinkSync(file);
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let pid;
      try {
        pid = Number(fs.readFileSync(file, 'utf8'));
      } catch (readErr) {
        if (readErr.code === 'ENOENT') continue;
        throw readErr;
      }
      if (!(pid > 0)) {
        // 中身が空や不正な場合
        try {
          const stat = fs.statSync(file);
          if (Date.now() - stat.mtimeMs >= EMPTY_LOCK_STALE_MS) {
            // 60秒以上前なら放置ロックとみなして削除し再試行
            try { fs.unlinkSync(file); } catch (unlinkErr) {
              if (unlinkErr.code !== 'ENOENT') throw unlinkErr;
            }
            continue;
          }
        } catch (statErr) {
          if (statErr.code === 'ENOENT') continue;
          throw statErr;
        }
        return null;
      }
      try { process.kill(pid, 0); return null; }
      catch (error) { if (error.code !== 'ESRCH') return null; try { fs.unlinkSync(file); } catch (unlinkErr) { if (unlinkErr.code !== 'ENOENT') throw unlinkErr; } }
    }
  }
  return null;
}
