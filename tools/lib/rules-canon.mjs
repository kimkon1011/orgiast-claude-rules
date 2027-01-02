import fs from 'node:fs';
import { entryWriter } from '../claude-entry-build.mjs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { redactSecrets } from '../redact-secrets.mjs';
import { resolveFleetLabel } from './fleet-label.mjs';

export const NOTICE = 'ルールはGitHubの kimkon1011/orgiast-claude-rules（RULES-MASTER）だけを見る。作業の前に毎回読む。\nルールを足すときも直すときも、書くのは正本だけ。CLAUDE.md・メモリー・スキル・AGENTS.md・指示欄など、正本以外には書き込まない。';
export const MEMORY_NOTICE = NOTICE;
export const ARCHIVE = 'archive/rules-sources-20261203';
export const repoRoot = path.resolve(import.meta.dirname, '../..');
export function redactSource(text) { return text.split(/\r?\n/).map(l => (/token|key|password|Bearer|sk-/i.test(l) || redactSecrets(l) !== l) ? '[REDACTED]' : l).join('\n'); }
export function pcName(home = os.homedir()) {
  const label = resolveFleetLabel(home);
  if (label === 'kim-PC') return '000';
  const match = String(label).match(/(?:^|\D)(\d{3})(?:\D|$)/);
  if (!match) throw new Error('PC番号を確認できません。--pc を指定してください');
  return match[1];
}
export function validatePc(pc) { if (!/^[A-Za-z0-9_-]+$/.test(pc || '')) throw new Error('Invalid PC name'); return pc; }
export function pointer(home = os.homedir()) {
  const reference = fs.existsSync(path.join(home, '.claude/nightly-repo/RULES-MASTER.md')) ? '\n@~/.claude/nightly-repo/RULES-MASTER.md' : '';
  return `<!-- BEGIN: オージャスト共通ルール (onboarding-sync: RULES-MASTER) -->\n${RULES_NOTICE.trimEnd()}${reference}\n<!-- END: オージャスト共通ルール -->\n`;
}
export function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isSymbolicLink() ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
export function isFeedback(text) {
  const frontmatter = String(text).replace(/^\uFEFF/, '').match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  return !!frontmatter && /^\s*type:\s*["']?feedback["']?\s*$/m.test(frontmatter);
}
export function sources(home) {
  const base = path.join(home, '.claude');
  const files = [path.join(base, 'CLAUDE.md')];
  for (const p of walk(path.join(base, 'projects'))) {
    if (/[\\/]memory[\\/][^\\/]+\.md$/i.test(p) && isFeedback(fs.readFileSync(p, 'utf8'))) files.push(p);
  }
  for (const p of walk(path.join(base, 'skills'))) if (path.basename(p) === 'SKILL.md') files.push(p);
  return files.filter(p => fs.existsSync(p));
}
export function archiveSources({ home = os.homedir(), repo = repoRoot, pc }) {
  validatePc(pc);
  const root = path.join(repo, ARCHIVE, pc), index = ['archive\tsource\tsha256_redacted'];
  const files = sources(home);
  for (const p of files) {
    const rel = path.relative(path.join(home, '.claude'), p).replaceAll('\\', '/');
    const text = redactSource(fs.readFileSync(p, 'utf8'));
    const to = path.join(root, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (fs.existsSync(to) && fs.readFileSync(to, 'utf8') !== text) throw new Error(`Archive already exists with different content: ${rel}`);
    fs.writeFileSync(to, text);
    index.push(`${rel}\t${p}\t${crypto.createHash('sha256').update(text).digest('hex')}`);
  }
  fs.writeFileSync(path.join(root, 'index.tsv'), index.join('\n') + '\n');
  return { pc, files: files.length, root };
}
export function readCommitted(repo, file) {
  return execFileSync('git', ['-C', repo, 'show', `origin/main:${file}`], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 20 * 1024 * 1024 });
}
export function backup(file, dest) {
  if (!fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const body = redactSource(fs.readFileSync(file, 'utf8'));
  if (!fs.existsSync(dest)) fs.writeFileSync(dest, body, { flag: 'wx' });
  else if (fs.readFileSync(dest, 'utf8') !== body) fs.writeFileSync(`${dest}.${crypto.createHash('sha256').update(body).digest('hex').slice(0, 12)}`, body);
}
export function applyCanon({ home = os.homedir(), repo = repoRoot, pc = pcName(home), apply = false, read = readCommitted } = {}) {
  validatePc(pc);
  if (fs.existsSync(path.join(repo,'config/rules-source-map.json'))) {
    try { if(read(repo,'RULES-MASTER.md').replace(/\r\n/g,'\n')!==fs.readFileSync(path.join(repo,'RULES-MASTER.md'),'utf8').replace(/\r\n/g,'\n')) throw new Error('unmerged master'); }
    catch { return {ok:false,exitCode:2,pc,reason:'origin/mainの正本と一致しないため元本文を保持',changed:[]}; }
    const result=convergeRuleNotices({home,repo,preview:!apply});
    return {ok:true,pc,partial:result.pending.length>0,preservedFeedback:result.pending,mode:apply?'apply':'dry-run',...result};
  }
  let master, writer;
  const currentFile = path.join(home, '.claude/CLAUDE.md');
  try {
    master = read(repo, 'RULES-MASTER.md');
    const archived = read(repo, `${ARCHIVE}/${pc}/CLAUDE.md`);
    writer = entryWriter(currentFile, repo);
    const current = writer?.source ?? (fs.existsSync(currentFile) ? fs.readFileSync(currentFile, 'utf8') : '');
    if (current && current !== pointer(home) && redactSource(current) !== archived) throw new Error('source changed after archive');
  }
  catch { return { ok: false, exitCode: 2, pc, reason: 'origin/main の正本またはPCアーカイブ未確認', changed: [] }; }
  let entries = sources(home).filter(p => !/[\\/]skills[\\/]/.test(p));
  const preservedFeedback = [];
  // Each feedback must be archived and explicitly migrated before it may be replaced.
  for (const p of entries.filter(p => path.basename(p) !== 'CLAUDE.md')) {
    const rel = path.relative(path.join(home, '.claude'), p).replaceAll('\\', '/');
    try {
      const archived = read(repo, `${ARCHIVE}/${pc}/${rel}`);
      if (archived !== redactSource(fs.readFileSync(p, 'utf8')) && fs.readFileSync(p, 'utf8').trim() !== MEMORY_NOTICE) throw new Error('changed');
      if (!master.includes(`${ARCHIVE}/${pc}/${rel}`)) preservedFeedback.push({ path: p, reason: '正本未収録・矛盾確認待ち。元本文を保持' });
    } catch { return { ok: false, exitCode: 2, pc, reason: `feedback 未収録: ${rel}`, changed: [] }; }
  }
  entries = entries.filter(p => !preservedFeedback.some(item => item.path === p));
  const mirrors = [['.codex', 'AGENTS.md'], ['.gemini', 'GEMINI.md']].map(parts => path.join(home, ...parts)).filter(p => fs.existsSync(path.dirname(p)));
  const changed = [];
  for (const p of [...entries, ...mirrors]) {
    const body = /[\\/]memory[\\/]/.test(p) ? MEMORY_NOTICE + '\n' : pointer(home);
    if (writer && p === currentFile) {
      if (writer.save(writer.source, body, !apply)) changed.push(p);
      continue;
    }
    if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === body) continue;
    changed.push(p);
    if (apply) {
      const rel = path.relative(home, p).replace(/^\.claude[\\/]/, '');
      backup(p, path.join(home, '.claude', ARCHIVE, rel + '.bak'));
      fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body);
    }
  }
  return { ok: true, partial: preservedFeedback.length > 0, preservedFeedback, pc, mode: apply ? 'apply' : 'dry-run', changed };
}

import { convergeRuleNotices, RULES_NOTICE } from '../rules-canon.mjs';
