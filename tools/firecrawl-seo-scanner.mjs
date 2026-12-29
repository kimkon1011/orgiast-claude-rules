#!/usr/bin/env node
/**
 * firecrawl SEO Scanner — X-0106: OSSエージェントでサイト自動化
 *
 * firecrawl v2 API（keyless scrape可）を使ったSEOメタデータ収集・分析ツール。
 *
 * 使い方:
 *   node tools/firecrawl-seo-scanner.mjs --scrape <url>          # 1ページだけスクレイプ
 *   node tools/firecrawl-seo-scanner.mjs --crawl <site-name>     # 1サイトクロール（URLリストは--discover）
 *   node tools/firecrawl-seo-scanner.mjs --discover <url>        # リンク発見（要API key）
 *   node tools/firecrawl-seo-scanner.mjs --analyze <json-file>   # 保存済み結果を分析
 *   node tools/firecrawl-seo-scanner.mjs --all                   # 全対象サイトを一括（要API key）
 *   node tools/firecrawl-seo-scanner.mjs --list-sites            # 対象サイト一覧
 *
 * 環境変数:
 *   FIRECRAWL_API_KEY — 設定推奨。無い場合keyless（scrapeのみ・レート制限厳しめ）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.join(__dirname, '..', 'outputs', 'firecrawl-seo');
const ANALYZE_DIR = path.join(OUTPUT_DIR, 'analysis');

const TARGET_SITES = [
  { name: 'orgiast', url: 'https://orgiast.jp', label: 'オージャスト（自社）' },
  { name: 'hakuten', url: 'https://www.hakuten.co.jp', label: '博展' },
  { name: 'togashi', url: 'https://www.togashi.co.jp', label: 'トーガシ' },
  { name: 'shoei-art', url: 'https://www.shoei-art.co.jp', label: '昭栄美術' },
  { name: 'box1', url: 'https://www.box1.co.jp', label: 'ボックス・ワン' },
];

// --- CLI ---
const args = process.argv.slice(2);
const flag = args[0];
const param = args[1];
const hasApiKey = !!process.env.FIRECRAWL_API_KEY;

function usage() {
  console.log(`
Usage:
  --scrape <url>      1ページをスクレイプ（keyless可）
  --discover <url>    リンク発見＋子URL一覧（要API key）
  --crawl <site-name> 発見→scrape→分析（要API key。指定はサイト名/URL）
  --analyze <file>    保存済みscraped JSONを分析
  --all               全対象サイト一括処理（要API key）
  --list-sites        対象サイト一覧
`);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// --- Firecrawl API v2 ---
async function fcFetch(endpoint, body, retries = 2) {
  const apiKey = process.env.FIRECRAWL_API_KEY || '';
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`https://api.firecrawl.dev/v2${endpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      if (res.status === 429) {
        const wait = (attempt + 1) * 10000;
        console.warn(`  429 slow down, waiting ${wait}ms...`);
        await sleep(wait);
        continue;
      }
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      console.warn(`  retry ${attempt + 1}/${retries}: ${err.message}`);
      await sleep(3000);
    }
  }
}

// --- Scrape 1 page ---
async function scrapePage(url) {
  process.stdout.write(`  📄 ${url.slice(0, 70)}... `);
  const result = await fcFetch('/scrape', {
    url,
    formats: ['markdown', 'links'],
  });

  const data = result?.data || result;
  const meta = data?.metadata || {};

  const page = {
    url: meta?.sourceURL || meta?.url || url,
    title: meta?.title || meta?.ogTitle || '',
    description: meta?.description || meta?.ogDescription || '',
    statusCode: meta?.statusCode || 200,
    wordCount: data?.markdown ? data.markdown.split(/\s+/).length : 0,
    linksCount: data?.links?.length || 0,
    language: meta?.language || '',
    creditsUsed: meta?.creditsUsed || 0,
    cacheState: meta?.cacheState || '',
    ogImage: meta?.ogImage || '',
  };

  console.log(`✅ "${page.title.slice(0, 50)}"`);
  return page;
}

// --- Discover links from a URL ---
async function discoverLinks(url) {
  console.log(`\n🔗 Discovering links from: ${url}`);
  const data = await fcFetch('/map', { url });
  const links = data?.links || data?.data?.links || [];
  console.log(`  Found ${links.length} links`);
  return links;
}

// --- Discover + scrape top N pages ---
async function crawlSite(site) {
  const { name, url, label } = site;
  console.log(`\n🔍 Crawling: ${label} (${url})\n`);

  ensureDir(OUTPUT_DIR);

  // Discover URLs
  const allUrls = await discoverLinks(url);
  const urlListPath = path.join(OUTPUT_DIR, `${name}-urls.json`);
  fs.writeFileSync(urlListPath, JSON.stringify(allUrls, null, 2));

  // Scrape top 10 pages (free tier friendly)
  const MAX_SCRAPE = hasApiKey ? 30 : 10;
  const pages = [];
  const scrapeList = allUrls.slice(0, MAX_SCRAPE);

  for (let i = 0; i < scrapeList.length; i++) {
    const pageUrl = scrapeList[i];
    try {
      const page = await scrapePage(pageUrl);
      pages.push(page);
    } catch (err) {
      console.log(`  ❌ ${err.message.slice(0, 60)}`);
      pages.push({ url: pageUrl, error: err.message });
    }
    if (i < scrapeList.length - 1) await sleep(hasApiKey ? 600 : 1500);
  }

  const resultPath = path.join(OUTPUT_DIR, `${name}-scraped.json`);
  const result = {
    site: { name, url, label },
    scannedAt: new Date().toISOString(),
    totalUrls: allUrls.length,
    scrapedCount: pages.length,
    pages,
  };
  fs.writeFileSync(resultPath, JSON.stringify(result, null, 2));
  console.log(`\n  ✅ Saved: ${resultPath}`);
  return result;
}

// --- Analyze ---
function analyzeResults(filePath) {
  const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  const pages = data.pages || data.scraped || [];
  const siteName = data.site?.label || data.site?.name || path.basename(filePath, '.json');
  const valid = pages.filter(p => !p.error);

  const issues = [];
  const addIssue = (type, severity, items) => {
    if (items.length > 0) issues.push({ type, severity, count: items.length, items });
  };

  addIssue('missing_title', 'high', valid.filter(p => !p.title));
  addIssue('missing_description', 'high', valid.filter(p => !p.description));
  addIssue('non_200', 'high', valid.filter(p => p.statusCode && p.statusCode !== 200));
  addIssue('title_short', 'medium', valid.filter(p => p.title && p.title.length < 15));
  addIssue('title_long', 'medium', valid.filter(p => p.title && p.title.length > 70));
  addIssue('desc_short', 'medium', valid.filter(p => p.description && p.description.length < 50));
  addIssue('desc_long', 'low', valid.filter(p => p.description && p.description.length > 160));

  const stats = {
    scannedCount: pages.length,
    validCount: valid.length,
    errorCount: pages.filter(p => p.error).length,
    avgTitleLength: Math.round(valid.reduce((s, p) => s + (p.title?.length || 0), 0) / Math.max(1, valid.length)),
    avgDescLength: Math.round(valid.reduce((s, p) => s + (p.description?.length || 0), 0) / Math.max(1, valid.length)),
    avgWordCount: Math.round(valid.reduce((s, p) => s + (p.wordCount || 0), 0) / Math.max(1, valid.length)),
    avgLinksPerPage: Math.round(valid.reduce((s, p) => s + (p.linksCount || 0), 0) / Math.max(1, valid.length)),
  };

  const analysis = {
    site: data.site,
    scannedAt: data.scannedAt,
    totalUrls: data.totalUrls,
    stats,
    issues,
  };

  ensureDir(ANALYZE_DIR);
  const slug = data.site?.name || 'unknown';
  fs.writeFileSync(path.join(ANALYZE_DIR, `${slug}-analysis.json`), JSON.stringify(analysis, null, 2));

  // Report
  console.log(`\n  ═══ SEO Analysis: ${siteName} ═══`);
  console.log(`  Pages found: ${data.totalUrls} | Scraped: ${stats.validCount}${stats.errorCount ? ` (${stats.errorCount} errors)` : ''}`);
  console.log(`  Issues: ${issues.length}`);
  console.log(`  Title avg: ${stats.avgTitleLength}ch | Desc avg: ${stats.avgDescLength}ch | Words: ${stats.avgWordCount} | Links/page: ${stats.avgLinksPerPage}`);

  if (issues.length > 0) {
    console.log('');
    for (const i of issues) {
      const icon = i.severity === 'high' ? '🔴' : i.severity === 'medium' ? '🟡' : '🟢';
      console.log(`  ${icon} [${i.severity}] ${i.type}: ${i.count}`);
      i.items.slice(0, 3).forEach(p => console.log(`       ${p.url?.slice(0, 70) || '?'}`));
      if (i.items.length > 3) console.log(`       ... and ${i.items.length - 3} more`);
    }
  }

  return analysis;
}

// --- All sites ---
async function crawlAllSites() {
  if (!hasApiKey) {
    console.error('\n❌ --all requires FIRECRAWL_API_KEY (map endpoint not available keyless)');
    return;
  }

  const results = [];
  for (const site of TARGET_SITES) {
    try {
      const r = await crawlSite(site);
      if (r) results.push(r);
    } catch (err) {
      console.error(`  ❌ ${site.name}: ${err.message}`);
    }
  }

  // Comparison report
  const compPath = path.join(ANALYZE_DIR, '_comparison.json');
  const comp = { generatedAt: new Date().toISOString(), sites: results.map(r => ({
    label: r.site.label,
    url: r.site.url,
    totalUrls: r.totalUrls,
    scraped: r.scrapedCount,
    valid: r.pages.filter(p => !p.error).length,
    noTitle: r.pages.filter(p => !p.error && !p.title).length,
    noDesc: r.pages.filter(p => !p.error && !p.description).length,
  })) };
  fs.writeFileSync(compPath, JSON.stringify(comp, null, 2));
  console.log('\n✅ Comparison report:', compPath);

  console.log('\n  Site                  URLs   OK  NoTitle  NoDesc');
  console.log('  ' + '-'.repeat(55));
  for (const s of comp.sites) {
    console.log(`  ${s.label.padEnd(20)} ${String(s.totalUrls).padStart(5)} ${String(s.valid).padStart(4)} ${String(s.noTitle).padStart(7)} ${String(s.noDesc).padStart(7)}`);
  }
}

// --- Main ---
async function main() {
  ensureDir(OUTPUT_DIR);
  ensureDir(ANALYZE_DIR);

  switch (flag) {
    case '--scrape':
      if (!param) { usage(); return; }
      const page = await scrapePage(param);
      console.log('\n' + JSON.stringify(page, null, 2));
      fs.writeFileSync(path.join(OUTPUT_DIR, 'last-scrape.json'), JSON.stringify(page, null, 2));
      break;

    case '--discover':
      if (!param) { usage(); return; }
      const links = await discoverLinks(param);
      if (links.length < 100) console.log(JSON.stringify(links, null, 2));
      fs.writeFileSync(path.join(OUTPUT_DIR, `discovered-${Date.now()}.json`), JSON.stringify(links, null, 2));
      break;

    case '--crawl':
      if (!param) { usage(); return; }
      const site = TARGET_SITES.find(s => s.name === param || param.includes(s.url) || s.url.includes(param));
      if (site) await crawlSite(site);
      else await crawlSite({ name: param.replace(/[^a-z0-9]/g, '-'), url: param.startsWith('http') ? param : `https://${param}`, label: param });
      break;

    case '--analyze':
      if (!param) { usage(); return; }
      analyzeResults(param);
      break;

    case '--all':
      await crawlAllSites();
      break;

    case '--list-sites':
      console.log('\n=== Target Sites ===\n');
      for (const s of TARGET_SITES) {
        console.log(`  ${s.label.padEnd(20)} ${s.url}`);
      }
      break;

    default:
      usage();
  }
}

main().catch(err => {
  console.error('\nFatal:', err.message);
  process.exit(1);
});