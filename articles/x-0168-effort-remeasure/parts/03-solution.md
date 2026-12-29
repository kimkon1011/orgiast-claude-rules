# 解決：重い作業の前に/effortを1回打つ

## 5.6でのeffort再設定の習慣

### 基本ルール：Shift+↑↓でその場変更

Claude Codeでは、`/effort` コマンドか `Shift+↑↓` でその場でeffortを変更できる。

```
/effort low    → コスト最小、日常作業向け
/effort medium → 標準、ブース設計など
/effort high   → 正確性重視、バグ修正など
/effort max    → 高度な創造的タスク
```

### 推奨設定

| 作業内容 | effort | 理由 |
|---------|-------|------|
| 日常の資料作成 | low | コスト最小、品質十分 |
| ブース3D設計 | medium→high | 重い修正の前に確認 |
| 図面修正 | medium→high | 正確性が必要 |
| スケッチ・ラフ案 | low | 試行錯誤が主 |
| バグ修正（既存コード） | high | 正確な理解が必要 |
| 放置して考えさせる | max | 高度な創造的タスクのみ |

### 3D・重い修正・Sonnet利用の前に

特に以下のケースでは、作業前に `/effort` を1回打って現在の設定を確認する：

1. **ブース3Dや図面修正**：高精度が必要ならhigh、ラフならlow
2. **Sonnet利用**：SonnetはOpusより安いが、effortをlowにすればさらに節約
3. **バッチ処理**：複数ファイルの一括処理はlowで十分なことが多い

### autocompactの設定

5.6でautocompactを無効化するには：
```
/settings → autocompact: off
```
または設定ファイルで直接指定する。