import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { compressWithDiff, getCacheStats, clearCache, getHash, handleMcpRequest } from './x0169-terse-mcp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(__dirname, 'x0169-terse-mcp.mjs');

// ── Compression tests ────────────────────────────────────────────

test('short text is not compressed', () => {
  const result = compressWithDiff('短い', { enableDiff: false });
  assert.equal(result.text, '短い');
  assert.equal(result.cache_hit, false);
});

test('repeated lines are collapsed', () => {
  const input = Array.from({ length: 20 }, () => '同じ行').join('\n');
  const result = compressWithDiff(input, { enableDiff: false });
  assert.ok(result.text.includes('identical lines'));
  assert.ok(result.ratio < 0.5);
});

test('large JSON array is collapsed', () => {
  const items = Array.from({ length: 100 }, (_, i) => ({ id: i, name: `item-${i}` }));
  const input = JSON.stringify(items, null, 2);
  const result = compressWithDiff(input, { enableDiff: false });
  assert.ok(result.text.includes('array elements collapsed'));
  assert.ok(result.ratio < 0.5);
});

test('large object with many keys is collapsed', () => {
  const obj = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`key-${i}`, `value-${i}`]));
  const input = JSON.stringify(obj, null, 2);
  const result = compressWithDiff(input, { enableDiff: false });
  assert.ok(result.text.includes('keys collapsed'));
  assert.ok(result.ratio < 0.5);
});

test('compression ratio is accurate', () => {
  const input = Array.from({ length: 20 }, () => '同じ行').join('\n');
  const result = compressWithDiff(input, { enableDiff: false });
  assert.ok(typeof result.ratio === 'number');
  assert.ok(result.ratio > 0 && result.ratio <= 1);
});

test('tokens are estimated', () => {
  const input = 'Hello, world! This is a test.';
  const result = compressWithDiff(input, { enableDiff: false });
  assert.ok(Number.isInteger(result.original_tokens));
  assert.ok(Number.isInteger(result.compressed_tokens));
});

test('already compressed text is skipped', () => {
  const input = `head\n[[+ 10 identical lines]]\ntail`;
  const result = compressWithDiff(input, { enableDiff: false });
  // Should not re-compress already compressed text
  assert.ok(result.text.includes('identical lines'));
});

// ── Cache / diff tests ───────────────────────────────────────────

test('cache returns hash on second identical call', () => {
  clearCache();
  const input = Array.from({ length: 20 }, () => '重複テスト行').join('\n');

  const first = compressWithDiff(input, { enableDiff: true });
  assert.equal(first.cache_hit, false);
  assert.ok(first.hash);

  const second = compressWithDiff(input, { enableDiff: true });
  assert.equal(second.cache_hit, true);
  assert.equal(second.hash, first.hash);
  assert.equal(second.text, first.text);
});

test('cache stats report correctly', () => {
  clearCache();
  const input = 'キャッシュ統計テスト';
  compressWithDiff(input, { enableDiff: true });
  compressWithDiff(input, { enableDiff: true });

  const stats = getCacheStats();
  assert.equal(stats.entries, 1);
  assert.equal(stats.hit_count, 1);
  assert.equal(stats.miss_count, 1);
  assert.equal(stats.max_entries, 100);
});

test('cache clear resets everything', () => {
  clearCache(); // reset first
  const input = 'クリアテスト';
  compressWithDiff(input, { enableDiff: true });

  const cleared = clearCache();
  assert.ok(cleared.entries_before >= 1);
  assert.equal(cleared.cleared, true);

  const stats = getCacheStats();
  assert.equal(stats.entries, 0);
  assert.equal(stats.hit_count, 0);
  assert.equal(stats.miss_count, 0);
});

test('cache is bounded at MAX_CACHE', () => {
  clearCache();
  // Insert more than MAX_CACHE entries
  for (let i = 0; i < 110; i++) {
    compressWithDiff(`unique-content-${i}-${'x'.repeat(100)}`, { enableDiff: true });
  }
  const stats = getCacheStats();
  assert.ok(stats.entries <= 100);
});

test('disable diff skips cache', () => {
  clearCache();
  const input = 'diff無効テスト';
  const first = compressWithDiff(input, { enableDiff: false });
  assert.equal(first.cache_hit, false);

  const second = compressWithDiff(input, { enableDiff: false });
  assert.equal(second.cache_hit, false); // cache disabled, so no hit
});

// ── MCP Protocol tests ──────────────────────────────────────────

test('MCP: initialize returns capabilities', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test' } },
  });
  assert.ok(response);
  assert.equal(response.id, 1);
  assert.ok(response.result.capabilities.tools);
  assert.equal(response.result.serverInfo.name, 'terse-mcp');
});

test('MCP: notifications/initialized returns null (no response)', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: null,
    method: 'notifications/initialized',
  });
  assert.equal(response, null);
});

test('MCP: tools/list returns 3 tools', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
    params: {},
  });
  assert.ok(response);
  assert.equal(response.result.tools.length, 3);
  const names = response.result.tools.map(t => t.name);
  assert.ok(names.includes('compress'));
  assert.ok(names.includes('cache_stats'));
  assert.ok(names.includes('cache_clear'));
});

test('MCP: tools/call compress returns compressed text', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'compress',
      arguments: { text: Array.from({ length: 20 }, () => 'test').join('\n') },
    },
  });
  assert.ok(response);
  const content = response.result.content[0].text;
  const parsed = JSON.parse(content);
  assert.ok(parsed.text.includes('identical lines'));
  assert.ok(typeof parsed.ratio === 'number');
});

test('MCP: tools/call cache_stats returns stats', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'cache_stats', arguments: {} },
  });
  assert.ok(response);
  const content = response.result.content[0].text;
  const parsed = JSON.parse(content);
  assert.ok(typeof parsed.entries === 'number');
  assert.ok(typeof parsed.hit_count === 'number');
});

test('MCP: tools/call cache_clear clears cache', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'cache_clear', arguments: {} },
  });
  assert.ok(response);
  const content = response.result.content[0].text;
  const parsed = JSON.parse(content);
  assert.equal(parsed.cleared, true);
  assert.ok(typeof parsed.entries_before === 'number');
});

test('MCP: tools/call unknown tool returns error', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'nonexistent', arguments: {} },
  });
  assert.ok(response);
  assert.equal(response.result.isError, true);
});

test('MCP: tools/call compress without text returns error', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: { name: 'compress', arguments: {} },
  });
  assert.ok(response);
  assert.equal(response.result.isError, true);
});

test('MCP: unknown method returns error', async () => {
  const response = await handleMcpRequest({
    jsonrpc: '2.0',
    id: 8,
    method: 'unknown_method',
  });
  assert.ok(response);
  assert.ok(response.error);
  assert.equal(response.error.code, -32601);
});

// ── Subprocess MCP test ─────────────────────────────────────────

test('MCP server subprocess handles initialize sequence', async () => {
  const proc = spawn('node', [SERVER, '--mcp'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 5000,
  });

  const stdoutChunks = [];

  proc.stdout.on('data', (data) => {
    stdoutChunks.push(data.toString());
  });

  // Wait for server ready (stderr)
  await new Promise(resolve => setTimeout(resolve, 300));

  // Send initialize
  proc.stdin.write(JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test' } },
  }) + '\n');

  await new Promise(resolve => setTimeout(resolve, 300));

  // Send tools/list
  proc.stdin.write(JSON.stringify({
    jsonrpc: '2.0', id: 2, method: 'tools/list', params: {},
  }) + '\n');

  await new Promise(resolve => setTimeout(resolve, 500));

  proc.stdin.end();

  const output = stdoutChunks.join('');
  // Should have JSON-RPC responses with id fields
  const lines = output.trim().split('\n').filter(Boolean);
  assert.ok(lines.length >= 2, `Expected >=2 responses, got ${lines.length}: ${output}`);
  const parsed = lines.map(l => JSON.parse(l));
  const ids = parsed.map(r => r.id);
  assert.ok(ids.includes(1), `Expected id=1 in responses: ${JSON.stringify(ids)}`);
  assert.ok(ids.includes(2), `Expected id=2 in responses: ${JSON.stringify(ids)}`);
  // Second response should be tools/list with compress tool
  const toolsResp = parsed.find(r => r.id === 2);
  const toolNames = toolsResp?.result?.tools?.map(t => t.name) || [];
  assert.ok(toolNames.includes('compress'), `Expected compress in tools: ${JSON.stringify(toolNames)}`);

  proc.kill();
});

// ── CLI mode test ────────────────────────────────────────────────

test('CLI mode --text argument works', async () => {
  const proc = spawn('node', [SERVER, '--cli', '--text', JSON.stringify({ test: 'data' })], {
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 5000,
  });

  const stdout = [];
  proc.stdout.on('data', (data) => stdout.push(data.toString()));

  await new Promise(resolve => setTimeout(resolve, 1000));

  const output = stdout.join('');
  const parsed = JSON.parse(output);
  assert.ok(parsed.text);
  assert.ok(typeof parsed.ratio === 'number');
  assert.ok(typeof parsed.original_tokens === 'number');

  proc.kill();
});