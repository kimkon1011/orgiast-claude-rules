import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PROMPT_FILE = fileURLToPath(new URL('./premise-check-prompt.txt', import.meta.url));
const SHARED_REPORTS = 'G:\\.shortcut-targets-by-id\\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\\gb-reports';
export const PROMPT = fs.readFileSync(PROMPT_FILE, 'utf8').replace(/^\uFEFF/, '').trim();

const jstTime = value => new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(value));

export function formatThread(messages, { now = new Date(), maxMessages = 60, maxHours = 36 } = {}) {
  const cutoff = new Date(now).getTime() - maxHours * 3_600_000;
  return [...(messages || [])]
    .filter(message => Number.isFinite(Date.parse(message?.at)) && Date.parse(message.at) >= cutoff && Date.parse(message.at) <= new Date(now).getTime())
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-maxMessages)
    .map(message => {
      const attachments = (message.attachments || []).map(item => {
        const label = item.caption || item.fileName || '';
        return `[写真${label ? `: ${label}` : ''}]`;
      }).join(' ');
      return `${jstTime(message.at)} ${message.sender || '不明'}: ${message.text || ''}${attachments ? ` ${attachments}` : ''}`;
    }).join('\n');
}

export function buildPrompt({ action, threadText, extraSources = [] }) {
  const primary = typeof threadText === 'object' && threadText !== null
    ? `${threadText.title || '対象スレッド'}の直近:\n${threadText.text || ''}`
    : `対象スレッドの直近:\n${threadText || ''}`;
  const extras = extraSources.map((source, index) => {
    if (typeof source === 'string') return `追加情報${index + 1}:\n${source}`;
    return `${source.title || `追加情報${index + 1}`}の直近:\n${source.text || ''}`;
  });
  return `【実行しようとしている行動】\n${action}\n\n【最新の一次情報】\n${[primary, ...extras].join('\n\n')}`;
}

export function parseVerdict(stdout) {
  const text = String(stdout ?? '');
  const candidates = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    let depth = 0, quoted = false, escaped = false;
    for (let j = i; j < text.length; j++) {
      const char = text[j];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') quoted = false;
      } else if (char === '"') quoted = true;
      else if (char === '{') depth++;
      else if (char === '}' && --depth === 0) { candidates.push(text.slice(i, j + 1)); break; }
    }
  }
  for (const candidate of candidates.reverse()) {
    try {
      const parsed = JSON.parse(candidate);
      if (!['PASS', 'STOP'].includes(parsed.verdict)) continue;
      return { verdict: parsed.verdict, reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
        instead: typeof parsed.instead === 'string' ? parsed.instead : undefined };
    } catch { /* 次のJSON候補を試す */ }
  }
  return { verdict: 'UNKNOWN' };
}

export function createPremiseJudge({ execute = promisify(execFile), timeoutMs = 60_000 } = {}) {
  return async (provider, systemPrompt, userPrompt) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'premise-check-'));
    const file = path.join(dir, 'prompt.txt');
    try {
      fs.writeFileSync(file, userPrompt, { mode: 0o600 });
      const bodyHash = crypto.createHash('sha256').update(String(userPrompt)).digest('hex').slice(0, 12);
      const { stdout } = await execute(process.execPath, [path.join(ROOT, 'tools', 'llm-ask.mjs'), '--provider', provider,
        '--category', 'general', '--system', systemPrompt, '--prompt-file', file, '--max', '4000', '--no-fallback'], {
        timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024,
        env: { ...process.env, ORGIAST_CALLER: 'premise-check.mjs', ORGIAST_JOB: 'premise-check',
          ORGIAST_JOB_RUN: `premise-check:${bodyHash}:${Date.now()}` },
      });
      return stdout.trim();
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
}

export async function checkPremise({ action, messages, threadText, extraSources = [], providers = ['deepseek', 'kimi'], judge = createPremiseJudge(), now = new Date(), prompt: customPrompt }) {
  const prompt = buildPrompt({ action, threadText: threadText ?? formatThread(messages, { now }), extraSources });
  const systemPrompt = customPrompt || PROMPT;
  const settled = await Promise.all(providers.map(async provider => {
    try { return { provider, ...parseVerdict(await judge(provider, systemPrompt, prompt)) }; }
    catch { return { provider, verdict: 'UNKNOWN' }; }
  }));
  const known = settled.filter(result => result.verdict !== 'UNKNOWN');
  const stops = known.filter(result => result.verdict === 'STOP').length;
  let decision = 'pass', warned = false, unmeasured = false;
  if (known.length === 0) unmeasured = true;
  else if (known.length < providers.length) {
    if (stops) decision = 'warn';
    else warned = true;
  } else if (stops === providers.length) decision = 'stop';
  else if (stops) warned = true;
  return { decision, warned, unmeasured, results: settled, promptSha256: crypto.createHash('sha256').update(prompt).digest('hex') };
}

export function premiseMode(env = process.env) {
  const mode = String(env.PREMISE_GATE || 'block').toLowerCase();
  return ['off', 'warn', 'block'].includes(mode) ? mode : 'block';
}

export function premiseLogPath({ env = process.env, home = os.homedir(), hostname = os.hostname() } = {}) {
  if (env.PREMISE_LOG_DIR) return path.join(env.PREMISE_LOG_DIR, `log-${hostname}.jsonl`);
  if (env.NODE_TEST_CONTEXT) return path.join(os.tmpdir(), 'premise-check-test', `log-${hostname}.jsonl`);
  const root = fs.existsSync(SHARED_REPORTS) ? SHARED_REPORTS : path.join(home, 'gb-reports');
  return path.join(root, 'premise-check', `log-${hostname}.jsonl`);
}

export function recordPremise(result, { entry, chatID, text, rechecked = '', now = new Date(), env = process.env, home, hostname } = {}) {
  const row = { at: new Date(now).toISOString(), entry, chatID, decision: result.decision,
    verdicts: result.results.map(item => ({ provider: item.provider, verdict: item.verdict })),
    textSha256: crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 12), rechecked };
  const file = premiseLogPath({ env, home, hostname });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(row)}\n`, 'utf8');
  return row;
}

export function normalizeBeeperMessages(response) {
  return (response?.items || response || []).map(message => ({
    at: message.timestamp || message.createdAt || message.created_at,
    sender: message.senderName || message.sender?.name || message.senderID || (message.isSender ? '自分' : '相手'),
    text: message.text || message.body || '',
    attachments: (message.attachments || []).map(item => ({ caption: item.caption, fileName: item.fileName || item.name, mimeType: item.mimeType || item.type })),
  }));
}

export async function runPremiseGate({ action, chatID, messages, sources = [], routesConfig = {}, rechecked = '', entry,
  env = process.env, home, judge, providers, now = new Date(), logger = recordPremise, retrievalFailed = false } = {}) {
  if (premiseMode(env) === 'off' || !String(action || '').trim() || routesConfig.aiChats?.includes(chatID)) return { skipped: true, decision: 'pass' };
  if (String(rechecked).trim().length >= 10) {
    const result = { decision: 'pass', warned: false, unmeasured: false, results: [], promptSha256: '' };
    logger(result, { entry, chatID, text: action, rechecked: String(rechecked).trim(), now, env, home });
    return { ...result, rechecked: true };
  }
  if (retrievalFailed) {
    const names = providers || ['deepseek', 'kimi'];
    const result = { decision: 'pass', warned: false, unmeasured: true,
      results: names.map(provider => ({ provider, verdict: 'UNKNOWN' })), promptSha256: '' };
    logger(result, { entry, chatID, text: action, rechecked: '', now, env, home });
    return result;
  }
  const result = await checkPremise({ action, messages, extraSources: sources, judge, providers, now });
  logger(result, { entry, chatID, text: action, rechecked: '', now, env, home });
  return result;
}

export function premiseStopMessage(result) {
  const lines = ['前提照合で停止（2社一致）'];
  for (const item of result.results) {
    lines.push(`${item.provider}: ${item.reason || '理由なし'}`);
    if (item.instead) lines.push(`代わりに: ${item.instead}`);
  }
  lines.push('スレッドを読み直して前提を書き直したうえで送るなら --premise-rechecked "<理由>"');
  return lines.join('\n');
}
