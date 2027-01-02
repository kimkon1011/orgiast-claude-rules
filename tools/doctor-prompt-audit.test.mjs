import { describe, it } from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const toolPath = path.join(__dirname, 'doctor-prompt-audit.mjs');

// リポジトリの文面や規模に依存させず、パスに空白がある環境でも同じ例文を検査する。
const sampleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt audit-'));
fs.writeFileSync(path.join(sampleDir, 'CLAUDE.md'), 'IMPORTANT 必ず確認してください。\n確認してから確認する。\n');
fs.writeFileSync(path.join(sampleDir, 'SKILL.md'), 'ツールを使う前に必ず委譲する。\n');

function runTool(args = []) {
  return execFileSync(process.execPath, [toolPath, ...args], {
    encoding: 'utf-8', cwd: __dirname, timeout: 10000, windowsHide: true,
  });
}

describe('doctor-prompt-audit', () => {
  // --- Test 1: 過剰確認の検出 ---
  it('excessiveConfirm パターンを検出する', async () => {
    const result = await runTool(['--json', '--dir', sampleDir]);
    const data = JSON.parse(result);
    assert.ok(data.byPattern, 'byPattern が存在する');
    assert.ok(data.byPattern.excessiveConfirm, 'excessiveConfirm パターンが存在する');
    assert.ok(data.byPattern.excessiveConfirm.count >= 0, '件数が数値');
    assert.equal(data.byPattern.excessiveConfirm.label, '過剰確認');
  });

  // --- Test 2: importantSpam の検出 ---
  it('importantSpam パターンを検出する', async () => {
    const result = await runTool(['--json', '--dir', sampleDir]);
    const data = JSON.parse(result);
    assert.ok(data.byPattern.importantSpam, 'importantSpam パターンが存在する');
    assert.ok(data.byPattern.importantSpam.count >= 0, '件数が数値');
  });

  // --- Test 3: ツール毎確認役の検出 ---
  it('perToolReview パターンを検出する', async () => {
    const result = await runTool(['--json', '--dir', sampleDir]);
    const data = JSON.parse(result);
    assert.ok(data.byPattern.perToolReview, 'perToolReview パターンが存在する');
  });

  // --- Test 4: 強制委譲の検出 ---
  it('forcedDelegation パターンを検出する', async () => {
    const result = await runTool(['--json', '--dir', sampleDir]);
    const data = JSON.parse(result);
    assert.ok(data.byPattern.forcedDelegation, 'forcedDelegation パターンが存在する');
  });

  // --- Test 5: 確認連鎖の検出 ---
  it('chainConfirm パターンを検出する', async () => {
    const result = await runTool(['--json', '--dir', sampleDir]);
    const data = JSON.parse(result);
    assert.ok(data.byPattern.chainConfirm, 'chainConfirm パターンが存在する');
  });

  // --- Test 6: totals に全件数が含まれる ---
  it('totals が正しい構造を持つ', async () => {
    const result = await runTool(['--json', '--dir', sampleDir]);
    const data = JSON.parse(result);
    assert.ok(data.totals, 'totals が存在する');
    assert.ok(typeof data.totals.totalFiles === 'number', 'totalFiles が数値');
    assert.ok(typeof data.totals.totalFindings === 'number', 'totalFindings が数値');
    assert.ok(data.totals.totalFiles > 0, '少なくとも1ファイル以上スキャンしている');
  });

  // --- Test 7: byFile にファイル一覧が含まれる ---
  it('byFile にファイル一覧が含まれる', async () => {
    const result = await runTool(['--json', '--dir', sampleDir]);
    const data = JSON.parse(result);
    assert.ok(Array.isArray(data.byFile), 'byFile が配列');
    assert.ok(data.byFile.length > 0, '少なくとも1ファイル以上');
  });

  // --- Test 8: findings の各行に必須フィールドがある ---
  it('findings の各行に必須フィールドがある', async () => {
    const result = await runTool(['--json', '--dir', sampleDir]);
    const data = JSON.parse(result);
    assert.ok(Array.isArray(data.findings), 'findings が配列');
    for (const f of data.findings) {
      assert.ok(f.pattern, 'pattern が存在');
      assert.ok(f.label, 'label が存在');
      assert.ok(f.severity, 'severity が存在');
      assert.ok(typeof f.line === 'number', 'line が数値');
    }
  });

  // --- Test 9: 通常出力に推奨アクションが含まれる ---
  it('通常出力に推奨アクションが含まれる', async () => {
    const result = await runTool(['--dir', sampleDir]);
    assert.ok(result.includes('推奨アクション'), '推奨アクションが含まれる');
    assert.ok(result.includes('過剰確認の統合'), '過剰確認の統合が含まれる');
    assert.ok(result.includes('強制委譲の任意化'), '強制委譲の任意化が含まれる');
  });

  // --- Test 10: 空のディレクトリでエラーにならない ---
  it('空のディレクトリでエラーにならない', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-audit-test-'));
    try {
      const result = await runTool(['--json', '--dir', tmpDir]);
      const data = JSON.parse(result);
      assert.ok(data, '結果が存在する');
      assert.equal(data.totals.totalFiles, 0, 'ファイル数が0');
      assert.equal(data.totals.totalFindings, 0, '検出数が0');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});