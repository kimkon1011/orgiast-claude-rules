import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCanonicalFile } from './rules-canon.mjs';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'onboarding-sync.mjs');

test('rules-canon.mjs の静的 import が無く、動的 import が syncRepository の後にある', () => {
  const source = readCanonicalFile(script, 'utf8');
  // 静的 import が無いこと
  assert.doesNotMatch(source, /import\s+\{[^}]*convergeRuleNotices[^}]*\}\s+from\s+['"]\.\/rules-canon\.mjs['"]/);
  // convergeRuleNotices の宣言が動的 import だけであること（直接の import 文が無い）
  const staticImports = [...source.matchAll(/^import\s+.+from\s+['"].+['"];$/gm)];
  const canonImports = staticImports.filter((m) => m[0].includes('rules-canon'));
  assert.equal(canonImports.length, 0, 'rules-canon の静的 import が ' + canonImports.length + ' 件残っている');
  // 動的 import が syncRepository の呼び出しより後にあること
  const syncRepoIndex = source.indexOf('await syncRepository(now)');
  const dynamicImportIndex = source.indexOf('await import(pathToFileURL(path.join(canonicalRepo');
  assert.ok(syncRepoIndex >= 0, 'syncRepository(now) が見つからない');
  assert.ok(dynamicImportIndex >= 0, '動的 import が見つからない');
  assert.ok(dynamicImportIndex > syncRepoIndex, `動的 import(${dynamicImportIndex}) が syncRepository(${syncRepoIndex}) より前にある`);
  // 動的 import のパスが canonicalRepo/tools/rules-canon.mjs であること
  const dynamicLine = source.slice(dynamicImportIndex, source.indexOf('\n', dynamicImportIndex));
  assert.match(dynamicLine, /path\.join\(canonicalRepo, ['"]tools['"], ['"]rules-canon\.mjs['"]\)/);
  // キャッシュ回避クエリ（?t=...）が付いていること
  assert.match(dynamicLine, /\?t=\$\{Date\.now\(\)\}/);
});