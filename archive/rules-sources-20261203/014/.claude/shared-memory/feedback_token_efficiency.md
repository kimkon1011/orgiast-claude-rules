---
name: feedback-token-efficiency
description: トークン効率の4原則（Caveman出力 / プロンプトキャッシュ保護 / モデルルーティング / サブエージェント分離）
metadata:
  type: feedback
---

長いセッション・大型プロジェクトでは累積トークンが応答速度と月次クレジットを直撃するため、以下を全プロジェクト共通で守る:

1. **A. 出力最小（Caveman）**: 前置き禁止、完了報告は 1〜3 行、`###` や絵文字の水増し回避
2. **B. プロンプトキャッシュ保護**: CLAUDE.md には恒久ルールだけ。現状の状態（進行中タスク、今日の数字）は書かない。CLAUDE.md の上部ほど静的に。同一セッションでモデル切替頻発しない
3. **C. モデルルーティング**: 単純編集/grep は Sonnet/Haiku、設計や横断調査は Opus、迷ったら Auto
4. **D. サブエージェント分離**: 重いファイル探索は Agent ツール (Explore / general-purpose) に委譲、「結果 200 字以内」「コード本体不要」を明示

**Why:** 2026-06-06、Qiita「GitHub Copilot 料金改定対策のトークン削減手法」(shinkai_) https://qiita.com/shinkai_/items/626dfa7857f2d554784e を Claude Code 文脈に翻訳し全社共通ルールに昇格。元記事は Copilot 向けだが、prompt cache TTL 5 分・出力トークン課金などの構造は Claude も同一。

**How to apply:** 
- 個人グローバル: `~/.claude/CLAUDE.md` の末尾セクション「トークン効率を意識する」
- 社内共通: ONBOARDING.md セクション 1.13（commit 003f320 で push 済み、raw URL でも配信中）
- 関連: [[project-orgiast-onboarding-guide]]
