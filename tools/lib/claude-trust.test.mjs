import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test, afterEach } from 'node:test';
import { trustKeyVariants, applyTrust, ensureClaudeJsonTrust } from './claude-trust.mjs';

// テスト用の一時ディレクトリ
const tmpBase = path.join(os.tmpdir(), 'claude-trust-test');

describe('trustKeyVariants', () => {
  test('スラッシュ区切りから両表記を返す', () => {
    assert.deepEqual(trustKeyVariants('c:/a/b'), ['c:/a/b', 'c:\\a\\b']);
  });

  test('バックスラッシュ区切りから両表記を返す', () => {
    assert.deepEqual(trustKeyVariants('c:\\a\\b'), ['c:\\a\\b', 'c:/a/b']);
  });

  test('空文字列は空配列を返す', () => {
    assert.deepEqual(trustKeyVariants(''), []);
  });

  test('両表記が同じパスの時は重複を除く', () => {
    assert.deepEqual(trustKeyVariants('plain'), ['plain']);
  });
});

describe('applyTrust', () => {
  test('元設定を破壊せず、既存フィールドを保って両表記を登録する', () => {
    const original = {
      theme: 'dark',
      projects: {
        'c:/a/b': { allowedTools: ['Read'], hasTrustDialogAccepted: false },
      },
    };
    const before = structuredClone(original);
    const result = applyTrust(original, 'c:/a/b');

    assert.equal(result.changed, true);
    assert.deepEqual(original, before);
    assert.deepEqual(result.config.projects['c:/a/b'], {
      allowedTools: ['Read'],
      hasTrustDialogAccepted: true,
    });
    assert.deepEqual(result.config.projects['c:\\a\\b'], { hasTrustDialogAccepted: true });
    assert.equal(result.config.theme, 'dark');
  });

  test('既に true のときは changed: false で同じオブジェクトを返す', () => {
    const already = {
      projects: {
        'c:/a/b': { hasTrustDialogAccepted: true },
        'c:\\a\\b': { hasTrustDialogAccepted: true },
      },
    };
    const result = applyTrust(already, 'c:/a/b');
    assert.equal(result.changed, false);
    assert.equal(result.config, already);
  });

  test('projects が存在しないときに新しく作る', () => {
    const result = applyTrust({}, 'd:/work');
    assert.equal(result.changed, true);
    assert.equal(result.config.projects['d:/work'].hasTrustDialogAccepted, true);
    assert.equal(result.config.projects['d:\\work'].hasTrustDialogAccepted, true);
  });

  test('null/undefined を渡しても壊れない', () => {
    const r1 = applyTrust(null, 'c:/x');
    assert.equal(r1.changed, true);
    assert.equal(r1.config.projects['c:/x'].hasTrustDialogAccepted, true);

    const r2 = applyTrust(undefined, 'd:/y');
    assert.equal(r2.changed, true);
    assert.equal(r2.config.projects['d:/y'].hasTrustDialogAccepted, true);
  });
});

describe('ensureClaudeJsonTrust', () => {
  afterEach(() => {
    try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch {}
  });

  // テスト1: .claude.json が存在しないとき → projects に cwd と home の両表記が作られる
  test('.claude.json が存在しないとき、新規作成される', () => {
    const configDir = path.join(tmpBase, 'test1');
    const testCwd = path.resolve(os.homedir(), 'test-project');
    const result = ensureClaudeJsonTrust({
      configDir,
      cwd: testCwd,
      home: os.homedir(),
    });

    assert.equal(result.changed, true);
    assert.ok(fs.existsSync(result.path));

    const raw = fs.readFileSync(result.path, 'utf8');
    const parsed = JSON.parse(raw);
    assert.ok(parsed.projects);

    // cwd の両表記キーが存在する
    for (const key of trustKeyVariants(testCwd)) {
      assert.equal(parsed.projects[key]?.hasTrustDialogAccepted, true, `key=${key}`);
    }

    // home の両表記キーが存在する
    for (const key of trustKeyVariants(os.homedir())) {
      assert.equal(parsed.projects[key]?.hasTrustDialogAccepted, true, `key=${key}`);
    }
  });

  // テスト2: 既に .claude.json があり hasTrustDialogAccepted: false → true に更新、他キー保持
  test('既存の false を true に更新し、他キーを保持する', () => {
    const configDir = path.join(tmpBase, 'test2');
    fs.mkdirSync(configDir, { recursive: true });
    const existing = {
      allowedTools: { Read: true },
      projects: {
        'd:/old': { allowedTools: ['Write'], hasTrustDialogAccepted: false },
      },
    };
    fs.writeFileSync(path.join(configDir, '.claude.json'), JSON.stringify(existing, null, 2), 'utf8');

    const result = ensureClaudeJsonTrust({
      configDir,
      cwd: 'd:/old',
      home: os.homedir(),
    });

    assert.equal(result.changed, true);

    const raw = fs.readFileSync(result.path, 'utf8');
    const parsed = JSON.parse(raw);

    // 既存の projects キーは保持され、hasTrustDialogAccepted が true になっている
    // applyTrust は entry を {...entry, hasTrustDialogAccepted: true} でマージするので allowedTools も保持される
    assert.equal(parsed.projects['d:/old'].hasTrustDialogAccepted, true);
    assert.deepEqual(parsed.projects['d:/old'].allowedTools, ['Write']);

    // トップレベルの他キーが保持されている
    assert.deepEqual(parsed.allowedTools, { Read: true });
  });

  // テスト3: 既に true のとき → ファイルの中身が変わらない（冪等）
  test('既に全て true のときはファイルを書き換えない', () => {
    const configDir = path.join(tmpBase, 'test3');
    fs.mkdirSync(configDir, { recursive: true });
    const existing = {
      projects: {
        [os.homedir().replaceAll('\\', '/')]: { hasTrustDialogAccepted: true },
        [os.homedir().replaceAll('/', '\\')]: { hasTrustDialogAccepted: true },
      },
    };
    fs.writeFileSync(path.join(configDir, '.claude.json'), JSON.stringify(existing, null, 2), 'utf8');

    const mtimeBefore = fs.statSync(path.join(configDir, '.claude.json')).mtimeMs;

    const result = ensureClaudeJsonTrust({
      configDir,
      cwd: os.homedir(),
      home: os.homedir(),
    });

    assert.equal(result.changed, false);

    // mtime が変わっていない（書き込みが発生しなかった）
    const mtimeAfter = fs.statSync(path.join(configDir, '.claude.json')).mtimeMs;
    assert.equal(mtimeAfter, mtimeBefore);
  });

  // テスト4: JSON が壊れているとき → .bak. ファイルが作られ、新しい正しい JSON が書かれる
  test('JSON が壊れているときは自動退避して新規作成する', () => {
    const configDir = path.join(tmpBase, 'test4');
    fs.mkdirSync(configDir, { recursive: true });
    const claudeJsonPath = path.join(configDir, '.claude.json');
    fs.writeFileSync(claudeJsonPath, 'not-valid-json{', 'utf8');

    const result = ensureClaudeJsonTrust({
      configDir,
      cwd: '/home/test',
      home: '/home',
    });

    assert.equal(result.changed, true);

    // .bak. ファイルが存在する
    const dirEntries = fs.readdirSync(configDir);
    const bakFile = dirEntries.find((name) => name.startsWith('.claude.json.bak.'));
    assert.ok(bakFile, 'バックアップファイルが存在しません');

    // バックアップの中身が元の壊れたデータである
    const bakContent = fs.readFileSync(path.join(configDir, bakFile), 'utf8');
    assert.equal(bakContent, 'not-valid-json{');

    // 新しい .claude.json が正しい JSON である
    const raw = fs.readFileSync(claudeJsonPath, 'utf8');
    const parsed = JSON.parse(raw);
    assert.ok(parsed.projects);
    assert.equal(parsed.projects['/home/test'].hasTrustDialogAccepted, true);
    assert.equal(parsed.projects['/home'].hasTrustDialogAccepted, true);
  });

  // 追加テスト: cwd と home が同じときは重複エントリを作らない
  test('cwd と home が同じときは重複エントリを作らない', () => {
    const configDir = path.join(tmpBase, 'test5');
    const samePath = '/home/user';
    const result = ensureClaudeJsonTrust({
      configDir,
      cwd: samePath,
      home: samePath,
    });

    const raw = fs.readFileSync(result.path, 'utf8');
    const parsed = JSON.parse(raw);

    // exactly 2 entries (both variants of the same path)
    const keys = Object.keys(parsed.projects);
    assert.equal(keys.length, 2); // /home/user + its variant
    assert.equal(parsed.projects[samePath].hasTrustDialogAccepted, true);
  });
});