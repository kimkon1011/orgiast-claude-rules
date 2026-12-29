import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSheetsClient } from './lib/sheets-dwd.mjs';
import { classifySheetError, loadLocalStore, main, rowToValues, saveLocalStore } from './followup-ledger.mjs';

function fixture({ lost, foreign, failLookup = false } = {}) {
  const state = { creates: 0, writes: 0, deletes: 0, waits: [], lock: null };
  const client = createSheetsClient({
    getToken: async () => 'mock', hostname: 'pc-test', maxRetries: 0,
    sleep: async ms => state.waits.push(ms),
    fetchImpl: async (url, options) => {
      if (url.includes('fields=developerMetadata')) {
        if (failLookup) throw Error('lookup failed');
        return Response.json({ developerMetadata: state.lock ? [state.lock] : [] });
      }
      if (url.includes('fields=')) return Response.json({ sheets: [
        { properties: { sheetId: 7, title: 'history', gridProperties: { rowCount: 1 } } },
      ] });
      if (url.includes('/values/')) return Response.json({ values: state.writes ? [['event']] : [] });
      const { requests } = JSON.parse(options.body);
      const create = requests[0].createDeveloperMetadata?.developerMetadata;
      if (create) {
        if (++state.creates === 1 && foreign) state.lock = { ...create, metadataValue: foreign };
        if (state.lock) return new Response(null, { status: 400 });
        state.lock = create;
        if (lost === 'network') throw Error('response lost');
        if (lost === 'duplicate') return new Response(null, { status: 400 });
        return Response.json({ replies: [{ createDeveloperMetadata: { developerMetadata: create } }] });
      }
      const lookup = requests.at(-1).deleteDeveloperMetadata.dataFilter.developerMetadataLookup;
      const deleted = state.lock && Object.entries(lookup).every(([k,v]) => state.lock[k] === v) ? [state.lock] : [];
      if (requests.some(r => r.updateCells)) state.writes++;
      else state.deletes++;
      if (deleted.length) state.lock = null;
      return Response.json({ replies: [{ deleteDeveloperMetadata: { deletedDeveloperMetadata: deleted } }] });
    },
  });
  return { state, append: () => client.append('mock', 'history!A:G', [['event']]) };
}

for (const lost of ['network', 'duplicate']) {
  test('lost create response adopts the exact owner and writes once (' + lost + ')', async () => {
    const { state, append } = fixture({ lost });
    await append();
    assert.equal(state.creates, 1);
    assert.equal(state.writes, 1);
    assert.equal(state.lock, null);
  });
}

test('failed reconciliation cleans up the uncertain create without writing', async () => {
  const { state, append } = fixture({ lost: 'duplicate', failLookup: true });
  await assert.rejects(append, /lookup failed/);
  assert.equal(state.lock, null);
  assert.equal(state.writes, 0);
});

test('two-field legacy lock stays intact and reports the remaining lease', async t => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const at = new Date(now - 90000).toISOString();
  const foreign = at + '|private-nonce';
  const { state, append } = fixture({ foreign });
  await assert.rejects(append, e => {
    const failure = classifySheetError(e, { spreadsheetId: 'mock' }, {});
    assert.equal(failure.category, '追記ロック競合');
    assert.ok(failure.message.includes('PC=? 取得=' + at + ' 残り=510秒 9分後に再実行'));
    assert.doesNotMatch(failure.message, /private-nonce/);
    return true;
  });
  assert.equal(state.waits.length, 5);
  assert.equal(state.deletes + state.writes, 0);
  assert.equal(state.lock.metadataValue, foreign);
});

test('expired timestamp with unreadable owner is reclaimed exactly once', async () => {
  const { state, append } = fixture({ foreign: new Date(Date.now() - 601000).toISOString() + '|nonce|host|bad-pid' });
  await append();
  assert.equal(state.deletes, 1);
  assert.equal(state.writes, 1);
  assert.equal(state.lock, null);
});

test('sync retries only missing events despite unrelated duplicates and blank IDs', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-sync-'));
  const old = process.env.FOLLOWUP_LEDGER_HOME;
  process.env.FOLLOWUP_LEDGER_HOME = dir;
  t.after(() => {
    if (old === undefined) delete process.env.FOLLOWUP_LEDGER_HOME;
    else process.env.FOLLOWUP_LEDGER_HOME = old;
    rmSync(dir, { recursive: true, force: true });
  });
  const row = { id: 'pending', to: 'a', task: 'work', dueAt: '2026-12-26T18:00:00+09:00', _pendingSheet: true };
  const event = { at: '2026-12-23T17:00:00+09:00', id: row.id, status: '依頼中', pc: '000', reason: 'add', ai: 'test', messageId: '', _pendingSheet: true };
  saveLocalStore({ items: [row], history: [event, event] });
  const ledger = [['', '', 'partial'], ['', '', 'partial'], ...['one', 'two'].map(id => rowToValues({ id, to: 'b', task: 'old' }))];
  const history = [[event.at, row.id, event.status, 'different', '', event.pc, event.ai]];
  const ctx = { config: { spreadsheetId: 'mock' }, sheets: {
    get: async (_, range) => structuredClone(range.includes('ledger') ? ledger : history),
    append: async (_, range, rows) => {
      if (range.includes('ledger')) ledger.push(...rows);
      else { history.push(...rows); throw Error('response lost'); }
    },
  } };
  assert.equal(await main(['sync'], ctx), 3);
  assert.equal(loadLocalStore().pendingSync, true);
  assert.equal(await main(['sync'], ctx), 0);
  assert.equal(loadLocalStore().pendingSync, false);
  assert.equal(ledger.length, 5);
  assert.equal(history.length, 2);
  assert.equal(history[1][3], 'add');
});

test('sync holds blank-ID events locally and rechecks only the history tail', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-held-'));
  const old = process.env.FOLLOWUP_LEDGER_HOME;
  process.env.FOLLOWUP_LEDGER_HOME = dir;
  t.after(() => {
    if (old === undefined) delete process.env.FOLLOWUP_LEDGER_HOME;
    else process.env.FOLLOWUP_LEDGER_HOME = old;
    rmSync(dir, { recursive: true, force: true });
  });
  const event = { at: '2026-12-23T17:00:00+09:00', id: 'valid', status: '依頼中', pc: '000', reason: 'add', ai: 'test', messageId: '', _pendingSheet: true };
  saveLocalStore({ items: [], history: [event, { ...event, id: '' }] });
  const ranges = [], writes = [];
  const ctx = { config: { spreadsheetId: 'mock' }, sheets: {
    get: async (_, range) => {
      if (range.includes('ledger')) return [];
      ranges.push(range);
      return [['earlier'], ['last']];
    },
    append: async (_, range, rows) => writes.push(...rows),
  } };
  assert.equal(await main(['sync'], ctx), 3);
  assert.deepEqual(ranges, ["'history'!A2:G", "'history'!A3:G"]);
  assert.deepEqual(writes.map(r => r[1]), ['valid']);
  assert.deepEqual(loadLocalStore().history.filter(h => h._pendingSheet).map(h => h.id), ['']);
});
