import fs from 'node:fs';
import { readClaudeMdParts } from './lib/claude-md-source.mjs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { buildPcIdentityIndex } from './fleet-pc-identity.mjs';
import { RULES_NOTICE, readRuleSource } from './rules-canon.mjs';
import { isEntry } from './is-entry.mjs';

const { join, basename, dirname, relative, resolve } = path;
const kinds = 'repo repo-copy protected-file settings-hook settings-env settings-permission claude-md rule-file memory workdir-instruction other-ai scheduled-task send-override'.split(' ');
const ignored = new Set(['node_modules', '.git', '.venv', 'dist', 'build']);
const privateName = /\.(env|pem|key)$|^(credentials|token).*\.json$|secret|oauth/i;
const sendName = /send|gate|approv|beeper|context|premise/i;
const sendText = /送信|送る|送って|承認|下書き|注記|メール|LINE|Beeper|Discord|send|approve|draft/i;
const slash = s => s.replaceAll('\\', '/');
const normalize = s => s.replace(/\r\n?/g, '\n');
const hash = s => createHash('sha256').update(Buffer.isBuffer(s) ? s : normalize(s)).digest('hex');
const short = s => hash(s).slice(0, 12);
const classify = (s, ref) => ref == null ? 'local-only' : hash(s) === hash(ref) ? 'common' : 'local-diff';
const inside = (root, p) => {
  const r = relative(root, p);
  return !path.isAbsolute(r) && r !== '..' && !r.startsWith('..' + path.sep);
};
const mask = s => s.replace(/[\w.%+-]+@[\w.-]+/g, '[伏せ]')
  .replace(/(?<!\d)(?:\+?\d[ ().-]*){8,14}\d(?!\d)/gi, '[伏せ]')
  .replace(/\b(?:Bearer\s+|sk-|gh[pousr]_|github_pat_|xox[baprs]-|AIza)[\w.+/=-]+/gi, '[伏せ]')
  .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[伏せ]');
const scrub = s => mask(s).replace(/(?:[\w.-]+["']?\s*=|(?:token|password|secret|api[_-]?key)["']?\s*:)\s*[^\n]*/gi, '[伏せ]');
const parse = s => JSON.parse(s.replace(/^\uFEFF/, ''));
const object = v => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error();
  return v;
};

// 親のジャンクションもたどらない。存在しない任意の対象は読み飛ばす。
function stat(p) {
  if (/^[\\/]{2}/.test(p)) throw Error();
  let part = path.parse(p).root;
  let st;
  for (const name of p.slice(part.length).split(path.sep)) {
    part = join(part, name);
    st = fs.lstatSync(part, { throwIfNoEntry: false });
    if (!st) return;
    if (st.isSymbolicLink()) throw Error();
  }
  return st;
}
function read(p, encoding = 'utf8') {
  const st = stat(p);
  if (!st) return;
  if (!st.isFile()) throw Error();
  return fs.readFileSync(p, encoding);
}
function first(files, encoding) {
  for (const p of files) {
    const s = read(p, encoding);
    if (s !== undefined) return s;
  }
}
function identify(home, repo) {
  const host = os.hostname();
  try {
    const id = read(join(home, '.claude/fleet-pc-id'))?.trim();
    if (id && /^[\w.-]+$/.test(id)) return id;
  } catch {}
  for (const base of [join(home, '.claude'), repo]) {
    try {
      const map = parse(read(join(base, 'fleet-pc-map.json')));
      const row = map[host];
      const label = (typeof row === 'string' ? row : row?.label) || buildPcIdentityIndex(map).find(host)?.label;
      if (typeof label === 'string' && label) return label;
    } catch {}
  }
  return host;
}
const spawnOptions = { windowsHide: true, timeout: 30000, maxBuffer: 32 * 1024 ** 2, stdio: ['ignore', 'pipe', 'ignore'] };
function gitInfo(repo) {
  const unknown = { head: 'unknown', branch: 'unknown', changed: 'unknown' };
  try {
    if (!stat(join(repo, '.git'))) return unknown;
    const git = (...args) => execFileSync('git', ['-C', repo, '--no-optional-locks', '-c', 'core.fsmonitor=false', ...args],
      { ...spawnOptions, windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' } });
    const head = git('rev-parse', 'HEAD').trim();
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
    const rows = git('status', '--porcelain', '-z', '-uall', '--ignore-submodules=all').split('\0');
    const changed = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      changed.push(row.slice(3));
      if (/[RC]/.test(row.slice(0, 2))) changed.push(rows[++i]);
    }
    return { head, branch, changed: changed.filter(p => /^(tools|config|rules|hooks|skills)\//.test(p)) };
  } catch { return unknown; }
}

function windowsTasks() {
  if (process.platform !== 'win32') return '';
  return execFileSync('schtasks', ['/query', '/fo', 'csv', '/v'], { ...spawnOptions, windowsHide: true });
}
function decodeTasks(bytes) {
  if (typeof bytes === 'string') return bytes;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('shift_jis').decode(bytes); }
}
function taskFields(line) {
  const row = [];
  let field = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' && quoted && line[i + 1] === '"') { field += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === ',') { row.push(field.trim()); field = ''; }
    else field += c;
  }
  row.push(field.trim());
  return { row, quoted };
}

export function parseTasks(csv) {
  const lines = normalize(decodeTasks(csv).replace(/^\uFEFF/, '')).split('\n').filter(line => line.trim());
  if (!lines.length) return [];
  const firstLine = lines.shift();
  const { row: header } = taskFields(firstLine);
  const column = (re, fallback) => {
    const i = header.findIndex(s => re.test(s.replace(/\s/g, '')));
    if (i < 0 && header.length && header.length <= fallback) throw Error();
    return i < 0 ? fallback : i;
  };
  const name = column(/^(TaskName|タスク名)$/i, 1), status = column(/^(Status|状態|ステータス)$/i, 3);
  const last = column(/^(LastRunTime|前回の実行時刻|前回の実行時間|最終実行日時)$/i, 5);
  const cmd = column(/^(TaskToRun|実行するタスク|タスクの実行|コマンド)$/i, 8);
  const tasks = [];
  for (const line of lines) {
    if (line === firstLine) continue;
    let { row, quoted } = taskFields(line);
    let truncated = false;
    // schtasks /query /fo csv /v は「実行するタスク」内の " をエスケープせず長いコマンドを途中で切る。
    // 従来の taskFields が quoted/列不足になったら外側の " を外して '","' で分割し直す。
    if (quoted || row.length < header.length) {
      const fb = line.replace(/^"|"$/g, '').split('","');
      if (fb.length === header.length) { row = fb; quoted = false; truncated = true; }
    }
    if (!/^Orgiast/i.test(path.win32.basename(row[name] || ''))) continue;
    if (quoted || row.length < header.length) tasks.push({ error: true });
    else tasks.push({ name: row[name], status: row[status], lastRun: row[last], command: row[cmd], ...(truncated ? { truncated: true } : {}) });
  }
  return tasks;
}

function splitClaude(text) {
  const managed = [], sections = [];
  let local = normalize(text).replace(/^\uFEFF/, '');
  if (local.startsWith(RULES_NOTICE.trimEnd())) {
    managed.push(RULES_NOTICE.trimEnd());
    local = local.slice(RULES_NOTICE.trimEnd().length).replace(/^\n/, '');
  }
  // 同じ名前の終端までを一括で扱い、内部の見出しを数えない。
  local = local.replace(/^<!-- BEGIN: ([^\n]*?共通ルール|絶対ルール|ふわ優先・GB-\d+追記)(?: [^\n]*)? -->\n[\s\S]*?^<!-- END: \1 -->[ \t]*(?:\n|$)/gm,
    block => { managed.push(block.trimEnd()); return ''; });
  let heading = '', lines = [], fence;
  function finish() {
    const body = lines.join('\n').replace(/\n+$/, '');
    if (body.trim()) sections.push({ heading, lines: lines.length, body, digest: hash(body) });
    lines = [];
  }
  for (const line of local.replace(/\n$/, '').split('\n')) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = null;
    }
    const title = !fence && line.match(/^ {0,3}#{1,6}\s+(.+)/);
    if (title) { finish(); heading = title[1].trim(); }
    lines.push(line);
  }
  finish();
  return { managed, sections };
}

function envKeys(text) {
  const keys = new Set();
  let quote;
  for (let line of normalize(text).split('\n')) {
    if (!quote) {
      const m = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*=\s*/);
      if (!m) continue;
      if (sendName.test(m[1])) keys.add(m[1]);
      line = line.slice(m[0].length);
      if (!/^["'`]/.test(line)) continue;
      quote = line[0];
      line = line.slice(1);
    }
    // 複数行の値に含まれる代入行は変数名にしない。
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '\\') i++;
      else if (line[i] === quote) { quote = null; break; }
    }
  }
  return keys;
}

function tomlKeys(text) {
  const keys = new Set();
  let multiline;
  for (const line of normalize(text).split('\n')) {
    if (multiline) { if (line.includes(multiline)) multiline = null; continue; }
    const m = line.match(/^\s*(?:\[{1,2}([\w.-]+)\]{1,2}|["']?([\w.-]+)["']?\s*=)/);
    if (m) keys.add(m[1] || m[2]);
    const delimiter = line.match(/=\s*("""|''')/)?.[1];
    if (delimiter && line.split(delimiter).length === 2) multiline = delimiter;
  }
  return [...keys];
}

export function inventory(options = {}, { readTasks = windowsTasks, readGit = gitInfo } = {}) {
  const now = new Date();
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), '-', now.getHours(), now.getMinutes()]
    .map(n => typeof n === 'number' ? String(n).padStart(2, '0') : n).join('');
  const home = resolve(options.home || os.homedir()), base = join(home, '.claude');
  const repo = resolve(options.repo || join(base, 'nightly-repo'));
  const roots = options.roots?.split(',').filter(Boolean).map(r => resolve(r.trim())) || [join(home, 'Downloads'), join(home, 'gb-reports')];
  const out = resolve(options.out || join(base, 'local-rules-inventory', stamp));
  if (stat(out) && fs.readdirSync(out).length) throw Error();
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  const homePattern = new RegExp(slash(home).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=/|$|["\'\\s])', 'gi');
  const display = s => mask(slash(s).replace(homePattern, '~'));
  const pc = mask(options.pc || identify(home, repo));
  const items = [], memoryCounts = Object.create(null);
  const counts = Object.fromEntries(kinds.map(k => [k, ['repo-copy', 'protected-file'].includes(k)
    ? { total: 0 } : { common: 0, 'local-diff': 0, 'local-only': 0, distributed: 0 } ]));
  function add(kind, cls, fields) {
    const group = counts[kind];
    const key = cls ?? 'total';
    group[key] = (group[key] || 0) + 1;
    items.push({ kind, class: cls, ...fields });
  }
  function attempt(kind, p, fn, label = display(p)) {
    try { return fn(); }
    catch { add(kind, 'error', { path: label, error: true }); }
  }
  function entries(kind, dir) {
    return attempt(kind, dir, () => stat(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) || [];
  }
  const copies = new Set();
  const dirKey = dir => process.platform === 'win32' ? dir.toLowerCase() : dir;
  for (const e of entries('repo-copy', base)) {
    const dir = join(base, e.name);
    if (!e.isDirectory() || inside(out, dir)) continue;
    attempt('repo-copy', dir, () => {
      const marker = stat(join(dir, '.git'));
      if (!marker) return;
      copies.add(dirKey(dir));
      add('repo-copy', undefined, { path: display(dir), gitType: marker.isFile() ? 'file' : 'directory',
        date: stat(dir).mtime.toISOString().slice(0, 10) });
    });
  }
  const inCopy = dir => inside(base, dir) && copies.has(dirKey(join(base, relative(base, dir).split(path.sep)[0])));
  function walk(kind, dir, visit, depth = Infinity) {
    if (inside(out, dir) || inside(repo, dir) || inCopy(dir) || inside(join(base, 'rules-ref'), dir)) return;
    for (const e of entries(kind, dir)) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth && !ignored.has(e.name.toLowerCase())) walk(kind, p, visit, depth - 1);
      } else if (!inside(out, p) && !inside(repo, p)) visit(p);
    }
  }
  const copied = new Set();
  function copy(p, text, cls) {
    if (!options['with-bodies'] || cls === 'common' || cls === 'distributed' || copied.has(p) || !text.trim()) return;
    if (privateName.test(basename(p)) || !/\.(md|txt|mjs|cjs|js|py|ps1|sh|cmd|bat)$|^\.cursorrules$/i.test(basename(p))) return;
    if (/\0|\uFFFD|-----BEGIN .*PRIVATE KEY|(?:password|token|secret|api[_-]?key|authorization)\s*["']?\s*[:=]/i.test(text)) return;
    const root = roots.find(r => inside(r, p));
    const rel = inside(home, p) ? relative(home, p) : join('_external', short(root), relative(root, p));
    const dest = join(out, 'bodies', mask(rel));
    if (!inside(join(out, 'bodies'), dest)) throw Error();
    fs.mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    fs.writeFileSync(dest, scrub(text), { flag: 'wx', mode: 0o600 });
    copied.add(p);
  }
  if (options['with-bodies']) fs.mkdirSync(join(out, 'bodies'));
  const state = readGit(repo);
  const changed = Array.isArray(state.changed) ? state.changed : null;
  const repoData = { head: state.head, branch: mask(state.branch), changed: changed?.map(display) ?? 'unknown' };
  add('repo', !changed ? 'error' : changed.length ? 'local-diff' : 'common', repoData);
  for (const file of ['config/send-directives.json', 'config/internal-senders.json']) {
    const dirty = changed?.includes(file);
    add('send-override', !changed ? 'error' : dirty ? 'local-diff' : 'common',
      { source: 'repo', path: file, changed: dirty ?? 'unknown' });
  }

  function commandInfo(raw) {
    const cmd = slash(raw).replace(/%USERPROFILE%|\$env:USERPROFILE|\$HOME|~(?=\/)/gi, () => slash(home));
    const target = slash(repo).toLowerCase() + '/';
    const at = cmd.toLowerCase().indexOf(target);
    const pointsToRepo = at >= 0 && (!at || /[\s"']/.test(cmd[at - 1])) && !cmd.includes('/../');
    // 引数の値は捨て、実行ファイル・スクリプトとオプション名を残す。
    const parts = cmd.match(/"[^"]*"|'[^']*'|[^\s]+/g) || [];
    const command = parts.map((part, i) => {
      if (part.includes('=')) return part.split('=')[0].replace(/[^\w.-]/g, '') + '=[伏せ]';
      if (/^--?[\w-]+$/.test(part) || /^["']?[^;&|<>?]+\.(exe|mjs|cjs|js|py|ps1|cmd|bat|sh)["']?$/i.test(part)
        || (!i && /^[\w./:-]+$/.test(part))) return display(part);
      return '[伏せ]';
    }).join(' ');
    return { command, pointsToRepo };
  }
  attempt('scheduled-task', 'schtasks', () => {
    for (const task of parseTasks(readTasks())) {
      if (task.error) { add('scheduled-task', 'error', task); continue; }
      const info = commandInfo(task.command);
      add('scheduled-task', info.pointsToRepo ? 'common' : 'local-only',
        { name: mask(task.name), status: mask(task.status), lastRun: mask(task.lastRun), ...info, ...(task.truncated ? { truncated: true } : {}) });
    }
  });
  const envName = (p, name, cls) => {
    if (sendName.test(name)) add('send-override', cls, { source: 'env', path: display(p), name: mask(name) });
  };
  for (const name of ['settings.json', 'settings.local.json']) {
    const p = join(base, name);
    attempt('settings-hook', p, () => {
      const s = read(p);
      if (s === undefined) return;
      const settings = object(parse(s));
      const ref = object(parse(first([join(repo, '.claude', name), join(repo, name)]) ?? '{}'));
      const file = { path: display(p) };
      for (const key of Object.keys(object(settings.env ?? {}))) {
        const cls = classify(JSON.stringify(settings.env[key]), JSON.stringify(ref.env?.[key]));
        add('settings-env', cls, { ...file, name: mask(key) });
        envName(p, key, cls);
      }
      if (settings.permissions) {
        const perm = object(settings.permissions);
        const mode = perm.defaultMode;
        const fields = { ...file, defaultMode: typeof mode === 'string' && /^[\w-]+$/.test(mode) ? mode : null };
        for (const key of ['allow', 'deny', 'ask']) {
          if (!Array.isArray(perm[key] ?? [])) throw Error();
          fields[key] = perm[key]?.length ?? 0;
        }
        add('settings-permission', classify(JSON.stringify(perm), JSON.stringify(ref.permissions)), fields);
      }
      for (const [event, groups] of Object.entries(object(settings.hooks ?? {}))) {
        for (const group of groups) {
          for (const hook of group.hooks ?? [group]) {
            if (typeof hook.command !== 'string') continue;
            const info = commandInfo(hook.command);
            const candidates = ref.hooks?.[event]?.filter(g => g.matcher === group.matcher).flatMap(g => g.hooks ?? [g]) ?? [];
            const cls = candidates.length ? candidates.some(h => h.command && hash(h.command) === hash(hook.command)) ? 'common' : 'local-diff'
              : info.pointsToRepo ? 'common' : 'local-only';
            add('settings-hook', cls, { ...file, event: mask(event), matcher: scrub(String(group.matcher ?? '')), ...info });
          }
        }
      }
    });
  }

  const protectedFiles = new Set();
  function protect(p, st) {
    if (protectedFiles.has(p)) return;
    protectedFiles.add(p);
    add('protected-file', undefined, { path: display(p), size: st.size, protected: true });
  }
  function fileItem(kind, p, refs, extra = () => ({}), label = display(p), fixedClass) {
    attempt(kind, p, () => {
      const st = stat(p);
      if (!st) return;
      const fields = { path: label, size: st.size };
      if (privateName.test(basename(p))) {
        protect(p, st);
        return;
      }
      if (!st.isFile()) throw Error();
      const bytes = fs.readFileSync(p);
      const text = bytes.toString('utf8');
      const binary = text.includes('\0') || text.includes('\uFFFD');
      const content = binary ? bytes : text;
      const ref = typeof refs === 'function' ? refs(text) : first(refs, binary ? null : 'utf8');
      const cls = fixedClass ?? classify(content, ref);
      if (/\.json$/i.test(p)) parse(text);
      add(kind, cls, { ...fields, sha256: short(content), ...extra(text, cls) });
      copy(p, text, cls);
    }, label);
  }
  const md = join(base, 'CLAUDE.md');
  attempt('claude-md', md, () => {
    if (!stat(md)) return;
    const { current, generation, source, organization } = readClaudeMdParts(md);
    // 分割前の順序で境界を判定し、組織の先頭案内は別文書として照合する。
    const { managed, sections } = splitClaude(current);
    if (generation) {
      for (const text of [source, organization]) {
        const part = splitClaude(text);
        managed.push(...part.managed);
        sections.push(...part.sections);
      }
    }
    const blocks = [], headings = new Map();
    function indexSource(text) {
      const source = splitClaude(text);
      blocks.push(...source.managed);
      // 配布ブロックから見出しだけが残った場合にも照合する。
      for (const block of source.managed) {
        if (!block.startsWith('<!-- BEGIN:')) continue;
        const inner = block.split('\n').slice(1, -1).join('\n');
        source.sections.push(...splitClaude(inner).sections.filter(s => s.heading));
      }
      for (const { heading, digest } of source.sections) {
        if (!headings.has(heading)) headings.set(heading, new Set());
        headings.get(heading).add(digest);
      }
    }
    const sources = new Set(['.claude/CLAUDE.md', 'CLAUDE.md', 'CLAUDE.md.template', 'ONBOARDING.md',
      'docs/mission.md', 'rules/grobo-direct-work.md', 'tools/claude-md-preferences.md', 'tools/claude-md-followup.md']);
    for (const e of entries('claude-md', join(repo, 'tools'))) {
      if (/^claude-md-.*\.md$/i.test(e.name) && !privateName.test(e.name)) sources.add('tools/' + e.name);
    }
    // 案内文に置き換わった配布元は正本からも復元する。
    const mapped = new Set(attempt('claude-md', repo, () => {
      const map = read(join(repo, 'config/rules-source-map.json'));
      if (!map) return [];
      stat(join(repo, 'RULES-MASTER.md'));
      stat(join(repo, 'rules/grobo-direct-work.md'));
      return parse(map).sources.filter(e => e.origin === 'repo').map(e => e.relative);
    }));
    for (const rel of sources) {
      const file = join(repo, rel);
      attempt('claude-md', file, () => {
        const raw = read(file);
        if (raw) indexSource(raw);
        if (mapped.has(rel)) indexSource(readRuleSource(rel, repo));
      });
    }
    const backup = [];
    for (const block of managed) {
      const cls = block === RULES_NOTICE.trimEnd() || blocks.some(b => hash(b) === hash(block)) ? 'common'
        : blocks.length ? 'local-diff' : 'local-only';
      if (cls !== 'common') backup.push(block);
      add('claude-md', cls, { managed: true, sha256: short(block) });
    }
    for (const { heading, digest, lines, body } of sections) {
      const refs = headings.get(heading);
      const cls = !refs ? 'local-only' : refs.has(digest) ? 'common' : 'local-diff';
      if (cls !== 'common') backup.push(body);
      add('claude-md', cls, { managed: false, heading: scrub(heading), lines, sha256: digest.slice(0, 12) });
    }
    copy(md, backup.join('\n\n'), 'local-only');
  });

  const ruleRefs = rel => [join(repo, rel), join(repo, '.claude', rel)];
  for (const d of ['rules', 'skills', 'agents', 'commands', 'output-styles', 'hooks']) {
    walk('rule-file', join(base, d), p => {
      const rel = relative(base, p);
      fileItem('rule-file', p, ruleRefs(rel), undefined, mask(slash(rel)));
    });
  }
  const names = new Map(), hashes = new Set();
  function memory(p, project, shared) {
    const name = basename(p).toLowerCase();
    fileItem('memory', p, text => {
      if (shared) return;
      if (hashes.has(hash(text))) return text;
      const ref = first(ruleRefs(relative(base, p)));
      if (ref == null && names.has(name)) return read(names.get(name));
      return ref;
    }, text => {
      memoryCounts[project] = (memoryCounts[project] || 0) + 1;
      const digest = hash(text);
      const front = normalize(text).match(/^\uFEFF?---\n([\s\S]*?)\n---(?:\n|$)/)?.[1];
      const type = front?.match(/^\s*type:\s*['"]?([\w-]+)['"]?\s*$/m)?.[1] ?? null;
      if (shared) { names.set(name, p); hashes.add(digest); }
      return { project, name: mask(basename(p)), type, sendRelated: sendText.test(text),
        sameName: names.has(name), sameContent: hashes.has(digest) };
    }, display(p), shared ? 'distributed' : undefined);
  }
  walk('memory', join(base, 'shared-memory'), p => {
    if (/\.md$/i.test(p)) memory(p, 'shared-memory', true);
  });
  const projects = join(base, 'projects');
  for (const e of inCopy(projects) ? [] : entries('memory', projects)) {
    if (!e.isDirectory()) continue;
    const dir = join(base, 'projects', e.name, 'memory');
    for (const f of entries('memory', dir)) {
      if (!f.isDirectory() && /\.md$/i.test(f.name)) memory(join(dir, f.name), mask(e.name), false);
    }
  }

  function inGitTree(p) {
    for (let dir = dirname(p); ; dir = dirname(dir)) {
      if (stat(join(dir, '.git'))) return true;
      if (dirname(dir) === dir) return false;
    }
  }
  const seen = new Set();
  for (const root of roots) walk('workdir-instruction', root, p => {
    if (seen.has(p)) return;
    const rel = slash(relative(root, p));
    const match = rel.match(/(?:^|\/)(CLAUDE\.md|AGENTS\.md|GEMINI\.md|\.cursorrules|\.claude\/(?:settings(?:\.local)?\.json|rules\/[^/]+\.md))$/i);
    if (!match) return;
    seen.add(p);
    const name = match[1];
    fileItem('workdir-instruction', p, [join(repo, name), join(repo, name.replace(/^\.claude\//, '')), join(repo, basename(p))],
      (_, cls) => ({ sameAsCommon: cls === 'common', inGitTree: inGitTree(p) }));
  }, 4);
  for (const rel of ['AGENTS.md', '.codex/AGENTS.md', '.codex/config.toml', '.gemini/GEMINI.md', '.cursorrules']) {
    fileItem('other-ai', join(home, rel), text => {
      if (/\.md$/i.test(rel) && normalize(text).trimEnd() === RULES_NOTICE.trimEnd()) return RULES_NOTICE;
      return first([join(repo, rel), join(repo, basename(rel))]);
    },
      text => rel.endsWith('.toml') ? { keys: tomlKeys(text) } : {});
  }
  walk('send-override', base, p => {
    const name = basename(p);
    if (dirname(p) === base && /\.env$/i.test(name)) {
      attempt('send-override', p, () => {
        protect(p, stat(p));
        for (const key of envKeys(read(p))) envName(p, key, 'local-only');
      });
    } else if (privateName.test(name)) {
      attempt('protected-file', p, () => protect(p, stat(p)));
    } else if (/send|gate|directive|approval|allowlist/i.test(name) && /\.json$/i.test(name)) {
      const rel = relative(base, p);
      fileItem('send-override', p, [...ruleRefs(rel), join(repo, 'config', name)], () => ({ source: 'json' }));
    }
  }, 1);

  const sendRelated = items.filter(i => i.sendRelated).length;
  const summary = { pc, generatedAt: now.toISOString(), home: '~', repo: repoData, counts, memoryCounts, sendRelated, items };
  const lines = renderSummary(summary);
  const write = (name, s) => fs.writeFileSync(join(out, name), s + '\n', { flag: 'wx', mode: 0o600 });
  write('summary.json', JSON.stringify(summary, null, 2));
  write('summary.md', lines.join('\n'));
  return { ok: true, pc, out: options.out ? display(out) : '~/.claude/local-rules-inventory/' + stamp, total: items.length, sendRelated };
}

function renderSummary({ pc, generatedAt, counts, memoryCounts, sendRelated, items }) {
  const lines = ['# 手元の決まり ' + pc, '', generatedAt, '',
    '|区分|件数|common|local-diff|local-only|distributed|error|', '|---|---:|---:|---:|---:|---:|---:|'];
  const columns = ['common', 'local-diff', 'local-only', 'distributed', 'error'];
  for (const [k, c] of Object.entries(counts)) {
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    const cells = columns.map(key => 'total' in c && !c[key] ? '' : c[key] || 0);
    lines.push(`|${k}|${total}|${cells.join('|')}|`);
  }
  lines.push('', '## 本当に手元だけの決まりの候補', '', '|対象|件数|', '|---|---:|');
  const local = items.filter(i => i.class === 'local-only' || i.class === 'local-diff');
  function candidate(label, predicate) {
    lines.push(`|${label}|${local.filter(predicate).length}|`);
  }
  for (const dir of ['rules', 'hooks', 'agents', 'commands', 'output-styles']) {
    candidate(dir + '/', i => i.kind === 'rule-file' && i.path.startsWith(dir + '/'));
  }
  for (const kind of ['settings-hook', 'claude-md']) {
    candidate(kind, i => i.kind === kind && i.class === 'local-only');
  }
  lines.push(`|send-override|${items.filter(i => i.kind === 'send-override').length}|`);
  candidate('うち local-only・local-diff', i => i.kind === 'send-override');
  candidate('other-ai', i => i.kind === 'other-ai');
  candidate('projects の送信関連記憶', i => i.kind === 'memory' && i.class === 'local-only' && i.sendRelated);

  const skills = new Map();
  const skillPath = i => i.kind === 'rule-file' && i.path.match(/^skills\/[^/]+\//)?.[0];
  for (const item of items) {
    const folder = skillPath(item);
    if (!folder) continue;
    if (!skills.has(folder)) skills.set(folder, Object.fromEntries(columns.map(k => [k, 0])));
    skills.get(folder)[item.class]++;
  }
  if (skills.size) {
    lines.push('', '## skills', '', '|フォルダ|ファイル数|common|local-diff|local-only|distributed|error|',
      '|---|---:|---:|---:|---:|---:|---:|');
    for (const [folder, c] of skills) {
      const values = Object.values(c);
      lines.push(`|${folder.replaceAll('|', '&#124;')}|${values.reduce((a,b) => a+b, 0)}|${values.join('|')}|`);
    }
  }
  lines.push('', '## 記憶（送信関連 ' + sendRelated + ' 件）', '');
  for (const [project, count] of Object.entries(memoryCounts)) lines.push('- ' + project + '　' + count + ' 件');
  const copies = items.filter(i => i.kind === 'repo-copy' && i.date).sort((a,b) => a.date.localeCompare(b.date));
  if (copies.length) {
    lines.push('', `## repo-copy（${copies.length} 件、古い順に最大20件）`, '');
    for (const i of copies.slice(0, 20)) lines.push(`- ${i.date}　${i.path}　.git=${i.gitType}`);
  }
  for (const kind of kinds) {
    if (['memory', 'protected-file', 'repo-copy'].includes(kind)) continue;
    const rows = items.filter(i => i.kind === kind && i.class !== 'common' && !skillPath(i));
    if (!rows.length) continue;
    lines.push('', '## ' + kind, '');
    for (const { class: cls, kind: _, ...fields } of rows) {
      const detail = Object.entries(fields).map(([k,v]) => k + '=' + (Array.isArray(v) ? v.join(', ') : v ?? '—')).join('　');
      lines.push('- ' + cls + '　`' + detail.replace(/[`\r\n]/g, ' ') + '`');
    }
  }
  return lines;
}

if (isEntry(import.meta.url)) {
  try {
    const options = Object.fromEntries(['home', 'repo', 'roots', 'out', 'pc'].map(k => [k, { type: 'string' }]));
    options['with-bodies'] = { type: 'boolean' };
    console.log(JSON.stringify(inventory(parseArgs({ options }).values)));
  } catch {
    console.log(JSON.stringify({ ok: false, pc: null, out: null, total: 0, sendRelated: 0 }));
    process.exitCode = 1;
  }
}
