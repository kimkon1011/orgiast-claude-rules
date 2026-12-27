#!/usr/bin/env node
/**
 * X-0134: AGENTS.md ブロック削除ツール
 *
 * AGENTS.mdのBEGIN/ENDブロックを1ブロックずつ削除したtrimmed版を生成する。
 *
 * 使い方:
 *   node tools/x0134-agentsmd-trimmer.mjs <source> <block-id> [output]
 *
 *   <source>    AGENTS.md のパス
 *   <block-id>  ブロック名（部分一致）または "all"（全ブロック一覧表示）
 *   [output]    出力先。省略時は trimmed を標準出力へ
 *
 * 例:
 *   # ブロック一覧を表示
 *   node tools/x0134-agentsmd-trimmer.mjs archive/.../AGENTS.md all
 *
 *   # 空港ルールブロックを削除した版を生成
 *   node tools/x0134-agentsmd-trimmer.mjs archive/.../AGENTS.md "空港" output.md
 *
 *   # ブロック名の先頭一致で削除
 *   node tools/x0134-agentsmd-trimmer.mjs archive/.../AGENTS.md "airport" output.md
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';

const [, , source, blockId, output] = process.argv;

if (!source || !blockId) {
  console.error('Usage: node tools/x0134-agentsmd-trimmer.mjs <source> <block-id|"all"> [output]');
  process.exit(1);
}

if (!existsSync(source)) {
  console.error(`Error: source file not found: ${source}`);
  process.exit(1);
}

const content = readFileSync(source, 'utf-8');
const lines = content.split('\n');

// Find all BEGIN/END blocks
const blocks = [];
let inBlock = false;
let blockStart = -1;
let blockName = '';

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const beginMatch = line.match(/^<!--\s*BEGIN:\s*(.+?)\s*-->/);
  const endMatch = line.match(/^<!--\s*END:\s*(.+?)\s*-->/);

  if (beginMatch) {
    inBlock = true;
    blockStart = i;
    blockName = beginMatch[1].trim();
  }
  if (endMatch && inBlock) {
    blocks.push({
      name: blockName,
      startLine: blockStart,
      endLine: i,
      nameMatch: endMatch[1].trim(),
    });
    inBlock = false;
    blockStart = -1;
    blockName = '';
  }
}

// List all blocks
if (blockId === 'all') {
  console.log('Found blocks:');
  for (const b of blocks) {
    console.log(`  ${b.startLine + 1}-${b.endLine + 1}: ${b.name}`);
  }
  process.exit(0);
}

// Find matching block
const matched = blocks.filter(b =>
  b.name.toLowerCase().includes(blockId.toLowerCase()) ||
  blockId.toLowerCase().includes(b.name.toLowerCase())
);

if (matched.length === 0) {
  console.error(`Error: no block matching "${blockId}". Use "all" to list blocks.`);
  process.exit(1);
}
if (matched.length > 1) {
  console.error(`Error: multiple blocks match "${blockId}":`);
  for (const b of matched) {
    console.error(`  ${b.startLine + 1}-${b.endLine + 1}: ${b.name}`);
  }
  console.error('Be more specific.');
  process.exit(1);
}

const target = matched[0];
const result = [
  ...lines.slice(0, target.startLine),
  ...lines.slice(target.endLine + 1),
].join('\n');

if (output) {
  writeFileSync(output, result, 'utf-8');
  const removedLines = target.endLine - target.startLine + 1;
  console.log(`Removed block "${target.name}" (lines ${target.startLine + 1}-${target.endLine + 1}, ${removedLines} lines)`);
  console.log(`Output: ${output} (${result.length} bytes)`);
} else {
  process.stdout.write(result);
}