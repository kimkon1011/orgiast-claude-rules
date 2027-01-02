import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const repo = 'kimkon1011/orgiast-claude-rules';
const api = `https://api.github.com/repos/${repo}`;
const archive = `https://github.com/${repo}/archive/refs/heads/main.zip`;

export async function resolveToken({ token, deps = {} }) {
  try {
    if (token !== undefined) return token;
    if (deps.resolveToken) return await deps.resolveToken();
    const env = deps.env ?? process.env;
    if (env.GH_TOKEN || env.GITHUB_TOKEN) return env.GH_TOKEN || env.GITHUB_TOKEN;
    const run = promisify(deps.execFile || execFile);
    const output = await run('gh', ['auth', 'token', '--hostname', 'github.com'],
      { windowsHide: true, encoding: 'utf8', timeout: 10000 });
    return (output.stdout ?? output).trim();
  } catch { return null; }
}

function worktrees() {
  const home = process.env.ORGIAST_HOME || os.homedir();
  return [process.env.ORGIAST_REPO, path.join(home, '.claude', 'nightly-repo'),
    path.join(home, 'orgiast-claude-rules'), path.join(home, 'Downloads', 'orgiast-claude-rules')];
}

function encodePath(value) {
  const parts = value.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[\\\0]/.test(part))) return null;
  return parts.map(encodeURIComponent).join('/');
}

// 最新の指示が必要な呼び出しは repoPath: false でローカルの古い main を使わない。
export async function fetchRulesFile(filePath, options = {}) {
  const { ref = 'main', repoPath, deps = {} } = options;
  const name = encodePath(filePath);
  const branch = encodePath(ref);
  if (!name || !branch || ref.startsWith('-')) return { ok: false, reason: 'invalid path or ref' };
  const candidates = repoPath === false ? [] : [repoPath ?? worktrees()].flat();
  for (const dir of new Set(candidates)) {
    if (!dir || !fs.existsSync(path.join(dir, '.git'))) continue;
    try {
      const run = promisify(deps.execFile || execFile);
      const output = await run('git', ['-C', dir, 'show', `${ref}:${filePath}`],
        { windowsHide: true, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024, timeout: 15000 });
      const content = output.stdout ?? output;
      if (content) return { ok: true, content, source: `worktree:${dir}` };
    } catch { /* git の stderr は返さない */ }
  }

  const token = await resolveToken(options);
  const request = deps.fetch || fetch;
  if (token || options.publicApi) {
    try {
      const headers = { Accept: 'application/vnd.github.raw', 'User-Agent': 'orgiast-rules-repo-fetch' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await request(`${api}/contents/${name}?ref=${encodeURIComponent(ref)}`,
        { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
      const content = response.ok && await response.text();
      if (content && (!token || !content.includes(token))) return { ok: true, content, source: 'api' };
    } catch { /* 公開中は raw も試す */ }
  }
  try {
    const response = await request(`https://raw.githubusercontent.com/${repo}/${branch}/${name}`,
      { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(15000) });
    const content = response.ok && await response.text();
    if (content && (!token || !content.includes(token))) return { ok: true, content, source: 'raw' };
  } catch { /* 例外や応答本文をログに渡さない */ }
  return { ok: false, reason: '全経路失敗' };
}

export async function fetchRulesZip(options = {}) {
  const token = await resolveToken(options);
  const request = options.deps?.fetch || fetch;
  const signal = AbortSignal.timeout(60000);
  try {
    let response;
    if (token) {
      response = await request(`${api}/zipball/main`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
        redirect: 'manual', signal,
      });
      if (response.status === 302) {
        const url = new URL(response.headers.get('location'));
        if (url.origin !== 'https://codeload.github.com' || url.username || url.password) throw Error();
        response = await request(url.href, { redirect: 'error', signal });
      }
    } else {
      response = await request(archive, { signal });
    }
    if (!response.ok) throw Error();
    return Buffer.from(await response.arrayBuffer());
  } catch { throw new Error('repo zip download failed'); }
}

// 版の照合は公開時にも API を使う。呼び出し元に認証情報は渡さない。
export async function fetchRulesTree(timeoutMs = 8000, deps = {}) {
  const token = await resolveToken({ deps });
  const headers = { 'User-Agent': 'orgiast-rules-repo-fetch' };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const response = await (deps.fetch || fetch)(`${api}/git/trees/main?recursive=1`, {
      headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw Error();
    const content = await response.text();
    if (token && content.includes(token)) throw Error();
    return JSON.parse(content);
  } catch { throw new Error('GitHub tree fetch failed'); }
}
