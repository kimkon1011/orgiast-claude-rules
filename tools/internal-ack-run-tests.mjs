import fs from 'node:fs';
import path from 'node:path';
import { runAll } from './internal-ack-cases.mjs';

const args = process.argv.slice(2);
let outDir = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out' && i + 1 < args.length) {
    outDir = args[i + 1];
    i++;
  }
}

const results = runAll();
const passCount = results.filter(r => r.pass).length;
const failCount = results.length - passCount;

if (outDir) {
  fs.mkdirSync(outDir, { recursive: true });

  // cases.json
  const jsonData = JSON.stringify(results, (key, value) => {
    if (key === 'input') return '${shorten}';
    return value;
  }, 2);
  fs.writeFileSync(path.join(outDir, 'cases.json'), jsonData, 'utf-8');

  // results.md
  const lines = [];
  lines.push('| ケース | 過去の失敗 | 入力（短い要約） | 期待 | 実際（要約） | 合否 |');
  lines.push('|--------|------------|-------------------|------|-------------|------|');
  for (const r of results) {
    const inputSummary = typeof r.input === 'object' ? Object.keys(r.input).join(', ') : String(r.input);
    const actualSummary = r.actual ? JSON.stringify(r.actual).slice(0, 120) : '（例外）';
    const failuresSummary = r.failures.length > 0 ? r.failures.join('; ') : 'なし';
    const passMark = r.pass ? '✅' : '❌';
    lines.push(`| ${r.id} | ${failuresSummary} | ${inputSummary} | (仕様通り) | ${actualSummary} | ${passMark} |`);
  }
  fs.writeFileSync(path.join(outDir, 'results.md'), lines.join('\n'), 'utf-8');
}

console.log(`${results.length} tests, ${passCount} passed, ${failCount} failed`);
if (failCount > 0) {
  for (const r of results) {
    if (!r.pass) {
      console.error(`FAIL: ${r.id} - ${r.title}`);
      for (const f of r.failures) {
        console.error(`  ${f}`);
      }
    }
  }
  process.exit(1);
}
