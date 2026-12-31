import fs from 'node:fs';
import path from 'node:path';
import { normalizeHost, registrableDomain, findAccount, secretKey } from './ai-account-ledger.mjs';
import { CredentialPlanError, decidePaymentReadiness } from './payment-readiness.mjs';

export const loadPlanConfig = () => JSON.parse(fs.readFileSync(new URL('../../config/credential-plan.json', import.meta.url), 'utf8'));
export { CredentialPlanError } from './payment-readiness.mjs';
const lower = value => String(value || '').toLowerCase();
const maskNames = (value, names) => names.filter(Boolean).reduce((text, name) => text.split(name).join(maskUsername(name)), String(value || ''));
export const maskUsername = value => {
  const name = String(value || '');
  const at = name.indexOf('@');
  return (at < 0 ? name : name.slice(0, at)).slice(0, 2) + '***' + (at < 0 ? '' : name.slice(at));
};

export function siteKey(urlOrHost, config) {
  const host = normalizeHost(urlOrHost), domain = registrableDomain(host);
  return { host, domain, group: [...(Object.values(config.siteGroups || {}).find(group => group.includes(domain)) || [domain])] };
}

function publicUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new CredentialPlanError('URL が不正です'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password
    || [...url.searchParams.keys()].some(secretKey) || secretKey(url.hash)) throw new CredentialPlanError('URL が不正です');
  return url;
}

export function normalizeInventory(items, { skipInvalid = false } = {}) {
  if (!Array.isArray(items)) throw new CredentialPlanError('一覧の形式が不正です');
  function inspect(value, key = '') {
    if (secretKey(key)) throw new CredentialPlanError('秘密の値を一覧に入れない');
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) inspect(v, k);
    }
  }
  const skipped = { nonWeb: 0, invalid: 0 }, normalized = [];
  for (const item of items) {
    inspect(item);
    if (!item || typeof item.store !== 'string' || !item.store.trim() || !Array.isArray(item.urls)
      || item.urls.some(url => typeof url !== 'string') || (item.username != null && typeof item.username !== 'string')
      || (item.title != null && typeof item.title !== 'string')) throw new CredentialPlanError('一覧の形式が不正です');
    try {
      normalized.push({ store: item.store, title: item.title || '', urls: item.urls.map(url => publicUrl(url).href), username: item.username || '' });
    } catch (error) {
      if (!skipInvalid || !(error instanceof CredentialPlanError) || error.message !== 'URL が不正です') throw error;
      let nonWeb = false;
      try { nonWeb = item.urls.some(url => !['http:', 'https:'].includes(new URL(url).protocol)); } catch {}
      skipped[nonWeb ? 'nonWeb' : 'invalid']++;
    }
  }
  Object.defineProperty(normalized, 'skipped', { value: skipped, enumerable: false });
  return normalized;
}

function sameSiteItems(items, site, account) {
  return items.flatMap(item => {
    const url = item.urls.find(url => site.group.includes(registrableDomain(url)));
    return url ? [{ store: item.store, title: maskNames(item.title, items.map(entry => entry.username)),
      host: normalizeHost(url), usernameMasked: maskUsername(item.username), matchesAccount: Boolean(item.username && lower(item.username) === lower(account)) }] : [];
  });
}

function cardPrediction(flow, sameSite, actor) {
  if (!actor.card) return null;
  if (!sameSite.length) return { wouldOpen: 'new-item', usable: flow === 'signup', reason: flow === 'signup'
    ? '保管庫へ新しい項目として保存する' : '人が知らないパスワードを人に入れさせることになる' };
  const matching = flow !== 'signup' && sameSite.find(item => item.matchesAccount);
  const { store, title, usernameMasked } = matching || sameSite[0];
  return { wouldOpen: matching ? 'fill-matching' : 'existing-item', item: { store, title, usernameMasked }, usable: false,
    reason: matching ? '保存ログインは AI がそのまま使えるのでカードは要らない'
      : `同じサイトの既存項目（${store}・${title}・${usernameMasked}）の設定画面が開き、入力欄が無い（事故30 で実測）` };
}

export function buildPlan(input, config) {
  if (input.flow === 'purchase') {
    if (!Object.hasOwn(config.payers || {}, input.payer)) throw new CredentialPlanError('purchase には payer が必要です');
    const plan = buildPlan({ ...input, flow: 'signin' }, config);
    const payment = decidePaymentReadiness({ payer: config.payers[input.payer], actor: config.actors[input.actor], actorName: input.actor,
      inventory: input.paymentInventory, domain: plan.site.host, now: input.now });
    const gate = '支払いの点検（判定が READY でなければ、ここで止めて整備の段取りを先に行う）';
    const setupText = payment.setup.map(step => `${step.n}. ${step.who}：${step.what}（人の操作${step.humanTouches}回・${step.oneTime ? '一度きり' : '都度'}）`).join('\n');
    plan.flow = 'purchase'; plan.payer = input.payer; plan.payment = payment;
    plan.steps = [{ who: 'ai', what: gate }, ...plan.steps.map(step => ({ ...step, what: step.what.replace('氏名・住所・カート・規約', '氏名・住所・規約') })),
      { who: 'ai', what: '支払いの判定が READY であることを確認してから商品をカートへ入れ、段取り表の支払い手段で入力する' },
      { who: 'ai', what: '注文の確定は承認ゲート（承認がある時だけ押す）' }].map((step, i) => ({ ...step, n: i + 1 }));
    plan.checks.push({ q: '支払い手段', a: payment.method || '未整備' }, { q: '支払いの判定', a: payment.verdict });
    plan.unknowns.push(...payment.unknowns);
    // サインインの出どころ・置き場所は再利用し、実行手順は点検からの1列にする。
    const signinInstructions = plan.delegation.slice(0, plan.delegation.indexOf('4. 段取り表の手順を実行する。'));
    plan.delegation = `${gate}。判定：${payment.verdict}\n整備の段取り\n${setupText || 'なし'}\n${signinInstructions}`
      + `購入の手順（支払いの点検から順に実行）\n${plan.steps.map(step => `${step.n}. ${step.what}`).join('\n')}`
      + `\nサインインの完了条件：ai-account-ledger check --domain ${plan.site.domain} --username ${plan.account} が終了コード 0。購入は注文の承認がある時だけ確定する。`;
    return plan;
  }
  const { flow, url, actor: actorName } = input;
  const actor = Object.hasOwn(config.actors || {}, actorName) && config.actors[actorName];
  if (!['signup', 'signin', 'reset'].includes(flow) || !actor || typeof input.account !== 'string' || !input.account.trim()) throw new CredentialPlanError('段取り表の入力が不正です');
  publicUrl(url);
  if (typeof input.now !== 'string' || !Number.isFinite(Date.parse(input.now))) throw new CredentialPlanError('作成日時が不正です');
  const account = input.account.trim(), service = input.service || siteKey(url, config).domain;
  const selfStore = input.selfStore ?? actor.selfStore;
  if (!['yes', 'no', 'unknown'].includes(selfStore)) throw new CredentialPlanError('保管庫の能力が不正です');
  const site = siteKey(url, config), sameSite = sameSiteItems(normalizeInventory(input.inventory || []), site, account);
  // findAccount は一致しないと同一ドメイン全件を返すため、別人の台帳を採用しない。
  const found = site.group.flatMap(domain => findAccount(input.ledger || [], { domain, username: account }))
    .find(({ card }) => card.status !== 'not-ai-created' && card.status !== 'abandoned'
      && [card.username, card.signupEmail].some(name => lower(name) === lower(account)));
  const ledger = found ? { found: true, file: maskNames(found.file, (input.inventory || []).map(item => item.username)), store: found.card.store || '' } : { found: false };
  const card = cardPrediction(flow, sameSite, actor);
  const aiMail = (config.aiMailboxes || []).some(mail => lower(mail) === lower(account));
  const unknowns = [], sourceOrder = [];
  let strategy, store = null;
  if (flow === 'signup') {
    strategy = selfStore === 'yes' ? 'ai-generate-store' : card?.usable ? 'card-new-item' : aiMail ? 'ai-typed-mail-reset' : actor.takeover ? 'takeover-human-typed' : 'human-login';
    store = strategy === 'ai-typed-mail-reset' ? 'mail-reset' : ['ai-generate-store', 'card-new-item'].includes(strategy) ? actor.store : actor.store || null;
    sourceOrder.push({ type: strategy, store: store || '（未設定）' });
    if (strategy === 'ai-typed-mail-reset' && selfStore === 'unknown') unknowns.push('AI が自分で保管庫へ書けるか未確認。書けるなら ai-generate-store を使う');
  } else {
    if (found) sourceOrder.push({ type: 'ledger', file: ledger.file, store: ledger.store });
    for (const item of [...sameSite.filter(item => item.matchesAccount), ...sameSite.filter(item => !item.matchesAccount)]) {
      sourceOrder.push({ type: 'saved-login', ...item, instruction: '1件ずつ試し、項目ごとに結果を分けて記録' });
    }
    if (aiMail) sourceOrder.push({ type: 'service-mail', store: 'mail-reset' }, { type: 'mail-reset', store: 'mail-reset' });
    if (!found && !aiMail) sourceOrder.push({ type: 'human', store: actor.store || null });
    strategy = sourceOrder[0]?.type === 'human' ? 'human-login' : 'ai-source-order';
    store = sourceOrder.find(item => item.store)?.store || actor.store || null;
    if (found && !ledger.store) unknowns.push(`台帳に保存先が無い。担当の置き場所 ${store} へ復旧し、人へパスワードを聞かない`);
  }
  const humanNeeded = ['card-new-item', 'takeover-human-typed', 'human-login'].includes(strategy);
  const surface = !humanNeeded ? 'none' : card?.usable ? 'card' : actor.takeover ? 'takeover' : 'human-login';
  // 置き場所が決まらない段取り表は実行しない
  if (!store) throw Object.assign(new CredentialPlanError('置き場所が決まらない段取り表は実行しない'), { exitCode: 2 });
  const siteConfig = config.sites?.[site.domain] || {};
  const measured = typeof siteConfig.signupSessionTtlMin === 'number' && Number.isFinite(siteConfig.signupSessionTtlMin);
  const session = humanNeeded ? { ttlMin: measured ? siteConfig.signupSessionTtlMin : config.defaultSessionTtlMin,
    ttlSource: measured ? 'measured' : 'default', clockStartsAt: siteConfig.clockStartsAt || 'メールの認証コードの入力', keepWarmMarginMin: config.keepWarmMarginMin } : null;
  if (session && (!Number.isFinite(session.ttlMin) || !Number.isFinite(session.keepWarmMarginMin)
    || session.keepWarmMarginMin < 0 || session.ttlMin <= session.keepWarmMarginMin)) throw new CredentialPlanError('有効時間が不正です');
  const finalButtons = siteConfig.finalButtons || (flow === 'signin' ? ['サインイン'] : flow === 'reset' ? ['確認に進む', '再設定する'] : ['確認に進む', '登録する']);
  const screen = { signup: '登録画面', signin: 'サインイン画面', reset: '再設定画面' }[flow];
  const fields = flow === 'signin' ? ['パスワード'] : ['パスワード', 'パスワード再入力'];
  const message = !humanNeeded ? null : surface === 'card'
    ? `下のカードで${site.domain}のパスワードを作成してください。入力した値は保管庫に新しい項目として保存されます。お願いはこの1回だけです。`
    : `${service}の${screen}で、${flow === 'signin' ? '「パスワード」を入れ' : '「パスワード」と「パスワード再入力」に同じパスワードを入れ'}${aiMail ? '' : `、同じ画面で ${store} への保存まで行い`}、そのまま「${finalButtons.join(' → ')}」まで押してください。氏名・住所・認証コードなど他の準備は全部済んでいます。お願いはこの1回だけです。`;
  const human = { touches: humanNeeded ? 1 : 0, surface, fields: humanNeeded ? fields : [], finalButtons, message };
  if (![0, 1].includes(human.touches)) throw new CredentialPlanError('人の操作は1回までです');
  // passwordOrigin: パスワードの出どころ
  const passwordOrigin = ['ai-generate-store', 'ai-typed-mail-reset'].includes(strategy) ? 'ai-generated'
    : ['takeover-human-typed', 'human-login', 'card-new-item'].includes(strategy) ? 'human-typed'
      : strategy === 'ai-source-order' && sourceOrder[0]?.type === 'service-mail' ? 'mail-initial' : 'unknown';
  const secret = { strategy, source: sourceOrder[0] || null, store, sourceOrder, passwordOrigin };
  const steps = [], add = (who, what) => steps.push({ n: steps.length + 1, who, what });
  if (strategy === 'ai-typed-mail-reset' && selfStore === 'unknown') add('ai', '保管庫へ書けるかを確かめる（書ければ ai-generate-store に切り替える）');
  const actions = {
    'ai-generate-store': `パスワード欄では AI が生成し、${actor.store} の ${site.domain}・${account} の新しい項目へ保存して入力する`,
    'card-new-item': 'パスワード欄では段取り表の③の時点で入力カードを1回だけ出す。新しい項目への保存を確認し、AI が保存ログインを入力して最後のボタンまで進める',
    'ai-typed-mail-reset': 'パスワード欄では AI が生成して入力する。保管庫には入れず、置き場所を mail-reset（AI が読めるメールでの再設定）にする',
    'takeover-human-typed': 'パスワード欄では準備済みの画面をテイクオーバーで渡し、人が1回入力して最後のボタンまで押す',
    'human-login': surface === 'takeover' ? 'パスワード欄ではテイクオーバーで人が1回入力し、最後のボタンまで押す' : `パスワード欄では ${actor.humanLogin || 'tools/lib/human-login.mjs'} で準備した画面を渡し、人が1回入力して最後のボタンまで押す`,
    'ai-source-order': 'パスワード欄では下記の出どころを順に使い、同じサイトの保存ログインは全部、1件ずつ試し、項目ごとに結果を分けて記録する。拒否済みの古い資格情報は再使用しない',
  };
  add('ai', '時計が動かない準備（氏名・住所・カート・規約の確認など）を全部終える');
  add('ai', `時計が動き出す手順（${session?.clockStartsAt || siteConfig.clockStartsAt || 'メールの認証コードの入力'}）を行う`);
  if (humanNeeded) {
    add('ai', `その直後に人へ依頼を1回だけ送る：${message}`);
    add('ai', `人が有効時間−keepWarmMarginMin（${session.ttlMin - session.keepWarmMarginMin}分）以内に来なければ、時計が動き出す手順からやり直して画面を新しく保つ。人に2回目の依頼を送らない`);
  } else add('ai', actions[strategy]);
  const completionStart = steps.length + 1;
  add('ai', `${humanNeeded ? actions[strategy] + '。' : ''}${humanNeeded && surface !== 'card' ? '人が' : 'AI が'}最後のボタンまで押したら、${flow === 'signup' ? '登録' : flow === 'reset' ? '再設定' : 'サインイン'}完了を画面で確かめる`);
  if (humanNeeded) {
    if (aiMail) {
      add('ai', `仕上げ：台帳に passwordOrigin=${passwordOrigin} で add → 人の入力直後に、AI が ${account} で再設定を自分で発行し、AI が作ったパスワードに置き換えて ${store} へ保存する → 新しいブラウザで保存ログインだけでサインインする → \`ai-account-ledger prove\`。人には聞かない`);
    } else {
      add('ai', `仕上げ：台帳に passwordOrigin=${passwordOrigin} で add → 人の1回の操作の中で、同じ画面で ${store} への保存まで行う。依頼は1回のまま増やさない。その後 AI が新しいブラウザで保存ログインだけでサインインを確かめて \`ai-account-ledger prove\``);
    }
  } else {
    add('ai', store === 'mail-reset' ? `置き場所 mail-reset：再設定メールが ${account} の AI が読める受信箱に届くことを確かめ、台帳の storeProof に受信箱のアドレスを書く`
      : `置き場所 ${store} の ${site.domain}・${account} の項目へ保存し、一覧で1件以上を確認する`);
    add('ai', '作成時のセッションを使わず、新しいブラウザで置き場所だけを使ってサインイン（mail-reset は再設定から）する');
    add('ai', `台帳に passwordOrigin=${passwordOrigin} で add → prove。保存の証拠・別環境サインインが揃うまで完了と書かない。秘密の値は記録しない`);
  }
  const sourceText = sourceOrder.map((item, i) => `${i + 1}. ${item.type}（${item.store || '（未設定）'}${item.title ? `・${item.title}` : ''}${item.usernameMasked ? `・${item.usernameMasked}` : ''}）${item.instruction || ''}`).join(' → ');
  const delegation = [
    `1. 確認コード・初期パスワードは ${account} の受信箱を作業中ブラウザで開いて取る。`,
    `2. ${actions[strategy]}。出どころの順：${sourceText}。`,
    `3. ${strategy === 'card-new-item' ? '入力カードは段取り表の③の時点で1回だけ出す' : '入力カードを出さない'}。同じカードを再発行しない。`,
    `4. 段取り表の手順を実行する。\n${steps.map(step => `${step.n}. ${step.who === 'ai' ? 'AI' : '人'}：${step.what}`).join('\n')}`,
    `5. 完了の条件は段取り表の手順 ${completionStart}〜${steps.length}（${humanNeeded ? '⑤〜⑧：' : ''}画面での完了確認・保存・別環境サインイン・台帳 add → prove）。\n   または \`ai-account-ledger check --domain ${site.domain} --username ${account}\` が終了コード 0。`,
  ].join('\n');
  const skippedText = [input.inventorySkipped?.nonWeb ? `Web 以外 ${input.inventorySkipped.nonWeb}件` : '',
    input.inventorySkipped?.invalid ? `不正 URL ${input.inventorySkipped.invalid}件` : ''].filter(Boolean).join('・');
  const checks = [
    { q: '既存ログイン', a: `${sameSite.length}件：${sameSite.map(item => `${item.store}・${item.title}・${item.usernameMasked}（${item.matchesAccount ? '一致' : '不一致'}）`).join('／') || 'なし'}${skippedText ? `（${skippedText}は対象外）` : ''}` },
    { q: 'カードが開くもの', a: card ? `${card.wouldOpen}（${card.usable ? '使える' : '使えない'}：${card.reason}）` : '入力カードなし' },
    { q: '出どころ', a: sourceText || '候補なし。AI が復旧する' },
    { q: '置き場所', a: store },
    { q: '人の一点と有効時間', a: `${human.touches}回・${surface}${session ? `・${fields.join('／')}・${session.clockStartsAt}から${session.ttlMin}分（${session.ttlSource}）` : '・人待ちなし'}` },
    { q: 'パスワードの出どころ', a: passwordOrigin },
    { q: '完了の条件', a: `\`ai-account-ledger check --domain ${site.domain} --username ${account}\` が終了コード 0` },
  ];
  // account は委任先の受信箱指定として保持。一覧由来のユーザー名は表示用メタデータだけを伏せる。
  return { version: 1, flow, url, account, actor: actorName, service, createdAt: input.now, site, sameSite, ledger, card, secret, human, session, steps, delegation, checks, unknowns, passwordOrigin };
}

export function renderPlan(plan) {
  return [`${plan.service}の段取り表（${plan.flow}）`, ...plan.checks.map(({ q, a }) => `${q}：${a}`),
    ...(plan.payment ? ['支払いの整備', ...plan.payment.setup.map(step => `${step.n}. ${step.who}：${step.what}（人の操作${step.humanTouches}回・${step.oneTime ? '一度きり' : '都度'}）`)] : []),
    '手順', ...plan.steps.map(({ n, who, what }) => `${n}. ${who === 'ai' ? 'AI' : '人'}：${what}`),
    `人への依頼：${plan.human.message || 'なし'}`, '委任文', plan.delegation, '未確認事項', ...plan.unknowns].join('\n');
}
const safeName = value => String(value).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '_').slice(0, 120);
export const planFilename = plan => `${safeName(plan.site.domain)}__${safeName(plan.account)}.json`;
export function savePlan(dir, plan) {
  const file = path.join(dir, planFilename(plan));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + '\n', { mode: 0o600 });
  return file;
}
export function loadPlans(dir) {
  let files;
  try { files = fs.readdirSync(dir); } catch (error) { if (error.code === 'ENOENT') return []; throw new Error('段取り表を読めません'); }
  return files.filter(file => file.endsWith('.json')).sort().map(file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
}
export function findPlan(plans, { domain }) {
  const key = registrableDomain(domain);
  return plans.filter(plan => plan.version === 1 && (plan.site?.domain === key || plan.site?.group?.includes(key)))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0] || null;
}
export function credentialCardUrl(text) {
  const match = String(text || '').match(/agent\.meta\.ai\/connect\/browser-credentials#page_url=[^\s"'<>]+/i)?.[0];
  return match ? `https://${match.replaceAll('&amp;', '&')}` : '';
}
export function predictCard({ cardUrl, inventory = [], plan, config, actor = 'fuwa' }) {
  const parsed = new URL(cardUrl);
  if (parsed.hostname !== 'agent.meta.ai' || parsed.pathname !== '/connect/browser-credentials') throw new CredentialPlanError('カード URL が不正です');
  const params = new URLSearchParams(parsed.hash.slice(1)), pageUrl = params.get('page_url');
  publicUrl(pageUrl);
  const site = siteKey(pageUrl, config);
  if (!Object.hasOwn(config.actors, actor)) throw new CredentialPlanError('actor が不正です');
  const matching = plan && findPlan([plan], { domain: site.domain });
  const flow = /作成|create|signup|register/i.test(`${params.get('password_label') || ''} ${pageUrl}`) ? 'signup' : 'signin';
  return { domain: site.domain, planFound: Boolean(matching), card: matching ? matching.card
    : cardPrediction(flow, sameSiteItems(normalizeInventory(inventory), site, ''), config.actors[actor]) };
}
