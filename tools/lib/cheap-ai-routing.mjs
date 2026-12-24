// cheap-ai-routing.mjs — cheap-ai-routing.json を安全に読み、カテゴリからレーンを引く
import os from 'node:os';
import { routeCandidate } from '../provider-routing.mjs';
import { modelLaneBlock } from './llm-model-health.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// tools/lib/cheap-ai-routing.mjs → tools/cheap-ai-routing.json
const ROUTING_FILE = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'cheap-ai-routing.json');

export function readCheapAiRouting(file) {
  try {
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof cfg !== 'object' || cfg === null || Array.isArray(cfg)) return { categories: {}, lanes: {} };
    return { categories: cfg.categories || {}, lanes: cfg.lanes || {} };
  } catch {
    return { categories: {}, lanes: {} };
  }
}

export function laneForCategory(category, cfg = null) {
  const cat = String(category || '').trim().toLowerCase();
  if (!cat) return null;
  if (!cfg) cfg = readCheapAiRouting(ROUTING_FILE);
  const entry = cfg.categories?.[cat];
  if (!entry || !entry.lane) return null;
  return {
    lane: entry.lane,
    provider: entry.provider,
    model: entry.model,
    fallback: entry.fallback || null,
  };
}

export function extractionFallback({ hasImages = false } = {}) {
  const { extraction } = readCheapAiRouting(ROUTING_FILE).categories;
  return hasImages ? extraction.imageFallback : extraction.fallback;
}

function categoryEntry(category, cfg) {
  return (cfg ?? readCheapAiRouting(ROUTING_FILE)).categories?.[String(category || '').trim().toLowerCase()];
}

export function excludedProviders(category, cfg) {
  return categoryEntry(category, cfg)?.excludeProviders ?? [];
}

export function autoStopConfig(category, cfg) {
  return { consecutiveFailures: 5, defaultHours: 6, ...categoryEntry(category, cfg)?.autoStop };
}

export function categoryCandidates(category, { home = process.env.ORGIAST_HOME || os.homedir(), cfg = readCheapAiRouting(ROUTING_FILE), health = true } = {}) {
  const entry = categoryEntry(category, cfg);
  const candidates = entry?.candidates ?? (entry?.provider && entry.model ? [{ provider: entry.provider, model: entry.model }] : []);
  const exclude = excludedProviders(category, cfg);
  const dir = path.join(home, '.claude');
  return candidates.filter(candidate => {
    const routed = routeCandidate(candidate);
    if (exclude.includes(candidate.provider) || exclude.includes(routed.provider)) return false;
    if (!health) return true;
    return !modelLaneBlock(dir, routed) && (routed === candidate || !modelLaneBlock(dir, candidate));
  });
}
