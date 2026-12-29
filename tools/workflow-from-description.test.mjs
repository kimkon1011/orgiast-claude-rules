/**
 * workflow-from-description.test.mjs
 *
 * X-0107: コードネイティブ再現可能自動化
 * workflow-from-description.mjs のテスト
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateWorkflow, generateWorkflowCode, toSelfVerifyConfig } from './workflow-from-description.mjs';

describe('workflow-from-description', () => {
  describe('generateWorkflow', () => {
    it('展示会ブースの図面更新ワークフローを生成できる', () => {
      const wf = generateWorkflow('展示会ブースの図面が更新されたら、部材リストを再生成し、在庫と照合して不足品をSlackに通知する');

      assert.ok(wf.id, 'IDが生成されている');
      assert.equal(wf.triggerType, 'event');
      assert.ok(wf.steps.length >= 1, '少なくとも1つのステップがある');
      assert.ok(wf.steps.some(s => s.description.includes('部材') || s.description.includes('生成')), '部材リスト生成ステップがある');
    });

    it('スケジュール型ワークフローを生成できる', () => {
      const wf = generateWorkflow('毎週月曜9時に、進行中の全ブース案件の進捗を集計し、遅延案件があれば担当者に通知する');

      assert.equal(wf.triggerType, 'schedule');
      assert.ok(wf.triggerDetail, 'トリガー詳細がある');
      assert.ok(wf.steps.length >= 1);
    });

    it('シンプルな1文からワークフローを生成できる', () => {
      const wf = generateWorkflow('新しい案件が作成されたら、関係者にメールで通知する');

      assert.ok(wf.id);
      assert.equal(wf.triggerType, 'event');
    });

    it('ステップに依存関係が設定される', () => {
      const wf = generateWorkflow('データを集計し、レポートを生成し、Slackに通知する');

      assert.ok(wf.steps.length >= 2, '複数ステップがある');
      // 2つ目以降のステップは前のステップに依存
      for (let i = 1; i < wf.steps.length; i++) {
        assert.ok(wf.steps[i].dependsOn, `ステップ${i + 1}に依存関係がある`);
        assert.equal(wf.steps[i].dependsOn[0], wf.steps[i - 1].id, `ステップ${i + 1}はステップ${i}に依存`);
      }
    });

    it('最大リトライ回数がデフォルト設定される', () => {
      const wf = generateWorkflow('レポートを生成して保存する');

      for (const step of wf.steps) {
        assert.equal(step.maxRetries, 3);
      }
      assert.equal(wf.globalMaxRetries, 3);
    });

    it('globalMaxRetriesのデフォルトは3', () => {
      const wf = generateWorkflow('何か処理する');

      assert.equal(wf.globalMaxRetries, 3);
    });

    it('毎日トリガーを検出できる', () => {
      const wf = generateWorkflow('毎日10時に在庫をチェックする');
      assert.equal(wf.triggerType, 'schedule');
    });

    it('毎月トリガーを検出できる', () => {
      const wf = generateWorkflow('毎月1日に月次レポートを生成する');
      assert.equal(wf.triggerType, 'schedule');
    });

    it('手動トリガーのデフォルトがmanualになる', () => {
      const wf = generateWorkflow('指定されたファイルをPDFに変換する');
      assert.equal(wf.triggerType, 'manual');
    });
  });

  describe('generateWorkflowCode', () => {
    it('実行可能なコードを生成する', () => {
      const wf = generateWorkflow('データを集計してレポートを生成する');
      const code = generateWorkflowCode(wf);

      assert.ok(code.includes("#!/usr/bin/env node"), 'シバンがある');
      assert.ok(code.includes("export const workflow ="), 'ワークフロー定義をエクスポート');
      assert.ok(code.includes("async function step1_"), 'ステップハンドラ関数がある');
    });

    it('生成されたコードにワークフローIDが含まれる', () => {
      const wf = generateWorkflow('テスト用のワークフロー');
      const code = generateWorkflowCode(wf);

      assert.ok(code.includes(wf.id), 'ワークフローIDがコードに含まれる');
    });
  });

  describe('toSelfVerifyConfig', () => {
    it('self-verify-workflow互換の設定を生成する', () => {
      const wf = generateWorkflow('データを集計し、レポートを生成する');
      const config = toSelfVerifyConfig(wf);

      assert.equal(config.id, wf.id);
      assert.equal(config.description, wf.description);
      assert.equal(config.maxRetries, wf.globalMaxRetries);
      assert.ok(config.checkpointPath, 'チェックポイントパスがある');
      assert.ok(config.phases.length >= 1, 'フェーズが定義されている');
    });
  });
});
