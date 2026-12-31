import { secretKey } from './ai-account-ledger.mjs';

export class CredentialPlanError extends Error {}
export const paymentSecretKey = key => /^(?:number|ccnum|cvv|cvc|card_?number|security_?code|expiry)$/i.test(key);
export const merchantAllowed = (domain, payer) => (payer.merchants || []).some(merchant =>
  domain === merchant.toLowerCase() || domain.endsWith(`.${merchant.toLowerCase()}`));

export function normalizePaymentInventory(input) {
  if (input == null) return null;
  function inspect(value, key = '') {
    if ((secretKey(key) && !(key === 'tokenPresent' && typeof value === 'boolean'))
      || (paymentSecretKey(key) && ['string', 'number'].includes(typeof value))) {
      throw new CredentialPlanError('秘密の値を点検結果に入れない');
    }
    if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) inspect(v, k);
  }
  inspect(input);
  if (typeof input !== 'object' || Array.isArray(input)) throw new CredentialPlanError('点検結果の形式が不正です');
  const site = input.siteSavedCard || {}, vault = input.vault || {};
  if ((site.status != null && !['present', 'absent', 'unchecked'].includes(site.status))
    || (site.cvvAtCheckout != null && !['yes', 'no', 'unknown'].includes(site.cvvAtCheckout))
    || (vault.items != null && !Array.isArray(vault.items))) throw new CredentialPlanError('点検結果の形式が不正です');
  return { checkedAt: input.checkedAt,
    siteSavedCard: { status: site.status || 'unchecked', cvvAtCheckout: site.cvvAtCheckout || 'unknown' },
    vault: { tokenPresent: vault.tokenPresent === true, vault: vault.vault,
      items: (vault.items || []).filter(item => item && typeof item === 'object').map(({ id, title, category }) => ({ id, title, category })),
      fieldsResolved: Object.fromEntries(Object.entries(vault.fieldsResolved || {}).map(([key, value]) => [key, value === true])) } };
}

export function decidePaymentReadiness({ payer, actor, inventory, domain, now, actorName }) {
  const checked = normalizePaymentInventory(inventory);
  const executor = actorName || (actor.paymentFill === 'op-fill' ? 'claude-code' : 'fuwa');
  const result = { verdict: 'SETUP_REQUIRED', method: null, executor: null, humanTouchesAtPayment: null, setup: [], reasons: [], unknowns: [] };
  const reason = (code, text) => result.reasons.push({ code, text });
  const add = (who, what, humanTouches = 0, oneTime = false) => result.setup.push({ n: result.setup.length + 1, who, what, humanTouches, oneTime });
  const age = Date.parse(now) - Date.parse(checked?.checkedAt);
  if (!checked || !Number.isFinite(age) || age < 0 || age > 24 * 60 * 60_000) {
    result.verdict = 'NOT_CHECKED'; reason('NO_INVENTORY', '支払いの点検結果が無いか、有効時間を過ぎている'); return result;
  }
  if (!merchantAllowed(domain, payer)) {
    reason('MERCHANT_NOT_ALLOWED', '買い先ドメインを payer.merchants の設定に足す');
    add('ai', '買い先ドメインを payer.merchants の設定に足す'); return result;
  }
  const { siteSavedCard: site, vault } = checked;
  const hasCard = vault.items.some(item => item.category === 'CREDIT_CARD');
  const fieldsReady = payer.requiredFields.length > 0 && payer.requiredFields.every(field => vault.fieldsResolved[field] === true);
  const vaultReady = vault.tokenPresent && vault.vault === payer.vault && hasCard && fieldsReady;
  if (site.status === 'present' && site.cvvAtCheckout === 'no') {
    Object.assign(result, { verdict: 'READY', method: 'site-saved', executor, humanTouchesAtPayment: 0 }); return result;
  }
  if (actor.paymentFill === 'op-fill' && vaultReady) {
    Object.assign(result, { verdict: 'READY', method: site.status === 'present' && site.cvvAtCheckout === 'yes' ? 'site-saved+op-fill-cvv' : 'op-fill', executor: 'claude-code', humanTouchesAtPayment: 0 }); return result;
  }
  if (!vault.tokenPresent) {
    reason('NO_TOKEN', '支払い保管庫のサービスアカウントが無い');
    add('kim', 'サービスアカウント lahaina-pay-read を発行（Lahaina-Pay:read_items・期限90日）し、トークンを支払いを入れる PC（既定は kim-PC）の ~/.claude/op-lahaina.env の OP_SERVICE_ACCOUNT_TOKEN_LAHAINA にだけ置く（kim-PC の Claude Code が op で作成し、金さんは Windows Hello を1回承認。全 PC には配らない）', 1, true);
  }
  if (!hasCard) {
    reason('NO_CARD', '支払い保管庫にカードが無い');
    add('card-holder', `1Password アプリで ${payer.vault} にカードを1件登録（個人保管庫に既にあれば移すだけ）`, 1, true);
  }
  if (hasCard && (!fieldsReady || vault.vault !== payer.vault)) {
    reason('FIELDS_UNRESOLVED', '支払い保管庫の参照が解決していない');
    add('ai', '欄名の対応を確かめて config の requiredFields を直す');
  }
  if (actorName === 'fuwa' || actor.paymentFill === 'site-saved-only') {
    if (site.status !== 'present') add('claude-code', 'PC のブラウザで買い先にサインインし、op-fill でカードを登録して「カードを保存する」を選び、末尾4桁で保存を確かめる（人の操作0回）', 0, true);
    if (site.cvvAtCheckout !== 'no') {
      add('claude-code', '支払い入力だけを Claude Code（op-fill）へ渡す。カートの引き継ぎは未計測');
      result.unknowns.push(`カートの引き継ぎ（${domain}）未計測`);
    }
    reason('SITE_SAVED_REQUIRED', '保存カードとセキュリティコードの要否を整備する');
  }
  if (site.status === 'unchecked') add('ai', '買い先アカウントの支払い方法の画面で保存カードの有無とセキュリティコードの要否を見る（値は読まない）');
  return result;
}
