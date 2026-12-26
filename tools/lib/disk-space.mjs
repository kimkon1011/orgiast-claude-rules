import fs from 'node:fs';
import path from 'node:path';

export const GiB = 1024 ** 3;
export const LOW_DISK = 15 * GiB;
export const RELIEF_DISK = 40 * GiB;

// A first clone may not have a root yet. Use the nearest existing ancestor.
export function freeBytes(directory) {
  let current = path.resolve(directory);
  for (;;) {
    try {
      const { bavail, bsize } = fs.statfsSync(current);
      return bavail * bsize;
    } catch (error) {
      const parent = path.dirname(current);
      if (error.code !== 'ENOENT' || parent === current) throw error;
      current = parent;
    }
  }
}
