import test from 'node:test';
import assert from 'node:assert/strict';
import { main, addedHeadings, checkFreeze, baseCandidates } from './rules-master-freeze.mjs';

const diffFor = (...headings) => [
  'diff --git a/RULES-MASTER.md b/RULES-MASTER.md',
  '+++ b/RULES-MASTER.md',
  '@@ -10,0 +11,2 @@',
  ...headings.map(heading => '+' + heading),
  '+本文',
].join('\n');

function fixture({ master, diff = '', base = 'origin/main', fail = false } = {}) {
  const out = [], err = [];
  const git = {
    resolveBase: () => { if (fail) throw new Error('git なし'); return base; },
    diff: () => { if (fail) throw new Error('git なし'); return diff; },
  };
  const run = (...args) => main(args, {
    git, env: {}, readMaster: () => master, log: s => out.push(s), logError: s => err.push(s),
  });
  return { out, err, run };
}

const withCitation = [
  '## 既存の節',
  '本文。',
  '',
  '## 新しい節',
  '> 【作戦ボードへ移行済み（2026-12-20）】この節の正は作戦ボード「決まり」タブ R-050。',
  '本文。',
].join('\n');

const withoutCitation = [
  '## 既存の節',
  '本文。',
  '',
  '## 新しい節',
  '本文だけで R番号の引用がない。',
].join('\n');

test('R番号の引用がある追加節は合格', async () => {
  const { out, err, run } = fixture({ master: withCitation, diff: diffFor('## 新しい節') });
  assert.equal(await run('--check'), 0);
  assert.match(out.at(-1), /rules-master-freeze: OK/);
  assert.deepEqual(err, []);
});

test('R番号の引用が無い追加節は不合格になり見出し名が出る', async () => {
  const { err, run } = fixture({ master: withoutCitation, diff: diffFor('## 新しい節') });
  assert.equal(await run('--check'), 2);
  assert.match(err.join('\n'), /新しい節/);
  assert.match(err.join('\n'), /RULES-MASTER\.md:4/);
});

test('追加節が無い差分は合格', async () => {
  const diff = ['+++ b/RULES-MASTER.md', '@@ -3 +3 @@', '-本文。', '+本文を直した。'].join('\n');
  const { out, run } = fixture({ master: withoutCitation, diff });
  assert.equal(await run('--check'), 0);
  assert.match(out.at(-1), /追加された節 0件/);
});

test('git が使えないときは検査を省略して合格', async () => {
  const { out, run } = fixture({ master: withoutCitation, diff: diffFor('## 新しい節'), fail: true });
  assert.equal(await run('--check'), 0);
  assert.match(out.at(-1), /検査を省略/);
});

test('基準を解決できないときも検査を省略して合格', async () => {
  const { out, run } = fixture({ master: withoutCitation, diff: diffFor('## 新しい節'), base: null });
  assert.equal(await run('--check'), 0);
  assert.match(out.at(-1), /検査を省略/);
});

test('--json で機械可読な出力を出す', async () => {
  const { out, run } = fixture({ master: withoutCitation, diff: diffFor('## 新しい節') });
  assert.equal(await run('--check', '--json'), 2);
  const payload = JSON.parse(out.at(-1));
  assert.equal(payload.ok, false);
  assert.equal(payload.skipped, false);
  assert.equal(payload.base, 'origin/main');
  assert.deepEqual(payload.violations, [{ title: '新しい節', line: 4, cited: false }]);
});

test('追加後に消された見出しは対象外', async () => {
  const { out, run } = fixture({ master: withoutCitation, diff: diffFor('## 消えた節') });
  assert.equal(await run('--check'), 0);
  assert.match(out.at(-1), /追加された節 0件/);
});

test('題名の書き換え・節の移動は新規とみなさない', () => {
  const diff = ['+++ b/RULES-MASTER.md', '-## 新しい節', '+## 新しい節'].join('\n');
  assert.deepEqual(addedHeadings(diff), []);
  assert.deepEqual(checkFreeze(withoutCitation, diff).violations, []);
});

test('現在の正本に無い追加見出しは notFound に残す', async () => {
  const { out, run } = fixture({ master: withoutCitation, diff: diffFor('## 消えた節') });
  assert.equal(await run('--check', '--json'), 0);
  assert.deepEqual(JSON.parse(out.at(-2)).notFound, ['消えた節']);
});

test('引数が不正なら使い方を出して 1', async () => {
  const { err, run } = fixture({ master: withCitation });
  assert.equal(await run(), 1);
  assert.equal(await run('--report'), 1);
  assert.match(err.join('\n'), /使い方/);
});

test('addedHeadings は + の ## 以上だけを拾い +++ と単なる本文を除く', () => {
  const diff = [
    '+++ b/RULES-MASTER.md',
    '+## 足した節',
    '+#### 深い節',
    '+# 最上位は対象外ではないが ## 以上のみ拾う',
    '+本文',
    '-## 消した節',
    ' ## 変更なしの節',
  ].join('\n');
  assert.deepEqual(addedHeadings(diff), ['足した節', '深い節']);
});

test('同名の節が複数あり片方に引用があれば合格', () => {
  const master = ['## 同名', '引用なし。', '', '## 同名', 'R-012 を引用。'].join('\n');
  assert.deepEqual(checkFreeze(master, diffFor('## 同名')).violations, []);
});

test('子見出しまでを本文として見る', () => {
  const master = ['## 親', '本文。', '', '### 子', 'R-030 を引用。', '', '## 次'].join('\n');
  assert.deepEqual(checkFreeze(master, diffFor('## 親')).violations, []);
});

test('基準の候補は環境変数・origin/main・HEAD~1 の順', () => {
  assert.deepEqual(baseCandidates({ FREEZE_BASE_REF: 'origin/release' }), ['origin/release', 'origin/main', 'HEAD~1']);
  assert.deepEqual(baseCandidates({ FREEZE_BASE_REF: '' }), ['origin/main', 'HEAD~1']);
  assert.deepEqual(baseCandidates({}), ['origin/main', 'HEAD~1']);
});
