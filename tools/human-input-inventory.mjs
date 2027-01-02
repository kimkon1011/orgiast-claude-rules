#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { loadRoutesConfig, resolveInventoryDir, KNOWN_KINDS, checkInventory, checkInventoryItem, detectHumanInputReferences, extractInventoryTags, evaluateHumanInputText } from './lib/human-input-inventory.mjs';

function nowISO() {
  return new Date().toISOString();
}

function buildTemplate(caseId, site, field, kind, owner) {
  const config = loadRoutesConfig();
  const routes = (config[kind] || []).map(r => ({
    id: r.id,
    result: 'untried',
    evidence: '',
    at: '',
  }));
  const item = {
    id: `${caseId}-${field.replace(/[\s/]+/g, '-').toLowerCase()}`,
    site,
    field,
    kind,
    routes,
    verdict: 'ai',
    humanReason: '',
  };
  const inventory = {
    case: caseId,
    owner: owner || 'unknown',
    createdAt: nowISO(),
    items: [item],
  };
  return inventory;
}

async function cmdNew(args) {
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--case') opts.case = args[++i];
    else if (args[i] === '--site') opts.site = args[++i];
    else if (args[i] === '--field') opts.field = args[++i];
    else if (args[i] === '--kind') opts.kind = args[++i];
    else if (args[i] === '--owner') opts.owner = args[++i];
    else if (args[i] === '--write') opts.write = true;
  }
  if (!opts.case || !opts.site || !opts.field || !opts.kind) {
    process.stderr.write('Usage: node tools/human-input-inventory.mjs new --case <id> --site <s> --field <f> --kind <k> [--owner <pc>] [--write]\n');
    return 2;
  }
  if (!KNOWN_KINDS.includes(opts.kind)) {
    process.stderr.write(`未知の種類: ${opts.kind}。既知: ${KNOWN_KINDS.join(', ')}\n`);
    return 2;
  }
  if (!/^[\w-]+$/.test(opts.case)) { process.stderr.write('case の形式が不正です\n'); return 2; }
  const template = buildTemplate(opts.case, opts.site, opts.field, opts.kind, opts.owner);
  const json = JSON.stringify(template, null, 2);
  if (opts.write) {
    const dir = resolveInventoryDir();
    const file = path.join(dir, `${opts.case}.json`);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(file)) {
      const existing = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (existing.case !== opts.case || !Array.isArray(existing.items)) throw new Error('既存の棚卸しが不正です');
      if (existing.items.some(item => item.id === template.items[0].id)) throw new Error('同じ項目 ID が既にあります');
      existing.items.push(template.items[0]);
      fs.writeFileSync(file, JSON.stringify(existing, null, 2) + '\n', 'utf8');
    } else fs.writeFileSync(file, json + '\n', 'utf8');
    console.log(`Wrote: ${file}`);
  } else {
    console.log(json);
  }
  return 0;
}

async function cmdCheck(args) {
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--file') opts.file = args[++i];
    else if (args[i] === '--json') opts.json = true;
  }
  if (!opts.file) {
    process.stderr.write('Usage: node tools/human-input-inventory.mjs check --file <json> [--json]\n');
    return 2;
  }
  let inventory;
  try {
    inventory = JSON.parse(fs.readFileSync(opts.file, 'utf8'));
  } catch (e) {
    process.stderr.write(`ファイルが読めません: ${e.message}\n`);
    return 2;
  }
  const config = loadRoutesConfig();
  const result = checkInventory(inventory, config);
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const r of result.results) {
      const status = r.valid ? '✓' : '✗';
      console.log(`${status} ${r.item.id} (${r.item.kind}): verdict=${r.verdict || 'invalid'}`);
      for (const e of r.errors) console.log(`  エラー: ${e}`);
      for (const w of r.warnings) console.log(`  注意: ${w}`);
    }
    console.log(`\n結果: AI可=${result.aiOk.length} 本人可=${result.humanOk.length} 無効=${result.invalid.length}`);
  }
  return result.allValid ? 0 : 1;
}

async function cmdScanText(args) {
  const opts = {};
  let text = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--file') opts.file = args[++i];
    else if (args[i] === '--stdin') opts.stdin = true;
    else if (args[i] === '--json') opts.json = true;
    else if (args[i] === '--inventory-dir') opts.inventoryDir = args[++i];
  }
  if (opts.file) {
    text = fs.readFileSync(opts.file, 'utf8');
  } else if (opts.stdin) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    text = Buffer.concat(chunks).toString('utf8');
  } else {
    process.stderr.write('Usage: node tools/human-input-inventory.mjs scan-text --file <path> | --stdin [--inventory-dir <dir>] [--json]\n');
    return 2;
  }
  const result = evaluateHumanInputText(text, { inventoryDir: opts.inventoryDir });
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (!result.detected) {
      console.log('本人入力への分類は検出されませんでした');
      return 0;
    }
    console.log(`検出: ${result.hits.length}件`);
    for (const hit of result.hits) {
      console.log(`  「${hit.match}」(${hit.context.slice(0, 60)})`);
    }
    if (result.tags.length) {
      console.log(`棚卸しタグ: ${result.tags.map(t => `${t.caseId}#${t.itemId}`).join(', ')}`);
    }
    if (result.violations.length) {
      console.log('違反:');
      for (const v of result.violations) console.log(`  ${v.code}: ${v.reason}`);
      return 1;
    }
    console.log('合格: 棚卸しは有効です');
  }
  return result.violations.length ? 1 : 0;
}

async function cmdPushable(args) {
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--inventory-dir') opts.inventoryDir = args[++i];
    else if (args[i] === '--write') opts.write = true;
  }
  const dir = opts.inventoryDir || resolveInventoryDir();
  const config = loadRoutesConfig();
  const validItems = [];
  const invalidItems = [];

  if (!fs.existsSync(dir)) {
    process.stderr.write(`棚卸しディレクトリがありません: ${dir}\n`);
    return 2;
  }

  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  for (const file of files) {
    try {
      const inventory = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      for (const item of inventory.items || []) {
        const result = checkInventoryItem(item, config, inventory.case);
        if (result.valid && result.verdict === 'human') {
          validItems.push({ case: inventory.case, item, inventory });
        } else {
          invalidItems.push({ case: inventory.case, item, inventory, errors: result.errors });
        }
      }
    } catch (error) { invalidItems.push({ case: file, item: { id: 'ファイル不正' }, errors: [error.message] }); }
  }

  const lines = [];
  lines.push('# 本人入力として有効な項目（PUSHABLE）');
  lines.push(`生成時刻: ${nowISO()}`);
  lines.push('');
  if (validItems.length === 0) {
    lines.push('（有効な項目はありません）');
  }
  for (const entry of validItems) {
    lines.push(`## ${entry.case} / ${entry.item.id}`);
    lines.push(`- 種類: ${entry.item.kind}`);
    if (entry.item.kind === 'approval') lines.push('- 注意: 本人入力ではなく承認待ち');
    lines.push(`- サイト: ${entry.item.site}`);
    lines.push(`- 項目: ${entry.item.field}`);
    lines.push(`- 理由: ${entry.item.humanReason || '（理由なし）'}`);
    for (const route of entry.item.routes || []) {
      if (route.result === 'failed' || route.result === 'unavailable') {
        lines.push(`- ${route.id}: ${route.result} — ${route.evidence || ''}`);
      }
    }
    lines.push('');
  }
  if (invalidItems.length > 0) {
    lines.push('---');
    lines.push('## 差し戻し（担当PCが棚卸し）');
    for (const entry of invalidItems) {
      lines.push(`- ${entry.case}/${entry.item.id}: ${entry.errors.join('; ')}`);
    }
  }

  const md = lines.join('\n');
  if (opts.write) {
    const outFile = path.join(dir, 'PUSHABLE.md');
    fs.writeFileSync(outFile, md, 'utf8');
    console.log(`Wrote: ${outFile}`);
  } else {
    console.log(md);
  }
  return 0;
}

export async function main(args = process.argv.slice(2)) {
  if (!args.length) {
    process.stderr.write(`Usage: node tools/human-input-inventory.mjs <new|check|scan-text|pushable> [options]\n`);
    return 2;
  }
  const cmd = args[0];
  const rest = args.slice(1);
  switch (cmd) {
    case 'new': return cmdNew(rest);
    case 'check': return cmdCheck(rest);
    case 'scan-text': return cmdScanText(rest);
    case 'pushable': return cmdPushable(rest);
    default:
      process.stderr.write(`未知のサブコマンド: ${cmd}\n`);
      return 2;
  }
}

if (isEntry(import.meta.url)) {
  main().then(code => process.exitCode = code).catch(error => { console.error(error.message); process.exitCode = 2; });
}
