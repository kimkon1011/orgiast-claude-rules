#!/usr/bin/env node
/**
 * X-0123: 再翻訳パイプライン — AI生成SEO記事を自然な日本語に
 *
 * 日本語→中国語→日本語の再翻訳で、AI生成の硬い表現を
 * 自然な口語表現に整える。
 *
 * 使い方:
 *   node tools/x0123-retranslate.mjs --file <path> [--route zh|en|ko|fr]
 *   node tools/x0123-retranslate.mjs --sample --dry-run
 *   node tools/x0123-retranslate.mjs --sample --compare
 *   node tools/x0123-retranslate.mjs --stdin --route en
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ============================================================
// 組み込みサンプルデータ
// ============================================================

const SAMPLES = {
  'company-intro': `株式会社オージャストは、展示会ブースの企画・デザイン・制作・設置・撤去までをトータルでサポートいたします。お客様の予算や目的に合わせて、最適なブースをご提案させていただきます。また、リユース可能な「Re:ブース」システムにより、2回目以降のコストを大幅に削減することが可能です。大阪を拠点に、東京ビッグサイトやインテックス大阪など全国の展示会に対応しております。`,
  'rebooth-intro': `「Re:ブース」は、繰り返し使用可能な展示会用ブースシステムです。従来の木工ブースと比較して、2回目以降の制作費用を約60%削減することができます。また、組み立て・解体が容易なため、設営時間の短縮にも貢献いたします。さらに、素材の廃棄を減らすことができるため、環境負荷の低減にもつながります。`,
  'achievements': `当社はこれまでに、医薬品・医療機器メーカーから食品メーカー、自動車部品メーカーまで、幅広い業種の展示会ブースを制作してまいりました。各ブースはお客様のブランドイメージや製品特性を踏まえた独自のデザインで、来場者の記憶に残る空間を創出します。`,
};

// 想定される再翻訳結果（dry-run表示用）
const EXPECTED_RETRANSLATIONS = {
  zh: {
    'company-intro': `株式会社オージャストは、展示会ブースの企画からデザイン、制作、設置、撤去まで、まるごとお任せいただけます。お客さまの予算や目的に合わせて、ぴったりのブースをご提案します。くり返し使える「Re:ブース」なら、2回目からはコストをぐっと抑えられます。大阪を拠点に、東京ビッグサイトやインテックス大阪など全国の展示会に対応しています。`,
    'rebooth-intro': `「Re:ブース」は何度でも使える展示会用ブースのシステムです。従来の木工ブースと比べて、2回目以降の制作費を約60%もカットできます。組み立ても解体もカンタンなので、設営時間の短縮にも役立ちます。しかも、廃材を減らせるので環境にもやさしいんです。`,
    'achievements': `これまで手がけてきたのは、医薬品・医療機器メーカーから食品メーカー、自動車部品メーカーまで、実にさまざまな業種の展示会ブースです。それぞれのブースは、お客さまのブランドイメージや製品の特長をしっかりと反映したオリジナルデザイン。来場者の印象に残る空間を創り出します。`,
  },
  en: {
    'company-intro': `Orgiast Co., Ltd. provides comprehensive support for exhibition booth planning, design, production, installation, and dismantling. We propose the optimal booth according to the customer's budget and purpose. In addition, with the reusable "Re: Booth" system, it is possible to significantly reduce costs from the second time onward. Based in Osaka, we handle exhibitions nationwide including Tokyo Big Sight and Intex Osaka.`,
    'rebooth-intro': `"Re: Booth" is a reusable exhibition booth system. Compared to conventional wooden booths, it can reduce production costs by approximately 60% from the second use onward. It is also easy to assemble and disassemble, contributing to shorter setup times. Furthermore, since it reduces material waste, it also helps lower environmental impact.`,
    'achievements': `We have produced exhibition booths for a wide range of industries, from pharmaceutical and medical device manufacturers to food manufacturers and auto parts manufacturers. Each booth features a unique design that reflects the customer's brand image and product characteristics, creating a space that leaves a lasting impression on visitors.`,
  },
};

// ============================================================
// LLM API翻訳
// ============================================================

/**
 * LLM APIを使って翻訳を実行
 * 環境変数 LLM_API_KEY / LLM_API_URL でプロバイダ指定可能
 * 未設定時は Gemini API (GEMINI_API_KEY) にフォールバック
 */
async function translate(text, sourceLang, targetLang) {
  const apiKey = process.env.LLM_API_KEY || process.env.GEMINI_API_KEY;
  const apiUrl = process.env.LLM_API_URL || 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent';

  if (!apiKey) {
    throw new Error(
      'LLM API key not found. Set LLM_API_KEY or GEMINI_API_KEY environment variable.\n' +
      'For dry-run without API calls, use --dry-run flag.'
    );
  }

  const langNames = {
    zh: '中国語（簡体字）',
    en: '英語',
    ko: '韓国語',
    fr: 'フランス語',
    ja: '日本語',
  };

  const prompt = `以下の${langNames[sourceLang] || sourceLang}のテキストを${langNames[targetLang] || targetLang}に翻訳してください。自然で流暢な表現にしてください。余計な説明は不要です。翻訳結果のみを出力してください。

--- 翻訳元テキスト ---
${text}`;

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Translation API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const translated = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!translated) {
    throw new Error(`Translation API returned unexpected response: ${JSON.stringify(data)}`);
  }
  return translated.trim();
}

// ============================================================
// 再翻訳パイプライン
// ============================================================

/**
 * 日本語テキストを指定言語経由で再翻訳
 */
async function retranslate(text, pivotLang = 'zh') {
  const langNames = {
    zh: '中国語', en: '英語', ko: '韓国語', fr: 'フランス語',
  };

  const step1 = await translate(text, 'ja', pivotLang);
  const step2 = await translate(step1, pivotLang, 'ja');

  return {
    original: text,
    intermediate: step1,
    result: step2,
    pivotLang,
    pivotLabel: langNames[pivotLang] || pivotLang,
  };
}

/**
 * 全経路で比較（dry-run時は想定結果を表示）
 */
async function compareAll(text, dryRun = false) {
  const routes = ['zh', 'en', 'ko', 'fr'];
  const results = [];

  for (const route of routes) {
    if (dryRun) {
      results.push({
        original: text,
        intermediate: `[${route.toUpperCase()} translation would appear here]`,
        result: `[${route.toUpperCase()} retranslation would appear here]`,
        pivotLang: route,
        pivotLabel: { zh: '中国語', en: '英語', ko: '韓国語', fr: 'フランス語' }[route],
      });
    } else {
      results.push(await retranslate(text, route));
    }
  }

  return results;
}

// ============================================================
// 出力フォーマット
// ============================================================

function formatComparison(result, showIntermediate = true) {
  const lines = [];
  lines.push(`【原文】`);
  lines.push(result.original);
  lines.push('');

  if (showIntermediate && result.intermediate) {
    lines.push(`【${result.pivotLabel}翻訳（中間）】`);
    lines.push(result.intermediate);
    lines.push('');
  }

  lines.push(`【再翻訳結果（${result.pivotLabel}経由）】`);
  lines.push(result.result);
  lines.push('');
  return lines.join('\n');
}

function formatCompareTable(results) {
  const lines = [];
  lines.push('# 再翻訳比較表');
  lines.push('');
  lines.push(`| 経路 | 原文 | 再翻訳結果 | 変化の特徴 |`);
  lines.push(`|------|------|-----------|-----------|`);

  const features = {
    zh: '口語表現・自然な言い回し',
    en: '理路整然・構造明確',
    ko: '原文構造を維持',
    fr: '中立的・フォーマル',
  };

  for (const r of results) {
    const origShort = r.original.slice(0, 40).replace(/\n/g, ' ') + '...';
    const resultShort = r.result.slice(0, 40).replace(/\n/g, ' ') + '...';
    lines.push(`| ${r.pivotLabel} | ${origShort} | ${resultShort} | ${features[r.pivotLang] || ''} |`);
  }

  lines.push('');
  return lines.join('\n');
}

// ============================================================
// CLI
// ============================================================

function showHelp() {
  console.log(`
X-0123: 再翻訳パイプライン — AI生成SEO記事を自然な日本語に

使い方:
  node tools/x0123-retranslate.mjs [options]

オプション:
  --file <path>     日本語テキストファイルを入力として使用
  --stdin           標準入力からテキストを読み込む
  --route <lang>    再翻訳経路（zh=中国語/既定, en=英語, ko=韓国語, fr=フランス語）
  --compare         全4経路（zh/en/ko/fr）を比較表示
  --dry-run         LLM呼び出しなしでパイプラインの流れを表示
  --sample          組み込みサンプルで実行
  --output <path>   結果をJSONファイルに保存
  --help            このヘルプを表示

サンプル:
  node tools/x0123-retranslate.mjs --sample --dry-run
  node tools/x0123-retranslate.mjs --sample --compare
  node tools/x0123-retranslate.mjs --file content.txt --route zh
  node tools/x0123-retranslate.mjs --stdin --route en --output result.json

環境変数:
  LLM_API_KEY      翻訳APIのAPIキー（既定: GEMINI_API_KEY）
  LLM_API_URL      翻訳APIのURL（既定: Gemini Flash API）
  GEMINI_API_KEY   Gemini APIキー（フォールバック）
`);
}

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    file: null,
    stdin: false,
    route: 'zh',
    compare: false,
    dryRun: false,
    sample: false,
    output: null,
    help: false,
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--file': opts.file = args[++i]; break;
      case '--stdin': opts.stdin = true; break;
      case '--route': opts.route = args[++i]; break;
      case '--compare': opts.compare = true; break;
      case '--dry-run': opts.dryRun = true; break;
      case '--sample': opts.sample = true; break;
      case '--output': opts.output = args[++i]; break;
      case '--help': opts.help = true; break;
      default: break;
    }
  }

  return opts;
}

async function getInput(opts) {
  if (opts.sample) {
    return SAMPLES;
  }
  if (opts.file) {
    const content = fs.readFileSync(opts.file, 'utf-8');
    return { 'input': content };
  }
  if (opts.stdin) {
    const chunks = [];
    for await (const chunk of process.stdin) {
      chunks.push(chunk);
    }
    return { 'input': Buffer.concat(chunks).toString('utf-8').trim() };
  }
  // No input option specified: show help later
  return null;
}

async function main() {
  const opts = parseArgs();

  if (opts.help) {
    showHelp();
    return;
  }

  const inputs = await getInput(opts);

  if (!inputs) {
    showHelp();
    return;
  }

  if (opts.compare) {
    // 全経路比較
    for (const [key, text] of Object.entries(inputs)) {
      console.log(`\n${'='.repeat(60)}`);
      console.log(`サンプル: ${key}`);
      console.log(`${'='.repeat(60)}\n`);

      if (opts.dryRun) {
        const results = await compareAll(text, true);
        console.log(formatCompareTable(results));
      } else {
        const results = await compareAll(text, false);
        for (const r of results) {
          console.log(formatComparison(r, true));
          console.log('---');
        }
      }
    }
    return;
  }

  // 単一経路
  for (const [key, text] of Object.entries(inputs)) {
    if (Object.keys(inputs).length > 1) {
      console.log(`\n【サンプル: ${key}】`);
      console.log('-'.repeat(40));
    }

    if (opts.dryRun) {
      // Dry-run: パイプラインの流れだけ表示
      const langNames = { zh: '中国語', en: '英語', ko: '韓国語', fr: 'フランス語' };
      console.log('【再翻訳パイプライン（DRY RUN）】\n');
      console.log(`ステップ1: 日本語 → ${langNames[opts.route] || opts.route}`);
      console.log(`  入力: ${text.slice(0, 60)}...`);
      console.log(`  出力: [${opts.route.toUpperCase()} translation via LLM API]\n`);
      console.log(`ステップ2: ${langNames[opts.route] || opts.route} → 日本語`);
      console.log(`  入力: [${opts.route.toUpperCase()} translation from step 1]`);
      console.log(`  出力: [Retranslated Japanese via ${langNames[opts.route] || opts.route}]\n`);
      console.log('API呼び出しなしでパイプラインの流れを確認しました。');
      console.log('実際の翻訳を実行するには --dry-run を外して実行してください。');
    } else {
      // 実際の翻訳
      const result = await retranslate(text, opts.route);
      console.log(formatComparison(result, true));
    }
  }

  // JSON出力
  if (opts.output) {
    // 再実行用の簡易JSON
    const output = { route: opts.route, timestamp: new Date().toISOString() };
    output.inputs = inputs;
    fs.writeFileSync(opts.output, JSON.stringify(output, null, 2), 'utf-8');
    console.log(`\n結果を保存: ${opts.output}`);
  }
}

// ============================================================
// エントリーポイント
// ============================================================

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
