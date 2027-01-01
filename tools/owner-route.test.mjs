import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./owner-route.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true });

test('--template は根拠と付け替え理由、--list は表の原文と出典を表示する', () => {
  const template = run('--template');
  assert.equal(template.status, 0, template.stderr);
  assert.match(template.stdout, /担当の根拠: PC役割表#008 「その他イベント・Discord送信」/);
  assert.match(template.stdout, /前回の根拠が外れた理由:/);
  const list = run('--list');
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /PC役割表#008\t008\tその他イベント・Discord送信\tPC役割表#4/);
  assert.match(list.stdout, /相談対応（nishi@・Sonnet）/);
  assert.match(list.stdout, /決まり#R-046\t000\t全体設計/);
});

test('--check-file は下書きを判定し、差し戻しなら理由と見本を表示して2を返す', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-route-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'draft.md');
  const check = (pc, ...flags) => run('--check-file', file, '--pc', pc, ...flags);
  fs.writeFileSync(file, '担当の根拠: PC役割表#008 「その他イベント」');
  const ok = check('008', '--json');
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { ok: true, findings: [] });
  const bad = check('014');
  assert.equal(bad.status, 2, bad.stderr);
  assert.match(bad.stdout, /引用した行の担当は 008/);
  assert.match(bad.stdout, /前回の根拠が外れた理由:/);
  const json = check('014', '--json');
  assert.equal(json.status, 2);
  assert.equal(JSON.parse(json.stdout).findings[0].code, 'OWNER_BASIS_PC_MISMATCH');
  fs.writeFileSync(file, '## 指示 20270103-0100-011-abc-to011-r1\n元ID: 20270103-0000-000-abc\n担当の根拠: 決まり#R-046「全体設計」');
  assert.equal(check('011').status, 0);
  fs.appendFileSync(file, '\n## 指示 20270103-0120-011-other\n根拠なし');
  assert.equal(check('011').status, 2);
});

test('import時にはCLIを実行しない', async () => {
  await import('./owner-route.mjs');
});
