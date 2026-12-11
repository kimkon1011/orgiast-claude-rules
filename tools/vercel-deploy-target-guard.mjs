#!/usr/bin/env node
export const GATE_CONTRACT = {"name":"vercel-deploy-target-guard","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"vercel-deploy-target-guard"}]};

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bindingsPath = path.join(repoRoot, 'config', 'vercel-project-bindings.json');

function withoutHeredocBodies(command) {
  const lines = command.split(/\r?\n/);
  const kept = [];
  let heredoc;
  for (const line of lines) {
    if (heredoc) {
      const candidate = heredoc.stripTabs ? line.replace(/^\t+/, '') : line;
      if (candidate.trimEnd() === heredoc.delimiter) heredoc = undefined;
      continue;
    }
    kept.push(line);
    const match = line.match(/<<(-)?\s*(?:'([^']+)'|"([^"]+)"|\\?([A-Za-z0-9_]+))/);
    if (match) heredoc = { stripTabs: Boolean(match[1]), delimiter: match[2] ?? match[3] ?? match[4] };
  }
  return kept.join('\n');
}

function shellSegments(command) {
  const segments = [[]];
  let word = '';
  let quote = '';
  let quoted = false;
  const pushWord = () => {
    if (!word && !quoted) return;
    segments.at(-1).push({ value: word, quoted });
    word = '';
    quoted = false;
  };
  const pushSegment = () => {
    pushWord();
    if (segments.at(-1).length) segments.push([]);
  };
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    if (quote) {
      if (char === quote) quote = '';
      else if (char === '\\' && quote === '"' && index + 1 < command.length) word += command[++index];
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      quoted = true;
    } else if (char === '\n' || char === ';' || char === '|' || (char === '&' && command[index + 1] === '&')) {
      pushSegment();
      if ((char === '|' || char === '&') && command[index + 1] === char) index += 1;
    } else if (/\s/.test(char)) {
      pushWord();
    } else if (char === '\\' && index + 1 < command.length) word += command[++index];
    else word += char;
  }
  pushWord();
  return segments.filter((segment) => segment.length);
}

function executableIndex(words) {
  let index = 0;
  while (index < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[index].value)) index += 1;
  const wrapper = words[index]?.value.toLowerCase();
  if (wrapper === 'env') {
    index += 1;
    while (index < words.length && (words[index].value.startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[index].value))) index += 1;
  } else if (wrapper === 'npx') {
    index += 1;
    while (index < words.length && words[index].value.startsWith('-')) index += 1;
  } else if (wrapper === 'pnpm') {
    index += 1;
    while (index < words.length && words[index].value.startsWith('-')) index += 1;
    if (words[index]?.value.toLowerCase() !== 'exec') return -1;
    index += 1;
    while (index < words.length && words[index].value.startsWith('-')) index += 1;
  } else if (wrapper === 'yarn') {
    index += 1;
    while (index < words.length && words[index].value.startsWith('-')) index += 1;
    if (words[index]?.value.toLowerCase() === 'exec') index += 1;
    while (index < words.length && words[index].value.startsWith('-')) index += 1;
  }
  return index;
}

function optionValue(words, names) {
  for (let index = 0; index < words.length; index += 1) {
    if (names.includes(words[index])) return words[index + 1];
    for (const name of names.filter((value) => value.startsWith('--'))) {
      if (words[index].startsWith(`${name}=`)) return words[index].slice(name.length + 1);
    }
  }
}

function positionalArgs(words) {
  const optionsWithValues = new Set(['--cwd', '-p', '--project', '--scope', '--token']);
  const values = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (optionsWithValues.has(word)) index += 1;
    else if (!word.startsWith('-')) values.push(word);
  }
  return values;
}

function vercelInvocation(command) {
  const segment = shellSegments(withoutHeredocBodies(command)).find((words) => {
    const start = executableIndex(words);
    return start >= 0 && !words[start]?.quoted && /^(?:vercel|vercel\.cmd)$/i.test(words[start]?.value);
  });
  if (!segment) return;
  const start = executableIndex(segment);
  const args = segment.slice(start + 1).map((word) => word.value);
  const operation = args.find((word) => !word.startsWith('-'))?.toLowerCase();
  const production = args.includes('--prod') || args.includes('--production');
  const mutatingOperation = ['promote', 'rollback', 'redeploy'].includes(operation);
  const aliasIndex = args.findIndex((word) => word.toLowerCase() === 'alias');
  const aliasArgs = aliasIndex < 0 ? [] : positionalArgs(args.slice(aliasIndex + 1));
  const aliasSubcommand = aliasArgs[0]?.toLowerCase();
  const aliasMutation = aliasIndex >= 0 && (aliasSubcommand === 'set' || (aliasArgs.length >= 2 && !['ls', 'list', 'rm', 'remove'].includes(aliasSubcommand)));
  if (!production && !mutatingOperation && !aliasMutation) return;
  const operationIndex = operation ? args.findIndex((word) => word.toLowerCase() === operation) : -1;
  const target = operationIndex < 0 ? undefined : args.slice(operationIndex + 1).find((word) => !word.startsWith('-') && word !== optionValue(args, ['--scope']));
  return {
    args,
    operation,
    cwd: optionValue(args, ['--cwd']),
    project: optionValue(args, ['-p', '--project']),
    scopedTarget: mutatingOperation && Boolean(optionValue(args, ['--scope'])) && Boolean(target),
  };
}

function findProjectFile(directory) {
  let current = path.resolve(directory);
  for (let depth = 0; depth <= 8; depth += 1) {
    const candidate = path.join(current, '.vercel', 'project.json');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function repositoryName(directory) {
  try {
    const remote = execFileSync('git', ['-C', directory, 'remote', 'get-url', 'origin'], {
      encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim().replace(/[\\/]+$/, '');
    return remote.split(/[\\/:]/).pop()?.replace(/\.git$/i, '');
  } catch { return undefined; }
}

function packageName(directory) {
  let current = path.resolve(directory);
  for (let depth = 0; depth <= 8; depth += 1) {
    try {
      const value = JSON.parse(fs.readFileSync(path.join(current, 'package.json'), 'utf8')).name;
      if (typeof value === 'string' && value) return value;
    } catch {}
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function expectedProjects(directory) {
  const repoName = repositoryName(directory);
  if (repoName) {
    try {
      const binding = JSON.parse(fs.readFileSync(bindingsPath, 'utf8'))[repoName];
      if (typeof binding === 'string') return [binding];
      if (Array.isArray(binding) && binding.every((value) => typeof value === 'string')) return binding;
    } catch {}
    return [repoName];
  }
  const name = packageName(directory);
  return name ? [name] : [];
}

function deny(reason) {
  console.log(JSON.stringify({ hookSpecificOutput: {
    hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason,
  } }));
}

export function hookMain(raw) {
  let input;
  try { input = JSON.parse(raw); } catch { return; }
  if (input?.tool_name !== 'Bash') return;
  const command = input?.tool_input?.command;
  if (typeof command !== 'string') return;
  const invocation = vercelInvocation(command);
  if (!invocation) return;

  const baseDirectory = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  const directory = invocation.cwd ? path.resolve(baseDirectory, invocation.cwd) : path.resolve(baseDirectory);
  const projectFile = findProjectFile(directory);
  if (!projectFile) {
    if (invocation.scopedTarget) return;
    deny('このディレクトリに .vercel/project.json が無く、デプロイ先が確定していません。対象リポジトリで `vercel link` を行い、デプロイ先を固定してから実行してください。');
    return;
  }

  let linkedProject;
  try { linkedProject = JSON.parse(fs.readFileSync(projectFile, 'utf8')).projectName; } catch {}
  const expected = expectedProjects(directory);
  if (!expected.length) return;
  const normalized = expected.map((value) => value.toLowerCase());
  const linkedMatches = typeof linkedProject === 'string' && normalized.includes(linkedProject.toLowerCase());
  const explicitMatches = !invocation.project || normalized.includes(invocation.project.toLowerCase());
  if (linkedMatches && explicitMatches) return;

  const expectedText = expected.join(' / ');
  const explicitText = invocation.project && !explicitMatches ? ` コマンドの明示プロジェクトは「${invocation.project}」です。` : '';
  deny(`実際にリンクされている Vercel プロジェクト名は「${linkedProject ?? '不明'}」、期待されるプロジェクト名は「${expectedText}」、設定ファイルは ${path.resolve(projectFile)} です。${explicitText}デプロイ先が別アプリを指しています。2026-12-10 に学会アプリの本番がこの原因で上書きされました。\`vercel link --project ${expected[0]}\` でリンクし直すか、正しい作業ディレクトリで実行してください。`);
}

if (isEntry(import.meta.url)) hookMain(await readStdinWithTimeout());
