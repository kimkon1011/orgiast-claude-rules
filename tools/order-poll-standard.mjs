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
// ORDER_POLL_AUTH_COMMAND = ログイン確認コマンド (既定: claude auth status)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkNewOrder, isInboundOrder, placedAtFromId, readResolved } from './remedy-repeat-guard.mjs';
import { isEntry } from './is-entry.mjs';

const args = process.argv.slice(2);
function opt(name, def = '') { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; }
const PC = opt('--pc', process.env.PC_ID || 'unknown');
const ORDER_FILE = opt('--order-file');
const STATE_DIR = opt('--state-dir', path.join(process.cwd(), 'order-poll-state'));
const ROUTING_FILE = opt('--routing-file', path.join(path.dirname(fileURLToPath(import.meta.url)), 'cheap-ai-routing.json'));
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

// orderファイルを --- または日付付きIDを含む見出しで分割する
export function parseOrders(text) {
  const blocks = text.split(/^---\s*$|(?=^#{1,3}[ \t]+[^\r\n]*20\d{6}-[A-Za-z0-9._-]+)/m).map(b => b.trim()).filter(Boolean);
  const orders = new Map();
  for (const block of blocks) {
    const heading = block.match(/^#{1,3}[ \t]+[^\r\n]*20\d{6}-[A-Za-z0-9._-]+[^\r\n]*/)?.[0];
    // 見出しが指示の境界なら、本文内の他IDへの言及より見出しを優先する。
    const source = heading || block;
    const m = source.match(/指示ID(?:[ \t]*[:：][ \t]*|[ \t]+)([A-Za-z0-9._-]+)/)
      || source.match(/(?:^|[ \t#])指示[ \t]+([A-Za-z0-9._-]+)/m)
      || source.match(/常設指示[ \t]+([A-Za-z0-9._-]+)/)
      || heading?.match(/(20\d{6}-[A-Za-z0-9._-]+)/)
      || block.match(/ID\s*[:：]\s*([A-Za-z0-9._-]+)/);
    if (!m) continue;
    const id = m[1];
    if (orders.has(id)) {
      orders.get(id).body += `\n\n${block}`;
      continue;
    }
    const kind = /kind\s*[:：]\s*routine/i.test(block) ? 'routine' : 'supervise';
    orders.set(id, { id, kind, body: block });
  }
  return [...orders.values()];
}

const ORDER_ID_SRC = String.raw`(20\d{6}-[A-Za-z0-9][A-Za-z0-9._-]*)`;
const KW_SRC = String.raw`(?:(?:追加|訂正|再発行|再|緊急|新規|常設)\s*)*(?:指示ID|依頼ID|指示|依頼|相談|ID)\s*\d*\s*[:：]?\s*`;
const HEADING_KW_RE = new RegExp(String.raw`^[ \t]*(?:【[^】\n]*】[ \t]*)?` + KW_SRC + ORDER_ID_SRC);
const HEADING_MD_RE = new RegExp(String.raw`^[ \t]*#{1,6}[ \t]*(?:【[^】\n]*】[ \t]*)?(?:` + KW_SRC + String.raw`)?` + ORDER_ID_SRC);
// After the ID only end-of-line, whitespace, or an opening bracket may follow (rejects body sentences
// such as "指示 20261210-2030-018-full-throttle（フル稼働）は取り消す。").
function boundaryOk(line, endIdx) {
  const rest = line.slice(endIdx).replace(/^\s+/, '');
  return rest === '' || /^[（(【\[「]/.test(rest);
}
const PLAIN_KW_RE = new RegExp(String.raw`^[ \t]*(?:【[^】\n]*】[ \t]*)?(?:指示ID|依頼ID)\s*[:：]\s*` + ORDER_ID_SRC);
export function headingOrderId(line) {
  const isMd = /^\s*#{1,6}\s/.test(line);
  // markdown headings: all notations incl. bare ID. Plain lines: only "指示ID: X" / "依頼ID: X" (colon required),
  // so body sentences like "指示 20261210-2030-018-full-throttle（フル稼働）は取り消す。" are not treated as new orders.
  const m = isMd ? line.match(HEADING_MD_RE) : line.match(PLAIN_KW_RE);
  if (!m) return null;
  if (!boundaryOk(line, m.index + m[0].length)) return null;
  return m[1];
}
export function normalizeToStandardBlocks(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const out = [];
  for (const line of lines) {
    const id = headingOrderId(line);
    if (id) {
      // 直前の非空行が「そのIDの見出し／指示ID: 行」なら、境界も canonical 行も足さずに元行をそのまま流す。
      // 実害: inbound-router の出力（見出し行の直後に同一IDの平文「指示ID: X」行）で境界が二重にでき、
      // 2ブロック目に本文（種別・作業・### 項目）が分離して失われていた。
      // 隣接していない同一IDの再出現は従来どおり境界を作る（本文の取り違えを防ぐ）。
      let prevNonBlank;
      for (let i = out.length - 1; i >= 0; i--) { if (out[i].trim() !== '') { prevNonBlank = out[i]; break; } }
      const continuesSameOrder = prevNonBlank !== undefined && headingOrderId(prevNonBlank) === id;
      if (!continuesSameOrder) {
        if (prevNonBlank === undefined || prevNonBlank.trim() !== '---') out.push('---');
        // rewrite so parseOrders() (unchanged: "指示ID: X") finds the ID at the block start
        const before = line.slice(0, line.indexOf(id));
        if (!/指示ID\s*[:：]\s*$/.test(before)) out.push('指示ID: ' + id);
      }
    }
    out.push(line);
  }
  return out.join('\n');
}

// 明示的なログアウトだけを保留する。確認不能なら従来の起動処理へ進む。
export function isClaudeLoggedOut(command = process.env.ORDER_POLL_AUTH_COMMAND || 'claude auth status', exec = spawnSync) {
  try {
    const result = exec(command, [], { shell: true, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
    // CLI は未ログインを非ゼロ終了で通知する場合もあるため、明示的なJSONを優先する。
    if (result.error || result.signal) return false;
    return JSON.parse(result.stdout)?.loggedIn === false;
  } catch { return false; }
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

  const direct = orders.filter(order => !isInboundOrder(order));
  const inbound = orders.filter(isInboundOrder);
  const guard = process.env.ORDER_POLL_REPEAT_GUARD !== 'off';
  const skippedFile = path.join(STATE_DIR, 'repeat-skipped.json');
  const skipped = guard ? readJson(skippedFile, []) : [];
  const skippedById = new Map(skipped.map(record => [record.id, record]));
  const resolved = guard ? readResolved() : [];
  const history = [];
  let directPending = false;
  let inboundLaunched = false;
  for (const order of [...direct, ...inbound]) {
    const inboundOrder = isInboundOrder(order);
    // 実行済みやスキップ済みも、後続の指示にとっては過去の依頼。
    if (guard && !inboundOrder) history.push({ ...order, placedAt: placedAtFromId(order.id) });
    if (executed.has(order.id)) { results.push(`${order.id}: skip (executed)`); continue; }
    if (failed.has(order.id)) { results.push(`${order.id}: skip (failed, flag set)`); continue; }
    if ((attempts[order.id] || 0) >= MAX_ATTEMPTS) {
      failed.add(order.id);
      results.push(`${order.id}: attempts>=${MAX_ATTEMPTS} -> failure flag, move on`);
      continue;
    }
    if (guard && !inboundOrder) {
      let record = skippedById.get(order.id);
      if (!record) {
        // 受領が数時間遅れても、指示が出た時点の24時間で判定する。
        const { repeat, message } = checkNewOrder({ orderId: order.id, body: order.body,
          existingEntries: history.slice(0, -1), now: history.at(-1).placedAt, resolved });
        if (repeat) {
          record = { id: order.id, status: 'skip-repeat', kind: repeat.kind, priorIds: repeat.priorIds, message };
          skipped.push(record);
          skippedById.set(order.id, record);
          writeJson(skippedFile, skipped);
          fs.appendFileSync(path.join(STATE_DIR, 'remedy-repeat-alert.md'), `- ${message}\n`, 'utf8');
        }
      }
      if (record) {
        results.push(`${order.id}: skip (同じ対策の繰り返し: kind=${record.kind} 前回=${record.priorIds.join(', ')})`);
        continue;
      }
    }
    if (!inboundOrder) directPending = true;
    if (inboundOrder && (directPending || inboundLaunched)) continue;
    const lane = chooseLane(order);
    const err = validateLane(lane);
    if (err) { results.push(`${order.id}: rejected (${err})`); failed.add(order.id); continue; }

    const launcher = process.env.ORDER_POLL_LAUNCHER || '';
    if (!DRY && launcher && lane.lane === 'claude' && isClaudeLoggedOut()) {
      results.push(`${order.id}: ログイン切れのため起動を保留（確認時刻: ${new Date().toISOString()}）`);
      continue;
    }

    // (5) モデル記録が書けなければ起動しない
    const record = { ts: new Date().toISOString(), pc: PC, id: order.id, lane: lane.lane, model: lane.model, reason: lane.reason || null };
    try { fs.appendFileSync(usageLogFile, JSON.stringify(record) + '\n', 'utf8'); }
    catch (e) { results.push(`${order.id}: usage log failed -> do not launch (${e.message})`); continue; }

    attempts[order.id] = (attempts[order.id] || 0) + 1;
    writeJson(attemptsFile, attempts);

    if (inboundOrder) inboundLaunched = true;
    if (DRY) { results.push(`${order.id}: dry-run launch lane=${lane.lane} model=${lane.model} attempt=${attempts[order.id]}`); continue; }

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
