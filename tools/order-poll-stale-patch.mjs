import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';

const marker = '// stale-release:v1';
// 差し込む先は ~/.claude/tools のラッパー。そこからの相対パスなので、この tools/ 自身の import ではない。
const STALE_LIB = ['..', 'nightly-repo', 'tools', 'lib', 'order-run-stale.mjs'].join('/');

export function patchWrapperText(text) {
  const unchanged = reason => ({ changed: false, text, reason });
  if (text.includes(marker)) return unchanged('already-patched');

  const sigPattern = /^[ \t]*function isRunning\((\w+)\) \{/gm;
  const sigMatches = [...text.matchAll(sigPattern)];
  if (sigMatches.length === 0) return unchanged('not-a-poller');
  if (sigMatches.length !== 1) return unchanged('no-isRunning');

  const paramName = sigMatches[0][1];
  let requiredHelpers, replacementFn;

  if (paramName === 'id') {
    requiredHelpers = ['caseDirForId', 'PC', 'appendLog'];
    replacementFn = eol =>
      `function isRunning(id) { if (!isRunningRaw(id)) return false; const g = __staleGuard({ caseDir: caseDirForId(id), id, pc: PC, log: appendLog }); return !g.released; } ${marker}${eol}function isRunningRaw(id) {`;
  } else if (paramName === 'caseDir') {
    requiredHelpers = ['PC', 'appendLog'];
    // basename の宣言・import が無ければ既存の 'node:path' import に足す
    const hasBasename = /\bbasename\b/.test(text);
    if (!hasBasename) {
      const pathImportRe = /^[ \t]*import[ \t]+[^;'"]*?from\s+['"]node:path['"][^\r\n]*/m;
      const piMatch = text.match(pathImportRe);
      if (!piMatch) return unchanged('no-basename');
      const piLine = piMatch[0];
      if (!/\bbasename\b/.test(piLine)) {
        if (/\{/.test(piLine)) {
          // 名前付き import に basename を追加: import { join } from 'node:path' → import { basename, join } from 'node:path'
          const replaced = piLine.replace(/\{([^}]*)\}/, (_, body) => {
            const trimmed = body.trim();
            return trimmed ? `{ basename, ${trimmed} }` : `{ basename }`;
          });
          text = text.replace(piLine, replaced);
        } else {
          // デフォルト import: import path from 'node:path' → import path, { basename } from 'node:path'
          const replaced = piLine.replace(/^import\s+(\w+)\s+from/, 'import $1, { basename } from');
          text = text.replace(piLine, replaced);
        }
      }
    }
    replacementFn = eol =>
      `function isRunning(caseDir) { if (!isRunningRaw(caseDir)) return false; const id = caseDir ? basename(caseDir).replace(new RegExp(\`^order-\${PC}-\`), '') : ''; const g = __staleGuard({ caseDir, id, pc: PC, log: appendLog }); return !g.released; } ${marker}${eol}function isRunningRaw(caseDir) {`;
  } else {
    return unchanged('no-isRunning');
  }

  if (!requiredHelpers.every(name =>
    new RegExp('\\b(?:function|const|let|var)\\s+' + name + '\\b').test(text))) {
    return unchanged('missing-helpers');
  }

  const last = [...text.matchAll(/^[ \t]*import[ \t]+(?:[^;'"]*?\bfrom\s+)?['"][^'"\r\n]+['"][^\r\n]*/gm)].at(-1);
  if (!last) return unchanged('no-import');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const end = last.index + last[0].length;
  const addition = `import { staleGuard as __staleGuard } from '${STALE_LIB}'; ${marker}`;
  text = text.slice(0, end) + eol + addition + text.slice(end);

  const sigExact = new RegExp(`^[ \\t]*function isRunning\\(${paramName}\\) \\{`, 'gm');
  text = text.replace(sigExact, replacementFn(eol));
  if (!text.endsWith('\n')) text += eol;
  text += `export { isRunning as __stalePatchIsRunning }; ${marker}${eol}`;
  return { changed: true, text, reason: 'patched' };
}

function patchFile(file, dryRun) {
  const backup = file + '.bak-stale-v1';
  const patch = patchWrapperText(fs.readFileSync(file, 'utf8'));
  if (!patch.changed) {
    if (patch.reason === 'not-a-poller') {
      return { file, status: 'SKIP', changed: false, reason: 'not-a-poller' };
    }
    return { file, status: patch.reason === 'already-patched' ? 'OK' : 'NG', changed: false, reason: patch.reason };
  }
  if (dryRun) return { file, status: 'OK', changed: false, reason: 'would-patch' };
  fs.copyFileSync(file, backup);
  try {
    fs.writeFileSync(file, patch.text);
    const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', windowsHide: true });
    if (check.error) throw check.error;
    if (check.status !== 0) throw new Error('node --check failed');
  } catch (error) {
    fs.copyFileSync(backup, file);
    throw error;
  }
  return { file, status: 'OK', changed: true, reason: patch.reason };
}

export function patchAll({ toolsDir = path.join(os.homedir(), '.claude', 'tools'), dryRun = false } = {}) {
  if (!fs.existsSync(toolsDir)) return [];
  const results = fs.readdirSync(toolsDir, { withFileTypes: true })
    .filter(({ name }) => /^order-poll-.*\.mjs$/.test(name) && !/\.bak|e2etmp/i.test(name) && !name.endsWith('.test.mjs'))
    .filter(entry => entry.isFile())
    .map(({ name }) => {
      const file = path.join(toolsDir, name);
      try {
        return patchFile(file, dryRun);
      } catch (error) {
        return { file, status: 'NG', changed: false, reason: error.message };
      }
    });
  const hasPatched = results.some(r => r.reason === 'patched' || r.reason === 'already-patched' || r.reason === 'would-patch');
  if (!hasPatched) {
    results.push({ file: toolsDir, status: 'NG', changed: false, reason: 'no-poller-patched' });
  }
  return results;
}

if (isEntry(import.meta.url)) {
  const results = patchAll({ dryRun: process.argv.includes('--dry-run') });
  console.log(JSON.stringify(results, null, 2));
  if (results.some(r => r.status === 'NG')) process.exitCode = 1;
}