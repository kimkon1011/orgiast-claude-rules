import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { scanSecret } from './lib/secret-scan.mjs';
import { isEntry } from './is-entry.mjs';

// Serialize stale-owner inspection and replacement. An empty legacy lock is
// only reclaimable by age. A permissions error is not evidence of a dead PID.
export function withRescueLock(file, log, work) {
  const lock = file + '.lock';
  const guard = lock + '.guard';
  const busy = () => {
    log('DIRTY_WORKTREE_SKIP', 'rescue state locked; tree preserved');
    return { clean: false };
  };
  const token = JSON.stringify({ pid: process.pid, time: Date.now() });
  const temp = lock + '.' + process.pid + '.' + Date.now();
  fs.writeFileSync(temp, token, { flag: 'wx' });
  try {
    try { fs.linkSync(temp, lock); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { fs.linkSync(temp, guard); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (Date.now() - fs.statSync(guard).mtimeMs > 1800000) fs.unlinkSync(guard);
        return busy();
      }
      try {
        const raw = fs.readFileSync(lock, 'utf8');
        let owner;
        try { owner = JSON.parse(raw); } catch { /* pre-migration */ }
        const time = Number.isFinite(owner?.time) ? owner.time : fs.statSync(lock).mtimeMs;
        let stale = Date.now() - time > 1800000;
        if (!stale && Number.isSafeInteger(owner?.pid) && owner.pid > 0) {
          try { process.kill(owner.pid, 0); } catch (error) { stale = error.code === 'ESRCH'; }
        }
        if (!stale || fs.readFileSync(lock, 'utf8') !== raw) return busy();
        fs.unlinkSync(lock);
        log('RESCUE_LOCK_STALE_CLEARED', 'expired or abandoned rescue lock');
        try { fs.linkSync(temp, lock); } catch { return busy(); }
      } finally { fs.unlinkSync(guard); }
    }
  } finally { fs.unlinkSync(temp); }
  return Promise.resolve().then(work).finally(() => {
    if (fs.existsSync(lock) && fs.readFileSync(lock, 'utf8') === token) fs.unlinkSync(lock);
  });
}

export const WORK_DIRECTORY_EXCLUDES = ['scratch/', '.work/', '.work-*/', '.fleet-mail-work/'];
export const excludedDirectory = name => WORK_DIRECTORY_EXCLUDES.some(pattern => {
  const root = name.split('/')[0];
  const directory = pattern.slice(0, -1);
  return directory.endsWith('*') ? root.startsWith(directory.slice(0, -1)) : root === directory;
});

const runtime = name => /^(telegram-desk-runner\/\.desk-runner\/|outputs\/(?:.*\/)?(?:comparison-log|discrepancies)\.jsonl$)/.test(name);
const split = text => text.split('\0').filter(Boolean);
const nul = paths => paths.map(name => name + '\0').join('');
const same = (a, b) => a === b || (a && b && a.equals(b));
function fileBytes(file) {
  try {
    if (!fs.lstatSync(file).isFile()) throw new Error('unsupported path: ' + file);
    return fs.readFileSync(file);
  } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

const carryLabels = ['upstream_take', 'local_keep', 'three_way_merge', 'conflict', 'runtime'];

function makeGit(tree) {
  const run = (args, { input, index, objects, encoding = 'utf8' } = {}) => execFileSync('git',
    ['--no-optional-locks', '--literal-pathspecs', '-C', tree, '-c', 'core.fsmonitor=false', '-c', 'diff.autoRefreshIndex=false',
      '-c', 'core.safecrlf=false', ...args], {
      encoding, input, windowsHide: true, stdio: 'pipe', timeout: 600000, maxBuffer: 128 * 1024 * 1024,
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1', ...(index && { GIT_INDEX_FILE: index }), ...objects },
    });
  const git = (...args) => run(args).trimEnd();
  const blob = spec => run(['cat-file', 'blob', spec], { encoding: null });
  return { run, git, blob };
}

const normalized = bytes => bytes === null || bytes.includes(0) ? bytes :
  Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');

function mergeText(run, local, base, upstream) {
  if ([local, base, upstream].some(b => !b || b.includes(0))) return null;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'carry-'));
  try {
    const files = [local, base, upstream].map((bytes, i) => {
      const file = path.join(temp, String(i));
      fs.writeFileSync(file, bytes, { mode: 0o600 });
      return file;
    });
    try { return run(['merge-file', '-p', ...files], { encoding: null }); }
    catch (e) {
      if (e.status > 0 && e.status <= 127) return null;
      throw e;
    }
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

// Read objects in one process. Missing objects must never look like deletions.
function readBlobs(run, ids) {
  const blobs = new Map();
  if (!ids.size) return blobs;
  const data = run(['cat-file', '--batch'], { input: [...ids].join('\n') + '\n', encoding: null });
  let pos = 0;
  for (const id of ids) {
    const end = data.indexOf(10, pos);
    const [oid, type, size] = data.toString('ascii', pos, end).split(' ');
    if (oid !== id || type !== 'blob') throw new Error('missing blob ' + id);
    pos = end + 1;
    blobs.set(id, data.subarray(pos, pos + Number(size)));
    pos += Number(size) + 1;
  }
  return blobs;
}

function verifiedWrite(file, data) {
  fs.writeFileSync(file, data, { flag: 'wx', mode: 0o600 });
  if (!fs.readFileSync(file).equals(Buffer.from(data))) throw new Error('backup verification failed');
}

const diffOptions = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--binary', '--full-index', '--no-color'];
function prepareCarry({ run, git, target, plan, take, staged }) {
  const changes = [];
  for (const [name, item] of plan) {
    const bytes = take.has(name) ? item.local : item.after;
    if (!same(bytes, item.up)) changes.push({ name, bytes, mode: item.mode });
  }
  if (!changes.length && !staged) return {};
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'carry-index-'));
  try {
    const index = path.join(temp, 'index');
    // Private blobs (including possible credentials) should not remain in the checkout's object store.
    const objects = {
      GIT_OBJECT_DIRECTORY: path.join(temp, 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: git('rev-parse', '--path-format=absolute', '--git-path', 'objects'),
    };
    fs.mkdirSync(objects.GIT_OBJECT_DIRECTORY);
    run(['read-tree', target], { index, objects });
    const entries = [];
    for (const { name, bytes, mode } of changes) {
      const oid = bytes === null ? '0'.repeat(target.length) :
        run(['hash-object', '-w', '--stdin'], { input: bytes, objects }).trim();
      entries.push((bytes === null ? '0' : mode) + ' ' + oid + '\t' + name);
    }
    if (entries.length) run(['update-index', '--add', '-z', '--index-info'], { index, objects, input: nul(entries) });
    // A staged version can differ from both HEAD and the working copy.
    return {
      working: entries.length && run([...diffOptions, '--cached', target], { index, objects, encoding: null }),
      staged: staged && run([...diffOptions, '--cached', 'HEAD'], { encoding: null }),
    };
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

function saveCarry(home, { working, staged }, groups, take) {
  if (!working?.length && !staged?.length) return;
  const folder = path.join(home, '.claude', 'rescue-patches');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const prefix = path.join(folder, new Date().toISOString().replace(/\D/g, '') + '-' + randomUUID().slice(0, 8) + '-carry');
  const patch = prefix + '.patch';
  const stagedPatch = prefix + '-staged.patch';
  if (working?.length) verifiedWrite(patch, working);
  if (staged?.length) verifiedWrite(stagedPatch, staged);
  const metadata = { groups, takeUpstream: [...take] };
  verifiedWrite(prefix + '.json', JSON.stringify(metadata, null, 2));
  return {
    patch: working?.length ? patch : stagedPatch,
    failed(stage, rolledBack) {
      fs.writeFileSync(prefix + '.json', JSON.stringify({ ...metadata, failed: true, stage, rolledBack }, null, 2));
    },
  };
}

// A symlink or a nested repository in a parent directory must never redirect a checkout.
function protectedParent(tree, name) {
  let dir = tree;
  for (const part of name.split('/').slice(0, -1)) {
    dir = path.join(dir, part);
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) break;
    if (!stat.isDirectory() || fs.existsSync(path.join(dir, '.git'))) return true;
  }
  return false;
}

// The recursive mkdir result can differ in form from path.dirname on Windows
// (a \\?\ prefix or another letter case), so compare normalized paths.
function samePath(a, b) {
  const norm = p => {
    const resolved = path.resolve(String(p).replace(/^\\\\\?\\/, ''));
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(a) === norm(b);
}

function strictlyInside(root, dir) {
  const rel = path.relative(root, dir);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function writeWorking(file, bytes, mode, created, root) {
  if (bytes === null) { fs.unlinkSync(file); return; }
  const first = fs.mkdirSync(path.dirname(file), { recursive: true });
  if (first && created) {
    // Record only directories this call created, never the tree itself or anything above it.
    for (let dir = path.dirname(file); root ? strictlyInside(root, dir) : dir !== path.dirname(dir); dir = path.dirname(dir)) {
      created.push(dir);
      if (samePath(dir, first)) break;
    }
  }
  const temp = file + '.carry-' + randomUUID();
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode });
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force: true }); }
}

// Git owns the real index lock. read-tree publishes the target index atomically
// as the last fallible operation. Earlier failures leave both index layers intact.
function publish(tree, { git, run, head, target, ref, original, index, plan, verify, backup }) {
  const detached = ref !== 'main' &&
    git('worktree', 'list', '--porcelain').split('\n').includes('branch refs/heads/main');
  const main = detached ? null : git('for-each-ref', '--format=%(objectname)', 'refs/heads/main');
  // A local main can itself contain work. Retain its history in the same ref transaction.
  const savedMain = main && git('rev-list', '--max-count=1', target + '..' + main)
    ? 'refs/heads/rescue/local-main-' + randomUUID() : null;
  const written = [], created = [];
  let advanced = false, headChanged = false;
  let carry;
  let stage = 'verify';
  const check = () => {
    if (!original.equals(fs.readFileSync(index)) || git('rev-parse', 'HEAD') !== head ||
        git('branch', '--show-current') !== ref || git('rev-parse', 'origin/main') !== target)
      throw new Error('tree changed during recovery');
  };
  try {
    check();
    verify();
    if (fs.existsSync(index + '.lock')) throw new Error('index.lock in use');
    stage = 'checkout';
    for (const [name, item] of plan) {
      if (same(item.local, item.after)) continue;
      const file = path.join(tree, name);
      if (protectedParent(tree, name) || !same(fileBytes(file), item.local)) throw new Error('concurrent edit: ' + name);
      if (!written.length) carry = backup?.();
      writeWorking(file, item.after, item.mode === '100755' ? 0o755 : 0o644, created, tree);
      written.push([file, item]);
    }
    check();
    for (const [file, item] of written)
      if (!same(fileBytes(file), item.after)) throw new Error('concurrent edit during checkout');
    if (!written.length) carry = backup?.();
    stage = 'update-ref';
    if (detached) {
      git('update-ref', '--no-deref', 'HEAD', target, head);
      headChanged = true;
    } else {
      if (savedMain) run(['update-ref', '--stdin'], {
        input: 'create ' + savedMain + ' ' + main + '\nupdate refs/heads/main ' + target + ' ' + main + '\n',
      });
      else git('update-ref', 'refs/heads/main', target, main);
      advanced = true;
      if (ref !== 'main') {
        git('symbolic-ref', 'HEAD', 'refs/heads/main');
        headChanged = true;
      }
    }
    stage = 'read-tree';
    if (!original.equals(fs.readFileSync(index))) throw new Error('index changed during recovery');
    git('read-tree', target);
    // The index is committed. An optional stat refresh must never trigger rollback.
    try { git('update-index', '-q', '--refresh'); } catch { /* status can refresh later */ }
    return { detached, patch: carry?.patch };
  } catch (error) {
    error.stage = stage;
    let rolledBack = true;
    try {
      if (headChanged) {
        if (ref) git('symbolic-ref', 'HEAD', 'refs/heads/' + ref);
        else git('update-ref', '--no-deref', 'HEAD', head);
      }
      if (advanced) {
        if (savedMain) run(['update-ref', '--stdin'], {
          input: 'update refs/heads/main ' + main + ' ' + target + '\ndelete ' + savedMain + ' ' + main + '\n',
        });
        else if (main) git('update-ref', 'refs/heads/main', main, target);
        else git('update-ref', '-d', 'refs/heads/main', target);
      }
    } finally {
      for (const [file, item] of written.reverse()) {
        if (same(fileBytes(file), item.after)) writeWorking(file, item.local, item.originalMode);
        else rolledBack = false;
      }
      for (const dir of created.sort((a, b) => b.length - a.length)) {
        try { fs.rmdirSync(dir); }
        // A directory left behind is harmless; keep the original error visible.
        catch (e) { if (!['ENOTEMPTY', 'ENOENT', 'EEXIST', 'EBUSY', 'EPERM'].includes(e.code)) throw e; }
      }
    }
    carry?.failed(stage, rolledBack);
    throw error;
  }
}

export function recover(tree, home, { apply = false, reset = false, push = false, takeUpstream = [] } = {}) {
  const { git, run, blob } = makeGit(tree);
  const head = git('rev-parse', '--verify', 'HEAD');
  const target = git('rev-parse', '--verify', 'origin/main^{commit}');
  const dir = git('rev-parse', '--absolute-git-dir');
  const index = path.join(dir, 'index');
  const original = fs.readFileSync(index);
  const ref = git('branch', '--show-current');
  const state = { git, run, blob, head, target, ref, original, index };
  if (apply && ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'].some(p => fs.existsSync(path.join(dir, p))))
    throw new Error('unfinished git operation');
  if (reset && apply) return resetRecover(tree, home, { ...state, push });
  const take = new Set(takeUpstream);
  const status = () => split(run(['status', '--porcelain=v1', '--no-renames', '-z', '-uall', '--ignore-submodules=none']));
  const records = status();
  const dirty = new Map(records.map(r => [r.slice(3), r.slice(0, 2)]));
  const groups = Object.fromEntries(carryLabels.map(k => [k, []]));
  let eol_only = 0;
  const held = groups.conflict;
  const plan = new Map();
  let mb;
  try { mb = git('merge-base', head, target); }
  catch (e) { if (e.status !== 1) throw e; }
  const entries = rev => new Map(split(run(['ls-tree', '-r', '-z', rev])).map(row => {
    const tab = row.indexOf('\t');
    const [mode, , id] = row.slice(0, tab).split(' ');
    return [row.slice(tab + 1), { mode, id }];
  }));
  const current = entries(head);
  const upstream = head === target ? current : entries(target);
  const base = !mb ? new Map() : mb === head ? current : mb === target ? upstream : entries(mb);
  const names = new Set(dirty.keys());
  for (const name of new Set([...current.keys(), ...upstream.keys(), ...base.keys()])) {
    const a = current.get(name), b = upstream.get(name), c = base.get(name);
    if (!mb || a?.id !== b?.id || a?.id !== c?.id || a?.mode !== b?.mode) names.add(name);
  }
  const ids = new Set();
  for (const name of names) {
    if (runtime(name) || !mb) continue;
    for (const entry of [current.get(name), upstream.get(name), base.get(name)])
      if (entry?.mode.startsWith('100')) ids.add(entry.id);
  }
  const blobs = readBlobs(run, ids);
  const oldGroups = Object.fromEntries(['改行だけ', '実行時のファイル', 'origin/main に同じ中身がある',
    'origin/main に無い中身の変更', '追跡していない新規', '除外'].map(k => [k, []]));
  const legacy = Object.values(oldGroups);
  for (const name of names) {
    if (runtime(name)) { groups.runtime.push(name); legacy[1].push(name); continue; }
    const code = dirty.get(name);
    const before = base.get(name), next = upstream.get(name), prev = current.get(name);
    if (!mb || [before, next, prev].some(e => e && !e.mode.startsWith('100')) || code?.includes('U')) {
      held.push(name);
      continue;
    }
    const file = path.join(tree, name);
    const outside = (code && excludedDirectory(name)) ||
      (code === '??' && path.posix.basename(name).startsWith('_'));
    if (name.endsWith('/')) {
      (upstream.has(name.slice(0, -1)) ? held : groups.local_keep).push(name);
      continue;
    }
    if (protectedParent(tree, name)) {
      (before?.id === next?.id ? groups.local_keep : held).push(name);
      continue;
    }
    let local;
    try { local = fileBytes(file); }
    catch (error) {
      if (error.code !== 'ENOTDIR' && !error.message.startsWith('unsupported path:')) throw error;
      (before?.id === next?.id ? groups.local_keep : held).push(name);
      continue;
    }
    const up = blobs.get(next?.id) ?? null;
    const ancestor = normalized(blobs.get(before?.id) ?? null);
    const ours = normalized(local), theirs = normalized(up);
    if (!apply && code) {
      const old = blobs.get(prev?.id) ?? null;
      const secret = scanSecret({ filePath: name, content: local?.toString() }).length ||
        (code[0] === 'M' || code[0] === 'A') && scanSecret({ filePath: name, content: blob(':' + name).toString() }).length;
      legacy[secret ? 5 : code === '??' ? 4 : !same(old, local) && same(ours, normalized(old)) ? 0 :
        same(ours, theirs) ? 2 : 3].push(name);
    }
    // Ignore only unstaged CRLF expansion of the exact HEAD blob. Upstream
    // content changes and explicit overrides still follow the normal plan.
    if (code === ' M' && prev && prev.id === next?.id && prev.mode === next.mode &&
        !take.has(name) && !same(local, up) && same(ours, up)) {
      eol_only++;
      continue;
    }
    let after = local, kind;
    if (take.has(name)) { kind = 'upstream_take'; after = up; }
    else if (outside) kind = same(ancestor, theirs) ? 'local_keep' : 'conflict';
    else if (same(ours, ancestor) || same(ours, theirs)) { kind = 'upstream_take'; after = up; }
    else if (same(ancestor, theirs)) kind = 'local_keep';
    else {
      after = mergeText(run, ours, ancestor, theirs);
      kind = after === null ? 'conflict' : 'three_way_merge';
    }
    groups[kind].push(name);
    const originalMode = local && fs.statSync(file).mode;
    plan.set(name, { local, up, after, originalMode, mode: next?.mode || prev?.mode || '100644' });
  }
  const result = { groups, eol_only, clean: !!mb && !held.length, held, head, ...(!apply && { oldGroups }) };
  if (!apply || !result.clean) return result;
  for (const name of take) if (!plan.has(name)) throw new Error('unknown override: ' + name);
  const staged = records.some(r => ![' ', '?'].includes(r[0]));
  if (head === target && !take.size && !groups.three_way_merge.length &&
      (!groups.upstream_take.length || (!staged && groups.upstream_take.every(name => {
        const item = plan.get(name);
        return same(item.local, item.after);
      })))) return result;
  const data = prepareCarry({ ...state, plan, take, staged });
  const backup = () => saveCarry(home, data, groups, take);
  const { detached, patch } = publish(tree, { ...state, plan, backup, verify() {
    for (const [name, item] of plan)
      if (!same(fileBytes(path.join(tree, name)), item.local)) throw new Error('concurrent edit: ' + name);
  } });
  return { ...result, head: target, patch, ...(detached && { detached }) };
}

function resetRecover(tree, home, state) {
  const { git, blob, run, head, target, push } = state;
  const labels = ['改行だけ', '実行時のファイル', 'origin/main に同じ中身がある', 'origin/main に無い中身の変更', '追跡していない新規'];
  const status = () => split(run(['status', '--porcelain=v1', '--no-renames', '-z', '-uall', '--ignore-submodules=none']));
  const records = status();
  const diffPaths = (...args) => split(run(['diff', '--no-renames', '--no-ext-diff', '--no-textconv', '--name-only', '-z', ...args]));
  const staged = new Set(diffPaths('--cached'));
  const upstream = new Set(split(run(['ls-tree', '-r', '--name-only', '-z', target])));
  const norm = b => b.toString('latin1').replaceAll('\r\n', '\n');
  const groups = Object.fromEntries(labels.map(key => [key, []]));
  const excluded = [], safe = [], files = new Map();

  for (const record of records) {
    const name = record.slice(3);
    if (runtime(name)) { groups[labels[1]].push(name); continue; }
    if (!/^(?:[ MAD][ MAD]|\?\?) /.test(record)) throw new Error('unsupported change: ' + name);
    const bytes = fileBytes(path.join(tree, name));
    const indexBytes = staged.has(name) && record[0] !== 'D' ? blob(':' + name) : null;
    let kind = record.startsWith('??') ? 4 : 3;
    if (/^( M|M |MM) /.test(record) && bytes && !bytes.includes(0)) {
      const base = blob(head + ':' + name);
      if (!base.equals(bytes) && norm(base) === norm(bytes) && (!indexBytes || norm(indexBytes) === norm(base))) kind = 0;
    }
    if (kind === 3) {
      const other = upstream.has(name) ? blob(target + ':' + name) : null;
      if (same(bytes, other) || (bytes && other && !bytes.includes(0) && norm(bytes) === norm(other))) kind = 2;
    }
    if ([bytes, indexBytes].some(b => scanSecret({ filePath: name, content: b?.toString() }).length)) {
      excluded.push(name);
      continue;
    }
    groups[labels[kind]].push(name);
    safe.push(name);
    files.set(name, bytes);
  }
  const result = { groups, excluded, clean: false, head };
  if ([...upstream].some(runtime)) throw new Error('origin/main still tracks runtime files');
  if (head === target && !records.length && (!state.ref || state.ref === 'main')) return { ...result, clean: true };

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-'));
  const privateIndex = path.join(temp, 'snapshot');
  const priv = (args, input) => run(args, { index: privateIndex, input }).trimEnd();
  const stamp = new Date().toISOString().replace(/\D/g, '') + '-' + randomUUID().slice(0, 8);
  try {
    priv(['read-tree', head]);
    const stagedSafe = safe.filter(p => staged.has(p));
    if (stagedSafe.length) {
      const entries = split(run(['ls-files', '--stage', '-z'])).filter(row => stagedSafe.includes(row.slice(row.indexOf('\t') + 1)));
      priv(['update-index', '--force-remove', '-z', '--stdin'], nul(stagedSafe));
      if (entries.length) priv(['update-index', '-z', '--index-info'], nul(entries));
    }
    const stagedTree = priv(['write-tree']);
    const add = safe.filter(p => files.get(p) || !staged.has(p) || !records.includes('D  ' + p));
    if (add.length) priv(['add', '-f', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], nul(add));
    const snapshot = priv(['write-tree']);
    const base = git('rev-parse', head + '^{tree}');
    const commit = (treeId, parent) => git('-c', 'user.name=Nightly', '-c', 'user.email=nightly',
      'commit-tree', treeId, '-p', parent, '-m', 'auto-session-rescue-' + stamp);
    for (const id of new Set([stagedTree, snapshot])) {
      for (const name of diffPaths('--diff-filter=AM', base, id)) {
        if (scanSecret({ filePath: name, content: blob(id + ':' + name).toString() }).length)
          throw new Error('excluded: ' + name);
      }
    }
    const layers = [head];
    if (stagedTree !== base && stagedTree !== snapshot) layers.push(commit(stagedTree, head));
    if (snapshot !== base || layers.length > 1) layers.push(commit(snapshot, layers.at(-1)));
    if (safe.length || git('rev-list', '--count', target + '..' + head) !== '0') {
      const branch = 'rescue/auto-session-' + stamp;
      const sha = layers.at(-1);

      git('update-ref', 'refs/heads/' + branch, sha, '');
      const patches = path.join(home, '.claude', 'rescue-patches');
      fs.mkdirSync(patches, { recursive: true });
      const patch = path.join(patches, stamp + '.patch');
      verifiedWrite(patch, run([...diffOptions, target, sha], { encoding: null }));
      Object.assign(result, { branch, patch });
      if (push && !excluded.length) {
        for (const commitId of git('rev-list', target + '..' + head).split('\n').filter(Boolean)) {
          for (const name of split(run(['diff-tree', '--root', '-m', '--no-commit-id', '-r', '--no-renames', '--diff-filter=AM', '--name-only', '-z', commitId]))) {
            if (scanSecret({ filePath: name, content: blob(commitId + ':' + name).toString() }).length) excluded.push(name);
          }
        }
        if (!excluded.length) git('push', 'origin', sha + ':refs/heads/' + branch);
      }
    }
    if (excluded.length) return result;

    const plan = new Map();
    for (const name of new Set([...safe, ...diffPaths(head, target)])) {
      if (runtime(name)) continue;
      const file = path.join(tree, name);
      const local = files.has(name) ? files.get(name) : fileBytes(file);
      if (local && !files.has(name) && !git('ls-tree', head, '--', name)) throw new Error('untracked collision: ' + name);
      const mode = upstream.has(name) ? git('ls-tree', target, '--', name).slice(0, 6) : null;
      if (mode && !mode.startsWith('100')) throw new Error('unsupported target: ' + name);
      plan.set(name, { local, mode, originalMode: local && fs.statSync(file).mode,
        after: mode ? blob(target + ':' + name) : null });
    }
    const ordinary = rows => rows.filter(r => !runtime(r.slice(3)));
    const { detached } = publish(tree, { ...state, plan, verify() {
      if (JSON.stringify(ordinary(status())) !== JSON.stringify(ordinary(records)) ||
          safe.some(name => !same(files.get(name), fileBytes(path.join(tree, name)))))
        throw new Error('tree changed during rescue');
    } });
    return { ...result, clean: true, head: target, ...(detached && { detached }) };
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

export function reportCarry(result, log) {
  if (result.eol_only) log('RESCUE_EOL_ONLY', String(result.eol_only));
  if (result.detached) log('RESCUE_CARRIED_DETACHED', result.head);
  if (result.held && !result.clean) log('RESCUE_HELD_CONFLICT',
    [result.held.length, ...result.held.slice(0, 5).map(p => p.replace(/[\r\n]/g, ' '))].join(' '));
  else if (result.clean) log('RESCUE_CARRIED', String(result.groups.local_keep.length + result.groups.three_way_merge.length));
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  const home = process.env.USERPROFILE || os.homedir();
  const tree = process.env.ORGIAST_NIGHTLY_REPO || path.join(home, '.claude', 'nightly-repo');
  try {
    if (!args.length || (args.length === 1 && args[0] === '--dry-run')) {
      const { groups, oldGroups, eol_only } = recover(tree, home);
      const carry = Object.fromEntries(Object.entries(groups).map(([k, paths]) => [k, { count: paths.length, paths }]));
      carry.eol_only = { count: eol_only };
      console.log(JSON.stringify({ ...oldGroups, carry }, null, 2));
    } else {
      const reset = args[0] === '--reset';
      const push = reset && args[1] === '--push';
      const takeUpstream = [];
      if (args[0] === '--apply') {
        for (let i = 1; i < args.length; i += 2) {
          if (args[i] !== '--take-upstream' || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('invalid override');
          takeUpstream.push(args[i + 1].replaceAll('\\', '/'));
        }
      } else if (!reset || args.length !== (push ? 2 : 1)) throw new Error('invalid recovery options');
      const result = await withRescueLock(path.join(home, '.claude', 'nightly-rescue-state.json'), console.log,
        () => recover(tree, home, { apply: true, reset, push, takeUpstream }));
      if (!reset) reportCarry(result, console.log);
      if (reset || result.clean) console.log(JSON.stringify(result));
      if (!result.clean) process.exitCode = 1;
    }
  } catch (error) {
    const reason = error.code || (error.status ? 'git failed: ' + error.status : error.message);
    console.error((error.stage || 'recover') + ': ' + reason);
    process.exitCode = 1;
  }
}
