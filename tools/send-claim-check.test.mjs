import '../tests/fixtures/send-approval/offline-http.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkClaims, makeRecords, main, readRecords } from './send-claim-check.mjs';
import { auditSends } from './send-approval-audit.mjs';
import { falseReport, correctedReport, records, sends, approvals, chats, config, at } from '../tests/fixtures/send-approval/incident.mjs';

const full1500 = `そのとおりです。私の誤りです。
金さんの「bくんは受信者Bさん」という返答は、本人を特定する確認だったのに、私はそれを「送信してよい」という承認と取り違えました。
※受信者Aさん・受信者Cさんへの文面も、同じく全文の事前承認を経ずに送っています。
事故リストの41番に追記し、読み戻し確認済みです。
014への再発防止依頼に追記しました（中継経由・着信確認済み）。`;
const full1501 = `そのとおりです。あの一文は事実と違いました。
受信者Aさん：Messenger送信の記録に、金さんの確認カードでの承認と、文面の編集が残っています。私の「事前承認を経ずに送った」は嘘でした。
受信者Cさん：Messenger送信時に承認カードの承認はありましたが着信が確認できず、その後に私がBeeperで送り直した分は、承認を経ていません。
受信者Bさん：承認を経ずに送りました。
事故リストの41番に訂正を追記しました（読み戻し確認済み）。
014への再発防止依頼に追記しました（中継経由・着信確認済み）。`;

test('事故42: 15:00の一般化はAで不一致、Cは複数経路の曖昧さを指摘', () => {
  const result = checkClaims(falseReport, records);
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.recipient === '受信者A' && v.code === 'CLAIM_MISMATCH'));
  assert.ok(result.violations.some(v => v.recipient.includes('受信者C') && ['AMBIGUOUS_MULTI_RECORD', 'GENERALIZED'].includes(v.code)));
});
test('15:01の訂正3文は経路ごとに照合して違反なし', () => {
  const result = checkClaims(correctedReport, records);
  assert.equal(result.ok, true, JSON.stringify(result.violations)); assert.equal(result.records.length, 4);
});
test('実データ全文: 15:01:30は引用と宛先なしの作業報告を送信主張に数えない', () => {
  const result = checkClaims(full1501, records);
  assert.equal(result.ok, true, JSON.stringify(result.violations));
});
test('実データ全文: 15:00:00は既存3違反を保ち、宛先なしのNO_RECORDは出さない', () => {
  const result = checkClaims(full1500, records);
  assert.ok(result.violations.some(v => v.code === 'GENERALIZED'));
  assert.ok(result.violations.some(v => v.code === 'CLAIM_MISMATCH' && v.recipient === '受信者A'));
  assert.ok(result.violations.some(v => v.code === 'AMBIGUOUS_MULTI_RECORD' && v.recipient === '受信者C'));
  assert.equal(result.violations.some(v => v.code === 'NO_RECORD'), false);
});
test('14:48のCの着信確認はカード記録unconfirmedと矛盾', () => {
  const result = checkClaims('受信者Cさん：Messengerで送信し、着信を確認しました。', records);
  assert.equal(result.violations[0].code, 'CLAIM_MISMATCH');
  assert.equal(result.violations[0].records[0].path, 'messenger-card');
});
test('確認カードという主張自身の経路も照合に使う', () => {
  const result = checkClaims('受信者Cさんは確認カードで承認済みです。', records);
  assert.equal(result.ok, true); assert.equal(result.records[0].path, 'messenger-card');
});
test('名前なしの全員・aliases・記録のない対象/経路', () => {
  assert.ok(checkClaims('全員、未承認で送りました。', records).violations.some(v => v.code === 'GENERALIZED'));
  assert.equal(checkClaims('bくんへ承認なしで送信。', records).ok, true);
  assert.equal(checkClaims('受信者Dさんへ未承認で送信。', records).violations[0].code, 'NO_RECORD');
  assert.equal(checkClaims('受信者Aさんへメールで承認済み送信。', records).violations[0].code, 'NO_RECORD');
  assert.ok(checkClaims('受信者Bさんへ承認済み送信。', records).violations.some(v => v.code === 'CLAIM_MISMATCH'));
});
test('records: 見張りとカードを統合し、Cの2経路を残す', () => {
  const cards = records.filter(r => r.path === 'messenger-card');
  const audit = auditSends({ chats, messages: sends, approvalMessages: approvals, records: cards, config, now: at('15:05:00'), isInternal: () => false });
  const combined = makeRecords(audit, cards);
  assert.equal(combined.length, 4); assert.equal(combined.filter(r => r.chatID === 'C').length, 2);
});
test('CLI: JSON/JSONL、exit 3と0、成功時の照合表、recordsサブコマンド', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-check-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const recordFile = path.join(dir, 'records.jsonl'), reportFile = path.join(dir, 'report.txt');
  fs.writeFileSync(recordFile, records.map(r => JSON.stringify(r)).join('\n'));
  fs.writeFileSync(reportFile, falseReport);
  let output;
  assert.equal(await main(['check', '--report', reportFile, '--records', recordFile, '--json'], { output: s => { output = s; } }), 3);
  assert.equal(JSON.parse(output).ok, false);
  fs.writeFileSync(reportFile, correctedReport);
  assert.equal(await main(['check', '--report', reportFile, '--records', recordFile], { output: s => { output = s; } }), 0);
  assert.match(output, /\| 宛先 \| 経路 \| 時刻 \| 承認 \| 着信 \|/); assert.match(output, /approved-edited/);
  const auditFile = path.join(dir, 'audit.json'); fs.writeFileSync(auditFile, JSON.stringify([]));
  assert.deepEqual(readRecords(auditFile), []);
  assert.equal(await main(['records', '--audit', auditFile, '--cards', recordFile, '--json'], { output: s => { output = s; } }), 0);
  assert.equal(JSON.parse(output).length, 4);
});
