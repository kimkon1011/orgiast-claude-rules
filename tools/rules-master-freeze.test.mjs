import test from 'node:test';
import assert from 'node:assert/strict';
import { main } from './rules-master-freeze.mjs';

function fixture({ diff = '', master = '', failGit = false } = {}) {
  const output = [], errors = [];
  const options = {
    env: { FREEZE_BASE_REF: 'test-base' },
    getDiff: async () => {
      if (failGit) throw new Error('git unavailable');
      return diff;
    },
    readFile: () => master,
    log: value => output.push(value),
    error: value => errors.push(value),
  };
  return { output, errors, run: (...args) => main(['--check', ...args], options) };
}

test('R番号の引用がある追加節は合格', async () => {
  const f = fixture({
    diff: '@@ -0,0 +1,2 @@\n+## 新しい決まり\n+> 作戦ボード「決まり」R-050 を参照',
    master: '## 新しい決まり\n> 作戦ボード「決まり」R-050 を参照\n',
  });
  assert.equal(await f.run(), 0);
  assert.match(f.output[0], /OK/);
});

test('R番号の引用がない追加節は見出し名を出して不合格', async () => {
  const f = fixture({
    diff: '@@ -0,0 +1,2 @@\n+## 引用なしの決まり\n+本文',
    master: '## 引用なしの決まり\n本文\n',
  });
  assert.equal(await f.run(), 2);
  assert.match(f.errors.join('\n'), /引用なしの決まり/);
});

test('追加節がない差分は合格', async () => {
  const f = fixture({ diff: '@@ -1 +1 @@\n-本文\n+修正文', master: '# 正本\n修正文\n' });
  assert.equal(await f.run(), 0);
});

test('gitが使えない場合は省略メッセージを出して合格', async () => {
  const f = fixture({ failGit: true });
  assert.equal(await f.run(), 0);
  assert.match(f.output[0], /比較できないため検査を省略/);
});

for (const [name, lines, code] of [
  ['本文3行', ['一', '二', '三'], 2],
  ['本文に引用あり', ['一', 'R-123', '三'], 0],
  ['注記のみ', Array(3).fill('> 【作戦ボード】移行済み'), 0],
  ['注記と本文の混在', ['> 【作戦ボード】', '二', '三'], 2],
  ['本文2行', ['一', '二'], 0],
  ['空行で分割', ['一', '二', '  ', '三'], 0],
]) {
  test(name, async () => {
    const f = fixture({ master: lines.join('\n'), diff: '@@ -0,0 +1,' + lines.length + ' @@\n+' + lines.join('\n+') });
    assert.equal(await f.run('--json'), code);
    assert.deepEqual(JSON.parse(f.output[0]).violations.map(v => v.kind), code ? ['body'] : []);
  });
}

test('最上位見出しと本文を別々に報告する', async () => {
  const f = fixture({ master: '# 節\n一\n二\n三', diff: '@@ -0,0 +1,4 @@\n+# 節\n+一\n+二\n+三' });
  assert.equal(await f.run(), 2);
  assert.match(f.errors[0], /:1 \[heading\]/);
  assert.match(f.errors[1], /:2 \[body\]/);
  assert.equal(await f.run('--json'), 2);
  assert.deepEqual(JSON.parse(f.output[0]).violations.map(v => v.kind), ['heading', 'body']);
});

test('別hunkの本文を合算しない', async () => {
  const f = fixture({ master: '一\n二\n既存\n三', diff: '@@ -0,0 +1,2 @@\n+一\n+二\n@@ -1 +4 @@\n+三' });
  assert.equal(await f.run(), 0);
});

test('hunk外で開いたコードフェンス内の # は見出しではない', async () => {
  const f = fixture({ master: '```sh\n# コメント\n```', diff: '@@ -1,0 +2 @@\n+# コメント' });
  assert.equal(await f.run(), 0);
});

const ci = { GITHUB_BASE_REF: 'main', GITHUB_ACTIONS: 'true' };
test('PR は浅く fetch して2点比較する', async () => {
  const calls = [];
  assert.equal(await main(['--check'], { env: ci, git: args => { calls.push(args); return ''; }, readFile: () => '' }), 0);
  assert.deepEqual(calls, [
    ['fetch', '--no-tags', '--depth=1', 'origin', 'main'],
    ['diff', '--unified=0', 'FETCH_HEAD', 'HEAD', '--', 'RULES-MASTER.md'],
  ]);
});

for (const step of ['fetch', 'diff']) {
  test('PR CI では ' + step + ' 失敗で停止する', async () => {
    const errors = [];
    const git = ([cmd]) => { if (cmd === step) throw new Error(step + ' failed'); return ''; };
    assert.equal(await main(['--check'], { env: ci, git, error: s => errors.push(s) }), 1);
    assert.ok(errors[0].includes(step + ' failed'));
  });
}
