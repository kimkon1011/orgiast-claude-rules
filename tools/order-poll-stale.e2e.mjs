// Windows 手動実行専用。実機のポーラー本体とログには書き込まない。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { encodeProjectDir } from './lib/order-run-stale.mjs';
import { patchWrapperText } from './order-poll-stale-patch.mjs';

async function main() {
  assert.equal(process.platform, 'win32', 'Windows only');
  const tools = path.join(os.homedir(), '.claude', 'tools');
  const original = path.join(tools, 'order-poll-standard-000.mjs');
  const copy = path.join(tools, 'order-poll-standard-e2etmp.mjs');
  const exe = path.join(os.tmpdir(), 'claude-stale-e2e.exe');
  const home = path.join(os.tmpdir(), 'stale-e2e-home');
  const projects = path.join(home, '.claude', 'projects');
  const cleanup = [];
  try {
    // 既存の同名ファイル・ディレクトリは上書きも削除もしない。
    fs.mkdirSync(home);
    cleanup.push(() => fs.rmSync(home, { recursive: true, force: true }));
    fs.copyFileSync(process.execPath, exe, fs.constants.COPYFILE_EXCL);
    cleanup.push(() => fs.rmSync(exe, { force: true, maxRetries: 5, recursive: true }));
    const child = spawn(exe, ['-e', 'setTimeout(()=>{}, 600000)'], { windowsHide: true, stdio: 'ignore' });
    await once(child, 'spawn');
    cleanup.push(async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    });

    process.env.USERPROFILE = home;
    process.env.ORDER_POLL_PROJECTS_DIR = projects;
    process.env.ORDER_POLL_STALE_MINUTES = '90';
    assert.equal(os.homedir(), home, 'stale-release log must use temporary home');
    const patch = patchWrapperText(fs.readFileSync(original, 'utf8'));
    assert.ok(patch.changed || patch.reason === 'already-patched', patch.reason);
    // 000版の appendLog は USERPROFILE ではなく TOOLS_DIR を使う。
    const isolated = patch.text.replace(/^const LOG_PATH = path\.join\(TOOLS_DIR,.*$/m,
      "const LOG_PATH = path.join(GB_REPORTS, 'e2e-poll.log');");
    assert.ok(isolated !== patch.text, 'cannot redirect poller log');
    fs.writeFileSync(copy, isolated, { flag: 'wx' });
    cleanup.push(() => fs.unlinkSync(copy));
    const { __stalePatchIsRunning: running } = await import(pathToFileURL(copy).href);

    function check(id, recent) {
      const dir = path.join(home, 'gb-reports', 'order-000-' + id);
      const project = path.join(projects, encodeProjectDir(dir));
      fs.mkdirSync(dir, { recursive: true });
      fs.mkdirSync(project, { recursive: true });
      const old = new Date(Date.now() - 7200000);
      for (const name of ['PID.txt', 'LAUNCH.lock']) {
        const file = path.join(dir, name);
        fs.writeFileSync(file, name === 'PID.txt' ? String(child.pid) : '');
        fs.utimesSync(file, old, old);
      }
      const chat = path.join(project, 'session.jsonl');
      fs.writeFileSync(chat, '{}\n');
      if (!recent) fs.utimesSync(chat, old, old);
      const active = running(id);
      const released = fs.existsSync(path.join(dir, 'STALE-RELEASED.json'));
      assert.equal(active, recent, id + ' running');
      assert.equal(released, !recent, id + ' release marker');
      process.kill(child.pid, 0); // 生存確認のみ
      return { id, active, released };
    }
    return [check('E2E-STALE', false), check('E2E-ACTIVE', true)];
  } finally {
    const errors = [];
    for (const remove of cleanup.reverse()) {
      try { await remove(); } catch (error) { errors.push(error.message); }
    }
    if (errors.length) throw new Error(errors.join('\n'));
  }
}

try {
  const cases = await main();
  console.log(JSON.stringify({ ok: true, cases }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
}
