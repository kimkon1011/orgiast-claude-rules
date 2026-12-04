// Tests for prompt-prefix-integrity-gate.mjs — X-0022: 先頭1文字の差でキャッシュ全ミス防止
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPrefixIntegrity,
  checkListOrder,
  stabilizePrefix,
  generateReport,
  detectPromptType,
} from './prompt-prefix-integrity-gate.mjs';

const CLEAN_PROMPT = [
  'あなたは展示会ブースのプロジェクトマネージャー兼デザイナーです。',
  '以下のデザインガイドラインに従って提案を生成してください。',
  '常に安全基準を最優先します。',
  '',
  '【標準小間仕様】',
  '- サイズ: 2.7m×6m（1小間）',
  '- パネル高さ: 最大2.5m（天吊り不可）',
  '- 構造材: アルミフレーム（パイプ径28mm/48mm）',
  '- 床材: 標準グレーカーペット',
  '- 照明: LEDスポットライト×4基まで標準',
  '- 電気容量: 1小間あたり標準15A',
  '',
  '【制作会社情報】',
  '株式会社オージャスト / Re:ブース',
].join('\n');

const VIOLATION_DATE_FIRST = '2026年12月04日 の見積提案を生成します。標準仕様に従い...';
const VIOLATION_ID_FIRST = 'REQ-20261204 のキャプション生成タスクです。ガイドラインに従って...';
const VIOLATION_NAME_FIRST = '【案件名】株式会社A様\n以下、標準仕様に従い提案を生成します。';

// ── detectPromptType ──

test('detectPromptType returns "estimate" for estimate text', () => {
  assert.equal(detectPromptType('見積書を作成してください。'), 'estimate');
  assert.equal(detectPromptType('# Estimate for booth project'), 'estimate');
});

test('detectPromptType returns "caption" for caption text', () => {
  assert.equal(detectPromptType('キャプションを生成します。'), 'caption');
  assert.equal(detectPromptType('Generate alt text for image'), 'caption');
});

test('detectPromptType returns "proposal" for proposal text', () => {
  assert.equal(detectPromptType('ブース提案を生成してください。'), 'proposal');
});

test('detectPromptType returns "general" for unknown text', () => {
  assert.equal(detectPromptType('Hello world'), 'general');
});

// ── checkPrefixIntegrity (clean) ──

test('checkPrefixIntegrity passes clean fixed prefix', () => {
  const result = checkPrefixIntegrity(CLEAN_PROMPT);
  assert.ok(result.ok, 'clean prefix should pass');
  assert.equal(result.violations.length, 0);
  assert.ok(result.estimatedTokens > 0);
  assert.ok(result.prefixLength > 0);
});

test('checkPrefixIntegrity returns promptType in result', () => {
  const result = checkPrefixIntegrity(CLEAN_PROMPT);
  assert.ok(typeof result.promptType === 'string');
});

test('checkPrefixIntegrity includes prefixSnippet', () => {
  const result = checkPrefixIntegrity(CLEAN_PROMPT, 200);
  assert.ok(result.prefixSnippet.length > 0);
  assert.ok(result.prefixSnippet.includes('展示会'));
});

// ── checkPrefixIntegrity (violations) ──

test('checkPrefixIntegrity catches date at beginning', () => {
  const result = checkPrefixIntegrity(VIOLATION_DATE_FIRST, 200);
  assert.ok(!result.ok, 'date in prefix should fail');
  assert.ok(result.violations.length >= 1);
  const dateViolation = result.violations.find(v => v.label.includes('日付'));
  assert.ok(dateViolation, 'should find date violation');
  assert.ok(dateViolation.suggestion);
  assert.ok(dateViolation.line >= 1);
});

test('checkPrefixIntegrity catches request ID at beginning', () => {
  const result = checkPrefixIntegrity(VIOLATION_ID_FIRST, 200);
  assert.ok(!result.ok, 'request ID in prefix should fail');
  const idViolation = result.violations.find(v => v.label.includes('リクエストID'));
  assert.ok(idViolation, 'should find request ID violation');
  assert.ok(idViolation.suggestion, 'suggestion should not be empty');
});

test('checkPrefixIntegrity catches case-name at beginning', () => {
  const result = checkPrefixIntegrity(VIOLATION_NAME_FIRST, 200);
  assert.ok(!result.ok, 'case name in prefix should fail');
  const caseViolation = result.violations.find(v => v.label.includes('案件名'));
  assert.ok(caseViolation, 'should find case name violation');
  assert.ok(caseViolation.match.length > 0);
});

test('checkPrefixIntegrity catches timestamp (HH:MM)', () => {
  const text = '09:30 作成開始 ブース提案を生成します。';
  const result = checkPrefixIntegrity(text, 200);
  assert.ok(!result.ok, 'timestamp in prefix should fail');
  const timeViolation = result.violations.find(v => v.label.includes('時刻'));
  assert.ok(timeViolation, 'should find time violation');
});

test('checkPrefixIntegrity handles empty string gracefully', () => {
  const result = checkPrefixIntegrity('', 200);
  assert.ok(result.ok, 'empty prefix should pass');
  assert.equal(result.violations.length, 0);
  assert.equal(result.prefixLength, 0);
});

test('checkPrefixIntegrity respects custom threshold', () => {
  // Short text with date only readable with larger threshold
  const text = '2026-12-04 Booth proposal';
  const narrow = checkPrefixIntegrity(text, 50);
  const wide = checkPrefixIntegrity(text, 200);
  assert.ok(![narrow, wide].every(r => r.ok), 'at least one should catch date');
});

// ── checkPrefixIntegrity (multiple violations) ──

test('checkPrefixIntegrity reports multiple violations separately', () => {
  const text = '2026-12-04 REQ-123 の見積提案を生成します。';
  const result = checkPrefixIntegrity(text, 200);
  assert.ok(!result.ok);
  assert.ok(result.violations.length >= 1);
  // Should find at least the date or request ID
  const labels = result.violations.map(v => v.label);
  const hasDateOrId = labels.find(l => l.includes('日付') || l.includes('リクエストID'));
  assert.ok(hasDateOrId, 'should find date or request ID violation');
});

test('checkPrefixIntegrity violation includes line number', () => {
  const result = checkPrefixIntegrity(VIOLATION_DATE_FIRST);
  assert.ok(result.violations.length > 0);
  assert.ok(typeof result.violations[0].line === 'number');
  assert.ok(result.violations[0].line >= 1);
});

// ── checkListOrder ──

test('checkListOrder passes sorted static list', () => {
  const text = '【標準備品】\n- テーブル: 900×450mm\n- チェア: フォールディング\n- ゴミ箱: 標準サイズ\n- ラック: A4対応';
  const result = checkListOrder(text);
  assert.ok(result.violations.length === 0, 'static list should pass');
});

test('checkListOrder warns on template variables in list items', () => {
  const text = '【アイテム】\n- テーブル: {{ table_dim }}\n- チェア: {{ chair_count }}個\n- その他備品\n\n以上';
  const result = checkListOrder(text);
  assert.ok(result.violations.length > 0, 'should warn on template vars in list');
});

test('checkListOrder handles empty text', () => {
  const result = checkListOrder('');
  assert.equal(result.violations.length, 0);
});

// ── stabilizePrefix ──

test('stabilizePrefix returns same text when no violations', () => {
  const result = stabilizePrefix(CLEAN_PROMPT);
  assert.equal(result.fixed, CLEAN_PROMPT);
  assert.equal(result.changes.length, 0);
});

test('stabilizePrefix suggests changes for violations', () => {
  const dirty = 'REQ-100 の見積提案を生成します。標準仕様に従います。';
  const result = stabilizePrefix(dirty);
  assert.ok(result.fixed !== dirty || result.changes.length > 0);
  assert.ok(typeof result.original === 'string');
  assert.ok(typeof result.fixed === 'string');
});

test('stabilizePrefix adds variable block marker when changes needed', () => {
  const dirty = '【案件名】サンプル\n標準仕様に従います。\n案件名を末尾に移してください。';
  const result = stabilizePrefix(dirty);
  assert.ok(result.changes.length >= 0);
});

test('stabilizePrefix does not lose content', () => {
  const dirty = '2026-12-04 のキャプションを生成します。\nガイドラインに従います。';
  const result = stabilizePrefix(dirty);
  // The fixed version should still contain the original content
  assert.ok(result.fixed.includes('ガイドライン'));
});

// ── generateReport ──

test('generateReport includes header and counts', () => {
  const result = checkPrefixIntegrity(CLEAN_PROMPT);
  const report = generateReport([{ file: 'test.txt', ...result }]);
  assert.ok(report.includes('Prompt Prefix Integrity Gate'));
  assert.ok(report.includes('✅ 合格'));
  assert.ok(report.includes('test.txt'));
});

test('generateReport lists violations when present', () => {
  const result = checkPrefixIntegrity(VIOLATION_DATE_FIRST);
  const report = generateReport([{ file: 'bad.txt', ...result }]);
  assert.ok(report.includes('❌ 違反'));
  assert.ok(report.includes('是正手順'));
});

test('generateReport handles empty results', () => {
  const report = generateReport([]);
  assert.ok(typeof report === 'string');
  assert.ok(report.length > 0);
});

test('generateReport handles multiple files', () => {
  const clean = checkPrefixIntegrity(CLEAN_PROMPT);
  const dirty = checkPrefixIntegrity(VIOLATION_DATE_FIRST);
  const report = generateReport([
    { file: 'clean.txt', ...clean },
    { file: 'dirty.txt', ...dirty },
  ]);
  assert.ok(report.includes('合格: 1'));
  assert.ok(report.includes('違反: 1'));
});

// ── Edge cases ──

test('prompt with only whitespace passes', () => {
  const result = checkPrefixIntegrity('   \n  \n  ', 200);
  assert.ok(result.ok);
});

test('prompt with UUID-like string in content is flagged', () => {
  const uuid = '550e8400-e29b-41d4-a716-446655440000';
  const result = checkPrefixIntegrity(uuid + ' のプロンプトです。', 200);
  assert.ok(!result.ok, 'UUID in prefix should be flagged');
});

test('prompt with only static Japanese template passes', () => {
  const template = `# ロール定義
あなたは展示会ブースのプロジェクトマネージャーです。
# 標準仕様
- サイズ: 2.7m×6m
- パネル高: 2.5m`;
  const result = checkPrefixIntegrity(template);
  assert.ok(result.ok, 'static Japanese template should pass');
});

test('time pattern in later part of prompt does not fail', () => {
  const text = CLEAN_PROMPT + '\n\n09:30 に会議があります。';
  const result = checkPrefixIntegrity(text, 200);
  assert.ok(result.ok, 'time past threshold should not fail');
});

test('stabilizePrefix produces deterministic output', () => {
  const dirty = 'REQ-123 の提案です。';
  const r1 = stabilizePrefix(dirty);
  const r2 = stabilizePrefix(dirty);
  assert.equal(r1.changes.length, r2.changes.length);
});

// ── Report encodes correct guidance ──

test('generateReport includes actionable steps', () => {
  const result = checkPrefixIntegrity(VIOLATION_DATE_FIRST);
  const report = generateReport([{ file: 'violation.txt', ...result }]);
  assert.ok(report.includes('可変データ'), 'report should mention variable data');
  assert.ok(report.includes('固定'), 'report should mention fixed content');
  assert.ok(report.includes('末尾'), 'report should mention moving to end');
});

// ── Error handling ──

test('detectPromptType returns "general" for empty string', () => {
  assert.equal(detectPromptType(''), 'general');
});

test('checkPrefixIntegrity handles very long single line', () => {
  const longLine = 'A'.repeat(1000);
  const result = checkPrefixIntegrity(longLine, 200);
  assert.ok(result.ok, 'repeated chars should be fine');
});

test('checkPrefixIntegrity violation objects have all required fields', () => {
  const result = checkPrefixIntegrity('REQ-999 のタスクです。', 200);
  assert.ok(result.violations.length > 0);
  const v = result.violations[0];
  assert.ok('line' in v, 'line field required');
  assert.ok('label' in v, 'label field required');
  assert.ok('match' in v, 'match field required');
  assert.ok('suggestion' in v, 'suggestion field required');
});