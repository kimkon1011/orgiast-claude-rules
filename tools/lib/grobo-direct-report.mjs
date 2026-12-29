import { getDriveToken } from './drive-auth.mjs';
import { findOrCreateFolder, listFiles, downloadFileContent } from './drive-files.mjs';
import { FOLDERS } from '../hub-push.mjs';
import { normalizePaceHost } from '../claude-pace.mjs';
import { heartbeatState, morningLines } from './grobo-direct-exec-core.mjs';

export function targetDateJst(nowMs) {
  const jst = new Date(nowMs + 9*3600*1000);
  jst.setUTCDate(jst.getUTCDate() - 1);
  return jst.toISOString().slice(0,10);
}

export function expectedHosts(config) {
  const hosts = new Set();
  for (const account of Object.values(config.accounts || {})) {
    for (const pc of account.pcs || []) {
      hosts.add(normalizePaceHost(pc));
    }
  }
  return [...hosts].sort();
}

export function summarizeGroboDirect({ files, expected, date, nowMs }) {
  const hostsMap = new Map();
  const totals = { violations: 0, urgentExempt: 0, launch: 0, readback: 0, staleHosts: 0 };

  for (const file of files) {
    const { host, data } = file;
    let dayData = null;
    if (data.days && Array.isArray(data.days)) {
      dayData = data.days.find(d => d.date === date);
    }

    const summary = dayData?.summary || { total: 0, direct: 0, urgentExempt: 0, violations: 0, launch: 0, readback: 0 };
    const entries = dayData?.entries?.slice(0, 5) || [];

    const hbState = heartbeatState({ heartbeat: data.heartbeat, taskState: null, nowMs });

    const lines = morningLines({
      date,
      pc: host,
      items: dayData?.entries || [],
      heartbeat: data.heartbeat,
      taskState: null,
      nowMs
    });

    hostsMap.set(host, {
      host,
      date,
      summary,
      entries,
      heartbeatLastRun: data.heartbeat?.lastRun || null,
      stale: hbState.stale,
      reason: hbState.reason,
      lines
    });

    totals.violations += summary.violations || 0;
    totals.urgentExempt += summary.urgentExempt || 0;
    totals.launch += summary.launch || 0;
    totals.readback += summary.readback || 0;
    if (hbState.stale) totals.staleHosts++;
  }

  for (const host of expected) {
    if (!hostsMap.has(host)) {
      const lines = [`⚠️ グロボ直接実行の検知が止まっています（${host}・理由: 検知ファイルなし（未導入または停止）)`];
      hostsMap.set(host, {
        host,
        date,
        summary: { total: 0, direct: 0, urgentExempt: 0, violations: 0, launch: 0, readback: 0 },
        entries: [],
        heartbeatLastRun: null,
        stale: true,
        reason: '検知ファイルなし（未導入または停止）',
        lines
      });
      totals.staleHosts++;
    }
  }

  const hosts = [...hostsMap.values()].sort((a, b) => a.host.localeCompare(b.host));
  return { date, hosts, totals };
}

export async function loadGroboDirect({ config, nowMs, hubFolderId = FOLDERS.hub, getToken = getDriveToken, driveFiles = { findOrCreateFolder, listFiles, downloadFileContent } }) {
  try {
    const token = await getToken();
    const folder = await driveFiles.findOrCreateFolder(token, 'claude-pace', hubFolderId);
    const files = await driveFiles.listFiles(token, folder.id);

    const groboFiles = files.filter(f => (f.name || f.title).startsWith('grobo-direct-') && (f.name || f.title).endsWith('.json'));
    const expected = expectedHosts(config);
    const date = targetDateJst(nowMs);

    const loadedFiles = [];

    for (const file of groboFiles) {
      const fileName = file.name || file.title;
      const match = /^grobo-direct-(.+)\.json$/.exec(fileName);
      if (!match) continue;

      const rawHost = match[1];
      const host = normalizePaceHost(rawHost);

      try {
        const content = await driveFiles.downloadFileContent(token, file.id);
        let textContent;
        if (Buffer.isBuffer(content)) {
          textContent = content.toString('utf8').trimStart();
          if (textContent.charCodeAt(0) === 0xFEFF) {
            textContent = textContent.slice(1);
          }
        } else {
          textContent = content;
        }
        const data = JSON.parse(textContent);
        loadedFiles.push({ host, data });
      } catch (e) {
        const parseError = e.message;
        const reason = `JSON解析エラー: ${parseError}`;
        const lines = [`⚠️ グロボ直接実行の検知が止まっています（${host}・理由: ${reason}）`];
        loadedFiles.push({
          host,
          data: {
            schemaVersion: null,
            pc: host,
            updatedAt: null,
            heartbeat: null,
            days: [],
            parseError
          }
        });
      }
    }

    return summarizeGroboDirect({ files: loadedFiles, expected, date, nowMs });
  } catch (error) {
    return {
      date: null,
      hosts: [],
      totals: { violations: 0, urgentExempt: 0, launch: 0, readback: 0, staleHosts: 0 },
      error: error.message
    };
  }
}

export function renderGroboDirect(gd) {
  if (gd.error) {
    return {
      headLine: `⚠️ グロボ直接実行の集計に失敗しました（${gd.error}）`,
      section: ''
    };
  }

  let headLine = '';
  if (gd.totals.violations > 0 || gd.totals.staleHosts > 0) {
    headLine = `⚠️ グロボ直接実行 違反 ${gd.totals.violations}件／検知停止 ${gd.totals.staleHosts}台（詳細は「グロボ直接実行（検知）」）`;
  }

  let section = '## グロボ直接実行（検知）\n\n';
  section += `対象日: ${gd.date}（イベントログからの実測。グロボの自己申告とは独立）\n`;

  if (gd.hosts.length === 0) {
    section += '（検知ファイルなし）\n';
  } else {
    for (const host of gd.hosts) {
      for (const line of host.lines) {
        section += line + '\n';
      }
    }
  }

  section += '\n';
  return { headLine, section };
}

export function insertGroboDirect(markdown, gd) {
  const { headLine, section } = renderGroboDirect(gd);
  const parts = markdown.split('\n');
  const titleLine = parts[0];
  const rest = parts.slice(1).join('\n');

  let inserted = titleLine + '\n';
  if (headLine) {
    inserted += headLine + '\n\n';
  }
  inserted += section + rest;

  return inserted;
}
