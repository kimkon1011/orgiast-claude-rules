import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const changesPath = join(__dirname, 'changes.json');
const designPath = join(__dirname, 'design-system.md');
const tablesPath = join(__dirname, 'tables.html');
const skillPath = join(__dirname, 'SKILL.md');

function loadChanges() {
  try { return JSON.parse(readFileSync(changesPath, 'utf8')); }
  catch { return { changes: [], appliedOrder: [] }; }
}

function saveChanges(registry) {
  writeFileSync(changesPath, JSON.stringify(registry, null, 2) + '\n');
}

// --- 変更管理コマンド ---

function cmdListChanges() {
  const reg = loadChanges();
  if (reg.changes.length === 0) {
    console.log('登録された変更はありません。');
    return;
  }
  console.log('=== 名前付き変更一覧 ===\n');
  for (const ch of reg.changes) {
    const active = reg.appliedOrder.includes(ch.name) ? '有効' : '無効（ロールバック済み）';
    console.log(`  名前: ${ch.name}`);
    console.log(`  状態: ${active}`);
    console.log(`  対象: ${ch.target} (${ch.type})`);
    console.log(`  変更: ${ch.oldValue} → ${ch.newValue}`);
    console.log(`  作成: ${ch.createdAt}`);
    console.log('');
  }
  console.log(`適用順序: ${reg.appliedOrder.join(' → ') || '（なし）'}`);
}

function cmdApplyChange(name) {
  const reg = loadChanges();
  const ch = reg.changes.find(c => c.name === name);
  if (!ch) {
    console.error(`変更「${name}」が見つかりません。`);
    console.error('list-changes で登録済みの変更を確認してください。');
    process.exit(1);
  }
  if (reg.appliedOrder.includes(name)) {
    console.log(`変更「${name}」は既に適用されています。`);
    return;
  }
  // design-system.md に変更を適用
  let design = readFileSync(designPath, 'utf8');
  const targetStr = ch.oldValue;
  const replacement = ch.newValue;
  if (!design.includes(targetStr)) {
    console.error(`変更「${name}」: design-system.md に oldValue「${targetStr}」が見つかりません。`);
    console.error('ファイルが手動で編集されたか、既に別の値に変わっています。');
    process.exit(1);
  }
  design = design.replaceAll(targetStr, replacement);
  writeFileSync(designPath, design);
  reg.appliedOrder.push(name);
  saveChanges(reg);
  console.log(`変更「${name}」を適用しました: ${targetStr} → ${replacement}`);
}

function cmdRevertChange(name) {
  const reg = loadChanges();
  const ch = reg.changes.find(c => c.name === name);
  if (!ch) {
    console.error(`変更「${name}」が見つかりません。`);
    process.exit(1);
  }
  if (!reg.appliedOrder.includes(name)) {
    console.log(`変更「${name}」は適用されていません。`);
    return;
  }
  // ロールバック: 現在の値を oldValue に戻す
  let design = readFileSync(designPath, 'utf8');
  const currentValue = ch.newValue;
  const rollbackValue = ch.oldValue;
  if (design.includes(currentValue)) {
    design = design.replaceAll(currentValue, rollbackValue);
    writeFileSync(designPath, design);
    reg.appliedOrder = reg.appliedOrder.filter(n => n !== name);
    saveChanges(reg);
    console.log(`変更「${name}」をロールバックしました: ${currentValue} → ${rollbackValue}`);
  } else {
    console.error(`変更「${name}」: design-system.md に newValue「${currentValue}」が見つかりません。`);
    process.exit(1);
  }
}

function cmdAddChange(name, target, type, oldValue, newValue) {
  const reg = loadChanges();
  if (reg.changes.some(c => c.name === name)) {
    console.error(`変更「${name}」は既に登録されています。`);
    process.exit(1);
  }
  reg.changes.push({
    name,
    target,
    type,
    oldValue,
    newValue,
    createdAt: new Date().toISOString().slice(0, 16).replace('T', ' ')
  });
  saveChanges(reg);
  console.log(`変更「${name}」を登録しました（未適用）。適用するには apply-change "${name}" を実行してください。`);
}

// --- 下書き生成コマンド（既存） ---

function cmdGenerate(folder, project, accent) {
  const pages = [];
  for (const [, start, end, titles] of read('SKILL.md').matchAll(/^\|(\d+)–(\d+)\|([^|]+)\|/gm)) {
    if (+start !== pages.length + 1) throw new Error('章の開始ページが不連続です');
    pages.push(...titles.split('、'));
    if (pages.length !== +end) throw new Error('ページ数と見出し数が一致しません');
  }
  if (pages.length !== 50) throw new Error('原本の50ページと一致しません');
  const outline = pages.map((title, i) =>
    '## ' + (i + 1) + '　' + title + '\n\n- 要旨：\n- 図版指示：\n- 出典：\n- 未確定事項：\n'
  ).join('\n');
  const safeName = project.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const tables = read('tables.html').replace('--accent: #00A89D', '--accent: ' + accent)
    .replaceAll('出展計画', () => safeName);
  const design = read('design-system.md').replace('## 1. カラー', '## 1. カラー\n案件の上罫色は ' + accent + '。');
  mkdirSync(folder, { recursive: true });
  const save = (name, data) => writeFileSync(join(folder, name), data, { flag: 'wx' });
  save('proposal.md', '# ' + project + '　提案書下書き\n\n[見積・工程表](tables.html)\n\n' + outline);
  save('tables.html', tables);
  save('design-system.md', design.replace('SKILL.md の対応表', 'proposal.md の章立て'));
  console.log(`✅ 下書きを生成しました: ${folder}/`);
  console.log(`   - proposal.md（50ページ構成）`);
  console.log(`   - tables.html（見積比較＋工程表）`);
  console.log(`   - design-system.md（デザインシステム）`);
  if (accent !== '#00A89D') {
    console.log(`   - アクセントカラー: ${accent}（既定: #00A89D）`);
  }
}

// --- メイン ---

function usage() {
  console.error(`
使い方:
  node draft.mjs "新規出力先" "案件名" ["#アクセントカラー"]
    → 提案書下書きを生成

  node draft.mjs list-changes
    → 登録済みの名前付き変更を一覧表示

  node draft.mjs apply-change "変更名"
    → 名前付き変更を design-system.md に適用

  node draft.mjs revert-change "変更名"
    → 名前付き変更をロールバック

  node draft.mjs add-change "変更名" --target <変数名> --type <種類> --old <旧値> --new <新値>
    → 新しい名前付き変更を登録（未適用）
`);
  process.exit(1);
}

const [cmd, ...args] = process.argv.slice(2);

if (!cmd) { usage(); }

switch (cmd) {
  case 'list-changes':
    cmdListChanges();
    break;

  case 'apply-change':
    if (!args[0]) { console.error('変更名を指定してください。'); process.exit(1); }
    cmdApplyChange(args[0]);
    break;

  case 'revert-change':
    if (!args[0]) { console.error('変更名を指定してください。'); process.exit(1); }
    cmdRevertChange(args[0]);
    break;

  case 'add-change': {
    const opts = {};
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--target') opts.target = args[++i];
      else if (args[i] === '--type') opts.type = args[++i];
      else if (args[i] === '--old') opts.oldValue = args[++i];
      else if (args[i] === '--new') opts.newValue = args[++i];
      else if (!opts.name) opts.name = args[i];
    }
    if (!opts.name || !opts.target || !opts.type || opts.oldValue === undefined || opts.newValue === undefined) {
      console.error('add-change "変更名" --target <変数名> --type <種類> --old <旧値> --new <新値>');
      process.exit(1);
    }
    cmdAddChange(opts.name, opts.target, opts.type, opts.oldValue, opts.newValue);
    break;
  }

  default:
    // 下書き生成モード（従来の引数）
    const [folder, project, accent = '#00A89D'] = [cmd, ...args];
    if (!folder || !project?.trim() || /[\r\n]/.test(project) || !/^#[\da-f]{6}$/i.test(accent)) {
      usage();
    }
    cmdGenerate(folder, project, accent);
    break;
}
