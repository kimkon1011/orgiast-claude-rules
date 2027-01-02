const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const vm = require('node:vm');
const path = require('node:path');

// VM 内の固定設定・待機タブの履歴を実行PCのホームから分離する。
const testHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-home-'));
test.after(() => fs.rmSync(testHome, { recursive: true, force: true }));
const testProcess = Object.create(process);
testProcess.env = { ...process.env, ORGIAST_HOME: testHome, APPDATA: testHome };

test('worktree ウィンドウ: 補充せず、起動時に未使用待機タブだけ閉じる（使用中は残す）', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-wt-win-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const wtDir = path.join(root, '.claude', 'worktrees', 'mail-approval-gate-fix');
  fs.mkdirSync(wtDir, { recursive: true });
  fs.writeFileSync(path.join(wtDir, '.git'), 'gitdir: C:/x/.git/worktrees/mail-approval-gate-fix\n', 'utf8');

  const tabs = [];
  const commands = [];
  const snapshots = [];
  let handler;
  let configurationChanged;
  const prefixKey = 'CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX';
  let configuration = [{ name: prefixKey, value: '設定用' }];
  const { isWaitingTab, setAutoTitlePrefixes } = require('./mobile-pool');
  t.after(() => setAutoTitlePrefixes());
  class TabInputWebview { viewType = 'claudeVSCodePanel'; }
  tabs.push(
    { input: new TabInputWebview(), label: 'Claude Code', isActive: false },
    { input: new TabInputWebview(), label: '仕事中', isActive: false },
  );
  const vscode = {
    TabInputWebview,
    window: {
      tabGroups: {
        all: [{ tabs }],
        onDidChangeTabs() { return { dispose() {} }; },
        async close(tab) { const i = tabs.indexOf(tab); if (i >= 0) tabs.splice(i, 1); return true; },
      },
      createOutputChannel() { return { appendLine() {} }; },
      registerUriHandler(value) { handler = value; return { dispose() {} }; },
      showErrorMessage(message) { assert.fail(message); },
    },
    workspace: {
      onDidChangeConfiguration(listener) { configurationChanged = listener; return { dispose() {} }; },
      getConfiguration(section) {
        return { get(key) { return section === 'claudeCode' && key === 'environmentVariables' ? configuration : 0; } };
      },
      workspaceFolders: [{ uri: { fsPath: wtDir } }],
    },
    commands: { async executeCommand(command) { commands.push(command); } },
    Uri: { parse: (value) => ({ value }) },
    env: { async openExternal() { return true; } },
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'extension.js'), 'utf8'), {
    module, process: { ...process, env: { ...testProcess.env, [prefixKey]: 'KimPC' } },
    URLSearchParams, console, clearInterval, clearTimeout, setTimeout,
    setInterval(fn, ms) { return ms === 5000 ? null : setInterval(fn, ms); },
    require(name) {
      if (name === 'vscode') return vscode;
      if (name === 'node:fs') return { mkdirSync() {}, writeFileSync(_file, data) { snapshots.push(JSON.parse(data)); } };
      if (name === './mobile-pool') return { ...require('./mobile-pool'), createOwnershipLease: () => ({ acquire: async () => true, release() {} }) };
      return require(name);
    },
  });
  module.exports.activate({ subscriptions: [] });
  assert.equal(isWaitingTab('設定用｜gentle-otter'), true);
  assert.equal(isWaitingTab('KimPC｜gentle-otter'), true);
  assert.equal(isWaitingTab('スマホ用セッション｜gentle-otter'), true);
  configuration = { [prefixKey]: '変更後' };
  configurationChanged({ affectsConfiguration: section => section === 'claudeCode' });
  assert.equal(isWaitingTab('設定用｜gentle-otter'), false);
  assert.equal(isWaitingTab('変更後｜gentle-otter'), true);
  assert.equal(isWaitingTab('KimPC｜gentle-otter'), true);
  // 起動時 cleanup: 未使用待機タブ（Claude Code）だけ閉じ、会話中タブは残す
  // worktree ウィンドウの openedTabs は空（自分で開いていない）なので何も閉じない
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0].label, 'Claude Code');
  assert.equal(tabs[1].label, '仕事中');
  // /mobile URI が届いても補充コマンドは実行せず、状態ファイルも書かない（リーズを使わない）
  await handler.handleUri({ path: '/mobile', query: 'count=3' });
  assert.deepEqual(commands, []);
  assert.deepEqual(snapshots, []);
  assert.equal(tabs.length, 2);
});

test('URI concurrency and tab title events replenish one without interactive rename', async () => {
  const tabs = [];
  const commands = [];
  let handler, changed;
  class TabInputWebview { viewType = 'claudeVSCodePanel'; }
  const vscode = {
    TabInputWebview,
    Uri: { parse: (value) => ({ value }) },
    env: { async openExternal(uri) { commands.push(uri.value); tabs.push({ input: new TabInputWebview(), label: 'Claude Code' }); return true; } },
    window: {
      tabGroups: { all: [{ tabs }], onDidChangeTabs(fn) { changed = fn; return { dispose() {} }; } },
      createOutputChannel() { return { appendLine() {} }; },
      registerUriHandler(value) { handler = value; return { dispose() {} }; },
      showErrorMessage(message) { assert.fail(message); },
    },
    workspace: { onDidChangeConfiguration() { return { dispose() {} }; }, getConfiguration() { return { get(key) { return key === 'mobileTabs' ? 0 : undefined; } }; } },
    commands: { async executeCommand(command) { commands.push(command); } },
  };
  const module = { exports: {} };
  const snapshots = [];
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'extension.js'), 'utf8'), {
    module, process: testProcess, URLSearchParams, console, clearInterval, clearTimeout, setTimeout, Date,
    setInterval(fn, ms) { return ms === 5000 ? null : setInterval(fn, ms); },
    require(name) {
      if (name === 'vscode') return vscode;
      if (name === 'node:fs') return { mkdirSync() {}, writeFileSync(_file, data) { snapshots.push(JSON.parse(data)); } };
      if (name === './mobile-pool') return { ...require('./mobile-pool'), createOwnershipLease: () => ({ acquire: async () => true, release() {} }) };
      return require(name);
    },
  });
  const context = { subscriptions: [] };
  module.exports.activate(context);
  await Promise.all([handler.handleUri({ path: '/mobile', query: '' }), handler.handleUri({ path: '/mobile', query: '' })]);
  // externalUri 1回だけ（直列化により重複しない）
  assert.equal(commands.length, 1);
  assert.equal(commands[0], 'vscode://Anthropic.claude-code/open');
  tabs[0].label = 'ユーザーの作業';
  changed();
  await new Promise((resolve) => setTimeout(resolve, 250));
  // 再度 externalUri を呼ぶ（lastGoodMethod による切り替えは無く、常に externalUri）
  assert.equal(commands.length, 2);
  assert.equal(commands[1], 'vscode://Anthropic.claude-code/open');
  assert.equal(snapshots.at(-1).waiting, 1);
  assert.equal(tabs[0].label, 'ユーザーの作業');
  for (const disposable of context.subscriptions) disposable.dispose();
});

function loadExtension({ onCommand, onExternal, onReadState, clock = Date }) {
  const tabs = [];
  const logs = [];
  const snapshots = [];
  const closed = [];
  let handler;
  class TabInputWebview { viewType = 'claudeVSCodePanel'; }
  const vscode = {
    TabInputWebview,
    Uri: { parse: (value) => ({ value }) },
    env: { async openExternal(uri) { return onExternal(uri, tabs, TabInputWebview); } },
    window: {
      tabGroups: { all: [{ tabs }], onDidChangeTabs() { return { dispose() {} }; }, async close(target) {
        for (const tab of Array.isArray(target) ? target : [target]) {
          closed.push(tab);
          tabs.splice(tabs.indexOf(tab), 1);
        }
        return true;
      } },
      createOutputChannel() { return { appendLine(line) { logs.push(line); } }; },
      registerUriHandler(value) { handler = value; return { dispose() {} }; },
      showErrorMessage(message) { assert.fail(message); },
    },
    workspace: { onDidChangeConfiguration() { return { dispose() {} }; }, getConfiguration() { return { get(key) { return key === 'mobileTabs' ? 0 : undefined; } }; } },
    commands: { async executeCommand(command) { return onCommand(command, tabs, TabInputWebview); } },
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'extension.js'), 'utf8'), {
    module, process: testProcess, URLSearchParams, __filename, console, clearInterval, clearTimeout, setTimeout, Date: clock,
    setInterval(fn, ms) { return ms === 5000 ? null : setInterval(fn, ms); },
    require(name) {
      if (name === 'vscode') return vscode;
      if (name === 'node:child_process' && onReadState) {
        return { execFile(_cmd, _args, _opts, callback) { callback(null, JSON.stringify(onReadState())); } };
      }
      if (name === 'node:fs') return { mkdirSync() {}, writeFileSync(_file, data) { snapshots.push(data); } };
      if (name === './mobile-pool') return { ...require('./mobile-pool'), createOwnershipLease: () => ({ acquire: async () => true, release() {} }) };
      return require(name);
    },
  });
  module.exports.setOpenWaitMs(60);
  const storageUri = onReadState ? { fsPath: path.join(__dirname, 'workspace', 'orgiast.next-session') } : undefined;
  module.exports.activate({ subscriptions: [], storageUri });
  return { handler, tabs, logs, snapshots, closed, Input: TabInputWebview, ensure: module.exports.ensureMobileTabs };
}

test('creation uses only externalUri (safe method), logs labels', async () => {
  const calls = [];
  const { handler, tabs, logs } = loadExtension({
    onCommand(command) { calls.push(command); },
    onExternal(uri, list, Input) { calls.push(uri.value); list.push({ input: new Input(), label: 'Claude Code' }); return true; },
  });
  await handler.handleUri({ path: '/mobile', query: 'count=1' });
  // externalUri だけを試す
  assert.deepEqual(calls, ['vscode://Anthropic.claude-code/open']);
  assert.equal(tabs.length, 1);
  const attempts = logs.filter((line) => line.includes('mobile open method='));
  assert.equal(attempts.length, 1);
  assert.match(attempts[0], /method=externalUri before=0 after=1 ok=true newLabels=\["Claude Code"\]/);
  // タブを使い切ったら再度 externalUri を試す（lastGoodMethod に左右されない）
  tabs.length = 0;
  calls.length = 0;
  await handler.handleUri({ path: '/mobile', query: 'count=1' });
  assert.deepEqual(calls, ['vscode://Anthropic.claude-code/open']);
});

test('externalUri failing is logged once', async () => {
  const { handler, logs } = loadExtension({ onCommand() {}, onExternal() { return true; } });
  await handler.handleUri({ path: '/mobile', query: 'count=1' });
  // externalUri は成功（return true）するがタブが増えないので ok=false
  assert.equal(logs.filter((line) => line.includes('ok=false')).length, 1);
  assert.equal(logs.filter((line) => line.includes('ok=true')).length, 0);
  assert.equal(logs.filter((line) => line.includes('mobile tabs: waiting=0 target=1')).length, 1);
});

for (const throws of [false, true]) {
  test(`tab decrease permanently stops ensure (throws=${throws})`, async () => {
    let calls = 0;
    const { handler, tabs, logs, snapshots, Input, ensure } = loadExtension({
      onCommand() { assert.fail('unsafe command'); },
      onExternal(_uri, list) {
        calls++;
        list.pop();
        if (throws) throw new Error('open failed after closing tab');
        return true;
      },
    });
    tabs.push({ input: new Input(), label: '作業中' }, { input: new Input(), label: '別の作業' });
    await handler.handleUri({ path: '/mobile', query: 'count=3' });
    assert.equal(calls, 1);
    assert.equal(tabs.length, 1);
    assert.equal(logs.filter(line => line.includes('mobile open ABORT: Claude タブが減少 before=2 after=1')).length, 1);
    const writes = snapshots.length;
    await ensure({ count: 3 });
    await handler.handleUri({ path: '/mobile', query: 'count=3&refresh=1' });
    assert.equal(calls, 1);
    assert.equal(snapshots.length, writes);
  });
}

test('refresh closes only an owned unchanged tab, one even with concurrent requests', async () => {
  let now = Date.now();
  class Clock extends Date { static now() { return now; } }
  const { handler, tabs, closed, Input } = loadExtension({
    clock: Clock,
    onCommand() { assert.fail('unsafe command'); },
    onExternal(_uri, list, Input) { list.push({ input: new Input(), label: 'Claude Code' }); return true; },
  });
  const existing = { input: new Input(), label: 'Claude Code' };
  tabs.push(existing);
  await handler.handleUri({ path: '/mobile', query: 'count=4' });
  assert.equal(tabs.length, 3);
  const owned = tabs.slice(1);
  // First refresh records appearance times, too young to close.
  await handler.handleUri({ path: '/mobile', query: 'count=4&refresh=1' });
  assert.deepEqual(closed, []);
  now += 11 * 60000;
  owned[0].label = '作業中';
  await Promise.all([
    handler.handleUri({ path: '/mobile', query: 'count=1&refresh=1' }),
    handler.handleUri({ path: '/mobile', query: 'count=1&refresh=1' }),
  ]);
  assert.deepEqual(closed, [owned[1]]);
  assert(tabs.includes(existing));
  assert(tabs.includes(owned[0]));
});

function loadTranscriptCheck(fsImpl = fs) {
  const context = {
    module: { exports: {} }, process: testProcess, console,
    require(name) { return name === 'vscode' ? {} : name === 'node:fs' ? fsImpl : require(name); },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'extension.js'), 'utf8'), context);
  return vm.runInContext('hasUserMessageInProjects', context);
}

test('transcript: sessionId あり・全 project に jsonl 無しなら false', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-transcript-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const projects = path.join(home, '.claude', 'projects');
  for (const name of ['project-a', 'project-b']) fs.mkdirSync(path.join(projects, name), { recursive: true });
  const check = loadTranscriptCheck();
  assert.equal(check(home, 'empty-session'), false);
  assert.equal(check(home, null), undefined);
  const file = path.join(projects, 'project-b', 'used-session.jsonl');
  fs.writeFileSync(file, '{"type":"assistant"}\n');
  assert.equal(check(home, 'used-session'), false);
  fs.appendFileSync(file, '{"type":"user","message":"hello"}\n');
  assert.equal(check(home, 'used-session'), true);
});

test('補充の前に空の予備が 3 を超えていれば、古い余分だけを close-session --no-launch で閉じ、空でないセッションとオーナー待ちは閉じない', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-spare-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tools', 'close-session.mjs'), '// test stub\n');
  const projects = path.join(home, '.claude', 'projects', 'proj');
  fs.mkdirSync(projects, { recursive: true });
  for (const id of ['a', 'b', 'c', 'd', 'f']) fs.writeFileSync(path.join(projects, `${id}.jsonl`), '{"type":"assistant"}\n');
  fs.writeFileSync(path.join(projects, 'e.jsonl'), '{"type":"user","message":"hello"}\n');
  fs.writeFileSync(path.join(home, '.claude', 'auto-progress-ledger.jsonl'), '{"sessionId":"f","status":"waiting_user"}\n{"sessionId":"a","status":"open"}\n');
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const calls = [];
  let opened = 0;
  class TabInputWebview { viewType = 'claudeVSCodePanel'; }
  const tabs = ids.map(() => ({ input: new TabInputWebview(), label: 'Claude Code', isActive: false }));
  const execFile = (_cmd, args, _opts, cb) => {
    calls.push(args);
    if (String(args[0]).includes('read-tab-state')) {
      cb(null, JSON.stringify({
        tabs: ids.map((id, index) => ({ group: 0, index, sessionId: id, title: 'Claude Code', isClaude: true })),
        hiddenSessionIds: [], closedSessionIds: [],
      }));
      return;
    }
    cb(null, 'closed');
  };
  const vscode = {
    TabInputWebview,
    Uri: { parse: (value) => ({ value }) },
    env: { async openExternal() { opened += 1; return true; } },
    window: {
      tabGroups: { all: [{ tabs }], onDidChangeTabs() { return { dispose() {} }; }, async close() { return true; } },
      createOutputChannel() { return { appendLine() {} }; },
      registerUriHandler(value) { handler = value; return { dispose() {} }; },
      showErrorMessage(message) { assert.fail(message); },
    },
    workspace: { onDidChangeConfiguration() { return { dispose() {} }; }, getConfiguration() { return { get(key) { return key === 'mobileTabs' ? 0 : undefined; } }; } },
    commands: { async getCommands() { return []; }, async executeCommand() {} },
    extensions: { getExtension() { return null; } },
  };
  let handler;
  const proc = Object.create(process);
  proc.env = { ...process.env, ORGIAST_HOME: home, ORGIAST_NIGHTLY_REPO: repo };
  const module = { exports: {} };
  const context = { subscriptions: [], storageUri: { fsPath: path.join(home, 'ws', 'state.vscdb') } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'extension.js'), 'utf8'), {
    module, process: proc, URLSearchParams, console, clearInterval, clearTimeout, setTimeout,
    setInterval(fn, ms) { return ms === 5000 ? null : setInterval(fn, ms); },
    __filename: path.join(__dirname, 'extension.js'),
    __dirname,
    require(name) {
      if (name === 'vscode') return vscode;
      if (name === 'node:child_process') return { execFile };
      if (name === './mobile-pool') return { ...require('./mobile-pool'), createOwnershipLease: () => ({ acquire: async () => true, release() {} }) };
      return require(name);
    },
  });
  module.exports.activate(context);
  await handler.handleUri({ path: '/mobile', query: 'count=9' });
  const closeCalls = calls.filter((args) => String(args[0]).includes('close-session.mjs'));
  assert.equal(closeCalls.length, 1);
  assert.equal([...closeCalls[0]].slice(1).join('\n'), '--session\na\n--no-launch');
  const readAt = calls.findIndex((args) => String(args[0]).includes('read-tab-state'));
  const closeAt = calls.findIndex((args) => String(args[0]).includes('close-session'));
  assert.ok(readAt >= 0 && readAt < closeAt);
  assert.equal(opened, 0);
  assert.equal(tabs.length, ids.length);
  for (const disposable of context.subscriptions) disposable.dispose?.();
});

test('transcript: directory/file read errors remain undefined', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-transcript-error-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const check = loadTranscriptCheck();
  assert.equal(check(home, 'session'), undefined);
  fs.mkdirSync(path.join(home, '.claude', 'projects', 'project', 'session.jsonl'), { recursive: true });
  assert.equal(check(home, 'session'), undefined);
});


test('/reopen は保存済みの ID とタイトルで対象を見つけ、閉じた後に公式 URI を開く', async () => {
  const opened = [];
  const { handler, tabs, Input, closed } = loadExtension({
    onCommand() {},
    onExternal(uri) { assert.deepEqual(tabs, [other]); opened.push(uri.value); return true; },
    onReadState: () => ({ tabs: [{ title: '復旧対象', sessionId: 'target-id', isClaude: true }] }),
  });
  const target = { input: new Input(), label: '復旧対象' };
  const other = { input: new Input(), label: '別の仕事' };
  tabs.push(target, other);
  await handler.handleUri({ path: '/reopen', query: '' });
  assert.deepEqual(opened, []);
  assert.deepEqual(closed, []);
  await handler.handleUri({ path: '/reopen', query: 'session=target-id' });
  assert.deepEqual(closed, [target]);
  assert.deepEqual(opened, ['vscode://anthropic.claude-code/open?session=target-id']);
});

const { readPinnedSessions, inWorkspace, findLiveSession, restorePinned } = require('./pinned.cjs');

function pinnedFixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-pinned-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const base = path.join(home, '.claude');
  fs.mkdirSync(path.join(base, 'sessions'), { recursive: true });
  const config = path.join(base, 'pinned-sessions.json');
  const pin = { sessionId: 'pin', title: '固定', cwd: path.join(home, 'project') };
  const write = (...sessions) => fs.writeFileSync(config, '\uFEFF' + JSON.stringify({ version: 1, sessions }));
  const registry = (pid, row) => fs.writeFileSync(path.join(base, 'sessions', pid + '.json'), JSON.stringify(row));
  return { home, base, config, pin, write, registry };
}

test('固定設定は未作成・BOM・重複・破損を区別し、Windowsの同名別フォルダを除外', t => {
  const { base, config, pin, write } = pinnedFixture(t);
  assert.deepEqual(readPinnedSessions(base), []);
  write(pin, pin);
  assert.deepEqual(readPinnedSessions(base), [pin]);
  for (const invalid of ['{', '{}', '{"version":1,"sessions":[{}]}']) {
    fs.writeFileSync(config, invalid);
    assert.throws(() => readPinnedSessions(base));
  }
  const roots = ['D:/other', 'C:\\Work\\Project'];
  assert.ok(inWorkspace('c:/work/project', roots));
  assert.ok(inWorkspace('C:/work/project/sub', roots));
  for (const cwd of ['C:/work/project2', 'C:/work/project/../next', 'D:/work/project', 'relative']) {
    assert.equal(inWorkspace(cwd, roots), false);
  }
});

test('固定・1MB超の会話本文を読まない。通常の小さいファイルは従来どおり読む', t => {
  const { home, base, pin, write } = pinnedFixture(t);
  write(pin);
  const dir = path.join(base, 'projects', 'one');
  fs.mkdirSync(dir, { recursive: true });
  for (const id of ['pin', 'large', 'small']) fs.writeFileSync(path.join(dir, id + '.jsonl'), '');
  fs.truncateSync(path.join(dir, 'large.jsonl'), 1024 * 1024 + 1);
  const reads = [];
  const check = loadTranscriptCheck({ ...fs, readFileSync(file, enc) {
    reads.push(path.basename(file));
    return fs.readFileSync(file, enc);
  } });
  assert.equal(check(home, 'pin'), true);
  assert.equal(check(home, 'large'), true);
  assert.equal(check(home, 'small'), false);
  assert.deepEqual(reads, ['small.jsonl']);
});

test('同じIDの古いPIDと別IDのbridgeは無視し、生きた接続を優先する', async t => {
  const { base, registry } = pinnedFixture(t);
  registry(1, { sessionId: 'pin', bridgeSessionId: 'dead' });
  registry(2, { sessionId: 'other', bridgeSessionId: 'other' });
  const find = () => findLiveSession(base, 'pin', pid => pid !== 1);
  assert.equal(await find(), null);
  registry(3, { sessionId: 'pin' });
  assert.deepEqual(await find(), { pid: 3, bridgeSessionId: null });
  registry(4, { sessionId: 'pin', pid: 4, bridgeSessionId: 'live' });
  assert.deepEqual(await find(), { pid: 4, bridgeSessionId: 'live' });
});

test('再起動前のPIDを除外し、起動時刻の60秒前までは許容する', async t => {
  const { base, registry } = pinnedFixture(t);
  const find = () => findLiveSession(base, 'pin', () => true, 100_000);
  registry(9, { sessionId: 'pin', startedAt: 39_999, bridgeSessionId: 'old' });
  assert.equal(await find(), null);
  registry(9, { sessionId: 'pin', startedAt: 40_000, bridgeSessionId: 'new' });
  assert.equal((await find()).bridgeSessionId, 'new');
});

async function simulateRestore(t, lookup, options = {}) {
  const { base } = pinnedFixture(t);
  const calls = [], logs = [];
  let ms = 0;
  const result = await restorePinned({ base, sessionId: 'pin', now: () => ms, wait: async delay => { ms += delay; },
    find: () => lookup(ms), log: line => logs.push(line), open(uri) { calls.push([ms, uri]); return true; }, ...options });
  const rows = fs.readFileSync(path.join(base, 'logs', 'pinned-restore.log'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(logs, rows.map(row => 'pinned: ' + JSON.stringify(row)));
  for (const [, uri] of calls) assert.equal(uri, 'vscode://anthropic.claude-code/open?session=pin');
  return { result, times: calls.map(([at]) => at), rows };
}

test('プロセス出現後に再送せず、4分後のbridgeで一度だけ前面化する', async t => {
  const { result, times, rows } = await simulateRestore(t, ms =>
    ms < 10_000 ? null : { pid: 32, bridgeSessionId: ms >= 240_000 ? 'rc' : null });
  assert.deepEqual(times, [0, 240_000]);
  assert.deepEqual(rows.map(row => row.event), ['open', 'foreground']);
  assert.deepEqual(result, { at: new Date(240_000).toISOString(), sessionId: 'pin', event: 'foreground',
    pid: 32, bridgeSessionId: 'rc', seconds: 240 });
});

test('起動後に消えたら150秒で再送し、消失を繰り返しても5回まで', async t => {
  const { times, result } = await simulateRestore(t, ms =>
    ms % 150_000 === 5000 ? { pid: 32, bridgeSessionId: null } : null);
  assert.deepEqual(times, [0, 150000, 300000, 450000, 600000]);
  assert.equal(result.event, 'process-timeout');
  assert.equal(result.pid, null);
});

test('未起動は初回＋150秒おき4回。起動済みは送らず、いずれも15分で終了', async t => {
  const missing = await simulateRestore(t, () => null);
  assert.deepEqual(missing.times, [0, 150000, 300000, 450000, 600000]);
  assert.equal(missing.result.seconds, 900);
  assert.equal(missing.result.event, 'process-timeout');
  const waiting = await simulateRestore(t, () => ({ pid: 42, bridgeSessionId: null }));
  assert.deepEqual(waiting.times, []);
  assert.equal(waiting.result.seconds, 900);
  assert.equal(waiting.result.event, 'bridge-timeout');
  const connected = await simulateRestore(t, () => ({ pid: 42, bridgeSessionId: 'rc' }));
  assert.deepEqual(connected.times, [0]);
  assert.equal(connected.result.event, 'foreground');
});

test('disposeで待機を解除し、URIの未完了中も処理を終了する', async t => {
  const { base } = pinnedFixture(t);
  const controller = new AbortController();
  let calls = 0;
  await restorePinned({ base, sessionId: 'pin', signal: controller.signal, find: () => null,
    open() { calls++; controller.abort(); return new Promise(() => {}); }, log: assert.fail });
  assert.equal(calls, 1);
  assert.equal(fs.existsSync(path.join(base, 'logs', 'pinned-restore.log')), false);
});

function pinnedWindow(t, { home, root, count = 0, ids = [] }) {
  const actions = [], logs = [], closed = [], commands = [];
  const context = { subscriptions: [], storageUri: { fsPath: path.join(home, 'ws', 'ext') } };
  class TabInputWebview { viewType = 'claudeVSCodePanel'; }
  const tabs = ids.map(() => ({ input: new TabInputWebview(), label: 'Claude Code' }));
  const vscode = {
    TabInputWebview,
    Uri: { parse: value => ({ value }) },
    env: { async openExternal(uri) { actions.push(uri.value); return true; } },
    extensions: { getExtension() { return { async activate() { actions.push('activate'); } }; } },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: root } }],
      onDidChangeConfiguration() { return {}; },
      getConfiguration() { return { get: key => key === 'mobileTabs' ? count : undefined }; },
    },
    window: {
      tabGroups: { all: [{ tabs }], onDidChangeTabs() { return {}; },
        async close(tab) { closed.push(tabs.indexOf(tab)); return true; } },
      createOutputChannel() { return { appendLine(line) { logs.push(line); } }; },
      registerUriHandler() { return {}; },
    },
  };
  const repo = path.join(home, 'repo');
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tools', 'close-session.mjs'), '');
  const sandbox = vm.createContext({
    module: { exports: {} }, __filename, AbortController, setTimeout, clearTimeout, setInterval, clearInterval,
    process: { env: { ORGIAST_HOME: home, ORGIAST_REPO: repo } },
    require(name) {
      if (name === 'vscode') return vscode;
      if (name === './mobile-pool') return { ...require(name),
        createOwnershipLease: () => ({ acquire: async () => true, release() {} }),
        createPool: () => ({ ensure: async () => { actions.push('mobile'); } }) };
      if (name === 'node:child_process') return { execFile(_cmd, args, _opts, cb) {
        if (args[0].endsWith('read-tab-state.mjs')) {
          cb(null, JSON.stringify({ tabs: ids.map((sessionId, index) =>
            ({ group: 0, index, sessionId, title: 'Claude Code', isClaude: true })) }));
        } else { commands.push(args[2]); cb(null, 'ok'); }
      } };
      return require(name);
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'extension.js'), 'utf8'), sandbox);
  const dispose = () => { for (const item of context.subscriptions.splice(0)) item.dispose?.(); };
  t.after(dispose);
  assert.equal(sandbox.module.exports.activate(context), undefined);
  return { actions, logs, closed, commands, dispose, sandbox };
}

test('起動時は補充の後に固定を前面化する。補充0でも復元し、対象外の窓には送らない', async t => {
  for (const count of [0, 1]) {
    const { home, pin, write, registry } = pinnedFixture(t);
    write(pin, { ...pin, sessionId: 'outside', cwd: home + '-other' });
    registry(process.pid, { sessionId: 'pin', bridgeSessionId: 'rc' });
    const win = pinnedWindow(t, { home, root: home, count });
    assert.deepEqual(win.actions, ['activate']);
    for (let i = 0; i < 100 && !win.logs.some(line => line.includes('foreground')); i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.deepEqual(win.actions, ['activate', ...(count ? ['mobile'] : []),
      'vscode://anthropic.claude-code/open?session=pin']);
    assert.ok(win.logs.some(line => line.includes('foreground')));
  }
  for (const kind of ['worktree', 'outside', 'invalid', 'disposed']) {
    const { home, pin, config, write } = pinnedFixture(t);
    const root = kind === 'worktree' ? path.join(home, '.claude', 'worktrees', 'w') : home;
    write({ ...pin, cwd: kind === 'outside' ? home + '-other' : root });
    if (kind === 'invalid') fs.writeFileSync(config, '{');
    const win = pinnedWindow(t, { home, root });
    if (kind === 'disposed') win.dispose();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(win.actions, kind === 'disposed' ? ['activate'] : []);
    if (kind === 'invalid') assert.match(win.logs.join(' '), /pinned-sessions.json/);
  }
});

test('待機の間引き・空予備の整理は固定を除外して通常の余分を閉じ、設定破損時は閉じない', async t => {
  const { home, base, pin, write, config } = pinnedFixture(t);
  write(pin);
  fs.mkdirSync(path.join(base, 'projects', 'proj'), { recursive: true });
  const win = pinnedWindow(t, { home, root: path.join(home, 'other'), ids: ['pin', 'a', 'b', 'c', 'd'] });
  await vm.runInContext('closeExcessEmptySpares()', win.sandbox);
  assert.deepEqual(win.commands, ['a']);
  await vm.runInContext('mobileEnabled = true; syncTabTimes(0); for (const tab of tabAppearedAt.keys()) tabAppearedAt.set(tab, 0); trimWaitingExcess(extensionContext)', win.sandbox);
  assert.deepEqual(win.closed, [1, 2, 3]);
  win.closed.length = 0;
  fs.writeFileSync(config, '{');
  await vm.runInContext('trimWaitingExcess(extensionContext)', win.sandbox);
  await vm.runInContext('maintainSpares()', win.sandbox);
  assert.deepEqual(win.closed, []);
  assert.deepEqual(win.commands, ['a']);
  assert.deepEqual(win.actions, ['mobile']);
});
