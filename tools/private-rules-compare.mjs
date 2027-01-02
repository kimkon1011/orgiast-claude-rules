#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { GENERALIZED_NOTE } from './board-to-github.mjs';
import { isEntry } from './is-entry.mjs';
import { privateBody, publicRepo, regularFile, resolveSource } from './lib/rules-source.mjs';

export function publicBody(text) {
  const body = text.replace(/^# R-\d+ [^\n]*\n\n\*\*使う場面\*\*: [^\n]*\n\n/, '');
  const note = GENERALIZED_NOTE + '\n\n';
  return body.startsWith(note) ? body.slice(note.length) : body;
}

function list(ids) {
  return { count: ids.length, ids: ids.sort((a, b) => Number(a.slice(2)) - Number(b.slice(2))) };
}

export function comparePrivateRules(options = {}) {
  const { contents } = resolveSource(options);
  if (!contents) throw Error('検証済みの写しがありません');
  const dir = path.join(options.repo ?? publicRepo, 'kimari');
  const left = new Set(fs.readdirSync(dir).filter(f => /^R-\d+\.md$/.test(f)).map(f => f.slice(0, -3)));
  const right = new Set([...contents.keys()].filter(f => /^rules\/R-\d+\.md$/.test(f)).map(f => f.slice(6, -3)));
  const normalize = bytes => bytes.toString('utf8').replaceAll('\r\n', '\n').replace(/\n$/, '');
  const changed = [];
  for (const id of left) {
    if (!right.has(id)) continue;
    const a = publicBody(normalize(regularFile(path.join(dir, id + '.md'))));
    const b = privateBody(normalize(contents.get('rules/' + id + '.md')));
    if (a !== b) changed.push(id);
  }
  return {
    publicOnly: list([...left].filter(id => !right.has(id))),
    privateOnly: list([...right].filter(id => !left.has(id))),
    changed: list(changed),
  };
}

if (isEntry(import.meta.url)) {
  try { console.log(JSON.stringify(comparePrivateRules())); }
  catch { console.error('比較できません。対象PCと検証済みの写しを確認してください。'); process.exitCode = 1; }
}
