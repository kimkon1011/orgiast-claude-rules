import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build as buildReader } from './kimari-reader-build.mjs';

const script = fileURLToPath(new URL('./rule-audience-build.mjs', import.meta.url));
const repo = path.dirname(path.dirname(script));
const pages = ['for-fuwa.md', 'for-grobo.md', 'for-claude-code.md', 'for-people.md'];
const notice = 'ここに無い決まりも有効。仕事を始める前に [INDEX.md](../INDEX.md) の業務の目次から該当する決まりを読む';
const fix = 'node tools/rule-audience-build.mjs --write';

function run(root, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root, encoding: 'utf8', windowsHide: true,
  });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}

function fixture(t, config) {
  const root = mkdtempSync(path.join(tmpdir(), 'rule-audience-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'config'));
  const dir = path.join(root, 'kimari');
  mkdirSync(dir);
  const put = (name, body) => writeFileSync(path.join(dir, name), body);
  const read = name => readFileSync(path.join(dir, name), 'utf8');
  writeFileSync(path.join(root, 'INDEX.md'), '目次');
  writeFileSync(path.join(root, 'config/rule-audience.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return { root, dir, put, read, cli: (...args) => run(root, ...args) };
}

test('7分類と未分類を振り分け、各入口は注意書きと番号順のリンクだけにする', t => {
  const config = {
    'R-1000': '共通', 'R-010': 'ふわ', 'R-003': 'グロボ', 'R-012': '特定PC',
    'R-002': 'Claude Code', 'R-004': '人向け', 'R-005': '業務',
  };
  const { root, put, read, cli } = fixture(t, config);
  for (const id of [...Object.keys(config), 'R-006']) put(id + '.md', `# ${id} 題名\r\n本文は載せない\r\n`);
  assert.equal(cli('--write').status, 0);
  const expected = [['010', '1000'], ['003', '1000'], ['002', '012', '1000'], ['004']];
  for (const [i, page] of pages.entries()) {
    const links = expected[i].map(n => `- [R-${n} 題名](R-${n}.md)`);
    assert.equal(read(page), [notice, '', ...links, ''].join('\n'));
  }

  buildReader({ root, out: 'reader', maskFile: '' });
  const published = name => readFileSync(path.join(root, 'reader/public', name), 'utf8');
  const files = published('index.txt').split('\n');
  for (const page of pages) {
    assert.ok(files.includes('kimari/' + page));
    assert.equal(published('kimari/' + page), read(page));
  }
});

test('出典だけの題名では注記とfrontmatterを飛ばし、最初の説明文を最大80文字使う', t => {
  const { put, read, cli } = fixture(t, { 'R-401': '人向け', 'R-402': '人向け', 'R-403': '人向け' });
  const prefix = '# R-402 出典: dir/feedback_example.md\n\n**使う場面**: 対象\n> 注記\n\n---\nname: 非表示\ndescription: 非表示\n---\n出典：別の資料\n';
  put('R-401.md', prefix.replace('402', '401') + '最初の\n説明。続きは不要。\n別の段落');
  put('R-402.md', prefix + '🌱'.repeat(81) + '続き');
  put('R-403.md', prefix.replace('402', '403'));
  assert.equal(cli('--write').status, 0);
  assert.equal(read('for-people.md'), [
    notice, '', '- [R-401 最初の説明。](R-401.md)', `- [R-402 ${'🌱'.repeat(80)}](R-402.md)`,
    '- [R-403](R-403.md)', '',
  ].join('\n'));
});

test('題名や代替文にリンク・画像・タグ・バックスラッシュがあっても正本へのリンクだけを作る', t => {
  const { put, read, cli } = fixture(t, { 'R-001': 'ふわ', 'R-002': 'ふわ' });
  const symbols = '例\\](bad.md) ![画像](bad.png) <img src=x> [別](bad.md) &lt; `';
  put('R-001.md', '# R-001 ' + symbols);
  put('R-002.md', '# R-002 出典: file.md\n' + symbols);
  assert.equal(cli('--write').status, 0);
  for (const line of read('for-fuwa.md').trim().split('\n').slice(2)) {
    assert.match(line, /^- \[(R-\d+) 例[^\[\]<>`\\]+\]\(\1\.md\)$/);
    assert.ok(!line.includes('&lt;'));
  }
});

for (const [name, config, error] of [
  ['JSON不正', '{', /JSON/i],
  ['配列', [], /分類/],
  ['未知の値', { 'R-001': '共通', 'R-002': '未定' }, /R-002.*分類/],
  ['無い番号', { 'R-001': '共通', 'R-999': '業務' }, /R-999/],
  ['題名なし', { 'R-001': '共通', 'R-002': '業務' }, /R-002.*題名/],
]) {
  test(name + 'なら --write でも4枚とも変更しない', t => {
    const { put, read, cli } = fixture(t, config);
    put('R-001.md', '# R-001 有効');
    put('R-002.md', '# R-002\n本文');
    for (const page of pages) put(page, '変更前');
    const result = cli('--write');
    assert.equal(result.status, 1);
    assert.match(result.output, error);
    for (const page of pages) assert.equal(read(page), '変更前');
  });
}

test('引数なしと --check はずれを報告するだけ。再生成は同じ結果で、改行差は無視する', t => {
  const { dir, put, read, cli } = fixture(t, { 'R-001': 'ふわ' });
  put('R-001.md', '# R-001 最初');
  const missing = cli();
  assert.equal(missing.status, 1);
  for (const page of pages) {
    assert.ok(missing.output.includes(page));
    assert.ok(!existsSync(path.join(dir, page)));
  }
  assert.equal(cli('--write').status, 0);
  const original = pages.map(read);
  assert.equal(cli('--write').status, 0);
  assert.deepEqual(pages.map(read), original);
  put(pages[0], original[0].replaceAll('\n', '\r\n'));
  assert.equal(cli('--check').status, 0);
  assert.equal(cli().status, 0);
  put('R-001.md', '# R-001 修正後');
  const stale = cli('--check');
  assert.equal(stale.status, 1);
  assert.ok(stale.output.includes(pages[0]) && stale.output.includes(fix));
  for (const page of pages.slice(1)) assert.ok(!stale.output.includes(page));
  assert.equal(cli('--write', '--check').status, 1);
  assert.equal(read(pages[0]), original[0].replaceAll('\n', '\r\n'));
  assert.equal(cli('--write').status, 0);
  assert.match(read(pages[0]), /修正後/);
  assert.equal(cli('--check').status, 0);
});

test('実リポジトリの4枚が最新で、目次と決まりへのリンク先がすべて実在する', () => {
  const result = run(repo, '--check');
  assert.equal(result.status, 0, `${result.output}\n更新方法: ${fix}`);
  const index = readFileSync(path.join(repo, 'INDEX.md'), 'utf8');
  const dir = path.join(repo, 'kimari');
  for (const page of pages) {
    assert.ok(index.includes(`](kimari/${page})`), `INDEX.md から ${page} への案内がありません。生成方法: ${fix}`);
    const lines = readFileSync(path.join(dir, page), 'utf8').trimEnd().split(/\r?\n/);
    assert.equal(lines[0], notice, `${page} の冒頭を更新してください: ${fix}`);
    for (const line of lines.filter(Boolean)) {
      const links = [...line.matchAll(/\]\(([^)]+)\)/g)];
      assert.equal(links.length, 1, `${page} のリンクを確認してください: ${fix}`);
      const target = links[0][1];
      if (line !== notice) assert.match(target, /^R-\d+\.md$/, `${page} のリンクを更新してください: ${fix}`);
      assert.ok(statSync(path.join(dir, target), { throwIfNoEntry: false })?.isFile(),
        `${page} のリンク切れ: ${line}\n更新方法: ${fix}`);
    }
  }
});
