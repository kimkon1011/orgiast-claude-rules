#!/usr/bin/env node
/**
 * Validate and optionally apply one low-risk SEO/UI text change to static HTML.
 * The proposal is produced elsewhere; this tool never calls an LLM.
 *
 * Usage:
 *   node tools/seo-ui-improvement.mjs --html index.html --proposal proposal.json
 *   node tools/seo-ui-improvement.mjs --html index.html --proposal proposal.json --apply
 */

import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const SUPPORTED_TYPES = new Set(['text', 'meta-description']);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}

function assertPlainText(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('change value must be non-empty plain text');
  }
  if (/[<>]/u.test(value)) {
    throw new Error('change value must be plain text without HTML markup');
  }
}

export function validateImprovement(html, proposal) {
  if (typeof html !== 'string' || html.trim() === '') throw new Error('HTML must be a non-empty string');
  if (!proposal || !Array.isArray(proposal.changes) || proposal.changes.length !== 1) {
    throw new Error('proposal must contain exactly one change');
  }

  const change = proposal.changes[0];
  if (!change || !SUPPORTED_TYPES.has(change.type)) {
    throw new Error(`unsupported change type: ${change?.type ?? 'missing'}`);
  }
  assertPlainText(change.value);

  if (change.type === 'text') {
    if (typeof change.targetId !== 'string' || change.targetId.trim() === '') {
      throw new Error('text change requires targetId');
    }
    const id = escapeRegExp(change.targetId);
    const matches = html.match(new RegExp(`\\bid=(['"])${id}\\1`, 'gu')) ?? [];
    if (matches.length === 0) throw new Error(`DOM id "${change.targetId}" does not exist`);
    if (matches.length > 1) throw new Error(`DOM id "${change.targetId}" is not unique`);
  } else if (!/<meta\b(?=[^>]*\bname=(['"])description\1)[^>]*>/iu.test(html)) {
    throw new Error('meta description does not exist');
  }

  return change;
}

export function applyImprovement(html, proposal) {
  const change = validateImprovement(html, proposal);

  if (change.type === 'meta-description') {
    return html.replace(
      /<meta\b(?=[^>]*\bname=(['"])description\1)[^>]*>/iu,
      tag => {
        const value = escapeAttribute(change.value.trim());
        if (/\bcontent=(['"])[\s\S]*?\1/iu.test(tag)) {
          return tag.replace(/\bcontent=(['"])[\s\S]*?\1/iu, `content="${value}"`);
        }
        return tag.replace(/\s*\/?>$/u, match => ` content="${value}"${match.includes('/') ? ' />' : '>'}`);
      },
    );
  }

  const id = escapeRegExp(change.targetId);
  const element = new RegExp(`(<([a-z][\\w:-]*)\\b(?=[^>]*\\bid=(['"])${id}\\3)[^>]*>)([^<]*)(<\\/\\2\\s*>)`, 'iu');
  if (!element.test(html)) {
    throw new Error(`DOM id "${change.targetId}" must identify an element containing plain text only`);
  }
  return html.replace(element, `$1${change.value.trim()}$5`);
}

function argumentValue(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const htmlPath = argumentValue(args, '--html');
  const proposalPath = argumentValue(args, '--proposal');
  if (!htmlPath || !proposalPath) {
    throw new Error('usage: --html <file> --proposal <file> [--apply]');
  }

  const html = await readFile(htmlPath, 'utf8');
  const proposal = JSON.parse(await readFile(proposalPath, 'utf8'));
  const output = applyImprovement(html, proposal);

  if (args.includes('--apply')) {
    await writeFile(htmlPath, output, 'utf8');
    console.log(JSON.stringify({ ok: true, applied: true, html: htmlPath }));
  } else {
    console.log(JSON.stringify({ ok: true, applied: false, html: htmlPath }));
  }
}

const entryUrl = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (import.meta.url === entryUrl) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

