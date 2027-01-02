import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const drive = 'G:\\.shortcut-targets-by-id\\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\\gb-reports';
export function resolveGroboRequestDir({ env = process.env, home = os.homedir() } = {}) {
  const reports = env.GB_REPORTS_DIR || (fs.existsSync(drive) ? drive : path.join(home, 'gb-reports'));
  return env.GROBO_REQUEST_DIR || path.join(reports, 'grobo-requests');
}

export function readRequest(id, dir = resolveGroboRequestDir()) {
  if (!/^[\w-]+$/.test(id)) throw new Error('不正な依頼ID');
  const record = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (record.id !== id) throw new Error('依頼IDが記録と不一致');
  return record;
}
