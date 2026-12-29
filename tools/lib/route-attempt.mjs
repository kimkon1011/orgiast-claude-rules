import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VALID_KINDS = new Set(['progress', 'waiting', 'error', 'done', 'instruct']);
const DEFAULT_CONFIG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config/route-attempt.json');

function instant(value, label) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new TypeError(`${label} は有効な ISO 日時である必要があります: ${value}`);
  return ms;
}

function validateAttempt(attempt) {
  if (!attempt || typeof attempt !== 'object') throw new TypeError('attempt が不正です');
  instant(attempt.startedAt, 'startedAt');
  if (attempt.stoppedAt !== undefined) instant(attempt.stoppedAt, 'stoppedAt');
  if (!Array.isArray(attempt.events)) throw new TypeError('events は配列である必要があります');
  for (const event of attempt.events) {
    if (!VALID_KINDS.has(event?.kind)) throw new TypeError(`未知の event kind です: ${event?.kind}`);
    instant(event.at, `event.at (${event.kind})`);
  }
}

export function loadConfig(file = DEFAULT_CONFIG) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function judgeAttempt(attempt, { now, lane, config, routesRemaining }) {
  validateAttempt(attempt);
  const nowMs = instant(now, 'now');
  const events = attempt.events
    .filter(event => instant(event.at, 'event.at') <= nowMs)
    .sort((a, b) => instant(a.at, 'event.at') - instant(b.at, 'event.at'));
  const validDone = [...events].reverse().find(event => event.kind === 'done' && typeof event.evidence === 'string' && event.evidence.trim());
  if (validDone) return { state: 'succeeded', reason: 'evidence' };
  const emptyDone = events.some(event => event.kind === 'done' && !(typeof event.evidence === 'string' && event.evidence.trim()));
  const prefix = emptyDone ? 'done-without-evidence;' : '';
  if (attempt.stoppedAt !== undefined && instant(attempt.stoppedAt, 'stoppedAt') <= nowMs) {
    return { state: 'failed', reason: `${prefix}stopped` };
  }
  const lastProgressIndex = events.findLastIndex(event => event.kind === 'progress');
  const afterProgress = events.slice(lastProgressIndex + 1);
  if (afterProgress.some(event => event.kind === 'error')) return { state: 'failed', reason: `${prefix}error` };
  const waiting = [...afterProgress].reverse().find(event => event.kind === 'waiting');
  if (waiting) {
    const kind = waiting.waitingFor?.kind;
    if (typeof kind !== 'string' || !kind) throw new TypeError('waiting.waitingFor.kind は空でない文字列である必要があります');
    if (!config.humanKinds.includes(kind)) return { state: 'failed', reason: `${prefix}waiting-non-human-kind:${kind}` };
    if (routesRemaining > 0) return { state: 'failed', reason: `${prefix}waiting-before-routes-exhausted:${kind}` };
    return { state: 'waiting-human', reason: `${prefix}waiting-human:${kind}` };
  }
  const lastProgress = [...events].reverse().find(event => event.kind === 'progress');
  const since = lastProgress ? instant(lastProgress.at, 'progress.at') : instant(attempt.startedAt, 'startedAt');
  const limit = config.lanes[lane]?.noProgressMin ?? config.lanes.default.noProgressMin;
  if (nowMs - since >= limit * 60_000) return { state: 'failed', reason: `${prefix}no-progress:${limit}m` };
  return { state: 'running', reason: prefix ? `${prefix}within-limit` : 'within-limit' };
}

export function routesRemainingFor(task, attempt, now = undefined) {
  const index = task.routes.findIndex(route => route.id === attempt.route);
  if (index < 0) throw new TypeError(`attempt の route が routes にありません: ${attempt.route}`);
  const nowMs = now === undefined ? Infinity : instant(now, 'now');
  const attempted = new Set(task.attempts.filter(item => instant(item.startedAt, 'startedAt') <= nowMs).map(item => item.route));
  return task.routes.slice(index + 1).filter(route => !attempted.has(route.id)).length;
}

export function decideTask(task, { now, config }) {
  if (!task || !Array.isArray(task.routes) || !Array.isArray(task.attempts)) throw new TypeError('task の routes/attempts が不正です');
  const nowMs = instant(now, 'now');
  const routes = new Map(task.routes.map(route => [route.id, route]));
  if (routes.size !== task.routes.length) throw new TypeError('route id が重複しています');
  const activeAttempts = task.attempts.filter(attempt => instant(attempt.startedAt, 'startedAt') <= nowMs);
  const attempted = new Set(activeAttempts.map(attempt => attempt.route));
  if (attempted.size !== activeAttempts.length) throw new TypeError('1つの route に複数の attempt があります');
  const log = activeAttempts.map(attempt => {
    const route = routes.get(attempt.route);
    if (!route) throw new TypeError(`未知の route です: ${attempt.route}`);
    return { attemptId: attempt.id, route: attempt.route, ...judgeAttempt(attempt, {
      now, lane: route.lane, config, routesRemaining: routesRemainingFor(task, attempt, now),
    }) };
  });
  const succeeded = log.some(item => item.state === 'succeeded');
  const stop = [];
  if (succeeded) {
    for (const attempt of activeAttempts) {
      const state = log.find(item => item.attemptId === attempt.id).state;
      if (state !== 'succeeded' && (attempt.stoppedAt === undefined || instant(attempt.stoppedAt, 'stoppedAt') > nowMs)) stop.push(attempt.id);
    }
    return { status: 'done', stop, start: [], log, humanAsk: null };
  }
  for (const attempt of activeAttempts) {
    const state = log.find(item => item.attemptId === attempt.id).state;
    if (state === 'failed' && (attempt.stoppedAt === undefined || instant(attempt.stoppedAt, 'stoppedAt') > nowMs)) stop.push(attempt.id);
  }
  const running = log.some(item => item.state === 'running');
  const failed = log.some(item => item.state === 'failed');
  let start = [];
  // 並行 group の片方が動作中でも、別の片方が失敗した時点で次の経路へ進む。
  if (!running || failed) {
    const first = task.routes.find(route => !attempted.has(route.id));
    if (first) start = first.group
      ? task.routes.filter(route => route.group === first.group && !attempted.has(route.id)).map(route => route.id)
      : [first.id];
  }
  if (start.length) return { status: 'running', stop, start, log, humanAsk: null };
  if (running) return { status: 'running', stop, start, log, humanAsk: null };
  const human = log.find(item => item.state === 'waiting-human');
  if (human) {
    const kind = human.reason.split(':').at(-1);
    return { status: 'need-human', stop, start, log, humanAsk: { kind, tried: log.map(({ route, state, reason }) => ({ route, state, reason })) } };
  }
  return { status: 'exhausted', stop, start, log, humanAsk: null };
}

export function summarizeJa(decision, task) {
  const routeName = id => task.routes.find(route => route.id === id)?.label ?? id;
  const lines = [`status: ${decision.status}`];
  if (decision.stop.length) lines.push(`止める作業: ${decision.stop.join(', ')}`);
  if (decision.start.length) lines.push(`起動する経路: ${decision.start.map(routeName).join(', ')}`);
  for (const item of decision.log) lines.push(`試行 ${item.attemptId} (${routeName(item.route)}): ${item.state} / ${item.reason}`);
  if (decision.humanAsk) lines.push(`人への確認: ${decision.humanAsk.kind}`);
  return lines.join('\n');
}
