import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  readJsonl,
  normalizeModel,
  extractModel,
  extractTtlInfo,
  extractTimestamp,
  detectModelSwitches,
  detectTtlChanges,
  validateTtl,
  inspectSessionLog,
  main,
} from './session-ttl-integrity-gate.mjs';

// ============ normalizeModel ============

test('normalizeModel: Anthropic Opus 5.5', () => {
  assert.equal(normalizeModel('claude-opus-5-5'), 'opus-5.5');
  assert.equal(normalizeModel('opus 5.5'), 'opus-5.5');
  assert.equal(normalizeModel('Claude Opus 5.5'), 'opus-5.5');
});

test('normalizeModel: Anthropic Sonnet 5.5', () => {
  assert.equal(normalizeModel('claude-sonnet-5-5'), 'sonnet-5.5');
  assert.equal(normalizeModel('sonnet 5.5'), 'sonnet-5.5');
});

test('normalizeModel: Anthropic Haiku 5.5', () => {
  assert.equal(normalizeModel('claude-haiku-5-5'), 'haiku-5.5');
  assert.equal(normalizeModel('haiku 5.5'), 'haiku-5.5');
});

test('normalizeModel: Fable 5.2', () => {
  assert.equal(normalizeModel('claude-fable-5-2'), 'fable-5.2');
  assert.equal(normalizeModel('fable 5.2'), 'fable-5.2');
});

test('normalizeModel: Generic Claude variants', () => {
  assert.equal(normalizeModel('claude-3-opus'), 'claude-opus');
  assert.equal(normalizeModel('claude-sonnet-4'), 'claude-sonnet');
  assert.equal(normalizeModel('claude-3-haiku'), 'claude-haiku');
});

test('normalizeModel: DeepSeek', () => {
  assert.equal(normalizeModel('deepseek/deepseek-v4-flash'), 'deepseek-v4');
  assert.equal(normalizeModel('deepseek-coder'), 'deepseek');
});

test('normalizeModel: Gemini', () => {
  assert.equal(normalizeModel('gemini-3.6-flash'), 'gemini-flash');
  assert.equal(normalizeModel('gemini-2.0-pro'), 'gemini');
});

test('normalizeModel: Others', () => {
  assert.equal(normalizeModel('gpt-oss-120b'), 'gpt-oss');
  assert.equal(normalizeModel('kimi-k3'), 'kimi');
  assert.equal(normalizeModel('glm-5.3'), 'glm');
  assert.equal(normalizeModel('grok-3'), 'grok');
  assert.equal(normalizeModel('codex-cli'), 'codex');
});

test('normalizeModel: empty/null/undefined', () => {
  assert.equal(normalizeModel(''), '');
  assert.equal(normalizeModel(null), '');
  assert.equal(normalizeModel(undefined), '');
});

// ============ extractModel ============

test('extractModel: direct model field', () => {
  assert.equal(extractModel({ model: 'opus-5.5' }), 'opus-5.5');
});

test('extractModel: model_name field', () => {
  assert.equal(extractModel({ model_name: 'sonnet-5.5' }), 'sonnet-5.5');
});

test('extractModel: provider_model field', () => {
  assert.equal(extractModel({ provider_model: 'deepseek-v4' }), 'deepseek-v4');
});

test('extractModel: metadata.model', () => {
  assert.equal(extractModel({ metadata: { model: 'haiku-5.5' } }), 'haiku-5.5');
});

test('extractModel: response.model', () => {
  assert.equal(extractModel({ response: { model: 'claude-opus-5-5' } }), 'claude-opus-5-5');
});

test('extractModel: null/empty', () => {
  assert.equal(extractModel(null), null);
  assert.equal(extractModel({}), null);
});

// ============ extractTtlInfo ============

test('extractTtlInfo: direct ttl field', () => {
  assert.deepEqual(extractTtlInfo({ ttl: 3600 }), { ttl: 3600, type: 'ttl' });
});

test('extractTtlInfo: cache_control.ttl', () => {
  assert.deepEqual(extractTtlInfo({ cache_control: { ttl: 300 } }), { ttl: 300, type: 'cache_control.ttl' });
});

test('extractTtlInfo: max_age', () => {
  assert.deepEqual(extractTtlInfo({ max_age: 600 }), { ttl: 600, type: 'max_age' });
});

test('extractTtlInfo: metadata.ttl', () => {
  assert.deepEqual(extractTtlInfo({ metadata: { ttl: 1800 } }), { ttl: 1800, type: 'metadata.ttl' });
});

test('extractTtlInfo: metadata.cache_ttl', () => {
  assert.deepEqual(extractTtlInfo({ metadata: { cache_ttl: 900 } }), { ttl: 900, type: 'metadata.cache_ttl' });
});

test('extractTtlInfo: no ttl info', () => {
  assert.equal(extractTtlInfo({}), null);
  assert.equal(extractTtlInfo(null), null);
});

// ============ extractTimestamp ============

test('extractTimestamp: timestamp field', () => {
  const ts = '2026-12-04T10:00:00.000Z';
  assert.equal(extractTimestamp({ timestamp: ts }), Date.parse(ts));
});

test('extractTimestamp: ts field', () => {
  const ts = 1700000000000;
  assert.equal(extractTimestamp({ ts }), ts);
});

test('extractTimestamp: created_at field', () => {
  const ts = '2026-12-04T12:00:00.000Z';
  assert.equal(extractTimestamp({ created_at: ts }), Date.parse(ts));
});

test('extractTimestamp: metadata.ts', () => {
  const ts = 1700000000000;
  assert.equal(extractTimestamp({ metadata: { ts } }), ts);
});

test('extractTimestamp: no timestamp', () => {
  assert.equal(extractTimestamp({}), null);
  assert.equal(extractTimestamp(null), null);
});

// ============ detectModelSwitches ============

test('detectModelSwitches: no switches (single model)', () => {
  const records = [
    { model: 'opus-5.5', ts: 1000 },
    { model: 'opus-5.5', ts: 2000 },
    { model: 'opus-5.5', ts: 3000 },
  ];
  const result = detectModelSwitches(records);
  assert.equal(result.switched, false);
  assert.deepEqual(result.models, ['opus-5.5']);
  assert.equal(result.transitions.length, 0);
});

test('detectModelSwitches: single switch detected', () => {
  const records = [
    { model: 'sonnet-5.5', ts: 1000 },
    { model: 'sonnet-5.5', ts: 2000 },
    { model: 'opus-5.5', ts: 3000 },
  ];
  const result = detectModelSwitches(records);
  assert.equal(result.switched, true);
  assert.deepEqual(result.models, ['sonnet-5.5', 'opus-5.5']);
  assert.equal(result.transitions.length, 1);
  assert.equal(result.transitions[0].from, 'sonnet-5.5');
  assert.equal(result.transitions[0].to, 'opus-5.5');
});

test('detectModelSwitches: multiple switches', () => {
  const records = [
    { model: 'haiku-5.5', ts: 1000 },
    { model: 'sonnet-5.5', ts: 2000 },
    { model: 'opus-5.5', ts: 3000 },
    { model: 'sonnet-5.5', ts: 4000 },
  ];
  const result = detectModelSwitches(records);
  assert.equal(result.switched, true);
  assert.equal(result.transitions.length, 3);
  assert.equal(result.transitions[0].from, 'haiku-5.5');
  assert.equal(result.transitions[0].to, 'sonnet-5.5');
  assert.equal(result.transitions[1].from, 'sonnet-5.5');
  assert.equal(result.transitions[1].to, 'opus-5.5');
  assert.equal(result.transitions[2].from, 'opus-5.5');
  assert.equal(result.transitions[2].to, 'sonnet-5.5');
});

test('detectModelSwitches: empty records', () => {
  const result = detectModelSwitches([]);
  assert.equal(result.switched, false);
  assert.deepEqual(result.models, []);
  assert.equal(result.transitions.length, 0);
});

test('detectModelSwitches: records without model field', () => {
  const records = [
    { ts: 1000 },
    { ts: 2000 },
  ];
  const result = detectModelSwitches(records);
  assert.equal(result.switched, false);
  assert.deepEqual(result.models, []);
});

// ============ detectTtlChanges ============

test('detectTtlChanges: no changes', () => {
  const records = [
    { ttl: 300, ts: 1000 },
    { ttl: 300, ts: 2000 },
  ];
  const result = detectTtlChanges(records);
  assert.equal(result.changed, false);
  assert.equal(result.changes.length, 0);
});

test('detectTtlChanges: single change', () => {
  const records = [
    { ttl: 300, ts: 1000 },
    { ttl: 3600, ts: 2000 },
  ];
  const result = detectTtlChanges(records);
  assert.equal(result.changed, true);
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].from, 300);
  assert.equal(result.changes[0].to, 3600);
});

test('detectTtlChanges: empty records', () => {
  const result = detectTtlChanges([]);
  assert.equal(result.changed, false);
  assert.equal(result.ttls.length, 0);
});

// ============ validateTtl ============

test('validateTtl: valid with default expected', () => {
  const r = validateTtl(300);
  assert.equal(r.valid, true);
  assert.equal(r.reason, null);
});

test('validateTtl: valid with custom expected', () => {
  const r = validateTtl(3600, 3600);
  assert.equal(r.valid, true);
});

test('validateTtl: too short (below 60)', () => {
  const r = validateTtl(30);
  assert.equal(r.valid, false);
  assert.ok(r.reason.includes('短すぎ'));
});

test('validateTtl: below expected min', () => {
  const r = validateTtl(300, 3600);
  assert.equal(r.valid, false);
  assert.ok(r.reason.includes('期待値'));
});

test('validateTtl: null/NaN', () => {
  assert.equal(validateTtl(null).valid, false);
  assert.equal(validateTtl(undefined).valid, false);
  assert.equal(validateTtl(NaN).valid, false);
});

// ============ inspectSessionLog ============

test('inspectSessionLog: clean session passes', () => {
  const records = [
    { model: 'opus-5.5', ttl: 3600, ts: 1000 },
    { model: 'opus-5.5', ttl: 3600, ts: 2000 },
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'session.jsonl');
    fs.writeFileSync(log, records.map(r => JSON.stringify(r)).join('\n') + '\n');
    const r = inspectSessionLog(log, { expectedMinTtl: 300 });
    assert.equal(r.passed, true);
    assert.equal(r.violations.length, 0);
    assert.equal(r.modelSwitch.switched, false);
    assert.equal(r.ttlChange.changed, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('inspectSessionLog: model switch is violation', () => {
  const records = [
    { model: 'sonnet-5.5', ts: 1000 },
    { model: 'opus-5.5', ts: 2000 },
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'session.jsonl');
    fs.writeFileSync(log, records.map(r => JSON.stringify(r)).join('\n') + '\n');
    const r = inspectSessionLog(log);
    assert.equal(r.passed, false);
    assert.ok(r.violations.length > 0);
    assert.ok(r.violations[0].includes('モデル切替'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('inspectSessionLog: TTL change is violation', () => {
  const records = [
    { ttl: 300, ts: 1000 },
    { ttl: 3600, ts: 2000 },
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'session.jsonl');
    fs.writeFileSync(log, records.map(r => JSON.stringify(r)).join('\n') + '\n');
    const r = inspectSessionLog(log);
    assert.equal(r.passed, false);
    assert.ok(r.violations.length > 0);
    assert.ok(r.violations[0].includes('TTL変更'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('inspectSessionLog: both violations', () => {
  const records = [
    { model: 'sonnet-5.5', ttl: 300, ts: 1000 },
    { model: 'opus-5.5', ttl: 3600, ts: 2000 },
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'session.jsonl');
    fs.writeFileSync(log, records.map(r => JSON.stringify(r)).join('\n') + '\n');
    const r = inspectSessionLog(log);
    assert.equal(r.passed, false);
    assert.equal(r.violations.length, 2);
    assert.ok(r.violations.some(v => v.includes('モデル切替')));
    assert.ok(r.violations.some(v => v.includes('TTL変更')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('inspectSessionLog: TTL validation with expected min', () => {
  const records = [
    { ttl: 300, ts: 1000 },
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'session.jsonl');
    fs.writeFileSync(log, records.map(r => JSON.stringify(r)).join('\n') + '\n');
    const r = inspectSessionLog(log, { expectedMinTtl: 3600 });
    assert.equal(r.passed, false);
    assert.ok(r.ttlValidation);
    assert.equal(r.ttlValidation.valid, false);
    assert.ok(r.violations.some(v => v.includes('期待値')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============ readJsonl ============

test('readJsonl: basic read', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'test.jsonl');
    fs.writeFileSync(log, '{"a":1}\n{"b":2}\n');
    const records = readJsonl(log);
    assert.equal(records.length, 2);
    assert.deepEqual(records[0], { a: 1 });
    assert.deepEqual(records[1], { b: 2 });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('readJsonl: skip empty and comment lines', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'test.jsonl');
    fs.writeFileSync(log, '{"a":1}\n\n# comment\n{"b":2}\n');
    const records = readJsonl(log);
    assert.equal(records.length, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('readJsonl: file not found returns empty', () => {
  const records = readJsonl('/nonexistent/path.jsonl');
  assert.deepEqual(records, []);
});

// ============ main (CLI) ============

test('main: --check-ttl valid', () => {
  const outputs = [];
  main(['--check-ttl', '3600'], {
    print: (msg) => outputs.push(msg),
    exitImpl: (code) => { assert.equal(code, 0); },
  });
  assert.ok(outputs.some(o => o.includes('適切')));
});

test('main: --check-ttl invalid', () => {
  const outputs = [];
  main(['--check-ttl', '30'], {
    print: (msg) => outputs.push(msg),
    exitImpl: (code) => { assert.equal(code, 1); },
  });
  assert.ok(outputs.some(o => o.includes('短すぎ')));
});

test('main: --check-ttl --json', () => {
  const outputs = [];
  main(['--check-ttl', '3600', '--json'], {
    print: (msg) => outputs.push(msg),
    exitImpl: (code) => { assert.equal(code, 0); },
  });
  const parsed = JSON.parse(outputs[0]);
  assert.equal(parsed.valid, true);
});

test('main: --session-log clean', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'session.jsonl');
    fs.writeFileSync(log, '{"model":"opus-5.5","ttl":3600,"ts":1000}\n{"model":"opus-5.5","ttl":3600,"ts":2000}\n');
    const outputs = [];
    main(['--session-log', log], {
      print: (msg) => outputs.push(msg),
      exitImpl: (code) => { assert.equal(code, 0); },
    });
    assert.ok(outputs.some(o => o.includes('合格')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('main: --session-log with violation', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'session.jsonl');
    fs.writeFileSync(log, '{"model":"sonnet-5.5","ts":1000}\n{"model":"opus-5.5","ts":2000}\n');
    const outputs = [];
    main(['--session-log', log], {
      print: (msg) => outputs.push(msg),
      exitImpl: (code) => { assert.equal(code, 1); },
    });
    assert.ok(outputs.some(o => o.includes('違反')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('main: --session-log --json', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ttl-gate-'));
  try {
    const log = path.join(tmp, 'session.jsonl');
    fs.writeFileSync(log, '{"model":"opus-5.5","ts":1000}\n');
    const outputs = [];
    main(['--session-log', log, '--json'], {
      print: (msg) => outputs.push(msg),
      exitImpl: (code) => { assert.equal(code, 0); },
    });
    const parsed = JSON.parse(outputs[0]);
    assert.equal(parsed.passed, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============ GATE_CONTRACT ============

test('GATE_CONTRACT has required fields', async () => {
  const mod = await import('./session-ttl-integrity-gate.mjs');
  assert.equal(mod.GATE_CONTRACT.name, 'session-ttl-integrity-gate');
  assert.ok(Array.isArray(mod.GATE_CONTRACT.remedies));
});