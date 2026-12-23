# X-0135: Sonnet実行・Haiku探索・Opus助言へ委譲する

## 概要
`claude --model sonnet --advisor opus`で起動し、役割をモデルごとに分担する。Sonnetが本編の実装と修正、Haiku 5.5がリポジトリの検索・grep・diff監査、Opusは計画確定前・同じエラーが2回出たとき・完了前の3時点だけ助言する。CLAUDE.mdに委譲設定を書くことで本編コンテキストを小さく保つ。

## 設定例
```bash
# 起動
claude --model sonnet --advisor opus

# CLAUDE.md に記述
# リポジトリ検索とテスト実行はHaiku 5.5サブエージェントへ委譲して本編コンテキストを小さく保つ
```

## 役割分担
| モデル | 担当 | 使用頻度 |
|--------|------|---------|
| Sonnet | 実装・修正（本編） | 常時 |
| Haiku 5.5 | 検索・grep・diff監査 | 必要時 |
| Opus | 計画確定前・エラー再発・完了前の3時点 | 最小限 |

## オージャスト適用
- ブースサイトや図面リポジトリで同様に起動
- 素材検索はHaiku、最終判断だけOpus
- CLAUDE.mdに委譲設定を明記し全セッションで統一
