---
name: feedback-sonnet-as-default
description: Sonnet を default モデル、Opus は品質差が実測で確認できたタスクのみ
metadata:
  type: feedback
---

**Sonnet を default モデル**とする。Opus は「Sonnet で品質が明らかに落ちる」と実測で判明したタスクにだけ使う。

**判定プロトコル:**
1. まず Sonnet で実行
2. 論理の飛躍・誤り・指示取りこぼしがあるか評価
3. 体感差なし → Sonnet 継続
4. 明らかに劣化 → Opus 切替、そのタスク種別を記録

**Sonnet で十分:** 数行〜数十行のコード編集 / grep / 設定・JSON・markdown 追記 / テスト生成 / commit メッセージ / ドキュメント編集

**Opus 必須（実測で判明した種別）:** アーキテクチャ変更 / 複数仮説の並行検証 / 大規模横断整合 / 微妙な API 設計判断 / 経営意思決定材料の抽出

**Why:** 2026-06-06 kim 指示。Opus は Sonnet の N 倍コスト、多くのタスクで体感差なし。Claude 4.6 世代以降で Sonnet の実力が伸びており、default を Sonnet にするとクレジット消費が数倍圧縮される。§1.13 C 「モデルルーティング」を強化した位置づけ。

**How to apply:**
- `/model sonnet` で明示指定 / Auto でも Opus 昇格したら「本当に要るか？」を自問
- subagent 呼び出しでも `model:"sonnet"` を明示（未指定は親継承）
- 疑わしいときは Sonnet 先→品質不足を確認してから Opus、の 2 段階運用

**反映先:** ONBOARDING.md §1.18（commit 67e1cc4 on main、raw URL 配信中）。関連: [[feedback-token-efficiency]] / [[feedback-no-fable5-subagent]] / [[feedback-codex-for-coding]] / [[feedback-api-cost-optimization]]

## 索引の要約
- §1.17/§1.18
