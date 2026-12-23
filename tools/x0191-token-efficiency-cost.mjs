#!/usr/bin/env node

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const RATES = {
  astra: { input: 8, cachedInput: 0.4, output: 40 },
  luna: { input: 0.1, cachedInput: 0.01, output: 0.5 },
};

export function cost({ inputTokens, cachedTokens = 0, outputTokens, model, batch = false }) {
  const rate = RATES[model];
  if (!rate) throw new Error(`unknown model: ${model}`);
  if (cachedTokens > inputTokens) throw new Error('cachedTokens must not exceed inputTokens');
  const multiplier = batch ? 0.5 : 1;
  return multiplier * (
    ((inputTokens - cachedTokens) * rate.input) +
    (cachedTokens * rate.cachedInput) +
    (outputTokens * rate.output)
  ) / 1_000_000;
}

export function runBenchmark() {
  const requests = Array.from({ length: 100 }, (_, index) => ({
    id: index + 1,
    difficulty: index < 60 ? 'simple' : 'complex',
    inputTokens: 5_500,
    fixedPrefixTokens: 5_000,
    outputTokens: index < 60 ? 200 : 800,
  }));

  const baselineUsd = requests.reduce((sum, request) => sum + cost({
    inputTokens: request.inputTokens,
    outputTokens: request.outputTokens,
    model: 'astra',
  }), 0);

  const routedUsd = requests.reduce((sum, request) => sum + cost({
    inputTokens: request.inputTokens,
    cachedTokens: request.id === 1 ? 0 : request.fixedPrefixTokens,
    outputTokens: request.outputTokens,
    model: request.difficulty === 'simple' ? 'luna' : 'astra',
    batch: true,
  }), 0);

  const toolDefinitionsBefore = 55_000;
  const toolContextAfter = 8_700;
  return {
    benchmark: 'X-0191 booth-copy cost replay',
    requests: requests.length,
    mix: { simple: 60, complex: 40 },
    assumptions: {
      inputTokensPerRequest: 5_500,
      fixedPrefixTokens: 5_000,
      outputTokens: { simple: 200, complex: 800 },
      cacheWarmupRequests: 1,
      batchDiscount: 0.5,
      pricesUsdPerMillionTokens: RATES,
      priceObservedAt: '2026-12-21',
      note: 'Token counts are a deterministic replay scenario; no API request was sent.',
    },
    costs: {
      baselineAllAstraStandardUsd: Number(baselineUsd.toFixed(6)),
      optimizedCacheRouteBatchUsd: Number(routedUsd.toFixed(6)),
      savingsUsd: Number((baselineUsd - routedUsd).toFixed(6)),
      savingsPercent: Number(((1 - routedUsd / baselineUsd) * 100).toFixed(2)),
      costRatio: Number((baselineUsd / routedUsd).toFixed(2)),
    },
    contextEvidence: {
      toolDefinitionsBefore,
      toolContextAfter,
      reductionPercent: Number(((1 - toolContextAfter / toolDefinitionsBefore) * 100).toFixed(2)),
    },
    externalCalls: 0,
  };
}

function main() {
  const outputIndex = process.argv.indexOf('--output');
  const result = `${JSON.stringify(runBenchmark(), null, 2)}\n`;
  if (outputIndex !== -1) {
    const output = process.argv[outputIndex + 1];
    if (!output) throw new Error('--output requires a path');
    fs.writeFileSync(output, result, 'utf8');
  }
  process.stdout.write(result);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
