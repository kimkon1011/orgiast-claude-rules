import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { convergeRuleNotices, sha256 } from './rules-canon.mjs';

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

  assert.throws(() => convergeRuleNotices({ home, repo, preview: false }), /SKILL\.md body would shrink/);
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
