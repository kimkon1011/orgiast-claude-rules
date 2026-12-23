// booth-agent-router.test.mjs — 少数エージェント3層ルーティングのテスト
import { describe, it } from 'node:test';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { classifyComplexity, routeForComplexity } from './booth-agent-router.mjs';

describe('booth-agent-router', () => {
  describe('classifyComplexity', () => {
    it('短いテキストはsimple扱い', () => {
      const result = classifyComplexity('こんにちは');
      assert.equal(result.level, 'simple');
    });

    it('空文字はsimple扱い', () => {
      const result = classifyComplexity('');
      assert.equal(result.level, 'simple');
    });

    it('挨拶・感謝はsimple', () => {
      const result = classifyComplexity('ありがとうございます。確認させてください。');
      assert.equal(result.level, 'simple');
    });

    it('企画・提案はcomplex', () => {
      const result = classifyComplexity(
        '展示会ブースの企画提案をお願いします。レイアウトの比較分析と最適化戦略を考えてください。'
      );
      assert.equal(result.level, 'complex');
    });

    it('見積もり依頼はcomplex', () => {
      const result = classifyComplexity(
        '3x6のブース見積もりをお願いします。予算配分の最適案とスケジュールも含めてください。'
      );
      assert.equal(result.level, 'complex');
    });

    it('デフォルトはsimple（complexキーワードが無い場合）', () => {
      const result = classifyComplexity(
        'これはテスト用の文章です。特に難しい要件はありません。'
      );
      assert.equal(result.level, 'simple');
    });

    it('スコア情報が正しく返る', () => {
      const result = classifyComplexity('提案と見積もりと企画');
      assert.ok(typeof result.scores.simple === 'number');
      assert.ok(typeof result.scores.complex === 'number');
      assert.ok(result.scores.complex > 0);
    });

    it('最小文字数を指定できる', () => {
      const result = classifyComplexity('短い', { minLength: 100 });
      assert.equal(result.level, 'simple');
      assert.ok(result.reason.includes('短い'));
    });
  });

  describe('routeForComplexity', () => {
    it('simpleは安価モデル（DeepSeek）', () => {
      const route = routeForComplexity('simple');
      assert.equal(route.provider, 'deepseek');
      assert.equal(route.costRank, 1);
    });

    it('complexは高性能モデル（Gemini）', () => {
      const route = routeForComplexity('complex');
      assert.equal(route.provider, 'gemini');
      assert.equal(route.costRank, 3);
    });

    it('不明なレベルはsimple扱い', () => {
      const route = routeForComplexity('unknown');
      assert.equal(route.provider, 'deepseek');
    });
  });

  describe('callLlm', () => {
    it('短文でも実行ファイルを保持し、長文の一時ファイルだけを削除する', async t => {
      const dir = mkdtempSync(join(tmpdir(), 'booth-router-test-'));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const router = join(dir, 'booth-agent-router.mjs');
      copyFileSync(new URL('./booth-agent-router.mjs', import.meta.url), router);
      const { callLlm } = await import(pathToFileURL(router).href);
      assert.equal(callLlm('test').success, false);

      const cli = join(dir, 'llm-ask.mjs');
      const stub = `import { readFileSync } from 'node:fs';
        const file = process.argv.includes('--prompt-file') ? process.argv.at(-1) : null;
        console.log(JSON.stringify({ file, prompt: file ? readFileSync(file, 'utf8') : process.argv.at(-1) }));`;
      writeFileSync(cli, stub);
      for (const prompt of ['test prompt', 'あ'.repeat(1001)]) {
        const result = callLlm(prompt);
        assert.equal(result.success, true);
        assert.equal(readFileSync(cli, 'utf8'), stub);
        const data = JSON.parse(result.text);
        assert.equal(data.prompt, prompt);
        if (prompt.length > 1000) {
          assert.ok(data.file);
          assert.equal(existsSync(data.file), false);
        }
      }
    });
  });

  describe('integration (classify → route)', () => {
    it('simpleタスクはDeepSeekへルーティング', () => {
      const complexity = classifyComplexity('ありがとうございます');
      const route = routeForComplexity(complexity.level);
      assert.equal(complexity.level, 'simple');
      assert.equal(route.provider, 'deepseek');
    });

    it('complexタスクはGeminiへルーティング', () => {
      const complexity = classifyComplexity(
        '展示会ブースの戦略的企画提案とデザイン分析をお願いします。'
      );
      const route = routeForComplexity(complexity.level);
      assert.equal(complexity.level, 'complex');
      assert.equal(route.provider, 'gemini');
    });
  });
});
