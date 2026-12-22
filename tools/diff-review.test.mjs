/**
 * diff-review.test.mjs — Tests for diff-review.mjs (X-0111 differential code review)
 */

import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, it, beforeEach, afterEach } from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(__dirname, 'diff-review.mjs');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'diff-review-test-'));
}

function runTool(args) {
  const result = execSync(
    `node "${TOOL}" ${args.join(' ')}`,
    { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }
  );
  return result;
}

describe('diff-review.mjs', () => {
  let stateFile;
  let testDir;

  beforeEach(() => {
    testDir = tmpDir();
    stateFile = path.join(testDir, 'test-state.json');
  });

  afterEach(() => {
    try { fs.rmSync(testDir, { recursive: true, force: true }); } catch {}
  });

  it('init creates state file', () => {
    const out = runTool(['init', '--state', stateFile, '--repo', testDir]);
    assert.ok(out.includes('State saved'));
    assert.ok(fs.existsSync(stateFile));
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.strictEqual(state.config.repoPath, testDir);
    assert.deepStrictEqual(state.findings, []);
  });

  it('status shows empty state after init', () => {
    runTool(['init', '--state', stateFile, '--repo', testDir]);
    const out = runTool(['status', '--state', stateFile]);
    const result = JSON.parse(out);
    assert.strictEqual(result.summary.total, 0);
    assert.strictEqual(result.summary.open, 0);
    assert.strictEqual(result.summary.closed, 0);
  });

  it('record adds findings and skips duplicates', () => {
    runTool(['init', '--state', stateFile, '--repo', testDir]);

    const findingsFile = path.join(testDir, 'findings1.json');
    fs.writeFileSync(findingsFile, JSON.stringify([
      {
        file: 'src/app.ts',
        lineStart: 10,
        lineEnd: 15,
        type: 'correctness',
        severity: 'high',
        summary: 'Null pointer risk'
      },
      {
        file: 'src/utils.ts',
        lineStart: 42,
        lineEnd: 45,
        type: 'efficiency',
        severity: 'medium',
        summary: 'Unnecessary loop'
      }
    ]));

    const out1 = runTool(['record', '--state', stateFile, '--findings', findingsFile]);
    assert.ok(out1.includes('2 added'));

    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.strictEqual(state.findings.length, 2);

    // Record same findings again — should skip
    const out2 = runTool(['record', '--state', stateFile, '--findings', findingsFile]);
    assert.ok(out2.includes('0 added'));
    assert.ok(out2.includes('2 skipped'));

    const state2 = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.strictEqual(state2.findings.length, 2); // No duplicates
  });

  it('close marks finding as closed', () => {
    runTool(['init', '--state', stateFile]);

    const findingsFile = path.join(testDir, 'findings.json');
    fs.writeFileSync(findingsFile, JSON.stringify([
      { file: 'app.ts', lineStart: 1, lineEnd: 5, type: 'correctness', severity: 'high', summary: 'Bug' }
    ]));
    runTool(['record', '--state', stateFile, '--findings', findingsFile]);

    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const id = state.findings[0].id;

    runTool(['close', id, '--state', stateFile]);
    const state2 = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.strictEqual(state2.findings[0].status, 'closed');
  });

  it('diff-check parses git diff and identifies files needing review', () => {
    runTool(['init', '--state', stateFile, '--repo', testDir]);

    const diffFile = path.join(testDir, 'sample.diff');
    fs.writeFileSync(diffFile, [
      'diff --git a/src/app.ts b/src/app.ts',
      'index abc..def 100644',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -10,7 +10,9 @@',
      ' old line',
      ' old line',
      '+new line 1',
      '+new line 2',
      ' old line',
      ' old line',
      '',
      'diff --git a/src/newfile.ts b/src/newfile.ts',
      'new file mode 100644',
      'index 000..abc',
      '--- /dev/null',
      '+++ b/src/newfile.ts',
      '@@ -0,0 +1,3 @@',
      '+// New file',
      '+const x = 1;',
      '+const y = 2;',
    ].join('\n'));

    const out = runTool(['diff-check', '--state', stateFile, '--diff', diffFile]);
    const result = JSON.parse(out);
    assert.strictEqual(result.totalChangedFiles, 2);
    assert.ok(result.needsReview.length > 0);
  });

  it('diff-check skips files with existing open findings', () => {
    runTool(['init', '--state', stateFile, '--repo', testDir]);

    // Record a finding for src/app.ts line 10-15
    const findingsFile = path.join(testDir, 'findings.json');
    fs.writeFileSync(findingsFile, JSON.stringify([
      { file: 'src/app.ts', lineStart: 10, lineEnd: 15, type: 'correctness', severity: 'high', summary: 'Existing bug' }
    ]));
    runTool(['record', '--state', stateFile, '--findings', findingsFile]);

    // Create a diff that changes lines 10-12 (already covered by finding)
    const diffFile = path.join(testDir, 'covered.diff');
    fs.writeFileSync(diffFile, [
      'diff --git a/src/app.ts b/src/app.ts',
      'index abc..def 100644',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -10,7 +10,9 @@',
      ' old line 10',
      ' old line 11',
      '+modified line',
      ' old line 12',
      ' old line 13',
    ].join('\n'));

    const out = runTool(['diff-check', '--state', stateFile, '--diff', diffFile]);
    const result = JSON.parse(out);
    assert.strictEqual(result.filesSkipped, 1);
    assert.strictEqual(result.filesNeedingReview, 0);
  });

  it('fresh-or-full returns full when no last full review', () => {
    runTool(['init', '--state', stateFile]);
    const out = runTool(['fresh-or-full', '--state', stateFile]);
    const result = JSON.parse(out);
    assert.strictEqual(result.decision, 'full');
  });

  it('stale returns empty when all findings are recent', () => {
    runTool(['init', '--state', stateFile]);

    const findingsFile = path.join(testDir, 'findings.json');
    fs.writeFileSync(findingsFile, JSON.stringify([
      { file: 'app.ts', lineStart: 1, lineEnd: 5, type: 'correctness', severity: 'high', summary: 'Bug' }
    ]));
    runTool(['record', '--state', stateFile, '--findings', findingsFile]);

    const out = runTool(['stale', '--days', '30', '--state', stateFile]);
    const result = JSON.parse(out);
    assert.strictEqual(result.totalStale, 0);
  });
});