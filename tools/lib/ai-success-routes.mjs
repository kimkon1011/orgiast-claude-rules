// 事故#104（実績のある成功経路を確認せず、できないと断定した）の再発防止。
import { matchesRoute } from './user-burden-preflight.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config/ai-success-routes.json');

export function loadRoutes(file = DEFAULT_FILE) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const routes = Array.isArray(parsed) ? parsed : parsed.routes;
    return Array.isArray(routes) ? routes.filter(r => typeof r?.id === 'string' && typeof r.route === 'string') : [];
  } catch {
    // 同期中でも、台帳に依存しない証跡の検査は続ける。
    return [];
  }
}

export function findRoutes(text, { kind } = {}) {
  return loadRoutes().filter(route => (kind && route.kinds?.includes(kind)) || matchesRoute(String(text), route));
}

export function formatRoutes(routes) {
  return routes.map(route => {
    const result = route.completed === false ? route.result : '成功';
    return `- 成功経路 ${route.id}（${route.observedAt} ${result}）: ${route.route} ／ ${route.humanOnly === 'なし' ? '本人の操作は不要' : `人がやるのは ${route.humanOnly} だけ`} ／ 出典 ${route.boardRef ?? route.source}`;
  }).join('\n');
}
