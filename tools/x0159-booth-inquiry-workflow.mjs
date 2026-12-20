#!/usr/bin/env node

/**
 * X-0159: 展示会ブース問い合わせ自動化ワークフロー定義生成
 *
 * 生成するもの:
 *   1. Supabase inquiries テーブル DDL (SQL)
 *   2. n8n ワークフロー JSON (インポート可能)
 *   3. AI 分類用プロンプト定義 (Groq/DeepSeek)
 *   4. 自動返信テンプレート
 *
 * 外部API呼び出し・送信・課金なし。
 * 展示会ブースサイト問い合わせを n8n + Supabase + Groq/DeepSeek で自動化するための
 * 実行マニフェストを生成する。
 */

import { writeFileSync } from 'node:fs';
import { isEntry } from './is-entry.mjs';

// ── 定数 ──────────────────────────────────────────────

export const X0159_VERSION = '0.1.0';

/** Supabase スキーマ: inquiries テーブル */
export const INQUIRIES_SCHEMA_SQL = `-- X-0159: inquiries テーブル
-- 展示会ブースの問い合わせを一元管理する

CREATE TABLE IF NOT EXISTS inquiries (
  id            UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source        VARCHAR(50)  NOT NULL DEFAULT 'web_form', -- web_form / email / line
  company_name  TEXT,
  contact_name  TEXT         NOT NULL,
  email         TEXT         NOT NULL,
  phone         TEXT,
  inquiry_type  VARCHAR(50)  NOT NULL DEFAULT 'other', -- booth_rental / exhibition_sales / consultation / other
  message       TEXT         NOT NULL,
  category      VARCHAR(50),            -- AI 分類結果（後述のカテゴリ一覧から）
  category_raw  JSONB,                  -- AI 分類の生出力（確信度など）
  assigned_to   VARCHAR(100),           -- 担当者
  status        VARCHAR(20)  NOT NULL DEFAULT 'new', -- new / replied / contacted / closed
  reply_template TEXT,                  -- 適用した返信テンプレート名
  replied_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- インデックス
CREATE INDEX IF NOT EXISTS idx_inquiries_status   ON inquiries (status);
CREATE INDEX IF NOT EXISTS idx_inquiries_type     ON inquiries (inquiry_type);
CREATE INDEX IF NOT EXISTS idx_inquiries_source   ON inquiries (source);
CREATE INDEX IF NOT EXISTS idx_inquiries_created  ON inquiries (created_at DESC);

-- 更新トリガー
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inquiries_updated_at ON inquiries;
CREATE TRIGGER trg_inquiries_updated_at
  BEFORE UPDATE ON inquiries
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`;

/** AI 分類のカテゴリ定義 */
export const INQUIRY_CATEGORIES = Object.freeze([
  {
    id: 'booth_rental',
    label: 'ブース制作・レンタル',
    keywords: ['レンタル', 'ブース制作', '装飾', '設計', 'サイズ', '小間', '出展料'],
    description: '展示会ブースの設計・制作・レンタルに関する問い合わせ',
    fallbackAssignee: 'producer',  // ブース制作担当
  },
  {
    id: 'exhibition_sales',
    label: '出展提案・販売',
    keywords: ['出展', '共同出展', '販売促進', 'プロモーション', '商談', 'リード獲得'],
    description: '展示会への出展提案や共同出展の問い合わせ',
    fallbackAssignee: 'sales',  // 営業担当
  },
  {
    id: 'consultation',
    label: '相談・見積もり',
    keywords: ['見積もり', '相見積もり', '予算', '概算', 'プラン', '料金'],
    description: '見積もり依頼や予算相談',
    fallbackAssignee: 'sales',
  },
  {
    id: 'support',
    label: 'サポート・運営',
    keywords: ['搬入', '搬出', '設営', '運営', 'スケジュール', '準備'],
    description: '展示会運営・設営に関する問い合わせ',
    fallbackAssignee: 'operations',
  },
  {
    id: 'other',
    label: 'その他',
    keywords: [],
    description: '上記以外の問い合わせ（手動振り分け）',
    fallbackAssignee: 'sales',
  },
]);

/** 自動返信テンプレート */
export const REPLY_TEMPLATES = Object.freeze({
  booth_rental: {
    subject: '【オージャスト】展示会ブース制作に関するお問い合わせありがとうございます',
    body: `{company_name} 様

お問い合わせいただきありがとうございます。
ブース制作・レンタルに関するご依頼を承りました。

以下の内容で確認を進めます。
━━━━━━━━━━━━━━━━
お問い合わせ内容:
{message}
━━━━━━━━━━━━━━━━

担当者より {{{EOD}}} 営業日以内にご連絡いたします。
なお、お急ぎの場合はお電話でも承ります。

何卒よろしくお願い申し上げます。

株式会社オージャスト
展示会ブース担当
{assignee_name}
{assignee_email}
`,
  },
  exhibition_sales: {
    subject: '【オージャスト】出展提案に関するお問い合わせありがとうございます',
    body: `{company_name} 様

出展提案に関するお問い合わせをいただき、ありがとうございます。

以下の内容を確認いたしました。
━━━━━━━━━━━━━━━━
お問い合わせ内容:
{message}
━━━━━━━━━━━━━━━━

担当者より {{{EOD}}} 営業日以内にご連絡いたします。
ご要望に合わせた出展プランをご提案させていただきます。

株式会社オージャスト
営業担当
{assignee_name}
{assignee_email}
`,
  },
  consultation: {
    subject: '【オージャスト】お見積もり依頼ありがとうございます',
    body: `{company_name} 様

お見積もり依頼をいただき、ありがとうございます。

以下の内容をもとに {{{EOD}}} 営業日以内に見積もりを作成いたします。
━━━━━━━━━━━━━━━━
ご依頼内容:
{message}
━━━━━━━━━━━━━━━━

見積もり完成次第、改めてご連絡申し上げます。

株式会社オージャスト
{assignee_name}
{assignee_email}
`,
  },
  support: {
    subject: '【オージャスト】展示会運営に関するお問い合わせありがとうございます',
    body: `{company_name} 様

展示会運営に関するお問い合わせをいただき、ありがとうございます。

以下の内容を確認いたしました。
━━━━━━━━━━━━━━━━
お問い合わせ内容:
{message}
━━━━━━━━━━━━━━━━

担当者より {{{EOD}}} 営業日以内にご連絡いたします。
必要な準備についてご案内させていただきます。

株式会社オージャスト
{assignee_name}
{assignee_email}
`,
  },
  other: {
    subject: '【オージャスト】お問い合わせありがとうございます',
    body: `{company_name} 様

お問い合わせいただきありがとうございます。

以下の内容を承りました。
━━━━━━━━━━━━━━━━
お問い合わせ内容:
{message}
━━━━━━━━━━━━━━━━

担当者より {{{EOD}}} 営業日以内にご連絡いたします。
今しばらくお待ちくださいますようお願い申し上げます。

株式会社オージャスト
{assignee_name}
{assignee_email}
`,
  },
});

/** 問い合わせ分類用 AI プロンプト（Groq/DeepSeek 兼用） */
export const CLASSIFICATION_PROMPT = `あなたは展示会ブースの問い合わせを分類するアシスタントです。
与えられたメッセージを以下のカテゴリのいずれかに分類し、JSON で出力してください。

カテゴリ一覧:
- booth_rental: ブース制作・レンタル・装飾・設計の問い合わせ
- exhibition_sales: 出展提案・共同出展・販売促進の問い合わせ
- consultation: 見積もり依頼・予算相談
- support: 搬入搬出・設営・運営の問い合わせ
- other: 上記以外

出力形式:
{"category": "<カテゴリID>", "confidence": <0.0〜1.0>, "reason": "<分類理由の簡潔な説明>"}

注意: 複数カテゴリに該当する場合は最も適切な1つを選び、確信度を正直に出力してください。`;

/** オージャスト社内ルールに基づく担当割り振り */
export function assignPerson(category, inquiryType) {
  const rules = {
    booth_rental:    { name: 'ブース制作担当', email: 'booth@orgiast.jp', cc: 'satou@orgiast.jp' },
    exhibition_sales: { name: '佐藤優奈', email: 'satou@orgiast.jp', cc: null },
    consultation:    { name: '佐藤優奈', email: 'satou@orgiast.jp', cc: null },
    support:         { name: '運営担当', email: 'operations@orgiast.jp', cc: 'satou@orgiast.jp' },
    other:           { name: '佐藤優奈', email: 'satou@orgiast.jp', cc: null },
  };
  return rules[category] || rules.other;
}

// ── n8n ワークフロー定義 ──────────────────────────────

/**
 * n8n ワークフロー JSON を生成する（n8n にインポート可能な形式）
 *
 * @param {object} opts
 * @param {string} opts.workflowName - ワークフロー名
 * @param {string} opts.webhookPath - Webhook のパス（例: /booth-inquiry）
 * @param {'groq'|'deepseek'|'openrouter'} opts.aiProvider - AI 分類プロバイダ
 * @param {string} opts.aiApiKey - API キー（実際の値は未設定、プレースホルダ）
 * @param {boolean} opts.oxylabsEnabled - Oxylabs MCP 連携を有効にするか
 * @param {string} opts.slackWebhookUrl - Slack通知URL（プレースホルダ）
 * @returns {object} n8n ワークフロー JSON
 */
export function buildN8nWorkflow(opts = {}) {
  const {
    workflowName = '展示会ブース問い合わせ自動化',
    webhookPath = '/booth-inquiry',
    aiProvider = 'groq',
    aiApiKey = '{{AI_API_KEY}}',
    oxylabsEnabled = false,
    slackWebhookUrl = '{{SLACK_WEBHOOK_URL}}',
  } = opts;

  // === ノード定義 ===

  // 1. Webhook 受信
  const webhookNode = {
    id: 'node-webhook',
    name: 'Webhook 受信',
    type: 'n8n-nodes-base.webhook',
    typeVersion: 1,
    position: [250, 300],
    parameters: {
      httpMethod: 'POST',
      path: webhookPath,
      options: {},
    },
  };

  // 2. 入力検証
  const validateNode = {
    id: 'node-validate',
    name: '入力検証',
    type: 'n8n-nodes-base.set',
    typeVersion: 1,
    position: [450, 300],
    parameters: {
      values: {
        string: [
          { name: 'source', value: '={{ $json.source || "web_form" }}' },
          { name: 'company_name', value: '={{ $json.company_name || "" }}' },
          { name: 'contact_name', value: '={{ $json.contact_name }}' },
          { name: 'email', value: '={{ $json.email }}' },
          { name: 'phone', value: '={{ $json.phone || "" }}' },
          { name: 'message', value: '={{ $json.message }}' },
          { name: 'inquiry_type', value: '={{ $json.inquiry_type || "other" }}' },
        ],
      },
      options: {},
    },
  };

  // 3. AI 分類（HTTP Request → Groq/DeepSeek API）
  const classifyNode = {
    id: 'node-classify',
    name: `AI 分類（${aiProvider}）`,
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: [650, 300],
    parameters: {
      method: 'POST',
      url: aiProvider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : aiProvider === 'deepseek'
          ? 'https://api.deepseek.com/chat/completions'
          : 'https://openrouter.ai/api/v1/chat/completions',
      authentication: 'genericCredentialType',
      nodeCredentialType: 'httpRequest',
      sendBody: true,
      bodyParameters: {
        parameters: [
          {
            name: 'model',
            value: aiProvider === 'groq' ? 'llama-3.3-70b-versatile'
              : aiProvider === 'deepseek' ? 'deepseek-chat'
              : 'openrouter/auto',
          },
          {
            name: 'messages',
            value: JSON.stringify([
              { role: 'system', content: CLASSIFICATION_PROMPT },
              { role: 'user', content: '={{ `会社名: ${$json["company_name"]}\n氏名: ${$json["contact_name"]}\nメッセージ: ${$json["message"]}` }}' },
            ]),
          },
          { name: 'temperature', value: 0.1 },
        ],
      },
      options: {},
    },
  };

  // 4. 条件分岐（カテゴリ別ルーティング）
  const routerNode = {
    id: 'node-router',
    name: 'カテゴリ別ルーティング',
    type: 'n8n-nodes-base.switch',
    typeVersion: 1,
    position: [850, 300],
    parameters: {
      dataType: 'string',
      value1: '={{ ($json.category || "other").trim() }}',
      rules: {
        string: [
          { value: 'booth_rental', outputKey: 'booth_rental' },
          { value: 'exhibition_sales', outputKey: 'exhibition_sales' },
          { value: 'consultation', outputKey: 'consultation' },
          { value: 'support', outputKey: 'support' },
        ],
      },
      fallbackOutput: 'other',
    },
  };

  // 5. Supabase 保存
  const supabaseNode = {
    id: 'node-supabase',
    name: 'Supabase 保存',
    type: 'n8n-nodes-base.supabase',
    typeVersion: 1,
    position: [850, 500],
    parameters: {
      tableId: 'inquiries',
      operation: 'insert',
      dataToSend: 'defineBelow',
      fieldsToSend: {
        values: {
          string: [
            { name: 'source', value: '={{ $json.source }}' },
            { name: 'company_name', value: '={{ $json.company_name }}' },
            { name: 'contact_name', value: '={{ $json.contact_name }}' },
            { name: 'email', value: '={{ $json.email }}' },
            { name: 'phone', value: '={{ $json.phone }}' },
            { name: 'inquiry_type', value: '={{ $json.inquiry_type }}' },
            { name: 'message', value: '={{ $json.message }}' },
            { name: 'category', value: '={{ $json.category }}' },
            { name: 'category_raw', value: '={{ $json.raw }}' },
            { name: 'status', value: 'new' },
          ],
        },
      },
      options: {},
    },
  };

  // 6. Slack 通知
  const slackNode = {
    id: 'node-slack',
    name: 'Slack 通知',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: [850, 700],
    parameters: {
      method: 'POST',
      url: slackWebhookUrl,
      authentication: 'none',
      sendBody: true,
      bodyParameters: {
        parameters: [
          {
            name: 'text',
            value: '={{ `【新規問い合わせ】\n会社: ${$json["company_name"]}\n氏名: ${$json["contact_name"]}\n区分: ${$json["inquiry_type"]}\n分類: ${$json["category"]}\n内容: ${$json["message"]}` }}',
          },
        ],
      },
    },
  };

  // 7. Oxylabs MCP（任意: 競合調査）
  const oxylabsNode = oxylabsEnabled ? {
    id: 'node-oxylabs',
    name: 'Oxylabs 競合調査',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: [1050, 500],
    parameters: {
      method: 'POST',
      url: 'https://mcp.oxylabs.io/web-search',
      authentication: 'genericCredentialType',
      nodeCredentialType: 'httpRequest',
      sendBody: true,
      bodyParameters: {
        parameters: [
          {
            name: 'query',
            value: '={{ `「${$json["company_name"]}」 展示会 ブース 出展` }}',
          },
          { name: 'max_results', value: 5 },
        ],
      },
      options: {},
    },
  } : null;

  // === 接続 ===
  const connections = [
    { from: 'node-webhook', to: 'node-validate' },
    { from: 'node-validate', to: 'node-classify' },
    { from: 'node-classify', to: 'node-router' },
  ];

  const supabaseConnections = [
    { from: 'node-router', to: 'node-supabase', output: 'booth_rental' },
    { from: 'node-router', to: 'node-supabase', output: 'exhibition_sales' },
    { from: 'node-router', to: 'node-supabase', output: 'consultation' },
    { from: 'node-router', to: 'node-supabase', output: 'support' },
    { from: 'node-router', to: 'node-supabase', output: 'other' },
  ];

  const slackConnections = [
    { from: 'node-supabase', to: 'node-slack' },
  ];

  const allNodes = [
    webhookNode, validateNode, classifyNode, routerNode,
    supabaseNode, slackNode,
    ...(oxylabsNode ? [oxylabsNode] : []),
  ];

  return {
    name: workflowName,
    nodes: allNodes,
    connections: [
      ...connections,
      ...supabaseConnections,
      ...slackConnections,
      ...(oxylabsEnabled ? [{ from: 'node-supabase', to: 'node-oxylabs' }] : []),
    ],
    settings: {
      saveManualExecutions: true,
      callerPolicy: 'workflowFrom',
    },
    createdAt: new Date().toISOString(),
    version: X0159_VERSION,
  };
}

/**
 * 最小実用成果物のワークフローマニフェストを構築する
 *
 * 以下をまとめて返す:
 *   - Supabase スキーマ SQL
 *   - n8n ワークフロー JSON
 *   - 分類カテゴリ一覧
 *   - 返信テンプレート一覧
 *   - AI 分類用プロンプト
 *   - 担当割り振りルール
 *
 * @param {object} [opts] - buildN8nWorkflow に渡すオプション
 * @returns {object} マニフェスト
 */
export function buildInquiryManifest(opts = {}) {
  const n8nWorkflow = buildN8nWorkflow(opts);

  return {
    proposal: 'X-0159',
    version: X0159_VERSION,
    generatedAt: new Date().toISOString(),
    manifest: {
      supabaseSchema: {
        ddl: INQUIRIES_SCHEMA_SQL,
        table: 'inquiries',
        description: '展示会ブース問い合わせ管理テーブル',
      },
      n8nWorkflow,
      classification: {
        provider: opts.aiProvider || 'groq',
        categories: INQUIRY_CATEGORIES,
        prompt: CLASSIFICATION_PROMPT,
      },
      replyTemplates: Object.fromEntries(
        Object.entries(REPLY_TEMPLATES).map(([key, tpl]) => [
          key,
          { subject: tpl.subject, bodyPreview: tpl.body.substring(0, 80) + '…' },
        ])
      ),
      assignmentRules: Object.fromEntries(
        INQUIRY_CATEGORIES.map((cat) => [
          cat.id,
          assignPerson(cat.id, ''),
        ])
      ),
      oxylabsEnabled: opts.oxylabsEnabled || false,
    },
  };
}

// ── CLI ────────────────────────────────────────────────

function usage() {
  console.log(`X-0159 展示会ブース問い合わせ自動化 ワークフロー定義生成 CLI

使い方:
  node tools/x0159-booth-inquiry-workflow.mjs [options]

オプション:
  --name <name>              ワークフロー名（既定: 展示会ブース問い合わせ自動化）
  --path <path>              Webhook パス（既定: /booth-inquiry）
  --provider <groq|deepseek|openrouter>  AI 分類プロバイダ（既定: groq）
  --oxylabs                  Oxylabs MCP 連携を有効にする
  --out <file>               出力先ファイル（既定: stdout）
  --sql-only                 Supabase DDL のみ出力
  --n8n-only                 n8n ワークフロー JSON のみ出力
  --prompt-only              分類プロンプトのみ出力
  --schema                   マニフェスト全体（既定）
`);
}

export function main(args = process.argv.slice(2)) {
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    usage();
    return 0;
  }

  if (args.includes('--sql-only')) return outputSql(args) ? 0 : 1;
  if (args.includes('--n8n-only')) return outputN8n(args) ? 0 : 1;
  if (args.includes('--prompt-only')) { console.log(CLASSIFICATION_PROMPT); return 0; }

  return outputManifest(args) ? 0 : 1;
}

function parseOpts(args) {
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
  };
  const has = (flag) => args.includes(flag);

  const aiProvider = get('--provider');
  const validProviders = ['groq', 'deepseek', 'openrouter'];
  if (aiProvider && !validProviders.includes(aiProvider)) {
    console.error(`エラー: --provider は ${validProviders.join('/')} のいずれか（指定: ${aiProvider}）`);
    process.exitCode = 1;
    return null;
  }

  return {
    workflowName: get('--name') || '展示会ブース問い合わせ自動化',
    webhookPath: get('--path') || '/booth-inquiry',
    aiProvider: aiProvider || 'groq',
    aiApiKey: '{{AI_API_KEY}}',
    oxylabsEnabled: has('--oxylabs'),
    slackWebhookUrl: '{{SLACK_WEBHOOK_URL}}',
    outFile: get('--out'),
  };
}

function outputSql(args) {
  const opts = parseOpts(args);
  if (!opts) return false;
  const output = INQUIRIES_SCHEMA_SQL;
  if (opts.outFile) {
    try { writeFileSync(opts.outFile, output, 'utf8'); } catch (e) { console.error(e.message); return false; }
  } else {
    console.log(output);
  }
  return true;
}

function outputN8n(args) {
  const opts = parseOpts(args);
  if (!opts) return false;
  const workflow = buildN8nWorkflow(opts);
  const json = JSON.stringify(workflow, null, 2);
  if (opts.outFile) {
    try { writeFileSync(opts.outFile, json, 'utf8'); } catch (e) { console.error(e.message); return false; }
  } else {
    console.log(json);
  }
  return true;
}

function outputManifest(args) {
  const opts = parseOpts(args);
  if (!opts) return false;
  const manifest = buildInquiryManifest(opts);
  const json = JSON.stringify(manifest, null, 2);
  if (opts.outFile) {
    try { writeFileSync(opts.outFile, json, 'utf8'); } catch (e) { console.error(e.message); return false; }
  } else {
    console.log(json);
  }
  return true;
}

// ── 直接実行 ──────────────────────────────────────────

if (isEntry(import.meta.url)) {
  const exitCode = main();
  process.exitCode = exitCode;
}