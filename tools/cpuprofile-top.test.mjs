#!/usr/bin/env node
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cpuprofile-top.mjs');

function syntheticProfile() {
  // nodes: 1(root, (anonymous)), 2(slowFunc), 3(fastFunc)
  // samples index 0-based: nodeId 2 appears at sample indices 0,3,5; nodeId 3 at 1,2,4
  // timeDeltas in µs per sample
  return {
    nodes: [
      { id: 1, callFrame: { functionName: '(root)', url: 'script.js', lineNumber: 1 } },
      { id: 2, callFrame: { functionName: 'slowFunc', url: 'slow.js', lineNumber: 10 } },
      { id: 3, callFrame: { functionName: 'fastFunc', url: 'fast.js', lineNumber: 20 } },
    ],
    samples: [2, 3, 3, 2, 3, 2],
    timeDeltas: [2000, 1000, 1000, 3000, 1000, 4000]
  };
}

test('cpuprofile-top parses synthetic profile correctly', () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'cpt-test-'));
  const profilePath = path.join(tmpDir, 'test.cpuprofile');
  writeFileSync(profilePath, JSON.stringify(syntheticProfile()));

  const result = spawnSync(process.execPath, [TOOL, profilePath, '--top', '3', '--json'], {
    encoding: 'utf8', cwd: tmpDir
  });

  try { rmSync(tmpDir, { recursive: true }); } catch {}

  assert.equal(result.status, 0, `Exit ${result.status}: ${result.stderr}`);
  const entries = JSON.parse(result.stdout.trim());
  assert.ok(Array.isArray(entries));
  // slowFunc: samples 0(2000µs) + 3(3000µs) + 5(4000µs) = 9000µs = 9ms
  // fastFunc: samples 1(1000) + 2(1000) + 4(1000) = 3000µs = 3ms
  assert.equal(entries[0].functionName, 'slowFunc');
  assert.equal(entries[0].selfMs, 9); // 9ms
  assert.equal(entries[1].functionName, 'fastFunc');
  assert.equal(entries[1].selfMs, 3);
  assert.ok(entries[0].percent >= 0);
  assert.ok(entries[0].percent <= 100);
});

test('cpuprofile-top handles missing file gracefully', () => {
  const result = spawnSync(process.execPath, [TOOL, '/nonexistent/cpuprofile.json'], {
    encoding: 'utf8'
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr || '', /not found|ENOENT|error/i);
});

test('cpuprofile-top without args shows usage (exit 1)', () => {
  const result = spawnSync(process.execPath, [TOOL], {
    encoding: 'utf8'
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr || result.stdout, /usage/i);
});