import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scanSmells, scanDirectory, formatReport } from './llm-ui-smells-audit.mjs';

describe('llm-ui-smells-audit', () => {
  it('detects purple gradients in code', () => {
    const code = `<div style="background: #6366f1; color: #8b5cf6">Hero</div>`;
    const result = scanSmells(code);
    assert.ok(result.findings.some(f => f.smellId === 'purple-gradient'));
    assert.ok(result.highCount >= 1);
  });

  it('detects emoji decorations', () => {
    const code = `<h1>🚀 高速パフォーマンス</h1>`;
    const result = scanSmells(code);
    assert.ok(result.findings.some(f => f.smellId === 'emoji-decoration'));
  });

  it('detects pulsing badges', () => {
    const code = `<span class="animate-pulse">LIVE</span>`;
    const result = scanSmells(code);
    assert.ok(result.findings.some(f => f.smellId === 'pulsing-badge'));
  });

  it('detects eyebrow labels', () => {
    const code = `<p class="text-xs uppercase tracking-widest">01 — OVERVIEW</p>`;
    const result = scanSmells(code);
    assert.ok(result.findings.some(f => f.smellId === 'eyebrow-label'));
  });

  it('detects card inception', () => {
    const code = `<div class="card rounded-2xl shadow-lg bg-white">`;
    const result = scanSmells(code);
    assert.ok(result.findings.some(f => f.smellId === 'card-inception'));
  });

  it('detects context leakage', () => {
    const code = `<p>Built with React and powered by Next.js</p>`;
    const result = scanSmells(code);
    assert.ok(result.findings.some(f => f.smellId === 'context-leakage'));
  });

  it('detects marketing copy', () => {
    const code = `<h2>生産性を劇的に向上させるシームレスな体験</h2>`;
    const result = scanSmells(code);
    assert.ok(result.findings.some(f => f.smellId === 'marketing-copy'));
  });

  it('detects indie overcorrection', () => {
    const code = `<div style="background: #FBF9F5; font-family: 'Fraunces', serif;">`;
    const result = scanSmells(code);
    assert.ok(result.findings.some(f => f.smellId === 'indie-overcorrection'));
  });

  it('returns no findings for clean code', () => {
    const code = `<html><body><h1>タスク管理</h1><p>タスク一覧</p></body></html>`;
    const result = scanSmells(code);
    assert.equal(result.totalFindings, 0);
  });

  it('deduplicates same smell on same line', () => {
    const code = `<div style="color: #6366f1; background: #8b5cf6">`;
    const result = scanSmells(code);
    // Both are purple-gradient on same line, should deduplicate
    const purpleFindings = result.findings.filter(f => f.smellId === 'purple-gradient');
    assert.ok(purpleFindings.length <= 1);
  });

  it('generates report string', () => {
    const code = `<div style="color: #6366f1">🔴 Bad</div>`;
    const result = scanSmells(code);
    const report = formatReport(result);
    assert.ok(typeof report === 'string');
    assert.ok(report.includes('LLM UI Smells 監査レポート'));
  });
});
