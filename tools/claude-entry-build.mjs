#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';

const root = path.resolve(import.meta.dirname, '..');
const hash = text => createHash('sha256').update(text).digest('hex');
const limit = 5120;
const marker = '<!-- orgiast-claude-entry:v1 ';
const scenes = [
  ['社外送信・社内返信', 'messages.md', /送信|返信|社外|社内連絡|宛先|メール|チャット|Discord|Beeper|presend/i],
  ['支払い・契約・期限', 'payments.md', /支払|振込|決済|請求|契約|期限|締切|締め切り|期日|納期/],
  ['委任・担当PC', 'delegation.md', /委任|委譲|担当|各PC|他PC|端末|fleet|エージェント|他AI/i],
  ['調査・質問', 'research.md', /調査|調べ|検索|質問|聞く|裏取り|根拠|手間チェック/],
  ['開発・配布', 'development.md', /開発|実装|コード|テスト|配布|デプロイ|同期|コミット|マージ|git|\bPR\b|hook/i],
  ['セッション運用', 'sessions.md', /セッション|引き継ぎ|引継|自己改善|台帳|メモリ|DIRECT-REQUEST-LEDGER-RULE|next-session|memory\.md/i],
  ['URL・文書', 'documents.md', /URL|https?:\/\/|文書|資料|リンク|ドキュメント|スプレッドシート|Drive|PDF/i],
  ['その他', 'other.md'],
];
const categories = scenes.filter(([, , pattern]) => pattern);
const files = scenes.map(([, file]) => file);
// Keep the line ending on the line, including mixed EOLs and a missing final newline.
const lines = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];
const normalizeRules = text => text.replace(/\r\n/g, '\n').replace(/\n$/, '');

// Ranges are zero-based and end-exclusive. Only the original rows go into refs.
function ruleBlocks(rows) {
  const blocks = [];
  let block = { start: 0, title: '', body: [] };
  let fence = null, begin = null;
  for (const [i, raw] of rows.entries()) {
    const line = (i === 0 ? raw.replace(/^\uFEFF/, '') : raw).trimEnd();
    if (!line) continue;
    const delimiter = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (delimiter && delimiter[1].startsWith(fence) && !delimiter[2]) fence = null;
    } else if (delimiter) {
      fence = delimiter[1];
    } else {
      // A BEGIN directly before a title travels with it, even across blank lines.
      const marker = line.match(/^\s*<!--\s*(BEGIN|END)\b.*-->$/);
      if (marker) {
        begin = marker[1] === 'BEGIN' ? (begin ?? i) : null;
        continue;
      }
      const heading = /^ {0,3}#{1,4}(?:[ \t]|$)/.test(line);
      if (heading || line.startsWith('**▶')) {
        let start = begin ?? i;
        if (block.heading && !block.body.length) start = block.start;
        else if (start > block.start) blocks.push({ ...block, end: start });
        const title = heading ? line : line.slice('**▶'.length).split(/。|\*\*/, 1)[0];
        block = { start, title, heading, body: [] };
        begin = null;
        if (heading) continue;
        // The rest of a ▶ line can contain the entire body.
      }
    }
    begin = null;
    block.body.push(line);
  }
  if (block.heading && !block.body.length && blocks.length) blocks.at(-1).end = rows.length;
  else if (rows.length) blocks.push({ ...block, end: rows.length });
  return blocks;
}

function blockFile({ title, body }) {
  const match = categories.find(([, , pattern]) => pattern.test(title));
  if (match) return match[1];
  const text = body.join('\n');
  let file = 'other.md', best = 0;
  for (const [, candidate, pattern] of categories) {
    const count = text.match(new RegExp(pattern, pattern.flags + 'g'))?.length ?? 0;
    if (count > best) {
      file = candidate;
      best = count;
    }
  }
  return file;
}

function reconstruct(refs, map) {
  const rows = new Map(files.map(file => [file, lines(refs[file])]));
  const used = new Map(files.map(file => [file, 0]));
  const source = map.map(({ sourceLine, file, line }, i) => {
    if (sourceLine !== i + 1 || !rows.has(file) || used.get(file) + 1 !== line || line > rows.get(file).length) {
      throw new Error(`行対応が不正です（元の ${i + 1} 行目）`);
    }
    used.set(file, line);
    return rows.get(file)[line - 1];
  }).join('');
  if (files.some(file => used.get(file) !== rows.get(file).length)) throw new Error('未対応の参照行があります');
  return source;
}

export function verifyEntry(source, { entry, refs, map }) {
  if (Buffer.byteLength(entry) > limit) throw new Error('入口が 5120 バイトを超えています');
  const rows = lines(source);
  if (map.length !== rows.length || reconstruct(refs, map) !== source) {
    throw new Error('元の行に欠落または変更があります');
  }
  for (const { start, end } of ruleBlocks(rows)) {
    for (let i = start + 1; i < end; i++) {
      if (map[i].file !== map[start].file || map[i].line !== map[start].line + i - start) {
        throw new Error(`ブロックが同じファイルで連続していません（元の ${i + 1} 行目）`);
      }
    }
  }
}

function renderEntry(rules, generation, backup) {
  return [
    marker + generation + ' ' + backup + ' -->',
    '# 憲法',
    rules,
    '',
    '応答は日本語。組織指示が優先。組織の正本は orgiast-claude-rules の RULES-MASTER.md。',
    '承認が必要な操作は従来の承認手順を守る。権限変更も本人の承認後だけ。',
    `該当する場面のファイルを ~/.claude/rules-ref/${generation}/ から読む。`,
    '組織からの同期分は organization.md を参照。分類に迷ったらその他も読む。',
    '',
    '| 場面 | 読むファイル |',
    '| --- | --- |',
    ...scenes.map(([title, file]) => `| ${title} | ${file} |`),
    '',
  ].join('\n');
}

export function buildEntry(source, constitution, { organization = '', backup = hash(source) } = {}) {
  const rules = normalizeRules(constitution);
  const refs = Object.fromEntries(files.map(file => [file, '']));
  const counts = new Map(files.map(file => [file, 0]));
  const rows = lines(source), map = [];
  for (const block of ruleBlocks(rows)) {
    const file = blockFile(block);
    for (let i = block.start; i < block.end; i++) {
      const text = rows[i];
      refs[file] += text;
      const line = counts.get(file) + 1;
      counts.set(file, line);
      map.push({ sourceLine: i + 1, file, line });
    }
  }
  refs['organization.md'] = organization;
  const generation = hash(JSON.stringify([refs, map]));
  const entry = renderEntry(rules, generation, backup);
  const result = { entry, refs, map, generation, backup };
  verifyEntry(source, result);
  if (hash(rules + '\n') !== '25a872230570c16b57964ccd461346e5051abd31aeb76e17103db524e5aa9971') {
    throw new Error('憲法10行が指定の原文と一致しません');
  }
  return result;
}

export function entryEnabled(repo = root) {
  const config = path.join(repo, 'config/claude-entry.json');
  return fs.existsSync(config) && JSON.parse(fs.readFileSync(config, 'utf8')).enabled === true;
}

function read(file) {
  const bytes = fs.readFileSync(file);
  const text = bytes.toString('utf8');
  if (!Buffer.from(text).equals(bytes)) throw new Error('UTF-8 以外の入力です');
  return text;
}

function writeOnce(file, text) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, text, { flag: 'wx', mode: 0o600 });
  if (fs.lstatSync(file).isSymbolicLink() || read(file) !== text) throw new Error(`既存ファイルと不一致: ${file}`);
}

function replace(file, expected, text) {
  const temp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temp, text, { flag: 'wx', mode: 0o600 });
  if ((fs.existsSync(file) ? read(file) : null) !== expected) throw new Error('処理中に原本が変わりました');
  fs.renameSync(temp, file);
}

function directory(parent, name) {
  const dir = path.join(parent, name);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  if (!fs.lstatSync(dir).isDirectory()) throw new Error(`通常のディレクトリが必要です: ${dir}`);
  return dir;
}

function writeRefs(base, result) {
  const dir = directory(directory(base, 'rules-ref'), result.generation);
  for (const [file, text] of Object.entries(result.refs)) writeOnce(path.join(dir, file), text);
  writeOnce(path.join(dir, 'line-map.json'), JSON.stringify(result.map, null, 2) + '\n');
}

function identity(text) {
  if (!text?.includes(marker)) return null;
  if (!text.startsWith(marker)) throw new Error('入口の識別行が移動しています');
  const match = text.slice(marker.length).match(/^([a-f0-9]{64}) ([a-f0-9]{64}) -->\n/);
  if (!match) throw new Error('入口の識別行が壊れています');
  return { generation: match[1], backup: match[2] };
}

// All writers edit the reconstructed source. The only mutable pointer is CLAUDE.md.
function openEntry(file, repo) {
  const base = path.dirname(file);
  if (fs.existsSync(file) && !fs.lstatSync(file).isFile()) throw new Error('通常ファイルを指定してください');
  const current = fs.existsSync(file) ? read(file) : null;
  const id = identity(current);
  const constitution = read(path.join(repo, 'rules/constitution.md'));
  let source = current ?? '', organization = '';
  if (id) {
    const dir = path.join(base, 'rules-ref', id.generation);
    const refs = Object.fromEntries([...files, 'organization.md'].map(f => [f, read(path.join(dir, f))]));
    const map = JSON.parse(read(path.join(dir, 'line-map.json')));
    if (hash(JSON.stringify([refs, map])) !== id.generation) throw new Error('参照ファイルまたは対応表が変わっています');
    source = reconstruct(refs, map);
    organization = refs['organization.md'];
  }
  const backup = id?.backup ?? hash(source);
  const build = (body = source, notice = organization) => buildEntry(body, constitution, { organization: notice, backup });
  // Check the stored generation. Regrouping an intact older entry can change its hash.
  if (id && renderEntry(normalizeRules(constitution), id.generation, backup) !== current) {
    throw new Error('入口に手元の変更があります');
  }
  function save(body, notice, preview = false) {
    const result = build(body, notice);
    if (result.entry === current) return false;
    if (preview) return true;
    fs.mkdirSync(base, { recursive: true });
    const backups = directory(directory(base, 'rules-ref'), 'backups');
    const copy = path.join(backups, backup + '.md');
    if (!id) writeOnce(copy, source);
    else if (hash(read(copy)) !== backup) throw new Error('控えが一致しません');
    writeRefs(base, result);
    replace(file, current, result.entry);
    return true;
  }
  return { source, organization, build, save };
}

export function entryWriter(file, repo = root) {
  return entryEnabled(repo) ? openEntry(file, repo) : null;
}

function restore(file) {
  const current = read(file);
  const id = identity(current);
  if (!id) throw new Error('復元対象の入口がありません');
  const rules = normalizeRules(read(path.join(root, 'rules/constitution.md')));
  if (renderEntry(rules, id.generation, id.backup) !== current) throw new Error('入口に手元の変更があります');
  const original = read(path.join(path.dirname(file), 'rules-ref/backups', id.backup + '.md'));
  if (hash(original) !== id.backup) throw new Error('控えが一致しません');
  replace(file, current, original);
}

export function main(args = process.argv.slice(2)) {
  const { values } = parseArgs({ args, options: {
    input: { type: 'string' }, out: { type: 'string' }, apply: { type: 'boolean' },
    restore: { type: 'boolean' }, 'dry-run': { type: 'boolean' },
  } });
  const home = process.env.ORGIAST_HOME || os.homedir();
  const file = path.resolve(values.input ?? path.join(home, '.claude/CLAUDE.md'));
  if ([values.apply, values.restore, values['dry-run'] || values.out !== undefined].filter(Boolean).length > 1) {
    throw new Error('--apply、--restore、dry-run は併用できません');
  }
  if (values.apply && !entryEnabled()) throw new Error('config/claude-entry.json の enabled が true ではありません');
  if (!fs.lstatSync(file).isFile()) throw new Error('通常ファイルを指定してください');
  if (values.restore) { restore(file); return '復元しました'; }
  const state = openEntry(file, root);
  if (values.apply) return state.save() ? '適用しました' : '変更なし';
  const result = state.build();
  if (values.out !== undefined) {
    const out = path.resolve(values.out);
    if (out === path.resolve(home, '.claude')) throw new Error('dry-run の出力先に利用中の設定フォルダは使えません');
    fs.mkdirSync(out, { recursive: true, mode: 0o700 });
    const dest = path.join(out, 'CLAUDE.md');
    if (!fs.lstatSync(out).isDirectory() || fs.realpathSync(out) === fs.realpathSync(path.dirname(file))
      || (fs.existsSync(dest) && read(dest) !== result.entry)) {
      throw new Error('入力先と異なる空の出力先を指定してください');
    }
    writeRefs(out, result);
    writeOnce(dest, result.entry);
  }
  return `dry-run: ${Buffer.byteLength(result.entry)} bytes / ${result.map.length} 行 / rules-ref/${result.generation}/line-map.json`;
}

if (isEntry(import.meta.url)) {
  try { console.log(main()); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
