import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  findMissingIdHeadings, findUnparsableHeadings, insertIdLines, verifyOnlyInserted,
  statusStale, runCli, fixtureDeps, driveDeps,
} from './order-format-guard.mjs';

const now = Date.parse('2026-12-18T10:00:00+09:00');
const ago = minutes => new Date(now - minutes * 60000).toISOString();
const id = '20261218-0900-004-foo';
const heading = '## 指示 ' + id;
const canonical = '指示ID: ' + id;
const before = heading + '\n本文\n';
const after = heading + '\n' + canonical + '\n本文\n';
const missing = (text, opts) => findMissingIdHeadings(text, { now, maxAgeHours: 24, ...opts });
const insert = text => insertIdLines(text, missing(text));

test('見出し直後の指示ID欠けを行番号付きで返す', () => {
  assert.deepEqual(missing(before), [{ lineIndex: 0, id, heading }]);
});
test('直後または空行の後に指示IDがある', () => {
  for (const gap of ['', '\n  \n']) assert.deepEqual(missing(heading + '\n' + gap + canonical), []);
});
test('JSTで24時間以内に限定し、未来・不正日時も除外', () => {
  for (const date of ['20261217-0959', '20261218-1001', '20261148-0900', '20261217-2500', '20261218-xx']) {
    assert.deepEqual(missing(heading.replace('20261218-0900', date)), []);
  }
  assert.equal(missing(heading.replace('20261218-0900', '20261217-1000')).length, 1);
});
test('着手済みを除外', () => assert.deepEqual(missing(before, { pickedIds: new Set([id]) }), []));
test('前後いずれかに指示ID付きの同一見出しがあれば除外', () => {
  assert.deepEqual(missing(before + after), []);
  assert.deepEqual(missing(after + before), []);
});
test('本文中の取消文は対象外', () => assert.deepEqual(missing(`指示 ${id}（…）は取り消す。`), []));
test('見出し直後だけに挿入し、空行・末尾改行の有無も維持', () => {
  assert.equal(insert(before), after);
  assert.equal(insert(heading), heading + '\n' + canonical);
  assert.equal(insert(before + '\n' + heading), after + '\n' + heading + '\n' + canonical);
  assert.equal(insert(after), after);
});
test('CRLFと混在改行、BOMを維持', () => {
  const crlf = s => s.replaceAll('\n', '\r\n');
  assert.equal(insert(crlf(before)), crlf(after));
  assert.equal(insert('\uFEFF' + crlf(before) + '末尾\n'), '\uFEFF' + crlf(after) + '末尾\n');
});
test('挿入行のID・件数・他の全行を検証', () => {
  assert.ok(verifyOnlyInserted(before, after, [id]));
  assert.ok(verifyOnlyInserted(heading, insert(heading), [id]));
  assert.ok(verifyOnlyInserted(before + before, after + after, [id, id]));
  assert.equal(verifyOnlyInserted(before, after.replace('本文', '本分'), [id]), false);
  assert.equal(verifyOnlyInserted(before, after, [id, id]), false);
  assert.equal(verifyOnlyInserted(before, after, ['other']), false);
  assert.equal(verifyOnlyInserted(before, after + canonical + '\n', [id]), false);
});
const bad = '## 指示 2026121-xx（桁不足）';
test('桁不足と標準判定器で読めない依頼だけを検出', () => {
  const other = '## 依頼 20261218-？';
  assert.deepEqual(findUnparsableHeadings([bad, heading, other, bad.slice(3)].join('\n')),
    [{ lineIndex: 0, heading: bad }, { lineIndex: 2, heading: other }]);
});

test('補足・催促・取り消しや本文中の元指示への言及は対象外', () => {
  const examples = [
    '## 補足 20261212-1920-004-cleaning-fee-check（…指示 20261212-1915 の前提訂正）',
    '## 追いかけ指示 20261217-0925-004-minpaku-daily-chase',
    '## 催促 20261217-1133-004-chase-rfq5（…）',
    '## 取り消し：指示 20261211-1852-011-regression-list-source（…）',
    '## 追補 指示 20261218-？',
    '## 訂正 指示 20261218-？',
    '## 追記 依頼 20261218-？',
    '## 復元 指示 20261218-？',
    '## order 20261210-011-hikkoshi-manual（…）',
    '### A. サンプル放置のカイゼン（元指示 20261216-1815-014-kaizen-seg-sample-stall と同じ内容）',
    '### 引き継ぐ事象（ありのまま・元指示 20261216-1255-014-kaizen-074 の原文）',
    '## 指示 の補足 20261218-？',
  ];
  assert.deepEqual(findUnparsableHeadings(examples.join('\n')), []);
});
test('ラベルとID表記に対応し、日付風の数字は6〜9桁に限定', () => {
  for (const keyword of ['指示', '指示ID', '依頼', '依頼ID']) {
    for (const digits of ['20261', '202612', '202612189', '2026121890']) {
      const line = `### 【重要】${keyword}：${digits}-？`;
      assert.equal(findUnparsableHeadings(line).length, [6, 9].includes(digits.length) ? 1 : 0, line);
    }
  }
});

const order = 'order-004.md';
const log = 'order-format-guard-log.md';
const self = 'order-format-guard-heartbeat-011.json';
const peer = 'order-format-guard-heartbeat-018.json';
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = name => path.join(dir, name);
  const write = (name, text) => fs.writeFileSync(file(name), text);
  const read = name => fs.readFileSync(file(name), 'utf8');
  const inbox = [], runs = [], output = [];
  write('order-pickup-status.md', 'ok');
  write('order-pickup-status.modified', ago(0));
  write(peer, JSON.stringify({ pc: '018', at: ago(0) }));
  const run = (deps = {}, args = []) => runCli(['--fixture-dir', dir, '--pc', '011', ...args], {
    now, config: { pcs: ['004'] }, inbox: item => inbox.push(item), runPickupWatch: () => runs.push(1),
    stdout: text => output.push(text), ...deps,
  });
  return { dir, file, write, read, inbox, runs, output, run, io: fixtureDeps(dir) };
}

// 通信部分だけを一時ファイルで置き換え、実際の PATCH ヘッダーも検査する。
async function fakeDrive(f, patch) {
  return driveDeps({
    getOrderDriveToken: async () => 'fixture',
    findOrderDriveFile: async ({ name }) => ({ id: name }),
    driveApi: async (token, url, opts) => {
      assert.equal(token, 'fixture');
      assert.match(url, /\/order-004\.md\?/);
      if (opts) return patch(opts);
      return new Response(f.read(order), { headers: { etag: '"v1"' } });
    },
  });
}
test('If-Match付き更新1回、読み戻し一致、ログ1行、通知なし', async t => {
  const f = fixture(t);
  f.write(order, before);
  let writes = 0;
  const drive = await fakeDrive(f, opts => {
    assert.equal(opts.method, 'PATCH');
    assert.equal(opts.headers['If-Match'], '"v1"');
    writes++;
    f.write(order, opts.body);
  });
  const deps = {
    read: (name, fileId) => name === order ? drive.read(name, fileId) : f.io.read(name),
    write: (...args) => args[0] === order ? drive.write(...args) : f.io.write(...args),
  };
  assert.equal(await f.run(deps), 0);
  assert.equal(await f.run(deps), 0);
  assert.equal(writes, 1);
  assert.equal(f.read(order), after);
  assert.equal(f.read(log).trim().split('\n').length, 1);
  assert.match(f.read(log), /004.*行=1.*foo.*挿入済み/);
  assert.equal(f.inbox.length, 0);
});
test('Driveの412は再試行せず競合を記録', async t => {
  const f = fixture(t);
  f.write(order, before);
  let attempts = 0;
  assert.equal(await f.run({ write: (...args) => {
    if (args[0] !== order) return f.io.write(...args);
    attempts++;
    throw new Error('412 Precondition Failed');
  } }), 0);
  assert.equal(attempts, 1);
  assert.equal(f.read(order), before);
  assert.match(f.read(log), /競合/);
});
test('--check-file は期間外の不備も表示して2、正常なら0', t => {
  const f = fixture(t);
  const cli = fileURLToPath(new URL('./order-format-guard.mjs', import.meta.url));
  for (const [text, code] of [[before.replace('2026', '2020'), 2], [bad, 2], [after, 0]]) {
    f.write(order, text);
    const result = spawnSync(process.execPath, [cli, '--check-file', f.file(order)], { encoding: 'utf8' });
    assert.equal(result.status, code, result.stderr);
    if (code) assert.ok(result.stdout.includes(text.split('\n')[0]));
    assert.equal(f.read(order), text);
  }
});
test('停止は45分超のみ代行し、最終更新ごとに1回通知', async t => {
  const f = fixture(t);
  assert.equal(statusStale(now - 45 * 60000, now, 45), false);
  assert.equal(statusStale(now - 46 * 60000, now, 45), true);
  f.write('order-pickup-status.modified', ago(46));
  await f.run();
  assert.equal(f.runs.length, 1);
  assert.match(f.inbox[0].text, /見張り停止（order-pickup-watch）/);
  await f.run();
  assert.equal(f.inbox.length, 1);
  const count = f.runs.length;
  f.write('order-pickup-status.modified', ago(44));
  await f.run();
  assert.equal(f.runs.length, count);
  assert.equal(f.inbox.length, 1);
});
test('自PCの心拍を保存し、相手の古い心拍・欠落ごとに1回通知', async t => {
  const f = fixture(t);
  f.write(peer, JSON.stringify({ pc: '018', at: ago(50) }));
  await f.run();
  await f.run();
  assert.deepEqual(JSON.parse(f.read(self)), { pc: '011', at: ago(0) });
  assert.equal(f.inbox.length, 1);
  assert.match(f.inbox[0].text, /guard 停止（018）/);
  fs.unlinkSync(f.file(peer));
  await f.run();
  await f.run();
  assert.equal(f.inbox.length, 2);
});
test('読み戻し不一致は記録・通知し再上書きしない', async t => {
  const f = fixture(t);
  f.write(order, before);
  const code = await f.run({ stderr: () => {}, write: (name, text, old) =>
    f.io.write(name, name === order ? text + '追記' : text, old) });
  assert.equal(code, 1);
  assert.equal(f.read(order), after + '追記');
  assert.match(f.inbox[0].text, /読み戻し不一致/);
  assert.match(f.read(log), /読み戻し不一致/);
});
test('ETagが無ければ上書きしない', async t => {
  const f = fixture(t);
  f.write(order, before);
  assert.equal(await f.run({ stderr: () => {}, read: name => name === order ? { text: before } : f.io.read(name) }), 1);
  assert.equal(f.read(order), before);
  assert.match(f.read(log), /ETag/);
});
test('dry-runは不備と代行予定を表示し副作用なし', async t => {
  const f = fixture(t);
  f.write(order, before + bad);
  f.write('order-pickup-status.modified', ago(50));
  const snapshot = () => fs.readdirSync(f.dir).map(name => [name, f.read(name)]);
  const initial = snapshot();
  assert.equal(await f.run({}, ['--dry-run']), 0);
  assert.deepEqual(snapshot(), initial);
  assert.equal(f.inbox.length + f.runs.length, 0);
  assert.match(f.output.join('\n'), /挿入予定/);
  assert.match(f.output.join('\n'), /代行予定/);
});
const recentBad = '## 依頼 20261218-？';
test('解析不能通知はJSTの期間内だけを全PCでまとめ、行移動・走査順によらず集合ごとに1回', async t => {
  const f = fixture(t);
  const boundary = '## 【重要】指示ID: 20261217-1000-？';
  const deps = { config: { pcs: ['004', '014'] } };
  f.write(order, [bad, recentBad, '## 指示 20261217-0959-？', '## 指示 20261218-1001-？',
    '## 指示 20261218-2460-？', '## 指示 20261131-？'].join('\n'));
  f.write('order-014.md', boundary);
  assert.equal(await f.run(deps, ['--dry-run']), 0);
  assert.equal(f.output.length, 1);
  assert.equal(f.inbox.length, 0);
  assert.equal(await f.run(deps), 0);
  assert.deepEqual(f.inbox.map(item => item.text), [
    `指示見出しを解析できません\nPC=004 2行目 ${recentBad}\nPC=014 1行目 ${boundary}`,
  ]);
  f.write(order, recentBad);
  assert.equal(await f.run({ config: { pcs: ['014', '004'] } }), 0);
  assert.equal(f.inbox.length, 1);
  assert.equal(await f.run({ config: { pcs: ['004', '014'], maxAgeHours: 10 } }), 0);
  assert.equal(f.inbox.length, 2);
  assert.ok(f.inbox[1].text.includes(recentBad));
  assert.ok(!f.inbox[1].text.includes(boundary));
  assert.equal(await f.run(deps), 0);
  assert.equal(f.inbox.length, 2);
});
test('summary・最新報告・ackを尊重し、同じ解析不能見出しは1回だけ通知', async t => {
  const f = fixture(t);
  f.write(order, before + recentBad);
  for (const [name, text] of [['summary-004.md', id], ['latest-order-poll-004.md', canonical],
    ['order-pickup-ack-004.json', JSON.stringify({ launched: [id] })]]) {
    f.write(name, text);
    assert.equal(await f.run(), 0);
    assert.equal(f.read(order), before + recentBad);
    fs.unlinkSync(f.file(name));
  }
  assert.equal(f.inbox.length, 1);
  assert.ok(f.inbox[0].text.includes(recentBad));
});
