#!/usr/bin/env node
/**
 * X-0099: AGENTS.mdを1行ずつ削り委譲を検証可能にする
 *
 * プロンプトファイルから「広い指示」（書式・コーディングスタイル・毎回要約と次の手順など）
 * を1行ずつ外し、委譲指示を検証可能にするツール。
 *
 * 使い方:
 *   node tools/x0099-agents-trim.mjs --file <prompt-file> [--remove <instruction>]
 *   node tools/x0099-agents-trim.mjs --analyze <directory>   (全プロンプトの分析)
 *   node tools/x0099-agents-trim.mjs --compare <file1> <file2>
 */

import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, basename, extname, resolve } from 'node:path';

// === 広い指示のパターン定義 ===
// 各パターンは「削除候補として識別可能な正規表現」と「カテゴリ」と「削除の根拠」
const BROAD_INSTRUCTION_PATTERNS = [
  {
    id: 'code-comments-japanese',
    name: 'All code comments in Japanese',
    category: 'formatting',
    patterns: [
      /all code comments in japanese/i,
      /コードコメントは日本語/i,
      /コメントは日本語/i,
      /全てのコメントを日本語/i,
      /All\s+code\s+comments\s+in\s+Japanese/i,
    ],
    rationale: '言語指定はコーディング環境の設定（editorconfig・IDE）で担保可能。プロンプトに書くとトークン消費が増えるが品質向上に寄与しない（Claudeは通常使用言語でコメントを書く）',
    tokenImpact: 'medium',
  },
  {
    id: 'utf8-bom-lf',
    name: 'UTF-8 without BOM, LF line endings',
    category: 'encoding',
    patterns: [
      /utf.?8 without bom/i,
      /LF line endings/i,
      /UTF-8.*BOM.*なし/i,
      /改行コード.*LF/i,
    ],
    rationale: '.gitattributes・editorconfig・IDE設定で担保可能。Git管理下ではCRLF自動変換がかかるためプロンプトで毎回指定する必要がない',
    tokenImpact: 'low',
  },
  {
    id: 'clean-commented-code',
    name: 'Clean, commented code',
    category: 'quality-generic',
    patterns: [
      /clean,?\s+commented\s+code/i,
      /clean\s+and\s+commented/i,
      /クリーンでコメントされたコード/i,
    ],
    rationale: '「品質」は具体性がなく検証不能。「このテストが通るまで」に置き換えることで検証可能性が高まる',
    tokenImpact: 'low',
  },
  {
    id: 'all-japanese-ui',
    name: 'All Japanese UI text',
    category: 'formatting',
    patterns: [
      /all japanese ui text/i,
      /すべて日本語UI/i,
      /UIテキストはすべて日本語/i,
      /japanese ui/i,
    ],
    rationale: 'ドメイン固有の要件。プロジェクトが日本語を前提とするなら暗黙の了解であり、明示する必要はない。必要なら単一ルールとして残し削減候補は後回し',
    tokenImpact: 'low',
  },
  {
    id: 'no-external-deps',
    name: 'No external dependencies',
    category: 'constraint',
    patterns: [
      /no external dependenc/i,
      /外部依存なし/i,
      /外部ライブラリに依存しない/i,
    ],
    rationale: '実装上の制約だが「使ってよいもの」の明示に置き換える方が検証可能（例: 「Node.js組み込みモジュールのみ」）。完全禁止は非現実的な場合がある',
    tokenImpact: 'low',
  },
  {
    id: 'proper-cleanup',
    name: 'Proper cleanup',
    category: 'quality-generic',
    patterns: [
      /proper cleanup/i,
      /適切なクリーンアップ/i,
      /適切な後処理/i,
    ],
    rationale: '「適切」は主観的で検証不能。メモリリーク・リソース解放の有無をテストで検証する方が信頼できる',
    tokenImpact: 'low',
  },
  {
    id: 'touch-friendly',
    name: 'Touch-friendly',
    category: 'quality-generic',
    patterns: [
      /touch.?friendly/i,
      /タッチ操作に最適化/i,
      /min.*(?:44|48)px.*tap/i,
    ],
    rationale: '数値仕様（44px以上）は検証可能だが、デバイスターゲットとしての記述は不要。必要ならテストに書く',
    tokenImpact: 'low',
  },
  {
    id: 'accessible-aria',
    name: 'Accessible (aria labels)',
    category: 'quality-generic',
    patterns: [
      /accessible.*aria/i,
      /aria labels/i,
      /アクセシビリティ/i,
    ],
    rationale: 'アクセシビリティ要件自体は重要だが「aria labelsを付ける」は具体性に欠ける。テスト（axe-core等）で検証可能にする方が効果的',
    tokenImpact: 'low',
  },
  {
    id: 'error-boundaries',
    name: 'Error boundaries for all async operations',
    category: 'quality-generic',
    patterns: [
      /error boundar/i,
      /エラーバウンダリ/i,
      /all async.*error/i,
    ],
    rationale: '「すべての非同期にエラーハンドリング」は理想だが実装時に守られるとは限らない。クリティカルパスのみエラーハンドリング必須と明示した方が現実的',
    tokenImpact: 'low',
  },
  {
    id: 'handle-edge-cases',
    name: 'Handle edge cases (empty, null, missing)',
    category: 'quality-generic',
    patterns: [
      /handle edge case/i,
      /エッジケース.*対応/i,
      /empty.*null.*missing/i,
    ],
    rationale: 'テストで検証する項目。プロンプトに書くとトークンを消費するが「テストが通るまで」に包含される',
    tokenImpact: 'low',
  },
  {
    id: 'every-time-summary',
    name: '毎回要約と次の手順',
    category: 'workflow',
    patterns: [
      /毎回.*要約/i,
      /毎回.*次の手順/i,
      /毎回.*まとめ/i,
      /summarize every/i,
      /each time.*summar/i,
    ],
    rationale: '毎回の要約指示はPersistent modeの想定と異なる（完了をコマンドで判定）。タスク完了時のみの報告に置き換え可能',
    tokenImpact: 'medium',
  },
  {
    id: 'read-rules-before',
    name: 'ルールはGitHubの~だけを見る。作業の前に毎回読む。',
    category: 'workflow',
    patterns: [
      /ルールはGitHub.*だけを見る/i,
      /作業の前に毎回読む/i,
      /rules.*github.*read/i,
    ],
    rationale: 'ヘッドレス・無人セッションでは毎回のルール読み込みがトークン消費の主要因。ルール変更時のみ読む設計にすればキャッシュ効率が改善する',
    tokenImpact: 'high',
  },
  {
    id: 'write-only-origin',
    name: 'ルールを足すときも直すときも、書くのは正本だけ',
    category: 'workflow',
    patterns: [
      /書くのは正本だけ/i,
      /正本以外には書き込まない/i,
      /ルールを足すときも直すときも/i,
    ],
    rationale: 'AGENTS.mdの役割と矛盾する（AGENTS.md自体が正本の1つ）。この指示をAGENTS.mdに書くのは自己矛盾',
    tokenImpact: 'low',
  },
];

const DELEGATION_FIELDS = [
  { id: 'acceptance', pattern: /(?:必須テスト|受け入れ条件|検証条件|acceptance)/i },
  { id: 'scope', pattern: /(?:触ってよい|変更可能範囲|allowed (?:path|paths|directory|directories)|scope)/i },
  { id: 'push', pattern: /(?:push可否|push policy|push\s*[:：]|push禁止)/i },
  { id: 'warning', pattern: /(?:警告[・/]停止条件|警告で止まる条件|warning conditions?)/i },
  { id: 'stop', pattern: /(?:停止条件|完了条件|stop conditions?|done when)/i },
];

const OBJECTIVE_COMMAND = /`[^`\n]*(?:node --test|npm (?:run )?(?:test|build)|pnpm (?:test|build)|pytest|cargo test|go test|検算)[^`\n]*`/i;
const SUBJECTIVE_WORK = /顧客提出|提出文|デザイン案|コピー(?:案)?|文章作成|見た目|主観|customer deliverable|design proposal|copywriting/i;

export function validateDelegationPrompt(promptContent) {
  const text = String(promptContent || '');
  const missing = DELEGATION_FIELDS.filter(({ pattern }) => !pattern.test(text)).map(({ id }) => id);
  const vagueImplementation = /(?:実装して|実装してください|implement (?:it|this))(?![\s\S]{0,160}(?:テスト|test|build|検算))/i.test(text);
  return { ok: missing.length === 0 && !vagueImplementation, missing, vagueImplementation };
}

export function evaluatePersistentEligibility(promptContent) {
  const text = String(promptContent || '');
  const command = text.match(OBJECTIVE_COMMAND)?.[0] || null;
  const subjective = SUBJECTIVE_WORK.test(text);
  const delegation = validateDelegationPrompt(text);
  const eligible = Boolean(command) && !subjective && delegation.ok;
  const reasons = [];
  if (!command) reasons.push('合否を一意に判定する検証コマンドがない');
  if (subjective) reasons.push('顧客提出・デザイン・文章など主観判断を含む');
  if (!delegation.ok) reasons.push(`委譲条件が不足: ${[...delegation.missing, ...(delegation.vagueImplementation ? ['vague-implementation'] : [])].join(', ')}`);
  return { eligible, mode: eligible ? 'persistent' : 'standard', command, reasons };
}

/**
 * ファイルを読み込み、広い指示を検出する
 */
export function analyzePrompt(filePath) {
  const content = readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  const detected = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const pattern of BROAD_INSTRUCTION_PATTERNS) {
      for (const re of pattern.patterns) {
        if (re.test(line)) {
          // Check if this section continues (multi-line match)
          const sectionLines = [line];
          let j = i + 1;
          while (j < lines.length && !lines[j].match(/^## /) && !lines[j].match(/^[A-Z]/) && lines[j].trim() !== '' && line.trim()) {
            sectionLines.push(lines[j]);
            j++;
          }
          detected.push({
            id: pattern.id,
            name: pattern.name,
            category: pattern.category,
            line: i + 1,
            lineContent: line.trim(),
            rationale: pattern.rationale,
            tokenImpact: pattern.tokenImpact,
            sectionLines: sectionLines,
            sectionLength: sectionLines.reduce((sum, l) => sum + l.length + 1, 0),
          });
          // Skip to next section to avoid re-matching on same lines
          i = j - 1;
          break;
        }
      }
    }
  }

  return { file: filePath, lines, detected };
}

/**
 * 指定したinstructionを除去したプロンプトを生成する
 */
export function removeInstruction(filePath, instructionId) {
  const analysis = analyzePrompt(filePath);
  const toRemove = analysis.detected.find(d => d.id === instructionId);
  if (!toRemove) {
    console.error(`Instruction "${instructionId}" not found in ${filePath}`);
    process.exit(1);
  }

  // Remove lines belonging to this instruction
  const startLine = toRemove.line - 1; // 0-indexed
  const endLine = startLine + toRemove.sectionLines.length;
  const newLines = [
    ...analysis.lines.slice(0, startLine),
    ...analysis.lines.slice(endLine),
  ];

  return {
    original: analysis.lines.join('\n'),
    modified: newLines.join('\n'),
    removedInstruction: toRemove,
    savedBytes: toRemove.sectionLength,
    savedTokens: Math.round(toRemove.sectionLength / 4), // rough estimate
  };
}

/**
 * 検証可能な委譲指示に変換する
 */
export function makeVerifiable(promptContent) {
  let result = promptContent;

  // 「実装して」だけの依頼を、判定可能な完了条件へ置換する。
  result = result.replace(
    /(?:実装して|実装してください|実装をお願い(?:します)?)/g,
    '以下の必須テストがすべて通るまで進めてください。通らなければ停止条件に当たるまで別手段を試してよいです'
  );

  // テストが指定されていないセクションにテスト条件を追加
  if (!result.match(/test|テスト|spec/)) {
    result += '\n\n## 必須テスト\n- `node --test <テストファイル>` が通ること\n- 通らなければ停止条件に当たるまで別の手段を試してよい\n';
  }

  // 作業ディレクトリ制限がない場合、制限を追加
  if (!result.match(/触ってよい|作業ディレクトリ|working directory|only.*dir/i)) {
    result += '\n## 変更可能範囲\n- 触ってよいディレクトリ: 指定された作業ディレクトリのみ\n';
  }

  if (!result.match(/push可否|push policy|push禁止/i)) {
    result += '\n## push可否\n- push禁止（明示的に許可された場合だけ可）\n';
  }
  if (!result.match(/警告で止まる条件|警告[・/]停止条件|warning conditions?/i)) {
    result += '\n## 警告で止まる条件\n- 同じ必須テストを3回直しても赤、範囲外変更が必要、または他者差分と競合した場合\n';
  }
  if (!result.match(/停止条件|完了条件|stop conditions?|done when/i)) {
    result += '\n## 停止条件\n- 必須テストが緑になり、実物の出力を読み戻せたら完了\n';
  }

  return result;
}

/**
 * プロンプトディレクトリを分析して統計を出力
 */
export function analyzePromptsInDir(dirPath) {
  const entries = readdirSync(dirPath);
  const results = [];

  for (const entry of entries) {
    const fullPath = join(dirPath, entry);
    let stat;
    try { stat = statSync(fullPath); } catch { continue; }
    if (!stat.isFile()) continue;

    const ext = extname(entry);
    if (!['.md', '.mjs', '.txt'].includes(ext) && !entry.match(/^(AGENTS|SKILL|SPEC|prompt|codex)/i)) continue;
    if (entry.match(/package-lock|node_modules/)) continue;

    try {
      const analysis = analyzePrompt(fullPath);
      if (analysis.detected.length > 0) {
        results.push(analysis);
      }
    } catch (e) {
      // skip binary files
    }
  }

  return results;
}

// === CLI ===
// process.argv: [0]=node, [1]=script, [2+]=args
function arg(i) { return process.argv[i + 2]; }

if (arg(0) === '--file') {
  const filePath = arg(1);
  if (!filePath) { console.error('Usage: --file <path> [--remove <id>]'); process.exit(1); }

  const analysis = analyzePrompt(filePath);
  console.log(`\n📋 ${filePath} の分析結果:\n`);
  console.log(`   総行数: ${analysis.lines.length}`);
  console.log(`   総文字数: ${analysis.lines.join('\n').length}`);
  console.log(`   検出された広い指示: ${analysis.detected.length}件\n`);

  if (analysis.detected.length === 0) {
    console.log('   ✅ 削除候補の広い指示は見つかりませんでした（このファイルは既に最小限）');
  } else {
    analysis.detected.forEach((d, i) => {
      console.log(`   #${i + 1} [${d.category}] ${d.name}`);
      console.log(`      行: ${d.line}`);
      console.log(`      内容: "${d.lineContent}"`);
      console.log(`      影響: ${d.tokenImpact} トークン`);
      console.log(`      根拠: ${d.rationale}`);
      console.log();
    });

    // 削除シミュレーション
    if (arg(2) === '--remove' && arg(3)) {
      const result = removeInstruction(filePath, arg(3));
      const saved = result.savedBytes;
      const savedTokens = result.savedTokens;
      console.log(`   ✂️  "${result.removedInstruction.name}" を除去`);
      console.log(`      削減: ${saved} バイト (約${savedTokens}トークン)`);
      console.log();
      console.log('   --- 修正後プレビュー ---');
      console.log(result.modified.substring(0, 500) + '...');
    }
  }

} else if (arg(0) === '--analyze') {
  const dir = arg(1) || '.';
  console.log(`\n🔍 "${dir}" のプロンプトを分析中...\n`);

  // Specific files to analyze
  const targets = [
    'apps/booth-spec-generator/codex-instruction.md',
    'apps/booth-lead/codex-prompt.md',
    'apps/booth-spec-generator/SPEC.md',
    'apps/booth-lead/SPEC.md',
    'AGENTS.md.template',
    'skills/rebooth-customer-interview/SKILL.md',
    'skills/booth-kw-research/SKILL.md',
  ];

  let totalFindings = 0;
  for (const target of targets) {
    const fullPath = join(dir, target);
    try {
      const analysis = analyzePrompt(fullPath);
      if (analysis.detected.length > 0) {
        console.log(`📄 ${target} (${analysis.lines.length}行)`);
        analysis.detected.forEach((d) => {
          console.log(`   - [${d.category}] "${d.name}" (L${d.line}) ~${d.sectionLength}B`);
          totalFindings++;
        });
        console.log();
      } else {
        console.log(`📄 ${target} — 削除候補なし ✅`);
      }
    } catch {
      console.log(`📄 ${target} — 読み込み不可`);
    }
  }

  console.log(`\n合計: ${totalFindings}件の削除候補が検出されました`);

} else if (arg(0) === '--make-verifiable') {
  const filePath = arg(1);
  if (!filePath) { console.error('Usage: --make-verifiable <prompt-file>'); process.exit(1); }
  const content = readFileSync(filePath, 'utf-8');
  const result = makeVerifiable(content);
  console.log(result);

} else if (arg(0) === '--validate-delegation') {
  const filePath = arg(1);
  if (!filePath) { console.error('Usage: --validate-delegation <prompt-file> [--persistent]'); process.exit(1); }
  const content = readFileSync(filePath, 'utf-8');
  const result = arg(2) === '--persistent' ? evaluatePersistentEligibility(content) : validateDelegationPrompt(content);
  console.log(JSON.stringify(result, null, 2));
  if (arg(2) === '--persistent' ? !result.eligible : !result.ok) process.exitCode = 2;

} else if (arg(0) === '--test') {
  // Self-test
  const testRoot = arg(1);
  if (testRoot) {
    const testFile = join(testRoot, 'apps/booth-lead/codex-prompt.md');
    try {
      const analysis = analyzePrompt(testFile);
      assert.ok(analysis.detected.length > 0, 'Should find broad instructions in codex-prompt.md');
      console.log('✅ Self-test passed: detected', analysis.detected.length, 'broad instructions');
    } catch (e) {
      console.error('❌ Self-test failed:', e.message);
      process.exit(1);
    }
  } else {
    console.log('Usage: --test <repo-root>');
  }

} else {
  console.log(`
X-0099: AGENTS.mdを1行ずつ削り委譲を検証可能にする

使い方:
  --file <path>                     プロンプトファイルを分析
  --file <path> --remove <id>        特定の指示を除去して差分を表示
  --analyze <dir>                    ディレクトリ内の全プロンプトを分析
  --make-verifiable <file>           プロンプトを検証可能な委譲指示に変換
  --validate-delegation <file>        必須の委譲条件を検査
  --validate-delegation <file> --persistent  Persistent利用可否も検査
  --test <repo-root>                 自己テストを実行
`);
}
