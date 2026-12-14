# AIニュース提案 [X-0108]: Codex環境のトークン浪費監査

**観測日:** 2026-12-14
**調査対象:** `C:\Users\test\.claude\auto-session-repo`（orgiast-claude-rules・全AI共通ルールリポジトリ）

---

## 目次

1. [調査方法](#1-調査方法)
2. [無駄遣いTOP10](#2-無駄遣いtop10)
3. [改善優先順位](#3-改善優先順位)
4. [理想フォルダ構成](#4-理想フォルダ構成)
5. [肥大化防止ルール](#5-肥大化防止ルール)
6. [都度参照設計](#6-都度参照設計)
7. [改善案ファイル一覧](#7-改善案ファイル一覧)

---

## 1. 調査方法

- リポジトリ全体のファイル一覧・サイズ集計
- セッション開始時に自動読込されるファイルの推定
- Codex/claude -p 起動時のコンテキスト推定使用量
- 重複ルール・古い指示・不要ファイルの洗い出し
- 実測（ファイルサイズ）と推定（トークン換算）を区別して記載

### 推定換算
| 規模 | トークン目安 |
|------|-------------|
| 1KB（日本語マークダウン） | ~300-500 tokens |
| RULES-MASTER.md 5.4MB | ~1.6M-2.7M tokens |
| RULES-INDEX.md 393KB | ~120K-200K tokens |

---

## 2. 無駄遣いTOP10

### 🥇 #1: RULES-MASTER.md 5.4MB（78,567行）
**ファイル:** `RULES-MASTER.md`
**トークン推定:** 1.6M～2.7M tokens
**問題点:**
- 全AI共通ルールの「唯一の正本」だが、毎セッションのSYSTEM PROMPTに丸ごと読まれる
- 78,567行のうち、当該タスクに関係する節は高々数十行
- 日々ルール追記が行われ、削除や整理が追いついていない
- **改善案:** プロジェクトルール参照機構（on-demand loading）に移行し、必要な節だけ都度読む。RULES-MASTER.md自体は参照アーカイブとして残す

### 🥈 #2: RULES-INDEX.md 393KB（2,930行）
**ファイル:** `RULES-INDEX.md`
**トークン推定:** 120K～200K tokens
**問題点:**
- RULES-MASTER.mdの索引だが、索引自体が393KBと巨大
- RULES-MASTER.mdと一緒にロードされるため、実質5.8MBのペイロード
- 自動生成されるが、生成タイミングが不定期で古い可能性
- **改善案:** 索引サイズの上限設定、またはCLAUDE.md内の直リンクリストに置き換え

### 🥉 #3: アーカイ�の重複ルール文書 16MB+
**ディレクトリ:** `archive/rules-sources-20261203/`
**問題点:**
- 異なるPC（000, 008, 014, 008-merged）のCLAUDE.md（各77-88KB）、AGENTS.md（34-46KB）、ONBOARDING.md（344-347KB）がアーカイブ保存されている
- これらは過去のスナップショットで現行指示ではないが、ファイルとして存在するだけで探索/検索の対象になる
- **改善案:** 厳格なアクセス制限（.claudeignore）またはアーカイブ自体を外部ストレージへ移動

### #4: outputs/ 45MB（207個の .md + 画像)
**ディレクトリ:** `outputs/`
**問題点:**
- 過去のAIニュース実装の生成物（HTML/PNG/MD）が45MBも残っている
- Claude CodeのWriteツールで生成したファイルが蓄積
- 作業再開時のls/grep対象となり、無関係なファイルをスキャンさせる
- 画像ファイル（合計40MB程度）は特に無駄
- **改善案:** `outputs/` を `.claudeignore` に追加し、生成物は完了後即クリーンアップ

### #5: docs/ 5.7MB（514個の .md）
**ディレクトリ:** `docs/`
**問題点:**
- 514個のマークダウン文書の多くがAIニュース提案・旧仕様・過去の分析結果
- `ai-news-p0005-weekly-photo-list.md` や `260430EIG_再確認メール案_20261101.md` など、一回限りの文書が残り続ける
- **改善案:** 有効期限付き管理（30日以上更新なしはアーカイブ移動）・分類の自動化

### #6: config/rules-source-map.json 740KB
**ファイル:** `config/rules-source-map.json`（740KB）
**問題点:**
- JSONのサイズが740KBと肥大
- ルールソースマッピングの全履歴を含んでいる可能性
- 解析/集計ツールが毎回全読み込みしている
- **改善案:** 差分のみの管理、またはJSONを分割

### #7: tools/.md 手続き文書の肥大（計 ~520KB）
**ディレクトリ:** `tools/*.md`（60+ファイル）
**内訳:**
- `gate-remedies.md` 49KB
- `handoff-audit-findings-deferral-*.md` 60ファイル（各1.7KB～46KB）
- 一回限りの監査結果が永続的に残っている
- **改善案:** 監査結果はアーカイブ移動、gate-remedies.mdは節に分割

### #8: research/ 892KB（47個の ai-news-x*.md）
**ディレクトリ:** `research/`
**問題点:**
- AIニュース提案（47件）が実装後も残り続けている
- 却下・完了・中断の区別がない
- 実装された提案の追跡が困難
- セッション開始時のファイル探索対象になる
- **改善案:** 状態管理（proposed/implemented/rejected）の導入、完了分はアーカイブ

### #9: skills/ の重複と肥大
**問題点:**
- `skills/modern-web-guidance/` 配下にアクセシビリティ52KB・セキュリティ30KB・CSS22KB・HTML22KBなどの大規模ガイド
- 各SKILL.mdの内容が肥大化し、セッション開始時に全部読まれる
- `archive/rules-sources-20261203/` 配下にも同じSKILL.mdが重複存在（skill-creator_36KB, pptx_29KB, session-close_22KB）
- **改善案:** 外部リファレンスへのリンク化、skill利用時のみ都度読込

### #10: 毎回のコンテキスト浪費パターン
**問題点:**
- Claude Code起動時に読まれるファイル群: SYSTEM PROMPT + CLAUDE.md + AGENTS.md + memory + rules + 全ファイルリスト
- ルール増加上がりが毎回コンテキストに乗る
- Turn数の多いセッションでは圧縮され続ける
- RULES-MASTER.mdが毎回の最大コンテキスト消費源
- **改善案:** プロジェクトルール参照機構の導入、AGENTS.mdの分割（起動時固定部と案件別動的部）

---

## 3. 改善優先順位

| 優先度 | 項目 | 効果 | リスク | 工数目安 |
|--------|------|------|--------|---------|
| **P0** | RULES-MASTER.md の on-demand 参照化 | ★★★★★ 最大 | 中（全PCルール読込機構の変更） | 2-3日 |
| **P0** | outputs/ の .claudeignore 追加 | ★★★★ 大 | 低（ignore追加のみ） | 30分 |
| **P1** | RULES-INDEX.md のサイズ制限 | ★★★★ 大 | 低（自動生成の上限設定） | 1時間 |
| **P1** | research/ 状態管理の導入 | ★★★ 中 | 低（完了分の移動） | 2時間 |
| **P2** | docs/ 有効期限付き管理 | ★★★ 中 | 低（スクリプト定期実行） | 1日 |
| **P2** | archive/ の探索除外 | ★★★ 中 | 低（.claudeignore 追加） | 30分 |
| **P3** | config/rules-source-map.json 分割 | ★★ 小 | 中（依存ツールの確認必要） | 1日 |
| **P3** | tools/*.md 監査結果の整理 | ★★ 小 | 低（完了分の移動のみ） | 2時間 |
| **P4** | skills/ のリファレンス化 | ★ 小 | 中（全PCのSkill読込が変わる） | 1-2日 |
| **P4** | AGENTS.md 分割 | ★ 小 | 中（起動時読込の仕組み変更） | 1日 |

---

## 4. 理想フォルダ構成

```
orgiast-claude-rules/
├── RULES-MASTER.md              # 正本（アーカイブ参照用、自動読込しない）
├── RULES-INDEX.md               # 自動生成索引（上限50KBに制限）
├── CLAUDE.md                    # 起動時読込（5KB以内に制限）
├── CLAUDE.md.template           # 各PC生成テンプレート
├── ONBOARDING.md                # 統合オンボーディング
│
├── rules/                       # カテゴリ別細則（都度読込）
│   ├── absolute-rules.md
│   ├── condition-retention.md
│   ├── ... (現在の20ファイル)
│   └── .summary.json            # 各ファイルの要約（CLAUDE.md参照用）
│
├── config/                      # 設定ファイル（JSONは100KB個別制限）
│   ├── fleet-directives.json
│   ├── fleet-pc-map.json
│   └── ... (100KB超は分割)
│
├── tools/                       # 実装ツール
│   ├── *.mjs                    # ツールコード
│   ├── README.md                # ツール一覧（動的生成・50件以下にフィルタ）
│   ├── summaries/               # 手続き文書はここに集約
│   │   ├── gate-remedies.md
│   │   └── ... (各10KB以内)
│   └── archive/                 # 監査結果などの履歴（.claudeignore対象）
│
├── skills/                      # スキル
│   ├── <skill>/
│   │   └── SKILL.md             # 各10KB以内
│   └── .index.json              # スキル一覧（動的生成）
│
├── research/                    # AIニュース提案
│   ├── active/                  # 検討中
│   ├── implemented/             # 実装済（PR番号付き）
│   └── rejected/                # 却下
│
├── archive/                     # 旧バージョン（.claudeignore）
│   └── rules-sources-YYYYMMDD/
│       └── ... (CI でしか参照しない)
│
├── .claudeignore                # 除外設定
│   # アーカイブ・過去生成物は探索除外
│   archive/
│   outputs/
│   tools/handoff-audit-findings-*
│   research/implemented/
│   research/rejected/
│
└── .github/workflows/           # CI
    └── rules-master-lint.yml    # サイズ超過・重複チェック
```

---

## 5. 肥大化防止ルール

### 5.1 ファイルサイズ制限（機械ゲート）
```
RULES-MASTER.md    → ソフトリミット 1MB / ハードリミット 2MB
RULES-INDEX.md     → 50KB
CLAUDE.md          → 5KB（起動時読込）
各 rules/*.md      → 50KB
各 SKILL.md        → 15KB
config/*.json      → 100KB（超過は分割）
tools/*.md         → 20KB
research/*.md      → 15KB
```

**自動チェック:** `node tools/rules-master-lint.mjs --check-size` がPRでサイズ超過を止める

### 5.2 コンテンツ期限管理
- `research/` → 実装から30日経過で `implemented/` へ自動移動
- `docs/` → 30日以上更新なしは自動アーカイブ
- `outputs/` → 作成から7日経過で削除（プロジェクト生成物を除く）
- `archive/` → 作成から90日経過で外部ストレージへ退避

### 5.3 重複チェック
- 同じ節タイトルが複数の.mdファイルに出現したら警告
- 同じフレーズが別の.mdファイルに30%以上一致したら重複候補
- CI: `node tools/rules-master-lint.mjs --check-duplicate`

### 5.4 AGENTS.md 肥大防止
- 起動時読込が想定されるファイルの合計を 50KB 以内に制限
- 各セクションは「参照」と「内容」を分け、詳細は別ファイルへ
- 日々のルール追記は RULES-MASTER.md のみに行い、AGENTS.md は参照に徹する

### 5.5 セッション開始時の読込ファイル監査
- 自動収集: `node tools/session-context-audit.mjs`
- 毎朝の報告に読込ファイル一覧（サイズ・トークン推定・前日比）を含める
- 週次で 10MB 超の読込があったら警告

---

## 6. 都度参照設計

### 6.1 オンデマンドルール参照
```mermaid
flowchart LR
    A[セッション開始] --> B{CLAUDE.md<br/>+ rules/要約}
    B --> C[作業開始]
    C --> D{特定ルールが必要？}
    D -->|Yes| E[都度 Read rules/<該当>.md]
    D -->|No| F[継続]
    E --> F
    F --> G{タスク完了？}
    G -->|No| C
    G -->|Yes| H[終了]
```

### 6.2 rules/ 要約ファイル（`.summary.json`）
```json
{
  "absolute-rules.md": {
    "summary": "絶対ルール：人の手間を残さない・スピード優先・バッファ20%・前倒し",
    "size": "303 bytes",
    "tags": ["必須", "手間", "スピード"],
    "lastModified": "2026-12-03"
  },
  "condition-retention.md": {
    "summary": "条件保持ルール：ユーザー条件の保存・委任文への反映・再設計時の照合",
    "size": "303 bytes",
    "tags": ["条件", "委任"],
    "lastModified": "2026-12-01"
  },
  ...
}
```

**初期読込:** CLAUDE.md（5KB） + rules/.summary.json（全ルールの要約、5KB以内）
→ 要約を見て必要なルールだけ Read で詳細取得
→ RULES-MASTER.md 全文読込は禁止

### 6.3 ツール手順書の参照設計
- `tools/summaries/` 配下に各ツールのワンライナー説明（各2KB以内）
- 詳細手順は Read tools/<該当>.md で都度取得
- 初期読込では `tools/README.md` の一覧のみ

### 6.4 skills/ 参照設計
- 初期読込: `skills/.index.json`（スキル名＋説明の一覧、3KB以内）
- スキル起動時: Skillツール経由で該当SKILL.mdのみRead
- 全SKILL.mdの並列読込は禁止

---

## 7. 改善案ファイル一覧

以下のファイルは `research/ai-news-x0108-codex-token-waste-audit/` 配下に配置。既存ファイルの変更は承認後。

| ファイル | 説明 |
|---------|------|
| `README.md` | 本ファイル（全体監査レポート） |
| `top10-waste.md` | 無駄遣いTOP10の詳細 |
| `optimized-agents-candidates/` | 最適化AGENTS.md候補（PC別・都度参照版） |
| `rules-split-proposal/` | RULES-MASTER.md分割案 |
| `.claudeignore-proposal` | 肥大防止の除外設定案 |

**注意:** 本監査はコード提案のみ。実際のリポジトリ変更はPR作成後、金さんの承認を得てから実施する。安全・承認ルールは削らない。

---

## 参考データ

| 指標 | 値 |
|------|-----|
| リポジトリ全.mdファイル数 | 4,378 |
| リポジトリ全.mjsファイル数 | 2,275 |
| リポジトリ全.jsonファイル数 | 2,254 |
| RULES-MASTER.md | 5.4MB / 78,567行 |
| RULES-INDEX.md | 393KB / 2,930行 |
| archive/ ルールソース（推定） | 16MB+（重複CLAUDE.md/AGENTS.md/ONBOARDING.md） |
| outputs/ | 45MB（207 .md + 13画像） |
| docs/ | 5.7MB（514 .md） |
| config/rules-source-map.json | 740KB |
| tools/ | 31MB（ツールコード）+ .md手続き文書〜520KB |
| research/ | 892KB（47 .md） |
| .scratch/ | 4.1MB |
| AGENTS.md（現行active） | なし（ルートには無く、archive内に34KBと46KB） |
