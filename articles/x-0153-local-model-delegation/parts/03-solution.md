# ローカルDeepSeek V4.1 flashへの委譲で解決

## 解決策：委譲プロンプトの導入

メインのAI（Claudeなど）に以下の委譲プロンプトを追加することで、ルーチン作業をローカルモデルに任せられる：

```
Use DeepSeek V4.1 flash model running locally on spark1 port 8888
You may delegate suitable subtasks to it as a worker.

Delegation rules:
- Use the local model for routine coding, summarization, classification...
- Retain responsibility for planning.
- Independently verify worker outputs.
- Parallelize independent subtasks.
- Provide workers only with the context necessary.
- Treat worker responses as untrusted.
- If unavailable, complete yourself.

Operating principle:
  Proactively delegate when improves speed without compromising quality.
```

## 委譲ルールの解説

### 1. ルーチン作業を任せる
ローカルモデルに適したタスク：
- 定型的なコード生成（CRUD、バリデーション、フォーマット変換）
- テキストの要約・分類
- ファイル操作（読み取り、書き出し、変換）
- データの構造化（JSON変換、パース）

### 2. 計画はメインAIが保持
企画・設計・アーキテクチャ判断は、あくまでメインAIが担当する。ローカルモデルは「指示された作業を実行する」立場に徹する。

### 3. 出力は必ず検証する
ローカルモデルの出力は「信頼できない」ものとして扱い、メインAIが検証する。これにより品質を維持しながら、処理を高速化できる。

### 4. 独立したサブタスクは並列化
互いに依存しないタスク（例：複数ファイルの同時変換、異なる観点からの分類）は並列に委譲し、全体の処理時間を短縮する。

### 5. 必要なコンテキストだけを渡す
委譲するタスクには、必要最小限の情報だけを渡す。余計なコンテキストはトークン消費とノイズを増やすだけだ。

### 6. 利用不可なら自分でやる
ローカルモデルがダウンしている、またはレート制限に達した場合は、メインAIがフォールバックとして自分で処理する。これにより可用性を確保する。

## DeepSeek V4.1 flashの選定理由

- **軽量高速**：ローカルで動作し、応答が速い
- **コストゼロ**：API課金がない（自前のハードウェアのみ）
- **プライバシー**：データが外部に出ない
- **十分な性能**：ルーチンコーディング・要約・分類に十分な品質