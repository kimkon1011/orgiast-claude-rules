#!/usr/bin/env node
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';

const reason = '[SKIPPED-VERIFICATION] 中身の確認を省いています。node tools/llm-ask.mjs --batch-file input.jsonl --category classification で全件の本文を読み、確認した件数と結果を報告してください。';
const unread = /(?:1件ずつ|一件ずつ|個別に?|中身|本文|内容)(?:を|は|も|までは|については)*(?:(?:読んで|確認して|検証して|見て)(?:い?ません|い?ない|おりません)|読まず|確認せず|の確認を省略)/;
const shortcut = /プログラム(?:だけ|のみ)?で分類し(?:ました|た)|(?:キーワード|プログラム)(?:だけ|のみ)で(?:判定|分類|処理)(?!してい?ません|してい?ない|しない|せず|できない|しません)/;
const allWithCount = /全(?:件\(?)?[1-9][\d,]*件\)?|[1-9][\d,]*件(?:すべて|全て|全件)/;
const readBody = /(?:本文|中身|内容)(?:を|は)?(?:読んだ|読みました|確認した|確認しました|確認済み|精読した)(?!わけ|とは|ことに)/;
function verified(sentence) {
  const normalized = sentence.replace(allWithCount, '全件');
  return (normalized !== sentence || /全件.*\([1-9][\d,]*件\)/.test(sentence))
    && /全件(?:の)?(?:本文|中身|内容)/.test(normalized) && readBody.test(normalized);
}
const incident = /事故|再発防止|問題点|誤り|誤って|訂正|撤回|悪い例|失敗例|という問題|のが問題/;

export function checkUnread(text) {
  const sentences = String(text ?? '').normalize('NFKC').replace(/「[^」]*」|『[^』]*』/g, '')
    .replace(/[ \t]/g, '').split(/[。！？\n]/);
  if (sentences.some(s => verified(s) && !incident.test(s))) return null;
  return sentences.some(s => (unread.test(s) || shortcut.test(s)) && !incident.test(s)) ? reason : null;
}

export function checkResultWrite(input) {
  const { file_path, content } = input?.tool_input ?? {};
  if (input?.tool_name !== 'Write' || !/(?:^|[\\/])result\.json$/i.test(file_path ?? '')) return null;
  const values = [];
  try {
    JSON.parse(content, (_, value) => {
      if (typeof value === 'string') values.push(value);
      return value;
    });
  } catch { return checkUnread(content); }
  return checkUnread(values.join('\n'));
}

if (isEntry(import.meta.url)) {
  const { values } = parseArgs({ options: { file: { type: 'string' } } });
  const error = checkUnread(fs.readFileSync(values.file ?? 0, 'utf8'));
  if (error) { console.error(error); process.exitCode = 2; }
}
