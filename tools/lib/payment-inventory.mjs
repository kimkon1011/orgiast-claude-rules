import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { readEnvValue } from '../env-kv.mjs';
import { CredentialPlanError } from './payment-readiness.mjs';

export const runOp = (args, options) => {
  const result = spawnSync('op', args, { encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true, ...options });
  return { status: result.status, stdout: result.stdout };
};
export function paymentToken(payer, env, { home = os.homedir() } = {}) {
  const key = payer.tokenEnv || 'OP_SERVICE_ACCOUNT_TOKEN';
  const fromEnv = env?.[key]?.trim();
  if (fromEnv) return fromEnv;
  if (!payer.tokenFile) return '';
  const file = payer.tokenFile === '~' ? home
    : /^[~][\\/]/.test(payer.tokenFile) ? path.join(home, payer.tokenFile.slice(2))
      : payer.tokenFile;
  return readEnvValue(file, key).trim();
}
export function paymentPayer(config, key) {
  if (!Object.hasOwn(config.payers || {}, key)) throw new CredentialPlanError('payer が不正です');
  return config.payers[key];
}
export function paymentReference(payer, item, field) {
  if (![payer.vault, item, field].every(part => typeof part === 'string' && part.length && !/[\/\r\n\x00]/.test(part))) throw new CredentialPlanError('支払い保管庫の参照が不正です');
  return `op://${payer.vault}/${item}/${field}`;
}
export async function listPaymentItems(payer, { executeOp, env }) {
  const result = await executeOp(['item', 'list', '--vault', payer.vault, '--categories', 'Credit Card', '--format', 'json'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) throw new CredentialPlanError('支払い保管庫の一覧を取得できません');
  let items;
  try { items = JSON.parse(result.stdout); } catch { throw new CredentialPlanError('支払い保管庫の一覧を取得できません'); }
  if (!Array.isArray(items)) throw new CredentialPlanError('支払い保管庫の一覧を取得できません');
  return items.filter(item => item?.category === 'CREDIT_CARD' && typeof item.id === 'string')
    .map(({ id, title, category }) => ({ id, title: typeof title === 'string' ? title : '', category }));
}
export async function collectPaymentInventory(payer, { env = process.env, executeOp = runOp, home, now = new Date().toISOString() } = {}) {
  const token = paymentToken(payer, env, { home });
  const inventory = { checkedAt: now, siteSavedCard: { status: 'unchecked' }, vault: { tokenPresent: Boolean(token), vault: payer.vault, items: [], fieldsResolved: Object.fromEntries(payer.requiredFields.map(field => [field, false])) } };
  if (!token) return inventory;
  const opEnv = { ...env, OP_SERVICE_ACCOUNT_TOKEN: token };
  inventory.vault.items = await listPaymentItems(payer, { executeOp, env: opEnv });
  const item = inventory.vault.items[0];
  if (item) for (const field of payer.requiredFields) {
    try {
      const result = await executeOp(['read', paymentReference(payer, item.id, field)], { env: opEnv, stdio: ['ignore', 'ignore', 'pipe'] });
      inventory.vault.fieldsResolved[field] = result.status === 0;
    } catch { inventory.vault.fieldsResolved[field] = false; }
  }
  return inventory;
}
