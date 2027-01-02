import { readCanonicalFile } from './rules-canon.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  applyRepositoryUpdate, build, executionPlan, makeIndex, mergeEnvFile, missingDeclaredKeys, PRESERVE_LOCAL_KEYS,
  readHead, shouldRunKeys, shouldRunRepositorySync, keySyncIsStale, updateRepositoryFiles,
} from './onboarding-sync.mjs';
import { gitBlobSha } from './version-drift.mjs';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'onboarding-sync.mjs');
const source = Buffer.from('# 見出し\r\n最初の文。二番目。\r\n本文\r\n🔴 絶対ルール全文\r\n## 次\r\n説明だけ\r\n🛑 上限規定', 'utf8');
function setup(initial) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'onboarding-sync-'));
  const target = path.join(home, '.claude', 'CLAUDE.md');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (initial !== null) fs.writeFileSync(target, initial);
  return { home, target };
}
function run(f, extraArgs = [], envOverrides = {}) {
  const url = `data:text/markdown;base64,${source.toString('base64')}`;
  return spawnSync(process.execPath, [script, '--force', ...extraArgs, `--target=${f.target}`], { encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: f.home, ORGIAST_ONBOARDING_URL: url, ORGIAST_KEYSERVE_SECRET: '', ORGIAST_REPO: path.join(f.home, 'absent'), ...envOverrides } });
}
function runAsync(f, extraArgs = [], envOverrides = {}, forced = true) {
  const url = `data:text/markdown;base64,${source.toString('base64')}`;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...(forced ? ['--force'] : []), ...extraArgs, `--target=${f.target}`], {
      env: { ...process.env, ORGIAST_HOME: f.home, ORGIAST_ONBOARDING_URL: url, ORGIAST_KEYSERVE_SECRET: '', ORGIAST_REPO: path.join(f.home, 'absent'), ...envOverrides },
    });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('--keys-only runs only key provisioning', () => {
  assert.deepEqual(executionPlan(['--keys-only']), { syncRepository: false, provisionKeys: true, syncRules: false });
});

test('default execution plan retains repository, keys, and rules sync', () => {
  assert.deepEqual(executionPlan([]), { syncRepository: true, provisionKeys: true, syncRules: true });
});

test('--rules-only skips repository and key provisioning', () => {
  assert.deepEqual(executionPlan(['--rules-only']), { syncRepository: false, provisionKeys: false, syncRules: true });
});

test('repository guard runs once per local calendar day despite less than 24 hours elapsed', () => {
  const previous = { last: new Date(2026, 10, 23, 3, 29).toISOString() };
  assert.equal(shouldRunRepositorySync(previous, new Date(2026, 10, 23, 23, 59)), false);
  assert.equal(shouldRunRepositorySync(previous, new Date(2026, 10, 24, 3, 4)), true);
});

test('repository guard runs when state is missing or invalid', () => {
  const now = new Date(2026, 10, 24, 3, 4);
  assert.equal(shouldRunRepositorySync(null, now), true);
  assert.equal(shouldRunRepositorySync({ last: 'invalid' }, now), true);
});

test('key guard skips at 19 hours and runs at 21 hours', () => {
  const now = new Date('2026-09-06T12:00:00.000Z');
  assert.equal(shouldRunKeys({ lastRunAt: '2026-09-05T17:00:00.000Z' }, now), false);
  assert.equal(shouldRunKeys({ lastRunAt: '2026-09-05T15:00:00.000Z' }, now), true);
});

test('key guard runs when state file has no prior success', () => {
  assert.equal(shouldRunKeys(null, new Date('2026-09-06T12:00:00.000Z')), true);
});

test('keyserve failure alert treats a success 48h ago or no success as stale', () => {
  const now = new Date('2026-09-06T12:00:00.000Z');
  assert.equal(keySyncIsStale({ last: '2026-09-04T12:00:01.000Z' }, now), false);
  assert.equal(keySyncIsStale({ last: '2026-09-04T12:00:00.000Z' }, now), true);
  assert.equal(keySyncIsStale(null, now), true);
});

test('HTTP 500 is alerted even after a recent successful key sync', async (t) => {
  const f = setup(null);
  fs.writeFileSync(path.join(f.home, '.claude', '.keys-sync-state.json'), `${JSON.stringify({ last: new Date().toISOString(), lastRunAt: new Date().toISOString() })}\n`);
  const server = http.createServer((_request, response) => {
    response.writeHead(500).end('failed');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const result = await runAsync(f, [], {
    ORGIAST_KEYSERVE_SECRET: 'test-only-secret',
    ORGIAST_KEYSERVE_URL: `http://127.0.0.1:${port}/keys`,
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /keyserve .*HTTP status: 500/);
});

test('missing every keyserve secret is alerted instead of returning silently', async () => {
  const f = setup(null);
  const result = await runAsync(f);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /keyserve .*HTTP status: 不明/);
});

test('a throttled key sync is alerted when the last success is over 48h old', async () => {
  const f = setup(null);
  fs.writeFileSync(path.join(f.home, '.claude', '.keys-sync-state.json'), `${JSON.stringify({
    last: new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString(),
    lastRunAt: new Date().toISOString(),
  })}\n`);
  const result = await runAsync(f, [], {}, false);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /keyserve .*HTTP status: 不明/);
});

test('missingDeclaredKeys lists declared files absent locally', () => {
  const present = new Set(['cost-reporter.env']);
  assert.deepEqual(
    missingDeclaredKeys({ 'fleet-sheet.env': 'x', 'cost-reporter.env': 'y' }, (name) => present.has(name)),
    ['fleet-sheet.env'],
  );
});

test('missingDeclaredKeys is empty when every declared file exists', () => {
  assert.deepEqual(missingDeclaredKeys({ 'fleet-sheet.env': 'x' }, () => true), []);
});

test('--keys-only keyserve failure is silent and never stops the session', () => {
  const f = setup(null);
  const result = spawnSync(process.execPath, [script, '--keys-only', '--force'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      ORGIAST_HOME: f.home,
      ORGIAST_KEYSERVE_SECRET: 'test-only-secret',
      ORGIAST_KEYSERVE_URL: 'http://127.0.0.1:9/unreachable',
      ORGIAST_REPO: path.join(f.home, 'absent'),
    },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
});

test('PowerShell hook retains self-update and invokes keys-only sync', () => {
  const ps1 = readCanonicalFile(path.join(path.dirname(script), 'onboarding-sync.ps1'));
  assert.deepEqual([...ps1.subarray(0, 3)], [239, 187, 191]);
  const text = ps1.toString('utf8');
  assert.match(text, /Get-FileHash -LiteralPath \$selfUpdateSource -Algorithm SHA256/);
  assert.match(text, /Copy-Item -LiteralPath \$selfUpdateSource -Destination \$selfUpdateTarget -Force/);
  assert.match(text, /& \$\(if .*Get-Command node -CommandType Application.*\) \$keysSync --keys-only/);
  assert.match(text, /Invoke-NodeRulesSync/);
  assert.match(text, /--rules-only/);
  assert.match(text, /Place-AbsoluteRulesOnTarget|絶対ルール/);
});

test('preserves bytes outside existing markers', () => {
  const before = Buffer.from('個人\r\n<!-- BEGIN: オージャスト共通ルール (自動同期 2026-01-01) -->\r\n旧本文\r\n<!-- END: オージャスト共通ルール -->\r\n末尾\r\n');
  const f = setup(before); assert.equal(run(f).status, 0);
  const updated = readCanonicalFile(f.target);
  assert.ok(updated.subarray(0, Buffer.byteLength('個人\r\n')).equals(Buffer.from('個人\r\n')));
  assert.ok(updated.subarray(updated.length - Buffer.byteLength('\r\n末尾\r\n')).equals(Buffer.from('\r\n末尾\r\n')));
});
test('stores fetched onboarding byte-for-byte', () => {
  const f = setup(null); run(f);
  assert.ok(readCanonicalFile(path.join(f.home, '.claude', 'orgiast-onboarding.md')).equals(source));
});
test('removes the legacy rules path', () => {
  const f = setup(null);
  const oldPath = path.join(f.home, '.claude', 'rules', 'orgiast-onboarding.md');
  fs.mkdirSync(path.dirname(oldPath), { recursive: true }); fs.writeFileSync(oldPath, source);
  assert.equal(run(f).status, 0); assert.equal(fs.existsSync(oldPath), false);
});
test('removes the legacy rules path even when synchronized content is unchanged', () => {
  const f = setup(null); assert.equal(run(f).status, 0);
  const oldPath = path.join(f.home, '.claude', 'rules', 'orgiast-onboarding.md');
  fs.mkdirSync(path.dirname(oldPath), { recursive: true }); fs.writeFileSync(oldPath, source);
  assert.equal(run(f).status, 0); assert.equal(fs.existsSync(oldPath), false);
});
test('dry-run does not remove the legacy rules path', () => {
  const f = setup(null);
  const oldPath = path.join(f.home, '.claude', 'rules', 'orgiast-onboarding.md');
  fs.mkdirSync(path.dirname(oldPath), { recursive: true }); fs.writeFileSync(oldPath, source);
  assert.equal(run(f, ['--dry-run']).status, 0); assert.equal(fs.existsSync(oldPath), true);
});
test('moves the legacy file instead of losing it when the fetch fails', () => {
  const f = setup(null);
  const oldPath = path.join(f.home, '.claude', 'rules', 'orgiast-onboarding.md');
  const newPath = path.join(f.home, '.claude', 'orgiast-onboarding.md');
  fs.mkdirSync(path.dirname(oldPath), { recursive: true }); fs.writeFileSync(oldPath, source);
  assert.equal(run(f, [], { ORGIAST_ONBOARDING_URL: 'https://127.0.0.1:9/absent' }).status, 0);
  assert.equal(fs.existsSync(oldPath), false);
  assert.ok(readCanonicalFile(newPath).equals(source));
});
test('index lead points to the non-auto-loaded path', () => {
  const lead = makeIndex(source.toString('utf8')).split('\n')[0];
  assert.match(lead, /~\/.claude\/orgiast-onboarding\.md/);
  assert.doesNotMatch(lead, /~\/.claude\/rules\//);
  assert.match(lead, /自動ロードされない/);
  assert.match(lead, /Read ツール/);
});
test('索引は読点で途切れる結論候補を飛ばす', () => {
  const index = makeIndex('### コスト最適化\nコスト最適化（調査・報告）は、\n利用者の手間を増やさない。');
  assert.doesNotMatch(index, /は、/);
  assert.match(index, /### コスト最適化\n利用者の手間を増やさない。/);
});

test('索引は太字の途中で結論を切らない', () => {
  const index = makeIndex([
    '### 待機',
    '**期限を確認する。期限切れを通知する。** 通知後の手順。',
    '### 再開',
    '**期限後に再開する。',
    '**🔴 期限のないものは対象外。**',
  ].join('\n'));
  assert.match(index, /\*\*期限を確認する。期限切れを通知する。\*\*/);
  assert.doesNotMatch(index, /通知後の手順|\*\*期限後に再開する。/);
  assert.match(index, /\*\*🔴 期限のないものは対象外。\*\*/);
});

test('索引は同じ節の太字見出しを重ねず、別の参照先は保持する', () => {
  const index = makeIndex([
    '### 1.3 GAS の管理',
    '**🔴 clasp で管理する。**',
    '**1.3 GAS（Google Apps Script）は clasp + GitHub 統一**',
    '**🔴 read-back で確認する。**',
    '**1.3.1 検証の詳細**',
    '検証の本文。',
    '**🔴 完了を確認する。**',
    '**1.3.1 検証の詳細**',
  ].join('\n'));
  assert.doesNotMatch(index, /\*\*1\.3 GAS/);
  assert.equal(index.split('\n').filter(line => line === '**1.3.1 検証の詳細**').length, 1);
});

test('ONBOARDING.md と配布用 CLAUDE.md は軽量化後のサイズの110%以下', () => {
  const body = readCanonicalFile(new URL('../ONBOARDING.md', import.meta.url), 'utf8');
  const template = readCanonicalFile(new URL('../CLAUDE.md.template', import.meta.url), 'utf8');
  const { updated } = build(template, makeIndex(body), 'ONBOARDING.md');
  // ONBOARDING.md は改行を正規化して Windows / Linux で同じ内容を計測する。
  const limits = [
    ['ONBOARDING.md (LF)', body.replace(/\r\n/g, '\n'), 363310],  // #3363 削除の委任ブロック追加分 1,049 bytes を加算。 2026-12-16 K-048（事故48・指示 20261216-0235-011-kaizen-048-board）の正本増分 4190 bytes（kim-op-check の節・K-047 の節の 8・9）を加算。2026-12-12 差し戻し手順を事故リスト接続へ更新（指示 20261212-2005-014）した正本増分 345 bytes を加算（内容は削らず上限のみ正規更新）。2026-12-13 事故29 ユーザー依頼の横流し禁止（指示 20261213-0630-018-tegus-delegate-recurrence）の3行追加分 1,734 bytes を加算（内容は削らず上限のみ正規更新）。2026-12-13 事故26 未確認の前にDrive/Gmailを探す（指示 20261212-2118-014）の1行追加分 655 bytes を加算（内容は削らず上限のみ正規更新）。2026-12-11 Codex禁止の撤回（B案・指示 20261211-1215-011）で #3342 が消した「999のCodex（seisaku-team@のみ）」4か所を復元した分 117 bytes を加算（内容は削らず上限のみ正規更新）。2026-12-10 カレンダー予定に相手先名を入れない（指示 20261210-1824-011）の既存節の文言置き換え分 288 bytes を加算（内容は削らず上限のみ正規更新）。2026-12-05 PR自動マージは金さんに聞かずAIが行う（15:44、#3358）の既存節の文言更新分 51 bytes を加算（内容は削らず上限のみ正規更新）。2026-12-05 Discord宛先は全て社内扱い（GB-459）の1文追加分 382 bytes を加算（内容は削らず上限のみ正規更新）。2026-12-04 送信前の照合範囲を同じ宛先・同じ案件に絞る2規定の追加分 1,297 bytes を加算（内容は削らず上限のみ正規更新）。2026-12-04 RULES-MASTER 集約後の正本ブロック実測 354,054 bytes（+969、ルール内容は削らず上限のみ正規更新）。2026-12-04 AIが予定・記録から出せる日時・候補を金さんに入力させない（項目5）追加分604 bytesを加算。2026-12-03ルールの正本は1か所（案内1段落）追加分 289 bytesを加算。2026-12-02 長期的利益の解釈原則・000の使い方追加分1,965 bytesを加算。2026-12-02 再発防止4件の必須ブロック1,513 bytesを加算（配布テンプレ上限は据置）。2026-12-02 人の手間を残さない（最上位の判断基準）追加分・2026-12-01 条件保持ルール追加分・2026-12-01 社内連絡は30分以内に一次返事（rpf-sato-kim-ack-1201）・GB-237 探す範囲を広げてから聞く・GB-239 確かめずに断定しない・2026-11-30 連絡はふだんのチャットで／保存ログインは全部試す／採用関係はふわの見回りで拾わない・質問には最初の一文で答える 新ブロック追加分
    ['配布用 CLAUDE.md', updated, 29183], // 2026-12-03 ルールの正本は1か所の案内（全PCへ配る必須行）追加分 263 bytesを加算
  ];
  for (const [file, content, limit] of limits) {
    const bytes = Buffer.byteLength(content);
    assert.ok(bytes <= limit, `${file}: ${bytes} bytes > 上限 ${limit} bytes`);
  }
});

test('index retains critical emoji lines', () => {
  const f = setup(null); run(f); const output = readCanonicalFile(f.target, 'utf8');
  assert.match(output, /🔴 絶対ルール全文/); assert.match(output, /🛑 上限規定/); assert.doesNotMatch(output, /二番目/);
});
test('two runs are idempotent', () => {
  const f = setup('外側\n'); run(f); const once = readCanonicalFile(f.target); run(f); const twice = readCanonicalFile(f.target);
  assert.ok(once.equals(twice));
});
test('CLAUDE.md without markers is preserved and receives one block', () => {
  const f = setup(Buffer.from('個人ルール\r\nそのまま', 'utf8')); run(f); const output = readCanonicalFile(f.target, 'utf8');
  assert.ok(output.startsWith('個人ルール\r\nそのまま')); assert.equal((output.match(/BEGIN: オージャスト共通ルール/g) || []).length, 1);
});

test('mergeEnvFile updates distributed keys and preserves local values and layout', () => {
  const existing = '# PC specific\r\nDISCORD_COST_WEBHOOK=dummy-old\r\nREPORTER_LABEL=local-pc\r\nLOCAL_ONLY=keep-me\r\n';
  const incoming = 'DISCORD_COST_WEBHOOK=dummy-new\nREPORTER_LABEL=central-label\nNEW_SHARED=dummy-value\n';
  assert.equal(
    mergeEnvFile(existing, incoming, PRESERVE_LOCAL_KEYS),
    '# PC specific\r\nDISCORD_COST_WEBHOOK=dummy-new\r\nREPORTER_LABEL=local-pc\r\nLOCAL_ONLY=keep-me\r\nNEW_SHARED=dummy-value\r\n',
  );
});

test('mergeEnvFile returns identical text when effective values do not change', () => {
  const existing = '# keep\nexport SHARED = "dummy-value"\nREPORTER_LABEL=local-pc\n';
  const incoming = 'SHARED=dummy-value\nREPORTER_LABEL=central-label\n';
  assert.equal(mergeEnvFile(existing, incoming), existing);
});

function repositoryFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'onboarding-repo-'));
  const repo = path.join(root, 'repo');
  const archive = path.join(root, 'archive');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.mkdirSync(path.join(archive, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tools', 'changed.mjs'), 'old');
  fs.writeFileSync(path.join(archive, 'tools', 'changed.mjs'), 'new');
  fs.writeFileSync(path.join(archive, 'tools', 'added.mjs'), 'added');
  const output = [];
  let zipCalls = 0;
  const getZipRoot = async () => { zipCalls++; return { root: archive }; };
  const fallbackStatePath = path.join(root, '.claude', 'onboarding-sync-fallback.json');
  return { repo, archive, output, getZipRoot, fallbackStatePath, zipCalls: () => zipCalls };
}

function fallbackOptions(f, git, emit = (line) => f.output.push(line)) {
  return { git, getZipRoot: f.getZipRoot, emit, fallbackStatePath: f.fallbackStatePath };
}

test('successful pull at main does not call zip fallback', async () => {
  const f = repositoryFixture();
  const git = (args) => args.includes('rev-list') ? '0\n' : '';
  const result = await updateRepositoryFiles(f.repo, { git, getZipRoot: f.getZipRoot, emit: (line) => f.output.push(line) });
  assert.equal(result.method, 'pull'); assert.equal(result.behind, 0); assert.equal(f.zipCalls(), 0);
});

test('successful pull 78 commits behind main falls back to zip', async () => {
  const f = repositoryFixture();
  const git = (args) => args.includes('rev-list') ? '78\n' : '';
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(result.method, 'zip'); assert.equal(result.behind, 78); assert.equal(f.zipCalls(), 1);
  assert.match(f.output.join('\n'), /main へ未到達\(78コミット遅れ\)。zip で更新します/);
});

test('fetch failure after successful pull falls back to zip', async () => {
  const f = repositoryFixture();
  const git = (args) => { if (args.includes('fetch')) throw new Error('offline'); return ''; };
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(result.method, 'zip'); assert.equal(result.behind, null); assert.equal(f.zipCalls(), 1);
  assert.match(f.output.join('\n'), /main 到達確認に失敗: offline/);
});

test('failed pull falls back to zip and updates tools', async () => {
  const f = repositoryFixture();
  const git = (args) => { if (args.includes('pull')) throw new Error('diverged'); return ''; };
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(result.method, 'zip');
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'new');
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'added.mjs'), 'utf8'), 'added');
});

test('zip fallback preserves modified and untracked files and reports their names', async () => {
  const f = repositoryFixture();
  fs.writeFileSync(path.join(f.repo, 'tools', 'changed.mjs'), 'local work');
  fs.writeFileSync(path.join(f.repo, 'tools', 'added.mjs'), 'local untracked');
  const git = (args) => {
    if (args.includes('pull')) throw new Error('dirty tree');
    return ' M tools/changed.mjs\0?? tools/added.mjs\0';
  };
  await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'local work');
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'added.mjs'), 'utf8'), 'local untracked');
  assert.match(f.output.join('\n'), /人の変更を保護: 1件/);
  assert.match(f.output.join('\n'), /保護のため未更新 1件（tools\/changed\.mjs）/);
  assert.doesNotMatch(f.output.join('\n'), /保護のため未更新[^\n]*tools\/added\.mjs/);
  assert.match(f.output.join('\n'), /commit するまで配布が届きません/);
});

function historyGit(status, versions = {}, options = {}) {
  return (args) => {
    if (args.includes('pull')) throw new Error('dirty tree');
    if (args.includes('status')) return status;
    if (args.includes('rev-list')) {
      if (options.revListFails) throw new Error('origin/main unavailable');
      const rel = args.at(-1);
      return Object.hasOwn(versions, rel) ? 'commit-a\n' : '';
    }
    if (args.includes('rev-parse')) {
      const rel = args.at(-1).slice('commit-a:'.length);
      return `${gitBlobSha(Buffer.from(versions[rel]))}\n`;
    }
    return '';
  };
}

test('modified file matching a main history version is updated', async () => {
  const f = repositoryFixture();
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, historyGit(' M tools/changed.mjs\0', { 'tools/changed.mjs': 'old' })));
  assert.deepEqual(result.excluded, []);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'new');
  assert.match(f.output.join('\n'), /旧配布版と一致したため更新 1件/);
});

test('modified file absent from main history stays protected and is named', async () => {
  const f = repositoryFixture();
  fs.writeFileSync(path.join(f.repo, 'tools', 'changed.mjs'), 'human work');
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, historyGit(' M tools/changed.mjs\0')));
  assert.deepEqual(result.excluded, ['tools/changed.mjs']);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'human work');
  assert.match(f.output.join('\n'), /保護のため未更新 1件（tools\/changed\.mjs）/);
});

test('untracked file matching a main history version is updated and recorded', async () => {
  const f = repositoryFixture();
  fs.writeFileSync(path.join(f.repo, 'tools', 'added.mjs'), 'old untracked\r\n');
  const git = historyGit('?? tools/added.mjs\0', { 'tools/added.mjs': 'old untracked\n' });
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.deepEqual(result.excluded, []);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'added.mjs'), 'utf8'), 'added');
  assert.match(f.output.join('\n'), /旧配布版と一致したため更新 1件/);
  const state = JSON.parse(readCanonicalFile(f.fallbackStatePath, 'utf8'));
  assert.match(state.files['tools/added.mjs'], /^[a-f0-9]{64}$/);
  fs.writeFileSync(path.join(f.archive, 'tools', 'added.mjs'), 'newer');
  const second = await updateRepositoryFiles(f.repo, fallbackOptions(f, historyGit('?? tools/added.mjs\0', {}, { revListFails: true })));
  assert.deepEqual(second.excluded, []);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'added.mjs'), 'utf8'), 'newer');
  assert.match(f.output.join('\n'), /前回の自分の出力なので更新: 1件/);
});

test('untracked human file differing from main history remains protected', async () => {
  const f = repositoryFixture();
  fs.writeFileSync(path.join(f.repo, 'tools', 'added.mjs'), 'human work');
  const git = historyGit('?? tools/added.mjs\0', { 'tools/added.mjs': 'old distribution' });
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.deepEqual(result.excluded, ['tools/added.mjs']);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'added.mjs'), 'utf8'), 'human work');
  assert.match(f.output.join('\n'), /人の変更を保護: 0件/);
  assert.doesNotMatch(f.output.join('\n'), /保護のため未更新/);
  const state = JSON.parse(readCanonicalFile(f.fallbackStatePath, 'utf8'));
  assert.equal(state.files['tools/added.mjs'], undefined);
});

test('modified importer and untracked old dependency update together', async () => {
  const f = repositoryFixture();
  const versions = {
    'tools/notify-kim.mjs': 'export const notify = () => "old";\n',
    'tools/url-account-gate.mjs': 'export const oldGate = true;\n',
  };
  const incoming = {
    'tools/notify-kim.mjs': "import { annotateAccounts } from './url-account-gate.mjs';\nexport const notify = () => annotateAccounts('message');\n",
    'tools/url-account-gate.mjs': 'export const annotateAccounts = (value) => `annotated: ${value}`;\n',
  };
  for (const rel of Object.keys(versions)) {
    fs.writeFileSync(path.join(f.repo, rel), versions[rel]);
    fs.writeFileSync(path.join(f.archive, rel), incoming[rel]);
  }
  const git = historyGit(' M tools/notify-kim.mjs\0?? tools/url-account-gate.mjs\0', versions);
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.deepEqual(result.excluded, []);
  for (const rel of Object.keys(incoming)) assert.equal(readCanonicalFile(path.join(f.repo, rel), 'utf8'), incoming[rel]);
  const { notify } = await import(pathToFileURL(path.join(f.repo, 'tools', 'notify-kim.mjs')).href);
  assert.equal(notify(), 'annotated: message');
  assert.match(f.output.join('\n'), /旧配布版と一致したため更新 2件/);
});

test('rev-list failure protects untracked files without throwing', async () => {
  const f = repositoryFixture();
  fs.writeFileSync(path.join(f.repo, 'tools', 'added.mjs'), 'old untracked');
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, historyGit('?? tools/added.mjs\0', {}, { revListFails: true })));
  assert.equal(result.ok, true);
  assert.deepEqual(result.excluded, ['tools/added.mjs']);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'added.mjs'), 'utf8'), 'old untracked');
});

test('deleted file stays excluded without a history lookup', async () => {
  const f = repositoryFixture();
  fs.unlinkSync(path.join(f.repo, 'tools', 'changed.mjs'));
  const base = historyGit(' D tools/changed.mjs\0');
  const git = (args) => {
    assert.ok(!args.includes('rev-list') && !args.includes('rev-parse'));
    return base(args);
  };
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(result.ok, true);
  assert.deepEqual(result.excluded, ['tools/changed.mjs']);
  assert.equal(fs.existsSync(path.join(f.repo, 'tools', 'changed.mjs')), false);
});

test('rev-list failure protects modified files without throwing', async () => {
  const f = repositoryFixture();
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, historyGit(' M tools/changed.mjs\0', {}, { revListFails: true })));
  assert.equal(result.ok, true);
  assert.deepEqual(result.excluded, ['tools/changed.mjs']);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'old');
});

test('CRLF-only difference from a main history version is treated as old distribution', async () => {
  const f = repositoryFixture();
  fs.writeFileSync(path.join(f.repo, 'tools', 'changed.mjs'), 'line 1\r\nline 2\r\n');
  const git = historyGit(' M tools/changed.mjs\0', { 'tools/changed.mjs': 'line 1\nline 2\n' });
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.deepEqual(result.excluded, []);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'new');
});

test('status failure writes no files', async () => {
  const f = repositoryFixture();
  const git = (args) => { throw new Error(args.includes('status') ? 'git missing' : 'pull failed'); };
  const result = await updateRepositoryFiles(f.repo, { git, getZipRoot: f.getZipRoot, emit: (line) => f.output.push(line) });
  assert.equal(result.ok, false); assert.equal(f.zipCalls(), 0);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'old');
  assert.equal(fs.existsSync(path.join(f.repo, 'tools', 'added.mjs')), false);
});

test('complete failure emits the visible distribution warning on one line', async () => {
  const f = repositoryFixture();
  const git = (args) => { if (args.includes('pull')) throw new Error('pull failed'); return ''; };
  const result = await updateRepositoryFiles(f.repo, {
    git, getZipRoot: async () => { throw new Error('zip failed\nmore detail'); }, emit: (line) => f.output.push(line),
  });
  assert.equal(result.ok, false); assert.equal(f.output.length, 1);
  assert.match(f.output[0], /⚠/); assert.match(f.output[0], /配布が届いていません/); assert.doesNotMatch(f.output[0], /more detail/);
});

test('two zip fallback runs do not rewrite already-current files', async () => {
  const f = repositoryFixture();
  const git = (args) => { if (args.includes('pull')) throw new Error('diverged'); return ''; };
  await updateRepositoryFiles(f.repo, fallbackOptions(f, git, () => {}));
  const target = path.join(f.repo, 'tools', 'changed.mjs');
  const firstMtime = fs.statSync(target).mtimeMs;
  await new Promise((resolve) => setTimeout(resolve, 20));
  const second = await updateRepositoryFiles(f.repo, fallbackOptions(f, git, () => {}));
  assert.equal(second.changed, false);
  assert.equal(fs.statSync(target).mtimeMs, firstMtime);
});

test('two fallback runs do not mistake previous zip output for human changes', async () => {
  const f = repositoryFixture();
  let afterFirstRun = false;
  const git = (args) => {
    if (args.includes('pull')) throw new Error('diverged');
    return afterFirstRun && args.includes('status') ? ' M tools/changed.mjs\0?? tools/added.mjs\0' : '';
  };
  const first = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  afterFirstRun = true;
  fs.writeFileSync(path.join(f.archive, 'tools', 'changed.mjs'), 'newer');
  const second = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(first.excluded.length, 0); assert.equal(second.excluded.length, 0);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'newer');
  assert.match(f.output.at(-2), /人の変更を保護: 0件/);
  assert.match(f.output.at(-2), /前回の自分の出力なので更新: 2件/);
});

test('human edit after fallback remains protected on the next run', async () => {
  const f = repositoryFixture();
  const cleanGit = (args) => { if (args.includes('pull')) throw new Error('diverged'); return ''; };
  await updateRepositoryFiles(f.repo, fallbackOptions(f, cleanGit));
  fs.writeFileSync(path.join(f.repo, 'tools', 'changed.mjs'), 'human edit');
  fs.writeFileSync(path.join(f.archive, 'tools', 'changed.mjs'), 'newer');
  const dirtyGit = (args) => { if (args.includes('pull')) throw new Error('diverged'); return ' M tools/changed.mjs\0'; };
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, dirtyGit));
  assert.deepEqual(result.excluded, ['tools/changed.mjs']);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'human edit');
});

test('untracked file absent from fallback state and main history remains protected', async () => {
  const f = repositoryFixture();
  fs.writeFileSync(path.join(f.repo, 'tools', 'added.mjs'), 'human untracked');
  const git = historyGit('?? tools/added.mjs\0');
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.deepEqual(result.excluded, ['tools/added.mjs']);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'added.mjs'), 'utf8'), 'human untracked');
});

test('corrupt fallback state protects every reported file', async () => {
  const f = repositoryFixture();
  fs.mkdirSync(path.dirname(f.fallbackStatePath), { recursive: true });
  fs.writeFileSync(f.fallbackStatePath, '{broken');
  fs.writeFileSync(path.join(f.repo, 'tools', 'added.mjs'), 'keep added');
  const git = (args) => { if (args.includes('pull')) throw new Error('diverged'); return ' M tools/changed.mjs\0?? tools/added.mjs\0'; };
  await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'old');
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'added.mjs'), 'utf8'), 'keep added');
});

test('fallback state is refreshed with hashes of copied files', async () => {
  const f = repositoryFixture();
  const git = (args) => { if (args.includes('pull')) throw new Error('diverged'); return ''; };
  await updateRepositoryFiles(f.repo, { ...fallbackOptions(f, git), now: new Date('2026-08-30T00:00:00.000Z') });
  const first = JSON.parse(readCanonicalFile(f.fallbackStatePath, 'utf8'));
  assert.match(first.files['tools/changed.mjs'], /^[a-f0-9]{64}$/);
  assert.equal(first.updatedAt, '2026-08-30T00:00:00.000Z');
  fs.writeFileSync(path.join(f.archive, 'tools', 'changed.mjs'), 'newer');
  await updateRepositoryFiles(f.repo, { ...fallbackOptions(f, git), now: new Date('2026-08-31T00:00:00.000Z') });
  const second = JSON.parse(readCanonicalFile(f.fallbackStatePath, 'utf8'));
  assert.notEqual(second.files['tools/changed.mjs'], first.files['tools/changed.mjs']);
  assert.equal(second.updatedAt, '2026-08-31T00:00:00.000Z');
});

// Child-process fetch stub: exercises the real CLI and filesystem without network access.
function runEnrollFixture(t, { primary = '', enroll = 'opaque-enroll-token', legacy = 'legacy-test', status = 200,
  statuses, previous = '', files = { 'keyserve.env': 'ORGIAST_KEYSERVE_SECRET=new-primary\n' }, body, network = false, writeFailure = false, unlinkFailure = false } = {}) {
  const f = setup(null);
  t.after(() => fs.rmSync(f.home, { recursive: true, force: true }));
  const claude = path.join(f.home, '.claude');
  for (const [name, key, value] of [['keyserve.env', 'ORGIAST_KEYSERVE_SECRET', primary], ['enroll.env', 'ORGIAST_ENROLL_TOKEN', enroll], ['cost-reporter.env', 'DISCORD_COST_WEBHOOK', legacy]]) {
    if (value) fs.writeFileSync(path.join(claude, name), `${key}=${value}\n`);
  }
  if (previous) fs.writeFileSync(path.join(claude, 'keyserve-prev.env'), `ORGIAST_KEYSERVE_SECRET=${previous}\n`, { mode: 0o600 });
  if (writeFailure) fs.mkdirSync(path.join(claude, 'keyserve.env'));
  const stub = path.join(f.home, 'mock.mjs');
  fs.writeFileSync(stub, `import fs from 'node:fs';
    const unlink = fs.unlinkSync;
    fs.unlinkSync = (p) => { if (${unlinkFailure} && String(p).endsWith('enroll.env')) throw new Error('denied'); return unlink(p); };
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      if (url !== 'https://keyserve.test/keys') throw new Error('unexpected network');
      const requestPath = ${JSON.stringify(path.join(f.home, 'request.json'))};
      const requests = fs.existsSync(requestPath) ? JSON.parse(fs.readFileSync(requestPath, 'utf8')) : [];
      requests.push(options.headers); fs.writeFileSync(requestPath, JSON.stringify(requests));
      if (${network}) throw new Error('network failure: opaque-enroll-token');
      const statuses = ${JSON.stringify(statuses || [status])};
      return new Response(JSON.stringify(${JSON.stringify(body ?? { files })}), { status: statuses[calls++] ?? statuses.at(-1) });
    };`);
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, script, '--keys-only', '--force'], {
    encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: f.home, ORGIAST_KEYSERVE_SECRET: '', ORGIAST_KEYSERVE_PC: 'fixture-pc', ORGIAST_KEYSERVE_URL: 'https://keyserve.test/keys' },
  });
  assert.equal(result.status, 0, result.stderr);
  const requests = JSON.parse(readCanonicalFile(path.join(f.home, 'request.json'), 'utf8'));
  const headers = requests.at(-1);
  const logs = fs.existsSync(path.join(claude, 'hooks', 'onboarding-sync.log')) ? readCanonicalFile(path.join(claude, 'hooks', 'onboarding-sync.log'), 'utf8') : '';
  assert.ok(!`${result.stdout}${result.stderr}${logs}`.includes('opaque-enroll-token'));
  return { f, claude, headers, requests };
}

test('primary takes precedence over enroll without an enroll header', async (t) => {
  const { headers, claude } = runEnrollFixture(t, { primary: 'primary-test' });
  assert.equal(headers['x-orgiast-enroll'], undefined);
  const { createHmac } = await import('node:crypto');
  assert.equal(headers['x-orgiast-auth'], createHmac('sha256', 'primary-test').update(headers['x-orgiast-ts']).digest('hex'));
  assert.equal(readCanonicalFile(path.join(claude, 'keyserve-prev.env'), 'utf8'), 'ORGIAST_KEYSERVE_SECRET=primary-test\n');
});
test('enroll takes precedence over legacy and signs the timestamp with the opaque token', async (t) => {
  const { headers, claude } = runEnrollFixture(t);
  assert.equal(headers['x-orgiast-enroll'], 'opaque-enroll-token');
  assert.equal(headers['x-orgiast-pc'], 'fixture-pc');
  const { createHmac } = await import('node:crypto');
  assert.equal(headers['x-orgiast-auth'], createHmac('sha256', 'opaque-enroll-token').update(headers['x-orgiast-ts']).digest('hex'));
  assert.equal(fs.existsSync(path.join(claude, 'enroll.env')), false);
  assert.match(readCanonicalFile(path.join(claude, 'keyserve.env'), 'utf8'), /new-primary/);
});
test('a 401 retries once with the previous secret and restores the one-line file', (t) => {
  const { claude, requests } = runEnrollFixture(t, { primary: 'derived-test', enroll: '', previous: 'old-test', statuses: [401, 200] });
  assert.equal(requests.length, 2);
  assert.equal(requests.every((headers) => headers['x-orgiast-pc'] === 'fixture-pc'), true);
  assert.equal(readCanonicalFile(path.join(claude, 'keyserve.env'), 'utf8'), 'ORGIAST_KEYSERVE_SECRET=old-test\n');
  assert.equal(fs.existsSync(path.join(claude, 'keyserve-prev.env')), false);
});
test('a successful current PC key removes a stale previous-secret fallback', (t) => {
  const { claude } = runEnrollFixture(t, { primary: 'derived-test', enroll: '', previous: 'old-test', files: { 'kimi-api.env': 'KEY=test\n' } });
  assert.equal(fs.existsSync(path.join(claude, 'keyserve-prev.env')), false);
});
for (const [label, options] of Object.entries({
  unauthorized: { status: 401 }, expired: { status: 401, body: { error: 'enroll_token_expired' } },
  network: { network: true }, 'missing primary payload': { files: { 'kimi-api.env': 'KEY=test' } },
  'empty primary': { files: { 'keyserve.env': 'ORGIAST_KEYSERVE_SECRET=\n' } },
  'write failure': { writeFailure: true }, 'invalid response': { body: {} },
})) {
  test(`enroll is retained on ${label}`, (t) => {
    const { claude } = runEnrollFixture(t, options);
    assert.equal(fs.existsSync(path.join(claude, 'enroll.env')), true);
    if (label === 'expired') assert.equal(JSON.parse(readCanonicalFile(path.join(claude, '.enroll-result.json'))).kind, 'expired');
  });
}
test('enroll deletion failure never stops key synchronization', (t) => {
  const { claude } = runEnrollFixture(t, { unlinkFailure: true });
  assert.equal(fs.existsSync(path.join(claude, 'enroll.env')), true);
  assert.match(readCanonicalFile(path.join(claude, 'keyserve.env'), 'utf8'), /new-primary/);
});
test('legacy authentication remains unchanged when primary and enroll are absent', async (t) => {
  const { headers } = runEnrollFixture(t, { enroll: '' });
  assert.equal(headers['x-orgiast-enroll'], undefined);
  const { createHmac } = await import('node:crypto');
  assert.equal(headers['x-orgiast-auth'], createHmac('sha256', 'legacy-test').update(headers['x-orgiast-ts']).digest('hex'));
});

test('the next sync automatically uses the received primary without an enroll header', async (t) => {
  const { f } = runEnrollFixture(t);
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(f.home, 'mock.mjs')).href, script, '--keys-only', '--force'], {
    encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: f.home, ORGIAST_KEYSERVE_SECRET: '', ORGIAST_KEYSERVE_URL: 'https://keyserve.test/keys' },
  });
  assert.equal(result.status, 0);
  const headers = JSON.parse(readCanonicalFile(path.join(f.home, 'request.json'), 'utf8')).at(-1);
  assert.equal(headers['x-orgiast-enroll'], undefined);
  const { createHmac } = await import('node:crypto');
  assert.equal(headers['x-orgiast-auth'], createHmac('sha256', 'new-primary').update(headers['x-orgiast-ts']).digest('hex'));
});

test('readHead returns empty string for empty git repo', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'readhead-'));
  try {
    const repo = path.join(root, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    execFileSync('git', ['init', repo], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    assert.equal(readHead(repo), '');
    // エラーを投げないこと（rev-parse HEAD が fatal になる空リポジトリ）
    const result = readHead(repo);
    assert.equal(typeof result, 'string');
    assert.equal(result, '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('readHead returns commit hash for a non-empty git repo', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'readhead-'));
  try {
    const repo = path.join(root, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    execFileSync('git', ['init', repo], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    fs.writeFileSync(path.join(repo, 'test.txt'), 'hello');
    execFileSync('git', ['-C', repo, 'add', 'test.txt'], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    execFileSync('git', ['-C', repo, 'commit', '-m', 'init'], { windowsHide: true, encoding: 'utf8', timeout: 30000, env: { ...process.env, GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@test', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@test' } });
    const hash = readHead(repo);
    assert.equal(typeof hash, 'string');
    assert.match(hash, /^[a-f0-9]{40}$/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('zip fallback は packages（同梱 VSIX）も配る', async () => {
  const f = repositoryFixture();
  fs.mkdirSync(path.join(f.archive, 'packages', 'vscode-next-session'), { recursive: true });
  fs.writeFileSync(path.join(f.archive, 'packages', 'vscode-next-session', 'orgiast-next-session-9.9.9.vsix'), 'vsix');
  const git = (args) => args.includes('rev-list') ? '5\n' : '';
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(result.method, 'zip');
  assert.equal(readCanonicalFile(path.join(f.repo, 'packages', 'vscode-next-session', 'orgiast-next-session-9.9.9.vsix'), 'utf8'), 'vsix');
});

test('origin/main 不在の .git がある写し(zip fallback): fetch URL から origin/main を取得し main 版と一致するファイルを更新できる', async () => {
  const f = repositoryFixture();
  let fetchCalls = 0;
  let fetchArgs = null;
  const git = (args) => {
    if (args.includes('pull')) throw new Error('no remote configured');
    if (args.includes('fetch')) {
      fetchCalls++;
      fetchArgs = args;
      return '';
    }
    if (args.includes('status')) return ' M tools/changed.mjs\0';
    if (args.includes('rev-list')) return 'commit-a\n';
    if (args.includes('rev-parse')) return gitBlobSha(Buffer.from('old')) + '\n';
    return '';
  };
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(fetchCalls, 1);
  assert.ok(fetchArgs.some((a) => a.startsWith('https://github.com/kimkon1011/orgiast-claude-rules.git')));
  assert.ok(fetchArgs.includes('+main:refs/remotes/origin/main'));
  assert.equal(result.method, 'zip');
  assert.deepEqual(result.excluded, []);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'new');
  assert.match(f.output.join('\n'), /旧配布版と一致したため更新 1件/);
});

test('origin/main 不在の .git がある写し(zip fallback): fetch URL 成功後も main 履歴に無いファイルは保護される', async () => {
  const f = repositoryFixture();
  fs.writeFileSync(path.join(f.repo, 'tools', 'changed.mjs'), 'human work');
  let fetchCalls = 0;
  let fetchArgs = null;
  const git = (args) => {
    if (args.includes('pull')) throw new Error('no remote configured');
    if (args.includes('fetch')) {
      fetchCalls++;
      fetchArgs = args;
      return '';
    }
    if (args.includes('status')) return ' M tools/changed.mjs\0';
    if (args.includes('rev-list')) return 'commit-a\n';
    if (args.includes('rev-parse')) return gitBlobSha(Buffer.from('old')) + '\n';
    return '';
  };
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(fetchCalls, 1);
  assert.ok(fetchArgs.some((a) => a.startsWith('https://github.com/kimkon1011/orgiast-claude-rules.git')));
  assert.ok(fetchArgs.includes('+main:refs/remotes/origin/main'));
  assert.equal(result.method, 'zip');
  assert.deepEqual(result.excluded, ['tools/changed.mjs']);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'human work');
});

test('origin/main 不在の .git: fetch URL が失敗しても同期全体は止まらずファイルは保護される', async () => {
  const f = repositoryFixture();
  let fetchCalls = 0;
  const git = (args) => {
    if (args.includes('pull')) throw new Error('no remote configured');
    if (args.includes('fetch')) {
      fetchCalls++;
      throw new Error('network error');
    }
    if (args.includes('status')) return ' M tools/changed.mjs\0';
    return '';
  };
  const result = await updateRepositoryFiles(f.repo, fallbackOptions(f, git));
  assert.equal(fetchCalls, 1);
  assert.equal(result.ok, true);
  assert.equal(result.method, 'zip');
  assert.deepEqual(result.excluded, ['tools/changed.mjs']);
  assert.equal(readCanonicalFile(path.join(f.repo, 'tools', 'changed.mjs'), 'utf8'), 'old');
});

test('applyRepositoryUpdate logs protected human changes without repo fetch failed', async () => {
  const lines = [];
  const outcome = await applyRepositoryUpdate('/tmp/unused-repo', {
    existsSync: () => true,
    head: () => 'abc',
    update: async () => ({ ok: true, changed: true, method: 'zip', excluded: ['a'] }),
    log: (message) => lines.push(message),
  });
  assert.equal(outcome.changed, true);
  assert.deepEqual(outcome.result.excluded, ['a']);
  assert.ok(lines.some((line) => line.startsWith('protected human changes: 1件')));
  assert.ok(!lines.some((line) => line.includes('repo fetch failed')));
});

test('syncRepository keeps result outside if/else so protected log cannot ReferenceError', () => {
  const source = readCanonicalFile(script, 'utf8');
  const start = source.indexOf('export async function applyRepositoryUpdate');
  assert.ok(start >= 0, 'applyRepositoryUpdate must exist');
  const end = source.indexOf('\nasync function syncRepository', start);
  const body = source.slice(start, end === -1 ? undefined : end);
  assert.match(body, /let changed = false;\s*\n\s*let result;/);
  assert.match(body, /result = await update\(repoPath\)/);
  assert.equal((body.match(/const result = await update/g) || []).length, 0);
  assert.match(body, /if \(result\?\.excluded\?\.length\) logFn\("protected human changes:/);
  assert.match(source, /\(\{ changed \} = await applyRepositoryUpdate\(repoPath\)\)/);
});

test('Git の認証ヘルパーは gh がある場合の通信だけに渡す', async () => {
  for (const hasGh of [true, false]) {
    const f = repositoryFixture();
    const calls = [];
    const git = args => { calls.push(args); return args.includes('rev-list') ? '0' : ''; };
    assert.equal((await updateRepositoryFiles(f.repo, { ...fallbackOptions(f, git), hasGh })).method, 'pull');
    const auth = hasGh ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'] : [];
    assert.deepEqual(calls[0], [...auth, '-C', f.repo, 'pull', '--ff-only']);
    assert.deepEqual(calls[1], [...auth, '-C', f.repo, 'fetch', 'origin', 'main']);
    assert.equal(calls[2][0], '-C');
  }
});

test('公開 ZIP と SHA 付き zipball のどちらも展開後に配布できる', async t => {
  const old = process.env.GH_TOKEN;
  t.after(() => {
    if (old === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = old;
  });
  process.env.GH_TOKEN = 'fixture';
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-archive-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const expected = execFileSync('git', ['show', 'HEAD:tools/is-entry.mjs']);
  for (const root of ['orgiast-claude-rules-main', 'owner-orgiast-claude-rules-123abcd']) {
    const bytes = execFileSync('git', ['archive', '--format=zip', '--prefix=' + root + '/', 'HEAD', 'tools/is-entry.mjs']);
    const mock = t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
    const target = path.join(home, root);
    fs.mkdirSync(target);
    const result = await updateRepositoryFiles(target, { emit() {}, fallbackStatePath: path.join(target, 'state.json') });
    mock.mock.restore();
    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(fs.readFileSync(path.join(target, 'tools', 'is-entry.mjs')), expected);
  }
});
