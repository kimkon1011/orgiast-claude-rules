#!/usr/bin/env node
import { enqueueLimit } from './lib/usage-resume-queue.mjs';
import { readHandoff, handoffLockEnabled } from './lib/handoff-store.mjs';
import fs from 'node:fs';
import { rotate, MAX_BYTES } from './next-session-rotate.mjs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { isEntry } from './is-entry.mjs';
import { autoResumeAllowed } from './lib/auto-resume-policy.mjs';
import { DEFAULT_REPO_MAP, parseRepoMap } from './feedback-to-issues.mjs';
import { ledgerRows, runTaskLedger } from './task-ledger.mjs';
import { alternateCheapProvider, autoSessionExecutor, buildClaudeHeadlessArgs, buildCheapCodeArgs, buildCodexDoArgs, cheapProvidersAllCooling, codexDoLaneEnabled, claudeFallbackEnabled, prepareExecutorRoot, recordFallbackToClaude, recordSkippedNoExecutor } from './auto-session-executor.mjs';
import { isLaneIncompatible } from './lib/lane-incompatible.mjs';
import { sweepFile as sweepRescueTodoFile } from './rescue-todo-sweep.mjs';
import { evaluateClaudeSeatGuard, formatClaudeSeatGuardSkip } from './lib/claude-seat-guard.mjs';

function fallbackSanitizeClaudeSupervisorEnv(parentEnv = process.env) {
  const clean = {};
  for (const [key, value] of Object.entries(parentEnv || {})) {
    const upper = String(key || '').toUpperCase();
    const retained = upper === 'CLAUDE_CODE_GIT_BASH_PATH' || upper === 'CLAUDE_CLI'
      || upper === 'CLAUDE_CLI_PATH' || upper === 'CLAUDE_BIN';
    const inherited = upper.startsWith('ANTHROPIC_') || upper === 'CLAUDE_CONFIG_DIR';
    const leaked = !retained && (upper === 'CLAUDECODE' || upper.startsWith('CLAUDE_CODE_')
      || upper.startsWith('CLAUDE_AGENT_SDK_') || upper === 'CLAUDE_PID'
      || upper.startsWith('CLAUDE_PREVIEW_') || upper.startsWith('MCP_'));
    if (inherited || !leaked) clean[key] = value;
  }
  return clean;
}

export async function loadClaudeExeHelpers(importModule = (specifier) => import(specifier), warn = console.error) {
  try {
    const helpers = await importModule('./claude-exe.mjs');
    if (typeof helpers.findClaudeInVersionedDir !== 'function' || typeof helpers.sanitizeClaudeSupervisorEnv !== 'function') {
      throw new Error('必要な export がありません');
    }
    return helpers;
  } catch (error) {
    warn(`[auto-session] claude-exe.mjs を読み込めないため実体探索だけスキップします: ${String(error?.message || error).split(/\r?\n/)[0]}`);
    return { findClaudeInVersionedDir: () => null, sanitizeClaudeSupervisorEnv: fallbackSanitizeClaudeSupervisorEnv };
  }
}

const { findClaudeInVersionedDir, sanitizeClaudeSupervisorEnv } = await loadClaudeExeHelpers();

export { autoSessionExecutor } from './auto-session-executor.mjs';

const __dirname = import.meta.dirname;
const REPO_ROOT = path.resolve(__dirname, '..');
const MARKER = '<!-- NEXT-SESSION v1 -->';
const SIX_HOURS = 6 * 60 * 60 * 1000;
let seatGuardCache = null;
export const ROLE_NAMES = ['tester', 'system-review', 'cost-check'];
export const DEFAULT_REPO = path.resolve(import.meta.dirname, '..');
export const BUILTIN_REPO_BY_KEYWORD = {
  TETSUKO: 'C:\\Users\\user\\Documents\\tetsuko-unified',
  tetsuko: 'C:\\Users\\user\\Documents\\tetsuko-unified',
  SKU: 'C:\\Users\\user\\Documents\\tetsuko-unified',
  '/spec': 'C:\\Users\\user\\Documents\\tetsuko-unified',
  formatDim: 'C:\\Users\\user\\Documents\\tetsuko-unified',
  プライバシーポリシー: 'C:\\Users\\user\\Documents\\tetsuko-unified',
};

export function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function firstBlockBounds(md) {
  const first = md.indexOf(MARKER);
  if (first < 0) return { start: 0, end: md.length };
  const second = md.indexOf(MARKER, first + MARKER.length);
  return { start: first, end: second < 0 ? md.length : second };
}

export function sectionFrom(block, heading) {
  const escapedHeading = String(heading).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^##[ \\t]+${escapedHeading}(?=[ \\t（(]|$).*$`, 'm');
  const match = re.exec(block);
  if (!match) return '';
  const start = match.index;
  const afterHeading = match.index + match[0].length;
  const rest = block.slice(afterHeading);
  const next = /^##[ \t]+.+$/m.exec(rest);
  return block.slice(start, next ? afterHeading + next.index : block.length).replace(/[\r\n]+$/, '');
}

export function splitHandoffSegments(block) {
  const source = String(block ?? '');
  const headings = [...source.matchAll(/^##[ \t]+次の1目的(?=[ \t（(]|$).*$/gm)];
  if (headings.length <= 1) return [{ start: 0, end: source.length, text: source }];
  const starts = [0, ...headings.slice(1).map((match) => match.index)];
  return starts.map((start, index) => {
    const end = starts[index + 1] ?? source.length;
    return { start, end, text: source.slice(start, end) };
  });
}

export function parseHandoff(md) {
  const source = String(md ?? '');
  const { start, end } = firstBlockBounds(source);
  const block = source.slice(start, end);
  const todos = [];
  const todoBlocks = [];
  const todoSegments = [];
  const sectionsByBlock = {};
  const sectionsBySegment = {};
  const markerStarts = [...source.matchAll(/<!-- NEXT-SESSION v1 -->/g)].map((match) => match.index);
  const blocks = markerStarts.length
    ? markerStarts.map((blockStart, index) => source.slice(blockStart, markerStarts[index + 1] ?? source.length))
    : [source];
  for (const [blockIndex, currentBlock] of blocks.entries()) {
    const segments = splitHandoffSegments(currentBlock);
    for (const [segmentIndex, segment] of segments.entries()) {
      const segmentId = `${blockIndex + 1}:${segmentIndex + 1}`;
      sectionsBySegment[segmentId] = handoffSections(segment.text);
      if (segmentIndex === 0) sectionsByBlock[blockIndex + 1] = sectionsBySegment[segmentId];
    }
    const todoHeading = /^##[ \t]+残TODO(?=[ \t（(]|$).*$/m.exec(currentBlock);
    const todoSection = sectionFrom(currentBlock, '残TODO');
    const todoSegmentIndex = todoHeading == null
      ? -1
      : segments.findIndex((segment) => todoHeading.index >= segment.start && todoHeading.index < segment.end);
    const todoSegmentId = todoSegmentIndex < 0 ? null : `${blockIndex + 1}:${todoSegmentIndex + 1}`;
    const lines = todoSection.split(/\r?\n/).slice(1);
    for (let index = 0; index < lines.length;) {
      const match = lines[index].match(/^\s*\d+[.)、]\s+(.+?)\s*$/);
      if (!match) { index += 1; continue; }
      const todoLines = [match[1]];
      index += 1;
      let blankCount = 0;
      while (index < lines.length) {
        const line = lines[index];
        // インデントのない散文や、空行後の独立したリストは TODO の外側。
        if (/^\S/.test(line) && (blankCount > 0 || !/^[-*]\s+/.test(line))) break;
        if (/^\s*\d+[.)、]\s+/.test(line) || /^##[ \t]+/.test(line) || /^\s*---\s*$/.test(line)) break;
        if (!line.trim()) {
          blankCount += 1;
          if (blankCount >= 2) break;
        } else {
          while (blankCount > 0) { todoLines.push(''); blankCount -= 1; }
          todoLines.push(line);
        }
        index += 1;
      }
      todos.push(todoLines.join('\n'));
      todoBlocks.push(blockIndex + 1);
      todoSegments.push(todoSegmentId);
    }
  }
  return { block, todos, todoBlocks, todoSegments, sections: sectionsByBlock[1], sectionsByBlock, sectionsBySegment };
}

function handoffSections(block) {
  const sections = {};
  const purpose = sectionFrom(block, '次の1目的');
  // 2026-09-08 / 2026-09-11: クローズ済み目的の対象・完了条件が別件TODOへ混入した。
  // 打消し線のある目的の残骸は除外し、汎用の読み物案内は維持する。
  const closedPurpose = /~~[^~]*~~/.test(purpose);
  for (const name of ['対象', '完了条件', '触る前に読む memory']) {
    if (closedPurpose && name !== '触る前に読む memory') continue;
    // 実ファイルでは旧ハンドオフの前置きが水平線の後、次の目的見出しの前にある。
    // その前置きを直前の memory 節の値として子セッションへ渡さない。
    const value = sectionFrom(block, name).replace(/\r?\n\s*---\s*(?:\r?\n|$)[\s\S]*$/, '').replace(/[\r\n]+$/, '');
    if (value) sections[name] = value;
  }
  return sections;
}

export function sectionsForTodo(parsed, todo) {
  if (parsed.sectionsByBlock == null) return parsed.sections ?? {};
  const index = parsed.todos.indexOf(todo);
  if (index < 0) return {};
  const blockIndex = parsed.todoBlocks[index];
  if (parsed.sectionsByBlock[blockIndex] == null) return {};
  if (parsed.todoSegments != null && parsed.sectionsBySegment != null) {
    const segmentId = parsed.todoSegments[index];
    const sections = parsed.sectionsBySegment[segmentId] ?? {};
    // 「対象」「完了条件」はそのセグメントの「次の1目的」(=残TODOの先頭項目、session-close の
    // 規約で必ずそう並ぶ)専用の記述。同じセグメント内の2件目以降は自己完結した別件のTODOなので、
    // 他タスクの対象・完了条件を押し付けない(2026-09-17実測: 選ばれたTODOが mistral skip なのに
    // 対象・完了条件は前日の別タスク register-*.mjs のままという混成 handoff が生成されていた)。
    // 「触る前に読む memory」は汎用の道しるべなので、先頭以外にも残す。
    const firstIndexForSegment = parsed.todoSegments.indexOf(segmentId);
    if (index !== firstIndexForSegment) {
      const { '対象': omitTarget, '完了条件': omitDone, ...rest } = sections;
      return rest;
    }
    return sections;
  }
  return parsed.sectionsByBlock[blockIndex] ?? {};
}

export function todoExclusionReason(todo, today = new Date()) {
  const text = String(todo);
  const body = text.replace(/^\s*\d+[a-z]?[.)、]\s*/i, '').trim();
  const parenthesized = (body.startsWith('（') && body.endsWith('）')) || (body.startsWith('(') && body.endsWith(')'));
  const referenceOnly = (!/\*\*.+?\*\*/s.test(body)
    && /(下に|上記|前ブロック|旧引き継ぎ).{0,20}(残して|そのまま|参照|有効)/s.test(body))
    // 「以下は下の別ブロックの残TODO（1〜14）…」型の案内文は太字を含むので上の条件では拾えない。
    // 実物でこれが採用され、子セッションに案内文だけを渡すところだった。
    || /^以下は.{0,40}ブロックの残TODO/s.test(body)
    // 「…残TODO（…）は下の旧ブロックに全部残っている」型の**ポインタ行**。旧ブロックを指すだけで
    // 作業内容を持たないが、上の「下に…残して」も「^以下は…」も語形が合わず素通りしていた
    // (2026-09-18実測: next-session.md 174/215 行が採用され続け、実体は既に完了/ブロック中だった)。
    // 実作業を巻き込まないよう「ブロック/下に」＋文末の「残っている」に限定する。
    || /(下の(旧)?ブロック|前のブロック|下に).{0,20}(全部|すべて)?残って(いる|います)[。\s]*$/.test(body);
  if (parenthesized || referenceOnly) return '参照のみ（作業内容が無い）';
  if (/~~[^~]*~~/.test(text)) return '取り消し線（完了済み）';
  // 2026-09-28実測: 完了の印が `~~…~~` 以外に `[完了 2026-09-27 #584] …` の形で書かれた項目があり、
  // この規則に該当せず素通りして、完了済みTODOが次の1目的に選ばれた
  // (runs/2026-09-28-manifest.json の selectedTodos[0] が実物。自動セッション1回分を消費)。
  // 行頭の印だけを見る。本文中の「完了」(例「完了報告の文面を直す」)を拾うと生きたTODOを落とすので
  // アンカーは外さない。生成側 next-session-rotate.mjs の同判定と二重に塞ぐ。
  if (/^(?:\*\*)?\s*(?:\[完了|\[[xX]\]|✅)/.test(body)) return '完了済み（印あり）';
  if (/(要判断|判断待ち|未決)/.test(text)) return '判断待ち';
  // 2026-09-25実測: 「〜するか」で終わる**意思決定型**のTODO（実物:「マキモノ出品を通すか、
  // 既存 `md-8dac5cb2` への追記にするか」）が除外されず、launcher がこれを「次の1目的」に採用して
  // 実作業ゼロの空振りセッションを生んだ。二者択一の判断そのものが成果物で、子セッションは
  // 決定権を持たない（外部への公開可否を含むため独断で決められない）ので、実行TODOにしない。
  // ⚠️ 単純な /するか/ は使えない: 本物のTODOの本文にも「〜するか」が現れる（この除外規則自身を
  // 直す起票が実例）ため、末尾にアンカーを打ち、末尾の「（作業場所:…）（更新:…）」を除いた
  // 本体が疑問の「か」で終わる時だけ除外する。戻り値は上の既存カテゴリに相乗りする。
  const decisionBody = body.replace(/(?:\s*（(?:作業場所|更新):[^）]*）)+\s*$/, '').trim();
  if (/[うくすつぬぶむる]か[。？?]?$/.test(decisionBody)) return '判断待ち';
  if (/ブロック中/.test(text)) return 'ブロック中';
  if (/(別|他)セッション/.test(text) && /(着手|進行中|作業中|未コミット差分)/.test(text)) return '他セッションが着手中';
  // 2026-09-25実測: 「⛔ 2〜5 を再度このPCで回さないこと」という**禁止メモ**が除外されず、
  // launcher が毎晩これを「次の1目的」に採用し続けた(実作業ゼロの空振り)。既存3語形は
  // 「〜ない」の語尾が違うだけで意味は同じなので、語形を一般化して拾う。
  // 「実行しないと壊れる」のような**必要条件**を巻き込まないよう、禁止は「こと」で名詞化
  // されているか、再実行抑止の副詞(再度/二度と/再実行)を伴う場合に限る((?!と) で二重に守る)。
  if (/(このPC|再度|二度と|再実行|もう一度)[^。\n]{0,30}?(回さない|実行しない|着手しない|試さない|やらない|触らない)(?!と)こと/.test(text)
    || /このPC(では実行不可|の残TODOではない|で再試行させない)/.test(text)) return 'このPCでは実行不可';
  // ⛔ は next-session.md の慣行で「ブロック中／実行対象外」を意味する見出し記号。項目の
  // 先頭に付いた ⛔ は作業内容を持たない注意書きなので、語形に依存せず除外する(防御の二重化)。
  if (/^\s*(?:\d+[a-z]?[.)、]\s*)?(?:\*\*)?\s*⛔/.test(body)) return 'ブロック中';
  // 2026-09-27実測: 見出し行そのものが項目として混入した実物がある。回転後の next-session.md 先頭に
  // `1. ### 触る前に読む memory` が並び、launcher がこれを次の1目的に採用して実作業ゼロの回を
  // 1回消費した(runs/2026-09-27-manifest.json)。作業内容を持たない見出しは語形に依存せず除外する
  // (生成側 next-session-rotate.mjs の見出し境界と二重の防御)。
  if (/^#{1,6}\s/.test(body)) return '見出しのみ（作業内容が無い）';
  const todayNumber = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  // 「2026-10-30 22:00 JST 以降」のような時刻付きゲートも拾う（2026-10-29 実測:
  // 「【2026-10-30 22:00 JST 以降に着手・それより前は着手しない】」が時刻付きのため
  // 日付だけの正規表現に一致せず、quota-sweep:codex が着手禁止の目標に8tick使い切って
  // 4連続 exhausted で停止した）。日付だけは従来どおり dateNumber 比較、時刻付きは
  // JST（UTC+9）表記を絶対時刻に変換して「現在より未来なら除外」で判定する。
  for (const match of text.matchAll(/(\d{4})-(\d{2})-(\d{2})(?:\s(\d{1,2}):(\d{2})\s*JST)?\s*以降/g)) {
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    if (!match[4]) {
      if (Number(`${match[1]}${match[2]}${match[3]}`) > todayNumber) return `${date}以降`;
      continue;
    }
    const gated = Date.parse(`${date}T${match[4]}:${match[5]}+09:00`);
    if (Number.isFinite(gated) && gated > today.getTime()) return `${date} ${match[4]}:${match[5]} JST以降`;
  }
  // 外部（kim・取引先・他PC）の操作待ちは、待っている間だけ寝かせる。TODO に
  // 「（再確認: YYYY-MM-DD）」と書くと、その日が来るまで自動セッションに選ばれず、
  // 日付を過ぎれば通常のTODOに戻る（2026-11-02〜04実測: 毎晩同じ確認でセッションを1本消費）。
  // next-session-rotate はこの除外規則を使わないので、行自体はキューに残り続ける＝埋没しない。
  for (const match of text.matchAll(/再確認\s*[:：]\s*(\d{4})-(\d{2})-(\d{2})/g)) {
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    if (Number(`${match[1]}${match[2]}${match[3]}`) > todayNumber) return `${date}まで再確認待ち`;
  }
  if (/(契約が必要|契約待ち|原価待ち|入金|支払|kim相談|kim に相談|kim と話す|人間の作業|人間しか|人間専用|human-only|要東邦鋼業側で確認|個別写真|撮影|電話|郵送|捺印|OAuth初回同意|アカウント作成|kim待ち|kim の判断|kimの判断|kim の同意|kimの同意|判断を仰|同意を得てから|同意が必要|OS管理操作|管理者権限が必要)/.test(text)) return '人間の作業が前提';
  return '';
}

export function dedupeKey(todo) {
  const text = String(todo);
  // 受付ID付きの行は ID そのものを鍵にする。同じ報告が別ブロックへ別表記でコピーされると
  // 先頭40文字が食い違って別項目に見え、1晩に2回実行されうる(2026-09-02 実データで two-copy 状態を確認)。
  const receipt = text.match(/\[FB:([^\]\s]+)\]/);
  if (receipt) return `FB:${receipt[1]}`;
  return text
    .replace(/^\s*\d+[a-z]?[.)、]\s*/i, '')
    .replace(/[\*~`]/g, '')
    .replace(/[\s　]+/g, '')
    .slice(0, 40);
}

function emphasizedTitleKey(todo) {
  const text = String(todo).replace(/^\s*\d+[a-z]?[.)、]\s*/i, '');
  const match = text.match(/^\*\*(.+?)\*\*/s);
  return match ? dedupeKey(match[1]) : '';
}

export function todoExclusionReasons(todos, today = new Date()) {
  const seenKeys = new Set();
  const seenTitles = new Set();
  return todos.map((todo) => {
    const key = dedupeKey(todo);
    const titleKey = emphasizedTitleKey(todo);
    const duplicate = (key && seenKeys.has(key)) || (titleKey && seenTitles.has(titleKey));
    if (duplicate) return '重複（先の項目と同一）';
    const reason = todoExclusionReason(todo, today);
    // 除外される項目に鍵を主張させない。除外済みのコピーが先に並んでいるだけで
    // 実行可能なコピーが「重複」に落ち、結果として1件も実行されなくなる
    // (2026-09-02: 保留語を含む旧コピーが先頭ブロックにあり、この順序で潰れる寸前だった)。
    if (!reason) {
      if (key) seenKeys.add(key);
      if (titleKey) seenTitles.add(titleKey);
    }
    return reason;
  });
}

export function dedupeTodos(todos) {
  const reasons = todoExclusionReasons(todos);
  return todos.filter((_, index) => reasons[index] !== '重複（先の項目と同一）');
}

export function filterTodos(todos, today = new Date()) {
  const reasons = todoExclusionReasons(todos, today);
  return todos.filter((_, index) => !reasons[index]);
}

// SLA レーンの中では「即実行(不具合)」が「当日夜(要望)」より必ず先。
// 注入順(API の行順)のままだと、要望が先に並んでいるだけで不具合が繰り越しに落ち、
// 最も急ぐものが翌夜まで待たされる(2026-09-02 実データで発生)。
function slaPriority(todo) {
  return String(todo).includes('【即実行') ? 0 : 1;
}

export function selectTodoLanes(todos, { count = 1, slaCount = 4 } = {}) {
  const runnable = filterTodos(todos);
  const allSla = runnable
    .filter((todo) => String(todo).includes('[FB:'))
    // 同順位は注入順を保つため安定ソートに任せる(Array#sort は ES2019 以降 stable)。
    .sort((a, b) => slaPriority(a) - slaPriority(b));
  const sla = allSla.slice(0, slaCount);
  const slaSet = new Set(allSla);
  const normal = runnable.filter((todo) => !slaSet.has(todo)).slice(0, count);
  return { sla, normal, selected: [...sla, ...normal], slaTotal: allSla.length, slaOverflow: Math.max(0, allSla.length - sla.length) };
}

export function logSlaOverflow(lanes, log = console.log) {
  if (!lanes.slaOverflow) return;
  log(`auto-session: SLA対象 ${lanes.slaTotal}件のうち ${lanes.sla.length}件を今夜実行、${lanes.slaOverflow}件は翌夜に繰り越し（--sla-count で調整可）`);
}

function existingOrDefault(candidate, exists) {
  if (exists(candidate)) return candidate;
  return DEFAULT_REPO;
}

export function loadConfig(homeDir, readFile = fs.readFileSync) {
  try {
    const parsed = JSON.parse(readFile(path.join(homeDir, '.claude', 'auto-session.json'), 'utf8'));
    const repoByKeyword = Object.fromEntries(Object.entries(parsed?.repoByKeyword ?? {}).filter(([key, value]) => key && typeof value === 'string'));
    return { historyCwd: typeof parsed?.historyCwd === 'string' ? parsed.historyCwd : '', repoByKeyword: { ...BUILTIN_REPO_BY_KEYWORD, ...repoByKeyword } };
  } catch {
    return { historyCwd: '', repoByKeyword: { ...BUILTIN_REPO_BY_KEYWORD } };
  }
}

export function pickCwd(todoText, exists = fs.existsSync, rules = {}) {
  const text = String(todoText);
  const candidate = Object.entries(rules).find(([keyword]) => text.includes(keyword))?.[1] ?? DEFAULT_REPO;
  return existingOrDefault(candidate, exists);
}

function cwdSlug(cwd) {
  return String(cwd ?? '').replace(/[^A-Za-z0-9]/g, '-');
}

function defaultListDirs(projectsDir) {
  return fs.readdirSync(projectsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(projectsDir, entry.name));
}

function defaultNewestTranscript(bucket) {
  return fs.readdirSync(bucket).filter((name) => name.endsWith('.jsonl')).map((name) => {
    const file = path.join(bucket, name);
    return { path: file, mtimeMs: fs.statSync(file).mtimeMs };
  }).sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
}

function defaultReadCwd(file) {
  const content = fs.readFileSync(file, 'utf8');
  const match = content.match(/"cwd"\s*:\s*("(?:\\.|[^"\\])*")/);
  if (!match) return '';
  try { return JSON.parse(match[1]); } catch { return ''; }
}

export function detectHistoryCwd({
  projectsDir,
  listDirs = defaultListDirs,
  newestTranscript = defaultNewestTranscript,
  readCwd = defaultReadCwd,
  exists = fs.existsSync,
}) {
  let buckets = [];
  try {
    buckets = listDirs(projectsDir).map((entry) => {
      const bucket = typeof entry === 'string' ? entry : entry.path;
      let transcript;
      try { transcript = newestTranscript(bucket); } catch { transcript = null; }
      if (typeof transcript === 'string') transcript = { path: transcript, mtimeMs: 0 };
      return { bucket, transcript };
    }).filter(({ transcript }) => transcript?.path).sort((a, b) => (b.transcript.mtimeMs ?? 0) - (a.transcript.mtimeMs ?? 0));
  } catch { return DEFAULT_REPO; }

  for (const { bucket, transcript } of buckets) {
    let cwd;
    try { cwd = readCwd(transcript.path); } catch { continue; }
    const bucketName = path.basename(bucket);
    const alternatives = [cwd];
    if (/^[A-Za-z]:[\\/]/.test(cwd)) alternatives.push(`${cwd[0] === cwd[0].toLowerCase() ? cwd[0].toUpperCase() : cwd[0].toLowerCase()}${cwd.slice(1)}`);
    const matched = alternatives.find((candidate) => cwdSlug(candidate) === bucketName);
    if (matched && exists(matched)) return matched;
  }
  return DEFAULT_REPO;
}

export function buildChildArgs(repoCwd, historyCwd) {
  // 実体は auto-session-executor.mjs(共有部品)。next-session-launch と同じ組立を使う。
  return buildClaudeHeadlessArgs({ repoCwd, historyCwd });
}

function numericVersion(entry) {
  const normalized = String(entry).replace(/\\/g, '/');
  const match = normalized.match(/anthropic\.claude-code-([0-9]+(?:\.[0-9]+)*)(?:-[^/]+)?(?:\/|$)/i);
  return match ? match[1].split('.').map(Number) : null;
}

function compareVersion(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

// デスクトップ版の通常インストール先(%APPDATA%\Claude\claude-code\<版>\<ハッシュ>\claude.exe)。
// VSCode 拡張しか見ていなかったため、デスクトップ版しか無い機体では 'claude' に落ちて
// PATH の claude.cmd を掴み、shell 無し spawn で ENOENT になっていた(2026-10-17 実測)。
function installedClaudeExe(env = process.env) {
  const appData = env.APPDATA || (env.USERPROFILE ? path.join(env.USERPROFILE, 'AppData', 'Roaming') : '');
  if (!appData) return '';
  return findClaudeInVersionedDir(path.join(appData, 'Claude', 'claude-code'), {
    listDir: (dir) => { try { return fs.readdirSync(dir); } catch { return []; } },
    exists: (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } },
  }) || '';
}

export function resolveClaudeExe(entries, claudeCli = process.env.CLAUDE_CLI) {
  if (claudeCli) return claudeCli;
  // 明示的に entries を渡されたときは既存の並び替えだけを行う(テスト・呼び出し元の指定を尊重)。
  if (entries === undefined) {
    const installed = installedClaudeExe();
    if (installed) return installed;
    entries = extensionExecutables();
  }
  const candidates = (entries || [])
    .map((entry) => ({ entry, version: numericVersion(entry) }))
    .filter(({ version }) => version);
  candidates.sort((a, b) => compareVersion(b.version, a.version));
  return candidates[0]?.entry ?? 'claude';
}

export function decideRun({ lockExists, lockPid, lockAgeMs, pidAlive, disabled }) {
  if (disabled) return { run: false, reason: 'disabled' };
  if (!lockExists) return { run: true, reason: 'no-lock' };
  if (pidAlive && Number(lockAgeMs) < SIX_HOURS) return { run: false, reason: `active-lock:${lockPid}` };
  return { run: true, reason: 'stale-lock' };
}

export function todoDoneDecision({ status, summary, skippedSeatGuard }) {
  if (skippedSeatGuard) return { done: false, reason: '座席ガードでスキップ（実行していない）' };
  if (status !== 'success') return { done: false, reason: '終了コードが成功でない' };
  const text = String(summary ?? '').trim();
  if (!text) return { done: false, reason: 'サマリが空（作業の痕跡が無い）' };
  if (text.length < 40) return { done: false, reason: 'サマリが短すぎる' };
  const incomplete = text.match(/打ち切|中断|未完|着手できな|到達できな|到達不能|実装せず|実装ゼロ|許可されていない|haven't granted|ブロックされ|人間介入|人間の判断|判断を仰ぐ|次のセッション|失敗しました/);
  if (incomplete) return { done: false, reason: `未完の申告あり: ${incomplete[0]}` };
  return { done: true, reason: '' };
}

export function markTodoDone(md, todoText, note) {
  const source = String(md);
  const firstLine = String(todoText).split(/\r?\n/, 1)[0];
  const escaped = firstLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 同じ TODO が複数ブロックに重複して残っている（実測で10件）。先頭1件だけ消すと
  // 双子が翌晩また採用され、同じ作業を永久に繰り返す。一致する行はすべて印を付ける。
  const lineRe = new RegExp(`^(\\s*\\d+[.)、]\\s+)(?!~~)${escaped}(\\s*)$`, 'gm');
  return source.replace(lineRe, (_whole, prefix, suffix) => `${prefix}~~${firstLine}~~ → ✅ ${note}${suffix}`);
}

// バッチ開始時に固定した selected は、同じバッチの先行する子が next-session.md へ
// ✅ を書き戻しても更新されない。起動直前に読み直さないと、完了済み TODO に
// 子セッションを1本丸ごと消費する（2026-09-13 実測: PR #392 で解決済みの #35 を再実行）。
export function isTodoAlreadyDone(md, todoText) {
  const firstLine = String(todoText).split(/\r?\n/, 1)[0];
  if (!firstLine.trim()) return false;
  const source = String(md);
  const escaped = firstLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 2026-09-28: 完了印の書き方が `~~…~~` 以外（`[完了 …] 本文`）でも「済み」と判定する。
  // 印の形が増えるたびに再実行保護が片方だけ効かなくなるのを避ける。
  const lineRe = new RegExp(`^\\s*\\d+[.)、]\\s+(?:~~${escaped}~~|\\[完了[^\\]]*\\]\\s+${escaped})`, 'm');
  if (lineRe.test(source)) return true;
  // 2026-11-16: notify-kim マーカーが一致すれば本文が微妙に違っても完了と判定する
  // （実害: 「検証」vs「再検証」の1文字差で90%閾値を超えず、完了済みTODOに
  //   セッションを1本丸ごと消費した。notify-kim は同一通知の一意IDなので最強の一致鍵）。
  const notifyMarker = firstLine.match(/<!--\s*notify-kim:([a-f0-9]+)\s*-->/);
  if (notifyMarker) {
    const doneLines = source.split(/\r?\n/).filter(line => {
      const body = line.replace(/^\s*\d+[a-z]?[.)、]\s*/i, '');
      if (body === line) return false; // 番号なし行はスキップ
      return /~~[^~]*~~/.test(body) || /^(?:\*\*)?\s*(?:\[完了|\[[xX]\]|✅)/.test(body);
    });
    const markerRe = new RegExp(`<!--\\s*notify-kim:${notifyMarker[1]}\\s*-->`);
    if (doneLines.some(body => markerRe.test(body))) return true;
  }
  // 2026-10-25 実測: バッチ選定（15:30Z）の後に別セッションが該当行の**行末**へ注記と
  // 「→ ✅ 完了」を足したため、原文の完全一致では完了を見失い、既に片付いた TODO に
  // セッションを1本消費した（runs/2026-10-25-manifest.json の selectedTodos[5]
  // = notify-kim:961e… を run 2026-10-25-6 が実行）。番号を除いた本文を比べ、原文と
  // ほぼ同一（注記の挿入分だけ差）で完了印のある行があれば起動しない。
  // 40文字キーで比べると同文頭の別TODO（同夜の notify-kim 2件など）まで巻き込むため、
  // 共通接頭辞の長さで判定する。
  const normalize = value => String(value).replace(/[\*~`]/g, '').replace(/[\s　]+/g, '');
  const original = normalize(firstLine);
  if (!original) return false;
  const hasDoneMark = body => /~~[^~]*~~/.test(body) || /^(?:\*\*)?\s*(?:\[完了|\[[xX]\]|✅)/.test(body);
  return source.split(/\r?\n/).some((line) => {
    const body = line.replace(/^\s*\d+[a-z]?[.)、]\s*/i, '');
    if (body === line || !hasDoneMark(body)) return false; // 番号付きの TODO 行だけを対象にする
    const current = normalize(body);
    let shared = 0;
    const limit = Math.min(original.length, current.length);
    while (shared < limit && original[shared] === current[shared]) shared += 1;
    return shared >= Math.min(original.length, 40) && shared >= original.length * 0.9;
  });
}

// 台帳タスクも同じ穴が空く。選定（0:30）〜起動の間に、シート側の完了や
// booth-feedback-intake の完了同期が「完了」へ変えた行を起動してしまうと、
// 続く claim が 状態 を 作業中 へ戻し、済んだタスクが毎晩セッション枠を1本食い続ける
// （2026-10-14 実測: 9/22 に納品済みの FB タスクが 10/14 深夜に1本消費し、行も 作業中 に戻った）。
// 確認そのものに失敗したときは止めない（再確認の失敗で夜の仕事を落とさない）。
export async function taskClosedBeforeLaunch(listTaskLedgerItems, taskId) {
  try {
    const rows = await listTaskLedgerItems({ taskId });
    const row = ledgerRows(rows).find((entry) => String(entry?.taskId) === String(taskId));
    return String(row?.状態 ?? '').trim() === '完了';
  } catch {
    return false;
  }
}

export function writeTodoDone(nextFile, todoText, note, io = {}) {
  const read = io.read ?? fs.readFileSync;
  const write = io.write ?? fs.writeFileSync;
  try {
    // 他セッションの並行更新を古いバッチ開始時スナップショットで消さないよう、書く直前に再読込する。
    const current = read(nextFile, 'utf8');
    const changed = markTodoDone(current, todoText, note);
    if (changed === current) return false;
    write(nextFile, changed, 'utf8');
    return true;
  } catch (error) {
    console.warn(`auto-session: 完了 TODO を書き戻せませんでした（実行は継続します）: ${error?.message ?? error}`);
    return false;
  }
}

function buildLedgerPrompt(item, todo, repoCwd, summaryFile, timeoutMin) {
  const references = ['次アクション', '成果物リンク', '備考']
    .filter((key) => item[key]).map((key) => `${key}: ${item[key]}`).join('\n');
  const sections = { 対象: `## 台帳の指示・参照\n${references}\n台帳に HANDOFF 指示書（~/.claude/auto-session/handoffs/*.md 等）の参照がある場合は、そのファイルを読み、実装を codex-do.mjs --prompt-file "<指示書のパス>" --cwd "${repoCwd}" --origin unattended で委譲する。参照先を読めない場合は完了扱いにせず、理由をサマリへ記録する。` };
  return buildPrompt(todo, sections, repoCwd, summaryFile, timeoutMin);
}

export function buildPrompt(todo, sections, repoCwd, summaryFile, timeoutMin = 60, date = new Date()) {
  const attached = ['対象', '完了条件', '触る前に読む memory'].map((name) => sections[name]).filter(Boolean).join('\n\n');
  const day = localDate(date).replaceAll('-', '');
  return [
    'あなたは無人で起動された自動セッションです。人間は見ていません。質問せず、完了まで自分で進めてください。',
    `## 目的\n${todo}`,
    attached,
    `## 固定の作業規約
- セッションの作業ディレクトリは履歴を揃えるためのフォルダであり、実際の作業対象リポジトリは ${repoCwd} である。git は必ず \`git -C "${repoCwd}"\` の形で実行し、codex-do.mjs は \`--cwd "${repoCwd}"\` を付ける。裸の \`git status\` / \`git checkout\` は使わない。
- Windows パスをシェルに渡すときは必ずダブルクォートで囲む。bash はクォート無しの \\ を食うため、--cwd C:\\... は壊れた相対パスになる（2026-10-20 に spawn_failed 6件の実害）。
- 実装本体は \`node tools/codex-do.mjs "<指示>" --cwd "${repoCwd}" --origin unattended\` で Codex に委譲する（§1.18）。監督は設計・レビュー・検証だけ。調査・分類・要約だけの作業は \`--kind investigate|classify|summarize\` を付けて llm-ask(gemini/deepseek/groq)へ回し、Codex は実装・テスト実行だけに使う。終了コード75（stdout が \`{"status":"deferred"}\`）は失敗ではなく保留（Codex 上限中または無人割当超過）なので、\`retryAt\` 以降まで同じ項目を再試行せず、${summaryFile} に「保留」と記録して次の項目へ進む。
- このセッションは \`claude -p\` の1回きりのヘッドレス実行である。ターンを終えた瞬間にプロセスごと終了し、起動中の子プロセスはすべて kill される。\`run_in_background: true\` と \`ScheduleWakeup\` は使用禁止で、フックでも deny される。codex-doや他AIの委譲結果が得られなかったときに「待つ/待ち/完了を待って/結果を待っています」と書いてターンを終えてはいけない。それらの文を残すと stop-gate が W 型（委譲完了待ち）として記録し、毎晩の再発検証で恒久未解決扱いになる。代わりに「【継続】<説明>（次セッションで再実行）」の形式で ${summaryFile} に記録する。
- \`codex-do.mjs\` は必ず前景で実行し、\`--timeout <秒>\` にセッションの残り時間より短い秒数を渡す。codex-doを起動する前に残り時間を確認する。まとめ開始（開始から${Math.max(0, timeoutMin - 10)}分）まで30分未満ならcodex-doを起動しない。代わりに継続項目として${summaryFile}に「【継続】codex-do: <説明>（残り時間不足のため次セッションで実行）」と記録し、次のTODOへ進む。時間内に終わらない見込みなら待たず、そこまでの状態を ${summaryFile} に書き、作りかけのブランチを push して draft PR にするか、次回へ引き継いで終了する。
- 他セッションと作業ツリーを共有している。\`git add -A\` / \`git commit -a\` / \`git stash\` / \`git checkout -- .\` は禁止。自分が作成・変更したファイルだけをパス指定で \`git add\` する。着手前とコミット直前に \`git status --porcelain\` を撮り、差分が自分の変更だけであることを確認する。
- ブランチは必ず main から切る。ブランチ名は \`auto/${day}-<短いスラグ>\`。
- \`node --test tools/*.test.mjs\` が緑になるまで直す。
- PR は作った席が \`node tools/pr-land.mjs --title "<題>" --body-file <本文>\` で base のブランチへ push し着地させる。kim 操作席の通常変更は \`automerge\` ラベル、鍵関連などの安全弁パスは CI 合格を待って \`pr-merge.mjs\` のレビュー・SHA 検証を通して自分で squash マージする。\`.github/workflows/*\` を含む PR は専用権限・レビュー経路で扱うため停止する。CI が赤なら直し、3回直して赤のままなら理由を記録する。権限・鍵・マージを kim-PC に頼まない。不足時は \`node tools/access-doctor.mjs --fix\` で自己診断・修復する。
- マージ後、変更が実際に効いているかを実物で検証する。検証できていないものを「完了」と書かない。
- 進捗は節目ごと（ブランチ作成 / PR 作成 / CI green / マージ / 検証結果 / 残ったこと）に ${summaryFile} へ追記する。このファイルだけは強制終了されても残るので、「やったことは必ずここに書く」。追記は \`>>\` 相当とし、全文を上書きしない。
- 外部の定期実行（GitHub Actions の schedule など）の結果を待つ場合、5分を超えるポーリングをしてはいけない。待ちが必要なら ${summaryFile} に「検証は次回の自動セッションで行う」と追記し、~/.claude/next-session.md の残TODO先頭に検証だけの1行を追加して終了する。
- 開始から ${Math.max(0, timeoutMin - 10)} 分でまとめに入り、サマリ追記と残TODO更新を先に済ませる。
- 終了時は ~/.claude/next-session.md の該当 TODO 行だけを \`~~…~~ → ✅ <日付> 完了（PR #N）\` に行単位で置換し、ファイル全体を上書きしない。該当 TODO 行はどのブロックにあってもよく、成功時は runner 側でも印を付けるので、取り消し線が既に付いていたら何もしなくてよい。
- fleet-mail の受信メールに \`[判断依頼]\` を含む依頼へは返信も判断も行わない。kim の判断待ちとして放置すること（ヘッドレスでは未読注入からも除外される）。自分が送った判断依頼への回答（[回答・返信不要] 付き）は読んで作業に使ってよいが、返信はしない。
- 秘匿値を出力しない。
- 外部への送信（メール、社外向け Discord、SNS、顧客連絡）は行わない。支払い・削除・課金変更も行わない。それらが必要なら ${summaryFile} と ~/.claude/next-session.md に「承認待ち（朝）」と書いて朝に回す。
- \`【夜間】\` 付きの残TODOを優先して進める。金さんへの途中報告はせず、結果はサマリへ書く（朝の報告は1回にまとめる）。`,
    '## 完了報告\n最後に3行以内で「やったこと / 検証したこと / 残ったこと」を出力する。',
  ].filter(Boolean).join('\n\n');
}

const FEEDBACK_MAX_FAILS = 3;
const FEEDBACK_IN_PROGRESS_TTL = 24 * 60 * 60 * 1000;

export function feedbackAttemptKey(issue) {
  return `${issue?.repo}#${issue?.number}`;
}

// 失敗回数による打ち切り。3回で恒久スキップ、1回以上なら最終失敗から6時間はクールダウン。
export function feedbackRetryExclusionReason(attempt, now = new Date()) {
  const fails = Number(attempt?.fails) || 0;
  if (fails >= FEEDBACK_MAX_FAILS) return `自動修正が${FEEDBACK_MAX_FAILS}回失敗したため自動再試行を停止中`;
  if (fails >= 1) {
    const last = Date.parse(attempt?.lastFailAt);
    if (Number.isFinite(last) && now.getTime() - last <= SIX_HOURS) return `直近の失敗から6時間以内（クールダウン中, ${fails}回失敗）`;
  }
  return '';
}

function hasInProgressLabel(issue) {
  const labels = Array.isArray(issue?.labels) ? issue.labels : [];
  return labels.some((label) => (typeof label === 'string' ? label : label?.name) === 'in-progress');
}

// in-progress の時効。ラベル付与時刻は API から直接取れないため updatedAt を代理値にする
// （ラベルを付けた時点で updatedAt は必ず更新され、以後 issue が触られなければ古いまま残る）。
// updatedAt が無い／解釈できない場合は時効扱いにせず、従来どおり除外する。
export function feedbackInProgressStale(issue, now = new Date()) {
  if (!hasInProgressLabel(issue)) return false;
  const updated = Date.parse(issue?.updatedAt);
  return Number.isFinite(updated) && now.getTime() - updated >= FEEDBACK_IN_PROGRESS_TTL;
}

export function feedbackIssueExclusionReason(issue, attempt, now = new Date()) {
  if (hasInProgressLabel(issue) && !feedbackInProgressStale(issue, now)) return 'in-progress（対応中）';
  return feedbackRetryExclusionReason(attempt, now);
}

export function filterFeedbackIssues(issues, attempts = {}, now = new Date()) {
  return (Array.isArray(issues) ? issues : []).filter((issue) => !feedbackIssueExclusionReason(issue, attempts?.[feedbackAttemptKey(issue)], now));
}

export function loadFeedbackAttempts(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

export function saveFeedbackAttempts(file, attempts) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(attempts, null, 2));
}

// 成功(PR作成)ならキーごと削除、失敗なら回数を加算する。fails が上限に達した瞬間だけ gaveUp=true を返す。
export function recordFeedbackResult(attempts, issue, { success, error = '' }, now = new Date()) {
  const key = feedbackAttemptKey(issue);
  if (success) { delete attempts[key]; return { gaveUp: false, fails: 0 }; }
  const fails = (Number(attempts[key]?.fails) || 0) + 1;
  attempts[key] = { fails, lastFailAt: now.toISOString(), lastError: String(error ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) };
  return { gaveUp: fails === FEEDBACK_MAX_FAILS, fails };
}

// 3回失敗した報告を next-session.md の `## 残TODO` に1行起票する（同じ Issue の行は重複させない）。
export function appendGiveUpTodo(nextFile, issue, lastError = '') {
  const marker = `${issue.repo}#${issue.number} 「`;
  const line = `- [ ] 自動修正が3回失敗した報告を手当て: ${marker}${issue.title ?? ''}」 — 最終エラー: ${String(lastError ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)}`;
  let md = '';
  try { md = fs.readFileSync(nextFile, 'utf8'); } catch {}
  if (md.split(/\r?\n/).some((existing) => existing.includes('自動修正が3回失敗した報告を手当て') && existing.includes(marker))) return false;
  const heading = md.match(/^## 残TODO.*$/m);
  const next = heading
    ? md.slice(0, heading.index + heading[0].length) + `\n${line}` + md.slice(heading.index + heading[0].length)
    : `${md}${md && !md.endsWith('\n') ? '\n' : ''}\n## 残TODO\n${line}\n`;
  fs.mkdirSync(path.dirname(nextFile), { recursive: true });
  fs.writeFileSync(nextFile, next);
  return true;
}

export function buildFeedbackPrompt(issue, repo, repoCwd, summaryFile, timeoutMin = 60) {
  return `あなたは無人で起動された自動セッションです。人間は見ていません。質問せず、以下のフォーム報告を対応してください。

## 入力
これは社員がアプリ内フォームから報告した内容です。
- リポジトリ: ${repo}
- Issue: #${issue.number}
- タイトル: ${issue.title}
- URL: ${issue.url}

### 本文
${issue.body || '（本文なし）'}

## 作業手順
1. Issue とコードを確認して原因を特定する。
2. 修正し、そのリポジトリのテスト・型チェック・ビルドをすべて通す。
3. 必ず main の最新状態から新しいブランチを切る。main の作業ツリーを直接流用しない。
4. PR を作り、本文に \`Closes #${issue.number}\` を入れる。CI の結果を確認する。

## 禁止事項
- PR をマージしない。
- 本番へデプロイしない。
- main へ直接 push しない。
- 承認は kim が GitHub で行う。承認を代行しない。
- 報告が曖昧で修正内容を特定できない場合、推測で実装しない。Issue に「何が分かれば直せるか」をコメントして終了する。
- 他セッションと作業ツリーを共有しているため、git add -A / git commit -a / git stash / git checkout -- . を使わない。
- 秘匿値をコード、PR、ログへ書かない。

## 実行環境
- 実リポジトリは ${repoCwd}。git は \`git -C "${repoCwd}"\`、実装委譲は \`node tools/codex-do.mjs "<指示>" --cwd "${repoCwd}" --origin unattended\`（調査・分類・要約だけなら \`--kind investigate|classify|summarize\`）のように対象を明示する。終了コード75は失敗ではなく保留で、\`retryAt\` まで再試行しない。
- このセッションは \`claude -p\` の1回きりのヘッドレス実行である。ターンを終えた瞬間にプロセスごと終了し、起動中の子プロセスはすべて kill される。\`run_in_background: true\` と \`ScheduleWakeup\` は使用禁止で、フックでも deny される。codex-doや他AIの委譲結果が得られなかったときに「待つ/待ち/完了を待って/結果を待っています」と書いてターンを終えてはいけない。代わりに「【継続】<説明>（次セッションで再実行）」の形式で ${summaryFile} に記録する。
- \`codex-do.mjs\` は必ず前景で実行し、\`--timeout <秒>\` にセッションの残り時間より短い秒数を渡す。codex-doを起動する前に残り時間を確認する。まとめ開始（開始から${Math.max(1, timeoutMin - 10)}分）まで30分未満ならcodex-doを起動しない。代わりに継続項目として${summaryFile}に「【継続】codex-do: <説明>（残り時間不足のため次セッションで実行）」と記録し、次のTODOへ進む。時間内に終わらない見込みなら待たず、そこまでの状態を ${summaryFile} に書き、次回へ引き継いで終了する。
- 作業経過を ${summaryFile} に逐次追記する。PR URL・PRタイトル・CI結果を必ず最後に記録する。
- 5分を超える長時間ポーリングをしてはいけない。開始から ${Math.max(1, timeoutMin - 10)} 分でまとめに入る。

## 完了報告
最後に次の3行で出力してください（作れなければ値に「なし」と理由を書く）。
PR URL: <URL>
PRタイトル: <タイトル>
CI結果: <結果と残ったこと>`;
}

export function buildRolePrompt(roleName, repoCwd, summaryFile, timeoutMin = 30, date = new Date()) {
  if (!ROLE_NAMES.includes(roleName)) return '';
  const roleBody = fs.readFileSync(path.join(__dirname, 'roles', `${roleName}.md`), 'utf8').trim();
  return `${roleBody}

## 実行環境
- 実際の作業対象リポジトリは ${repoCwd}。git は必ず \`git -C "${repoCwd}"\` の形で実行し、裸の \`git status\` / \`git log\` は使わない。
- このセッションは1回きりのヘッドレス実行である。\`run_in_background: true\` と \`ScheduleWakeup\` は使用禁止。ターンを終える前に必要な前景処理を完了する。
- \`codex-do.mjs\` を使う場合は必ず前景で実行し、\`--cwd "${repoCwd}"\` と \`--origin unattended\` とセッション残り時間より短い \`--timeout <秒>\` を付ける。終了コード75は失敗ではなく保留（\`retryAt\` まで再試行しない）。
- 作業経過と結論は ${summaryFile} に追記する。追記は \`>>\` 相当とし、全文を上書きしない。
- 外部処理を5分を超えてポーリングしない。待ちが必要なら未検証としてレポートと残TODOに記録して終了する。
- 開始から ${Math.max(1, timeoutMin - 5)} 分でまとめに入り、結論をレポートと ${summaryFile} に書いて終了する。
- 実行日: ${localDate(date)}`;
}

export function feedbackNotifyUrl(base) {
  try {
    const url = new URL(String(base));
    url.pathname = url.pathname.replace(/\/api\/feedback-intake\/?$/, '/api/notify');
    url.search = '';
    url.hash = '';
    return url.href;
  } catch { return ''; }
}

function homeDir() {
  return process.env.ORGIAST_HOME || os.homedir();
}

const UUID_PATTERN = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

export function extractSessionId(stdout) {
  const text = String(stdout ?? '');
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.session_id === 'string' && new RegExp(`^${UUID_PATTERN}$`).test(parsed.session_id)) return parsed.session_id;
  } catch {}
  const matches = [...text.matchAll(new RegExp(`"session_id"\\s*:\\s*"(${UUID_PATTERN})"`, 'g'))];
  return matches.at(-1)?.[1] ?? '';
}

export function transcriptPath(cwd, sessionId) {
  if (!sessionId) return '';
  const slug = cwdSlug(cwd);
  return path.resolve(homeDir(), '.claude', 'projects', slug, `${sessionId}.jsonl`);
}

export function recoverSessionId({ dir, startedAt, endedAt, readdir = fs.readdirSync, stat = fs.statSync }) {
  try {
    const lower = Date.parse(startedAt) - 60_000;
    const upper = Date.parse(endedAt) + 60_000;
    if (!Number.isFinite(lower) || !Number.isFinite(upper)) return '';
    return readdir(dir)
      .filter((name) => new RegExp(`^${UUID_PATTERN}\\.jsonl$`).test(name))
      .map((name) => ({ name, birthtimeMs: stat(path.join(dir, name)).birthtimeMs }))
      .filter(({ birthtimeMs }) => birthtimeMs >= lower && birthtimeMs <= upper)
      .sort((a, b) => b.birthtimeMs - a.birthtimeMs)[0]?.name.replace(/\.jsonl$/, '') ?? '';
  } catch { return ''; }
}

export function appendClosedSession(file, sessionId, io = {}) {
  if (!new RegExp(`^${UUID_PATTERN}$`).test(String(sessionId))) return false;
  const read = io.read ?? fs.readFileSync;
  const write = io.write ?? fs.writeFileSync;
  const rename = io.rename ?? fs.renameSync;
  const temporary = `${file}.tmp${process.pid}`;
  try {
    let parsed;
    // close-session と並行していても古いメモリ上の値で上書きしないよう、書く直前に必ず実ファイルを読む。
    try { parsed = JSON.parse(read(file, 'utf8')); } catch { parsed = { ids: [] }; }
    const ids = Array.isArray(parsed?.ids) ? parsed.ids : [];
    if (ids.includes(sessionId)) return false;
    write(temporary, JSON.stringify({ ids: [...ids, sessionId] }, null, 2));
    rename(temporary, file);
    return true;
  } catch {
    try { fs.unlinkSync(temporary); } catch {}
    return false;
  }
}

export function boundedCount(value) {
  return value === 'all' ? 12 : Math.min(12, Math.max(1, Number(value) || 1));
}

export function parseArgs(argv) {
  const options = { count: 1, slaCount: 4, feedbackCount: 1, timeoutMin: 60, deadline: '', role: '', dry: false, list: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dry') options.dry = true;
    else if (argv[i] === '--list') options.list = true;
    else if (argv[i] === '--count') options.count = boundedCount(argv[++i]);
    else if (argv[i] === '--sla-count') options.slaCount = boundedCount(argv[++i]);
    else if (argv[i] === '--feedback-count') options.feedbackCount = boundedCount(argv[++i]);
    else if (argv[i] === '--role') {
      const roleName = argv[++i] ?? '';
      if (!ROLE_NAMES.includes(roleName)) throw new Error(`--role は <${ROLE_NAMES.join('|')}> のいずれかで指定してください（受取: ${roleName || 'なし'}）`);
      options.role = roleName;
    }
    else if (argv[i] === '--timeout-min') options.timeoutMin = Math.max(1, Number(argv[++i]) || 60);
    else if (argv[i] === '--deadline') {
      options.deadline = argv[++i] ?? '';
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(options.deadline)) throw new Error('--deadline は HH:MM（24時間表記）で指定してください');
    }
    else if (argv[i] === '--help' || argv[i] === '-h') options.help = true;
    else throw new Error(`不明な引数: ${argv[i]}`);
  }
  return options;
}

export function usageText() {
  return `Usage: node tools/auto-session.mjs [options]

Options:
  --dry                 Dry-run (show selected TODOs/prompt, do not launch)
  --list                List TODOs / feedback issues
  --count N             Next-session TODO count (default 1)
  --sla-count N         SLA lane count (default 4)
  --feedback-count N    Feedback issue count (default 1)
  --role <tester|system-review|cost-check>
                        Run one role session
  --timeout-min N       Timeout minutes (default 60)
  --deadline HH:MM      Stop before this clock time
  --help, -h            Show this help and exit
`;
}

export function deadlineDecision(deadline, timeoutMin, now = new Date(), startedAt = now) {
  if (!deadline) return { run: true, timeoutMin, reason: '', remainingMin: Infinity };
  const [hours, minutes] = deadline.split(':').map(Number);
  const cutoff = new Date(startedAt);
  cutoff.setHours(hours, minutes, 0, 0);
  // 「起動時刻より後の直近の HH:MM」と読む。夕方に手で起動したとき同日の 07:30 を過ぎていて
  // 1件も起動しない静かな no-op になるのを防ぐ（翌朝の締切として扱う）。
  if (cutoff.getTime() <= startedAt.getTime()) cutoff.setDate(cutoff.getDate() + 1);
  const remainingMin = Math.floor((cutoff.getTime() - now.getTime()) / 60_000);
  if (remainingMin < 10) return { run: false, timeoutMin: 0, reason: remainingMin < 0 ? 'deadline already passed' : 'deadline', remainingMin };
  return { run: true, timeoutMin: Math.min(timeoutMin, remainingMin), reason: '', remainingMin };
}

function pidIsAlive(pid) {
  if (!Number.isInteger(Number(pid)) || Number(pid) <= 0) return false;
  try { process.kill(Number(pid), 0); return true; } catch { return false; }
}

function extensionExecutables() {
  const profile = process.env.USERPROFILE || homeDir();
  const root = path.join(profile, '.vscode', 'extensions');
  try {
    return fs.readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^anthropic\.claude-code-/i.test(entry.name))
      .map((entry) => path.join(root, entry.name, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude'))
      .filter((entry) => fs.existsSync(entry));
  } catch { return []; }
}

export async function runChild(executable, prompt, repoCwd, historyCwd, timeoutMs, runOptions = {}) {
  const home = runOptions.home ?? process.env.ORGIAST_HOME ?? os.homedir();
  let guardVerdict = runOptions.guardVerdict;
  if (!guardVerdict) {
    if (runOptions.evaluateGuard) guardVerdict = await runOptions.evaluateGuard({ home, env: process.env, caller: runOptions.headlessJob ?? 'auto-session' });
    else {
      const now = Date.now();
      if (!seatGuardCache || seatGuardCache.home !== home || now - seatGuardCache.at > 60_000) seatGuardCache = { home, at: now, promise: evaluateClaudeSeatGuard({ home, env: process.env, caller: runOptions.headlessJob ?? 'auto-session' }) };
      guardVerdict = await seatGuardCache.promise;
    }
  }
  if (guardVerdict.blocked) {
    const message = formatClaudeSeatGuardSkip(guardVerdict);
    (runOptions.log ?? console.log)(message);
    if (!runOptions.usageResume && /^(?:weekly|five-hour)-threshold$/.test(guardVerdict.reason || '') && guardVerdict.resetsAt) {
      enqueueLimit({ executable, prompt, cwd: repoCwd, historyCwd, timeoutMs, resumeSessionId: runOptions.resumeSessionId, error: 'usage_limit: ' + guardVerdict.reason, resetAt: guardVerdict.resetsAt }, { home });
    }
    return { status: 'skipped', skippedSeatGuard: true, deferred: false, executorUsed: 'none', exitCode: 0, stdout: message, stderr: '' };
  }
  if (runOptions.resumeSessionId && !autoResumeAllowed({ source: runOptions.resumeSource })) {
    return { status: 'skipped', skippedAutoResume: true, deferred: false, executorUsed: 'none', exitCode: null, stdout: '', stderr: 'auto-resume disabled by config/auto-resume.json' };
  }
  // 実行役のコードは origin/main の専用 worktree から読む。pinned tree はセッションが作業ブランチを
  // 切るため、夜間に main へ入った修正が同じ夜の後続セッションへ届かない(2026-10-25 実測)。
  const executorRoot = runOptions.executorRoot ?? prepareExecutorRoot({ repoRoot: REPO_ROOT });
  return new Promise((resolve) => {
    const startedAt = new Date();
    const configuredChoice = autoSessionExecutor();
    // resumeSessionId が指定されたときは claude レーン（--resume 付き）で起動する。
    // cheap-code / codex は --resume 引数を捨てるため、元のセッションに再開が届かない
    // （2026-11-09 実害: セッション 834dfc9c の再開が「成果記録なし」で終わった）。
    const resumeForced = Boolean(runOptions.resumeSessionId);
    const choice = (resumeForced || runOptions.model)
      ? { ...configuredChoice, executor: 'claude' }
      : runOptions.executor === 'cheap-code'
      ? { ...configuredChoice, executor: 'cheap-code' }
      : configuredChoice;
    let cheapProvider = choice.provider;
    const executorAttempts = [];
    let alternateTried = false;
    let codexTried = false;
    let laneCount = 0;
    let activeLane = choice.executor === 'cheap-code' ? 'cheap-code' : 'claude';
    const codexLane = codexDoLaneEnabled();
    const promptFile = path.join(os.tmpdir(), `orgiast-auto-session-${process.pid}-${Date.now()}.txt`);
    if (choice.executor === 'cheap-code') fs.writeFileSync(promptFile, `[headless:auto-session]\n${prompt}`, 'utf8');
    // Start the executor budget after synchronous configuration/prompt setup.
    // Slow local file writes must not exhaust it before any lane is launched.
    const deadline = performance.now() + 2 * timeoutMs;
    const launch = (fallback = false, codex = false) => {
      if (performance.now() >= deadline) { finish(null, '', '', false, fallback, true); return; }
      const cheap = choice.executor === 'cheap-code' && !fallback && !codex;
      const alternate = cheap && !alternateTried ? alternateCheapProvider(cheapProvider) : null;
      activeLane = codex ? 'codex-do' : cheap ? 'cheap-code' : 'claude';
      if (codex) codexTried = true;
      let child;
      try { child = (runOptions.spawnImpl ?? spawn)(cheap || codex ? process.execPath : executable, codex
        ? buildCodexDoArgs({ repoRoot: executorRoot, promptFile, cwd: historyCwd })
        : cheap
        ? buildCheapCodeArgs({ repoRoot: executorRoot, provider: cheapProvider, promptFile, cwd: historyCwd })
        : buildClaudeHeadlessArgs({ repoCwd, historyCwd, resumeSessionId: runOptions.resumeSessionId, resumeSource: runOptions.resumeSource, ...(runOptions.model ? { model: runOptions.model } : {}) }), { detached: process.platform !== 'win32', cwd: historyCwd,
        // cheap-code 側でも浄化するが、claude フォールバック(監督セッション)はここで
        // デスクトップ由来の CLAUDECODE / CLAUDE_CODE_* / MCP_* を外しておく。
        env: { ...sanitizeClaudeSupervisorEnv(process.env), ORGIAST_CALLER: 'auto-session.mjs', CLAUDE_HEADLESS: '1', ORGIAST_HEADLESS_JOB: runOptions.headlessJob || (codex ? 'auto-session:codex-do' : cheap ? `auto-session:cheap-code:${cheapProvider}` : 'auto-session:fallback-claude') }, stdio: [cheap || codex ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true }); }
      catch (error) {
        if (codex) {
          const reason = `codex-do launch failed: ${error?.message ?? error}`;
          if (claudeFallbackEnabled()) { recordFallbackToClaude({ reason }); launch(true); return; }
          recordSkippedNoExecutor({ reason, provider: cheapProvider });
        }
        finish(null, '', String(error?.message ?? error), true, fallback, false, codex); return;
      }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let launchFailed = false;
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { launchFailed = true; stderr += error.message; });
    child.stdin?.on('error', () => {});
    if (!cheap && !codex) child.stdin.end(`[headless:auto-session]\n${prompt}`, 'utf8');
    const remainingMs = Math.max(1, deadline - performance.now());
    const maxLaneMs = laneCount === 0 ? timeoutMs : Math.floor(timeoutMs / 2);
    laneCount++;
    const laneTimeoutMs = Math.max(1, Math.min(maxLaneMs, remainingMs));
    let settled = false;
    const timer = setTimeout(() => {
      // The process may have exited while Windows is still closing its pipes.
      // Keep its real exit status instead of turning a completed failure into timeout.
      if (child.exitCode !== null) {
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        complete(child.exitCode);
        return;
      }
      timedOut = true;
      // Resolve the promise first so the caller sees the timeout immediately,
      // regardless of how long process cleanup takes (e.g. new Worker() on
      // Windows CI can block for seconds). The kill below continues asynchronously.
      child.stdin?.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      complete(null);
      // taskkill can take seconds on Windows. Do not block the deadline or wait for
      // inherited pipes to close before advancing. Its /T cleanup continues independently.
      if (child.pid) {
        if (process.platform === 'win32') {
          // Even async process creation can block during Windows process creation. Run that
          // OS call off the event loop so cleanup cannot consume the next lane's slice.
          const killer = new Worker(`
            const { parentPort, workerData } = require('node:worker_threads');
            const { spawn } = require('node:child_process');
            const child = spawn('taskkill', ['/PID', String(workerData), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
            child.on('spawn', () => parentPort.postMessage('started'));
            child.on('error', () => parentPort.postMessage('failed'));
            child.on('exit', code => { if (code !== 0) parentPort.postMessage('failed'); });
          `, { eval: true, workerData: child.pid });
          const killRoot = () => { try { child.kill('SIGKILL'); } catch {} };
          killer.on('error', killRoot);
          killer.on('message', message => {
            if (message === 'failed') killRoot();
            // Keep the worker alive until taskkill has actually started.
            if (message === 'started') killer.unref();
          });
        } else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } }
      }
    }, laneTimeoutMs);
    const complete = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // cheap-code が unrecognized_model で exit 0 の空振りをすると、終了コードだけでは
      // success になり次レーンへ進まない（2026-11-27 実測: runs/2026-11-27-8.json）。
      // isLaneIncompatible は tools/lib/lane-incompatible.mjs の共有実装（codex-do からも re-export）。
      const laneIncompatible = Boolean(cheap) && isLaneIncompatible(stdout, stderr, code);
      executorAttempts.push({ executor: activeLane === 'cheap-code' ? `cheap-code:${cheapProvider}` : activeLane, status: timedOut ? 'timeout' : laneIncompatible ? 'incompatible' : code === 0 ? 'success' : 'failure' });
      if (cheap && (timedOut || laneIncompatible) && performance.now() < deadline) {
        if (alternate) { alternateTried = true; cheapProvider = alternate; launch(false); return; }
        if (codexLane && !codexTried) { launch(false, true); return; }
      }
      if ((cheap || codex) && !timedOut && code !== 0 && !(codex && code === 75)) {
        const reason = `${codex ? 'codex-do' : `cheap-code/${cheapProvider}`} exit ${code}`;
        if (alternate) { alternateTried = true; cheapProvider = alternate; launch(false); return; }
        if (cheap && codexLane && !codexTried) { launch(false, true); return; }
        if (claudeFallbackEnabled()) { recordFallbackToClaude({ reason }); launch(true); return; }
        recordSkippedNoExecutor({ reason, provider: cheapProvider, stderr });
        finish(code, stdout, stderr, launchFailed, false, false, true);
        return;
      }
      // 全レーン incompatible のまま code 0 で終わると通知が「成功」扱いになるため、
      // 終了コードだけ非 0 にして status=failure にする（finish の契約は変えない）。
      finish(timedOut ? null : (laneIncompatible && code === 0 ? 1 : code), stdout, stderr, launchFailed, fallback, timedOut);
    };
    child.on('close', complete);
    };
    const finish = (code, stdout, stderr, launchFailed, fallback, timedOut = false, skippedNoExecutor = false) => {
        if (!runOptions.usageResume) {
          try { enqueueLimit({ executable, prompt, cwd: repoCwd, historyCwd, timeoutMs, resumeSessionId: runOptions.resumeSessionId, error: String(stdout) + '\n' + String(stderr) }, { home }); }
        catch (error) { (runOptions.log ?? console.error)('usage-reset-resume enqueue failed: ' + (error.code || 'write-error')); }
      }
      try { fs.rmSync(promptFile, { force: true }); } catch {} resolve({ startedAt: startedAt.toISOString(), endedAt: new Date().toISOString(), exitCode: code, status: timedOut ? 'timeout' : code === 0 ? 'success' : 'failure', launchFailed, fallbackToClaude: Boolean(fallback), skippedNoExecutor, executorAttempts, executorUsed: activeLane === 'cheap-code' ? `cheap-code:${cheapProvider}` : activeLane, ...(activeLane === 'codex-do' && code === 75 && !timedOut ? { deferred: true } : {}), stdout, stderr }); };
    // 既存の呼び出し契約: executable 自体が不正なら cheap-code の選択状態にかかわらず起動失敗として返す。
    if (String(executable).includes('\0')) { finish(null, '', 'The argument contains null bytes', true, false); return; }
    // 2026-10-27 実測: deepseek 402 + glm 上限で2日連続 success 0。
    // 両方冷却中なら無駄な起動を省き、codex-do 内蔵の代替経路へ進む。
    launch(false, choice.executor === 'cheap-code' && codexLane && cheapProvidersAllCooling(cheapProvider));
  });
}

function shellQuote(value) {
  const text = String(value);
  if (process.platform === 'win32') return `"${text.replace(/%/g, '%%').replace(/"/g, '""')}"`;
  return `'${text.replace(/'/g, `'"'"'`)}'`;
}

function runGh(args) {
  // gh.cmd も扱えるよう shell を使うため、外部入力を含む引数は必ず個別に quote する。
  return spawnSync(['gh', ...args].map(shellQuote).join(' '), { shell: true, encoding: 'utf8', windowsHide: true });
}

function feedbackRepos(mapValue = process.env.FEEDBACK_REPO_MAP || '') {
  return [...new Set(Object.values({ ...DEFAULT_REPO_MAP, ...parseRepoMap(mapValue) }))];
}

function listFeedbackIssues() {
  const probe = runGh(['--version']);
  if (probe.error || probe.status !== 0) return [];
  const found = [];
  for (const repo of feedbackRepos()) {
    const result = runGh(['issue', 'list', '--repo', repo, '--label', 'feedback', '--state', 'open', '--json', 'number,title,url,body,labels,updatedAt']);
    if (result.error || result.status !== 0) {
      console.warn(`auto-session: フォーム報告の取得失敗 repo=${repo}`);
      continue;
    }
    try { found.push(...JSON.parse(result.stdout).map((issue) => ({ ...issue, repo }))); }
    catch { console.warn(`auto-session: フォーム報告のJSON解析失敗 repo=${repo}`); }
  }
  return found;
}

const feedbackRepoCwdCache = new Map();

export function normalizeGitHubRepo(remoteUrl) {
  const normalized = String(remoteUrl ?? '').trim().replace(/\\/g, '/');
  const match = normalized.match(/^(?:(?:https?:\/\/github\.com\/|git@github\.com:))?([^/:]+)\/([^/]+?)(?:\.git)?\/*$/i);
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : '';
}

function feedbackSearchRoots(home = homeDir(), extra = process.env.AUTO_SESSION_REPO_DIRS || '') {
  const downloads = path.join(home, 'Downloads');
  return [...new Set([
    downloads,
    path.join(downloads, 'CLAUDE.md配布'),
    ...String(extra).split(';').map((entry) => entry.trim()).filter(Boolean).map((entry) => path.resolve(entry)),
  ])];
}

function repositoryCandidates(roots, io) {
  const candidates = [];
  for (const root of roots) {
    // 深い再帰はバッチ全体を遅くするため、指定された探索先自身と直下だけを見る。
    candidates.push(root);
    try {
      candidates.push(...io.readdir(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(root, entry.name)));
    } catch {}
  }
  return [...new Set(candidates)];
}

export function feedbackRepoCwd(repo, options = {}) {
  const target = normalizeGitHubRepo(repo);
  const useCache = !options.roots && !options.io;
  if (useCache && feedbackRepoCwdCache.has(target)) return feedbackRepoCwdCache.get(target);
  const io = {
    exists: options.io?.exists ?? fs.existsSync,
    readdir: options.io?.readdir ?? fs.readdirSync,
    remoteUrl: options.io?.remoteUrl ?? ((candidate) => spawnSync('git', ['-C', candidate, 'remote', 'get-url', 'origin'], { encoding: 'utf8', windowsHide: true })),
  };
  const roots = options.roots ?? feedbackSearchRoots();
  let found = '';
  for (const candidate of repositoryCandidates(roots, io)) {
    if (!io.exists(path.join(candidate, '.git'))) continue;
    const result = io.remoteUrl(candidate);
    if (!result?.error && result?.status === 0 && normalizeGitHubRepo(result.stdout) === target) { found = candidate; break; }
  }
  const fallback = path.join(homeDir(), 'Downloads', String(repo).split('/').at(-1));
  const resolved = found || fallback;
  if (useCache) feedbackRepoCwdCache.set(target, resolved);
  return resolved;
}

function ensureFeedbackRepo(repo) {
  const repoCwd = feedbackRepoCwd(repo);
  if (fs.existsSync(repoCwd)) return { repoCwd, ok: true, error: '' };
  // 対象を標準リポジトリへ誤吸着させず、存在しない場合だけ正規の GitHub リポジトリを取得する。
  console.warn(`auto-session: 既存の作業ツリーが見つからないため新規クローンします repo=${repo} cwd=${repoCwd}`);
  const cloned = runGh(['repo', 'clone', repo, repoCwd]);
  return { repoCwd, ok: !cloned.error && cloned.status === 0 && fs.existsSync(repoCwd), error: cloned.stderr || cloned.error?.message || '' };
}

function setInProgress(issue, add) {
  if (add) runGh(['label', 'create', 'in-progress', '--repo', issue.repo, '--color', 'FBCA04', '--description', '自動セッションが対応中']);
  return runGh(['issue', 'edit', String(issue.number), '--repo', issue.repo, add ? '--add-label' : '--remove-label', 'in-progress']);
}

function markGivingUp(issue) {
  runGh(['label', 'create', 'auto-fix-giving-up', '--repo', issue.repo, '--color', 'B60205', '--description', '自動修正が3回失敗したため自動再試行を停止']);
  return runGh(['issue', 'edit', String(issue.number), '--repo', issue.repo, '--add-label', 'auto-fix-giving-up']);
}

function relayConfig(claudeDir) {
  let url = process.env.FEEDBACK_RELAY_URL || '';
  let secret = process.env.FEEDBACK_RELAY_SECRET || '';
  try {
    for (const name of fs.readdirSync(claudeDir).filter((entry) => entry.endsWith('.env')).sort()) {
      if (!url) url = readEnvValue(path.join(claudeDir, name), ['FEEDBACK_RELAY_URL']);
      if (!secret) secret = readEnvValue(path.join(claudeDir, name), ['FEEDBACK_RELAY_SECRET']);
    }
  } catch {}
  return { url: feedbackNotifyUrl(url), secret };
}

async function notifyFeedback(config, payload) {
  if (!config.url || !config.secret) { console.log('auto-session: フォーム報告の中継が未設定なので通知をスキップ'); return; }
  try {
    const response = await fetch(config.url, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: `Bearer ${config.secret}` }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) { console.warn(`auto-session: フォーム報告の通知失敗 (${error.message})`); }
}

function feedbackPrDetails(text) {
  const source = String(text ?? '');
  const url = source.match(/https:\/\/github\.com\/[^\s)]+\/pull\/\d+/)?.[0] ?? '';
  const title = source.match(/(?:PRタイトル|PR title)\s*[:：]\s*(.+)/i)?.[1]?.trim() ?? '（PRタイトルを取得できず）';
  const ci = source.match(/CI(?:結果)?\s*[:：]\s*(.+)/i)?.[1]?.trim() ?? '（CI結果を取得できず）';
  return { url, title, ci };
}

export function feedbackIssuesToUnmark(feedbackResults) {
  return (Array.isArray(feedbackResults) ? feedbackResults : [])
    .filter((result) => !feedbackPrDetails(`${result.stdout ?? ''}\n${result.summary ?? ''}`).url)
    .map((result) => result.issue);
}

function enrichFeedbackPrDetails(details) {
  if (!details.url) return details;
  const result = runGh(['pr', 'view', details.url, '--json', 'title,statusCheckRollup']);
  if (result.error || result.status !== 0) return details;
  try {
    const parsed = JSON.parse(result.stdout);
    const checks = Array.isArray(parsed.statusCheckRollup) ? parsed.statusCheckRollup : [];
    const states = checks.map((check) => check.conclusion || check.state || check.status).filter(Boolean);
    return {
      ...details,
      title: parsed.title || details.title,
      ci: states.length ? states.join(', ') : details.ci,
    };
  } catch { return details; }
}

export function feedbackFailureBody(results) {
  return results.map((result) => {
    const issue = result.issue ?? {};
    const status = result.launchFailed ? '起動失敗 (launchFailed)'
      : result.status === 'timeout' ? 'タイムアウト (timeout)'
        : result.status === 'failure' ? '失敗 (failure)' : String(result.status ?? '不明');
    const lines = [
      `${issue.repo ?? 'リポジトリ不明'}#${issue.number ?? '?'} ${issue.title ?? '（タイトルなし）'}`,
      `Issue: ${issue.url ?? '（URLなし）'}`,
      `子の結果: ${status}, exitCode=${result.exitCode ?? 'null'}`,
      `summary: ${result.summaryFile ?? '（未作成）'}`,
    ];
    const sessionId = result.sessionId || extractSessionId(result.stdout);
    if (sessionId) lines.push(`再開: claude --resume ${sessionId}`);
    if (result.givingUp) lines.push('自動修正が3回失敗したので自動再試行を停止しました。');
    const stderr = String(result.stderr ?? '')
      .replace(/\r?\n/g, ' ')
      .replace(/(authorization\s*:\s*bearer\s+)\S+/gi, '$1[REDACTED]')
      .replace(/((?:token|secret|password|api[_-]?key)\s*[=:]\s*)\S+/gi, '$1[REDACTED]')
      .replace(/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\S+/gi, '[REDACTED_WEBHOOK]')
      .trim();
    if (stderr) lines.push(`stderr: ${stderr.slice(0, 200)}`);
    return lines.join('\n');
  }).join('\n\n');
}

function readEnvValue(file, names) {
  try {
    const content = fs.readFileSync(file, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (match && names.includes(match[1])) return match[2].replace(/^("|')|("|')$/g, '');
    }
  } catch {}
  return '';
}

export function findWebhook(claudeDir) {
  for (const name of ['cost-reporter.env', 'cost-monitor.env']) {
    const value = readEnvValue(path.join(claudeDir, name), ['DISCORD_COST_WEBHOOK', 'COST_WEBHOOK']);
    if (value) return value;
  }
  try {
    for (const name of fs.readdirSync(claudeDir).filter((entry) => entry.endsWith('.env')).sort()) {
      const value = readEnvValue(path.join(claudeDir, name), ['DISCORD_COST_WEBHOOK', 'COST_WEBHOOK']);
      if (value) return value;
    }
  } catch {}
  return process.env.DISCORD_COST_WEBHOOK || process.env.COST_WEBHOOK || '';
}

export async function notify(webhook, content) {
  console.log(content);
  if (!webhook) return;
  try {
    const response = await fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: content.slice(0, 1900) }), signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) { console.warn(`Discord通知失敗（実行結果には影響しません）: ${error.message}`); }
}

function prNumber(output) {
  const matches = String(output).match(/(?:PR\s*#|pull\/)(\d+)/gi) ?? [];
  const last = matches.at(-1);
  return last?.match(/\d+/)?.[0] ?? '';
}

export function failureReason(result) {
  if (!['timeout', 'failure'].includes(result.status) || !String(result.stderr ?? '').trim()) return '';
  const sanitized = String(result.stderr)
    .replace(/\r?\n/g, ' ')
    .replace(/(authorization\s*:\s*bearer\s+)\S+/gi, '$1[REDACTED]')
    .replace(/((?:token|secret|password|api[_-]?key)\s*[=:]\s*)\S+/gi, '$1[REDACTED]')
    .replace(/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\S+/gi, '[REDACTED_WEBHOOK]')
    .trim();
  return sanitized ? ` | 理由: ${sanitized.slice(-200)}` : '';
}

export function formatResultLine(result, minutes, pr = '') {
  return `- ${result.todo} | ${result.status}${result.skippedNoExecutor ? '（安い実行者なし・Claude非使用）' : ''}${pr ? ` | PR #${pr}` : ''} | ${minutes}分 | transcript: ${result.transcript || '(取得できず)'} | resume: ${result.resumeCommand || '(取得できず)'}${failureReason(result)}`;
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const listIssues = io.listFeedbackIssues ?? listFeedbackIssues;
  const resolveExecutable = io.resolveClaudeExe ?? resolveClaudeExe;
  const runSession = io.runChild ?? runChild;
  const prepareFeedbackRepo = io.ensureFeedbackRepo ?? ensureFeedbackRepo;
  const markInProgress = io.setInProgress ?? setInProgress;
  const markGiveUp = io.markGivingUp ?? markGivingUp;
  const sendNotification = io.notify ?? notify;
  const sendFeedbackNotification = io.notifyFeedback ?? notifyFeedback;
  const options = parseArgs(argv);
  if (options.help) { console.log(usageText()); return 0; }
  const batchStartedAt = new Date();
  const home = homeDir();
  const listTaskLedgerItems = io.listTaskLedgerItems ?? (async (filters) => {
    const response = await runTaskLedger({ command: 'list', ...filters }, { homeDir: home });
    return response;
  });
  const updateTaskLedger = io.runTaskLedger ?? ((args) => runTaskLedger(args, { homeDir: home }));
  const claudeDir = path.join(home, '.claude');
  const config = loadConfig(home);
  const autoDir = path.join(claudeDir, 'auto-session');
  const lockFile = path.join(autoDir, '.lock');
  const disabled = fs.existsSync(path.join(autoDir, 'disabled'));
  let lock = {};
  try { lock = JSON.parse(fs.readFileSync(lockFile, 'utf8')); } catch {}
  const age = lock.startedAt ? Date.now() - Date.parse(lock.startedAt) : Infinity;
  const readOnly = options.dry || options.list;
  const decision = readOnly
    ? { run: true }
    : decideRun({ lockExists: fs.existsSync(lockFile), lockPid: lock.pid, lockAgeMs: age, pidAlive: pidIsAlive(lock.pid), disabled });
  if (!decision.run) { console.log(`auto-session: 起動しません (${decision.reason})`); return 0; }

  const detectedHistoryCwd = config.historyCwd || detectHistoryCwd({ projectsDir: path.join(claudeDir, 'projects') });
  if (options.role) {
    const repoCwd = DEFAULT_REPO;
    const historyCwd = fs.existsSync(detectedHistoryCwd) ? detectedHistoryCwd : repoCwd;
    const day = localDate();
    const runsDir = path.join(autoDir, 'runs');
    const summaryFile = path.join(runsDir, `${day}-${options.role}-1.summary.md`);
    const prompt = buildRolePrompt(options.role, repoCwd, summaryFile, options.timeoutMin);
    if (options.list) {
      console.log(`[role] --role <${ROLE_NAMES.join('|')}>: TODO 選択をせず、指定ロールを1セッション実行`);
      return 0;
    }
    if (options.dry) {
      console.log(prompt);
      return 0;
    }
    fs.mkdirSync(runsDir, { recursive: true });
    fs.writeFileSync(summaryFile, '', { flag: 'a' });
    const executable = resolveExecutable();
    const result = await runSession(executable, prompt, repoCwd, historyCwd, options.timeoutMin * 60_000, { executor: 'cheap-code' });
    let summary = '';
    try { summary = fs.readFileSync(summaryFile, 'utf8'); } catch {}
    const record = { source: 'role', role: options.role, cwd: repoCwd, repoCwd, historyCwd, summaryFile, summary, prompt, ...result };
    fs.writeFileSync(path.join(runsDir, `${day}-${options.role}-1.json`), JSON.stringify(record, null, 2));
    return result.status === 'success' ? 0 : 1;
  }

  const nextFile = path.join(claudeDir, 'next-session.md');
  if (!readOnly && fs.existsSync(nextFile) && fs.statSync(nextFile).size > MAX_BYTES) rotate(nextFile);
  if (fs.existsSync(nextFile)) {
    try { sweepRescueTodoFile(nextFile, { dryRun: readOnly }); }
    catch (error) { console.error(`[rescue-todo-sweep] ${error?.message ?? error}`); }
  }
  // フォーム報告は next-session.md と独立した入力源なので、片方が無くてももう片方を止めない。
  const handoffText = await readHandoff(nextFile, { ...io.knowledgeDeps, home }).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const parsed = handoffText === null ? { block: '', todos: [], todoBlocks: [], sections: {} } : parseHandoff(handoffText);
  const feedbackIssues = await listIssues();
  const attemptsFile = path.join(autoDir, 'feedback-attempts.json');
  const feedbackAttempts = loadFeedbackAttempts(attemptsFile);
  const attemptOf = (issue) => feedbackAttempts[feedbackAttemptKey(issue)];
  let taskLedgerItems = [];
  try {
    const listed = await listTaskLedgerItems({ 状態: '未着手' });
    taskLedgerItems = ledgerRows(listed).filter((item) => item?.taskId);
  } catch (error) {
    console.warn(`auto-session: task-ledger の取得に失敗しました（既存処理は継続します）: ${error?.message ?? error}`);
  }
  if (options.list) {
    console.log(`[role] --role <${ROLE_NAMES.join('|')}>: TODO 選択をせず、指定ロールを1セッション実行`);
    const reasons = todoExclusionReasons(parsed.todos);
    const lanes = selectTodoLanes(parsed.todos, options);
    const slaSet = new Set(lanes.sla);
    const normalSet = new Set(lanes.normal);
    parsed.todos.forEach((todo, i) => console.log(`[next-session] ${i + 1}. [block ${parsed.todoBlocks[i]}] ${reasons[i] ? `除外: ${reasons[i]}` : slaSet.has(todo) ? '[SLA] 採用' : normalSet.has(todo) ? '[通常] 採用' : '実行可能（今回の上限外）'} | ${todo}`));
    logSlaOverflow(lanes);
    feedbackIssues.forEach((issue) => console.log(`[feedback] ${issue.repo}#${issue.number}. ${feedbackIssueExclusionReason(issue, attemptOf(issue)) ? `除外: ${feedbackIssueExclusionReason(issue, attemptOf(issue))}` : '採用'} | ${issue.title}`));
    if (!feedbackIssues.length) console.log('[feedback] 0件（対象リポジトリに未対応 Issue なし、または gh なし）');
    taskLedgerItems.forEach((item, index) => console.log(`[task-ledger] ${index + 1}. 採用 | ${item.taskId} ${item.件名 || '無題'}`));
    if (!taskLedgerItems.length) console.log('[task-ledger] 0件（未着手タスクなし、または取得失敗）');
    return 0;
  }
  const todoLanes = selectTodoLanes(parsed.todos, options);
  const selected = todoLanes.selected;
  const laneOf = (todo) => todoLanes.sla.includes(todo) ? 'SLA' : '通常';
  logSlaOverflow(todoLanes);
  const selectedFeedback = filterFeedbackIssues(feedbackIssues, feedbackAttempts).slice(0, options.feedbackCount);
  for (const issue of selectedFeedback) {
    if (feedbackInProgressStale(issue)) console.log(`[feedback] ${issue.repo}#${issue.number}: in-progress が24時間以上古いため再試行します`);
  }
  const selectedTaskLedger = taskLedgerItems.slice(0, options.count);
  if (!selected.length && !selectedFeedback.length && !selectedTaskLedger.length) { console.log('auto-session: 実行可能な TODO、フォーム報告、task-ledger タスクはありません'); return 0; }
  if (options.dry) {
    for (const [index, todo] of selected.entries()) {
      const repoCwd = pickCwd(todo, fs.existsSync, config.repoByKeyword);
      const historyCwd = fs.existsSync(detectedHistoryCwd) ? detectedHistoryCwd : repoCwd;
      const summaryFile = path.join(autoDir, 'runs', `dry-${index + 1}.summary.md`);
      console.log(`[next-session] [${laneOf(todo)}]\nTODO: ${todo}\nREPO CWD: ${repoCwd}\nHISTORY CWD: ${historyCwd}\n\n${buildPrompt(todo, sectionsForTodo(parsed, todo), repoCwd, summaryFile, options.timeoutMin)}`);
    }
    for (const [index, issue] of selectedFeedback.entries()) {
      const repoCwd = feedbackRepoCwd(issue.repo);
      const historyCwd = fs.existsSync(detectedHistoryCwd) ? detectedHistoryCwd : repoCwd;
      const summaryFile = path.join(autoDir, 'runs', `dry-feedback-${index + 1}.summary.md`);
      console.log(`[feedback]\nISSUE: ${issue.repo}#${issue.number} ${issue.title}\nREPO CWD: ${repoCwd}\nHISTORY CWD: ${historyCwd}\n\n${buildFeedbackPrompt(issue, issue.repo, repoCwd, summaryFile, options.timeoutMin)}`);
    }
    if (!selectedFeedback.length) console.log('[feedback]\nDRY対象: 0件');
    for (const [index, item] of selectedTaskLedger.entries()) {
      const todo = `[${item.taskId}] ${item.件名 || '無題'}${item.次アクション ? ` — ${item.次アクション}` : ''}`;
      const repoCwd = pickCwd(todo, fs.existsSync, config.repoByKeyword);
      const historyCwd = fs.existsSync(detectedHistoryCwd) ? detectedHistoryCwd : repoCwd;
      const summaryFile = path.join(autoDir, 'runs', `dry-task-ledger-${index + 1}.summary.md`);
      console.log(`[task-ledger]\nTASK: ${todo}\nREPO CWD: ${repoCwd}\nHISTORY CWD: ${historyCwd}\n\n${buildLedgerPrompt(item, todo, repoCwd, summaryFile, options.timeoutMin)}`);
    }
    if (!selectedTaskLedger.length) console.log('[task-ledger]\nDRY対象: 0件');
    return 0;
  }

  const runsDir = path.join(autoDir, 'runs');
  fs.mkdirSync(runsDir, { recursive: true });
  // 子が1件も起動できなくても、朝の検証が予定件数を復元できるよう先に残す。
  try {
    const day = localDate();
    let suffix = '';
    let manifestFile;
    for (let n = 1; ; n += 1) {
      suffix = n === 1 ? '' : `-${n}`;
      manifestFile = path.join(runsDir, `${day}-manifest${suffix}.json`);
      try {
        fs.writeFileSync(manifestFile, JSON.stringify({
          startedAt: batchStartedAt.toISOString(),
          options: { count: options.count === Infinity ? 'all' : options.count, slaCount: options.slaCount === Infinity ? 'all' : options.slaCount, timeoutMin: options.timeoutMin, deadline: options.deadline },
          selectedTodos: selected.map((todo) => ({ lane: laneOf(todo), todo: String(todo).slice(0, 80) })),
          selectedCount: selected.length,
          selectedFeedback: selectedFeedback.map(({ repo, number, title }) => ({ repo, number, title })),
          feedbackCount: selectedFeedback.length,
          selectedTaskLedger: selectedTaskLedger.map(({ taskId, 件名 }) => ({ taskId, 件名 })),
          taskLedgerCount: selectedTaskLedger.length,
          pid: process.pid,
          runner: 'auto-session.mjs',
        }, null, 2), { flag: 'wx' });
        break;
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
      }
    }
  } catch (error) {
    console.warn(`auto-session: マニフェストを書き込めませんでした（実行は継続します）: ${error?.message ?? error}`);
  }
  fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), todo: selected, feedback: selectedFeedback.map(({ repo, number }) => `${repo}#${number}`), taskLedger: selectedTaskLedger.map(({ taskId }) => taskId) }, null, 2), { flag: 'w' });
  const cleanup = () => { try { fs.unlinkSync(lockFile); } catch {} };
  process.once('exit', cleanup);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { cleanup(); process.exit(130); });
  const results = [];
  const feedbackResults = [];
  const taskLedgerResults = [];
  let deadlineNote = '';
  let deadlineReason = '';
  let completedChildren = 0;
  const totalChildren = selected.length + selectedFeedback.length + selectedTaskLedger.length;
  const beforeChild = () => {
    const decision = deadlineDecision(options.deadline, options.timeoutMin, new Date(), batchStartedAt);
    if (!decision.run) {
      deadlineReason = decision.reason;
      deadlineNote = `未消化 ${totalChildren - completedChildren}件（deadline ${options.deadline} 到達）`;
    }
    return decision;
  };
  try {
    const executable = resolveExecutable();
    for (const todo of selected) {
      const timing = beforeChild();
      if (!timing.run) break;
      // バッチ中に先行の子が完了させた TODO は起動しない（子セッション1本の無駄）。
      let currentHandoff = '';
      try { currentHandoff = await readHandoff(nextFile, { ...io.knowledgeDeps, home }); } catch (error) {
        if (error.code !== 'ENOENT' && handoffLockEnabled(io.knowledgeDeps)) throw error;
      }
      if (isTodoAlreadyDone(currentHandoff, todo)) {
        completedChildren += 1;
        const now = new Date().toISOString();
        results.push({ todo, lane: laneOf(todo), status: 'skipped-already-done', startedAt: now, endedAt: now });
        console.log(`auto-session: 完了済みのため起動しません（先行セッションが処理済み）: ${String(todo).slice(0, 80)}`);
        continue;
      }
      try {
      const repoCwd = pickCwd(todo, fs.existsSync, config.repoByKeyword);
      const historyCwd = fs.existsSync(detectedHistoryCwd) ? detectedHistoryCwd : repoCwd;
      const day = localDate();
      let n = 1;
      let runFile;
      let summaryFile;
      // サマリ自体を排他的に作ることで、子を起動する前に同日の番号を確実に所有する。
      while (true) {
        runFile = path.join(autoDir, 'runs', `${day}-${n}.json`);
        summaryFile = path.join(autoDir, 'runs', `${day}-${n}.summary.md`);
        if (fs.existsSync(runFile)) { n += 1; continue; }
        try { fs.writeFileSync(summaryFile, '', { flag: 'wx' }); break; } catch (error) {
          if (error?.code !== 'EEXIST') throw error;
          n += 1;
        }
      }
      const result = await runSession(executable, buildPrompt(todo, sectionsForTodo(parsed, todo), repoCwd, summaryFile, timing.timeoutMin), repoCwd, historyCwd, timing.timeoutMin * 60_000);
      const stdoutSessionId = extractSessionId(result.stdout);
      const transcriptDir = path.dirname(transcriptPath(historyCwd, '00000000-0000-0000-0000-000000000000'));
      const recoveredSessionId = stdoutSessionId ? '' : recoverSessionId({ dir: transcriptDir, startedAt: result.startedAt, endedAt: result.endedAt });
      const sessionId = stdoutSessionId || recoveredSessionId;
      const sessionIdSource = stdoutSessionId ? 'stdout' : recoveredSessionId ? 'recovered' : '';
      const transcript = transcriptPath(historyCwd, sessionId);
      const resumeCommand = sessionId ? `claude --resume ${sessionId}` : '';
      let summary = '';
      try { summary = fs.readFileSync(summaryFile, 'utf8'); } catch {}
      // cheap-code レーンは transcript が無いため summary ファイルが空のままになる
      // （実作業の報告は stdout に出力されている）。フォールバックする。
      if (!summary && result.executorUsed?.startsWith('cheap-code:') && result.status === 'success') {
        const stdoutText = (result.stdout ?? '').trim();
        if (stdoutText && stdoutText.length >= 40) {
          summary = stdoutText;
          try { fs.writeFileSync(summaryFile, summary, 'utf8'); } catch {}
        }
      }
      // 完走したものだけ「閉じた」扱いにする。timeout / failure は purge に退避させると
      // claude --resume で拾えなくなり、途中まで進んだ作業を追えなくなるため残す。
      const closedRegistered = result.status === 'success'
        ? appendClosedSession(path.join(claudeDir, 'closed-sessions.json'), sessionId)
        : false;
      const doneDecision = todoDoneDecision({ status: result.status, summary, skippedSeatGuard: result.skippedSeatGuard });
      if (doneDecision.done) writeTodoDone(nextFile, todo, `${localDate()} 完了（auto-session）`);
      const record = { todo, lane: laneOf(todo), cwd: repoCwd, repoCwd, historyCwd, summaryFile, summary, sessionId, sessionIdSource, transcript, resumeCommand, closedRegistered, ...result };
      if (!doneDecision.done) record.doneSkippedReason = doneDecision.reason;
      results.push(record);
      completedChildren += 1;
      fs.writeFileSync(runFile, JSON.stringify(record, null, 2));
      } catch (error) {
        // 1件の想定外の失敗で残りのTODOと最後の通知まで消さない。
        completedChildren += 1;
        results.push({ todo, lane: laneOf(todo), status: 'failure', launchFailed: true, stderr: String(error?.message ?? error), startedAt: new Date().toISOString(), endedAt: new Date().toISOString() });
        console.warn(`auto-session: TODO の処理に失敗しました（次へ進みます）: ${error?.message ?? error}`);
      }
    }
    for (const issue of selectedFeedback) {
      if (deadlineNote) break;
      const timing = beforeChild();
      if (!timing.run) break;
      const prepared = prepareFeedbackRepo(issue.repo);
      if (!prepared.ok) {
        feedbackResults.push({ issue, status: 'failure', launchFailed: true, stderr: prepared.error || '対象リポジトリを取得できませんでした' });
        continue;
      }
      const marked = markInProgress(issue, true);
      if (marked.error || marked.status !== 0) {
        feedbackResults.push({ issue, status: 'failure', launchFailed: true, stderr: marked.stderr || 'in-progress ラベルを付けられませんでした' });
        continue;
      }
      const repoCwd = prepared.repoCwd;
      const historyCwd = fs.existsSync(detectedHistoryCwd) ? detectedHistoryCwd : repoCwd;
      const stamp = `${localDate()}-feedback-${issue.repo.split('/').at(-1)}-${issue.number}`;
      const runFile = path.join(autoDir, 'runs', `${stamp}.json`);
      const summaryFile = path.join(autoDir, 'runs', `${stamp}.summary.md`);
      fs.writeFileSync(summaryFile, '', { flag: 'a' });
      const result = await runSession(executable, buildFeedbackPrompt(issue, issue.repo, repoCwd, summaryFile, timing.timeoutMin), repoCwd, historyCwd, timing.timeoutMin * 60_000);
      let summary = '';
      try { summary = fs.readFileSync(summaryFile, 'utf8'); } catch {}
      completedChildren += 1;
      const sessionId = extractSessionId(result.stdout);
      const record = { source: 'feedback', issue, cwd: repoCwd, summaryFile, summary, sessionId, ...result };
      feedbackResults.push(record);
      fs.writeFileSync(runFile, JSON.stringify(record, null, 2));
      // 起動そのものに失敗した場合だけ、次回が再試行できるよう対応中ラベルを戻す。
      if (result.launchFailed) markInProgress(issue, false);
    }
    for (const item of selectedTaskLedger) {
      if (deadlineNote) break;
      const timing = beforeChild();
      if (!timing.run) break;
      const taskId = item.taskId;
      const todo = `[${taskId}] ${item.件名 || '無題'}${item.次アクション ? ` — ${item.次アクション}` : ''}`;
      if (await taskClosedBeforeLaunch(listTaskLedgerItems, taskId)) {
        completedChildren += 1;
        const now = new Date().toISOString();
        taskLedgerResults.push({ source: 'task-ledger', taskId, todo, status: 'skipped-already-done', startedAt: now, endedAt: now });
        console.log(`auto-session: 台帳側で完了済みのため起動しません（選定後に完了）: ${taskId}`);
        continue;
      }
      try {
        try { await updateTaskLedger({ command: 'claim', taskId, 状態: '作業中' }); }
        catch (error) { console.warn(`auto-session: task-ledger claim 失敗 (${taskId}、実行は継続します): ${error?.message ?? error}`); }
        const repoCwd = pickCwd(todo, fs.existsSync, config.repoByKeyword);
        const historyCwd = fs.existsSync(detectedHistoryCwd) ? detectedHistoryCwd : repoCwd;
        const stamp = `${localDate()}-task-${String(taskId).replace(/[^A-Za-z0-9._-]/g, '_')}`;
        const runFile = path.join(autoDir, 'runs', `${stamp}.json`);
        const summaryFile = path.join(autoDir, 'runs', `${stamp}.summary.md`);
        fs.writeFileSync(summaryFile, '', { flag: 'a' });
        const result = await runSession(executable, buildLedgerPrompt(item, todo, repoCwd, summaryFile, timing.timeoutMin), repoCwd, historyCwd, timing.timeoutMin * 60_000);
        let summary = '';
        try { summary = fs.readFileSync(summaryFile, 'utf8'); } catch {}
        completedChildren += 1;
        const record = { source: 'task-ledger', taskId, todo, cwd: repoCwd, summaryFile, summary, sessionId: extractSessionId(result.stdout), ...result };
        taskLedgerResults.push(record);
        fs.writeFileSync(runFile, JSON.stringify(record, null, 2));
        if (result.status === 'success') {
          const prUrl = `${result.stdout ?? ''}\n${summary}`.match(/https:\/\/github\.com\/[^\s)]+\/pull\/\d+/)?.[0];
          try { await updateTaskLedger({ command: 'done', taskId, 成果物リンク: prUrl || summaryFile, 備考: summary.slice(0, 500) || 'auto-session 完了' }); }
          catch (error) { console.warn(`auto-session: task-ledger done 失敗 (${taskId}、本体には影響しません): ${error?.message ?? error}`); }
        }
      } catch (error) {
        completedChildren += 1;
        taskLedgerResults.push({ source: 'task-ledger', taskId, todo, status: 'failure', launchFailed: true, stderr: String(error?.message ?? error), startedAt: new Date().toISOString(), endedAt: new Date().toISOString() });
        console.warn(`auto-session: task-ledger タスクの処理に失敗しました（次へ進みます）: ${error?.message ?? error}`);
      }
    }
    if (deadlineNote) {
      const stamp = `${localDate()}-deadline-${Date.now()}`;
      const summaryFile = path.join(autoDir, 'runs', `${stamp}.summary.md`);
      const runFile = path.join(autoDir, 'runs', `${stamp}.json`);
      const summary = `${deadlineNote}\nreason: ${deadlineReason}\n`;
      fs.writeFileSync(summaryFile, summary);
      fs.writeFileSync(runFile, JSON.stringify({ status: 'deadline', reason: deadlineReason, deadline: options.deadline, unconsumed: totalChildren - completedChildren, summaryFile, summary }, null, 2));
    }
  } finally { cleanup(); }

  const day = localDate();
  const lines = [`自動セッション ${day}`];
  if (deadlineNote) lines.push(deadlineNote);
  for (const result of results) {
    const minutes = Math.max(0, Math.round((Date.parse(result.endedAt) - Date.parse(result.startedAt)) / 60_000));
    // timeout で kill されると stdout は丸ごと失われるので、生き残るサマリ側も併せて走査する。
    const pr = prNumber(`${result.stdout}
${result.summary ?? ''}`);
    lines.push(`${formatResultLine(result, minutes, pr)}\n${result.summary ? `summary:\n${result.summary.slice(0, 700)}` : 'summary: (記録なし)'}`);
  }
  try {
    await sendNotification(findWebhook(claudeDir), lines.join('\n'));
  } catch (error) {
    console.warn(`auto-session: 完走通知の送信に失敗しました（本体の成否には影響させません）: ${error?.message ?? error}`);
  }
  const relay = relayConfig(claudeDir);
  // 失敗回数を永続化する。PR が作れた issue はキーごと削除、3回目の失敗でラベル+TODO起票して自動再試行を止める。
  if (feedbackResults.length) {
    for (const result of feedbackResults) {
      const success = Boolean(feedbackPrDetails(`${result.stdout ?? ''}\n${result.summary ?? ''}`).url);
      const error = result.stderr || result.summary || result.stdout || String(result.status ?? '');
      const recorded = recordFeedbackResult(feedbackAttempts, result.issue, { success, error });
      if (!recorded.gaveUp) continue;
      result.givingUp = true;
      try { markGiveUp(result.issue); } catch { console.warn(`auto-session: auto-fix-giving-up ラベル付与失敗 (${result.issue.repo}#${result.issue.number})`); }
      try { appendGiveUpTodo(nextFile, result.issue, feedbackAttempts[feedbackAttemptKey(result.issue)].lastError); }
      catch (e) { console.warn(`auto-session: 残TODO への起票失敗 (${result.issue.repo}#${result.issue.number}): ${e?.message ?? e}`); }
    }
    try { saveFeedbackAttempts(attemptsFile, feedbackAttempts); }
    catch (e) { console.warn(`auto-session: feedback-attempts.json の保存失敗: ${e?.message ?? e}`); }
  }
  let feedbackSucceeded = 0;
  for (const result of feedbackResults) {
    const details = enrichFeedbackPrDetails(feedbackPrDetails(`${result.stdout ?? ''}\n${result.summary ?? ''}`));
    // 子の終了コードにかかわらず、PR が存在するなら kim に承認導線を必ず渡す。
    if (details.url) {
      feedbackSucceeded += 1;
      try {
        await sendFeedbackNotification(relay, { title: 'フォーム報告の修正PRができました', body: `#${result.issue.number} ${result.issue.title}\n${details.title}\nCI: ${details.ci}`, url: details.url });
      } catch (error) {
        console.warn(`auto-session: フォーム報告のPR通知送信に失敗しました（本体の成否には影響させません） (${result.issue.repo}#${result.issue.number}): ${error?.message ?? error}`);
      }
    }
  }
  const feedbackFailed = feedbackResults.length - feedbackSucceeded;
  if (feedbackFailed > 0) {
    const failed = feedbackResults.filter((result) => !feedbackPrDetails(`${result.stdout ?? ''}\n${result.summary ?? ''}`).url);
    // PR が無いまま in-progress を残すと次回以降 feedbackIssueExclusionReason に弾かれて永久に再試行されないため。
    for (const issue of feedbackIssuesToUnmark(feedbackResults)) {
      try {
        const unmarked = markInProgress(issue, false);
        if (unmarked.error || unmarked.status !== 0) console.warn(`auto-session: in-progress ラベル解除失敗 (${issue.repo}#${issue.number})`);
      } catch {
        console.warn(`auto-session: in-progress ラベル解除失敗 (${issue.repo}#${issue.number})`);
      }
    }
    try {
      await sendFeedbackNotification(relay, { title: 'フォーム報告の自動対応結果', body: `${feedbackResults.length}件試行し、${feedbackFailed}件でPRを作成できませんでした\n\n${feedbackFailureBody(failed)}`, url: '' });
    } catch (error) {
      console.warn(`auto-session: フォーム報告の結果通知送信に失敗しました（本体の成否には影響させません）: ${error?.message ?? error}`);
    }
  }
  const anyFailedOrTimedOut = [...results, ...feedbackResults, ...taskLedgerResults]
    .some((result) => result.status === 'failure' || result.status === 'timeout');
  return anyFailedOrTimedOut ? 1 : 0;
}

if (isEntry(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }).catch((error) => { console.error(`auto-session: ${error.message}`); process.exitCode = 1; });
}
