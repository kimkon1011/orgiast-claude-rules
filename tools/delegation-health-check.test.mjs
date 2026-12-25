// 旧モデル名は過去の executor-usage.jsonl の照合・集計を回帰検証するため保持する。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseHandoff } from './auto-session.mjs';
import { applyAutoHeal, authRestoredAfter, collectFindings, dedupeLimitEvents, emptyOutputReason, FALLBACK_TIMEOUT_FLOOR_SECS, isActionableTimeoutAttempt, isCooldownSkippedRow, isDeferredSkippedRow, isEmptyDiffEscalationRow, isGeminiBillingProbeRow, isPendingRow, isQuotaLimitedRow, lowYieldBackends, metricFromLaterWindow, parseRateLimitsFromText, POLICY_STALL_SINCE, policyStallAttempts, quotaSweepPartialProgressRow, quotaSweepProgressRow, readCodexUsedPercent, timeoutWasteSummary, upsertFixTasks, windowResetsAfterLimit } from './delegation-health-check.mjs';
import { TIMEOUT_KILL_FIX_MERGED_AT } from './timeout-waste-judge.mjs';

const NOW = new Date('2026-09-09T12:00:00.000Z');
const homes = [];
function home() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delegation-health-')); homes.push(dir); fs.mkdirSync(path.join(dir, '.claude')); return dir; }
function write(dir, name, value) { fs.writeFileSync(path.join(dir, '.claude', name), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`); }
function row(value) { return `${JSON.stringify(value)}\n`; }
function handoff() { return '<!-- NEXT-SESSION v1 -->\n## 対象\nテスト\n## 残TODO\n\n1. 既存TODO\n\n## 完了条件\n完了\n'; }
test.after(() => homes.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

test('偽陽性を検出し cooldown を解除して残TODO先頭へ起票する', () => {
  const dir = home();
  write(dir, 'codex-limit-history.jsonl', row({ t: '2026-09-09T10:00:00Z', reason: 'usage_limit' }) + row({ t: '2026-09-09T11:00:00Z', reason: 'usage_limit' }));
  write(dir, 'provider-cooldown.json', { codex: { until: NOW.getTime() + 1000, reason: 'usage_limit' }, glm: { until: 1 } });
  write(dir, 'next-session.md', handoff());
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: { usedPercent: 1, windowMinutes: 300, resetsAt: 99 } });
  assert.equal(findings[0].id, 'codex_false_usage_limit');
  assert.match(findings[0].evidence.join(' '), /2件.*used_percent 1.*window 300.*resets_at 99/);
  applyAutoHeal({ home: dir, findings, now: NOW });
  assert.equal(readCooldown(dir).codex, undefined);
  upsertFixTasks({ home: dir, findings, now: NOW, todayStr: '2026-09-09' });
  const parsed = parseHandoff(fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'));
  assert.match(parsed.todos[0], /^\[delegation-health:codex_false_usage_limit\]/);
  assert.match(parsed.todos[1], /^既存TODO/);
});

function readCooldown(dir) { return JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'provider-cooldown.json'), 'utf8')); }

test('同じマーカーは3日未満なら二重起票せず、3日後は再起票する', () => {
  const dir = home(), finding = { id: 'codex_empty_output', severity: 'medium', title: 'zero', evidence: ['1件'], fixTask: '修正する' };
  write(dir, 'next-session.md', handoff().replace('1. 既存TODO', '1. [delegation-health:codex_empty_output] 古い — (起票 2026-09-08)\n2. 既存TODO'));
  assert.equal(upsertFixTasks({ home: dir, findings: [finding], now: NOW, todayStr: '2026-09-09' }), false);
  assert.equal((fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8').match(/\[delegation-health:codex_empty_output\]/g) || []).length, 1);
  assert.equal(upsertFixTasks({ home: dir, findings: [finding], now: NOW, todayStr: '2026-09-11' }), true);
  const md = fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8');
  assert.equal((md.match(/\[delegation-health:codex_empty_output\]/g) || []).length, 1);
  assert.match(parseHandoff(md).todos[0], /起票 2026-09-11/);
});

test('修理済み id の起票行は当日の findings に無ければ自動閉鎖する', () => {
  const dir = home();
  write(dir, 'next-session.md', handoff().replace('1. 既存TODO', '1. [delegation-health:lane_outage_unrepaired] codex が全滅 — 証拠: 4件 (起票 2026-09-08)\n2. 既存TODO'));
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', status: 'ok', out: 10 }));
  const findings = [{ id: 'provider_usage_limit', provider: 'kimi', severity: 'low', title: 'x', evidence: ['e'] }];
  assert.equal(upsertFixTasks({ home: dir, findings, now: NOW }), true);
  const parsed = parseHandoff(fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'));
  assert.match(parsed.todos[0], /^~~/);
  assert.match(parsed.todos[0], /→ ✅ 2026-09-09 完了（delegation-health 自動閉鎖/);
  assert.match(parsed.todos[0], /\[delegation-health:lane_outage_unrepaired\]/);
  assert.equal(parsed.todos[1], '既存TODO');
});

test('当日も検出されている id は自動閉鎖しない', () => {
  const dir = home(), md = handoff().replace('1. 既存TODO', '1. [delegation-health:codex_empty_output] 古い — (起票 2026-09-09)');
  write(dir, 'next-session.md', md);
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', status: 'ok', out: 10 }));
  const findings = [{ id: 'codex_empty_output', severity: 'medium', title: 'zero', evidence: ['1件'], fixTask: '修正する' }];
  assert.equal(upsertFixTasks({ home: dir, findings, now: NOW }), false);
  assert.equal(fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'), md);
});

test('自動閉鎖済みの id が再検出されたら新しい起票で復活させる', () => {
  const dir = home();
  write(dir, 'next-session.md', handoff().replace('1. 既存TODO', '1. ~~[delegation-health:codex_empty_output] 古い — (起票 2026-09-08)~~ → ✅ 2026-09-09 完了（delegation-health 自動閉鎖: 当日の findings に id なし）\n2. 既存TODO'));
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', status: 'ok', out: 10 }));
  const findings = [{ id: 'codex_empty_output', severity: 'medium', title: 'zero', evidence: ['1件'], fixTask: '修正する' }];
  assert.equal(upsertFixTasks({ home: dir, findings, now: NOW }), true);
  const md = fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'), parsed = parseHandoff(md);
  assert.equal((md.match(/\[delegation-health:codex_empty_output\]/g) || []).length, 1);
  assert.doesNotMatch(parsed.todos[0], /~~/);
  assert.match(parsed.todos[0], /起票 2026-09-09/);
  assert.equal(parsed.todos[1], '既存TODO');
});

test('台帳に直近24hの行が無い日は自動閉鎖しない', () => {
  const dir = home(), md = handoff().replace('1. 既存TODO', '1. [delegation-health:lane_outage_unrepaired] codex が全滅 — 証拠: 4件 (起票 2026-09-08)\n2. 既存TODO');
  write(dir, 'next-session.md', md);
  write(dir, 'executor-usage.jsonl', row({ t: '2020-01-01T00:00:00Z', provider: 'codex', status: 'ok', out: 10 }));
  const findings = [{ id: 'provider_usage_limit', provider: 'kimi', severity: 'low', title: 'x', evidence: ['e'] }];
  assert.equal(upsertFixTasks({ home: dir, findings, now: NOW }), false);
  assert.equal(fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'), md);
});

test('delegation-health マーカーを持たない行は閉じない', () => {
  const dir = home(), md = handoff();
  write(dir, 'next-session.md', md);
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', status: 'ok', out: 10 }));
  const findings = [{ id: 'provider_usage_limit', provider: 'kimi', severity: 'low', title: 'x', evidence: ['e'] }];
  assert.equal(upsertFixTasks({ home: dir, findings, now: NOW }), false);
  assert.equal(fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'), md);
});

test('140日先の cooldown を検出して削除する', () => {
  const dir = home(), until = NOW.getTime() + 140 * 86_400_000;
  write(dir, 'provider-cooldown.json', { glm: { until, reason: 'bad parse' } });
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(findings[0].id, 'cooldown_too_far');
  applyAutoHeal({ home: dir, findings, now: NOW });
  assert.equal(readCooldown(dir).glm, undefined);
});

test('claude-fallback の件数と reason 上位を evidence に含める', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'claude-fallback', reason: 'timeout' }) + row({ t: '2026-09-09T10:01:00Z', provider: 'claude-fallback', reason: 'timeout' }) + row({ t: '2026-09-09T10:02:00Z', provider: 'claude-fallback', reason: 'auth' }));
  const finding = collectFindings({ home: dir, now: NOW, codexUsedPercent: null })[0];
  assert.equal(finding.id, 'unattended_claude_fallback');
  assert.deepEqual(finding.evidence, ['3件', 'timeout(2件)', 'auth(1件)']);
});

test('timeout で打ち切られた出力ゼロは codex_empty_output に数えない', () => {
  const dir = home();
  for (const details of [{ secs: 404.8, timedOut: true }, { secs: 600 }]) {
    write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, ...details }));
    assert.equal(collectFindings({ home: dir, now: NOW, codexUsedPercent: null })[0].id, 'healthy');
  }
});

test('discord-autoreply の実測 Codex 成功行は usage がゼロでも空出力扱いしない', () => {
  const dir = home();
  const measured = {"t":"2026-12-16T06:22:35.669Z","category":"jp_reply_draft","categorySource":"flag","callerScript":"discord-autoreply","cwd":"C:\\WINDOWS\\system32","caller":"discord-autoreply","job":"bg:discord-autoreply","origin":"discord-autoreply","originSource":"caller","tool":"discord-autoreply","provider":"codex","model":"codex-cli/default","status":"ok","attempt":0,"failover":true,"ok":true,"secs":7.876,"in":0,"out":0};
  write(dir, 'executor-usage.jsonl', row(measured));
  const findings = collectFindings({ home: dir, now: new Date('2026-12-16T07:00:00Z') });
  assert.equal(emptyOutputReason(measured), 'ok');
  assert.equal(findings.some((finding) => finding.id === 'codex_empty_output'), false);
});

test('成功ゼロ usage の除外後も認証・上限・spawn 失敗は名前付き finding に残る', () => {
  const dir = home();
  const measured = {"t":"2026-12-16T06:22:35.669Z","provider":"codex","model":"codex-cli/default","status":"ok","ok":true,"secs":7.876,"in":0,"out":0};
  const auth = { t: '2026-12-16T06:23:00Z', provider: 'codex', status: 1, out: 0, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' };
  const limit = { t: '2026-12-16T06:24:00Z', provider: 'codex', status: 1, out: 0, stderrTail: "You've hit your usage limit" };
  const spawn = { t: '2026-12-16T06:25:00Z', provider: 'codex', status: 'error', exitCode: null, launched: true, out: 0, stderrTail: 'spawn ENOENT' };
  write(dir, 'executor-usage.jsonl', [measured, auth, limit, spawn].map(row).join(''));
  const ids = collectFindings({ home: dir, now: new Date('2026-12-16T07:00:00Z') }).map((finding) => finding.id);
  assert.ok(ids.includes('codex_auth_failed'), JSON.stringify(ids));
  assert.ok(ids.includes('codex_usage_limit'), JSON.stringify(ids));
  assert.ok(ids.includes('codex_spawn_failed'), JSON.stringify(ids));
  assert.equal(ids.includes('codex_empty_output'), false, JSON.stringify(ids));
});

test('打ち切りでない出力ゼロは原因付きで起票する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, secs: 5, timedOut: false, status: 1 }));
  const finding = collectFindings({ home: dir, now: NOW, codexUsedPercent: null })[0];
  assert.equal(finding.id, 'codex_empty_output');
  assert.deepEqual(finding.evidence, ['1件', 'exit_1(1件)']);
});

test('emptyOutputReason は timeout・終了コード・原因不明を分類する', () => {
  assert.equal(emptyOutputReason({ timedOut: true }), 'timeout');
  assert.equal(emptyOutputReason({ secs: 600 }), 'timeout');
  assert.equal(emptyOutputReason({ status: 1 }), 'exit_1');
  assert.equal(emptyOutputReason({ secs: 0 }), 'no_output');
  assert.equal(emptyOutputReason({ secs: 299 }), 'no_output');
  assert.equal(emptyOutputReason({ secs: 300 }), 'timeout');
  assert.equal(emptyOutputReason({ secs: 600, timedOut: false, status: 1 }), 'exit_1');
  assert.equal(emptyOutputReason({ status: 1, stderrTail: 'failed to lookup address information' }), 'infra_transient');
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 1, launched: true, stderrTail: 'ERROR codex_core::session: failed to record rollout items: thread 01a1aaf4-bef7-7242-9948-2769e20f460a not found tokens used 59,591' }), 'infra_transient');
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 1, launched: true, stderrTail: 'failed to record rollout items: thread abc-def not found' }), 'infra_transient');
  assert.equal(emptyOutputReason({ status: 1, stderrTail: 'Not inside a trusted directory and --skip-git-repo-check was not specified.' }), 'untrusted_cwd');
  assert.equal(emptyOutputReason({ status: 1 }), 'exit_1');
  // 起動失敗は「出力ゼロ」ではなく「そもそも走っていない」。exit_3 に埋もれさせない。
  assert.equal(emptyOutputReason({ launched: false, status: 3, secs: 0 }), 'launch_failed');
  assert.equal(emptyOutputReason({ launched: true, status: 3, secs: 0 }), 'exit_3');
  // ChatGPT 認証レーンの codex timeout で stderr が無い行は usage_limit として分類する
  // （2026-11-06 実測: chatgpt_auth_default の timeout／secs=84／stderrTail="" が usage_limit 5件と混ざり lane_outage_unrepaired を発生）。
  assert.equal(emptyOutputReason({ provider: 'codex', lane: 'chatgpt_auth_default:default_sol', timedOut: true, secs: 84, stderrTail: '' }), 'usage_limit');
  // codex 以外の provider は従来どおり timeout として分類
  assert.equal(emptyOutputReason({ provider: 'gemini', timedOut: true }), 'timeout');
  // chatgpt_auth 以外の lane は従来どおり timeout として分類
  assert.equal(emptyOutputReason({ provider: 'codex', lane: 'default_sol', timedOut: true, stderrTail: '' }), 'timeout');
  // stderrTail がある場合は従来どおり timeout として分類
  assert.equal(emptyOutputReason({ provider: 'codex', lane: 'chatgpt_auth_default:default_sol', timedOut: true, stderrTail: 'some error' }), 'timeout');
});

test('emptyOutputReason は spawn 自体の失敗を spawn_failed に分類する', () => {
  // 子プロセスの起動失敗は exitCode が null で残る(child.on('error') 経路)。実障害と混ぜない。
  assert.equal(emptyOutputReason({ launched: true, status: 'error', exitCode: null, secs: 0.15 }), 'spawn_failed');
  assert.equal(emptyOutputReason({ launched: true, status: null, secs: 0.15 }), 'spawn_failed');
  // 数値 exit の本物の失敗は従来どおり exit_N のまま。対照群を張らないと spawn_failed の張りすぎに気づけない。
  assert.equal(emptyOutputReason({ launched: true, status: 1, exitCode: 1, secs: 0.15 }), 'exit_1');
  // 実台帳は status が文字列 'error'・exitCode が数値なので、この形でも spawn_failed にしない。
  assert.notEqual(emptyOutputReason({ launched: true, status: 'error', exitCode: 1, secs: 0.15 }), 'spawn_failed');
  // launched / status を欠く旧行・部分行(undefined)は spawn_failed にしない。
  assert.equal(emptyOutputReason({ secs: 0 }), 'no_output');
});

test('emptyOutputReason は Codex の認証失敗と ChatGPT モデル認証不整合を分類する', () => {
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 38.4, stderrTail: 'ting... 2/5 ERROR: Reconnecting... 3/5 ERROR: Reconnecting... 4/5 ERROR: Reconnecting... 5/5 ERROR: workspace routing discovery unauthorized (401) ERROR: workspace routing discovery unauthorized (401)' }), 'auth_failed');
  assert.equal(emptyOutputReason({ status: 1, stderrTail: 'cted status 401 Unauthorized: Missing bearer or basic authentication in header, url: https://api.openai.com/v1/responses' }), 'auth_failed');
  assert.equal(emptyOutputReason({ status: 1, stderrTail: '..."message":"The \'gpt-5.6-sol\' model is not supported when using Codex with a ChatGPT account."}}' }), 'model_auth_mismatch');
  assert.equal(emptyOutputReason({ status: 1 }), 'exit_1');
});

test('emptyOutputReason は先頭が切れた認証失敗 stderrTail（401 も Missing b も欠落）を auth_failed に分類する', () => {
  // 実測 2026-10-29〜31: codex-do が stderrTail を末尾200字へ切り詰め、"arer or basic authentication" で始まる形になる。
  const truncated = 'arer or basic authentication in header, url: https://api.openai.com/v1/responses, cf-ray: a52b4a02b91c19e8-KIX, request id: req_c13287e0c5004bec97e2e26b1d8bef5b';
  assert.doesNotMatch(truncated, /401|Missing b/i);
  assert.equal(emptyOutputReason({ status: 1, exitCode: 1, launched: true, timedOut: false, secs: 3, stderrTail: truncated }), 'auth_failed');
});

test('emptyOutputReason は Failed to refresh token のトークン期限切れを auth_failed に分類する', () => {
  // 実測 2026-11-03: codex-do が stderrTail を末尾200字へ切り詰め、"ager: Failed to refresh token" で始まる。
  const truncated = 'ager: Failed to refresh token: Your access token could not be refreshed. Please log out and sign in again. ERROR: worksp';
  assert.doesNotMatch(truncated, /401|Missing b|or basic authentication/i);
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 27, stderrTail: truncated }), 'auth_failed');
});

test('emptyOutputReason は workspace routing discovery failed/timed out を infra_transient に分類する', () => {
  // 実測 2026-11-12: 16件が stderrTail "R: Reconnecting... workspace routing discovery failed" で
  // すべて no_output に落ち codex_empty_output を毎晩起票。infra_transient として分離する。
  assert.equal(emptyOutputReason({
    status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 33.8,
    stderrTail: 'R: Reconnecting... 3/5 ERROR: Reconnecting... 4/5 ERROR: Reconnecting... 5/5 ERROR: workspace routing discovery failed ERROR: workspace routing discovery failed',
  }), 'infra_transient');
  // timed out のバリアント（実測 2026-10-20: 5件）
  assert.equal(emptyOutputReason({
    status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 236,
    stderrTail: 'onnecting... 3/5 ERROR: Reconnecting... 4/5 ERROR: Reconnecting... 5/5 ERROR: workspace routing discovery timed out ERROR: workspace routing discovery timed out',
  }), 'infra_transient');
  // 対照群: infra_transient 以外の stderrTail は exit_1（exitCode=1）。
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 39, stderrTail: 't something else went wrong' }), 'exit_1');
});

test('Failed to refresh token の出力ゼロで codex_empty_output を出さない', () => {
  const dir = home();
  const truncated = 'ager: Failed to refresh token: Your access token could not be refreshed. Please log out and sign in again. ERROR: worksp';
  write(dir, 'executor-usage.jsonl', [0, 1].map((i) => row({
    t: `2026-11-03T23:1${i}:00.000Z`, provider: 'codex', out: 0, status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 20,
    stderrTail: truncated,
  })).join(''));
  const findings = collectFindings({ home: dir, now: new Date('2026-11-04T00:00:00.000Z'), codexUsedPercent: null });
  const ids = findings.map((item) => item.id);
  assert.ok(ids.includes('codex_auth_failed'), JSON.stringify(ids));
  assert.ok(!ids.includes('codex_empty_output'), JSON.stringify(ids));
  assert.equal(findings.find((item) => item.id === 'codex_auth_failed').severity, 'high');
});

test('先頭が切れた認証失敗 stderrTail の fallback 連続失敗は lane_outage_unrepaired ではなく codex_auth_failed に繋がる', () => {
  const truncated = 'arer or basic authentication in header, url: https://api.openai.com/v1/responses, cf-ray: a52b4a02b91c19e8-KIX, request id: req_c13287e0c5004bec97e2e26b1d8bef5b';
  const dir = home();
  write(dir, 'executor-usage.jsonl', [0, 1, 2].map((i) => row({
    t: `2026-09-09T10:0${i}:00Z`, provider: 'fallback', out: 0, status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 15, stderrTail: truncated,
  })).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const ids = findings.map((item) => item.id);
  assert.ok(ids.includes('codex_auth_failed'), JSON.stringify(ids));
  assert.ok(!ids.includes('lane_outage_unrepaired'), JSON.stringify(ids));
  assert.equal(findings.find((item) => item.id === 'codex_auth_failed').severity, 'high');
});

test('認証失敗に preflight_blocked（unattended_budget 保留）が混ざっても lane_outage_unrepaired ではなく codex_auth_failed に繋がる', () => {
  const truncated = 'arer or basic authentication in header, url: https://api.openai.com/v1/responses, cf-ray: a52b4a02b91c19e8-KIX, request id: req_c13287e0c5004bec97e2e26b1d8bef5b';
  const dir = home();
  write(dir, 'executor-usage.jsonl', [
    row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 15, stderrTail: truncated }),
    row({ t: '2026-09-09T10:01:00Z', provider: 'codex', out: 0, status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 16, stderrTail: truncated }),
    row({ t: '2026-09-09T10:02:00Z', provider: 'codex', model: 'codex-cli/gpt-5.6-sol', status: 'deferred', reason: 'unattended_budget', retryAt: 1793804400000, origin: 'unattended', kind: 'implement', launched: false, cwd: '/tmp' }),
  ].join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const ids = findings.map((item) => item.id);
  assert.ok(ids.includes('codex_auth_failed'), JSON.stringify(ids));
  assert.ok(!ids.includes('lane_outage_unrepaired'), JSON.stringify(ids));
});

test('emptyOutputReason は U+2019 と U+0027 の両方の usage limit 行を usage_limit に分類する', () => {
  // U+2019 (’)
  assert.equal(emptyOutputReason({
    status: 'error',
    exitCode: 1,
    launched: true,
    timedOut: false,
    stderrTail: 'M. ERROR: You\u2019ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at Oct 14th, 2026 9:53 PM.',
  }), 'usage_limit');
  // U+0027 (')
  assert.equal(emptyOutputReason({
    status: 1,
    exitCode: 1,
    launched: true,
    timedOut: false,
    stderrTail: "ERROR: You've hit your usage limit. Upgrade to Pro",
  }), 'usage_limit');
  // 対照群: stderrTail なしの status:1 は従来どおり exit_1、{secs:0} は no_output（張りすぎ検出）
  assert.equal(emptyOutputReason({ status: 1 }), 'exit_1');
  assert.equal(emptyOutputReason({ secs: 0 }), 'no_output');
});

// 2026-11-07 実測: codex escalation(gpt-6-astra)が exitCode=143(SIGTERM)・status='error'・fastFail=true で kill され、
// catch-all の 'no_output' に分類されていた。プロセス kill は出力異常ではない。
test('exitCode=143(SIGTERM) は fastFail より signal_killed を優先する', () => {
  assert.equal(emptyOutputReason({
    status: 'error', exitCode: 143, launched: true, timedOut: false, secs: 39, stderrTail: '',
  }), 'signal_killed');
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 143, fastFail: true }), 'signal_killed');
});

test('シグナル終了以外の fastFail=true は fast_fail に分類する', () => {
  assert.equal(emptyOutputReason({
    status: 'error', exitCode: 1, fastFail: true, launched: true, timedOut: false, secs: 10, stderrTail: 'unknown error',
  }), 'fast_fail');
});

test('fastFail=true でも既知のパターン（usage_limit）は先に分類される', () => {
  assert.equal(emptyOutputReason({
    status: 'error', exitCode: 1, fastFail: true, launched: true, timedOut: false, secs: 39, stderrTail: 'You have hit your usage limit',
  }), 'usage_limit');
});

// 2026-10-21T00:32Z 実測: stderrTail は末尾200字の切り詰め(codex-do.mjs の slice(-200))なので、
// "You've hit" の先頭が欠けて "t your usage limit." から始まる行が2件出た。旧パターンは
// 先頭を要求していたため一致せず、no_output(2件) として codex_empty_output が起票された。
const TRUNCATED_USAGE_LIMIT_STDERR = 't your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 1:22 PM.';

test('先頭が切り詰められた usage limit 行も usage_limit に分類する', () => {
  assert.equal(emptyOutputReason({
    status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 39, stderrTail: TRUNCATED_USAGE_LIMIT_STDERR,
  }), 'usage_limit');
  // 対照群: 上限メッセージを含まない status:'error' + exitCode:1 は exit_1。
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 39, stderrTail: 't something else went wrong' }), 'exit_1');
});

test('先頭切り詰めの usage limit 2件で codex_empty_output を出さない', () => {
  const dir = home();
  const realRow = (t, model, lane, secs) => ({
    t, provider: 'codex', model, lane, escalated: false, in: 5781, out: 0,
    launched: true, timedOut: false, status: 'error', origin: 'interactive', kind: 'implement',
    exitCode: 1, fastFail: true, attempts: 2, secs, stderrTail: TRUNCATED_USAGE_LIMIT_STDERR,
  });
  write(dir, 'executor-usage.jsonl',
    row(realRow('2026-10-21T00:32:59.024Z', 'codex-cli/gpt-6-astra', 'complex_task', 38.998))
    + row(realRow('2026-10-21T00:33:04.003Z', 'codex-cli/gpt-5.6-sol', 'astra_usage_limit', 4.972)));
  const findings = collectFindings({ home: dir, now: new Date('2026-10-21T01:00:00.000Z'), codexUsedPercent: null });
  const ids = findings.map((item) => item.id);
  assert.ok(!ids.includes('codex_empty_output'), JSON.stringify(ids));
  const limit = findings.find((item) => item.id === 'codex_usage_limit');
  assert.equal(limit.severity, 'low');
  assert.deepEqual(limit.evidence, ['2件', 'usage_limit(2件)']);
});

// 2026-11-14 実測: stderrTail が末尾200字の切り詰めで "(https://chatgpt.com/explore/pro)" だけが残り、
// "Upgrade to Pro" や "your usage limit" が全く含まれていない行が2件、旧パターンに一致せず
// no_output に落ちて codex_empty_output が起票された（delegation-health.json 2026-11-14）。
const URL_ONLY_LIMIT_STDERR = ' (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at Nov 18th, 2026 5:07 PM. tokens used 64,798';

test('URLのみの切り詰め usage limit 行も usage_limit に分類する', () => {
  assert.equal(emptyOutputReason({
    status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 508.614, stderrTail: URL_ONLY_LIMIT_STDERR,
  }), 'usage_limit');
  // 対照群: 上限URLを含まない status:'error' + exitCode:1 は exit_1。
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 39, stderrTail: 't something else went wrong' }), 'exit_1');
});

test('URLのみ切り詰めの usage limit 2件で codex_empty_output を出さない', () => {
  const dir = home();
  const realRow = (t, secs) => ({
    t, provider: 'codex', model: 'codex-cli/gpt-5.6-sol', lane: 'default_sol',
    escalated: false, in: 2289, out: 0,
    launched: true, timedOut: false, status: 'error', origin: 'interactive', kind: 'implement',
    exitCode: 1, fastFail: true, attempts: 1, timeoutSecs: 1800, secs, stderrTail: URL_ONLY_LIMIT_STDERR,
  });
  write(dir, 'executor-usage.jsonl',
    row(realRow('2026-11-14T03:18:15.266Z', 508.614))
    + row(realRow('2026-11-14T03:18:24.917Z', 434.708)));
  const findings = collectFindings({ home: dir, now: new Date('2026-11-14T04:00:00.000Z'), codexUsedPercent: null });
  const ids = findings.map((item) => item.id);
  assert.ok(!ids.includes('codex_empty_output'), JSON.stringify(ids));
  const limit = findings.find((item) => item.id === 'codex_usage_limit');
  assert.equal(limit.severity, 'low');
  assert.deepEqual(limit.evidence, ['2件', 'usage_limit(2件)']);
});

test('シグナル kill(exit 128+N)は signal_killed に分類し no_output に混ぜない', () => {
  // 実測 2026-11-07T16:56:29.170Z: sol が 240s で timeout した後の astra 昇格行が ~60s で
  // SIGTERM(143) により kill された。status は文字列 'error' のため Number() が NaN になり、
  // 従来は catch-all の no_output に落ちて codex_empty_output が毎晩起票された。
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 143, launched: true, timedOut: false, secs: 60.159, escalated: true }), 'signal_killed');
  // 旧行は終了コードが status の数値に載ることがある（exitCode 無し）。
  assert.equal(emptyOutputReason({ status: 143, launched: true, timedOut: false }), 'signal_killed');
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 137, launched: true, timedOut: false }), 'signal_killed');
  // 対照群: シグナル域以外の exitCode は exit_N に分類（張りすぎ検出。exitCode=1 は exit_1）。
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 1, launched: true, timedOut: false }), 'exit_1');
  assert.equal(emptyOutputReason({ status: 2, launched: true, timedOut: false }), 'exit_2');
});

test('emptyOutputReason はモデル容量超過を model_capacity に分類する', () => {
  assert.equal(emptyOutputReason({
    status: 'error',
    exitCode: 1,
    launched: true,
    timedOut: false,
    stderrTail: 'ERROR: selected MODEL is AT capacity. PLEASE try a DIFFERENT model.',
  }), 'model_capacity');
});

test('実台帳行のモデル容量超過で collectFindings が codex_empty_output を出さない', () => {
  const dir = home();
  const realCapacityRow = {
    t: '2026-10-21T10:00:00.000Z',
    provider: 'codex',
    model: 'codex-cli/default',
    lane: 'chatgpt_auth_default:default_sol',
    in: 3531,
    out: 0,
    launched: true,
    timedOut: false,
    status: 'error',
    exitCode: 1,
    fastFail: true,
    attempts: 1,
    secs: 2.193,
    stderrTail: 'ERROR: Selected model is at capacity. Please try a different model.',
  };
  write(dir, 'executor-usage.jsonl', row(realCapacityRow));
  const findings = collectFindings({ home: dir, now: new Date('2026-10-21T10:00:03.000Z'), codexUsedPercent: null });
  assert.ok(!findings.some((finding) => finding.id === 'codex_empty_output'));
});

test('実台帳行の Codex 上限到達行で collectFindings が codex_empty_output を出さず codex_usage_limit を出す', () => {
  const dir = home();
  const realUsageRow = {
    t: '2026-10-10T18:23:32.573Z',
    provider: 'codex',
    model: 'codex-cli/default',
    lane: 'chatgpt_auth_default:default_sol',
    in: 3531,
    out: 0,
    launched: true,
    timedOut: false,
    status: 'error',
    exitCode: 1,
    fastFail: true,
    attempts: 2,
    secs: 32.193,
    stderrTail: 'M. ERROR: You\u2019ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at Oct 14th, 2026 9:53 PM.',
  };
  write(dir, 'executor-usage.jsonl', row(realUsageRow));
  const findings = collectFindings({ home: dir, now: new Date('2026-10-10T18:23:35.000Z'), codexUsedPercent: null });
  const ids = findings.map((f) => f.id);
  assert.ok(ids.includes('codex_usage_limit'), 'codex_usage_limit が含まれること');
  assert.ok(!ids.includes('codex_empty_output'), 'codex_empty_output が含まれないこと');
  const limitFinding = findings.find((f) => f.id === 'codex_usage_limit');
  assert.equal(limitFinding.severity, 'low');
  assert.equal(limitFinding.fixTask, undefined);
  assert.deepEqual(limitFinding.evidence, ['1件', 'usage_limit(1件)']);
});

test('認証失敗とモデル認証不整合は codex_empty_output でなく名前付き finding に分離する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' })
    + row({ t: '2026-09-09T10:01:00Z', provider: 'codex', out: 0, status: 1, stderrTail: "The 'gpt-5.6-sol' model is not supported when using Codex with a ChatGPT account." }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.deepEqual(findings.map((item) => item.id), ['codex_model_auth_mismatch', 'codex_auth_failed']);
  assert.equal(findings.find((item) => item.id === 'codex_model_auth_mismatch').severity, 'medium');
  assert.equal(findings.find((item) => item.id === 'codex_auth_failed').severity, 'high');
  assert.ok(!findings.some((item) => item.id === 'codex_empty_output'));
});

// 2026-10-12〜10-14 実測: token_revoked の 401 は "workspace routing discovery unauthorized (401)"
// の語順で出る。旧パターンに一致せず no_output に埋もれ、codex_empty_output が毎晩起票された。
const TOKEN_REVOKED_STDERR = 'ting... 2/5 ERROR: Reconnecting... 3/5 ERROR: Reconnecting... 4/5 ERROR: Reconnecting... 5/5 ERROR: workspace routing discovery unauthorized (401) ERROR: workspace routing discovery unauthorized (401)';

test('token_revoked 401 の出力ゼロは auth_failed に分類し codex_empty_output に出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [0, 1, 2].map((i) => row({
    t: `2026-09-09T10:0${i}:00Z`, provider: 'codex', out: 0, status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 38 + i,
    stderrTail: TOKEN_REVOKED_STDERR,
  })).join(''));
  const ids = collectFindings({ home: dir, now: NOW, codexUsedPercent: null }).map((item) => item.id);
  assert.ok(ids.includes('codex_auth_failed'), JSON.stringify(ids));
  assert.ok(!ids.includes('codex_empty_output'), JSON.stringify(ids));
});

test('token_revoked 401 の失敗後に成功1件があれば何も起票しない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [
    { t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 38.4, stderrTail: TOKEN_REVOKED_STDERR },
    { t: '2026-09-09T10:01:00Z', provider: 'codex', status: '0', out: 10 },
  ].map(row).join(''));
  assert.deepEqual(collectFindings({ home: dir, now: NOW, codexUsedPercent: null }).map((item) => item.id), ['healthy']);
});

test('codex_auth_failed は high で next-session.md へ起票する', () => {
  const dir = home();
  write(dir, 'next-session.md', handoff());
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(upsertFixTasks({ home: dir, findings, now: NOW, todayStr: '2026-09-22' }), true);
  assert.match(fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'), /codex_auth_failed/);
});

test('Windows 側 auth.json が最後の auth 失敗より後に更新されていれば codex_auth_failed を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' }));
  fs.mkdirSync(path.join(dir, '.codex'));
  const authFile = path.join(dir, '.codex', 'auth.json');
  fs.writeFileSync(authFile, '{"tokens":{"id_token":"x"}}');
  fs.utimesSync(authFile, new Date('2026-09-09T11:00:00Z'), new Date('2026-09-09T11:00:00Z'));
  assert.equal(collectFindings({ home: dir, now: NOW }).some((item) => item.id === 'codex_auth_failed'), false);
});

test('失敗より古い / トークン無し / 壊れた JSON / ファイル無し は従来どおり high で出る', () => {
  const failure = { t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' };
  for (const [name, contents, mtime] of [
    ['トークン無し', '{"tokens":{}}', '2026-09-09T11:00:00Z'],
    ['壊れた JSON', '{', '2026-09-09T11:00:00Z'],
    ['ファイル無し', null, null],
  ]) {
    const dir = home();
    write(dir, 'executor-usage.jsonl', row(failure));
    if (contents !== null) {
      fs.mkdirSync(path.join(dir, '.codex'));
      const authFile = path.join(dir, '.codex', 'auth.json');
      fs.writeFileSync(authFile, contents);
      fs.utimesSync(authFile, new Date(mtime), new Date(mtime));
    }
    const finding = collectFindings({ home: dir, now: NOW }).find((item) => item.id === 'codex_auth_failed');
    assert.equal(finding?.severity, 'high', name);
  }
});

test('Windows に valid token があれば mtime が失敗より古くても codex_auth_failed を出さない', () => {
  const failure = { t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' };
  const dir = home();
  write(dir, 'executor-usage.jsonl', row(failure));
  fs.mkdirSync(path.join(dir, '.codex'));
  const authFile = path.join(dir, '.codex', 'auth.json');
  fs.writeFileSync(authFile, '{"tokens":{"id_token":"x"}}');
  fs.utimesSync(authFile, new Date('2026-09-09T09:00:00Z'), new Date('2026-09-09T09:00:00Z'));
  assert.equal(collectFindings({ home: dir, now: NOW }).some((item) => item.id === 'codex_auth_failed'), false);
});

test('codex_auth_failed の fixTask は WSL 無し PC ではコピー不要で人の codex login だけが手段と案内する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' }));
  const finding = collectFindings({ home: dir, now: NOW }).find((item) => item.id === 'codex_auth_failed');
  assert.match(finding.fixTask, /WSL ディストロが無い PC.*ネイティブ.*コピーは不要.*人の codex login/);
});

test('BOM 付き・access_token のみでも復旧扱い', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' }));
  fs.mkdirSync(path.join(dir, '.codex'));
  const authFile = path.join(dir, '.codex', 'auth.json');
  fs.writeFileSync(authFile, '\uFEFF{"tokens":{"access_token":"x"}}');
  fs.utimesSync(authFile, new Date('2026-09-09T11:00:00Z'), new Date('2026-09-09T11:00:00Z'));
  assert.equal(collectFindings({ home: dir, now: NOW }).some((item) => item.id === 'codex_auth_failed'), false);
});

test('authRestoredAfter は有効な t が無ければ false、statImpl 注入で mtime を制御できる', () => {
  assert.equal(authRestoredAfter('unused', [{ t: 'invalid' }], {
    statImpl: () => ({ mtimeMs: Infinity }),
    readFile: () => '{"tokens":{"id_token":"x"}}',
  }), false);
  assert.equal(authRestoredAfter('unused', [{ t: '2026-09-09T10:00:00Z' }], {
    statImpl: () => ({ mtimeMs: Date.parse('2026-09-09T11:00:00Z') }),
    readFile: () => '{"tokens":{"id_token":"x"}}',
  }), true);
  assert.equal(authRestoredAfter('unused', [{ t: '2026-09-09T10:00:00Z' }], {
    statImpl: () => ({ mtimeMs: Date.parse('2026-09-09T09:00:00Z') }),
    readFile: () => '{"tokens":{"id_token":"x"}}',
  }), true);
});

test('authRestoredAfter は Windows auth.json が古くても WSL に新しい auth があれば true を返す', () => {
  const oldMtime = Date.parse('2026-09-10T00:00:00Z');
  const failureTime = '2026-11-21T12:00:00Z';
  const recentSec = Math.floor(Date.parse('2026-11-22T01:45:00Z') / 1000);
  let spawnCalls = [];
  const spawnImpl = (cmd, args) => {
    spawnCalls.push({ cmd, args });
    if (args[0] === '-l') return { status: 0, stdout: 'Ubuntu\r\n' };
    return { status: 0, stdout: `${recentSec}\n${JSON.stringify({ tokens: { id_token: 'valid-wsl-token' } })}` };
  };
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '{"tokens":{"id_token":"old-token"}}',
    spawnImpl,
    checkWsl: true,
  }), true);
  assert.equal(spawnCalls.length, 2);
  assert.equal(spawnCalls[0].args[0], '-l');
  assert.equal(spawnCalls[1].args[0], '-d');
  // WSL mtime older than failure → Windows stale token fallback
  spawnCalls = [];
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '{"tokens":{"id_token":"old-token"}}',
    spawnImpl: (cmd, args) => {
      spawnCalls.push({ cmd, args });
      if (args[0] === '-l') return { status: 0, stdout: 'Ubuntu\r\n' };
      return { status: 0, stdout: `${Math.floor(Date.parse('2026-09-09T00:00:00Z') / 1000)}\n${JSON.stringify({ tokens: { id_token: 'old-wsl-token' } })}` };
    },
    checkWsl: true,
  }), true);
  // No WSL distro → Windows stale token fallback
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '{"tokens":{"id_token":"old-token"}}',
    spawnImpl: () => ({ status: 0, stdout: '' }),
    checkWsl: true,
  }), true);
  // WSL cat fails → Windows stale token fallback
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '{"tokens":{"id_token":"old-token"}}',
    spawnImpl: (cmd, args) => args[0] === '-l' ? { status: 0, stdout: 'Ubuntu\r\n' } : { status: 1 },
    checkWsl: true,
  }), true);
});

test('authRestoredAfter は Windows に auth.json が無くても WSL に新しい auth があれば true を返す', () => {
  const failureTime = '2026-12-21T12:00:00Z';
  const recentSec = Math.floor(Date.parse('2026-12-22T01:45:00Z') / 1000);
  // statImpl と readFile が ENOENT 相当の throw をする＝Windows に auth.json が無い
  const noWindowsAuth = () => { throw new Error('ENOENT'); };
  let spawnCalls = [];
  const spawnImpl = (cmd, args) => {
    spawnCalls.push({ cmd, args });
    if (args[0] === '-l') return { status: 0, stdout: 'Ubuntu\r\n' };
    return { status: 0, stdout: `${recentSec}\n${JSON.stringify({ tokens: { id_token: 'valid-wsl-token' } })}` };
  };
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: noWindowsAuth,
    readFile: noWindowsAuth,
    spawnImpl,
    checkWsl: true,
  }), true);
  assert.equal(spawnCalls.length, 2);
  // WSL に新しい auth が無い場合（古い mtime）でも valid token があれば WSL stale token fallback で true
  const oldSec = Math.floor(Date.parse('2026-12-20T00:00:00Z') / 1000);
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: noWindowsAuth,
    readFile: noWindowsAuth,
    spawnImpl: (cmd, args) => {
      if (args[0] === '-l') return { status: 0, stdout: 'Ubuntu\r\n' };
      return { status: 0, stdout: `${oldSec}\n${JSON.stringify({ tokens: { id_token: 'old-wsl-token' } })}` };
    },
    checkWsl: true,
  }), true);
  // WSL も無い場合 → false
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: noWindowsAuth,
    readFile: noWindowsAuth,
    spawnImpl: () => ({ status: 0, stdout: '' }),
    checkWsl: true,
  }), false);
});

test('authRestoredAfter は Windows に auth.json が無く WSL にも無ければ false', () => {
  const noWindowsAuth = () => { throw new Error('ENOENT'); };
  assert.equal(authRestoredAfter('unused', [{ t: '2026-12-21T12:00:00Z' }], {
    statImpl: noWindowsAuth,
    readFile: noWindowsAuth,
    spawnImpl: (cmd, args) => args[0] === '-l' ? { status: 0, stdout: 'Ubuntu\r\n' } : { status: 1 },
    checkWsl: true,
  }), false);
});

test('Windows auth.json が古くても valid token があれば checkWsl=false で authRestoredAfter は true（WSL 無し PC でも検出）', () => {
  const oldMtime = Date.parse('2026-09-10T00:00:00Z');
  assert.equal(authRestoredAfter('unused', [{ t: '2026-11-21T12:00:00Z' }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '{"tokens":{"id_token":"valid-token"}}',
    checkWsl: false,
  }), true);
  // access_token のみでも同様
  assert.equal(authRestoredAfter('unused', [{ t: '2026-11-21T12:00:00Z' }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '{"tokens":{"access_token":"valid-token"}}',
    checkWsl: false,
  }), true);
  // BOM 付きでも同様
  assert.equal(authRestoredAfter('unused', [{ t: '2026-11-21T12:00:00Z' }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '﻿{"tokens":{"id_token":"valid-token"}}',
    checkWsl: false,
  }), true);
});

test('Windows auth.json が古く valid token があっても WSL チェックが有効なら WSL を先に確認する', () => {
  const oldMtime = Date.parse('2026-09-10T00:00:00Z');
  const failureTime = '2026-11-21T12:00:00Z';
  // WSL stat が失敗 → Windows の token で true
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '{"tokens":{"id_token":"valid-token"}}',
    spawnImpl: (cmd, args) => args[0] === '-l' ? { status: 0, stdout: 'Ubuntu\r\n' } : { status: 1 },
    checkWsl: true,
  }), true);
  // WSL に新しい auth → WSL 優先
  const recentSec = Math.floor(Date.parse('2026-11-22T01:45:00Z') / 1000);
  assert.equal(authRestoredAfter('unused', [{ t: failureTime }], {
    statImpl: () => ({ mtimeMs: oldMtime }),
    readFile: () => '{"tokens":{"id_token":"old-token"}}',
    spawnImpl: (cmd, args) => args[0] === '-l' ? { status: 0, stdout: 'Ubuntu\r\n' } : { status: 0, stdout: `${recentSec}\n${JSON.stringify({ tokens: { id_token: 'wsl-token' } })}` },
    checkWsl: true,
  }), true);
});

test('Windows auth.json が古く token が空なら authRestoredAfter は false', () => {
  const oldMtime = Date.parse('2026-09-10T00:00:00Z');
  for (const content of ['{}', '{"tokens":{}}', '{"tokens":{"id_token":"","access_token":""}}', '{"tokens":{"refresh_token":"x"}}']) {
    assert.equal(authRestoredAfter('unused', [{ t: '2026-11-21T12:00:00Z' }], {
      statImpl: () => ({ mtimeMs: oldMtime }),
      readFile: () => content,
      checkWsl: false,
    }), false, content);
  }
});

test('Windows auth.json が古くても valid token があれば codex_auth_failed を出さない（collectFindings 統合）', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' })
    + row({ t: '2026-09-09T10:01:00Z', provider: 'codex', out: 0, status: 1, stderrTail: 'Failed to refresh token' }));
  // Windows auth.json が古い mtime だが valid token を持つ → authRestoredAfter が true を返す
  const authFile = path.join(dir, '.codex', 'auth.json');
  fs.mkdirSync(path.dirname(authFile), { recursive: true });
  fs.writeFileSync(authFile, '{"tokens":{"id_token":"still-valid-token"}}');
  fs.utimesSync(authFile, new Date('2026-09-08T00:00:00Z'), new Date('2026-09-08T00:00:00Z'));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.ok(!findings.some((item) => item.id === 'codex_auth_failed'), `unexpected codex_auth_failed in ${JSON.stringify(findings.map(f => f.id))}`);
});

test('認証失敗と本物の出力ゼロが混在しても codex_empty_output は本物だけを数える', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' })
    + row({ t: '2026-09-09T10:01:00Z', provider: 'codex', out: 0, status: 1 }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.deepEqual(findings.map((item) => item.id), ['codex_auth_failed', 'codex_empty_output']);
  assert.deepEqual(findings.find((item) => item.id === 'codex_empty_output').evidence, ['1件', 'exit_1(1件)', 'インフラ/起動失敗で除外 1件']);
});

test('起動失敗は codex_empty_output でなく codex_launch_failed として起票する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, secs: 0, timedOut: false, status: 3, launched: false }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.deepEqual(findings.map((item) => item.id), ['codex_launch_failed']);
  assert.deepEqual(findings[0].evidence, ['1件', 'launch_failed(1件)']);
});

test('WSL 不在の起動失敗は high で修理手順を付ける', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, secs: 0, timedOut: false, status: 3, launched: false, stderrTail: 'WSL ディストリが見つかりませんでした' }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.deepEqual(findings.map((item) => item.id), ['codex_lane_unavailable']);
  assert.equal(findings[0].severity, 'high');
  assert.match(findings[0].fixTask, /wsl --install.*node.*22.*codex login status/);
});

test('WSL 不在と他の起動失敗を別々に起票する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, secs: 0, timedOut: false, status: 3, launched: false, stderrTail: 'WSL ディストリが見つかりませんでした' })
    + row({ t: '2026-09-09T10:01:00Z', provider: 'codex', out: 0, secs: 0, timedOut: false, status: 3, launched: false, stderrTail: 'WSL Ubuntu の codex 起動確認に失敗しました' }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.deepEqual(findings.map((item) => item.id), ['codex_launch_failed', 'codex_lane_unavailable']);
  assert.deepEqual(findings[0].evidence, ['1件', 'launch_failed(1件)']);
});

// spawn 自体の失敗(exitCode:null)は「codex が走って何も出さなかった」ではない。
// no_output に混ぜると毎日 codex_empty_output が誤起票され続ける(2026-10-04 診断: 直近24hの3件がこれ)。
test('spawn 失敗だけの出力ゼロは codex_empty_output でなく codex_spawn_failed(high) に分離する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, launched: true, timedOut: false, status: 'error', exitCode: null, secs: 0.15, stderrTail: 'spawn codex ENOENT' }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.deepEqual(findings.map((item) => item.id), ['codex_spawn_failed']);
  const spawnFailed = findings[0];
  assert.equal(spawnFailed.severity, 'high');
  assert.match(spawnFailed.fixTask, /where codex.*command -v codex.*npm i -g/);
  assert.equal(spawnFailed.title, 'Codex の子プロセスが spawn に失敗（起動できていない）');
  assert.deepEqual(spawnFailed.evidence, ['1件', 'spawn_failed(1件)']);
  assert.equal(findings.some((item) => item.id === 'codex_empty_output'), false);
});

// 対照群: 数値 exit を持つ本物の出力ゼロ行は従来どおり codex_empty_output に出る。
// ここを張らないと spawn_failed 判定が広すぎても緑になってしまう。
test('数値 exit の本物の出力ゼロ行は従来どおり codex_empty_output に出る', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, launched: true, timedOut: false, status: 'error', exitCode: 1, secs: 0.15 }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.deepEqual(findings.map((item) => item.id), ['codex_empty_output']);
  assert.equal(findings.some((item) => item.id === 'codex_spawn_failed'), false);
});

test('exitCode=0 no_output は codex_empty_output を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, launched: true, timedOut: false, status: 'error', exitCode: 0, secs: 0.15 }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(findings.some((item) => item.id === 'codex_empty_output'), false);
  assert.deepEqual(findings.map((item) => item.id), ['healthy']);
});

test('作業後に final 応答だけ欠けた実台帳行は codex_empty_output に数えず low で分離する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({
    t: '2026-11-25T07:31:14.245Z', provider: 'codex', status: 'error', exitCode: 1,
    out: 0, secs: 318.621, timedOut: false, launched: true, reason: 'work_completed_no_final',
    stderrTail: 'delegation-health-check 147/147 pass; codex-cooldown 20/20 pass',
  }));
  const findings = collectFindings({ home: dir, now: new Date('2026-11-25T08:00:00Z') });
  assert.equal(findings.some((item) => item.id === 'codex_empty_output'), false);
  const incomplete = findings.find((item) => item.id === 'codex_incomplete_final_response');
  assert.equal(incomplete?.severity, 'low');
  assert.deepEqual(incomplete?.evidence, ['1件', 'incomplete_final_response(1件)']);
});

test('reason 未記録の旧実台帳行も長時間の進捗 stderr から final 欠落へ分類する', () => {
  assert.equal(emptyOutputReason({
    provider: 'codex', status: 'error', exitCode: 1, out: 0, secs: 318.621,
    timedOut: false, launched: true,
    stderrTail: '/codex-cooldown.mjs 38 0 tools/delegation-health-check.test.mjs 48 2',
  }), 'incomplete_final_response');
  assert.equal(emptyOutputReason({
    provider: 'codex', status: 'error', exitCode: 1, out: 0, secs: 39,
    timedOut: false, launched: true, stderrTail: 'something else went wrong',
  }), 'exit_1');
});

// 実測 2026-11-08 起票: 1件/no_output(1件) の実体は、sol が 240s で timeout(124) した後の
// astra 昇格行が ~60s で SIGTERM(143) により kill された行。外部からの signal kill は
// 「codex が何も出さずに終わった」no_output ではないため、codex_empty_output を起票しない。
test('signal kill(exit 143)の昇格行は codex_empty_output を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({
      t: '2026-11-07T16:55:28.991Z', provider: 'codex', model: 'codex-cli/gpt-5.6-sol', lane: 'default_sol',
      escalated: false, in: 4866, out: 0, launched: true, timedOut: true, status: 'timeout',
      origin: 'unattended', kind: 'implement', exitCode: 124, cwd: 'C:\\Users\\kimko\\.claude\\auto-session-repo-fallback-20261108-003012',
      fastFail: false, attempts: 1, timeoutSecs: 240, secs: 240.913,
    })
    + row({
      t: '2026-11-07T16:56:29.170Z', provider: 'codex', model: 'codex-cli/gpt-6-astra', lane: 'escalated:timedOut',
      escalated: true, in: 4866, out: 0, launched: true, timedOut: false, status: 'error',
      origin: 'unattended', kind: 'implement', exitCode: 143, cwd: 'C:\\Users\\kimko\\.claude\\auto-session-repo-fallback-20261108-003012',
      fastFail: true, attempts: 1, timeoutSecs: 240, secs: 60.159,
    }));
  const findings = collectFindings({ home: dir, now: new Date('2026-11-08T09:15:16.000Z'), codexUsedPercent: null });
  const ids = findings.map((item) => item.id);
  assert.equal(ids.includes('codex_empty_output'), false, JSON.stringify(ids));
  assert.equal(emptyOutputReason({ status: 'error', exitCode: 143, launched: true, timedOut: false, secs: 60.159 }), 'signal_killed');
});

// 台帳(~/.claude/executor-usage.jsonl)の実データをそのまま使う。手写しの要約にすると
// 「reason/status が文字列の番兵」という判別条件そのものが抜け落ちて偽の緑になる。
const PREFLIGHT_BLOCKED_ROW = {
  t: '2026-09-22T18:27:08.929Z', provider: 'codex', model: 'codex-cli', in: 298, out: 0,
  secs: 0.005, cwd: 'C:\\Users\\kimko\\nf-minpaku-automation', launched: false, timedOut: false,
  stderrTail: '', reason: 'spec-missing-context', status: 'spec-missing-context',
};
// 2026-09-23T18:05 に生成された delegation-health.json が codex_launch_failed 2件と報告した窓。
const WHEN_REPORTED = new Date('2026-09-23T18:05:00.424Z');

test('emptyOutputReason は起動前ゲートが止めた行を launch_failed と混同しない', () => {
  assert.equal(emptyOutputReason(PREFLIGHT_BLOCKED_ROW), 'preflight_blocked');
  // 対照群: 起動を試みて失敗した行(数値 status)は従来どおり launch_failed のまま。
  // ここが preflight_blocked に流れると本物の起動失敗が消えるので、必ず両方を張る。
  assert.equal(emptyOutputReason({ launched: false, status: 3, secs: 0 }), 'launch_failed');
  assert.equal(emptyOutputReason({ launched: false, status: 3, secs: 0, stderrTail: 'WSL ディストリが見つかりませんでした' }), 'launch_failed');
});

test('起動前ゲートが止めた行は codex_launch_failed として起票しない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row(PREFLIGHT_BLOCKED_ROW) + row({ ...PREFLIGHT_BLOCKED_ROW, t: '2026-09-22T18:27:44.522Z', secs: 0.004 }));
  const findings = collectFindings({ home: dir, now: WHEN_REPORTED, codexUsedPercent: null });
  assert.deepEqual(findings.map((item) => item.id), ['codex_preflight_blocked']);
  assert.equal(findings[0].severity, 'low');
  assert.equal(findings[0].fixTask, undefined);
});

test('起動前ゲートで止めた行を codex_empty_output としても数えない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row(PREFLIGHT_BLOCKED_ROW));
  const findings = collectFindings({ home: dir, now: WHEN_REPORTED, codexUsedPercent: null });
  assert.equal(findings.find((item) => item.id === 'codex_empty_output'), undefined);
});

test('codex_lane_unavailable は high で next-session.md へ起票する', () => {
  const dir = home();
  write(dir, 'next-session.md', handoff());
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, secs: 0, timedOut: false, status: 3, launched: false, stderrTail: 'WSL ディストリが見つかりませんでした' }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(upsertFixTasks({ home: dir, findings, now: NOW, todayStr: '2026-09-19' }), true);
  assert.match(fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'), /codex_lane_unavailable/);
});

test('起動失敗と本物の出力ゼロが混在しても codex_empty_output は本物だけを数える', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, secs: 0, timedOut: false, status: 3, launched: false })
    + row({ t: '2026-09-09T10:01:00Z', provider: 'codex', out: 0, secs: 5, timedOut: false, status: 1, launched: true }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const ids = findings.map((item) => item.id);
  assert.deepEqual(ids, ['codex_launch_failed', 'codex_empty_output']);
  assert.deepEqual(findings.find((item) => item.id === 'codex_empty_output').evidence, ['1件', 'exit_1(1件)', 'インフラ/起動失敗で除外 1件']);
});

test('信頼されていない cwd の出力ゼロは原因を隠さず起票する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, status: 1, stderrTail: 'Not inside a trusted directory and --skip-git-repo-check was not specified.' }));
  const finding = collectFindings({ home: dir, now: NOW, codexUsedPercent: null })[0];
  assert.equal(finding.id, 'codex_empty_output');
  assert.ok(finding.evidence.includes('untrusted_cwd(1件)'));
});

test('インフラ起因だけの出力ゼロは codex_empty_output に数えない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, secs: 5, timedOut: false, status: 1, stderrTail: 'failed to lookup address information' }));
  assert.equal(collectFindings({ home: dir, now: NOW, codexUsedPercent: null })[0].id, 'healthy');
});

test('rollout items 記録失敗の出力ゼロは codex_empty_output に数えない（2026-11-05 実測の再現）', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-09-09T09:11:47Z', provider: 'codex', out: 0, secs: 379, timedOut: false, status: 'error', exitCode: 1, launched: true,
      stderrTail: 'ERROR codex_core::session: failed to record rollout items: thread 01a1aaf4-bef7-7242-9948-2769e20f460a not found tokens used 59,591' }));
  assert.equal(collectFindings({ home: dir, now: NOW, codexUsedPercent: null })[0].id, 'healthy');
});

test('rollout items 記録失敗と本物の出力ゼロが混在したら codex_empty_output は本物だけを数える', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-09-09T09:11:47Z', provider: 'codex', out: 0, secs: 379, timedOut: false, status: 'error', exitCode: 1, launched: true,
      stderrTail: 'ERROR codex_core::session: failed to record rollout items: thread 01a1aaf4-bef7-7242-9948-2769e20f460a not found tokens used 59,591' })
    + row({ t: '2026-09-09T09:12:00Z', provider: 'codex', out: 0, secs: 5, timedOut: false, status: 1 }));
  const finding = collectFindings({ home: dir, now: NOW, codexUsedPercent: null }).find(f => f.id === 'codex_empty_output');
  assert.ok(finding, 'codex_empty_output should exist');
  assert.deepEqual(finding.evidence, ['1件', 'exit_1(1件)', 'インフラ/起動失敗で除外 1件']);
});

test('実障害を起票し、同時に除外したインフラ起因件数も evidence に出す', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, secs: 5, timedOut: false, status: 1 })
    + row({ t: '2026-09-09T10:01:00Z', provider: 'codex', out: 0, secs: 4, timedOut: false, status: 1, stderrTail: 'failed to connect to websocket' }));
  const finding = collectFindings({ home: dir, now: NOW, codexUsedPercent: null })[0];
  assert.equal(finding.id, 'codex_empty_output');
  assert.deepEqual(finding.evidence, ['1件', 'exit_1(1件)', 'インフラ/起動失敗で除外 1件']);
});

test('正常時は healthy のみで next-session を変更しない', () => {
  const dir = home(); write(dir, 'next-session.md', handoff()); const before = fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8');
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: { usedPercent: 10 } });
  assert.deepEqual(findings.map((item) => item.id), ['healthy']);
  upsertFixTasks({ home: dir, findings, now: NOW });
  assert.equal(fs.readFileSync(path.join(dir, '.claude', 'next-session.md'), 'utf8'), before);
});

test('rollout ログ断片から最後の primary rate_limits を読む', () => {
  const text = '{"rate_limits":{"primary":{"used_percent":12,"window_minutes":300,"resets_at":10}}}\nnoise\n{\\"rate_limits\\":{\\"primary\\":{\\"used_percent\\":34.5,\\"window_minutes\\":10080,\\"resets_at\\":20}}}';
  assert.deepEqual(parseRateLimitsFromText(text), { usedPercent: 34.5, windowMinutes: 10080, resetsAt: 20 });
});

test('注入した WSL spawn の実測値を読み、失敗時は null にする', () => {
  const output = '{"rate_limits":{"primary":{"used_percent":7,"window_minutes":300,"resets_at":42}}}';
  assert.deepEqual(readCodexUsedPercent({ wslInstalled: () => true, spawnImpl: () => ({ status: 0, stdout: output }) }), { usedPercent: 7, windowMinutes: 300, resetsAt: 42 });
  assert.equal(readCodexUsedPercent({ wslInstalled: () => true, spawnImpl: () => ({ status: 1, stdout: output }) }), null);
});

// 2026-10-10 18:23 JST の実測: codex は本物の usage_limit を出した(rollout に
// "codex_error_info":"usage_limit_exceeded")が、delegation-health は上限到達前に記録された
// primary 58% を最新値として読み、偽陽性と判定して生きていた cooldown を解除していた。
// 上限に達した codex は primary を null で返す(68セッション中、上限到達の2本だけが null)。
test('primary が null になったら古い used_percent を最新値として返さない', () => {
  const stream = '{"rate_limits":{"primary":{"used_percent":58.0,"window_minutes":43200,"resets_at":1792516579}}}\n'
    + '{"rate_limits":{"primary":null,"secondary":null,"credits":{"has_credits":false,"unlimited":false,"balance":"0"}}}';
  assert.deepEqual(parseRateLimitsFromText(stream), { exhausted: true });
  // 回復後は再び数値が返る(一度 null を見ただけでは以後ずっと exhausted にしない)。
  assert.deepEqual(parseRateLimitsFromText(`${stream}\n{"rate_limits":{"primary":{"used_percent":3,"window_minutes":43200,"resets_at":1792516579}}}`),
    { usedPercent: 3, windowMinutes: 43200, resetsAt: 1792516579 });
  // "null" で始まる別キー(nullify 等)を null と誤読しない。
  assert.deepEqual(parseRateLimitsFromText('{"primary":nullish}'), null);
});

test('primary が null の間は cooldown を解除しない', () => {
  const dir = home();
  write(dir, 'codex-limit-history.jsonl', row({ t: '2026-09-09T11:00:00Z', until: 1791982380000, reason: 'usage_limit' }));
  write(dir, 'provider-cooldown.json', { codex: { until: NOW.getTime() + 1000, reason: 'usage_limit' } });
  write(dir, 'next-session.md', handoff());
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: { exhausted: true } });
  assert.deepEqual(findings.map((item) => item.id), ['healthy']);
  assert.equal(applyAutoHeal({ home: dir, findings, now: NOW }), false);
  assert.equal(readCooldown(dir).codex.until, NOW.getTime() + 1000);
});

// 2026-10-10T12:16Z の起票の証拠になった実際の WSL 出力。その時点で「最新3本」だった
// セッションを find|sort -nr|head -3|sort -n の順(古い→新しい)に連結した grep 結果で、
// 末尾2行が上限到達セッションの "primary":null。古い 67%/10080分/resets_at 1791982428 は
// 8時間前のセッションの値なので、最新値として採用してはならない。
const REAL_20261010_REPLAY = [
  '"primary":{"used_percent":66.0,"window_minutes":10080,"resets_at":1791982427}',
  '"primary":{"used_percent":67.0,"window_minutes":10080,"resets_at":1791982427}',
  '"primary":{"used_percent":67.0,"window_minutes":10080,"resets_at":1791982427}',
  '"primary":{"used_percent":67.0,"window_minutes":10080,"resets_at":1791982428}',
  '"primary":null',
  '"primary":null',
].join('\n');

test('実機ログ(2026-10-10): 最新セッションが primary:null なら古い 67% を実測値にしない', () => {
  assert.deepEqual(parseRateLimitsFromText(REAL_20261010_REPLAY), { exhausted: true });
  assert.deepEqual(readCodexUsedPercent({ wslInstalled: () => true, spawnImpl: () => ({ status: 0, stdout: REAL_20261010_REPLAY }) }), { exhausted: true });
});

// 上限到達(12:16Z, until 1791982380000)の後、codex は別の窓(43200分=30日枠 / resets_at
// 1794249388)で回復し used_percent 3 を返した。これを反証に使うと、本物の上限を毎晩
// 起票し直し、生きている cooldown まで消す。窓が進んでいたら反証にしない。
test('上限より後に別の窓へ進んだ低い使用率は偽陽性と判定しない', () => {
  const dir = home();
  write(dir, 'codex-limit-history.jsonl', row({ t: '2026-09-09T11:00:00Z', until: 1791982380000, reason: 'usage_limit' }));
  write(dir, 'provider-cooldown.json', { codex: { until: NOW.getTime() + 86_400_000, reason: 'usage_limit' } });
  write(dir, 'next-session.md', handoff());
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: { usedPercent: 3, windowMinutes: 43200, resetsAt: 1794249388 } });
  assert.deepEqual(findings.map((item) => item.id), ['healthy']);
  assert.equal(applyAutoHeal({ home: dir, findings, now: NOW }), false);
  assert.equal(readCooldown(dir).codex.until, NOW.getTime() + 86_400_000);
});

// 窓が進んでいない(同じ枠のまま低い)ときは従来どおり起票する。判定を緩めすぎていないことの固定。
test('同じ窓のまま低い使用率なら従来どおり偽陽性として起票する', () => {
  const dir = home();
  write(dir, 'codex-limit-history.jsonl', row({ t: '2026-09-09T11:00:00Z', until: 1791982380000, reason: 'usage_limit' }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: { usedPercent: 67, windowMinutes: 10080, resetsAt: 1791982428 } });
  assert.equal(findings[0].id, 'codex_false_usage_limit');
  assert.match(findings[0].evidence.join('/'), /used_percent 67/);
});

// 2026-10-20T19:15Z の実測データ。本物の上限(primary:null / credits 0)だが until のパースが
// 壊れて 2026-10-21T09:05Z になり、翌夜は 02:52Z 開始の 300 分窓の used_percent 8 を読んだ。
test('2026-10-20 の実測: 後から始まった窓の低使用率を偽陽性の根拠にしない', () => {
  const dir = home();
  const now = new Date('2026-10-21T18:09:49.000Z');
  write(dir, 'codex-limit-history.jsonl', [
    { t: '2026-10-20T19:15:41.089Z', until: 1792573500000, reason: 'usage_limit' },
    { t: '2026-10-20T19:24:44.528Z', until: 1792573500000, reason: 'usage_limit_no_fallback' },
  ].map(row).join(''));
  const findings = collectFindings({ home: dir, now, codexUsedPercent: { usedPercent: 8, windowMinutes: 300, resetsAt: 1792569159 } });
  assert.equal(findings.some((item) => item.id === 'codex_false_usage_limit'), false);
});

test('metricFromLaterWindow: 短い窓が検出より後に始まった時だけ true', () => {
  const rows = [{ t: '2026-10-20T19:15:41.000Z', until: 1792573500000 }];
  assert.equal(metricFromLaterWindow(rows, { usedPercent: 8, windowMinutes: 300, resetsAt: 1792569159 }), true);
  assert.equal(metricFromLaterWindow(rows, { usedPercent: 67, windowMinutes: 10080, resetsAt: 1791982428 }), false);
  assert.equal(metricFromLaterWindow(rows, { usedPercent: 8, windowMinutes: 300, resetsAt: 1792530000 }), false);
  assert.equal(metricFromLaterWindow(rows, { usedPercent: 8, windowMinutes: null, resetsAt: 1792569159 }), false);
});

test('dedupeLimitEvents: until が同じ usage_limit と usage_limit_no_fallback を1件に数える', () => {
  assert.equal(dedupeLimitEvents([
    { until: 1792573500000, reason: 'usage_limit' },
    { until: 1792573500000, reason: 'usage_limit_no_fallback' },
    { reason: 'usage_limit' },
  ]).length, 2);
});

test('windowResetsAfterLimit: 窓が進んだ時だけ true、until 不明なら判定しない', () => {
  assert.equal(windowResetsAfterLimit([{ reason: 'usage_limit' }], { usedPercent: 1, resetsAt: 1794249388 }), false);
  assert.equal(windowResetsAfterLimit([{ reason: 'usage_limit' }], null), false);
  assert.equal(windowResetsAfterLimit([{ until: 1791982380000 }], { usedPercent: 1, resetsAt: 1794249388 }), true);
  assert.equal(windowResetsAfterLimit([{ until: 1791982380000 }], { usedPercent: 1, resetsAt: 1791982428 }), false);
  assert.equal(windowResetsAfterLimit([{ until: 1791982380000 }], { usedPercent: 1, resetsAt: null }), false);
  // until が壊れていても throw せず従来どおり起票する側に倒す。
  assert.equal(windowResetsAfterLimit([{ until: 'x' }], { usedPercent: 1, resetsAt: 1794249388 }), false);
});

// 単発の起動失敗(OS エラー)は低成果(2件閾値)では拾えず、翌朝 healthy と判定されてしまった
// (2026-09-21 実測: spawn ENAMETOOLONG / in=4964tok / out=0 / status=1)。
test('fallback の spawn ENAMETOOLONG を1件で検出する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T11:00:00Z', provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash', out: 0, status: 1, secs: 1446.7, stderrTail: "at async file:///C:/x/cheap-code.mjs:303:50 { errno: -4064, code: 'ENAMETOOLONG', syscall: 'spawn' } Node.js v24.18.0" }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(findings[0].id, 'fallback_spawn_failed');
  assert.match(findings[0].evidence.join('/'), /1件/);
  assert.match(findings[0].evidence.join('/'), /ENAMETOOLONG/);
  assert.equal(typeof findings[0].fixTask, 'string');
  assert.match(findings[0].fixTask, /ENAMETOOLONG/);
});

test('spawn エラーでない fallback の単発失敗は fallback_spawn_failed を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({ t: '2026-09-09T11:00:00Z', provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash', out: 0, status: 1, secs: 100, stderrTail: 'timeout waiting for gemini' }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(findings.some((item) => item.id === 'fallback_spawn_failed'), false);
  assert.equal(findings[0].id, 'healthy');
});

test('chain のタイムアウトが2件あれば fallback_chain_timeout を出す', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({
      t: '2026-09-09T11:00:00Z', provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash',
      out: 800, status: 0, secs: 640, stderrTail: '',
      chain: [
        { backend: 'gemini-cli', model: 'gemini-3.7-flash', status: 124, timedOut: true, spawnFailed: false, out: 0, secs: 600, stderrTail: '', outcome: 'timeout' },
        { backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', status: 0, timedOut: false, spawnFailed: false, out: 800, secs: 40, stderrTail: '', outcome: 'ok' } // 過去ログの旧名を保持して履歴集計を検証。
      ]
    }) +
    row({
      t: '2026-09-09T11:10:00Z', provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash',
      out: 800, status: 0, secs: 640, stderrTail: '',
      chain: [
        { backend: 'gemini-cli', model: 'gemini-3.7-flash', status: 124, timedOut: true, spawnFailed: false, out: 0, secs: 600, stderrTail: '', outcome: 'timeout' },
        { backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', status: 0, timedOut: false, spawnFailed: false, out: 800, secs: 40, stderrTail: '', outcome: 'ok' } // 過去ログの旧名を保持して履歴集計を検証。
      ]
    })
  );
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const target = findings.find((item) => item.id === 'fallback_chain_timeout');
  assert.ok(target);
  assert.equal(target.severity, 'medium');
  assert.match(target.evidence[1], /backend gemini-cli/);
  assert.equal(target.evidence[0], '2件');
  assert.equal(target.evidence[2], '捨てた秒数 合計1200秒');
  assert.equal(typeof target.fixTask, 'string');
});

test('chain のタイムアウトが1件だけなら fallback_chain_timeout を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({
      t: '2026-09-09T11:00:00Z', provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash',
      out: 800, status: 0, secs: 640, stderrTail: '',
      chain: [
        { backend: 'gemini-cli', model: 'gemini-3.7-flash', status: 124, timedOut: true, spawnFailed: false, out: 0, secs: 600, stderrTail: '', outcome: 'timeout' },
        { backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', status: 0, timedOut: false, spawnFailed: false, out: 800, secs: 40, stderrTail: '', outcome: 'ok' } // 過去ログの旧名を保持して履歴集計を検証。
      ]
    })
  );
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(findings.some((item) => item.id === 'fallback_chain_timeout'), false);
});

test('isActionableTimeoutAttempt: budgetSecs 未設定 → true', () => {
  assert.equal(isActionableTimeoutAttempt(undefined), true);
  assert.equal(isActionableTimeoutAttempt(null), true);
  assert.equal(isActionableTimeoutAttempt({}), true);
  assert.equal(isActionableTimeoutAttempt({ outcome: 'timeout', secs: 600 }), true);
});

test('isActionableTimeoutAttempt: budgetSecs 200 → false（下限到達）', () => {
  assert.equal(isActionableTimeoutAttempt({ outcome: 'timeout', secs: 180, budgetSecs: 200 }), false);
});

test('isActionableTimeoutAttempt: budgetSecs 201 → true（まだ短縮余地あり）', () => {
  assert.equal(isActionableTimeoutAttempt({ outcome: 'timeout', secs: 201, budgetSecs: 201 }), true);
});

test('isActionableTimeoutAttempt: budgetSecs の型が不正（文字列）→ true', () => {
  assert.equal(isActionableTimeoutAttempt({ outcome: 'timeout', secs: 400, budgetSecs: '400' }), true);
});

test('budgetSecs が 180 と 200 の timeout 試行だけでは fallback_chain_timeout を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [
    { t: '2026-09-09T11:00:00Z', provider: 'fallback', model: 'x', out: 0, status: 'timeout', secs: 180,
      chain: [{ backend: 'gemini-cli', secs: 180, outcome: 'timeout', budgetSecs: 180 }] },
    { t: '2026-09-09T11:10:00Z', provider: 'fallback', model: 'x', out: 0, status: 'timeout', secs: 200,
      chain: [{ backend: 'gemini-cli', secs: 200, outcome: 'timeout', budgetSecs: 200 }] },
  ].map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(findings.some((item) => item.id === 'fallback_chain_timeout'), false);
});

test('budgetSecs が 400 の timeout 試行を持つ2行で fallback_chain_timeout が出る', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [
    { t: '2026-09-09T11:00:00Z', provider: 'fallback', model: 'x', out: 0, status: 'timeout', secs: 400,
      chain: [{ backend: 'gemini-cli', secs: 400, outcome: 'timeout', budgetSecs: 400 }] },
    { t: '2026-09-09T11:10:00Z', provider: 'fallback', model: 'x', out: 0, status: 'timeout', secs: 500,
      chain: [{ backend: 'gemini-cli', secs: 500, outcome: 'timeout', budgetSecs: 400 }] },
  ].map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const target = findings.find((item) => item.id === 'fallback_chain_timeout');
  assert.ok(target, 'fallback_chain_timeout が出ること');
  assert.equal(target.evidence[0], '2件');
  assert.equal(target.evidence[2], '捨てた秒数 合計900秒');
});

test('budgetSecs 200 と 600 の timeout が混在し、600 の試行だけで2行に達すれば finding が出て200は除外される', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [
    { t: '2026-09-09T11:00:00Z', provider: 'fallback', model: 'x', out: 0, status: 'timeout', secs: 200,
      chain: [
        { backend: 'gemini-cli', secs: 200, outcome: 'timeout', budgetSecs: 200 },
        { backend: 'cheap-code:deepseek', secs: 600, outcome: 'timeout', budgetSecs: 600 },
      ] },
    { t: '2026-09-09T11:10:00Z', provider: 'fallback', model: 'x', out: 0, status: 'timeout', secs: 640,
      chain: [
        { backend: 'cheap-code:deepseek', secs: 640, outcome: 'timeout', budgetSecs: 600 },
      ] },
  ].map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const target = findings.find((item) => item.id === 'fallback_chain_timeout');
  assert.ok(target, 'fallback_chain_timeout が出ること');
  assert.match(target.evidence[1], /backend cheap-code:deepseek/);
  assert.doesNotMatch(target.evidence[1], /backend gemini-cli/);
  assert.equal(target.evidence[2], '捨てた秒数 合計1240秒');
});

test('FALLBACK_TIMEOUT_FLOOR_SECS の値は 200', () => {
  assert.equal(FALLBACK_TIMEOUT_FLOOR_SECS, 200);
});

test('最終成功でも spawn 失敗が chain にあるだけでは fallback_spawn_failed を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({
    t: '2026-09-09T11:00:00Z',
    provider: 'fallback',
    model: 'cheap-code:deepseek/deepseek-v4-flash',
    out: 500,
    status: 0,
    secs: 30,
    stderrTail: '',
    chain: [
      { backend: 'gemini-cli', model: 'x', status: 1, timedOut: false, spawnFailed: true, out: 0, secs: 0.1, stderrTail: 'Error: spawn ENAMETOOLONG', outcome: 'spawn_failed' },
      { backend: 'cheap-code', model: 'y', status: 0, timedOut: false, spawnFailed: false, out: 500, secs: 29, stderrTail: '', outcome: 'ok' }
    ]
  }));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(findings.some((item) => item.id === 'fallback_spawn_failed'), false);
});

test('dry-run 相当では cooldown ファイルを変更しない', () => {
  const dir = home(), original = { codex: { until: NOW.getTime() + 9999, reason: 'usage_limit' } };
  write(dir, 'provider-cooldown.json', original); write(dir, 'codex-limit-history.jsonl', row({ t: '2026-09-09T10:00:00Z', reason: 'usage_limit' }));
  collectFindings({ home: dir, now: NOW, codexUsedPercent: 1 });
  assert.deepEqual(readCooldown(dir), original);
});

test('文字列 status の WSL 不在3件は high の環境故障と未修理全滅になる', () => {
  const dir = home();
  const rows = [2, 0, 1].map(i => ({ t: `2026-09-09T10:0${i}:00Z`, provider: 'codex', out: 0, launched: false, status: '3', stderrTail: 'WSL ディストリが見つかりませんでした' }));
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(emptyOutputReason(rows[0]), 'launch_failed');
  const absent = findings.find(f => f.id === 'codex_lane_unavailable');
  assert.equal(absent.severity, 'high'); assert.ok(absent.fixTask);
  assert.ok(!findings.some(f => f.id === 'codex_preflight_blocked'));
  const outage = findings.find(f => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'codex'); assert.equal(outage.severity, 'high');
  assert.deepEqual(outage.evidence, ['3件すべて失敗', '最初 2026-09-09T10:00:00Z', '最後 2026-09-09T10:02:00Z', 'WSL ディストリが見つかりませんでした(3件)']);
});
test('quota-sweep:codex は失敗の後に exhausted(トークン消費)が1件あれば全滅にしない', () => {
  const dir = home();
  const failed = ['2026-09-09T08:48:58.750Z', '2026-09-09T09:04:00.145Z', '2026-09-09T10:33:57.577Z', '2026-09-09T10:48:57.518Z']
    .map(t => ({ t, provider: 'quota-sweep:codex', model: 'codex', in: 0, out: 0, tokens: 0, status: 'failed' }));
  const progressed = { t: '2026-09-09T11:55:43.783Z', provider: 'quota-sweep:codex', model: 'codex', in: 1126575, out: 10422, tokens: 1136997, status: 'exhausted' };
  write(dir, 'executor-usage.jsonl', [...failed, progressed].map(row).join(''));
  assert.equal(quotaSweepProgressRow(progressed), true);
  assert.equal(quotaSweepProgressRow(failed[0]), false);
  assert.deepEqual(collectFindings({ home: dir, now: NOW }).filter(f => f.id === 'lane_outage_unrepaired'), []);
  // 対照群: 走った行が無ければ同じ4件で全滅を出す（キーが増えても検出は鈍らない）。
  write(dir, 'executor-usage.jsonl', failed.map(row).join(''));
  const outage = collectFindings({ home: dir, now: NOW }).find(f => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'quota-sweep:codex'); assert.equal(outage.severity, 'high');
});
test('quota-sweep:claude は failed でも入出力があれば部分進捗として low で可視化する', () => {
  const dir = home();
  const rows = [
    { t: '2026-09-09T10:02:00Z', provider: 'quota-sweep:claude', status: 'failed', in: 62, out: 19609, reason: '終了処理に失敗' },
    { t: '2026-09-09T10:00:00Z', provider: 'quota-sweep:claude', status: 'failed', in: 172, out: 35469, reason: '終了処理に失敗' },
    { t: '2026-09-09T10:01:00Z', provider: 'quota-sweep:claude', status: 'failed', in: 1, out: 0, reason: '後処理に失敗' }
  ];
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  assert.ok(rows.every(quotaSweepPartialProgressRow));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some(f => f.id === 'lane_outage_unrepaired'), false);
  const partial = findings.find(f => f.id === 'quota_sweep_failed_after_progress');
  assert.equal(partial?.severity, 'low');
  assert.equal(partial?.provider, 'quota-sweep:claude');
  assert.equal(partial?.fixTask, undefined);
  assert.deepEqual(partial?.evidence.slice(0, 3), ['3件', '最初 2026-09-09T10:00:00Z', '最後 2026-09-09T10:02:00Z']);
});
test('quota-sweep:claude の failed 3件が入出力ゼロなら従来どおり high の全滅にする', () => {
  const dir = home();
  const rows = [0, 1, 2].map(i => ({ t: `2026-09-09T10:0${i}:00Z`, provider: 'quota-sweep:claude', status: 'failed', in: 0, out: 0, reason: '子処理に失敗' }));
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  assert.ok(rows.every(item => !quotaSweepPartialProgressRow(item)));
  const findings = collectFindings({ home: dir, now: NOW });
  const outage = findings.find(f => f.id === 'lane_outage_unrepaired');
  assert.equal(outage?.provider, 'quota-sweep:claude');
  assert.equal(outage?.severity, 'high');
  assert.equal(findings.some(f => f.id === 'quota_sweep_failed_after_progress'), false);
});
test('quota-sweep の失敗行は reason を証跡に出す（no_output と誤診しない）', () => {
  const dir = home();
  const reason = "codex child exit=1 stop=failed: EPERM: operation not permitted, open '.git'";
  const rows = [0, 1, 2].map(i => ({ t: `2026-09-09T10:0${i}:00Z`, provider: 'quota-sweep:codex', model: 'codex', in: 0, out: 0, tokens: 0, status: 'failed', reason, failureKey: 'child-1' }));
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  const outage = collectFindings({ home: dir, now: NOW }).find(f => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'quota-sweep:codex');
  assert.ok(outage.evidence.some(e => /EPERM/.test(e)), outage.evidence.join(' / '));
  assert.ok(!outage.evidence.some(e => /no_output/.test(e)));
});
test('quota-sweep の正常停止（deadline/ceiling 等）は全滅判定にも cooldown 表示にも入れない', () => {
  const dir = home();
  const rows = [0, 1, 2].map(i => ({ t: `2026-09-09T10:0${i}:00Z`, provider: 'quota-sweep:claude', model: 'sonnet', in: 0, out: 0, tokens: 0, status: 'deadline', reason: '利用窓の一時的な取得失敗' }));
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.deepEqual(findings.filter(f => f.id === 'lane_outage_unrepaired'), []);
  assert.deepEqual(findings.filter(f => f.id === 'provider_cooldown_skipped'), []);
});
test('quota-sweep の全滅は failed だけを分母に数え、正常停止行は混ぜない', () => {
  const dir = home();
  const failed = [0, 1, 2].map(i => ({ t: `2026-09-09T10:0${i}:00Z`, provider: 'quota-sweep:claude', in: 0, out: 0, tokens: 0, status: 'failed', reason: '利用窓情報が不足または不正: [] (HTTP 429)' }));
  const benign = { t: '2026-09-09T10:03:00Z', provider: 'quota-sweep:claude', in: 0, out: 0, tokens: 0, status: 'deadline' };
  write(dir, 'executor-usage.jsonl', [...failed, benign].map(row).join(''));
  const outage = collectFindings({ home: dir, now: NOW }).find(f => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'quota-sweep:claude');
  assert.equal(outage.evidence[0], '3件すべて失敗');
  assert.ok(outage.evidence.some(e => /HTTP 429/.test(e)));
});
test('全レーンの未修理全滅は provider ごとに集計し集計窓外を除く', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', ['gemini', 'qwen'].flatMap(provider => Array.from({length:3}, (_,i) => row({t:`2026-09-09T10:0${i}:00Z`,provider,status:'error',out:5,stderrTail:'HTTP 402'}))).join('') + row({t:'2020-01-01T00:00:00Z',provider:'gemini',status:'ok',out:10}));
  assert.deepEqual(collectFindings({home:dir,now:NOW}).filter(f=>f.id==='lane_outage_unrepaired').map(f=>f.provider), ['gemini','qwen']);
});
test('失敗2件だけまたは失敗2件と成功1件では未修理全滅を出さない', () => {
  const dir = home();
  const failed = [0,1].map(i=>({t:`2026-09-09T10:0${i}:00Z`,provider:'gemini',status:'error',out:0}));
  for (const success of [null, {status:'ok'}, {status:0}, {status:'0'}, {ok:true}]) {
    write(dir,'executor-usage.jsonl', [...failed,...(success?[{t:'2026-09-09T10:02:00Z',provider:'gemini',out:10,...success}]:[])].map(row).join(''));
    assert.ok(!collectFindings({home:dir,now:NOW}).some(f=>f.id==='lane_outage_unrepaired'));
  }
});

const ENVIRONMENT_FAILURES = [
  ['codex_lane_unavailable', { launched: false, status: 3, stderrTail: 'WSL ディストリが見つかりませんでした' }],
  ['codex_spawn_failed', { launched: true, status: 'error', exitCode: null, stderrTail: 'spawn codex ENOENT' }],
  ['codex_auth_failed', { status: 1, stderrTail: '401 Unauthorized: Missing bearer or basic authentication in header' }],
];

for (const [id, failure] of ENVIRONMENT_FAILURES) {
  test(`${id}: 失敗3件の後に codex の成功1件があれば出さない`, () => {
    const dir = home();
    const failed = [2, 0, 1].map(i => ({ t: `2026-09-09T10:0${i}:00Z`, provider: 'codex', out: 0, ...failure }));
    // 成功を先頭に書き、ファイル順ではなく時刻で判断することも確認する。
    write(dir, 'executor-usage.jsonl', [{ t: '2026-09-09T10:03:00Z', provider: 'codex', status: '0', out: 10 }, ...failed].map(row).join(''));
    const findings = collectFindings({ home: dir, now: NOW });
    assert.equal(findings.some(f => f.id === id), false);
    assert.equal(findings.some(f => f.id === 'lane_outage_unrepaired'), false);
  });

  test(`${id}: 成功1件の後に失敗3件があれば high で出る`, () => {
    const dir = home();
    const failed = [2, 0, 1].map(i => ({ t: `2026-09-09T10:0${i}:00Z`, provider: 'codex', out: 0, ...failure }));
    write(dir, 'executor-usage.jsonl', [...failed, { t: '2026-09-09T09:59:00Z', provider: 'codex', status: 'ok', out: 10 }].map(row).join(''));
    const finding = collectFindings({ home: dir, now: NOW }).find(f => f.id === id);
    assert.equal(finding?.severity, 'high');
    assert.equal(finding.evidence[0], '3件');
  });

  test(`${id}: 同時刻の成功・別 provider の成功・出力ゼロ・失敗状態は修復扱いしない`, () => {
    const dir = home();
    write(dir, 'executor-usage.jsonl', [
      { t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, ...failure },
      { t: '2026-09-09T10:00:00Z', provider: 'codex', status: 0, out: 10 },
      { t: '2026-09-09T10:01:00Z', provider: 'fallback', status: 0, out: 10 },
      { t: '2026-09-09T10:02:00Z', provider: 'codex', status: 0, out: 0 },
      { t: '2026-09-09T10:03:00Z', provider: 'codex', status: 1, out: 10 },
    ].map(row).join(''));
    assert.equal(collectFindings({ home: dir, now: NOW }).find(f => f.id === id)?.severity, 'high');
  });
}

test('環境故障は種類ごとの最後の失敗時刻で修復を判定する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [
    { t: '2026-09-09T10:00:00Z', provider: 'codex', out: 0, ...ENVIRONMENT_FAILURES[0][1] },
    { t: '2026-09-09T10:01:00Z', provider: 'codex', status: 0, out: 10 },
    { t: '2026-09-09T10:02:00Z', provider: 'codex', out: 0, ...ENVIRONMENT_FAILURES[2][1] },
  ].map(row).join(''));
  assert.deepEqual(collectFindings({ home: dir, now: NOW }).map(f => f.id), ['codex_auth_failed']);
});

// 2026-10-13 診断: glm の「3件すべて失敗」は 1 リクエストの再試行(attempt 0/1/2)で、
// 実体は z.ai Coding Plan の週次/月次上限到達(HTTP 429 / error.code 1310)。
// レーンの故障ではないので high の修理タスクとして起票してはならない。
const GLM_LIMIT_ROWS = [0, 1, 2].map((i) => ({
  t: `2026-09-09T10:25:1${i}.083Z`, provider: 'glm', model: 'glm-5.3',
  in: 0, out: 0, secs: 1.7, status: 'http_429', attempt: i, failover: false,
}));

test('isQuotaLimitedRow は上限/レート制限の status だけを true にする', () => {
  for (const status of ['http_429', 'http_402', 'HTTP_429', 'http429']) assert.equal(isQuotaLimitedRow({ status }), true, status);
  for (const status of ['http_500', 'http_401', 'error', 'ok', '0', '']) assert.equal(isQuotaLimitedRow({ status }), false, status);
  assert.equal(isQuotaLimitedRow({}), false);
  assert.equal(isQuotaLimitedRow(null), false);
  assert.equal(isQuotaLimitedRow(), false);
});

test('上限/レート制限だけで全滅したレーンは lane_outage_unrepaired ではなく low の可視化にする', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', GLM_LIMIT_ROWS.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired'), false);
  const limit = findings.find((f) => f.id === 'provider_usage_limit');
  assert.equal(limit.provider, 'glm');
  assert.equal(limit.severity, 'low');
  // low には fixTask を付けない＝upsertFixTasks (high/medium のみ) が起票しない。
  assert.equal(limit.fixTask, undefined);
  assert.equal(limit.evidence[0], '3件すべて失敗');
  // 証拠は catch-all の no_output ではなく、台帳に書かれた失敗の種類をそのまま出す
  // (「no_output(3件)」では上限到達が原因不明の故障に見える。2026-10-13 診断)。
  assert.equal(limit.evidence[1], 'quota_limited(3件)');
});

// 2026-10-19 実測: fallback の「直近3件すべて失敗」は、gemini が応答を返した(chain outcome=ok)が
// 作業ツリーを1行も変えなかった行だった。バックエンドは動いており、レーン障害ではない。
// codex-do が付ける reason:'empty_diff' で識別し、high の未修理全滅として起票しない。
test('fallback の空diff昇格行はレーン全滅ではなく low の可視化にする', () => {
  const dir = home();
  const emptyDiffRows = [
    { t: '2026-09-09T09:00:00Z', provider: 'fallback', model: 'gemini-cli/gemini-3.7-flash', status: 'error', out: 623, reason: 'empty_diff', stderrTail: 'YOLO mode is enabled.', chain: [{ backend: 'gemini-cli', status: 0, out: 623, outcome: 'ok' }] },
    { t: '2026-09-09T10:00:00Z', provider: 'fallback', model: 'gemini-cli/gemini-3.7-flash', status: 'error', out: 258, reason: 'empty_diff', stderrTail: 'Ripgrep is not available.', chain: [{ backend: 'gemini-cli', status: 0, out: 258, outcome: 'ok' }] },
    { t: '2026-09-09T11:00:00Z', provider: 'fallback', model: 'gemini-cli/gemini-3.7-flash', status: 'error', out: 81, reason: 'empty_diff', chain: [{ backend: 'gemini-cli', status: 0, out: 81, outcome: 'ok' }] },
  ];
  write(dir, 'executor-usage.jsonl', emptyDiffRows.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired'), false);
  const visible = findings.find((f) => f.id === 'fallback_empty_diff_escalation');
  assert.equal(visible.provider, 'fallback');
  assert.equal(visible.severity, 'low');
  assert.equal(visible.fixTask, undefined);
  assert.equal(visible.evidence[0], '3件すべて空diff');
});

test('chain が ok でない fallback 失敗行は従来どおりレーン全滅として起票する', () => {
  const dir = home();
  const failed = [
    { t: '2026-09-09T09:00:00Z', provider: 'fallback', status: 'error', out: 0, reason: 'empty_diff', chain: [{ backend: 'gemini-cli', status: 1, outcome: 'failed' }] },
    { t: '2026-09-09T10:00:00Z', provider: 'fallback', status: 'error', out: 0, chain: [{ backend: 'gemini-cli', status: 1, outcome: 'failed' }] },
    { t: '2026-09-09T11:00:00Z', provider: 'fallback', status: 'error', out: 0, chain: [{ backend: 'gemini-cli', status: 1, outcome: 'failed' }] },
  ];
  write(dir, 'executor-usage.jsonl', failed.map(row).join(''));
  assert.equal(isEmptyDiffEscalationRow(failed[0]), false);
  const outage = collectFindings({ home: dir, now: NOW }).find((f) => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'fallback');
  assert.equal(outage.severity, 'high');
});

test('上限行に 1 件でも上限以外の失敗が混ざれば従来どおり high の未修理全滅にする', () => {
  const dir = home();
  const mixed = [...GLM_LIMIT_ROWS.slice(0, 2), { t: '2026-09-09T10:25:13.050Z', provider: 'glm', out: 0, status: 'error' }];
  write(dir, 'executor-usage.jsonl', mixed.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'provider_usage_limit'), false);
  const outage = findings.find((f) => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'glm');
  assert.equal(outage.severity, 'high');
});

test('上限行が2件だけなら 3件閾値に届かずどの finding も出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', GLM_LIMIT_ROWS.slice(0, 2).map(row).join(''));
  const ids = collectFindings({ home: dir, now: NOW }).map((f) => f.id);
  assert.equal(ids.includes('lane_outage_unrepaired'), false);
  assert.equal(ids.includes('provider_usage_limit'), false);
});

// 2026-10-13 実測（~/.claude/executor-usage.jsonl の glm 11件）: cooldown 5件 + http_429 6件。
// cooldown 行は cheap-code が「上限中なのでリクエストを投げなかった」記録で、失敗ではない。
// これを分母に入れていたため、上限到達の実体が high の未修理全滅（＝毎晩の偽の修理起票）に見えていた。
const COOLDOWN_ROW = (i) => ({ t: `2026-09-09T10:2${i}:10.987Z`, provider: 'glm', model: 'glm-5.3', in: 4529, out: 0, secs: 0, ok: false, status: 'cooldown' });
const GLM_REAL_ROWS = [0, 1, 2, 3, 4].map(COOLDOWN_ROW).concat(
  [0, 1, 2, 3, 4, 5].map((i) => ({ t: `2026-09-09T10:2${i}:30.083Z`, provider: 'glm', model: 'glm-5.3', in: 0, out: 0, secs: 1.7, status: 'http_429', attempt: i % 3, failover: false })));

test('isCooldownSkippedRow は cooldown の行だけを true にする', () => {
  for (const status of ['cooldown', 'Cooldown', 'COOLDOWN']) assert.equal(isCooldownSkippedRow({ status }), true, status);
  for (const status of ['http_429', 'ok', 0, '0', 'error', '']) assert.equal(isCooldownSkippedRow({ status }), false, status);
  assert.equal(isCooldownSkippedRow({}), false);
  assert.equal(isCooldownSkippedRow(null), false);
  assert.equal(isCooldownSkippedRow(), false);
});

test('emptyOutputReason は台帳の文字列 status を no_output に潰さない', () => {
  assert.equal(emptyOutputReason({ status: 'http_429' }), 'quota_limited');
  assert.equal(emptyOutputReason({ status: 'http_402' }), 'quota_limited');
  assert.equal(emptyOutputReason({ status: 'cooldown' }), 'cooldown_skipped');
  // 数値 status(終了コード)と既存の文字列 status の扱いは変えない。
  assert.equal(emptyOutputReason({ status: 3 }), 'exit_3');
  assert.equal(emptyOutputReason({ status: 'error' }), 'spawn_failed');
  // status:"ok" は API 呼出が成功したことを示す。no_output にしてはならない
  // (2026-10-30〜11-01 実測: gemini プローブが out=0 でも HTTP 応答は正常)。
  assert.equal(emptyOutputReason({ status: 'ok', out: 0 }), 'ok');
});

test('cooldown 行を分母から外し、上限到達の glm を high の未修理全滅にしない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', GLM_REAL_ROWS.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired'), false);
  const limit = findings.find((f) => f.id === 'provider_usage_limit');
  assert.equal(limit.provider, 'glm');
  assert.equal(limit.severity, 'low');
  assert.equal(limit.fixTask, undefined);
  // 分母は実際に投げた6件(cooldown 2件は未試行なので数えない)。
  assert.equal(limit.evidence[0], '6件すべて失敗');
  assert.equal(limit.evidence[1], 'quota_limited(6件)');
});

test('cooldown だけで埋まった窓は可視化だけ残し high の起票にしない', () => {
  const dir = home();
  const until = NOW.getTime() + 3_600_000;
  write(dir, 'provider-cooldown.json', { glm: { until, reason: 'lane_doctor_usage_limit', at: NOW.getTime() } });
  write(dir, 'executor-usage.jsonl', [0, 1, 2].map(COOLDOWN_ROW).map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired'), false);
  const skippedFinding = findings.find((f) => f.id === 'provider_cooldown_skipped');
  assert.equal(skippedFinding.provider, 'glm');
  assert.equal(skippedFinding.severity, 'low');
  assert.equal(skippedFinding.fixTask, undefined);
  assert.equal(skippedFinding.evidence[0], '3件すべて cooldown');
  assert.equal(skippedFinding.evidence[3], 'cooldown lane_doctor_usage_limit / until 2026-09-09T13:00:00.000Z');
});

const SKIPPED_ROW = (i, provider = 'deepseek') => ({ t: `2026-09-09T10:2${i}:10.987Z`, provider: 'skipped', category: 'unrouted', model: 'none', status: 'no-cheap-executor', reason: `cheap-code/${provider} exit 3` });

test('残高切れ cooldown 中に積まれた skipped(cheap-code exit 3) は全滅の high にしない', () => {
  const dir = home();
  write(dir, 'provider-cooldown.json', { deepseek: { until: NOW.getTime() + 3_600_000, reason: 'http_402' } });
  write(dir, 'executor-usage.jsonl', [0, 1, 2, 3].map((i) => SKIPPED_ROW(i)).map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired'), false);
  assert.equal(findings.find((f) => f.id === 'provider_cooldown_skipped').severity, 'low');
  assert.equal(findings.find((f) => f.id === 'provider_balance_exhausted').evidence[0], 'provider deepseek');
});

test('cooldown が切れた後の skipped(exit 3) や cooldown の無い provider は high の未修理全滅のまま', () => {
  const dir = home();
  // deepseek の cooldown は行より前に切れている。glm は cooldown 記録なし。
  write(dir, 'provider-cooldown.json', { deepseek: { until: Date.parse('2026-09-09T09:00:00Z'), reason: 'http_402' } });
  write(dir, 'executor-usage.jsonl', [0, 1].map((i) => SKIPPED_ROW(i)).concat([SKIPPED_ROW(2, 'glm')]).map(row).join(''));
  const outage = collectFindings({ home: dir, now: NOW }).find((f) => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.severity, 'high');
  assert.equal(outage.evidence[0], '3件すべて失敗');
});

const CODEX_DO_SKIPPED = (min, code) => ({ t: `2026-09-09T10:${min}:10.000Z`, provider: 'skipped', category: 'unrouted', model: 'none', status: 'no-cheap-executor', reason: `codex-do exit ${code}` });
const CODEX_OK = (min) => ({ t: `2026-09-09T10:${min}:10.000Z`, provider: 'codex', model: 'codex-cli/default', in: 100, out: 120, status: 'ok', launched: true, exitCode: 0 });

test('codex が後で成功している skipped(codex-do exit N) は全滅の high にも cooldown の low にもしない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [CODEX_DO_SKIPPED(10, 3), CODEX_DO_SKIPPED(11, 1), CODEX_DO_SKIPPED(12, 124), CODEX_OK(20)].map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.provider === 'skipped'), false);
});

test('codex の成功より後の skipped(codex-do exit N) が3件以上なら high の未修理全滅のまま', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [CODEX_OK(10), CODEX_DO_SKIPPED(20, 3), CODEX_DO_SKIPPED(21, 1), CODEX_DO_SKIPPED(22, 124)].map(row).join(''));
  const outage = collectFindings({ home: dir, now: NOW }).find((f) => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'skipped');
  assert.equal(outage.evidence[0], '3件すべて失敗');
});

test('status が数値 402 の旧形式行(http_ 接頭辞なし)も残高切れとして扱い high にしない', () => {
  const dir = home();
  const rows = [0, 1, 2].map((i) => ({ t: `2026-09-09T10:2${i}:10.987Z`, provider: 'deepseek', model: 'deepseek-flash', in: 3932, out: 22, secs: 3.1, ok: false, status: 402 }));
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired'), false);
  assert.equal(findings.find((f) => f.id === 'provider_usage_limit').provider, 'deepseek');
});

test('cooldown 行が混ざっても上限以外の失敗があれば high の未修理全滅のままにする', () => {
  const dir = home();
  const rows = [0, 1].map(COOLDOWN_ROW).concat(
    [0, 1, 2].map((i) => ({ t: `2026-09-09T10:2${i}:40.000Z`, provider: 'glm', out: 0, status: 'error' })));
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'provider_usage_limit'), false);
  const outage = findings.find((f) => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.severity, 'high');
  assert.equal(outage.evidence[0], '3件すべて失敗');
  assert.ok(outage.evidence.includes('cooldown スキップ 2件'));
  assert.ok(outage.fixTask);
});

test('cooldown 行しか無い窓で未試行が3件未満なら finding を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [0, 1].map(COOLDOWN_ROW).map(row).join(''));
  const ids = collectFindings({ home: dir, now: NOW }).map((f) => f.id);
  assert.equal(ids.includes('provider_cooldown_skipped'), false);
  assert.equal(ids.includes('lane_outage_unrepaired'), false);
});

test('低成果は実際に秒数を使ったバックエンドへ帰属する（chain の timeout 秒数を末尾へ押し付けない）', () => {
  const rows = [
    { provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash', secs: 6153, out: 0, status: 'timeout',
      chain: [
        { backend: 'gemini-cli', model: 'gemini-3.7-flash', secs: 4953, out: 0, outcome: 'timeout' },
        { backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', secs: 600, out: 0, outcome: 'timeout' }] }, // 過去ログの旧名を保持して履歴集計を検証。
    { provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash', secs: 1425, out: 98, status: 'ok',
      chain: [
        { backend: 'gemini-cli', model: 'gemini-3.7-flash', secs: 637, out: 1149, outcome: 'timeout' },
        { backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', secs: 187, out: 98, outcome: 'ok' }] }, // 過去ログの旧名を保持して履歴集計を検証。
  ];
  assert.equal(lowYieldBackends(rows).size, 0);
});

test('低成果の帰属先は実際に長時間だったバックエンドになる', () => {
  const slow = (secs) => ({ provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash', secs, out: 5,
    chain: [{ backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', secs, out: 5, outcome: 'no_changes' }] }); // 過去ログの旧名を保持して履歴集計を検証。
  const counts = lowYieldBackends([slow(1200), slow(1300), { provider: 'codex', model: 'gpt-5', secs: 5000, out: 0 }]);
  assert.equal(counts.get('deepseek-v4-flash'), 2); // 過去ログの旧名を保持して履歴集計を検証。
  assert.equal(counts.size, 1);
});

test('chain を持たない旧形式の fallback 行は行そのままで判定する', () => {
  const counts = lowYieldBackends([{ provider: 'fallback', model: 'gemini-cli', secs: 1000, out: 50 }]);
  assert.equal(counts.get('gemini-cli'), 1);
});

test('低成果の chain 行だけでは fallback_low_yield を起票しない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [
    { t: '2026-09-09T10:00:00Z', provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash', secs: 1425, out: 98,
      chain: [{ backend: 'gemini-cli', model: 'gemini-3.7-flash', secs: 637, out: 1149, outcome: 'timeout' },
        { backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', secs: 187, out: 98, outcome: 'ok' }] }, // 過去ログの旧名を保持して履歴集計を検証。
    { t: '2026-09-09T10:30:00Z', provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash', secs: 953, out: 102,
      chain: [{ backend: 'gemini-cli', model: 'gemini-3.7-flash', secs: 846, out: 2289, outcome: 'timeout' },
        { backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', secs: 106, out: 102, outcome: 'ok' }] }, // 過去ログの旧名を保持して履歴集計を検証。
  ].map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.filter((f) => f.id === 'fallback_low_yield').length, 0);
});

// 孫プロセス対策(#1260)→kill 順序修正(2026-11-04)で基準時刻が動くため、配備後の行は基準からの相対時刻で作る。
const AFTER_TIMEOUT_BASELINE = (offsetSecs) => new Date(Date.parse(TIMEOUT_KILL_FIX_MERGED_AT) + offsetSecs * 1000).toISOString();
const TIMEOUT_BASELINE_NOW = (offsetSecs) => new Date(Date.parse(TIMEOUT_KILL_FIX_MERGED_AT) + offsetSecs * 1000);

test('孫プロセス対策(#1260)以降の timeout が上限を超えたら夜間に high で検出する', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({
    t: AFTER_TIMEOUT_BASELINE(3600), provider: 'fallback', status: 'timeout', secs: 1800,
    chain: [{ backend: 'gemini-cli', outcome: 'timeout', secs: 1500 }, { backend: 'cheap-code:deepseek', outcome: 'ok', secs: 300 }],
  }));
  const findings = collectFindings({ home: dir, now: TIMEOUT_BASELINE_NOW(7200), codexUsedPercent: null });
  const finding = findings.find((f) => f.id === 'timeout_waste_exceeds_cap');
  assert.equal(finding?.severity, 'high');
  assert.deepEqual(finding.evidence, ['1件', '最大試行 1500秒', '上限 900秒', '超過: gemini-cli フォールバック 1500秒/予算900秒']);
});

test('孫プロセス対策(#1260)以降の timeout が上限内なら timeout_waste_exceeds_cap を出さない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', row({
    t: AFTER_TIMEOUT_BASELINE(1800), provider: 'codex', status: 'timeout', secs: 600.502, exitCode: 124,
  }));
  const findings = collectFindings({ home: dir, now: TIMEOUT_BASELINE_NOW(7200), codexUsedPercent: null });
  assert.equal(findings.find((f) => f.id === 'timeout_waste_exceeds_cap'), undefined);
});

// 2026-11-04 実測の回帰: 予算210秒の主経路が 226.786 秒（sync taskkill の待ち＋猶予）。締切+猶予+許容を
// 超えたら high で起票し、kill を非同期化した後の 215 秒級は起票しない。
test('締切後の kill 猶予ぶんの超過は起票せず、それを超えたら起票する', () => {
  const within = home();
  write(within, 'executor-usage.jsonl', row({ t: AFTER_TIMEOUT_BASELINE(600), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', status: 'timeout', secs: 215.2, timeoutSecs: 210 }));
  const withinFindings = collectFindings({ home: within, now: TIMEOUT_BASELINE_NOW(7200), codexUsedPercent: null });
  assert.equal(withinFindings.find((f) => f.id === 'timeout_waste_exceeds_cap'), undefined);

  const over = home();
  write(over, 'executor-usage.jsonl', row({ t: AFTER_TIMEOUT_BASELINE(600), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', status: 'timeout', secs: 226.786, timeoutSecs: 210 }));
  const overFindings = collectFindings({ home: over, now: TIMEOUT_BASELINE_NOW(7200), codexUsedPercent: null });
  const finding = overFindings.find((f) => f.id === 'timeout_waste_exceeds_cap');
  assert.equal(finding?.severity, 'high');
  assert.ok(finding.evidence.includes('超過: codex(codex-cli/gpt-5.6-sol) 主経路 227秒/予算210秒'), finding.evidence.join('/'));
});

test('timeoutWasteSummary は上限内でも配備後の timeout を report に残す（再発時の効果判定用）', () => {
  const summary = timeoutWasteSummary([
    { t: AFTER_TIMEOUT_BASELINE(600), provider: 'fallback', status: 'timeout', secs: 1800, chain: [{ backend: 'gemini-cli', outcome: 'timeout', secs: 900 }, { backend: 'cheap-code:deepseek', outcome: 'timeout', secs: 899 }] },
    { t: AFTER_TIMEOUT_BASELINE(1800), provider: 'codex', status: 'timeout', secs: 600.502, exitCode: 124 },
  ]);
  assert.equal(summary.verdict, 'waste-within-cap');
  assert.equal(summary.postDeployTimeoutRows, 2);
  assert.equal(summary.overCapRows, 0);
  assert.equal(summary.maxAttemptSecs, 900);
  assert.equal(summary.lastPostDeployTimeoutAt, new Date(Date.parse(AFTER_TIMEOUT_BASELINE(1800))).toISOString());
});

test('policyStallAttempts は chain 試行ごとに拒否痕跡を抽出し outcome を引き継ぐ', () => {
  const rows = [
    { t: '2026-10-22T00:00:00Z', provider: 'fallback', chain: [
      { backend: 'gemini-cli', model: 'gemini-3.7-flash', secs: 305.2, out: 120, budgetSecs: 600, stderrTail: 'Tool execution denied by policy. Tool execution denied by policy.', outcome: 'blocked' },
      { backend: 'cheap-code:deepseek', secs: 40, out: 900, stderrTail: 'ok', outcome: 'ok' },
    ] },
    { t: '2026-10-22T01:00:00Z', provider: 'gemini', secs: 12, out: 50, stderrTail: 'no denial here' },
  ];
  const attempts = policyStallAttempts(rows);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].backend, 'gemini-cli');
  assert.equal(attempts[0].outcome, 'blocked');
  assert.equal(attempts[0].denials, 2);
  assert.equal(attempts[0].budgetSecs, 600);
});

test('#1436 以降で打ち切られずに300秒以上消費した policy 停滞を起票し、打ち切り済み・修正前は起票しない', () => {
  const stall = (t, outcome, secs, budgetSecs = 600) => row({ t, provider: 'fallback', chain: [{ backend: 'gemini-cli', secs, out: 200, budgetSecs, stderrTail: 'Tool execution denied by policy. Tool execution denied by policy. Tool execution denied by policy.', outcome }] });
  const unaborted = home();
  write(unaborted, 'executor-usage.jsonl', stall('2026-11-03T03:00:00Z', 'ok', 880));
  const found = collectFindings({ home: unaborted, now: new Date('2026-11-03T12:00:00Z'), codexUsedPercent: null });
  const finding = found.find((item) => item.id === 'policy_stall_not_aborted');
  assert.ok(finding, `起票されるべき: ${JSON.stringify(found.map((f) => f.id))}`);
  assert.match(finding.evidence.join(' '), /1件.*最大 880秒/);

  const aborted = home();
  write(aborted, 'executor-usage.jsonl', stall('2026-11-03T03:00:00Z', 'blocked', 301));
  assert.equal(collectFindings({ home: aborted, now: new Date('2026-11-03T12:00:00Z'), codexUsedPercent: null }).some((item) => item.id === 'policy_stall_not_aborted'), false);

  // #1436 マージ前の実測行（2026-11-02T19:27:12Z gemini-cli 301秒/予算300秒 out0 timeout）は、
  // 締切タイマーが周期判定より先に発火していた時点のものなので「未修理」に数えない。
  // ここを #1059 起点のままにすると、修正後もこの過去行だけで毎晩起票され続ける。
  const preFix = home();
  write(preFix, 'executor-usage.jsonl', stall('2026-11-02T19:27:12.742Z', 'timeout', 300.353, 300));
  assert.equal(collectFindings({ home: preFix, now: new Date('2026-11-03T12:00:00Z'), codexUsedPercent: null }).some((item) => item.id === 'policy_stall_not_aborted'), false);
});

test('出力400字以上で進捗のあった policy 拒否つき試行は打ち切り対象外なので起票しない（2026-10-26 実測 out620/776/924 の偽陽性）', () => {
  const at = (out) => {
    const dir = home();
    write(dir, 'executor-usage.jsonl', row({ t: '2026-11-03T09:01:52.687Z', provider: 'fallback', chain: [{ backend: 'gemini-cli', secs: 526, out, budgetSecs: 600, stderrTail: 'Tool execution denied by policy. Tool execution denied by policy. Tool execution denied by policy.', outcome: 'ok' }] }));
    return collectFindings({ home: dir, now: new Date('2026-11-03T12:00:00Z'), codexUsedPercent: null }).some((item) => item.id === 'policy_stall_not_aborted');
  };
  assert.equal(at(776), false);
  assert.equal(at(400), false, '境界: 400字ちょうどは codex-do も打ち切らない');
  assert.equal(at(399), true);
});

test('拒否が3回未満の停滞は打ち切り条件を満たさないので起票せず、chain の実測 policyDenials/outChars を優先する（2026-10-26 09:04 gemini 600秒 out0 拒否1回の偽陽性）', () => {
  const at = (chain) => {
    const dir = home();
    write(dir, 'executor-usage.jsonl', row({ t: '2026-11-03T09:04:57.085Z', provider: 'fallback', chain: [{ backend: 'gemini-cli', secs: 600, out: 0, budgetSecs: 600, outcome: 'timeout', ...chain }] }));
    return collectFindings({ home: dir, now: new Date('2026-11-03T12:00:00Z'), codexUsedPercent: null }).some((item) => item.id === 'policy_stall_not_aborted');
  };
  const one = 'Error executing tool run_shell_command: Tool execution denied by policy.';
  assert.equal(at({ stderrTail: one }), false, 'tail に拒否1回だけなら未発火の証拠にならない');
  assert.equal(at({ stderrTail: one, policyDenials: 5 }), true, '実測の拒否回数が3以上なら起票');
  assert.equal(at({ stderrTail: one, policyDenials: 5, outChars: 400 }), false, '実測出力400字以上は進捗あり');
  assert.equal(at({ stderrTail: one, policyDenials: 5, outChars: 10, out: 900 }), true, 'out はトークン概算なので outChars があればそちらで判定');
});

test('policy 停滞の起票境界は #1436 のマージ時刻で、その前後で判定が分かれる', () => {
  const at = (t, { secs = 601, budgetSecs = 600 } = {}) => {
    const dir = home();
    write(dir, 'executor-usage.jsonl', row({ t, provider: 'fallback', chain: [{ backend: 'gemini-cli', secs, out: 0, budgetSecs, stderrTail: 'Tool execution denied by policy. Tool execution denied by policy. Tool execution denied by policy.', outcome: 'timeout' }] }));
    return collectFindings({ home: dir, now: new Date('2026-11-03T12:00:00Z'), codexUsedPercent: null }).some((item) => item.id === 'policy_stall_not_aborted');
  };
  assert.equal(at('2026-11-02T19:39:03Z'), false, 'マージ1秒前は対象外');
  assert.equal(at('2026-11-02T19:39:04Z'), true, 'マージ時刻ちょうどは対象');
  // 実測の 300秒予算行（締切タイマーが周期判定より先に発火していた）は #1436 前なので対象外。
  assert.equal(at('2026-11-02T10:09:43.712Z', { secs: 300.741, budgetSecs: 300 }), false, '#1436 前の 300秒予算の未打ち切りは回帰に数えない');
  assert.equal(at('2026-11-02T19:27:12.742Z', { secs: 300.353, budgetSecs: 300 }), false, '最終の修正前実測行も対象外');
  assert.equal(at('2026-11-02T20:09:43.712Z', { secs: 300.741, budgetSecs: 300 }), true, '#1436 後に同じ形が出たら起票する（検出を弱めない）');
  assert.equal(POLICY_STALL_SINCE, '2026-11-02T19:39:04Z');
});

test('新名 Flash も過去ログと同様に低成果バックエンドとして集計する', () => {
  const counts = lowYieldBackends([{ provider: 'fallback', model: 'cheap-code:deepseek/deepseek-flash',
    chain: [{ backend: 'cheap-code:deepseek', model: 'deepseek-flash', secs: 1000, out: 5, outcome: 'no_changes' }] }]);
  assert.equal(counts.get('deepseek-flash'), 1);
});

test('低成果に outcome:ok の成功試行を数えない（実例1: chain outcome:ok, secs:1058, out:175）', () => {
  const counts = lowYieldBackends([{
    provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash',
    chain: [{ backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', out: 175, secs: 1058, outcome: 'ok', status: 0, timedOut: false }],
  }]);
  assert.equal(counts.size, 0, '成功試行を低成果に数えてはいけない');
});

test('低成果に timedOut:true のタイムアウト試行を数えない（実例2: chain timedOut, secs:1500, out:0）', () => {
  const counts = lowYieldBackends([{
    provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash',
    chain: [{ backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', out: 0, secs: 1500, status: 124, timedOut: true, outcome: 'blocked' }],
  }]);
  assert.equal(counts.size, 0, 'タイムアウト試行を低成果に数えてはいけない');
});

test('低成果に outcome:no_changes の長時間無成果試行は数え続ける（実例3: chain secs:1200, out:100）', () => {
  const counts = lowYieldBackends([{
    provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash',
    chain: [{ backend: 'cheap-code:deepseek', model: 'deepseek-v4-flash', out: 100, secs: 1200, outcome: 'no_changes', status: 0, timedOut: false }],
  }]);
  assert.equal(counts.get('deepseek-v4-flash'), 1, 'no_changes は低成果として数えるべき');
  assert.equal(counts.size, 1);
});

const CODEX_DO_SKIPPED_WITH_TAIL = (min, code, stderrTail) => ({ ...CODEX_DO_SKIPPED(min, code), stderrTail });

test('stderrTail が無人枠・クールダウンを名指しする skipped(codex-do exit N) は全滅の high にしない', () => {
  const dir = home();
  const tail = '[codex-do] backend=cheap-code:deepseek が上限/エラーで使えないため次へ';
  write(dir, 'executor-usage.jsonl', [10, 11, 12].map((min) => row(CODEX_DO_SKIPPED_WITH_TAIL(min, 1, tail))).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired'), false);
});

test('stderrTail が外部要因を示さない skipped(codex-do exit N) は high の未修理全滅のまま', () => {
  const dir = home();
  const tail = 'Error: spawn wsl ENOENT';
  write(dir, 'executor-usage.jsonl', [10, 11, 12].map((min) => row(CODEX_DO_SKIPPED_WITH_TAIL(min, 3, tail))).join(''));
  const outage = collectFindings({ home: dir, now: NOW }).find((f) => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'skipped');
});

test('stderrTail が空でも前後2hに cheap-code の cooldown/残高切れが co-occur する skipped(codex-do exit N) は high の未修理全滅にしない', () => {
  const dir = home();
  // 2026-10-28 実測の再現: deepseek HTTP402 の 24h cooldown 中に codex-do exit 3 の skipped が
  // 積まれ、stderrTail が空だった。各 skipped 行の前後2hには deepseek cooldown / kimi http_429 が在った。
  const skips = [19, 20, 22, 23].map((min) => CODEX_DO_SKIPPED(min, 3));
  const outages = [
    ...['18', '19'].map((min) => ({ t: `2026-09-09T10:${min}:10.000Z`, provider: 'deepseek', status: 'cooldown' })),
    ...['20', '21'].map((min) => ({ t: `2026-09-09T10:${min}:30.000Z`, provider: 'kimi', status: 'http_429', reason: 'HTTP429: suspended' })),
    { t: '2026-09-09T10:22:40.000Z', provider: 'deepseek', status: 'cooldown' },
    { t: '2026-09-09T10:23:50.000Z', provider: 'fallback', status: 'error', stderrTail: '[cheap-code] deepseek はクールダウン中です(2026-09-09T11:00:00Zまで)。起動を省略しました。' },
  ];
  write(dir, 'executor-usage.jsonl', skips.concat(outages).map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'skipped'), false);
});

test('cheap-code の co-occur が無ければ stderrTail 空の skipped(codex-do exit N) は高いまま', () => {
  const dir = home();
  // 前後2hに残高切れ/cooldown 行の無い窓。codex-do exit 3 が3件なら未修理全滅の high。
  write(dir, 'executor-usage.jsonl', [10, 15, 20].map((min) => row(CODEX_DO_SKIPPED(min, 3))).join(''));
  const outage = collectFindings({ home: dir, now: NOW }).find((f) => f.id === 'lane_outage_unrepaired');
  assert.equal(outage.provider, 'skipped');
  assert.equal(outage.evidence[0], '3件すべて失敗');
});

const COOLDOWN_TAIL = '[cheap-code] deepseek はクールダウン中です(2026-10-28T05:00:20.838Zまで)。起動を省略しました。';
const FALLBACK_COOLDOWN_ROW = (min, overrides = {}) => ({ t: `2026-09-09T10:${min}:10.000Z`, provider: 'fallback', model: 'cheap-code:deepseek/deepseek-flash', status: 'error', out: 0, stderrTail: COOLDOWN_TAIL,
  chain: [{ backend: 'cheap-code:deepseek', model: 'deepseek-flash', status: 3, timedOut: false, spawnFailed: false, out: 0, outcome: 'failed', stderrTail: COOLDOWN_TAIL }], ...overrides });

test('chain が cheap-code の cooldown 起動省略(exit 3)だけの fallback 行は全滅の high にしない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [10, 11, 12, 13].map((min) => row(FALLBACK_COOLDOWN_ROW(min))).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'fallback'), false);
});

test('empty_diff が付いても cooldown 起動省略だけの fallback 行は全滅の high にしない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [10, 11, 12].map((min) => row(FALLBACK_COOLDOWN_ROW(min, { reason: 'empty_diff' }))).join(''));
  assert.equal(collectFindings({ home: dir, now: NOW }).some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'fallback'), false);
});

test('chain に gemini-cli の実失敗が混ざっても stderrTail が cooldown なら外部要因として全滅の high にしない', () => {
  const dir = home();
  const gemini = { backend: 'gemini-cli', model: 'gemini-3.7-flash', status: 1, timedOut: false, spawnFailed: false, out: 0, policyDenials: 8, outcome: 'blocked' };
  write(dir, 'executor-usage.jsonl', [10, 11, 12].map((min) => row(FALLBACK_COOLDOWN_ROW(min, { chain: [gemini, ...FALLBACK_COOLDOWN_ROW(min).chain] }))).join(''));
  assert.equal(collectFindings({ home: dir, now: NOW }).some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'fallback'), false);
});

test('cooldown を名指ししない cheap-code exit 3 の fallback 行は high の全滅のまま', () => {
  const dir = home();
  const tail = 'Error: spawn wsl ENOENT';
  write(dir, 'executor-usage.jsonl', [10, 11, 12].map((min) => row(FALLBACK_COOLDOWN_ROW(min, { stderrTail: tail, chain: [{ ...FALLBACK_COOLDOWN_ROW(min).chain[0], stderrTail: tail }] }))).join(''));
  assert.ok(collectFindings({ home: dir, now: NOW }).find((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'fallback'));
});

test('cheap-code が HTTP 402 で cooldown を張った fallback 行も外部要因として全滅の high にしない', () => {
  const dir = home();
  const tail402 = '[cheap-code] deepseek は利用不可(402)。provider-cooldown.json に 2026-10-29T05:00:24.892Z まで記録しました。';
  write(dir, 'executor-usage.jsonl', [10, 11, 12].map((min) => row(FALLBACK_COOLDOWN_ROW(min, { chain: [{ ...FALLBACK_COOLDOWN_ROW(min).chain[0], stderrTail: tail402 }, ...FALLBACK_COOLDOWN_ROW(min).chain] }))).join(''));
  assert.equal(collectFindings({ home: dir, now: NOW }).some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'fallback'), false);
});

test('OpenRouter 504 server-error の fallback 行は infra_transient として全滅の high にしない', () => {
  const dir = home();
  const tail504 = '指定されたパターンのファイルが見つかりませんでした。Retrying provider attempt (0 buffered tool call(s) discarded) [kind=http, reason=server-error, statusCode=504]';
  write(dir, 'executor-usage.jsonl', [10, 11, 12].map((min) => row({
    t: `2026-09-09T10:${min}:10.000Z`, provider: 'fallback', model: 'cheap-code:deepseek/deepseek-v4-flash',
    status: 1, out: 0, secs: 120, launched: true, stderrTail: tail504,
  })).join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'fallback'), false,
    'OpenRouter 504 server-error は一時的なインフラ障害であり、レーン全滅として起票してはならない');
  // 504 は benign として扱われ、provider_usage_limit (low) に落ち着く
  assert.ok(findings.some((f) => f.id === 'provider_usage_limit' && f.provider === 'fallback') ||
    !findings.some((f) => f.severity === 'high' && f.provider === 'fallback'),
    '504 fallback 行は low の provider_usage_limit になるか、finding 自体を出さない');
});

test('status:ok out:0 の gemini プローブ行だけでは lane_outage_unrepaired を出さない', () => {
  const dir = home();
  const probeRows = [0, 1, 2, 3, 4, 5].map((i) => row({
    t: '2026-09-09T10:' + i + ':00.000Z', provider: 'gemini', model: 'gemini-3.7-flash',
    in: 7, out: 0, secs: 2.5, status: 'ok', source: 'llm-ask',
  }));
  write(dir, 'executor-usage.jsonl', probeRows.join(''));
  const findings = collectFindings({ home: dir, now: NOW });
  assert.equal(findings.some((f) => f.provider === 'gemini' && f.id === 'lane_outage_unrepaired'), false,
    'gemini のプローブ行だけでは high の全滅を出してはならない');
  assert.equal(findings.some((f) => f.provider === 'gemini'), false,
    'gemini が健全なら finding 自体を出さない');
});

test('status:ok out:0 のプローブ行に実失敗が混ざれば lane_outage_unrepaired を出す', () => {
  const dir = home();
  const probes = [0, 1, 2].map((i) => row({
    t: '2026-09-09T10:2' + i + ':00.000Z', provider: 'gemini', model: 'gemini-3.7-flash',
    in: 7, out: 0, secs: 2.5, status: 'ok', source: 'llm-ask',
  }));
  const realFailures = [4, 5, 6].map((i) => row({
    t: '2026-09-09T10:2' + i + ':00.000Z', provider: 'gemini', model: 'gemini-3.7-flash',
    in: 173, out: 0, secs: 8, status: 'error', source: 'llm-ask',
  }));
  write(dir, 'executor-usage.jsonl', probes.concat(realFailures).join(''));
  const outage = collectFindings({ home: dir, now: NOW }).find((f) => f.provider === 'gemini' && f.id === 'lane_outage_unrepaired');
  assert.ok(outage, '実失敗が3件以上あれば high severity の全滅 finding を出す');
  assert.equal(outage.severity, 'high');
  assert.equal(outage.evidence[0], '3件すべて失敗');
});

// 2026-11-03 実測: codex の「403件すべて失敗」の実体は codex_cooldown で保留(deferred)された398件
// + 上限到達(usage_limit)5件。deferred は「上限中なので投げなかった」記録(終了コード75・失敗ではない)で、
// attempts の分母に入っていたため high の lane_outage_unrepaired が起票された。
const DEFERRED_ROW = (i) => ({ t: `2026-09-09T10:1${i}:00.000Z`, provider: 'codex', model: 'codex-cli/default', status: 'deferred', reason: 'codex_cooldown', origin: 'unattended', kind: 'implement', launched: false });
const USAGE_LIMIT_ROW = (i) => ({ t: `2026-09-09T10:2${i}:30.000Z`, provider: 'codex', model: 'codex-cli/default', in: 3531, out: 0, status: 'error', exitCode: 1, launched: true, timedOut: false, secs: 32, stderrTail: TRUNCATED_USAGE_LIMIT_STDERR });

test('isDeferredSkippedRow は deferred の行だけを true にする', () => {
  for (const status of ['deferred', 'Deferred', 'DEFERRED']) assert.equal(isDeferredSkippedRow({ status }), true, status);
  for (const status of ['cooldown', 'error', 'ok', 0, '0', 75, '', undefined, null]) assert.equal(isDeferredSkippedRow({ status }), false, String(status));
  assert.equal(isDeferredSkippedRow({}), false);
  assert.equal(isDeferredSkippedRow(null), false);
  assert.equal(isDeferredSkippedRow(), false);
});

test('emptyOutputReason は deferred 行を cooldown_skipped に分類し preflight_blocked と区別する', () => {
  assert.equal(emptyOutputReason({ launched: false, status: 'deferred', reason: 'codex_cooldown' }), 'cooldown_skipped');
  // 対照: 起動前ゲートの番兵行(status が文字列)は従来どおり preflight_blocked
  assert.equal(emptyOutputReason({ launched: false, status: 'spec-missing-context' }), 'preflight_blocked');
  // 対照: 上限メッセージは従来どおり usage_limit
  assert.equal(emptyOutputReason({ launched: true, status: 'error', exitCode: 1, stderrTail: TRUNCATED_USAGE_LIMIT_STDERR }), 'usage_limit');
});

test('deferred 行だけの窓（上限中で一度も投げていない）は high の未修理全滅にしない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [0, 1, 2, 3, 4].map((i) => row(DEFERRED_ROW(i))).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const ids = findings.map((f) => f.id);
  assert.ok(!ids.includes('lane_outage_unrepaired'), JSON.stringify(ids));
  const visible = findings.find((f) => f.id === 'provider_cooldown_skipped');
  assert.ok(visible, 'cooldown 中で試行されていない事実は low で可視化する');
  assert.equal(visible.severity, 'low');
  assert.equal(visible.fixTask, undefined);
});

test('codex_cooldown の deferred 行と usage_limit 行の混在は lane_outage_unrepaired でなく low の可視化にする（2026-11-03 実測の再現）', () => {
  const dir = home();
  const rows = [0, 1, 2, 3, 4].map((i) => DEFERRED_ROW(i)).concat([5, 6, 7, 8, 9].map((i) => USAGE_LIMIT_ROW(i)));
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const ids = findings.map((f) => f.id);
  assert.ok(!ids.includes('lane_outage_unrepaired'), JSON.stringify(ids));
  assert.ok(ids.includes('codex_usage_limit'), JSON.stringify(ids));
  const visible = findings.find((f) => f.id === 'provider_usage_limit');
  assert.ok(visible, '上限/レート制限だけで全滅した事実は low で可視化する');
  assert.equal(visible.provider, 'codex');
  assert.equal(visible.severity, 'low');
  assert.equal(visible.fixTask, undefined);
});

test('usage_limit だけで全滅した codex 窓も lane_outage_unrepaired でなく low の可視化にする', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl', [0, 1, 2, 3, 4].map((i) => row(USAGE_LIMIT_ROW(i))).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const ids = findings.map((f) => f.id);
  assert.ok(!ids.includes('lane_outage_unrepaired'), JSON.stringify(ids));
  assert.ok(ids.includes('codex_usage_limit'), JSON.stringify(ids));
  assert.equal(findings.find((f) => f.id === 'provider_usage_limit').severity, 'low');
});

test('deferred 行に本物の失敗（上限以外の exit_1）が混ざれば従来どおり high の未修理全滅にする', () => {
  const dir = home();
  const realFails = [5, 6, 7].map((i) => ({ t: `2026-09-09T10:2${i}:40.000Z`, provider: 'codex', out: 0, status: 1, launched: true }));
  write(dir, 'executor-usage.jsonl', [0, 1, 2].map((i) => DEFERRED_ROW(i)).concat(realFails).map(row).join(''));
  const outage = collectFindings({ home: dir, now: NOW, codexUsedPercent: null }).find((f) => f.id === 'lane_outage_unrepaired');
  assert.ok(outage, '上限以外の実失敗が3件以上残れば high の全滅 finding を出す');
  assert.equal(outage.provider, 'codex');
  assert.equal(outage.severity, 'high');
});

test('isGeminiBillingProbeRow は gemini の予算ガード行のみ true にする', () => {
  // gemini 予算ガード行: provider=gemini, status無し, in=0, out=0, secs<0.01
  assert.equal(isGeminiBillingProbeRow({ provider: 'gemini', in: 0, out: 0, secs: 0.001 }), true);
  assert.equal(isGeminiBillingProbeRow({ provider: 'gemini', in: 0, out: 0, secs: 0.001, status: undefined }), true);
  // 対照群: 他の provider は false
  assert.equal(isGeminiBillingProbeRow({ provider: 'deepseek', in: 0, out: 0, secs: 0.001 }), false);
  // 実 API 失敗を含む行は false
  assert.equal(isGeminiBillingProbeRow({ provider: 'gemini', in: 0, out: 0, secs: 0.585, status: 'http_402' }), false);
  assert.equal(isGeminiBillingProbeRow({ provider: 'gemini', in: 7, out: 2, secs: 1.737, status: 'ok' }), false);
  // status: ''（空文字）は undefined/null と同じく予算ガード行と判定する
  assert.equal(isGeminiBillingProbeRow({ provider: 'gemini', in: 0, out: 0, secs: 0.001, status: '' }), true);
  assert.equal(isGeminiBillingProbeRow({}), false);
  assert.equal(isGeminiBillingProbeRow(null), false);
});

test('provider:none の管理用記録（no_category/run_cap）は lane_outage_unrepaired にしない', () => {
  const dir = home();
  // llm-ask.mjs 等が残す管理用行: provider:'none', status:'no_category' / 'run_cap' など
  const rows = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map((i) => ({
    t: `2026-09-09T10:${String(i).padStart(2, '0')}:00.000Z`, provider: 'none', model: 'none',
    category: '', categorySource: 'none', status: 'no_category',
  }));
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  assert.equal(findings.some((f) => f.id === 'lane_outage_unrepaired'), false, JSON.stringify(findings.map((f) => f.id)));
  // provider:none は集計対象外なので healthy になる
  assert.equal(findings.some((f) => f.provider === 'none'), false);
});

test('provider:none 以外の通常のレーンは従来どおり全滅検出される', () => {
  const dir = home();
  // none 行が混ざっても他のレーン（gemini）の全滅は従来どおり検出する
  write(dir, 'executor-usage.jsonl', [
    { t: '2026-09-09T10:00:00.000Z', provider: 'none', model: 'none', status: 'no_category' },
    { t: '2026-09-09T10:01:00.000Z', provider: 'gemini', out: 0, status: 'error' },
    { t: '2026-09-09T10:02:00.000Z', provider: 'gemini', out: 0, status: 'error' },
    { t: '2026-09-09T10:03:00.000Z', provider: 'gemini', out: 0, status: 'error' },
  ].map(row).join(''));
  const findings = collectFindings({ home: dir, now: NOW, codexUsedPercent: null });
  const outage = findings.find((f) => f.id === 'lane_outage_unrepaired');
  assert.equal(outage?.provider, 'gemini');
  assert.equal(outage?.severity, 'high');
});

test('gemini 予算ガード行が http_402 失敗と混ざっても lane_outage_unrepaired でなく low の可視化にする', () => {
  const dir = home();
  // gemini 予算ガード行2件 + http_402 12件（実測 2026-11-21〜11-22 の再現）
  const billingRows = [0, 1].map((i) => ({ t: `2026-11-21T16:0${i}:00.000Z`, provider: 'gemini', model: 'gemini-3.6-flash', in: 0, out: 0, secs: 0.001 }));
  const quotaRows = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => ({
    t: `2026-11-21T19:2${i}:00.000Z`, provider: 'gemini', model: 'gemini-3.6-flash', status: 'http_402', in: null, out: null, secs: 0.5,
  }));
  write(dir, 'executor-usage.jsonl', [...billingRows, ...quotaRows].map(row).join(''));
  const findings = collectFindings({ home: dir, now: new Date('2026-11-22T00:00:00.000Z'), codexUsedPercent: null });
  assert.ok(!findings.some((f) => f.id === 'lane_outage_unrepaired'), JSON.stringify(findings.map((f) => f.id)));
  // 全件が quota_limited なので provider_usage_limit (low) になる
  const limitFinding = findings.find((f) => f.id === 'provider_usage_limit');
  assert.ok(limitFinding, 'provider_usage_limit が出ること');
  assert.equal(limitFinding.severity, 'low');
  assert.equal(limitFinding.fixTask, undefined);
});

test('provider:none の管理記録行(no_category/probe_budget)は lane_outage_unrepaired を出さない', () => {
  const dir = home();
  const rows = [
    // llm-ask がカテゴリ分類不能で記録する行
    ...Array.from({length: 5}, (_, i) => ({
      t: `2026-12-17T10:0${i}:00.000Z`, provider: 'none', model: 'none', status: 'no_category',
    })),
    // health-probe-budget の予算上限行
    ...Array.from({length: 2}, (_, i) => ({
      t: `2026-12-17T10:1${i}:00.000Z`, provider: 'none', model: 'none', status: 'probe_budget',
    })),
  ];
  write(dir, 'executor-usage.jsonl', rows.map(row).join(''));
  const findings = collectFindings({ home: dir, now: new Date('2026-12-17T12:00:00.000Z'), codexUsedPercent: null });
  assert.ok(!findings.some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'none'),
    `none の lane_outage_unrepaired が出てはいけない: ${JSON.stringify(findings.map(f => f.id))}`);
  assert.ok(!findings.some((f) => f.provider === 'none'),
    'none に関する finding 自体を出さないこと');
});

test('isPendingRow は status queued の行を pending と判定する', () => {
  assert.equal(isPendingRow({ status: 'queued' }), true);
  assert.equal(isPendingRow({ status: 'Queued' }), true);
  assert.equal(isPendingRow({ status: 'ok' }), false);
  assert.equal(isPendingRow({ status: 'failed' }), false);
  assert.equal(isPendingRow({}), false);
  assert.equal(isPendingRow({ status: 'queued', provider: 'fuwa' }), true);
  assert.equal(isPendingRow({ status: 'queued', provider: 'openrouter' }), true);
});

test('fuwa の queued 行は lane_outage_unrepaired にならない', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-12-23T10:00:00Z', provider: 'fuwa', model: 'claude-max (fuwa)', lane: 'fuwa', status: 'queued', usd: 0, in: 0, out: 0 }) +
    row({ t: '2026-12-23T11:00:00Z', provider: 'fuwa', model: 'claude-max (fuwa)', lane: 'fuwa', status: 'queued', usd: 0, in: 0, out: 0 }) +
    row({ t: '2026-12-23T12:00:00Z', provider: 'fuwa', model: 'claude-max (fuwa)', lane: 'fuwa', status: 'queued', usd: 0, in: 0, out: 0 }));
  const findings = collectFindings({ home: dir, now: new Date('2026-12-23T13:00:00Z') });
  assert.ok(!findings.some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'fuwa'),
    `queued のみの fuwa で lane_outage_unrepaired が出てはいけない: ${JSON.stringify(findings.map(f => f.id))}`);
  assert.ok(!findings.some((f) => f.provider === 'fuwa'),
    'fuwa queued のみの finding は出さない');
});

test('fuwa に queued と実失敗が混在しても実失敗だけを lane_outage_unrepaired の対象にする', () => {
  const dir = home();
  write(dir, 'executor-usage.jsonl',
    row({ t: '2026-12-23T10:00:00Z', provider: 'fuwa', model: 'claude-max (fuwa)', lane: 'fuwa', status: 'queued', usd: 0, in: 0, out: 0 }) +
    row({ t: '2026-12-23T11:00:00Z', provider: 'fuwa', model: 'claude-max (fuwa)', lane: 'fuwa', status: 'queued', usd: 0, in: 0, out: 0 }) +
    row({ t: '2026-12-23T12:00:00Z', provider: 'fuwa', model: 'claude-max (fuwa)', lane: 'fuwa', status: 'error', out: 0, secs: 5, launched: false }));
  const findings = collectFindings({ home: dir, now: new Date('2026-12-23T13:00:00Z') });
  // 実失敗が3件未満（1件のみ）なので lane_outage_unrepaired にならない
  assert.ok(!findings.some((f) => f.id === 'lane_outage_unrepaired' && f.provider === 'fuwa'));
});
