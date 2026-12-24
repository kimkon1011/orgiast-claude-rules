#!/usr/bin/env node
/**
 * event-claude-md-review.mjs — SessionStop Hook
 *
 * セッション終了時に、CLAUDE.mdの更新候補を提案する。
 * - 非同期実行前提（async: true）で、ユーザー体験を妨げない
 * - 標準出力に表示するだけで、ファイルへの自動書き込みはしない
 * - 人間が次セッションで判断するための材料を提供する
 *
 * Usage: Called automatically by .claude/settings.json hooks.SessionStop
 *
 * X-0107: 薄いCLAUDE.mdとStop Hookで再現
 */

import { promises as fs } from 'fs';
import path from 'path';

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();

async function main() {
  // 1. プロジェクトルートの CLAUDE.md をチェック
  const claudeMdPath = path.join(PROJECT_DIR, 'CLAUDE.md');
  let claudeMdLines = 0;
  try {
    const content = await fs.readFile(claudeMdPath, 'utf-8');
    claudeMdLines = content.trim().split('\n').length;
  } catch {
    // CLAUDE.md が存在しない（プロジェクトルート以外では正常）
  }

  // 2. サブディレクトリの CLAUDE.md を走査
  const subdirClaudeMds = [];
  try {
    const entries = await fs.readdir(PROJECT_DIR);
    for (const entry of entries) {
      if (entry === '.git' || entry === 'node_modules') continue;
      const fullPath = path.join(PROJECT_DIR, entry);
      try {
        const stat = await fs.stat(fullPath);
        if (stat.isDirectory()) {
          const subClaudeMd = path.join(fullPath, 'CLAUDE.md');
          try {
            await fs.access(subClaudeMd);
            subdirClaudeMds.push(subClaudeMd);
          } catch {
            // サブディレクトリに CLAUDE.md がないのは正常
          }
        }
      } catch {
        // 権限エラー等は無視
      }
    }
  } catch {
    // ディレクトリ読み取りエラーは無視
  }

  // 3. 今回のセッションログから変更ファイルを確認
  // （簡易版: .claude/sessions から最新のログを読む）
  let sessionChangedFiles = [];
  try {
    const sessionsDir = path.join(PROJECT_DIR, '.claude', 'sessions');
    const sessionEntries = await fs.readdir(sessionsDir);
    // 最新のセッションログを1つ取得
    const ndjsonEntries = sessionEntries.filter(e => e.endsWith('.ndjson'));
    ndjsonEntries.sort();
    const latestSession = ndjsonEntries.pop();
    if (latestSession) {
      // セッションログ解析は簡易版: ファイル名のみ抽出
      const logPath = path.join(sessionsDir, latestSession);
      const logContent = await fs.readFile(logPath, 'utf-8');
      // Read/Edit/Write ツールの使用を検出
      const editMatches = logContent.match(/"file_path":"([^"]+)"/g);
      if (editMatches) {
        sessionChangedFiles = [...new Set(
          editMatches.map(m => JSON.parse(m.replace(/^"file_path":/, '')))
        )];
      }
    }
  } catch {
    // セッションログが無い環境ではスキップ
  }

  // 4. チェック結果を出力
  const recommendations = [];

  // CLAUDE.md が大きすぎないか
  if (claudeMdLines > 20) {
    recommendations.push(
      `⚠️ ルート CLAUDE.md が ${claudeMdLines} 行あります（推奨: 20行以下）。\n   専門手順は skills/ に分離し、CLAUDE.md には致命的な注意だけを残してください。`
    );
  }

  // サブディレクトリの CLAUDE.md 監視
  const heavySubdirs = [];
  for (const subPath of subdirClaudeMds) {
    try {
      const content = await fs.readFile(subPath, 'utf-8');
      const lines = content.trim().split('\n').length;
      if (lines > 20) {
        heavySubdirs.push({ path: subPath, lines });
      }
    } catch {
      // 無視
    }
  }
  if (heavySubdirs.length > 0) {
    recommendations.push(
      `⚠️ 以下のサブディレクトリ CLAUDE.md が推奨行数を超えています:\n${
        heavySubdirs.map(s => `  - ${s.path} (${s.lines}行)`).join('\n')
      }\n   各サブディレクトリの CLAUDE.md も 20行以下を目標にしてください。`
    );
  }

  // 今回のセッションで CLAUDE.md が変更されたか
  const claudeMdChanged = sessionChangedFiles.some(f =>
    f.endsWith('CLAUDE.md') || f.endsWith('claude.md')
  );
  if (claudeMdChanged) {
    recommendations.push(
      `📝 今回 CLAUDE.md を編集しました。\n   追加した内容が「致命的な注意」の範囲か確認してください。\n   手順・手続きは skills/ 以下に書くべきです。`
    );
  }

  // サマリ表示
  if (recommendations.length > 0) {
    console.log('\n=== [event-claude-md-review] CLAUDE.md 健全性チェック ===');
    for (const rec of recommendations) {
      console.log(`\n${rec}`);
    }
    console.log('\n=== チェック完了（このHookは自動更新しません。次セッションで判断してください）===');
  } else {
    // 問題がなければ何も表示しない（静かに終了）
  }

  // exit 0: 非同期Hookでは exit code は無視されるが習慣として
  process.exit(0);
}

main().catch(err => {
  console.error(`[event-claude-md-review] エラー: ${err.message}`);
  process.exit(0); // エラーでも exit 0 でHook連鎖を止めない
});
