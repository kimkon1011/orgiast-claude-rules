import { parseArgs } from 'node:util';
import { ensureBackupsPrivate } from './lib/backup-private.mjs';

async function main() {
  const { values } = parseArgs({ options: {
    owner: { type: 'string', multiple: true },
    'dry-run': { type: 'boolean', default: false },
  } });
  if (!values.owner?.length) throw new Error('Missing owner');
  for (const owner of new Set(values.owner)) {
    // Drive の応答が止まっても、呼び出し元のバックアップを待たせ続けない。
    const timeout = setTimeout(() => {
      console.log(JSON.stringify({ owner, ok: false, reason: 'timeout' }));
      process.exit(1);
    }, 300_000);
    try {
      const result = await ensureBackupsPrivate({ owner, dryRun: values['dry-run'] });
      console.log(JSON.stringify(result));
      if (!result.ok) process.exitCode = 1;
    } catch (error) {
      // OAuth / Drive errors may contain credentials or response bodies.
      const status = /^([45]\d\d)\b/.exec(error.message)?.[1];
      console.log(JSON.stringify({ owner, ok: false, reason: status ? 'http-' + status : 'check-error' }));
      process.exitCode = 1;
    } finally {
      clearTimeout(timeout);
    }
  }
}

main().catch(() => {
  console.error('Usage: node tools/backup-private.mjs --owner <mail> [--owner <mail> ...] [--dry-run]');
  process.exitCode = 1;
});
