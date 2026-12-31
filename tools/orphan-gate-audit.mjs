#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const roots = new Set([
  'tools/hook-dispatch-manifest.json', 'tools/stop-gate-runner.mjs',
  'tools/setup-manifest.json', 'tools/gate-rollout-manifest.json',
  'config/gate-keep-deny.json',
]);
const isRoot = file => roots.has(file) ||
  /^(?:\.github\/workflows\/[^/]+\.yml|tools\/register-[^/]+\.(?:ps1|mjs))$/.test(file);
const excluded = file => /(?:^|\/)(?:__tests__|__fixtures__|tests?|fixtures?)\/|(?:^|[/.])(?:test|spec)[.-]/i.test(file);

function* sources(root, dir = '') {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!/^(?:\.git|node_modules|private|\.aws)$/i.test(entry.name)) yield* sources(root, file);
    } else if (entry.isFile() && (isRoot(file) || /\.(?:mjs|md)$/.test(file))) {
      yield file;
    }
  }
}

// 文字列やコメント内に書いた import の例は実行経路に含めない。
function* imports(file, text) {
  const pattern = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:import\s*(?:\(\s*)?|(?:import|export)\s+(?:[\w$]+\s*,?\s*)?(?:\{[^}]*\}|\*\s*(?:as\s+[\w$]+)?)?\s*from\s*)(['"`])(\.{1,2}\/[^'"`\n]+\.mjs)\1/g;
  for (const match of text.matchAll(pattern)) {
    if (match[2]) yield path.posix.join(path.posix.dirname(file), match[2]);
  }
}

export function audit(root) {
  const files = [...sources(root)];
  const targets = files.filter(f => /^tools\/(?:lib\/)?[^/]+-(?:check|gate)\.mjs$/.test(f) && !excluded(f)).sort();
  const references = new Map(targets.map(f => [f, new Set()]));
  const wired = new Map();
  const cliImports = new Map();
  const directImports = new Set();
  const mentions = new Map();
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const active = !excluded(file) && !file.endsWith('.md');
    if (active && file.endsWith('.mjs')) {
      for (const dep of imports(file, source)) {
        if (dep === file) continue;
        if (references.has(dep)) {
          // 同名 CLI 単独の import でペアが互いを接続済みにしないよう判定を保留する。
          if (references.has(file) && dep === file.replace(/^tools\//, 'tools/lib/')) {
            cliImports.set(file, dep);
          } else if (!wired.has(dep)) {
            wired.set(dep, `import:${file}`);
          }
        }
        if (isRoot(file)) directImports.add(dep);
      }
    }

    // manifest のポリシー名やスクリプト名だけの指定は tools/ 直下を優先する。
    const body = file.endsWith('.mjs')
      ? source.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
      : source.replace(/^\s*#.*$/gm, '');
    const text = body.replace(/\\+/g, '/');
    const names = /(?<![\w.-])((?:\.{1,2}\/)*(?:tools\/)?(?:lib\/)?[\w.-]+-(?:check|gate))(?:\.mjs\b|(?=["']))/g;
    const found = new Set();
    for (const [token, name] of text.matchAll(names)) {
      if (!token.endsWith('.mjs') && !file.endsWith('.json')) continue;
      const relative = file.endsWith('.mjs') && name.startsWith('.');
      let target = relative
        ? path.posix.join(path.posix.dirname(file), name + '.mjs')
        : 'tools/' + name.replace(/^tools\//, '') + '.mjs';
      if (!name.includes('/') && !references.has(target)) target = 'tools/lib/' + name + '.mjs';
      if (target === file || !references.has(target)) continue;
      references.get(target).add(file);
      if (active) found.add(target);
    }
    if (found.size) mentions.set(file, found);
  }
  for (const [file, deps] of mentions) {
    if (isRoot(file) || directImports.has(file)) {
      for (const dep of deps) wired.set(dep, `reference:${file}`);
    }
  }
  for (const [cli, lib] of cliImports) {
    if (wired.has(cli) && !wired.has(lib)) wired.set(lib, `import:${cli}`);
    if (wired.has(lib) && !wired.has(cli)) wired.set(cli, `via-lib:${lib}`);
  }
  const wiredDetails = targets.filter(file => wired.has(file))
    .map(file => ({ file, via: wired.get(file) }));
  const orphan = targets.filter(file => !wired.has(file))
    .map(file => ({ file, referencedOnlyBy: [...references.get(file)].sort() }));
  return { total: targets.length, wired: wired.size, wiredDetails, orphan };
}

export function run(root, json, print = console.log) {
  const report = audit(root);
  const config = path.join(root, 'config/orphan-gate-allow.json');
  const entries = fs.existsSync(config) ? JSON.parse(fs.readFileSync(config, 'utf8')).allow : [];
  const allowed = new Set(entries.filter(e => typeof e?.reason === 'string' && e.reason.trim()).map(e => e.file));
  const pending = report.orphan.filter(item => !allowed.has(item.file));
  if (json) {
    print(JSON.stringify(report, null, 2));
  } else {
    print(`検査 ${report.total}件、接続済み ${report.wired}件、未接続 ${report.orphan.length}件（許可なし ${pending.length}件）`);
    for (const { file, referencedOnlyBy } of report.orphan) {
      print(`- ${file}${allowed.has(file) ? '（許可済み）' : ''}  参照元: ${referencedOnlyBy.join('、') || 'なし'}`);
    }
  }
  return pending.length ? 2 : 0;
}

if (isEntry(import.meta.url)) {
  process.exitCode = run(fileURLToPath(new URL('../', import.meta.url)), process.argv.includes('--json'));
}
