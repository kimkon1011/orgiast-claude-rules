#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';

const failure = /読めない|読み取れない|取得できない|失敗した|rate.?limit|上限/i;
const stop = /中止|実行しない|スキップ|終了する|着手しない|進まない|やめる/;
const irreversible = /送信|支払|削除|権限/;
const watch = /見張り|監視|watch|毎時|定期/i;

export function lint(file, text) {
  const lines = text.split(/\r?\n/);
  const findings = [];
  for (let i = 0; i < lines.length;) {
    if (!lines[i].trim()) { i++; continue; }
    const start = i;
    while (i < lines.length && lines[i].trim()) i++;
    const paragraph = lines.slice(start, i);
    const body = paragraph.join('\n');
    if (failure.test(body) && stop.test(body) && !irreversible.test(body)) {
      findings.push({ file, line: start + 1 + paragraph.findIndex(s => failure.test(s)),
        type: 'precondition_gates_core', text: paragraph.join(' ') });
    }
  }
  const index = lines.findIndex(s => watch.test(s));
  if (index >= 0 && !text.includes('watch-core-heartbeat')) {
    findings.push({ file, line: index + 1, type: 'missing_core_heartbeat', text: lines[index] });
  }
  return findings;
}

function* filesIn(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* filesIn(file);
    else if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) yield file;
  }
}

if (isEntry(import.meta.url)) {
  const { values } = parseArgs({ options: {
    file: { type: 'string', multiple: true }, dir: { type: 'string' }, json: { type: 'boolean' },
  } });
  if (!values.file && !values.dir) throw new Error('--file または --dir が必要です');
  const files = new Set([...(values.file ?? []), ...(values.dir ? filesIn(values.dir) : [])]);
  const findings = [...files].flatMap(file => lint(file, fs.readFileSync(file, 'utf8')));
  if (values.json) console.log(JSON.stringify(findings));
  else for (const f of findings) console.log(`${f.file}:${f.line} ${f.type} ${f.text}`);
  process.exitCode = findings.length ? 2 : 0;
}
