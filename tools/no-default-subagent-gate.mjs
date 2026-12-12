#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOMAIN = /(見積|図面|進行表)/;
const RESEARCH = /(調査|探索|リサーチ|確認)/;
const DELEGATION = '(?:別エージェント|サブエージェント|Explore|general-purpose|委譲)';
const REQUIREMENT = '(?:必ず|必須|原則|既定|デフォルト|全て|すべて|毎回|すること)';
const MANDATORY_DELEGATION = new RegExp(`(?:${REQUIREMENT}.{0,32}${DELEGATION}|${DELEGATION}.{0,32}${REQUIREMENT})`, 'i');
const NEGATED_OR_CONDITIONAL = /(既定・必須にしない|既定(?:や|・)必須にしない|場合だけ|場合に限り|必要な場合|必要時のみ)/;

export function violations(text, source = '<input>') {
  return String(text).split(/\r?\n/).flatMap((line, index) => {
    if (!DOMAIN.test(line) || !RESEARCH.test(line) || !MANDATORY_DELEGATION.test(line) || NEGATED_OR_CONDITIONAL.test(line)) return [];
    return [{ source, line: index + 1, text: line.trim() }];
  });
}

export function inspectFiles(files) {
  return files.flatMap(file => violations(fs.readFileSync(file, 'utf8'), file));
}

function main(argv) {
  if (!argv.length) {
    console.error('usage: node tools/no-default-subagent-gate.mjs <instruction-or-template> [...]');
    return 2;
  }
  const found = inspectFiles(argv.map(file => path.resolve(file)));
  if (!found.length) {
    console.log(`no-default-subagent-gate: pass (${argv.length} files)`);
    return 0;
  }
  for (const item of found) console.error(`${item.source}:${item.line}: 必須委譲の既定を検出: ${item.text}`);
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
