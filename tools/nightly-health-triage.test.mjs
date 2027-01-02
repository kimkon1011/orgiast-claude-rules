import test from 'node:test';
import assert from 'node:assert/strict';
import { hasRecentTriageResult } from './nightly-health.mjs';

const ok = 'ok:検証1件 done1 rejected0 pending0';
const check = (today, previous = '') => hasRecentTriageResult('logs', new Date('2027-01-01T01:00:00'), 26,
  file => file.endsWith('2027-01-01.log') ? today : file.endsWith('2026-12-31.log') ? previous : '');
const row = '2027-01-01 00:50:00 / ai-news-triage / ';

test('選別成功・対象なし・年越しの26時間境界を認識する', () => {
  assert.ok(check('\uFEFF' + row + ok + '\r\n'));
  assert.ok(check(row + 'skip:対象なし'));
  assert.ok(check('', '2026-12-31 00:00:00 / ai-news-triage / ' + ok));
  const boundary = time => hasRecentTriageResult('logs', new Date('2027-01-01T01:00:00'), 26,
    file => file.endsWith('2026-12-30.log') ? '2026-12-30 ' + time + ' / ai-news-triage / ' + ok : '');
  assert.ok(boundary('23:00:00'));
  assert.equal(boundary('22:59:59'), false);
});

test('別工程、未来、選別停止、直近の失敗は復旧扱いしない', () => {
  assert.equal(check('2027-01-01 00:50:00 / サマリ / ai-news-triage=' + ok), false);
  assert.equal(check(row.replace('00:50', '02:50') + ok), false);
  assert.equal(check(''), false);
  for (const status of ['error:状態不明', 'skip:ファイルなし', ok + ' 判定失敗1件']) {
    assert.equal(check(row + ok + '\n' + row + status), false);
  }
});
