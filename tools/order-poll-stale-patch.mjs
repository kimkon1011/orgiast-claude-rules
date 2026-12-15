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

  // Detect form 1: isRunning(id) with caseDirForId / PC / appendLog
  const idSig = /^[ \t]*function isRunning\(id\) \{/gm;
  const idMatches = text.match(idSig);
  const isIdForm = idMatches?.length === 1;
  const hasIdHelpers = ['caseDirForId', 'PC', 'appendLog'].every(name =>
    new RegExp('\\b(?:function|const|let|var)\\s+' + name + '\\b').test(text));

  // Detect form 2: isRunning(caseDir) with PC / appendLog
  const caseDirSig = /^[ \t]*function isRunning\(caseDir\) \{/gm;
  const caseDirMatches = text.match(caseDirSig);
  const isCaseDirForm = caseDirMatches?.length === 1;
  const hasCaseDirHelpers = ['PC', 'appendLog'].every(name =>
    new RegExp('\\b(?:function|const|let|var)\\s+' + name + '\\b').test(text));

  // Choose replacement strategy
  let replacement;
  if (isIdForm && hasIdHelpers) {
    // Form 1 (existing behavior, unchanged)
    replacement = (eol) => text.replace(idSig,
      `function isRunning(id) { if (!isRunningRaw(id)) return false; const g = __staleGuard({ caseDir: caseDirForId(id), id, pc: PC, log: appendLog }); return !g.released; } ${marker}${eol}function isRunningRaw(id) {`);
  } else if (isCaseDirForm && hasCaseDirHelpers) {
    // Form 2 (caseDir版)
    replacement = (eol) => text.replace(caseDirSig,
      `function isRunning(caseDir) { if (!isRunningRaw(caseDir)) return false; const __id = caseDir ? String(caseDir).split(/[\\/]/).filter(Boolean).pop() : ''; const g = __staleGuard({ caseDir, id: __id, pc: PC, log: appendLog }); return !g.released; } ${marker}${eol}function isRunningRaw(caseDir) {`);
  } else {
    return unchanged('not-a-wrapper');
  }

  const last = [...text.matchAll(/^[ \t]*import[ \t]+(?:[^;'"]*?\bfrom\s+)?['"][^'"\r\n]+['"][^\r\n]*/gm)].at(-1);
  if (!last) return unchanged('no-import');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const end = last.index + last[0].length;
  const addition = `import { staleGuard as __staleGuard } from '${STALE_LIB}'; ${marker}`;
  text = text.slice(0, end) + eol + addition + text.slice(end);
  text = replacement(eol);
  if (!text.endsWith('\n')) text += eol;
  text += `export { isRunning as __stalePatchIsRunning }; ${marker}${eol}`;
  return { changed: true, text, reason: 'patched' };
}

function patchFile(file, dryRun) {
  const backup = file + '.bak-stale-v1';
  const patch = patchWrapperText(fs.readFileSync(file, 'utf8'));
  if (!patch.changed) {
    return { file, status: 'OK', changed: false, reason: patch.reason };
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
  return fs.readdirSync(toolsDir, { withFileTypes: true })
    .filter(({ name }) => /^order-poll-(?:standard-)?[A-Za-z0-9][A-Za-z0-9-]*\.mjs$/.test(name) && !/\.bak|e2etmp|\.test\.mjs$/i.test(name))
    .filter(entry => entry.isFile())
    .map(({ name }) => {
      const file = path.join(toolsDir, name);
      try {
        return patchFile(file, dryRun);
      } catch (error) {
        return { file, status: 'NG', changed: false, reason: error.message };
      }
    });
}

if (isEntry(import.meta.url)) {
  const results = patchAll({ dryRun: process.argv.includes('--dry-run') });
  console.log(JSON.stringify(results, null, 2));
  if (results.some(r => r.status === 'NG')) process.exitCode = 1;
}
