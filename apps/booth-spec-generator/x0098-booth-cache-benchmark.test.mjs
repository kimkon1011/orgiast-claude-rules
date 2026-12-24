// apps/booth-spec-generator/x0098-booth-cache-benchmark.test.mjs — X-0098 ベンチマークのテスト
// node --test apps/booth-spec-generator/x0098-booth-cache-benchmark.test.mjs

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let _m;
async function load() {
  if (!_m) _m = await import('./x0098-booth-cache-benchmark.mjs');
  return _m;
}

describe('X-0098 Booth Cache Benchmark', async () => {
  let m;
  before(async () => { m = await load(); });

  it('モジュールがエラーなく読み込める', () => {
    assert.ok(m);
  });

  it('CLIがコンパクトモードでエラーなく実行できる', async () => {
    const { execSync } = await import('node:child_process');
    const result = execSync(
      `node "${path.join(__dirname, 'x0098-booth-cache-benchmark.mjs')}" --compact`,
      { encoding: 'utf8', timeout: 15000 }
    );
    const parsed = JSON.parse(result.trim());
    assert.ok(typeof parsed.requests === 'number');
    assert.ok(parsed.requests > 0);
    assert.ok(typeof parsed.rawCost === 'number');
    assert.ok(typeof parsed.roundCost === 'number');
    assert.ok(typeof parsed.roundHitRate === 'number');
    assert.ok(typeof parsed.prefixCost === 'number');
    assert.ok(typeof parsed.prefixHitRate === 'number');
    assert.ok(typeof parsed.savingsPct === 'number');
    // PREFIX戦略のコストがRAWより低いことを確認
    assert.ok(parsed.prefixCost < parsed.rawCost);
    // PREFIX戦略のヒット率がROUNDより高いことを確認
    assert.ok(parsed.prefixHitRate > parsed.roundHitRate);
  });

  it('出力レポートが正しいパスに生成される', async () => {
    const reportPath = path.resolve(__dirname, '../../outputs/X-0098/token-measurement-report.md');
    assert.ok(fs.existsSync(reportPath), 'レポートファイルが存在すること');
    const content = fs.readFileSync(reportPath, 'utf8');
    assert.ok(content.includes('# X-0098 トークン計測レポート'), 'レポートのタイトルが正しいこと');
    assert.ok(content.includes('RAW'), 'RAW戦略の記載があること');
    assert.ok(content.includes('ROUND'), 'ROUND戦略の記載があること');
    assert.ok(content.includes('PREFIX'), 'PREFIX戦略の記載があること');
  });
});