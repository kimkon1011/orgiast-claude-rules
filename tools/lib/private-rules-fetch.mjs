import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { getSystemErrorMap } from 'node:util';
import { failed, networkKind, processKind, retryRead, SyncFailure } from './private-rules-failure.mjs';
import { resolveToken } from './rules-repo-fetch.mjs';
import { privateRepo, verifyCopy } from './rules-source.mjs';

const api = 'https://api.github.com/repos/' + privateRepo;
export const origin = 'https://github.com/' + privateRepo + '.git';
const copyEntries = ['manifest.json', 'INDEX.md', 'rules', 'portable-knowhow', 'protocols', 'archive', 'reserved'];
const bareEntries = ['HEAD', 'config', 'config.lock', 'objects', 'refs', 'FETCH_HEAD', 'FETCH_HEAD.lock',
  'shallow', 'shallow.lock', 'packed-refs', 'packed-refs.lock', 'info', 'logs', 'reftable'];
const quiet = {
  GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '',
  GCM_INTERACTIVE: 'never', GCM_GUI_PROMPT: 'false', GH_PROMPT_DISABLED: '1',
};

export { SyncFailure };

// code や name も任意の文字列になり得るため、既知の種類だけを記録する。
const errorCodes = new Set([...getSystemErrorMap().values()].map(([code]) => code));
errorCodes.add('ENOTFOUND');
const errorNames = new Set(['Error', 'TypeError', 'SyntaxError', 'RangeError', 'ReferenceError',
  'URIError', 'AggregateError', 'AbortError', 'TimeoutError', 'NetworkError']);

function safeErrorName(error) {
  const { code, name } = error ?? {};
  return errorCodes.has(code) ? code : errorNames.has(name) ? name : 'Error';
}

export function removeTemp(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch { /* Windows のロックが続く場合は次回以降に回収する。 */ }
}

export function cleanupStaleTemps(base) {
  let names;
  try { names = fs.readdirSync(base); }
  catch { return; }
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const name of names) {
    // 専用保存先の直下で mkdtempSync が付ける6文字の名前だけを扱う。
    if (!/^\.(?:fetch|stage)-[A-Za-z0-9]{6}$/.test(name)) continue;
    const dir = path.join(base, name);
    try {
      const stat = fs.lstatSync(dir);
      if (!stat.isDirectory() || stat.mtimeMs > cutoff) continue;
      // .fetch-backup など名前が偶然一致しても、想定外の項目があれば残す。
      const entries = name.startsWith('.fetch-') ? bareEntries : copyEntries;
      if (fs.readdirSync(dir).every(entry => entries.includes(entry))) removeTemp(dir);
    } catch { /* 参照できない項目があっても他の回収と同期を続ける。 */ }
  }
}

async function credential(base, env, deps) {
  const childEnv = Object.fromEntries(Object.entries(env).filter(([name]) =>
    !/^(GIT_(TRACE.*|CURL_VERBOSE|DIR|WORK_TREE)|GCM_TRACE.*|GH_DEBUG)$/i.test(name)));
  const options = { cwd: base, env: { ...childEnv, ...quiet, GIT_CEILING_DIRECTORIES: path.dirname(base) } };
  const token = await resolveToken({ deps: { env, execFile: (command, args, defaults, cb) =>
    (deps.execFile ?? execFile)(command, args, { ...defaults, ...options }, cb) } });
  if (token) return token;
  // Git の既定ヘルパーに保存済みの資格だけを問い合わせる。標準エラーは転送しない。
  const result = (deps.spawnSync ?? spawnSync)('git',
    ['-c', 'credential.interactive=false', '-c', 'core.askPass=', 'credential', 'fill'], {
      input: 'url=' + origin + '\n\n', encoding: 'utf8', ...options,
      windowsHide: true, timeout: 15000,
    });
  const password = result.status === 0 && result.stdout.match(/^password=([^\r\n]+)/m)?.[1];
  if (!password) throw failed(deps, 'no-credential', 'credential', processKind(result));
  return password;
}

// checkout や改行変換を介さず、対象ツリーの通常ファイルだけをまとめて読む。
function readTree(git, commit) {
  const tree = git(['ls-tree', '-rz', commit, '--', ...copyEntries]).toString('utf8');
  const entries = tree.split('\0').filter(Boolean).map(line => {
    const match = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(line);
    if (!match) throw new SyncFailure('invalid-tree');
    return { id: match[1], name: match[2] };
  });
  if (!entries.length) throw new SyncFailure('empty-tree');
  const output = git(['cat-file', '--batch'], entries.map(e => e.id + '\n').join(''));
  const files = new Map();
  let start = 0;
  for (const { name, id } of entries) {
    const end = output.indexOf(10, start);
    const header = output.toString('ascii', start, end).match(/^([a-f0-9]{40}) blob (\d+)$/);
    if (!header || header[1] !== id || end < 0) throw new SyncFailure('incomplete-fetch');
    start = end + 1 + Number(header[2]);
    if (output[start] !== 10) throw new SyncFailure('incomplete-fetch');
    files.set(name, output.subarray(end + 1, start));
    start++;
  }
  if (start !== output.length || files.size !== entries.length) throw new SyncFailure('invalid-tree');
  return files;
}

async function download(base, commit, gitEnv, deps) {
  const spawn = deps.spawnSync ?? spawnSync;
  // 既存 clone、insteadOf、リダイレクト、トレース設定を経由しない。
  const cwd = fs.mkdtempSync(path.join(base, '.fetch-'));
  try {
    function git(args, input) {
      const result = spawn('git', ['-c', 'http.followRedirects=false', ...args], {
        cwd, input, env: gitEnv(args[0] === 'fetch'), timeout: 120000, windowsHide: true, maxBuffer: 128 * 1024 * 1024,
      });
      if (result.error || result.status !== 0) {
        const kind = processKind(result, args[0] === 'fetch');
        const stage = 'git-' + args[0];
        const reason = ['http-401', 'http-403'].includes(kind) ? kind : stage + '-failed';
        throw failed(deps, reason, stage, kind);
      }
      return result.stdout;
    }
    git(['init', '--bare', '--template=']);
    await retryRead(deps, () => git(['fetch', '--no-tags', '--depth=1', '--no-recurse-submodules', origin, commit]));
    if (git(['rev-parse', 'FETCH_HEAD']).toString().trim() !== commit) throw new SyncFailure('wrong-commit');
    return readTree(git, commit);
  } finally {
    removeTemp(cwd);
  }
}

// 読み取りと更新で同じ認証・送信先検査を使う。資格は通信する Git にだけ渡す。
export async function openPrivateRules({ base, env = process.env, deps = {} }) {
  const token = await credential(base, env, deps);
  const clean = Object.fromEntries(Object.entries(env).filter(([key]) => !/^(GIT_|GH_|GITHUB_|GCM_)/i.test(key)));
  function gitEnv(authenticated = false) {
    const auth = authenticated ? {
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
      GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from('x-access-token:' + token).toString('base64'),
    } : {};
    return { ...clean, ...quiet, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...auth };
  }
  function get(suffix) {
    const url = api + suffix;
    return retryRead(deps, async () => {
      try {
        const response = await (deps.fetch ?? fetch)(url, {
          headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'orgiast-private-rules-sync' },
          redirect: 'error', signal: AbortSignal.timeout(20000),
        });
        if (response.redirected || (response.url && response.url !== url)) throw failed(deps, 'wrong-origin', 'github-api', 'rejected');
        if (!response.ok) {
          const code = response.status;
          const kind = Number.isInteger(code) && code >= 100 && code < 600 ? 'http-' + code : 'other';
          throw failed(deps, kind, 'github-api', kind);
        }
        return await response.json();
      } catch (error) {
        if (error instanceof SyncFailure) throw error;
        const failure = failed(deps, 'communication-failed', 'github-api', networkKind(error));
        failure.detail = safeErrorName(error);
        throw failure;
      }
    });
  }
  async function main() {
    const metadata = await get('');
    if (metadata.full_name !== privateRepo || metadata.clone_url !== origin) throw failed(deps, 'wrong-origin', 'github-api', 'rejected');
    if (metadata.private !== true || metadata.visibility !== 'private') throw failed(deps, 'not-private', 'github-api', 'rejected');
    const ref = await get('/git/ref/heads/main');
    const commit = ref.object?.sha;
    if (typeof commit !== 'string' || ref.ref !== 'refs/heads/main' || ref.object?.type !== 'commit' || !/^[a-f0-9]{40}$/.test(commit)) {
      throw failed(deps, 'invalid-ref', 'github-api', 'other');
    }
    return commit;
  }
  return { main, gitEnv };
}

export async function fetchPrivateRules({ base, canReuse, env = process.env, deps = {} }) {
  try {
    const { main, gitEnv } = await openPrivateRules({ base, env, deps });
    const commit = await main();
    if (canReuse(commit)) return { commit };
    const contents = await download(base, commit, gitEnv, deps);
    try { return { commit, contents, ...verifyCopy(contents) }; }
    catch { throw new SyncFailure('invalid-manifest-or-content'); }
  } catch (error) {
    if (error instanceof SyncFailure) throw error;
    const failure = new SyncFailure('communication-failed');
    failure.detail = safeErrorName(error);
    throw failure;
  }
}
