import fs from 'node:fs';
import { entryWriter } from './claude-entry-build.mjs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { OSAKA_ASSIGNMENT_RULE } from './lib/absolute-rules.mjs';
import { isEntry } from './is-entry.mjs';

const BASE_NOTICE = 'ルールはGitHubの kimkon1011/orgiast-claude-rules（RULES-MASTER）だけを見る。作業の前に毎回読む。\nルールを足すときも直すときも、書くのは正本だけ。CLAUDE.md・メモリー・スキル・AGENTS.md・指示欄など、正本以外には書き込まない。\n';
// 配布先では config が隣に無いことがある。読めないときは同じ文面の控えを使い、道具を止めない。
let glossary = 'ふわ＝Meta Muse、グロボ＝Grok Bot、AI連絡＝グロボの専用サブボット、ドット＝ChatGPT の Dots、窓口＝Telegram の受付ボット';
try {
  const names = JSON.parse(fs.readFileSync(new URL('../config/ai-names.json', import.meta.url), 'utf8'));
  glossary = Object.entries(names).map(([nickname, entry]) => nickname + '＝' + (entry.label ?? entry.name)).join('、');
} catch { /* 控えの文面を使う */ }
// Keep the two-line notice and the original text used by the canonical source reader.
export const RULES_NOTICE = BASE_NOTICE.trimEnd() + ' 呼び名：' + glossary + '。一覧は config/ai-names.json\n';
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
export function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isSymbolicLink() ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
export function localSources(home) {
  const files = ['AGENTS.md', '.claude/CLAUDE.md', '.claude/orgiast-mission.md', '.claude/orgiast-onboarding.md', '.codex/AGENTS.md', '.gemini/GEMINI.md'];
  files.push(...walk(path.join(home, '.claude/rules')).filter(p => p.endsWith('.md')).map(p => path.relative(home, p)));
  files.push(...walk(path.join(home, '.claude/skills')).filter(p => path.basename(p) === 'SKILL.md').map(p => path.relative(home, p)));
  files.push(...walk(path.join(home, '.claude/projects')).filter(p => /[\\/]memory[\\/][^\\/]+\.md$/.test(p) && (path.basename(p) === 'MEMORY.md' || isFeedback(fs.readFileSync(p, 'utf8')))).map(p => path.relative(home, p)));
  files.push(...walk(path.join(home, '.claude/shared-memory')).filter(p => p.endsWith('.md') && (path.basename(p) === 'MEMORY.md' || isFeedback(fs.readFileSync(p, 'utf8')))).map(p => path.relative(home, p)));
  return [...new Set(files)].filter(p => fs.existsSync(path.join(home, p))).sort();
}
export function archiveFile(source, destination) {
  const bytes = fs.readFileSync(source);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (fs.existsSync(destination) && !fs.readFileSync(destination).equals(bytes)) throw new Error(`Archive differs: ${destination}`);
  if (!fs.existsSync(destination)) fs.writeFileSync(destination, bytes, { flag: 'wx' });
  if (!fs.readFileSync(destination).equals(bytes)) throw new Error('Archive verification failed');
  return { sha256: sha256(bytes), bytes: bytes.length };
}
export function collect({ home = os.homedir(), repo = repoRoot, pc = '014' } = {}) {
  const archiveRoot = 'archive/rules-sources-20261203';
  const files = ['ONBOARDING.md', 'CLAUDE.md.template', 'docs/mission.md', 'tools/claude-md-preferences.md', 'tools/claude-md-followup.md', ...['rules', 'rules-extracted', 'portable-knowhow', 'decisions'].flatMap(d => walk(path.join(repo, d)).filter(p => p.endsWith('.md')).map(p => path.relative(repo, p)))];
  files.push(...walk(path.join(repo, 'skills')).filter(p => path.basename(p) === 'SKILL.md').map(p => path.relative(repo, p)));
  // Only actual checked-in copies; fleet commands are not remote PC snapshots.
  const copies = ['agents', 'fleet', 'config/agents', 'docs/agents'].flatMap(d => walk(path.join(repo, d)).filter(p => /(?:AGENTS|CLAUDE|GEMINI|SKILL|memory).*\.md$/i.test(path.basename(p))).map(p => path.relative(repo, p)));
  const entries = [...files, ...copies].filter(p => fs.existsSync(path.join(repo, p))).map(relative => ({ origin: 'repo', relative, source: path.join(repo, relative) }));
  entries.push(...localSources(home).map(relative => ({ origin: pc, relative, source: path.join(home, relative) })));
  const manifest = entries.map(({ origin, relative, source }) => {
    const archive = `${archiveRoot}/${origin}/${relative.replaceAll('\\', '/')}`;
    return { origin, relative: relative.replaceAll('\\', '/'), archive, ...archiveFile(source, path.join(repo, archive)) };
  });
  fs.writeFileSync(path.join(repo, archiveRoot, 'manifest.json'), JSON.stringify({ version: 1, capturedAt: new Date().toISOString(), sources: manifest }, null, 2) + '\n');
  return manifest;
}

export function stripBoardNotes(text) {
  let removedFinalLine = false;
  const stripped = text.replace(/^> 【作戦ボード(?:へ移行済み|振り分け)[^\r\n]*(?:\r?\n|$)/gm, (note, offset) => {
    removedFinalLine = offset + note.length === text.length && !note.endsWith('\n');
    return '';
  });
  return removedFinalLine ? stripped.replace(/\r?\n$/, '') : stripped;
}

// 移行済みの節には触れず、ボードの決定を配布用の表示にだけ追記する。
const locationBlock = '78474250038e5179';
const oldLocationLine = /^- 大阪のカフェ、大阪事務所、東邦鋼業は同じ場所.*$/m;
const gb230Block = '89fa9b8aa50b7067';
const groboSource = 'rules/grobo-direct-work.md';
const begin = '<!-- BEGIN: ふわ優先・GB-230追記 -->';
const end = '<!-- END: ふわ優先・GB-230追記 -->';
function boardSupplement(repo) {
  const file = path.join(repo, groboSource);
  if (!fs.existsSync(file)) return '';
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const start = text.indexOf(begin);
  if (start < 0) return '';
  const stop = text.indexOf(end, start);
  if (stop < 0) throw new Error('GB-230 配布ブロックの終端がありません');
  return text.slice(start, stop + end.length) + '\n';
}
const entryPoints = ['AGENTS.md', '.claude/CLAUDE.md', '.codex/AGENTS.md'];

export function readRuleSource(relative, repo = repoRoot) {
  return restoreRuleSource(relative, repo, { includeSupplement: true });
}

function restoreRuleSource(relative, repo, { includeSupplement }) {
  relative = relative.replaceAll('\\', '/').replace(/^\.\.\//, '');
  const mapPath = path.join(repo, 'config/rules-source-map.json');
  if (!fs.existsSync(mapPath)) return fs.readFileSync(path.join(repo, relative), 'utf8');
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  const entry = map.sources.find(s => s.origin === 'repo' && s.relative === relative);
  if (!entry) return fs.readFileSync(path.join(repo, relative), 'utf8');
  const master = fs.readFileSync(path.join(repo, 'RULES-MASTER.md'), 'utf8').replace(/\r\n/g, '\n');
  const blocks = new Map([...master.matchAll(/<!-- rule-block:([a-f0-9]+) -->\n([\s\S]*?)\n<!-- end-rule-block -->/g)].map(m => [m[1], m[2]]));
  const supplement = includeSupplement && (relative === groboSource || entry.blocks.includes(gb230Block)) ? boardSupplement(repo) : '';
  const body = entry.blocks.map(id => {
    if (!blocks.has(id)) throw new Error(`Missing canonical block ${id}`);
    const block = stripBoardNotes(blocks.get(id));
    // 移行済みの本文は保存し、復元した絶対ルールの現行規定だけを更新する。
    if (id === locationBlock) {
      return block.replace(oldLocationLine, '- ' + OSAKA_ASSIGNMENT_RULE);
    }
    return id === gb230Block && supplement ? block + '\n' + supplement.trimEnd() : block;
  }).join('\n\n') + '\n';
  return relative === groboSource ? body + supplement : body;
}
// Compatibility reader for code/tests that address a former rule document by path.
// Only files from this checkout whose body is the canonical notice are redirected.
export function readCanonicalFile(file, options) {
  const absolute = file instanceof URL ? fileURLToPath(file) : typeof file === 'string' ? path.resolve(file) : null;
  if (absolute && absolute.startsWith(repoRoot + path.sep) && fs.existsSync(absolute)) {
    const raw = fs.readFileSync(absolute, 'utf8');
    if (raw.replace(/\r\n/g, '\n').includes(BASE_NOTICE.trim()) && fs.existsSync(path.join(repoRoot, 'config/rules-source-map.json'))) {
      const relative = path.relative(repoRoot, absolute).replaceAll('\\', '/');
      const map = JSON.parse(fs.readFileSync(path.join(repoRoot, 'config/rules-source-map.json'), 'utf8'));
      if (map.sources.some(s => s.origin === 'repo' && s.relative === relative)) {
        // 旧ファイルの互換読み出しでは正本の本文だけを復元し、配布用の追記は含めない。
        const text = restoreRuleSource(relative, repoRoot, { includeSupplement: false });
        const encoding = typeof options === 'string' ? options : options?.encoding;
        return encoding ? text : Buffer.from(text);
      }
    }
  }
  return fs.readFileSync(file, options);
}
export function noticeFor(text, file) {
  const frontmatter = /(?:SKILL|GEMINI)\.md$/i.test(file) ? String(text).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)?.[0] || '' : '';
  return frontmatter + (/^(CLAUDE|AGENTS|GEMINI)\.md$/.test(path.basename(file)) ? RULES_NOTICE : BASE_NOTICE);
}
export function paragraphs(text) {
  return String(text).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split(/\n[ \t]*\n/).map(p => p.trim()).filter(Boolean);
}
let indexedMaster, indexedParagraphs;
export function missingParagraphs(text, master) {
  if (master !== indexedMaster) {
    const canonical = stripBoardNotes(String(master).replace(/^\uFEFF/, '')).replace(/\r\n/g, '\n')
      .replace(/^<a id="rule-[a-f0-9]+"><\/a>\n/gm, '')
      .replace(/^<!-- (?:rule-block:[a-f0-9]+|end-rule-block) -->\n?/gm, '');
    indexedParagraphs = new Set(paragraphs(canonical)); indexedMaster = master;
  }
  return paragraphs(text).filter(p => !indexedParagraphs.has(p));
}
export function convergeRuleNotices({ home = os.homedir(), repo = repoRoot, preview = false, only, pc } = {}) {
  const master = path.join(repo, 'RULES-MASTER.md');
  if (!fs.existsSync(master)) throw new Error('RULES-MASTER.md unavailable');
  const map = JSON.parse(fs.readFileSync(path.join(repo, 'config/rules-source-map.json'), 'utf8'));
  const covered = new Set(map.sources.map(s => s.sha256));
  const masterText = fs.readFileSync(master, 'utf8');
  if (pc !== undefined && !/^\d{3}$/.test(pc)) throw new Error('Invalid PC number');
  if (only && (!Array.isArray(only) || only.some(p => typeof p !== 'string' || path.isAbsolute(p) || p.split(/[\\/]/).includes('..')))) throw new Error('Invalid source list');
  const supplement = boardSupplement(repo);
  const original = masterText.split(`<!-- rule-block:${locationBlock} -->`)[1]?.split('<!-- end-rule-block -->')[0].match(oldLocationLine)?.[0];
  const assignment = original ? OSAKA_ASSIGNMENT_RULE + '\n' : '';
  const entryNotice = relative => entryPoints.includes(relative.replaceAll('\\', '/')) ? supplement + assignment : '';
  const changed = [], pending = [], distributed = [], kept = [];
  const entryPath = '.claude/CLAUDE.md';
  const isEntryPath = relative => path.posix.normalize(relative.replaceAll('\\', '/')) === entryPath;
  const writer = !only || only.some(isEntryPath) ? entryWriter(path.join(home, entryPath), repo) : null;
  if (writer && writer.save(writer.source, RULES_NOTICE + entryNotice(entryPath), preview)) {
    changed.push(entryPath);
  }
  // Fresh profiles also need the entry points; there is no original content to archive.
  for (const relative of ['AGENTS.md', '.claude/CLAUDE.md', '.claude/orgiast-mission.md', '.codex/AGENTS.md', '.gemini/GEMINI.md']) {
    if (only || (writer && isEntryPath(relative))) continue;
    const file = path.join(home, relative);
    if (fs.existsSync(file)) continue;
    if (!preview) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, noticeFor('', file) + entryNotice(relative), { flag: 'wx' }); }
    changed.push(relative);
  }
  for (const relative of only || localSources(home)) {
    if (writer && isEntryPath(relative)) continue;
    if (relative.split(/[\\/]/).some(part => /^(?:archive|backups?|\.memory-body-backup.*)$/i.test(part))) {
      pending.push(relative); continue;
    }
    const file = path.join(home, relative), bytes = fs.readFileSync(file), text = bytes.toString('utf8');
    const base = noticeFor(text, file);
    const extra = entryNotice(relative);
    const notice = base + extra;
    const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    if (normalized === notice.replace(/\r\n/g, '\n')) continue;
    // Only upgrade an exact, previously generated notice. Local additions still need coverage.
    const upgrade = base === RULES_NOTICE && normalized.trimEnd() === BASE_NOTICE.trimEnd();
    // 旧案内と管理ブロックだけを更新し、前後の個別指示はそのまま残す。
    if (extra && !upgrade) {
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      const previous = supplement.replaceAll('\n', eol);
      const hasPrevious = previous && text.includes(previous);
      const pointer = '<!-- END: オージャスト共通ルール -->';
      const absolute = '<!-- END: 絶対ルール -->';
      const start = text.indexOf('<!-- BEGIN: 絶対ルール');
      const stop = start >= 0 ? text.indexOf(absolute, start) : -1;
      const at = stop >= 0 && text.includes('GB-230')
        ? stop : text.includes('<!-- BEGIN: オージャスト共通ルール') ? text.indexOf(pointer) : -1;
      if (hasPrevious || (!text.includes(begin) && (at >= 0 || normalized.trim() === RULES_NOTICE.trim()))) {
        const pos = hasPrevious ? text.indexOf(previous) + previous.length : at >= 0 ? at : text.length;
        const before = text.slice(0, pos);
        const replaceOld = original && stop >= 0 && text.slice(start, stop).includes(original);
        const addRule = !replaceOld && !text.includes(OSAKA_ASSIGNMENT_RULE);
        const addition = (hasPrevious ? '' : previous) + (addRule ? assignment.replaceAll('\n', eol) : '');
        let updated = addition ? before + (before.endsWith('\n') ? '' : eol) + addition + text.slice(pos) : text;
        if (replaceOld) {
          updated = updated.slice(0, start) + updated.slice(start).replace(original, '- ' + OSAKA_ASSIGNMENT_RULE);
        }
        if (updated === text) continue;
        if (!preview) {
          archiveFile(file, path.join(home, '.claude/backups/rules-canon', sha256(bytes), relative));
          if (!fs.readFileSync(file).equals(bytes)) throw new Error(`Source changed before update: ${relative}`);
          fs.writeFileSync(file, updated);
          if (fs.readFileSync(file, 'utf8') !== updated) throw new Error(`Notice readback failed: ${relative}`);
        }
        changed.push(relative);
        continue;
      }
    }
    const hash = sha256(bytes);
    // deploySkills が配った写しは正本から再配布されるので置き換えない
    const skillMatch = relative.match(/^(?:\.claude[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md)$/);
    if (skillMatch) {
      const skillName = skillMatch[1];
      const repoSkill = path.join(repo, 'skills', skillName, 'SKILL.md');
      if (fs.existsSync(repoSkill)) {
        const normalizedLocal = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
        const normalizedRepo = fs.readFileSync(repoSkill, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
        const repoNotice = noticeFor(normalizedRepo, repoSkill);
        if (normalizedLocal === normalizedRepo && normalizedRepo !== repoNotice) {
          distributed.push(relative);
          continue;
        }
      }
    }
    const archive = path.join(home, '.claude/rules-source-archive', hash, path.basename(file));
    // Never erase a rule that has not been collected into the canonical source map.
    if (!upgrade && (!covered.has(hash) || missingParagraphs(text, masterText).length)) {
      pending.push(relative);
      if (!preview) {
        archiveFile(file, archive);
        const proposal = path.join(home, '.claude/rule-proposals', `uncaptured-${hash}.json`);
        fs.mkdirSync(path.dirname(proposal), { recursive: true });
        if (!fs.existsSync(proposal)) fs.writeFileSync(proposal, JSON.stringify({ source: relative, archive, sha256: hash, reason: '未取得の固有ルール。正本への取り込みと矛盾検査後に再実行。' }, null, 2));
      }
      continue;
    }
    // Keep covered skills with a nonblank body before any archive writes.
    if (/SKILL\.md$/i.test(file)) {
      const frontmatter = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;
      if (text.replace(frontmatter, '').trim()) {
        kept.push(relative);
        continue;
      }
    }
    if (!preview) {
      archiveFile(file, archive);
      // Preserve original bytes before replacement; archive mismatches stop the write.
      archiveFile(file, path.join(home, '.claude/backups/rules-canon', hash, relative));
      if (pc && !upgrade) archiveFile(file, path.join(repo, 'archive/rules-sources-20261203', pc, relative));
      if (!fs.readFileSync(file).equals(bytes)) throw new Error(`Source changed before replacement: ${relative}`);

      fs.writeFileSync(file, notice); if (fs.readFileSync(file, 'utf8') !== notice) throw new Error(`Notice readback failed: ${relative}`);
    }
    changed.push(relative);
  }
  return { changed, pending, distributed, ...(kept.length ? { kept } : {}) };
}
if (isEntry(import.meta.url)) {
  if (process.argv.includes('--collect')) console.log(JSON.stringify({ archived: collect().length }));
  if (process.argv.includes('--converge')) console.log(JSON.stringify(convergeRuleNotices({ preview: process.argv.includes('--dry-run') })));
}

function isFeedback(text) { const frontmatter=String(text).replace(/^\uFEFF/, '').match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]; return !!frontmatter && /^\s*type:\s*["']?feedback["']?\s*$/m.test(frontmatter); }
