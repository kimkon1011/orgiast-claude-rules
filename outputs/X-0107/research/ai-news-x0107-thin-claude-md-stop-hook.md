# AIニュース提案 [X-0107]: 薄いCLAUDE.mdとStop Hookで再現

**CLAUDE.mdを致命的な注意だけに削り、専門作業はパス限定Skillsへ分離する設計パターン。Stop Hookでセッション直後に更新案を出し、3〜6ヶ月ごとに刈る持続可能な構成。**

観測日: 2026-12-08
出典: Claude Code 実践知 — 複数プロジェクトでのCLAUDE.md肥大化と再発防止の実戦経験を体系化

---

## 1. 課題: CLAUDE.md の肥大化

プロジェクトが成長するとCLAUDE.mdに以下の問題が起きる：

| 問題 | 症状 | 実害 |
|------|------|------|
| コンテキスト超過 | CLAUDE.mdがプロンプトの大半を占め、作業指示を通す余地が減る | 毎セッション、必要な指示が入りきらず、読み直しにコストがかかる |
| 古い手順の放置 | 「やったこと」の追記だけが積み上がり、廃止された手順が残ったまま | AIが古い手順を参照して誤った判断をする |
| 正本の所在不明 | RULES-MASTER.md・AGENTS.md・CLAUDE.mdの3層で同じ指示が異なる文言で重複 | 「どれが正しいか」を毎回判断する認知負荷 |
| 編集衝突 | 複数セッションが同じCLAUDE.mdの異なる行を編集しようとして競合 | コンフリクト解決に人間の手が必要 |

X-0102（手順はSKILL.mdへ分離）はAGENTS.mdの手順をSKILL.mdに移す提案だった。本提案は**CLAUDE.md自体を薄く保つ設計パターン**を実装する。X-0102と補完関係にある。

## 2. 解決策: 5層スタックの再構築

### レイヤー構成

```
第1層: RULES-MASTER.md（GitHub正本）— 組織の恒久ルール。全PC・全エージェント共通
第2層: CLAUDE.md（プロジェクトルート）— 致命的な注意だけ。5〜20行。専門手順は書かない
第3層: パス限定Skills（skills/<domain>/）— 専門作業の手順・判断基準
第4層: Stop Hook — セッション終了時にCLAUDE.md更新案を自動提案
第5層: 定期刈り取り — 3〜6ヶ月ごとに使っていないSkillを削除
```

### 2.1 埋め込み索引は使わずgrepとファイル走査

**方針**: CLAUDE.mdに「このプロジェクトのファイル構造」の埋め込み索引を置かない。

**理由**: 埋め込み索引は編集時に更新忘れが起き、正体とズレる。

**代わりに**: Grep / Glob ツールで必要なファイルをその場で探索する。ファイルを読む前はGlobで存在確認してからReadする。プロジェクト構成の把握は最初の1回だけ行い、その要約はセッション内で保持する（CLAUDE.mdに書かない）。

### 2.2 サブディレクトリから着手。親CLAUDE.mdは自動で上がる

**方針**: 作業はプロジェクトルートではなく、該当サブディレクトリから始める。

エージェントが `cd sites/booth-a/forms/` で作業を始めると、Claude Code は自動で親をたどり、`sites/booth-a/CLAUDE.md` → `sites/CLAUDE.md` → ルートCLAUDE.md をマージする。ルートCLAUDE.mdには「致命的な注意」だけを残し、サブディレクトリ固有の手順はサブディレクトリのCLAUDE.mdへ書く。これによりルートCLAUDE.mdのサイズが不変になる。

### 2.3 CLAUDE.mdは致命的な注意だけ薄くし、専門作業はパス限定Skillsへ

CLAUDE.mdに書いてよいのは以下の3種類だけ：
1. このプロジェクトで絶対にやってはいけないこと（致命的な禁止）
2. このプロジェクトの外部公開URLや固有識別子（検索の起点）
3. このプロジェクト独自の承認ルート（例：「このフォームの送信は○○の承認が必要」）

書かないもの：作業手順（→ Skills）、技術スタックの説明（→ docs/）、過去の失敗談（→ Memory）、組織ルール（→ RULES-MASTER.md）。

目安：ルートで5〜20行、サブディレクトリでも20行以下。

### 2.4 Stop Hookでセッション直後にCLAUDE.md更新案を出す

SessionStop Hook の処理内容：
1. 今回のセッションでCLAUDE.mdを編集したか？ → した場合、更新案を標準出力に表示
2. CLAUDE.mdが20行を超えていないか？ → 超えたら警告
3. サブディレクトリCLAUDE.mdがルート内容と重複していないか？ → 重複があれば提案

実装：`tools/event-claude-md-review.mjs` を作成し、`.claude/settings.json` の `hooks.SessionStop` に登録。非同期動作。

### 2.5 LSPで定義ジャンプ、読取専用サブエージェントで要約

コードを読む前にExploreサブエージェントでサブシステム全体を1ファイルに要約し、本エージェントが編集する。LSPの定義ジャンプを活用して正確な編集対象を特定する。

### 実装スタック順序

```
Step 1: CLAUDE.md（薄くする）
Step 2: Hooks（Stop Hookの追加）
Step 3: Skills（専門手順の分離）
Step 4: LSP（定義ジャンプ）
Step 5: MCP（Resources公開）
```

動いたらPlugin化し、3〜6ヶ月ごとに刈る。

## 3. オージャストへの適用

### フェーズ1: ルートCLAUDE.mdを3項目に削減

```markdown
# <プロジェクト名>
## 致命的な禁止
- 公開前の承認が必要
- URLを勝手に変えない
## 用語
- このプロジェクト固有の展示会・イベント用語
## 公開前確認
- 最終確認は実ブラウザで行う
```

削除するもの：問い合わせフォーム手順（→ Skill）、デプロイ手順（→ Skill）、画像最適化手順（→ Skill）、頻出コマンド（→ 不要）、過去の失敗談（→ Memory）。

### フェーズ2: サブディレクトリCLAUDE.md

各サブディレクトリに、そのシステム固有の致命的注意だけを書く。なければ作らない。

### フェーズ3: Stop Hook設定

`.claude/settings.json` にSessionStop Hookを追加：
```json
{
  "hooks": {
    "SessionStop": [{
      "hooks": [{
        "type": "command",
        "command": "node \"${CLAUDE_PROJECT_DIR}/tools/event-claude-md-review.mjs\"",
        "async": true,
        "timeout": 15
      }]
    }]
  }
}
```

### フェーズ4: 定期刈り取り（3〜6ヶ月ごと）

使っていないSkill（git log未登場3ヶ月以上、参照元ゼロ）を削除候補として一覧する。

### フェーズ5: 新規Claude APIは入れない

既存のCLAUDE.md・Hooks・Skillsの再構成だけで実現。API追加は別提案の対象。

## 4. X-0102との関係

X-0102（AGENTS.mdの手順をSKILL.mdへ分離）の補完。AGENTS.md→SKILL.md移行後にCLAUDE.mdも追従して薄く保つ。

## 5. 実装成果物

- `research/ai-news-x0107-thin-claude-md-stop-hook.md` — 本研究文書
- `.pr-body-x0107.md` — PR説明文
- `tools/event-claude-md-review.mjs` — SessionStop Hookスクリプト
- `.claude/settings.json` — SessionStop設定追加
- `outputs/X-0107/` — 出力ディレクトリ
