import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchRulesFile, fetchRulesZip, fetchRulesTree } from './rules-repo-fetch.mjs';

/** テスト用の成功レスポンス */
function okResponse(body) {
  return {
    ok: true,
    status: 200,
    text: async () => body,
    headers: new Map([['content-type', 'text/plain; charset=utf-8']]),
  };
}

/** テスト用の失敗レスポンス */
function failResponse(status) {
  return {
    ok: false,
    status,
    text: async () => '',
    headers: new Map(),
  };
}

test('経路(a) 成功: 作業ツリーの git show から読める', async () => {
  const content = '# fleet-directives\nversion: 1\n';
  // .git が存在する実際のディレクトリ（このリポジトリ自身）を使い、
  // execFile をモックして実際の git 呼び出しを差し替える
  const worktreePath = process.cwd();
  const execFileMock = (_cmd, args, _opts, cb) => {
    assert.match(args.join(' '), /show main:test-directives\.json/);
    cb(null, content, '');
  };
  const result = await fetchRulesFile('test-directives.json', {
    repoPath: worktreePath,
    deps: { execFile: execFileMock },
  });
  assert.equal(result.ok, true);
  assert.equal(result.content, content);
  assert.match(result.source, /^worktree:/);
});

test('経路(a) 失敗→(b) 成功: 作業ツリーが無く API から読める', async () => {
  const content = '{"key": "value"}';
  const execFileMock = (_cmd, _args, _opts, cb) => {
    cb(Object.assign(new Error('fatal: not a git repository'), { code: 128 }), '', 'fatal: not a git repository');
  };
  const fetchMock = async (url, opts) => {
    assert.match(url, /^https:\/\/api\.github\.com\/repos\/kimkon1011\/orgiast-claude-rules\/contents\//);
    assert.equal(opts.headers.Authorization, 'Bearer test-token-123');
    assert.equal(opts.headers.Accept, 'application/vnd.github.raw');
    return okResponse(content);
  };
  const resolveTokenMock = async () => 'test-token-123';
  const result = await fetchRulesFile('test-file.json', {
    repoPath: '/nonexistent',
    deps: { execFile: execFileMock, fetch: fetchMock, resolveToken: resolveTokenMock },
  });
  assert.equal(result.ok, true);
  assert.equal(result.content, content);
  assert.equal(result.source, 'api');
});

test('経路(b) 401→(c) 成功: API がトークン拒否→raw から読める', async () => {
  const content = 'raw content';
  let apiCalled = false;
  const execFileMock = (_cmd, _args, _opts, cb) => {
    cb(Object.assign(new Error('fatal: not a git repository'), { code: 128 }), '', 'fatal');
  };
  const fetchMock = async (url, opts) => {
    if (url.includes('api.github.com')) {
      apiCalled = true;
      assert.equal(opts.headers.Authorization, 'Bearer bad-token');
      return failResponse(401);
    }
    if (url.includes('raw.githubusercontent.com')) {
      assert.equal(apiCalled, true);
      return okResponse(content);
    }
    throw new Error(`unexpected URL: ${url}`);
  };
  const resolveTokenMock = async () => 'bad-token';
  const result = await fetchRulesFile('test.txt', {
    repoPath: false,
    deps: { execFile: execFileMock, fetch: fetchMock, resolveToken: resolveTokenMock },
  });
  assert.equal(result.ok, true);
  assert.equal(result.content, content);
  assert.equal(result.source, 'raw');
});

test('全経路失敗: ok:false を返す', async () => {
  const execFileMock = (_cmd, _args, _opts, cb) => {
    cb(Object.assign(new Error('not found'), { code: 128 }), '', 'not found');
  };
  const fetchMock = async (_url, _opts) => failResponse(404);
  const resolveTokenMock = async () => 'token';
  const result = await fetchRulesFile('nonexistent.json', {
    repoPath: '/fake',
    deps: { execFile: execFileMock, fetch: fetchMock, resolveToken: resolveTokenMock },
  });
  assert.equal(result.ok, false);
  assert.ok(typeof result.reason === 'string');
  assert.ok(result.reason.length > 0);
});

test('トークンがエラー文に出ない', async () => {
  // API 呼び出しがエラーを投げたとき、トークン値が reason に含まれないことを確認
  let apiCalled = false;
  const execFileMock = (_cmd, _args, _opts, cb) => {
    cb(Object.assign(new Error('fatal'), { code: 128 }), '', 'fatal');
  };
  const fetchMock = async (url, opts) => {
    if (url.includes('api.github.com')) {
      apiCalled = true;
      // Authorization ヘッダーにトークンが入っていることを確認
      assert.match(opts.headers.Authorization, /^Bearer my-secret-token$/);
      // 生のトークン値を含まずエラー種別だけを reason に出す
      return { ok: false, status: 401, text: async () => '' };
    }
    return { ok: false, status: 404, text: async () => '' };
  };
  const resolveTokenMock = async () => 'my-secret-token';
  const result = await fetchRulesFile('secret.txt', {
    repoPath: '/fake/missing',
    deps: { execFile: execFileMock, fetch: fetchMock, resolveToken: resolveTokenMock },
  });
  assert.equal(result.ok, false);
  assert.equal(apiCalled, true);
  // トークン値そのものが reason に出ていない
  assert.doesNotMatch(result.reason, /my-secret-token/);
});

test('URL 固定: 別ホストへトークンを送らない', async () => {
  const execFileMock = (_cmd, _args, _opts, cb) => {
    cb(Object.assign(new Error('fatal'), { code: 128 }), '', 'fatal');
  };
  const resolveTokenMock = async () => 'should-not-leak';
  const fetchMock = async (url, opts) => {
    // api.github.com 以外には Authorization ヘッダーを付けない
    assert.match(url, /^https:\/\/api\.github\.com\//);
    assert.equal(opts.headers.Authorization, 'Bearer should-not-leak');
    return okResponse('ok');
  };
  const result = await fetchRulesFile('safe.txt', {
    repoPath: '/fake',
    deps: { execFile: execFileMock, fetch: fetchMock, resolveToken: resolveTokenMock },
  });
  assert.equal(result.ok, true);
});

test('作業ツリー無効時: .git がないディレクトリをスキップ', async () => {
  // .git がないディレクトリを渡した場合、execFile を呼ばずに次の経路へ進む
  const execFileMock = (_cmd, _args, _opts, cb) => {
    // API 経路で呼ばれるはず（.git がなければ経路(a)は execFile を呼ばない）
    cb(null, 'from-api', '');
  };
  const fetchMock = async (_url, _opts) => okResponse('from-api');
  const resolveTokenMock = async () => 'token';
  const result = await fetchRulesFile('test.txt', {
    repoPath: os.tmpdir(), // .git がない
    deps: { execFile: execFileMock, fetch: fetchMock, resolveToken: resolveTokenMock },
  });
  assert.equal(result.ok, true);
  assert.equal(result.content, 'from-api');
});

test('repoPath: false で作業ツリーをスキップ', async () => {
  const execFileMock = () => { throw new Error('should not be called'); };
  const fetchMock = async (url, _opts) => {
    if (url.includes('raw.githubusercontent.com')) return okResponse('from-raw');
    return failResponse(404);
  };
  const resolveTokenMock = async () => null; // トークン無し→APIをスキップ
  const result = await fetchRulesFile('test.txt', {
    repoPath: false,
    deps: { execFile: execFileMock, fetch: fetchMock, resolveToken: resolveTokenMock },
  });
  assert.equal(result.ok, true);
  assert.equal(result.content, 'from-raw');
});
const api = 'https://api.github.com/repos/kimkon1011/orgiast-claude-rules';
test('API は固定リポジトリ内のパスだけに認証し、転送を拒否する', async () => {
  const calls = [];
  const options = { repoPath: false, token: 'fixture', deps: { fetch: async (url, init) => {
    calls.push([url, init]);
    return okResponse('body');
  } } };
  for (const name of ['../other', 'a/../../other', 'a\\..\\other', '/other']) {
    assert.equal((await fetchRulesFile(name, options)).ok, false);
  }
  await fetchRulesFile('docs/%2e%2e/a?#.md', { ...options, ref: 'topic/a' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], api + '/contents/docs/%252e%252e/a%3F%23.md?ref=topic%2Fa');
  assert.equal(calls[0][1].redirect, 'error');
});

test('gh 未導入・未ログインでも公開ファイルと ZIP を取得できる', async () => {
  for (const code of ['ENOENT', 1]) {
    const calls = [];
    const deps = {
      env: {},
      execFile: (cmd, args, opts, cb) => cb(Object.assign(Error('unavailable'), { code }), 'ignored'),
      fetch: async (url, init) => {
        calls.push([url, init.headers?.Authorization]);
        return new Response('public');
      },
    };
    assert.equal((await fetchRulesFile('a', { repoPath: false, deps })).source, 'raw');
    assert.equal(String(await fetchRulesZip({ deps })), 'public');
    assert.deepEqual(calls, [
      ['https://raw.githubusercontent.com/kimkon1011/orgiast-claude-rules/main/a', undefined],
      ['https://github.com/kimkon1011/orgiast-claude-rules/archive/refs/heads/main.zip', undefined],
    ]);
  }
});

test('zipball から codeload に移るときは認証を外す', async () => {
  const calls = [];
  const location = 'https://codeload.github.com/example/archive';
  const deps = { fetch: async (url, init) => {
    calls.push([url, init.headers, init.redirect]);
    return calls.length === 1 ? new Response(null, { status: 302, headers: { location } }) : new Response('zip');
  } };
  assert.equal(String(await fetchRulesZip({ token: 'fixture', deps })), 'zip');
  assert.deepEqual(calls, [
    [api + '/zipball/main', { Authorization: 'Bearer fixture', Accept: 'application/vnd.github+json' }, 'manual'],
    [location, undefined, 'error'],
  ]);
});

test('不正転送・例外・認証の反射を戻り値にもログにも出さない', async t => {
  const logs = ['log', 'warn', 'error'].map(key => t.mock.method(console, key, () => {}));
  const token = 'fixture-marker';
  for (const location of ['https://example.org/', 'http://codeload.github.com/', 'https://codeload.github.com.example.org/']) {
    let calls = 0;
    const deps = { fetch: async () => {
      calls++;
      return new Response(null, { status: 302, headers: { location } });
    } };
    await assert.rejects(fetchRulesZip({ token, deps }), /^Error: repo zip download failed$/);
    assert.equal(calls, 1);
  }
  const deps = { fetch: async () => { throw new Error(token); } };
  await assert.rejects(fetchRulesZip({ token, deps }), /^Error: repo zip download failed$/);
  for (const fetch of [deps.fetch, async () => okResponse(token)]) {
    const result = await fetchRulesFile('a', { token, repoPath: false, deps: { fetch } });
    assert.equal(result.ok, false);
    assert.ok(!JSON.stringify(result).includes(token));
  }
  assert.ok(logs.every(log => !log.mock.callCount()));
});

test('PowerShell の Git 引数と ZIP 送信先を固定する', () => {
  const read = name => fs.readFileSync(new URL('../' + name + '.ps1', import.meta.url), 'utf8');
  for (const name of ['nightly-bootstrap', 'fleet-fix-now', 'restore-claude-from-drive', 'onboarding-sync']) {
    const script = read(name);
    assert.doesNotMatch(script, /oauth2\x3a|@github\.com/i);
    assert.match(script, /\$gitAuth = @\(\)\s+if \(Get-Command gh [^\n]+\s+\$gitAuth = @\('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'\)/);
    if (name !== 'onboarding-sync') assert.match(script, /@gitAuth clone .*\$(repoUrl|remote) /);
    if (['nightly-bootstrap', 'fleet-fix-now'].includes(name)) assert.match(script, /@gitAuth -C \$repo fetch (?:--quiet )?origin main/);
    if (['onboarding-sync', 'fleet-fix-now'].includes(name)) {
      assert.ok(script.includes(api + '/zipball/main'));
      assert.match(script, /AllowAutoRedirect = \$false/);
      assert.match(script, /Accept = 'application\/vnd.github\+json'/);
      assert.match(script, /Authority -ne 'codeload.github.com'/);
      assert.doesNotMatch(script, /Invoke-WebRequest .*\$zipUrl.*-Headers/);
    }
  }
});

test('版の照合は gh ログインのみのPCと公開時の両方で動く', async () => {
  for (const loggedIn of [true, false]) {
    const calls = [];
    const tree = await fetchRulesTree(8000, {
      env: {},
      execFile(cmd, args, opts, cb) { cb(loggedIn ? null : Error(), 'fixture\n'); },
      fetch: async (url, init) => {
        calls.push([url, init.headers.Authorization, init.redirect]);
        return okResponse('{"tree":[]}');
      },
    });
    assert.deepEqual(tree, { tree: [] });
    assert.deepEqual(calls, [[api + '/git/trees/main?recursive=1', loggedIn ? 'Bearer fixture' : undefined, 'error']]);
  }
});
