#!/usr/bin/env node
/**
 * Tool Search / fixed-prefix gate (AI news proposal X-0081).
 *
 * Keeps core booth tools byte-stable for a compaction window and forces all
 * optional tools through deferred search. This module performs no LLM/API call.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED_BOOTH_TOOLS = Object.freeze([
  'booth.estimate',
  'booth.drawing',
  'booth.materials',
]);

function duplicates(items) {
  return [...new Set(items.filter((item, index) => items.indexOf(item) !== index))];
}

export function validateToolPrefixManifest(manifest) {
  const errors = [];
  const coreTools = manifest?.coreTools ?? [];
  const deferredTools = manifest?.deferredTools ?? [];
  const sessionDeclarations = manifest?.sessionDeclarations ?? [];

  if (!Number.isInteger(manifest?.compactionEpoch) || manifest.compactionEpoch < 0) {
    errors.push('compactionEpoch must be a non-negative integer');
  }
  if (!Array.isArray(coreTools) || coreTools.some(tool => typeof tool !== 'string')) {
    errors.push('coreTools must be an array of tool names');
  }
  if (!Array.isArray(deferredTools) || deferredTools.some(tool => typeof tool !== 'string')) {
    errors.push('deferredTools must be an array of tool names');
  }
  if (!Array.isArray(sessionDeclarations) || sessionDeclarations.length === 0) {
    errors.push('sessionDeclarations must contain at least one request snapshot');
  }

  const missing = REQUIRED_BOOTH_TOOLS.filter(tool => !coreTools.includes(tool));
  if (missing.length) errors.push(`missing required core tools: ${missing.join(', ')}`);

  const duplicateCore = duplicates(coreTools);
  if (duplicateCore.length) errors.push(`duplicate core tools: ${duplicateCore.join(', ')}`);
  const overlap = coreTools.filter(tool => deferredTools.includes(tool));
  if (overlap.length) errors.push(`tools cannot be both core and deferred: ${overlap.join(', ')}`);

  const expectedPrefix = JSON.stringify(coreTools);
  for (const [index, declaration] of sessionDeclarations.entries()) {
    if (!Array.isArray(declaration)) {
      errors.push(`sessionDeclarations[${index}] must be an array`);
      continue;
    }
    if (JSON.stringify(declaration) !== expectedPrefix) {
      errors.push(`sessionDeclarations[${index}] changed inside compaction epoch ${manifest?.compactionEpoch ?? '?'}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    prefixBytes: Buffer.byteLength(expectedPrefix),
    coreToolCount: coreTools.length,
    deferredToolCount: deferredTools.length,
  };
}

export function searchDeferredTools(manifest, query, { limit = 5 } = {}) {
  const terms = String(query).toLocaleLowerCase('ja-JP').split(/\s+/u).filter(Boolean);
  return (manifest?.deferredTools ?? [])
    .map(tool => ({
      tool,
      score: terms.reduce((sum, term) => sum + (tool.toLocaleLowerCase('ja-JP').includes(term) ? 1 : 0), 0),
    }))
    .filter(result => result.score > 0)
    .sort((a, b) => b.score - a.score || a.tool.localeCompare(b.tool))
    .slice(0, limit)
    .map(result => result.tool);
}

export function assertToolAvailable(manifest, toolName) {
  if (manifest.coreTools.includes(toolName)) return { mode: 'inline', tool: toolName };
  if (manifest.deferredTools.includes(toolName)) return { mode: 'tool-search', tool: toolName };
  throw new Error(`undeclared tool or mid-session MCP addition blocked: ${toolName}`);
}

function usage() {
  return 'Usage: node tools/tool-search-prefix-cache-gate.mjs --check <manifest.json> [--search <query>]';
}

async function main(argv) {
  const checkIndex = argv.indexOf('--check');
  if (checkIndex < 0 || !argv[checkIndex + 1]) throw new Error(usage());
  const manifestPath = path.resolve(argv[checkIndex + 1]);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const result = validateToolPrefixManifest(manifest);
  if (!result.ok) {
    console.error(JSON.stringify(result, null, 2));
    process.exitCode = 2;
    return;
  }
  const searchIndex = argv.indexOf('--search');
  const search = searchIndex >= 0 ? searchDeferredTools(manifest, argv[searchIndex + 1] ?? '') : undefined;
  console.log(JSON.stringify({ ...result, ...(search ? { search } : {}) }, null, 2));
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

