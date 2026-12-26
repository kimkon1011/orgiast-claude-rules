// 事故#103（既知の能力境界を同じ連絡に載せず、振込入力を人へ返した）の再発防止。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config/ai-capability-limits.json');

export function loadLimits(file = DEFAULT_FILE) {
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(parsed) ? parsed : (parsed.limits ?? []);
}

export function findLimits(text, { kind } = {}) {
  return loadLimits().filter(limit => (kind && limit.kinds?.includes(kind)) || limit.match?.some(word => String(text).includes(word)));
}

export function formatAlternatives(limits) {
  return limits.flatMap(limit => limit.alternatives ?? []).map(value => `- 代わりにできること: ${value}`).join('\n');
}
