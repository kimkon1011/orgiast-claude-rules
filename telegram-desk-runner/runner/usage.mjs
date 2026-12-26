import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readPace } from './pace.mjs';
import { usageRecord } from '../src/usage.js';

export function usagePath(root = join(import.meta.dirname,'../.desk-runner')) {
  return process.env.RUNNER_USAGE_FILE || join(root,'usage.jsonl');
}

export async function measure({ row, root, usageFile, paceDir, now = Date.now }) {
  try {
    return await startMeasurement(row,root,usageFile,paceDir,now);
  } catch {
    console.warn('実行記録を開始できませんでした');
    return { launch() {}, snapshot() {}, write() {} };
  }
}

async function startMeasurement(row,root,usageFile,paceDir,now) {
  const startedAt = new Date(now()).toISOString();
  const start = await readPace(paceDir,Date.parse(startedAt));
  let engine = null, switched = false, launches = 0, entry;
  function launch(name, alternate = false) {
    engine = name;
    switched ||= alternate;
    launches++;
  }
  async function snapshot(state) {
    if (entry?.state === state) return entry;
    try {
      const endedAt = new Date(now()).toISOString();
      const end = await readPace(paceDir,Date.parse(endedAt));
      entry = usageRecord(row,{ startedAt, endedAt, launches, engine, switched, state, start, end });
      if (!entry) throw Error();
      return entry;
    } catch {
      console.warn('実行記録を作成できませんでした');
    }
  }
  async function write(state) {
    try {
      const record = await snapshot(state);
      if (!record) return;
      const file = usageFile || usagePath(root);
      await mkdir(dirname(file),{ recursive:true, mode:0o700 });
      await appendFile(file,JSON.stringify(record)+'\n',{ mode:0o600 });
    } catch {
      console.warn('手元の実行記録を保存できませんでした');
    }
  }
  return { launch, snapshot, write };
}
