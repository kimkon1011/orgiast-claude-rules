#!/usr/bin/env node

/**
 * diff-review.mjs — 差分ベースコード再点検の状態管理（X-0111）
 *
 * 使い方:
 *   node tools/diff-review.mjs init [--repo <path>]
 *   node tools/diff-review.mjs record --findings <json-file> [--state <state-file>]
 *   node tools/diff-review.mjs diff-check --diff <git-diff-file> [--state <state-file>]
 *   node tools/diff-review.mjs stale [--days <n>] [--state <state-file>]
 *   node tools/diff-review.mjs status [--state <state-file>]
 *   node tools/diff-review.mjs close <id> [--state <state-file>]
 *   node tools/diff-review.mjs fresh-or-full [--since <days>] [--state <state-file>]
 */

import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_STATE_FILE = path.join(
  process.env.HOME || process.env.USERPROFILE || 'C:\\Users\\test',
  '.claude',
  'diff-review-state.json'
);
const DEFAULT_STALE_DAYS = 7;
const DEFAULT_FULL_REVIEW_INTERVAL_DAYS = 7;

function die(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

function resolveStatePath(statePath) {
  return statePath.replace(/^~/, process.env.HOME || process.env.USERPROFILE || 'C:\\Users\\test');
}

/**
 * Load state from JSON file
 */
function loadState(statePath) {
  const resolved = resolveStatePath(statePath);
  try {
    const raw = fs.readFileSync(resolved, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    if (e.code === 'ENOENT') {
      return {
        findings: [],
        reviews: [],
        lastFullReview: null,
        config: { staleDays: DEFAULT_STALE_DAYS, repoPath: process.cwd() }
      };
    }
    die(`State file read failed: ${e.message}`);
  }
}

/**
 * Save state to JSON file
 */
function saveState(state, statePath) {
  const resolved = resolveStatePath(statePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(state, null, 2));
  console.log(`State saved: ${resolved}`);
}

/**
 * Generate a unique finding ID
 */
function generateId() {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/\D/g, '');
  const rand = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  return `find-${dateStr}-${rand}`;
}

/**
 * init — Initialize state file
 */
function cmdInit(statePath, repoPath) {
  const state = loadState(statePath);
  state.config.repoPath = repoPath || process.cwd();
  state.config.staleDays = state.config.staleDays || DEFAULT_STALE_DAYS;
  saveState(state, statePath);
  console.log(`Diff review state initialized for: ${state.config.repoPath}`);
}

/**
 * record — Record new findings, skipping duplicates
 */
function cmdRecord(statePath, findingsFile) {
  const state = loadState(statePath);
  const findings = JSON.parse(fs.readFileSync(findingsFile, 'utf8'));

  let added = 0;
  let skipped = 0;

  for (const f of findings) {
    // Check if same finding already exists (same file, close line range, same type/severity, open status)
    const existing = state.findings.some(ef =>
      ef.file === f.file &&
      ef.status === 'open' &&
      ef.type === f.type &&
      ef.severity === f.severity &&
      Math.abs(ef.lineStart - f.lineStart) <= 5 &&
      Math.abs(ef.lineEnd - f.lineEnd) <= 5
    );

    if (existing) {
      skipped++;
      continue;
    }

    f.id = f.id || generateId();
    f.reportedAt = f.reportedAt || new Date().toISOString();
    f.lastValidatedAt = f.lastValidatedAt || f.reportedAt;
    f.status = f.status || 'open';
    f.commits = f.commits || [];

    state.findings.push(f);
    added++;
  }

  state.reviews.push({
    type: 'diff',
    completedAt: new Date().toISOString(),
    findingsAdded: added,
    findingsSkipped: skipped
  });

  saveState(state, statePath);
  console.log(`Record complete: ${added} added, ${skipped} skipped (duplicate)`);
  return { added, skipped };
}

/**
 * Parse a git diff and extract changed files with line numbers
 */
function parseDiff(diffContent) {
  const changedFiles = new Map();
  let currentFile = null;

  const fileRe = /^\+\+\+\s+(?:b\/)?(.+)$/;
  const hunkRe = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

  const lines = diffContent.split('\n');
  for (const line of lines) {
    const fileMatch = line.match(fileRe);
    if (fileMatch) {
      currentFile = fileMatch[1].replace(/^"(.+)"$/, '$1').replace(/\\(.)/g, '$1');
      if (!changedFiles.has(currentFile)) {
        changedFiles.set(currentFile, new Set());
      }
      continue;
    }

    const hunkMatch = line.match(hunkRe);
    if (hunkMatch && currentFile) {
      const startLine = parseInt(hunkMatch[1], 10);
      const count = hunkMatch[2] ? parseInt(hunkMatch[2], 10) : 1;
      for (let i = startLine; i < startLine + count; i++) {
        changedFiles.get(currentFile).add(i);
      }
      continue;
    }
  }

  return changedFiles;
}

/**
 * diff-check — Given a git diff file, determine which files need re-review
 */
function cmdDiffCheck(statePath, diffFile) {
  const state = loadState(statePath);
  const diffContent = fs.readFileSync(diffFile, 'utf8');
  const changedFiles = parseDiff(diffContent);

  const needsReview = [];
  const alreadyCovered = [];

  for (const [file, changedLines] of changedFiles) {
    const existingOpen = state.findings.filter(f =>
      f.file === file && f.status === 'open'
    );

    let coveredByExisting = false;
    for (const ef of existingOpen) {
      for (const ln of changedLines) {
        if (ln >= ef.lineStart && ln <= ef.lineEnd) {
          coveredByExisting = true;
          break;
        }
      }
      if (coveredByExisting) break;
    }

    if (coveredByExisting) {
      const openCount = existingOpen.length;
      const closedCount = state.findings.filter(f => f.file === file && f.status === 'closed').length;
      alreadyCovered.push({
        file,
        reason: 'Existing open findings cover the changed lines',
        openFindings: openCount,
        closedFindings: closedCount
      });
    } else {
      const openCount = existingOpen.length;
      const closedCount = state.findings.filter(f => f.file === file && f.status === 'closed').length;
      needsReview.push({
        file,
        reason: openCount > 0
          ? 'Changes are on lines not covered by existing findings'
          : 'New file or no existing findings',
        existingOpenFindings: openCount,
        existingClosedFindings: closedCount,
        changedLines: changedLines.size
      });
    }
  }

  const result = {
    totalChangedFiles: changedFiles.size,
    filesSkipped: alreadyCovered.length,
    filesNeedingReview: needsReview.length,
    needsReview,
    skipped: alreadyCovered
  };

  console.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * stale — List open findings that haven't been validated in N days
 */
function cmdStale(statePath, days) {
  const state = loadState(statePath);
  const threshold = days || state.config.staleDays || DEFAULT_STALE_DAYS;
  const thresholdMs = threshold * 24 * 60 * 60 * 1000;
  const now = new Date().getTime();

  const staleFindings = state.findings.filter(f => {
    if (f.status !== 'open') return false;
    const lastVal = new Date(f.lastValidatedAt || f.reportedAt).getTime();
    return (now - lastVal) > thresholdMs;
  });

  // Group by file
  const byFile = {};
  for (const f of staleFindings) {
    if (!byFile[f.file]) byFile[f.file] = [];
    byFile[f.file].push(f);
  }

  const result = {
    staleDays: threshold,
    totalStale: staleFindings.length,
    files: Object.entries(byFile).map(([file, findings]) => ({
      file,
      count: findings.length,
      severities: [...new Set(findings.map(f => f.severity))]
    }))
  };

  console.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * status — Show current review state
 */
function cmdStatus(statePath) {
  const state = loadState(statePath);
  const total = state.findings.length;
  const open = state.findings.filter(f => f.status === 'open').length;
  const closed = state.findings.filter(f => f.status === 'closed').length;

  const thresholdMs = (state.config.staleDays || DEFAULT_STALE_DAYS) * 24 * 60 * 60 * 1000;
  const now = new Date().getTime();
  const stale = state.findings.filter(f => {
    if (f.status !== 'open') return false;
    return (now - new Date(f.lastValidatedAt || f.reportedAt).getTime()) > thresholdMs;
  }).length;

  // Per-file stats
  const byFile = {};
  for (const f of state.findings) {
    if (!byFile[f.file]) byFile[f.file] = { total: 0, open: 0, closed: 0 };
    byFile[f.file].total++;
    byFile[f.file][f.status]++;
  }

  const filesStat = Object.entries(byFile).map(([file, s]) => ({ file, ...s }));

  const fullReviews = state.reviews.filter(r => r.type === 'full');
  const lastFullReview = fullReviews.length > 0
    ? fullReviews.sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0].completedAt
    : null;

  const result = {
    summary: { total, open, closed, stale },
    lastFullReview,
    staleDays: state.config.staleDays,
    repo: state.config.repoPath,
    totalReviews: state.reviews.length,
    files: filesStat
  };

  console.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * close — Mark a finding as fixed
 */
function cmdClose(statePath, findingId) {
  const state = loadState(statePath);
  const idx = state.findings.findIndex(f => f.id === findingId);
  if (idx === -1) die(`Finding not found: ${findingId}`);

  state.findings[idx].status = 'closed';
  state.findings[idx].lastValidatedAt = new Date().toISOString();

  saveState(state, statePath);
  console.log(`Finding ${findingId} closed`);
}

/**
 * fresh-or-full — Determine whether diff review is sufficient or full review needed
 */
function cmdFreshOrFull(statePath, sinceDays) {
  const state = loadState(statePath);
  const interval = sinceDays || DEFAULT_FULL_REVIEW_INTERVAL_DAYS;
  const now = new Date();

  if (!state.lastFullReview) {
    const result = { decision: 'full', reason: 'No full review history exists' };
    console.log(JSON.stringify(result));
    return result;
  }

  const lastFull = new Date(state.lastFullReview);
  const elapsedDays = (now.getTime() - lastFull.getTime()) / (24 * 60 * 60 * 1000);

  if (elapsedDays >= interval) {
    const result = {
      decision: 'full',
      reason: `Last full review was ${Math.round(elapsedDays)} days ago (threshold: ${interval} days)`,
      daysSinceLastFull: Math.round(elapsedDays)
    };
    console.log(JSON.stringify(result));
    return result;
  }

  // Check for stale findings
  const stale = cmdStale(statePath, state.config.staleDays);
  if (stale.totalStale > 0) {
    const result = {
      decision: 'stale',
      reason: `Last full review ${Math.round(elapsedDays)} days ago. ${stale.totalStale} stale findings to re-review`,
      daysSinceLastFull: Math.round(elapsedDays),
      staleCount: stale.totalStale
    };
    console.log(JSON.stringify(result));
    return result;
  }

  const result = {
    decision: 'diff',
    reason: `Last full review ${Math.round(elapsedDays)} days ago. No stale findings.`,
    daysSinceLastFull: Math.round(elapsedDays)
  };
  console.log(JSON.stringify(result));
  return result;
}

// ---- CLI Entry Point ----
function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  // Extract optional --state parameter
  const stateIdx = args.indexOf('--state');
  const statePath = stateIdx !== -1 ? args[stateIdx + 1] : DEFAULT_STATE_FILE;

  switch (cmd) {
    case 'init': {
      const repoIdx = args.indexOf('--repo');
      const repoPath = repoIdx !== -1 ? args[repoIdx + 1] : undefined;
      cmdInit(statePath, repoPath);
      break;
    }
    case 'record': {
      const fidx = args.indexOf('--findings');
      if (fidx === -1) die('--findings <file> required');
      cmdRecord(statePath, args[fidx + 1]);
      break;
    }
    case 'diff-check': {
      const didx = args.indexOf('--diff');
      if (didx === -1) die('--diff <file> required');
      cmdDiffCheck(statePath, args[didx + 1]);
      break;
    }
    case 'stale': {
      const didx = args.indexOf('--days');
      const days = didx !== -1 ? parseInt(args[didx + 1], 10) : undefined;
      cmdStale(statePath, days);
      break;
    }
    case 'status': {
      cmdStatus(statePath);
      break;
    }
    case 'close': {
      if (!args[1]) die('close <id> required');
      cmdClose(statePath, args[1]);
      break;
    }
    case 'fresh-or-full': {
      const sidx = args.indexOf('--since');
      const sinceDays = sidx !== -1 ? parseInt(args[sidx + 1], 10) : undefined;
      cmdFreshOrFull(statePath, sinceDays);
      break;
    }
    default:
      console.log(`
Usage:
  node tools/diff-review.mjs init [--repo <path>]
  node tools/diff-review.mjs record --findings <json-file>
  node tools/diff-review.mjs diff-check --diff <git-diff-file>
  node tools/diff-review.mjs stale [--days <n>]
  node tools/diff-review.mjs status
  node tools/diff-review.mjs close <id>
  node tools/diff-review.mjs fresh-or-full [--since <days>]
`);
      process.exit(1);
  }
}

main();