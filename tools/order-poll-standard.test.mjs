#!/usr/bin/env node
// 019型ループ再現テスト: 完了済みorder + 終了コード空 + 失敗継続 の3ケースで
// 標準ポーラーが「再実行しない / 上限で止めて次へ進む / 記録なしでは起動しない」ことを検証する
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chooseLane, validateLane } from './order-poll-standard.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-poll-test-'));
const state = path.join(root, 'state'); fs.mkdirSync(state, { recursive: true });
const orderFile = path.join(root, 'order-019.md');
fs.writeFileSync(orderFile, [
  '指示ID: 20261205-model-usage-019\n内容: モデル記録の設定 (完了済みのはず)',
  '---',
  '指示ID: 20261209-routine-classify\nkind: routine\n内容: 定型分類',
  '---',
  '指示ID: 20261209-always-fails\n内容: 常に失敗するケース',
].join('\n'));
// 015式シード: 完了済みIDを実行済みへ事前登録
fs.writeFileSync(path.join(state, 'executed-order-ids-019.json'), JSON.stringify(['20261205-model-usage-019']));
// モックランチャー: routineはDONEを出す / always-failsはexit空(=null相当で異常終了) / それ以外は成功
const mock = path.join(root, 'mock.sh');
fs.writeFileSync(mock, `#!/bin/bash
echo "$ORDER_ID $ORDER_MODEL $ORDER_LANE" >> "${root}/launches.log"
if [ "$ORDER_ID" = "20261209-routine-classify" ]; then touch "$ORDER_CASE_DIR/DONE.txt"; exit 0; fi
if [ "$ORDER_ID" = "20261209-always-fails" ]; then exit 1; fi
exit 0
`);
fs.chmodSync(mock, 0o755);

// リポジトリ直下から node --test で回しても見つかるよう、テストファイル自身の場所を基準にする
const poller = path.join(path.dirname(fileURLToPath(import.meta.url)), 'order-poll-standard.mjs');
function runPoll() {
  const r = spawnSync('node', [poller, '--pc', '019', '--order-file', orderFile, '--state-dir', state], { encoding: 'utf8', env: { ...process.env, ORDER_POLL_LAUNCHER: `bash ${mock}` } });
  return r.stdout || '';
}
// 019のポーラーは15分ごとに回る想定で5回回す
let out = '';
for (let i = 0; i < 5; i++) out += runPoll() + '\n';
const launches = fs.existsSync(path.join(root, 'launches.log')) ? fs.readFileSync(path.join(root, 'launches.log'), 'utf8').trim().split('\n').filter(Boolean) : [];
const count = id => launches.filter(l => l.startsWith(id)).length;
const failed = JSON.parse(fs.readFileSync(path.join(state, 'failed-order-ids-019.json'), 'utf8'));
const usage = fs.readFileSync(path.join(state, 'model-usage.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
const routing = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'cheap-ai-routing.json'), 'utf8'));
const defaultLane = chooseLane({ kind: undefined, body: '内容: 統括判断' }, routing);
const checks = [
  ['完了済み 20261205-model-usage-019 は1回も再実行されない', count('20261205-model-usage-019') === 0],
  ['定型ジョブは安いAIレーン (cheap-code/deepseek) で1回だけ実行され完了登録される', count('20261209-routine-classify') === 1 && launches.find(l => l.startsWith('20261209-routine'))?.includes('deepseek')],
  ['失敗ケースは最大3回で止まり failure flag が立つ (無限リトライしない)', count('20261209-always-fails') === 3 && failed.includes('20261209-always-fails')],
  ['全起動にモデル記録がある (launches数 = model-usage行数)', launches.length === usage.length],
  ['明示モデルなしの非routine orderは理由不要のopusになる', defaultLane.model === 'opus' && validateLane(defaultLane) === null],
  ['sonnetはreasonなしでは拒否される', validateLane({ lane: 'claude', model: 'sonnet', reason: '' }) === 'sonnet は reason 10文字以上が必要です'],
  ['sonnetは10文字以上のreasonがあれば許可される', validateLane({ lane: 'claude', model: 'sonnet', reason: '切り出した簡単な分類作業のため' }) === null],
  ['opusはreasonなしで許可される', validateLane({ lane: 'claude', model: 'opus', reason: '' }) === null],
];
let ok = true;
for (const [name, pass] of checks) { console.log(`${pass ? 'PASS' : 'FAIL'}: ${name}`); if (!pass) ok = false; }
console.log(ok ? 'ALL PASS' : 'SOME FAILED');
process.exit(ok ? 0 : 1);
