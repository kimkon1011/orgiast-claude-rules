#!/usr/bin/env node
/**
 * booth-slide-targeting.mjs — X-0201: スライド作成前に見せる相手を決める
 *
 * ペルソナ情報からAIスライド生成用プロンプトを組み立てる。
 * 生成したプロンプトをCodex/Claude Codeに貼ると、
 * ブラウザの左右キーでめくれる1ファイルHTMLスライドが生成される。
 *
 * 使い方:
 *   node tools/booth-slide-targeting.mjs --help
 *   node tools/booth-slide-targeting.mjs --sample
 *   node tools/booth-slide-targeting.mjs --persona "..." --topic "..." --hesitations "..." --show-first "..." [--slides N]
 *   node tools/booth-slide-targeting.mjs --booth --industry "..." --budget "..." --setup-time "..." --hesitations "..." --show-first "..."
 *
 * 勉強会シナリオ:
 *   node tools/booth-slide-targeting.mjs \
 *     --persona "健康志向の主婦" \
 *     --topic "おにぎりの作り方" \
 *     --hesitations "市販品は塩分が気になる、子どもが喜ぶ味付けが知りたい" \
 *     --show-first "減塩のコツ、子ども向けアレンジ" \
 *     --slides 6
 *
 * ブース提案シナリオ:
 *   node tools/booth-slide-targeting.mjs \
 *     --booth \
 *     --industry "製造業（工作機械）" \
 *     --budget "80〜120万円" \
 *     --setup-time "入場〜3日" \
 *     --hesitations "他社と差別化できるか不安、短期間で間に合うか心配" \
 *     --show-first "同業種の実績写真3点、概算プラン比較表、最短スケジュール" \
 *     --slides 8
 */

import { isEntry } from './is-entry.mjs';

const SLIDE_HTML_REQUIREMENTS = `要件:
1. 1ファイル完結のHTML（CSS・JSをすべてインライン）
2. ブラウザの左右キー（ArrowLeft / ArrowRight）でスライド移動
3. 現在のスライド番号と総枚数を表示（例: "3 / 8"）
4. 見やすくプロフェッショナルなデザイン（余白・フォントサイズに注意）
5. 1枚目のタイトルに「◯◯さんのための△△」形式で相手名を入れる
6. 各スライドは1つのメッセージに絞り、情報量は最小限に
7. フォントサイズは大きめに設定（最低16px、タイトルは32px以上）
8. 画像は絵文字かCSSグラフィックで代替（外部画像・外部ライブラリ不可）
9. ダークモード対応（prefers-color-scheme: dark）
10. 印刷対応（@media print で各スライドが1ページに収まる）`;

const SAMPLE_PERSONAS = [
  {
    name: '忙しいサラリーマン',
    description: '30代男性、IT企業勤務、昼食はコンビニで済ませがち',
    hesitations: 'おにぎりを握る時間がもったいない。でも健康が気になる。コンビニより安く済ませたい。',
    showFirst: '5分で作れる時短レシピ3選、コンビニとのコスト比較',
  },
  {
    name: '節約したい学生',
    description: '20代男性、大学2年生、一人暮らし、自炊初心者',
    hesitations: '材料費を抑えたい。余った材料をどうするか。必要な道具が分からない。',
    showFirst: '1個あたりの材料費の内訳、100均で揃う道具リスト',
  },
  {
    name: '健康志向の主婦',
    description: '30代女性、2児の母、家族の健康を気遣う',
    hesitations: '市販のおにぎりは塩分が気になる。子どもが食べたがる味付けが知りたい。時間をかけずに作りたい。',
    showFirst: '減塩のコツ3選、子ども向けアレンジ5選',
  },
];

export function buildSlidePrompt({ persona, topic, hesitations, showFirst, slides = 8, lang = 'ja' }) {
  if (!persona || !topic || !hesitations || !showFirst) {
    throw new Error('persona, topic, hesitations, showFirst are required');
  }

  const title = lang === 'ja'
    ? `${persona}のための${topic}`
    : `${topic} for ${persona}`;

  return `あなたはスライドデザイナーです。以下の条件で1ファイルのHTMLスライドを作成してください。

テーマ: ${topic}
見せる相手: ${persona}
相手の迷い: ${hesitations}
最初に見せる情報: ${showFirst}
スライド枚数: ${slides}枚
タイトル: ${title}

${SLIDE_HTML_REQUIREMENTS}`;
}

export function buildBoothPrompt({ industry, budget, setupTime, hesitations, showFirst, slides = 8, lang = 'ja' }) {
  if (!industry || !budget || !hesitations || !showFirst) {
    throw new Error('industry, budget, hesitations, showFirst are required');
  }

  const title = lang === 'ja'
    ? `${industry}さま ブース提案`
    : `Booth Proposal for ${industry}`;

  return `あなたはスライドデザイナーです。以下の条件で1ファイルのHTMLスライドを作成してください。

テーマ: ${industry}向け展示会ブース提案
見せる相手: ${industry}の展示会担当者
予算帯: ${budget}
設営可能期間: ${setupTime}
相手の迷い: ${hesitations}
最初に見せる情報: ${showFirst}
スライド枚数: ${slides}枚
タイトル: ${title}

スライド構成の推奨:
1. タイトル（企業名＋ブース提案）
2. 御社の課題と解決策（迷いに対する回答）
3. 同業種の実績写真（絵文字やCSSで表現）
4. 予算帯ごとのプラン比較
5. 最短スケジュールと設営プロセス
6. デザインイメージ（3案を簡易表現）
7. サポート体制・強み
8. 次のステップ・問い合わせCTA

${SLIDE_HTML_REQUIREMENTS}`;
}

export function showSample() {
  const lines = [];
  lines.push('=== X-0201 スライド対象設定 サンプル ===');
  lines.push('');
  lines.push('勉強会「おにぎりの作り方」の3人の客:');
  lines.push('');

  for (const p of SAMPLE_PERSONAS) {
    lines.push(`【${p.name}】`);
    lines.push(`  特徴: ${p.description}`);
    lines.push(`  迷い: ${p.hesitations}`);
    lines.push(`  最初に見せる: ${p.showFirst}`);
    lines.push('');
    lines.push('  生成用コマンド:');
    lines.push(`  node tools/booth-slide-targeting.mjs \\`);
    lines.push(`    --persona "${p.name}" \\`);
    lines.push(`    --topic "おにぎりの作り方" \\`);
    lines.push(`    --hesitations "${p.hesitations}" \\`);
    lines.push(`    --show-first "${p.showFirst}" \\`);
    lines.push(`    --slides 6`);
    lines.push('');
  }

  lines.push('=== ブース提案モードのサンプル ===');
  lines.push('');
  lines.push('  生成用コマンド:');
  lines.push('  node tools/booth-slide-targeting.mjs --booth \\');
  lines.push('    --industry "食品製造（菓子メーカー）" \\');
  lines.push('    --budget "100〜150万円" \\');
  lines.push('    --setup-time "入場〜4日" \\');
  lines.push('    --hesitations "試食コーナーの衛生基準、来場者導線の設計が不安" \\');
  lines.push('    --show-first "食品系ブースの実績写真3点、予算配分の内訳" \\');
  lines.push('    --slides 8');

  return lines.join('\n');
}

export function showHelp() {
  return `使い方: node tools/booth-slide-targeting.mjs [オプション]

オプション:
  --help                    このヘルプを表示
  --sample                  サンプル表示（3人の客とブース提案）
  --persona <名前>          ターゲットペルソナ名（勉強会モード）
  --topic <テーマ>          スライドのテーマ（勉強会モード）
  --hesitations <迷い>      相手の迷い（カンマ区切り）
  --show-first <情報>       最初に見せる情報（カンマ区切り）
  --slides <N>              スライド枚数（既定: 8）
  --booth                   ブース提案モードに切り替え
  --industry <業種>         クライアントの業種（ブースモード）
  --budget <予算>           予算帯（ブースモード）
  --setup-time <期間>       設営可能期間（ブースモード）
  --lang <ja|en>            出力言語（既定: ja）

勉強会モードの例:
  node tools/booth-slide-targeting.mjs \\
    --persona "健康志向の主婦" \\
    --topic "おにぎりの作り方" \\
    --hesitations "市販品は塩分が気になる" \\
    --show-first "減塩のコツ、子ども向けアレンジ" \\
    --slides 6

ブース提案モードの例:
  node tools/booth-slide-targeting.mjs --booth \\
    --industry "製造業（工作機械）" \\
    --budget "80〜120万円" \\
    --setup-time "入場〜3日" \\
    --hesitations "他社と差別化できるか不安" \\
    --show-first "同業種の実績写真、概算プラン比較" \\
    --slides 8

出力されたプロンプトをCodexまたはClaude Codeに貼ると、
ブラウザの左右キーでめくれる1ファイルHTMLスライドが生成されます。`;
}

export function parseArgs(argv) {
  const opts = {
    slides: 8,
    lang: 'ja',
    booth: false,
    sample: false,
    help: false,
    persona: null,
    topic: null,
    hesitations: null,
    showFirst: null,
    industry: null,
    budget: null,
    setupTime: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    switch (a) {
      case '--help':
        opts.help = true;
        break;
      case '--sample':
        opts.sample = true;
        break;
      case '--persona':
        opts.persona = v;
        i++;
        break;
      case '--topic':
        opts.topic = v;
        i++;
        break;
      case '--hesitations':
        opts.hesitations = v;
        i++;
        break;
      case '--show-first':
        opts.showFirst = v;
        i++;
        break;
      case '--slides':
        opts.slides = parseInt(v, 10);
        i++;
        break;
      case '--booth':
        opts.booth = true;
        break;
      case '--industry':
        opts.industry = v;
        i++;
        break;
      case '--budget':
        opts.budget = v;
        i++;
        break;
      case '--setup-time':
        opts.setupTime = v;
        i++;
        break;
      case '--lang':
        opts.lang = v;
        i++;
        break;
    }
  }

  return opts;
}

export function main(argv) {
  const opts = parseArgs(argv);

  if (opts.help) {
    console.log(showHelp());
    return;
  }

  if (opts.sample) {
    console.log(showSample());
    return;
  }

  if (opts.booth) {
    if (!opts.industry || !opts.budget || !opts.hesitations || !opts.showFirst) {
      console.error('エラー: ブースモードでは --industry, --budget, --hesitations, --show-first が必須です');
      console.error(showHelp());
      process.exit(1);
    }
    const prompt = buildBoothPrompt({
      industry: opts.industry,
      budget: opts.budget,
      setupTime: opts.setupTime,
      hesitations: opts.hesitations,
      showFirst: opts.showFirst,
      slides: opts.slides,
      lang: opts.lang,
    });
    console.log(prompt);
    return;
  }

  if (!opts.persona || !opts.topic || !opts.hesitations || !opts.showFirst) {
    console.error('エラー: --persona, --topic, --hesitations, --show-first が必須です');
    console.error(showHelp());
    process.exit(1);
  }

  const prompt = buildSlidePrompt({
    persona: opts.persona,
    topic: opts.topic,
    hesitations: opts.hesitations,
    showFirst: opts.showFirst,
    slides: opts.slides,
    lang: opts.lang,
  });
  console.log(prompt);
}

if (isEntry(import.meta.url)) {
  main(process.argv.slice(2));
}
