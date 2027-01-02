import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { inventory } from './local-rules-inventory.mjs';
import { RULES_NOTICE } from './rules-canon.mjs';

const { join, dirname } = path;
const planted = 'PLANTED-VALUE-123';
const clean = () => ({ head: 'abcd', branch: 'main', changed: [] });
function fixture(t) {
  const home = fs.mkdtempSync(join(os.tmpdir(), 'inventory-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = join(home, '.claude/nightly-repo'), out = join(home, 'result');
  fs.mkdirSync(repo, { recursive: true });
  function put(rel, data) {
    const file = join(home, rel);
    fs.mkdirSync(dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  }
  const read = rel => fs.readFileSync(join(out, rel), 'utf8');
  const summary = () => JSON.parse(read('summary.json'));
  const run = (options = {}, deps = {}) => {
    inventory({ home, out, ...options }, { readTasks: () => '', readGit: clean, ...deps });
    return summary();
  };
  const cli = (...args) => execFileSync(process.execPath,
    [join(import.meta.dirname, 'local-rules-inventory.mjs'), '--home', home, '--out', out, '--pc', 'PC-01', ...args], { encoding: 'utf8' });
  const all = () => fs.readdirSync(out, { recursive: true }).filter(f => fs.statSync(join(out, f)).isFile()).map(read).join('\n');
  return { home, repo, out, put, read, run, cli, summary, all };
}

test('改行を正規化して分類し、差分と独自の本文だけを退避', t => {
  const { put, run, out, read } = fixture(t);
  put('.claude/nightly-repo/skills/a/SKILL.md', 'A\nB');
  put('.claude/skills/a/SKILL.md', 'A\r\nB');
  put('.claude/nightly-repo/agents/a.md', '共通');
  put('.claude/agents/a.md', '変更');
  put('.claude/rules/b.md', '独自');
  const result = run({ 'with-bodies': true });
  assert.deepEqual(result.counts['rule-file'], { common: 1, 'local-diff': 1, 'local-only': 1, distributed: 0 });
  assert.ok(!fs.existsSync(join(out, 'bodies/.claude/skills/a/SKILL.md')));
  assert.equal(read('bodies/.claude/agents/a.md'), '変更');
  assert.equal(read('bodies/.claude/rules/b.md'), '独自');
});

test('案内、管理ブロック、コード内の見出しを除き、連絡先を伏せる', t => {
  const { put, run, all, read } = fixture(t);
  const block = '<!-- BEGIN: 絶対ルール (自動同期) -->\n# 内部\n<!-- END: 絶対ルール -->\n';
  put('.claude/CLAUDE.md', RULES_NOTICE + '# 前\nメモ\n' + block + '## 後 A@example.com 000-0000-0000\n~~~\n# 例\n~~~\n');
  put('.claude/nightly-repo/CLAUDE.md', block);
  const { items } = run({ 'with-bodies': true });
  const sections = items.filter(i => i.managed === false);
  assert.deepEqual(sections.map(i => i.lines), [2, 4]);
  assert.deepEqual(sections.map(i => i.heading), ['前', '後 [伏せ] [伏せ]']);
  assert.equal(items.filter(i => i.managed && i.class === 'common').length, 2);
  assert.doesNotMatch(all(), /内部|example\.com|000-0000/);
  assert.doesNotMatch(read('summary.md'), /メモ/);
});

test('設定と環境の値、権限の規則、引数を全出力から除く', t => {
  const { put, cli, all, summary, home } = fixture(t);
  const data = { env: { SEND_GATE: planted }, permissions: { allow: [planted], deny: [], ask: ['x'], defaultMode: 'ask' },
    hooks: { Stop: [{ matcher: '*', hooks: [{ command: `node "${home}/a.mjs" --token ${planted}` }] }] } };
  put('.claude/settings.json', data);
  put('Downloads/a/.claude/settings.local.json', data);
  put('.claude/test.env', 'BEEPER_CONTEXT=' + planted);
  put('.codex/config.toml', '[tools]\nkey = "' + planted + '"');
  const stdout = cli('--with-bodies');
  assert.ok(!(stdout + all()).includes(planted));
  const { items } = summary();
  assert.deepEqual(items.filter(i => i.source === 'env').map(i => i.name), ['SEND_GATE', 'BEEPER_CONTEXT']);
  assert.equal(items.find(i => i.kind === 'settings-permission').allow, 1);
  assert.match(items.find(i => i.kind === 'settings-hook').command, /~\/a\.mjs/);
  assert.deepEqual(items.find(i => i.kind === 'other-ai').keys, ['tools', 'key']);
});

test('保護ファイルは大きさだけでハッシュと本文なし', t => {
  const { put, run, all, out } = fixture(t);
  const names = ['a.env', 'b.pem', 'c.key', 'Credentials-A.json', 'token.json', 'secret.md', 'a-OAuth.txt'];
  for (const n of names) put('.claude/hooks/' + n, planted);
  const rows = run({ 'with-bodies': true }).items.filter(i => i.protected);
  assert.equal(rows.length, names.length);
  assert.ok(rows.every(i => !('sha256' in i) && i.size === planted.length));
  assert.deepEqual(fs.readdirSync(join(out, 'bodies')), []);
  assert.ok(!all().includes(createHash('sha256').update(planted).digest('hex').slice(0, 12)));
  assert.ok(!all().includes(planted));
});

test('日本語のタスクCSVで引用符、カンマ、対象名と参照先を判別', t => {
  const { run, repo, home } = fixture(t);
  const csv = ['タスク名,状態,前回の実行時刻,実行するタスク',
    `"\\Orgiast-A","準備完了","昨日","node ""${repo}/a,b.mjs"""`,
    `Orgiast-B,待機,今日,node ${home}/b.mjs`, 'Other,待機,今日,x'].join('\r\n');
  const tasks = run({}, { readTasks: () => csv }).items.filter(i => i.kind === 'scheduled-task');
  assert.deepEqual(tasks.map(i => i.pointsToRepo), [true, false]);
  assert.equal(tasks[0].status, '準備完了');
  assert.match(tasks[0].command, /a,b\.mjs/);
  assert.equal(tasks[1].command, 'node ~/b.mjs');
});

test('送信関連の環境名、直下と一段下のJSON、共通の変更を集計', t => {
  const { put, run } = fixture(t);
  put('.claude/settings.local.json', { env: { APPROVAL: planted, ELSE: planted } });
  put('.claude/send.json', {});
  put('.claude/a/gate.json', {});
  put('.claude/a/b/gate.json', {});
  put('.claude/nightly-repo/send.json', {});
  const rows = run({}, { readGit: () => ({ ...clean(), changed: ['config/send-directives.json'] }) }).items.filter(i => i.kind === 'send-override');
  assert.deepEqual(rows.filter(i => i.source === 'repo').map(i => i.changed), [true, false]);
  assert.equal(rows.filter(i => i.source === 'json').length, 2);
  assert.deepEqual(rows.filter(i => i.source === 'env').map(i => i.name), ['APPROVAL']);
});

test('共有記憶の同名・同内容と送信関連を別々に判定', t => {
  const { put, run } = fixture(t);
  const text = '---\nmetadata:\n  type: feedback\n---\n送信';
  put('.claude/shared-memory/sub/a.md', text);
  put('.claude/projects/p/memory/a.md', '別件');
  put('.claude/projects/p/memory/b.md', text.replaceAll('\n', '\r\n'));
  put('.claude/projects/p/memory/c.md', 'Discord');
  const { items, memoryCounts, sendRelated } = run();
  assert.equal(memoryCounts.p, 3);
  const rows = items.filter(i => i.project === 'p').sort((a,b) => a.name.localeCompare(b.name));
  assert.deepEqual(rows.map(i => [i.sameName, i.sameContent, i.sendRelated, i.class]), [
    [true, false, false, 'local-diff'], [false, true, true, 'common'], [false, false, true, 'local-only']]);
  assert.equal(rows[1].type, 'feedback');
  assert.equal(sendRelated, 3);
});

test('CLIの出力は1行だけ、既定で本文なし、共通の状態不明でも続行', t => {
  const { put, cli, out, summary, read } = fixture(t);
  put('gb-reports/a/GEMINI.md', '本文');
  const stdout = cli();
  assert.equal(stdout.trim().split(/\r?\n/).length, 1);
  assert.deepEqual(JSON.parse(stdout), { ok: true, pc: 'PC-01', out: '~/result', total: summary().items.length, sendRelated: 0 });
  assert.equal(summary().repo.head, 'unknown');
  assert.match(read('summary.md'), /GEMINI.md/);
  assert.ok(!fs.existsSync(join(out, 'bodies')));
});

test('読めない対象と不正JSONをエラーにして別の項目を続行', t => {
  const { home, put, run, all } = fixture(t);
  fs.mkdirSync(join(home, '.claude/CLAUDE.md'));
  put('.claude/settings.json', '{' + planted);
  put('.claude/rules/ok.md', '残り');
  const { counts } = run();
  assert.equal(counts['claude-md'].error, 1);
  assert.equal(counts['settings-hook'].error, 1);
  assert.equal(counts['rule-file']['local-only'], 1);
  assert.ok(!all().includes(planted));
});

test('深さ4、除外フォルダ、重複する起点とPC対応表', t => {
  const { home, put, run } = fixture(t);
  put('.claude/nightly-repo/fleet-pc-map.json', { 'PC-01': { aliases: [os.hostname()] } });
  for (const d of ['a/b/c/d', 'a/b/c/d/e', '.git', '.venv', 'build', 'dist', 'node_modules']) put('work/' + d + '/AGENTS.md', 'a');
  put('work/a/.claude/rules/test.md', 'x');
  put('.claude/nightly-repo/rules/test.md', 'x');
  const root = join(home, 'work');
  const { counts, pc } = run({ roots: root + ',' + root });
  assert.equal(pc, 'PC-01');
  assert.deepEqual(counts['workdir-instruction'], { common: 1, 'local-diff': 0, 'local-only': 1, distributed: 0 });
});

test('既定の出力先は分まで表示し、既存の出力を上書きしない', t => {
  const { home, put } = fixture(t);
  put('.claude/fleet-pc-id', 'PC-01');
  const deps = { readTasks: () => '', readGit: clean };
  const result = inventory({ home }, deps);
  assert.equal(result.pc, 'PC-01');
  assert.match(result.out, /^~\/.claude\/local-rules-inventory\/\d{8}-\d{4}$/);
  const out = join(home, result.out.slice(2));
  assert.ok(fs.existsSync(join(out, 'summary.md')));
  assert.throws(() => inventory({ home, out }, deps));
});

test('旧管理ブロックの差分は手元の見出しと区別して退避', t => {
  const { put, run, read } = fixture(t);
  const block = '<!-- BEGIN: 共通ルール (自動同期) -->\n# 変更\n<!-- END: 共通ルール -->\n';
  put('.claude/CLAUDE.md', block + '# 追加\n');
  put('.claude/nightly-repo/CLAUDE.md', block.replace('変更', '配布'));
  const rows = run({ 'with-bodies': true }).items.filter(i => i.kind === 'claude-md');
  assert.deepEqual(rows.map(i => i.class), ['local-diff', 'local-only']);
  assert.equal(rows[1].heading, '追加');
  assert.match(read('bodies/.claude/CLAUDE.md'), /変更/);
});

const header = '"ホスト名","タスク名","状態","前回の実行時刻","実行するタスク","コメント"';
const task = name => `"PC-01","\\${name}","待機","昨日","node a.mjs",""`;
function taskRows(t, ...lines) {
  const { run, all } = fixture(t);
  const csv = [header, ...lines].join('\r\n');
  const result = run({}, { readTasks: () => csv });
  assert.ok(!all().includes(planted));
  return result.items.filter(i => i.kind === 'scheduled-task');
}

test('フォルダごとの見出しを飛ばす', t => {
  const rows = taskRows(t, task('Orgiast-A'), header, task('Orgiast-B'));
  assert.deepEqual(rows.map(i => i.name), ['\\Orgiast-A', '\\Orgiast-B']);
});

test('対象外の閉じない引用符は無視する', t => {
  const rows = taskRows(t, task('Other').slice(0, -1) + planted, task('Orgiast-A'));
  assert.deepEqual(rows.map(i => i.class), ['local-only']);
});

test('切れた引用符を fallback 復元し、列不足だけエラーにする', t => {
  const rows = taskRows(t, task('Orgiast-A'), task('Orgiast-B').slice(0, -1) + planted,
    'PC-01,Orgiast-C,待機,昨日,' + planted, task('Orgiast-D'));
  assert.deepEqual(rows.map(i => i.class), ['local-only', 'local-only', 'error', 'local-only']);
  assert.equal(rows[1].truncated, true);
});

test('実行するタスク内の引用符不整合を fallback で復元し truncated を付ける', t => {
  // 実物: 長いコマンドは途中で切られ、最後の " が閉じない（引用符が奇数）。
  // taskFields では列が足りなくなるので、","  で分け直して読む。
  const broken = `"PC-01","\\Orgiast-X","待機","昨日","node "a.mjs" arg1 "arg2",""`;
  const rows = taskRows(t, task('Orgiast-A'), broken);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].truncated, undefined);
  assert.equal(rows[0].class, 'local-only');
  assert.equal(rows[1].name, '\\Orgiast-X');
  assert.equal(rows[1].truncated, true);
  assert.equal(rows[1].status, '待機');
  assert.equal(rows[1].lastRun, '昨日');
  assert.match(rows[1].command, /a\.mjs/);
});

test('直下の作業コピーはフォルダごとに数え、起点が重なっても中を調べない', t => {
  const { home, put, run, all } = fixture(t);
  put('.claude/rules/.git', planted);
  put('.claude/a/.git/config', planted);
  for (const dir of ['rules', 'a']) {
    put(`.claude/${dir}/AGENTS.md`, planted);
    put(`.claude/${dir}/send.json`, {});
  }
  const { items } = run({ roots: join(home, '.claude'), 'with-bodies': true });
  const copies = items.filter(i => i.kind === 'repo-copy');
  assert.deepEqual(copies.map(i => i.gitType).sort(), ['directory', 'file']);
  assert.ok(copies.every(i => !('class' in i) && i.path.startsWith('~/.claude/') && /^\d{4}-\d\d-\d\d$/.test(i.date)));
  assert.ok(!items.some(i => ['rule-file', 'workdir-instruction'].includes(i.kind) || i.source === 'json'));
  assert.ok(!all().includes(planted));
});

test('起点より上の作業フォルダも見分ける', t => {
  const { home, put, run } = fixture(t);
  // 一時領域自体に .git がある環境でも仮ホーム内だけを試す。
  const lstat = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (p, ...args) =>
    path.basename(p) === '.git' && !p.startsWith(home + path.sep) ? undefined : lstat(p, ...args));
  put('a/.git', '');
  put('a/deep/AGENTS.md', 'A');
  put('b/AGENTS.md', 'B');
  const { items } = run({ roots: [join(home, 'a/deep'), join(home, 'b')].join(',') });
  assert.deepEqual(items.filter(i => i.kind === 'workdir-instruction').map(i => i.inGitTree), [true, false]);
});

test('共有記憶は配布済みで退避せず、候補はプロジェクト固有の送信関連だけ', t => {
  const { put, run, read, out } = fixture(t);
  put('.claude/shared-memory/a.md', '送信');
  put('.claude/projects/p/memory/b.md', '送信');
  put('.claude/projects/p/memory/c.md', '承認');
  put('.claude/projects/p/memory/d.md', '別件');
  const { counts } = run({ 'with-bodies': true });
  assert.equal(counts.memory.distributed, 1);
  assert.equal(counts.memory.common, 1);
  assert.ok(!fs.existsSync(join(out, 'bodies/.claude/shared-memory')));
  assert.match(read('summary.md'), /\|projects の送信関連記憶\|1\|/);
  assert.doesNotMatch(read('summary.md'), /[abcd]\.md/);
});

test('環境ファイルは対象の変数名だけを重複なく記録する', t => {
  const { put, cli, all, summary, read } = fixture(t);
  put('.claude/a.env', 'OTHER=' + planted);
  put('.claude/b.env', `OTHER="\nSEND_FAKE=${planted}\n"\nexport SEND_A=${planted}\nSEND_A=x\nPREMISE_B=${planted}`);
  put('.claude/secret-send.json', planted);
  const stdout = cli('--with-bodies');
  const { counts, items } = summary();
  assert.equal(counts['protected-file'].total, 3);
  const rows = items.filter(i => i.kind === 'send-override' && i.source !== 'repo');
  assert.deepEqual(rows.map(i => [i.path, i.name]), [['~/.claude/b.env', 'SEND_A'], ['~/.claude/b.env', 'PREMISE_B']]);
  assert.doesNotMatch(read('summary.md'), /a\.env|secret-send/);
  assert.ok(!(stdout + all()).includes(planted));
});

test('スキルをフォルダ別に集計し、候補表と古いコピー20件だけを表示する', t => {
  const { put, home, run, read } = fixture(t);
  for (let n = 1; n <= 21; n++) {
    put(`.claude/copy-${n}/.git`, '');
    const date = new Date(Date.UTC(2020, 0, n));
    fs.utimesSync(join(home, '.claude/copy-' + n), date, date);
  }
  put('.claude/skills/a/sub/one.md', 'A');
  put('.claude/skills/a/two.md', 'B');
  put('.claude/nightly-repo/skills/a/two.md', 'B');
  put('.claude/skills/b/three.md', 'C');
  put('.claude/rules/f.md', 'F');
  put('.claude/nightly-repo/rules/f.md', 'G');
  put('.claude/settings.json', { hooks: { Stop: [{ command: 'node a.mjs' }] } });
  put('.claude/test.env', 'SEND_A=x');
  put('.codex/AGENTS.md', 'A');
  put('.claude/CLAUDE.md', '# A');
  const { items } = run();
  const md = read('summary.md');
  assert.equal(items.filter(i => i.kind === 'rule-file').length, 4);
  assert.match(md, /\|skills\/a\/\|2\|1\|0\|1\|/);
  assert.match(md, /\|skills\/b\/\|1\|0\|0\|1\|/);
  assert.doesNotMatch(md, /one\.md|two\.md|three\.md|copy-21/);
  assert.equal(md.match(/\.git=file/g).length, 20);
  assert.ok(md.indexOf('copy-2　') < md.indexOf('copy-10　'));
  assert.match(md, /本当に手元だけの決まりの候補/);
  assert.ok(md.includes('|send-override|3|\n'));
  for (const key of ['rules/', 'settings-hook', 'claude-md', 'うち local-only・local-diff', 'other-ai']) assert.ok(md.includes(`|${key}|1|\n`));
});

test('複数の配布元と正本の復元結果を見出し別に照合する', t => {
  const { put, run, read } = fixture(t);
  put('.claude/nightly-repo/CLAUDE.md', '# A\n別');
  put('.claude/nightly-repo/CLAUDE.md.template', '# A\n共通文');
  put('.claude/nightly-repo/tools/claude-md-extra.md', '# B\n元');
  put('.claude/nightly-repo/config/rules-source-map.json', {
    sources: [{ origin: 'repo', relative: 'tools/claude-md-preferences.md', blocks: ['abc'] }]
  });
  put('.claude/nightly-repo/RULES-MASTER.md', '<!-- rule-block:abc -->\n# C\n復元文\n<!-- end-rule-block -->');
  put('.claude/CLAUDE.md', '# A\r\n共通文\r\n\r\n# B\r\n変更文\r\n# C\r\n復元文\r\n# D\r\n独自文');
  const { items } = run({ 'with-bodies': true });
  assert.deepEqual(items.filter(i => i.kind === 'claude-md').map(i => i.class), ['common', 'local-diff', 'common', 'local-only']);
  assert.doesNotMatch(read('summary.md') + read('summary.json'), /共通文|復元文|変更文|独自文/);
  assert.equal(read('bodies/.claude/CLAUDE.md'), '# B\n変更文\n\n# D\n独自文');
});

test('Shift_JISの28列で状態を読み、繰り返す見出しを除く', t => {
  const { run } = fixture(t);
  const line = fields => Buffer.from(fields.concat(Array(28 - fields.length).fill('')).join(',') + '\r\n');
  const head = line(['HostName', 'TaskName', '', 'Status', '', 'Last Run Time', '', '', 'Task To Run']);
  const row = line(['PC-01', 'Orgiast-A', '', 'AAAA', '', '', '', '', 'node a.mjs']);
  row.set([0x91, 0xd2, 0x8b, 0x40], row.indexOf('AAAA'));
  const { items } = run({}, { readTasks: () => Buffer.concat([head, row, head]) });
  assert.deepEqual(items.filter(i => i.kind === 'scheduled-task').map(i => i.status), ['待機']);
});

test('配布ブロックから見出しだけ残っても共通と判定する', t => {
  const { put, run } = fixture(t);
  put('.claude/nightly-repo/CLAUDE.md.template', '<!-- BEGIN: 共通ルール -->\n## A\n共通\n<!-- END: 共通ルール -->');
  put('.claude/CLAUDE.md', '## A\n共通');
  assert.equal(run().counts['claude-md'].common, 1);
});
