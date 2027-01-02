import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { getSystemErrorMap } from 'node:util';
import { resolveToken } from './rules-repo-fetch.mjs';
import { privateRepo, verifyCopy } from './rules-source.mjs';

const api = 'https://api.github.com/repos/' + privateRepo;
const origin = 'https://github.com/' + privateRepo + '.git';
const copyEntries = ['manifest.json', 'INDEX.md', 'rules', 'portable-knowhow', 'protocols', 'archive', 'reserved'];
const bareEntries = ['HEAD', 'config', 'config.lock', 'objects', 'refs', 'FETCH_HEAD', 'FETCH_HEAD.lock',
  'shallow', 'shallow.lock', 'packed-refs', 'packed-refs.lock', 'info', 'logs', 'reftable'];
const quiet = {
  GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '',
  GCM_INTERACTIVE: 'never', GCM_GUI_PROMPT: 'false', GH_PROMPT_DISABLED: '1',
};

export class SyncFailure extends Error {}

// code や name も任意の文字列になり得るため、既知の種類だけを記録する。
const errorCodes = new Set([...getSystemErrorMap().values()].map(([code]) => code));
errorCodes.add('ENOTFOUND');
const errorNames = new Set(['Error', 'TypeError', 'SyntaxError', 'RangeError', 'ReferenceError',
  'URIError', 'AggregateError', 'AbortError', 'TimeoutError', 'NetworkError']);

function removeTemp(dir) {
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
  if (!password) throw new SyncFailure('no-credential');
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

function download(base, commit, token, env, spawn) {
  // 既存 clone、insteadOf、リダイレクト、トレース設定を経由しない。
  const cwd = fs.mkdtempSync(path.join(base, '.fetch-'));
  try {
    const clean = Object.fromEntries(Object.entries(env).filter(([key]) => !/^(GIT_|GH_|GITHUB_|GCM_)/i.test(key)));
    const gitEnv = { ...clean, ...quiet, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(cwd, 'empty') };
    function git(args, input) {
      const auth = args[0] === 'fetch' ? {
        GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
        GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from('x-access-token:' + token).toString('base64'),
      } : {};
      const result = spawn('git', ['-c', 'http.followRedirects=false', ...args], {
        cwd, input, env: { ...gitEnv, ...auth }, timeout: 120000, windowsHide: true, maxBuffer: 128 * 1024 * 1024,
      });
      if (result.status !== 0) {
        const code = result.stderr?.toString().match(/returned error: (401|403)\b/)?.[1];
        throw new SyncFailure(code ? 'http-' + code : 'git-' + args[0] + '-failed');
      }
      return result.stdout;
    }
    git(['init', '--bare', '--template=']);
    git(['fetch', '--no-tags', '--depth=1', '--no-recurse-submodules', origin, commit]);
    if (git(['rev-parse', 'FETCH_HEAD']).toString().trim() !== commit) throw new SyncFailure('wrong-commit');
    return readTree(git, commit);
  } finally {
    removeTemp(cwd);
  }
}

export async function fetchPrivateRules({ base, canReuse, env = process.env, deps = {} }) {
  try {
    const token = await credential(base, env, deps);
    async function get(suffix) {
      const url = api + suffix;
      const response = await (deps.fetch ?? fetch)(url, {
        headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'orgiast-private-rules-sync' },
        redirect: 'error', signal: AbortSignal.timeout(20000),
      });
      if (response.redirected || (response.url && response.url !== url)) throw new SyncFailure('wrong-origin');
      if (!response.ok) throw new SyncFailure('http-' + Number(response.status));
      return response.json();
    }
    const metadata = await get('');
    if (metadata.full_name !== privateRepo || metadata.clone_url !== origin) throw new SyncFailure('wrong-origin');
    if (metadata.private !== true || metadata.visibility !== 'private') throw new SyncFailure('not-private');
    const ref = await get('/git/ref/heads/main');
    const commit = ref.object?.sha;
    if (typeof commit !== 'string' || ref.ref !== 'refs/heads/main' || ref.object?.type !== 'commit' || !/^[a-f0-9]{40}$/.test(commit)) {
      throw new SyncFailure('invalid-ref');
    }
    if (canReuse(commit)) return { commit };
    const contents = download(base, commit, token, env, deps.spawnSync ?? spawnSync);
    try { return { commit, contents, ...verifyCopy(contents) }; }
    catch { throw new SyncFailure('invalid-manifest-or-content'); }
  } catch (error) {
    if (error instanceof SyncFailure) throw error;
    const failure = new SyncFailure('communication-failed');
    const { code, name } = error ?? {};
    failure.detail = errorCodes.has(code) ? code : errorNames.has(name) ? name : 'Error';
    throw failure;
  }
}
