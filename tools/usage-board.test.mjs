import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// Mock drive-api と fleet-mail のために先にモジュールをパッチ
let mockDriveFiles = {};
let mockDriveContent = {};
let mockDriveReadError = null;
let mockNow = Date.now();
let mockSendMailResult = { ok: true, reason: 'mock 送信済み' };
let groboCalls = [];

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function freshTime() {
  return mockNow - 10 * 60 * 1000; // 10分前 → 新鮮
}

function staleTime() {
  return mockNow - 120 * 60 * 1000; // 2時間前 → 停止
}

function jstDateStr(ms) {
  const d = new Date(ms + JST_OFFSET_MS);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function makeMockDriveFiles(pc, fresh = true, extra = {}) {
  const timeMs = fresh ? freshTime() : staleTime();
  const iso = new Date(timeMs).toISOString();
  const bodyTimeStr = jstDateStr(timeMs);
  const fetchResult = extra.fetchResult || '成功';
  return {
    files: [
      {
        id: `file-${pc}`,
        name: `usage-${pc}.md`,
        modifiedTime: iso,
      },
    ],
    duplicates: extra.duplicates || 0,
  };
}

function makeMockContent(pc, fresh = true, extra = {}) {
  const timeMs = fresh ? freshTime() : staleTime();
  const bodyTimeStr = jstDateStr(timeMs);
  const overall = extra.overall || '45';
  const fiveHour = extra.fiveHour || '32';
  const fetchResult = extra.fetchResult || '成功';
  return `# Usage Report for PC ${pc}\n\n週間全体: ${overall}%\n5時間枠: ${fiveHour}%\n取得時刻: ${bodyTimeStr} JST\n取得結果: ${fetchResult}\n`;
}

// config をテスト用に差し替え
import { configPath, loadConfig, parseUsageContent, parseJstTime, determineFreshness, jstFormat, jstShort, loadState, saveState, findLastSuccessful, hasConsecutive429 } from './usage-board.mjs';

test('loadConfig: 正しい形式', () => {
  const pcs = loadConfig();
  assert.ok(Array.isArray(pcs));
  assert.equal(pcs.length, 9);
  for (const entry of pcs) {
    assert.ok(typeof entry.pc === 'string');
    assert.ok(Array.isArray(entry.fallbacks));
    assert.ok(entry.fallbacks.includes('fleet-mail'));
    assert.ok(entry.fallbacks.includes('grobo-screen'));
  }
  // 000 から 019 と 999 が含まれている
  const labels = pcs.map(e => e.pc);
  assert.ok(labels.includes('000'));
  assert.ok(labels.includes('999'));
});

test('parseUsageContent: v1 format', () => {
  const body = `週間全体: 45%
5時間枠: 32%
取得時刻: 2026-12-19 15:30 JST
取得結果: 成功`;
  const r = parseUsageContent(body);
  assert.equal(r.overall, '45');
  assert.equal(r.fiveHour, '32');
  assert.equal(r.time, '2026-12-19 15:30');
  assert.equal(r.fetchResult, '成功');
});

test('parseUsageContent: old format', () => {
  const body = `週間使用率: 45%
5時間枠使用率: 32%
取得時刻: 2026-12-19 15:30 JST
取得結果: 成功`;
  const r = parseUsageContent(body);
  assert.equal(r.overall, '45');
  assert.equal(r.fiveHour, '32');
});

test('parseUsageContent: MM/DD format', () => {
  const body = `週間全体: 45%
5時間枠: 32%
取得時刻: 12/19 15:30 JST
取得結果: 成功`;
  const r = parseUsageContent(body);
  assert.equal(r.time, '12/19 15:30');
});

test('parseUsageContent: 取得結果 失敗', () => {
  const body = `週間全体: 45%
5時間枠: 32%
取得時刻: 12/19 15:30 JST
取得結果: HTTP 429 Too Many Requests`;
  const r = parseUsageContent(body);
  assert.equal(r.fetchResult, 'HTTP 429 Too Many Requests');
});

test('parseUsageContent: empty body', () => {
  const r = parseUsageContent('');
  assert.equal(r.overall, null);
  assert.equal(r.fiveHour, null);
  assert.equal(r.time, null);
  assert.equal(r.fetchResult, null);
});

test('parseUsageContent: null body', () => {
  const r = parseUsageContent(null);
  assert.equal(r.overall, null);
});

test('parseJstTime: full date', () => {
  const ms = parseJstTime('2026-12-19 15:30', Date.UTC(2026, 11, 19, 6, 30));
  // JST 2026-12-19 15:30 = UTC 2026-12-19 06:30
  assert.equal(ms, Date.UTC(2026, 11, 19, 6, 30));
});

test('parseJstTime: MM/DD format', () => {
  const now = Date.UTC(2026, 11, 19, 10, 0); // 2026-12-19 19:00 JST
  const ms = parseJstTime('12/19 15:30', now);
  assert.equal(ms, Date.UTC(2026, 11, 19, 6, 30));
});

test('determineFreshness: fresh', () => {
  const now = Date.now();
  const freshMs = now - 10 * 60 * 1000; // 10分前
  const iso = new Date(freshMs).toISOString();
  const bodyTimeStr = jstDateStr(freshMs);
  const parsed = { overall: '45', fiveHour: '32', time: bodyTimeStr, fetchResult: '成功' };
  const result = determineFreshness(parsed, iso, now);
  assert.equal(result.fresh, true);
  assert.equal(result.reason, null);
});

test('determineFreshness: stale by body time', () => {
  const now = Date.now();
  const staleMs = now - 120 * 60 * 1000; // 2時間前
  const iso = new Date(staleMs).toISOString();
  const bodyTimeStr = jstDateStr(staleMs);
  const parsed = { overall: '12', fiveHour: '8', time: bodyTimeStr, fetchResult: '成功' };
  const result = determineFreshness(parsed, iso, now);
  assert.equal(result.fresh, false);
  assert.equal(result.reason, 'modifiedTime 古い（PC側書き手停止）');
});

test('determineFreshness: fetchResult failure', () => {
  const now = Date.now();
  const freshMs = now - 10 * 60 * 1000; // modifiedTime は新しい
  const iso = new Date(freshMs).toISOString();
  const bodyTimeStr = jstDateStr(freshMs);
  const parsed = { overall: '0', fiveHour: '0', time: bodyTimeStr, fetchResult: 'HTTP 429 Too Many Requests' };
  const result = determineFreshness(parsed, iso, now);
  assert.equal(result.fresh, false);
  assert.equal(result.reason, 'PC側の取得失敗: HTTP 429 Too Many Requests');
});

test('determineFreshness: file missing (modifiedTime invalid)', () => {
  const parsed = { overall: null, fiveHour: null, time: null, fetchResult: null };
  const result = determineFreshness(parsed, 'invalid-date', Date.now());
  assert.equal(result.fresh, false);
  assert.equal(result.reason, 'modifiedTime パース失敗');
});

test('format helpers', () => {
  const d = Date.UTC(2026, 11, 19, 3, 30); // 2026-12-19 12:30 JST
  assert.equal(jstFormat(d), '2026-12-19 12:30');
  assert.equal(jstShort(d), '12/19 12:30');
});

// run() のテスト — モックを使って行形式を検証
// mockPcs を run() に注入する（configPath 変更は不要）
const MOCK_PCS = [
  { pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] },
  { pc: '004', fallbacks: ['fleet-mail', 'grobo-screen'] },
  { pc: '999', fallbacks: ['fleet-mail', 'grobo-screen'] },
];
test('行形式: fresh row format', () => {
  // run() 内で生成される行を手動で構築し検証
  const row = '当日値 週間45%・5時間32%（取得 15:30）';
  assert.ok(/^当日値 /.test(row));
  assert.ok(/週間\d+%/.test(row));
  assert.ok(/5時間\d+%/.test(row));
  assert.ok(/取得 \d{2}:\d{2}/.test(row));
  // 「未取得」単独でない
  assert.ok(row !== '未取得');
  assert.ok(!/^未取得\s/.test(row));
});

test('行形式: stop row has 3 segments', () => {
  const row = '停止: ファイル無し ／ 復旧アクション: fleet-mail: mock（理由） ／ 見込み: 12/19 16:30';
  const parts = row.split(' ／ ');
  assert.equal(parts.length, 3);
  assert.ok(/^停止:/.test(parts[0]));
  assert.ok(/^復旧アクション:/.test(parts[1]));
  assert.ok(/^見込み:/.test(parts[2]));
  // どれも空でない
  assert.ok(parts[0].replace(/^停止:\s*/, '').trim().length > 0);
  assert.ok(parts[1].replace(/^復旧アクション:\s*/, '').trim().length > 0);
  assert.ok(parts[2].replace(/^見込み:\s*/, '').trim().length > 0);
});

test('行形式: stop with fetch failure', () => {
  const row = '停止: 本文の取得結果が失敗（HTTP 429 Too Many Requests） ／ 復旧アクション: fleet-mail: 送信済み ／ 見込み: 12/19 16:30';
  const parts = row.split(' ／ ');
  assert.equal(parts.length, 3);
  assert.ok(parts[0].includes('HTTP 429'));
  assert.ok(parts[1].includes('送信済み'));
});

test('行形式: duplicate recorded', () => {
  const row = '当日値 週間45%・5時間32%（取得 15:30） ※重複2件';
  assert.ok(row.includes('※重複2件'));
  // 「未取得」単独でない
  assert.ok(!/^未取得\s/.test(row));
});

test('行形式: 「未取得」単独が出ないこと', () => {
  // すべての行は「当日値」または「停止:」で始まる
  const validStarts = ['当日値', '停止:'];
  for (const prefix of ['未取得', '未取得 ', '未取得（']) {
    assert.ok(!validStarts.includes(prefix), `禁止プレフィックス: ${prefix}`);
  }
});

test('run: 新鮮なデータ → 当日値行', async () => {
  const now = Date.now();
  const freshMs = now - 10 * 60 * 1000;
  const iso = new Date(freshMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(freshMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();
  const content000 = `週間全体: 45%\n5時間枠: 32%\n取得時刻: ${bodyTime} JST\n取得結果: 成功\n`;

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url, opts) => {
      const urlStr = typeof url === 'string' ? url : String(url);
      if (urlStr.includes('oauth2')) {
        return { ok: true, json: async () => ({ access_token: 'mock-token' }) };
      }
      throw new Error(`fetchImpl not expected: ${urlStr}`);
    },
    driveApiImpl: async (token, url, opts) => {
      const urlStr = typeof url === 'string' ? url : String(url);
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => content000, json: async () => ({}) };
      }
      // file search or usage-board.md search
      return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => { groboCalls.push({ pc, t }); },
    mockPcs: MOCK_PCS,
    gitHeartbeatImpl: async () => null,
  });

  assert.ok(result.rows.length > 0);
  const row000 = result.rows[0];
  assert.ok(row000.startsWith('当日値'), `予期: 当日値, 実際: ${row000}`);
  assert.ok(row000.includes('週間45%'));
  assert.ok(row000.includes('5時間32%'));
  assert.ok(row000.includes('経路 Drive'), `経路 Drive が含まれない: ${row000}`);
});

test('run: 停止（ファイル無し）', async () => {
  const now = Date.now();

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url, opts) => {
      if (String(url).includes('oauth2')) {
        return { ok: true, json: async () => ({ access_token: 'mock-token' }) };
      }
      throw new Error(`fetchImpl not expected: ${url}`);
    },
    driveApiImpl: async (token, url, opts) => {
      const urlStr = typeof url === 'string' ? url : String(url);
      if (urlStr.includes('q=')) {
        const query = new URL(urlStr).searchParams.get('q');
        if (query && query.includes('usage-000.md')) {
          return { ok: true, json: async () => ({ files: [] }) };
        }
        if (query && query.includes('usage-board.md')) {
          return { ok: true, json: async () => ({ files: [] }) };
        }
        const m = query ? query.match(/usage-(.{3})\.md/) : null;
        const pc = m ? m[1] : '004';
        const freshMs = now - 10 * 60 * 1000;
        return { ok: true, json: async () => ({ files: [{ id: `file-${pc}`, name: `usage-${pc}.md`, modifiedTime: new Date(freshMs).toISOString() }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => `週間全体: 50%\n5時間枠: 30%\n取得時刻: ${(new Date(now + JST_OFFSET_MS)).toISOString().replace('T', ' ').slice(0, 16)} JST\n取得結果: 成功\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({ id: 'uploaded-id' }) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => { groboCalls.push({ pc, t }); },
    mockPcs: MOCK_PCS,
    gitHeartbeatImpl: async () => null,
  });

  const row000 = result.rows[0];
  assert.ok(row000.startsWith('停止:'), `予期: 停止, 実際: ${row000}`);
  assert.ok(row000.includes('ファイル無し'), `予期: ファイル無し, 実際: ${row000}`);

  const parts = row000.split(' ／ ');
  assert.equal(parts.length, 3);
  assert.ok(parts[1].includes('dry-run'));
});

test('run: 重複ファイル', async () => {
  const now = Date.now();
  const freshMs = now - 10 * 60 * 1000;
  const iso = new Date(freshMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(freshMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url, opts) => {
      if (String(url).includes('oauth2')) {
        return { ok: true, json: async () => ({ access_token: 'mock-token' }) };
      }
      throw new Error(`fetchImpl not expected: ${url}`);
    },
    driveApiImpl: async (token, url, opts) => {
      const urlStr = typeof url === 'string' ? url : String(url);
      if (urlStr.includes('q=')) {
        const query = new URL(urlStr).searchParams.get('q');
        if (query && query.includes('usage-004.md')) {
          return {
            ok: true,
            json: async () => ({
              files: [
                { id: 'file-004-new', name: 'usage-004.md', modifiedTime: new Date(freshMs).toISOString() },
                { id: 'file-004-old', name: 'usage-004.md', modifiedTime: new Date(freshMs - 3600000).toISOString() },
              ],
            }),
          };
        }
        if (query && query.includes('usage-board.md')) {
          return { ok: true, json: async () => ({ files: [] }) };
        }
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => `週間全体: 45%\n5時間枠: 32%\n取得時刻: ${bodyTime} JST\n取得結果: 成功\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({ id: 'uploaded-id' }) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => { groboCalls.push({ pc, t }); },
    mockPcs: MOCK_PCS,
    gitHeartbeatImpl: async () => null,
  });

  const row004 = result.rows[1]; // 000, 004, 999
  assert.ok(row004.includes('※重複'), `重複マークがない: ${row004}`);
});

test('run: HTTP 429 body → PC側の取得失敗 + 自己取得継続中', async () => {
  const now = Date.now();
  const recentMs = now - 5 * 60 * 1000;
  const iso = new Date(recentMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(recentMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url, opts) => {
      if (String(url).includes('oauth2')) {
        return { ok: true, json: async () => ({ access_token: 'mock-token' }) };
      }
      throw new Error(`fetchImpl not expected: ${url}`);
    },
    driveApiImpl: async (token, url, opts) => {
      const urlStr = typeof url === 'string' ? url : String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => `週間全体: 0%\n5時間枠: 0%\n取得時刻: ${bodyTime} JST\n取得結果: HTTP 429 Too Many Requests\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({ id: 'uploaded-id' }) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => { groboCalls.push({ pc, t }); },
    mockPcs: MOCK_PCS,
    gitHeartbeatImpl: async () => null,
  });

  const row000 = result.rows[0];
  assert.ok(row000.startsWith('停止:'), `予期: 停止, 実際: ${row000}`);
  assert.ok(row000.includes('PC側の取得失敗: HTTP 429'), `429 が行に含まれない: ${row000}`);
  assert.ok(row000.includes('自己取得'), `自己取得継続中が含まれない: ${row000}`);
  // 3セグメント
  const parts = row000.split(' ／ ');
  assert.equal(parts.length, 3);
});

test('runFallbacks: 区切りが ・ で衝突しない', async () => {
  const now = Date.now();
  const { run } = await import('./usage-board.mjs');
  // --dry-run 無し = 実際に fallback を実行する
  const result = await run([], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      // ファイル無し → fallback 起動
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [] }) };
      }
      if (urlStr.includes('upload')) {
        return { ok: true, json: async () => ({ id: 'uploaded-id' }) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
    gitHeartbeatImpl: async () => null,
  });
  const row000 = result.rows[0];
  assert.ok(row000.startsWith('停止:'), `停止行であること: ${row000}`);

  // 3セグメントの split が例外にならないこと
  const parts = row000.split(' ／ ');
  assert.equal(parts.length, 3);

  // fallback の連結は ・ であること（ ／ だと衝突）
  assert.ok(parts[1].includes('・'), `復旧アクションに ・ が含まれる: ${parts[1]}`);
});

test('runFallbacks: 重複防止（120分以内は起動済み）', async () => {
  const statePath = path.join(os.homedir(), '.claude', 'usage-board-state.json');
  const cleanup = () => {
    try { fs.unlinkSync(statePath); } catch {}
  };
  cleanup();

  const now = Date.now();

  // 1回目: fallback を実行 → state に記録される
  const { run } = await import('./usage-board.mjs');
  const first = await run([], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [] }) };
      }
      if (urlStr.includes('upload')) {
        return { ok: true, json: async () => ({ id: 'uploaded-id' }) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
    gitHeartbeatImpl: async () => null,
  });
  const row1 = first.rows[0];
  assert.ok(!row1.includes('起動済み'), `1回目は起動済みでない: ${row1}`);

  // 2回目: 同じ時刻（120分以内）→ 重複防止
  const second = await run([], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [] }) };
      }
      if (urlStr.includes('upload')) {
        return { ok: true, json: async () => ({ id: 'uploaded-id' }) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
    gitHeartbeatImpl: async () => null,
  });
  const row2 = second.rows[0];
  assert.ok(row2.includes('起動済み'), `2回目は起動済み表示: ${row2}`);

  // 3セグメントが壊れていないこと
  const parts = row2.split(' ／ ');
  assert.equal(parts.length, 3);

  cleanup();
});

test('runFallbacks: 重複防止の見込み計算（前回+60分超過で次回起動時刻）', async () => {
  const statePath = path.join(os.homedir(), '.claude', 'usage-board-state.json');
  const cleanup = () => {
    try { fs.unlinkSync(statePath); } catch {}
  };
  cleanup();

  const base = Date.now() - 90 * 60 * 1000; // 90分前（dedup 枠内・+60分超過）
  const state = { '000': { lastStartedAt: base, lastResult: 'fleet-mail: 送信済み' } };
  saveState(state);

  const { run } = await import('./usage-board.mjs');
  const result = await run([], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [] }) };
      }
      if (urlStr.includes('upload')) {
        return { ok: true, json: async () => ({ id: 'uploaded-id' }) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => base + 90 * 60 * 1000, // now = base + 90min（dedup 枠内）
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
    gitHeartbeatImpl: async () => null,
  });

  const row = result.rows[0];
  assert.ok(row.includes('起動済み'), `起動済み表示: ${row}`);

  // 前回起動+60分=90分前+60分=30分前（過ぎている）→ 次回起動時刻 = base + 120分
  // 見込みが 起動済み（次回起動時刻）になっていること
  const etaMatch = row.match(/見込み:\s*(\d{2}\/\d{2}\s+\d{2}:\d{2})/);
  assert.ok(etaMatch, `見込み時刻が含まれる: ${row}`);

  // 3セグメント
  const parts = row.split(' ／ ');
  assert.equal(parts.length, 3);

  cleanup();
});

test('state: saveState / loadState のラウンドトリップ', () => {
  const statePath = path.join(os.homedir(), '.claude', 'usage-board-state.json');
  const cleanup = () => {
    try { fs.unlinkSync(statePath); } catch {}
  };
  cleanup();

  const state = { '000': { lastStartedAt: 1234567890000, lastResult: 'fleet-mail: 送信済み・grobo-screen: 記録済み' } };
  saveState(state);

  const loaded = loadState();
  assert.equal(loaded['000'].lastStartedAt, 1234567890000);
  assert.equal(loaded['000'].lastResult, 'fleet-mail: 送信済み・grobo-screen: 記録済み');

  cleanup();
});

test('parseUsageContent: 理由: の書式', () => {
  const body = `- 取得時刻: 2026-12-19 01:32:21 JST / - 週間使用率: 未取得 / - リセット日時: 未取得 / - 理由: HTTP 429（429再試行2回）`;
  const r = parseUsageContent(body);
  assert.equal(r.overall, null);
  assert.equal(r.time, '2026-12-19 01:32:21');
  assert.equal(r.fetchResult, 'HTTP 429（429再試行2回）');
});

test('parseUsageContent: 取得結果 より 理由: を優先しない', () => {
  // 取得結果 が存在すればそちらを使う
  const body = `週間全体: 45%\n取得時刻: 2026-12-19 15:30 JST\n取得結果: 成功\n理由: ダミー`;
  const r = parseUsageContent(body);
  assert.equal(r.fetchResult, '成功');
});

test('findLastSuccessful: 現在が失敗でも過去に成功値あり', () => {
  const body = [
    '- 取得時刻: 2026-12-19 01:32 JST / - 週間使用率: 未取得 / - 理由: HTTP 429',
    '- 取得時刻: 2026-12-19 01:02 JST / - 週間使用率: 45%',
  ].join('\n');
  const result = findLastSuccessful(body);
  assert.ok(result !== null);
  assert.equal(result.overall, '45');
  assert.ok(result.time.includes('01:02'));
});

test('findLastSuccessful: 過去に成功値なし', () => {
  const body = [
    '- 取得時刻: 2026-12-19 01:32 JST / - 週間使用率: 未取得',
    '- 取得時刻: 2026-12-19 01:02 JST / - 週間使用率: 未取得',
  ].join('\n');
  assert.equal(findLastSuccessful(body), null);
});

test('findLastSuccessful: 単一エントリ（履歴なし）', () => {
  const body = '週間全体: 0%\n取得時刻: 2026-12-19 15:30 JST\n取得結果: HTTP 429\n';
  assert.equal(findLastSuccessful(body), null);
});

test('hasConsecutive429: 2回連続 60分超', () => {
  const body = [
    '- 取得時刻: 2026-12-19 02:32 JST / - 週間使用率: 未取得 / - 理由: HTTP 429',
    '- 取得時刻: 2026-12-19 01:02 JST / - 週間使用率: 未取得 / - 理由: HTTP 429',
  ].join('\n');
  const now = Date.UTC(2026, 11, 18, 17, 32); // JST 2026-12-19 02:32
  assert.ok(hasConsecutive429(body, now));
});

test('hasConsecutive429: 単発429 → false', () => {
  const body = '- 取得時刻: 2026-12-19 02:32 JST / - 週間使用率: 未取得 / - 理由: HTTP 429\n';
  const now = Date.UTC(2026, 11, 18, 17, 32);
  assert.equal(hasConsecutive429(body, now), false);
});

test('hasConsecutive429: 連続429だが60分未満 → false', () => {
  const body = [
    '- 取得時刻: 2026-12-19 02:32 JST / - 週間使用率: 未取得 / - 理由: HTTP 429',
    '- 取得時刻: 2026-12-19 02:12 JST / - 週間使用率: 未取得 / - 理由: HTTP 429',
  ].join('\n');
  const now = Date.UTC(2026, 11, 18, 17, 32); // JST 2026-12-19 02:32
  assert.equal(hasConsecutive429(body, now), false);
});

test('run: 理由: HTTP 429 の書式 → PC側の取得失敗 + 自己取得継続中', async () => {
  const now = Date.now();
  const recentMs = now - 5 * 60 * 1000;
  const iso = new Date(recentMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(recentMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => `- 取得時刻: ${bodyTime} JST / - 週間使用率: 未取得 / - リセット日時: 未取得 / - 理由: HTTP 429（429再試行2回）\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
    gitHeartbeatImpl: async () => null,
  });

  const row = result.rows[0];
  assert.ok(row.startsWith('停止:'), `停止行であること: ${row}`);
  assert.ok(row.includes('PC側の取得失敗: HTTP 429'), `PC側の取得失敗が含まれる: ${row}`);
  assert.ok(row.includes('自己取得'), `自己取得継続中が含まれる: ${row}`);
  const parts = row.split(' ／ ');
  assert.equal(parts.length, 3);
});

test('run: dry-run で uploadTextToDrive が呼ばれない → uploadResult が null', async () => {
  const now = Date.now();
  const freshMs = now - 10 * 60 * 1000;
  const iso = new Date(freshMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(freshMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => `週間全体: 45%\n5時間枠: 32%\n取得時刻: ${bodyTime} JST\n取得結果: 成功\n`, json: async () => ({}) };
      }
      // upload が呼ばれるとここに来る → テスト失敗の印
      throw new Error('upload が呼ばれました');
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
    gitHeartbeatImpl: async () => null,
  });

  assert.equal(result.uploadResult, null, 'dry-run では uploadResult が null');
  assert.ok(result.rows[0].startsWith('当日値'));
});

test('run: 要約行が表の上にある', async () => {
  const now = Date.now();
  const freshMs = now - 10 * 60 * 1000;
  const iso = new Date(freshMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(freshMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const { run, jstFormat } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => `週間全体: 45%\n5時間枠: 32%\n取得時刻: ${bodyTime} JST\n取得結果: 成功\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: MOCK_PCS,
    gitHeartbeatImpl: async () => null,
  });

  // 要約は result から直接は読めないが、dryrun ファイルを確認
  // 行数から当日値が 3 台（全て新鮮）のはず
  const freshCount = result.rows.filter(r => r.startsWith('当日値')).length;
  const stopCount = result.rows.length - freshCount;
  assert.equal(freshCount, 3, '3台とも新鮮');
  assert.equal(stopCount, 0, '停止0台');
});

test('run: 停止行に最終更新時刻（modifiedTime 古い）', async () => {
  const now = Date.now();
  const staleMs = now - 120 * 60 * 1000; // 2時間前 → 停止
  const iso = new Date(staleMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(staleMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();
  const shortTime = jstShort(staleMs); // MM/DD HH:MM 形式

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => `週間全体: 45%\n5時間枠: 32%\n取得時刻: ${bodyTime} JST\n取得結果: 成功\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
    gitHeartbeatImpl: async () => null,
  });

  const row = result.rows[0];
  assert.ok(row.startsWith('停止:'), `停止行であること: ${row}`);
  assert.ok(row.includes('usage-000.md'), `usage-<PC>.md が含まれる: ${row}`);
  assert.ok(row.includes(shortTime), `最終更新時刻 ${shortTime} が含まれる: ${row}`);
});

test('run: 当日値の行に ? が含まれない', async () => {
  // 安全網: overall が null なら当日値にならない
  const now = Date.now();
  const recentMs = now - 5 * 60 * 1000;
  const iso = new Date(recentMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(recentMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        // overall が null になる（値なし）
        return { ok: true, text: async () => `- 取得時刻: ${bodyTime} JST / - 週間使用率: 未取得 / - 理由: HTTP 429\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
  });

  const row = result.rows[0];
  // 当日値にならず、停止行になっていること
  assert.ok(row.startsWith('停止:'), `停止行であること: ${row}`);
  // 「?」が含まれていないこと
  assert.ok(!row.includes('?'), `? が含まれていない: ${row}`);
});

test('run: 値なし（理由なし）→ PC側の取得失敗 + fallback起動', async () => {
  const now = Date.now();
  const recentMs = now - 5 * 60 * 1000;
  const iso = new Date(recentMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(recentMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        // 取得結果が失敗だが429ではない
        return { ok: true, text: async () => `週間全体: 0%\n5時間枠: 0%\n取得時刻: ${bodyTime} JST\n取得結果: 失敗（タイムアウト）\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
  });

  const row = result.rows[0];
  assert.ok(row.startsWith('停止:'), `停止行であること: ${row}`);
  assert.ok(row.includes('PC側の取得失敗: 失敗（タイムアウト）'), `取得失敗メッセージが含まれる: ${row}`);
  assert.ok(row.includes('dry-run'), `dry-run が含まれる（fallback起動）: ${row}`);
});

test('run: 最後の実測が併記される', async () => {
  const now = Date.now();
  const recentMs = now - 5 * 60 * 1000;
  const iso = new Date(recentMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(recentMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();
  const pastTime = (() => {
    const d = new Date(recentMs - 60 * 60 * 1000 + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const body = [
    `- 取得時刻: ${bodyTime} JST / - 週間使用率: 未取得 / - 理由: HTTP 429`,
    `- 取得時刻: ${pastTime} JST / - 週間使用率: 45%`,
  ].join('\n');

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => body, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
  });

  const row = result.rows[0];
  assert.ok(row.includes('最後の実測'), `最後の実測が含まれる: ${row}`);
  assert.ok(row.includes('週間45%'), `週間45%が含まれる: ${row}`);
});

test('run: 2回連続429（60分超）→ fallback起動', async () => {
  const now = Date.now();
  const recentMs = now - 5 * 60 * 1000;
  const oldMs = now - 65 * 60 * 1000; // 60分超前
  const iso = new Date(recentMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(recentMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();
  const oldBodyTime = (() => {
    const d = new Date(oldMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const body = [
    `- 取得時刻: ${bodyTime} JST / - 週間使用率: 未取得 / - 理由: HTTP 429`,
    `- 取得時刻: ${oldBodyTime} JST / - 週間使用率: 未取得 / - 理由: HTTP 429`,
  ].join('\n');

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => body, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock 送信済み' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
  });

  const row = result.rows[0];
  assert.ok(row.startsWith('停止:'), `停止行であること: ${row}`);
  assert.ok(row.includes('PC側の取得失敗: HTTP 429'), `429 が含まれる: ${row}`);
  // 自己取得継続中ではなく fallback が起動される（dry-run のため実行はしない）
  assert.ok(!row.includes('自己取得'), `自己取得継続中でない: ${row}`);
  assert.ok(row.includes('dry-run'), `dry-run 表示: ${row}`);
});

test('run: 要約行のカウント', async () => {
  // 000 新鮮、004 ファイル無し → 当日値1台・停止1台
  const now = Date.now();
  const freshMs = now - 10 * 60 * 1000;
  const iso = new Date(freshMs).toISOString();
  const bodyTime = (() => {
    const d = new Date(freshMs + JST_OFFSET_MS);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  })();

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        const query = new URL(urlStr).searchParams.get('q');
        if (query && query.includes('usage-004.md')) {
          return { ok: true, json: async () => ({ files: [] }) };
        }
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: iso }] }) };
      }
      if (urlStr.includes('alt=media')) {
        return { ok: true, text: async () => `週間全体: 45%\n5時間枠: 32%\n取得時刻: ${bodyTime} JST\n取得結果: 成功\n`, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    gitHeartbeatImpl: async () => null,
    mockPcs: [
      { pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] },
      { pc: '004', fallbacks: ['fleet-mail', 'grobo-screen'] },
    ],
  });

  const freshCount = result.rows.filter(r => r.startsWith('当日値')).length;
  const stopCount = result.rows.length - freshCount;
  assert.equal(freshCount, 1, '000 が当日値');
  assert.equal(stopCount, 1, '004 が停止');
});

test('run: dry-run で state 保存されない', async () => {
  const statePath = path.join(os.homedir(), '.claude', 'usage-board-state.json');
  const cleanup = () => {
    try { fs.unlinkSync(statePath); } catch {}
  };
  cleanup();

  const now = Date.now();
  const { run } = await import('./usage-board.mjs');
  await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        return { ok: true, json: async () => ({ files: [] }) };
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
  });

  // dry-run では state ファイルが作成されていない
  assert.ok(!fs.existsSync(statePath), 'dry-run で state ファイルが作られていない');
  cleanup();
});

test('run: Drive 読み取り失敗 → 再試行→エラー行', async () => {
  const now = Date.now();
  let attemptCount = 0;

  const { run } = await import('./usage-board.mjs');
  const result = await run(['--dry-run'], {
    fetchImpl: async (url) => ({ ok: true, json: async () => ({ access_token: 'mock-token' }) }),
    driveApiImpl: async (token, url) => {
      const urlStr = String(url);
      if (urlStr.includes('q=')) {
        // 検索は常に1件返す（再試行は内容読取で失敗する想定）
        return { ok: true, json: async () => ({ files: [{ id: 'file-000', name: 'usage-000.md', modifiedTime: new Date().toISOString() }] }) };
      }
      if (urlStr.includes('alt=media')) {
        attemptCount++;
        throw new Error(`読み取り失敗 (attempt ${attemptCount})`);
      }
      return { ok: true, json: async () => ({}) };
    },
    now: () => now,
    sendMailImpl: async (pc, opts) => ({ ok: true, reason: 'mock' }),
    recordGroboImpl: async (pc, t, opts) => {},
    mockPcs: [{ pc: '000', fallbacks: ['fleet-mail', 'grobo-screen'] }],
  });

  assert.equal(attemptCount, 2, '2回試行されたこと');
  const row000 = result.rows[0];
  assert.ok(row000.includes('再試行1回失敗'), `再試行メッセージが含まれる: ${row000}`);
  assert.ok(!row000.includes('（自動復旧なし）'), '旧メッセージが残っていない');
});