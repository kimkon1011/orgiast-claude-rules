import path from 'node:path';
import { rescueTree, WORK_DIRECTORY_EXCLUDES } from './rescue-policy.mjs';
import { isEntry } from './is-entry.mjs';
export { dirtyStatus, rescueTree } from './rescue-policy.mjs';

if (isEntry(import.meta.url)) {
  const [tree, home] = process.argv.slice(2);
  if (tree === '--clean-excludes') console.log(JSON.stringify(WORK_DIRECTORY_EXCLUDES));
  else if (!tree || !home) process.exitCode = 1;
  else if (process.argv[4] === '--sync-main') {
    const { withRescueLock, recover, reportCarry } = await import('./nightly-tree-recover.mjs');
    const events = [];
    const log = (step, message) => events.push({ step, message });
    try {
      const result = await withRescueLock(path.join(home, '.claude', 'nightly-rescue-state.json'), log,
        () => recover(tree, home, { apply: true }));
      reportCarry(result, log);
      console.log(JSON.stringify({ clean: result.clean, events }));
    } catch (error) {
      log('DIRTY_WORKTREE_SKIP', error.status ? 'git error ' + error.status : error.message);
      console.log(JSON.stringify({ clean: false, events }));
    }
  }
  else console.log(JSON.stringify(await rescueTree(tree, home)));
}
