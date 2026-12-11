#!/usr/bin/env node
// order-poll-standard.mjs — 015式ポーラー標準実装 (2026-12-09 ふわ作成)
// 015で実績のある仕組みをそのまま設定として固定する:
//  1. orderファイルを指示IDごとに分割して管理する (ファイル全体を1件として扱わない)
//  2. 実行済みID (executed-order-ids-<PC>.json) は二度と起動しない
//  3. 1ケース最大3回まで。終了コードが空でも「未完了→無限再試行」にしない。
//     試行回数は attempts-<PC>.json に永続化し、3回達したら failure flag を立てて次へ進む
//  4. DONE.txt が出たケースは、そのケースの全IDを実行済みへ自動登録する
//  5. 起動前に model-usage.jsonl へ「使ったモデル」を必ず追記する。追記に失敗したら起動しない
//     (記録なし = 実行しない)。--model に渡す値と記録値は同じ変数を使う
//  6. sonnet は reason 10文字未満なら拒否する（既定は opus・理由不要。2026-12-10 金さん指示）
//  7. 定型ジョブ (kind: routine) は安いAIレーン (cheap-code/llm-ask) へ振り分ける。
//     ルーティングは cheap-ai-routing.json (設定ファイル) で決まり、指示文では決めない
//
// 使い方:
//   node order-poll-standard.mjs --pc 019 --order-file <path> --state-dir <path> [--once] [--dry-run]
// 環境変数: ORDER_POLL_LAUNCHER = 実際にClaude Code等を起動するコマンド (テストではモックを渡す)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';

const args = process.argv.slice(2);
function opt(name, def = '') { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; }
const PC = opt('--pc', process.env.PC_ID || 'unknown');
const ORDER_FILE = opt('--order-file');
const STATE_DIR = opt('--state-dir', path.join(process.cwd(), 'order-poll-state'));
const ROUTING_FILE = opt('--routing-file', path.join(path.dirname(new URL(import.meta.url).pathname), 'cheap-ai-routing.json'));
const DRY = args.includes('--dry-run');
const MAX_ATTEMPTS = 3;

const executedFile = path.join(STATE_DIR, `executed-order-ids-${PC}.json`);
const attemptsFile = path.join(STATE_DIR, `attempts-${PC}.json`);
const usageLogFile = path.join(STATE_DIR, 'model-usage.jsonl');
const failedFile = path.join(STATE_DIR, `failed-order-ids-${PC}.json`);

function readJson(file, def) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return def; } }
function writeJson(file, v) { fs.writeFileSync(file, JSON.stringify(v, null, 2) + '\n', 'utf8'); }

let routing = { routineLane: 'cheap-code', routineProvider: 'deepseek', supervisorModel: 'opus' };
try { routing = { ...routing, ...JSON.parse(fs.readFileSync(ROUTING_FILE, 'utf8')) }; } catch {}

// orderファイルを --- 区切りで指示IDごとに分割する
export function parseOrders(text) {
  const blocks = text.split(/^---\s*$/m).map(b => b.trim()).filter(Boolean);
  const orders = [];
  for (const block of blocks) {
    const m = block.match(/指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/) || block.match(/ID\s*[:：]\s*([A-Za-z0-9._-]+)/);
    if (!m) continue;
    const kind = /kind\s*[:：]\s*routine/i.test(block) ? 'routine' : 'supervise';
    orders.push({ id: m[1], kind, body: block });
  }
  return orders;
}

// 起動モデルを決める: 定型は安いAIレーン、統括・判断は supervisorModel。sonnetは理由必須
export function chooseLane(order, routingCfg = routing) {
  if (order.kind === 'routine') return { lane: routingCfg.routineLane, model: routingCfg.routineProvider, reason: 'routine job routed to cheap AI lane (config)' };
  const explicit = order.body.match(/model\s*[:：]\s*(opus|sonnet|haiku|fable)/i);
  const model = explicit ? explicit[1].toLowerCase() : routingCfg.supervisorModel;
  const reason = (order.body.match(/reason\s*[:：]\s*(.+)/i) || [])[1] || '';
  return { lane: 'claude', model, reason: reason.trim() };
}

export function validateLane(lane) {
  if (lane.model === 'sonnet' && (!lane.reason || lane.reason.length < 10)) {
    return 'sonnet は reason 10文字以上が必要です';
  }
  return null;
}

function main() {
  if (!ORDER_FILE) { console.error('order-poll: --order-file が必要です'); process.exit(2); }
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const text = fs.readFileSync(ORDER_FILE, 'utf8');
  const orders = parseOrders(text);
  const executed = new Set(readJson(executedFile, []));
  const failed = new Set(readJson(failedFile, []));
  const attempts = readJson(attemptsFile, {});
  const results = [];

  for (const order of orders) {
    if (executed.has(order.id)) { results.push(`${order.id}: skip (executed)`); continue; }
    if (failed.has(order.id)) { results.push(`${order.id}: skip (failed, flag set)`); continue; }
    if ((attempts[order.id] || 0) >= MAX_ATTEMPTS) {
      failed.add(order.id);
      results.push(`${order.id}: attempts>=${MAX_ATTEMPTS} -> failure flag, move on`);
      continue;
    }
    const lane = chooseLane(order);
    const err = validateLane(lane);
    if (err) { results.push(`${order.id}: rejected (${err})`); failed.add(order.id); continue; }

    // (5) モデル記録が書けなければ起動しない
    const record = { ts: new Date().toISOString(), pc: PC, id: order.id, lane: lane.lane, model: lane.model, reason: lane.reason || null };
    try { fs.appendFileSync(usageLogFile, JSON.stringify(record) + '\n', 'utf8'); }
    catch (e) { results.push(`${order.id}: usage log failed -> do not launch (${e.message})`); continue; }

    attempts[order.id] = (attempts[order.id] || 0) + 1;
    writeJson(attemptsFile, attempts);

    if (DRY) { results.push(`${order.id}: dry-run launch lane=${lane.lane} model=${lane.model} attempt=${attempts[order.id]}`); continue; }

    const launcher = process.env.ORDER_POLL_LAUNCHER || '';
    let exitCode = null; let doneTxt = false;
    if (launcher) {
      const caseDir = path.join(STATE_DIR, 'cases', order.id);
      fs.mkdirSync(caseDir, { recursive: true });
      const r = spawnSync(launcher, [], { shell: true, encoding: 'utf8', windowsHide: true, env: { ...process.env, ORDER_ID: order.id, ORDER_MODEL: lane.model, ORDER_LANE: lane.lane, ORDER_CASE_DIR: caseDir } });
      exitCode = r.status;
      doneTxt = fs.existsSync(path.join(caseDir, 'DONE.txt'));
    }
    // 終了コード空は「成功」でも「無限再試行」でもない。DONE があれば完了登録、
    // 無ければ試行回数で管理し、上限で failure flag を立てて次へ進む (019型ループの根絶)
    if (doneTxt || exitCode === 0) {
      executed.add(order.id);
      results.push(`${order.id}: completed (exit=${exitCode}, done=${doneTxt}) -> registered executed`);
    } else if (attempts[order.id] >= MAX_ATTEMPTS) {
      failed.add(order.id);
      results.push(`${order.id}: exit=${exitCode} attempt=${attempts[order.id]} -> failure flag, move on`);
    } else {
      results.push(`${order.id}: exit=${exitCode} attempt=${attempts[order.id]}/${MAX_ATTEMPTS} -> will retry next poll (bounded)`);
    }
  }
  writeJson(executedFile, [...executed]);
  writeJson(failedFile, [...failed]);
  writeJson(attemptsFile, attempts);
  for (const line of results) console.log(line);
  return results;
}

if (isEntry(import.meta.url)) main();
