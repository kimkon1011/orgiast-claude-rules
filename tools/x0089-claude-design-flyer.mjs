#!/usr/bin/env node
/**
 * X-0089: 案内文からClaude Designで告知チラシ
 *
 * イベント案内文を読み込み、Claude Design用のプロンプトを生成する。
 * 生成されたプロンプトを Claude.ai にコピー&ペーストして使用する。
 *
 * 使い方:
 *   node tools/x0089-claude-design-flyer.mjs --file 案内文.txt
 *   node tools/x0089-claude-design-flyer.mjs --text "セミナー案内..."
 *   node tools/x0089-claude-design-flyer.mjs --stdin          # 標準入力から読み取り
 *   node tools/x0089-claude-design-flyer.mjs --interactive    # エディタで入力
 *   node tools/x0089-claude-design-flyer.mjs --sample         # サンプル案内文で出力
 *   node tools/x0089-claude-design-flyer.mjs --lang en        # 英語プロンプトを生成
 *
 * オプション:
 *   --file <path>      テキストファイルから案内文を読み取る
 *   --text "<text>"    引数で案内文を直接指定
 *   --stdin            標準入力から案内文を読み取る
 *   --interactive     エディタを開いて案内文を入力（EDITOR環境変数が必要）
 *   --sample           サンプル案内文でプロンプトを生成
 *   --lang en          英語のプロンプトを生成（デフォルト: ja）
 *   --color <color>    テーマカラーを指定（デフォルト: ネイビー）
 *   --layout <type>    レイアウトを指定（poster / flyer / leaflet、デフォルト: poster）
 *   --json             JSON形式で出力（パイプ処理用）
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SAMPLE_TEXT = `第10回 展示会マーケティングセミナー

〜展示会で成果を出す3つのポイント〜

日時: 2026年12月20日（日）14:00〜16:30
会場: 大阪市中央区本町2-5-7 オージャスト本社会議室
参加費: 無料
定員: 30名（先着順）
対象: 展示会出展を検討されている企業のマーケティングご担当者様

プログラム:
14:00〜14:10 開会挨拶
14:10〜15:00 第1部: 展示会出展の目的設定とKPI設計
15:10〜16:00 第2部: 来場者を惹きつけるブースデザイン
16:00〜16:30 質疑応答・個別相談会

主催: 株式会社オージャスト
お申し込み: https://example.com/seminar/010
申込締切: 2026年12月18日（金）`;

const LAYOUT_LABELS = {
  poster: 'A4縦1枚の告知チラシ',
  flyer: 'A4縦1枚のフライヤー',
  leaflet: 'A4三つ折りリーフレット',
};

/**
 * Claude Design用のプロンプトを生成する
 * @param {string} announcementText - イベント案内文
 * @param {object} options
 * @param {string} options.lang - 'ja' | 'en'
 * @param {string} options.color - テーマカラー
 * @param {string} options.layout - 'poster' | 'flyer' | 'leaflet'
 * @returns {string} Claude Designに送るプロンプト
 */
export function generatePrompt(announcementText, options = {}) {
  const {
    lang = 'ja',
    color = 'ネイビーと白',
    layout = 'poster',
  } = options;

  const layoutLabel = LAYOUT_LABELS[layout] || LAYOUT_LABELS.poster;

  if (lang === 'en') {
    return [
      `Based on the attached event announcement, create a ${layoutLabel} using Claude Design.`,
      `・Display the title prominently`,
      `・Arrange the date/time, target audience, participation fee, and registration method in an easy-to-read layout`,
      `・Use ${color} as the base color scheme`,
      `・Leave sufficient white space`,
      `・Do not add any achievements or fees not mentioned in the original text`,
      `・Leave any unclear information blank`,
      ``,
      `=== Announcement Text ===`,
      announcementText,
      ``,
      `=== End of Announcement ===`,
    ].join('\n');
  }

  return [
    `添付したセミナー案内文をもとに、${layoutLabel}をClaude Designで作成してください。`,
    `・タイトルを大きく表示`,
    `・開催日時、対象者、参加費、申し込み方法を見やすく配置`,
    `・${color}を基調にする`,
    `・余白を十分に取る`,
    `・元の文章にない実績や料金は追加しない`,
    `・不明な情報は空欄にする`,
    ``,
    `=== 案内文 ===`,
    announcementText,
    ``,
    `=== 案内文ここまで ===`,
  ].join('\n');
}

/**
 * ファイルから案内文を読み取る
 */
function readFromFile(filePath) {
  return fs.readFileSync(path.resolve(filePath), 'utf-8');
}

/**
 * 標準入力から案内文を読み取る
 */
function readFromStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(chunks.join('')));
    process.stdin.on('error', (err) => reject(err));
  });
}

/**
 * 対話的に案内文を入力（エディタを開く）
 */
function readInteractive() {
  return new Promise((resolve, reject) => {
    const tmpFile = path.join(
      process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp',
      `x0089-announcement-${Date.now()}.txt`
    );
    const editor = process.env.EDITOR || 'vim';
    const child = spawn(editor, [tmpFile], { stdio: 'inherit' });
    child.on('exit', (code) => {
      if (code !== 0) {
        reject(new Error(`エディタがコード ${code} で終了しました`));
        return;
      }
      try {
        const text = fs.readFileSync(tmpFile, 'utf-8');
        fs.unlinkSync(tmpFile);
        resolve(text);
      } catch (err) {
        reject(err);
      }
    });
  });
}

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    file: null,
    text: null,
    stdin: false,
    interactive: false,
    sample: false,
    lang: 'ja',
    color: 'ネイビーと白',
    layout: 'poster',
    json: false,
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--file':
        opts.file = args[++i];
        break;
      case '--text':
        opts.text = args[++i];
        break;
      case '--stdin':
        opts.stdin = true;
        break;
      case '--interactive':
        opts.interactive = true;
        break;
      case '--sample':
        opts.sample = true;
        break;
      case '--lang':
        opts.lang = args[++i];
        break;
      case '--color':
        opts.color = args[++i];
        break;
      case '--layout':
        opts.layout = args[++i];
        break;
      case '--json':
        opts.json = true;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
      default:
        console.error(`不明なオプション: ${args[i]}`);
        console.error('--help で使い方を表示');
        process.exit(1);
    }
  }

  return opts;
}

function printHelp() {
  console.log(`
X-0089: Claude Design告知チラシ プロンプト生成ツール

使い方:
  node tools/x0089-claude-design-flyer.mjs --file 案内文.txt
  node tools/x0089-claude-design-flyer.mjs --text "セミナー案内..."
  node tools/x0089-claude-design-flyer.mjs --stdin
  node tools/x0089-claude-design-flyer.mjs --interactive
  node tools/x0089-claude-design-flyer.mjs --sample

オプション:
  --file <path>      テキストファイルから案内文を読み取る
  --text "<text>"    引数で案内文を直接指定
  --stdin            標準入力から案内文を読み取る
  --interactive      エディタで案内文を入力
  --sample           サンプル案内文で出力
  --lang en          英語プロンプト（デフォルト: ja）
  --color <color>    テーマカラー（デフォルト: ネイビーと白）
  --layout <type>    レイアウト: poster / flyer / leaflet（デフォルト: poster）
  --json             JSON形式で出力
  --help             このヘルプを表示
`);
}

async function main() {
  const opts = parseArgs();
  let announcementText;

  if (opts.sample) {
    announcementText = SAMPLE_TEXT;
  } else if (opts.file) {
    announcementText = readFromFile(opts.file);
  } else if (opts.text) {
    announcementText = opts.text;
  } else if (opts.stdin) {
    announcementText = await readFromStdin();
  } else if (opts.interactive) {
    announcementText = await readInteractive();
  } else {
    console.error('案内文を指定してください: --file, --text, --stdin, --interactive, または --sample');
    console.error('--help で使い方を表示');
    process.exit(1);
  }

  if (!announcementText || announcementText.trim().length === 0) {
    console.error('案内文が空です');
    process.exit(1);
  }

  const prompt = generatePrompt(announcementText.trim(), opts);

  if (opts.json) {
    console.log(JSON.stringify({
      prompt,
      lang: opts.lang,
      color: opts.color,
      layout: opts.layout,
      charCount: announcementText.length,
    }, null, 2));
  } else {
    console.log('='.repeat(60));
    console.log('【Claude Design プロンプト】');
    console.log('以下のプロンプトを Claude.ai にコピー&ペーストしてください');
    console.log('='.repeat(60));
    console.log('');
    console.log(prompt);
    console.log('');
    console.log('='.repeat(60));
    console.log('手順:');
    console.log('1. Claude.ai を開く');
    console.log('2. 入力欄下部の Output → Design を選択');
    console.log('3. 上記プロンプトを貼り付けて送信');
    console.log('4. 生成されたチラシを人が確認してから社外送信');
    console.log('='.repeat(60));
  }
}

// 直接実行されたときだけ main() を呼ぶ（テストから import されたときは呼ばない）
const isMainModule = process.argv[1] && (
  process.argv[1] === import.meta.url ||
  process.argv[1].replace(/\\/g, '/') === import.meta.url.replace(/\\/g, '/') ||
  process.argv[1].endsWith('x0089-claude-design-flyer.mjs')
);

if (isMainModule) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
