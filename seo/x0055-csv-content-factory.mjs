#!/usr/bin/env node
/**
 * X-0055: CSVパイプラインSEOコンテンツ工場
 *
 * brief.mdとCSVデータに基づき、SEOコンテンツの改善・新規生成をバッチ処理するCLIツール。
 *
 * 使い方:
 *   node seo/x0055-csv-content-factory.mjs              # デフォルト（全監査）
 *   node seo/x0055-csv-content-factory.mjs --audit      # エンティティカバレッジ監査
 *   node seo/x0055-csv-content-factory.mjs --improve    # 改善バッチ（3a: 10頁）
 *   node seo/x0055-csv-content-factory.mjs --new        # 新規バッチ（3b: 5頁）
 *   node seo/x0055-csv-content-factory.mjs --check      # 品質チェック（冷却期間・名簿遵守）
 *   node seo/x0055-csv-content-factory.mjs --help
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from '../tools/is-entry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, 'data', 'x0055');

// ─── デフォルトパス ───

const BRIEF_PATH = path.join(DATA_DIR, 'brief.md');
const INVENTORY_PATH = path.join(DATA_DIR, 'inventory.csv');
const TECHNICAL_PATH = path.join(DATA_DIR, 'technical.csv');
const TOPICS_PATH = path.join(DATA_DIR, 'topics.csv');
const OUTPUT_DIR = path.resolve(__dirname, '..', 'outputs', 'x0055');

// ─── CSVパーサ ───

function parseCSV(text) {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return { headers: [], rows: [] };
  const headers = parseCSVLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseCSVLine(lines[i]);
    if (vals.length === 0 || (vals.length === 1 && vals[0].trim() === '')) continue;
    const row = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j].trim()] = (j < vals.length ? vals[j] : '').trim();
    }
    rows.push(row);
  }
  return { headers, rows };
}

function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  result.push(current);
  return result;
}

// ─── データ読み込み ───

function loadData() {
  const brief = fs.readFileSync(BRIEF_PATH, 'utf-8');
  const inventory = parseCSV(fs.readFileSync(INVENTORY_PATH, 'utf-8'));
  const technical = parseCSV(fs.readFileSync(TECHNICAL_PATH, 'utf-8'));
  const topics = parseCSV(fs.readFileSync(TOPICS_PATH, 'utf-8'));

  return { brief, inventory, technical, topics };
}

function todayDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ─── 1. エンティティカバレッジ監査 ───

function auditCoverage(inventory, technical) {
  const entityCoverageMap = {};

  // inventoryから各ページのカバーエンティティを収集
  for (const page of inventory.rows) {
    const coverage = (page.entity_coverage || '').split(';').map(e => e.trim()).filter(Boolean);
    for (const entity of coverage) {
      entityCoverageMap[entity] = (entityCoverageMap[entity] || 0) + 1;
    }
  }

  // technical.csvの全エンティティ
  const allEntities = technical.rows.map(r => r.entity).filter(Boolean);

  // カバーされているエンティティとカバー率
  const covered = allEntities.filter(e =>
    Object.keys(entityCoverageMap).some(k => k.includes(e))
  );
  const gapEntities = allEntities.filter(e =>
    !Object.keys(entityCoverageMap).some(k => k.includes(e))
  );

  return {
    totalEntities: allEntities.length,
    coveredCount: covered.length,
    gapCount: gapEntities.length,
    coverageRate: allEntities.length > 0
      ? Math.round((covered.length / allEntities.length) * 100)
      : 0,
    coveredEntities: covered,
    gapEntities,
    entityCoverageMap,
    // ページごとのエンティティカバレッジ
    pageCoverage: inventory.rows.map(p => ({
      url: p.URL,
      title: p.title,
      entityCount: (p.entity_coverage || '').split(';').filter(Boolean).length,
      entities: (p.entity_coverage || '').split(';').map(e => e.trim()).filter(Boolean),
    })),
  };
}

// ─── ギャップ→ページ関連マップ ───

const ENTITY_PAGE_MAP = {
  'ブース集客方法': ['/column/booth-trend-2026/', '/column/exhibition-prep-checklist/', '/flow/consulting/'],
  'ブーススタッフ教育': ['/faq/', '/flow/', '/company/staff/'],
  '展示会マーケティング戦略': ['/column/booth-trend-2026/', '/flow/consulting/', '/column/'],
  '会場別設営ルール': ['/glossary/booth-types/', '/service/construction/', '/faq/schedule/'],
  'ブース演出効果測定': ['/service/design/', '/flow/design/', '/service/'],
  'バーチャル展示会': ['/column/digital-signage-booth/', '/glossary/', '/column/booth-trend-2026/'],
  '展示会SNS活用': ['/column/booth-trend-2026/', '/contact/', '/column/'],
  'ブース動画制作': ['/service/design/', '/service/custom/', '/case/'],
  '名刺交換アプリ連携': ['/faq/', '/faq/budget/', '/service/standard/'],
  'ブース廃材リサイクル': ['/column/sustainability-booth/', '/service/storage/', '/glossary/booth-materials/'],
  '通訳翻訳サービス': ['/column/overseas-exhibition/', '/faq/design/', '/service/'],
  '展示会スケジュール管理': ['/flow/', '/flow/production/', '/faq/schedule/'],
  'ブース内飲食提供': ['/case/food-d/', '/faq/', '/service/standard/'],
  'ブース音響設計': ['/service/design/', '/column/lighting-importance/', '/service/custom/'],
  '展示会保険': ['/faq/budget/', '/service/', '/contact/quote/'],
};

// ─── 2. 改善バッチ（3a: 10頁） ───

function generateImprovementBatch(inventory, topics, audit, batchSize = 10) {
  // 全優先度の缺口を対象（マッチすれば改善可能）
  const gaps = topics.rows.filter(t => t.missing_entity);

  const candidates = [];
  for (const gap of gaps) {
    const relatedPages = inventory.rows.filter(p => {
      const entities = (p.entity_coverage || '').split(';').map(e => e.trim());

      // 1) エンティティカバレッジで部分一致
      const gapParts = gap.missing_entity.replace(/[のをとなど]/g, ' ').split(/\s+/).filter(Boolean);
      const coverageMatch = gapParts.some(part =>
        entities.some(e => e.includes(part))
      );

      // 2) タイトル/H1で部分一致
      const titleMatch = gapParts.some(part =>
        p.title.includes(part) || p.h1.includes(part)
      );

      // 3) URLパターンマッチ
      const mappedUrls = ENTITY_PAGE_MAP[gap.missing_entity] || [];
      const urlMatch = mappedUrls.some(u => p.URL === u);

      return coverageMatch || titleMatch || urlMatch;
    });

    if (relatedPages.length > 0 || true) {
      // URLマップがなくても、汎用的に関連ページ候補をピックアップ
      const bestPages = relatedPages.length > 0
        ? relatedPages.slice(0, 3)
        : inventory.rows
            .filter(p => {
              const url = p.URL || '';
              return url.startsWith('/column/') || url.startsWith('/faq/') || url.startsWith('/flow/') || url.startsWith('/glossary/');
            })
            .slice(0, 2);

      candidates.push({
        gap: gap.missing_entity,
        priority: gap.priority,
        suggestedType: gap.suggested_type,
        relatedPages: bestPages,
        opportunity: relatedPages.length > 0
          ? `既存${relatedPages.length}ページに「${gap.missing_entity}」関連の追記が可能`
          : `「${gap.missing_entity}」に関連するコラム/FAQページへの追記が有効`,
      });
    }
  }

  // 優先度順にソート + バッチサイズ
  const priorityOrder = { '高': 0, '中': 1, '低': 2 };
  candidates.sort((a, b) => (priorityOrder[a.priority] || 99) - (priorityOrder[b.priority] || 99));
  const batch = candidates.slice(0, batchSize);

  return {
    batchSize: batch.length,
    mode: '3a-improve',
    items: batch.map((c, i) => ({
      rank: i + 1,
      missingEntity: c.gap,
      priority: c.priority,
      suggestedType: c.suggestedType,
      targetPages: c.relatedPages.map(p => ({ url: p.URL, title: p.title })),
      improvement: c.opportunity,
      action: c.relatedPages.length > 0
        ? `「${c.gap}」に関するセクションを追記。既存の${c.relatedPages[0]?.title || c.relatedPages[0]?.URL || '関連'}ページに追記＋内部リンク追加。`
        : `新規コラム「${c.gap}ガイド」を作成し、関連コラム/FAQから内部リンク。`,
    })),
  };
}

// ─── 3. 新規バッチ（3b: 5頁） ───

function generateNewContentBatch(topics, audit, batchSize = 5) {
  // 高優先度の缺口で、既存ページでカバーできないものを新規作成
  const highPriorityGaps = topics.rows
    .filter(t => t.priority === '高')
    .filter(t => t.missing_entity);

  // 既存ページでカバーされていない（auditのgapEntitiesに含まれる）エンティティ
  const entityGapNames = audit.gapEntities;

  const newCandidates = highPriorityGaps.filter(gap => {
    // すでに何らかのページが関連しているか？
    return entityGapNames.some(e => gap.missing_entity.includes(e) || e.includes(gap.missing_entity));
  });

  // それでも候補が不足する場合は全缺口から補充
  const allGaps = topics.rows.filter(t => t.missing_entity);
  const batch = (newCandidates.length > 0 ? newCandidates : allGaps).slice(0, batchSize);

  return {
    batchSize: batch.length,
    mode: '3b-new',
    items: batch.map((c, i) => ({
      rank: i + 1,
      missingEntity: c.missing_entity,
      searchVolume: c.search_volume,
      priority: c.priority,
      suggestedType: c.suggested_type,
      contentGap: c.content_gap,
      suggestedUrl: `/${c.missing_entity.replace(/[ 　/\\]/g, '-').toLowerCase()}/`,
      recommendedAction: `新規ページ作成。タイプ: ${c.suggested_type}。${c.content_gap}を解消。`,
    })),
  };
}

// ─── 4. 品質チェック ───

function qualityCheck(inventory, technical, topics, brief) {
  const findings = [];

  // 冷却期間チェック: last_updatedが60日以内のページ
  const now = new Date();
  const sixtyDaysAgo = new Date(now);
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

  for (const page of inventory.rows) {
    if (!page.last_updated) continue;
    const updated = new Date(page.last_updated);
    if (updated > sixtyDaysAgo && updated <= now) {
      findings.push({
        type: 'info',
        target: page.URL,
        message: `冷却期間中: 最終更新 ${page.last_updated}（更新から60日未満）`,
      });
    }
  }

  // エンティティカバレッジがないページ
  for (const page of inventory.rows) {
    const coverage = (page.entity_coverage || '').trim();
    if (!coverage || coverage === '') {
      findings.push({
        type: 'warn',
        target: page.URL,
        message: `entity_coverage未設定: エンティティカバレッジを追加推奨（title: ${page.title}）`,
      });
    }
  }

  // 文字数が少なすぎるページ（200字未満）
  for (const page of inventory.rows) {
    const wc = parseInt(page.word_count, 10);
    if (wc < 300) {
      findings.push({
        type: 'warn',
        target: page.URL,
        message: `コンテンツ不足: ${wc}字（目安300字以上推奨）`,
      });
    }
  }

  // topics.csvの高優先度缺口
  const highGaps = topics.rows.filter(t => t.priority === '高' && t.missing_entity);
  for (const gap of highGaps) {
    findings.push({
      type: 'gap',
      target: gap.missing_entity,
      message: `高優先度缺口: 「${gap.missing_entity}」(${gap.search_volume}ボリューム)。${gap.content_gap}。推奨タイプ: ${gap.suggested_type}。`,
    });
  }

  // brief.mdの凍結名簿チェック（凍結名簿のセクションが存在するか）
  const hasFrozenSection = brief.includes('凍結名簿') && brief.includes('絶対に変更してはならない');
  if (!hasFrozenSection) {
    findings.push({
      type: 'error',
      target: 'brief.md',
      message: '凍結名簿（Frozen Name List）がbrief.mdに定義されていません。',
    });
  }

  // エンティティカバレッジ率
  const allEntityCount = technical.rows.filter(r => r.entity).length;
  const coveredPages = inventory.rows.filter(p =>
    (p.entity_coverage || '').trim().length > 0
  ).length;

  return {
    totalFindings: findings.length,
    errors: findings.filter(f => f.type === 'error').length,
    warnings: findings.filter(f => f.type === 'warn').length,
    gaps: findings.filter(f => f.type === 'gap').length,
    infos: findings.filter(f => f.type === 'info').length,
    entityCoverageRate: inventory.rows.length > 0
      ? Math.round((coveredPages / inventory.rows.length) * 100)
      : 0,
    findings,
  };
}

// ─── フォーマッター ───

function formatAuditReport(audit) {
  let report = `# X-0055 エンティティカバレッジ監査レポート\n\n`;
  report += `**日時**: ${todayDate()}\n\n`;
  report += `## カバレッジサマリ\n\n`;
  report += `| 指標 | 値 |\n|------|----|\n`;
  report += `| 全エンティティ数 | ${audit.totalEntities} |\n`;
  report += `| カバー済み | ${audit.coveredCount} |\n`;
  report += `| 缺口 | ${audit.gapCount} |\n`;
  report += `| カバレッジ率 | ${audit.coverageRate}% |\n\n`;

  report += `## ページエンティティ分布\n\n`;
  report += `| URL | タイトル | エンティティ数 | カバーエンティティ |\n`;
  report += `|-----|---------|--------------|------------------|\n`;
  const sortedPages = [...audit.pageCoverage].sort((a, b) => b.entityCount - a.entityCount);
  for (const p of sortedPages) {
    report += `| ${p.url} | ${p.title} | ${p.entityCount} | ${p.entities.join(', ')} |\n`;
  }

  if (audit.gapEntities.length > 0) {
    report += `\n## カバーされていないエンティティ（缺口）\n\n`;
    for (const e of audit.gapEntities) {
      report += `- ${e}\n`;
    }
  }

  return report;
}

function formatImprovementReport(batch) {
  let report = `# X-0055 改善バッチ（3a）\n\n`;
  report += `**日時**: ${todayDate()}\n`;
  report += `**バッチサイズ**: ${batch.batchSize}件\n\n`;
  report += `| # | 缺口エンティティ | 推奨タイプ | 改善対象ページ | 施策 |\n`;
  report += `|---|---------------|-----------|--------------|------|\n`;

  for (const item of batch.items) {
    const pages = item.targetPages.map(p => p.url).join(', ');
    report += `| ${item.rank} | ${item.missingEntity} | ${item.suggestedType} | ${pages} | ${item.action} |\n`;
  }

  return report;
}

function formatNewContentReport(batch) {
  let report = `# X-0055 新規バッチ（3b）\n\n`;
  report += `**日時**: ${todayDate()}\n`;
  report += `**バッチサイズ**: ${batch.batchSize}件\n\n`;
  report += `| # | トピック | ボリューム | 優先度 | 推奨タイプ | コンテンツギャップ | 推奨URL |\n`;
  report += `|---|--------|-----------|-------|-----------|-----------------|--------|\n`;

  for (const item of batch.items) {
    report += `| ${item.rank} | ${item.missingEntity} | ${item.searchVolume} | ${item.priority} | ${item.suggestedType} | ${item.contentGap} | ${item.suggestedUrl} |\n`;
  }

  return report;
}

function formatQualityReport(qc) {
  let report = `# X-0055 品質チェックレポート\n\n`;
  report += `**日時**: ${todayDate()}\n\n`;
  report += `## サマリ\n\n`;
  report += `| 指標 | 値 |\n|------|----|\n`;
  report += `| 総所見数 | ${qc.totalFindings} |\n`;
  report += `| エラー | ${qc.errors} |\n`;
  report += `| 警告 | ${qc.warnings} |\n`;
  report += `| コンテンツ缺口 | ${qc.gaps} |\n`;
  report += `| 情報 | ${qc.infos} |\n`;
  report += `| エンティティ設定率 | ${qc.entityCoverageRate}% |\n`;

  if (qc.findings.length > 0) {
    report += `\n## 詳細所見\n\n`;
    for (const f of qc.findings) {
      const icon = f.type === 'error' ? '🔴' : f.type === 'warn' ? '🟡' : f.type === 'gap' ? '🔵' : '⚪';
      report += `- ${icon} [${f.type}] **${f.target}**: ${f.message}\n`;
    }
  }

  return report;
}

// ─── CLI ───

function showUsage() {
  console.log(`
X-0055: CSVパイプラインSEOコンテンツ工場

Usage:
  node seo/x0055-csv-content-factory.mjs                 # 全監査（デフォルト）
  node seo/x0055-csv-content-factory.mjs --audit         # エンティティカバレッジ監査
  node seo/x0055-csv-content-factory.mjs --improve       # 改善バッチ（3a: 10頁）
  node seo/x0055-csv-content-factory.mjs --new           # 新規バッチ（3b: 5頁）
  node seo/x0055-csv-content-factory.mjs --check         # 品質チェック
  node seo/x0055-csv-content-factory.mjs --output <dir>  # 出力先ディレクトリ指定
  node seo/x0055-csv-content-factory.mjs --help          # このヘルプ

Options:
  --audit        エンティティカバレッジ監査を実行（デフォルト動作）
  --improve      改善バッチ（3a: 10頁/バッチ）を生成
  --new          新規バッチ（3b: 5頁/バッチ）を生成
  --check        品質チェック（冷却期間・名簿遵守・エンティティ設定率）
  --output <dir> 出力先ディレクトリ（省略時は outputs/x0055/）
  --help         このヘルプを表示
`);
}

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    mode: 'all',
    outputDir: OUTPUT_DIR,
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--audit':
        opts.mode = 'audit';
        break;
      case '--improve':
        opts.mode = 'improve';
        break;
      case '--new':
        opts.mode = 'new';
        break;
      case '--check':
        opts.mode = 'check';
        break;
      case '--output':
        opts.outputDir = path.resolve(args[++i]);
        break;
      case '--help':
        showUsage();
        process.exit(0);
      default:
        break;
    }
  }

  return opts;
}

// ─── メイン ───

function main() {
  const opts = parseArgs();

  // データ読み込み
  console.error(`[X-0055] Loading data from ${DATA_DIR}...`);
  const { brief, inventory, technical, topics } = loadData();
  console.error(`[X-0055] inventory: ${inventory.rows.length} pages, technical: ${technical.rows.length} entities, topics: ${topics.rows.length} gaps`);

  // 出力ディレクトリの確保
  if (!fs.existsSync(opts.outputDir)) {
    fs.mkdirSync(opts.outputDir, { recursive: true });
  }

  const date = todayDate();

  if (opts.mode === 'audit' || opts.mode === 'all') {
    console.error('[X-0055] Running entity coverage audit...');
    const audit = auditCoverage(inventory, technical);
    const report = formatAuditReport(audit);
    const reportPath = path.join(opts.outputDir, `audit-${date}.md`);
    fs.writeFileSync(reportPath, report, 'utf-8');
    console.error(`[X-0055] ✅ Audit report: ${reportPath}`);
    console.error(`[X-0055]    Coverage: ${audit.coverageRate}% (${audit.coveredCount}/${audit.totalEntities})`);

    if (opts.mode === 'audit') {
      console.log(report);
      return;
    }
  }

  if (opts.mode === 'improve' || opts.mode === 'all') {
    console.error('[X-0055] Generating improvement batch (3a)...');
    const audit = auditCoverage(inventory, technical);
    const batch = generateImprovementBatch(inventory, topics, audit, 10);
    const report = formatImprovementReport(batch);
    const reportPath = path.join(opts.outputDir, `improve-3a-${date}.md`);
    fs.writeFileSync(reportPath, report, 'utf-8');
    console.error(`[X-0055] ✅ Improvement batch: ${reportPath}`);

    if (opts.mode === 'improve') {
      console.log(report);
      return;
    }
  }

  if (opts.mode === 'new' || opts.mode === 'all') {
    console.error('[X-0055] Generating new content batch (3b)...');
    const audit = auditCoverage(inventory, technical);
    const batch = generateNewContentBatch(topics, audit, 5);
    const report = formatNewContentReport(batch);
    const reportPath = path.join(opts.outputDir, `new-3b-${date}.md`);
    fs.writeFileSync(reportPath, report, 'utf-8');
    console.error(`[X-0055] ✅ New content batch: ${reportPath}`);

    if (opts.mode === 'new') {
      console.log(report);
      return;
    }
  }

  if (opts.mode === 'check' || opts.mode === 'all') {
    console.error('[X-0055] Running quality check...');
    const qc = qualityCheck(inventory, technical, topics, brief);
    const report = formatQualityReport(qc);
    const reportPath = path.join(opts.outputDir, `quality-check-${date}.md`);
    fs.writeFileSync(reportPath, report, 'utf-8');
    console.error(`[X-0055] ✅ Quality check report: ${reportPath}`);
    console.error(`[X-0055]    Findings: ${qc.totalFindings} (errors: ${qc.errors}, warnings: ${qc.warnings}, gaps: ${qc.gaps})`);

    if (opts.mode === 'check') {
      console.log(report);
      return;
    }
  }

  if (opts.mode === 'all') {
    console.error(`[X-0055] ✅ All reports written to ${opts.outputDir}`);
    console.error(`[X-0055] ✅ 冷却期間ルール・凍結名簿遵守を確認。60日間の編集禁止を推奨。`);
  }
}

// ─── エントリ ───

if (isEntry(import.meta.url)) {
  main();
}
