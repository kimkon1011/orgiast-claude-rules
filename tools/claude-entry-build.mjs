#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { resolvePcNumber } from './lib/pc-number.mjs';
import { isEntry } from './is-entry.mjs';

const root = path.resolve(import.meta.dirname, '..');
const hash = text => createHash('sha256').update(text).digest('hex');
const limit = 5120;
const marker = '<!-- orgiast-claude-entry:v1 ';
const constitutionSha256 = '25a872230570c16b57964ccd461346e5051abd31aeb76e17103db524e5aa9971';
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
const sceneFiles = scenes.map(([, file]) => file);
// Keep the line ending on the line, including mixed EOLs and a missing final newline.
export const lines = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];
const normalizeRules = text => text.replace(/\r\n/g, '\n').replace(/\n$/, '');

// Ranges are zero-based and end-exclusive. Only the original rows go into refs.
export function ruleBlocks(rows) {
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
  const files = Object.keys(refs).filter(file => file !== 'organization.md');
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
  const body = [
    '# 憲法',
    rules,
    '',
    '応答は日本語。組織指示が優先。組織の正本は orgiast-claude-rules の RULES-MASTER.md。',
    '承認が必要な操作は従来の承認手順を守る。権限変更も本人の承認後だけ。',
    '',
    '- 基本理念（毎セッション読み込み・迷ったらここに戻る）: @~/.claude/orgiast-mission.md',
    '- 調査や実装の前に ~/.claude/shared-memory/MEMORY.md（全社共有の知見の目次）を読む',
    '',
    '依頼ごとに関係する決まりが自動で渡る。渡された決まりは本文と同じ効力。',
    '渡されていない場面でも、送信・支払い・削除・契約・日程・人への依頼の前には下の表の該当ファイルを Read する。',
    `参照先は ~/.claude/rules-ref/${generation}/。`,
    '組織からの同期分は organization.md を参照。分類に迷ったらその他も読む。',
    '',
    '| 場面 | 読むファイル |',
    '| --- | --- |',
    ...scenes.map(([title, file]) => `| ${title} | ${file} |`),
    '',
  ].join('\n');
  return `${marker}${generation} ${backup} ${hash(body)} -->\n${body}`;
}

export function buildEntry(source, constitution, { organization = '', backup = hash(source) } = {}) {
  const rules = normalizeRules(constitution);
  const refs = Object.fromEntries(sceneFiles.map(file => [file, '']));
  const counts = new Map(sceneFiles.map(file => [file, 0]));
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
  if (hash(rules + '\n') !== constitutionSha256) {
    throw new Error('憲法10行が指定の原文と一致しません');
  }
  return result;
}

// tools/lib/pc-number.mjs の titleLabel と同じ書式。
const titleLabel = /^[A-Za-z][A-Za-z0-9-]{1,15}$/;

export function entryEnabled(repo = root, { env, hostname } = {}) {
  try {
    const config = JSON.parse(read(path.join(repo, 'config/claude-entry.json')));
    const { enabled = false, pcs = [] } = config;
    if (typeof enabled !== 'boolean' || !Array.isArray(pcs) || !pcs.every(pc =>
      typeof pc === 'string' ? /^\d{3}$/.test(pc) || titleLabel.test(pc)
        : Number.isInteger(pc) && pc >= 0 && pc <= 999)) return false;
    if (enabled || !pcs.length) return enabled;
    const pc = resolvePcNumber({ env, hostname, mapPath: path.join(repo, 'fleet-pc-map.json') });
    if (titleLabel.test(pc)) return pcs.includes(pc);
    return /^\d{1,3}$/.test(pc) && pcs.some(value => Number(value) === Number(pc));
  } catch { return false; }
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
  // 空の場面も含め、世代ハッシュを計算した順序で保存する。
  const lineMap = { files: Object.keys(result.refs), rows: result.map };
  writeOnce(path.join(dir, 'line-map.json'), JSON.stringify(lineMap, null, 2) + '\n');
}

function identity(text) {
  if (!text?.includes(marker)) return null;
  if (!text.startsWith(marker)) throw new Error('入口の識別行が移動しています');
  const match = text.slice(marker.length).match(/^([a-f0-9]{64}) ([a-f0-9]{64}) ([a-f0-9]{64}) -->\n/);
  if (!match) throw new Error('入口の識別行が壊れています');
  const body = text.slice(marker.length + match[0].length);
  if (hash(body) !== match[3]) throw new Error('入口に手元の変更があります');
  return { generation: match[1], backup: match[2] };
}

// 読み取りは保存時の入口と世代だけで検証する。
export function readClaudeMdParts(file) {
  const current = read(file);
  const id = identity(current);
  if (!id) return { current, source: current, organization: '' };
  const parent = path.join(path.dirname(file), 'rules-ref');
  const dir = path.join(parent, id.generation);
  for (const folder of [parent, dir]) {
    if (!fs.lstatSync(folder).isDirectory()) throw new Error('参照先が通常のディレクトリではありません');
  }
  function reference(name) {
    const target = path.join(dir, name);
    if (!fs.lstatSync(target).isFile()) throw new Error('参照先が通常ファイルではありません');
    return read(target);
  }
  const { files, rows: map } = JSON.parse(reference('line-map.json'));
  if (!Array.isArray(files) || !Array.isArray(map) || !files.includes('organization.md')) {
    throw new Error('参照ファイルまたは対応表が不正です');
  }
  const names = new Set(files);
  if (names.size !== files.length || files.some(f => typeof f !== 'string' || !/^[A-Za-z0-9_-]+\.md$/.test(f))
    || map.some(row => !names.has(row?.file) || row.file === 'organization.md')) {
    throw new Error('対応表のファイル名が不正です');
  }
  const refs = Object.fromEntries(files.map(f => [f, reference(f)]));
  if (hash(JSON.stringify([refs, map])) !== id.generation) throw new Error('参照ファイルまたは対応表が変わっています');
  const source = reconstruct(refs, map);
  return { current, source, organization: refs['organization.md'], refs, map, dir, ...id };
}

// All writers edit the reconstructed source. The only mutable pointer is CLAUDE.md.
function openEntry(file, repo) {
  const base = path.dirname(file);
  const exists = fs.existsSync(file);
  if (exists && !fs.lstatSync(file).isFile()) throw new Error('通常ファイルを指定してください');
  const state = exists ? readClaudeMdParts(file) : { current: null, source: '', organization: '' };
  const { current, source, organization } = state;
  const constitution = read(path.join(repo, 'rules/constitution.md'));
  const backup = state.backup ?? hash(source);
  const build = (body = source, notice = organization) => buildEntry(body, constitution, { organization: notice, backup });
  function save(body, notice, preview = false) {
    const result = build(body, notice);
    if (result.entry === current) return false;
    if (preview) return true;
    fs.mkdirSync(base, { recursive: true });
    const backups = directory(directory(base, 'rules-ref'), 'backups');
    const copy = path.join(backups, backup + '.md');
    if (!state.generation) writeOnce(copy, source);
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
  if (values.apply && !entryEnabled()) throw new Error('config/claude-entry.json でこのPCの入口化が有効になっていません');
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
