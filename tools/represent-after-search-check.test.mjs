import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkRepresentAfterSearch, formatRepresentFindings, isFindingsReport, mentionsPresented } from './lib/represent-after-search-check.mjs';

const dir = fileURLToPath(new URL('./fixtures/represent-after-search/', import.meta.url));
const cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
for (const { name, text, expect } of cases) test(name, () => {
  const result = checkRepresentAfterSearch(text);
  assert.deepEqual(result.findings.map(row => row.code), expect.codes);
  assert.equal(result.ok, !expect.block);
  for (const finding of result.findings) {
    assert.equal(finding.severity, finding.code === 'REPRESENT_OLD_NOT_MARKED' ? 'warn' : 'reject');
    assert.ok(formatRepresentFindings(result).includes(finding.code));
  }
});

test('調査結果と提示物の両方が必要で、控え・完了報告は対象外', () => {
  for (const text of ['調査した結果', '調べた結果', '確認した結果', '検索した', '探した', '当たった', '照合した',
    '１６件中', 'ヒット', '記録なし', '記録は見つかりません', '【探した範囲】', '返事を読んだ', '差し戻された', '検査の結果']) {
    assert.equal(isFindingsReport(text), true, text);
  }
  for (const text of ['確認依頼', '承認バッチ', '承認待ち', '文案', '下書き', '見積', 'AW-', '台帳 #23', '#12', 'v1', 'v9', '社内確認', '案（']) {
    assert.equal(mentionsPresented(text), true, text);
  }
  assert.equal(isFindingsReport(cases[6].text), true);
  for (const text of [cases[6].text, cases[7].text, 'Drive を調べた結果、見積書の控えは3件ありました。', '承認待ちの文案を送信しました。', '見積の金額を調べたいです。']) {
    assert.deepEqual(checkRepresentAfterSearch(text), { ok: true, findings: [], skipped: true });
  }
});

test('既存のふわの実投稿3件を調査結果として差し戻さない', () => {
  for (const name of ['real-72979-push-1214-2125.md', 'real-73924-repush-1215-1018.md', 'real-73941-fuwa-1215.md']) {
    const text = fs.readFileSync(new URL('./fixtures/original-text/' + name, import.meta.url), 'utf8');
    assert.match(text, /sender=ふわ/u);
    assert.equal(isFindingsReport(text), false, name);
    assert.equal(checkRepresentAfterSearch(text).skipped, true, name);
  }
});

test('CLI は合格・警告・対象外で0、差し戻しで2、誤用で1、evalで全件一致', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'represent-check-')), 'report.md');
  const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./represent-after-search-check.mjs', import.meta.url)), ...args],
    { encoding: 'utf8', windowsHide: true });
  fs.writeFileSync(file, '\uFEFF' + cases[0].text);
  const rejected = cli('--file', file, '--json');
  assert.equal(rejected.status, 2, rejected.stderr);
  assert.deepEqual(JSON.parse(rejected.stdout), checkRepresentAfterSearch(cases[0].text));
  for (const row of [cases[1], cases[6], cases[12]]) assert.equal(cli('--text', row.text).status, 0);
  assert.equal(cli('--text', 'x', '--file', file).status, 1);
  const evaluated = cli('eval', '--dir', dir);
  assert.equal(evaluated.status, 0, evaluated.stdout);
  assert.ok(evaluated.stdout.includes(cases.length + '/' + cases.length + ' PASS'));
});
