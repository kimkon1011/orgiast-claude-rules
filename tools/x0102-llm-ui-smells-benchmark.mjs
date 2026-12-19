import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditHtml } from './x0124-llm-ui-smells-benchmark.mjs';
import { isEntry } from './is-entry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'config', 'x0102-llm-ui-smells.json');
const NEGATIVE = path.join(ROOT, 'prompts', 'x0102-llm-ui-smells-negative.md');
const BASE = `Return one complete self-contained HTML document with embedded CSS. Use Japanese copy and no external assets. Put the visitor's answer above the fold. Use only facts in the brief; never invent evidence. Use semantic HTML, lang="ja", visible keyboard focus, and WCAG 2.2 AA contrast.`;

export function loadConfig(file = CONFIG) {
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (config.models.length !== 7) throw new Error('X-0102 requires exactly seven models');
  if (config.fallback !== null) throw new Error('fallback must be null');
  if (/anthropic|api\.anthropic|claude-/i.test(JSON.stringify(config.models))) throw new Error('Claude API/models are prohibited');
  if (new Set(config.models.map(({ id }) => id)).size !== 7) throw new Error('model ids must be unique');
  return config;
}

const digest = (value) => crypto.createHash('sha256').update(value).digest('hex').slice(0, 16);

export function buildJobs(config = loadConfig(), negative = fs.readFileSync(NEGATIVE, 'utf8')) {
  return config.models.flatMap((model) => config.targets.flatMap((target) => ['control', 'negative'].map((variant) => {
    const prompt = `${BASE}\n\n## Brief\n${target.brief}${variant === 'negative' ? `\n\n${negative}` : ''}\n`;
    return {
      id: `${model.label}--${target.id}--${variant}`,
      model: model.label,
      modelId: model.id,
      provider: model.provider,
      target: target.id,
      variant,
      prompt,
      promptHash: digest(prompt),
      negativeBlockHash: variant === 'negative' ? digest(negative) : null,
      output: `generated/${model.label}/${target.id}-${variant}.html`,
    };
  })));
}

export function summarize(rows) {
  const groups = new Map();
  for (const row of rows.filter(({ kind }) => kind === 'generated')) {
    const key = `${row.model}::${row.target}`;
    const group = groups.get(key) || { model: row.model, target: row.target };
    group[row.variant] = row.audit.score;
    groups.set(key, group);
  }
  const comparisons = [...groups.values()].map((row) => ({ ...row, improvement: Number.isFinite(row.control) && Number.isFinite(row.negative) ? row.negative - row.control : null }));
  const references = rows.filter(({ kind }) => kind === 'reference').map(({ target, audit }) => ({ target, score: audit.score }));
  return { comparisons, references };
}

export async function probeRegistry(config = loadConfig(), fetchImpl = fetch) {
  const response = await fetchImpl(config.modelRegistry);
  if (!response.ok) throw new Error(`model registry HTTP ${response.status}`);
  const ids = new Set((await response.json()).data.map(({ id }) => id));
  return config.models.map(({ label, id }) => ({ label, id, available: ids.has(id) }));
}

function argAfter(args, flag) { const index = args.indexOf(flag); return index < 0 ? null : args[index + 1]; }

export async function runCli(args = process.argv.slice(2)) {
  const [command] = args;
  const outputDir = path.resolve(argAfter(args, '--out') || path.join(ROOT, 'outputs', 'X-0102-llm-ui-smells'));
  if (command === 'prepare') {
    const config = loadConfig();
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(path.join(outputDir, 'manifest.json'), `${JSON.stringify({
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      measured: false,
      policy: { fallback: null, externalCalls: 0, prohibited: ['Claude API', 'Claude models', 'automatic Claude fallback'] },
      references: config.references,
      jobs: buildJobs(config),
    }, null, 2)}\n`);
    return;
  }
  if (command === 'probe') {
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), models: await probeRegistry() }, null, 2));
    return;
  }
  if (command === 'score') {
    const manifest = JSON.parse(fs.readFileSync(path.join(outputDir, 'manifest.json'), 'utf8'));
    const rows = [];
    for (const job of manifest.jobs) {
      const file = path.join(outputDir, job.output);
      if (fs.existsSync(file)) rows.push({ kind: 'generated', model: job.model, target: job.target, variant: job.variant, audit: auditHtml(fs.readFileSync(file, 'utf8')) });
    }
    for (const reference of manifest.references) {
      const file = path.join(outputDir, 'references', `${reference.id}.html`);
      if (fs.existsSync(file)) rows.push({ kind: 'reference', target: reference.id, audit: auditHtml(fs.readFileSync(file, 'utf8')) });
    }
    fs.writeFileSync(path.join(outputDir, 'results.json'), `${JSON.stringify({ measured: rows.length > 0, rows, summary: summarize(rows) }, null, 2)}\n`);
    return;
  }
  throw new Error('Usage: node tools/x0102-llm-ui-smells-benchmark.mjs <prepare|probe|score> [--out DIR]');
}

if (isEntry(import.meta.url)) runCli().catch((error) => { console.error(error.message); process.exitCode = 1; });
