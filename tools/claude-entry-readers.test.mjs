import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildEntry, entryEnabled, entryWriter } from './claude-entry-build.mjs';
import { readClaudeMdSource } from './lib/claude-md-source.mjs';
import { absoluteTemaStep } from './lib/tema-rules.mjs';
import { runSelfcheck } from './fleet-selfcheck.mjs';
import { collectStatus, sharedMemoryStatus } from './fleet-agent.mjs';
import { checkClaudeMdNoCurrentDate } from './prompt-memory-guideline.mjs';
import { inventory } from './local-rules-inventory.mjs';
import { guard } from './hooks/rule-write-guard.mjs';
import { convergeRuleNotices, RULES_NOTICE } from './rules-canon.mjs';

const { join, dirname } = path;
const read = file => fs.readFileSync(file, 'utf8');
const constitution = read(new URL('../rules/constitution.md', import.meta.url));
const now = new Date('2030-02-03T00:00:00Z');
const headings = ['**▶ 手間チェック**', '**▶ ブラウザのサインイン委任**',
  '**▶ 送信前の整合性チェック**', '送信済みなのでカードは押さないで'].join('\n');
const source = ['<!-- BEGIN: 絶対ルール -->', headings, '<!-- END: 絶対ルール -->',
  '# 独自の見出し', 'IMPORTANT 2030-02-03', '@~/.claude/shared-memory/MEMORY.md'].join('\n');
const organization = RULES_NOTICE + '# 制作・営業ナレッジ\n必ず委譲\n';
const write = (file, text) => {
  fs.mkdirSync(dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

function fixture(mode, body = source, org = organization) {
  const home = fs.mkdtempSync(join(os.tmpdir(), 'entry-read-'));
  const base = join(home, '.claude'), file = join(base, 'CLAUDE.md'), repo = join(home, 'repo');
  const config = join(repo, 'config/claude-entry.json');
  write(config, '{"enabled":false,"pcs":[]}');
  write(join(repo, 'rules/constitution.md'), constitution);
  write(join(base, 'shared-memory/.state.json'), '{"files":{}}');
  const result = buildEntry(body, constitution, { organization: org });
  const dir = join(base, 'rules-ref', result.generation);
  write(file, mode === 'plain' ? body + '\n' + org : result.entry);
  if (mode === 'entry') {
    for (const [name, text] of Object.entries(result.refs)) write(join(dir, name), text);
    write(join(dir, 'line-map.json'), JSON.stringify({ files: Object.keys(result.refs), rows: result.map }));
  }
  for (const old of ['backups', 'a'.repeat(64)]) {
    write(join(base, 'rules-ref', old, 'SKILL.md'), '# 旧世代\nIMPORTANT 旧世代');
    write(join(base, 'rules-ref', old, 'other.md'), '# 旧世代\nIMPORTANT 旧世代');
  }
  return { home, base, repo, config, file, dir };
}

test('PC単位の適用は共通判定で番号が一致する場合だけ。全体設定と設定不正も区別', () => {
  const { repo, config } = fixture('plain');
  write(join(repo, 'fleet-pc-map.json'), JSON.stringify({ '作業用007': { aliases: ['test-host'] } }));
  const self = { env: {}, hostname: 'TEST-HOST' };
  const unknown = { env: {}, hostname: 'unknown' };
  for (const [pcs, expected] of [[[], false], [['007'], true], [[7], true], [['008'], false], [[0], false]]) {
    write(config, JSON.stringify({ enabled: false, pcs }));
    assert.equal(entryEnabled(repo, self), expected);
    assert.equal(entryEnabled(repo, unknown), false);
  }
  for (const invalid of ['{', 'null', '{"pcs":"007"}', '{"enabled":"true","pcs":[7]}', '{"pcs":[7,null]}']) {
    write(config, invalid);
    assert.equal(entryEnabled(repo, self), false);
  }
  write(config, '{"enabled":true}');
  assert.equal(entryEnabled(repo, unknown), true);
});

test('titleLabel は大文字小文字を含めて完全一致で判定し、番号の上書きを優先する', () => {
  const { repo, config } = fixture('plain');
  write(join(repo, 'fleet-pc-map.json'), JSON.stringify({
    '000KimPC': { hostname: '000KimPC', titleLabel: 'KimPC' },
    '作業用007': { hostname: 'other-host' },
  }));
  const self = { hostname: '000KimPC', env: {} };
  const override = { ...self, env: { ORGIAST_PC_NUMBER: '000' } };
  const other = { hostname: 'other-host', env: {} };
  for (const [pcs, selfEnabled, overrideEnabled, otherEnabled] of [
    [['KimPC'], true, false, false],
    [['kimpc'], false, false, false],
    [['Kim'], false, false, false],
    [['000'], false, true, false],
    [[0], false, true, false],
    [['007'], false, false, true],
    [['KimPC', 7, 'A-1'], true, false, true],
  ]) {
    write(config, JSON.stringify({ enabled: false, pcs }));
    assert.equal(entryEnabled(repo, self), selfEnabled, JSON.stringify(pcs));
    assert.equal(entryEnabled(repo, override), overrideEnabled, JSON.stringify(pcs));
    assert.equal(entryEnabled(repo, other), otherEnabled, JSON.stringify(pcs));
  }
});

test('pcs の不正な要素は一致するラベルや全体有効の設定があっても通さない', () => {
  const { repo, config } = fixture('plain');
  write(join(repo, 'fleet-pc-map.json'), JSON.stringify({ example: { hostname: 'test', titleLabel: 'KimPC' } }));
  const self = { hostname: 'test', env: {} };
  for (const enabled of [true, false]) {
    for (const bad of ['K', '1PC', 'Kim_PC', 'KimPC ', 'あい', 'A'.repeat(17), '00', '0000', -1, 1000, 1.5, null]) {
      write(config, JSON.stringify({ enabled, pcs: ['KimPC', bad] }));
      assert.equal(entryEnabled(repo, self), false, JSON.stringify({ enabled, bad }));
    }
    write(config, JSON.stringify({ enabled, pcs: ['KimPC', 'A1', 'A'.repeat(16)] }));
    assert.equal(entryEnabled(repo, self), true);
  }
});

for (const mode of ['plain', 'entry', 'missing']) {
  const missing = mode === 'missing';
  test(`${mode} — 共通読取・絶対ルール・制作営業・共有メモリー・UTC日付`, async () => {
    const { home, file, repo } = fixture(mode);
    const before = read(file);
    if (missing) assert.throws(() => readClaudeMdSource(file), /ENOENT/);
    else assert.equal(readClaudeMdSource(file), source + '\n' + organization);
    assert.equal(absoluteTemaStep(home).status, missing ? 'fail' : 'ok');
    const offline = () => { throw Error('offline'); };
    const { rows } = await runSelfcheck({ home, env: {}, hostname: 'test', fetchImpl: offline, getToken: offline });
    assert.equal(rows.find(r => r.item.includes('制作・営業ナレッジ')).status, missing ? '失敗' : '読めた');
    const status = collectStatus({ home, repo, hostname: 'test', label: 'test', platform: 'linux', auditLaunch() {}, run: offline });
    assert.equal(status.data.sharedMemory.referenced, mode === 'plain');
    assert.ok(status.text.includes('CLAUDE.md参照=' + (mode === 'plain' ? 'yes' : 'no')));
    if (mode !== 'plain') assert.ok(status.text.includes('自動取り込み=no / 明示参照=' + (missing ? '読取失敗' : 'yes')));
    assert.equal(checkClaudeMdNoCurrentDate({ home, now }).status, mode === 'plain' ? 'fail' : 'pass');
    assert.equal(read(file), before);
  });

  test(`${mode} — 監査と棚卸しは現行分だけを各1回数え、欠落はエラーにする`, () => {
    const { home, base, repo, dir } = fixture(mode);
    const audit = spawnSync(process.execPath, [join(import.meta.dirname, 'doctor-prompt-audit.mjs'), '--dir', base, '--json'], {
      windowsHide: true, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_HOME: home },
    });
    assert.equal(audit.status, missing ? 1 : 0, audit.stderr);
    const report = JSON.parse(audit.stdout);
    assert.equal(report.errors.length, missing ? 1 : 0);
    const important = report.findings.filter(f => f.match === 'IMPORTANT');
    assert.equal(important.length, missing ? 0 : 1);
    assert.equal(report.findings.some(f => f.pattern === 'forcedDelegation'), !missing);
    if (mode === 'entry') {
      assert.equal(dirname(important[0].file), dir);
      assert.ok(report.byFile.some(f => f.file === join(dir, 'organization.md')));
    }
    const out = join(home, 'out');
    inventory({ home, repo, out, pc: 'test' }, {
      readTasks: () => '', readGit: () => ({ head: 'test', branch: 'test', changed: [] }),
    });
    const items = JSON.parse(read(join(out, 'summary.json'))).items.filter(i => i.kind === 'claude-md');
    assert.equal(items.some(i => i.error), missing);
    for (const title of ['独自の見出し', '制作・営業ナレッジ']) {
      assert.equal(items.filter(i => i.heading === title).length, missing ? 0 : 1);
    }
    assert.ok(!items.some(i => i.heading === '旧世代'));
    if (mode === 'entry') assert.ok(items.some(i => i.managed && i.class === 'common'));
  });
}

test('境界外の一致、参照改変、対応表の破損は通さない', () => {
  for (const mode of ['plain', 'entry']) {
    const { home } = fixture(mode, '<!-- BEGIN: 絶対ルール -->\n範囲内\n<!-- END: 絶対ルール -->\n' + headings);
    assert.equal(absoluteTemaStep(home).reason, 'tema=no; signin=no; consistency=no; card=no');
  }
  for (const name of ['messages.md', 'organization.md', 'line-map.json']) {
    const { dir, home, file } = fixture('entry');
    write(join(dir, name), name === 'line-map.json' ? '[]' : '改変');
    assert.throws(() => readClaudeMdSource(file), /参照ファイルまたは対応表/);
    assert.equal(absoluteTemaStep(home).status, 'fail');
  }
});

test('rules-ref の直接編集を拒否し、通常ファイルと正規の同期・再同期を通す', () => {
  const { home, file, repo, config, base } = fixture('plain');
  const edit = (file_path, new_string) => guard({ tool_name: 'Edit', cwd: base, tool_input: { file_path, new_string } }, {}, home);
  for (const target of ['rules-ref/current/other.md', 'rules-ref/backups/example.md', 'rules-ref/current/line-map.json']) {
    assert.ok(edit(target, '追記').block);
    assert.ok(edit(join(base, target).replaceAll('/', '\\'), RULES_NOTICE).block);
  }
  assert.equal(edit('rules-ref-example/notes.md', '必ず確認').block, false);
  assert.equal(edit(file, RULES_NOTICE).block, false);
  write(config, '{"enabled":false,"pcs":["007"]}');
  write(join(repo, 'fleet-pc-map.json'), JSON.stringify({ '作業用007': { hostname: os.hostname() } }));
  const previous = process.env.ORGIAST_PC_NUMBER;
  try {
    delete process.env.ORGIAST_PC_NUMBER;
    write(join(repo, 'RULES-MASTER.md'), '# 例');
    write(join(repo, 'config/rules-source-map.json'), '{"sources":[]}');
    const args = { home, repo, only: ['.claude/CLAUDE.md'] };
    assert.deepEqual(convergeRuleNotices(args).changed, args.only);
    assert.equal(entryWriter(file, repo).organization, RULES_NOTICE);
    assert.deepEqual(convergeRuleNotices(args).changed, []);
    assert.match(readClaudeMdSource(file), /独自の見出し/);
  } finally {
    if (previous === undefined) delete process.env.ORGIAST_PC_NUMBER;
    else process.env.ORGIAST_PC_NUMBER = previous;
  }
});

test('共有知見の明示参照が入口だけにある場合も報告し、手編集後の @ 指定と区別する', () => {
  const { home, file, repo } = fixture('entry', '例文', '組織の案内');
  const report = collectStatus({
    home, repo, hostname: 'test', label: 'test', platform: 'linux',
    auditLaunch() {}, run() { throw Error('offline'); },
  });
  assert.equal(report.data.sharedMemory.referenced, false);
  assert.equal(report.data.sharedMemory.explicitReference, true);
  assert.match(report.text, /自動取り込み=no \/ 明示参照=yes/);
  write(file, read(file) + '@~/.claude/shared-memory/MEMORY.md\n');
  const status = sharedMemoryStatus(home);
  assert.equal(status.referenced, true);
  assert.equal(status.explicitReference, null);
  assert.throws(() => readClaudeMdSource(file), /手元の変更/);
});
