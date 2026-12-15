import { loadRoutes } from './human-ask.mjs';
import fs from 'node:fs';
import { loadAccountConfig, resolveLedgerDir, readLedger, findAccount, normalizeHost } from './ai-account-ledger.mjs';
import { credentialCardUrl, loadPlanConfig, loadPlans, findPlan, predictCard } from './credential-plan.mjs';
import { paymentSecretKey } from './payment-readiness.mjs';

export const maskCode = value => String(value).slice(0, 2) + '*'.repeat(Math.max(2, String(value).length - 2));
// 台帳には原文・証跡・LLMの引用にも秘密を残さない。例外メッセージは保存しない。
export function redactSecrets(value, secrets = []) {
  if (Array.isArray(value)) return value.map(x => redactSecrets(x, secrets));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, /^(?:password|token|secret|value)$/i.test(k) || (paymentSecretKey(k) && typeof v !== 'boolean') ? '[伏字]' : redactSecrets(v, secrets)]));
  if (typeof value !== 'string') return value;
  let text = value;
  for (const secret of secrets) if (secret != null && String(secret)) text = text.split(String(secret)).join(maskCode(secret));
  return text.replace(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g, '[伏字]')
    .replace(/((?:カード番号|セキュリティコード|有効期限|card_?number|ccnum|cvv|cvc|expiry|security_?code)\s*[:：=は]\s*)[「『"']?[^\s、。「」『』"']+[」』"']?/gi, '$1[伏字]')
    .replace(/(\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?\b)|(?<!\d)\d{4,8}(?!\d)/g, (match, date) => date || maskCode(match))
    .replace(/((?:パスワード|password|token|トークン|secret|API[_ -]?KEY)\s*[:：=]\s*)[「『"']?[^\s、。「」『』"']+[」』"']?/gi, '$1[伏字]')
    .replace(/((?:パスワード|password|token|トークン|secret|API[_ -]?KEY)\s*(?:は|が|is)?\s*)[「『"'][^」』"']+[」』"']/gi, '$1[伏字]')
    .replace(/((?:パスワード|password|token|トークン|secret|API[_ -]?KEY)(?:\s*(?:は|が|is)\s*|\s+))[A-Za-z0-9][^\s、。「」『』"']*/gi, '$1[伏字]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [伏字]')
    .replace(/\b(?:sk-|ghp_|gho_|github_pat_|AIza)[A-Za-z0-9_-]{10,}\b/g, '[伏字]');
}

export const messageTime = message => {
  if (message.internalDate) return Number(message.internalDate);
  const value = message.timestamp ?? message.ts ?? message.date ?? message.at;
  return typeof value === 'number' ? value : Date.parse(value);
};
export function messageItems(result) {
  const items = Array.isArray(result) ? result : result?.items ?? result?.messages;
  if (!Array.isArray(items)) throw new Error('メッセージ一覧の形式が不正です');
  return items;
}

function candidates(messages, { at, service }) {
  const cutoff = Date.parse(at) - 15 * 60_000;
  return messages.flatMap(message => {
    const time = messageTime(message);
    if (!Number.isFinite(time) || time < cutoff) return [];
    const text = [message.subject, message.text, message.body, message.snippet].filter(Boolean).join('\n');
    return [...text.matchAll(/(?<!\d)\d{4,8}(?!\d)/g)].filter(m => /code|コード|認証|確認|verification|OTP|ワンタイム|セキュリティ/i.test(text.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60)))
      .map(m => ({ value: m[0], time, matched: Boolean(service && `${message.from || ''} ${text}`.toLowerCase().includes(service.toLowerCase())) }));
  }).sort((a, b) => Number(b.matched) - Number(a.matched) || b.time - a.time);
}

export async function resolveNeed({ need, service = '', chatID, at, text }, deps = {}) {
  const config = deps.routesConfig || loadRoutes();
  const routes = (config[need] || config.info || []).map(route => ({ id: route.id, label: route.label, status: 'manual', evidence: '未試行' }));
  const route = (id, label) => {
    let item = routes.find(x => x.id === id);
    if (!item) { item = { id, label, status: 'manual', evidence: '未試行' }; routes.push(item); }
    return item;
  };
  let value = null;
  async function attempt(item, fn, inspect) {
    if (!fn) return;
    try {
      const found = await inspect(await fn());
      item.status = found ? 'found' : 'not_found';
      item.evidence = found?.evidence || '対象期間・条件で該当なし';
      if (found) value = found.value;
    } catch { item.status = 'error'; item.evidence = '取得に失敗（秘密を含みうるためエラー原文は記録しない）'; }
  }
  if (need === 'otp') {
    const since = new Date(Date.parse(at) - 15 * 60_000).toISOString();
    const queries = ['code', 'コード', '認証', '確認', 'verification', 'OTP', 'ワンタイム', 'セキュリティ'];
    const searches = [
      [route('beeper-search', 'Beeper 全チャット'), deps.searchBeeper && (async () => {
        const all = [];
        for (const query of queries) all.push(...messageItems(await deps.searchBeeper(query, { limit: 100, since })));
        return all;
      })],
      [route('beeper-sms', 'Beeper SMS（Google Messages）'), deps.listRecentSms && (() => deps.listRecentSms({ since, at }))],
      ...(deps.otpMailboxes || JSON.parse(fs.readFileSync(new URL('../../config/ai-ask-interceptor.json', import.meta.url), 'utf8')).otpMailboxes).map(user => [route(`gmail:${user}`, `Gmail（DWD）${user}`), deps.gmailSearch && (async () => {
        const messages = [], seen = new Set();
        let pageToken;
        do {
          const page = await deps.gmailSearch({ user, query: `after:${Math.floor(Date.parse(since) / 1000)} {code コード 認証 確認 verification OTP ワンタイム セキュリティ}`, max: 100, withBody: true, ...(pageToken ? { pageToken } : {}) });
          messages.push(...messageItems(page));
          pageToken = page.nextPageToken;
          if (pageToken && seen.has(pageToken)) throw new Error('メール検索が途中で停止');
          seen.add(pageToken);
        } while (pageToken);
        return messages;
      })]),
    ];
    for (const [item, fn] of searches) {
      if (value) { item.status = 'skipped'; item.evidence = 'コード取得済み'; continue; }
      await attempt(item, fn, result => {
        const hit = candidates(messageItems(result), { at, service })[0];
        return hit && { value: hit.value, evidence: `${new Date(hit.time).toISOString()} コード ${maskCode(hit.value)}${hit.matched ? '（サービス一致）' : ''}` };
      });
    }
    const gmail = routes.find(x => x.id === 'gmail-dwd');
    if (gmail && searches.some(([item]) => item.id.startsWith('gmail:'))) {
      const mail = routes.filter(x => x.id.startsWith('gmail:'));
      gmail.status = mail.some(x => x.status === 'found') ? 'found' : mail.some(x => x.status === 'error') ? 'error' : mail.every(x => x.status === 'skipped') ? 'skipped' : mail.some(x => x.status === 'manual') ? 'manual' : 'not_found';
      gmail.evidence = 'メールボックス別の経路を参照';
    }
  } else if (need === 'payment') {
    const planRoute = route('credential-plan', '段取り表 purchase を引く');
    try {
      const planConfig = deps.planConfig || loadPlanConfig();
      const plans = await (deps.readPlans || (() => (planConfig.planDirs || []).flatMap(loadPlans)))();
      const accountConfig = deps.accountConfig || loadAccountConfig();
      const alias = Object.entries(accountConfig.serviceAliases || {}).find(([name]) => name.toLowerCase() === service.toLowerCase());
      const domain = alias?.[1] || service;
      const plan = domain ? findPlan(plans.filter(plan => plan.flow === 'purchase'), { domain }) : null;
      planRoute.status = plan ? 'found' : 'not_found';
      planRoute.evidence = plan ? `購入の段取り表あり。支払い判定：${plan.payment?.verdict || 'NOT_CHECKED'}。着手前に点検を取り直し、READY でなければ整備する`
        : '購入の段取り表なし。credential-plan plan --flow purchase で支払いを点検する';
    } catch { planRoute.status = 'error'; planRoute.evidence = '購入の段取り表を読めません。支払いの点検から行う'; }
    route('site-saved-card', '買い先の保存カード').evidence = '保存カードの有無とセキュリティコードの要否を見る（値は読まない）';
    route('payer-vault', '会社の支払い保管庫・サービスアカウント').evidence = 'payment-inventory で点検する。トークンが無ければ op を起動しない';
    route('payment-setup', '整備の段取り').evidence = 'READY になるまでカートへ進まない。次から：何を・どこに・誰が一度だけ行うかを書く';
  } else if (need === 'credential') {
    const ledgerRoute = route('ai-account-ledger', 'AI作成アカウント台帳');
    routes.splice(routes.indexOf(ledgerRoute), 1); routes.unshift(ledgerRoute);
    const cardUrl = credentialCardUrl(text);
    if (cardUrl) {
      const planRoute = route('credential-plan', '段取り表（カードを出す前の点検）');
      routes.splice(routes.indexOf(planRoute), 1); routes.unshift(planRoute);
      try {
        const planConfig = deps.credentialPlanConfig || loadPlanConfig();
        const plans = deps.credentialPlans ?? (planConfig.planDirs || []).flatMap(loadPlans);
        const prediction = predictCard({ cardUrl, config: planConfig });
        const plan = findPlan(plans, { domain: prediction.domain });
        planRoute.status = plan ? 'found' : 'none';
        const card = plan?.card;
        planRoute.evidence = !plan ? '段取り表なし＝カードを出す前の点検が無い。credential-plan plan で既存ログイン・カードが開くもの・出どころ・置き場所・人の一点を先に決める'
          : `${card && !card.usable ? `このカードは入力できない見込み（${card.reason}）。同じカードを再発行しない。` : ''}方式 ${plan.secret.strategy}・人の操作 ${plan.human.touches} 回・カードの予測 ${card?.wouldOpen || 'なし'}（${card?.usable ? '使える' : '使えない'}：${card?.reason || 'カード非対応'}）`;
      } catch { planRoute.status = 'error'; planRoute.evidence = '段取り表を読めません。カードを出す前に credential-plan plan で点検する'; }
    }
    try {
      const accountConfig = deps.accountConfig || loadAccountConfig();
      const alias = Object.entries(accountConfig.serviceAliases || {}).find(([name]) => name.toLowerCase() === service.toLowerCase());
      const domain = alias?.[1] || (/\.|:\/\//.test(service) ? normalizeHost(service) : null);
      const query = { domain, service };
      const entries = await (deps.readLedger || readLedger)(resolveLedgerDir({ dir: deps.ledgerDir, home: deps.home, env: deps.env, config: accountConfig }), accountConfig);
      const found = findAccount(entries, query)[0];
      const events = findAccount(Object.values(deps.accountEvents || {}).map(card => ({ card })), query);
      ledgerRoute.status = found || events.length ? 'found' : 'none';
      ledgerRoute.evidence = found ? `AI が作成したアカウント（作成 ${found.card.createdAt || '不明'} ${found.card.createdBy || '不明'}・台帳 ${found.file}）。金さんはこのパスワードを持っていない。保存先 ${found.card.store || '未記入'}：保存ログインを全部試す`
        : events.length ? 'AI が作成したアカウントで台帳なし＝保存漏れ。金さんはこのパスワードを持っていない。初期パスワードのメール → 再設定を自分で発行 → 保存 → 台帳記入' : '該当なし';
    } catch { ledgerRoute.status = 'error'; ledgerRoute.evidence = '台帳を読めません'; }
    const browserMailbox = route('browser-mailbox', '作業中ブラウザでメールボックスを直接開く');
    browserMailbox.status = 'manual';
    browserMailbox.evidence = 'AI が作業中ブラウザで開く経路（人の作業ではない）';
    const mailboxes = deps.otpMailboxes || JSON.parse(fs.readFileSync(new URL('../../config/ai-ask-interceptor.json', import.meta.url), 'utf8')).otpMailboxes;
    await attempt(route('service-mail', 'そのサービスから届いたメール（初期パスワード・再設定リンク）'), deps.gmailSearch && (async () => {
      const messages = [];
      const since = Math.floor((Date.parse(at) - 24 * 60 * 60_000) / 1000);
      const terms = '{パスワード password 仮パスワード 初期パスワード temporary ログイン情報 "login details"}';
      for (const user of mailboxes) {
        const result = await deps.gmailSearch({ user, query: `after:${since} ${terms}${service ? ` ${service}` : ''}`, max: 100, withBody: false });
        messages.push(...messageItems(result));
      }
      return messages;
    }), result => {
      const cutoff = Date.parse(at) - 24 * 60 * 60_000;
      const messages = messageItems(result).flatMap(message => {
        const time = messageTime(message);
        if (!Number.isFinite(time) || time < cutoff) return [];
        return [{ at: new Date(time).toISOString(), from: redactSecrets(message.from || ''), subject: redactSecrets(message.subject || '件名なし') }];
      }).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      if (!messages.length) return null;
      const summary = { count: messages.length, messages };
      const first = messages[0];
      return { value: summary, evidence: `メールあり：${first.subject}（${first.at}）。本文の値は台帳に書かない。作業中ブラウザでこのメールを開いて取得` };
    });
    await attempt(route('onepassword', '1Password（全件）'), deps.opList, result => {
      const all = typeof result === 'string' ? JSON.parse(result) : result;
      if (!Array.isArray(all)) throw new Error('一覧形式不正');
      const key = service.toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
      if (!key) return null;
      const matches = all.filter(item => [item.title, ...(item.urls || []).map(x => x.href)].filter(Boolean).join(' ').toLowerCase().includes(key));
      if (!matches.length) return null;
      const summary = { count: matches.length, titles: matches.map(x => redactSecrets(x.title || '名称なし')) };
      return { value: summary, evidence: `${summary.count}件: ${summary.titles.join('、')}${matches.length >= 2 ? '。全部試す' : ''}（パスワードは読まない）` };
    });
  } else if ((need === 'screenshot' || need === 'photo') && chatID) {
    await attempt(route('beeper-media', 'Beeper の添付'), deps.listMessages && (async () => {
      const cutoff = Date.parse(at) - 30 * 86_400_000;
      const found = [], seen = new Set();
      let cursor;
      while (true) {
        const result = await deps.listMessages(chatID, { limit: 100, ...(cursor ? { cursor, direction: 'before' } : {}) });
        const messages = messageItems(result);
        for (const m of messages) {
          const time = messageTime(m);
          if (!Number.isFinite(time) || time < cutoff || time > Date.parse(at)) continue;
          for (const a of m.attachments || []) {
            const type = a.mimeType || a.type || '';
            if (!/image|photo/i.test(type) && !/\.(?:png|jpe?g|webp|heic|gif)$/i.test(a.fileName || a.filename || a.name || '')) continue;
            found.push({ at: new Date(time).toISOString(), sender: m.senderName || m.sender?.name || m.sender || '', filename: a.fileName || a.filename || a.name || '画像' });
          }
        }
        if (messages.some(m => messageTime(m) < cutoff) || !result.hasMore) break;
        const next = result.oldestCursor;
        if (!next || seen.has(next)) throw new Error('添付の遡及が途中で停止');
        seen.add(next); cursor = next;
      }
      return found;
    }), found => found.length ? { value: redactSecrets(found), evidence: found.map(x => `${x.at} ${x.sender} ${x.filename}`).join('／') } : null);
  }
  return { resolved: value !== null, value, masked: need === 'otp' && value ? maskCode(value) : value == null ? null : redactSecrets(value), routes: redactSecrets(routes, need === 'otp' && value ? [value] : []) };
}
