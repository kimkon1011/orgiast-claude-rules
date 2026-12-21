import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanName, normalizeName, aliasesOf, extractCodes, extractNames, isCompanyLike, serialToIso, buildUniverse, findCoverage, renderUniverseMd, renderCoverageMd } from './lib/case-universe.mjs';
import { run, parseOptions, SHEETS, OPEN_WORK_ID, FOLDER_ID } from './nightly-sweep-coverage.mjs';

const fixture = name => readFileSync(new URL(`./fixtures/nightly-sweep/${name}`, import.meta.url), 'utf8');
const configText = readFileSync(new URL('../config/nightly-case-aliases.json', import.meta.url), 'utf8');
const config = JSON.parse(configText);
const now = '2026-12-12T21:00:00+09:00', date = '2026-12-12';
const input = () => ({ ...JSON.parse(fixture('sources.json')), openWork: fixture('open-work-shared.md'), config, now });
const orders = () => JSON.parse(fixture('orders.json'));
const followups = () => {
  const initial = orders(), extra = JSON.parse(fixture('followup-orders.json'));
  return Object.fromEntries(Object.keys(initial).map(pc => [pc, `${initial[pc]}\n${extra[pc]}`]));
};
const coverageFor = (extra = {}) => findCoverage({ universe: buildUniverse(input()), nightlyOrdersText: fixture('nightly-orders.md'), orderFiles: orders(), date, ...extra });
const gapNames = ['グリーンエナジー&カンパニー', 'ターゲットメディア', 'ビッグ東北'].sort();

test('実データの3案件は must、旧マスタは登録済みにせず、直近summaryとledgerの担当を保持', () => {
  const universe = buildUniverse(input());
  for (const name of gapNames) assert.equal(universe.cases.find(item => item.displayName === name)?.must, true, name);
  const green = universe.cases.find(item => item.key === normalizeName('グリーンエナジー&カンパニー'));
  assert.equal(green.masterRegistered, false);
  assert.deepEqual(green.owners, ['000', '014']);
  assert.equal(universe.cases.find(item => item.displayName === 'ビッグ東北').masterRegistered, true);
  assert.equal(universe.cases.filter(item => item.key.includes('グリーンエナジー')).length, 1);
  assert.equal(universe.unmatchedDeadlineRows, 3);
});

test('会社名・コード・シリアル日付を正規化する', () => {
  assert.equal(cleanName('／・ A／B 、'), 'A');
  assert.equal(normalizeName('株式会社グリーンエナジー＆カンパニー'), normalizeName('グリーンエナジーアンドカンパニー'));
  assert.equal(normalizeName('（株） ＡＢＣ 御中'), 'abc');
  assert.ok(aliasesOf('グリーンエナジー＆カンパニー').includes('グリーンエナジー'));
  assert.deepEqual(aliasesOf('AB・CD'), ['ab・cd']);
  assert.ok(extractNames('M:ターゲットメディア大橋様(学会協賛…)').includes('ターゲットメディア'));
  assert.deepEqual(extractNames('株式会社テスト社、アオゾラ株式会社。'), ['テスト社', 'アオゾラ']);
  assert.deepEqual(extractNames('株式会社グリーンエナジー＆カンパニー'), ['グリーンエナジー＆カンパニー']);
  assert.deepEqual(extractNames('RMキャリア様'), []);
  assert.deepEqual(extractCodes('270224BIGT_2'), ['270224BIGT']);
  assert.equal(serialToIso(0), '1899-12-30');
  assert.equal(serialToIso(46373.5), '2026-12-17');
  assert.equal(serialToIso('2026-12-11T18:00:00+09:00'), '2026-12-11');
  assert.equal(serialToIso(''), null);
  assert.equal(serialToIso('2026-02-30'), null);
});

test('案件らしい会社名だけを通す', () => {
  for (const name of ['株式会社グリーンエナジー＆カンパニー', 'ビッグ東北', 'ターゲットメディア', 'Deckers Japan合同会社']) assert.equal(isCompanyLike(name, config), true, name);
  for (const name of ['GB-174 common.users復旧', 'GB-429-1', 't1549u 増田裕子 GVA決済', 'fleet-lane-repair', '000-backup', 'TEST-0345', 'CaseDir C:\\Users\\user\\gb-reports\\t1609u', '／アイミツ案件のお断り', 'mailから照合した該当候補は', 'OpenAI', 'Temu', 'povo', 'Peatix', 'Finella／Finella', 'KOMPEITO／KOMPEI']) assert.equal(isCompanyLike(name, config), false, name);
});

test('事故の再現：当夜の5件指示と対象外理由から抜けるのは3案件だけ', () => {
  const coverage = coverageFor();
  assert.deepEqual(coverage.uncovered.map(item => item.displayName).sort(), gapNames);
  assert.equal(coverage.covered.length, 2);
});

test('21:20 の追記で抜け0、21:10 cutoffでは3件', () => {
  assert.equal(coverageFor({ orderFiles: followups() }).uncovered.length, 0);
  assert.equal(coverageFor({ orderFiles: followups(), cutoff: '2026-12-12T21:10:00+09:00' }).uncovered.length, 3);
});

test('ふわ出力なしでも当夜 order を照合し、Markdownに欠落を表示', () => {
  const universe = buildUniverse(input());
  const coverage = coverageFor({ nightlyOrdersText: null });
  assert.equal(coverage.ordersFileMissing, true);
  assert.equal(coverage.uncovered.length, 3);
  assert.equal(coverageFor({ nightlyOrdersText: null, orderFiles: followups() }).uncovered.length, 0);
  const markdown = renderCoverageMd({ coverage, universe, date });
  assert.match(markdown, /nightly-orders-2026-12-12.md：Drive に無い/);
  assert.match(markdown, /^---\nrole: cache\ncanonical:/);
  assert.match(markdown, /案件マスタ未登録/);
  assert.match(renderUniverseMd({ universe, date }), /期限台帳で案件に結び付かなかった未完了行：3 件/);
});

function fakeDeps({ repaired = false, nightlyMissing = false } = {}) {
  const source = input(), orderFiles = repaired ? followups() : orders();
  const contents = new Map([[OPEN_WORK_ID, source.openWork]]);
  const files = [];
  function add(name, text, modifiedTime = '2026-12-12T12:00:00Z', id = name) {
    files.push({ name, id, modifiedTime }); contents.set(id, text);
  }
  for (const [pc, text] of Object.entries(source.summaries)) add(`summary-${pc}.md`, text);
  add('summary-014.md', '## 20261101 古い同名ファイル\n記録なし', '2026-11-01T00:00:00Z', 'old-summary');
  for (const [pc, text] of Object.entries(orderFiles)) add(`order-${pc}.md`, text);
  add('order-008.md', '## 20261212-2120-008-old-duplicate\nビッグ東北', '2026-11-01T00:00:00Z', 'old-order');
  if (!nightlyMissing) add(`nightly-orders-${date}.md`, fixture('nightly-orders.md'));
  add('nightly-sweep-coverage-latest.md', 'old cache', '2026-12-11T12:00:00Z', 'latest-output');
  add('nightly-sweep-coverage-latest.md', 'older cache', '2026-11-01T12:00:00Z', 'older-output');
  const calls = { uploads: [], locals: [], inbox: [], stdout: [], stderr: [], downloads: [] };
  const deps = {
    now: () => now,
    sheetsGet: async id => source[Object.keys(SHEETS).find(name => SHEETS[name].id === id)],
    getDriveToken: async options => { assert.equal(options.impersonate, 'seisaku-team@orgiast.jp'); return 'fake-token'; },
    listFiles: async (token, folder) => { assert.equal(folder, FOLDER_ID); return files; },
    downloadFileContent: async (token, id) => { calls.downloads.push(id); assert.ok(contents.has(id)); return Buffer.from(contents.get(id)); },
    uploadFileContent: async (token, options) => {
      calls.uploads.push(options);
      const id = options.fileId ?? `created-${options.name}`;
      const existing = files.find(file => file.id === id);
      if (existing) existing.modifiedTime = '2026-12-13T00:00:00Z';
      else files.push({ name: options.name, id, modifiedTime: '2026-12-13T00:00:00Z' });
      contents.set(id, options.content);
      return { id };
    },
    readFile: async file => file.endsWith('nightly-case-aliases.json') ? configText : fixture('nightly-orders.md'),
    writeLocal: async (name, text) => { calls.locals.push({ name, text }); },
    addInbox: async item => { calls.inbox.push(item); return { id: 'inbox' }; },
    stdout: text => calls.stdout.push(text), stderr: text => calls.stderr.push(text),
  };
  return { deps, calls };
}

test('取得失敗は終了2、判定不能・取得失敗を表示し抜け0を書かない', async () => {
  const { deps, calls } = fakeDeps({ repaired: true });
  deps.sheetsGet = async () => { throw new Error('injected offline failure'); };
  assert.equal(await run({ check: true, date, final: true }, deps), 2);
  assert.match(calls.stdout.at(-1), /判定不能/);
  assert.match(calls.stdout.at(-1), /取得失敗：/);
  assert.doesNotMatch(calls.stdout.at(-1), /抜け 0 件/);
  assert.equal(calls.inbox.length, 0);
  assert.ok(calls.locals.filter(item => !item.name.startsWith('write-status-')).every(item => item.text.includes('判定不能')));
});

test('自社・仕入先は案件にしない', () => {
  const universe = buildUniverse(input());
  assert.ok(universe.cases.every(item => ![...config.selfNames, ...config.ignoreNames].map(normalizeName).includes(item.key)));
});

test('--final の抜けだけを1件にまとめ、日付dedupeキーでinboxへ積む', async () => {
  for (const [final, repaired, expected] of [[true, false, 1], [true, true, 0], [false, false, 0]]) {
    const { deps, calls } = fakeDeps({ repaired });
    assert.equal(await run({ check: true, date, final }, deps), repaired ? 0 : 1);
    assert.equal(calls.inbox.length, expected);
    if (expected) {
      const item = calls.inbox[0];
      assert.equal(item.dedupeKey, 'nightly-sweep-gap:2026-12-12');
      assert.equal(item.kind, 'info'); assert.equal(item.priority, 'high');
      for (const name of gapNames) assert.ok(item.text.includes(name));
      assert.match(item.text, /nightly-sweep-coverage-2026-12-12.md/);
    }
  }
});

test('--dry-run は Drive・ローカル・inboxに書かない', async () => {
  for (const mode of [{ build: true }, { check: true, final: true }]) {
    const { deps, calls } = fakeDeps();
    await run({ ...mode, date, dryRun: true }, deps);
    assert.equal(calls.uploads.length, 0); assert.equal(calls.locals.length, 0); assert.equal(calls.inbox.length, 0);
    assert.match(calls.stdout[0], /role: cache/);
  }
});

test('最新同名ファイルだけを読み、日付版とlatestを同じ本文で更新する', async () => {
  const { deps, calls } = fakeDeps();
  assert.equal(await run({ check: true, date }, deps), 1);
  assert.ok(!calls.downloads.includes('old-summary') && !calls.downloads.includes('old-order'));
  assert.ok(calls.downloads.includes(OPEN_WORK_ID));
  assert.equal(calls.uploads.length, 2);
  assert.equal(calls.uploads[1].fileId, 'latest-output');
  assert.equal(calls.uploads[0].content, calls.uploads[1].content);
  assert.equal(calls.locals[0].text, calls.uploads[0].content);
  assert.match(calls.locals.find(item => item.name === `write-status-${date}.md`).text, /Drive：一致を確認/);
  assert.match(calls.stdout.at(-1), /000、014/);
});

test('build とローカル orders-file、Drive上のふわ出力欠落', async () => {
  const build = fakeDeps();
  assert.equal(await run({ build: true, date }, build.deps), 0);
  assert.deepEqual(build.calls.uploads.map(item => item.name), [`nightly-case-universe-${date}.md`, 'nightly-case-universe-latest.md']);
  const missing = fakeDeps({ nightlyMissing: true });
  assert.equal(await run({ check: true, date }, missing.deps), 1);
  assert.match(missing.calls.stdout.at(-1), /Drive に無い/);
  const local = fakeDeps({ nightlyMissing: true });
  assert.equal(await run({ check: true, date, ordersFile: 'local-orders.md' }, local.deps), 1);
  assert.match(local.calls.stdout.at(-1), /nightly-orders-2026-12-12.md：あり/);
});

test('配列以外や欠けた見出し・認証・ダウンロード失敗・出力失敗も正常判定にしない', async () => {
  for (const [key, replacement] of [
    ['sheetsGet', async () => ({ values: [] })], ['sheetsGet', async () => [['wrong header']]],
    ['getDriveToken', async () => { throw new Error('auth'); }],
    ['listFiles', async () => { throw new Error('listing'); }],
    ['downloadFileContent', async () => { throw new Error('download'); }],
    ['uploadFileContent', async () => { throw new Error('upload'); }],
    ['readFile', async () => { throw new Error('read'); }],
  ]) {
    const { deps, calls } = fakeDeps({ repaired: true }); deps[key] = replacement;
    assert.equal(await run({ check: true, date, final: true }, deps), 2, key);
    assert.match(calls.stdout.at(-1), /判定不能/);
    assert.doesNotMatch(calls.stdout.at(-1), /抜け 0 件/);
    assert.equal(calls.inbox.length, 0);
    if (key === 'listFiles' || key === 'getDriveToken') assert.equal(calls.uploads.length, 0);
  }
});

test('upload が403でも読み戻し一致なら成功扱いにし、再送しない', async () => {
  const { deps, calls } = fakeDeps({ repaired: true });
  const upload = deps.uploadFileContent;
  deps.uploadFileContent = async (token, options) => {
    await upload(token, options);
    throw new Error('channel gws: HTTP 403');
  };
  assert.equal(await run({ build: true, date }, deps), 0);
  assert.equal(calls.uploads.length, 2);
  assert.ok(calls.locals.filter(item => !item.name.startsWith('write-status-')).every(item => !item.text.includes('取得失敗：Drive 出力')));
  assert.match(calls.locals.find(item => item.name === `write-status-${date}.md`).text, /Drive：一致を確認/);
  assert.ok(calls.stderr.every(line => /書き込み時に channel gws: HTTP 403 が出たが、読み戻しで一致を確認/.test(line)));
});

test('upload 成功でも読み戻し不一致なら書き込み失敗にする', async () => {
  const { deps, calls } = fakeDeps({ repaired: true });
  const download = deps.downloadFileContent;
  deps.downloadFileContent = async (token, id) => id.startsWith('created-nightly-case-universe') ? Buffer.from('different') : download(token, id);
  assert.equal(await run({ build: true, date }, deps), 2);
  assert.match(calls.stdout.at(-1), /取得失敗：Drive 出力/);
  assert.match(calls.locals.find(item => item.name === `write-status-${date}.md`).text, /失敗（読み戻した本文が書き込み内容と一致しません）/);
});

test('既存の同名ファイルは最新 id で上書きし、新規作成しない', async () => {
  const { deps, calls } = fakeDeps({ repaired: true });
  assert.equal(await run({ check: true, date }, deps), 0);
  const latest = calls.uploads.find(item => item.name === 'nightly-sweep-coverage-latest.md');
  assert.equal(latest.fileId, 'latest-output');
  assert.ok(calls.uploads.every(item => item.name !== 'nightly-sweep-coverage-latest.md' || item.fileId));
});

test('マスタ・期限・summaryの日付境界とコードのみの行を照合する', () => {
  const data = input();
  data.master = [data.master[0]];
  const dates = ['2026-12-05', '2026-12-04', '2027-03-12', '2027-03-13'];
  dates.forEach((due, i) => data.master.push(['', '確定', `境界${i}`, '', '', '', '', '', `270101AA${String.fromCharCode(65 + i)}`, '', '', '', due]));
  data.master.push(['', '確定', '範囲外', '', '', '', '', '', '270101EEE', '', '', '', '2027-03-13']);
  data.deadline = [data.deadline[0], ['boundary', '270101EEE_2 次の一手', '', '', '2026-12-26', '', '未完了']];
  data.ledger = [data.ledger[0]]; data.openWork = '';
  data.summaries = { '014': '## 20261204 古い境界\n境界3\n## 日付なし\n境界3\n## 20261205 新しい境界\n境界2\nカタカナ様\n' };
  const universe = buildUniverse(data);
  assert.equal(universe.cases.find(item => item.displayName === '境界0').must, true);
  assert.equal(universe.cases.find(item => item.displayName === '境界1'), undefined);
  assert.equal(universe.cases.find(item => item.displayName === '境界2')?.must, true);
  assert.equal(universe.cases.find(item => item.displayName === '境界3'), undefined);
  assert.equal(universe.cases.find(item => item.displayName === '範囲外'), undefined);
  assert.ok(!universe.cases.some(item => item.key === 'カタカナ'));
});

test('当夜20:00と翌06:00を含み、前後の節を含めない', () => {
  const outside = coverageFor({ orderFiles: {} }).uncovered.length;
  for (const [id, expected] of [['20261212-1959', outside], ['20261212-2000', outside - 3], ['20261213-0600', outside - 3], ['20261213-0601', outside]]) {
    const orderFiles = { '000': `## ${id}-000-boundary\nビッグ東北 ターゲットメディア グリーンエナジー` };
    assert.equal(coverageFor({ orderFiles }).uncovered.length, expected, id);
  }
});

test('CLIの引数検証と翌朝の既定対象日', async () => {
  assert.equal(parseOptions(['--check', '--dry-run']).dryRun, true);
  for (const argv of [[], ['--build', '--check'], ['--build', '--final'], ['--check', '--date', '2026-02-30'], ['--check', '--cutoff', '2026-12-12']]) assert.throws(() => parseOptions(argv));
  const { deps, calls } = fakeDeps(); deps.now = () => '2026-12-13T05:00:00+09:00';
  await run({ check: true, dryRun: true }, deps);
  assert.match(calls.stdout[0], /nightly-orders-2026-12-12.md：あり/);
});

test('期限の30日前・14日後の境界、状態で期間を広げず完了を除く', () => {
  const data = input();
  data.master = [data.master[0]]; data.openWork = ''; data.summaries = {};
  data.deadline = [data.deadline[0],
    ['D1', '', '', 'ターゲットメディア', '2026-11-12', '', '未完了'],
    ['D2', '', '', '株式会社期限31日前', '2026-11-11', '', '未完了'],
    ['D3', '', '', '株式会社期限14日後', '2026-12-26', '', '未完了'],
    ['D4', '', '', '株式会社期限15日後', '2026-12-27', '', '未完了'],
    ['D5', '', '', '完了案件', '2026-12-12', '', '完了'],
  ];
  const ledgerRow = (name, due, state) => [name, '', '', '', '', '', '', '', due, '018', state, name, ''];
  data.ledger = [data.ledger[0],
    ledgerRow('株式会社依頼90日後', '2027-03-12', '依頼中'),
    ledgerRow('株式会社返答14日後', '2026-12-26', '確認中'),
    ledgerRow('株式会社返答15日後', '2026-12-27', '確認中'),
    ...['完了', '済', '完了報告済み・金さん確認待ち'].map(state => ledgerRow(`完了除外${state}`, '2026-12-12', state)),
  ];
  const universe = buildUniverse(data);
  assert.deepEqual(universe.cases.filter(item => item.must).map(item => item.key).sort(), ['ターゲットメディア', '期限14日後', '返答14日後'].map(normalizeName).sort());
  assert.ok(!universe.cases.some(item => /完了除外|完了案件/.test(item.displayName)));
});

test('マスタの顧客名とクライアント名を統合し、台帳の生値は案件を作らない', () => {
  const data = input();
  data.master = [data.master[0], ['', '確定', 'テスト商事', '', '', '', '', '', '270101TES', '新名商事', '', '', '2027-01-01']];
  data.deadline = [data.deadline[0], ['D1', '新名商事へ提案する', '', '', '2026-12-13', '', '未完了'], ['D2', '別会社商事へ提案する', '', '', '2026-12-13', '', '未完了']];
  data.ledger = [data.ledger[0], ['L1', '', '', '', '', '', '', '', '', '018', '確認中', '別会社商事', '']];
  data.summaries = {};
  data.openWork = '| # | 件名 | 担当 | 完了条件 | 状態 | 次回確認 |\n| - | - | - | - | - | - |\n| 1 | テスト商事 | 008 | 済 | 完了済み | 2026-12-15 |\n';
  const universe = buildUniverse(data);
  assert.equal(universe.cases.length, 1);
  assert.equal(universe.unmatchedDeadlineRows, 1);
  const merged = universe.cases.find(item => item.displayName === 'テスト商事');
  assert.ok(merged.aliases.includes(normalizeName('新名商事')));
  assert.equal(merged.sources.filter(source => source.kind === 'openWork').length, 0);
  assert.equal(merged.must, true);
});
