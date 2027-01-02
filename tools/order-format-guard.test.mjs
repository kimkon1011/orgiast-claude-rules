import test from 'node:test';
import { createHash } from 'node:crypto';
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

import { launchTimeFromId, readOrders, normalizeToStandardBlocks, findUnreadable } from './lib/order-parse.mjs';
import { buildReissueBlock, parseOrderEntries } from './order-pickup-watch.mjs';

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
test('launchTimeFromId は時刻なしだけをJSTの23:59で補い、不正な日時は除外する', () => {
  assert.equal(launchTimeFromId(id), Date.parse('2026-12-18T09:00:00+09:00'));
  assert.equal(launchTimeFromId('20261210-pace-008'), Date.parse('2026-12-10T23:59:00+09:00'));
  assert.ok(Number.isNaN(launchTimeFromId('20260229-foo')));
  assert.ok(Number.isNaN(launchTimeFromId('20270101-9999-x')));
});
test('当日の時刻なしIDも補修する', () => {
  assert.equal(insert('## 指示 20261218-xx\n本文'), '## 指示 20261218-xx\n指示ID: 20261218-xx\n本文');
});
test('JSTで前後24時間以内に限定し、不正日時も除外', () => {
  for (const date of ['20261217-0959', '20261219-1001', '20261148-0900', '20261217-2500', '20261218-0960']) {
    assert.deepEqual(missing(heading.replace('20261218-0900', date)), []);
  }
  for (const date of ['20261217-1000', '20261218-1130', '20261219-1000']) {
    assert.equal(missing(heading.replace('20261218-0900', date)).length, 1);
  }
});
test('着手済みを除外', () => assert.deepEqual(missing(before, { pickedIds: new Set([id]) }), []));
test('同一IDでも後ろの見出しに区切りがなければ補い、先頭で読める場合は除外', () => {
  // 後ろのID行だけでは旧式で別ブロックにならないので区切りも検証する。
  assert.equal(insert(before + after), after + '\n---\n' + after);
  assert.deepEqual(missing(after + before), []);
});
test('本文中の取消文は対象外', () => assert.deepEqual(missing(`指示 ${id}（…）は取り消す。`), []));
test('見出し直後だけに挿入し、空行・末尾改行の有無も維持', () => {
  assert.equal(insert(before), after);
  assert.equal(insert(heading), heading + '\n' + canonical);
  assert.equal(insert(before + '\n' + heading), after + '\n---\n' + heading + '\n' + canonical);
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
  assert.ok(verifyOnlyInserted(before + before, after + '\n---\n' + after, [id, id]));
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
const report = 'owner-basis-findings.md';
// 登録対象は000と018。自PCを000として相互監視を試す。
const self = 'order-format-guard-heartbeat-000.json';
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
  const run = (deps = {}, args = []) => runCli(['--fixture-dir', dir, '--pc', '000', ...args], {
    now, config: { pcs: ['004'] }, inbox: item => inbox.push(item), runPickupWatch: () => runs.push(1),
    stdout: text => output.push(text), ...deps,
  });
  return { dir, file, write, read, inbox, runs, output, run, io: fixtureDeps(dir) };
}

// Drive v3 は ETag を返さないため、If-Match の代わりに PATCH 直前の版確認と直後の履歴を検査する。
async function fakeDrive(f, { changed = false, intervened = false, mismatches = 0 } = {}) {
  const calls = [];
  f.write(self, '{}');
  f.write(log, '');
  const heads = new Map();
  const prior = new Map();
  let reads = 0;
  const drive = await driveDeps({
    getOrderDriveToken: async () => 'fixture',
    findOrderDriveFile: async ({ name }) => fs.existsSync(f.file(name)) ? { id: name } : null,
    driveApi: async (token, url, opts) => {
      assert.equal(token, 'fixture');
      const { pathname, searchParams: params } = new URL(url);
      if (opts?.method === 'POST') {
        assert.equal(params.get('uploadType'), 'multipart');
        const [, meta, body] = opts.body.split('\r\n\r\n');
        const { name } = JSON.parse(meta.split('\r\n')[0]);
        assert.equal(name, report);
        calls.push(name + ':create');
        f.write(name, body.split('\r\n--')[0]);
        return Response.json({ id: name });
      }
      const name = pathname.split('/files/')[1].split('/')[0];
      const fields = params.get('fields');
      const head = heads.get(name) ?? 'v1';
      if (opts) {
        assert.equal(opts.method, 'PATCH');
        assert.equal(fields, 'headRevisionId');
        assert.equal(new Headers(opts.headers).has('If-Match'), false);
        assert.equal(calls.at(-1), name + ':check');
        calls.push(name + ':patch');
        f.write(name, opts.body);
        prior.set(name, head);
        const written = head === 'v1' ? 'v3' : 'v4';
        heads.set(name, written);
        return Response.json({ headRevisionId: written });
      }
      if (pathname.endsWith('/revisions')) {
        assert.equal(fields, 'nextPageToken,revisions(id,modifiedTime)');
        const page = params.get('pageToken');
        calls.push(name + ':history');
        if (!page) return Response.json({ nextPageToken: 'p+2', revisions: [{ id: prior.get(name), modifiedTime: ago(3) }] });
        assert.equal(page, 'p+2');
        const revisions = [{ id: head, modifiedTime: ago(1) }, { id: 'later', modifiedTime: ago(0) }];
        if (intervened && name === order) revisions.unshift({ id: 'other', modifiedTime: ago(2) });
        return Response.json({ revisions });
      }
      if (params.get('alt') === 'media') {
        calls.push(name + ':media');
        return new Response(f.read(name));
      }
      if (fields === 'headRevisionId') {
        calls.push(name + ':check');
        return Response.json({ headRevisionId: changed && name === order ? 'other' : head });
      }
      assert.equal(fields, 'headRevisionId,md5Checksum,modifiedTime');
      calls.push(name + ':meta');
      const stale = name === order && reads++ < mismatches;
      return Response.json({ headRevisionId: stale ? 'old' : head, modifiedTime: ago(0),
        md5Checksum: createHash('md5').update(stale ? '古い本文' : f.read(name)).digest('hex') });
    },
  });
  return { drive, calls, deps: {
    read: (name, fileId) => [order, log, report].includes(name) ? drive.read(name, fileId) : f.io.read(name),
    write: drive.write,
  } };
}
test('直前の版を確認して1回更新、読み戻し一致、ログ1行、通知なし', async t => {
  const f = fixture(t);
  f.write(order, before);
  const { deps, calls } = await fakeDrive(f);
  assert.equal(await f.run(deps), 0);
  assert.equal(await f.run(deps), 0);
  assert.equal(calls.filter(c => c === report + ':create').length, 1);
  assert.equal(calls.filter(c => c === report + ':patch').length, 1);
  assert.equal(f.read(report), '該当なし（照合 0 件）\n');
  for (const name of [order, log]) {
    assert.equal(calls.filter(c => c === name + ':patch').length, 1);
    assert.equal(calls.filter(c => c === name + ':history').length, 2);
  }
  assert.deepEqual(JSON.parse(f.read(self)), { pc: '000', at: ago(0) });
  assert.equal(f.read(order), after);
  assert.equal(f.read(log).trim().split('\n').length, 1);
  assert.match(f.read(log), /004.*行=1.*foo.*挿入済み/);
  assert.equal(f.inbox.length, 0);
});
test('PATCH直前の版変更は412で中止し競合を記録', async t => {
  const f = fixture(t);
  f.write(order, before);
  const { drive, deps, calls } = await fakeDrive(f, { changed: true });
  await assert.rejects(drive.write(order, after, await drive.read(order)), /^Error: 412 conflict$/);
  assert.equal(await f.run(deps), 0);
  assert.ok(!calls.includes(order + ':patch'));
  assert.equal(f.read(order), before);
  assert.match(f.read(log), /競合/);
  assert.equal(f.inbox.length, 0);
});
test('PATCHまでに入った版のIDを例外・通知・ログに残し、自動復元しない', async t => {
  const f = fixture(t);
  f.write(order, before);
  const { deps, calls } = await fakeDrive(f, { intervened: true });
  const errors = [];
  assert.equal(await f.run({ ...deps, stderr: (_, message) => errors.push(message) }), 1);
  assert.equal(errors.length, 1);
  assert.equal(f.inbox.length, 1);
  for (const message of [errors[0], f.inbox[0].text, f.read(log)]) assert.match(message, /上書きの疑い.*other/);
  assert.equal(calls.filter(c => c === order + ':patch').length, 1);
  assert.equal(f.read(order), after);
});
test('MD5不一致ならメタと本文を1回だけ再取得し、一致した版とBOMを返す', async t => {
  const f = fixture(t);
  const text = '\uFEFF' + before;
  f.write(order, text);
  for (const mismatches of [1, 2]) {
    const { drive, calls } = await fakeDrive(f, { mismatches });
    if (mismatches === 1) assert.deepEqual(await drive.read(order), { id: order, text, etag: 'v1', modifiedMs: now });
    else await assert.rejects(drive.read(order), /MD5 不一致/);
    assert.deepEqual(calls, ['meta', 'media', 'meta', 'media'].map(c => order + ':' + c));
  }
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
    const result = spawnSync(process.execPath, [cli, '--check-file', f.file(order)], { windowsHide: true, encoding: 'utf8' });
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
  assert.deepEqual(JSON.parse(f.read(self)), { pc: '000', at: ago(0) });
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
  assert.equal(f.output.filter(line => line.startsWith('通知予定')).length, 1);
  assert.ok(f.output.includes('該当なし（照合 0 件）'));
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

const otherId = '20261218-0910-999-beta';
const formats = [
  `## 指示ID ${id}（説明）`, `${heading}（説明）`, `${heading} 説明文（例）\n- ${canonical}`,
  `## ${id}（説明）`, canonical, `## 常設指示 ${id}`, `## order ${id}（例）`,
  `## ${canonical}`, `## 指示ID：${id}`, `\uFEFF${heading}\r\n本文\r\n`,
  `## 作業\n\n* 指示ID：${id}`, `## 作業\n**${canonical}**`,
  ...['ORDER', '追いかけ指示', '再送依頼', '追加', '訂正2', '追補'].map(k => `## ${k} ${id}｜説明`),
  ...[':', '：', '|'].map(mark => heading + mark + '説明'),
  `${heading}\n本文\n## 指示 ${otherId}`, `${heading}\r\n本文\r\n## 指示 ${otherId}\r\n- 指示ID：${otherId}`,
];
test('書式表で共通読取・見張り・補修後の旧式が一致し、再補修は不要', () => {
  for (const text of formats) {
    const expected = text.includes(otherId) ? [id, otherId] : [id];
    assert.deepEqual(readOrders(text).map(o => o.id), expected, text);
    assert.deepEqual(parseOrderEntries(text).map(o => o.id), expected, text);
    const normalized = normalizeToStandardBlocks(text);
    assert.equal(normalizeToStandardBlocks(normalized), normalized, text);
    const fixed = insert(text);
    const old = fixed.split(/^---\s*$/m).map(b => b.match(/指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/)?.[1]).filter(Boolean);
    assert.deepEqual(old, expected, text);
    assert.equal(insert(fixed), fixed, text);
    assert.ok(verifyOnlyInserted(text, fixed, missing(text).map(t => t.id)), text);
  }
});

function ownerFixture(t) {
  const f = fixture(t);
  const at = '2027-01-03T02:00:00+09:00';
  f.write('order-pickup-status.modified', at);
  const deps = { now: Date.parse(at), config: { pcs: ['008', '000', '014', '011'], peers: [] } };
  return { ...f, scan: (extra, args) => f.run({ ...deps, ...extra }, args) };
}

const block = (id, body = '') => `## 指示 ${id}\n指示ID: ${id}\n${body}\n`;
const validBasis = '担当の根拠: PC役割表#008 「その他イベント・Discord送信」';

test('補修不要の通常指示と代行は照合し、旧指示・定型・期間外を除いた件数で上書きする', async t => {
  const f = ownerFixture(t);
  f.write(report, '前回の記録');
  f.write('order-008.md', [
    block('20270102-2359-008-old', '担当の根拠: 前例'),
    block('20270103-0000-008-event', validBasis),
    block('20270103-0040-008-fuwa-patrol'),
    block('20270103-0050-008-event-r1', validBasis),
    block('20270105-0100-008-later'),
  ].join('---\n'));
  const original = '20270103-0000-008-event';
  f.write('order-011.md', buildReissueBlock({
    entry: { id: original, pc: '008', body: block(original, validBasis) },
    newId: original + '-to011-r1', pc: '011', reason: '心拍が古い', reassign: true,
  }));
  assert.equal(await f.scan(), 0);
  assert.equal(f.read(report), '該当なし（照合 3 件）\n');
  assert.deepEqual(f.inbox, []);
});

test('全PCを時刻順に照合し、warn・rejectは記録のみ、stopは同じ状態で1回だけ通知', async t => {
  const f = ownerFixture(t);
  const topic = 'kaizen-kinotec-contact';
  const first = block('20270103-0115-014-' + topic, '担当の根拠: 送信チェックをしているから014');
  const second = block('20270103-0120-000-' + topic, '担当の根拠: 全体設計だから000');
  f.write('order-014.md', first);
  f.write('order-000.md', second);
  assert.equal(await f.scan(), 0);
  assert.match(f.read(report), /OWNER_BASIS_NO_CITATION/);
  assert.match(f.read(report), /PC=000 ID=20270103-0120-000-.* OWNER_CHURN_NO_REASON/);
  assert.match(f.read(report), /OWNER_CHURN 担当が 1 回/);
  assert.equal(f.inbox.length, 0);

  f.write('order-014.md', first + '---\n' + block('20270103-0130-014-' + topic + '-r1'));
  f.write('order-000.md', second + '---\n' + block('20270103-0140-000-' + topic + '-r2'));
  f.write('order-008.md', block('20270103-0155-008-' + topic, validBasis));
  const prior = f.read(report);
  assert.equal(await f.scan({}, ['--dry-run']), 0);
  assert.match(f.output.join('\n'), /OWNER_CHURN 担当が 4 回付け替わった（014→000→014→000→008）/);
  assert.equal(f.read(report), prior);
  assert.equal(f.inbox.length, 0);
  assert.equal(await f.scan(), 0);
  assert.equal(f.inbox.length, 1);
  assert.match(f.inbox[0].text, /kaizen-kinotec-contact.*014→000→014→000→008/);
  assert.match(f.read(report), /PC=008 ID=20270103-0155-008-kaizen-kinotec-contact OWNER_CHURN /);
  assert.equal(f.read(report).match(/OWNER_CHURN_NO_REASON/g).length, 4);
  assert.equal(await f.scan(), 0);
  assert.equal(f.inbox.length, 1);
});

test('照合結果の412は版を読み直し、3回目も失敗したらattemptで報告する', async t => {
  const f = ownerFixture(t);
  f.write('order-008.md', block('20270103-0100-008-test'));
  const errors = [];
  let attempts = 0;
  const deps = {
    stderr: (...parts) => errors.push(parts.join(' ')),
    write: (name, text, old) => {
      if (name === report) {
        attempts++;
        assert.equal(old.text, attempts === 1 ? '' : String(attempts - 1));
        f.write(name, String(attempts));
        throw new Error('412 conflict');
      }
      return f.io.write(name, text, old);
    },
  };
  assert.equal(await f.scan(deps), 1);
  assert.equal(attempts, 3);
  assert.deepEqual(errors, [report + ' 412 conflict']);
});

test('1台の読み取り失敗後も別PCの補修と照合を続ける', async t => {
  const f = ownerFixture(t);
  const errors = [];
  f.write('order-014.md', '## 指示 20270103-0155-014-test\n' + validBasis);
  assert.equal(await f.scan({
    stderr: (...parts) => errors.push(parts.join(' ')),
    read: name => {
      if (name === 'order-008.md') throw new Error('読取失敗');
      return f.io.read(name);
    },
  }), 1);
  assert.deepEqual(errors, ['008 読取失敗']);
  assert.match(f.read('order-014.md'), /指示ID: 20270103-0155-014-test/);
  assert.match(f.read(report), /PC=014 .*OWNER_BASIS_PC_MISMATCH/);
  assert.equal(f.inbox.length, 0);
});

test('本文の引用・催促・取消・助詞で始まる言及は起動対象にも不明見出しにもならない', () => {
  for (const text of [`指示 ${id} は取り消す。`, `本文\n- ${canonical}`, `本文\n**${canonical}**`, `## 取消 ${id}\n- ${canonical}`,
    ...['開始確認の催促', '催促', '取消', '取り消し'].map(k => `## ${k} ${id}（例）`),
    ...['の補足', 'へ', 'は', 'を', 'と', 'に', 'が', 'も', 'について', 'から'].map(s => heading + ' ' + s)]) {
    assert.deepEqual(readOrders(text), [], text);
    assert.deepEqual(parseOrderEntries(text), [], text);
    assert.deepEqual(findUnreadable(text), [], text);
    assert.equal(insert(text), text);
  }
});
test('区切りだけを補い、段落・BOM・混在改行・末尾を保つ', () => {
  const tail = heading + '\r\n- 指示ID：' + id;
  const text = '\uFEFF段落\n' + tail;
  const fixed = '\uFEFF段落\n\r\n---\r\n' + tail;
  assert.equal(insert(text), fixed);
  assert.ok(verifyOnlyInserted(text, fixed, [id]));
  assert.equal(verifyOnlyInserted(text, fixed.replace('段落', '改変'), [id]), false);
});
test('--list-file は元の旧式可読性と未解析見出しをローカルだけで返す', async t => {
  const f = fixture(t);
  const unknown = '## 未知形式 20261218-0905-999-gamma';
  const text = [canonical, '## 指示 ' + otherId, '指示ID: ' + otherId, unknown].join('\n');
  f.write(order, text);
  let actual;
  assert.equal(await runCli(['--list-file', f.file(order)], {
    stdout: json => { actual = JSON.parse(json); }, getOrderDriveToken: () => assert.fail(),
  }), 0);
  assert.deepEqual(actual, { ids: [id, otherId], legacyUnreadable: [otherId], unreadable: [{ lineIndex: 3, heading: unknown }] });
  assert.equal(f.read(order), text);
});
