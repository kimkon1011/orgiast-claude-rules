#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGET_REASON_PREFIX = '必須列不足:';
const ORIGINAL_REASON_MARKER = '／従来理由:';
const RESTORE_REASON = '必須列不足の誤上書きから復元';

export function isRestoreTarget(row = {}) {
  const reason = String(row.statusReason ?? '');
  return row.status === '止まった'
    && reason.startsWith(TARGET_REASON_PREFIX)
    && !reason.includes(ORIGINAL_REASON_MARKER);
}

function timestampOf(value) {
  const timestamp = Date.parse(String(value ?? ''));
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function planRestoration(store = {}) {
  const history = Array.isArray(store.history) ? store.history : [];
  const targets = (Array.isArray(store.items) ? store.items : [])
    .map((row, rowIndex) => ({ row, rowIndex }))
    .filter(({ row }) => isRestoreTarget(row));
  const restorable = [];
  const unknown = [];

  for (const { row, rowIndex } of targets) {
    const id = String(row.id ?? '');
    if (!id.trim()) {
      unknown.push({ id, rowIndex, reason: '依頼ID不明' });
      continue;
    }
    const stoppedAt = timestampOf(row.updatedAt);
    if (stoppedAt === null) {
      unknown.push({ id, rowIndex, reason: '誤上書き時刻不明' });
      continue;
    }

    const previous = history
      .map((entry, index) => ({ entry, index, at: timestampOf(entry?.at) }))
      .filter(({ entry, at }) => entry?.id === row.id && at !== null && at < stoppedAt && String(entry?.status ?? '').trim())
      .sort((a, b) => a.at - b.at || a.index - b.index)
      .at(-1)?.entry;

    if (!previous) {
      unknown.push({ id, rowIndex, reason: '復元元履歴なし' });
      continue;
    }
    restorable.push({
      id,
      rowIndex,
      row,
      previousStatus: String(previous.status),
      restoredStatus: String(previous.status),
      historyAt: previous.at,
    });
  }

  return { targets, restorable, unknown };
}

function formatBackupTimestamp(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

export function formatReport(plan, { applied = false, backupPath = '', verified = 0 } = {}) {
  const lines = [
    `対象件数: ${plan.targets.length}`,
    `復元できる件数: ${plan.restorable.length}`,
    `復元元不明の件数: ${plan.unknown.length}`,
    '',
    `復元できる行${plan.restorable.length > 50 ? '（先頭50行）' : ''}:`,
  ];
  for (const item of plan.restorable.slice(0, 50)) {
    lines.push(`${item.id} | 止まった前の状態: ${item.previousStatus} | 復元後の状態: ${item.restoredStatus}`);
  }
  if (plan.restorable.length > 50) lines.push(`ほか ${plan.restorable.length - 50} 件`);
  lines.push('', '復元元不明:');
  for (const item of plan.unknown) lines.push(item.id || `(空ID・行${item.rowIndex + 1})`);
  if (applied) {
    lines.push('', `バックアップ: ${backupPath}`, `適用後検証: ${verified}/${plan.restorable.length} 件一致`);
  } else {
    lines.push('', 'dry-run: ファイルは変更していません');
  }
  return lines.join('\n');
}

export function parseArgs(argv) {
  let apply = false;
  let ledgerPath = path.join(os.homedir(), '.claude', 'followup-ledger', 'ledger.json');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--apply') apply = true;
    else if (argv[i] === '--ledger') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('--ledger にはパスが必要です');
      ledgerPath = argv[++i];
    } else throw new Error(`不明な引数: ${argv[i]}`);
  }
  return { apply, ledgerPath: path.resolve(ledgerPath) };
}

export function run({ ledgerPath, apply = false, now = new Date() }) {
  const original = fs.readFileSync(ledgerPath, 'utf8');
  const store = JSON.parse(original.replace(/^\uFEFF/, ''));
  const plan = planRestoration(store);
  if (!apply) return { plan, output: formatReport(plan), backupPath: '', verified: 0 };

  const backupPath = path.join(path.dirname(ledgerPath), `ledger.json.bak.${formatBackupTimestamp(now)}`);
  if (fs.existsSync(backupPath)) throw new Error(`バックアップ先が既に存在します: ${backupPath}`);
  fs.copyFileSync(ledgerPath, backupPath, fs.constants.COPYFILE_EXCL);

  const restoredAt = now.toISOString();
  for (const item of plan.restorable) {
    item.row.status = item.restoredStatus;
    item.row.statusReason = '';
    store.history.push({ at: restoredAt, id: item.id, status: item.restoredStatus, reason: RESTORE_REASON });
  }
  fs.writeFileSync(ledgerPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');

  const reloaded = JSON.parse(fs.readFileSync(ledgerPath, 'utf8').replace(/^\uFEFF/, ''));
  const verified = plan.restorable.filter((item) => {
    const row = reloaded.items[item.rowIndex];
    return row?.id === item.id && row.status === item.restoredStatus && row.statusReason === '';
  }).length;
  if (verified !== plan.restorable.length) {
    throw new Error(`適用後検証に失敗しました: ${verified}/${plan.restorable.length} 件一致`);
  }
  return { plan, backupPath, verified, output: formatReport(plan, { applied: true, backupPath, verified }) };
}

function isEntry() {
  return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isEntry()) {
  try {
    const result = run(parseArgs(process.argv.slice(2)));
    console.log(result.output);
  } catch (error) {
    console.error(`エラー: ${error.message}`);
    process.exitCode = 1;
  }
}
