#!/usr/bin/env node
// 中継翻訳（relay translation）CLI。
// AI生成の日本語SEO記事を別言語（既定は中国語）へ翻訳し、日本語へ再翻訳することで
// AI特有の定型表現を崩して自然な日本語に近づける。固有名詞・数値・URLはプレースホルダで保護する。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const LANGUAGE_NAMES = {
  ja: '日本語', zh: '中国語', ko: '韓国語', en: '英語', fr: 'フランス語',
  de: 'ドイツ語', es: 'スペイン語', ru: 'ロシア語', hi: 'ヒンディー語', ar: 'アラビア語',
};

const TOKEN = (i) => `⟦P${i}⟧`;
const TOKEN_RE = /[⟦\[]\s*P\s*(\d+)\s*[⟧\]]/g;

// 翻訳で壊れてはいけないものを先に保護する。順序は「長い/具体的なもの」から。
const PROTECT_PATTERNS = [
  { kind: 'url', re: /https?:\/\/[^\s<>"'）)】」]+/g },
  { kind: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { kind: 'date', re: /\d{4}年\d{1,2}月\d{1,2}日|\d{4}[-/]\d{1,2}[-/]\d{1,2}/g },
  { kind: 'number', re: /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:%|％|円|万円|名|社|件|人|坪|㎡|m²|m2|回|時間|分|秒|kg|mm|cm)/g },
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 用語集は [{ ja, zh }] / { terms: [...] } / JSON文字列 / "日本語<TAB>中国語" の行テキストを受け付ける。
export function parseGlossary(input) {
  if (!input) return [];
  let data = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) data = JSON.parse(trimmed);
    else {
      return trimmed.split(/\r?\n/).map((line) => {
        const [ja, zh] = line.split(/\t|\s*=>\s*|\s*,\s*/).map((s) => s?.trim());
        return ja ? { ja, zh: zh || '' } : null;
      }).filter(Boolean);
    }
  }
  const list = Array.isArray(data) ? data : (data.terms || data.glossary || []);
  return list.map((entry) => (typeof entry === 'string'
    ? { ja: entry, zh: '' }
    : { ja: String(entry.ja ?? entry.source ?? entry.term ?? ''), zh: String(entry.zh ?? entry.target ?? '') }))
    .filter((entry) => entry.ja);
}

// 保護対象を ⟦P#⟧ に置き換える。tokens[n] が元の文字列。
export function maskText(text, glossary = []) {
  const tokens = [];
  let masked = String(text ?? '');
  const protect = (value) => {
    const token = TOKEN(tokens.length);
    tokens.push(value);
    return token;
  };

  for (const { re } of PROTECT_PATTERNS) {
    masked = masked.replace(re, (match) => protect(match));
  }

  // 用語集は長い語から置換し、部分一致の取り違えを避ける。
  const terms = [...glossary].filter((g) => g.ja).sort((a, b) => b.ja.length - a.ja.length);
  for (const term of terms) {
    masked = masked.replace(new RegExp(escapeRegExp(term.ja), 'g'), () => protect(term.ja));
  }

  return { masked, tokens };
}

export function unmaskText(text, tokens = []) {
  return String(text ?? '').replace(TOKEN_RE, (whole, index) => {
    const value = tokens[Number(index)];
    return value === undefined ? whole : value;
  });
}

export function buildTranslationPrompt({ text, from = 'ja', to = 'zh' }) {
  const fromName = LANGUAGE_NAMES[from] || from;
  const toName = LANGUAGE_NAMES[to] || to;
  return [
    `あなたはプロの翻訳者です。次の${fromName}のテキストを${toName}に翻訳してください。`,
    '',
    '守る条件:',
    '- 意味・事実・数値・固有名詞を変えない',
    '- ⟦P0⟧ のようなプレースホルダは翻訳せず、一字も変えずにそのまま残す',
    `- 自然な${toName}として読める文体にする`,
    '- 説明・前置き・後書きを付けず、翻訳文だけを出力する',
    '',
    '---',
    text,
  ].join('\n');
}

// 長文を段落境界で分割する。1段落が上限を超える場合は句点で切る。
export function chunkText(text, maxChars = 4000) {
  const source = String(text ?? '');
  if (!maxChars || source.length <= maxChars) return [source];
  const paragraphs = source.split(/(\n\s*\n)/);
  const chunks = [];
  let current = '';
  const push = () => {
    if (current) chunks.push(current);
    current = '';
  };
  for (const part of paragraphs) {
    if (part.length <= maxChars) {
      if (current.length + part.length > maxChars) push();
      current += part;
      continue;
    }
    push();
    const sentences = part.split(/(?<=[。．！？!?])/);
    for (const sentence of sentences) {
      if (sentence.length > maxChars) {
        for (let i = 0; i < sentence.length; i += maxChars) chunks.push(sentence.slice(i, i + maxChars));
        continue;
      }
      if (current.length + sentence.length > maxChars) push();
      current += sentence;
    }
  }
  push();
  return chunks.length ? chunks : [source];
}

async function translateInChunks(text, { translate, from, to, maxChars }) {
  const chunks = chunkText(text, maxChars);
  const outputs = [];
  for (const chunk of chunks) {
    if (!chunk.trim()) { outputs.push(chunk); continue; }
    outputs.push(await translate(chunk, { from, to }));
  }
  return outputs.join('');
}

// translate: async (text, { from, to }) => string。テストでは偽の翻訳関数を注入できる。
export async function relayTranslate({
  text, translate, via = 'zh', source = 'ja', target = 'ja', glossary = [], maxChars = 4000,
}) {
  if (typeof translate !== 'function') throw new TypeError('translate function is required');
  const vias = (Array.isArray(via) ? via : String(via).split(','))
    .map((value) => value.trim()).filter(Boolean);
  if (!vias.length) throw new Error('via language is required');

  const { masked, tokens } = maskText(text, glossary);
  const hops = [];
  let current = masked;
  let from = source;
  for (const to of [...vias, target]) {
    if (to === from) continue;
    current = await translateInChunks(current, { translate, from, to, maxChars });
    hops.push({ from, to });
    from = to;
  }

  return { text: unmaskText(current, tokens), masked, hops, tokens };
}

// llm-ask.mjs 経由の実翻訳。プロンプトは一時ファイルで渡す（Windowsの引数長対策）。
export function llmAskTranslator({ provider = 'gemini', timeoutMs = 120000, llmAskPath = path.join(HERE, 'llm-ask.mjs') } = {}) {
  return async (text, { from, to }) => {
    const prompt = buildTranslationPrompt({ text, from, to });
    const tmp = path.join(os.tmpdir(), `relay-translate-${process.pid}-${Date.now()}.txt`);
    fs.writeFileSync(tmp, prompt, 'utf8');
    try {
      const result = spawnSync(process.execPath, [
        llmAskPath, '--provider', provider, '--category', 'other', '--max', '8192', '--prompt-file', tmp,
      ], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 20 * 1024 * 1024, windowsHide: true });
      if (result.error) throw result.error;
      if (result.status !== 0) {
        throw new Error(`llm-ask failed (exit ${result.status}): ${(result.stderr || '').trim().slice(0, 500)}`);
      }
      return stripCodeFence(result.stdout).trim();
    } finally {
      try { fs.unlinkSync(tmp); } catch { /* 一時ファイルは無くてもよい */ }
    }
  };
}

export function stripCodeFence(text) {
  const trimmed = String(text ?? '').trim();
  const fenced = trimmed.match(/^```[^\n]*\n([\s\S]*?)\n```$/);
  return fenced ? fenced[1] : trimmed;
}

function usage() {
  return [
    '使い方: node tools/relay-translate.mjs [--file PATH] [options]',
    '',
    '  --via zh[,ru,hi]       経由言語（既定 zh、カンマ区切りで多段）',
    '  --source ja            原文の言語（既定 ja）',
    '  --target ja            最終出力の言語（既定 ja）',
    '  --provider gemini      翻訳に使う llm-ask プロバイダ',
    '  --glossary PATH|JSON   用語集（JSON [{ja,zh}] または TSV 行）',
    '  --max-chars 4000       1回の翻訳に渡す最大文字数',
    '  --compare              原文と結果を並べて出力',
    '  --json                 結果をJSONで出力',
    '  --dry-run              翻訳APIを呼ばず、マスク結果とプロンプトだけ表示',
    '  --help                 このヘルプ',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { via: 'zh', source: 'ja', target: 'ja', provider: 'gemini', glossary: '', maxChars: 4000 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} requires a value`);
      i += 1;
      return value;
    };
    switch (arg) {
      case '--file': case '-f': opts.file = next(); break;
      case '--via': opts.via = next(); break;
      case '--source': opts.source = next(); break;
      case '--target': opts.target = next(); break;
      case '--provider': opts.provider = next(); break;
      case '--glossary': opts.glossary = next(); break;
      case '--max-chars': opts.maxChars = Number(next()); break;
      case '--compare': opts.compare = true; break;
      case '--json': opts.json = true; break;
      case '--dry-run': opts.dryRun = true; break;
      case '--help': case '-h': opts.help = true; break;
      default:
        if (arg.startsWith('--')) throw new Error(`unknown option: ${arg}`);
        opts.text = opts.text ? `${opts.text} ${arg}` : arg;
    }
  }
  return opts;
}

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (error) {
    console.error(error.message); console.error(usage()); process.exit(2);
  }
  if (opts.help) { console.log(usage()); return; }

  const input = opts.file
    ? fs.readFileSync(path.resolve(opts.file), 'utf8')
    : (opts.text || fs.readFileSync(0, 'utf8'));
  if (!input.trim()) { console.error('入力テキストが空です'); process.exit(2); }

  let glossary = [];
  try { glossary = parseGlossary(opts.glossary); } catch (error) {
    console.error(`用語集を読めません: ${error.message}`); process.exit(2);
  }

  if (opts.dryRun) {
    const { masked, tokens } = maskText(input, glossary);
    const vias = opts.via.split(',').map((v) => v.trim()).filter(Boolean);
    const prompts = [];
    let from = opts.source;
    for (const to of [...vias, opts.target]) {
      if (to === from) continue;
      prompts.push({ from, to, prompt: buildTranslationPrompt({ text: from === opts.source ? masked : '⟪前段の出力⟫', from, to }) });
      from = to;
    }
    if (opts.json) console.log(JSON.stringify({ masked, tokens, prompts }, null, 2));
    else {
      console.log('=== マスク済み原文 ===');
      console.log(masked);
      prompts.forEach((p, i) => {
        console.log(`\n=== プロンプト ${i + 1} (${p.from}→${p.to}) ===`);
        console.log(p.prompt);
      });
    }
    return;
  }

  const result = await relayTranslate({
    text: input,
    translate: llmAskTranslator({ provider: opts.provider }),
    via: opts.via,
    source: opts.source,
    target: opts.target,
    glossary,
    maxChars: opts.maxChars,
  });

  if (opts.json) {
    console.log(JSON.stringify({ text: result.text, masked: result.masked, hops: result.hops }, null, 2));
  } else if (opts.compare) {
    console.log('=== 原文 ===');
    console.log(input.trim());
    console.log('\n=== 中継翻訳後 ===');
    console.log(result.text.trim());
  } else {
    console.log(result.text.trim());
  }
}

if (isEntry(import.meta.url)) {
  main().catch((error) => { console.error(error.stack || error.message); process.exit(3); });
}
