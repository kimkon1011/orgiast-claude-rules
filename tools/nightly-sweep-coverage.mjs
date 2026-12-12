#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { buildUniverse, findCoverage, jstDate, renderUniverseMd, renderCoverageMd, serialToIso } from './lib/case-universe.mjs';

export const FOLDER_ID = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
export const OPEN_WORK_ID = '1Z7qqpimqgW9Gz7k4iSJeYaHqAbQwCSag';
export const SHEETS = {
  master: { id: '14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY', range: "'案件一覧'!A:M", headers: [] },
  deadline: { id: '1iR9gzpFZxPpNIlPLekkT9ls4YYJyhUmEio4sUU-5okQ', range: "'期限台帳'!A:AZ", headers: ['ID', '件名', '会社', '期限日', '状態', 'やること'] },
  ledger: { id: '1-aTeXKH0EYATi-SnSAIeRH3gGTki9YUMiTntTAQa-2U', range: "'ledger'!A:AZ", headers: ['依頼ID', '依頼内容', '返答期限', '担当PC', '状態', '案件'] },
};
const CONFIG_PATH = fileURLToPath(new URL('../config/nightly-case-aliases.json', import.meta.url));

export function parseOptions(argv) {
  const { values } = parseArgs({ args: argv, options: {
    build: { type: 'boolean' }, check: { type: 'boolean' }, date: { type: 'string' },
    cutoff: { type: 'string' }, 'orders-file': { type: 'string' }, final: { type: 'boolean' }, 'dry-run': { type: 'boolean' },
  } });
  const options = { ...values, dryRun: values['dry-run'] ?? false, ordersFile: values['orders-file'] };
  validateOptions(options);
  return options;
}

function validateOptions(options) {
  if (Boolean(options.build) === Boolean(options.check)) throw new Error('--build または --check のどちらか1つを指定してください');
  if (options.date && (!/^\d{4}-\d{2}-\d{2}$/.test(options.date) || serialToIso(options.date) !== options.date)) throw new Error('--date は YYYY-MM-DD で指定してください');
  if (options.cutoff && (!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(options.cutoff) || !Number.isFinite(Date.parse(options.cutoff)))) throw new Error('--cutoff はタイムゾーン付き ISO 日時で指定してください');
  if (options.build && (options.final || options.ordersFile || options.cutoff)) throw new Error('--final・--orders-file・--cutoff は --check 専用です');
}

export function latestFiles(files) {
  const latest = new Map();
  for (const file of files) {
    const previous = latest.get(file.name);
    if (!previous || String(file.modifiedTime ?? '').localeCompare(String(previous.modifiedTime ?? '')) > 0) latest.set(file.name, file);
  }
  return latest;
}

export async function run(options, deps) {
  validateOptions(options);
  const actualNow = new Date(deps.now());
  const jstHour = new Date(actualNow.getTime() + 9 * 3_600_000).getUTCHours();
  const date = options.date ?? jstDate(options.check && jstHour < 6 ? new Date(actualNow.getTime() - 86_400_000) : actualNow);
  const fetchErrors = [];
  const sourcesMeta = { generatedAt: actualNow.toISOString(), files: {} };
  async function attempt(name, fn, fallback) {
    try { return await fn(); }
    catch (error) { fetchErrors.push({ name, message: error.message }); deps.stderr(`取得失敗：${name}：${error.message}`); return fallback; }
  }
  const sheetEntries = Object.entries(SHEETS);
  const results = await Promise.allSettled(sheetEntries.map(([name, spec]) => attempt(name, async () => {
    const rows = await deps.sheetsGet(spec.id, spec.range);
    if (!Array.isArray(rows) || !rows.length || rows.some(row => !Array.isArray(row))) throw new Error('Sheets の戻り値は見出し付き2次元配列が必要です');
    if (name === 'master' ? rows[0].length < 13 : spec.headers.some(header => !rows[0].includes(header))) throw new Error('必須の列見出しがありません');
    return rows;
  }, [])));
  const tables = Object.fromEntries(results.map((result, i) => {
    if (result.status === 'rejected') throw result.reason;
    return [sheetEntries[i][0], result.value];
  }));
  const config = await attempt('nightly-case-aliases.json', async () => {
    const parsed = JSON.parse(await deps.readFile(CONFIG_PATH));
    if (!Array.isArray(parsed.selfNames) || !Array.isArray(parsed.ignoreNames) || !parsed.aliases || Object.values(parsed.aliases).some(aliases => !Array.isArray(aliases))) throw new Error('別名設定の形式が不正です');
    return parsed;
  }, {});
  const token = await attempt('Drive 認証', async () => {
    const value = await deps.getDriveToken({ impersonate: 'seisaku-team@orgiast.jp', scope: 'https://www.googleapis.com/auth/drive' });
    if (typeof value !== 'string' || !value) throw new Error('Drive トークンがありません');
    return value;
  }, null);
  let files = null;
  if (token) files = await attempt('gb-reports 一覧', async () => {
    const listing = await deps.listFiles(token, FOLDER_ID);
    if (!Array.isArray(listing)) throw new Error('Drive 一覧は配列が必要です');
    return latestFiles(listing);
  }, null);
  const listingAvailable = files !== null;
  files ??= new Map();
  async function download(name, file) {
    sourcesMeta.files[name] = file;
    return attempt(name, async () => {
      const content = await deps.downloadFileContent(token, file.id);
      if (typeof content !== 'string' && !Buffer.isBuffer(content)) throw new Error('ファイル本文がありません');
      return content.toString('utf8');
    }, '');
  }
  const openWork = token ? await download('open-work-shared.md', { id: OPEN_WORK_ID }) : '';
  const summaries = {}, orderFiles = {};
  const selectedFiles = [...files].filter(([name]) => /^summary-\d{3}\.md$/.test(name) || (options.check && /^order-\d{3}\.md$/.test(name)));
  if (token && !selectedFiles.some(([name]) => name.startsWith('summary-'))) fetchErrors.push({ name: 'summary-*.md', message: '一覧に存在しません' });
  const downloads = await Promise.allSettled(selectedFiles.map(async ([name, file]) => {
    const pc = name.match(/(\d{3})\.md$/)[1];
    return { name, pc, text: await download(name, file) };
  }));
  for (const result of downloads) {
    if (result.status === 'rejected') throw result.reason;
    const { name, pc, text } = result.value;
    (name.startsWith('summary-') ? summaries : orderFiles)[pc] = text;
  }
  const universe = buildUniverse({ now: `${date}T21:00:00+09:00`, ...tables, openWork, summaries, config });
  let coverage;
  const nightlyName = `nightly-orders-${date}.md`;
  if (options.check) {
    let nightlyOrdersText = null;
    if (options.ordersFile) nightlyOrdersText = await attempt(options.ordersFile, () => deps.readFile(options.ordersFile), null);
    else if (files.has(nightlyName)) nightlyOrdersText = await download(nightlyName, files.get(nightlyName));
    coverage = findCoverage({ universe, nightlyOrdersText, orderFiles, date, cutoff: options.cutoff });
  }
  const prefix = options.build ? 'nightly-case-universe' : 'nightly-sweep-coverage';
  const outputNames = [`${prefix}-${date}.md`, `${prefix}-latest.md`];
  const render = () => options.check ? renderCoverageMd({ universe, coverage, date, sourcesMeta, fetchErrors })
    : renderUniverseMd({ universe, date, sourcesMeta }).replace(/(# 今夜の案件一覧)/, fetchErrors.length ? `判定不能\n${fetchErrors.map(error => `取得失敗：${error.name}`).join('\n')}\n\n$1` : '$1');
  const markdown = render();
  if (options.dryRun) deps.stdout(markdown);
  else {
    const writeStatuses = [];
    for (const name of outputNames) {
      if (!token || !listingAvailable) {
        writeStatuses.push(`${name}：失敗（Drive の一覧を取得できません）`);
        continue;
      }
      let uploadError = null;
      try {
        await deps.uploadFileContent(token, {
          fileId: files.get(name)?.id, name, parentId: FOLDER_ID, content: markdown,
          mimeType: 'text/markdown', contentType: 'text/markdown; charset=utf-8',
        });
      } catch (error) {
        uploadError = error;
      }
      try {
        const refreshed = latestFiles(await deps.listFiles(token, FOLDER_ID));
        const written = refreshed.get(name);
        if (!written) throw new Error('読み戻す同名ファイルが見つかりません');
        const readBack = await deps.downloadFileContent(token, written.id);
        const text = (typeof readBack === 'string' || Buffer.isBuffer(readBack)) ? readBack.toString('utf8') : null;
        if (text === null) throw new Error('読み戻したファイルに本文がありません');
        if (text !== markdown) throw new Error('読み戻した本文が書き込み内容と一致しません');
        writeStatuses.push(`${name}：Drive：一致を確認（id ${written.id}）`);
        if (uploadError) deps.stderr(`書き込み時に ${uploadError.message} が出たが、読み戻しで一致を確認`);
      } catch (error) {
        const reason = uploadError ? `${uploadError.message}／${error.message}` : error.message;
        fetchErrors.push({ name: `Drive 出力 ${name}`, message: reason });
        deps.stderr(`取得失敗：Drive 出力 ${name}：${reason}`);
        writeStatuses.push(`${name}：失敗（${reason}）`);
      }
    }
    for (const name of outputNames) await attempt(`ローカル出力 ${name}`, () => deps.writeLocal(name, markdown), null);
    await attempt(`ローカル出力 write-status-${date}.md`, () => deps.writeLocal(`write-status-${date}.md`, `${writeStatuses.join('\n')}\n`), null);
  }
  if (options.check && options.final && !options.dryRun && !fetchErrors.length && coverage.uncovered.length) {
    const text = [`夜間の前倒し指示に抜け ${coverage.uncovered.length} 件（${date}）`,
      ...coverage.uncovered.map(item => `${item.displayName}／担当PC ${item.owners.join('・') || '不明'}／${item.reasons.join('、')}`),
      `Drive gb-reports：${outputNames.join('、')}`].join('\n');
    await attempt('kim-inbox', async () => {
      const item = await deps.addInbox({ kind: 'info', forceKind: true, priority: 'high', dedupeKey: `nightly-sweep-gap:${date}`, source: 'nightly-sweep-coverage', text });
      if (item?.forwardError) throw new Error(item.forwardError);
    }, null);
  }
  if (!options.dryRun) deps.stdout(render());
  return fetchErrors.length ? 2 : coverage?.uncovered.length ? 1 : 0;
}

export async function createDefaultDeps() {
  const [{ sheetsGet }, driveAuth, driveFiles, { addItem }, fs, os] = await Promise.all([
    import('./lib/sheets-dwd.mjs'), import('./lib/drive-auth.mjs'), import('./lib/drive-files.mjs'),
    import('./kim-inbox.mjs'), import('node:fs/promises'), import('node:os'),
  ]);
  const home = os.homedir();
  return {
    now: () => new Date(), sheetsGet, getDriveToken: driveAuth.getDriveToken,
    listFiles: driveFiles.listFiles, downloadFileContent: driveFiles.downloadFileContent, uploadFileContent: driveFiles.uploadFileContent,
    readFile: file => fs.readFile(file, 'utf8'),
    writeLocal: async (name, content) => {
      const dir = path.join(home, 'gb-reports', 'nightly-sweep');
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, name), content, 'utf8');
    },
    addInbox: item => addItem(home, item), stdout: text => console.log(text), stderr: text => console.error(text),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.exitCode = await run(parseOptions(process.argv.slice(2)), await createDefaultDeps()); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
