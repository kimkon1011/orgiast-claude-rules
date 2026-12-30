#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { latestFacts, readFacts } from './lib/guest-facts.mjs';

const SOURCE = /\[出典[:：]\s*([^\]\n]*)\]/gu;
const COURTESY = /^(?:こんにちは|こんばんは|おはようございます|お世話になっております|(?:ご連絡|ご予約|ご利用|お問い合わせ)?ありがとうございます|(?:どうぞ|引き続き)?よろしくお願いいたします|[^\s。]{1,20}様|(?:署名[:：].+|.{0,20}(?:管理人|管理事務所|運営チーム|フロント|担当者|スタッフ)))[。！!、]*$/u;
const REQUEST = /(?:ご確認|お確かめ)ください[。！!]?$/u;
const GUEST_REQUEST = /(?:ご確認|お確かめ|お試し|差し込んで|入れて|抜いて|つないで|して|切って|開けて|閉めて)(?:みて)?ください|(?<!お待ち)(?<!待って)いただけます(?:でしょう)?か|(?:ご確認|操作)を?お願い(?:し|いたし)ます/u;
const EXCUSE = /担当者?(?:が|は|の)?不在|混み(?:合|あ)っ|多忙|手違い|行き違い|確認に時間(?:を要し|がかか)/u;
const ASSERT = /仕様|故障|できません|ご利用いただけません|ございました|不可/u;
const PRIMARY = /業者|管理者|公式/u;
const ALTERNATIVE = /代わりに|代替|そちらをご利用|ご利用いただけますので|代りに/u;
const INDEPENDENT = /別系統|別の系統|独立確認|原因が異な|独立(?:した|して|系統|電源)|系統が異な|原因(?:系統)?(?:を|は)?共有し(?:ない|ていない)|非共有|影響を受け(?:ない|ません)/u;
const PENDING = /確認中|確認しています|お待ちいただけ|確認しております|調査中|お待ち(?:ください|いただ|願)|お待ち[。！!]?$/u;
const DUE = /(?:午前|午後)?\d{1,2}(?:時|:\d{2})|\d+(?:分|時間|日)以内|(?:本日|今日|明日|午前|午後|今週)中|\d+日まで|明日まで/u;
const SORRY = /申し訳|お詫び|すみません|ごめんなさい/u;
const NEGATIVE = /利用いただけない|閉まっている|出ない|出ません|使えない|使えません|できない|できません|いただけません|不可|故障|利用停止|ありません|禁止|無料ではない/u;
const POSITIVE = /利用いただける|使用可|開いている|出る|出ます|使える|使えます|できる|できます|いただけます|利用可|可能|正常|あります|無料|許可/u;
const CONDITIONAL = /条件(?:付|つ)き|場合|なら|れば|とき|際は|ていると|ていないと|しないと|すると/u;
const CORRECTION = /誤り|訂正|誤案内|では(?:ない|ありません|ございません)|誤って/u;
const TIME = /(\d{1,2})(?:時(?:(\d{1,2})分)?|:(\d{2}))/u;
const UNCERTAIN = /未確認|不明|かどうか|確認中|ではない|ではありません|確認でき(?:ず|ない|ません)/u;

function reportedAvailable(row) {
  if (row.role !== 'guest_report') return false;
  // 別の箇所の不具合が併記されても、使えるという申告は残す。
  return row.fact.split(/[。、！？,]/u).some(part =>
    !/不可能|(?:可能|正常|利用可)では(?:ない|ありません)|かどうか|未確認/u.test(part)
    && (POSITIVE.test(part) || /出てい(?:る|ます)|使えてい(?:る|ます)|使えた|使用できた/u.test(part)));
}

function independent(value) {
  return INDEPENDENT.test(value) && !UNCERTAIN.test(value);
}

function minutes(text) {
  const m = text.match(TIME);
  return m ? Number(m[1]) * 60 + Number(m[2] ?? m[3] ?? 0) : null;
}

// 条件節の末尾と結果の極性を照合し、対象名の挿入や敬体への言い換えを許す。
function polarity(text) {
  if (NEGATIVE.test(text)) return -1;
  return POSITIVE.test(text) ? 1 : 0;
}

function compareCondition(sentence, row) {
  if (!row.condition) return 0;
  if (sentence.includes(row.condition)) return 1;
  const match = row.condition.match(CONDITIONAL);
  if (!match) return 0;
  const end = match.index + match[0].length;
  const clause = row.condition.slice(Math.max(0, end - 6), end);
  const index = sentence.indexOf(clause);
  if (index < 0) return 0;
  return polarity(row.condition.slice(end)) * polarity(sentence.slice(index + clause.length));
}

function sentences(text) {
  const result = [];
  for (const line of text.split(/\r?\n/)) {
    const start = result.length;
    let last;
    // 注記内の句読点は文境界にしない。句点の前後どちらの注記も受け取る。
    for (const part of line.split(/(\[出典[:：][^\]]*\])/u)) {
      const note = [...part.matchAll(SOURCE)][0];
      if (note) {
        if (last && note[1].trim()) last.sources.push(note[1].trim());
        continue;
      }
      for (const sentence of part.split(/(?<=[。！？!?])/u).map(s => s.trim()).filter(Boolean)) {
        last = { sentence, sources: [] };
        result.push(last);
      }
    }
    // 確認依頼＋理由の二文に限り、末尾の出典を共用する。
    const prior = result.at(-2);
    if (last?.sources.length && result.length >= start + 2 && REQUEST.test(prior.sentence)
        && !ASSERT.test(prior.sentence) && !prior.sources.length) prior.sources = last.sources;
  }
  return result.filter(({ sentence }) => !COURTESY.test(sentence));
}

function mentions(text, subject) {
  const target = subject.normalize('NFKC').trim();
  if (text.includes(target)) return true;
  // 「対象の属性」では助詞の挿入と対象末尾の表記差を許す。属性だけでは一致させない。
  const parts = target.split('の');
  if (parts.length < 2) return false;
  const head = parts[0];
  return text.includes(head.length >= 3 ? head.slice(0, -1) : head)
    && parts.slice(1).every(term => text.includes(term));
}

function contradicts(sentence, row) {
  const claim = sentence.normalize('NFKC');
  if (!mentions(claim, row.subject) || /[？?]$/.test(claim)) return false;
  const fact = row.fact.normalize('NFKC');
  const a = minutes(claim), b = minutes(fact);
  if (a != null && b != null && a !== b) return true;
  if (CONDITIONAL.test(claim)) return compareCondition(claim, row) < 0;
  if (CORRECTION.test(claim) && NEGATIVE.test(claim)) return NEGATIVE.test(fact);
  if (NEGATIVE.test(claim)) return !NEGATIVE.test(fact) && POSITIVE.test(fact);
  return POSITIVE.test(claim) && (NEGATIVE.test(fact) || CONDITIONAL.test(fact) || !!row.condition?.trim());
}

function evidence(row) {
  return [row.id, row.subject, row.fact, row.condition, row.source].filter(Boolean).join(' / ');
}

export function judge({ text, facts = [], instructionFacts = [], guest = false }) {
  const findings = [];
  const add = (code, sentence, fix) => findings.push({ code, sentence, fix });
  const rows = latestFacts(facts);
  const body = sentences(text);
  const reports = new Set(rows.filter(row => row.role === 'guest_report').map(row => row.id));
  if (guest && !reports.size) add('MISSING_GUEST_REPORT', '', 'ゲストの申告を台帳に記録してください。');
  for (const { sentence, sources } of body) {
    const cited = rows.filter(row => sources.some(s => s === row.id || s === row.source));
    if (guest) {
      for (const row of cited) {
        if (row.ruledOut?.trim()) add('CITES_RULED_OUT', sentence, row.id + ' は除外済みです。' + row.ruledOut);
      }
      if (GUEST_REQUEST.test(sentence) && !cited.some(row =>
        row.role === 'guest_report' || row.explains?.some(id => reports.has(id)))) {
        add('REQUEST_WITHOUT_MATCH', sentence, 'ゲストの申告か、その症状を説明できる事実を出典にしてください。');
      }
      if (EXCUSE.test(sentence)) add('EXCUSE', sentence, 'こちらの事情を省き、対応内容を伝えてください。');
    }
    if (!sources.length) add('NO_SOURCE', sentence, '文末に[出典: …]を付けてください。');
    if (ASSERT.test(sentence) && !sources.some(s => PRIMARY.test(s)) && !cited.length) {
      add('ASSERTION_WITHOUT_PRIMARY', sentence, '有効な事実IDまたは一次情報を明記してください。');
    }
    for (const row of rows) {
      if (contradicts(sentence, row)) add('CONTRADICTS_FACTS', sentence, '最新の事実と照合してください。 ' + evidence(row));
    }
    if (ALTERNATIVE.test(sentence) && !sources.some(independent)
        && !cited.some(row => independent(row.fact)
          || (guest && reportedAvailable(row)))) {
      add('ALTERNATIVE_SHARES_CAUSE', sentence, '代替手段が同じ原因の影響を受けない根拠を付けてください。');
    }
    if (PENDING.test(sentence) && !DUE.test(sentence.normalize('NFKC'))) {
      add('PENDING_WITHOUT_DUE', sentence, '回答する期限を明記してください。');
    }
  }
  if (guest) {
    // 同じ対象でも、未対応の案内は最新の1件にまとめない。
    const citedSources = new Set(body.flatMap(({ sources }) => sources));
    for (const row of facts) {
      if (row.role !== 'our_statement' || row.open !== true || row.supersededBy || row.superseded_by) continue;
      if (citedSources.has(row.id) || citedSources.has(row.source)) continue;
      add('PRIOR_STATEMENT_UNADDRESSED', row.fact, '以前の案内・約束に触れ、出典を付けてください。 ' + evidence(row));
    }
  }
  if (body.length && body.every(({ sentence }) => SORRY.test(sentence) && !/確認|対応|連絡|伺い|手配|ください/u.test(sentence))) {
    add('PENDING_WITHOUT_DUE', text, 'お詫びに続けて次の対応と回答期限を示してください。');
  }
  const instructions = Array.isArray(instructionFacts) ? instructionFacts : [instructionFacts];
  for (const item of instructions) {
    for (const { sentence } of sentences(typeof item === 'string' ? item : item.subject + 'は' + item.fact)) {
      for (const row of rows) {
        if (!contradicts(sentence, row)) continue;
        const addressed = body.some(({ sentence: s }) => mentions(s.normalize('NFKC'), row.subject)
          && (CORRECTION.test(s) || s.includes(row.fact) || compareCondition(s, row) > 0));
        if (!addressed) add('INSTRUCTION_FACT_UNCHECKED', sentence, '指示との相違を説明してください。 ' + evidence(row));
      }
    }
  }
  return { ok: !findings.length, findings };
}

function fileArg(argv, flag) {
  const path = argv[argv.indexOf(flag) + 1];
  if (!argv.includes(flag) || !path || path.startsWith('--')) throw new Error(flag + ' のファイルが必要です');
  return path;
}

export function checkFiles(text, argv) {
  const { facts, findings } = readFacts(fileArg(argv, '--facts'));
  const instructionFacts = argv.includes('--instruction-file') ? fs.readFileSync(fileArg(argv, '--instruction-file'), 'utf8') : '';
  findings.push(...judge({ text, facts, instructionFacts, guest: argv.includes('--guest') }).findings);
  return { ok: !findings.length, findings };
}

export function main(argv = process.argv.slice(2)) {
  const out = argv.includes('--out') ? fileArg(argv, '--out') : null;
  const existing = out && fs.statSync(out, { throwIfNoEntry: false });
  if (existing) {
    for (const flag of ['--text-file', '--facts', '--instruction-file']) {
      const input = argv.includes(flag) && argv[argv.indexOf(flag) + 1];
      const stat = input && fs.statSync(input, { throwIfNoEntry: false });
      if (stat && stat.dev === existing.dev && stat.ino === existing.ino) throw new Error('--out は入力と別のファイルにしてください');
    }
  }
  let result;
  try {
    const text = fs.readFileSync(fileArg(argv, '--text-file'), 'utf8');
    result = checkFiles(text, argv);
    if (out && result.ok) fs.writeFileSync(out, text.replace(/[^\S\r\n]*\[出典[:：][^\]\r\n]*\][^\S\r\n]*/gu, ''));
  } finally {
    if (existing && !result?.ok) fs.truncateSync(out);
  }
  if (argv.includes('--json')) console.log(JSON.stringify(result));
  else if (result.ok) console.log('ゲスト向け説明文: 合格');
  else for (const f of result.findings) console.error(f.code, f.sentence, f.fix);
  return result.ok ? 0 : 2;
}
if (isEntry(import.meta.url)) {
  try { process.exitCode = main(); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
