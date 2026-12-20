#!/usr/bin/env node
// tools/x0167-dataforseo-connector.mjs
// X-0167 DataForSEO キーワードリサーチコネクタ
// DataForSEO API と連携し、展示会・ブース関連キーワードの調査を
// Claude/ChatGPT が利用できる形で提供するCLIツール。
//
// 使い方:
//   node tools/x0167-dataforseo-connector.mjs <keyword> [options]
//   node tools/x0167-dataforseo-connector.mjs --expo-keywords
//   node tools/x0167-dataforseo-connector.mjs --mock --keyword "展示会ブース 制作"
//   node tools/x0167-dataforseo-connector.mjs --suggest "展示会ブース"
//
// 環境変数:
//   DATAFORSEO_LOGIN    DataForSEO API ログイン (メールアドレス)
//   DATAFORSEO_PASSWORD  DataForSEO API パスワード
//   DATAFORSEO_MOCK      1 に設定でモックモード (テスト/デモ用)

import https from 'node:https';
import { isEntry } from './is-entry.mjs';

// ---------- 定数 ----------

const API_BASE = 'https://api.dataforseo.com';
const API_VERSION = 'v3';
const USD_TO_JPY = 150;

// 展示会・ブース関連の事前定義キーワードセット
const EXPO_KEYWORDS = [
  '展示会 ブース 制作',
  '展示会 ブース デザイン',
  'イベント ブース 施工',
  '展示会 出展 準備',
  'ブース 装飾 会社',
  '展示会 小間 レイアウト',
  'ブース 設計 東京',
  '展示会 プロモーション',
  '企業 展示会 出展 効果',
  '展示会 ブース レンタル',
  '展示会 集客 方法',
  'ブース グラフィック デザイン',
  '展示会 備品 レンタル',
  'イベント 空間 デザイン',
  '展示会 ブース 費用',
  '東京 ビッグサイト 出展',
  '幕張メッセ ブース',
  '展示会 マーケティング',
  'ブース 演出 照明',
  '展示会 成功 事例',
];

// モックデータ (DataForSEO に似せた構造)
const MOCK_SEARCH_VOLUME = {
  '展示会 ブース 制作': { volume: 2400, cpc: 850, competition: 0.65 },
  '展示会 ブース デザイン': { volume: 1800, cpc: 720, competition: 0.58 },
  'イベント ブース 施工': { volume: 1200, cpc: 950, competition: 0.42 },
  '展示会 出展 準備': { volume: 3200, cpc: 450, competition: 0.35 },
  'ブース 装飾 会社': { volume: 890, cpc: 1100, competition: 0.38 },
  '展示会 小間 レイアウト': { volume: 560, cpc: 680, competition: 0.31 },
  'ブース 設計 東京': { volume: 720, cpc: 980, competition: 0.45 },
  '展示会 プロモーション': { volume: 1500, cpc: 520, competition: 0.40 },
  '企業 展示会 出展 効果': { volume: 680, cpc: 620, competition: 0.28 },
  '展示会 ブース レンタル': { volume: 1900, cpc: 780, competition: 0.52 },
  '展示会 集客 方法': { volume: 1300, cpc: 490, competition: 0.33 },
  'ブース グラフィック デザイン': { volume: 440, cpc: 840, competition: 0.36 },
  '展示会 備品 レンタル': { volume: 590, cpc: 650, competition: 0.30 },
  'イベント 空間 デザイン': { volume: 2100, cpc: 760, competition: 0.48 },
  '展示会 ブース 費用': { volume: 2800, cpc: 600, competition: 0.55 },
  '東京 ビッグサイト 出展': { volume: 1100, cpc: 530, competition: 0.39 },
  '幕張メッセ ブース': { volume: 820, cpc: 580, competition: 0.34 },
  '展示会 マーケティング': { volume: 1700, cpc: 480, competition: 0.44 },
  'ブース 演出 照明': { volume: 390, cpc: 920, competition: 0.27 },
  '展示会 成功 事例': { volume: 950, cpc: 550, competition: 0.32 },
};

const MOCK_SUGGESTIONS = {
  '展示会 ブース': [
    '展示会 ブース 制作 会社',
    '展示会 ブース デザイン 事例',
    '展示会 ブース レイアウト',
    '展示会 ブース 装飾 会社',
    '展示会 ブース レンタル 価格',
    '展示会 ブース 施工 期間',
    '展示会 ブース 照明 演出',
    '展示会 ブース 集客 ノウハウ',
  ],
};

// ---------- API クライアント ----------

/**
 * DataForSEO API にリクエストを送信する
 * @param {string} endpoint - API エンドポイント (/v3/...)
 * @param {object} data - POST データ
 * @returns {Promise<object>} API レスポンス
 */
function callDataForSEO(endpoint, data) {
  const login = process.env.DATAFORSEO_LOGIN || '';
  const password = process.env.DATAFORSEO_PASSWORD || '';
  const auth = Buffer.from(`${login}:${password}`).toString('base64');

  const postData = JSON.stringify(data);

  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, API_BASE);
    const options = {
      hostname: url.hostname,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData),
      },
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error(`API parse error: ${body.slice(0, 200)}`));
        }
      });
    });

    req.on('error', (err) => reject(new Error(`API request failed: ${err.message}`)));
    req.write(postData);
    req.end();
  });
}

// ---------- コア機能 ----------

/**
 * キーワードの検索ボリュームを取得
 * @param {string[]} keywords - 調査するキーワードの配列
 * @param {boolean} mock - モックモード
 * @returns {Promise<object[]>} キーワードデータの配列
 */
async function getSearchVolume(keywords, mock = false) {
  if (mock) {
    return keywords.map(kw => {
      const mockData = MOCK_SEARCH_VOLUME[kw];
      return {
        keyword: kw,
        search_volume: mockData?.volume ?? Math.floor(Math.random() * 3000) + 100,
        cpc: mockData?.cpc ?? Math.floor(Math.random() * 1000) + 200,
        competition: mockData?.competition ?? (Math.random() * 0.6 + 0.1),
        source: 'mock',
      };
    });
  }

  const response = await callDataForSEO(`/${API_VERSION}/keywords_data/google/search_volume/live`, [{
    keywords,
    location_name: 'Japan',
    language_name: 'Japanese',
  }]);

  if (!response?.tasks?.[0]?.result) {
    throw new Error(`DataForSEO API error: ${JSON.stringify(response?.status_message || 'unknown')}`);
  }

  return response.tasks[0].result.map(item => ({
    keyword: item.keyword,
    search_volume: item.keyword_data?.search_volume ?? 0,
    cpc: item.keyword_data?.cpc ?? 0,
    competition: item.keyword_data?.competition ?? 0,
    source: 'dataforseo',
  }));
}

/**
 * キーワードのサジェストを取得
 * @param {string} keyword - ベースキーワード
 * @param {boolean} mock - モックモード
 * @returns {Promise<string[]>} サジェストキーワードの配列
 */
async function getSuggestions(keyword, mock = false) {
  if (mock) {
    return MOCK_SUGGESTIONS[keyword] ?? [
      `${keyword} 制作 会社`,
      `${keyword} 費用`,
      `${keyword} 事例`,
      `${keyword} 会社`,
    ];
  }

  const response = await callDataForSEO(`/${API_VERSION}/keywords_data/google/keywords_for_keywords/live`, [{
    keyword,
    location_name: 'Japan',
    language_name: 'Japanese',
    depth: 3,
  }]);

  if (!response?.tasks?.[0]?.result) {
    throw new Error(`DataForSEO API error: ${JSON.stringify(response?.status_message || 'unknown')}`);
  }

  return response.tasks[0].result.map(item => item.keyword);
}

/**
 * 競合分析レベルの説明を返す
 * @param {number} competition - 競合度 (0-1)
 * @returns {string} 競合レベルの説明
 */
function describeCompetition(competition) {
  if (competition >= 0.7) return '高競合 (上位表示が困難)';
  if (competition >= 0.4) return '中競合 (適切な対策が必要)';
  return '低競合 (比較的表示が容易)';
}

/**
 * 検索需要レベルの説明を返す
 * @param {number} volume - 検索ボリューム
 * @returns {string} 検索需要レベルの説明
 */
function describeVolume(volume) {
  if (volume >= 2000) return '高需要';
  if (volume >= 800) return '中需要';
  if (volume >= 300) return '低需要';
  return '超低需要 (ロングテール)';
}

/**
 * コスト見積を計算
 * @param {number} keywordCount - キーワード数
 * @returns {object} コスト情報
 */
function estimateCost(keywordCount) {
  // DataForSEO: 1000 keywords ~9 cents (公式数値)
  const costPerThousand = 0.09; // $0.09
  const costUSD = (keywordCount / 1000) * costPerThousand;
  const costJPY = costUSD * USD_TO_JPY;
  return {
    keywords: keywordCount,
    costUSD: Math.round(costUSD * 100000) / 100000,
    costJPY: Math.round(costJPY * 100) / 100,
    ratePerThousand: costPerThousand,
  };
}

/**
 * 結果をMarkdown表にフォーマット
 * @param {object[]} data - キーワードデータ
 * @param {object} [costInfo] - コスト情報
 * @returns {string} Markdown形式のレポート
 */
function formatMarkdown(data, costInfo) {
  const lines = [];
  lines.push('# DataForSEO キーワードリサーチ結果');
  lines.push('');
  lines.push(`調査日時: ${new Date().toISOString()}`);
  lines.push(`データソース: ${data[0]?.source === 'mock' ? 'モックデータ (デモ)' : 'DataForSEO API'}`);
  lines.push('');

  if (costInfo) {
    lines.push('## コスト');
    lines.push(`| 項目 | 値 |`);
    lines.push(`|------|-----|`);
    lines.push(`| 調査キーワード数 | ${costInfo.keywords} |`);
    lines.push(`| 費用 (USD) | $${costInfo.costUSD} |`);
    lines.push(`| 費用 (JPY) | ¥${costInfo.costJPY} |`);
    lines.push(`| 単価レート | $${costInfo.ratePerThousand}/1,000KW |`);
    lines.push('');
  }

  lines.push('## キーワード分析');
  lines.push('| キーワード | 検索ボリューム | 需要 | CPC (¥) | 競合度 | 競合レベル |');
  lines.push('|-----------|---------------|------|---------|--------|-----------|');

  const sorted = [...data].sort((a, b) => b.search_volume - a.search_volume);
  for (const item of sorted) {
    const cpcJPY = Math.round(item.cpc * USD_TO_JPY);
    lines.push(
      `| ${item.keyword} ` +
      `| ${item.search_volume.toLocaleString()} ` +
      `| ${describeVolume(item.search_volume)} ` +
      `| ¥${cpcJPY.toLocaleString()} ` +
      `| ${(item.competition * 100).toFixed(0)}% ` +
      `| ${describeCompetition(item.competition)} |`
    );
  }

  lines.push('');
  lines.push('## 推奨アクション');
  lines.push('');
  lines.push('### 優先キーワード (高需要＋低〜中競合)');
  const priority = sorted.filter(
    item => item.search_volume >= 500 && item.competition < 0.6
  );
  for (const item of priority) {
    lines.push(`- **${item.keyword}**: 月間${item.search_volume.toLocaleString()}検索、競合${(item.competition * 100).toFixed(0)}%`);
  }

  lines.push('');
  lines.push('### AI引用最適化候補');
  lines.push('以下のキーワードをサイトコンテンツ・メタデータに組み込むことで、');
  lines.push('AI検索 (Claude/ChatGPT/Perplexity) での引用率向上が期待できます:');
  for (const item of sorted.slice(0, 10)) {
    lines.push(`- \`${item.keyword}\``);
  }

  return lines.join('\n');
}

/**
 * 結果をJSONとしてフォーマット
 * @param {object[]} data - キーワードデータ
 * @param {object} [costInfo] - コスト情報
 * @returns {string} JSON文字列
 */
function formatJSON(data, costInfo) {
  return JSON.stringify({
    generatedAt: new Date().toISOString(),
    source: data[0]?.source || 'unknown',
    cost: costInfo || null,
    keywords: data,
    summary: {
      totalKeywords: data.length,
      avgVolume: Math.round(data.reduce((s, i) => s + i.search_volume, 0) / data.length),
      avgCompetition: Math.round(data.reduce((s, i) => s + i.competition, 0) / data.length * 100) / 100,
      highPriority: data.filter(i => i.search_volume >= 500 && i.competition < 0.6).length,
    },
  }, null, 2);
}

// ---------- CLI ----------

async function main() {
  const args = process.argv.slice(2);
  const isMock = process.env.DATAFORSEO_MOCK === '1' || args.includes('--mock');
  const isExpoKeywords = args.includes('--expo-keywords');
  const isSuggest = args.includes('--suggest');
  const format = args.includes('--json') ? 'json' : 'markdown';

  // キーワードの取得
  let keywords = [];
  let keywordsToResearch = [];

  if (isExpoKeywords) {
    keywordsToResearch = EXPO_KEYWORDS;
  } else if (isSuggest) {
    const suggestIdx = args.indexOf('--suggest');
    const baseKeyword = args[suggestIdx + 1];
    if (!baseKeyword) {
      console.error('Usage: --suggest <base-keyword>');
      process.exit(1);
    }
    console.error(`🔍 Fetching suggestions for: "${baseKeyword}"`);
    const suggestions = await getSuggestions(baseKeyword, isMock);
    console.error(`✅ Found ${suggestions.length} suggestions\n`);
    keywordsToResearch = suggestions;
  } else {
    // コマンドライン引数からキーワードを取得 (--mock, --json, --suggest 以外)
    const keywordArgs = args.filter(a => !a.startsWith('--'));
    if (keywordArgs.length === 0) {
      console.error('使用方法:');
      console.error('  node tools/x0167-dataforseo-connector.mjs <keyword> [more keywords...]');
      console.error('  node tools/x0167-dataforseo-connector.mjs --expo-keywords');
      console.error('  node tools/x0167-dataforseo-connector.mjs --suggest <base-keyword>');
      console.error('  node tools/x0167-dataforseo-connector.mjs --mock --keyword "展示会 ブース"');
      console.error('  node tools/x0167-dataforseo-connector.mjs --json --expo-keywords');
      console.error('');
      console.error('環境変数: DATAFORSEO_LOGIN, DATAFORSEO_PASSWORD, DATAFORSEO_MOCK');
      process.exit(1);
    }
    keywordsToResearch = keywordArgs;
  }

  // コスト見積
  const costInfo = estimateCost(keywordsToResearch.length);
  if (!isMock) {
    console.error(`📊 DataForSEO キーワード調査: ${keywordsToResearch.length}件`);
    console.error(`💰 見積コスト: $${costInfo.costUSD} (¥${costInfo.costJPY})`);
  } else {
    console.error(`📊 モックモード: ${keywordsToResearch.length}件のキーワードを調査`);
  }

  // APIコール
  console.error(`⏳ 検索ボリュームを取得中...`);
  const data = await getSearchVolume(keywordsToResearch, isMock);
  console.error(`✅ ${data.length}件のデータを取得`);

  // 出力
  if (format === 'json') {
    console.log(formatJSON(data, costInfo));
  } else {
    console.log(formatMarkdown(data, costInfo));
  }
}

// ---------- エクスポート (テスト用) ----------

export {
  getSearchVolume,
  getSuggestions,
  describeCompetition,
  describeVolume,
  estimateCost,
  formatMarkdown,
  formatJSON,
  EXPO_KEYWORDS,
  MOCK_SEARCH_VOLUME,
};

// ---------- エントリポイント ----------

if (isEntry(import.meta.url)) {
  main().catch(err => {
    console.error('❌ Error:', err.message);
    process.exit(1);
  });
}
