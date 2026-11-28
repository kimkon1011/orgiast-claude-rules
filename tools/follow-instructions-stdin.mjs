#!/usr/bin/env node
/**
 * Tool to follow instructions provided on stdin
 * 
 * Usage: 
 *   echo "your instructions" | node tools/follow-instructions-stdin.mjs
 *   cat instructions.txt | node tools/follow-instructions-stdin.mjs
 * 
 * Supported instruction formats:
 *   - "Create a file called <filename> with content '<content>'"
 *   - "Write '<content>' to '<filename>'"
 *   - "Echo '<content>' > <filename>"
 *   - Any other text will be saved to instructions.txt
 */
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { isEntry } from './is-entry.mjs';
import fs from 'node:fs';
import path from 'node:path';

export async function followInstructions(instructions) {
  if (!instructions || !instructions.trim()) {
    console.error('[ERROR] No instructions provided on stdin');
    process.exitCode = 1;
    return;
  }

  console.log(`[FOLLOW-INSTRUCTIONS] Received instructions: ${instructions.trim()}`);
  
  // Parse and execute common instructions
  const executed = await parseAndExecute(instructions.trim());
  
  // If no specific commands were executed, save as general instructions
  if (!executed) {
    await createFile('instructions.txt', instructions.trim());
    console.log('[FOLLOW-INSTRUCTIONS] Saved instructions to instructions.txt');
  }
  
  console.log('[FOLLOW-INSTRUCTIONS] Instruction processing completed.');
  return instructions.trim();
}

async function parseAndExecute(instructions) {
  let executed = false;
  
  // Handle file creation instructions with content
  const createWithContentRegex = /create\s+(?:a\s+)?file\s+(?:called\s+|named\s+)?(\S+)(?:\s+with\s+content\s+["'](.*)["'])?/gi;
  let match;
  while ((match = createWithContentRegex.exec(instructions)) !== null) {
    const fileName = match[1];
    const content = match[2] || '';
    await createFile(fileName, content);
    executed = true;
  }
  
  // Handle write/content instructions
  const writeRegex = /write\s+["'](.*)["']\s+to\s+["'](.*)["']/gi;
  while ((match = writeRegex.exec(instructions)) !== null) {
    const content = match[1];
    const fileName = match[2];
    await createFile(fileName, content);
    executed = true;
  }
  
  // Handle simple echo commands
  const echoRegex = /echo\s+["'](.*)["']\s*>\s*(\S+)/gi;
  while ((match = echoRegex.exec(instructions)) !== null) {
    const content = match[1];
    const fileName = match[2];
    await createFile(fileName, content);
    executed = true;
  }
  
  // Handle save as instructions
  const saveAsRegex = /save\s+["'](.*)["']\s+as\s+["'](.*)["']/gi;
  while ((match = saveAsRegex.exec(instructions)) !== null) {
    const content = match[1];
    const fileName = match[2];
    await createFile(fileName, content);
    executed = true;
  }
  
  return executed;
}

async function createFile(fileName, content) {
  try {
    // Sanitize filename to prevent directory traversal
    const sanitizedFileName = path.basename(fileName);
    
    // Ensure we're writing within the project directory for safety
    const fullPath = path.join(process.cwd(), sanitizedFileName);
    
    // Create directory if it doesn't exist
    const dir = path.dirname(fullPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    
    fs.writeFileSync(fullPath, content, 'utf8');
    console.log(`[FOLLOW-INSTRUCTIONS] Created file: ${sanitizedFileName} with content: ${content.substring(0, 50)}${content.length > 50 ? '...' : ''}`);
  } catch (error) {
    console.error(`[ERROR] Failed to create file ${fileName}:`, error.message);
  }
}

// CLI entry point
if (isEntry(import.meta.url)) {
  try {
    const instructions = await readStdinWithTimeout();
    await followInstructions(instructions);
  } catch (error) {
    console.error('[ERROR] Failed to read or process instructions from stdin:', error.message);
    process.exitCode = 1;
  }
}