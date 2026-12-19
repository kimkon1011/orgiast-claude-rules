#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';

const FIELD_NAMES = ['ts', 'pc', 'model', 'reason', 'case'];

function decodeLegacyValue(raw) {
  let value = '';
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== '\\' || i + 1 >= raw.length) {
      value += raw[i];
      continue;
    }
    const next = raw[i + 1];
    const simple = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
    if (Object.prototype.hasOwnProperty.call(simple, next)) {
      value += simple[next];
      i++;
    } else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(raw.slice(i + 2, i + 6))) {
      value += String.fromCharCode(Number.parseInt(raw.slice(i + 2, i + 6), 16));
      i += 5;
    } else {
      value += `\\${next}`;
      i++;
    }
  }
  return value;
}

export function repairLine(input) {
  const line = input.replace(/^\uFEFF/, '').trim();
  try {
    return { line: JSON.stringify(JSON.parse(line)), repaired: false };
  } catch {
    // Continue with the fixed five-field legacy format below.
  }

  let position = 0;
  const row = {};
  for (let i = 0; i < FIELD_NAMES.length; i++) {
    const field = FIELD_NAMES[i];
    const prefix = `${i === 0 ? '{' : ','}"${field}":"`;
    if (!line.startsWith(prefix, position)) throw new Error(`expected field ${field}`);
    position += prefix.length;
    const delimiter = i === FIELD_NAMES.length - 1 ? '"}' : `","${FIELD_NAMES[i + 1]}":"`;
    const end = line.indexOf(delimiter, position);
    if (end < 0) throw new Error(`unterminated field ${field}`);
    row[field] = decodeLegacyValue(line.slice(position, end));
    position = end + (i === FIELD_NAMES.length - 1 ? delimiter.length : 1);
  }
  if (position !== line.length) throw new Error('unexpected trailing content');
  return { line: JSON.stringify(row), repaired: true };
}

export function repairFile(filePath, { apply = false } = {}) {
  const input = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const output = [];
  const failures = [];
  let repaired = 0;
  let unchanged = 0;
  const lines = input.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    if (!lines[index].trim()) continue;
    try {
      const result = repairLine(lines[index]);
      output.push(result.line);
      if (result.repaired) repaired++;
      else unchanged++;
    } catch (error) {
      failures.push({ line: index + 1, error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (apply && failures.length === 0) {
    fs.writeFileSync(filePath, `${output.join('\n')}\n`, 'utf8');
  }
  return { file: filePath, mode: apply ? 'apply' : 'dry-run', total: repaired + unchanged + failures.length, repaired, unchanged, failed: failures.length, failures };
}

export function main(argv = process.argv.slice(2)) {
  let filePath;
  let apply = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file') filePath = argv[++i];
    else if (argv[i] === '--apply') apply = true;
    else if (argv[i] === '--dry-run') apply = false;
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!filePath) throw new Error('--file is required');
  const result = repairFile(filePath, { apply });
  console.log(JSON.stringify(result, null, 2));
  if (result.failed > 0) process.exitCode = 2;
}

if (isEntry(import.meta.url)) main();
