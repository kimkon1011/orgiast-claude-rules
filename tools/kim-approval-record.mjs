#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import { isEntry } from './is-entry.mjs';
import { addApprovalRecord, listApprovalRecords } from './lib/send-approval.mjs';

export function main(argv = process.argv.slice(2), { home = process.env.ORGIAST_HOME || os.homedir(), now = Date.now() } = {}) {
  const command = argv[0];
  const val = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : ''; };
  if (command === 'list') {
    console.log(JSON.stringify(listApprovalRecords({ home }), null, 2));
    return 0;
  }
  if (command !== 'add') throw new Error('使い方: node tools/kim-approval-record.mjs add --quote <原文> --at <ISO> --channel beeper|line|discord --target <ID> --body-file <本文> | list');
  const quote = val('--quote');
  const approvedAt = val('--at');
  const channel = val('--channel');
  const target = val('--target');
  const bodyFile = val('--body-file');
  if (!quote || !approvedAt || !channel || !target || !bodyFile) throw new Error('add には --quote --at --channel --target --body-file がすべて必要です');
  const result = addApprovalRecord({ quote, approvedAt, channel, target, body: fs.readFileSync(bodyFile, 'utf8') }, { home, now });
  console.log(JSON.stringify(result.record, null, 2));
  return 0;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

