#!/usr/bin/env node
import fs from 'node:fs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';

function unsetWatchPolling() {
  const { CLAUDE_ENV_FILE: file, CHOKIDAR_USEPOLLING, CHOKIDAR_INTERVAL } = process.env;
  if (!file || CHOKIDAR_USEPOLLING !== '1' || CHOKIDAR_INTERVAL !== '10000') return;
  const line = 'unset CHOKIDAR_USEPOLLING CHOKIDAR_INTERVAL';
  try {
    const content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (content.split(/\r?\n/).includes(line)) return;
    const separator = content && !content.endsWith('\n') ? '\n' : '';
    fs.appendFileSync(file, separator + line + '\n');
  } catch { /* 書き込み失敗でセッション開始を妨げない */ }
}

try {
  const input = JSON.parse(await readStdinWithTimeout());
  if (input.hook_event_name === 'SessionStart') unsetWatchPolling();
} catch { /* 入力不備でもセッション開始を妨げない */ }
