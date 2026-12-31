import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { convergeRuleNotices, repoRoot, RULES_NOTICE } from './rules-canon.mjs';
import { deploySkills } from './onboarding-sync.mjs';
import { renderTemplate } from './render-claude-template.mjs';

const read = file => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const source = file => read(path.join(repoRoot, file));
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-names-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const home = path.join(dir, 'home'), repo = path.join(dir, 'repo');
  fs.mkdirSync(path.join(repo, 'config'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'RULES-MASTER.md'), '# RULES-MASTER');
  fs.writeFileSync(path.join(repo, 'config/rules-source-map.json'), '{"sources":[]}');
  return { home, repo };
}

test('呼び名5件の正式名・役割・別名と共通入口の表記が一致する', () => {
  const names = JSON.parse(source('config/ai-names.json'));
  assert.deepEqual(Object.keys(names), ['ふわ', 'グロボ', 'AI連絡', 'ドット', '窓口']);
  for (const entry of Object.values(names)) {
    for (const key of ['name', 'role']) assert.ok(typeof entry[key] === 'string' && entry[key].trim());
    assert.ok(Array.isArray(entry.aliases) && entry.aliases.every(a => typeof a === 'string' && a.trim()));
  }
  assert.deepEqual(names.ふわ.aliases, ['muse', 'Muse', 'ミューズ']);
  const line = RULES_NOTICE.slice(RULES_NOTICE.indexOf('呼び名：')).trim();
  assert.match(line, /ふわ＝Meta Muse/);
  for (const file of ['CLAUDE.md.template', 'AGENTS.md.template', 'GEMINI.md.template', 'tools/claude-md-followup.md'])
    assert.equal(source(file), renderTemplate());
  for (const file of ['portable-knowhow/hot.md', 'portable-knowhow/README.md']) assert.ok(source(file).includes(line));
});

test('新規・旧案内の同期は同じ2行になり、独自追記を上書きしない', t => {
  const opts = fixture(t);
  const claude = path.join(opts.home, '.claude/CLAUDE.md');
  convergeRuleNotices(opts);
  assert.match(read(claude), /ふわ＝Meta Muse/);
  const old = renderTemplate().split(' 呼び名：')[0].replaceAll('\n', '\r\n') + '\r\n';
  fs.writeFileSync(claude, old);
  const custom = path.join(opts.home, 'AGENTS.md');
  fs.writeFileSync(custom, old + '独自追記');
  assert.deepEqual(convergeRuleNotices(opts).changed, ['.claude/CLAUDE.md']);
  for (const file of [claude, path.join(opts.home, '.codex/AGENTS.md'), path.join(opts.home, '.gemini/GEMINI.md')])
    assert.equal(read(file), renderTemplate());
  assert.equal(read(custom), old.replaceAll('\r\n', '\n') + '独自追記');
  assert.deepEqual(convergeRuleNotices(opts).changed, []);
});

test('全AIルールの起動語と配布手順はスキル同期後も残る', t => {
  const opts = fixture(t);
  const file = 'skills/global-rule-rollout/SKILL.md';
  fs.mkdirSync(path.dirname(path.join(opts.repo, file)), { recursive: true });
  fs.copyFileSync(path.join(repoRoot, file), path.join(opts.repo, file));
  deploySkills(opts.repo, opts.home, { quiet: true });
  convergeRuleNotices(opts);
  const skill = read(path.join(opts.home, '.claude', file));
  const description = skill.match(/^---\nname: global-rule-rollout\ndescription: (.+)\n---/)[1];
  for (const word of ['全AIルール', '全AIに適用', '全AI共通']) assert.ok(description.includes(word));
  assert.match(skill, /全AIの定義/);
  assert.match(skill, /作戦ボード「決まり」/);
});
