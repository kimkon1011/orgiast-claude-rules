import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { openPrivateRules, origin, SyncFailure } from './private-rules-fetch.mjs';
import { failed, processKind, retryRead, transient, waitToRetry } from './private-rules-failure.mjs';
import { regularFile } from './rules-source.mjs';

const { join } = path;
const marker = '.git/private-rules-update';
const generated = /^(?:INDEX\.md|manifest\.json|config\/import-state\.json|(?:rules|archive|reserved)\/R-\d+\.md)$/;

// この処理が作った通常の clone だけを使う。既存の作業ツリーやリンクは引き取らない。
export async function checkout({ base, env, deps = {} }) {
  const dir = join(path.dirname(base), 'orgiast-rules-update');
  const remote = await openPrivateRules({ base, env, deps });
  const head = await remote.main();
  const spawn = deps.spawnSync ?? spawnSync;
  function git(args, cwd = dir) {
    const network = ['fetch', 'push'].includes(args[0]);
    const result = spawn('git', ['-c', 'http.followRedirects=false', '-c', 'core.hooksPath=/dev/null',
      '-c', 'credential.helper=', ...args], {
      cwd, env: remote.gitEnv(network), windowsHide: true,
      timeout: 120_000, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error || result.status !== 0) {
      const stage = args[0] === '-c' ? 'git-commit' : 'git-' + args[0];
      throw failed(deps, stage, stage, processKind(result, network));
    }
    return result.stdout.replace(/\r?\n$/, '');
  }

  function verifyOrigin() {
    if (!fs.lstatSync(dir).isDirectory() || !fs.lstatSync(join(dir, '.git')).isDirectory() ||
        regularFile(join(dir, marker)).toString() !== origin ||
        path.relative(fs.realpathSync.native(dir), fs.realpathSync.native(git(['rev-parse', '--show-toplevel']))) ||
        git(['remote', 'get-url', '--all', 'origin']) !== origin ||
        git(['remote', 'get-url', '--push', '--all', 'origin']) !== origin) {
      throw failed(deps, 'wrong-origin', 'git-remote', 'rejected');
    }
  }

  if (!fs.lstatSync(dir, { throwIfNoEntry: false })) {
    const init = fs.mkdtempSync(dir + '-init-');
    try {
      git(['init', '--template=', '-b', 'main'], init);
      git(['remote', 'add', 'origin', origin], init);
      fs.writeFileSync(join(init, marker), origin, { flag: 'wx' });
      fs.renameSync(init, dir);
    } finally {
      fs.rmSync(init, { recursive: true, force: true });
    }
  }
  verifyOrigin();
  // 排他取得済み。中断した checkout / commit の印と未反映の生成物をここだけで回収する。
  for (const name of ['index.lock', 'HEAD.lock', 'shallow.lock', 'FETCH_HEAD.lock']) {
    fs.rmSync(join(dir, '.git', name), { force: true });
  }
  await retryRead(deps, () =>
    git(['fetch', '--no-tags', '--no-recurse-submodules', '--refmap=', 'origin', 'refs/heads/main']), verifyOrigin);
  if (git(['rev-parse', 'FETCH_HEAD']) !== head) throw new SyncFailure('advanced');
  git(['checkout', '--detach', '--force', head]);
  git(['clean', '-fdx']);
  const status = () => git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all']);
  if (status()) throw new SyncFailure('dirty');

  function node(args) {
    const result = spawn(process.execPath, args, {
      cwd: dir, env: remote.gitEnv(), windowsHide: true, timeout: 300_000,
      encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error || result.status !== 0) {
      if (args[0] === 'tools/import-board.mjs' && /^番号が1割以上減少/.test(result.stderr)) {
        throw new SyncFailure('large-drop');
      }
      const stage = args[0] === '--test' ? 'test' : args[0] === 'tools/check.mjs' ? 'check' : 'import';
      throw failed(deps, 'tool-failed', stage, processKind(result));
    }
    return result.stdout;
  }

  // 案内などの既存生成物も再生成される。新しい任意のファイルやリンクは通さない。
  function commit(files) {
    const changes = status().split('\0').filter(Boolean);
    if (!changes.length || git(['rev-parse', 'HEAD']) !== head) throw new SyncFailure('unexpected-change');
    for (const line of changes) {
      const name = line.slice(3);
      if (!generated.test(name) &&
          !(/^(rules|portable-knowhow|protocols)\/[^/]+\.md$/.test(name) && Object.hasOwn(files, name))) {
        throw new SyncFailure('unexpected-change');
      }
    }
    git(['add', '-A', '--', '.']);
    const staged = git(['diff', '--cached', '--raw', '--no-renames', '-z', head]).split('\0');
    const allowed = new Set(changes.map(line => line.slice(3)));
    for (let i = 0; i < staged.length - 1; i += 2) {
      if (!/^:(000000|100644) (000000|100644) /.test(staged[i]) || !allowed.delete(staged[i + 1])) {
        throw new SyncFailure('unexpected-change');
      }
    }
    if (allowed.size) throw new SyncFailure('unexpected-change');
    git(['-c', 'user.name=Rules Updater', '-c', 'user.email=rules-updater@localhost',
      'commit', '-m', 'Update generated rules from board']);
    return git(['rev-parse', 'HEAD']);
  }

  async function push(revision) {
    if (await remote.main() !== head) throw new SyncFailure('advanced');
    const args = ['push', '--no-follow-tags', '--recurse-submodules=no', 'origin', revision + ':refs/heads/main'];
    for (let attempt = 0; attempt < 2; attempt++) {
      verifyOrigin();
      try { return git(args); }
      catch (error) {
        const retry = attempt === 0 && transient(error);
        if (retry) await waitToRetry(deps);
        // 応答だけ失われた可能性がある。再送時も最終失敗時も、非公開確認を含めて照合する。
        if (!(error instanceof SyncFailure) || /^http-4/.test(error.diagnostic?.kind)) throw error;
        const current = await remote.main();
        if (current === revision) return;
        if (current !== head) throw new SyncFailure('advanced');
        if (!retry) throw error;
      }
    }
  }
  return { dir, node, commit, push };
}
