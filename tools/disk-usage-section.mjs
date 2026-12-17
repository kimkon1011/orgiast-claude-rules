import { spawnSync } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, parse } from 'node:path';
import { isEntry } from './is-entry.mjs';

const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const WARNING_FREE_GB = 20;
const BYTES_PER_GB = 1024 ** 3;

function formatNumber(value) {
  return Number(value).toFixed(1);
}

function formatLocalTime(date) {
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}/${values.month}/${values.day} ${values.hour}:${values.minute}`;
}

export function formatUsageDiskMarkdown(markdown, now = new Date()) {
  const body = String(markdown).replace(/^## ディスク空き容量(?:\r?\n|$)/, '').trimStart();
  return `## ディスク空き容量 ${formatLocalTime(now)} JST\n\n${body}`.trimEnd() + '\n';
}

export function mergeDiskSection(content, diskSection) {
  const headingRegex = /^## ディスク空き容量.*$/m;
  const match = headingRegex.exec(content);
  if (match) {
    content = content.slice(0, match.index).trimEnd();
  } else {
    content = content.trimEnd();
  }
  if (!content) {
    return `${String(diskSection).trimEnd()}\n`;
  }
  return `${content}\n\n${String(diskSection).trimEnd()}\n`;
}

export function appendUsageReport(outputPath, section) {
  let content = '';
  try {
    content = readFileSync(outputPath, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  mkdirSync(parse(outputPath).dir, { recursive: true });
  writeFileSync(outputPath, mergeDiskSection(content, section), 'utf8');
}

export function sortAndLimitTopFolders(top, limit = 10) {
  return [...top]
    .filter((item) => item && typeof item.path === 'string' && Number.isFinite(Number(item.gb)))
    .map((item) => ({ path: item.path, gb: Number(item.gb) }))
    .sort((a, b) => b.gb - a.gb || a.path.localeCompare(b.path, 'ja'))
    .slice(0, limit);
}

export function formatDiskUsageMarkdown({ drives = [], top = [], topNote = '', now = new Date(), error = null }) {
  const lines = [
    '## ディスク空き容量',
    '',
    `- 取得時刻: ${formatLocalTime(now)}`,
  ];

  if (error) {
    lines.push(`- 取得失敗: ${String(error).replace(/[\r\n]+/g, ' ').trim()}`);
  } else {
    for (const drive of drives) {
      const name = String(drive.name || '').replace(/\\$/, '');
      const freeGb = Number(drive.freeGb);
      const totalGb = Number(drive.totalGb);
      if (!name || !Number.isFinite(freeGb) || !Number.isFinite(totalGb)) continue;
      const percentage = totalGb > 0 ? (freeGb / totalGb) * 100 : 0;
      const suffix = name.toUpperCase() === 'C:' ? ` （空き ${formatNumber(percentage)}%）` : '';
      lines.push(`- ${name} 空き ${formatNumber(freeGb)} GB / 全体 ${formatNumber(totalGb)} GB${suffix}`);
    }
  }

  const sortedTop = sortAndLimitTopFolders(top);
  lines.push('- 容量上位フォルダ:');

  if (topNote) {
    lines.push(`  - （${topNote}）`);
  } else if (sortedTop.length === 0) {
    lines.push(`  - 集計中`);
  }

  for (const item of sortedTop) lines.push(`  - ${item.path} ${formatNumber(item.gb)} GB`);

  const cDrive = drives.find((drive) => String(drive.name || '').replace(/\\$/, '').toUpperCase() === 'C:');
  if (cDrive && Number(cDrive.freeGb) < WARNING_FREE_GB) {
    lines.push('- 警告: 空きが 20 GB を下回っています');
  }
  return `${lines.join('\n')}\n`;
}

export function getFixedDrives({ spawn = spawnSync } = {}) {
  const command = [
    'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3"',
    '| Select-Object DeviceID,FreeSpace,Size',
    '| ConvertTo-Json -Compress',
  ].join(' ');
  const result = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || `PowerShell exit ${result.status}`).trim());
  const parsed = JSON.parse(result.stdout || '[]');
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows
    .map((row) => ({
      name: row.DeviceID,
      freeGb: Number(row.FreeSpace) / BYTES_PER_GB,
      totalGb: Number(row.Size) / BYTES_PER_GB,
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function directorySizeBytes(rootPath) {
  let total = 0;
  const pending = [rootPath];
  while (pending.length > 0) {
    const current = pending.pop();
    let stat;
    try {
      stat = lstatSync(current);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    if (stat.isFile()) {
      total += stat.size;
      continue;
    }
    if (!stat.isDirectory()) continue;
    let entries;
    try {
      entries = readdirSync(current);
    } catch {
      continue;
    }
    for (const entry of entries) pending.push(join(current, entry));
  }
  return total;
}

function immediateDirectories(rootPath, { exclude = new Set() } = {}) {
  try {
    return readdirSync(rootPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !exclude.has(entry.name.toLowerCase()))
      .map((entry) => join(rootPath, entry.name))
      .filter((entryPath) => {
        try {
          return !lstatSync(entryPath).isSymbolicLink();
        } catch {
          return false;
        }
      });
  } catch {
    return [];
  }
}

export function scanTopFolders({ systemDrive = 'C:', userProfile = process.env.USERPROFILE } = {}) {
  const driveRoot = parse(`${systemDrive}\\`).root || `${systemDrive}\\`;
  const profile = userProfile || join(driveRoot, 'Users', process.env.USERNAME || basename(homedir()));
  const candidates = [
    ...immediateDirectories(driveRoot, { exclude: new Set(['users']) }),
    ...immediateDirectories(profile),
  ];
  return sortAndLimitTopFolders(candidates.map((path) => ({
    path,
    gb: directorySizeBytes(path) / BYTES_PER_GB,
  })));
}

export function readTopFoldersCache(cachePath) {
  try {
    const cache = JSON.parse(readFileSync(cachePath, 'utf8'));
    if (!Array.isArray(cache.top)) return null;
    return { at: new Date(cache.at), top: cache.top };
  } catch {
    return null;
  }
}

export function loadOrScanTopFolders({
  cachePath,
  now = new Date(),
  force = false,
  scanFn = scanTopFolders,
} = {}) {
  if (!force) {
    try {
      const cache = JSON.parse(readFileSync(cachePath, 'utf8'));
      const age = now.getTime() - new Date(cache.at).getTime();
      if (Number.isFinite(age) && age >= 0 && age < CACHE_MAX_AGE_MS && Array.isArray(cache.top)) {
        return sortAndLimitTopFolders(cache.top);
      }
    } catch {
      // キャッシュが無い・壊れている場合は再スキャンする。
    }
  }
  const top = sortAndLimitTopFolders(scanFn());
  mkdirSync(parse(cachePath).dir, { recursive: true });
  writeFileSync(cachePath, `${JSON.stringify({ at: now.toISOString(), top }, null, 2)}\n`, 'utf8');
  return top;
}

export function parseArgs(argv) {
  const args = { pc: process.env.ORGIAST_PC || '', force: false, appendUsage: false };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--pc') args.pc = argv[index + 1] || '';
    if (argv[index] === '--pc') index += 1;
    else if (argv[index] === '--force') args.force = true;
    else if (argv[index] === '--append-usage') args.appendUsage = true;
  }
  return args;
}

export function runCli(argv = process.argv.slice(2), { now = new Date(), getDrives = getFixedDrives, scanFn = scanTopFolders } = {}) {
  const { pc, force, appendUsage } = parseArgs(argv);
  if (!pc) return null;
  const toolsDir = join(homedir(), '.claude', 'tools');
  const cachePath = join(toolsDir, 'disk-usage-cache.json');

  // Get drives first (failure causes error)
  let drives = [];
  let error = null;
  try {
    drives = getDrives();
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }

  // If not force and cache is valid, use it and write once
  if (!force) {
    try {
      const cache = JSON.parse(readFileSync(cachePath, 'utf8'));
      const age = now.getTime() - new Date(cache.at).getTime();
      if (Number.isFinite(age) && age >= 0 && age < CACHE_MAX_AGE_MS && Array.isArray(cache.top)) {
        const markdown = formatDiskUsageMarkdown({ drives, top: sortAndLimitTopFolders(cache.top), now, error });
        mkdirSync(toolsDir, { recursive: true });
        const outputPath = join(toolsDir, `disk-${pc}-section.md`);
        writeFileSync(outputPath, markdown, 'utf8');
        let usageOutputPath = null;
        if (appendUsage) {
          usageOutputPath = process.env.DISK_USAGE_OUT_FILE || join(homedir(), 'gb-reports', `usage-${pc}.md`);
          appendUsageReport(usageOutputPath, formatUsageDiskMarkdown(markdown, now));
        }
        return { outputPath, markdown, usageOutputPath };
      }
    } catch {
      // Cache is invalid, proceed to write preliminary section and scan
    }
  }

  // Force mode or cache expired - write preliminary section first
  const cachedData = readTopFoldersCache(cachePath);
  let topNote = '';
  if (cachedData) {
    topNote = `前回集計 ${formatLocalTime(cachedData.at)} 時点・再集計中`;
  }

  const preliminaryMarkdown = formatDiskUsageMarkdown({
    drives,
    top: cachedData ? cachedData.top : [],
    topNote,
    now,
    error
  });

  mkdirSync(toolsDir, { recursive: true });
  const outputPath = join(toolsDir, `disk-${pc}-section.md`);
  writeFileSync(outputPath, preliminaryMarkdown, 'utf8');

  let usageOutputPath = null;
  if (appendUsage) {
    usageOutputPath = process.env.DISK_USAGE_OUT_FILE || join(homedir(), 'gb-reports', `usage-${pc}.md`);
    appendUsageReport(usageOutputPath, formatUsageDiskMarkdown(preliminaryMarkdown, now));
  }

  // Now scan for actual data
  const top = loadOrScanTopFolders({ cachePath, now, force, scanFn });
  const finalMarkdown = formatDiskUsageMarkdown({ drives, top, now, error });
  writeFileSync(outputPath, finalMarkdown, 'utf8');

  if (appendUsage) {
    appendUsageReport(usageOutputPath, formatUsageDiskMarkdown(finalMarkdown, now));
  }

  return { outputPath, markdown: finalMarkdown, usageOutputPath };
}

if (isEntry(import.meta.url)) {
  runCli();
}
