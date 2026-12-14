// cheap-ai-routing.mjs — cheap-ai-routing.json を安全に読み、カテゴリからレーンを引く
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
