// Also installed beside the bootstrap while its nightly checkout is still stale.
// Only is-entry.mjs is needed alongside it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';

export function syncEol(tree, { fetch = false } = {}) {
  const git = (args, input) => execFileSync('git', ['-C', tree, ...args], {
    input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    timeout: 120000, maxBuffer: 16 * 1024 * 1024,
  });
  const status = () => git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=none']);
  const entries = status().split('\0').filter(Boolean);
  if (!entries.length || entries.some(e => !/^( M|M |MM) /.test(e))) return 0;
  const diff = ['diff', '--no-ext-diff', '--no-textconv', '--ignore-cr-at-eol', '--ignore-submodules=none'];
  if (git(diff) || git([...diff, '--cached'])) return 0;

  if (fetch) git(['fetch', 'origin', 'main', '--quiet']);
  const target = git(['rev-parse', '--verify', 'origin/main^{commit}']).trim();
  // Already at origin/main: main itself is malformed, so a checkout would be
  // dirty again. Do not pile up one stash per run; leave it to the old path.
  if (git(['rev-parse', '--verify', 'HEAD^{commit}']).trim() === target) return 0;
  // A plain stash push can leave the malformed HEAD dirty again. Save both
  // layers first, then detach at the saved worktree without forcing checkout.
  // Only after both diffs passed. safecrlf can reject the LF worktree during stash create.
  const identity = ['-c', 'core.safecrlf=false', '-c', 'user.name=Nightly Sync', '-c', 'user.email=nightly@localhost'];
  const sha = git([...identity, 'stash', 'create', 'nightly-eol']).trim();
  if (!sha || git([...diff, 'HEAD', sha]) || git([...diff, 'HEAD', sha + '^2'])) return 0;
  git([...identity, 'stash', 'store', '-m', 'nightly-eol', sha]);
  const paths = entries.map(e => e.slice(3) + '\0').join('');
  git(['-c', 'core.safecrlf=false', '--literal-pathspecs', 'add', '--renormalize', '--pathspec-from-file=-', '--pathspec-file-nul'], paths);
  if (git(['write-tree']).trim() !== git(['rev-parse', sha + '^{tree}']).trim() || git(['diff', '--no-ext-diff', '--no-textconv'])) {
    throw new Error('worktree changed during EOL normalization');
  }
  git(['checkout', '--detach', '--no-overwrite-ignore', sha]);
  if (status()) throw new Error('worktree dirty after EOL normalization');
  git(['checkout', '--detach', '--no-overwrite-ignore', target]);
  if (status()) throw new Error('worktree dirty after EOL sync');
  return entries.length;
}

export function installNightlySync(tools, home) {
  const dest = path.join(home, '.claude', 'tools');
  if (!fs.existsSync(path.join(dest, 'nightly-bootstrap.ps1'))) return;
  for (const name of ['is-entry.mjs', 'nightly-eol.mjs', 'nightly-bootstrap.ps1']) {
    const target = path.join(dest, name);
    const bytes = fs.readFileSync(path.join(tools, name));
    if (fs.existsSync(target) && fs.readFileSync(target).equals(bytes)) continue;
    const temp = target + '.new-' + process.pid;
    fs.writeFileSync(temp, bytes);
    fs.renameSync(temp, target);
  }
}

if (isEntry(import.meta.url)) {
  try { console.log(syncEol(process.argv[2])); }
  catch (error) { console.error('EOL', error.code || error.status, error.message.split('\n')[0]); process.exitCode = 1; }
}
