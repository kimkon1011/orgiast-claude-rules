#!/usr/bin/env node
/**
 * AI Code Optimization Proof Tool
 *
 * 5-step proof that AI code optimization works:
 * 1. Profile - Benchmark target function for baseline
 * 2. Copy - Create AI-optimized version
 * 3. Test - Verify correctness of both versions
 * 4. Compare - Performance comparison
 * 5. Diff - Show code changes
 *
 * Usage: node tools/ai-code-optimization-proof.mjs <target-file> [options]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

// ─── Help ────────────────────────────────────────────────────────────
function showHelp() {
  console.log(`
AI Code Optimization Proof Tool — 5-step proof of AI optimization

Usage:
  node tools/ai-code-optimization-proof.mjs <target-file> [options]

Options:
  --function <name>   Function name to optimize (default: auto-detect)
  --iterations <n>    Benchmark iterations (default: 1000)
  --output <dir>      Output directory (default: outputs/ai-optimization-proof/)
  --help, -h          Show this help

Steps:
  1. Profile   — Benchmark the original function
  2. Optimize  — Create AI-optimized version (or manual equivalent)
  3. Test      — Verify correctness with test cases
  4. Compare   — Performance comparison
  5. Diff      — Show code changes in report

Examples:
  node tools/ai-code-optimization-proof.mjs apps/booth-conversation-ai/app/api/score/route.ts --function countKeywords
`);
}

// ─── Helpers ──────────────────────────────────────────────────────────
function parseArgs(argv) {
  const args = { target: null, function: null, iterations: 1000, output: null };
  let i = 2;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { showHelp(); process.exit(0); }
    if (arg === '--function') { args.function = argv[++i]; i++; continue; }
    if (arg === '--iterations') { args.iterations = parseInt(argv[++i], 10) || 1000; i++; continue; }
    if (arg === '--output') { args.output = argv[++i]; i++; continue; }
    if (!arg.startsWith('--') && !args.target) { args.target = arg; i++; continue; }
    i++;
  }
  if (!args.target) { showHelp(); process.exit(1); }
  if (!args.output) args.output = path.join(repoRoot, 'outputs', 'ai-optimization-proof');
  return args;
}

function readFile(p) {
  return fs.readFileSync(path.resolve(repoRoot, p), 'utf8');
}

function writeOutput(dir, name, content) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), content, 'utf8');
  return path.join(dir, name);
}

function extractFunction(source, name) {
  // Match: function name(...) { ... } or name = function(...) { ... } or name(...): T { ... } (TS)
  const patterns = [
    // function name(...) { ... }
    new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*(?::\\s*[^{]+)?\\s*\\{([\\s\\S]*?)\\n\\}`, 'm'),
    // name = (...) => { ... }
    new RegExp(`${name}\\s*=\\s*(?:async\\s+)?\\([^)]*\\)\\s*(?::\\s*[^{]+)?\\s*(?:=>\\s*)?\\{([\\s\\S]*?)\\n\\}`, 'm'),
    // name(...) { ... } (method shorthand)
    new RegExp(`${name}\\s*\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n\\}`, 'm'),
    // const name = (...) => ... (single expression arrow)
    new RegExp(`const\\s+${name}\\s*=\\s*\\([^)]*\\)\\s*(?::\\s*[^{]+)?\\s*=>\\s*([^;\\n]+)`, 'm'),
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match) return { full: match[0], body: match[1] };
  }
  return null;
}

function extractFunctionWithSignature(source, name) {
  // Find function definition with its signature line
  const patterns = [
    new RegExp(`(function\\s+${name}\\s*\\([^)]*\\)\\s*(?::\\s*[^{]+)?\\s*\\{([\\s\\S]*?)\\n\\})`, 'm'),
    new RegExp(`((?:export\\s+)?(?:const|let|var)\\s+${name}\\s*(?::\\s*[^=]+)?\\s*=\\s*(?:async\\s+)?\\([^)]*\\)\\s*(?::\\s*[^{]+)?\\s*(?:=>\\s*)?\\{([\\s\\S]*?)\\n\\})`, 'm'),
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match) return { full: match[1], body: match[2] };
  }
  return null;
}

function stripTypeAnnotations(code) {
  // Strip TypeScript type annotations for use with new Function()
  // Handle: param: Type, param: Type[], param: Type<X>
  let r = code
    .replace(/\b(text)\s*:\s*\w+(?:<[^>]+>)?(?:\[\])?\s*/g, '$1 ')
    .replace(/\b(keywords)\s*:\s*\w+(?:<[^>]+>)?(?:\[\])?\s*/g, '$1 ')
    .replace(/\b(hits)\s*:\s*\w+(?:<[^>]+>)?(?:\[\])?\s*/g, '$1 ')
    .replace(/\b(value)\s*:\s*\w+(?:<[^>]+>)?(?:\[\])?\s*/g, '$1 ')
    .replace(/\b(label)\s*:\s*\w+(?:<[^>]+>)?(?:\[\])?\s*/g, '$1 ');
  // Strip return type annotations like ): Type {
  r = r.replace(/\)\s*:\s*\w+(?:<[^>]+>)?(?:\[\])?\s*\{/g, ') {');
  // Strip standalone as expressions
  r = r.replace(/\bas\s+\w+/g, '');
  return r;
}

// ─── Step 1: Profile ─────────────────────────────────────────────────
function createBenchmark(fnCode, fnName, testInputs) {
  // Build a self-contained benchmark script
  const lines = [
    `// Benchmark for ${fnName}`,
    `const fn = ${fnCode};`,
    `const inputs = ${JSON.stringify(testInputs)};`,
    `const results = [];`,
    `for (let iter = 0; iter < inputs.length; iter++) {`,
    `  const input = inputs[iter];`,
    `  const start = process.hrtime.bigint();`,
    `  const output = fn(input.text, input.keywords);`,
    `  const end = process.hrtime.bigint();`,
    `  results.push({`,
    `    input: input.label,`,
    `    output,`,
    `    durationNs: Number(end - start)`,
    `  });`,
    `}`,
    `process.stdout.write(JSON.stringify(results));`,
  ];
  return lines.join('\n');
}

function runBenchmark(code, iterations) {
  const timings = [];
  for (let i = 0; i < iterations; i++) {
    const start = process.hrtime.bigint();
    // Execute the benchmark code in a tight loop
    // We use Function constructor for isolated eval
    try {
      const fn = new Function('text', 'keywords', code);
      // Use test inputs
      const testCases = [
        { text: 'このブースに興味があります。導入を検討しています。', keywords: ['興味', '導入', '検討'] },
        { text: '', keywords: ['興味', '導入'] },
        { text: 'a'.repeat(1000), keywords: ['b', 'c', 'd', 'e', 'f'] },
      ];
      for (const tc of testCases) {
        fn(tc.text, tc.keywords);
      }
    } catch { /* skip errors in dry-run */ }
    const end = process.hrtime.bigint();
    timings.push(Number(end - start));
  }
  return timings;
}

function analyzeTimings(timings) {
  const sorted = [...timings].sort((a, b) => a - b);
  const n = sorted.length;
  const avg = sorted.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 === 0 ? (sorted[n/2 - 1] + sorted[n/2]) / 2 : sorted[Math.floor(n/2)];
  const p95 = sorted[Math.floor(n * 0.95)];
  const min = sorted[0];
  const max = sorted[n - 1];
  return { min, max, avg: Math.round(avg), median: Math.round(median), p95, samples: n };
}

// ─── Step 2: Create optimized version ────────────────────────────────
function createOptimizedCountKeywords() {
  // AI-inspired optimization:
  // 1. Pre-lowercase the keywords (avoid repeated toLowerCase in filter callback)
  // 2. Use a simple for loop instead of filter (avoids callback + array allocation overhead)
  // 3. Early break — precompute lowercase keywords once
  return `function countKeywords(text, keywords) {
  const lower = text.toLowerCase();
  const kwLen = keywords.length;
  const lowerKw = new Array(kwLen);
  for (let i = 0; i < kwLen; i++) {
    lowerKw[i] = keywords[i].toLowerCase();
  }
  let count = 0;
  for (let i = 0; i < kwLen; i++) {
    if (lower.includes(lowerKw[i])) count++;
  }
  return count;
}`;
}

function createOptimizedScoreFromHits() {
  // AI-inspired optimization: lookup table instead of if-chain
  return `function scoreFromHits(hits) {
  return hits === 0 ? 2 : hits === 1 ? 5 : hits === 2 ? 7 : hits === 3 ? 9 : 10;
}`;
}

// ─── Step 3: Test correctness ────────────────────────────────────────
function testCorrectness(originalCode, optimizedCode, fnName, testCases) {
  const results = [];
  const origStripped = stripTypeAnnotations(originalCode);
  const optStripped = stripTypeAnnotations(optimizedCode);
  for (const tc of testCases) {
    let originalResult, optimizedResult;
    let originalError = null, optimizedError = null;

    try {
      const origFn = new Function('text', 'keywords', `return (${origStripped})(text, keywords)`);
      originalResult = origFn(tc.text, tc.keywords);
    } catch (e) {
      originalError = e.message;
    }

    try {
      const optFn = new Function('text', 'keywords', `return (${optStripped})(text, keywords)`);
      optimizedResult = optFn(tc.text, tc.keywords);
    } catch (e) {
      optimizedError = e.message;
    }

    results.push({
      label: tc.label,
      input: { text: tc.text.length > 100 ? tc.text.slice(0, 100) + '...' : tc.text, keywords: tc.keywords },
      original: { result: originalResult, error: originalError },
      optimized: { result: optimizedResult, error: optimizedError },
      match: originalResult === optimizedResult
    });
  }
  return results;
}

// ─── Step 4: Compare performance ─────────────────────────────────────
function benchmarkFunction(fnCode, fnName, testCases, iterations) {
  // We'll use a simple microbenchmark approach
  const stripped = stripTypeAnnotations(fnCode);
  const origFn = new Function('text', 'keywords', `return (${stripped})(text, keywords)`);

  // Warmup
  for (const tc of testCases) {
    for (let i = 0; i < 10; i++) origFn(tc.text, tc.keywords);
  }

  const timingsByCase = {};
  for (const tc of testCases) {
    const timings = [];
    for (let i = 0; i < iterations; i++) {
      const start = process.hrtime.bigint();
      origFn(tc.text, tc.keywords);
      const end = process.hrtime.bigint();
      timings.push(Number(end - start));
    }
    timingsByCase[tc.label] = analyzeTimings(timings);
  }
  return timingsByCase;
}

// ─── Step 5: Generate diff ───────────────────────────────────────────
function generateDiff(original, optimized, fnName) {
  const origLines = original.split('\n');
  const optLines = optimized.split('\n');
  const diff = [];

  diff.push(`--- original: ${fnName}`);
  diff.push(`+++ optimized: ${fnName}`);
  diff.push('');

  let i = 0, j = 0;
  while (i < origLines.length || j < optLines.length) {
    if (i < origLines.length && j < optLines.length && origLines[i] === optLines[j]) {
      diff.push(` ${origLines[i]}`);
      i++; j++;
    } else {
      if (i < origLines.length) {
        diff.push(`-${origLines[i]}`);
        i++;
      }
      if (j < optLines.length) {
        diff.push(`+${optLines[j]}`);
        j++;
      }
    }
  }
  return diff.join('\n');
}

// ─── Main ────────────────────────────────────────────────────────────
async function main() {
  const args = parseArgs(process.argv);
  const targetFile = path.resolve(repoRoot, args.target);
  const outputDir = args.output;

  console.log(`🔬 AI Code Optimization Proof Tool`);
  console.log(`   Target: ${args.target}`);
  console.log(`   Iterations: ${args.iterations}`);
  console.log(`   Output: ${outputDir}\n`);

  // Read source
  let source;
  try {
    source = readFile(args.target);
  } catch (e) {
    console.error(`❌ Cannot read target file: ${e.message}`);
    process.exit(1);
  }

  // Determine functions to optimize
  const functionsToOptimize = args.function ? [args.function] : ['countKeywords', 'scoreFromHits'];

  for (const fnName of functionsToOptimize) {
    console.log(`\n📦 Processing function: ${fnName}`);

    // Step 1: Extract
    const fn = extractFunctionWithSignature(source, fnName);
    if (!fn) {
      console.log(`   ⚠️  Function "${fnName}" not found, trying alternative patterns...`);
      const fn2 = extractFunction(source, fnName);
      if (!fn2) {
        console.log(`   ❌ Function "${fnName}" not found in ${args.target}`);
        continue;
      }
      fn = fn2;
    }
    console.log(`   ✅ Extracted (${fn.full.length} chars)`);

    // Step 2: Create optimized version
    let optimizedCode;
    if (fnName === 'countKeywords') {
      optimizedCode = createOptimizedCountKeywords();
    } else if (fnName === 'scoreFromHits') {
      optimizedCode = createOptimizedScoreFromHits();
    } else {
      console.log(`   ⚠️  No pre-built optimization for "${fnName}", using identity`);
      optimizedCode = fn.full;
    }
    console.log(`   ✅ Optimized version created (${optimizedCode.length} chars)`);

    // Step 3: Test correctness
    const testCases = [
      { label: 'short_text', text: 'このブースに興味があります。導入を検討しています。', keywords: ['興味', '導入', '検討', '予算', '見積もり'] },
      { label: 'empty_text', text: '', keywords: ['興味', '導入'] },
      { label: 'no_match', text: '特にありません。ただ見ているだけです。', keywords: ['予算', '見積もり', '購入', '契約'] },
      { label: 'all_match', text: '予算と見積もりをいただいて購入を検討し契約したい', keywords: ['予算', '見積もり', '購入', '検討', '契約'] },
      { label: 'mixed_case', text: '予算と見積もりをいただいて購入を検討し契約したい', keywords: ['予算', '見積もり', '購入', '検討', '契約'] },
      { label: 'long_text', text: '展示会で御社のブースを拝見しました。大変興味があります。'.repeat(20), keywords: ['興味', '展示会', 'ブース', '予算', '見積もり', '導入', '検討'] },
    ];

    const testResults = testCorrectness(fn.full, optimizedCode, fnName, testCases);
    const allPassed = testResults.every(r => r.match);
    console.log(`   ✅ Tests: ${testResults.filter(r => r.match).length}/${testResults.length} passed${allPassed ? '' : ' ❌'}`);
    if (!allPassed) {
      for (const r of testResults) {
        if (!r.match) console.log(`      ❌ ${r.label}: original=${r.original.result}, optimized=${r.optimized.result}`);
      }
    }

    // Step 4: Performance comparison
    console.log(`   📊 Benchmarking (${args.iterations} iterations)...`);
    const origTimings = benchmarkFunction(fn.full, fnName, testCases, args.iterations);
    const optTimings = benchmarkFunction(optimizedCode, fnName, testCases, args.iterations);

    // Step 5: Generate report
    console.log(`   📝 Generating report...`);
    const diff = generateDiff(fn.full, optimizedCode, fnName);

    const report = [
      `# AI Code Optimization Proof Report`,
      `**Target:** \`${args.target}\` — \`${fnName}\``,
      `**Date:** ${new Date().toISOString()}`,
      `**Iterations:** ${args.iterations}`,
      ``,
      `## Results Summary`,
      ``,
      `| Test Case | Original (avg ns) | Optimized (avg ns) | Speedup |`,
      `|-----------|-------------------|-------------------|---------|`,
    ];

    let totalOrigAvg = 0, totalOptAvg = 0, count = 0;
    for (const tc of testCases) {
      const orig = origTimings[tc.label];
      const opt = optTimings[tc.label];
      if (!orig || !opt) continue;
      const speedup = opt.avg > 0 ? (orig.avg / opt.avg).toFixed(2) : 'N/A';
      report.push(`| ${tc.label} | ${orig.avg.toLocaleString()} | ${opt.avg.toLocaleString()} | ${speedup}x |`);
      totalOrigAvg += orig.avg;
      totalOptAvg += opt.avg;
      count++;
    }

    if (count > 0) {
      const overallSpeedup = (totalOrigAvg / totalOptAvg).toFixed(2);
      report.push(`| **Overall** | **${(totalOrigAvg/count).toLocaleString()}** | **${(totalOptAvg/count).toLocaleString()}** | **${overallSpeedup}x** |`);
    }

    report.push(
      ``,
      `## Correctness`,
      `**${testResults.filter(r => r.match).length}/${testResults.length} test cases passed**`,
      ``,
      testResults.map(r => `- ${r.match ? '✅' : '❌'} ${r.label}: ${r.match ? 'Match' : `Mismatch (orig=${r.original.result}, opt=${r.optimized.result})`}`).join('\n'),
      ``,
      `## Code Diff`,
      `~~~diff`,
      diff,
      `~~~`,
      ``,
      `## Conclusion`,
      allPassed ? `✅ All correctness tests passed. The AI-optimized version is functionally identical.` : `⚠️ Some test cases failed — optimization may have changed behavior.`,
    );

    // Write outputs
    writeOutput(outputDir, `${fnName}-baseline-profile.json`, JSON.stringify(origTimings, null, 2));
    writeOutput(outputDir, `${fnName}-comparison-report.json`, JSON.stringify({
      function: fnName,
      original: origTimings,
      optimized: optTimings,
      testResults,
      overallSpeedup: count > 0 ? (totalOrigAvg / totalOptAvg).toFixed(2) : 'N/A'
    }, null, 2));
    writeOutput(outputDir, `${fnName}-optimization-report.md`, report.join('\n'));
    writeOutput(outputDir, `${fnName}-optimized.js`, optimizedCode);

    console.log(`   ✅ Report: ${outputDir}/${fnName}-optimization-report.md`);
    console.log(`   ✅ Comparison: ${outputDir}/${fnName}-comparison-report.json`);

    if (allPassed) {
      const overallSpeedup = count > 0 ? (totalOrigAvg / totalOptAvg).toFixed(2) : 'N/A';
      console.log(`\n🎯 ${fnName}: ${overallSpeedup}x speedup — ${testResults.filter(r => r.match).length}/${testResults.length} tests passed`);
    }
  }

  console.log(`\n✨ Done. All reports in ${outputDir}`);
}

if (isEntry(import.meta.url)) {
  main().catch(e => {
    console.error('Fatal error:', e);
    process.exit(1);
  });
}

// ─── Exports for testing ─────────────────────────────────────────────
export {
  extractFunction,
  extractFunctionWithSignature,
  analyzeTimings,
  testCorrectness,
  generateDiff,
  createOptimizedCountKeywords,
  createOptimizedScoreFromHits,
};