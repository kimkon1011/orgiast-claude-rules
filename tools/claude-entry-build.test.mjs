import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { buildEntry, verifyEntry, entryWriter, readClaudeMdParts } from './claude-entry-build.mjs';
import { insertBlock } from './claude-md-block.mjs';
import { convergeRuleNotices, RULES_NOTICE } from './rules-canon.mjs';
import { applyCanon } from './lib/rules-canon.mjs';

const read = file => fs.readFileSync(file, 'utf8');
const hash = text => createHash('sha256').update(text).digest('hex');
const constitution = read(new URL('../rules/constitution.md', import.meta.url)).replace(/\r\n/g, '\n');
const preamble = '\uFEFF<!-- BEGIN: 絶対ルール -->\r\n送信の例  \n契約の例\r\n担当PCの例\n\n調査の例\n開発の例\nセッションの例\nURLの例\n未分類\n未分類\n最後の行';
const sample = '\uFEFF<!-- BEGIN: 一覧 -->\r\n前置き\n**▶送信の例**  \n**▶契約の例**\r\n**▶担当PCの例**\n\n**▶調査の例**\n**▶開発の例**\n**▶セッションの例**\n**▶URLの例**\n# 補足\n未分類\n未分類\n最後の行';
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
function fixture(enabled, source = sample) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'entry-test-'));
  const repo = path.join(home, 'repo'), file = path.join(home, '.claude/CLAUDE.md');
  const cli = path.join(repo, 'tools/claude-entry-build.mjs');
  write(cli, read(new URL('./claude-entry-build.mjs', import.meta.url)));
  write(path.join(repo, 'tools/is-entry.mjs'), read(new URL('./is-entry.mjs', import.meta.url)));
  write(path.join(repo, 'tools/lib/pc-number.mjs'), read(new URL('./lib/pc-number.mjs', import.meta.url)));
  write(path.join(repo, 'rules/constitution.md'), constitution);
  write(path.join(repo, 'config/claude-entry.json'), JSON.stringify({ enabled }));
  write(file, source);
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {
    windowsHide: true, encoding: 'utf8', env: { ...process.env, HOME: home, ORGIAST_HOME: home },
  });
  return { home, repo, file, run, cli };
}

const missionLine = '- 基本理念（毎セッション読み込み・迷ったらここに戻る）: @~/.claude/orgiast-mission.md';
const memoryLine = '- 調査や実装の前に ~/.claude/shared-memory/MEMORY.md（全社共有の知見の目次）を読む';

test('憲法は指定された10行と一致し、入口では基本理念だけを自動取り込みする', () => {
  assert.equal(constitution.split('\n').filter(Boolean).length, 10);
  const { entry } = buildEntry(sample.repeat(900), constitution);
  assert.ok(entry.includes('\n' + constitution + '\n'));
  assert.ok(Buffer.byteLength(entry) <= 5120);
  assert.match(entry, /組織指示が優先/);
  assert.match(entry, /応答は日本語/);
  const rows = entry.split('\n');
  assert.deepEqual(rows.filter(row => row.includes('@')), [missionLine]);
  assert.deepEqual(rows.filter(row => row.includes('shared-memory/MEMORY.md')), [memoryLine]);
  assert.doesNotMatch(entry, /\.claude\/rules\//);
  assert.throws(() => buildEntry(sample, constitution.replace('利益', '便益')), /原文/);
  assert.throws(() => buildEntry(sample, constitution + '字'.repeat(1600)), /5120/);
  const manifest = JSON.parse(read(new URL('./setup-manifest.json', import.meta.url)));
  const checks = manifest.items.filter(i => i.spec?.path === '.claude/CLAUDE.md');
  assert.ok(checks.length > 0);
  for (const item of checks) {
    assert.ok(entry.includes(item.spec.contains), item.id);
  }
});

test('全8場面に分け、閉じていないブロック、重複行、空行、末尾の空白も対応付ける', () => {
  const result = buildEntry(sample, constitution);
  assert.deepEqual(result.map.map(row => row.file), [
    'other.md', 'other.md', 'messages.md', 'payments.md', 'delegation.md', 'delegation.md', 'research.md',
    'development.md', 'sessions.md', 'documents.md', 'other.md', 'other.md', 'other.md', 'other.md',
  ]);
  assert.equal(result.refs['messages.md'], '**▶送信の例**  \n');
  assert.equal(result.refs['other.md'], '\uFEFF<!-- BEGIN: 一覧 -->\r\n前置き\n# 補足\n未分類\n未分類\n最後の行');
  assert.deepEqual(result, buildEntry(sample, constitution));
});

test('開始行のない原文と最初の見出しより前の行はそれぞれ一まとまりにする', () => {
  for (const suffix of ['', '\n# 開発\n末尾']) {
    const { refs } = buildEntry(preamble + suffix, constitution);
    assert.equal(refs['messages.md'], preamble + (suffix ? '\n' : ''));
    assert.equal(refs['development.md'], suffix.trimStart());
  }
});

test('題名を優先し、番号付き手順と再発事例を見出しから切り離さない', () => {
  const first = '\uFEFF# 開発\r\n1. メールを送信\n2. 宛先を調査\n\n再発事例\n- 契約の期限\n';
  const middle = '**▶資料の整理** メールを送信。\n- 返信\n- 請求\n';
  const last = '#### テスト\n担当を調べる';
  const { refs, map } = buildEntry(first + middle + last, constitution);
  assert.equal(refs['development.md'], first + last);
  assert.equal(refs['documents.md'], middle);
  assert.deepEqual(map.map(row => row.line), [1, 2, 3, 4, 5, 6, 1, 2, 3, 7, 8]);
  assert.deepEqual(map.map(row => row.sourceLine), Array.from({ length: 11 }, (_, i) => i + 1));
});

test('空の親見出しとBEGINは次へ、ENDと末尾の空見出しは直前へ付ける', () => {
  const first = '# 返信\n例文\n';
  const second = '<!-- BEGIN: メール -->\n\n## 契約\n### 開発\n\n#### 調査\n- 送信\n<!-- END: メール -->\n';
  const last = '# 資料\n**▶委任。**\n- URL\n## 返信\n\n### 契約';
  const { refs } = buildEntry(first + second + last, constitution);
  assert.equal(refs['messages.md'], first);
  assert.equal(refs['research.md'], second);
  assert.equal(refs['delegation.md'], last);
});

test('フェンス内の見出し・▶・境界コメント、短い閉じ記号は区切りにしない', () => {
  const first = ['# 資料', '````md', '# 送信', '```', '**▶契約**', '<!-- BEGIN test -->', '````', '##### 返信', ''].join('\n');
  const second = '## 送信\n  ~~~text\n# 開発\n<!-- END test -->\n  ~~~~\n';
  const last = '### 調査\n```\n# 返信\n**▶送信**';
  const { refs } = buildEntry(first + second + last, constitution);
  assert.equal(refs['documents.md'], first);
  assert.equal(refs['messages.md'], second);
  assert.equal(refs['research.md'], last);
});

test('▶の題名は最初の句点か閉じの太字まで。本文は行内も数え、同数なら場面順', () => {
  const byPeriod = '**▶開発。送信と返信**\n- 送信\n';
  const byBold = '**▶確認** 返信。契約と請求と期限\n- 送信\n';
  const byBody = '## 手順\n返信\n調査と検索\n';
  const tied = '## 例\n開発\n調査\n';
  const other = '**▶補足**\n- 例文';
  const { refs } = buildEntry(byPeriod + byBold + byBody + tied + other, constitution);
  assert.equal(refs['development.md'], byPeriod);
  assert.equal(refs['payments.md'], byBold);
  assert.equal(refs['research.md'], byBody + tied);
  assert.equal(refs['other.md'], other);
});

const splitSource = '# 資料\n1. 調査\n2. URLを整理\n';
function moveOneLine(result) {
  result.refs['documents.md'] = '# 資料\n2. URLを整理\n';
  result.refs['research.md'] = '1. 調査\n';
  result.map[1] = { sourceLine: 2, file: 'research.md', line: 1 };
  result.map[2].line = 2;
}

test('全文を復元できても、ブロック内の1行だけ別ファイルに移したら検査に失敗する', () => {
  const result = buildEntry(splitSource, constitution);
  verifyEntry(splitSource, result);
  moveOneLine(result);
  assert.throws(() => verifyEntry(splitSource, result), /ブロック.*連続/);
});

test('行単位の旧世代から再適用でき、元の控えと旧世代も残る', () => {
  const { file, run } = fixture(true, splitSource);
  const old = buildEntry(splitSource, constitution);
  moveOneLine(old);
  const generation = hash(JSON.stringify([old.refs, old.map]));
  const base = path.join(path.dirname(file), 'rules-ref');
  for (const [name, text] of Object.entries(old.refs)) write(path.join(base, generation, name), text);
  write(path.join(base, generation, 'line-map.json'), JSON.stringify({ files: Object.keys(old.refs), rows: old.map }));
  write(path.join(base, 'backups', old.backup + '.md'), splitSource);
  const body = old.entry.slice(old.entry.indexOf('\n') + 1).replaceAll(old.generation, generation);
  write(file, `<!-- orgiast-claude-entry:v1 ${generation} ${old.backup} ${hash(body)} -->\n${body}`);
  const applied = run('--apply');
  assert.equal(applied.status, 0, applied.stderr);
  const expected = buildEntry(splitSource, constitution);
  assert.equal(read(file), expected.entry);
  assert.equal(read(path.join(base, expected.generation, 'documents.md')), splitSource);
  assert.equal(read(path.join(base, generation, 'research.md')), '1. 調査\n');
  assert.equal(run('--restore').status, 0);
  assert.equal(read(file), splitSource);
});

test('基本理念と共有知見の案内がない旧入口も、参照世代を変えずに正本同期で一度だけ更新する', () => {
  const source = '@~/.claude/orgiast-mission.md\n@~/.claude/shared-memory/MEMORY.md\n';
  const { home, repo, file } = fixture(true, source);
  write(path.join(repo, 'RULES-MASTER.md'), '# 組織指示\n');
  write(path.join(repo, 'config/rules-source-map.json'), '{"sources":[]}');
  const args = { home, repo, only: ['.claude/CLAUDE.md'] };
  entryWriter(file, repo).save(source, RULES_NOTICE);
  const { current, generation, backup } = readClaudeMdParts(file);
  const oldBody = current.slice(current.indexOf('\n') + 1).replace('\n' + missionLine + '\n' + memoryLine + '\n\n', '');
  write(file, `<!-- orgiast-claude-entry:v1 ${generation} ${backup} ${hash(oldBody)} -->\n${oldBody}`);
  assert.doesNotMatch(read(file), /orgiast-mission|shared-memory/);
  assert.deepEqual(convergeRuleNotices(args).changed, args.only);
  assert.equal(read(file), current);
  assert.equal(readClaudeMdParts(file).source, source);
  assert.deepEqual(convergeRuleNotices(args).changed, []);
});

for (const change of ['憲法', '案内文', '場面の増減']) {
  test(change + 'の変更後も旧入口を読取・復元でき、正本同期で新しい入口に更新する', async () => {
    const { home, repo, file, cli, run } = fixture(true);
    const updated = sample + '\n手書きの追加';
    write(path.join(repo, 'RULES-MASTER.md'), '# 組織指示\n');
    write(path.join(repo, 'config/rules-source-map.json'), '{"sources":[]}');
    for (const name of ['rules-canon.mjs', 'lib/absolute-rules.mjs']) {
      write(path.join(repo, 'tools', name), read(new URL('./' + name, import.meta.url)));
    }
    const oldCli = path.join(repo, 'tools/previous-entry.mjs');
    let previousCode = read(cli);
    if (change === '場面の増減') {
      // 旧世代には現行にない場面と空ファイルがあり、現行の messages.md はない。
      previousCode = previousCode.replaceAll('messages.md', 'legacy.md')
        .replace("['その他', 'other.md']", "['旧場面', 'unused.md'], ['その他', 'other.md']");
    }
    if (change === '案内文') previousCode = previousCode.replace('分類に迷ったら', '旧案内では');
    write(oldCli, previousCode);
    const previous = await import(pathToFileURL(oldCli));
    write(path.join(repo, 'config/ai-names.json'), read(new URL('../config/ai-names.json', import.meta.url)));
    previous.entryWriter(file, repo).save(updated, RULES_NOTICE);
    const before = read(file);
    let rules = constitution;
    if (change === '憲法') {
      rules = constitution.replace('利益', '便益');
      write(path.join(repo, 'rules/constitution.md'), rules);
      const rejected = run('--apply');
      assert.equal(rejected.status, 1);
      assert.match(rejected.stderr, /原文/);
      assert.equal(read(file), before);
      write(cli, read(cli).replace(hash(constitution), hash(rules)));
    }
    const next = await import(pathToFileURL(cli));
    const sync = await import(pathToFileURL(path.join(repo, 'tools/rules-canon.mjs')));
    const args = { home, repo, only: ['.claude/CLAUDE.md'] };
    assert.equal(next.readClaudeMdParts(file).source, updated);
    assert.equal(run('--restore').status, 0);
    assert.equal(read(file), sample);
    write(file, before);
    for (const changed of [args.only, []]) {
      assert.deepEqual(sync.convergeRuleNotices(args).changed, changed);
      const state = next.readClaudeMdParts(file);
      assert.notEqual(state.current, before);
      assert.ok(state.current.includes(rules));
      assert.match(state.current, /分類に迷ったら/);
      assert.ok('messages.md' in state.refs);
      assert.equal(state.source, updated);
      assert.equal(state.organization, RULES_NOTICE);
      assert.equal(state.backup, hash(sample));
    }
    assert.equal(run('--restore').status, 0);
    assert.equal(read(file), sample);
  });
}

test('入口本文または識別行の本文ハッシュだけを変更すると読取・同期・復元を拒否する', () => {
  const { file, repo, run } = fixture(true);
  entryWriter(file, repo).save();
  const entry = read(file);
  const digest = hash(entry.slice(entry.indexOf('\n') + 1));
  assert.ok(entry.startsWith(`<!-- orgiast-claude-entry:v1 ${readClaudeMdParts(file).generation} ${hash(sample)} ${digest} -->\n`));
  for (const edited of [entry.replace('日本語', '英語'), entry.replace(digest, '0'.repeat(64))]) {
    write(file, edited);
    assert.throws(() => readClaudeMdParts(file), /手元の変更/);
    assert.throws(() => entryWriter(file, repo), /手元の変更/);
    assert.equal(run('--restore').status, 1);
    assert.equal(read(file), edited);
  }
});

test('対応表の一覧と行のどちらでも不正なファイル名を参照前に拒否する', () => {
  const { file, repo } = fixture(true);
  entryWriter(file, repo).save();
  const { dir, current } = readClaudeMdParts(file);
  const target = path.join(dir, 'line-map.json');
  const original = read(target);
  for (const bad of ['..', '../escape.md', '..\\escape.md', 'sub/file.md', 'sub\\file.md', 'C:drive.md', 'a..b.md', 'organization.md', null]) {
    for (const field of ['files', 'rows']) {
      const map = JSON.parse(original);
      if (field === 'files') map.files.push(bad);
      else map.rows[0].file = bad;
      write(target, JSON.stringify(map));
      assert.throws(() => readClaudeMdParts(file), /ファイル名が不正/);
      assert.equal(read(file), current);
    }
  }
  write(target, original);
  assert.equal(readClaudeMdParts(file).source, sample);
});

test('CRLF、LF、混在、終端改行なし、空入力を元の順に復元できる', () => {
  for (const text of [sample, sample.replace(/\r?\n/g, '\r\n'), sample.replaceAll('\r', ''), '調査\n\n', '', '\n']) {
    const { refs, map } = buildEntry(text, constitution.replaceAll('\n', '\r\n'));
    const restored = map.map(({ file, line }) => refs[file].match(/[^\n]*\n|[^\n]+$/g)[line - 1]).join('');
    assert.equal(restored, text);
  }
});

test('同一行の片方だけの欠落、行番号の重複、本文改変も検出する', () => {
  const a = buildEntry(sample, constitution);
  a.refs['other.md'] = a.refs['other.md'].replace('未分類\n', '');
  assert.throws(() => verifyEntry(sample, a), /行/);
  const b = buildEntry(sample, constitution);
  b.map.at(-1).line--;
  assert.throws(() => verifyEntry(sample, b), /行/);
  const c = buildEntry(sample, constitution);
  c.refs['messages.md'] = '別の行\n';
  assert.throws(() => verifyEntry(sample, c), /欠落/);
});

test('出荷設定は無効。文字列 true も拒否し、原本とフォルダを変えない', () => {
  assert.deepEqual(JSON.parse(read(new URL('../config/claude-entry.json', import.meta.url))), { enabled: false, pcs: ['KimPC'] });
  for (const enabled of [false, 'true']) {
    const { run, file } = fixture(enabled);
    assert.equal(run('--apply').status, 1);
    assert.equal(read(file), sample);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['CLAUDE.md']);
  }
});

test('既定は検査だけ。指定先への dry-run は2回とも同一、入力先には書かない', () => {
  const { run, file, home } = fixture(true);
  const out = path.join(home, 'preview');
  assert.equal(run().status, 0);
  assert.equal(run('--out', path.dirname(file)).status, 1);
  assert.equal(run('--out', out, '--apply').status, 1);
  const expected = buildEntry(sample, constitution);
  for (let i = 0; i < 2; i++) {
    const result = run('--input', file, '--out', out);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(read(path.join(out, 'CLAUDE.md')), expected.entry);
    const dir = path.join(out, 'rules-ref', expected.generation);
    assert.deepEqual(JSON.parse(read(path.join(dir, 'line-map.json'))), { files: Object.keys(expected.refs), rows: expected.map });
    for (const [name, text] of Object.entries(expected.refs)) assert.equal(read(path.join(dir, name)), text);
  }
  assert.equal(read(file), sample);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['CLAUDE.md']);
});

test('生成時の欠落は exit 1。dry-run の出力先、適用の控えも作らない', () => {
  const { cli, run, file, home } = fixture(true);
  // Fault injection in the isolated copy only.
  write(cli, read(cli).replace('refs[file] += text;', 'if (i !== 2) refs[file] += text;'));
  const out = path.join(home, 'preview');
  for (const args of [['--apply'], ['--out', out]]) {
    const r = run(...args);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /行/);
    assert.equal(fs.existsSync(out), false);
    assert.equal(read(file), sample);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['CLAUDE.md']);
  }
});

test('有効時の適用と再適用、手動ブロック更新、無効化後の復元', () => {
  const { run, file, repo } = fixture(true);
  assert.equal(run('--apply').status, 0);
  const first = read(file);
  assert.equal(first, buildEntry(sample, constitution).entry);
  assert.match(run('--apply').stdout, /変更なし/);
  const args = { repo, file, id: 'test', block: '送信の追加例' };
  assert.equal(insertBlock({ ...args, dryRun: true }), 'inserted');
  assert.equal(read(file), first);
  assert.equal(insertBlock(args), 'inserted');
  assert.equal(insertBlock(args), 'unchanged');
  assert.equal(insertBlock({ ...args, block: '返信の更新例' }), 'updated');
  assert.doesNotMatch(read(file), /送信の追加例|返信の更新例/);
  const state = entryWriter(file, repo);
  assert.match(state.build().refs['messages.md'], /返信の更新例/);
  assert.doesNotMatch(state.source, /送信の追加例/);
  write(path.join(repo, 'config/claude-entry.json'), '{"enabled":false}');
  assert.equal(run('--restore').status, 0);
  assert.equal(read(file), sample);
});

test('壊れた参照は再分割せず控えから復元でき、壊れた控えは使わない', () => {
  const { run, file, repo } = fixture(true);
  assert.equal(run('--apply').status, 0);
  const { generation, backup, entry } = entryWriter(file, repo).build();
  const dir = path.join(path.dirname(file), 'rules-ref');
  write(path.join(dir, generation, 'other.md'), '欠落');
  assert.equal(run('--apply').status, 1);
  assert.equal(read(file), entry);
  write(path.join(dir, 'backups', backup + '.md'), '不一致');
  assert.equal(run('--restore').status, 1);
  assert.equal(read(file), entry);
  write(path.join(dir, 'backups', backup + '.md'), sample);
  assert.equal(run('--restore').status, 0);
  assert.equal(read(file), sample);
});

test('正本同期は有効時だけ組織指示を参照側へ送り、手書き部分を保つ', () => {
  for (const enabled of [true, false]) {
    const { home, repo, file } = fixture(enabled);
    write(path.join(repo, 'RULES-MASTER.md'), '# 組織指示\n');
    write(path.join(repo, 'config/rules-source-map.json'), '{"sources":[]}');
    const args = { home, repo, only: ['.claude/CLAUDE.md'] };
    convergeRuleNotices({ ...args, preview: true });
    assert.equal(read(file), sample);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['CLAUDE.md']);
    const result = convergeRuleNotices(args);
    if (enabled) {
      assert.deepEqual(result.changed, args.only);
      assert.equal(entryWriter(file, repo).organization, RULES_NOTICE);
      assert.equal(entryWriter(file, repo).source, sample);
      assert.deepEqual(convergeRuleNotices(args).changed, []);
      assert.ok(fs.statSync(file).size <= 5120);
    } else {
      assert.deepEqual(result.pending, args.only);
      assert.equal(read(file), sample);
      assert.equal(fs.existsSync(path.join(home, '.claude/rules-ref')), false);
    }
  }
});

test('旧形式の正本同期もアーカイブ照合を守り、本文を入口に上書きしない', () => {
  const { home, repo, file } = fixture(true, '元の例文');
  const args = { home, repo, pc: '001', apply: true };
  assert.equal(applyCanon({ ...args, read: () => '不一致' }).exitCode, 2);
  assert.equal(read(file), '元の例文');
  assert.equal(applyCanon({ ...args, read: () => '元の例文' }).ok, true);
  assert.match(entryWriter(file, repo).organization, /RULES-MASTER/);
  assert.equal(entryWriter(file, repo).source, '元の例文');
});

test('旧形式の rules-only はローカル例文を同期し、無効時は従来の本文と一致する', () => {
  const source = '# 開発の例\n';
  const contents = [];
  for (const enabled of [false, true]) {
    const { home, repo, file } = fixture(enabled, '手書きの例\n');
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'onboarding-sync.mjs'), '--rules-only'], {
      windowsHide: true, encoding: 'utf8', env: { ...process.env, HOME: home, ORGIAST_HOME: home, ORGIAST_REPO: repo,
        ORGIAST_ONBOARDING_URL: 'data:text/markdown;base64,' + Buffer.from(source).toString('base64') },
    });
    assert.equal(r.status, 0, r.stderr);
    const text = enabled ? entryWriter(file, repo).source : read(file);
    assert.match(text, /開発の例/);
    assert.match(text, /手書きの例/);
    assert.equal(read(file).includes('開発の例'), !enabled);
    contents.push(text);
  }
  assert.equal(contents[0], contents[1]);
});

test('正本なしの通常同期で元本文と配布文が同一でも旧案内を更新する', async () => {
  const { applyOnboardingDocuments } = await import('./onboarding-sync.mjs');
  const { home, repo, cli, file } = fixture(true, '手書きの例\n');
  const body = '# 開発の例\n';
  const now = new Date().toISOString();
  const { updated } = applyOnboardingDocuments(read(file), body, now.slice(0, 10));
  write(cli, read(cli).replace('分類に迷ったら', '旧案内では'));
  const previous = await import(pathToFileURL(cli));
  previous.entryWriter(file, repo).save(updated, RULES_NOTICE);
  assert.match(read(file), /旧案内では/);
  // 日次処理は完了済みにし、同期対象はローカルの例文だけにする。
  write(path.join(repo, 'docs/mission.md'), '例');
  write(path.join(home, '.claude/orgiast-onboarding.md'), body);
  write(path.join(home, '.claude/.repo-sync-state.json'), JSON.stringify({ last: now }));
  write(path.join(home, '.claude/.knowledge-sync-state.json'), JSON.stringify({ last: now }));
  write(path.join(home, '.claude/knowledge/production-sales/00_INDEX.md'), '例');
  const result = spawnSync(process.execPath, [path.join(import.meta.dirname, 'onboarding-sync.mjs')], {
    encoding: 'utf8', windowsHide: true, env: { ...process.env, HOME: home, ORGIAST_HOME: home,
      ORGIAST_REPO: repo, ORGIAST_KEYSERVE_SECRET: '',
      ORGIAST_ONBOARDING_URL: 'data:text/markdown;base64,' + Buffer.from(body).toString('base64') },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(read(file), buildEntry(updated, constitution, { backup: hash('手書きの例\n'), organization: RULES_NOTICE }).entry);
});

test('手編集と同時更新を上書きせず、最新状態からの再実行は通る', () => {
  const { run, repo, file } = fixture(true);
  const stale = entryWriter(file, repo);
  write(file, sample + '追記');
  assert.throws(() => stale.save(), /原本が変わりました/);
  assert.equal(read(file), sample + '追記');
  assert.equal(run('--apply').status, 0);
  const originalEntry = read(file);
  write(file, originalEntry + '手編集');
  assert.equal(run('--apply').status, 1);
  assert.equal(run('--restore').status, 1);
  assert.equal(read(file), originalEntry + '手編集');
  write(file, originalEntry);
  assert.equal(run('--restore').status, 0);
  assert.equal(read(file), sample + '追記');
});

test('無効時の手動挿入は従来の改行、バックアップ、再実行結果を保つ', () => {
  const { repo, file } = fixture(false, '先頭\r\n');
  const options = { repo, file, id: 'test', block: '本文' };
  assert.equal(insertBlock(options), 'inserted');
  assert.equal(read(file), '先頭\r\n\r\n<!-- BEGIN orgiast-block:test -->\r\n本文\r\n<!-- END orgiast-block:test -->\r\n');
  assert.equal(insertBlock(options), 'unchanged');
  const dir = path.dirname(file);
  const backups = fs.readdirSync(dir).filter(name => name.includes('.bak-presend-'));
  assert.equal(backups.length, 1);
  assert.equal(read(path.join(dir, backups[0])), '先頭\r\n');
  assert.equal(fs.existsSync(path.join(dir, 'rules-ref')), false);
});
