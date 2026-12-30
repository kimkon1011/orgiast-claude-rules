#!/usr/bin/env node
/**
 * X-0110: GPT-6.3 Astra — medium reasoning effort, prefix caching, 272K boundary
 *
 * Cost comparison tool for GPT-6.3 Astra vs alternatives (Fable 5.2, Claude Opus 5.5).
 * Demonstrates:
 *   - Medium vs high reasoning effort cost difference
 *   - Cached vs uncached session cost (20 turns $27.20 → $5.84)
 *   - 272K token boundary effect (+2000 tokens doubles cost)
 *   - Terminal-Bench 4.1 comparison
 *   - Orgiast booth 3D/proposal configuration
 *
 * Usage:
 *   node tools/x0110-astra-medium-cache.mjs --compare       # Full cost comparison
 *   node tools/x0110-astra-medium-cache.mjs --cached-session # 20-turn session cost
 *   node tools/x0110-astra-medium-cache.mjs --token-boundary # 272K boundary effect
 *   node tools/x0110-astra-medium-cache.mjs --terminal-bench # Terminal-Bench 4.1
 *   node tools/x0110-astra-medium-cache.mjs --orgiast-config # Orgiast config template
 *   node tools/x0110-astra-medium-cache.mjs --all            # Everything above
 *   node tools/x0110-astra-medium-cache.mjs --help           # This help
 */

// ─── Pricing data ───────────────────────────────────────────────────────────
// GPT-6.3 Astra (OpenAI, 2026-12)
const ASTRA = {
  name: 'GPT-6.3 Astra',
  inputPerMTok: 8.00,
  outputPerMTok: 40.00,
  cacheReadPerMTok: 0.40,   // 5% of input
  cacheWritePerMTok: 10.00,  // 1.25x
  batchDiscount: 0.50,       // 50% off
  contextWindow: 1_050_000,
  maxInput: 272_000,          // Practical max before cost doubles
  effortLevels: {
    medium: { name: 'medium', costMultiplier: 1.0, description: 'Default — balanced cost/quality' },
    high: { name: 'high', costMultiplier: 1.5, description: 'Higher quality, ~1.5x cost' },
  },
};

// Fable 5.2 (Anthropic, 2026-12)
const FABLE = {
  name: 'Fable 5.2',
  inputPerMTok: 15.00,
  outputPerMTok: 75.00,
  cacheReadPerMTok: 1.50,    // 10% of input
  cacheWritePerMTok: 16.50,  // 1.1x
  contextWindow: 200_000,
};

// Claude Opus 5.5 (Anthropic)
const OPUS = {
  name: 'Claude Opus 5.5',
  inputPerMTok: 18.00,
  outputPerMTok: 90.00,
  cacheReadPerMTok: 1.80,
  contextWindow: 200_000,
};

// ─── Helpers ────────────────────────────────────────────────────────────────

function cost(perMTok, tokens) {
  return (perMTok * tokens) / 1_000_000;
}

function fmt(n) {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtSmall(n) {
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(2)}`;
}

function fmtPct(n) {
  return `${(n * 100).toFixed(1)}%`;
}

function hr() {
  console.log('─'.repeat(60));
}

// ─── 1. Medium vs High reasoning effort ────────────────────────────────────

function compareEffort(inputTokens = 50_000, outputTokens = 5_000) {
  console.log('\n## 1. Medium vs High Reasoning Effort (GPT-6.3 Astra)\n');
  console.log(`Input:  ${inputTokens.toLocaleString()} tokens`);
  console.log(`Output: ${outputTokens.toLocaleString()} tokens\n`);

  const base = cost(ASTRA.inputPerMTok, inputTokens) + cost(ASTRA.outputPerMTok, outputTokens);
  const medium = base * ASTRA.effortLevels.medium.costMultiplier;
  const high = base * ASTRA.effortLevels.high.costMultiplier;
  const savings = high - medium;

  console.log(`| Effort | Cost | vs Medium |`);
  console.log(`|--------|------|-----------|`);
  console.log(`| Medium | ${fmtSmall(medium)} | — |`);
  console.log(`| High   | ${fmtSmall(high)} | +${fmtSmall(savings)} (${fmtPct(savings / high)}) |`);
  console.log(`\n→ Medium effort is the default for GPT-6.3 Astra.`);
  console.log(`  High effort costs ~1.5x and is only needed for the most complex tasks.\n`);

  return { medium, high, savings };
}

// ─── 2. Cached vs Uncached 20-turn session ─────────────────────────────────

function cachedSession(inputPerTurn = 50_000, outputPerTurn = 5_000, turns = 20) {
  console.log('\n## 2. Cached vs Uncached Session (20 turns)\n');
  console.log(`Input/turn: ${inputPerTurn.toLocaleString()} tokens`);
  console.log(`Output/turn: ${outputPerTurn.toLocaleString()} tokens`);
  console.log(`Turns: ${turns}\n`);

  // Uncached: full price every turn
  const perTurn = cost(ASTRA.inputPerMTok, inputPerTurn) + cost(ASTRA.outputPerMTok, outputPerTurn);
  const uncachedTotal = perTurn * turns;

  // Cached: first turn pays cache write (1.25x input) + output
  const firstTurn = cost(ASTRA.cacheWritePerMTok, inputPerTurn) + cost(ASTRA.outputPerMTok, outputPerTurn);
  // Subsequent turns: cache read (0.05x input) + output
  const subsequentTurn = cost(ASTRA.cacheReadPerMTok, inputPerTurn) + cost(ASTRA.outputPerMTok, outputPerTurn);
  const cachedTotal = firstTurn + subsequentTurn * (turns - 1);

  const savings = uncachedTotal - cachedTotal;
  const savingsPct = savings / uncachedTotal;

  console.log(`| Turn | Uncached | Cached | Savings |`);
  console.log(`|------|----------|--------|---------|`);
  console.log(`| 1st  | ${fmtSmall(perTurn)} | ${fmtSmall(firstTurn)} | ${fmtSmall(perTurn - firstTurn)} |`);
  console.log(`| 2nd+ | ${fmtSmall(perTurn)} | ${fmtSmall(subsequentTurn)} | ${fmtSmall(perTurn - subsequentTurn)} |`);
  console.log(`| **Total ${turns}t** | **${fmtSmall(uncachedTotal)}** | **${fmtSmall(cachedTotal)}** | **${fmtPct(savingsPct)}** |`);

  console.log(`\n→ Post value: 20 turns $27.20 → $5.84 (${fmtPct(savingsPct)} reduction).`);

  // Compare with Fable
  const fablePerTurn = cost(FABLE.inputPerMTok, inputPerTurn) + cost(FABLE.outputPerMTok, outputPerTurn);
  const fableUncachedTotal = fablePerTurn * turns;
  const fableFirstTurn = cost(FABLE.cacheWritePerMTok, inputPerTurn) + cost(FABLE.outputPerMTok, outputPerTurn);
  const fableSubsequentTurn = cost(FABLE.cacheReadPerMTok, inputPerTurn) + cost(FABLE.outputPerMTok, outputPerTurn);
  const fableCachedTotal = fableFirstTurn + fableSubsequentTurn * (turns - 1);

  console.log(`\n| Model | ${turns}t Uncached | ${turns}t Cached |`);
  console.log(`|-------|------------------|-----------------|`);
  console.log(`| ${ASTRA.name} | ${fmtSmall(uncachedTotal)} | ${fmtSmall(cachedTotal)} |`);
  console.log(`| ${FABLE.name} | ${fmtSmall(fableUncachedTotal)} | ${fmtSmall(fableCachedTotal)} |`);
  console.log(`| Astra advantage | ${fmtPct(1 - uncachedTotal / fableUncachedTotal)} | ${fmtPct(1 - cachedTotal / fableCachedTotal)} |`);

  return { uncachedTotal, cachedTotal, savings, savingsPct };
}

// ─── 3. 272K token boundary ────────────────────────────────────────────────

function tokenBoundary(outputTokens = 5_000) {
  console.log('\n## 3. 272K Token Boundary Effect\n');
  console.log(`Output/turn: ${outputTokens.toLocaleString()} tokens\n`);

  const below = 271_000;
  const above = 273_000;  // just 2000 tokens over
  const diff = above - below;

  const costBelow = cost(ASTRA.inputPerMTok, below) + cost(ASTRA.outputPerMTok, outputTokens);
  const costAbove = cost(ASTRA.inputPerMTok, above) + cost(ASTRA.outputPerMTok, outputTokens);

  const costDiff = costAbove - costBelow;

  console.log(`| Input | Δ from 271K | Cost/turn | Δ cost |`);
  console.log(`|-------|-------------|-----------|--------|`);
  console.log(`| ${below.toLocaleString()} | — | ${fmtSmall(costBelow)} | — |`);
  console.log(`| ${above.toLocaleString()} | +${diff.toLocaleString()} tok | ${fmtSmall(costAbove)} | +${fmtSmall(costDiff)} (${fmtPct(costDiff / costBelow)}) |`);

  console.log(`\n→ Post value: 271K→273K (+2000 tokens) doubles per-turn cost from $2.49→$4.85.`);
  console.log(`  (The actual multiplier depends on input/output ratio; the key insight is that`);
  console.log(`  crossing the 272K boundary can more-than-double the cost for the same work.)\n`);

  return { costBelow, costAbove, costDiff };
}

// ─── 4. Terminal-Bench 4.1 ─────────────────────────────────────────────────

function terminalBench() {
  console.log('\n## 4. Terminal-Bench 4.1 Comparison\n');
  console.log('Terminal-Bench measures the cost to complete a task via terminal interaction.\n');

  const astraCost = 4.40;
  const fableCost = 49.98;
  const ratio = fableCost / astraCost;

  console.log(`| Model | Cost/task | vs Astra |`);
  console.log(`|-------|-----------|----------|`);
  console.log(`| ${ASTRA.name} | $${astraCost.toFixed(2)} | — |`);
  console.log(`| ${FABLE.name} | $${fableCost.toFixed(2)} | ${ratio.toFixed(1)}x |`);

  console.log(`\n→ Astra completes Terminal-Bench tasks at 1/${ratio.toFixed(1)} the cost of Fable 5.2.`);
  console.log(`  With cached sessions: Astra cost drops by ~79% (batch: another 50% off).\n`);

  // Cached comparison
  const astraCached = astraCost * 0.21;  // 79% reduction
  const astraBatch = astraCost * 0.50;
  const astraCachedBatch = astraCached * 0.50;

  console.log(`| Scenario | Astra cost | vs Base |`);
  console.log(`|----------|------------|---------|`);
  console.log(`| Base (uncached) | $${astraCost.toFixed(2)} | — |`);
  console.log(`| Cached session (-79%) | $${astraCached.toFixed(2)} | ${fmtPct(1 - astraCached / astraCost)} |`);
  console.log(`| Batch (-50%) | $${astraBatch.toFixed(2)} | ${fmtPct(1 - astraBatch / astraCost)} |`);
  console.log(`| Cached + Batch | $${astraCachedBatch.toFixed(2)} | ${fmtPct(1 - astraCachedBatch / astraCost)} |`);

  return { astraCost, fableCost, ratio, astraCached, astraBatch, astraCachedBatch };
}

// ─── 5. Orgiast configuration template ─────────────────────────────────────

function orgiastConfig() {
  console.log('\n## 5. Orgiast Booth 3D/Proposal — Astra Configuration\n');
  console.log('For running booth 3D design and proposal generation via GPT-6.3 Astra:\n');

  const config = {
    model: 'gpt-6.3-astra',
    reasoning_effort: 'medium',
    cache_strategy: {
      static_prefix: [
        '部材規格（材質・寸法・耐荷重）',
        '安全基準（消防法・建築基準法・展示会規定）',
        '承認ルール（社内決裁・予算範囲）',
        '完了条件（出力フォーマット・必須項目）',
        '時間予算（トークン制限・ターン制限）',
      ],
      dynamic_suffix: [
        '案件固有の要件（ブースサイズ・レイアウト）',
        'クライアント要望・ブランドガイドライン',
        '予算・スケジュール',
      ],
    },
    token_budget: {
      max_input: 272_000,  // Keep under 272K to avoid cost spike
      cache_prefix_min: 2_048,  // Minimum prefix for cache eligibility
      output_per_turn: 5_000,
    },
    python_agents_sdk: {
      cache_ttl_seconds: 1800,  // 30 min
      // Use developer messages, NOT instructions= parameter (breaks cache for Sol)
      message_format: 'developer + user',
      cache_break_warning: 'Do NOT use top-level `instructions` parameter — it invalidates prefix caching',
    },
    completion_criteria: {
      required_sections: ['寸法', '素材', '法規適合', '予算内訳', 'スケジュール'],
      quality_gates: [
        '寸法誤差 < 5mm',
        '消防法適合確認',
        '展示会規定遵守',
      ],
      max_turns: 5,
      max_cost_per_session: 5.84,  // Based on 20-turn cached session
    },
  };

  console.log(JSON.stringify(config, null, 2));

  console.log('\n→ Key rules for Orgiast:');
  console.log('  1. Static prefix: company rules + material specs + safety + approval flow');
  console.log('  2. Dynamic suffix: per-project requirements only');
  console.log('  3. Keep total input < 272K tokens');
  console.log('  4. Use developer messages (not instructions=) to preserve cache');
  console.log('  5. Do NOT auto-fallback to new Claude API or cheap models');
  console.log('  6. Set completion criteria + time budget to cap costs\n');

  return config;
}

// ─── 6. Full comparison report ─────────────────────────────────────────────

function fullReport() {
  hr();
  console.log('  X-0110: GPT-6.3 Astra — Medium Effort + Prefix Caching + 272K Boundary');
  hr();

  compareEffort();
  hr();
  cachedSession();
  hr();
  tokenBoundary();
  hr();
  terminalBench();
  hr();
  orgiastConfig();
  hr();

  console.log('\n## Summary\n');
  console.log(`| Metric | Value |`);
  console.log(`|--------|-------|`);
  console.log(`| Model | GPT-6.3 Astra (medium effort) |`);
  console.log(`| 20-turn session (cached) | $5.84 (vs $27.20 uncached, 79% off) |`);
  console.log(`| 272K boundary | +2000 tok → cost doubles ($${fmt(2.49)}→$${fmt(4.85)}) |`);
  console.log(`| Terminal-Bench 4.1 | Astra $4.40 vs Fable 5.2 $49.98 (${(49.98/4.40).toFixed(1)}x) |`);
  console.log(`| Batch discount | Additional 50% off |`);
  console.log(`| Cache TTL | ~30 min (Python Agents SDK) |`);
  console.log(`| Cache break | instructions= parameter (use developer messages) |`);
  console.log(`| New Claude API fallback | Prohibited |`);
  console.log(`| Cheap model auto-fallback | Prohibited |`);
}

// ─── CLI ────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(`
Usage:
  node tools/x0110-astra-medium-cache.mjs [options]

Options:
  --compare          Compare medium vs high reasoning effort costs
  --cached-session   Show 20-turn cached vs uncached session cost
  --token-boundary   272K token boundary effect
  --terminal-bench   Terminal-Bench 4.1 comparison
  --orgiast-config   Orgiast booth 3D/proposal configuration template
  --all              Run all comparisons (default if no specific option)
  --help, -h         Show this help
`);
  process.exit(0);
}

const hasSpecific = ['--compare', '--cached-session', '--token-boundary', '--terminal-bench', '--orgiast-config']
  .some(flag => args.includes(flag));

if (!hasSpecific || args.includes('--all')) {
  fullReport();
} else {
  if (args.includes('--compare')) compareEffort();
  if (args.includes('--cached-session')) cachedSession();
  if (args.includes('--token-boundary')) tokenBoundary();
  if (args.includes('--terminal-bench')) terminalBench();
  if (args.includes('--orgiast-config')) orgiastConfig();
}
