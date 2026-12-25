import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RULES_NOTICE, convergeRuleNotices, readRuleSource } from './rules-canon.mjs';
import { extractAbsoluteRules } from './onboarding-sync.mjs';
import { gatherItems } from './grobo-direct-exec-audit.mjs';
import { summarize } from './lib/grobo-direct-exec-core.mjs';
import { body, config, preflight } from './desk-stall-relay.mjs';
import { loadRoutes } from './lib/human-ask.mjs';
import { judge as claims } from './unverified-claim-check.mjs';
import { judge as delegation } from './delegation-prompt-check.mjs';

function temporaryHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fuwa-first-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

test('正本の復元時にGB-230と直接作業ルールにだけ追記する', () => {
  for (const text of [readRuleSource('rules/grobo-direct-work.md'),
    extractAbsoluteRules(readRuleSource('ONBOARDING.md')), readRuleSource('rules/absolute-rules.md')]) {
    assert.match(text, /読み取りだけでも違反/);
    assert.match(text, /プログラム→ふわ（Meta Muse）→各PCのClaude Code/);
    assert.match(text, /専用ボット「AI連絡（Claude Code）」/);
    assert.match(text, /承認ボタン/);
  }
  assert.doesNotMatch(readRuleSource('docs/mission.md'), /ふわ優先・GB-230追記/);
});

test('新規・旧案内・管理ブロックの配布は一度だけ。固有の指示は保持', t => {
  const home = temporaryHome(t);
  const file = name => path.join(home, name);
  fs.mkdirSync(file('.claude'));
  fs.writeFileSync(file('AGENTS.md'), RULES_NOTICE.replaceAll('\n','\r\n'));
  fs.writeFileSync(file('.claude/CLAUDE.md'), '個別の指示\n<!-- BEGIN: オージャスト共通ルール (onboarding-sync: RULES-MASTER) -->\n' + RULES_NOTICE + '<!-- END: オージャスト共通ルール -->\n');
  convergeRuleNotices({home, preview:true});
  assert.ok(!fs.existsSync(file('.codex/AGENTS.md')));
  assert.equal(fs.readFileSync(file('AGENTS.md'),'utf8'), RULES_NOTICE.replaceAll('\n','\r\n'));
  convergeRuleNotices({home});
  const result = convergeRuleNotices({home});
  assert.deepEqual(result.changed, []);
  assert.deepEqual(result.pending, []);
  for (const name of ['AGENTS.md','.claude/CLAUDE.md','.codex/AGENTS.md']) {
    const text = fs.readFileSync(file(name),'utf8');
    assert.equal(text.split('ふわ＝Meta Muse').length, 2);
    assert.equal(text.split('<!-- BEGIN: ふわ優先・GB-230追記 -->').length, 2);
    assert.match(text, /claude-code-recover\.mjs/);
    assert.ok(text.split('\n').length <= 15 && Buffer.byteLength(text) < 4096);
  }
  assert.match(fs.readFileSync(file('.claude/CLAUDE.md'),'utf8'), /^個別の指示/);
});

test('旧絶対ルールのGB-230本文を維持し、管理範囲の内側に追記する', t => {
  const home = temporaryHome(t);
  const file = path.join(home, 'AGENTS.md');
  const prefix = '<!-- BEGIN: 絶対ルール (自動同期・編集しても上書きされる) -->\nGB-230 本文\n';
  const suffix = '<!-- END: 絶対ルール -->\n個別の指示\n';
  fs.writeFileSync(file, prefix + suffix);
  convergeRuleNotices({home, only:['AGENTS.md']});
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.startsWith(prefix) && text.endsWith(suffix));
  assert.match(text, /AI連絡（Claude Code）/);
});

const command = 'node tools/claude-code-recover.mjs';
for (const [allowed, commands] of [
  [true, [command, command+' --json', command+' --diagnose-only --stalled-minutes 15 --json', command+' --stalled-minutes=20']],
  [false, ['node tools/other.mjs --json', 'node other/claude-code-recover.mjs', ...[
    ' --allow-reboot', ' --json --allow-reboot', ' --stalled-minutes', ' --stalled-minutes NaN',
    ' --json;whoami', ' && whoami', ' |cat REPORT.md', ';claude -p x', '\nwhoami', ' > out', ' $(whoami)',
  ].map(suffix => command + suffix)]],
]) test('監査の実経路で復旧コマンドを' + (allowed ? '許可' : '違反として集計'), t => {
  const tempDir = temporaryHome(t);
  const eventsJson = path.join(tempDir, 'events.json');
  const sinceIso = '2026-12-23T00:00:00Z';
  fs.writeFileSync(eventsJson, JSON.stringify(commands.map((cmd, i) => ({
    scriptBlockId: String(i), timeCreated: sinceIso, messageNumber: 1, messageTotal: 1,
    text: ['# Grok Bot', '$__cursorTimingStart = 0', '$__cursorCommand = {', cmd, '}', '$__cursorBrokenQuote = 0'].join('\r\n'),
  }))));
  const items = gatherItems({eventsJson, tempDir, pc:'008', sinceIso, untilIso:'2026-12-24T00:00:00Z'});
  assert.equal(items.length, commands.length);
  assert.equal(summarize(items).violations, allowed ? 0 : commands.length);
});

for (const reasons of [['ログイン切れ'], ['応答なし'], ['ログイン切れ','応答なし']]) {
  test('復旧依頼の順序・根拠・委任・AI宛て送信前検査 ' + reasons.join('＋'), async t => {
    const home = temporaryHome(t);
    const text = body(reasons.map((reason,i) => ({pc:i?'008':'000', reason, sinceMinutes:15})));
    assert.match(text, /① 専用ボット.*1回.*\nnode tools\/claude-code-recover\.mjs --json\s+② .*needs-login.*承認ボタン.*入力欄.*何も押さず.*金さんへ.*\s+③ .*最終手段.*グロボの判断で再起動しない/);
    assert.doesNotMatch(text, /--allow-reboot|claude -p/);
    assert.equal(claims(text).verdict, 'pass');
    assert.equal(delegation(text).verdict, 'pass');
    const warnings = [];
    const result = await preflight({home, text, chatID:config.relayChat, draftId:'recovery',
      routesConfig:loadRoutes(), signal:new AbortController().signal}, async()=>({ok:true, findings:[]}), {
      warn:s=>warnings.push(s), platform:'win32', execFile:()=>assert.fail(), calendarEvents:()=>assert.fail(),
      followupRows:async()=>[], collectFleet:()=>{}, fetchHistory:async(_,target)=>({target,messages:[]}),
    });
    assert.equal(result,null);
    assert.ok(warnings.some(s=>s.includes('AI宛て')));
  });
}

test('実行前の関門は復旧プログラム1本と許した引数だけを通す', async () => {
  const gate = await import('./grobo-exec-gate.mjs');
  const pass = [
    ['node', 'tools/claude-code-recover.mjs'],
    ['node', 'tools/claude-code-recover.mjs', '--json'],
    ['node.exe', 'tools\\claude-code-recover.mjs', '--json', '--diagnose-only'],
    ['node', 'tools/claude-code-recover.mjs', '--json', '--stalled-minutes', '20'],
    ['node', 'tools/claude-code-recover.mjs', '--stalled-minutes=20'],
  ];
  const stop = [
    ['node', 'tools/claude-code-recover.mjs', '--allow-reboot'],
    ['node', 'tools/claude-code-recover.mjs', '--json', '--allow-reboot'],
    ['node', 'tools/claude-code-recover.mjs', '--stalled-minutes', 'x'],
    ['node', 'tools/claude-code-recover.mjs', '--json', 'extra.mjs'],
    ['node', 'tools/other.mjs', '--json'],
    ['node', '../tools/claude-code-recover.mjs'],
    ['node', '-e', 'process.exit(0)'],
    ['powershell', 'tools/claude-code-recover.mjs'],
  ];
  for (const argv of pass) {
    assert.equal(gate.allowedDelegation(argv), true, argv.join(' '));
    assert.equal(gate.execDecision({ argv }).allow, true, argv.join(' '));
    assert.equal(gate.allowedCommand(argv.join(' ')), true, argv.join(' '));
  }
  for (const argv of stop) {
    assert.equal(gate.allowedDelegation(argv), false, argv.join(' '));
    assert.equal(gate.execDecision({ argv }).allow, false, argv.join(' '));
    assert.equal(gate.allowedCommand(argv.join(' ')), false, argv.join(' '));
  }
  // コマンドの連結は今までどおり通さない
  assert.equal(gate.allowedCommand('node tools/claude-code-recover.mjs --json; whoami'), false);
  assert.equal(gate.allowedCommand('node tools/claude-code-recover.mjs --json | cat'), false);
  // 今までの道（claude -p と報告の読み取り）は変えない
  assert.equal(gate.allowedDelegation(['claude', '-p', 'x']), true);
  assert.equal(gate.allowedDelegation(['read-report', 'REPORT.md']), true);
  assert.equal(gate.allowedDelegation(['cmd', '/c', 'dir']), false);
});
