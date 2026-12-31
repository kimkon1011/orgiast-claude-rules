#!/usr/bin/env node
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
const unknown = '未確認';

async function sources(root, dir) {
  let entries;
  try { entries = await readdir(path.join(root, dir), { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const files = [];
  for (const entry of entries) {
    const file = dir + '/' + entry.name;
    if (entry.isDirectory() && (dir !== 'tools' || entry.name === 'lib') &&
        !/^(?:test.*|fixtures|node_modules|secrets|\..*)$/.test(entry.name)) files.push(...await sources(root, file));
    if (entry.isFile() && /\.(?:[cm]?js|ts|json|ps1|sh)$/.test(file) &&
        !/(?:\.test\.|\.spec\.|send-gates-inventory|secret|credential|private-key|\.env\.)/i.test(file)) files.push(file);
  }
  return files;
}

function imports(file, source) {
  const refs = /(?:\bfrom\s*|\b(?:import|require)\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
  return [...source.matchAll(refs)].map(m => path.posix.join(path.posix.dirname(file), m[1]));
}

function classify(line, file) {
  if (/severity['"]?\s*:\s*['"]warn|\bwarn(?:ing)?\s*\(/i.test(line)) return '警告';
  if (file.endsWith('/send-approval.mjs') && /return result\(/.test(line)) return '停止';
  if (/throw\b|\b(?:block|deny|stop|violation|fail)\s*\(|(?:decision|severity)['"]?\s*:\s*['"](?:block|deny|stop|error)|ok:\s*false/.test(line)) return '停止';
  if (/\badd\(/.test(line) && /(?:send-consistency|pre-send-reply-check)\.mjs$/.test(file)) return '停止';
  return unknown;
}

function guide(line) {
  const value = line.match(/\b(?:remedy|fix)['"]?\s*:\s*['"`]([^'"`]+)['"`]/)?.[1] ??
    line.match(/\bviolation\(['"][A-Z_]+['"],\s*['"`]([^'"`]+)['"`]/)?.[1];
  if (!value) return '';
  // 公開用一覧に宛先、固有名、埋め込み式を転載しない。
  if (/@|:\/\/|\d{6}|(?:さん|様|株式会社|合同会社)|\$\{/.test(value)) return '定義行を参照';
  return value;
}

export async function inventory(root = rootDir) {
  const files = (await Promise.all(['tools', 'hooks', 'config'].map(dir => sources(root, dir)))).flat().sort();
  const graph = new Map(), rows = [];
  for (let start = 0; start < files.length; start += 32) {
    const batch = files.slice(start, start + 32);
    const texts = await Promise.all(batch.map(file => readFile(path.join(root, file), 'utf8')));
    for (const [n, file] of batch.entries()) {
      const source = texts[n];
      graph.set(file, imports(file, source));
      if (/(?:-audit|-probe|-replay)\.mjs$/.test(file)) continue;
      // 送信入口から間接的に読み込まれる別用途の検査を混ぜない。
      if (!/send|reply|draft|beeper|human-ask|premise|discord-dm|mail-consistency|handback-guard|external-channel|^hooks\/|^config\//.test(file) &&
          !/送信|sendMessage|sendMail|sendGate|\b(?:block|deny|violation)\s*\(/i.test(source)) continue;
      const env = [...new Set([...source.matchAll(/\b(?:env\.|env\[['"])([A-Z][A-Z0-9_]*_(?:GATE|MODE|GUARD|CHECK|ENFORCE))\b/g)].map(m => m[1]))];
      const contract = source.match(/GATE_CONTRACT\s*=\s*\{\s*"name":\s*"([a-z0-9-]+)"[^\n]*?"ref":\s*"([^"]+)"/);
      const remedy = contract && /^[a-z0-9./_-]+$/i.test(contract[2]) ? contract[2] : '';
      if (contract && /send|mail|draft|reply/.test(contract[1])) {
        rows.push({ code: contract[1], file, line: source.slice(0, contract.index).split('\n').length,
          severity: /decision:\s*['"]block|throw Error/.test(source) ? '停止' : unknown, env, remedy, entries: [] });
      }
      const lines = source.split(/\r?\n/);
      for (const [index, line] of lines.entries()) {
        if (/^\s*(?:\/\/|\*|#)/.test(line)) continue;
        const codes = /(?:\b(?:add|result|violation|block|deny|fail|stop|warn|reject|finding)\s*\(\s*|\bcode['"]?\s*[:=](?!=)\s*|\bthrow new \w*Error\(\s*)['"`]([A-Z][A-Z0-9_]*_[A-Za-z0-9_]+|[A-Z_]+_\$\{\w+\}|[A-Z]{3,})['"`]|['"`](\[[A-Z][A-Z0-9_-]+\])/g;
        for (const m of line.matchAll(codes)) {
          const code = m[1] || m[2];
          if (/^(?:OK|PASS|SUCCESS|INFO|DEBUG|WARN|ERROR|ENOENT|EEXIST|EPERM|EACCES|ETIMEDOUT|ECONNREFUSED)$/.test(code)) continue;
          if (rows.at(-1)?.file === file && rows.at(-1).line === index + 1 && rows.at(-1).code === code) continue;
          const context = /[,{]\s*$/.test(line)
            ? lines.slice(index, index + 5).join('\n').split(/\n\s*\}/, 1)[0] : line;
          const severity = classify(context, file);
          if (code.startsWith('[') && severity === unknown && !/拒否|停止|禁止|block|deny/.test(line)) continue;
          rows.push({ code, file, line: index + 1, severity, env, remedy: guide(context) || remedy, entries: [] });
        }
      }
    }
  }
  const roots = files.filter(f => /^tools\/(?:beeper-(?:send|gateway)|gmail-(?:draft|send)|discord-(?:dm|send)|line-group-send|[a-z]+-send)\.mjs$/.test(f));
  for (const entry of roots) {
    const seen = new Set([entry]);
    for (const file of seen) for (const dep of graph.get(file) ?? []) seen.add(dep);
    for (const row of rows) if (seen.has(row.file)) row.entries.push(path.basename(entry, '.mjs'));
  }
  const candidates = rows.filter(row => row.entries.length || /(?:^hooks\/|^config\/|send|reply|draft|mail-consistency|human-ask|external-channel)/.test(row.file));
  for (const row of candidates) if (!row.entries.length) row.entries.push(unknown);
  return candidates;
}

export function markdown(rows) {
  const output = ['# 送信前の検査一覧', '', '生成コマンドは `node tools/send-gates-inventory.mjs --write` です。',
    '静的に抽出した候補です。停止は設定や例外により警告になる場合があります。環境変数は同じファイル内の候補、入口は相対 import で到達できるものです。動的な符号や実行時の分岐は網羅しません。', '',
    '| 符号 | 定義 | 判定 | 環境変数候補 | 案内 | 入口 |', '|---|---|---|---|---|---|'];
  for (const r of rows) {
    const cells = [r.code, r.file + ':' + r.line, r.severity, r.env.join(', '), r.remedy, r.entries.join(', ')];
    output.push('| ' + cells.map(v => (v || '—').replaceAll('|', '\\|').replaceAll('<', '&lt;')).join(' | ') + ' |');
  }
  return output.join('\n') + '\n';
}

if (isEntry(import.meta.url)) {
  const rows = await inventory();
  if (process.argv.includes('--write')) {
    await mkdir(path.join(rootDir, 'docs'), { recursive: true });
    await writeFile(path.join(rootDir, 'docs/send-gates-inventory.md'), markdown(rows));
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2));
  else if (!process.argv.includes('--write')) process.stdout.write(markdown(rows));
}
