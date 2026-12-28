#!/usr/bin/env node
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { isKimOperated } from './lib/kim-operated.mjs';
import { command, repositoryTarget, nonInteractiveGitEnv } from './lib/seat-github.mjs';
import { firstGuardedPath } from './pr-merge-eligibility.mjs';
import { mergePr } from './pr-merge.mjs';

// GCM が2アカウント以上管理する環境で git push が対話プロンプトで停止しないよう、
// push URL にユーザー名を埋めてアカウントを固定する。
// commit-landed.mjs の git credential fill + GCM_INTERACTIVE=never と同様の対策。
// (2026-11-25 実測: GCM デフォルトでは対話プロンプトが最大30秒超・失敗→次セッションへ回らない)
// 2026-11-26: ハードコードではなく GCM の credential fill から動的に取得。機械ごとに登録アカウントが
// 異なるため（例: cr568 の PC018 は seisaku-team-org の token を持たない）。取得不可時は seisaku-team-org。
function getGcmPushUsername(run, fallback = 'seisaku-team-org') {
  try {
    const output = run('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', stdio: ['pipe', 'pipe', 'pipe'] });
    const match = String(output || '').match(/^username=(.+)$/m);
    return match ? match[1].trim() : fallback;
  } catch { return fallback; }
}

export function landingRoute(files) {
  if (files.some(file => file.startsWith('.github/workflows/'))) return 'workflow-stop';
  return firstGuardedPath(files) ? 'self-merge' : 'automerge';
}
export function waitForCi(pr, repo, { run, now = Date.now,
  sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms), timeoutMs = 20 * 60_000 } = {}) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    // PR作成直後はチェックが未登録。checks --watch の即時exitを完了と取り違えず登録も待つ。
    const { statusCheckRollup: checks } = JSON.parse(run('gh', ['pr', 'view', String(pr), '--repo', repo, '--json', 'statusCheckRollup']));
    if (!Array.isArray(checks)) throw new Error('CI 状態を確認できません');
    const state = check => check.__typename === 'CheckRun'
      ? (check.status === 'COMPLETED' ? (check.conclusion === 'SUCCESS' ? 'pass' : 'fail') : 'pending')
      : check.__typename === 'StatusContext' ? (check.state === 'SUCCESS' ? 'pass' : check.state === 'PENDING' ? 'pending' : 'fail') : 'fail';
    if (checks.some(check => state(check) === 'fail')) throw new Error(`PR #${pr}: CI 失敗。この席で修正して pr-land を再実行`);
    if (checks.length && checks.every(check => state(check) === 'pass')) return;
    sleep(Math.min(5000, Math.max(0, deadline - now())));
  }
  throw new Error(`PR #${pr}: CI 待機の上限。gh pr checks ${pr} --repo ${repo} で確認し、この席で pr-land を再実行`);
}
const testDomains = new Set(['example.com', 'example.org', 'test.com', 'test.example.com']);

const realDataPattern = new RegExp([
    /(?<code>\b[A-Z]{1,2}-\d{4,}\b)/,
    /(?<yen>[￥¥]\d+(?:,\d+)*|(?<!\d)(?<!\d,)\d+(?:,\d+)*円)/,
    /(?<email>(?<![a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]+@(?<domain>[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+))/,
].map(re => re.source).join('|'), 'g');

/** 公開前の確認用。出現順に { type, match } を返す。 */
export function detectRealData(text) {
  const hits = [];
  for (const { 0: match, groups } of text.matchAll(realDataPattern)) {
    if (groups.code && /^P-\d{4}$/.test(match)) continue; // AIニュース提案ID
    if (groups.email && testDomains.has(groups.domain.toLowerCase())) continue;
    hits.push({ type: groups.code ? 'projectCode' : groups.yen ? 'amount' : 'email', match });
  }
  return hits;
}

function checkPublication(body, range, run) {
  const block = process.env.PR_LAND_DATA_CHECK === 'block';
  const hits = detectRealData(body).map(hit => ({ source: 'PR本文', ...hit }));
  try {
    // 削除・周辺行は対象外。実データを取り除く修正も通す。
    const diff = run('git', ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=0', '--output-indicator-new=>', range],
      { maxBuffer: 64 * 1024 * 1024 });
    for (const [index, line] of diff.split('\n').entries()) {
      if (!line.startsWith('>')) continue;
      for (const hit of detectRealData(line.slice(1))) hits.push({ source: `git diff L${index + 1}`, ...hit });
    }
  } catch {
    const message = 'git diff の実データ検査に失敗しました';
    if (block) throw new Error(message);
    console.warn(message);
  }
  if (!hits.length) return;
  const details = hits.slice(0, 10).map(h => `${h.source} ${h.type}${block ? ': ' + h.match : ''}`);
  const message = `公開前に実データの疑い ${hits.length}件: ${details.join(', ')}`;
  if (block) throw new Error(message);
  console.warn(message);
}

// 呼出側の run を共有し、テストは実 git/gh・ネットワークを使わない。
export function publishSeatPr({ cwd = process.cwd(), home = process.env.ORGIAST_HOME || os.homedir(),
  branch, base, title, body, bodyFile, fill = false, run = (file, args, options) => command(file, args, cwd, options), out = console.log, ci = {} } = {}) {
  if (!isKimOperated(home)) return null;
  const target = repositoryTarget(run);
  if (!target.push) throw new Error('base の push 権限なし。node tools/access-doctor.mjs --fix をこの席で実行');
  branch ||= run('git', ['branch', '--show-current']);
  base ||= target.defaultBranch;
  if (!branch || branch === base || branch.startsWith('-') || base.startsWith('-')) throw new Error('作業ブランチが必要です');
  run('git', ['check-ref-format', '--branch', branch]);
  run('git', ['check-ref-format', '--branch', base]);
  const head = run('git', ['rev-parse', 'HEAD']);
  if (!/^[a-f0-9]{40}$/i.test(head) || run('git', ['rev-parse', `refs/heads/${branch}`]) !== head) throw new Error('作業ブランチと HEAD が一致しません');
  const gcmPushUser = getGcmPushUsername(run);
  const gcmPushUrl = gcmPushUser ? target.url.replace(/^https:\/\//, `https://${gcmPushUser}@`) : target.url;
  run('git', ['fetch', gcmPushUrl, base], { env: nonInteractiveGitEnv() });
  const range = `FETCH_HEAD...${head}`;
  const files = run('git', ['diff', '--no-renames', '--name-only', '-z', range]).split('\0').filter(Boolean);
  const route = landingRoute(files);
  if (route === 'workflow-stop') throw new Error('.github/workflows/ を含むため停止。workflow 権限とレビューの専用経路で扱ってください');
  const prBody = bodyFile ? fs.readFileSync(bodyFile === '-' ? 0 : path.resolve(cwd, bodyFile), 'utf8') : body;
  checkPublication(prBody ?? '', range, run);
  // origin が fork でも、確認した base に明示的に push。remote 設定には副作用を出さない。
  // GCM が2アカウント登録されている環境では対話プロンプトで停止するため、
  // 非対話環境変数を設定（commit-landed.mjs 同様）し、push URL にユーザー名を埋めて
  // GCM のアカウント選択を回避する（PR #2686 / PR #2695）。
  run('git', ['push', gcmPushUrl, `${head}:refs/heads/${branch}`], { env: nonInteractiveGitEnv() });
  let existing = JSON.parse(run('gh', ['pr', 'list', '--repo', target.base, '--head', `${target.base.split('/')[0]}:${branch}`, '--base', base, '--state', 'open', '--json', 'number,url']));
  // gh/GitHub does not match owner:branch for a same-repository PR on every CLI/API version.
  // Fall back to the plain branch before trying to create a duplicate PR.
  if (!existing.length) existing = JSON.parse(run('gh', ['pr', 'list', '--repo', target.base, '--head', branch, '--base', base, '--state', 'open', '--json', 'number,url']));
  let pr = existing[0];
  if (!pr) {
    const args = ['pr', 'create', '--repo', target.base, '--base', base, '--head', branch]; // automerge は安全パスでのみ後付け
    if (title) args.push('--title', title);
    if (bodyFile) args.push('--body-file', '-');
    else if (body !== undefined) args.push('--body', body);
    if (fill) args.push('--fill');
    // 検査後にファイルが変わっても、検査した本文だけを渡す。
    const input = bodyFile ? { input: prBody, stdio: ['pipe', 'pipe', 'pipe'] } : undefined;
    const url = run('gh', args, input).trim();
    const match = url.match(/\/pull\/(\d+)$/);
    if (!match) throw new Error('作成した PR の URL を確認できません');
    pr = { number: Number(match[1]), url };
  }
  const remote = JSON.parse(run('gh', ['pr', 'view', String(pr.number), '--repo', target.base, '--json', 'headRefOid,isDraft']));
  if (remote.headRefOid !== head || remote.isDraft) throw new Error('PR の HEAD 不一致または draft のため着地を停止');
  if (route === 'automerge') {
    run('gh', ['api', '-X', 'POST', `repos/${target.base}/issues/${pr.number}/labels`, '-f', 'labels[]=automerge']);
    const labels = JSON.parse(run('gh', ['pr', 'view', String(pr.number), '--repo', target.base, '--json', 'labels'])).labels;
    if (!labels?.some(label => label.name === 'automerge')) throw new Error('automerge ラベルの read-back 不一致');
  } else {
    // 既存PRのラベルも外し、CI全成功後に既存レビュー・SHA固定・read-backを通す。
    try {
      run('gh', ['api', '-X', 'DELETE', `repos/${target.base}/issues/${pr.number}/labels/automerge`]);
    } catch (error) {
      const message = String(error?.message ?? '');
      if (!/404/i.test(message) || !/Label does not exist/i.test(message)) throw error;
    }
    out(`PR #${pr.number}: CI 合格後、この席で gh pr merge --squash を実行（pr-merge の検証を使用）`);
    waitForCi(pr.number, target.base, { ...ci, run });
    mergePr({ pr: pr.number, repo: cwd, githubRepo: target.base, method: 'squash', keepBranch: true }, {
      exec: run,
    });
  }
  return { ...pr, route, repo: target.base };
}
export function main(argv = process.argv.slice(2), deps = {}) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--fill') { options.fill = true; continue; }
    const name = { '--title': 'title', '--body-file': 'bodyFile', '--branch': 'branch', '--base': 'base' }[argv[i]];
    if (!name || !argv[i + 1] || argv[i + 1].startsWith('--')) return 2;
    options[name] = argv[++i];
  }
  try {
    const result = publishSeatPr({ ...options, ...deps });
    if (!result) throw new Error('kim 操作席専用です');
    (deps.out || console.log)(result.url);
    return 0;
  } catch (error) { (deps.out || console.error)(`pr-land: ${error.message}`); return 1; }
}
if (isEntry(import.meta.url)) process.exitCode = main();
