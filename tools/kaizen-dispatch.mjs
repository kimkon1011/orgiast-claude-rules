#!/usr/bin/env node
// Design §3-2: Dispatch a kaizen order to an order file.
// Usage: node tools/kaizen-dispatch.mjs --to 000 --title <short-title> --facts-file <facts.md> [--main-task "<本題>"] [--deadline "YYYY-MM-DD HH:MM"] [--order-file <path>]
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { appendOrder } from './order-append.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveOrderFile(to) {
  // Resolve order file path using the same convention as existing order tools.
  const home = process.env.ORGIAST_HOME || process.env.USERPROFILE || os.homedir();
  const candidates = [
    path.join(home, `order-${to}.md`),
    path.join(home, '.claude', `order-${to}.md`),
    path.join(__dirname, '..', 'gb-reports', `order-${to}.md`),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return file;
  }
  // Default: write to home directory
  return candidates[0];
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function buildOrderBlock({ to, title, factsFile, factsText, mainTask, deadline }) {
  const facts = factsText || (factsFile ? fs.readFileSync(factsFile, 'utf8') : '');
  const now = new Date();
  const pad2 = n => String(n).padStart(2, '0');
  const id = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}-${to}-kaizen-${title}`;
  const deadlineStr = deadline || `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} 18:00`;
  return {
    id,
    block: `指示ID: ${id}
---
## kaizen: ${to}/${title}
- 事実: ${facts.trim()}
${mainTask ? `- 本題: ${mainTask}\n` : ''}- 期限: ${deadlineStr}
- 求めること: なぜなぜ5回 → 関門の設計実装とテスト → 事故リスト登録 → summary 記録
- effort: max
`,
  };
}

export function checkDuplicate({ orderFile, block }) {
  const hash = sha256(block);
  if (!fs.existsSync(orderFile)) return null;
  const existing = fs.readFileSync(orderFile, 'utf8');
  // Check for duplicate by sha256 of facts content embedded in existing orders
  const existingHashes = new Set();
  for (const line of existing.split('\n')) {
    if (line.startsWith('# kaizen-duplicate-hash: ')) {
      existingHashes.add(line.slice('# kaizen-duplicate-hash: '.length).trim());
    }
  }
  if (existingHashes.has(hash)) {
    // Find existing ID
    const match = existing.match(/指示ID\s*[:：]\s*(\d{8}-\d{4}-[\w-]+-kaizen-[\w-]+)/);
    return match ? match[1] : 'existing';
  }
  return null;
}

export function dispatch({ to, title, factsFile, factsText, mainTask, deadline, orderFile }) {
  const { id, block } = buildOrderBlock({ to, title, factsFile, factsText, mainTask, deadline });
  const file = orderFile || resolveOrderFile(to);
  const hash = sha256(block);

  // Check duplicate
  const dup = checkDuplicate({ orderFile: file, block });
  if (dup) {
    console.log(dup);
    return { id: dup, duplicate: true };
  }

  // Append with the hash marker
  const blockWithHash = `# kaizen-duplicate-hash: ${hash}\n${block}`;

  try {
    const result = appendOrder(file, blockWithHash, { effortCheckOff: 'kaizen-dispatch auto: effort max is set in template' });
    console.log(id);
    return { id, duplicate: false };
  } catch (e) {
    console.error(`kaizen-dispatch 失敗: ${e.message}`);
    process.exit(1);
  }
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  const get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const has = (k) => args.includes(k);

  const to = get('--to');
  const title = get('--title');
  const factsFile = get('--facts-file');
  const mainTask = get('--main-task');
  const deadline = get('--deadline');
  const orderFile = get('--order-file');

  if (!to || !title || !factsFile) {
    console.error('usage: node tools/kaizen-dispatch.mjs --to <PC> --title <short-title> --facts-file <facts.md> [--main-task "<本題>"] [--deadline "YYYY-MM-DD HH:MM"] [--order-file <path>]');
    process.exit(64);
  }

  dispatch({ to, title, factsFile, mainTask, deadline, orderFile });
}