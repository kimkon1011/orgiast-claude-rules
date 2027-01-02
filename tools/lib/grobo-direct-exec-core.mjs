import { classifyCommand } from '../grobo-direct-check.mjs';

const TIMING_MARK = '__cursor' + 'TimingStart';

export function assembleEvents(events) {
  const grouped = {};
  for (const e of events) {
    if (!grouped[e.scriptBlockId]) grouped[e.scriptBlockId] = [];
    grouped[e.scriptBlockId].push(e);
  }
  const result = [];
  for (const id in grouped) {
    const group = grouped[id].sort((a, b) => a.messageNumber - b.messageNumber);
    const text = group.map(e => e.text).join('');
    const time = group[0].timeCreated;
    result.push({ time, scriptBlockId: id, text });
  }
  return result.sort((a, b) => new Date(a.time) - new Date(b.time));
}

export function extractCommand(text) {
  if (!text.includes(TIMING_MARK) || !text.includes('$__cursorCommand = {')) return null;
  const startMarker = '$__cursorCommand = {';
  const startIndex = text.indexOf(startMarker);
  if (startIndex === -1) return null;
  const commandStart = text.indexOf('\n', startIndex) + 1;
  if (commandStart === 0) return '(本体不明)';
  const endPattern = '\n}\r?\n$__cursorBrokenQuote';
  const endIndex = text.search(endPattern);
  if (endIndex !== -1) return text.slice(commandStart, endIndex);
  const lines = text.slice(commandStart).split(/\r?\n/);
  const soloBraceIndex = lines.findIndex(line => line.trim() === '}');
  if (soloBraceIndex !== -1) return lines.slice(0, soloBraceIndex).join('\n');
  return '(本体不明)';
}

export function mask(s) {
  let masked = s.split(/\r?\n/).map(line => {
    if (line.includes('Set-Item') && line.includes('Env:')) return '[ENV-MASKED]';
    return line;
  }).join('\n');

  masked = masked.replace(/FromBase64String\('[^']+'\)/g, 'FromBase64String(\'[MASK]\')');
  masked = masked.replace(/(password|passwd|pwd|token|secret|api[_-]?key|apikey|otp|code)\s*([:=])\s*(?:"[^"]*"|'[^']*'|[^"';,\s]+)/gi,
    (match, key, sep) => `${key}${sep}[MASK]`);
  masked = masked.replace(/-(Password|Token|ApiKey|Secret|Otp)\s+(?:"[^"]*"|'[^']*'|[^"';,\s]+)/gi,
    (match, arg) => `-${arg} [MASK]`);
  masked = masked.replace(/[A-Za-z0-9+/=_-]{40,}/g, '[MASK]');
  masked = masked.replace(/\b(?:\d[ -]?){12,18}\d\b/g, '[MASK]');
  return masked;
}

// 引用符内の ; は文の区切りにせず、パイプやコメントを含む行は残す。
/** PowerShell の環境設定文（エンコーディング・エラー制御など）。classify と firstLine で共用。 */
export const setupStatementRe = /^(?:\[Console\]\s*::\s*OutputEncoding|\$(?:OutputEncoding|ErrorActionPreference|ProgressPreference))\s*=(?:[^;'"|#`]|'[^']*'|"(?:[^`"]|`.)*"|`.)+(?:;\s*|$)/i;

export function firstLine(cmd) {
  let fallback = '';
  let first = '';
  for (const line of cmd.split(/\r?\n/)) {
    first = line.trim();
    if (!first) continue;
    fallback ||= first;
    let setup;
    while ((setup = setupStatementRe.exec(first))) {
      first = first.slice(setup[0].length);
    }
    if (first) break;
  }
  const masked = mask(first || fallback);
  return masked.length > 200 ? masked.slice(0, 200) + '…' : masked;
}

export function classify(cmd) {
  const lines = cmd.split(/\r?\n/).map(l => l.trim()).filter(l => l);
  if (lines.length === 0) return 'direct';
  // 環境設定文（エンコーディング・エラー制御など）を除いた実コマンド行だけを評価する。
  // 設定文だけなら違反ではなく「setup」としてカウントしない。
  const nonSetupLines = lines.filter(l => !setupStatementRe.test(l));
  if (nonSetupLines.length === 0) return 'setup';
  if (nonSetupLines.length >= 2) return 'direct';
  const line = nonSetupLines[0];
  // 4104 で分かるのは Grok Bot まで。専用ボットへの限定は依頼先で行う。
  // 不正な末尾を従来の部分一致（例: |cat REPORT.md）に通さない。
  if (/^node[ \t]+tools[\\/]claude-code-recover\.mjs/i.test(line)) {
    return /^node[ \t]+tools[\\/]claude-code-recover\.mjs(?:[ \t]+(?:--json|--diagnose-only|--stalled-minutes(?:=|[ \t]+)[0-9]+))*$/.test(line)
      ? 'recovery' : 'direct';
  }
  if (classifyCommand(line)) {
    const lower = line.toLowerCase();
    if (lower.includes('claude -p') || lower.includes('claude.exe -p') || lower.includes('claude.cmd -p') || lower.includes('run-cc')) {
      return 'launch';
    }
    return 'readback';
  }
  return 'direct';
}

export function isUrgentExempt(item, approvals) {
  const itemTime = Date.parse(item.time);
  return approvals.some(approval => {
    if (approval.approvedBy !== 'kim') return false;
    if (typeof approval.kimQuote !== 'string' || !approval.kimQuote.includes('急ぎ')) return false;
    if (typeof approval.source !== 'string' || !approval.source) return false;
    const from = Date.parse(approval.from);
    const to = Date.parse(approval.to);
    if (to - from <= 0 || to - from > 60 * 60 * 1000) return false;
    return from <= itemTime && itemTime <= to;
  });
}

export function parseApprovalsJsonl(text) {
  const lines = text.trim().replace(/^\uFEFF/, '').split(/\r?\n/);
  const result = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      result.push(JSON.parse(line));
    } catch {}
  }
  return result;
}

export function detectSource(text) {
  if (
    /Env:SAND_(DATA_ROOT|CLIENT_APP_VERSION|PACKAGED|LOCAL_EXEC_GENERATION)/.test(text) ||
    /Grok Bot/i.test(text) ||
    /\.grokbot/i.test(text)
  ) {
    return 'grokbot';
  }
  return 'other';
}

export function countOtherSources(blocks) {
  let count = 0;
  for (const block of blocks) {
    const cmd = extractCommand(block.text);
    if (cmd !== null && detectSource(block.text) === 'other') {
      count++;
    }
  }
  return count;
}

export function buildItems(blocks, { pc, approvals = [] }) {
  const seen = new Set();
  const items = [];
  for (const block of blocks) {
    if (detectSource(block.text) !== 'grokbot') continue;
    const cmd = extractCommand(block.text);
    if (cmd === null) continue;
    const item = {
      ts: block.time,
      pc,
      kind: classify(cmd),
      exempt: (classify(cmd) === 'direct' && isUrgentExempt({ time: block.time }, approvals)) ? 'urgent' : null,
      first: firstLine(cmd),
      command: mask(cmd).slice(0, 2000)
    };
    const key = `${item.ts.slice(0, 16)}|${item.command}`;
    if (!seen.has(key)) {
      seen.add(key);
      items.push(item);
    }
  }
  return items;
}

export function summarize(items) {
  let total = 0, direct = 0, urgentExempt = 0, launch = 0, readback = 0;
  for (const item of items) {
    total++;
    if (item.kind === 'direct') direct++;
    if (item.exempt === 'urgent') urgentExempt++;
    if (item.kind === 'launch') launch++;
    if (item.kind === 'readback') readback++;
  }
  return { total, direct, urgentExempt, violations: direct - urgentExempt, launch, readback };
}

export function jstDate(iso) {
  const d = new Date(iso);
  d.setUTCHours(d.getUTCHours() + 9);
  return d.toISOString().slice(0, 10);
}

export function jstHm(iso) {
  const d = new Date(iso);
  d.setUTCHours(d.getUTCHours() + 9);
  return d.toISOString().slice(11, 16);
}

export function heartbeatState({ heartbeat, taskState, nowMs }) {
  const reasons = [];
  if (!heartbeat) {
    reasons.push('heartbeat なし');
  } else {
    if (heartbeat.ok !== true) reasons.push('前回の実行が失敗');
    if (nowMs - Date.parse(heartbeat.lastRun) > 26 * 60 * 60 * 1000) {
      const lastRun = new Date(heartbeat.lastRun).toISOString();
      reasons.push(`最終実行が26時間より前（${lastRun}）`);
    }
  }
  if (taskState === 'Missing') reasons.push('タスク未登録');
  if (taskState === 'Disabled') reasons.push('タスク無効');
  return { stale: reasons.length > 0, reason: reasons.join(' / ') };
}

export function morningLines({ date, pc, items, heartbeat, taskState, nowMs }) {
  const lines = [];
  const hs = heartbeatState({ heartbeat, taskState, nowMs });
  if (hs.stale) {
    lines.push(`⚠️ グロボ直接実行の検知が止まっています（${pc}・理由: ${hs.reason}）`);
  }

  const s = summarize(items);
  const violationsExist = s.violations > 0;
  const urgentOnly = s.violations === 0 && s.urgentExempt > 0;
  const allZero = s.violations === 0 && s.urgentExempt === 0;

  if (violationsExist) {
    lines.push(`⚠️ グロボ直接実行 ${pc} ${date}: 違反 ${s.violations}件（例外(急ぎ) ${s.urgentExempt}件）`);
    const violators = items.filter(i => i.kind === 'direct' && i.exempt === null).slice(0, 5);
    for (const v of violators) {
      lines.push(`  - ${jstHm(v.ts)} ${v.first}`);
    }
    if (s.urgentExempt > 0) {
      const urgents = items.filter(i => i.exempt === 'urgent').slice(0, 5);
      for (const u of urgents) {
        lines.push(`  - 例外(急ぎ) ${jstHm(u.ts)} ${u.first}`);
      }
    }
  } else if (urgentOnly) {
    lines.push(`グロボ直接実行 ${pc} ${date}: 違反 0件／例外(急ぎ) ${s.urgentExempt}件`);
    const urgents = items.filter(i => i.exempt === 'urgent').slice(0, 5);
    for (const u of urgents) {
      lines.push(`  - 例外(急ぎ) ${jstHm(u.ts)} ${u.first}`);
    }
  } else if (allZero) {
    const status = hs.stale ? '未確認（検知停止中のため0件とは言えない）' : '0件';
    lines.push(`グロボ直接実行 ${pc} ${date}: ${status}`);
  }

  return lines;
}
