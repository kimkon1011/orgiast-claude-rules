import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolve } from 'node:path';
import { prepareCopy, executable } from './telegram-desk-runner-start.mjs';

test('配布版の全ハッシュを起動時の入口で検証し、復旧と停止一覧を含む', () => {
  const files = prepareCopy(fs,resolve(import.meta.dirname,'../telegram-desk-runner'));
  assert.match(files.get('runner/cmds.mjs').data.toString(), /claude-code-recover\.mjs/);
  assert.match(files.get('runner/cmd.mjs').data.toString(), /showStalls/);
});

test('executable npm 版だけがある場合に見つかる', () => {
  const home = 'C:\\Users\\user';
  const npmDir = path.join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const pathDir = 'C:\\Users\\user\\AppData\\Roaming\\npm';
  const npmPath = path.join(pathDir, npmDir);
  const io = {
    statSync(p, { throwIfNoEntry }) {
      if (p === npmPath) return { isFile: () => true };
      return undefined;
    }
  };
  assert.equal(executable(io, home, { PATH: pathDir }), npmPath);
});

test('executable 従来の場所にもある場合は従来の場所を優先', () => {
  const home = 'C:\\Users\\user';
  const npmDir = path.join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const pathDir = 'C:\\Users\\user\\AppData\\Roaming\\npm';
  const conventional = path.join(pathDir, 'claude.exe');
  const npmPath = path.join(pathDir, npmDir);
  const io = {
    statSync(p, { throwIfNoEntry }) {
      if (p === conventional || p === npmPath) return { isFile: () => true };
      return undefined;
    }
  };
  assert.equal(executable(io, home, { PATH: pathDir }), conventional);
});

test('executable どこにも無ければ undefined', () => {
  const io = {
    statSync() { return undefined; }
  };
  assert.equal(executable(io, '/home/user', { PATH: '/usr/local/bin' }), undefined);
});
