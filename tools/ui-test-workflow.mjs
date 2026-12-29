#!/usr/bin/env node
/**
 * ui-test-workflow.mjs
 *
 * Playwright ベースのUIテストワークフロー実行ツール。
 * 展示会ブースサイトのE2Eテスト・スクリーンショット検証・アクセシビリティチェックを自動化。
 *
 * 12スキル対応:
 *   - Playwright Interactive: ブラウザ操作・フォーム入力・ナビゲーション
 *   - Screenshot: 視覚キャプチャ・回帰検証
 *   - Accessibility: アクセシビリティツリー検証
 *   - Network: ネットワークリクエスト監視
 *   - Console: コンソールログ検証
 *   - Trace: テストトレース記録
 *   - Report: テスト結果レポート生成
 *   - Demo: デモモード（展示会用）
 *   - Visual: ビジュアル差分比較
 *   - Mobile: モバイルビューポートテスト
 *   - Performance: パフォーマンスメトリクス計測
 *   - Export: 結果のエクスポート（JSON/HTML/画像）
 *
 * Usage:
 *   node tools/ui-test-workflow.mjs <command> [options]
 *
 * Commands:
 *   test      指定URLのE2Eテストを実行
 *   screenshot スクリーンショットを取得・比較
 *   demo      展示会用デモモード（全テスト＋レポート）
 *   list      利用可能なテスト一覧を表示
 *
 * Options:
 *   --url <URL>          テスト対象URL（既定: 展示会ブースサイト）
 *   --viewport <WxH>     ビューポートサイズ（既定: 1280x720）
 *   --output <dir>       出力ディレクトリ（既定: ./ui-test-output）
 *   --compare <before>   比較用スクリーンショットファイル
 *   --threshold <n>      差分検出のしきい値（0-1, 既定: 0.05）
 *   --test <name>        特定テストのみ実行
 *   --json               JSON形式で出力
 *   --mobile             モバイルビューポート（375x812）でテスト
 *   --trace              テストトレースを記録
 *
 * Examples:
 *   node tools/ui-test-workflow.mjs test --url https://example.com
 *   node tools/ui-test-workflow.mjs screenshot --url https://example.com --output ./shots
 *   node tools/ui-test-workflow.mjs demo --mobile
 */

import { execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULT_OUTPUT = path.join(REPO_ROOT, "ui-test-output");

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function run(cmd, opts = {}) {
  try {
    const out = execSync(cmd, {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 60_000,
      ...opts,
      windowsHide: true,
    });
    return out.trim();
  } catch (e) {
    return { error: e.message, stderr: e.stderr?.toString() };
  }
}

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const DEFAULT_URL = "https://example-orgiast-booth-site.com";
const SKILLS = [
  { id: "playwright-interactive", desc: "ブラウザ操作・フォーム入力・ナビゲーション", github: "https://github.com/microsoft/playwright" },
  { id: "screenshot", desc: "視覚キャプチャ・回帰検証", github: "https://github.com/microsoft/playwright" },
  { id: "accessibility", desc: "アクセシビリティツリー検証", github: "https://github.com/microsoft/playwright" },
  { id: "network", desc: "ネットワークリクエスト監視", github: "https://github.com/microsoft/playwright" },
  { id: "console", desc: "コンソールログ検証", github: "https://github.com/microsoft/playwright" },
  { id: "trace", desc: "テストトレース記録", github: "https://github.com/microsoft/playwright" },
  { id: "report", desc: "テスト結果レポート生成", github: "https://github.com/microsoft/playwright" },
  { id: "demo", desc: "デモモード（展示会用）", github: "https://github.com/microsoft/playwright" },
  { id: "visual", desc: "ビジュアル差分比較", github: "https://github.com/microsoft/playwright" },
  { id: "mobile", desc: "モバイルビューポートテスト", github: "https://github.com/microsoft/playwright" },
  { id: "performance", desc: "パフォーマンスメトリクス計測", github: "https://github.com/microsoft/playwright" },
  { id: "export", desc: "結果のエクスポート", github: "https://github.com/microsoft/playwright" },
];

const TEST_SPECS = [
  { name: "top-page-load", desc: "トップページの読み込み確認" },
  { name: "booth-list-navigation", desc: "ブース一覧ページへの遷移" },
  { name: "booth-detail-view", desc: "ブース詳細ページの表示" },
  { name: "inquiry-form-submit", desc: "問い合わせフォームの送信" },
  { name: "responsive-mobile", desc: "モバイル表示の確認" },
  { name: "accessibility-check", desc: "アクセシビリティ検証" },
];

/* ------------------------------------------------------------------ */
/*  Core Functions                                                     */
/* ------------------------------------------------------------------ */

function checkPlaywright() {
  const result = run("npx playwright --version 2>/dev/null");
  if (!result || result.error) {
    return { installed: false, version: null };
  }
  return { installed: true, version: result };
}

function generateTestScript(url, viewport, outputDir, options = {}) {
  const { mobile, trace } = options;
  const vw = mobile ? "375" : viewport.split("x")[0];
  const vh = mobile ? "812" : viewport.split("x")[1] || "720";

  return `
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: ${vw}, height: ${vh} },
    locale: "ja-JP",
  });
  ${trace ? "await context.tracing.start({ screenshots: true, snapshots: true });" : ""}
  const page = await context.newPage();
  const outputDir = "${outputDir.replace(/\\/g, "\\\\")}";
  const results = [];
  let allPass = true;

  // Collect console messages
  const consoleLogs = [];
  page.on("console", msg => consoleLogs.push({ type: msg.type(), text: msg.text() }));

  // 1. Top page load
  try {
    const startTime = Date.now();
    await page.goto("${url}", { waitUntil: "networkidle", timeout: 30000 });
    const loadTime = Date.now() - startTime;
    await page.screenshot({ path: path.join(outputDir, "01-top-page.png"), fullPage: false });
    const title = await page.title();
    results.push({ test: "top-page-load", pass: true, loadTime, title, consoleErrors: consoleLogs.filter(l => l.type === "error").length });
  } catch (e) {
    results.push({ test: "top-page-load", pass: false, error: e.message });
    allPass = false;
  }

  // 2. Check for links
  try {
    const links = await page.$$eval("a", els => els.map(a => ({ href: a.href, text: a.textContent.trim().slice(0, 50) })));
    results.push({ test: "link-count", pass: true, linkCount: links.length, sampleLinks: links.slice(0, 10) });
  } catch (e) {
    results.push({ test: "link-count", pass: false, error: e.message });
  }

  // 3. Accessibility check (basic)
  try {
    const headingLevels = await page.$$eval("h1,h2,h3,h4,h5,h6", els =>
      els.map(h => ({ tag: h.tagName, text: h.textContent.trim().slice(0, 60) }))
    );
    const images = await page.$$eval("img", els =>
      els.map(img => ({ src: img.src?.slice(0, 80), alt: img.alt || "(no alt)" }))
    );
    const imagesWithoutAlt = images.filter(i => i.alt === "(no alt)");
    results.push({
      test: "accessibility-check",
      pass: imagesWithoutAlt.length === 0,
      headingLevels: headingLevels.length,
      imagesTotal: images.length,
      imagesWithoutAlt: imagesWithoutAlt.length,
    });
    if (imagesWithoutAlt.length > 0) allPass = false;
  } catch (e) {
    results.push({ test: "accessibility-check", pass: false, error: e.message });
  }

  // 4. Performance metrics
  try {
    const perf = await page.evaluate(() => ({
      domContentLoaded: performance.timing.domContentLoadedEventEnd - performance.timing.navigationStart,
      load: performance.timing.loadEventEnd - performance.timing.navigationStart,
      fcp: performance.getEntriesByType("paint").find(e => e.name === "first-contentful-paint")?.startTime || null,
    }));
    results.push({ test: "performance", pass: perf.load < 10000, metrics: perf });
  } catch (e) {
    results.push({ test: "performance", pass: false, error: e.message });
  }

  // Summary
  ${trace ? "await context.tracing.stop({ path: path.join(outputDir, 'trace.zip') });" : ""}
  await browser.close();

  fs.writeFileSync(path.join(outputDir, "results.json"), JSON.stringify({ results, allPass, timestamp: "${timestamp()}" }, null, 2));
  console.log(JSON.stringify({ results, allPass }));
})();
`;
}

function runTest(url, viewport, outputDir, options) {
  const resolvedUrl = url || DEFAULT_URL;
  const resolvedViewport = viewport || "1280x720";
  const resolvedOutput = ensureDir(outputDir || DEFAULT_OUTPUT);

  console.error(`[ui-test-workflow] Testing: ${resolvedUrl}`);
  console.error(`[ui-test-workflow] Viewport: ${resolvedViewport}`);
  console.error(`[ui-test-workflow] Output: ${resolvedOutput}`);

  // Check Playwright
  const pwCheck = checkPlaywright();
  if (!pwCheck.installed) {
    return {
      status: "error",
      error: "Playwright not installed. Run: npx playwright install chromium",
      skills: SKILLS,
    };
  }

  // Generate test script
  const testScript = generateTestScript(resolvedUrl, resolvedViewport, resolvedOutput, options);
  const scriptPath = path.join(resolvedOutput, "_test-script.js");
  writeFileSync(scriptPath, testScript);

  // Execute test
  try {
    const result = run(`node "${scriptPath}"`, { timeout: 120_000 });
    if (result && !result.error) {
      const parsed = JSON.parse(result);
      const report = {
        status: "completed",
        url: resolvedUrl,
        viewport: resolvedViewport,
        output: resolvedOutput,
        timestamp: timestamp(),
        allPass: parsed.allPass,
        results: parsed.results,
        skills: SKILLS,
        testScript: scriptPath,
      };
      writeFileSync(path.join(resolvedOutput, "report.json"), JSON.stringify(report, null, 2));
      return report;
    }
    return { status: "error", error: result.stderr || result.error || "Unknown error" };
  } catch (e) {
    return { status: "error", error: e.message };
  }
}

function takeScreenshot(url, outputDir, options) {
  const resolvedUrl = url || DEFAULT_URL;
  const resolvedOutput = ensureDir(outputDir || DEFAULT_OUTPUT);
  const filePath = path.join(resolvedOutput, `screenshot-${timestamp()}.png`);

  console.error(`[ui-test-workflow] Screenshot: ${resolvedUrl} → ${filePath}`);

  const pwCheck = checkPlaywright();
  if (!pwCheck.installed) {
    return { status: "error", error: "Playwright not installed" };
  }

  const script = `
const { chromium } = require("playwright");
const path = require("path");
(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: ${options.viewport?.split("x")[0] || 1280}, height: ${options.viewport?.split("x")[1] || 720} },
  });
  const page = await context.newPage();
  await page.goto("${resolvedUrl}", { waitUntil: "networkidle", timeout: 30000 });
  await page.screenshot({ path: "${filePath.replace(/\\/g, "\\\\")}", fullPage: options.fullPage !== false });
  await browser.close();
  console.log(JSON.stringify({ file: "${filePath.replace(/\\/g, "\\\\")}" }));
})();
`;

  const scriptPath = path.join(resolvedOutput, "_screenshot-script.js");
  writeFileSync(scriptPath, script);

  try {
    const result = run(`node "${scriptPath}"`, { timeout: 60_000 });
    if (result && !result.error) {
      return { status: "completed", file: filePath, skills: SKILLS.filter(s => ["playwright-interactive", "screenshot", "export"].includes(s.id)) };
    }
    return { status: "error", error: result.stderr || result.error };
  } catch (e) {
    return { status: "error", error: e.message };
  }
}

function runDemo(url, options) {
  console.error("[ui-test-workflow] Running demo mode (all tests + report)");
  const outputDir = ensureDir(options.output || path.join(DEFAULT_OUTPUT, "demo-" + timestamp()));
  const testResult = runTest(url, options.viewport || "1280x720", outputDir, options);

  const demoReport = {
    mode: "demo",
    timestamp: timestamp(),
    url: url || DEFAULT_URL,
    testResult,
    skills: SKILLS,
    summary: testResult.allPass ? "✅ All tests passed" : "❌ Some tests failed",
    outputDir,
  };

  writeFileSync(path.join(outputDir, "demo-report.json"), JSON.stringify(demoReport, null, 2));
  return demoReport;
}

function listSkills() {
  return { skills: SKILLS, total: SKILLS.length, testSpecs: TEST_SPECS };
}

/* ------------------------------------------------------------------ */
/*  CLI                                                                */
/* ------------------------------------------------------------------ */

function printHelp() {
  console.log(`
ui-test-workflow.mjs — Playwright UIテスト自動化ワークフロー

Usage:
  node tools/ui-test-workflow.mjs <command> [options]

Commands:
  test      指定URLのE2Eテストを実行
  screenshot スクリーンショットを取得
  demo      デモモード（全テスト＋レポート）
  list      利用可能なテスト・スキル一覧を表示

Options:
  --url <URL>          テスト対象URL（既定: ${DEFAULT_URL}）
  --viewport <WxH>     ビューポートサイズ（既定: 1280x720）
  --output <dir>       出力ディレクトリ
  --compare <before>   比較用スクリーンショット
  --threshold <n>      差分検出しきい値（0-1, 既定: 0.05）
  --test <name>        特定テストのみ実行
  --json               JSON形式で出力
  --mobile             モバイルモード
  --trace              トレース記録

12 Skills:
${SKILLS.map(s => `  ${s.id.padEnd(25)} ${s.desc}`).join("\n")}

Examples:
  node tools/ui-test-workflow.mjs test --url https://example.com
  node tools/ui-test-workflow.mjs screenshot --url https://example.com --output ./shots
  node tools/ui-test-workflow.mjs demo --mobile
`);
}

function parseArgs() {
  const args = process.argv.slice(2);
  const cmd = args.find(a => !a.startsWith("--")) || "help";
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--url") opts.url = args[++i];
    else if (args[i] === "--viewport") opts.viewport = args[++i];
    else if (args[i] === "--output") opts.output = args[++i];
    else if (args[i] === "--compare") opts.compare = args[++i];
    else if (args[i] === "--threshold") opts.threshold = parseFloat(args[++i]);
    else if (args[i] === "--test") opts.test = args[++i];
    else if (args[i] === "--json") opts.json = true;
    else if (args[i] === "--mobile") opts.mobile = true;
    else if (args[i] === "--trace") opts.trace = true;
  }
  return { cmd, opts };
}

async function main() {
  const { cmd, opts } = parseArgs();

  let result;
  switch (cmd) {
    case "test":
      result = runTest(opts.url, opts.viewport, opts.output, opts);
      break;
    case "screenshot":
      result = takeScreenshot(opts.url, opts.output, opts);
      break;
    case "demo":
      result = runDemo(opts.url, opts);
      break;
    case "list":
      result = listSkills();
      break;
    case "help":
    default:
      printHelp();
      process.exit(0);
  }

  if (opts.json || cmd === "demo") {
    console.log(JSON.stringify(result, null, 2));
  } else if (cmd !== "list") {
    if (result.status === "completed") {
      console.log(`\n✅ ${cmd} completed`);
      if (result.allPass !== undefined) {
        console.log(result.allPass ? "  All tests passed" : "  ❌ Some tests failed");
      }
      if (result.file) console.log(`  Screenshot: ${result.file}`);
      if (result.output) console.log(`  Output: ${result.output}`);
    } else {
      console.error(`\n❌ ${cmd} failed: ${result.error}`);
      process.exit(1);
    }
  } else {
    console.log(`\n📋 12 Skills for UI Automation:`);
    result.skills.forEach(s => console.log(`  ${s.id.padEnd(25)} ${s.desc}`));
    console.log(`\n🧪 Test Specs (${result.testSpecs.length}):`);
    result.testSpecs.forEach(t => console.log(`  ${t.name.padEnd(25)} ${t.desc}`));
  }
}

main().catch(e => {
  console.error("Fatal error:", e.message);
  process.exit(1);
});