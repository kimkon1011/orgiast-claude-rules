# 企画書：プロンプトキャッシュ徹底比較2026冬

## メタ情報
- 対象記事案: #1（キャッシュ比較）
- 重要度: ★★★★★
- 想定読者: AI導入企業・エンジニアリングマネージャー
- 公開推奨時期: 2026-12-28〜30（1月料金改定直前）
- フォーマット: Zenn（技術ブログ）

## ターゲットキーワード
- プロンプトキャッシュ 比較
- AI API コスト最適化
- Claude Opus 5.5 キャッシュ
- Gemini 4 Carbon コンテキストキャッシュ
- DeepSeek V4 Flash キャッシュ

## タイトル候補
1. 「プロンプトキャッシュ徹底比較2026冬 — Claude × Gemini × DeepSeek、どれが一番お得か」
2. 「3大AIのキャッシュ戦略を比較したら、選び方を間違えると逆ざやだった話」
3. 「2027年問題目前：AIプロンプトキャッシュの損益分岐点を全解剖」

## 構成案

1. **はじめに（読者の課題）** — AI APIコストが膨らんでいる、キャッシュを使っているのに思ったより効かない ← この記事で各社のしくみと選び方を解説
2. **3社のキャッシュメカニズム概要**
   - Claude（Anthropic）: 明示的cache_control、5分デフォルトTTL、書き込みプレミアム
   - Gemini（Google）: 暗黙的（自動）＋明示的、2027年1月12日以降書き込み課金化
   - DeepSeek: 明示的、98%割引＋オフピーク半額
3. **コスト比較の実測シミュレーション**
   - ケース1: 短いセッション（15分以内）→ DeepSeek有利
   - ケース2: 長時間コードアシスト（1時間超）→ Claude、TTL延長で逆転
   - ケース3: バッチ推論・高スループット → Gemini暗黙キャッシュ有利
   - ケース4: Coffee Break Problem（断続利用）→ 各社の影響度比較
4. **深掘り：各社の損益分岐点**
   - Claude 5分TTL vs 1時間TTLの選択
   - Geminiの暗黙キャッシュ無料が2027年1月で終わるインパクト
   - DeepSeekのオフピーク戦略の実質価値
5. **New Relic実例：71%コスト削減の5施策**
   - クロスアカウント呼び出しの無効化
   - TTL 5分→1時間
   - キャッシュ全ユーザー一律適用
   - ソフトデフォルトモデルのミッドティア化
   - Tool Search対応
6. **実践ガイド：キャッシュを最大活用する3原則**
   - ① 連続実行・中断の最小化（timing-checkフック）
   - ② 繰り返しパターンのスキル化
   - ③ Bashより専用ツール
7. **まとめと2027年への展望**

## 検証済み出典
- [Zenn/studist: Claude Code prompt cache cost analysis](https://zenn.dev/studist/articles/claude-code-prompt-cache-cost-analysis) — 76分中断で7.5倍コスト増、対策3原則、timing-checkフック
- [New Relic: How we cut Claude Code costs by 71%](https://newrelic.com/blog/observability/how-we-cut-claude-code-costs-by-71-with-opentelemetry-and-newrelic) — 5施策詳細、OTel計測
- [Requesty: Claude's 5-minute timer is 23% of your coding bill](https://www.requesty.ai/blog/claude-5-minute-prompt-cache) — Coffee Break Problem 15.2%
- Anthropic 料金表（2026-12-27版）: Opus 5.5 $4/MTok入力、キャッシュリード$0.20/MTok（5%）、書き込み $5/MTok（1.25× 5分TTL）/ $8/MTok（2× 1時間TTL）
- Google AI (Gemini) 料金表（2026-12-28確認）: Gemini 4 Carbon $4/MTok入力、キャッシュリード$0.20/MTok（5%）、2027/1/12以降書き込み1.25×課金
- DeepSeek 料金表（2026-12-28確認）: V4 Flash $0.15/MTok入力、キャッシュヒット$0.003/MTok（2%）＋オフピーク半額

## CMS・公開経路
地の文 / Zenn。この企画書をもとに本稿（article-seed.md）を作成する。