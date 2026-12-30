#!/usr/bin/env node
/**
 * X-0169: terse MCP compression — MCP server for automatic JSON compression
 * with duplicate detection and diff-only resend.
 *
 * Dual mode:
 *   --mcp : stdio MCP server (JSON-RPC 2.0 over stdin/stdout)
 *   --cli : direct text compression (default when --text or piped input)
 *
 * Reuses compression primitives from tool-output-compress.mjs.
 * Implements its own stdio JSON-RPC to avoid @modelcontextprotocol/sdk dependency.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { compressOutput, compressionRatio, isCompressed } from './tool-output-compress.mjs';
import { estimateTokens } from './session-fold.mjs';
import { isEntry } from './is-entry.mjs';

// ── Duplicate detection cache (LRU) ──────────────────────────────

const cache = new Map(); // hash -> { compressed, timestamp }
const MAX_CACHE = 100;
let cacheHitCount = 0;
let cacheMissCount = 0;

function getHash(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function lruTouch(hash) {
  if (!cache.has(hash)) return;
  const entry = cache.get(hash);
  cache.delete(hash);
  cache.set(hash, entry);
}

function lruEvict() {
  if (cache.size < MAX_CACHE) return;
  const oldest = cache.entries().next().value;
  if (oldest) cache.delete(oldest[0]);
}

function compressWithDiff(text, opts = {}) {
  const enableDiff = opts.enableDiff !== false;
  const hash = getHash(text);

  if (enableDiff && cache.has(hash)) {
    cacheHitCount++;
    lruTouch(hash);
    const cached = cache.get(hash);
    return {
      text: cached.compressed,
      hash,
      cache_hit: true,
      original_tokens: estimateTokens(text),
      compressed_tokens: estimateTokens(cached.compressed),
      ratio: compressionRatio(text, cached.compressed),
    };
  }

  const compressed = compressOutput(text, opts);
  cacheMissCount++;

  if (enableDiff) {
    lruEvict();
    cache.set(hash, { compressed, timestamp: Date.now() });
  }

  return {
    text: compressed,
    hash,
    cache_hit: false,
    original_tokens: estimateTokens(text),
    compressed_tokens: estimateTokens(compressed),
    ratio: compressionRatio(text, compressed),
  };
}

function getCacheStats() {
  return {
    entries: cache.size,
    max_entries: MAX_CACHE,
    hit_count: cacheHitCount,
    miss_count: cacheMissCount,
  };
}

function clearCache() {
  const before = cache.size;
  cache.clear();
  cacheHitCount = 0;
  cacheMissCount = 0;
  return { cleared: true, entries_before: before };
}

// ── MCP Protocol (JSON-RPC 2.0 over stdio) ──────────────────────

const TOOL_DEFINITIONS = [
  {
    name: 'compress',
    description: 'Compress text/JSON to reduce token consumption. Duplicate content returns hash reference only.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text or JSON to compress' },
        maxTokens: { type: 'number', description: 'Optional max token limit' },
        enableDiff: { type: 'boolean', description: 'Enable duplicate detection (default: true)' },
      },
      required: ['text'],
    },
  },
  {
    name: 'cache_stats',
    description: 'Get duplicate detection cache statistics',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'cache_clear',
    description: 'Clear the duplicate detection cache',
    inputSchema: { type: 'object', properties: {} },
  },
];

function mcpError(code, message, id = null) {
  return { jsonrpc: '2.0', error: { code, message }, id };
}

function mcpResult(id, result) {
  return { jsonrpc: '2.0', result, id };
}

async function handleMcpRequest(request) {
  if (!request || typeof request !== 'object' || request.jsonrpc !== '2.0') return null;
  const { id, method, params } = request;

  if (method === 'initialize') {
    return mcpResult(id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'terse-mcp', version: '1.0.0' },
    });
  }

  if (method === 'notifications/initialized') {
    return null; // no response
  }

  if (method === 'tools/list') {
    return mcpResult(id, { tools: TOOL_DEFINITIONS });
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const args = params?.arguments || {};

    if (toolName === 'compress') {
      if (!args.text) {
        return mcpResult(id, {
          content: [{ type: 'text', text: JSON.stringify({ error: 'text is required' }) }],
          isError: true,
        });
      }
      const opts = {};
      if (args.maxTokens != null) opts.maxTokens = args.maxTokens;
      if (args.enableDiff != null) opts.enableDiff = args.enableDiff;
      const result = compressWithDiff(args.text, opts);
      return mcpResult(id, { content: [{ type: 'text', text: JSON.stringify(result) }] });
    }

    if (toolName === 'cache_stats') {
      return mcpResult(id, { content: [{ type: 'text', text: JSON.stringify(getCacheStats()) }] });
    }

    if (toolName === 'cache_clear') {
      return mcpResult(id, { content: [{ type: 'text', text: JSON.stringify(clearCache()) }] });
    }

    return mcpResult(id, {
      content: [{ type: 'text', text: JSON.stringify({ error: `Unknown tool: ${toolName}` }) }],
      isError: true,
    });
  }

  return mcpError(-32601, `Method not found: ${method}`, id);
}

function runMcpServer() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });

  rl.on('line', async (line) => {
    try {
      const request = JSON.parse(line);
      const response = await handleMcpRequest(request);
      if (response) {
        process.stdout.write(JSON.stringify(response) + '\n');
      }
    } catch (err) {
      // Not JSON or parse error — ignore malformed lines silently
    }
  });

  rl.on('close', () => {
    process.exit(0);
  });

  // Signal ready on stderr (MCP clients read stdout for JSON-RPC)
  process.stderr.write('[terse-mcp] server ready\n');
}

// ── CLI mode ─────────────────────────────────────────────────────

function runCli(text, opts = {}) {
  const result = compressWithDiff(text, opts);
  console.log(JSON.stringify(result, null, 2));
}

// ── Entry point ──────────────────────────────────────────────────

function main(args = process.argv.slice(2)) {
  if (args.includes('--help') || args.includes('-h')) {
    console.error(`Usage:
  MCP mode:    node x0169-terse-mcp.mjs --mcp
  CLI mode:    node x0169-terse-mcp.mjs --cli --text "<text>" [--max-tokens N] [--no-diff]
  Pipe mode:   echo "<text>" | node x0169-terse-mcp.mjs --cli [--max-tokens N]

Options:
  --mcp           Run as stdio MCP server
  --cli           Run as CLI compressor (default with --text or piped stdin)
  --text <str>    Text to compress
  --max-tokens N  Max token limit before trim
  --no-diff       Disable duplicate detection
  --help, -h      Show this help`);
    process.exitCode = 1;
    return;
  }

  const mcpMode = args.includes('--mcp');
  const cliMode = args.includes('--cli') || !mcpMode;

  if (mcpMode) {
    runMcpServer();
    return;
  }

  // CLI mode
  const textIdx = args.indexOf('--text');
  let text = textIdx >= 0 ? args[textIdx + 1] : '';

  const opts = {};
  const maxTokenIdx = args.indexOf('--max-tokens');
  if (maxTokenIdx >= 0) opts.maxTokens = Number(args[maxTokenIdx + 1]) || undefined;
  if (args.includes('--no-diff')) opts.enableDiff = false;

  if (text) {
    runCli(text, opts);
  } else {
    // Read from stdin
    let stdinData = '';
    const rl = readline.createInterface({ input: process.stdin });
    rl.on('line', (line) => { stdinData += line + '\n'; });
    rl.on('close', () => {
      if (stdinData.trim()) {
        runCli(stdinData.trim(), opts);
      } else {
        console.error('No input provided. Use --text or pipe input via stdin.');
        process.exitCode = 1;
      }
    });
  }
}

if (isEntry(import.meta.url)) {
  main();
}

export { compressWithDiff, getCacheStats, clearCache, getHash, TOOL_DEFINITIONS, handleMcpRequest };