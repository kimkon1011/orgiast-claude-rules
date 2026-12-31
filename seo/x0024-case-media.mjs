#!/usr/bin/env node
// X-0024: 本体は tools/x0024-case-media.mjs（テストを tools/ に置くため）。ここは seo/ からの入口。
import { pathToFileURL } from 'node:url';
import { main } from '../tools/x0024-case-media.mjs';

export * from '../tools/x0024-case-media.mjs';

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = await main();
