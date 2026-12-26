# アクション：今すぐ始める3ステップ

## Step 1: Claude Codeでeffort Lowを試す

既存のClaude Codeセッションで、以下のように `--effort` フラグを追加する：

```bash
# 通常の起動（既定はMedium相当）
claude

# effort Lowで起動
claude --effort low

# 特定のタスクだけLowで実行（対話中に切り替え）
# Claude Code内で以下のコマンドを実行
/effort low
```

または、`.claude/settings.json` にデフォルト設定を書く：

```json
{
  "effort": "low"
}
```

## Step 2: モデルをSonnet 5.6に設定する

```bash
# Sonnet 5.6を指定
claude --model sonnet-5-6 --effort low
```

`.claude/settings.json` の場合：

```json
{
  "model": "sonnet-5-6",
  "effort": "low"
}
```

## Step 3: 実務で比較検証する

以下の手順で、自分の環境での効果を測定する：

1. **同じタスクを3回実行**（effort Low / Medium / High）
2. **コストを記録**（`/usage` コマンドで確認可能）
3. **品質を確認**（出力の正確さ・網羅性をチェック）
4. **閾値を決める**（どのタスクはLowでOKか、どこからMediumが必要か）

### チェックリスト

- [ ] Sonnet 5.6 + effort Low でブース提案書を作成し、抜けがないか確認
- [ ] 図面説明の正確さを確認（数値・寸法が正しいか）
- [ ] 進行表の時間割が実現可能か確認
- [ ] Sonnet 5.5 既定とのコスト差を `/usage` で比較
- [ ] 社内のガイドラインに「タスク種別ごとの推奨effort設定」を追加

## コスト試算（月間）

| シナリオ | 月間コスト（推定） | Sonnet 5.5比 |
|----------|:---------------:|:-----------:|
| Sonnet 5.5 既定 | $1,000 | 基準 |
| Sonnet 5.6 既定 | $1,100 | **+10%** |
| **Sonnet 5.6 Low** | **$750** | **-25%** |

月間 $1,000 使っているチームなら、Sonnet 5.6＋effort Lowで **月250ドル（約3.8万円）の削減** が見込める。

## まとめ

Sonnet 5.6とeffort Lowの組み合わせは、「安くて速くて質が高い」という、AIコスト最適化の黄金パターンだ。まずは1タスクで試し、効果を確認してから展開することを推奨する。