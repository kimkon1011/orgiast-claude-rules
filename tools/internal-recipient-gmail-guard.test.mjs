import { readHookSettings, copyDispatchRegistration } from './fixtures/read-hook-settings.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { extractAddresses, extractMentions, GMAIL_WRITE_ACTIONS, githubHandles, HOOK_MATCHER, isGhWriteCommand, isInternal, judge, judgeBash, loadLedger, shouldBlockInternal, SHELL_TOOLS, TARGET } from './internal-recipient-gmail-guard.mjs';

const ledger = JSON.parse(fs.readFileSync(new URL('./internal-recipients.default.json', import.meta.url), 'utf8'));
const hook = (tool_input, action = 'create_draft', account = '') => ({ tool_name: `mcp__claude_ai_Gmail${account}__${action}`, tool_input });
const script = fileURLToPath(new URL('./internal-recipient-gmail-guard.mjs', import.meta.url));
process.env.ORGIAST_INTERNAL_PEOPLE_FILE = path.join(os.tmpdir(), 'no-guard-snapshot-' + process.pid, 'missing.json');
function homeFor(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'internal-recipient-'));
  fs.mkdirSync(path.join(home, '.claude'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}
function run(input, home) {
  return spawnSync(process.execPath, [script], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home }, timeout: 5000 });
}

test('社内スタッフへの下書きを拒否し、理由にアドレスを示す', () => {
  const result = judge(hook({ to: 'genbateam.toho@gmail.com' }), ledger);
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /\[INTERNAL-RECIPIENT\].*genbateam\.toho@gmail\.com/);
});
test('表示名付きの社内ドメインへの送信を拒否', () => {
  assert.equal(judge(hook({ to: '金功勇 <nishi@orgiast.jp>' }, 'send_message'), ledger).decision, 'block');
});
test('写しの個人宛は件数だけで止め、外部To・転送・別人は従来どおり通す', t => {
  const home = homeFor(t);
  const original = process.env.ORGIAST_INTERNAL_PEOPLE_FILE;
  t.after(() => { process.env.ORGIAST_INTERNAL_PEOPLE_FILE = original; });
  const file = path.join(home, 'people.json');
  process.env.ORGIAST_INTERNAL_PEOPLE_FILE = file;
  const to = 'assistant1@example.net';
  fs.writeFileSync(file, JSON.stringify({ version: 1, listUpdatedAt: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), emails: [to] }));
  const local = loadLedger({ home });
  const result = judge(hook({ to }), local);
  assert.equal(result.decision, 'block');
  assert.doesNotMatch(result.reason, /assistant1|example\.net/);
  assert.equal(judge(hook({ to: 'Ａssistant1＠example.net' }), local).decision, 'block');
  assert.equal(judge(hook({ to: 'Ｘ' + to }), local).decision, 'pass');
  const shell = address => judgeBash({ tool_name: 'PowerShell',
    tool_input: { command: 'curl -X POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send -d to=' + address } }, local);
  assert.equal(shell(to).decision, 'block');
  assert.doesNotMatch(shell(to).reason, /assistant1|example\.net/);
  assert.equal(shell('customer@example.net').decision, 'pass');
  assert.equal(judge(hook({ to }, 'forward'), local).decision, 'pass');
  assert.equal(judge(hook({ to: 'assistant2@example.net' }), local).decision, 'pass');
  assert.equal(judge(hook({ to: 'customer@example.net', cc: to }), local).decision, 'pass');
  assert.equal(judge(hook({ to: [to, 'customer@example.net'] }), local).decision, 'pass');
});

test('外部顧客への下書きは通す', () => {
  assert.deepEqual(judge(hook({ to: 'customer@example.co.jp' }), ledger), { decision: 'pass', addresses: ['customer@example.co.jp'], internal: [] });
});
test('To に外部宛があれば社内 Cc/Bcc を許可し、なければ拒否', () => {
  assert.equal(judge(hook({ to: 'customer@example.co.jp', cc: ['keiri.orgiast@gmail.com'] }), ledger).decision, 'pass');
  assert.equal(judge(hook({ to: 'customer@example.co.jp', bcc: ['atsuoast3@gmail.com'] }), ledger).decision, 'pass');
  assert.equal(judge(hook({ to: 'nishi@orgiast.jp' }), ledger).decision, 'block');
  assert.equal(judge(hook({ to: 'nishi@orgiast.jp', cc: ['customer@example.co.jp'] }), ledger).decision, 'block');
  assert.equal(judge(hook({ to: ['nishi@orgiast.jp', 'customer@example.co.jp'] }), ledger).decision, 'pass');
  assert.equal(judge(hook({ to: 'kimkongyong@gmail.com' }), ledger).decision, 'block');
  assert.equal(shouldBlockInternal({ to: 'customer@example.co.jp', cc: 'kimkongyong@gmail.com' }, ledger), false);
});
test('reply で to/cc 未指定の場合は現行どおり pass', () => {
  assert.equal(judge(hook({ message_id: 'message-1' }, 'reply'), ledger).decision, 'pass');
});
test('Drive など対象外は即 pass', () => {
  assert.deepEqual(judge({ tool_name: 'mcp__claude_ai_Google_Drive__create_file', tool_input: { to: 'nishi@orgiast.jp' } }, null), { decision: 'pass', addresses: [], internal: [] });
});
test('配列、bcc、ネストした宛先オブジェクトを正規化し重複排除する', () => {
  assert.deepEqual(extractAddresses({ to: ['金 <NISHI@ORGIAST.JP>', 'nishi@orgiast.jp'], bcc: 'a@example.com; ATSUOAST3@gmail.com', recipients: [{ emailAddress: { address: 'KIMKONGYONG@gmail.com' } }], body: 'ignore@orgiast.jp', from: 'ignore@toho-kogyo.com', subject: 'ignore@orgiast.jp' }), ['nishi@orgiast.jp', 'a@example.com', 'atsuoast3@gmail.com', 'kimkongyong@gmail.com']);
});
test('ドメインは完全一致で照合する', () => {
  assert.equal(isInternal('person@TOHO-KOGYO.COM', ledger), true);
  for (const addr of ['a@sub.orgiast.jp', 'a@orgiast.jp.evil.com', 'a@fakeorgiast.jp', 'someone@gmail.com']) assert.equal(isInternal(addr, ledger), false);
});
test('全対象操作と番号付きアカウントを判定する', () => {
  for (const action of GMAIL_WRITE_ACTIONS) {
    for (const account of ['', '_2', '_12']) assert.equal(judge(hook({ bcc: 'keiri.orgiast@gmail.com' }, action, account), ledger).decision, action === 'forward' ? 'pass' : 'block');
  }
  assert.equal(judge(hook({ to: 'keiri.orgiast@gmail.com' }, 'read_message'), ledger).decision, 'pass');
});
test('MCP forward の内部宛は pass、create_draft と reply は block のまま', () => {
  assert.equal(judge(hook({ to: 'staff@orgiast.jp' }, 'forward'), ledger).decision, 'pass');
  assert.equal(judge(hook({ to: 'staff@orgiast.jp' }, 'create_draft'), ledger).decision, 'block');
  assert.equal(judge(hook({ to: 'staff@orgiast.jp' }, 'reply'), ledger).decision, 'block');
  assert.match(judge(hook({ to: 'staff@orgiast.jp' }, 'reply'), ledger).reason, /gmail-draft\.mjs --forward/u);
});
test('guard の対象 tool 名と hook matcher が一致する', () => {
  const matcher = new RegExp(`^(?:${HOOK_MATCHER})$`);
  for (const action of GMAIL_WRITE_ACTIONS) {
    for (const account of ['', '_2', '_12']) {
      const toolName = `mcp__claude_ai_Gmail${account}__${action}`;
      assert.equal(TARGET.test(toolName), true, `TARGET: ${toolName}`);
      assert.equal(matcher.test(toolName), true, `HOOK_MATCHER: ${toolName}`);
    }
  }
  for (const toolName of ['mcp__claude_ai_Gmail__get_message', 'mcp__claude_ai_Google_Drive__create_file']) {
    assert.equal(matcher.test(toolName), false, toolName);
  }
});
test('ローカル台帳が無ければ default、あればその台帳を使用する', (t) => {
  const home = homeFor(t);
  assert.deepEqual(loadLedger({ home }), ledger);
  const custom = { domains: ['staff.example.com'], addresses: ['staff@example.com'] };
  fs.writeFileSync(path.join(home, '.claude', 'internal-recipients.json'), '\uFEFF' + JSON.stringify(custom));
  assert.deepEqual(loadLedger({ home }), custom);
  assert.equal(judge(hook({ to: 'staff@example.com' }), loadLedger({ home })).decision, 'block');
});
test('壊れたJSON・不正な台帳形式は default に戻り実プロセスも落ちない', (t) => {
  const home = homeFor(t);
  for (const raw of ['{ broken', '{"domains":null,"addresses":[]}']) {
    fs.writeFileSync(path.join(home, '.claude', 'internal-recipients.json'), raw);
    assert.deepEqual(loadLedger({ home }), ledger);
    const result = run(hook({ to: 'genbateam.toho@gmail.com' }), home);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /default/);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, 'deny');
    const external = run(hook({ to: 'customer@example.co.jp' }), home);
    assert.equal(external.status, 0);
    assert.equal(external.stdout, '');
  }
});
test('stdin→stdout は既存 PreToolUse の deny 契約、pass は無出力', (t) => {
  const home = homeFor(t);
  const input = hook({ to: 'genbateam.toho@gmail.com' });
  const result = run(input, home);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: judge(input, ledger).reason } });
  for (const input of [hook({ to: 'customer@example.co.jp' }), { tool_name: 'mcp__claude_ai_Google_Drive__create_file' }]) {
    const pass = run(input, home);
    assert.equal(pass.status, 0);
    assert.equal(pass.stdout, '');
    assert.equal(pass.stderr, '');
  }
});
test('既存配布処理は指定 matcher・timeout で登録し、再実行で重複しない', (t) => {
  const home = homeFor(t);
  const repo = path.join(home, 'repo');
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.copyFileSync(script, path.join(repo, 'tools', path.basename(script)));
  copyDispatchRegistration(repo);
  const settingsFile = path.join(home, '.claude', 'settings.json');
  const existing = { matcher: 'Example', hooks: [{ type: 'command', command: 'node existing.mjs' }] };
  fs.writeFileSync(settingsFile, JSON.stringify({ custom: true, hooks: { PreToolUse: [existing] } }));
  for (let i = 0; i < 2; i++) {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./register-hooks.mjs', import.meta.url)), '--hooks-only'], { encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, ORGIAST_REPO: repo }, timeout: 5000 });
    assert.equal(result.status, 0, result.stderr);
    const settings = readHookSettings(settingsFile);
    assert.equal(settings.custom, true);
    assert.deepEqual(settings.hooks.PreToolUse[0], existing);
    const groups = settings.hooks.PreToolUse.filter((group) => group.hooks.some((h) => h.command.includes('internal-recipient-gmail-guard')));
    assert.equal(groups.length, 1);
    assert.equal(groups[0].matcher, HOOK_MATCHER);
    assert.deepEqual(groups[0].hooks, [{ type: 'command', command: `node "${path.join(repo, 'tools', 'gate-hook-runner.mjs')}" "${path.join(repo, 'tools', path.basename(script))}"`, timeout: 15 }]);
  }
});
test('既存の古い matcher を重複なしで昇格し、再実行しても変わらない', (t) => {
  const home = homeFor(t);
  const repo = path.join(home, 'repo');
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.copyFileSync(script, path.join(repo, 'tools', path.basename(script)));
  copyDispatchRegistration(repo);
  const settingsFile = path.join(home, '.claude', 'settings.json');
  const oldMatcher = 'mcp__claude_ai_Gmail__create_draft|mcp__claude_ai_Gmail__send_message|mcp__claude_ai_Gmail__update_draft|mcp__claude_ai_Gmail__reply|mcp__claude_ai_Gmail__forward|mcp__claude_ai_Gmail_2__create_draft|mcp__claude_ai_Gmail_2__send_message';
  const command = `node "${path.join(repo, 'tools', path.basename(script))}"`;
  fs.writeFileSync(settingsFile, JSON.stringify({ hooks: { PreToolUse: [{ matcher: oldMatcher, hooks: [{ type: 'command', command, timeout: 5 }] }] } }));
  const register = fileURLToPath(new URL('./register-hooks.mjs', import.meta.url));
  const env = { ...process.env, ORGIAST_HOME: home, ORGIAST_REPO: repo };
  const execute = () => spawnSync(process.execPath, [register, '--hooks-only'], { encoding: 'utf8', env, timeout: 5000 });
  const first = execute();
  assert.equal(first.status, 0, first.stderr);
  const promoted = readHookSettings(settingsFile);
  const groups = promoted.hooks.PreToolUse.filter((group) => group.hooks.some((item) => item.command.includes('internal-recipient-gmail-guard')));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].matcher, HOOK_MATCHER);
  const serialized = JSON.stringify(promoted);
  const second = execute();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(JSON.stringify(readHookSettings(settingsFile)), serialized);
  // このrepoにはguard1本しか無い=他hookは全てskip。無言skip廃止により
  // 「変更なし」単独の正常表示にはならず、[注意]とskip行が出る(2026-09-14 実害の再発防止)。
  assert.match(second.stdout, /ただし \d+ 本は repo に無く未登録/);
  assert.match(second.stdout, /\[skip\] /);
  assert.doesNotMatch(second.stdout, /hook は既に登録済み\(変更なし\)/);
});

// --- GitHub @メンション（gh の書き込み系を Bash/PowerShell 経由で叩く経路） ---
const shellHook = (command, tool = 'Bash') => ({ tool_name: tool, tool_input: { command } });

// --- Gmail REST API（Bash/PowerShell 経由の ad-hoc 書き込み） ---
test('curl POST drafts の内部アドレスを拒否する', () => {
  const command = `curl -s -X POST https://gmail.googleapis.com/gmail/v1/users/me/drafts -d '{"message":{"raw":"To: keiri.orgiast@gmail.com"}}'`;
  const result = judgeBash(shellHook(command), ledger);
  assert.equal(result.decision, 'block');
  assert.deepEqual(result.internal, ['keiri.orgiast@gmail.com']);
  assert.match(result.reason, /\[INTERNAL-RECIPIENT\].*台帳: ~\/\.claude\/internal-recipients\.json$/);
});
test('curl POST drafts の外部アドレスは実プロセスでも無出力で通す', (t) => {
  const home = homeFor(t);
  const input = shellHook(`curl -X POST https://gmail.googleapis.com/gmail/v1/users/me/drafts -d 'To: customer@example.com'`);
  assert.equal(judgeBash(input, ledger).decision, 'pass');
  const result = run(input, home);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
});
test('curl POST drafts の外部宛 + 内部 Cc は通す', () => {
  const command = `curl -X POST https://gmail.googleapis.com/gmail/v1/users/me/drafts -d 'To: customer@example.com Cc: keiri.orgiast@gmail.com'`;
  assert.equal(judgeBash(shellHook(command), ledger).decision, 'pass');
});
test('GET drafts の読み取りは通す', () => {
  assert.equal(judgeBash(shellHook('curl https://gmail.googleapis.com/gmail/v1/users/me/drafts/abc123'), ledger).decision, 'pass');
});
test('node fetch messages/send の内部アドレスを拒否する', () => {
  const command = `node -e 'fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {body:"to=keiri.orgiast@gmail.com"})'`;
  assert.equal(judgeBash(shellHook(command), ledger).decision, 'block');
});
test('Gmail endpoint の無い Bash は内部アドレス文字列だけでは拒否しない', () => {
  assert.equal(judgeBash(shellHook('echo keiri.orgiast@gmail.com'), ledger).decision, 'pass');
});

test('gh pr comment の内部ハンドル @メンションを拒否する', () => {
  const result = judgeBash(shellHook("gh pr comment 529 --body 'LGTM @kimkon1011 確認お願いします'"), ledger);
  assert.equal(result.decision, 'block');
  assert.deepEqual(result.internal, ['kimkon1011']);
  assert.match(result.reason, /\[INTERNAL-MENTION\].*@kimkon1011/);
});
test('大小無視で、issue/PR本文・レビュー・REST コメントも拒否する', () => {
  for (const command of [
    'gh issue create --title x --body "@KimKon1011"',
    'gh pr create --title x --body "@KIMKON1011 レビューお願いします"',
    'gh pr review 12 --comment --body "@kimkon1011"',
    'gh pr edit 3 --body "@kimkon1011"',
    "gh api repos/o/r/issues/1/comments -f body='cc @kimkon1011'",
  ]) assert.equal(judgeBash(shellHook(command), ledger).decision, 'block', command);
});
test('複数ハンドルのうち内部のものだけを理由に出す', () => {
  const result = judgeBash(shellHook('gh pr comment 1 --body "@dependabot @kimkon1011 @octocat"'), ledger);
  assert.deepEqual(result.mentions, ['dependabot', 'kimkon1011', 'octocat']);
  assert.deepEqual(result.internal, ['kimkon1011']);
});
test('外部ハンドル・メンション無しは通す', () => {
  for (const command of [
    'gh pr comment 529 --body "LGTM"',
    'gh pr comment 529 --body "@dependabot rebase"',
    'gh pr comment 529 --body "担当は kim です"',
  ]) assert.equal(judgeBash(shellHook(command), ledger).decision, 'pass', command);
});
test('メールアドレス内の @ はメンションとして拾わない', () => {
  const command = "gh pr comment 1 --body '連絡先は info@kimkon1011.com です'";
  assert.equal(isGhWriteCommand(command), true);
  assert.deepEqual(extractMentions(command), []);
  assert.equal(judgeBash(shellHook(command), ledger).decision, 'pass');
});
test('より長い別ハンドルを前方一致で誤検知しない', () => {
  // ハンドルとして丸ごと切り出すので、台帳の完全一致に落ちない＝deny しない。
  assert.deepEqual(extractMentions('@kimkon1011x @kimkon1011-bot'), ['kimkon1011x', 'kimkon1011-bot']);
  for (const handle of ['@kimkon1011x', '@kimkon1011-bot']) {
    assert.equal(judgeBash(shellHook(`gh pr comment 1 --body "${handle}"`), ledger).decision, 'pass', handle);
  }
});
test('GitHub の書き込み系以外は判定しない', () => {
  for (const command of [
    "git commit -m '@kimkon1011'",
    'gh pr view 529',
    'gh pr list --search "@kimkon1011"',
    'gh api repos/o/r/issues/1',
    'echo "@kimkon1011"',
    'gh issue view 1 --comments',
  ]) assert.deepEqual(judgeBash(shellHook(command), ledger), { decision: 'pass', mentions: [], internal: [] }, command);
});
test('PowerShell 経由でも同じ判定、対象外ツールと空入力は即 pass', () => {
  assert.equal(judgeBash(shellHook("gh pr comment 1 --body '@kimkon1011'", 'PowerShell'), ledger).decision, 'block');
  const other = { tool_name: 'Write', tool_input: { command: "gh pr comment 1 --body '@kimkon1011'" } };
  assert.deepEqual(judgeBash(other, ledger), { decision: 'pass', mentions: [], internal: [] });
  assert.deepEqual(judgeBash(null, ledger), { decision: 'pass', mentions: [], internal: [] });
});
test('githubHandles を持たない台帳でも落ちずに pass する', () => {
  const legacy = { domains: ['orgiast.jp'], addresses: [] };
  assert.deepEqual(githubHandles(legacy), []);
  assert.equal(judgeBash(shellHook("gh pr comment 1 --body '@kimkon1011'"), legacy).decision, 'pass');
});
test('default 台帳が githubHandles を持ち、matcher が Bash/PowerShell を含む', () => {
  assert.deepEqual(ledger.githubHandles, ['kimkon1011']);
  assert.equal(SHELL_TOOLS, 'Bash|PowerShell');
  const matcher = new RegExp(`^(?:${HOOK_MATCHER})$`);
  for (const toolName of ['Bash', 'PowerShell']) assert.equal(matcher.test(toolName), true, toolName);
});
test('githubHandles が配列でない台帳は default に戻る', (t) => {
  const home = homeFor(t);
  fs.writeFileSync(path.join(home, '.claude', 'internal-recipients.json'), JSON.stringify({ domains: [], addresses: [], githubHandles: 'kimkon1011' }));
  assert.deepEqual(loadLedger({ home }), ledger);
  assert.equal(judgeBash(shellHook("gh pr comment 1 --body '@kimkon1011'"), loadLedger({ home })).decision, 'block');
});
test('stdin→stdout で gh メンションを deny し、メンション無しは無出力', (t) => {
  const home = homeFor(t);
  const blocked = run({ tool_name: 'Bash', tool_input: { command: "gh pr comment 529 --body '@kimkon1011 確認お願いします'" } }, home);
  assert.equal(blocked.status, 0, blocked.stderr);
  assert.equal(blocked.stderr, '');
  assert.equal(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecision, 'deny');
  assert.match(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecisionReason, /\[INTERNAL-MENTION\]/);
  for (const input of [
    { tool_name: 'Bash', tool_input: { command: 'gh pr comment 529 --body "LGTM"' } },
    { tool_name: 'Bash', tool_input: { command: 'gh pr comment 529 --body "@dependabot rebase"' } },
    { tool_name: 'Bash', tool_input: { command: 'git status --porcelain' } },
    { tool_name: 'PowerShell', tool_input: { command: 'Get-ChildItem' } },
  ]) {
    const pass = run(input, home);
    assert.equal(pass.status, 0, pass.stderr);
    assert.equal(pass.stdout, '');
    assert.equal(pass.stderr, '');
  }
});

test('誤検知防止（executableText・引用符・Heredoc除去）の検証', () => {
  // deny のままであること（回帰防止・重要）
  assert.equal(judgeBash(shellHook('gh pr comment 1 --body "@kimkon1011"'), ledger).decision, 'block');
  assert.equal(judgeBash(shellHook("gh api repos/o/r/issues/1/comments -f body='@kimkon1011'"), ledger).decision, 'block');
  assert.equal(judgeBash(shellHook("bash -c \"gh pr comment 1 --body '@kimkon1011'\""), ledger).decision, 'block');
  assert.equal(judgeBash(shellHook("bash <<EOF\ngh pr comment 1 --body '@kimkon1011'\nEOF"), ledger).decision, 'block');
  // 実行経路の穴（2026-09-27 に LIVE 版で pass を実測）: バッククォート置換と c を含むオプション束。
  assert.equal(judgeBash(shellHook('echo `gh pr comment 1 --body "@kimkon1011"`'), ledger).decision, 'block');
  assert.equal(judgeBash(shellHook("bash -lc 'gh pr comment 1 --body \"@kimkon1011\"'"), ledger).decision, 'block');

  // pass になること（今回の修正対象）
  assert.equal(judgeBash(shellHook("python - <<PY\nopen(\"note.md\",\"w\").write(\"gh pr comment @kimkon1011\")\nPY"), ledger).decision, 'pass');
  assert.equal(judgeBash(shellHook("cat <<EOF\ngh pr comment @kimkon1011\nEOF"), ledger).decision, 'pass');
  assert.equal(judgeBash(shellHook("git commit -m \"gh pr comment @kimkon1011\""), ledger).decision, 'pass');
  assert.equal(judgeBash(shellHook("node -e \"console.log('gh pr comment @kimkon1011')\""), ledger).decision, 'pass');
});
