#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { judgeInstruction, classifyRecipient, decideMode, judgeCorrection } from './lib/send-instruction-judge.mjs';

const readConfig = () => JSON.parse(fs.readFileSync(new URL('../config/send-instruction-judge.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const value = (args, name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const help = `Usage:
  node tools/send-instruction-judge.mjs judge --text <発言> [--channel line] [--deadline-today] [--unverified amount,date] [--new-commitments] [--json]
  node tools/send-instruction-judge.mjs correction --instruction <発言> --original-file <f> --revised-file <f> [--facts-verified] [--channel line] [--json]`;

export function run(args = process.argv.slice(2)) {
  if (!args.length || args.includes('--help') || args.includes('-h')) return { help };
  const config = readConfig(), command = args[0], channelArg = value(args, '--channel');
  if (command === 'judge') {
    const text = value(args, '--text'); if (!text) throw Error('--text が必要です');
    const judged = judgeInstruction(text, { config, deadlineToday: args.includes('--deadline-today') });
    if (channelArg) judged.channel = channelArg;
    const recipientClass = classifyRecipient(judged.recipientName, { channel: judged.channel, recipientCount: judged.recipientCount, config });
    const decision = decideMode(judged, recipientClass, { channel: judged.channel,
      unverifiedFacts: String(value(args, '--unverified') || '').split(',').filter(Boolean), newCommitments: args.includes('--new-commitments') });
    return { ...judged, recipientClass, mode: decision.mode, reasons: [...judged.reasons, ...decision.reasons] };
  }
  if (command === 'correction') {
    const instructionText = value(args, '--instruction'), originalFile = value(args, '--original-file'), revisedFile = value(args, '--revised-file');
    if (!instructionText || !originalFile || !revisedFile) throw Error('--instruction・--original-file・--revised-file が必要です');
    const instruction = judgeInstruction(instructionText, { config });
    const channel = channelArg || instruction.channel;
    const recipientClass = classifyRecipient(instruction.recipientName, { channel, recipientCount: instruction.recipientCount, config });
    return judgeCorrection({ instruction, original: fs.readFileSync(originalFile, 'utf8'), revised: fs.readFileSync(revisedFile, 'utf8'),
      recipientClass, channel, factsVerified: args.includes('--facts-verified') });
  }
  throw Error(`不明なcommand: ${command}`);
}

if (isEntry(import.meta.url)) {
  try {
    const output = run();
    if (output.help) console.log(output.help);
    else if (process.argv.includes('--json')) console.log(JSON.stringify(output));
    else console.log([`判定: ${output.kind || output.action}`, output.recipientName && `宛先: ${output.recipientName}（${output.recipientClass}）`, output.mode && `mode: ${output.mode}`, `理由: ${(output.reasons || []).join('／')}`].filter(Boolean).join('\n'));
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
