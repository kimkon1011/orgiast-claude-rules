#!/usr/bin/env node
import { automationModel } from './lib/automation-model.mjs';
import fs from 'node:fs';
import { readClaudeMdParts } from './lib/claude-md-source.mjs';
import { writeJson } from './lib/stuck-dialog-state.mjs';
import { launchAudit } from './unattended-job-audit.mjs';
import { codexAuthStatus } from './codex-auth-status.mjs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { autoResumeAllowed } from './lib/auto-resume-policy.mjs';
import { fileURLToPath } from 'node:url';
import { machineIdentity, getClaudeAccountEmail } from './machine-identity.mjs';
import { parseHandoff } from './auto-session.mjs';
import { isEntry } from './is-entry.mjs';
import { redactForShare } from './lib/share-secrets.mjs';
import { resolveClaudeExecutableFromDisk, sanitizeClaudeSupervisorEnv } from './claude-exe.mjs';
import { evaluateClaudeSeatGuard, syncGbOffloadFlags } from './lib/claude-seat-guard.mjs';
import { recordRun } from './lib/change-gate.mjs';
import { readFromDrive as driveRead, readConfig as driveReadConfig } from './lib/fleet-directives-drive.mjs';
import { fetchRulesFile } from './lib/rules-repo-fetch.mjs';

const ALLOWED_KINDS = new Set(['status', 'prompt', 'enable-auto-session', 'run']);
const RUN_TASKS = Object.freeze({
  'fleet-sheet-report': [['node', ['tools/fleet-sheet-report.mjs', '--no-jitter']]],
  'sync-now': [['node', ['tools/onboarding-sync.mjs', '--force']]],
  'cost-self-heal': [['node', ['tools/tool-adoption-check.mjs', '--fix']], ['node', ['tools/hook-selfcheck.mjs']], ['node', ['tools/onboarding-sync.mjs']]]
});
const DIRECTIVES_PATH = 'fleet-directives.json';
const SECRET_PATTERN = /(https?:\/\/[^\s]*?(?:webhook|token|key)[^\s]*|[A-Za-z0-9_]*(?:api[_-]?key|token|secret|webhook)\s*[=:]\s*[^\s]+|(?<![A-Za-z0-9_])(?:api[_-]?key|token|secret|webhook)\s+[^\s]+)/gi;
const STATUS_TEXT_LIMIT = 1800;
const NON_FAILURE_TASK_RESULTS = new Set([0, 267009, 267011]);
const rulesRepoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function readEnv(file, io = fs) {
  const values = {};
  try {
    for (const line of io.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const match = line.match(/^([^#=]+)=(.*)$/);
      if (match) values[match[1].trim()] = match[2].trim();
    }
  } catch {}
  return values;
}

export function redactSecrets(value) {
  return String(value ?? '').replace(SECRET_PATTERN, '[REDACTED]').replace(/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\S+/gi, '[REDACTED]');
}

// Keep both the opening answer and the conclusion when stdout exceeds the budget.
export function truncateAnswer(value) {
  const text = String(value ?? '');
  return text.length <= 8000 ? text : `${text.slice(0, 6000)}…(中略 ${text.length - 7500} 字)…${text.slice(-1500)}`;
}

export function targetMatches(targets, label, hostname) {
  const items = Array.isArray(targets) ? targets : String(targets ?? '').split(/[,、]/).map(s => s.trim()).filter(s => s !== '');
  return items.length === 0 || items.some(item => item === 'all' || String(label).includes(item) || String(hostname).includes(item));
}

export function loadOptin(file, io = fs) {
  try {
    const parsed = JSON.parse(io.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return Array.isArray(parsed.accept) ? parsed.accept.map(String) : [];
  } catch { return []; }
}

function runSync(program, args, options = {}) {
  try {
    return spawnSync(program, args, { encoding: 'utf8', windowsHide: true, timeout: options.timeout ?? 20_000, cwd: options.cwd, env: options.env ?? process.env });
  } catch (error) { return { status: null, stdout: '', stderr: String(error?.message ?? error), error }; }
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; }
}

function repoInfo(repo, run = runSync) {
  if (!repo || !fs.existsSync(path.join(repo, '.git'))) return { branch: 'unknown', behind: 'unknown' };
  run('git', ['-C', repo, 'fetch', '--quiet', 'origin', 'main'], { timeout: 30_000 });
  const branch = run('git', ['-C', repo, 'rev-parse', '--abbrev-ref', 'HEAD'], { timeout: 10_000 });
  const behind = run('git', ['-C', repo, 'rev-list', '--count', 'HEAD..origin/main'], { timeout: 10_000 });
  return { branch: branch.status === 0 ? branch.stdout.trim() : 'unknown', behind: behind.status === 0 ? behind.stdout.trim() : 'unknown' };
}

function scheduledTaskStatus(run = runSync) {
  const command = "$tasks = @((Get-ScheduledTask | Where-Object { $_.TaskName -match 'Orgiast|Claude' }) | ForEach-Object { $i = $_ | Get-ScheduledTaskInfo; [pscustomobject]@{ name = $_.TaskName; result = $i.LastTaskResult; last = $i.LastRunTime } }); ConvertTo-Json -InputObject $tasks -Compress";
  let response;
  try {
    response = run('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: 20_000 });
  } catch (error) {
    return { error: `実行例外: ${String(error?.message ?? error)}` };
  }
  if (response?.status !== 0) {
    const detail = String(response?.stderr || `exit=${response?.status ?? 'unknown'}`).trim();
    return { error: detail };
  }
  try {
    const parsed = JSON.parse(String(response.stdout ?? '').replace(/^\uFEFF/, '').trim());
    const tasks = (Array.isArray(parsed) ? parsed : [parsed]).filter((task) => task && typeof task === 'object');
    const failures = tasks.filter((task) => {
      const result = Number(task.result);
      return Number.isFinite(result) && !NON_FAILURE_TASK_RESULTS.has(result);
    }).map((task) => `${String(task.name ?? '名前不明')}(result=${Number(task.result)})`);
    return { tasks, failures };
  } catch (error) {
    return { error: `JSON不正: ${String(error?.message ?? error)}` };
  }
}

export function sharedMemoryStatus(home) {
  const dir = process.env.ORGIAST_SHARED_MEMORY_DIR || path.join(home, '.claude', 'shared-memory');
  const result = { found: false, count: 0, generatedAt: null, kimOperated: null, kimNote: null, referenced: false };
  try {
    const state = JSON.parse(fs.readFileSync(path.join(dir, '.state.json'), 'utf8').replace(/^\uFEFF/, ''));
    result.found = true;
    result.count = Object.keys(state?.files ?? {}).length;
    result.generatedAt = state?.generatedAt ?? null;
    result.kimOperated = typeof state?.kimOperated === 'boolean' ? state.kimOperated : null;
  } catch {}
  try {
    const note = fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8').slice(0, 1200);
    result.kimNote = note.includes('kim 本人が操作') ? true : note.includes('このPCの user は別人') ? false : null;
  } catch {}
  const file = path.join(home, '.claude', 'CLAUDE.md');
  const memory = '~/.claude/shared-memory/MEMORY.md';
  try {
    const { current, source, organization, generation } = readClaudeMdParts(file);
    // 既存の referenced は毎回読み込まれる @ 指定だけを表す。
    result.referenced = current.includes('@' + memory);
    if (generation) {
      // 入口の @ 指定は除外する。参照先に保存された旧 @ 指定は自動取り込みされない。
      result.explicitReference = current.replaceAll('@' + memory, '').includes(memory)
        || source.includes(memory) || organization.includes(memory);
    }
  } catch (error) {
    if (error.code === 'ENOENT' && error.path === file) return result;
    result.explicitReference = null;
    // 手編集や参照欠落で復元できなくても、実際の @ 指定は引き続き報告する。
    try { result.referenced = fs.readFileSync(file, 'utf8').includes('@' + memory); } catch {}
  }
  return result;
}

function formatMemoryLine(sharedMemory) {
  const explicit = sharedMemory.explicitReference;
  const detail = explicit === undefined ? '' : ` / 自動取り込み=${sharedMemory.referenced ? 'yes' : 'no'} / 明示参照=${explicit === null ? '読取失敗' : explicit ? 'yes' : 'no'}`;
  if (!sharedMemory.found) return 'memory=未受信（~/.claude/shared-memory/.state.json なし）' + detail;
  const kimNote = sharedMemory.kimNote === null ? '不明' : sharedMemory.kimNote ? 'yes' : 'no';
  return `memory=共有${sharedMemory.count}件 / 世代=${sharedMemory.generatedAt} / user=kim注記=${kimNote} / CLAUDE.md参照=${sharedMemory.referenced ? 'yes' : 'no'}${detail}`;
}

function fitStatusLines({ header, hostLine, codexLine, repoLine, memoryLine, guardLine, jobStatus, syncLine, todoLine }) {
  const fixedLines = [header, hostLine, codexLine, repoLine, memoryLine, guardLine, syncLine, todoLine];
  const fixedLength = fixedLines.join('\n').length + 1;
  const jobBudget = Math.max(0, STATUS_TEXT_LIMIT - fixedLength);
  let jobLine;
  if (jobStatus.error) {
    jobLine = `夜間ジョブ=取得できませんでした(${redactSecrets(jobStatus.error).replace(/\s+/g, ' ').slice(0, 300)})`;
  } else if (jobStatus.failures.length === 0) {
    jobLine = `夜間ジョブ=失敗なし(${jobStatus.tasks.length}件確認)`;
  } else {
    const prefix = '夜間ジョブ失敗=';
    const included = [];
    for (const failure of jobStatus.failures) {
      const candidate = [...included, failure];
      const omitted = jobStatus.failures.length - candidate.length;
      const suffix = omitted > 0 ? ` / …(他${omitted}件を省略)` : '';
      if (`${prefix}${candidate.join(' / ')}${suffix}`.length > jobBudget) break;
      included.push(failure);
    }
    const omitted = jobStatus.failures.length - included.length;
    jobLine = `${prefix}${included.join(' / ')}${omitted > 0 ? `${included.length ? ' / ' : ''}…(他${omitted}件を省略)` : ''}`;
  }
  if (jobLine.length > jobBudget) jobLine = jobLine.slice(0, jobBudget);
  return [header, hostLine, codexLine, repoLine, memoryLine, guardLine, jobLine, syncLine, todoLine];
}

export function collectStatus({ home, repo, label, hostname, run = runSync, platform = process.platform, auditLaunch = launchAudit }) {
  const account = getClaudeAccountEmail(home) || '未設定';
  const codex = codexAuthStatus(home);
  const git = repoInfo(repo, run);
  let syncLast = 'なし';
  try {
    const lines = fs.readFileSync(path.join(home, '.claude', 'hooks', 'onboarding-sync.log'), 'utf8').trim().split(/\r?\n/);
    syncLast = redactSecrets(lines.at(-1) || 'なし').slice(0, 500);
  } catch {}
  let todoCount = 0;
  try { todoCount = parseHandoff(fs.readFileSync(path.join(home, '.claude', 'next-session.md'), 'utf8')).todos.length; } catch {}
  let mailUnread = 0;
  try {
    const inbox = path.join(home, '.claude', 'fleet-inbox');
    mailUnread = fs.readdirSync(inbox).filter(f => /^mail-[A-Za-z0-9-]+\.json$/.test(f)).filter(f => { const m = readJson(path.join(inbox, f)); return m.id && !m.readAt; }).length;
  } catch {}
  const accepts = loadOptin(path.join(home, '.claude', 'fleet-agent-optin.json'));
  const jobStatus = platform === 'win32' ? scheduledTaskStatus(run) : { tasks: [], failures: [] };
  auditLaunch({ home, platform, intervalHours: 24 });
  const failures = jobStatus.failures ?? [];
  const sharedMemory = sharedMemoryStatus(home);
  let knowledge = { present: false, bytes: 0 };
  try { const stat=fs.statSync(path.join(home,'.claude','knowledge','production-sales','00_INDEX.md'));knowledge={present:stat.isFile()&&stat.size>0,bytes:stat.size}; } catch {}
  const guard = readJson(path.join(home, '.claude', 'claude-seat-guard-state.json'));
  const flagDir = path.join(home, 'gb-offload', 'state');
  const guardLine = `claude-seat-guard=blocked:${guard.blocked === true ? 'yes' : guard.blocked === false ? 'no' : 'unknown'} / 週次=${guard.weeklyPercent ?? '不明'}% / reset=${guard.resetsAt ?? '不明'} / flags=no-new:${fs.existsSync(path.join(flagDir, 'no-new')) ? 'yes' : 'no'},no-resume:${fs.existsSync(path.join(flagDir, 'no-resume')) ? 'yes' : 'no'}`;
  const lines = fitStatusLines({
    header: `📡 **[${label}]** status`,
    hostLine: `hostname=${hostname} / OS=${platform} ${os.release()} / account=${account}`,
    codexLine: !codex.login ? 'codex=未ログイン' : codex.email
      ? `codex=${codex.email} / plan=${codex.plan ?? '不明'}` : 'codex=ログイン済(詳細不明)',
    repoLine: `repo=${git.branch}, origin/mainより${git.behind}コミット遅れ`,
    memoryLine: `${formatMemoryLine(sharedMemory)} / knowledge=${knowledge.present ? `${knowledge.bytes}B` : 'なし'}`,
    guardLine,
    jobStatus,
    syncLine: `onboarding-sync=${syncLast}`,
    todoLine: `残TODO=${todoCount} / mail 未読=${mailUnread} / prompt opt-in=${accepts.includes('prompt') ? 'yes' : 'no'} / codex opt-in=${accepts.includes('codex') ? 'yes' : 'no'}`,
  });
  const text = lines.join('\n');
  return { text: redactSecrets(text), data: { label, hostname, platform, account, codex, git, syncLast, failures, todoCount, promptOptin: accepts.includes('prompt'), codexOptin: accepts.includes('codex'), sharedMemory, knowledge, checkedAt: new Date().toISOString() } };
}

export async function runPrompt({ claudeExe, body, cwd, timeoutSeconds = 1800, spawnImpl = spawn, readOnly = false, onStart, resumeSessionId, resumeSource = 'fleet-exec', resumeMailId, drivenByHub = false, home, guardVerdict, setTimer = setTimeout, clearTimer = clearTimeout }) {
  // Fleet mail supplies a durable mail-seen callback; directives have no mail id.
  if (onStart) await onStart();
  if (resumeSessionId && !autoResumeAllowed({ source: resumeSource })) return { exitCode: null, reason: 'auto-resume disabled by config/auto-resume.json', outputTail: 'auto-resume disabled by config/auto-resume.json' };
  if (!guardVerdict && home) {
    guardVerdict = await evaluateClaudeSeatGuard({ home, env: process.env, caller: readOnly ? 'fleet-mail:readonly' : 'fleet-mail:prompt' });
    syncGbOffloadFlags({ home, verdict: guardVerdict });
  }
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let stderrHead = '';
    let settled = false;
    // 自動実行（fleet 指示の実行）の既定は Opus（2026-11-17 kim 指示）。readOnly の定型確認は Sonnet。
    let executable = claudeExe;
    let promptFile;
    let args = ['-p', '--model', automationModel(), ...(resumeSessionId ? ['--resume', resumeSessionId] : [])];
    // Fleet mail is answer-only; existing directives retain their original behavior.
    if (readOnly) args.push('--tools', 'Read,Glob,Grep', '--allowedTools', 'Read,Glob,Grep', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--disable-slash-commands', '--settings', '{"disableAllHooks":true}', '--model', 'sonnet');
    args.push('--', String(body ?? ''));
    if (guardVerdict?.blocked) {
      const tempDir = path.join(home || os.homedir(), '.claude', 'tmp');
      fs.mkdirSync(tempDir, { recursive: true });
      promptFile = path.join(tempDir, `fleet-seat-guard-${process.pid}-${Date.now()}.md`);
      fs.writeFileSync(promptFile, String(body ?? ''));
      executable = process.execPath;
      args = [path.join(rulesRepoRoot, 'tools', 'codex-do.mjs'), '--prompt-file', promptFile, '--cwd', cwd, '--origin', 'unattended', '--timeout', String(timeoutSeconds), ...(readOnly ? ['--review'] : [])];
    }
    const child = spawnImpl(executable, args, {
      cwd, env: { ...sanitizeClaudeSupervisorEnv(process.env), CLAUDE_HEADLESS: '1', CI: '1', ...(home ? { ORGIAST_HOME: home } : {}), FLEET_DRIVEN_BY_HUB: drivenByHub ? '1' : '0', FLEET_RESUME_MAIL_ID: resumeMailId || '' }, stdio: ['pipe', 'pipe', 'pipe'], shell: false, windowsHide: true,
    });
    child.stdin.end();
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => {
      const text = String(chunk);
      if (stderrHead.length < 4000) stderrHead += text.slice(0, 4000 - stderrHead.length);
      stderr = (stderr + text).slice(-100_000);
    });
    let timer;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimer(timer);
      if (promptFile) { try { fs.unlinkSync(promptFile); } catch {} }
      const head = stderrHead.length === 4000 ? stderrHead.slice(0, stderrHead.lastIndexOf('\n') + 1) : stderrHead;
      resolve({
        ...result, durationSeconds: Math.round((Date.now() - started) / 100) / 10,
        stdoutTail: truncateAnswer(redactSecrets(stdout)),
        ...(result.exitCode !== 0 && head ? { stderrHead: redactSecrets(redactForShare(head)) } : {}),
        stderrTail: redactSecrets(redactForShare(stderr)).slice(-4000), outputTail: `${stdout}${stderr}`.slice(-10_000),
      });
    };
    child.on('error', (error) => finish({ exitCode: null, error: String(error?.message ?? error), timedOut: false }));
    child.on('close', (code) => finish({ exitCode: code, timedOut: false }));
    timer = setTimer(() => { finish({ exitCode: null, timedOut: true, error: 'タイムアウトで停止' }); child.kill('SIGKILL'); }, Math.max(1, Number(timeoutSeconds)) * 1000);
  });
}

export function consentCommand(kind) {
  if (!['prompt', 'codex', 'claude-resume', 'enable-auto-session', 'run'].includes(kind)) throw new Error('invalid consent kind');
  return `node -e "const f=require('fs'),o=require('os'),p=require('path').join(o.homedir(),'.claude','fleet-agent-optin.json');let a=[];try{a=JSON.parse(f.readFileSync(p,'utf8')).accept||[]}catch{};f.writeFileSync(p,JSON.stringify({accept:[...new Set([...a,'${kind}'])],acceptedAt:new Date().toISOString(),acceptedBy:o.userInfo().username},null,2))"`;
}

export function validExecCwd(cwd) {
  try { return typeof cwd === 'string' && !!cwd.trim() && fs.statSync(cwd).isDirectory() && fs.existsSync(path.join(cwd, '.git')); }
  catch { return false; }
}

export function resolveExecCwd(cwd, repoRoot = rulesRepoRoot) {
  return cwd === '@rules-repo' ? repoRoot : cwd;
}

export function hubReport(result) {
  if (result.hubReport) return result;
  const detail = result.stdoutTail || (result.exitCode !== 0 && result.stderrTail) || result.outputTail || result.error || '(出力なし)';
  return { ...result, hubReport: true, outputTail: `[報告・返信不要]${result.timedOut ? ' 実行失敗: 30分上限でタイムアウト' : result.exitCode !== 0 ? ' 実行失敗' : ''}\n${redactSecrets(detail).slice(-4000)}` };
}

function warningFromResult(result) {
  const output = String(result.outputTail ?? '');
  return result.exitCode !== 0 || !output.trim() || /error|failed/i.test(output);
}

export async function processDirective(directive, context) {
  const { home, repo, label, hostname, dryRun, post, spawnImpl = spawn, resolveClaudeExe, run = runSync } = context;
  const id = String(directive.id ?? '');
  const kind = String(directive.kind ?? '');
  if (!id || !targetMatches(directive.targets, label, hostname)) return { action: 'skipped' };
  if (directive.expiresAt && Date.parse(directive.expiresAt) < Date.now()) return { action: 'expired' };
  if (!ALLOWED_KINDS.has(kind)) {
    const message = `⚠ **[${label}]** 未許可 kind『${kind}』は実行しません (id=${id})`;
    if (!dryRun) await post(message);
    return { action: 'denied', message };
  }
  if (kind === 'status') {
    const status = collectStatus({ home, repo, label, hostname, run, platform: context.platform, auditLaunch: dryRun ? () => false : context.auditLaunch });
    if (!dryRun) {
      fs.writeFileSync(path.join(home, '.claude', 'fleet-agent-last-status.json'), `${JSON.stringify(status.data, null, 2)}\n`);
      await post(status.text);
    }
    return { action: 'status', message: status.text };
  }
  if (kind === 'run') {
    const commands = RUN_TASKS[String(directive.task || '')];
    if (!commands) return { action: 'rejected', message: `許可されていない run task: ${directive.task || '(なし)'}` };
    if (dryRun) return { action: 'dry-run', task: directive.task };
    const runs = commands.map(([program, args]) => run(program, args, { cwd: repo, timeout: 300_000 }));
    const ok = runs.every((result) => result.status === 0);
    const message = `${ok ? '✅' : '⚠'} **[${label}]** run ${directive.task} ${ok ? '完了' : '失敗'} (id=${id})`;
    await post(message);
    return { action: 'run', task: directive.task, runs, message };
  }
  const optinKind = kind === 'prompt' ? 'prompt' : 'auto-session';
  if (!loadOptin(path.join(home, '.claude', 'fleet-agent-optin.json')).includes(optinKind)) {
    const preview = String(directive.body ?? '').slice(0, 300);
    const message = `🔒 **[${label}]** 未オプトインの指示『${kind}』(id=${id})\n送信者=${directive.createdBy || '不明'} / 理由=${directive.why || 'なし'}\n本文=${preview || '(なし)'}\n承諾するにはこの1コマンド: \`${consentCommand(optinKind)}\``;
    if (!dryRun) await post(message);
    return { action: 'optin-required', message };
  }
  if (dryRun) return { action: 'dry-run' };
  if (kind === 'enable-auto-session') {
    if (process.platform !== 'win32') {
      const message = `⚠ **[${label}]** auto-session 登録は win32 のみです (id=${id})`;
      await post(message); return { action: 'unsupported', message };
    }
    const query = run('schtasks', ['/query', '/tn', 'OrgiastAutoSession'], { timeout: 10_000 });
    if (query.status === 0) { const message = `✅ **[${label}]** OrgiastAutoSession は既に登録済み (id=${id})`; await post(message); return { action: 'already-enabled', message }; }
    const result = run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(repo, 'tools', 'register-auto-session.ps1')], { timeout: 60_000 });
    const message = `${result.status === 0 ? '✅' : '⚠'} **[${label}]** auto-session 登録 exit=${result.status ?? 'unknown'} (id=${id}): ${redactSecrets(`${result.stdout || ''}${result.stderr || ''}`).slice(-1500)}`;
    await post(message); return { action: 'auto-session', message };
  }
  const cwd = directive.cwd ? path.resolve(String(directive.cwd)) : repo;
  if (!cwd || !fs.existsSync(cwd)) { const message = `⚠ **[${label}]** cwd が存在しないため実行しません: ${cwd} (id=${id})`; await post(message); return { action: 'bad-cwd', message }; }
  // PATH 上の claude は Windows では claude.cmd で、shell 無しの spawn では ENOENT になる
  // (2026-10-10: 受信タスクの runPrompt が spawn claude ENOENT で毎回失敗した)。実行ファイルは
  // 受信側PCが決める（指示側からは選べない）ので、spawn の直前に1回だけ解決する。
  const guardVerdict = context.guardVerdict ?? await (context.evaluateGuard ?? evaluateClaudeSeatGuard)({ home, env: context.env ?? process.env, caller: 'fleet-agent:process-directive' });
  syncGbOffloadFlags({ home, verdict: guardVerdict });
  const resolveExe = resolveClaudeExe
    ?? (() => resolveClaudeExecutableFromDisk({ platform: process.platform, env: process.env }));
  const resolved = guardVerdict.blocked ? null : await resolveExe();
  const claudeExe = (typeof resolved === 'string' ? resolved : resolved?.executable) || 'claude';
  const result = await runPrompt({ claudeExe, body: directive.body, cwd, timeoutSeconds: directive.timeoutSeconds ?? 1800, spawnImpl, home, guardVerdict });
  const resultsDir = path.join(home, '.claude', 'fleet-agent-results');
  fs.mkdirSync(resultsDir, { recursive: true });
  fs.writeFileSync(path.join(resultsDir, `${id}.json`), `${JSON.stringify(result, null, 2)}\n`);
  const warning = warningFromResult(result);
  const summary = result.timedOut ? 'タイムアウトで停止' : redactSecrets(result.outputTail).slice(-1500) || '(出力なし)';
  const routed = guardVerdict.blocked ? `[claude-seat-guard] Claude 週次 ${guardVerdict.weeklyPercent ?? '不明'}% のため codex-do へ回送\n` : '';
  const message = `${warning ? '⚠' : '✅'} **[${label}]** prompt 完了 exit=${result.exitCode ?? 'unknown'} / ${result.durationSeconds}s (id=${id})\n${routed}${summary}`;
  await post(message);
  return { action: 'prompt', result, message };
}

export async function main(argv = process.argv.slice(2), dependencies = {}) {
  const dryRun = argv.includes('--dry-run');
  const healthCheck = argv.includes('--health-check');
  const json = argv.includes('--json');
  const home = process.env.ORGIAST_HOME || os.homedir();
  const claudeDir = path.join(home, '.claude');
  fs.mkdirSync(claudeDir, { recursive: true });
  const guardVerdict = await (dependencies.evaluateGuard ?? evaluateClaudeSeatGuard)({ home, env: process.env, caller: 'fleet-agent:main' });
  syncGbOffloadFlags({ home, verdict: guardVerdict });
  const repo = process.env.ORGIAST_REPO || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const env = readEnv(path.join(claudeDir, 'cost-reporter.env'));
  const identity = machineIdentity();
  const label = env.REPORTER_LABEL || identity.hostname || 'unknown';
  const hostname = identity.hostname || os.hostname();
  const webhook = env.DISCORD_COST_WEBHOOK || env.COST_WEBHOOK || '';
  const post = dependencies.post || (async (message) => {
    if (!webhook) return;
    try { await fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'DiscordBot (https://github.com/kimkon1011/orgiast-claude-rules, 1.0) OrgiastFleetAgent' }, body: JSON.stringify({ content: message }), signal: AbortSignal.timeout(20_000) }); } catch {}
  });
  // Polls without directives (or with an offline hub) must still audit local jobs.
  const platform = dependencies.platform || process.platform;
  if (!dryRun && !healthCheck && platform === 'win32') {
    scheduledTaskStatus(dependencies.run || runSync);
    (dependencies.auditLaunch || launchAudit)({ home, platform, intervalHours: 24 });
  }
  let payload;
  let driveSource = false;
  let httpSource = false;
  let driveFailReason = '';
  const driveConfig = driveReadConfig({ home, repoDir: repo });
  try {
    // 移行期間: Drive とリポジトリの両方を読み、id で重ね合わせる（同じ id は Drive 側を優先）
    // どちらか片方が読めなくても、読めた方で続ける。

    // 1. Drive を試す
    let drivePayload = null;
    if (driveConfig?.driveFileId) {
      try {
        const driveResult = await (dependencies.readFromDrive || driveRead)({ home, repoDir: repo, fetchImpl: dependencies.fetch, getToken: dependencies.getDriveToken });
        if (!Array.isArray(driveResult?.data?.directives)) throw new Error('fleet directives: missing directives array');
        drivePayload = driveResult.data;
        driveSource = true;
      } catch (driveError) {
        driveFailReason = driveError.message?.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]').replace(/\b[0-9a-fA-F]{20,}\b/g, '[KEY]').slice(0, 120) || 'unknown';
        console.error(`fleet-agent: Drive read failed (${driveFailReason}), continuing with HTTP`);
      }
    }

    // 2. リポジトリからも取得する
    let httpPayload = null;
    try {
      if (process.env.ORGIAST_FLEET_DIRECTIVES_URL || dependencies.fetch) {
        // 環境変数でURL指定時、またはテストで dependencies.fetch が渡されたときは従来のfetch
        const base = process.env.ORGIAST_FLEET_DIRECTIVES_URL || 'https://raw.githubusercontent.com/kimkon1011/orgiast-claude-rules/main/fleet-directives.json';
        const separator = base.includes('?') ? '&' : '?';
        const response = await (dependencies.fetch || fetch)(`${base}${separator}cb=${Date.now()}`, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw new Error(`fleet directives HTTP ${response.status}`);
        httpPayload = await response.json();
      } else {
        // 既定: rules-repo-fetch で認証付き取得
        const doFetchRules = dependencies.fetchRulesFile || fetchRulesFile;
        const result = await doFetchRules(DIRECTIVES_PATH, { ref: 'main', repoPath: false });
        if (!result.ok) throw new Error(`fleet directives fetch failed: ${result.reason}`);
        httpPayload = JSON.parse(result.content);
      }
      if (!Array.isArray(httpPayload?.directives)) throw new Error('fleet directives: missing directives array');
      httpSource = true;
    } catch (httpError) {
      if (!driveSource) throw httpError;
      httpPayload = null;
      console.error(`fleet-agent: HTTP read failed (${redactSecrets(httpError.message)})`);
    }

    // 3. 重ね合わせ
    const mergedDirectives = [];
    const seenIds = new Set();

    // Drive 側を優先（同じ id は Drive が勝つ）
    if (drivePayload && Array.isArray(drivePayload.directives)) {
      for (const d of drivePayload.directives) {
        if (d && typeof d.id === 'string') {
          mergedDirectives.push(d);
          seenIds.add(d.id);
        }
      }
    }

    // HTTP 側（Drive に無い id だけ追加）
    if (httpPayload && Array.isArray(httpPayload.directives)) {
      for (const d of httpPayload.directives) {
        if (d && typeof d.id === 'string' && !seenIds.has(d.id)) {
          mergedDirectives.push(d);
          seenIds.add(d.id);
        }
      }
    }

    payload = { ...(drivePayload || httpPayload), directives: mergedDirectives };
    // version 情報を引き継ぐ（両方あれば Drive 優先）
    if (drivePayload?.version == null && httpPayload?.version != null) {
      payload.version = httpPayload.version;
    }

    if (!Array.isArray(payload?.directives)) throw new Error('fleet directives: missing directives array');

    // 4. ハートビートの source 判定
    let source;
    if (driveSource && httpSource) source = 'drive+http';
    else if (driveSource) source = 'drive';
    else if (httpSource && driveConfig?.driveFileId) source = 'http-fallback';
    else if (httpSource) source = 'http';
    else source = 'unknown';

    if (!dryRun) writeJson(path.join(claudeDir, 'heartbeat', 'fleet-agent.json'), {
      job: 'fleet-agent', finishedAt: new Date().toISOString(), ok: true, cycleMinutes: 15,
      source,
      ...(driveFailReason ? { driveFailReason } : {}),
      directives: payload.directives.length,
    });
  } catch (error) {
    if (!dryRun) writeJson(path.join(claudeDir, 'heartbeat', 'fleet-agent.json'), {
      job: 'fleet-agent', finishedAt: new Date().toISOString(), ok: false, cycleMinutes: 15,
      source: driveSource && httpSource ? 'drive+http' : driveSource ? 'drive' : httpSource && driveConfig?.driveFileId ? 'http-fallback' : httpSource ? 'http' : 'unknown',
      ...(driveFailReason ? { driveFailReason } : {}),
      error: redactSecrets(String(error?.message || error)),
    });
    if (healthCheck) throw error;
    return [];
  }
  // Explicit read-only check: fetch and record poll health without executing directives.
  if (healthCheck) {
    const result = { ok: true, directives: payload.directives.length };
    if (json) console.log(JSON.stringify(result));
    return result;
  }
  const processedFile = path.join(claudeDir, '.fleet-agent-processed');
  const processed = new Set();
  try { for (const id of fs.readFileSync(processedFile, 'utf8').split(/\r?\n/)) if (id) processed.add(id); } catch {}
  const results = [];
  for (const directive of Array.isArray(payload?.directives) ? payload.directives : []) {
    const id = String(directive?.id ?? '');
    if (!id || processed.has(id) || !targetMatches(directive.targets, label, hostname)) continue;
    // dry-run は観察専用。ここで消費すると、直後の本番実行が同じ指示を拾えなくなる。
    if (!dryRun) {
      fs.appendFileSync(processedFile, `${id}\n`);
      processed.add(id);
    }
    results.push({ id, ...(await processDirective(directive, { home, repo, label, hostname, dryRun, post, spawnImpl: dependencies.spawnImpl, run: dependencies.run, platform, auditLaunch: dependencies.auditLaunch, guardVerdict })) });
  }
  if (json) console.log(JSON.stringify(results));
  recordRun('fleet-agent', { changed: results.length > 0, llmInvoked: results.some(result => !['skipped', 'status'].includes(result.action)), items: results.length, note: results.length ? 'directives processed' : 'no directives' });
  return results;
}

if (isEntry(import.meta.url)) await main();
