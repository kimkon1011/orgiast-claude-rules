import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseSections, buildIndex, redactSecrets, repoRoot, main } from './rules-index.mjs';

const cli = path.join(repoRoot, 'tools/rules-index.mjs');
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 9500, cwd: repoRoot });

test('行番号・親子範囲・字下げ・末尾改行なし', () => {
  const text = '# 文書\n## 親\n本文\n### 子\n子本文\n#### 孫\n孫本文\n## 隣\n隣本文\n# 次\n本文';
  const sections = parseSections(text);
  assert.deepEqual(sections.map(s => [s.line, s.end]), [[2, 7], [4, 7], [6, 7], [8, 9]]);
  const index = buildIndex(text);
  assert.match(index, /^- L2 親 — 本文$/m);
  assert.match(index, /^  - L4 子 — 子本文$/m);
  assert.match(index, /^    - L6 孫 — 孫本文$/m);
  assert.equal(parseSections('## 末尾')[0].line, 1);
});

test('フェンスの種類・長さと未閉鎖コードを処理し行番号を保つ', () => {
  const text = ['## 真', '', '````md', '## 偽', '```', '### 偽', '````', '本文', '~~~js', '#### 偽', '~~~', '## 最後', '```', '## 偽'].join('\n');
  assert.deepEqual(parseSections(text).map(s => [s.title, s.line, s.firstLine]), [['真', 1, '本文'], ['最後', 12, '']]);
});

test('CRLFとLFで結果が等しく生成は決定的', () => {
  const text = '## 親\n\n本文\n### 子\n子本文\n';
  assert.deepEqual(parseSections(text), parseSections(text.replaceAll('\n', '\r\n')));
  assert.equal(buildIndex(text), buildIndex(text));
  assert.equal(buildIndex(text), buildIndex(text.replaceAll('\n', '\r\n')));
  assert.match(buildIndex(text), /自動生成・手で編集しない/);
});

test('小節の題名を親の要約にしない', () => {
  assert.equal(parseSections('## 親\n\n### 子\n本文')[0].firstLine, '');
});

test('80文字のあとを省略し、秘密は切る前に伏せる', () => {
  const long = '文'.repeat(81);
  assert.equal(parseSections(`## 題\n${long}`)[0].firstLine, '文'.repeat(80) + '…');
  for (const secret of ['sk-abc123', 'ghp_abc123', 'AIzaabc123', 'A'.repeat(32)]) {
    const summary = parseSections(`## 題\n${'文'.repeat(75)} ${secret}`)[0].firstLine;
    assert.ok(summary.endsWith(' ***'));
    assert.ok(!summary.includes(secret));
  }
  const email = 'a'.repeat(40) + '@example.invalid';
  assert.equal(redactSecrets(email), email);
  assert.ok(!buildIndex(`## ${email}\n${email}`).includes(email));
});

function mockPaths(t, entries) {
  t.mock.method(fs, 'existsSync', file => entries.includes(path.relative(repoRoot, file).split(path.sep).join('/')));
}

test('実在する参照だけを出現順・重複なし・最大4件で採る', t => {
  mockPaths(t, ['skills/日本語/SKILL.md', 'tools/a.mjs', 'docs', 'rules/b.md', 'config/c.json']);
  const text = '## 題\n`skills/日本語/SKILL.md` tools/missing.mjs tools/a.mjs tools/a.mjs docs/ rules/b.md config/c.json';
  assert.deepEqual(parseSections(text)[0].pointers, ['skills/日本語/SKILL.md', 'tools/a.mjs', 'docs', 'rules/b.md']);
});

test('3種類のホーム表記とWindows区切りを正規化する', t => {
  mockPaths(t, ['tools/a.mjs', 'skills/b/SKILL.md', 'rules/c.md']);
  const text = '## 題\n~/.claude/tools/a.mjs %USERPROFILE%\\.claude\\skills\\b\\SKILL.md C:\\Users\\example\\.claude\\nightly-repo\\rules\\c.md';
  assert.deepEqual(parseSections(text)[0].pointers, ['tools/a.mjs', 'skills/b/SKILL.md', 'rules/c.md']);
});

test('本文範囲は子節を含み、別の親節の参照を含まない', t => {
  mockPaths(t, ['tools/a.mjs', 'tools/b.mjs']);
  const sections = parseSections('## 親\n### 子\n```sh\nnode tools/a.mjs\n```\n## 隣\ntools/b.mjs');
  assert.deepEqual(sections.map(s => s.pointers), [['tools/a.mjs'], ['tools/a.mjs'], ['tools/b.mjs']]);
});

test('他リポジトリ・URL・親ディレクトリへの参照は除外', t => {
  mockPaths(t, ['tools/a.mjs']);
  assert.deepEqual(parseSections('## 題\nhttps://example.invalid/tools/a.mjs /else/tools/a.mjs tools/../tools/a.mjs')[0].pointers, []);
});

test('Markdownリンク・相対パス・行番号を読み、ワイルドカードは採らない', t => {
  mockPaths(t, ['tools/a.mjs', 'rules/b.md', 'docs/c.md', 'tools']);
  const text = '## 題\n[tools/a.mjs](tools/a.mjs) ./rules/b.md docs/c.md:12 tools/* tools/missing*.mjs';
  assert.deepEqual(parseSections(text)[0].pointers, ['tools/a.mjs', 'rules/b.md', 'docs/c.md']);
});

test('空の要約があっても生成行に末尾空白を残さない', () => {
  assert.ok(buildIndex('## 親\n### 子').split('\n').every(line => line === line.trimEnd()));
});

test('古い索引はexit 1相当で差分を20行以内に表示', t => {
  const realRead = fs.readFileSync.bind(fs);
  t.mock.method(fs, 'readFileSync', (file, ...args) => path.basename(file) === 'RULES-INDEX.md' ? '古い索引\n' : realRead(file, ...args));
  const messages = [];
  t.mock.method(console, 'error', message => messages.push(message));
  assert.equal(main(['--check']), 1);
  assert.ok(messages[0].split('\n').length <= 20);
  assert.match(messages[0], /^- 1: 古い索引/m);
  assert.match(messages.at(-1), /--write を実行してコミット/);
});

test('実ファイル: 全見出し・行番号・実体参照・コミット対象の索引が一致', { timeout: 10000 }, () => {
  const started = performance.now();
  const text = fs.readFileSync(path.join(repoRoot, 'RULES-MASTER.md'), 'utf8');
  const sections = parseSections(text);
  // 別の逐次走査で見出し件数を照合する。
  let fence = null;
  const expected = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (fence) {
      if (fence.test(line)) fence = null;
      continue;
    }
    const marker = /^([ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)+)? {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      const [, prefix = '', delimiter, info] = marker;
      if (delimiter[0] === '`' && info.includes('`')) continue;
      fence = new RegExp(`^ {0,${prefix.length + 3}}${delimiter[0]}{${delimiter.length},}\\s*$`);
      continue;
    }
    if (/^ {0,3}#{2,4}(?:\s|$)/.test(line)) expected.push(i + 1);
  }
  assert.deepEqual(sections.map(s => s.line), expected);
  assert.ok(sections.length > 2000);
  assert.ok(sections.every((s, i) => s.end >= s.line && (!i || sections[i - 1].line < s.line)));
  for (const s of sections) for (const p of s.pointers) assert.ok(fs.existsSync(path.join(repoRoot, p)));
  const committed = fs.readFileSync(path.join(repoRoot, 'RULES-INDEX.md'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(buildIndex(text), committed);
  assert.equal(committed.split('\n').filter(line => /^\s*- L\d+ /.test(line)).length, sections.length);
  const result = run('--check');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(performance.now() - started < 10000);
});

test('CLI --find はポインタも検索し、同じ書式で表示する', { timeout: 10000 }, () => {
  const result = run('--find', 'tools/rules-index.mjs');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /［手順: .*tools\/rules-index.mjs/);
  assert.ok(result.stdout.trim().split('\n').every(line => /^\s*- L\d+ /.test(line)));
});

test('リスト内フェンスは本文の字下げ＋3空白までで閉じ、後続の見出しを拾う', () => {
  for (const prefix of ['3. ', '- ', '* ', '+ ', '  1) ', '    - 12. + ']) {
    for (const delimiter of ['```', '~~~']) {
      const indent = ' '.repeat(prefix.length);
      const text = [
        prefix + delimiter + 'bash', '# コード', '## 偽', '- ' + delimiter,
        '## まだコード', indent + '    ' + delimiter, '## 深すぎる閉じの後',
        indent + '   ' + delimiter, '## 次',
      ].join('\n');
      assert.deepEqual(parseSections(text).map(s => s.title), ['次'], prefix + delimiter);
    }
  }
});

test('通常フェンスは4空白やリスト記号付きの行で閉じず、情報文字列のバッククォートも従来通り判定する', () => {
  const text = [
    '   ```js', '    ```', '## 偽', '- ```', '## 偽', '   ```',
    '## 次', '```a`b', '## 通常', '1. ```a`b', '## リスト',
  ].join('\n');
  assert.deepEqual(parseSections(text).map(s => s.title), ['次', '通常', 'リスト']);
});

test('番号付きリストの開始行から本文と同じ字下げの閉じ行までをコードとして記録する', async () => {
  const { scanMarkdown } = await import('./rules-index.mjs');
  const { headings, code } = scanMarkdown('3. ```bash\n# コメント\n   ```\n\n### 次');
  assert.deepEqual([...code], [0, 1, 2]);
  assert.deepEqual(headings.map(h => [h.title, h.line]), [['次', 5]]);
});
