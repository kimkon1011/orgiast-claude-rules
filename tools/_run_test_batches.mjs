import { readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const files = (await readdir(new URL('./', import.meta.url)))
  .filter(f => f.endsWith('.test.mjs'))
  .sort()
  .map(f => `tools/${f}`);

console.log(`Total test files: ${files.length}`);

function runNodeTest(batch) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--test', '--test-reporter=spec', ...batch], {
      cwd: repoRoot,
      windowsHide: true,
    });
    let output = '';
    proc.stdout.on('data', d => { output += d.toString(); });
    proc.stderr.on('data', d => { output += d.toString(); });
    proc.once('error', reject);
    proc.once('close', (code, signal) => {
      resolve({ output, code, signal });
    });
  });
}

const batchSize = 100;
const allFailures = [];
let failedBatches = 0;

for (let i = 0; i < files.length; i += batchSize) {
  const batch = files.slice(i, i + batchSize);
  const batchNum = i / batchSize + 1;
  const totalBatches = Math.ceil(files.length / batchSize);
  console.log(`\n=== Batch ${batchNum}/${totalBatches} (${batch.length} files) ===`);

  const { output, code, signal } = await runNodeTest(batch);

  const lines = output.split(/\r?\n/u);
  const failLines = lines.filter(l => l.includes('✖'));
  const passLine = lines.find(l => l.startsWith('ℹ pass'));
  const failCountLine = lines.find(l => l.startsWith('ℹ fail'));
  const durationLine = lines.find(l => l.includes('duration_ms'));

  console.log(`  pass=${passLine?.split(' ')[2] || '?'} fail=${failCountLine?.split(' ')[2] || '?'} ${durationLine || ''}`);

  if (code !== 0) failedBatches += 1;

  if (failLines.length > 0) {
    console.log(`  FAILURES:`);
    failLines.forEach(l => console.log(`    ${l.trim()}`));
    allFailures.push(...failLines);
  } else if (code !== 0) {
    console.log(signal ? `  Terminated by ${signal}` : `  Exit code ${code} (no ✖ lines)`);
    lines.filter(l => l.includes('Error') || l.includes('error')).slice(0,5).forEach(l => console.log(`    ${l.trim()}`));
  } else {
    console.log(`  All pass ✓`);
  }
}

console.log(`\n=== RESULT: ${failedBatches} failed batches across ${files.length} test files ===`);
if (allFailures.length > 0) {
  console.log('\nUnique failures:');
  const seen = new Set();
  allFailures.forEach(f => { const t = f.trim(); if (!seen.has(t)) { seen.add(t); console.log(`  ${t}`); } });
}
process.exitCode = failedBatches > 0 ? 1 : 0;
