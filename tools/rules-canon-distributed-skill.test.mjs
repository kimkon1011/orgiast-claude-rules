import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { noticeFor } from './rules-canon.mjs';
import { convergeRuleNotices, missingParagraphs, readRuleSource, sha256, stripBoardNotes } from './rules-canon.mjs';

function setup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-canon-dist-'));
  const home = path.join(tmp, 'home');
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(path.join(home, '.claude', 'skills', 'foo'), { recursive: true });
  fs.mkdirSync(path.join(home, '.claude', 'skills', 'bar'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'skills', 'foo'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'skills', 'bar'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'config'), { recursive: true });
  return { tmp, home, repo };
}

const skillBody = 'このスキルは案件再開を行います。\nSTATEとLOGを先に読みます。\n';
const skillFrontmatter = '---\nname: foo\n---\n\n';
const skillContent = skillFrontmatter + skillBody;

test('a: distributed skill identical to repo copy is skipped and goes to distributed', (t) => {
  const { tmp, home, repo } = setup();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const localSkill = path.join(home, '.claude', 'skills', 'foo', 'SKILL.md');
  const repoSkill = path.join(repo, 'skills', 'foo', 'SKILL.md');
  fs.writeFileSync(localSkill, skillContent, 'utf8');
  fs.writeFileSync(repoSkill, skillContent, 'utf8');

  const master = path.join(repo, 'RULES-MASTER.md');
  fs.writeFileSync(master, `${skillFrontmatter.trim()}\n\n${skillBody}\n`, 'utf8');

  const h = sha256(Buffer.from(skillContent, 'utf8'));
  const map = {
    version: 1,
    sources: [
      { origin: 'dummy', relative: 'dummy.md', sha256: h, blocks: [] },
    ],
  };
  fs.writeFileSync(path.join(repo, 'config', 'rules-source-map.json'), JSON.stringify(map), 'utf8');

  const result = convergeRuleNotices({ home, repo, preview: false });

  assert.equal(fs.readFileSync(localSkill, 'utf8'), skillContent);
  const normalizedDistributed = result.distributed.map(p => p.replaceAll('\\', '/'));
  const normalizedChanged = result.changed.map(p => p.replaceAll('\\', '/'));
  assert.ok(normalizedDistributed.includes('.claude/skills/foo/SKILL.md'));
  assert.ok(!normalizedChanged.includes('.claude/skills/foo/SKILL.md'));
});

test('b: non-repo (or different) skill still triggers shrink guard', (t) => {
  const { tmp, home, repo } = setup();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const localSkill = path.join(home, '.claude', 'skills', 'bar', 'SKILL.md');
  const longBody = 'A'.repeat(500);
  const content = `---\nname: bar\n---\n\n${longBody}`;
  fs.writeFileSync(localSkill, content, 'utf8');

  const repoSkill = path.join(repo, 'skills', 'bar', 'SKILL.md');
  fs.writeFileSync(repoSkill, 'different content', 'utf8');

  const master = path.join(repo, 'RULES-MASTER.md');
  fs.writeFileSync(master, `---\nname: bar\n---\n\n${longBody}\n`, 'utf8');

  const h = sha256(Buffer.from(content, 'utf8'));
  const map = {
    version: 1,
    sources: [
      { origin: 'dummy', relative: 'dummy.md', sha256: h, blocks: [] },
    ],
  };
  fs.writeFileSync(path.join(repo, 'config', 'rules-source-map.json'), JSON.stringify(map), 'utf8');

  const result = convergeRuleNotices({ home, repo, preview: false });
  assert.deepEqual(result.kept, [path.relative(home, localSkill)]);
  assert.equal(fs.readFileSync(localSkill, 'utf8'), content);
});

test('covered long skill is kept without archives and the next entry is replaced', (t) => {
  const { tmp, home, repo } = setup();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const skill = '.claude/skills/foo/SKILL.md';
  const entry = 'AGENTS.md';
  const original = Buffer.from(skillFrontmatter + skillBody.repeat(30));
  const other = 'Original entry';
  const hash = sha256(original);
  fs.writeFileSync(path.join(home, skill), original);
  fs.writeFileSync(path.join(home, entry), other);
  fs.writeFileSync(path.join(repo, 'RULES-MASTER.md'), original + '\n\n' + other);
  fs.writeFileSync(path.join(repo, 'config/rules-source-map.json'), JSON.stringify({
    sources: [{ sha256: hash }, { sha256: sha256(other) }],
  }));

  for (const changed of [[entry], []]) {
    const result = convergeRuleNotices({ home, repo, only: [skill, entry], pc: '000' });
    assert.deepEqual(result.kept, [skill]);
    assert.deepEqual(result.pending, []);
    assert.deepEqual(result.changed, changed);
    assert.deepEqual(fs.readFileSync(path.join(home, skill)), original);
    assert.notEqual(fs.readFileSync(path.join(home, entry), 'utf8'), other);
    assert.ok(!fs.existsSync(path.join(home, '.claude/rules-source-archive', hash)));
    assert.ok(!fs.existsSync(path.join(home, '.claude/backups/rules-canon', hash)));
    assert.ok(!fs.existsSync(path.join(repo, 'archive/rules-sources-20261203/000', skill)));
  }
});

test('c: CRLF vs LF difference is normalized, skipped as distributed', (t) => {
  const { tmp, home, repo } = setup();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const localSkill = path.join(home, '.claude', 'skills', 'foo', 'SKILL.md');
  const repoSkill = path.join(repo, 'skills', 'foo', 'SKILL.md');
  fs.writeFileSync(localSkill, skillContent.replace(/\n/g, '\r\n'), 'utf8');
  fs.writeFileSync(repoSkill, skillContent, 'utf8');

  const master = path.join(repo, 'RULES-MASTER.md');
  fs.writeFileSync(master, `${skillFrontmatter.trim()}\n\n${skillBody}\n`, 'utf8');

  const h = sha256(Buffer.from(skillContent, 'utf8'));
  const map = {
    version: 1,
    sources: [
      { origin: 'dummy', relative: 'dummy.md', sha256: h, blocks: [] },
    ],
  };
  fs.writeFileSync(path.join(repo, 'config', 'rules-source-map.json'), JSON.stringify(map), 'utf8');

  const result = convergeRuleNotices({ home, repo, preview: false });

  assert.equal(fs.readFileSync(localSkill, 'utf8'), skillContent.replace(/\n/g, '\r\n'));
  const normalizedDistributed = result.distributed.map(p => p.replaceAll('\\', '/'));
  const normalizedChanged = result.changed.map(p => p.replaceAll('\\', '/'));
  assert.ok(normalizedDistributed.includes('.claude/skills/foo/SKILL.md'));
  assert.ok(!normalizedChanged.includes('.claude/skills/foo/SKILL.md'));
});

const moved = '> 【作戦ボードへ移行済み（2026-12-22）】移行先';
const sorted = '> 【作戦ボード振り分け（2026-12-22）】担当';

test('stripBoardNotes は2種類の注記だけを除き、引用・本文・改行を保つ', () => {
  const input = `## 節\r\n${moved}\r\n${sorted}\n> 普通の引用\n本文の作戦ボード\r\n  ${moved}\n${sorted}`;
  assert.equal(stripBoardNotes(input), `## 節\r\n> 普通の引用\n本文の作戦ボード\r\n  ${moved}`);
});

test('stripBoardNotes は末尾改行のない注記の直前の改行だけを除く', () => {
  for (const eol of ['\n', '\r\n']) {
    assert.equal(stripBoardNotes(`### 見出し${eol}${moved}`), '### 見出し');
    assert.equal(stripBoardNotes(`本文${eol}${eol}${moved}${eol}${sorted}`), `本文${eol}`);
  }
  assert.equal(stripBoardNotes(moved), '');
  assert.equal(stripBoardNotes(`${moved}\r\n${sorted}`), '');
});

test('stripBoardNotes は途中の注記と末尾改行のある注記の直前の改行を保つ', () => {
  assert.equal(stripBoardNotes(`前\r\n${moved}\n後`), '前\r\n後');
  assert.equal(stripBoardNotes(`本文\n${sorted}\n`), '本文\n');
  assert.equal(stripBoardNotes(`本文\r\n${moved}\r\n`), '本文\r\n');
});

test('readRuleSource は各ブロックの作戦ボード注記を除いて復元する', (t) => {
  const { tmp, repo } = setup();
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const relative = 'docs/mission.md';
  const sources = [{ origin: 'repo', relative, blocks: ['ab', 'cd'] }];
  fs.writeFileSync(path.join(repo, 'config/rules-source-map.json'), JSON.stringify({ sources }));
  fs.writeFileSync(path.join(repo, 'RULES-MASTER.md'), [
    '<!-- rule-block:ab -->', '## 節', moved, '本文', '<!-- end-rule-block -->',
    '<!-- rule-block:cd -->', '## 次節', sorted, '<!-- end-rule-block -->',
  ].join('\r\n'));
  assert.equal(readRuleSource(relative, repo), '## 節\n本文\n\n## 次節\n');
});

test('missingParagraphs は見出し直後の注記を除いた配布文を欠落扱いしない', () => {
  const master = `## 節\n${moved}\n\n本文\n`;
  assert.deepEqual(missingParagraphs('## 節\n\n本文\n', master), []);
});

const coveredSkill = '.claude/skills/foo/SKILL.md';
const noticeLength = noticeFor('', coveredSkill).length;
for (const body of ['A'.repeat(Math.floor(noticeLength * 1.5)), '手順'.repeat(10), '', ' \t\n']) {
  test(`covered skill with ${body.length} body characters is ${body.trim() ? 'kept' : 'replaced'}`, (t) => {
    const { tmp, home, repo } = setup();
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const file = path.join(home, coveredSkill);
    const original = Buffer.from('---\nname: foo\n---\n' + body);
    fs.writeFileSync(file, original);
    fs.writeFileSync(path.join(repo, 'RULES-MASTER.md'), original);
    fs.writeFileSync(path.join(repo, 'config/rules-source-map.json'), JSON.stringify({
      sources: [{ sha256: sha256(original) }],
    }));

    const result = convergeRuleNotices({ home, repo, only: [coveredSkill] });
    assert.deepEqual(result.pending, []);
    if (body.trim()) {
      assert.deepEqual(result.kept, [coveredSkill]);
      assert.deepEqual(result.changed, []);
      assert.deepEqual(fs.readFileSync(file), original);
      assert.ok(!fs.existsSync(path.join(home, '.claude/rules-source-archive')));
      assert.ok(!fs.existsSync(path.join(home, '.claude/backups/rules-canon')));
    } else {
      assert.deepEqual(result.changed, [coveredSkill]);
      assert.equal(fs.readFileSync(file, 'utf8'), noticeFor(original.toString(), file));
    }
  });
}
