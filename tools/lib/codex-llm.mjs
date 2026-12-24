import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveNativeCodex } from './codex-native.mjs';

export function hasImageInput(messages) {
  return messages?.some(message => Array.isArray(message.content) && message.content.some(part => ['image_url', 'input_image', 'image'].includes(part.type))) || false;
}

export async function runCodex({ messages, timeoutMs = 120000, spawnImpl = spawn, platform = process.platform, env = process.env, existsImpl = fs.existsSync }) {
  if (!messages?.length || hasImageInput(messages)) throw new Error('Codex requires text messages');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-llm-'));
  const output = path.join(dir, 'last-message.txt');
  const prompt = messages.map(m => `${m.role}: ${typeof m.content === 'string' ? m.content : (m.content || []).map(p => p.text || '').join('\n')}`).join('\n\n');
  try {
    await new Promise((resolve, reject) => {
      let child, timer;
      const finish = error => { clearTimeout(timer); error ? reject(error) : resolve(); };
      try {
        const { command, prefixArgs } = resolveNativeCodex({ platform, env, existsImpl });
        child = spawnImpl(command, [...prefixArgs, 'exec', '--skip-git-repo-check', '-s', 'read-only', '--output-last-message', output, '-'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
        timer = setTimeout(() => { child.kill('SIGKILL'); const error = new Error('Codex timeout'); error.code = 'PROVIDER_TIMEOUT'; finish(error); }, timeoutMs);
        child.once('error', finish);
        child.once('close', code => finish(code === 0 ? null : new Error(`Codex exited ${code}`)));
        child.stdin.on('error', finish);
        child.stdin.end(prompt);
      } catch (error) { finish(error); }
    });
    const text = fs.readFileSync(output, 'utf8').trim();
    if (!text) throw new Error('Codex returned an empty final message');
    return new Response(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: {} }));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
