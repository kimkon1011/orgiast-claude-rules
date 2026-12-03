#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED_SERP_FIELDS = ['rank', 'url', 'title', 'headings', 'wordCount'];

export function validateInput(input, { requireAngle = false } = {}) {
  const errors = [];
  if (!input.seedKeyword?.trim()) errors.push('seedKeyword は必須です');
  if (!Array.isArray(input.serp) || input.serp.length === 0) errors.push('serp は1件以上必要です');
  for (const [index, row] of (input.serp || []).entries()) {
    for (const field of REQUIRED_SERP_FIELDS) {
      if (row[field] === undefined || row[field] === '') errors.push(`serp[${index}].${field} は必須です`);
    }
  }
  if (requireAngle && !input.differentiation?.trim()) {
    errors.push('下書き前に differentiation（自社が上位と違う点）を人が1行で決めてください');
  }
  return errors;
}

export function buildResearch(input) {
  const intents = [...new Set(input.serp.map((row) => row.intent).filter(Boolean))];
  const headings = input.serp.flatMap((row) => row.headings || []);
  const headingCounts = headings.reduce((map, heading) => map.set(heading, (map.get(heading) || 0) + 1), new Map());
  const commonHeadings = [...headingCounts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([heading, count]) => ({ heading, count }));
  const averageWordCount = Math.round(input.serp.reduce((sum, row) => sum + Number(row.wordCount), 0) / input.serp.length);
  return {
    seedKeyword: input.seedKeyword,
    measuredAt: input.measuredAt || null,
    source: input.source || 'manual-serp',
    topResultCount: input.serp.length,
    intents,
    averageWordCount,
    commonHeadings,
    suppliedGscRows: input.gsc?.length || 0,
    suppliedInternalEvidence: input.internalEvidence?.length || 0,
    gapsToVerify: input.gapsToVerify || [],
    numericClaimsPolicy: '外部または社内の出典がない数値は本文に採用しない',
  };
}

export function buildBrief(input, research) {
  return {
    seedKeyword: input.seedKeyword,
    differentiation: input.differentiation,
    searchIntent: input.selectedIntent || research.intents[0] || '人が要確認',
    winningFormat: input.winningFormat || '人が要確認',
    questionsForHuman: [
      '掲載できる実績写真と、その写真の案件名・会場・規模は何ですか？',
      '公開できる施工条件（小間数、工法、制約）は何ですか？',
      '公開できる納期・工程の実例は何ですか？',
      '上位ページの説明に対する異論、または自社だけの判断基準は何ですか？',
      '数値を裏付ける社内資料または外部出典はどれですか？',
    ],
    evidence: input.internalEvidence || [],
    gsc: input.gsc || [],
    commonHeadings: research.commonHeadings,
    gapsToVerify: research.gapsToVerify,
  };
}

export function buildPublicationChecklist(input) {
  return {
    page: input.targetPage || 'サービスページ1本（人が指定）',
    slug: input.slug || '人が指定',
    metaTitle: input.metaTitle || '未作成',
    metaDescription: input.metaDescription || '未作成',
    internalLinks: input.internalLinks || [],
    schema: ['FAQPage（本文に表示する質問・回答と完全一致させる）'],
    visualQa: [
      '写真の案件・会場・規模・権利を一次資料と照合した',
      '図表の数値・単位・凡例を出典と照合した',
      'モバイル幅で文字と注記が読める',
    ],
    bodyQa: [
      '差別化の1行が導入と結論に反映されている',
      '数値ごとに出典があり、推計は推計と明記した',
      '未確認の価格・納期・実績を断定していない',
      'メタ、見出し、FAQ、内部リンク先が本文と矛盾しない',
    ],
    publishAuthorized: false,
    note: 'CMS投入・gitコミット・公開はこの出力では実行しない',
  };
}

export function runPipeline(input, stage = 'brief') {
  const errors = validateInput(input, { requireAngle: stage !== 'research' });
  if (errors.length) throw new Error(errors.join('\n'));
  const research = buildResearch(input);
  if (stage === 'research') return { research, gate: '差別化の1行を人が決めるまで下書きへ進まない' };
  return {
    research,
    brief: buildBrief(input, research),
    publication: buildPublicationChecklist(input),
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--input') args.input = argv[++i];
    else if (argv[i] === '--output') args.output = argv[++i];
    else if (argv[i] === '--stage') args.stage = argv[++i];
  }
  return args;
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv);
  if (!args.input || !args.output) {
    console.error('Usage: node seo/x0099-agent-seo-pipeline.mjs --input input.json --output result.json [--stage research|brief]');
    process.exitCode = 2;
  } else {
    try {
      const inputPath = resolve(args.input);
      if (!existsSync(inputPath)) throw new Error(`入力がありません: ${inputPath}`);
      const result = runPipeline(JSON.parse(readFileSync(inputPath, 'utf8')), args.stage || 'brief');
      const outputPath = resolve(args.output);
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
      console.log(outputPath);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
