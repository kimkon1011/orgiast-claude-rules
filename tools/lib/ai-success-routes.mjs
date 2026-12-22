// 事故#104（実績のある成功経路を確認せず、できないと断定した）の再発防止。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config/ai-success-routes.json');

export function loadRoutes(file = DEFAULT_FILE) {
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(parsed) ? parsed : (parsed.routes ?? []);
}

export function findRoutes(text, { kind } = {}) {
  return loadRoutes().filter(route => (kind && route.kinds?.includes(kind)) || route.match?.some(word => String(text).includes(word)));
}

export function formatRoutes(routes) {
  return routes.map(route => `- 成功経路 ${route.id}（${route.observedAt} 成功）: ${route.route} ／ 人がやるのは ${route.humanOnly} だけ ／ 出典 ${route.boardRef}`).join('\n');
}
