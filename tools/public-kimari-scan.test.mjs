/**
 * public-kimari-scan.test.mjs
 * リポジトリ内の kimari/ と INDEX.md に機密情報が含まれていないか検査する。
 * ファイルが存在しない場合はスキップ（CIで未生成時はパス）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('kimari/ と INDEX.md が存在すれば機密情報ゼロ', () => {
  const kimariDir = path.join(REPO_ROOT, 'kimari');
  const indexPath = path.join(REPO_ROOT, 'INDEX.md');

  const kimariExists = fs.existsSync(kimariDir);
  const indexExists = fs.existsSync(indexPath);

  if (!kimariExists && !indexExists) {
    // まだ生成されていない → スキップ
    return;
  }
});

test('kimari/ の全ファイルに機密情報なし', async () => {
  const kimariDir = path.join(REPO_ROOT, 'kimari');
  if (!fs.existsSync(kimariDir)) return;

  const { checkPublicText, loadNames } = await import('./public-text-check.mjs');
  const names = loadNames(REPO_ROOT);

  const files = fs.readdirSync(kimariDir).filter(f => f.endsWith('.md'));
  const findings = [];

  for (const file of files) {
    const content = fs.readFileSync(path.join(kimariDir, file), 'utf-8');
    const result = checkPublicText(content, { names });
    if (result.hits.length > 0) {
      for (const h of result.hits) {
        const lineNum = content.slice(0, h.index).split('\n').length;
        findings.push({ file, kind: h.kind, match: h.match, line: lineNum });
      }
    }
  }

  if (findings.length > 0) {
    const detail = findings.map(f => `  ${f.file}:${f.line} [${f.kind}] ${f.match}`).join('\n');
    assert.fail(`${findings.length}件の機密情報が kimari/ 内に見つかりました:\n${detail}`);
  }
});

test('INDEX.md に機密情報なし', async () => {
  const indexPath = path.join(REPO_ROOT, 'INDEX.md');
  if (!fs.existsSync(indexPath)) return;

  const { checkPublicText, loadNames } = await import('./public-text-check.mjs');
  const names = loadNames(REPO_ROOT);
  const content = fs.readFileSync(indexPath, 'utf-8');
  const result = checkPublicText(content, { names });

  if (result.hits.length > 0) {
    const detail = result.hits.map(h => {
      const lineNum = content.slice(0, h.index).split('\n').length;
      return `  ${lineNum} [${h.kind}] ${h.match}`;
    }).join('\n');
    assert.fail(`INDEX.md に${result.hits.length}件の機密情報が見つかりました:\n${detail}`);
  }
});
