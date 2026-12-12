#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDriveToken, driveApi } from './lib/drive-auth.mjs';
import { addItem } from './kim-inbox.mjs';
import { parseIncidentList, checkCoverage } from './lib/incident-coverage.mjs';
import { isEntry } from './is-entry.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CONFIG = path.join(ROOT, 'config', 'incident-coverage.json');
const sharedReports = 'G:\\.shortcut-targets-by-id\\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\\gb-reports';

export function defaultStatusPath({ home = os.homedir(), hostname = os.hostname() } = {}) {
  const reports = fs.existsSync(sharedReports) ? sharedReports : path.join(home, 'gb-reports');
  return path.join(reports, 'incident-coverage', `status-${hostname}.md`);
}

export async function readDriveIncident(config, { getToken = getDriveToken, api = driveApi } = {}) {
  const token = await getToken({ impersonate: 'seisaku-team@orgiast.jp' });
  const id = config.source.driveFileId;
  const metadata = await (await api(token, `https://www.googleapis.com/drive/v3/files/${id}?fields=modifiedTime`)).json();
  const response = await api(token, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
  return { text: await response.text(), modifiedTime: metadata.modifiedTime };
}

function render(result, { now, source, warnings = [] } = {}) {
  const lines = [`# 事故リスト再発防止 接続状況`, '', `計測時刻: ${now.toISOString()}`, `取得元: ${source}`, '',
    `件数: covered ${result.counts.covered} / pending ${result.counts.pending} / overdue ${result.counts.overdue} / uncovered ${result.counts.uncovered} / broken ${result.counts.broken} / orphan ${result.counts.orphan}`,
    '', '| 番号 | ラベル | 状態 | 根拠 |', '|---:|---|---|---|'];
  for (const row of result.rows) lines.push(`| ${row.no} | ${row.label.replace(/\|/g, '\\|')} | ${row.status} | ${row.evidence.join('、').replace(/\|/g, '\\|')} |`);
  if (warnings.length) lines.push('', '警告:', ...warnings.map(x => `- ${x}`));
  return `${lines.join('\n')}\n`;
}

function renderUnmeasured(now, reason) {
  return `# 事故リスト再発防止 接続状況\n\n計測時刻: ${now.toISOString()}\n\n未計測（${String(reason).replace(/[\r\n]+/g, ' ')}）\n`;
}

export async function main(args = process.argv.slice(2), deps = {}) {
  const value = flag => args[args.indexOf(flag) + 1];
  const now = deps.now ? new Date(deps.now) : new Date();
  const statusPath = value('--status-out') || defaultStatusPath({ home: deps.home, hostname: deps.hostname });
  const writeStatus = text => { fs.mkdirSync(path.dirname(statusPath), { recursive: true }); fs.writeFileSync(statusPath, text); };
  try {
    const config = deps.coverage || JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
    let input;
    if (args.includes('--list')) {
      const filename = value('--list');
      if (!filename) throw new Error('--list にファイルを指定してください');
      input = { text: fs.readFileSync(filename, 'utf8'), modifiedTime: fs.statSync(filename).mtime, source: filename };
    } else if (args.includes('--drive')) {
      const loaded = await (deps.readDrive || readDriveIncident)(config);
      input = { ...loaded, source: config.source.name };
    } else throw new Error('--list <file> または --drive を指定してください');
    const list = parseIncidentList(input.text);
    const result = checkCoverage({ list, coverage: config, repoRoot: deps.repoRoot || ROOT, now, listModifiedTime: input.modifiedTime });
    writeStatus(render(result, { now, source: input.source, warnings: list.warnings }));
    if (args.includes('--inbox')) {
      const enqueue = deps.addInbox || (async row => addItem(deps.home || process.env.ORGIAST_HOME || os.homedir(), {
        kind: 'info', forceKind: true, source: 'incident-coverage', dedupeKey: `incident-coverage:${row.no}`,
        text: `事故リスト ${row.no} 番の再発防止が期限を過ぎても未接続（${row.orders.map(x => x.id).filter(Boolean).join('、') || '指示IDなし'}）。担当へ再依頼する／期限を延ばす、のどちらか`,
      }));
      for (const row of result.rows.filter(x => x.status === 'overdue')) await enqueue(row, { dedupeKey: `incident-coverage:${row.no}` });
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    writeStatus(renderUnmeasured(now, error.message));
    return 2;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await main();
