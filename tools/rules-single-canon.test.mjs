import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { check } from './grobo-exec-gate.mjs';
import { guard } from './hooks/rule-write-guard.mjs';
import { applyCanon, archiveSources, NOTICE, MEMORY_NOTICE, ARCHIVE, isFeedback } from './lib/rules-canon.mjs';
import { sweepCases, resetTime } from './lib/case-limit-resume.mjs';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'canon-0346-'));
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

test('grobo denies non-launch/readback and shell injection, permits single launch/readback', () => {
  const home = temp();
  for (const command of ['Get-ChildItem C:\\', 'cat secrets', 'echo claude -p x', 'Get-Content REPORT.md;cat secrets', 'cat REPORT.md secrets', 'cat fakeREPORT.md', 'cat REPORT.md | cat', 'claude -p $(whoami)', 'claude -p `whoami`', 'cat "REPORT.md', 'Get-Content REPORT.md\nwhoami']) assert.equal(check(command, { home }).allowed, false, command);
  for (const command of ['claude -p "do the task"', 'Get-Content REPORT.md', 'cat C:\\reports\\progress.md', 'Get-Content -LiteralPath "C:\\my reports\\DONE.txt"']) assert.equal(check(command, { home }).allowed, true, command);
});
test('urgent grant: 59 minutes allows, 61 minutes and future deny', () => {
  const home = temp(), now = Date.now();
  for (const [minutes, allowed] of [[59, true], [61, false], [-1, false]]) {
    write(path.join(home, '.claude/grobo-direct/urgent.json'), JSON.stringify({ approvedBy:'kim', kimQuote:'急ぎ', source:'test approval', requestId:'test', from:new Date(now-minutes*60000).toISOString(), to:new Date(now-minutes*60000+3600000).toISOString() }));
    assert.equal(check('Get-ChildItem C:\\', { home, now, requestId:'test' }).allowed, allowed);
  }
});
test('rule guard blocks normative instructions and feedback; allows factual project notes and rejects caller bypass flags', () => {
  const home = temp(), event = (file_path, content) => ({ tool_name: 'Write', tool_input: { file_path, content } });
  assert.equal(guard(event(path.join(home, '.claude/CLAUDE.md'), '必ず確認すること'), {}, home).block, true);
  const file = path.join(home, '.claude/projects/p/memory/a.md');
  assert.equal(guard(event(file, '---\ntype: feedback\n---\n前回の指摘'), {}, home).block, true);
  assert.equal(guard(event(file, '---\ntype: project\n---\n会議は12月3日に開催された。'), {}, home).block, false);
  assert.equal(guard(event(file, '必ず確認すること'), { ORGIAST_CANON_SYNC: '1' }, home).block, true);
  assert.equal(guard({ tool_name: 'MultiEdit', tool_input: { file_path: 'AGENTS.md', edits: [{ new_string: '禁止' }] } }, {}, home).block, true);
});
test('real PreToolUse stdin denies with exit 2 and permits factual note with exit 0', () => {
  const home = temp(), file = path.join(home, '.claude/projects/p/memory/a.md');
  for (const [content, code] of [['必ず確認すること', 2], ['---\ntype: project\n---\n会議は終了した。', 0]]) {
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'hooks/rule-write-guard.mjs')], { input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file, content } }), encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, ORGIAST_CANON_SYNC: '' } });
    assert.equal(r.status, code, r.stderr); if (code) assert.match(r.stdout, /permissionDecision.*deny/);
  }
});
test('canon gates all writes on committed archive and master; dry-run has no backups', () => {
  const home = temp(), repo = temp(), file = path.join(home, '.claude/CLAUDE.md'); write(file, 'original');
  const deny = applyCanon({ home, repo, pc: '008', apply: true, read: () => { throw new Error('missing'); } });
  assert.equal(deny.exitCode, 2); assert.equal(fs.readFileSync(file, 'utf8'), 'original');
  const read = (_repo, rel) => rel === 'RULES-MASTER.md' ? '# RULES-MASTER' : 'original';
  assert.equal(applyCanon({ home, repo, pc: '008', read }).ok, true);
  assert.equal(fs.existsSync(path.join(home, '.claude/archive')), false);
  assert.equal(applyCanon({ home, repo, pc: '008', read, apply: true }).ok, true);
  assert.match(fs.readFileSync(file, 'utf8'), /RULES-MASTER/);
  assert.equal(fs.readFileSync(path.join(home, '.claude/archive/rules-sources-20261203/CLAUDE.md.bak'), 'utf8'), 'original');
  assert.equal(applyCanon({ home, repo, pc: '008', read, apply: true }).changed.length, 0);
});
test('archives redact before writing and feedback without canonical entry is preserved', () => {
  const home = temp(), repo = temp(), f = path.join(home, '.claude/projects/p/memory/a.md');
  write(path.join(home, '.claude/CLAUDE.md'), 'original'); write(f, '---\ntype: feedback\n---\n必ず調べる\npassword=private');
  const result = archiveSources({ home, repo, pc: '008' }); assert.equal(result.files, 2);
  assert.ok(!fs.readFileSync(path.join(repo, ARCHIVE, '008/projects/p/memory/a.md'), 'utf8').includes('private'));
  const read = (_r, rel) => rel === 'RULES-MASTER.md' ? '# RULES-MASTER' : fs.readFileSync(path.join(repo, rel), 'utf8');
  const applied = applyCanon({ home, repo, pc: '008', read, apply: true });
  assert.equal(applied.partial, true);
  assert.equal(applied.preservedFeedback.length, 1);
  assert.match(fs.readFileSync(f, 'utf8'), /type: feedback/);
});
test('nested and quoted feedback metadata is archived and migrated only with its canonical source', () => {
  const home = temp(), repo = temp(), f = path.join(home, '.claude/projects/p/memory/a.md');
  const content = '---\nname: test\nmetadata:\n  type: "feedback"\n---\n確認の教訓';
  assert.equal(isFeedback(content), true);
  assert.equal(isFeedback('---\ntype: project\n---\nexample:\n type: feedback'), false);
  write(path.join(home, '.claude/CLAUDE.md'), 'original'); write(f, content);
  assert.equal(archiveSources({ home, repo, pc: '008' }).files, 2);
  assert.equal(guard({ tool_name: 'Write', tool_input: { file_path: f, content } }, {}, home).block, true);
  const rel = `${ARCHIVE}/008/projects/p/memory/a.md`;
  const read = (_r, name) => name === 'RULES-MASTER.md' ? `# Canon\n出典: ${rel}\n確認の教訓` : fs.readFileSync(path.join(repo, name), 'utf8');
  const applied = applyCanon({ home, repo, pc: '008', read, apply: true });
  assert.equal(applied.partial, false);
  assert.equal(fs.readFileSync(f, 'utf8').trim(), MEMORY_NOTICE);
  assert.equal(fs.readFileSync(path.join(home, '.claude/archive/rules-sources-20261203/projects/p/memory/a.md.bak'), 'utf8'), content);
});
function makeCase(home, age, now) {
  const dir = path.join(home, 'gb-reports/case');
  write(path.join(dir, 'run-cc.ps1'), 'Write-Output dummy');
  write(path.join(dir, 'STATUS-LAUNCH.txt'), 'PID=99999999');
  write(path.join(dir, 'EXIT.txt'), '429 usage_limit_reached');
  write(path.join(dir, 'claude.log'), `rate_limit resetAt: ${new Date(now-age+3600000).toISOString()}`);
  fs.utimesSync(path.join(dir, 'EXIT.txt'), new Date(now - age), new Date(now - age));
  return dir;
}
test('limit case launches a real harmless child, no duplicate and six-hour handoff is created', async () => {
  const home = temp(), now = Date.now(), dir = makeCase(home, 7 * 3600000, now);
  const marker = path.join(dir, 'dummy-started.txt');
  const launch = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', 'require("node:fs").writeFileSync(process.argv[1], "echo dummy launched")', marker], { windowsHide: true });
    child.once('error', reject); child.once('exit', code => code === 0 ? resolve({ pid: child.pid }) : reject(new Error('dummy failed')));
  });
  const rows = await sweepCases({ home, now, dryRun: false, launch, isAlive: () => false, processes: [] });
  assert.equal(rows[0].action, 'resumed'); assert.equal(fs.readFileSync(marker, 'utf8'), 'echo dummy launched');
  assert.equal(fs.readdirSync(path.join(home, '.claude/fuwa-handoff')).length, 1);
  const twice = await sweepCases({ home, now, dryRun: false, launch: () => { throw new Error('duplicate'); }, isAlive: () => false, processes: [] });
  assert.equal(twice[0].action, 'already-launched');
});
test('live PID, future reset and DONE are never restarted', async () => {
  const home = temp(), now = Date.now(), dir = makeCase(home, 7 * 3600000, now);
  assert.equal((await sweepCases({ home, now, isAlive: () => true, processes: [] }))[0].action, 'running-skip');
  write(path.join(dir, 'claude.log'), `rate_limit resetAt: ${new Date(now + 3600000).toISOString()}`);
  assert.equal((await sweepCases({ home, now, isAlive: () => false, processes: [] }))[0].action, 'waiting');
  write(path.join(dir, 'progress.md'), 'DONE'); assert.equal((await sweepCases({ home, now, processes: [] })).length, 0);
});
test('reset parser uses explicit timezone and never guesses unknown reset', () => {
  const at = Date.parse('2026-12-02T17:30:00Z');
  assert.equal(resetTime('resets 3am (Asia/Tokyo)', at), Date.parse('2026-12-02T18:00:00Z'));
  assert.equal(resetTime('429', at), null);
});


test('real git origin/main gate and SessionStart context use only committed canonical text', () => {
  const home = temp(), repo = temp();
  const git = args => { const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  git(['init']); git(['config', 'user.email', 'fixture@example.invalid']); git(['config', 'user.name', 'Fixture']);
  write(path.join(repo, 'RULES-MASTER.md'), '# RULES-MASTER\ncommitted canonical text\n');
  write(path.join(home, '.claude/CLAUDE.md'), 'original');
  git(['add', '.']); git(['commit', '-m', 'master only']); git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  assert.equal(applyCanon({ home, repo, pc: '008', apply: true }).exitCode, 2);
  write(path.join(repo, ARCHIVE, '008/CLAUDE.md'), 'original');
  git(['add', '.']); git(['commit', '-m', 'archive']); git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  write(path.join(repo, 'RULES-MASTER.md'), 'uncommitted draft');
  const context = spawnSync(process.execPath, [path.join(import.meta.dirname, 'hooks/rules-master-context.mjs')], { encoding: 'utf8', env: { ...process.env, ORGIAST_REPO: repo } });
  assert.equal(context.status, 0, context.stderr);
  const additional = JSON.parse(context.stdout).hookSpecificOutput.additionalContext;
  assert.match(additional, /committed canonical text/); assert.ok(!additional.includes('uncommitted draft'));
  assert.equal(applyCanon({ home, repo, pc: '008', apply: true }).ok, true);
});

test('unknown reset remains waiting while six-hour handoff is recorded', async () => {
 const home=temp(),now=Date.now(),dir=makeCase(home,7*3600000,now);
 write(path.join(dir,'claude.log'),'429');
 const result=await sweepCases({home,now,dryRun:false,isAlive:()=>false,processes:[],launch:()=>{throw new Error('unknown reset launched');}});
 assert.equal(result[0].action,'waiting');assert.equal(result[0].resetAt,null);
 assert.equal(fs.readdirSync(path.join(home,'.claude/fuwa-handoff')).length,1);
});
test('unsigned legacy urgency cannot authorize execution',()=>{
 const home=temp(),now=Date.now();write(path.join(home,'.claude/grobo-urgent.json'),JSON.stringify({reason:'急ぎ',grantedAt:new Date(now).toISOString()}));
 assert.equal(check('whoami',{home,now}).allowed,false);
});
