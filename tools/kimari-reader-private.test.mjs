import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENERALIZED_NOTE } from './board-to-github.mjs';
import { build } from './kimari-reader-build.mjs';
import { sync } from './kimari-reader-sync.mjs';
import { privateRepo, readRule, sha256 } from './lib/rules-source.mjs';

const { join } = path;
const read = file => fs.readFileSync(file, 'utf8');
function put(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}
function tree(dir) {
  return fs.readdirSync(dir, { recursive: true }).sort().map(name => {
    const file = join(dir, name);
    const stat = fs.statSync(file);
    return [name, stat.mtimeMs, stat.isFile() && read(file)];
  });
}
const rule = (id, body, title = '試験用', scene = '練習中') =>
  `# ${id} ${title}\n\n**使う場面**: ${scene}\n\n${body}\n\n## 背景\n\n架空の背景欄\n\n## 出所\n\n架空の出所欄\n`;

function fixture(t) {
  const home = fs.mkdtempSync(join(os.tmpdir(), 'reader copy '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = join(home, 'repo'), base = join(home, '.claude/orgiast-rules-copy');
  const out = join(home, 'site'), dir = join(home, '.claude/private');
  const maskFile = join(dir, 'kimari-reader-mask.json');
  const names = join(dir, 'public-text-names.json');
  const prev = process.env.PUBLIC_TEXT_PRIVATE_NAMES;
  process.env.PUBLIC_TEXT_PRIVATE_NAMES = names;
  t.after(() => {
    if (prev === undefined) delete process.env.PUBLIC_TEXT_PRIVATE_NAMES;
    else process.env.PUBLIC_TEXT_PRIVATE_NAMES = prev;
  });
  const config = (readerEnabled, enabled = true) =>
    put(join(root, 'config/rules-source.json'), { repo: privateRepo, enabled, pcs: [], readerEnabled });
  config(true);
  put(join(root, 'config/staff-locations.json'), { people: [{ names: ['仮ラベル甲'] }] });
  put(join(root, 'config/internal-senders.json'), { lineDisplayNames: ['仮ラベル乙'] });
  put(names, { names: ['仮ラベル丙'], romaji: ['mocklabel'] });
  put(maskFile, ['伏せる語']);
  put(join(root, 'INDEX.md'), '目次');
  const publish = (id, text = '公開版\n') => put(join(root, 'kimari', id + '.md'), text);
  publish('R-001');
  const install = (entries = {}, version = 'v1', at = Date.now()) => {
    const files = {};
    for (const [file, text] of Object.entries({
      'INDEX.md': '写しの目次', 'rules/R-001.md': rule('R-001', '更新版'), ...entries,
    })) {
      put(join(base, version, file), text);
      files[file] = sha256(text);
    }
    const manifest = JSON.stringify({ version, files, algorithm: 'SHA-256' });
    put(join(base, version, 'manifest.json'), manifest);
    put(join(base, 'current.json'), { repo: privateRepo, version, manifestSha256: sha256(manifest),
      commit: 'a'.repeat(40), lastSuccessAt: new Date(at).toISOString() });
  };
  return { home, root, out, dir, base, names, maskFile, config, publish, install,
    run: options => build({ home, root, out, maskFile, ...options }),
    page: (id = 'R-001') => read(join(out, 'public/kimari', id + '.md')) };
}

test('切・未設定・文字列では従来の全生成物の hash を保ち、他の利用者の選択を変えない', t => {
  const f = fixture(t);
  f.install();
  for (const flag of [false, undefined, 'true']) {
    f.config(flag);
    const result = f.run();
    assert.deepEqual(Object.keys(result), ['changed', 'files', 'hash']);
    assert.equal(result.hash, '8808d437a96ff27cb59c8dd17ffede682107ad1a91f1f1e784fd94c1a402368d');
    assert.equal(f.page(), '公開版\n');
    assert.match(readRule('R-001', { repo: f.root, home: f.home }), /更新版/);
  }
  f.config(true, false);
  assert.equal(f.run().reason, 'pc-not-selected');
  assert.equal(f.run({ previewPrivate: true }).source, 'public');
  put(join(f.root, 'config/rules-source.json'), { repo: privateRepo, readerEnabled: true, enabled: false, pcs: ['042'] });
  const previous = process.env.ORGIAST_PC_NUMBER;
  try {
    process.env.ORGIAST_PC_NUMBER = '042';
    assert.equal(f.run().source, 'private');
    process.env.ORGIAST_PC_NUMBER = '041';
    assert.equal(f.run().reason, 'pc-not-selected');
  } finally {
    if (previous === undefined) delete process.env.ORGIAST_PC_NUMBER;
    else process.env.ORGIAST_PC_NUMBER = previous;
  }
});

test('公開済みの直下の決まりだけを整形し、囲み・背景・出所を外し、伏せ字を通す', t => {
  const f = fixture(t);
  const extra = ['kimari/別.md', 'portable-knowhow/a.md', 'protocols/b.md', 'rules/R-001.md'];
  for (const file of extra) put(join(f.root, file), '従来の資料');
  f.install({
    'rules/R-001.md': rule('R-001', '~~~~~~text\n一行目\n伏せる語 ?token=例\n~~~~~~').replaceAll('\n', '\r\n'),
    'rules/R-9876.md': rule('R-9876', '未掲載の例'),
    'portable-knowhow/a.md': '別の資料', 'protocols/b.md': '別の資料',
  });
  const result = f.run();
  assert.equal(result.counts.adopted, 1);
  assert.equal(result.counts.privateOnly, 1);
  assert.equal(f.page(), '# R-001 試験用\n\n**使う場面**: 練習中\n\n一行目\n（名前） ?token=（非表示）\n');
  assert.equal(read(join(f.out, 'public/INDEX.md')), '目次');
  for (const file of extra) assert.equal(read(join(f.out, 'public', file)), '従来の資料');
  assert.doesNotMatch(JSON.stringify([tree(f.out), result]), /R-9876|未掲載の例|背景欄|出所欄|別の資料|写しの目次/);
});

test('採用のうち本文が変わる番号だけを数え、題・場面・改行コード・末尾改行の差は除く', t => {
  const f = fixture(t);
  const entries = {};
  for (const [id, body] of [
    ['R-001', '公開側の追記あり\n二行目\n'],
    ['R-002', '一行目\n二行目\n'],
    ['R-003', '一行目\r\n二行目'],
    ['R-004', '一行目\n二行目\n\n'],
    ['R-005', '一行目\n二行目\n'],
  ]) {
    f.publish(id, `# ${id} 試験用\n\n**使う場面**: 練習中\n\n${body}`);
    entries[`rules/${id}.md`] = rule(id, '一行目\n二行目', id === 'R-004' ? '新題' : '試験用',
      id === 'R-005' ? '別の場面' : '練習中');
  }
  f.install(entries);
  const { counts, lists } = f.run({ previewPrivate: true });
  assert.deepEqual(lists.adopted, ['R-001', 'R-002', 'R-003', 'R-004', 'R-005']);
  assert.equal(counts.adopted, 5);
  assert.deepEqual(lists.changed, ['R-001']);
  assert.equal(counts.changed, 1);
});

test('一般化済み・未移行は公開ファイルを保ち、本文の差だけを一覧に出す', t => {
  const f = fixture(t);
  const generalized = id => `# ${id} 旧題\n\n**使う場面**: 旧場面\n\n${GENERALIZED_NOTE}\n\n同文\n`;
  f.publish('R-001', generalized('R-001'));
  f.publish('R-002', generalized('R-002'));
  f.publish('R-003', '# R-003\n\n（この行は非公開のため未移行）\n');
  f.install({ 'rules/R-002.md': rule('R-002', '同文'), 'rules/R-003.md': rule('R-003', '未掲載の例') });
  assert.deepEqual(f.run({ previewPrivate: true }).lists.generalized, ['R-001', 'R-003']);
  assert.equal(f.run().counts.adopted, 0);
  for (const id of ['R-001', 'R-002', 'R-003']) assert.equal(f.page(id), read(join(f.root, 'kimari', id + '.md')));
});

test('題・場面・本文・英字の検査と非公開だけの参照を保留し、preview は番号と kind だけで書込みなし', t => {
  const f = fixture(t);
  f.config(false);
  const entries = { 'rules/R-9876.md': rule('R-9876', '未掲載の例'), 'reserved/R-9875.md': '予約' };
  for (const [id, ...args] of [
    ['R-002', '練習', '仮ラベル甲'], ['R-003', '練習', '題', '仮ラベル乙'],
    ['R-004', '仮ラベル丙'], ['R-005', 'MOCKLABEL'], ['R-006', '株式会社架空テスト'],
    ['R-007', '参照 [手順](R-9876.md)'], ['R-008', '参照 R-9875'],
  ]) {
    f.publish(id);
    entries['rules/' + id + '.md'] = rule(id, ...args);
  }
  f.install(entries);
  const before = tree(f.home);
  const stdout = execFileSync(process.execPath, [fileURLToPath(new URL('./kimari-reader-build.mjs', import.meta.url)),
    '--preview-private', '--json'], { cwd: f.root, windowsHide: true, encoding: 'utf8',
    env: { ...process.env, ORGIAST_HOME: f.home, KIMARI_READER_MASK_FILE: f.maskFile } });
  assert.deepEqual(tree(f.home), before);
  assert.doesNotMatch(stdout, /仮ラベル|mocklabel|株式会社|未掲載|更新版|match/i);
  const { counts, lists } = JSON.parse(stdout);
  assert.deepEqual(counts, { adopted: 1, changed: 1, held: 7, generalized: 0, publicOnly: 0, privateOnly: 1 });
  assert.deepEqual(lists.adopted, ['R-001']);
  assert.deepEqual(lists.changed, ['R-001']);
  assert.deepEqual(lists.privateOnly, ['R-9876']);
  assert.deepEqual(lists.held.map(item => item.kinds), [
    ['person'], ['person'], ['person'], ['person'], ['company'], ['private_reference'], ['private_reference'],
  ]);
  f.config(true);
  const result = f.run();
  assert.deepEqual(result.counts, counts);
  assert.match(f.page(), /更新版/);
  for (const { id } of lists.held) assert.equal(f.page(id), '公開版\n');
  assert.doesNotMatch(JSON.stringify([tree(f.out), result]), /R-987[56]|仮ラベル|mocklabel|株式会社/i);
});

test('未取得・破損・境界不明・名簿欠落や破損では全体を公開版に戻す', t => {
  const f = fixture(t);
  f.publish('R-002');
  const baseline = f.run();
  assert.equal(baseline.reason, 'copy-missing');
  const message = execFileSync(process.execPath, [fileURLToPath(new URL('./kimari-reader-build.mjs', import.meta.url)),
    '--out', f.out], { cwd: f.root, windowsHide: true, encoding: 'utf8',
    env: { ...process.env, ORGIAST_HOME: f.home, KIMARI_READER_MASK_FILE: f.maskFile } });
  assert.match(message, /公開版を使用・copy-missing/);
  const check = reason => {
    const result = f.run();
    assert.equal(result.reason, reason);
    assert.equal(result.source, 'public');
    assert.equal(result.counts.adopted, 0);
    assert.equal(result.counts.changed, 0);
    const { lists } = f.run({ previewPrivate: true });
    assert.deepEqual(lists.adopted, []);
    assert.deepEqual(lists.changed, []);
    assert.equal(result.hash, baseline.hash);
  };
  const entries = { 'rules/R-002.md': rule('R-002', '練習') };
  f.install(entries);
  assert.equal(f.run().counts.adopted, 2);
  put(join(f.base, 'v1/rules/R-002.md'), '改変');
  check('copy-invalid');
  f.install({ 'rules/R-002.md': '本文\n\n## 背景\n\n補足' }, 'v2');
  check('copy-invalid');
  f.install(entries, 'v3');
  for (const file of [f.names, join(f.root, 'config/staff-locations.json'), join(f.root, 'config/internal-senders.json')]) {
    const data = read(file);
    fs.unlinkSync(file);
    check('names-unavailable');
    put(file, '{');
    check('names-unavailable');
    put(file, data);
    assert.equal(f.run().counts.adopted, 2);
  }
});

test('検査途中の例外は先に通った番号にも適用し、例外の内容は返さない', t => {
  const f = fixture(t);
  f.publish('R-002');
  f.install({ 'rules/R-002.md': rule('R-002', '例外テスト') });
  const replace = String.prototype.replace;
  const mock = t.mock.method(String.prototype, 'replace', function (...args) {
    if (String(this) === '試験用\n練習中\n例外テスト') throw Error('例外テスト');
    return replace.apply(this, args);
  });
  const result = f.run();
  mock.mock.restore();
  assert.equal(result.reason, 'check-failed');
  assert.doesNotMatch(JSON.stringify(result), /例外テスト/);
  assert.equal(f.page(), '公開版\n');
  assert.equal(f.run().counts.adopted, 2);
});

test('status と current の新しい成功時刻から48時間ちょうどは通し、超えたら公開版', t => {
  const f = fixture(t);
  const at = Date.now(), limit = 48 * 3600_000;
  const run = ms => f.run({ now: () => at + ms });
  f.install({}, 'v1', at);
  const status = offset => put(join(f.base, 'status.json'), { lastSuccessAt: new Date(at + offset).toISOString() });
  status(-1000);
  assert.equal(run(limit).source, 'private');
  assert.equal(run(limit + 1).reason, 'copy-stale');
  assert.equal(f.page(), '公開版\n');
  status(1000);
  assert.equal(run(limit + 1000).source, 'private');
  assert.equal(run(limit + 1001).reason, 'copy-stale');
});

test('archive・reserved・欠番は公開だけ。2%までは採用し、超えたら全体を戻す', t => {
  const f = fixture(t);
  const entries = {};
  for (let n = 2; n <= 100; n++) {
    const id = 'R-' + String(n).padStart(3, '0');
    f.publish(id);
    entries['rules/' + id + '.md'] = rule(id, '更新版');
  }
  f.install(entries);
  assert.equal(f.run().counts.adopted, 100);
  for (const [folder, id] of [['archive', 'R-002'], ['reserved', 'R-003']]) {
    delete entries['rules/' + id + '.md'];
    entries[folder + '/' + id + '.md'] = '対象外';
  }
  f.install(entries, 'v2');
  assert.deepEqual(f.run({ previewPrivate: true }).lists.publicOnly, ['R-002', 'R-003']);
  assert.equal(f.run().counts.adopted, 98);
  assert.equal(f.page('R-002'), '公開版\n');
  assert.equal(f.page('R-003'), '公開版\n');
  delete entries['rules/R-004.md'];
  f.install(entries, 'v3');
  const result = f.run();
  assert.equal(result.reason, 'too-many-public-only');
  assert.equal(result.counts.publicOnly, 3);
  assert.equal(f.page(), '公開版\n');
});

test('生成中の写しの切替は次回に反映し、同じ HEAD でも掲載内容で再公開する', async t => {
  const f = fixture(t);
  const key = randomUUID();
  put(join(f.dir, 'kimari-reader-key.txt'), key);
  f.publish('R-002');
  const install = version => f.install(Object.fromEntries(['R-001', 'R-002', 'R-9876'].map(id =>
    ['rules/' + id + '.md', rule(id, version)])), version);
  install('v1');
  const calls = [];
  const run = options => sync({ home: f.home, repo: f.root, out: f.out, maskFile: f.maskFile,
    rev: () => 'same', dirty: () => false, inform: () => {},
    vercel: () => { calls.push([f.page(), f.page('R-002')]); return 'stub'; },
    request: url => ({ status: url.includes(key) ? 200 : 404 }), ...options });
  const record = () => JSON.parse(read(f.out + '-deploy.json'));
  let switched = false;
  const first = await run({ now: () => {
    if (!switched) {
      switched = true;
      install('v2');
      put(join(f.base, 'v1/rules/R-002.md'), '旧版を差替え');
    }
    return Date.now();
  } });
  assert.equal(first.status, '公開完了');
  assert.equal(record().version, 'v1');
  for (const page of calls[0]) assert.match(page, /v1\n$/);
  const plan = await run({ dryRun: true, home: join(f.home, 'other'), sourceHome: f.home });
  assert.equal(plan.status, '公開予定');
  assert.equal(plan.source, 'private');
  assert.equal(plan.version, 'v2');
  assert.equal(plan.counts.privateOnly, 1);
  assert.equal(record().version, 'v1');
  assert.equal((await run()).status, '公開完了');
  for (const page of calls[1]) assert.match(page, /v2\n$/);
  assert.equal(record().version, 'v2');
  assert.equal(record().commit, 'same');
  assert.equal((await run()).status, '変更なし');
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify([first, plan, record(), tree(f.out)]), /R-9876/);
  fs.unlinkSync(f.names);
  const fallback = await run();
  assert.equal(fallback.status, '公開完了');
  assert.equal(fallback.reason, 'names-unavailable');
  assert.equal(record().source, 'public');
  assert.equal(record().version, null);
  assert.equal(f.page(), '公開版\n');
});
