#!/usr/bin/env node
/**
 * X-0088: plan-implement-test-review-commit ループ
 *
 * 精密プロンプト→実装→テスト→エビデンスレビュー→コミットの定型サイクル用
 * プロンプト生成・ルーブリック生成CLI。
 *
 * 使い方:
 *   node tools/x0088-plan-implement-test-review-commit.mjs --task "説明"
 *   node tools/x0088-plan-implement-test-review-commit.mjs --file path.txt
 *   node tools/x0088-plan-implement-test-review-commit.mjs --stdin
 *   node tools/x0088-plan-implement-test-review-commit.mjs --sample
 *   node tools/x0088-plan-implement-test-review-commit.mjs --rubric
 *   node tools/x0088-plan-implement-test-review-commit.mjs --task "X" --goals "g1;g2" --constraints "c1;c2"
 *   node tools/x0088-plan-implement-test-review-commit.mjs --task "X" --phases plan,implement,review --json
 *
 * オプション:
 *   --task <text>         タスク説明を直接指定
 *   --file <path>         ファイルからタスクを読み取る
 *   --stdin               標準入力からタスクを読み取る
 *   --sample              サンプルタスクで出力
 *   --phases <list>       カンマ区切りフェーズ指定（デフォルト: plan,implement,test,review,commit）
 *   --goals <list>        セミコロン区切りゴールリスト
 *   --constraints <list>  セミコロン区切り制約リスト
 *   --rubric              ルーブリックテンプレートを出力
 *   --json                JSON形式で出力
 *   --interactive         エディタを開いてタスク入力
 */

// eslint-disable-next-line import/unambiguous
const DEFAULT_PHASES = ['plan', 'implement', 'test', 'review', 'commit'];

/**
 * ルーブリックテーブルを生成する
 */
export function generateRubric(format = 'md') {
  const rubric = [
    { phase: 'Plan', criterion: 'タスク分解', poor: '1行の指示', good: 'ファイル単位の計画', excellent: '各行の意図まで書かれている' },
    { phase: 'Plan', criterion: '制約明示', poor: '制約なし', good: '主要制約を記載', excellent: '変更禁止ファイル・理由を列挙' },
    { phase: 'Implement', criterion: '計画追従', poor: '計画と実装が乖離', good: '計画の8割を実装', excellent: '完全一致、余計な変更なし' },
    { phase: 'Test', criterion: '既存テスト', poor: '未実行', good: '通過確認', excellent: '全テスト通過 + CI同等の厳密さ' },
    { phase: 'Test', criterion: '新規テスト', poor: '追加なし', good: '主要パスのテスト追加', excellent: 'エッジケース・エラーケース網羅' },
    { phase: 'Review', criterion: 'エビデンス', poor: '「動いた」主張のみ', good: '実際の実行結果', excellent: '画面ショット・テストログ添付' },
    { phase: 'Review', criterion: '型記録', poor: 'なし', good: '発見を1行リスト', excellent: '原因の型＋横展開まで実施' },
    { phase: 'Commit', criterion: 'メッセージ', poor: '「fix」のみ', good: 'conventional commits', excellent: '変更理由＋レビューID付き' },
    { phase: 'Commit', criterion: 'PR品質', poor: '差分のみ', good: '変更理由を記載', excellent: 'ルーブリック結果＋検証手順付き' },
  ];

  if (format === 'json') return rubric;

  const lines = [
    '# PITRC ルーブリック（スコアカード）',
    '',
    '各項目を1-5で評価。フェーズごとに最低スコアを決め、それ未満なら次のフェーズへ進まない。',
    '',
    '| フェーズ | 評価項目 | 1（不良） | 3（標準） | 5（優秀） | スコア | 備考 |',
    '|---------|---------|----------|----------|----------|-------|------|',
  ];
  for (const r of rubric) {
    lines.push(`| ${r.phase} | ${r.criterion} | ${r.poor} | ${r.good} | ${r.excellent} | /5 | |`);
  }
  lines.push('');
  lines.push('**フェーズゲート条件:**');
  lines.push('- Plan: 全項目3以上 → Implement へ');
  lines.push('- Implement: 全項目3以上、Plan追従は4以上 → Test へ');
  lines.push('- Test: 全項目3以上、既存テストは5 → Review へ');
  lines.push('- Review: 全項目3以上 → Commit へ');
  lines.push('- Commit: 全項目3以上 → マージ可能');
  lines.push('');
  lines.push('**本番前エビデンスチェック:**');
  lines.push('- [ ] 実ページを開いて表示確認した（スクリーンショット添付）');
  lines.push('- [ ] リンクが全て有効（404/500なし）');
  lines.push('- [ ] 画像が正しく表示される');
  lines.push('- [ ] モバイル表示が崩れない');
  lines.push('- [ ] クライアント名・日時・金額に誤りがない');
  lines.push('- [ ] 機密情報が含まれていない');
  lines.push('- [ ] ルーブリック全項目をパスしている');
  return lines.join('\n');
}

/**
 * フェーズ記述を生成する
 */
function generatePhaseDescription(phases) {
  const phaseDescriptions = {
    plan: `## 1. Plan（計画）
- タスクをファイル単位に分解する
- 各変更の意図を1行で書く
- 変更してはいけないファイル・ディレクトリを明示する
- 変更範囲を制約と比較して矛盾がないか確認する`,
    implement: `## 2. Implement（実装）
- Planで書いた計画に従って実装する
- 計画にない変更を加えない
- 1ファイルにつき1つの責務を守る
- 削除は慎重に、代替手段がないか確認する`,
    test: `## 3. Test（テスト）
- 既存の全テストを実行する（\`node --test tools/*.test.mjs\` 等）
- 新機能にはテストを追加する
- テストを通らない場合は実装に戻る
- CIと同じ厳密さで検証する`,
    review: `## 4. Review（レビュー）
- エビデンスベースで各要求をチェックする（「動いた」主張だけでは不十分）
- 計画との整合性: Planの各項目が実装されているか
- 制約違反: 変更禁止ファイルを触っていないか
- テスト網羅: 既存テストが通過し、新規テストが追加されているか
- 一貫性: 既存コードの命名・構造に従っているか
- 発見は型で記録し、必要なら次のPlanフェーズに戻る
- ルーブリックスコアを記録する`,
    commit: `## 5. Commit（コミット）
- conventional commits形式でメッセージを書く（\`feat|fix|docs|chore|refactor\`)
- 変更理由をメッセージのボディに書く
- レビュー記録をPR説明に残す
- マージ判断: automerge（通常） / squash merge（安全弁パス時）
- co-authored-by行を忘れない`,
  };

  return phases
    .filter(p => phaseDescriptions[p])
    .map(p => phaseDescriptions[p])
    .join('\n\n');
}

/**
 * タスクからPITRCプロンプトを生成する
 */
export function generatePrompt(task, opts = {}) {
  const phases = opts.phases || DEFAULT_PHASES;
  const goals = opts.goals || [];
  const constraints = opts.constraints || [];

  const parts = [
    '# PITRC ループ: Plan → Implement → Test → Review → Commit',
    '',
    '## タスク',
    '',
    task,
    '',
  ];

  if (goals.length > 0) {
    parts.push('## ゴール（Acceptance Criteria）');
    parts.push('');
    for (const g of goals) parts.push(`- ${g}`);
    parts.push('');
  }

  if (constraints.length > 0) {
    parts.push('## 制約');
    parts.push('');
    for (const c of constraints) parts.push(`- ${c}`);
    parts.push('');
  }

  parts.push('## 実行フェーズ');
  parts.push('');
  parts.push(generatePhaseDescription(phases));
  parts.push('');

  // ルーブリックを短縮版で添付
  parts.push('## ルーブリック');
  parts.push('');
  parts.push('各フェーズ終了時にルーブリックで評価する。1-5のスコアを付け、最低スコア未満なら前のフェーズに戻る。');
  parts.push('全項目「スコア」: 5点満点。ゲート条件を満たさない場合は進行不可。');
  parts.push('本番前は必ずエビデンスチェックを通す。');
  parts.push('');

  if (opts.includeRubric) {
    parts.push(generateRubric('md'));
  }

  // 雛形としての使い方
  parts.push('---');
  parts.push('*生成日時: ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + '*');
  parts.push('*使用フェーズ: ' + phases.join(' → ') + '*');
  parts.push('*このテンプレートをAIエージェントに渡すとPITRCループで実行されます*');

  return parts.join('\n');
}

/**
 * サンプルタスクテキスト
 */
const SAMPLE_TASK = `X-0089 案内文からClaude Designで告知チラシ

イベントの案内文（Markdown）を入力として受け取り、Claude Design用のプロンプトを生成するCLIツールを作成する。

- 入力: テキストファイル または 標準入力 または 引数での直接指定
- 出力: 標準出力にプロンプトを表示
- プロンプト内容: {色指定}{タイトル・日時・場所の強調配置}{元の文章にない情報を追加しない} を含める
- 言語切替対応（日本語/英語）`;

// === CLI ===
const USAGE = `使い方:
  node tools/x0088-plan-implement-test-review-commit.mjs [オプション]

オプション:
  --task <text>         タスク説明を直接指定
  --file <path>         ファイルからタスクを読み取る
  --stdin               標準入力からタスクを読み取る
  --sample              サンプルタスクで出力
  --phases <list>       カンマ区切りフェーズ指定
  --goals <list>        セミコロン区切りゴール
  --constraints <list>  セミコロン区切り制約
  --rubric              ルーブリックテンプレート出力
  --json                JSON形式で出力
  --interactive         エディタでタスク入力
  --help                このヘルプを表示`;

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const stream = process.stdin;
    if (stream.isTTY) return reject(new Error('stdin is a TTY; pipe or redirect input'));
    stream.setEncoding('utf-8');
    stream.on('data', d => chunks.push(d));
    stream.on('end', () => resolve(chunks.join('')));
    stream.on('error', reject);
  });
}

async function readFile(path) {
  const fs = await import('node:fs/promises');
  return fs.readFile(path, 'utf-8');
}

async function readInteractive() {
  // Use a temp file + EDITOR
  const fs = await import('node:fs/promises');
  const tmp = await fs.mkdtemp('pitrc-');
  const f = tmp + '/task.txt';
  await fs.writeFile(f, '# タスク説明を書いて保存してください\n');
  const editor = process.env.EDITOR || process.env.VISUAL || 'vim';
  return new Promise((resolve, reject) => {
    import('node:child_process').then(cp => {
      const child = cp.spawn(editor, [f], { stdio: 'inherit' });
      child.on('exit', async (code) => {
        if (code !== 0) return reject(new Error(`Editor exited with code ${code}`));
        const text = await fs.readFile(f, 'utf-8');
        await fs.rm(tmp, { recursive: true });
        resolve(text.trim());
      });
    });
  });
}

// Detect whether running as CLI (invoked directly, not imported for test)
// When `node script.mjs --flag` is used, argv[1] is the script path
// When imported, argv[1] is --test or something else
import { pathToFileURL } from 'node:url';
const isMain = process.argv[1] !== undefined &&
  !process.argv[1].startsWith('--') &&
  pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  async function main() {
    const args = process.argv.slice(1);
    if (args.includes('--help') || args.length === 0) {
      // No args → show help unless stdin mode
      if (args.length === 0) {
        console.log(USAGE);
        process.exit(0);
      }
    }

    const getOpt = (flag) => {
      const idx = args.indexOf(flag);
      if (idx === -1) return null;
      return idx + 1 < args.length ? args[idx + 1] : '';
    };

    const hasOpt = (flag) => args.includes(flag);

    // Handle --rubric alone
    if (hasOpt('--rubric') && !hasOpt('--task') && !hasOpt('--file') && !hasOpt('--stdin') && !hasOpt('--sample') && !hasOpt('--interactive')) {
      if (hasOpt('--json')) {
        console.log(JSON.stringify(generateRubric('json'), null, 2));
      } else {
        console.log(generateRubric('md'));
      }
      process.exit(0);
    }

    // Get task text
    let task;
    if (hasOpt('--sample')) {
      task = SAMPLE_TASK;
    } else if (hasOpt('--file')) {
      const path = getOpt('--file');
      if (!path) { console.error('Error: --file requires a path'); process.exit(1); }
      task = await readFile(path);
    } else if (hasOpt('--stdin')) {
      task = await readStdin();
    } else if (hasOpt('--task')) {
      task = getOpt('--task');
      if (!task) { console.error('Error: --task requires text'); process.exit(1); }
    } else if (hasOpt('--interactive')) {
      task = await readInteractive();
    } else {
      // If no input source but we have goals/constraints, still allow --rubric
      if (hasOpt('--rubric') || hasOpt('--help')) {
        process.exit(0);
      }
      console.error('Error: --task, --file, --stdin, --sample, or --interactive is required');
      process.exit(1);
    }

    // Parse options
    const phases = hasOpt('--phases') ? getOpt('--phases').split(',').map(s => s.trim()) : DEFAULT_PHASES;
    const goals = hasOpt('--goals') ? getOpt('--goals').split(';').map(s => s.trim()).filter(Boolean) : [];
    const constraints = hasOpt('--constraints') ? getOpt('--constraints').split(';').map(s => s.trim()).filter(Boolean) : [];

    const prompt = generatePrompt(task, { phases, goals, constraints, includeRubric: hasOpt('--rubric') });

    if (hasOpt('--json')) {
      console.log(JSON.stringify({
        task,
        phases,
        goals,
        constraints,
        prompt,
        rubric: generateRubric('json'),
      }, null, 2));
    } else {
      console.log(prompt);
    }
  }

  main().catch(err => {
    console.error('Error:', err.message);
    process.exit(1);
  });
}
