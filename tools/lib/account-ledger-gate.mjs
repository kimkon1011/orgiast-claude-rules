import { loadAccountConfig, resolveLedgerDir, readLedger, findAccount } from './ai-account-ledger.mjs';
import { detectCreationInText, detectCreationInToolUses } from './account-creation-signals.mjs';
import { redactSecrets } from './need-resolver.mjs';

export function evaluateAccountLedger({ assistantText = '', toolUses = [], home, ledgerDir, config = loadAccountConfig() } = {}) {
  if (process.env.ACCOUNT_LEDGER_GATE === 'off') return { decision: 'pass' };
  const text = detectCreationInText(assistantText, config), tools = detectCreationInToolUses(toolUses);
  if (!text.length && !tools.length) return { decision: 'pass' };
  const signals = [...text.flatMap(e => !e.domain && tools.length ? tools.map(t => ({ ...e, domain: t.domain })) : [e]), ...tools];
  const entries = readLedger(resolveLedgerDir({ dir: ledgerDir, home, config }), config);
  const missing = signals.filter(e => !findAccount(entries, e).some(entry => entry.validation.complete));
  if (!missing.length) return { decision: 'pass' };
  const domains = [...new Set(missing.map(e => e.domain || e.service || 'サービス未特定'))].join('、');
  return { decision: !text.length || process.env.ACCOUNT_LEDGER_GATE === 'warn' ? 'warn' : 'block', code: 'ACCOUNT-LEDGER',
    reason: redactSecrets(`${domains} のアカウント作成を検知。保存先への保存・別ブラウザでのサインイン確認・台帳記入が未了。\`node tools/ai-account-ledger.mjs add …\` → \`prove …\` を実行してから終えてください`) };
}
