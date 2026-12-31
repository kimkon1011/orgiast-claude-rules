import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readLlmState } from './llm-state.mjs';

const lib = pathToFileURL(path.join(import.meta.dirname, 'llm-state.mjs')).href;

// 2026-12-25 作業用019: 別のプロセスが状態ファイルを開いている一瞬に rename が EPERM になり、llm-ask が落ちた。
// 読む側がファイルを 0.4 秒開いたままにしている間に、別のプロセスから更新する。
// Windows では最初の rename が EPERM になるので、待ってやり直せていなければこのテストは落ちる。
test('別のプロセスが状態ファイルを開いている間に更新しても、開放を待って書き込める', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'llm-state-')), 'state.json');
  fs.writeFileSync(file, '{"n":1}\n');
  const script = `const { updateLlmState } = await import(${JSON.stringify(lib)});
updateLlmState(${JSON.stringify(file)}, state => { state.n += 1; });`;
  const fd = fs.openSync(file, 'r');
  const close = setTimeout(() => fs.closeSync(fd), 400);
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', chunk => { stderr += chunk; });
      child.on('close', code => (code === 0 ? resolve() : reject(new Error(stderr || `exit ${code}`))));
    });
  } finally {
    clearTimeout(close);
    try { fs.closeSync(fd); } catch {}
  }
  assert.equal(readLlmState(file).n, 2);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['state.json']);
});
