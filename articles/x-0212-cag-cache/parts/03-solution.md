# 解決：CAGの3条件と実装方法

## CAGが有効な3条件

1. **知識ベースが安定している** — 更新頻度がキャッシュTTLより長い（マニュアル・規定・FAQなど）
2. **コンテキストに収まるサイズ** — Claude 200K/Gemini 1M以内。可変部用に20%以上を空ける
3. **類似クエリが反復する** — 一日に同じ資料への質問が複数回発生する

## 実装は驚くほど簡単

### Claudeの場合（数行のコード変更）

```python
system_prompt = [{
    "type": "text",
    "text": STABLE_DOCUMENTS,  # 製品マニュアル全文
    "cache_control": {"type": "ephemeral"}  # ← この1行を追加するだけ
}]
```

`cache_control` を安定資料ブロックに付与するだけで、自動的にキャッシュ管理される。

### Geminiの場合（明示的なTTL設定）

```python
cache = client.caches.create(
    model="gemini-2.0-flash-001",
    contents=[STABLE_DOCUMENTS],
    ttl_seconds=3600  # 1時間キャッシュ
)
```

### セッション管理の実例

Claude CodeのCLAUDE.mdやプロジェクト設定もCAGの一種。各セッションの先頭に読み込まれ、キャッシュに乗る。毎回の作業指示（可変部）だけが追記される構造だ。