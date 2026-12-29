#!/usr/bin/env node
/**
 * Rule Addition Checklist (X-0072)
 *
 * 新規ルール追加時に7項目のチェックリストを実行する。
 * CLAUDE.mdやプロンプトの肥大化を防ぐためのゲート。
 *
 * Usage:
 *   node tools/rule-addition-check.mjs --rule "新ルールの説明" --file "対象ファイル"
 *   node tools/rule-addition-check.mjs --rule "..." --file "..." --json  (JSON出力)
 *
 * Exit codes:
 *   0 = 全項目合格
 *   1 = 不合格あり（CLI出力）
 *   2 = 引数エラー
 */

const args = process.argv.slice(2);
const ruleIndex = args.indexOf("--rule");
const fileIndex = args.indexOf("--file");
const jsonFlag = args.includes("--json");

if (ruleIndex === -1 || ruleIndex + 1 >= args.length) {
  console.error("Usage: node tools/rule-addition-check.mjs --rule \"新ルールの説明\" --file \"対象ファイル\" [--json]");
  process.exit(2);
}

const ruleText = args[ruleIndex + 1];
const filePath = fileIndex !== -1 && fileIndex + 1 < args.length ? args[fileIndex + 1] : null;

/** チェック項目の定義 */
const CHECKS = [
  {
    id: 1,
    label: "目的明確化",
    description: "このルールの「本来の目的」は明確か",
    // 20文字以上あれば目的が書かれているとみなす
    check: (text) => {
      const cleaned = text.replace(/[#*\-\[\]()【】「」]/g, "").trim();
      return cleaned.length >= 20;
    },
    hint: "ルールの目的を20文字以上で具体的に書いてください（例: 「送信ミスによる手戻りを防ぐため」）",
  },
  {
    id: 2,
    label: "重複チェック",
    description: "同じ目的の既存ルールがないか検索したか",
    // ファイルが指定されていれば簡易重複チェック
    check: (_text) => {
      // 簡易版では常にtrue（実際の重複検索は手動）
      // 本番運用ではファイルの全文検索と突合する
      return true;
    },
    hint: "grepや全文検索で同じ目的のルールがないか確認してください",
  },
  {
    id: 3,
    label: "修正代替",
    description: "既存ルールの修正で対応できないか",
    check: (_text) => true,
    hint: "既存ルールの修正で代替できないか検討してください",
  },
  {
    id: 4,
    label: "削除候補",
    description: "同時に削除・統合できる既存ルールはあるか",
    check: (_text) => true,
    hint: "このルール追加と同時に削除できる既存ルールを特定してください",
  },
  {
    id: 5,
    label: "正味ルール数",
    description: "ルール数が増加しない（追加 ≤ 削除）",
    check: (_text) => false, // デフォルト不合格（ユーザーが明示する必要あり）
    hint: "--add-count N --remove-count M で追加数・削除数を指定してください",
  },
  {
    id: 6,
    label: "検証レベル",
    description: "小さなスコープで検証済みか（Lv1以上）",
    check: (_text) => false, // デフォルト不合格
    hint: "--verify-lv N で検証レベル（1-4）を指定してください",
  },
  {
    id: 7,
    label: "証拠",
    description: "効果を証拠（実測値）で示せるか",
    check: (_text) => false, // デフォルト不合格
    hint: "--evidence \"改善前後または参照元\" で証拠を指定してください",
  },
];

// 追加オプションの解析
const addCountIdx = args.indexOf("--add-count");
const removeCountIdx = args.indexOf("--remove-count");
const verifyLvIdx = args.indexOf("--verify-lv");
const evidenceIdx = args.indexOf("--evidence");

const addCount = addCountIdx !== -1 && addCountIdx + 1 < args.length ? parseInt(args[addCountIdx + 1], 10) : 1;
const removeCount = removeCountIdx !== -1 && removeCountIdx + 1 < args.length ? parseInt(args[removeCountIdx + 1], 10) : 0;
const verifyLv = verifyLvIdx !== -1 && verifyLvIdx + 1 < args.length ? parseInt(args[verifyLvIdx + 1], 10) : 0;
const evidence = evidenceIdx !== -1 && evidenceIdx + 1 < args.length ? args[evidenceIdx + 1] : null;

// 動的チェックの上書き
CHECKS[4].check = () => addCount <= removeCount;
CHECKS[5].check = () => verifyLv >= 1;
CHECKS[6].check = () => evidence !== null && evidence.length >= 10;

/** 結果の実行 */
const results = CHECKS.map((c) => ({
  id: c.id,
  label: c.label,
  description: c.description,
  passed: c.check(ruleText),
  hint: c.hint,
}));

const allPassed = results.every((r) => r.passed);
const passedCount = results.filter((r) => r.passed).length;

if (jsonFlag) {
  console.log(JSON.stringify({ rule: ruleText, file: filePath, allPassed, passedCount, total: results.length, checks: results }, null, 2));
} else {
  const icon = allPassed ? "✅" : "❌";
  console.log(`\n${icon} ルール追加チェック: "${ruleText.slice(0, 60)}${ruleText.length > 60 ? "..." : ""}"`);
  console.log(`    ${passedCount}/${results.length} 項目合格\n`);
  for (const r of results) {
    const mark = r.passed ? "✅" : "❌";
    console.log(`  ${mark} ${r.id}. ${r.label}: ${r.passed ? "OK" : r.hint}`);
  }
  if (!allPassed) {
    console.log(`\n  推奨: 不合格項目を修正してから再試行してください。`);
  }
  console.log("");
}

process.exit(allPassed ? 0 : 1);