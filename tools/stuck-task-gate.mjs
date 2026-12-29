#!/usr/bin/env node
// 止まった作業を止まったまま回さない関門（事故#105再発防止）
// 同じ経路で同じ結果が続く無進捗の反復を検出し、経路切替/エスカレーションを強制する。
// 完了条件が実物で定義されず、失効期限と操作主体が監視されない状態を禁止する。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { isEntry } from './is-entry.mjs';

// --- Constants ---
const REAL_WORDS = [
  '注文番号', '受注番号', 'order', '追跡番号', '伝票番号',
  'URL', 'http', '受信', 'メール', '残高',
  'スクリーンショット', '画面の値', '番号',
];
const AMBIGUOUS_WORDS = ['確認', '進める', '完了', '終わらせる', '対応', '済ませる'];
const UNCERTAIN_WORDS = ['はず', '未確定', '画面まで', '進んだ', 'と思われ', '多分', 'おそらく'];
const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

// --- Helpers ---
function stateDir(home) {
  return path.join(home, '.claude', 'stuck-task');
}

function stateFile(home, taskId) {
  return path.join(stateDir(home), `${taskId}.json`);
}

function readState(home, taskId) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(home, taskId), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function writeState(home, taskId, state) {
  fs.mkdirSync(stateDir(home), { recursive: true });
  fs.writeFileSync(stateFile(home, taskId), JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
}

function normalizeObservation(text) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function hashObservation(text) {
  const normalized = normalizeObservation(text);
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) - hash) + normalized.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function containsRealWord(text) {
  return REAL_WORDS.some(w => text.includes(w));
}

function containsUncertainWord(text) {
  return UNCERTAIN_WORDS.some(w => text.includes(w));
}

function isoNow(now) {
  return new Date(now).toISOString();
}

function parseArgv(argv) {
  const args = { _subcommand: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--') && !args._subcommand) {
      args._subcommand = a;
      continue;
    }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

// --- Core functions ---

/**
 * Open a new task.
 * @param {object} opts
 * @param {string} opts.taskId
 * @param {string} opts.what
 * @param {string} opts.doneWhen
 * @param {'purchase'|'generic'} [opts.kind='generic']
 * @param {string} [opts.expires] ISO8601
 * @param {string} [opts.actorAccount]
 * @param {string} [opts.owner]
 * @param {string} [opts.home=os.homedir()]
 * @param {number} [opts.now=Date.now()]
 * @returns {{ ok: boolean, exitCode: number, reason?: string }}
 */
export function openTask({ taskId, what, doneWhen, kind = 'generic', expires, actorAccount, owner, home = os.homedir(), now = Date.now() } = {}) {
  if (!taskId || !what || !doneWhen) return { ok: false, exitCode: 1, reason: '--task, --what, --done-when は必須です' };
  if (!TASK_ID_PATTERN.test(taskId)) return { ok: false, exitCode: 1, reason: `taskId の形式が違います: ${taskId}` };

  // doneWhen に実物の語が含まれているか
  if (!containsRealWord(doneWhen)) {
    return { ok: false, exitCode: 2, reason: '完了条件に実物の語（注文番号・追跡番号・URL・メール・受信 など）がありません。「購入を完了する」ではなく「注文番号が発行される」のように、確定できる実物で書いてください。' };
  }

  if (kind === 'purchase') {
    if (!expires) return { ok: false, exitCode: 2, reason: 'kind=purchase には --expires（出品の販売期間の期限）が必須です。期限を調べてから開いてください。' };
    if (!actorAccount) return { ok: false, exitCode: 2, reason: 'kind=purchase には --actor-account（購入に使うアカウント）が必須です。' };
  }

  const existing = readState(home, taskId);
  if (existing && existing.state !== 'closed') {
    return { ok: false, exitCode: 2, reason: `タスク ${taskId} はすでに open です（state=${existing.state}）。close 済みでなければ二重 open できません。` };
  }

  const task = {
    taskId,
    what,
    doneWhen,
    kind,
    expires: expires || null,
    actorAccount: actorAccount || null,
    owner: owner || null,
    state: 'open',
    openedAt: isoNow(now),
    ticks: [],
    escalations: [],
    escalateResetAt: null,
    closedAt: null,
    evidence: null,
  };
  writeState(home, taskId, task);
  return { ok: true, exitCode: 0 };
}

/**
 * Record a progress tick.
 * @param {object} opts
 * @param {string} opts.taskId
 * @param {string} opts.observation
 * @param {string} [opts.route='default']
 * @param {string} [opts.home=os.homedir()]
 * @param {number} [opts.now=Date.now()]
 * @returns {{ ok: boolean, exitCode: number, reason?: string }}
 */
export function tickTask({ taskId, observation, route = 'default', home = os.homedir(), now = Date.now() } = {}) {
  if (!taskId || !observation) return { ok: false, exitCode: 1, reason: '--task と --observation は必須です' };

  const task = readState(home, taskId);
  if (!task) return { ok: false, exitCode: 1, reason: `タスク ${taskId} が見つかりません。先に open してください。` };

  const nowMs = now;
  const obsHash = hashObservation(observation);

  // 1) 期限チェック（連続回数より先に評価）
  if (task.expires) {
    const expiresMs = new Date(task.expires).getTime();
    if (nowMs > expiresMs) {
      task.state = 'expired';
      writeState(home, taskId, task);
      return { ok: false, exitCode: 2, reason: '対象が失効しています。同じ対象を追いかけず、別の対象・別の店を選び直してください。', state: 'expired' };
    }

    const openedMs = new Date(task.openedAt).getTime();
    const totalDuration = expiresMs - openedMs;
    const remaining = expiresMs - nowMs;
    if (remaining < totalDuration * 0.25 || remaining < 60 * 60 * 1000) {
      return { ok: false, exitCode: 2, reason: '期限が迫っています。この経路での再試行をやめ、別経路か人へ切り替えてください。' };
    }
  }

  // 2) エスカレート状態のままの tick をブロック
  if (task.state === 'escalate') {
    return { ok: false, exitCode: 2, reason: 'このタスクはエスカレート済みです。escalated で解除するまで、同じ経路の再試行は進捗になりません。' };
  }

  // 3) 連続無進捗チェック
  //    escalateResetAt 以降の tick だけを対象にする
  const resetTs = task.escalateResetAt ? new Date(task.escalateResetAt).getTime() : 0;
  const relevantTicks = task.ticks.filter(t => new Date(t.ts).getTime() >= resetTs);

  // 前回の route を確認（escalateResetAt 以降の最新の tick）
  const lastTick = relevantTicks.length > 0 ? relevantTicks[relevantTicks.length - 1] : null;
  let consecutiveCount = 1; // 今回の分

  if (lastTick) {
    const sameRoute = lastTick.route === route;
    const sameObs = lastTick.observationHash === obsHash;

    if (sameRoute && sameObs) {
      // 前回と同じ route + 同じ observation → 連続を継続
      // escalateResetAt 以降で、今回と同じ observationHash + route の連続を数える
      for (let i = relevantTicks.length - 1; i >= 0; i--) {
        const t = relevantTicks[i];
        if (t.observationHash === obsHash && t.route === route) {
          consecutiveCount++;
        } else {
          break;
        }
      }
    }
    // route が変わったら count=1（今回だけ）
  }

  // 新しい tick を追加（チェック後に保存）
  task.ticks.push({
    ts: isoNow(nowMs),
    observation,
    observationHash: obsHash,
    route,
  });

  if (consecutiveCount >= 3) {
    task.state = 'escalate';
    writeState(home, taskId, task);
    return { ok: false, exitCode: 2, reason: '同じ経路で同じ結果が3回。別経路に切り替えるか人へエスカレーションするまで、同じ経路の再試行は進捗になりません。' };
  }

  writeState(home, taskId, task);
  return { ok: true, exitCode: 0 };
}

/**
 * Record an escalation (解除). Resets consecutive check.
 * @param {object} opts
 * @param {string} opts.taskId
 * @param {string} opts.to
 * @param {string} opts.note
 * @param {string} [opts.home=os.homedir()]
 * @param {number} [opts.now=Date.now()]
 * @returns {{ ok: boolean, exitCode: number, reason?: string }}
 */
export function escalatedTask({ taskId, to, note, home = os.homedir(), now = Date.now() } = {}) {
  if (!taskId || !to || !note) return { ok: false, exitCode: 1, reason: '--task, --to, --note は必須です' };

  const task = readState(home, taskId);
  if (!task) return { ok: false, exitCode: 1, reason: `タスク ${taskId} が見つかりません。` };

  task.escalations.push({ ts: isoNow(now), to, note });
  task.state = 'open';
  task.escalateResetAt = isoNow(now); // この時刻以降の tick だけを連続判定の対象にする
  writeState(home, taskId, task);
  return { ok: true, exitCode: 0 };
}

/**
 * Close a task with concrete evidence.
 * @param {object} opts
 * @param {string} opts.taskId
 * @param {string} opts.evidence
 * @param {string} [opts.actorAccount]
 * @param {string} [opts.home=os.homedir()]
 * @param {number} [opts.now=Date.now()]
 * @returns {{ ok: boolean, exitCode: number, reason?: string }}
 */
export function closeTask({ taskId, evidence, actorAccount, home = os.homedir(), now = Date.now() } = {}) {
  if (!taskId || !evidence) return { ok: false, exitCode: 1, reason: '--task と --evidence は必須です' };

  const task = readState(home, taskId);
  if (!task) return { ok: false, exitCode: 1, reason: `タスク ${taskId} が見つかりません。` };

  if (containsUncertainWord(evidence)) {
    return { ok: false, exitCode: 2, reason: '実物ではありません。注文番号など確定した値を読み戻してから閉じてください。' };
  }

  if (!containsRealWord(evidence)) {
    return { ok: false, exitCode: 2, reason: '証拠に実物の語（注文番号・追跡番号・URL・メール など）がありません。確定した値を読み戻してから閉じてください。' };
  }

  if (task.actorAccount) {
    if (!actorAccount) {
      return { ok: false, exitCode: 2, reason: '操作主体のアカウントが宣言と違います（#105: 個人用アカウントのまま注文しかけた）。--actor-account を指定してください。' };
    }
    if (actorAccount !== task.actorAccount) {
      return { ok: false, exitCode: 2, reason: `操作主体のアカウントが宣言と違います（宣言: ${task.actorAccount}、実際: ${actorAccount}）。#105: 個人用アカウントのまま注文しかけた事例あり。` };
    }
  }

  task.state = 'closed';
  task.closedAt = isoNow(now);
  task.evidence = evidence;
  writeState(home, taskId, task);
  return { ok: true, exitCode: 0 };
}

/**
 * Show status of a task.
 * @param {object} opts
 * @param {string} opts.taskId
 * @param {boolean} [opts.json=false]
 * @param {string} [opts.home=os.homedir()]
 * @returns {{ ok: boolean, exitCode: number, data?: object, reason?: string }}
 */
export function statusTask({ taskId, json: asJson = false, home = os.homedir() } = {}) {
  if (!taskId) return { ok: false, exitCode: 1, reason: '--task は必須です' };

  const task = readState(home, taskId);
  if (!task) return { ok: false, exitCode: 1, reason: `タスク ${taskId} が見つかりません。` };

  if (asJson) {
    return { ok: true, exitCode: 0, data: task };
  }

  const lines = [
    `taskId: ${task.taskId}`,
    `state: ${task.state}`,
    `what: ${task.what}`,
    `doneWhen: ${task.doneWhen}`,
    `kind: ${task.kind}`,
    `openedAt: ${task.openedAt}`,
  ];
  if (task.expires) lines.push(`expires: ${task.expires}`);
  if (task.actorAccount) lines.push(`actorAccount: ${task.actorAccount}`);
  if (task.owner) lines.push(`owner: ${task.owner}`);
  if (task.closedAt) lines.push(`closedAt: ${task.closedAt}`);
  if (task.evidence) lines.push(`evidence: ${task.evidence}`);
  lines.push(`ticks: ${task.ticks.length}`);
  lines.push(`escalations: ${task.escalations.length}`);

  return { ok: true, exitCode: 0, data: lines.join('\n') };
}

/**
 * List tasks.
 * @param {object} opts
 * @param {boolean} [opts.open=false]
 * @param {boolean} [opts.json=false]
 * @param {string} [opts.home=os.homedir()]
 * @returns {{ ok: boolean, exitCode: number, data?: any }}
 */
export function listTasks({ open: onlyOpen = false, json: asJson = false, home = os.homedir() } = {}) {
  const dir = stateDir(home);
  let files;
  try {
    files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  } catch (e) {
    if (e.code === 'ENOENT') return { ok: true, exitCode: 0, data: asJson ? [] : '' };
    throw e;
  }

  const tasks = files.map(f => {
    try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
    catch { return null; }
  }).filter(Boolean);

  const filtered = onlyOpen ? tasks.filter(t => t.state === 'open' || t.state === 'escalate') : tasks;

  if (asJson) {
    return { ok: true, exitCode: 0, data: filtered };
  }

  if (filtered.length === 0) {
    return { ok: true, exitCode: 0, data: onlyOpen ? 'open なタスクはありません' : 'タスクはありません' };
  }

  const lines = filtered.map(t => {
    const status = t.state === 'escalate' ? '🚨' : t.state === 'expired' ? '💀' : t.state === 'closed' ? '✅' : '⏳';
    return `${status} ${t.taskId} [${t.state}] ${t.what} (ticks:${t.ticks.length})`;
  });

  return { ok: true, exitCode: 0, data: lines.join('\n') };
}

// --- CLI ---
function cli(argv) {
  const args = parseArgv(argv);
  const subcommand = args._subcommand;

  if (!subcommand || subcommand === '--help' || subcommand === '-h') {
    console.error(`使い方: node tools/stuck-task-gate.mjs <subcommand> [options]

subcommand:
  open      新規タスクを開く
  tick      進捗を記録する
  escalated エスカレーションを記録する（解除）
  close     タスクを閉じる
  status    タスクの状態を表示
  list      タスク一覧

各サブコマンドのオプションは --help <subcommand> で。`);
    return 1;
  }

  const home = args.home || os.homedir();
  const now = Date.now();

  try {
    let result;

    switch (subcommand) {
      case 'open': {
        if (!args.task || !args.what || !args['done-when']) {
          console.error('open: --task, --what, --done-when は必須です');
          return 1;
        }
        result = openTask({
          taskId: args.task,
          what: args.what,
          doneWhen: args['done-when'],
          kind: args.kind || 'generic',
          expires: args.expires || undefined,
          actorAccount: args['actor-account'] || undefined,
          owner: args.owner || undefined,
          home,
          now,
        });
        break;
      }

      case 'tick': {
        if (!args.task || !args.observation) {
          console.error('tick: --task, --observation は必須です');
          return 1;
        }
        result = tickTask({
          taskId: args.task,
          observation: args.observation,
          route: args.route || 'default',
          home,
          now,
        });
        break;
      }

      case 'escalated': {
        if (!args.task || !args.to || !args.note) {
          console.error('escalated: --task, --to, --note は必須です');
          return 1;
        }
        result = escalatedTask({
          taskId: args.task,
          to: args.to,
          note: args.note,
          home,
          now,
        });
        break;
      }

      case 'close': {
        if (!args.task || !args.evidence) {
          console.error('close: --task, --evidence は必須です');
          return 1;
        }
        result = closeTask({
          taskId: args.task,
          evidence: args.evidence,
          actorAccount: args['actor-account'] || undefined,
          home,
          now,
        });
        break;
      }

      case 'status': {
        if (!args.task) {
          console.error('status: --task は必須です');
          return 1;
        }
        result = statusTask({
          taskId: args.task,
          json: args.json !== undefined,
          home,
        });
        break;
      }

      case 'list': {
        result = listTasks({
          open: args.open !== undefined,
          json: args.json !== undefined,
          home,
        });
        break;
      }

      default:
        console.error(`不明なサブコマンド: ${subcommand}`);
        return 1;
    }

    if (!result.ok) {
      if (result.reason) console.error(result.reason);
      return result.exitCode;
    }

    if (result.data !== undefined) {
      if (typeof result.data === 'string') {
        console.log(result.data);
      } else {
        console.log(JSON.stringify(result.data, null, 2));
      }
    }
    return 0;

  } catch (e) {
    console.error(e.message);
    return 1;
  }
}

if (isEntry(import.meta.url)) {
  process.exitCode = cli(process.argv);
}