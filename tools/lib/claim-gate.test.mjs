import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { detectClaims, parseEvidence, evaluateClaim, loadClaimGateConfig, buildClaimNotice } from './claim-gate.mjs';

const cases = JSON.parse(fs.readFileSync(new URL('../fixtures/claim-gate/cases.json', import.meta.url), 'utf8'));
const complete = '\n試した経路: APIは403\n未試行: なし\n決着済みとの照合: 台帳を照合し矛盾なし';
for (const c of cases) test(`replay ${c.id}: ${c.source}`, () => assert.equal(evaluateClaim(c.text).decision, c.expected));

test('典型表現を分類し、同一文の複数種類も保持する', () => {
  for (const text of ['不可能です', '特定できない', '読めない', '取得できません', '同期範囲外です', '経路は尽きました']) {
    assert.ok(detectClaims(text).some(c => c.kind === 'CANNOT'), text);
  }
  for (const text of ['人にしかできない', '金さんの操作が必要', 'ご本人でないと進められません', 'ユーザーの設定が要ります']) {
    assert.ok(detectClaims(text).some(c => c.kind === 'HUMAN_ONLY'), text);
  }
  for (const text of ['原因は期限切れです', '期限切れが原因です', '回線の可能性が高い', '食い違っている', '無効になっている']) {
    assert.ok(detectClaims(text).some(c => c.kind === 'CAUSE'), text);
  }
});

test('引用・否定疑問・訂正文・コードを除外して後続の主張は検出する', () => {
  for (const text of ['取得できませんか？', '取得できないでしょうか。', '「読めない。\n無効になっている」と届きました。',
    '> 原因は権限です。', '```text\nできません\n```', 'できないと言ったのは誤りでした。実際はできます。']) assert.deepEqual(detectClaims(text), [], text);
  assert.equal(detectClaims('「読めない」と聞きました。ただしこちらでも取得できません。').length, 1);
  assert.equal(detectClaims('できないと言ったのは誤りでした。別の添付は取得できません。').length, 1);
  assert.equal(detectClaims('できないと言ったのは誤りでしたが、別の添付は取得できません。').length, 1);
});

test('承認規則・未確認・条件文・事業予測を制限や原因の主張にしない', () => {
  for (const text of ['社外への送信は取り消せないため、金さんの承認が必要です。',
    '承認が必須の操作のため、AI側では吸収できないです。', '送ってよいかの判断だけが、金さんにしかできません。',
    '無人では読めないとされていたが、DWD経路で読めた。',
    '原因は調べていません（未確認）。', '記録ができないと、通知が二重に届くためです。',
    '少額の部分発注になる可能性が高いです。',
    '本人しかできない理由は、自社事業を譲渡する方針を相手に伝える判断だからです。']) {
    assert.deepEqual(detectClaims(text), [], text);
  }
  assert.ok(detectClaims('保存パスワードが食い違っている可能性が高いです。').length);
});

test('見出し・全角ラベル・複数行の証拠と未試行を解析する', () => {
  const e = parseEvidence('## 試した経路\n- API: 403\n- CLI: 読めない（EACCES）\n## 未試行の経路\n- 別PC\n- 別アカウント\n決着済みとの照合：台帳と矛盾なし\n一次証拠：ログ「403」\n\n推測です。');
  assert.deepEqual(e.tried, ['API: 403', 'CLI: 読めない（EACCES）']);
  assert.deepEqual(e.untried, ['別PC', '別アカウント']);
  assert.equal(e.untriedDeclaredEmpty, false); assert.equal(e.evidence, true); assert.equal(e.guessLabeled, true);
  assert.equal(e.settledCheck, '台帳と矛盾なし');
  assert.equal(parseEvidence('未試行: なし').untriedDeclaredEmpty, true);
  assert.equal(parseEvidence('一次証拠: なし').evidence, false);
  assert.equal(parseEvidence('決着済みとの照合: 未確認').settledCheck, null);
  assert.equal(parseEvidence('「推測です」').guessLabeled, false);
  assert.deepEqual(parseEvidence('先方の文「\n試した経路: APIは403\n未試行: なし\n決着済みとの照合: 矛盾なし\n」').tried, []);
});

test('主張なしは設定に触れず常にPASS、証拠中の失敗・引用も主張としない', () => {
  assert.equal(evaluateClaim('進捗報告です', { config: { settled: [{ contradicts: '[' }] } }).decision, 'PASS');
  assert.deepEqual(detectClaims('試した経路:\n- API: 取得できません（404）\n一次証拠: 「無効になっている」'), []);
});

test('欠落3点と原因の証拠不足を別々に報告する', () => {
  const result = evaluateClaim('原因は回線です。', { config: {} });
  assert.equal(result.missing.length, 3);
  assert.match(buildClaimNotice(result), /一次証拠/);
  assert.equal(evaluateClaim('推測: 回線が原因です。' + complete, { config: {} }).decision, 'PASS');
  assert.equal(evaluateClaim('原因は回線です。' + complete + '\n一次証拠: なし', { config: {} }).decision, 'BLOCK');
  assert.equal(buildClaimNotice(evaluateClaim('進捗のみ')), '');
  assert.ok(evaluateClaim('取得できません。' + complete.replace('APIは403', 'API'), { config: {} }).missing.includes('試した経路と結果'));
});

test('既知経路は試した経路欄だけと照合し、否定された試行を認めない', () => {
  const config = { routes: [{ match: '対象', routes: [{ name: '代替', aliases: ['alias'] }] }] };
  for (const text of ['対象は取得できません。alias を考えました。' + complete,
    '対象は取得できません。\n試した経路: alias は未試行\n未試行: なし\n決着済みとの照合: なし']) {
    assert.deepEqual(evaluateClaim(text, { config }).nextRoutes, ['代替']);
  }
  assert.equal(evaluateClaim('対象は取得できません。' + complete.replace('APIは403', 'ALIASは403'), { config }).decision, 'PASS');
});

test('推測・一次証拠があっても決着済みと矛盾すればBLOCK、引用や訂正は矛盾に数えない', () => {
  const config = { settled: [{ id: 's1', fact: '設定は有効', source: '台帳', contradicts: '設定が無効' }] };
  const result = evaluateClaim('推測: 設定が無効になっている。' + complete, { config });
  assert.equal(result.decision, 'BLOCK'); assert.equal(result.contradictions[0].id, 's1');
  assert.match(buildClaimNotice(result), /台帳/);
  assert.equal(evaluateClaim('「設定が無効」と届きました。添付は取得できません。' + complete, { config }).decision, 'PASS');
});

test('初期設定は3事実・7対象に出典を持ち、作業ディレクトリに依存しない', () => {
  const config = loadClaimGateConfig();
  assert.equal(config.settled.length, 3); assert.equal(config.routes.length, 7);
  for (const item of [...config.settled, ...config.routes]) assert.match(item.source, /カイゼン/);
});

test('CLIはtext・file・stdin・replayを処理し指定の終了値を返す', t => {
  const cli = new URL('../claim-gate.mjs', import.meta.url);
  const run = (args, input) => spawnSync(process.execPath, [fileURLToPath(cli), ...args], { input, encoding: 'utf8', timeout: 15000, windowsHide: true });
  const blocked = run(['check', '--text', '取得できません']);
  assert.equal(blocked.status, 2, blocked.stderr); assert.equal(JSON.parse(blocked.stdout).decision, 'BLOCK');
  assert.equal(run(['check'], '資料を整理しました').status, 0);
  const file = fileURLToPath(new URL('../fixtures/claim-gate/cases.json', import.meta.url));
  assert.equal(run(['--replay', file]).status, 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const report = path.join(dir, 'report.txt'); fs.writeFileSync(report, '取得できません');
  assert.equal(run(['check', '--file', report]).status, 2);
  const mismatch = path.join(dir, 'cases.json'); fs.writeFileSync(mismatch, JSON.stringify([{ id: 'bad', text: '取得できません', expected: 'PASS' }]));
  assert.equal(run(['--replay', mismatch]).status, 1);
  assert.equal(run(['check', '--text']).status, 1);
});
