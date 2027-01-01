#!/usr/bin/env node
/**
 * Repair the legacy PowerShell model-usage JSONL format.
 * Dry-run is the default. Pass --apply to back up and rewrite the file.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { dailySummary } from './cc-model-usage-daily.mjs';
import { isEntry } from './is-entry.mjs';

const FIELD_NAMES = ['ts', 'pc', 'model', 'reason', 'case'];

export function defaultFile() {
  return path.join(os.homedir(), 'gb-reports', 'model-usage.jsonl');
}

function readLegacyFields(line) {
  let cursor = 0;
  const values = {};

  for (let index = 0; index < FIELD_NAMES.length; index++) {
    const name = FIELD_NAMES[index];
    const prefix = index === 0 ? `{"${name}":"` : `,"${name}":"`;
    if (!line.startsWith(prefix, cursor)) {
      throw new Error(`expected field ${name} at position ${cursor}`);
    }
    cursor += prefix.length;

    const suffix = index === FIELD_NAMES.length - 1
      ? '"}'
      : `","${FIELD_NAMES[index + 1]}":"`;
    const end = line.indexOf(suffix, cursor);
    if (end < 0) throw new Error(`unterminated field ${name}`);
    values[name] = line.slice(cursor, end);
    cursor = end + (index === FIELD_NAMES.length - 1 ? suffix.length : 1);
  }

  if (cursor !== line.length) throw new Error(`unexpected trailing content at position ${cursor}`);
  return values;
}

export function repairText(text) {
  const output = [];
  const failures = [];
  let repaired = 0;
  let valid = 0;
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);

  for (let index = 0; index < lines.length; index++) {
    const source = lines[index].replace(/^\uFEFF/, '');
    if (!source.trim()) continue;

    try {
      const parsed = JSON.parse(source);
      output.push(JSON.stringify(parsed));
      valid++;
      continue;
    } catch {
      // Fall through to the fixed-field legacy reader.
    }

    try {
      output.push(JSON.stringify(readLegacyFields(source)));
      repaired++;
    } catch (error) {
      failures.push({ line: index + 1, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    text: output.length > 0 ? `${output.join('\n')}\n` : '',
    repaired,
    valid,
    failed: failures.length,
    failures: failures.slice(0, 3),
  };
}

export function fixFile(filePath, { apply = false } = {}) {
  const original = fs.readFileSync(filePath, 'utf8');
  const result = repairText(original);
  let backupPath = null;

  if (apply) {
    if (result.failed > 0) {
      throw new Error(`refusing to rewrite ${filePath}: ${result.failed} line(s) could not be repaired`);
    }
    backupPath = `${filePath}.bak-20261220-bomfix`;
    if (!fs.existsSync(backupPath)) fs.copyFileSync(filePath, backupPath);
    fs.writeFileSync(filePath, result.text, { encoding: 'utf8' });

    const reread = fs.readFileSync(filePath, 'utf8');
    for (const [index, line] of reread.split(/\r?\n/).entries()) {
      if (line) JSON.parse(line, index + 1);
    }
  }

  const summary = apply ? dailySummary(filePath) : null;
  return { file: filePath, apply, backupPath, ...result, text: undefined, summary };
}

export function main(argv = process.argv.slice(2)) {
  let filePath = defaultFile();
  let apply = false;
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--file') filePath = argv[++index];
    else if (argv[index] === '--apply') apply = true;
    else if (argv[index] === '--dry-run') apply = false;
    else throw new Error(`unknown argument: ${argv[index]}`);
  }

  const result = fixFile(filePath, { apply });
  console.log(JSON.stringify(result, null, 2));
  if (result.failed > 0) process.exitCode = 2;
}

if (isEntry(import.meta.url)) {
  main();
}
