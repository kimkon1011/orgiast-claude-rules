#!/usr/bin/env node

/**
 * site-section-prompt.mjs — X-0096 Site Section Prompt Copy Tool
 *
 * CLI ツール: Sites（v0/Lovable/Bolt.new）のセクションプロンプトを管理・活用する。
 * 展示会ブース関連ページ制作を迅速化するため、セクション定義の管理と
 * codex-do 連携でのコード生成を提供する。
 *
 * Usage:
 *   node tools/site-section-prompt.mjs list [--category <cat>] [--site-type <type>]
 *   node tools/site-section-prompt.mjs show <name>
 *   node tools/site-section-prompt.mjs add <name> --category <cat> --prompt <prompt> [--site-type <type>]
 *   node tools/site-section-prompt.mjs generate <name> [--cwd <path>] [--framework react|html]
 *   node tools/site-section-prompt.mjs validate
 *   node tools/site-section-prompt.mjs help
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SECTIONS_DIR = path.join(REPO_ROOT, 'site-sections');
const SECTIONS_FILE = path.join(SECTIONS_DIR, 'sections.json');
const USER_SECTIONS_FILE = path.join(SECTIONS_DIR, 'user-sections.json');

// ---- Helpers ----

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

function ensureSectionsDir() {
  if (!fs.existsSync(SECTIONS_DIR)) {
    fs.mkdirSync(SECTIONS_DIR, { recursive: true });
  }
}

// ---- Section Management ----

function getAllSections() {
  const builtin = readJson(SECTIONS_FILE);
  const user = readJson(USER_SECTIONS_FILE);
  const sections = {};

  if (builtin?.sections) {
    Object.assign(sections, builtin.sections);
  }
  if (user?.sections) {
    Object.assign(sections, user.sections);
  }

  return {
    sections,
    builtin: builtin || {},
    user: user || { sections: {} },
  };
}

function listSections(options = {}) {
  const { sections, builtin, user } = getAllSections();
  const entries = Object.entries(sections);

  if (entries.length === 0) {
    console.log('（セクションが登録されていません）');
    return;
  }

  for (const [name, data] of entries) {
    const category = builtin.categories?.[data.category]?.label || data.category || '未分類';
    const siteType = builtin.site_types?.[data.siteType]?.label || data.siteType || '';
    const source = user.sections?.[name] ? '📝 user' : '📦 builtin';
    const label = `${source} ${name}`;

    if (options.category && data.category !== options.category) continue;
    if (options.siteType && data.siteType !== options.siteType) continue;

    console.log(`  ${label}`);
    console.log(`     カテゴリ: ${category}${siteType ? ` / ${siteType}` : ''}`);
    console.log(`     概要: ${data.description || '説明なし'}`);
    if (data.tags?.length) {
      console.log(`     タグ: ${data.tags.join(', ')}`);
    }
    console.log('');
  }

  // カテゴリ・サイト種別の凡例
  if (!options.category && !options.siteType) {
    console.log('--- カテゴリ ---');
    for (const [key, cat] of Object.entries(builtin.categories || {})) {
      console.log(`  ${key}: ${cat.label} — ${cat.description}`);
    }
    console.log('--- サイト種別 ---');
    for (const [key, st] of Object.entries(builtin.site_types || {})) {
      console.log(`  ${key}: ${st.label} — ${st.description}`);
    }
  }
}

function showSection(name) {
  const { sections } = getAllSections();
  const data = sections[name];
  if (!data) {
    console.error(`エラー: セクション "${name}" が見つかりません`);
    process.exit(1);
  }

  console.log(`# ${name}`);
  console.log(`カテゴリ: ${data.category}`);
  if (data.siteType) console.log(`サイト種別: ${data.siteType}`);
  if (data.tags?.length) console.log(`タグ: ${data.tags.join(', ')}`);
  if (data.description) console.log(`\n${data.description}\n`);
  console.log('--- プロンプト ---');
  console.log(data.prompt);
  if (data.notes) {
    console.log('\n--- 注記 ---');
    console.log(data.notes);
  }
}

function addSection(name, opts) {
  if (!opts.category || !opts.prompt) {
    console.error('エラー: --category と --prompt は必須です');
    process.exit(1);
  }

  ensureSectionsDir();
  let userData = readJson(USER_SECTIONS_FILE) || { sections: {} };

  userData.sections[name] = {
    category: opts.category,
    siteType: opts.siteType || null,
    tags: opts.tags ? opts.tags.split(',').map(t => t.trim()) : [],
    description: opts.description || '',
    prompt: opts.prompt,
    notes: opts.notes || '',
    created: new Date().toISOString().split('T')[0],
  };

  writeJson(USER_SECTIONS_FILE, userData);
  console.log(`セクション "${name}" を追加しました (site-sections/user-sections.json)`);
}

// ---- Code Generation via codex-do ----

function generateSection(name, options = {}) {
  const { sections } = getAllSections();
  const data = sections[name];
  if (!data) {
    console.error(`エラー: セクション "${name}" が見つかりません`);
    process.exit(1);
  }

  const framework = options.framework || 'react';
  const cwd = options.cwd || REPO_ROOT;

  const promptText = `以下のセクション定義に基づいて、${framework === 'react' ? 'React + Tailwind CSS' : 'HTML + CSS'} の実コードを生成してください。\n\n## セクション名\n${name}\n\n## カテゴリ\n${data.category}\n\n## 説明\n${data.description || ''}\n\n## プロンプト\n${data.prompt}\n\n要件:\n- ${framework === 'react' ? 'React コンポーネントとして' : '単一の HTML ファイルとして'}実装\n- レスポンシブ対応（モバイル・タブレット・デスクトップ）\n- アクセシビリティ対応（ARIA ラベル・セマンティックHTML）\n- 日本語コンテンツ対応\n- 写真部分はプレースホルダー（差し替え可能なコメント付き）で実装\n- 会社名などの変数は props またはテンプレート変数として分離\n\n出力はコードブロックでなく、実装ファイルの内容のみを返してください。`;

  // XXX: codex-do 委譲（--cwd 付き）に置き換え可能
  console.log(`\n🔨 生成指示 (${framework}):`);
  console.log('---');
  console.log(promptText);
  console.log('---');
  console.log(`\ncodex-do で生成する場合:\n  node tools/codex-do.mjs "${name} セクションを実装" --cwd "${cwd}"\n`);
}

// ---- Validation ----

function validateSections() {
  const { sections, builtin } = getAllSections();
  let errors = [];

  if (!builtin.categories) {
    errors.push('built-in categories が定義されていません');
  }

  for (const [name, data] of Object.entries(sections)) {
    if (!data.category) {
      errors.push(`${name}: category が未設定`);
    } else if (builtin.categories && !builtin.categories[data.category]) {
      errors.push(`${name}: 不明なカテゴリ "${data.category}"`);
    }
    if (!data.prompt) {
      errors.push(`${name}: prompt が空`);
    }
    if (data.siteType && builtin.site_types && !builtin.site_types[data.siteType]) {
      errors.push(`${name}: 不明なサイト種別 "${data.siteType}"`);
    }
  }

  if (errors.length === 0) {
    console.log(`✅ 検証完了: ${Object.keys(sections).length} セクション、異常なし`);
  } else {
    console.error(`❌ ${errors.length} 個のエラー:`);
    for (const e of errors) {
      console.error(`   - ${e}`);
    }
    process.exit(1);
  }
}

// ---- CLI Entry ----

function printHelp() {
  console.log(`
site-section-prompt.mjs — Site Section Prompt Copy Tool (X-0096)

Usage:
  node tools/site-section-prompt.mjs list
    [--category <cat>]    カテゴリで絞り込み（hero, gallery, cases, ...）
    [--site-type <type>]  サイト種別で絞り込み

  node tools/site-section-prompt.mjs show <name>
    セクションの詳細とプロンプトを表示

  node tools/site-section-prompt.mjs add <name>
    --category <cat>         カテゴリ（必須）
    --prompt "<prompt>"      プロンプト全文（必須）
    --site-type <type>       サイト種別
    --tags "tag1,tag2"       タグ（カンマ区切り）
    --description "<desc>"   説明
    --notes "<notes>"        補足

  node tools/site-section-prompt.mjs generate <name>
    [--cwd <path>]           作業ディレクトリ
    [--framework react|html] 出力フレームワーク（default: react）

  node tools/site-section-prompt.mjs validate
    セクション定義の整合性を検証

  node tools/site-section-prompt.mjs help
    このヘルプを表示

Categories:
  hero        ヒーローセクション（メインビジュアル）
  gallery     ギャラリーセクション（画像一覧）
  cases       事例紹介セクション
  testimonials お客様の声
  cta         CTA/お問い合わせ
  pricing     料金表
  features    特徴・サービス紹介
  footer      フッター
`);
}

function parseArgs() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    printHelp();
    process.exit(0);
  }

  const command = args[0];
  const opts = {};
  let name = null;
  let i = 1;

  // Collect positional name (first non-flag arg after command)
  if (['show', 'add', 'generate'].includes(command) && i < args.length && !args[i].startsWith('--')) {
    name = args[i];
    i++;
  }

  // Parse --flags
  while (i < args.length) {
    const arg = args[i];
    if (arg === '--category' && i + 1 < args.length) {
      opts.category = args[i + 1]; i += 2;
    } else if (arg === '--site-type' && i + 1 < args.length) {
      opts.siteType = args[i + 1]; i += 2;
    } else if (arg === '--prompt' && i + 1 < args.length) {
      opts.prompt = args[i + 1]; i += 2;
    } else if (arg === '--description' && i + 1 < args.length) {
      opts.description = args[i + 1]; i += 2;
    } else if (arg === '--notes' && i + 1 < args.length) {
      opts.notes = args[i + 1]; i += 2;
    } else if (arg === '--tags' && i + 1 < args.length) {
      opts.tags = args[i + 1]; i += 2;
    } else if (arg === '--cwd' && i + 1 < args.length) {
      opts.cwd = args[i + 1]; i += 2;
    } else if (arg === '--framework' && i + 1 < args.length) {
      opts.framework = args[i + 1]; i += 2;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else {
      i++;
    }
  }

  return { command, name, opts };
}

function main() {
  const { command, name, opts } = parseArgs();

  switch (command) {
    case 'list':
      listSections(opts);
      break;
    case 'show':
      if (!name) { console.error('エラー: セクション名を指定してください'); process.exit(1); }
      showSection(name);
      break;
    case 'add':
      if (!name) { console.error('エラー: セクション名を指定してください'); process.exit(1); }
      addSection(name, opts);
      break;
    case 'generate':
      if (!name) { console.error('エラー: セクション名を指定してください'); process.exit(1); }
      generateSection(name, opts);
      break;
    case 'validate':
      validateSections();
      break;
    case 'help':
      printHelp();
      break;
    default:
      console.error(`エラー: 不明なコマンド "${command}"`);
      printHelp();
      process.exit(1);
  }
}

// Only run when executed directly (not imported)
if (isEntry(import.meta.url)) {
  main();
}