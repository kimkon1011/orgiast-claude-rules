import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseEnvText } from '../env-kv.mjs';

const fields = ['ticketId', 'revision', 'bodyHash', 'text', 'approvedAt'];

export async function fetchDeskApprovals({ env = process.env, home, fetch = globalThis.fetch, timeoutMs = 8000, io = fs } = {}) {
  home ||= env.ORGIAST_HOME || os.homedir();
  function read(name) {
    try { return parseEnvText(io.readFileSync(path.join(home, '.claude', name), 'utf8')); }
    catch { return {}; }
  }
  const runner = read('telegram-desk-runner.env');
  const desk = read('telegram-desk.env');
  const url = runner.WORKER_URL || desk.WORKER_URL;
  const secret = runner.RUNNER_SECRET || desk.RUNNER_SECRET || runner.WORKER_SECRET || desk.WORKER_SECRET;
  if (!/^https:\/\/[^\s/?#@\\]+(?:\/[^\s?#\\]*)?$/.test(url) || !URL.canParse(url) ||
      !new URL(url).pathname.endsWith('/api/worker') || !secret || !/^[!-~]+$/.test(secret)) {
    throw new Error('受付の接続先または鍵が未設定です');
  }

  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error()); }, timeoutMs);
  });
  let status;
  try {
    const response = await Promise.race([timeout, fetch(url, {
      method: 'POST', redirect: 'error', signal: controller.signal,
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'sendApprovals' }),
    })]);
    status = response.status;
    if (status !== 200) throw new Error();
    const { approvals } = await Promise.race([timeout, response.json()]);
    if (!Array.isArray(approvals) || approvals.length > 50 ||
        !approvals.every(card => fields.every(key => typeof card?.[key] === 'string'))) throw new Error();
    return { approvals: approvals.map(card => Object.fromEntries(fields.map(key => [key, card[key]]))) };
  } catch {
    if (controller.signal.aborted) throw new Error('受付の応答がタイムアウトしました');
    throw new Error('受付の承認を取得できません' + (Number.isInteger(status) ? ` (HTTP ${status})` : ''));
  } finally { clearTimeout(timer); }
}
