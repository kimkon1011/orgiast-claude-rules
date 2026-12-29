import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  X0159_VERSION,
  INQUIRIES_SCHEMA_SQL,
  INQUIRY_CATEGORIES,
  REPLY_TEMPLATES,
  CLASSIFICATION_PROMPT,
  assignPerson,
  buildN8nWorkflow,
  buildInquiryManifest,
} from './x0159-booth-inquiry-workflow.mjs';

const cli = fileURLToPath(new URL('./x0159-booth-inquiry-workflow.mjs', import.meta.url));

// ── 定数テスト ──

test('バージョンが定義されている', () => {
  assert.equal(typeof X0159_VERSION, 'string');
  assert.ok(X0159_VERSION.length > 0);
});

test('INQUIRIES_SCHEMA_SQL は CREATE TABLE を含む', () => {
  assert.match(INQUIRIES_SCHEMA_SQL, /CREATE TABLE IF NOT EXISTS inquiries/);
  assert.match(INQUIRIES_SCHEMA_SQL, /PRIMARY KEY/);
  assert.match(INQUIRIES_SCHEMA_SQL, /status.*DEFAULT 'new'/);
  assert.match(INQUIRIES_SCHEMA_SQL, /created_at.*DEFAULT NOW\(\)/);
});

test('INQUIRY_CATEGORIES は5カテゴリを持つ', () => {
  assert.equal(INQUIRY_CATEGORIES.length, 5);
  const ids = INQUIRY_CATEGORIES.map((c) => c.id);
  assert.ok(ids.includes('booth_rental'));
  assert.ok(ids.includes('exhibition_sales'));
  assert.ok(ids.includes('consultation'));
  assert.ok(ids.includes('support'));
  assert.ok(ids.includes('other'));
  for (const cat of INQUIRY_CATEGORIES) {
    assert.ok(typeof cat.label === 'string' && cat.label.length > 0);
    assert.ok(Array.isArray(cat.keywords));
    assert.ok(typeof cat.fallbackAssignee === 'string');
  }
});

test('REPLY_TEMPLATES は5種類のテンプレートを持つ', () => {
  const keys = Object.keys(REPLY_TEMPLATES);
  assert.equal(keys.length, 5);
  assert.ok(keys.includes('booth_rental'));
  assert.ok(keys.includes('exhibition_sales'));
  assert.ok(keys.includes('consultation'));
  assert.ok(keys.includes('support'));
  assert.ok(keys.includes('other'));
  for (const k of keys) {
    assert.ok(typeof REPLY_TEMPLATES[k].subject === 'string');
    assert.ok(typeof REPLY_TEMPLATES[k].body === 'string');
    assert.match(REPLY_TEMPLATES[k].body, /\{company_name\}/);
    assert.match(REPLY_TEMPLATES[k].body, /\{message\}/);
  }
});

test('CLASSIFICATION_PROMPT は JSON 出力を要求する', () => {
  assert.match(CLASSIFICATION_PROMPT, /category/);
  assert.match(CLASSIFICATION_PROMPT, /confidence/);
  assert.match(CLASSIFICATION_PROMPT, /booth_rental|exhibition_sales|consultation/);
});

// ── assignPerson ──

test('assignPerson はカテゴリに対応する担当者を返す', () => {
  const booth = assignPerson('booth_rental', '');
  assert.ok(booth.name);
  assert.match(booth.email, /@/);
  assert.equal(booth.cc, 'satou@orgiast.jp');

  const sales = assignPerson('exhibition_sales', '');
  assert.equal(sales.name, '佐藤優奈');
  assert.equal(sales.email, 'satou@orgiast.jp');
  assert.equal(sales.cc, null);

  const fallback = assignPerson('unknown', '');
  assert.ok(fallback.name);
});

// ── buildN8nWorkflow ──

test('buildN8nWorkflow は既定値で n8n ワークフローを生成する', () => {
  const workflow = buildN8nWorkflow();
  assert.equal(workflow.name, '展示会ブース問い合わせ自動化');
  assert.equal(typeof workflow.nodes, 'object');
  assert.ok(workflow.nodes.length >= 5);
  assert.equal(typeof workflow.connections, 'object');
  assert.ok(workflow.connections.length >= 7);
  assert.equal(workflow.version, X0159_VERSION);
});

test('buildN8nWorkflow は Webhook ノードを含む', () => {
  const workflow = buildN8nWorkflow({ webhookPath: '/test-inquiry' });
  const webhookNode = workflow.nodes.find((n) => n.type === 'n8n-nodes-base.webhook');
  assert.ok(webhookNode);
  assert.equal(webhookNode.parameters.path, '/test-inquiry');
});

test('buildN8nWorkflow は AI 分類ノードを含む', () => {
  const workflow = buildN8nWorkflow({ aiProvider: 'groq' });
  const httpNodes = workflow.nodes.filter((n) => n.type === 'n8n-nodes-base.httpRequest');
  assert.ok(httpNodes.length >= 1);
  const classifyNode = workflow.nodes.find((n) => n.name.startsWith('AI 分類'));
  assert.ok(classifyNode);
  assert.match(classifyNode.parameters.url, /groq\.com/);
});

test('buildN8nWorkflow はカテゴリ別ルーティングノードを含む', () => {
  const workflow = buildN8nWorkflow();
  const routerNode = workflow.nodes.find((n) => n.type === 'n8n-nodes-base.switch');
  assert.ok(routerNode);
  const routes = routerNode.parameters.rules.string.map((r) => r.value);
  assert.ok(routes.includes('booth_rental'));
  assert.ok(routes.includes('exhibition_sales'));
  assert.ok(routes.includes('consultation'));
  assert.ok(routes.includes('support'));
});

test('buildN8nWorkflow は Supabase 保存ノードを含む', () => {
  const workflow = buildN8nWorkflow();
  const supabaseNode = workflow.nodes.find((n) => n.type === 'n8n-nodes-base.supabase');
  assert.ok(supabaseNode);
  assert.equal(supabaseNode.parameters.tableId, 'inquiries');
  assert.equal(supabaseNode.parameters.operation, 'insert');
});

test('buildN8nWorkflow は Slack 通知ノードを含む', () => {
  const workflow = buildN8nWorkflow();
  const slackNode = workflow.nodes.find((n) => n.name === 'Slack 通知');
  assert.ok(slackNode);
  assert.equal(slackNode.parameters.method, 'POST');
});

test('buildN8nWorkflow は oxylabs 有効時に競合調査ノードを追加する', () => {
  const without = buildN8nWorkflow({ oxylabsEnabled: false });
  const withOxylabs = buildN8nWorkflow({ oxylabsEnabled: true });
  assert.equal(without.nodes.filter((n) => n.name === 'Oxylabs 競合調査').length, 0);
  assert.equal(withOxylabs.nodes.filter((n) => n.name === 'Oxylabs 競合調査').length, 1);
});

test('buildN8nWorkflow は DeepSeek と OpenRouter もサポートする', () => {
  const groq = buildN8nWorkflow({ aiProvider: 'groq' });
  const deepseek = buildN8nWorkflow({ aiProvider: 'deepseek' });
  const openrouter = buildN8nWorkflow({ aiProvider: 'openrouter' });
  const c1 = groq.nodes.find((n) => n.name.startsWith('AI 分類'));
  const c2 = deepseek.nodes.find((n) => n.name.startsWith('AI 分類'));
  const c3 = openrouter.nodes.find((n) => n.name.startsWith('AI 分類'));
  assert.match(c1.parameters.url, /groq/);
  assert.match(c2.parameters.url, /deepseek/);
  assert.match(c3.parameters.url, /openrouter/);
});

// ── buildInquiryManifest ──

test('buildInquiryManifest は完全なマニフェストを返す', () => {
  const manifest = buildInquiryManifest();
  assert.equal(manifest.proposal, 'X-0159');
  assert.equal(manifest.version, X0159_VERSION);
  assert.ok(manifest.manifest.supabaseSchema);
  assert.ok(manifest.manifest.n8nWorkflow);
  assert.ok(manifest.manifest.classification);
  assert.ok(manifest.manifest.replyTemplates);
  assert.ok(manifest.manifest.assignmentRules);
  assert.equal(manifest.manifest.oxylabsEnabled, false);
});

test('buildInquiryManifest は oxylabs 設定を反映する', () => {
  const manifest = buildInquiryManifest({ oxylabsEnabled: true, aiProvider: 'deepseek' });
  assert.equal(manifest.manifest.oxylabsEnabled, true);
  assert.equal(manifest.manifest.classification.provider, 'deepseek');
});

// ── CLI ──

test('CLI --help は使用方法を表示する', () => {
  const result = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /X-0159/);
  assert.match(result.stdout, /--sql-only/);
  assert.match(result.stdout, /--n8n-only/);
});

test('CLI --sql-only は DDL を出力する', () => {
  const result = spawnSync(process.execPath, [cli, '--sql-only'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /CREATE TABLE IF NOT EXISTS inquiries/);
  assert.match(result.stdout, /PRIMARY KEY/);
});

test('CLI --n8n-only は n8n ワークフロー JSON を出力する', () => {
  const result = spawnSync(process.execPath, [cli, '--n8n-only'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  const workflow = JSON.parse(result.stdout);
  assert.equal(workflow.name, '展示会ブース問い合わせ自動化');
  assert.ok(workflow.nodes.length >= 5);
});

test('CLI --n8n-only --provider deepseek でプロバイダを指定', () => {
  const result = spawnSync(process.execPath, [cli, '--n8n-only', '--provider', 'deepseek'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  const workflow = JSON.parse(result.stdout);
  const classifyNode = workflow.nodes.find((n) => n.name.startsWith('AI 分類'));
  assert.match(classifyNode.parameters.url, /deepseek/);
});

test('CLI --prompt-only は分類プロンプトを出力する', () => {
  const result = spawnSync(process.execPath, [cli, '--prompt-only'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /category/);
});

test('CLI --out でファイル出力できる', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'x0159-'));
  const outFile = join(tmp, 'manifest.json');
  const result = spawnSync(process.execPath, [cli, '--out', outFile], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const content = JSON.parse(readFileSync(outFile, 'utf8'));
  assert.equal(content.proposal, 'X-0159');
});

test('CLI --provider が無効な値だとエラーを返す', () => {
  const result = spawnSync(process.execPath, [cli, '--n8n-only', '--provider', 'claude'], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr || '', /エラー/);
});

