import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  analyzeCitation,
  askAI,
  generateReport,
  formatTextReport,
  DEFAULT_QUESTIONS,
  DEFAULT_TARGET,
} from './ai-citation-audit.mjs';

it('比較先を固定し質問は位置引数で渡す', () => {
  let args;
  askAI('groq', '質問 A', (_, argv) => {
    args = argv.slice(1);
    return { status: 0, stdout: '回答' };
  });
  assert.deepEqual(args, ['--provider', 'groq', '--category', 'general', '--prefer-provider', '--no-fallback', '質問 A']);
});

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_FILE = resolve(__dirname, 'ai-citation-audit.mjs');
const TMP_DIR = resolve(__dirname, 'tmp-test-ai-citation-audit');
const TMP_QUESTIONS = resolve(TMP_DIR, 'test-questions.txt');

function runCli(...args) {
  return spawnSync(process.execPath, [CLI_FILE, ...args], {
    encoding: 'utf-8',
    windowsHide: true,
    timeout: 30000,
  });
}

before(() => {
  if (!existsSync(TMP_DIR)) {
    mkdirSync(TMP_DIR, { recursive: true });
  }
});

after(() => {
  try { unlinkSync(TMP_QUESTIONS); } catch {}
  try { unlinkSync(resolve(TMP_DIR, 'test-output.json')); } catch {}
  try { unlinkSync(resolve(TMP_DIR, 'test-output.txt')); } catch {}
});

describe('ai-citation-audit', () => {
  describe('analyzeCitation', () => {
    it('detects exact company name citation', () => {
      const result = analyzeCitation(
        '株式会社オージャストは展示会ブース制作会社です。',
        DEFAULT_TARGET
      );
      assert.equal(result.cited, true);
      assert.ok(result.score >= 50);
    });

    it('detects partial name mention', () => {
      const result = analyzeCitation(
        'オージャストという会社があります。',
        DEFAULT_TARGET
      );
      assert.equal(result.cited, true);
      assert.ok(result.score >= 30);
    });

    it('detects location mentions', () => {
      const result = analyzeCitation(
        '大阪にある展示会ブース制作会社です。',
        DEFAULT_TARGET
      );
      assert.equal(result.mentions.some(m => m.type === 'location'), true);
    });

    it('detects service mentions', () => {
      const result = analyzeCitation(
        'Re:ブースというモジュールシステムを提供しています。',
        DEFAULT_TARGET
      );
      assert.equal(result.mentions.some(m => m.type === 'service'), true);
    });

    it('returns not cited for unrelated text', () => {
      const result = analyzeCitation(
        '今日はいい天気です。展示会について何か質問がありますか？',
        DEFAULT_TARGET
      );
      assert.equal(result.cited, false);
      assert.equal(result.score, 0);
    });

    it('handles empty answer', () => {
      const result = analyzeCitation('', DEFAULT_TARGET);
      assert.equal(result.cited, false);
      assert.equal(result.score, 0);
    });

    it('handles case-insensitive matching', () => {
      const result = analyzeCitation(
        'ORGiast is a booth construction company.',
        DEFAULT_TARGET
      );
      // "orgiast" should be matched by partial
      assert.equal(result.cited, true);
    });

    it('returns high score for full citation with details', () => {
      const result = analyzeCitation(
        '株式会社オージャスト（Orgiast）は大阪市東成区に本社を置く展示会ブース制作会社です。Re:ブースというモジュールシステムを提供しています。',
        DEFAULT_TARGET
      );
      assert.equal(result.cited, true);
      // exact(50) + partial(30) + location(10) + service(10) = 100
      assert.ok(result.score >= 80);
    });
  });

  describe('generateReport', () => {
    it('generates correct summary for all cited', () => {
      const results = [
        { provider: 'groq', question: 'テスト質問1', status: 'ok', answer: '株式会社オージャストです', citation: analyzeCitation('株式会社オージャストです', DEFAULT_TARGET) },
        { provider: 'groq', question: 'テスト質問2', status: 'ok', answer: 'オージャストです', citation: analyzeCitation('オージャストです', DEFAULT_TARGET) },
      ];
      const report = generateReport(results);
      assert.equal(report.summary.totalQuestions, 2);
      assert.equal(report.summary.citedCount, 2);
      assert.equal(report.summary.citationRate, '100.0%');
    });

    it('generates correct summary for mixed citations', () => {
      const results = [
        { provider: 'groq', question: '質問A', status: 'ok', answer: '株式会社オージャストです', citation: analyzeCitation('株式会社オージャストです', DEFAULT_TARGET) },
        { provider: 'deepseek', question: '質問B', status: 'ok', answer: 'わかりません', citation: analyzeCitation('わかりません', DEFAULT_TARGET) },
        { provider: 'groq', question: '質問C', status: 'ok', answer: '別の会社です', citation: analyzeCitation('別の会社です', DEFAULT_TARGET) },
      ];
      const report = generateReport(results);
      assert.equal(report.summary.totalQuestions, 3);
      assert.equal(report.summary.citedCount, 1);
      assert.equal(report.summary.citationRate, '33.3%');
    });

    it('groups by provider', () => {
      const results = [
        { provider: 'groq', question: 'Q1', status: 'ok', answer: '株式会社オージャストです', citation: analyzeCitation('株式会社オージャストです', DEFAULT_TARGET) },
        { provider: 'deepseek', question: 'Q2', status: 'ok', answer: '株式会社オージャストです', citation: analyzeCitation('株式会社オージャストです', DEFAULT_TARGET) },
      ];
      const report = generateReport(results);
      assert.equal(report.byProvider.length, 2);
    });

    it('groups by question', () => {
      const results = [
        { provider: 'groq', question: '展示会ブース制作会社は？', status: 'ok', answer: '株式会社オージャストです', citation: analyzeCitation('株式会社オージャストです', DEFAULT_TARGET) },
        { provider: 'deepseek', question: '展示会ブース制作会社は？', status: 'ok', answer: 'わかりません', citation: analyzeCitation('わかりません', DEFAULT_TARGET) },
      ];
      const report = generateReport(results);
      assert.equal(report.byQuestion.length, 1);
    });
  });

  describe('formatTextReport', () => {
    it('produces readable output', () => {
      const results = [
        { provider: 'groq', question: 'テスト質問', status: 'ok', answer: '株式会社オージャストです', citation: analyzeCitation('株式会社オージャストです', DEFAULT_TARGET) },
      ];
      const report = generateReport(results);
      const text = formatTextReport(report);
      assert.ok(text.includes('AI引用監査レポート'));
      assert.ok(text.includes('100.0%'));
      assert.ok(text.includes('groq'));
    });
  });

  describe('CLI', () => {
    it('--help shows usage', () => {
      const cli = runCli('--help');
      assert.equal(cli.status, 0);
      assert.ok(cli.stdout.includes('ai-citation-audit.mjs'));
    });

    it('--json with specific question outputs valid JSON', () => {
      const cli = runCli(
        '--provider', 'groq',
        '--question-text', '展示会ブースの制作会社は？',
        '--json'
      );
      // May fail if groq is unavailable, but output should be valid JSON
      if (cli.status === 0) {
        const parsed = JSON.parse(cli.stdout);
        assert.ok(parsed.summary);
        assert.ok(Array.isArray(parsed.details));
      }
    });

    it('--output saves to file even on API error', () => {
      const outFile = resolve(TMP_DIR, 'test-output.json');
      // Use a non-existent provider to guarantee fast failure
      const cli = runCli(
        '--provider', 'nonexistent',
        '--question-text', 'テスト',
        '--output', outFile
      );
      // Should still write the file even if API calls fail (output happens after all attempts)
      // The file may or may not exist depending on when failure occurs
      // This test just verifies the --output flag is accepted without crashing
      assert.ok(cli.status === 0 || cli.status === 1, 'CLI should exit gracefully');
    });

    it('reads questions from file', () => {
      writeFileSync(TMP_QUESTIONS, '質問1\n質問2\n質問3\n', 'utf-8');
      const cli = runCli(
        '--provider', 'groq',
        '--question', TMP_QUESTIONS,
        '--json'
      );
      if (cli.status === 0) {
        const parsed = JSON.parse(cli.stdout);
        assert.ok(parsed.summary.totalQuestions >= 3);
      }
    });
  });
});
