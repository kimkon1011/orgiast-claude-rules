import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { placeAbsoluteBlock, extractAbsoluteRules } from 'file:///C:/Users/user/.claude/nightly-repo/tools/onboarding-sync.mjs';

const claudeMd = fs.readFileSync(path.join(os.homedir(), '.claude', 'CLAUDE.md'), 'utf8');
const onboarding = fs.readFileSync('C:/Users/user/.claude/nightly-repo/ONBOARDING.md', 'utf8');
const rules = extractAbsoluteRules(onboarding);
const after = placeAbsoluteBlock(claudeMd, rules);
console.log('現在CLAUDE.mdにブロックあり:', claudeMd.includes('orgiast-block:presend-reply-check'));
console.log('同期後にブロック残存:', after.includes('orgiast-block:presend-reply-check'));
console.log('抽出した絶対ルール長:', rules.length);
