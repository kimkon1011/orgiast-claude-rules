#!/usr/bin/env node
/**
 * browser-profile-ledger.mjs — ブラウザのプロフィール台帳と持続テストの記録・判定
 *
 * サブコマンド: bind / record / resolve / check-claim / render / seed-20261212
 * relay-fact.mjs の書き方の型に合わせる: ESM, isEntry, export 関数, 一時+rename の原子的書き込み
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { checkPlan } from './lib/route-registry.mjs';

// ---------------------------------------------------------------------------
// パス解決
// ---------------------------------------------------------------------------
const DRIVE_ROOT = String.raw`G:\.shortcut-targets-by-id\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi`;
const REPORTS_DIR = 'gb-reports';
const LEDGER_SUB = 'browser-profiles/ledger.json';

export function resolveLedger(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.BROWSER_PROFILE_LEDGER) return path.resolve(process.env.BROWSER_PROFILE_LEDGER);
  const driveLedger = path.join(DRIVE_ROOT, REPORTS_DIR, LEDGER_SUB);
  if (fs.existsSync(path.join(DRIVE_ROOT, REPORTS_DIR))) return driveLedger;
  return path.join(os.homedir(), REPORTS_DIR, LEDGER_SUB);
}

// ---------------------------------------------------------------------------
// 補助関数
// ---------------------------------------------------------------------------
export function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

export function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

export function isoJst(date = new Date()) {
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return `${shifted.toISOString().slice(0, 19)}+09:00`;
}

export function displayJst(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}/${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
}

export function sanitizeEvidence(text) {
  let result = String(text || '');
  // 6〜8桁の連続数字 → 伏せ
  result = result.replace(/\b\d{6,8}\b/g, '[コード伏せ]');
  // http/https URL → 伏せ
  result = result.replace(/https?:\/\/[^\s]+/g, '[URL伏せ]');
  return result;
}

// ---------------------------------------------------------------------------
// 台帳読み書き
// ---------------------------------------------------------------------------
export function readLedger(ledgerPath) {
  const data = readJson(ledgerPath);
  if (data && data.version === 1 && Array.isArray(data.bindings)) return data;
  return null;
}

export function writeLedger(ledgerPath, ledger) {
  atomicWrite(ledgerPath, JSON.stringify(ledger, null, 2) + '\n');
}

export function findBinding(ledger, account, surface) {
  const key = `${account.toLowerCase()}\t${surface}`;
  return ledger.bindings.find((b) => `${b.account.toLowerCase()}\t${b.surface}` === key);
}

// ---------------------------------------------------------------------------
// 状態の判定
// ---------------------------------------------------------------------------
export function computeStatus(binding, now = new Date()) {
  const nowMs = new Date(now).getTime();
  const events = (binding.events || []).filter((event) => new Date(event.at).getTime() <= nowMs);
  // 最後の signin pass が起点
  const signinPasses = events.filter((e) => e.event === 'signin' && e.result === 'pass');
  if (signinPasses.length === 0) {
    return { status: 'unverified', reasons: ['サインイン記録がありません'], since: null, lastEvent: events.length ? events[events.length - 1] : null };
  }
  const anchor = signinPasses[signinPasses.length - 1];
  const anchorMs = new Date(anchor.at).getTime();

  // 起点より後の fail → broken
  const failsAfter = events.filter((e) => e.result === 'fail' && new Date(e.at).getTime() > anchorMs);
  if (failsAfter.length > 0) {
    const lastFail = failsAfter.reduce((latest, event) => (
      new Date(event.at).getTime() > new Date(latest.at).getTime() ? event : latest
    ));
    return {
      status: 'broken',
      reasons: [`${displayJst(lastFail.at)} に失敗: ${(lastFail.evidence || '').slice(0, 80)}`],
      since: anchor.at,
      lastEvent: events[events.length - 1],
    };
  }

  // 起点より後の stage を調べる
  const after = events.filter((e) => new Date(e.at).getTime() > anchorMs);
  const stages = ['stage1', 'stage2', 'stage3', 'stage4'];
  const missing = [];
  let earlyStage4 = false;

  for (const stage of stages) {
    const passes = after.filter((e) => e.event === stage && e.result === 'pass');
    if (passes.length === 0) {
      missing.push(stage);
      continue;
    }
    if (stage === 'stage4') {
      const valid = passes.filter((e) => new Date(e.at).getTime() >= anchorMs + 60 * 60 * 1000);
      if (valid.length === 0) {
        missing.push(stage);
        earlyStage4 = true;
        continue;
      }
    }
  }

  if (missing.length > 0) {
    return {
      status: 'unverified',
      reasons: [
        `不足: ${missing.join('・')}`,
        ...(earlyStage4 ? ['stage4 は signin から60分以上あと'] : []),
      ],
      since: anchor.at,
      lastEvent: events[events.length - 1],
    };
  }

  return {
    status: 'established',
    reasons: [],
    since: anchor.at,
    lastEvent: events[events.length - 1],
  };
}

// ---------------------------------------------------------------------------
// check-claim 補助
// ---------------------------------------------------------------------------
const CLAIM_PATTERN = /保存され|保存済み|入り直し(は)?不要|入り直さなくて|再ログイン(は)?不要|ログイン(状態)?(を|は)?(保持|維持)|サインイン(状態)?(を|は)?(保持|維持)|サインインしたまま|ログインしたまま|以後.{0,10}(不要|要らない|いらない)/;
const NEGATION_PATTERN = /未確認|まだ確か|持続テスト(前|未)|かどうか|か確かめ|ではない|ではありません|していない|できていない|不合格/;

export function extractClaims(text) {
  const sentences = String(text).split(/[。\n]/).map((s) => s.trim()).filter(Boolean);
  return sentences.filter((s) => CLAIM_PATTERN.test(s) && !NEGATION_PATTERN.test(s)).map((sentence) => ({ sentence }));
}

export function findBindingsInClaim(ledger, sentence) {
  const lower = sentence.toLowerCase();
  return ledger.bindings.filter((b) => {
    if (lower.includes(b.account.toLowerCase())) return true;
    if (b.profileId && lower.includes(b.profileId.toLowerCase())) return true;
    return false;
  });
}

// ---------------------------------------------------------------------------
// render (Markdown 台帳出力)
// ---------------------------------------------------------------------------
export function renderLedger(ledgerPath, outPath) {
  const ledger = readLedger(ledgerPath);
  const defaultOut = outPath || ledgerPath.replace(/\.json$/, '.md');

  if (!ledger) {
    atomicWrite(defaultOut, '# ブラウザプロフィール台帳\n\n台帳が読めませんでした。\n');
    return defaultOut;
  }

  const stageDesc = [
    '段階1: 確立した窓を開いたまま、作業と同じ起動方法で別の実行を起こし https://myaccount.google.com/ がその account でログイン済み',
    '段階2: 確立した窓を閉じてから同じ確認',
    '段階3: ブラウザを完全に終了→起動してから同じ確認',
    '段階4: 1時間以上あとに同じ確認',
  ];
  const now = new Date();
  let md = `# ブラウザプロフィール台帳\n\nこの表は browser-profile-ledger.mjs が書く。手で直さない。\n\n## 段の意味\n${stageDesc.map((s) => `- ${s}`).join('\n')}\n\n## 一覧\n\n| アカウント | 面（surface） | プロフィールID | 使ってはいけないプロフィール | 状態 | 起点の signin | 揃った段 | 最後の記録（時刻・種類・evidence 60字まで） | 次の一手 |\n|---|---|---|---|---|---|---|---|---|\n`;

  for (const binding of ledger.bindings) {
    const cs = computeStatus(binding, now);
    const forbidden = (binding.forbiddenProfiles || []).join(', ') || 'なし';
    const sinceStr = cs.since ? displayJst(cs.since) : '-';
    const anchorMs = cs.since ? new Date(cs.since).getTime() : Number.NaN;
    const completed = ['stage1', 'stage2', 'stage3', 'stage4'].filter((stage) => (
      (binding.events || []).some((event) => event.event === stage
        && event.result === 'pass'
        && new Date(event.at).getTime() > anchorMs
        && (stage !== 'stage4' || new Date(event.at).getTime() >= anchorMs + 60 * 60 * 1000))
    ));
    const completedStr = completed.join('・') || 'なし';

    let lastRecord = '-';
    if (cs.lastEvent) {
      const ev = cs.lastEvent;
      lastRecord = `${displayJst(ev.at)} ${ev.event}${(ev.evidence || '').length > 60 ? (ev.evidence || '').slice(0, 57) + '…' : ` ${ev.evidence || ''}`}`;
    }

    let nextStep = '';
    if (cs.status === 'unverified') {
      const missingLabels = cs.reasons
        .filter((reason) => reason.startsWith('不足:'))
        .flatMap((reason) => reason.replace(/^不足:\s*/, '').split('・'))
        .filter(Boolean);
      nextStep = missingLabels.length ? missingLabels.join('→') : '段階1〜4';
    } else if (cs.status === 'broken') {
      nextStep = 'DWD 経路へ切り替え済みか確認。入り直しは保存パスワード1回まで。台帳に signin を記録してから stage1〜4';
    } else {
      nextStep = 'なし';
    }

    md += `| ${binding.account} | ${binding.surface} | ${binding.profileId} | ${forbidden} | ${cs.status} | ${sinceStr} | ${completedStr} | ${lastRecord} | ${nextStep} |\n`;
  }

  atomicWrite(defaultOut, md);
  return defaultOut;
}

// ===========================================================================
// サブコマンド実装
// ===========================================================================
export function opt(args, name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length && !args[idx + 1].startsWith('--') ? args[idx + 1] : fallback;
}

export function opts(args, name) {
  const results = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name && i + 1 < args.length && !args[i + 1].startsWith('--')) results.push(args[i + 1]);
  }
  return results;
}

export function doBind({ account, surface, profileId, purpose, forbidden, by, now = new Date() }, ledger) {
  const normalizedAccount = account.toLowerCase();
  const existing = findBinding(ledger, normalizedAccount, surface);
  if (existing) {
    const oldId = existing.profileId;
    existing.account = normalizedAccount;
    existing.profileId = profileId;
    existing.purpose = purpose;
    existing.forbiddenProfiles = [...forbidden];
    existing.boundAt = existing.boundAt || isoJst(now);
    existing.boundBy = existing.boundBy || by;
    existing.events ||= [];
    existing.events.push({ at: isoJst(now), event: 'note', result: 'info', by, evidence: `bind: ${oldId} -> ${profileId}` });
  } else {
    const entry = {
      account: normalizedAccount,
      surface,
      profileId,
      purpose,
      forbiddenProfiles: [...forbidden],
      boundAt: isoJst(now),
      events: [],
    };
    if (by) entry.boundBy = by;
    ledger.bindings.push(entry);
  }
}

export function doRecord({ account, surface, event, result, evidence, by, at }, ledger) {
  const existing = findBinding(ledger, account, surface);
  if (!existing) return null;
  existing.events.push({ at, event, result, by, evidence: sanitizeEvidence(evidence) });
  return existing;
}

export function seed20261212(ledger) {
  // Binding 1: muse-cloud
  let b1 = findBinding(ledger, 'seisaku-team@orgiast.jp', 'muse-cloud');
  if (!b1) {
    b1 = {
      account: 'seisaku-team@orgiast.jp',
      surface: 'muse-cloud',
      profileId: 'pe5da56036cae',
      purpose: '画面でしか出来ない作業（購入など）。メールは経路の正本（route-registry）で DWD',
      forbiddenProfiles: ['default'],
      boundAt: '2026-12-12T13:58:00+09:00',
      boundBy: '014',
      events: [],
    };
    ledger.bindings.push(b1);
  } else {
    b1.profileId = 'pe5da56036cae';
    b1.purpose = '画面でしか出来ない作業（購入など）。メールは経路の正本（route-registry）で DWD';
    b1.forbiddenProfiles = ['default'];
    b1.boundAt = b1.boundAt || '2026-12-12T13:58:00+09:00';
    b1.boundBy = b1.boundBy || '014';
  }
  const museEvents = [
    { at: '2026-12-12T13:58:00+09:00', event: 'signin', result: 'pass', by: 'ふわ', evidence: '金さんが専用プロフィールでサインイン。管理コンソール到達・Gmail 読み取り・送信を確認（その窓の中だけの確認）' },
    { at: '2026-12-12T20:27:00+09:00', event: 'fail', result: 'fail', by: 'ふわ', evidence: '予備ブランク購入の作業が既定プロフィール（default）で動き、seisaku-team@ はログアウト済み。保存パスワードでのサインインは Google が拒否' },
    { at: '2026-12-12T20:36:00+09:00', event: 'fail', result: 'fail', by: 'ふわ', evidence: '専用プロフィールで mail.google.com を開くと Gmail の紹介ページ（未ログイン）へ。google.com の Cookie は残っていたがセッションは無効' },
  ];
  for (const ev of museEvents) {
    const exists = b1.events.some((e) => e.at === ev.at && e.event === ev.event && e.result === ev.result);
    if (!exists) b1.events.push(ev);
  }

  // Binding 2: chrome-014 (events なし)
  let b2 = findBinding(ledger, 'seisaku-team@orgiast.jp', 'chrome-014');
  if (!b2) {
    ledger.bindings.push({
      account: 'seisaku-team@orgiast.jp',
      surface: 'chrome-014',
      profileId: 'Default',
      purpose: '画面でしか出来ない作業の置き場所の候補（014 の Chrome 永続プロファイル）',
      boundAt: '2026-12-12T13:58:00+09:00',
      boundBy: '014',
      events: [],
    });
  } else {
    b2.profileId = 'Default';
    b2.purpose = '画面でしか出来ない作業の置き場所の候補（014 の Chrome 永続プロファイル）';
    b2.forbiddenProfiles = [];
    b2.boundAt ||= '2026-12-12T13:58:00+09:00';
    b2.boundBy ||= '014';
    b2.events ||= [];
  }
}

// ===========================================================================
// CLI エントリ
// ===========================================================================
export async function main(args = process.argv.slice(2)) {
  const command = args[0];
  const ledgerPath = resolveLedger(opt(args, '--ledger'));
  const jsonOutput = args.includes('--json');
  const noRender = args.includes('--no-render');

  if (!command || args.includes('--help') || args.includes('-h')) {
    console.log(`使い方: browser-profile-ledger.mjs <subcommand> [options]

サブコマンド:
  bind        --account <email> --surface <name> --profile <id>
              [--purpose <s>] [--forbid <id>]... [--by <s>]
   紐付けを登録/更新。既存の組があれば profileId を更新し、events に note を追記。

  record      --account <email> --surface <name> --event <type>
              [--result pass|fail|info] [--evidence <s>] [--by <s>] [--at <ISO>]
   イベントを記録。result 省略時の既定: fail→fail, note→info, 他→pass。
   evidence は必須（空なら終了コード2）。6〜8桁の数字と URL は自動伏せ。

  resolve     --account <email> --surface <name> [--profile <id>] [--op <send|draft|read>]
   プロフィールの使用可否を判定。終了コード: 0=established / 3=unverified・broken / 4=プロフィール不一致 / 5=組なし。

  check-claim --text <s> | --text-file <path>
   持続の主張（「保存された」「入り直し不要」等）を含む文をチェック。
   違反があれば終了コード2。

  render      [--out <path>]
   Markdown 台帳を出力（既定: ledger.json と同じフォルダの ledger.md）。

  seed-20261212
   初期データ投入。何度実行しても同じ結果。

共通オプション:
  --ledger <path>  台帳ファイルのパス（環境変数 BROWSER_PROFILE_LEDGER でも可）
  --json           JSON 出力
  --no-render      bind/record 後の render を抑制
`);
    return 0;
  }

  if (command === 'bind') {
    const account = opt(args, '--account');
    const surface = opt(args, '--surface');
    const profileId = opt(args, '--profile');
    if (!account || !surface || !profileId) { console.error('--account, --surface, --profile は必須です'); return 2; }
    let ledger = readLedger(ledgerPath);
    if (!ledger) ledger = { version: 1, bindings: [] };
    doBind({ account, surface, profileId, purpose: opt(args, '--purpose', ''), forbidden: opts(args, '--forbid'), by: opt(args, '--by', '') }, ledger);
    writeLedger(ledgerPath, ledger);
    if (!noRender) renderLedger(ledgerPath);
    if (jsonOutput) { console.log(JSON.stringify({ action: 'bind', account, surface, profileId })); } else { console.log(`紐付け ${account} / ${surface} → ${profileId} を登録しました`); }
    return 0;
  }

  if (command === 'record') {
    const account = opt(args, '--account');
    const surface = opt(args, '--surface');
    const event = opt(args, '--event');
    if (!account || !surface || !event) { console.error('--account, --surface, --event は必須です'); return 2; }
    const allowedEvents = new Set(['signin', 'stage1', 'stage2', 'stage3', 'stage4', 'health', 'fail', 'note']);
    if (!allowedEvents.has(event)) { console.error('event は signin|stage1|stage2|stage3|stage4|health|fail|note のいずれかです'); return 2; }
    const evidence = opt(args, '--evidence', '');
    if (!evidence.trim()) { console.error('evidence が必要です'); return 2; }
    let result = opt(args, '--result');
    if (!result) { result = event === 'fail' ? 'fail' : event === 'note' ? 'info' : 'pass'; }
    if (!['pass', 'fail', 'info'].includes(result)) { console.error('result は pass|fail|info のいずれかです'); return 2; }
    const by = opt(args, '--by', '');
    const at = opt(args, '--at', isoJst());
    let ledger = readLedger(ledgerPath);
    if (!ledger) { console.error('台帳が見つかりません'); return 5; }
    const updated = doRecord({ account, surface, event, result, evidence, by, at }, ledger);
    if (!updated) { console.error(`${account} / ${surface} の組が台帳にありません`); return 5; }
    writeLedger(ledgerPath, ledger);
    if (!noRender) renderLedger(ledgerPath);
    if (jsonOutput) { console.log(JSON.stringify({ action: 'record', account, surface, event, result })); } else { console.log(`${account} / ${surface} に ${event}(${result}) を記録しました`); }
    return 0;
  }

  if (command === 'resolve') {
    const account = opt(args, '--account');
    const surface = opt(args, '--surface');
    if (!account || !surface) { console.error('--account, --surface は必須です'); return 2; }
    const op = opt(args, '--op');
    let routeMigrating = false;
    if (op) {
      if (!['send', 'draft', 'read'].includes(op)) { console.error('--op は send / draft / read'); return 2; }
      const route = checkPlan({ account, op, route: 'browser-gmail' });
      if (route.decision === 'STOP') {
        if (route.status === 'sealed') {
          const message = `${route.operation} は経路の正本で ${route.current.route} に一本化済み（旧経路は閉鎖）。${route.interim}`;
          console.log(jsonOutput ? JSON.stringify({ status: 'route_sealed', message }) : message); return 4;
        }
        console.error(`経路の正本：移行中・暫定運用。${route.interim}`);
        routeMigrating = true;
      }
    }
    const profile = opt(args, '--profile');
    const ledger = readLedger(ledgerPath);
    if (!ledger) { if (jsonOutput) { console.log(JSON.stringify({ status: 'not_found' })); } else { console.error('台帳が見つかりません'); } return 5; }
    const existing = findBinding(ledger, account, surface);
    if (!existing) { if (jsonOutput) { console.log(JSON.stringify({ status: 'not_found' })); } else { console.log('このアカウントと面の組は台帳にありません'); } return 5; }

    // プロフィール不一致の判定は状態より先
    if (profile) {
      const forbidden = existing.forbiddenProfiles || [];
      if (profile !== existing.profileId || forbidden.includes(profile)) {
        if (jsonOutput) { console.log(JSON.stringify({ status: 'wrong_profile', expected: existing.profileId, got: profile })); } else { console.log(`このアカウントの作業は ${existing.profileId} で行う。${profile} では始めない`); }
        return 4;
      }
    }

    const cs = computeStatus(existing, new Date());
    if (jsonOutput) {
      console.log(JSON.stringify({ status: cs.status, profileId: existing.profileId, reasons: cs.reasons }));
      return cs.status === 'established' || routeMigrating ? 0 : 3;
    }
    if (cs.status === 'established' || routeMigrating) { console.log(existing.profileId); return 0; }
    console.log(`${cs.status === 'broken' ? 'セッションは無効です' : '未検証です'}（${cs.reasons.join('、')}）`);
    console.log('メールは DWD 経路（order-014 → gmail-search.mjs・gmail-draft.mjs、または gb-reports/mail-watch/latest-seisaku-team.md）を使う。ブラウザで入り直しを試す場合は保存パスワードの入力は1回まで');
    return 3;
  }

  if (command === 'check-claim') {
    const textFile = opt(args, '--text-file');
    const text = opt(args, '--text') || (textFile ? fs.readFileSync(textFile, 'utf8') : '');
    if (!text) { console.error('--text または --text-file が必要です'); return 2; }
    const ledger = readLedger(ledgerPath);
    const claims = extractClaims(text);
    if (!ledger || claims.length === 0) {
      if (jsonOutput) { console.log(JSON.stringify({ violations: [] })); } else { console.log('持続の主張は見つかりませんでした'); }
      return 0;
    }

    const violations = [];
    for (const claim of claims) {
      const matched = findBindingsInClaim(ledger, claim.sentence);
      const bindings = matched.length > 0 ? matched : ledger.bindings;
      const allEstablished = bindings.every((b) => computeStatus(b, new Date()).status === 'established');
      if (!allEstablished) {
        violations.push({
          sentence: claim.sentence,
          details: bindings.map((b) => {
            const s = computeStatus(b, new Date());
            return { account: b.account, surface: b.surface, status: s.status, reasons: s.reasons };
          }),
        });
      }
    }

    if (violations.length > 0) {
      if (jsonOutput) {
        console.log(JSON.stringify({ violations, message: '持続テストに合格していないので「保存された／入り直し不要」とは言えない' }));
      } else {
        console.log('持続テストに合格していないので「保存された／入り直し不要」とは言えない。言い換え例: 「この窓の中ではサインインできた。別の実行から見えるかは未確認（持続テスト1〜4段が未実施）」');
        for (const v of violations) {
          console.log(`違反: ${v.sentence}`);
          for (const d of v.details) console.log(`  ${d.account}/${d.surface}: ${d.status}（${d.reasons.join('、')}）`);
        }
      }
      return 2;
    }

    if (jsonOutput) { console.log(JSON.stringify({ violations: [] })); } else { console.log('持続の主張に違反はありません'); }
    return 0;
  }

  if (command === 'render') {
    const output = renderLedger(ledgerPath, opt(args, '--out'));
    if (jsonOutput) console.log(JSON.stringify({ action: 'render', out: output }));
    else console.log(output);
    return 0;
  }

  if (command === 'seed-20261212') {
    let ledger = readLedger(ledgerPath);
    if (!ledger) ledger = { version: 1, bindings: [] };
    seed20261212(ledger);
    writeLedger(ledgerPath, ledger);
    if (!noRender) renderLedger(ledgerPath);
    if (jsonOutput) { console.log(JSON.stringify({ action: 'seed', bindings: ledger.bindings.length })); } else { console.log('初期データを投入しました（不変）'); }
    return 0;
  }

  console.error(`不明なサブコマンド: ${command}。--help で使い方を表示します`);
  return 2;
}

if (isEntry(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }).catch((err) => { console.error(err.message); process.exitCode = 2; });
}
