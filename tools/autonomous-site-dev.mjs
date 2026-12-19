#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const ALLOWED_PROVIDERS = ['gemini','groq','deepseek','kimi','openrouter'];
const FALLBACK_PROVIDERS = ['gemini','groq','deepseek'];

export function collectHtmlFiles(target) {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && ['node_modules', '.git'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.html') files.push(full);
    }
  };
  const stat = fs.statSync(target);
  if (stat.isDirectory()) walk(target);
  else if (stat.isFile() && path.extname(target).toLowerCase() === '.html') files.push(target);
  return files.sort();
}

export function auditHtml(html, page) {
  const findings = [];
  const add = (rule, severity, message) => findings.push({ page, rule, severity, message });
  const tags = (name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [];
  const text = (name) => {
    const match = html.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
    return match ? match[1].replace(/<[^>]*>/g, '').trim() : null;
  };
  const meta = (key) => {
    for (const tag of tags('meta')) {
      const name = tag.match(/\b(?:name|property)\s*=\s*["']([^"']*)["']/i)?.[1];
      if (name?.toLowerCase() !== key.toLowerCase()) continue;
      return tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] ?? '';
    }
    return null;
  };
  if (!/<html\b[^>]*\blang\s*=\s*["'][^"']+["'][^>]*>/i.test(html)) add('html-lang', 'high', '<html> tag is missing lang attribute');
  if (meta('viewport') === null) add('viewport-meta', 'high', '<meta name="viewport"> is missing');
  const title = text('title');
  if (!title) add('title-missing', 'high', '<title> is missing');
  else if (title.length < 10 || title.length > 60) add('title-length', 'medium', `<title> length is ${title.length}, should be between 10-60 characters`);
  const description = meta('description');
  if (!description) add('description-missing', 'high', '<meta name="description"> is missing');
  else if (description.length < 50 || description.length > 160) add('description-length', 'medium', `<meta name="description"> length is ${description.length}, should be between 50-160 characters`);
  const h1Count = tags('h1').length;
  if (h1Count !== 1) add('h1-count', 'high', `<h1> count is ${h1Count}, should be exactly 1`);
  const missingAlt = tags('img').filter((tag) => !/\balt\s*=\s*["'][^"']*["']/i.test(tag)).length;
  if (missingAlt) add('img-alt', 'medium', `${missingAlt} <img> tag(s) missing alt attribute`);
  if (!meta('og:title')) add('og-title', 'medium', '<meta property="og:title"> is missing');
  if (!meta('og:image')) add('og-image', 'medium', '<meta property="og:image"> is missing');
  const cta = [...html.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2].replace(/<[^>]*>/g, ' ')).join(' ');
  if (!/(問い合わせ|お問い合わせ|資料|無料|申し込|相談|contact|start)/i.test(cta)) add('cta-missing', 'low', 'No CTA link or button found');
  return findings;
}

export function scorePage(findings) {
  const penalty = { high: 15, medium: 8, low: 3 };
  return Math.max(0, 100 - findings.reduce((sum, item) => sum + penalty[item.severity], 0));
}

export function buildSuggestPrompt(findings) {
  if (!findings.length) return '';
  return ['Provide concise, actionable website improvements:', ...findings.slice(0, 10).map((f) => `- ${f.page} [${f.severity}] ${f.rule}: ${f.message}`)].join('\n');
}

function defaultRunner(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { shell: false, windowsHide: true });
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.on('error', () => resolve({ code: 1, stdout }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout }));
  });
}

export async function requestSuggestions(findings, { provider = 'gemini', runner = defaultRunner } = {}) {
  if (!ALLOWED_PROVIDERS.includes(provider)) throw new Error(`Unsupported provider: ${provider}`);
  const prompt = buildSuggestPrompt(findings);
  if (!prompt) return null;
  const llmAskPath = fileURLToPath(new URL('./llm-ask.mjs', import.meta.url));
  const providers = [provider, ...FALLBACK_PROVIDERS.filter((item) => item !== provider)];
  for (const current of providers) {
    try {
      const result = await runner([llmAskPath, '--provider', current, '--category', 'summarize', '--max', '1200', prompt]);
      if (result.code === 0) return { provider: current, content: result.stdout.trim() };
    } catch {}
  }
  return null;
}

export function renderMarkdown(result) {
  const findings = result.pages.flatMap((page) => page.findings);
  const lines = ['# Website Audit Report', '', `## Overall Score: ${result.score.toFixed(1)}`, '', '## Page Scores', '', '| Page | Score |', '|---|---:|'];
  for (const page of result.pages) lines.push(`| ${page.page} | ${page.score} |`);
  lines.push('', '## Findings', '');
  if (!findings.length) lines.push('No issues found.');
  else for (const item of findings) lines.push(`- **${item.page}**: ${item.message} (${item.severity})`);
  if (Object.hasOwn(result, 'suggestions')) {
    lines.push('', '## LLM Suggestions', '', result.suggestions ? result.suggestions.content : 'LLM提案: 全プロバイダ失敗');
  }
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const options = { site: null, out: null, json: false, suggest: false, provider: 'gemini' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--suggest') options.suggest = true;
    else if (['--site', '--out', '--provider'].includes(arg)) {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`);
      options[arg.slice(2)] = value;
      i += 1;
    } else throw new Error(`Unknown option: ${arg}`);
  }
  if (!options.site) throw new Error('--site is required');
  if (!ALLOWED_PROVIDERS.includes(options.provider)) throw new Error(`Unsupported provider: ${options.provider}`);
  return options;
}

export async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
    const stat = fs.statSync(options.site);
    if (!(stat.isDirectory() || (stat.isFile() && path.extname(options.site).toLowerCase() === '.html'))) throw new Error('--site must be a directory or .html file');
  } catch (error) {
    console.error(`Error: ${error.message}`);
    return 2;
  }
  const files = collectHtmlFiles(options.site);
  const root = fs.statSync(options.site).isDirectory() ? options.site : path.dirname(options.site);
  const pages = files.map((file) => {
    const page = (path.relative(root, file) || path.basename(file)).split(path.sep).join('/');
    const findings = auditHtml(fs.readFileSync(file, 'utf8'), page);
    return { page, score: scorePage(findings), findings };
  });
  const score = pages.length ? Math.round(pages.reduce((sum, page) => sum + page.score, 0) / pages.length * 10) / 10 : 100;
  const result = { score, pages, suggestions: null };
  if (options.suggest) result.suggestions = await requestSuggestions(pages.flatMap((page) => page.findings), { provider: options.provider });
  const output = options.json ? JSON.stringify(result, null, 2) : renderMarkdown(options.suggest ? result : { score, pages });
  if (options.out) fs.writeFileSync(options.out, output);
  else console.log(output);
  return 0;
}

if (isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
