#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { isEntry } from './is-entry.mjs';
import { hasJournalMarker, journalDir, journalHome, markJournal, promptText, transcriptPath, validId } from './prompt-journal.mjs';

const GRACE_MS = 2 * 60_000;
const TRANSCRIPT_CLOCK_SKEW_MS = 30_000;
const MAX_DAYS = 7;
const SCAN_TIMEOUT_MS = 10 * 60_000;
const journalDate = /^(\d{4}-\d\d-\d\d)\.jsonl$/;

function entries(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

export function hasPendingPrompts(home, session) {
  return entries(path.join(journalDir(home), 'pending', session)).some(file =>
    file.isFile() && validId(file.name) && !hasJournalMarker(home, session, file.name, 'handled'));
}

async function* rows(file) {
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      try { yield JSON.parse(line.replace(/^\uFEFF/, '')); } catch { /* Incomplete or malformed JSONL row. */ }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  } finally {
    lines.close();
    stream.destroy();
  }
}

function submittedText(row, session) {
  if (row?.sessionId !== session || row.isSidechain || row.isMeta) return;
  if (row.type === 'attachment' && typeof row.attachment?.prompt === 'string') {
    return row.attachment.prompt;
  }
  if (row.type === 'user') {
    const content = row.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content) && !content.some(block => block?.type === 'tool_result')) {
      const text = content.filter(block => block?.type === 'text' && typeof block.text === 'string');
      if (text.length) return text.map(block => block.text).join('\n');
    }
  }
}

export async function findLostPrompts({ home = journalHome(), now = Date.now(), sessionId, transcript, graceMs = GRACE_MS, pendingOnly = false, maxDays = MAX_DAYS } = {}) {
  const dir = journalDir(home);
  const cutoff = new Date(+now - maxDays * 86400_000).toISOString().slice(0, 10);
  const sessions = new Map();
  for (const file of entries(dir).filter(file => file.isFile() && journalDate.test(file.name))) {
    const fileDate = journalDate.exec(file.name)?.[1];
    if (fileDate && fileDate < cutoff) continue;
    for await (const row of rows(path.join(dir, file.name))) {
      if (!validId(row?.session_id) || !validId(row.id) || typeof row.prompt !== 'string'
        || !Number.isFinite(Date.parse(row.at)) || (sessionId && row.session_id !== sessionId)) continue;
      if (!sessions.has(row.session_id)) sessions.set(row.session_id, []);
      sessions.get(row.session_id).push(row);
    }
  }
  if (!sessions.size) return [];
  const projects = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects');
  const projectDirs = entries(projects).filter(item => item.isDirectory()).map(item => path.join(projects, item.name));
  const lost = [];
  for (const [session, journal] of sessions) {
    const files = new Set(journal.map(row => transcriptPath(row.transcript_path, session)).filter(Boolean));
    if (transcriptPath(transcript, session)) files.add(transcript);
    for (const project of projectDirs) {
      const file = path.join(project, session + '.jsonl');
      if (fs.existsSync(file)) files.add(file);
    }

    // Each transcript occurrence accounts for one submission, even for repeated text.
    const submitted = new Map();
    for (const row of journal.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
      if (!submitted.has(row.prompt)) submitted.set(row.prompt, []);
      submitted.get(row.prompt).push(row);
    }
    const recorded = new Map();
    const seen = new Set();
    for (const file of files) {
      for await (const row of rows(file)) {
        const text = submittedText(row, session);
        const time = Date.parse(row?.timestamp);
        if (text === undefined || !Number.isFinite(time) || (row.uuid && seen.has(row.uuid))) continue;
        const normalized = promptText(text);
        if (!submitted.has(normalized)) continue;
        if (row.uuid) seen.add(row.uuid);
        if (!recorded.has(normalized)) recorded.set(normalized, []);
        recorded.get(normalized).push({ time, attachment: row.type === 'attachment' });
      }
    }
    for (const [prompt, submissions] of submitted) {
      const occurrences = (recorded.get(prompt) || []).sort((a, b) => a.time - b.time);
      // Pair newest first so a successful resend cannot hide an earlier loss.
      for (const row of submissions.reverse()) {
        const at = Date.parse(row.at);
        // Claude can persist the transcript row a few seconds before the
        // UserPromptSubmit hook appends its journal row. Treat that same-turn
        // timestamp skew as the same submission. Queued-command attachments
        // carry unique task IDs and may be persisted minutes before the hook,
        // so exact attachment matches are safe regardless of timestamp.
        const match = occurrences.findLastIndex(item => item.attachment || item.time >= at - TRANSCRIPT_CLOCK_SKEW_MS);
        if (match >= 0) occurrences.splice(match, 1);
        else if ((pendingOnly ? hasJournalMarker(home, session, row.id, 'pending') : at <= now - graceMs)
          && !hasJournalMarker(home, session, row.id, 'handled')) lost.push(row);
      }
    }
  }
  return lost.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export async function scanLostPrompts({ home = journalHome(), ...options } = {}) {
  const lost = await findLostPrompts({ home, ...options });
  if (!lost.length) return 0;
  const { addItem } = await import('./kim-inbox.mjs');
  // Mark every prompt separately for recovery, but keep the human-facing inbox
  // bounded to one refreshable entry per journal day.
  const bySession = new Map();
  for (const row of lost) {
    if (hasJournalMarker(home, row.session_id, row.id, 'handled')) continue;
    if (!bySession.has(row.session_id)) bySession.set(row.session_id, []);
    bySession.get(row.session_id).push(row);
    // Per-prompt pending marker so findLostPrompts still accounts for them.
    markJournal(home, row.session_id, row.id, 'pending');
  }
  const byDay = new Map();
  for (const [sessionId, rows] of bySession) {
    for (const row of rows) {
      const day = row.at.slice(0, 10);
      if (!byDay.has(day)) byDay.set(day, new Map());
      if (!byDay.get(day).has(sessionId)) byDay.get(day).set(sessionId, []);
      byDay.get(day).get(sessionId).push(row);
    }
  }
  for (const [day, sessions] of byDay) {
    const total = [...sessions.values()].reduce((sum, rows) => sum + rows.length, 0);
    const previews = [...sessions].slice(0, 10).map(([sessionId, rows]) => {
      const latest = rows.reduce((a, b) => Date.parse(a.at) > Date.parse(b.at) ? a : b);
      return `- ${sessionId}: ${rows.length}件 ${[...latest.prompt].slice(0, 80).join('')}`;
    });
    if (sessions.size > previews.length) previews.push(`- ほか ${sessions.size - previews.length} セッション`);
    await addItem(home, {
      kind: 'info', forceKind: true, source: 'lost-prompt-scan', dedupeKey: `lost-prompt-day:${day}`,
      replaceExisting: true,
      text: `Claude Code 未達の返答 (${day})\n${sessions.size}セッション・${total}件\n${previews.join('\n')}`,
    }, { drain: false, localOnly: true });
  }
  return lost.length;
}

if (isEntry(import.meta.url)) {
  try {
    const count = await Promise.race([
      scanLostPrompts(),
      new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), SCAN_TIMEOUT_MS)),
    ]);
    console.log(`lost-prompt-scan: ${count} unmatched`);
  } catch (error) {
    if (error.code === 'TIMEOUT') {
      console.error(`lost-prompt-scan: timed out after ${SCAN_TIMEOUT_MS / 60000} min, will resume next hour`);
      process.exitCode = 1;
    } else {
      console.error(`lost-prompt-scan: scan failed: ${error?.stack || error}`);
      process.exitCode = 1;
    }
  }
}
