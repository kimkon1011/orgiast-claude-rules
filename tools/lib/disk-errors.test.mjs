// disk-errors のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeDiskErrors, readDiskErrors, collectDiskErrors, isolationGuide, diskLettersScript } from './disk-errors.mjs';

const row = (disk, id, count, last = '2027-01-02T03:04:05.0000000Z', capped = false) => ({ disk, id, count, last, capped });
const ok = (rows) => ({ error: false, rows });
const D = { 0: ['D'] };

// call のモックを作る。args の最後の要素（スクリプト本文）が diskLettersScript かで返し分ける
const mockCall = ({ counts, letters, lettersFail }) => async (_file, args) => {
  const script = args[args.length - 1];
  if (script === diskLettersScript) {
    if (lettersFail === 'throw') throw new Error('letters failed');
    if (lettersFail === 'broken') return { stdout: 'not json' };
    return { stdout: JSON.stringify({ rows: letters || [] }) };
  }
  if (typeof counts === 'string') return { stdout: counts };
  return { stdout: JSON.stringify(ok(counts || [])) };
};

test('Id 7 が1件で fault', () => {
  const r = summarizeDiskErrors(ok([row(0, 7, 1)]), D);
  assert.equal(r.status, 'fault');
  assert.equal(r.faults.length, 1);
  assert.deepEqual(r.faults[0].counts, { 7: 1, 51: 0, 153: 0 });
  assert.equal(r.faults[0].capped, false);
  assert.deepEqual(r.faults[0].letters, ['D']);
  assert.equal(r.detail, 'Harddisk0（D:） Event 7=1件 最新 2027-01-02T03:04:05Z');
});

test('Id 51 が1件で fault', () => {
  const r = summarizeDiskErrors(ok([row(0, 51, 1)]), D);
  assert.equal(r.status, 'fault');
  assert.match(r.detail, /Event 51=1件/);
});

test('Id 153 が9件だけなら ok', () => {
  const r = summarizeDiskErrors(ok([row(0, 153, 9)]), D);
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.faults, []);
  assert.equal(r.detail, '直近24時間に故障の兆しなし');
});

test('Id 153 が10件で fault', () => {
  const r = summarizeDiskErrors(ok([row(0, 153, 10)]), D);
  assert.equal(r.status, 'fault');
  assert.match(r.detail, /Event 153=10件/);
});

test('複数ディスクは ／ でつなぐ', () => {
  const r = summarizeDiskErrors(ok([
    row(0, 7, 2),
    row(1, 51, 3),
  ]), { 0: ['C', 'E'], 1: ['F'] });
  assert.equal(r.status, 'fault');
  assert.equal(r.faults.length, 2);
  assert.match(r.detail, /^Harddisk0（C:・E:） Event 7=2件 最新 .+／Harddisk1（F:） Event 51=3件 最新 /);
});

test('ドライブ文字なしは（ドライブ不明）', () => {
  const r = summarizeDiskErrors(ok([row(2, 7, 1)]), {});
  assert.equal(r.status, 'fault');
  assert.match(r.detail, /^Harddisk2（ドライブ不明） /);
});

test('空なら ok', () => {
  const r = summarizeDiskErrors(ok([]), {});
  assert.equal(r.status, 'ok');
  assert.equal(r.detail, '直近24時間に故障の兆しなし');
});

test('capped は該当の Id だけ「以上」', () => {
  const r = summarizeDiskErrors(ok([row(0, 7, 300, undefined, true), row(0, 153, 12)]), D);
  assert.equal(r.status, 'fault');
  assert.equal(r.faults[0].capped, true);
  assert.equal(r.detail, 'Harddisk0（D:） Event 7=300件以上 Event 153=12件 最新 2027-01-02T03:04:05Z');
});

test('capped でない Id は「以上」を付けない', () => {
  const r = summarizeDiskErrors(ok([row(0, 7, 689)]), D);
  assert.equal(r.status, 'fault');
  assert.equal(r.detail, 'Harddisk0（D:） Event 7=689件 最新 2027-01-02T03:04:05Z');
});

test('0件の Id は書かない', () => {
  const r = summarizeDiskErrors(ok([row(0, 7, 689), row(0, 153, 3)]), D);
  assert.equal(r.status, 'fault');
  assert.equal(r.detail, 'Harddisk0（D:） Event 7=689件 Event 153=3件 最新 2027-01-02T03:04:05Z');
});

test('error=true なら unknown', () => {
  assert.deepEqual(summarizeDiskErrors({ error: true }, D), {
    status: 'unknown',
    faults: [],
    detail: 'ディスクエラーの確認失敗',
  });
});

test('rows がなければ unknown', () => {
  assert.equal(summarizeDiskErrors({ error: false }, D).status, 'unknown');
  assert.equal(summarizeDiskErrors(null, D).status, 'unknown');
  assert.equal(summarizeDiskErrors('x', D).status, 'unknown');
});

test('rows の形が壊れていれば unknown', () => {
  assert.equal(summarizeDiskErrors(ok([row(0, 7, 0)]), D).status, 'unknown');
  assert.equal(summarizeDiskErrors(ok([row(0, 11, 1)]), D).status, 'unknown');
  assert.equal(summarizeDiskErrors(ok([null]), D).status, 'unknown');
});

test('readDiskErrors は壊れた JSON で unknown', async () => {
  const r = await readDiskErrors(mockCall({ counts: 'not json', letters: [] }));
  assert.equal(r.status, 'unknown');
});

test('readDiskErrors は件数側の call の例外で unknown', async () => {
  const r = await readDiskErrors(async (_file, args) => {
    const script = args[args.length - 1];
    if (script === diskLettersScript) return { stdout: JSON.stringify({ rows: [] }) };
    throw new Error('spawn failed');
  });
  assert.equal(r.status, 'unknown');
});

test('readDiskErrors は正常な JSON をまとめる', async () => {
  const r = await readDiskErrors(mockCall({ counts: [row(0, 7, 1)], letters: [{ disk: 0, letter: 'D' }] }));
  assert.equal(r.status, 'fault');
  assert.equal(r.detail, 'Harddisk0（D:） Event 7=1件 最新 2027-01-02T03:04:05Z');
  // 文字列で返る call でも読める
  const r2 = await readDiskErrors(async (_file, args) => {
    const script = args[args.length - 1];
    if (script === diskLettersScript) return JSON.stringify({ rows: [{ disk: 0, letter: 'D' }] });
    return JSON.stringify(ok([row(0, 7, 1)]));
  });
  assert.equal(r2.status, 'fault');
});

test('文字側だけ失敗しても fault（ドライブ不明）になる', async () => {
  const r = await readDiskErrors(mockCall({ counts: [row(0, 7, 1)], lettersFail: 'throw' }));
  assert.equal(r.status, 'fault');
  assert.match(r.detail, /^Harddisk0（ドライブ不明） Event 7=1件/);
  // 壊れた JSON でも同じ
  const r2 = await readDiskErrors(mockCall({ counts: [row(0, 7, 1)], lettersFail: 'broken' }));
  assert.equal(r2.status, 'fault');
  assert.match(r2.detail, /^Harddisk0（ドライブ不明） Event 7=1件/);
});

test('文字が取れたら（D:）と出る', async () => {
  const r = await readDiskErrors(mockCall({ counts: [row(0, 7, 1)], letters: [{ disk: 0, letter: 'D' }] }));
  assert.equal(r.status, 'fault');
  assert.match(r.detail, /^Harddisk0（D:） Event 7=1件/);
});

test('win32 以外の collectDiskErrors は skipped', async () => {
  for (const platform of ['linux', 'darwin']) {
    assert.deepEqual(await collectDiskErrors({ platform }), { status: 'skipped', faults: [], detail: 'skipped' });
  }
});

test('isolationGuide は決まり R-1686 の1文字列', () => {
  assert.equal(typeof isolationGuide, 'string');
  assert.match(isolationGuide, /^決まり R-1686：交換を待つ前に今すぐ切り離しを始める。/);
});

test('件数側が先に失敗しても未処理の拒否にせず unknown', async () => {
  const unhandled = [];
  const onUnhandled = (error) => unhandled.push(error);
  process.on('unhandledRejection', onUnhandled);
  try {
    const r = await readDiskErrors(async (file, args) => {
      if (args.at(-1) !== diskLettersScript) throw new Error('timeout');
      await new Promise((resolve) => setTimeout(resolve, 30));
      return '{"rows":[]}';
    });
    assert.equal(r.status, 'unknown');
    assert.deepEqual(unhandled, []);
  } finally { process.off('unhandledRejection', onUnhandled); }
});
