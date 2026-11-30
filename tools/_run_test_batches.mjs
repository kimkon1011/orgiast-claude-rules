import { readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const files = (await readdir('tools'))
  .filter(f => f.endsWith('.test.mjs') && f !== '_run_test_batches.mjs')
  .sort()
  .map(f => `tools/${f}`);

console.log(`Total test files: ${files.length}`);

function runNodeTest(batch) {
  return new Promise((resolve) => {
    const proc = spawn('node', ['--test', ...batch], {
      cwd: 'C:\\Users\\owner\\.claude\\auto-session-repo',
    });
    let output = '';
    proc.stdout.on('data', d => { output += d.toString(); });
    proc.stderr.on('data', d => { output += d.toString(); });
    proc.on('exit', (code, sig) => {
      resolve({ output, code });
    });
  });
}

const batchSize = 100;
const allFailures = [];

for (let i = 0; i < files.length; i += batchSize) {
  const batch = files.slice(i, i + batchSize);
  const batchNum = i / batchSize + 1;
  const totalBatches = Math.ceil(files.length / batchSize);
  console.log(`\n=== Batch ${batchNum}/${totalBatches} (${batch.length} files) ===`);

  const { output, code } = await runNodeTest(batch);

  const lines = output.split('\n');
  const failLines = lines.filter(l => l.includes('✖'));
  const passLine = lines.find(l => l.startsWith('ℹ pass'));
  const failCountLine = lines.find(l => l.startsWith('ℹ fail'));
  const durationLine = lines.find(l => l.includes('duration_ms'));

  console.log(`  pass=${passLine?.split(' ')[1] || '?'} fail=${failCountLine?.split(' ')[1] || '?'} ${durationLine || ''}`);

  if (failLines.length > 0) {
    console.log(`  FAILURES:`);
    failLines.forEach(l => console.log(`    ${l.trim()}`));
    allFailures.push(...failLines);
  } else if (code !== 0) {
    console.log(`  Exit code ${code} (no ✖ lines)`);
    lines.filter(l => l.includes('Error') || l.includes('error')).slice(0,5).forEach(l => console.log(`    ${l.trim()}`));
  } else {
    console.log(`  All pass ✓`);
  }
}

console.log(`\n=== RESULT: ${allFailures.length} failures across ${files.length} test files ===`);
if (allFailures.length > 0) {
  console.log('\nUnique failures:');
  const seen = new Set();
  allFailures.forEach(f => { const t = f.trim(); if (!seen.has(t)) { seen.add(t); console.log(`  ${t}`); } });
}
process.exit(allFailures.length > 0 ? 1 : 0);