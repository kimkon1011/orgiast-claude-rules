import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { rolloutMode } from '../gate-runtime.mjs';

// 正本がある通常配布と、同期途中で正本をまだ読めない場合を同じ条件で検証する。
export const missingKeepDeny = fileURLToPath(new URL('./missing-keep-deny.json', import.meta.url));
export function assertWarnAndFallback(name, options, fallback, label = name) {
  assert.equal(rolloutMode(name, options), 'warn', label);
  assert.equal(rolloutMode(name, { ...options, keepDenyFile: missingKeepDeny }), fallback, label);
}
