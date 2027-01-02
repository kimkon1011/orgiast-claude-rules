import fs from 'node:fs';
import { sameFleetPc } from './fleet-pc-identity.mjs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { repoDir, toolsDir, readContract } from './gate-contracts.mjs';
import { readEnvValue } from './env-kv.mjs';
import { notifyKim, KIM_DISCORD_USER_ID } from './notify-kim.mjs';

const DAY = 86400000;
const homeDir = () => process.env.ORGIAST_HOME || os.homedir();
function readRollout() { try { return JSON.parse(fs.readFileSync(path.join(toolsDir, 'gate-rollout-manifest.json'), 'utf8')); } catch { return { gates: {} }; } }
function readKeepDeny(file = process.env.ORGIAST_GATE_KEEP_DENY_FILE || path.join(repoDir, 'config', 'gate-keep-deny.json')) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed?.keepDeny) ? new Set(parsed.keepDeny) : null;
  } catch { return null; }
}
// ホスト名はテストから固定できるようにする。pilotHosts 判定が実行機のホスト名に依存すると、
// 同じテストが kim-PC では pass、CI では fail になる(2026-10-10 実測)。
const hostName = () => process.env.ORGIAST_HOSTNAME || os.hostname();
export function rolloutMode(name, { manifest = readRollout(), home = homeDir(), hostname = hostName(), now = Date.now(), keepDenyFile } = {}) {
  // 金さん 2026-12-15 10:42 決定。正本が読めた場合は、不可逆操作の15件以外を
  // legacy / pilot / immediatePolicy / rule-enforcement より先に警告へ格下げする。
  // 読めない場合だけ、従来判定へ戻して安全側に倒す。
  const keepDeny = readKeepDeny(keepDenyFile);
  if (keepDeny && !keepDeny.has(name)) return 'warn';
  const entry = manifest?.gates?.[name];
  if (name === 'human-input-inventory-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '20270102-2054-000: 本人への依頼前にグロボの停止記録を必須にする') return 'deny';
  if (name === 'goal-pace-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-11-18 kim 指示: 目標の暗黙縮小とペース放置を全PC全アカウントで停止') return 'deny';
  if (name === 'recurrence-procedure-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === 'R-180 再発防止の手順省略を差し戻す') return 'deny';
  if (name === 'claim-gate-stop' && entry?.rollout === 'deny'
    && entry.immediatePolicy === 'カイゼン037-038: 制限・原因の主張を証拠・未試行・決着済み照合で止める') return 'deny';
  if (['grobo-exec-gate', 'rules-write-gate'].includes(name) && entry?.rollout === 'deny' && entry.immediatePolicy === '2026-12-03 金さん承認: グロボの直接実行と正本以外のルール追記を実行前に拒否') return 'deny';
  if (name === 'progress-handoff-check' && entry?.rollout === 'deny' && entry.immediatePolicy === '2026-12-02 金さん: 停止未報告・社内連絡未送信・PC委譲先送りを差し戻す') return 'deny';
  if (name === 'user-code-input-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-11-25 kim 指示: AI で回避できるコード入力を user に頼まない') return 'deny';
  if (name === 'pdf-deliverable-visual-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-11-15 user 指示: 全席でPDF納品前に描画後の全ページ目視を必須化') return 'deny';
if (name === 'mail-send-approval-gate' && entry?.rollout === 'deny' && entry.immediatePolicy === '2026-11-05 kim 承認: 組織指示11 メール送信は本文確認＋明示承認後のみ') return 'deny';
  if (name === 'delete-approval-gate' && entry?.rollout === 'deny' && entry.immediatePolicy === '2026-11-05 kim 承認: 組織指示12 削除は user 許可後のみ') return 'deny';
  if (name === 'progress-cron-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-11-04 user 指示: 定期進捗の CronCreate を Stop で強制') return 'deny';
  // kim の明示指示により、報告停止は初受信のPCにも即時適用する。
  if (name === 'seat-name-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-11-04 kim 厳命: 席番号呼称と Drive 引き渡し (§1.5.0.2/§1.5.0.3)') return 'deny';
  if (name === 'kim-discord-report-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-10-27 kim 厳命: kim 宛 Discord 報告を全PCで停止') return 'deny';
  if (name === 'lane-repair-first-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-10-29 user 指示: 全PC・全アカウントで故障レーン修復を最優先') return 'deny';
  if (name === 'lane-claim-evidence-gate' && entry?.rollout === 'deny') return 'deny';
  if (name === 'lane-abandonment-gate') {
    try { if (JSON.parse(fs.readFileSync(path.join(home, '.claude/rule-enforcement.json'), 'utf8'))['repair-failed-lane-first']?.mode === 'block') return 'deny'; } catch {}
  }
  // データ破損防止の明示ポリシー: 初受信・非pilot PCも即時deny。
  if (name === 'recipient-domain-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-10-23 名刺OCR誤読による不存在ドメイン送信防止') return 'deny';
  if (name === 'bihin-kcol-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-10-23 古川さん依頼: 備品管理表K列のデータ破損防止') return 'deny';
  if (name === 'mail-draft-account-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-10-25 kim 指示: 全PCのメール下書きは seisaku-team@orgiast.jp に統一') return 'deny';
  if (name === 'gmail-connector-url-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-10-30 user-PC で社外宛返信の URL が google.com/url?q= に書き換わった実害') return 'deny';
  if (['app-llm-cost-gate', 'claude-fallback-report-gate'].includes(name) && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-11-02 kim 指示: アプリからの Claude API 利用を全PC全アカウント全プロジェクトで禁止') return 'deny';
  if (name === 'response-language-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-10-26 cr 指示: Stop hook の書き直しで英語へ逸脱した実害') return 'deny';
  if (name === 'org-instructions-char-gate' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-11-17 user 指示: 組織指示案の全体字数実測を Stop で必須化') return 'deny';
  if (name === 'shared-worktree-git-guard' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-11-21 user 指示: 共有作業ツリーで他セッションの変更を巻き込む Git 操作を拒否') return 'deny';
  // 本番の取り違えは業務直結かつ事故席が pilot 外のため、初受信・非pilot PC も即時deny。
  if (name === 'vercel-deploy-target-guard' && entry?.rollout === 'deny'
    && entry.immediatePolicy === '2026-12-10 実害: 学会アプリ本番が別アプリ（assign-app）のビルドで約14時間上書きされた') return 'deny';
  if (entry?.legacy === true && entry.rollout === 'deny') return 'deny';
  const isPilot = Array.isArray(manifest?.pilotHosts) && manifest.pilotHosts.some(host => sameFleetPc(host, hostname));
  if (entry?.pilotDeny === true && isPilot) return 'deny';
  if (entry?.rollout === 'warn') return 'warn';
  if (isPilot) return entry?.rollout === 'deny' ? 'deny' : 'warn';
  // First receipt is per PC, so an offline PC never skips its observation week.
  const file = path.join(home, '.claude', 'gate-rollout', `${name}.json`);
  let firstSeen;
  try { firstSeen = JSON.parse(fs.readFileSync(file, 'utf8')).firstSeen; } catch {}
  if (!Number.isFinite(firstSeen)) {
    firstSeen = now;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ firstSeen }), { flag: 'wx' }); }
    catch { try { firstSeen = JSON.parse(fs.readFileSync(file, 'utf8')).firstSeen; } catch { return 'warn'; } }
  }
  const distributed = Date.parse(entry?.distributedAt);
  const promoted = Date.parse(entry?.denyAfter);
  return entry?.rollout === 'deny' && Number.isFinite(distributed) && Number.isFinite(promoted)
    && promoted >= distributed + 7 * DAY && now >= Math.max(promoted, firstSeen + 7 * DAY) ? 'deny' : 'warn';
}
export function remedyStatus(contract, { home = homeDir(), root = repoDir } = {}) {
  return (contract?.remedies || []).map(r => {
    let status = 'manual';
    if (r.kind === 'repo-file') status = fs.existsSync(path.join(root, r.ref)) ? 'available' : 'missing';
    if (r.kind === 'keyserve-key') {
      const [file, key] = r.ref.split('#');
      status = readEnvValue(path.join(home, '.claude', file), key) ? 'available' : 'missing';
    }
    if (r.kind === 'command') {
      const script = r.ref.match(/\b(tools\/[\w./-]+\.mjs)\b/)?.[1];
      status = script ? (fs.existsSync(path.join(root, script)) ? 'available' : 'missing') : 'unverified';
    }
    return { kind: r.kind, ref: r.ref, status };
  });
}
export async function reportGate(contract, verdict, statuses, { home = homeDir(), hostname = os.hostname(), now = Date.now(), notify = notifyKim } = {}) {
  const name = contract.name;
  const id = crypto.createHash('sha256').update(`${hostname}\0${name}`).digest('hex').slice(0, 24);
  const dir = path.join(home, '.claude', 'gate-reports');
  const file = path.join(dir, `${id}-${new Date(now).toISOString().slice(0, 10)}.json`);
  const safe = s => String(s).replace(/[\r\n\t]/g, ' ').slice(0, 180);
  // Never transmit reason, command arguments, transcript, URL or key values.
  const line = `gate pc=${safe(hostname)} name=${safe(name)} verdict=${verdict} remedy=${statuses.map(r => `${safe(r.ref)}:${r.status}`).join(',')}`;
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ name, verdict, statuses, delivery: 'pending' }), { flag: 'wx', mode: 0o600 }); }
  catch { return { delivered: 'suppressed' }; }
  let result;
  try { result = await notify(line, { home, userId: KIM_DISCORD_USER_ID, kind: 'info', plainJa: false, source: 'gate-report', signal: AbortSignal.timeout(2000), fleetFallback: true }); }
  catch { result = { delivered: 'none' }; }
  try { fs.writeFileSync(file, JSON.stringify({ name, verdict, statuses, delivery: result.delivered }), { mode: 0o600 }); } catch {}
  if (result.delivered === 'none') process.stderr.write(`[gate-report] ${name}: 通報未達（ローカル記録済み）。node tools/keyserve-status.mjs --json\n`);
  return result;
}
export async function applyGatePolicy(contract, result, { retry, refresh, ...options } = {}) {
  if (!contract) contract = { name: options.name || 'uncontracted-gate', remedies: [] };
  const blocked = result?.decision === 'block' || result?.deny === true;
  let warned = result?.decision === 'warn';
  if (!blocked && !warned) return result;
  let statuses = remedyStatus(contract, options);
  if (blocked && statuses.some(r => r.kind === 'keyserve-key' && r.status === 'missing')) {
    // Once per invocation, bounded; same merge/auth client as SessionStart.
    try {
      if (refresh) await refresh();
      else { const { provisionKeys } = await import('./onboarding-sync.mjs'); await provisionKeys(new Date(), { force: true, quiet: true, timeoutMs: 2000, singleAttempt: true }); }
      if (retry) result = await retry();
    } catch { /* Keep the original denial and show the acquisition path. */ }
    warned = result?.decision === 'warn';
    if (result?.decision !== 'block' && result?.deny !== true && !warned) return result;
    statuses = remedyStatus(contract, options);
  }
  const mode = warned ? 'warn' : rolloutMode(contract.name, options);
  await reportGate(contract, mode, statuses, options);
  const missing = statuses.filter(r => r.kind === 'keyserve-key' && r.status === 'missing');
  const hint = missing.length ? '\n取得: node tools/onboarding-sync.mjs --keys-only --force' : '';
  return { ...result, decision: mode === 'deny' ? 'block' : 'warn', deny: mode === 'deny', reason: `${result.reason || ''}${hint}` };
}
export async function applyNamedGatePolicy(name, result, options = {}) {
  const canonical = name === 'control-group-gate' ? 'control-group-stop-gate' : name;
  let contract; try { contract = readContract(path.join(toolsDir, `${canonical}.mjs`)); } catch {}
  return applyGatePolicy(contract, result, { ...options, name: canonical });
}
