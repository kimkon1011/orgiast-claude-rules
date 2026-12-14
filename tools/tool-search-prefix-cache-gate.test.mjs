import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REQUIRED_BOOTH_TOOLS,
  assertToolAvailable,
  searchDeferredTools,
  validateToolPrefixManifest,
} from './tool-search-prefix-cache-gate.mjs';

function validManifest() {
  return {
    compactionEpoch: 0,
    coreTools: [...REQUIRED_BOOTH_TOOLS, 'tool.search'],
    deferredTools: ['drive.search', 'calendar.read', 'vendor.catalog'],
    sessionDeclarations: [
      [...REQUIRED_BOOTH_TOOLS, 'tool.search'],
      [...REQUIRED_BOOTH_TOOLS, 'tool.search'],
    ],
  };
}

test('accepts byte-identical tool declarations within one compaction epoch', () => {
  const result = validateToolPrefixManifest(validManifest());
  assert.equal(result.ok, true);
  assert.equal(result.coreToolCount, 4);
});

test('rejects even a one-byte tool declaration change within the epoch', () => {
  const manifest = validManifest();
  manifest.sessionDeclarations[1][0] = 'booth.Estimate';
  const result = validateToolPrefixManifest(manifest);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /changed inside compaction epoch/);
});

test('requires estimate, drawing, and materials tools in the fixed prefix', () => {
  const manifest = validManifest();
  manifest.coreTools = ['tool.search'];
  manifest.sessionDeclarations = [['tool.search']];
  const result = validateToolPrefixManifest(manifest);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /booth\.estimate/);
});

test('rejects core/deferred overlap and duplicate core declarations', () => {
  const manifest = validManifest();
  manifest.coreTools.push('booth.estimate');
  manifest.deferredTools.push('booth.drawing');
  manifest.sessionDeclarations = [manifest.coreTools.slice()];
  const result = validateToolPrefixManifest(manifest);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /duplicate core tools/);
  assert.match(result.errors.join('\n'), /both core and deferred/);
});

test('search returns only matching deferred tools in deterministic order', () => {
  const manifest = validManifest();
  assert.deepEqual(searchDeferredTools(manifest, 'vendor catalog'), ['vendor.catalog']);
  assert.deepEqual(searchDeferredTools(manifest, 'missing'), []);
});

test('known deferred tools use search while mid-session MCP additions are blocked', () => {
  const manifest = validManifest();
  assert.deepEqual(assertToolAvailable(manifest, 'booth.drawing'), { mode: 'inline', tool: 'booth.drawing' });
  assert.deepEqual(assertToolAvailable(manifest, 'drive.search'), { mode: 'tool-search', tool: 'drive.search' });
  assert.throws(() => assertToolAvailable(manifest, 'new-mcp.magic'), /mid-session MCP addition blocked/);
});

