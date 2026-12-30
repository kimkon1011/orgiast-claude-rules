import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { run } from './orphan-gate-audit.mjs';

function check(files, allow = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orphan-gate-'));
  for (const [file, body] of Object.entries({
    ...files, 'config/orphan-gate-allow.json': JSON.stringify({ allow }),
  })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  let report;
  const code = run(root, true, output => { report = JSON.parse(output); });
  return { code, ...report };
}

test('manifest のコマンドとポリシー名を接続済みに数える', () => {
  assert.deepEqual(check({
    'tools/live-check.mjs': '',
    'tools/policy-gate.mjs': '',
    'tools/hook-dispatch-manifest.json': '{"command":"node tools/live-check.mjs"}',
    'config/gate-keep-deny.json': '{"keepDeny":["policy-gate"]}',
  }), { code: 0, total: 2, wired: 2, wiredDetails: [
    { file: 'tools/live-check.mjs', via: 'reference:tools/hook-dispatch-manifest.json' },
    { file: 'tools/policy-gate.mjs', via: 'reference:config/gate-keep-deny.json' },
  ], orphan: [] });
});

const file = 'tools/lib/lost-gate.mjs';
test('参照なしは終了コード2', () => {
  assert.deepEqual(check({ [file]: '' }), {
    code: 2, total: 1, wired: 0, wiredDetails: [], orphan: [{ file, referencedOnlyBy: [] }],
  });
});

test('テスト・資料・fixture だけの参照元を報告し、検査の数には含めない', () => {
  const refs = ['docs/example.md', 'tools/fixtures/demo.mjs', 'tools/lost-gate.test.mjs'];
  const fixtureImport = path.posix.relative(path.posix.dirname(refs[1]), file);
  assert.deepEqual(check({
    [file]: '',
    [refs[0]]: file,
    [refs[1]]: `import '${fixtureImport}';`,
    [refs[2]]: "import './lib/lost-gate.mjs';",
    'tools/test-fake-check.mjs': '',
  }), { code: 2, total: 1, wired: 0, wiredDetails: [], orphan: [{ file, referencedOnlyBy: refs }] });
});

const cli = 'tools/lost-gate.mjs';
const pair = { [cli]: "import './lib/lost-gate.mjs';", [file]: '' };

test('manifest から接続された lib を import する同名 CLI は接続済み', () => {
  const result = check({
    ...pair,
    'tools/hook-dispatch-manifest.json': JSON.stringify({ command: `node ${file}` }),
  });
  assert.equal(result.code, 0);
  assert.equal(result.wired, 2);
  assert.deepEqual(result.orphan, []);
  assert.equal(result.wiredDetails.find(item => item.file === cli).via, `via-lib:${file}`);
});

test('同名 CLI からの import しかない場合は両方を未接続として報告する', () => {
  const result = check(pair);
  assert.equal(result.code, 2);
  assert.equal(result.wired, 0);
  assert.deepEqual(result.orphan, [
    { file, referencedOnlyBy: [cli] },
    { file: cli, referencedOnlyBy: [] },
  ]);
});

test('理由付きの許可は報告に残して終了コード0', () => {
  const allow = [{ file, reason: '手動確認用' }];
  assert.equal(check({ [file]: '' }, allow).code, 0);
  assert.equal(check({ [file]: '' }, allow).orphan.length, 1);
  assert.equal(check({ [file]: '', 'tools/new-check.mjs': '' }, allow).code, 2);
});

test('空白・空文字・理由なしは許可しない', () => {
  for (const reason of ['', '  ', undefined]) {
    assert.equal(check({ [file]: '' }, [{ file, reason }]).code, 2);
  }
});

test('相対 import は同名ファイルを区別し、テストやコメントで接続扱いにしない', () => {
  const result = check({
    [file]: '',
    'tools/lost-gate.mjs': '',
    'src/app.mjs': "import { run } from '../tools/lib/lost-gate.mjs';\n// import '../tools/lost-gate.mjs';",
    'tools/lib/helper.mjs': "import './lost-gate.mjs';",
    'tools/lost.test.mjs': "import './lost-gate.mjs';",
  });
  assert.deepEqual(result.orphan, [{ file: 'tools/lost-gate.mjs', referencedOnlyBy: ['tools/lost.test.mjs'] }]);
});

test('登録処理から1段先の起動と workflow、動的 import を拾う', () => {
  const result = check({
    'tools/register-all.mjs': "import './lib/register.mjs';",
    'tools/lib/register.mjs': "const script = 'tools/job-check.mjs';",
    'tools/job-check.mjs': '',
    '.github/workflows/a.yml': 'run: node tools/ci-gate.mjs',
    'tools/ci-gate.mjs': '',
    'src/main.mjs': "await import('../tools/lib/lost-gate.mjs');",
    [file]: '',
  });
  assert.equal(result.wired, 3);
});
