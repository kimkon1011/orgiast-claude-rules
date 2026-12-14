# 無駄遣いTOP10 詳細

## 🥇 #1: RULES-MASTER.md 5.4MB（78,567行）

**パス:** `RULES-MASTER.md`
**サイズ:** 5,568,151 bytes / 78,567 lines
**トークン推定:** ~1.6M tokens（5.4MB × 300 tokens/KB）

### 内訳
| セクション数 | 2,571 | 各セクション平均 ~2KB |
|---------------|--------|------------------------|
| 最新更新日 | 2026-12-14 | 日々追記中 |
| 起動時読込の有無 | 読まれる（CLAUDE.md経由） | SYSTEM PROMPTに含まれる |

### 問題点
- 毎セッションのコンテキスト最大消費源
- 78,567行のうち実際に使われるのは数十行
- ルールの増加に伴いさらに肥大化が加速（2026-12-01 ~2.5MB → 12-14 5.4MB、2週間で倍増）
- 新しいルールほど重要度が高いため末尾に追加され、毎回全行を読む無駄
- 自動圧縮（billion-context）が5万トークン超から発動するが、このファイル単体でその枠を超えている

### 改善案
1. **ルール参照機構の導入（P0）**: CLAUDE.mdにはルールの要約だけ書き、RULES-MASTER.mdから必要な節だけ Read する
2. **セクション分割（P1）**: `rules/` 下にカテゴリ別に分割し、RULES-MASTER.mdは集約・検証用の正本とする
3. **サイズ制限ゲート（P0）**: 2MB超えたらCIが警告

---

## 🥈 #2: RULES-INDEX.md 393KB（2,930行）

**パス:** `RULES-INDEX.md`
**サイズ:** 402,268 bytes / 2,930 lines

### 問題点
- RULES-MASTER.md + RULES-INDEX.md の合計 5.8MB が毎回ロードされる
- 索引自体が393KBと肥大化し、目的の節を探すコストも高い
- 自動生成（`tools/rules-index.mjs --write`）だが、古い可能性がある
- 生成スクリプトが長大な索引を生成する設計自体が問題

### 改善案
1. 索引は50KB上限（ハードリミット、超過時はPRをブロック）
2. 索引はheadersのみの簡略版に変更（現在は各節の内容を要約して収録）
3. 検索は `grep` や `tools/rules-master-search.mjs` を使い、CLAUDE.md内の索引機能で済ませる

---

## 🥉 #3: アーカイブの重複ルール文書

**パス:** `archive/rules-sources-20261203/`
**推定サイズ:** 16MB+（サブディレクトリ x5）

### 重複一覧
| ファイル | サイズ | 重複数 |
|----------|--------|--------|
| CLAUDE.md | 77-88KB | 3コ（000/008/014） |
| AGENTS.md | 34-46KB | 3コ（000/014/.codex） |
| ONBOARDING.md | 344-347KB | 3コ（repo/pr3130/014） |
| SKILL.md (skill-creator) | 35-37KB | 2コ（008/014） |
| RULES-MASTER.md | 101KB | 1コ（008-merged） |

### 問題点
- 全部で16MBを超える重複文書
- CIの検索・グロブ・バックアップ対象となりリソース消費
- Git履歴の肥大化要因

### 改善案
1. `.claudeignore` に `archive/` を追加（P2）
2. 90日経過したアーカイブは外部ストレージへ退避（P3）

---

## #4: outputs/ 45MB

**パス:** `outputs/`
**サイズ:** 45MB（207 .md + 13画像）

### 内訳
- マークダウン: 207ファイル（~5MB）
- PNG画像: 13ファイル（全40MB前後）
- JSON: 26ファイル

### 問題点
- 過去のニュース実装の生成物がクリーンアップされず残っている
- `outputs/X-0018/` だけで 21枚のPNG（各2-6MB）
- 生成物の削除が行われていない
- 作業再開時のファイル探索の足枷

### 改善案
1. **即時:** `.claudeignore` に `outputs/` を追加 → トークン削減効果: ~15MB（ls/grep対象外）
2. **定期:** 作成から7日超の生成物は自動削除

---

## #5: docs/ 5.7MB（514ファイル）

**パス:** `docs/`
**サイズ:** 5.7MB / 514 .md files

### 問題ファイル例
| ファイル | サイズ | 問題 |
|----------|--------|------|
| 260430EIG_再確認メール案_20261101.md | ~2KB | 一回限りのメール案 |
| ai-news-p*.md（複数） | 各5-10KB | AIニュース提案の初期版 |
| handoff-audit-*.md | 各5-90KB | 古い監査結果 |

### 改善案
1. 作成から30日経過で自動アーカイブ（P2）
2. docs/ の分類導入（specs/ archives/ guides/）

---

## #6: config/rules-source-map.json 740KB

**パス:** `config/rules-source-map.json`
**サイズ:** 740,727 bytes

### 問題点
- ルールソースマッピングの全履歴を含む巨大JSON
- 毎回全読み込みしている疑い
- 差分管理になっていない

### 改善案
1. 100KB超えたら警告（P2）
2. 差分ファイル + 合成で運用
3. 古いマッピングは定期的に削除

---

## #7: tools/*.md 手続き文書の肥大

**パス:** `tools/*.md`（60+ファイル）
**合計:** ~520KB

### 内訳
- `gate-remedies.md`: 49KB - ゲート修復手順の集積
- `handoff-audit-findings-deferral-*.md`: 60ファイル（各1.7-46KB） - 過去の監査結果
- `handoff-audit-findings-gas-function-execution.md`: 10KB
- `handoff-audit-findings-discord-dm-premise.md`: 10KB
- `handoff-audit-report.md`: 6KB
- `handoff-audit-rules.md`: 4KB

### 問題点
- 過去の監査結果が60ファイルも永続保存されている
- 一度使ったら二度と参照されない文書が大半
- `ls tools/` で2088個のファイルの末尾に.mdが混ざり、発見しにくい
- `grep -r` の検索対象となり、誤ヒットの原因

### 改善案
1. 監査結果は完了後 `archive/` へ移動（`.claudeignore` 対象）
2. `tools/` 配下の.mdはREADME.mdと手順書のみに制限
3. `gate-remedies.md` を `tools/summaries/` に分割

---

## #8: research/ 892KB（47件のai-news提案）

**パス:** `research/`
**サイズ:** 892KB / 47ファイル

### 状態別内訳（推定）
| 状態 | 件数 | 問題 |
|------|------|------|
| 実装済み | ~20件 | PR番号があってもファイルが残る |
| 却下/中断 | ~10件 | 削除されず残る |
| 検討中 | ~17件 | これは必要な情報 |

### 問題点
- 状態管理がないため、何が有効で何が古いか判別できない
- 47件の全文がファイル探索の対象
- 実装済み提案の多くは参照されない

### 改善案
1. 状態管理の導入（P1）：サブフォルダ active/ implemented/ rejected/
2. implemented/ と rejected/ は .claudeignore 対象
3. 実装済みはPR番号とともに一覧だけ残す

---

## #9: skills/ の重複と肥大

**問題ファイル:**
- `skills/modern-web-guidance/guides/accessibility/accessibility.md`: 52KB
- `skills/modern-web-guidance/guides/ui-components/stack-drill-down.md`: 38KB
- `skills/modern-web-guidance/guides/ui-behaviors/swipe-to-remove.md`: 35KB
- `skills/modern-web-guidance/guides/security/security.md`: 30KB

### 問題点
- skills/ はスキル動作時に自動読込される可能性あり
- 52KBのアクセシビリティガイドが毎回読まれると無駄
- アーカイブにも同じファイルが重複（008/014/.claude/skills/synced/）

### 改善案
1. Skillツール経由での読込に限定（起動時一括読込を防ぐ）
2. アーカイブの重複を削除

---

## #10: 毎回のコンテキスト浪費パターン

### 起動時読込の推定パス
```mermaid
flowchart LR
    A[SYSTEM PROMPT] --> B[CLAUDE.md]
    B --> C[AGENTS.md]
    C --> D[RULES-MASTER.md]
    D --> E[RULES-INDEX.md]
    E --> F[MEMORY.md + memory files]
    F --> G[tools/ ls結果]
    G --> H[config/ 設定読み込み]
```

### トークン別推定消費
| 要素 | 推定トークン | 備考 |
|------|-------------|------|
| RULES-MASTER.md | 1,600K-2,700K | 最大の要因 |
| RULES-INDEX.md | 120K-200K | 索引の肥大 |
| SYSTEM PROMPT | 50K-100K | ゲート/フック等 |
| その他（ls/grep/探索） | 50K-100K | アーカイブやoutputsも対象 |
| 合計（1セッション） | 1.8M-3.1M tokens | |

### 改善案
1. RULES-MASTER.md を都度参照に変更 → 1.6M-2.7M削減（▲88%）
2. .claudeignore 追加 → 50K-100K削減
3. RULES-INDEX.md サイズ制限 → 100K-180K削減

**合計削減可能トークン: 1.75M-2.98M tokens/セッション**
