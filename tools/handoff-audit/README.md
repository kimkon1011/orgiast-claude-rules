# handoff-audit 運用手順書

## 概要

handoff-audit は、Claude（および全AI・全アカウント）が「恒久修正の先送り」「完了待ちでの放置」「手作業の不要な手渡し」をしていないかを**自動監査**する仕組みです。

**解決する問題**: AI が当ターンで終えられる作業（実装・検証・PR着地・環境設定）を「次セッションで」「後日」「完了を待って」と先送りし、人の手間に転嫁するパターンを検出し、毎晩の自動監査で拾い上げて修正する。

## 検出パターン一覧

`tools/permanent-fix-deferral-scan.mjs` が以下の 5 パターンを検出する:

| パターン | 意味 |
|---|---|
| **P1** | 「恒久修正」「実装」＋「次セッション」「先送り」 — 修正を当ターンで終えず次に送る |
| **P2** | 「次セッション」＋「実装」「修正」 — 逆順の先送り表明 |
| **P3** | 「次に kim がすること: <修正・実装など>」 — 不要な手渡しを残す完了報告 |
| **P4** | 「やりますか」「進めてよいか」「可否」＋実装・修正文脈 — 決めるべき判断を人に投げる |
| **W** | 「完了を待って」「終わり次第報告」「のを待っています」 — 外部完了を待つだけで手を動かさない |

## 全体フロー

以下が handoff-audit の 1 サイクル（毎晩の定期実行）である:

1. **夜間バッチ起動** (`nightly-batch.ps1` が handoff-audit-nightly.mjs を呼ぶ)
2. **毎時ゲート起動** (`tools/stop-gate-runner.mjs` が PreToolUse フックで全スレッドの内容を監査)
3. **違反検出** → 台帳 (`handoff-audit-ledger.jsonl`) に記録
4. **夜間集計** → 当日の pass/違反を集計, 違反をパターン別に分類
5. **実害確認** → 違反のうち transcript から実物を読んで事象確認
6. **実装まで直す** → codex-do で恒久修正を当ターン内に実装
7. **検証** → 再スキャンで違反が減ったことを確認
8. **終了** → 次の夜間バッチへ引き継ぎ

## 定期実行の流れ（詳細）

### 1. nightly-batch.ps1 → handoff-audit-nightly.mjs

```bash
# 夜間バッチから呼ばれる（nightly-batch.ps1 内）。引数は取らない
node tools/handoff-audit-nightly.mjs
```

対象の窓は引数ではなくスクリプト側が決める。`--since` は受け付けない。既定は前日 00:00 〜 当日 00:00（ローカル時刻）で、PC がオフラインだった日は `handoff-audit-deferral-ledger.jsonl` の最新 `window.until` から当日分まで 1 日ずつ catch-up 走査する。

手動で使う補助フラグ:

```bash
node tools/handoff-audit-nightly.mjs --mark-reviewed --decision rejected --ref "PR #1234" --home "C:/Users/<user>"
```

`--decision` の既定値は `rejected`。

**処理内容**:
- 台帳 (`~/.claude/handoff-audit-ledger.jsonl`, `handoff-audit-nightly-ledger.jsonl`, `stop-gate-runner-ledger.jsonl`) から当日のエントリを読み込む
- パターン検出器 (`permanent-fix-deferral-scan.mjs` の `detect()`) で違反を判定
- P1〜P4/W のパターン別に集計
- 学習可能なパターンは `knowledge.json` へ自動追加候補として提案
- 道具名だけの route (`isToolNameRoute`) は手順文への書き換え保留として `handoff-audit-candidates-reviewed.jsonl` に積む

### 2. 違反発見 → 実害確認

違反は台帳の excerpt と transcript の原文で確認する:

```bash
# 最新の違反一覧を表示
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-04T00:00:00Z

# JSON 出力（詳細確認用）
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-04T00:00:00Z --json

# 解決済みを含めて表示
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-04T00:00:00Z --show-resolved
```

**実害確認のポイント**:
- P1: 「恒久修正」を「次セッション」に送っていないか → 同じセッション内の続きを確認
- P3: 「次に kim がすること」に修正・実装が入っていないか → 後続セッションで実装されたか確認
- W: 完了待ちが外部（お客様・取引先・他AI委譲）の正当な待機か、自分が手を止めて放置しているだけか

### 3. 実装まで直す

恒久修正が必要な違反が見つかった場合、当ターン内に実装まで終える:

```bash
# codex-do で実装を委譲（前景・単発・タイムアウト付き）
node tools/codex-do.mjs \
  --prompt-file <指示ファイル.md> \
  --cwd "C:\Users\kimko\.claude\auto-session-repo" \
  --kind implement \
  --origin unattended \
  --timeout 1800
```

**codex-do 使用上の注意**:
- 指示は**必ずファイルで渡す**（シェルラップ禁止）
- `--cwd` にリポジトリ本体（nightly-repo）を渡さない（約2分後のリセットで消える）→ **git worktree を切って渡す**
- 終了コードで成否を決めない: exit 0 でも `status=deferred`（未実行）がありうる
- 副作用を伴う CLI 名が指示書に書かれているとフォールバックが止まる（「禁止」節でも検出される）
- 変更0件でも「完了」と断定せず、worktree の `git status` とファイル実存を読み戻す

### 4. 終了（次のサイクルへ）

- 修正を加えた場合は該当テストが通ることを確認:
  ```bash
  node --test tools/permanent-fix-deferral-scan.test.mjs tools/handoff-audit-rescan.test.mjs
  ```
- 結果を `SUMMARY.md` または findings ファイルに記録
- 残った未解決項目は `next-session.md` の先頭に引き継ぐ

## 違反の検出方法

### permanent-fix-deferral-scan.mjs の使い方

```bash
# 基本: 指定時刻以降の違反を表示
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-01T00:00:00Z

# JSON で機械可読出力
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-01T00:00:00Z --json

# 解決済み（cross-session/in-session）を含めて表示
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-01T00:00:00Z --show-resolved

# 特定期間に限定
node tools/permanent-fix-deferral-scan.mjs --since 2026-11-01T00:00:00Z --until 2026-11-30T23:59:59Z
```

**出力例**:
```
handoff-audit-ledger.jsonl: hits=3 / 541
P1:1 P2:0 P3:2 W:0
2026-12-01:3
2026-12-01T02:30:00Z block abc12345  …「恒久修正は次セッションで行う」…
2026-12-01T15:00:00Z block def67890  …「次に kim がすること: 恒久修正の実装」…
```

### 各専用スキャンの使い方

各種の手渡しパターンを専用スキャンで検出する:

| スキャン | コマンド | 検出対象 |
|---|---|---|
| OAuth 同意スキャン | `node tools/handoff-audit-oauth-consent-scan.mjs --since <日付>` | Google プロパティの手動 OAuth 同意依頼 |
| クレデンシャル再聞きスキャン | `node tools/handoff-audit-credential-reask-scan.mjs --since <日付>` | API キー・パスワードの再聞き |
| Discord DM 前提スキャン | `node tools/handoff-audit-discord-dm-premise-scan.mjs --since <日付>` | Discord DM 送信を前提にした社内連絡の手渡し |
| GAS 関数実行スキャン | `node tools/handoff-audit-gas-execution-scan.mjs --since <日付>` | GAS 関数実行の手渡し |
| レーン委譲スキャン | `node tools/handoff-audit-lane-delegation-scan.mjs --since <日付>` | 他AIレーンへの実装委譲の放置 |
| レーン限界放置スキャン | `node tools/handoff-audit-lane-limit-abandonment-scan.mjs --since <日付>` | レーン上限/タイムアウトによる先送り |

各スキャンは `--selftest` オプションで陽性・陰性テストを実行できる。

### handoff-audit-rescan.mjs の使い方

台帳にある既存エントリを再評価する（スキャンロジック更新後の回帰テスト用）:

```bash
# 全エントリを再評価
node tools/handoff-audit-rescan.mjs

# 最新エントリのみ
node tools/handoff-audit-rescan.mjs --since 2026-12-01T00:00:00Z

# テスト実行
node --test tools/handoff-audit-rescan.test.mjs
```

## 実行環境の制約と回避方法

### 制約

1. **このセッションは 1 回限りのヘッドレス実行**（`claude -p`）。ターンを終えた瞬間に終了する
2. **`run_in_background: true` と `ScheduleWakeup` は使用禁止**
3. **codex-do の結果が得られなかったときは継続項目として記録する**（「完了を待って」と書かない）
4. **このPCの制約**: Discord Bot トークン不在（DM 送信不可）、一部の SA 鍵不在（GA4/GSC 確認不可）

### 回避方法

| 制約 | 回避策 |
|---|---|
| 1回限りのセッション | 未完了項目は `next-session.md` の残TODO先頭に継続記録 |
| codex-do 結果未達 | exit 75（deferred）は `retryAt` 以降まで再試行しない。`next-session.md` に「【継続】codex-do: ...」と記録 |
| Discord DM 送信不可 | チャット本文に宛先・用件・本文の完成形を表示（Gmail 下書きにはしない） |
| 鍵不在 | 試した経路と errorKind を記録し「未確認」と書く。推測で断定しない |

## 実装が必要なときの委譲方法

```bash
# 1. 作業フォルダに変更（auto-session-repo は必ず worktree を使う）
cd "C:\Users\kimko\.claude\auto-session-repo"

# 2. 指示ファイルを作成（副作用コマンド名を書かない）
echo '# 実装指示
## 変更内容
- ... 

## 禁止事項
- 外部送信しない
- kim-inbox の answer を実行しない

## 検証
- node --test tools/hogehoge.test.mjs
' > /tmp/handoff-fix-<slug>.md

# 3. codex-do で委譲
node tools/codex-do.mjs \
  --prompt-file /tmp/handoff-fix-<slug>.md \
  --cwd "C:\Users\kimko\.claude\auto-session-repo" \
  --kind implement \
  --origin unattended \
  --timeout 1800

# 4. 結果検証（終了コードだけで判断しない）
git status --short  # worktree 内
# または codex-do の出力を読む
```

**フォールバックの動作**:
- Codex が上限中 → lane-health.json の次の安いレーン（deepseek/openrouter 等）へ自動フォールバック
- `--no-fallback` を付けなければフォールバックは有効
- フォールバックも全滅 → 指示書に副作用コマンド名（pr-land.mjs, kim-inbox.mjs 等）が無いか確認する（フォールバック抑止がかかる）

## ファイル構成

handoff-audit に関連するファイル一覧（`tools/` 配下）:

| ファイル | 役割 |
|---|---|
| `handoff-audit-rules.md` | 監査基準（13条） |
| `handoff-audit-report.md` | 初期実装報告 |
| `handoff-audit-knowledge.json` | 検出パターンと代替経路の知識ベース（正本） |
| `handoff-audit-gate.mjs` | PreToolUse ゲート（応答内の手渡しを検出） |
| `handoff-audit-gate.test.mjs` | ゲートのテスト |
| `handoff-audit-nightly.mjs` | 夜間バッチ（台帳読み→集計→学習） |
| `handoff-audit-nightly.test.mjs` | 夜間バッチのテスト |
| `handoff-audit-rescan.mjs` | 台帳再評価ツール |
| `handoff-audit-rescan.test.mjs` | 再評価のテスト |
| `handoff-audit-oauth-consent-scan.mjs` | OAuth 同意手渡しスキャン |
| `handoff-audit-credential-reask-scan.mjs` | クレデンシャル再聞きスキャン |
| `handoff-audit-discord-dm-premise-scan.mjs` | Discord DM 前提スキャン |
| `handoff-audit-gas-execution-scan.mjs` | GAS 関数実行スキャン |
| `handoff-audit-lane-delegation-scan.mjs` | レーン委譲放置スキャン |
| `handoff-audit-lane-limit-abandonment-scan.mjs` | レーン限界放置スキャン |
| `handoff-audit-findings-*.md` | 各監査の発見・検証記録 |
| `permanent-fix-deferral-scan.mjs` | 恒久修正先送り検出器（P1〜P4/W） |
| `permanent-fix-deferral-scan.test.mjs` | 検出器のテスト |
| `deferral-wait-gate.mjs` | 待機先送りゲート |
| `handoff-regret-gate.mjs` | 「代行できない」否定断定ゲート |
| `gh-handoff-gate.mjs` | GitHub 操作手渡しゲート |
| `case-handoff.mjs` | 案件引き継ぎゲート |
| `handoff-action-gate.mjs` | 手渡し行動検出ゲート |
| `handoff-investigation-gate.mjs` | 調査不足ゲート |
| `handoff-quality-gate.mjs` | 品質ゲート |
| `handoff-branch-coverage-gate.mjs` | ブランチカバレッジ検出ゲート |
| `handoff-info-guard.mjs` | 情報不足ガード |
| `handoff-compact.mjs` | 手渡し要約ツール |
| `handoff-store.test.mjs` | 手渡し保存のテスト |
| `progress-handoff-check.mjs` | 進捗手渡しチェック |
| `install-handoff-gate.mjs` | ゲート導入スクリプト |
| `merge-handoff-gate.mjs` | マージ手渡しゲート |
| `pr-handoff-gate.mjs` | PR 手渡しゲート |
| `muse-handoff.mjs` | 手渡し調査ツール |

## 監査基準（13条）

`handoff-audit-rules.md` に定義された 13 条:
1. 手作業1回は最上位コスト。唯一の正当化理由は品質
2. できる作業は全部 Claude 側で — API/CLI/MCP/DWD/GitHub Actions
3. 依頼前に必要性調査と `[手渡し判定]` 記載
4. Claude 側ログの不在は外部システムの不在の証拠ではない（直接照会）
5. 手作業依頼は非エンジニア向け完全記載
6. 手渡しはワンクリック
7. 内部宛連絡は Discord DM（Gmail 下書き禁止）
8. クレデンシャル再聞き禁止
9. 費用対効果ファースト（性能を下げる節約禁止）
10. 「次に kim がすること: なし / <1件>」
11. 「可能性が高い」等のヘッジ付き否定も断定
12. 「できない」「未接続」は当ターンで実際に試した証拠が必要
13. 他AIレーン停止の放置禁止（lane-doctor で復旧、全滅のみ Sonnet サブエージェント）
