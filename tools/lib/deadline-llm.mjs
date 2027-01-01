import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
const exec = promisify(execFile);
export async function askDeadlineModel(provider, prompt, { home, execImpl = exec, signal } = {}) {
  if (!['gemini','openrouter'].includes(provider)) throw new Error('未許可のプロバイダ');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deadline-llm-'));
  try {
    const file = path.join(dir, 'prompt.txt'); fs.writeFileSync(file, prompt, { mode: 0o600 });
    const args = [fileURLToPath(new URL('../llm-ask.mjs', import.meta.url)), '--provider', provider, '--prefer-provider', '--no-fallback', '--category','extraction','--prompt-file',file,'--per-provider-timeout-ms','45000','--max','8192'];
    // Pin the fallback to a non-Claude model even if llm-ask's defaults change.
    if (provider === 'openrouter') args.push('--model','openai/gpt-oss-120b');
    const { stdout } = await execImpl(process.execPath, args, { encoding: 'utf8', windowsHide: true, signal, timeout: 55000, maxBuffer: 2 * 1024 * 1024, env: { ...process.env, ORGIAST_CALLER: 'deadline-detect.mjs', ORGIAST_HOME: home } });
    return stdout;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
