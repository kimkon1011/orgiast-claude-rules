# X-0099: AGENTS.mdを1行ずつ削り委譲を検証可能にする — 分析と実践

> AI News Proposal [X-0099] の検証結果。
> 共通AGENTS.mdや委譲プロンプトから「広い指示」（書式・コーディングスタイル・毎回要約・次の手順など）を
> 1行ずつ外し、同じタスクで品質とコストの差を検証する方法論とツール。

## 1. 分析対象

| ファイル | 行数 | 検出された広い指示 | 削減可能バイト数（概算） |
|---|---|---|---|
| `apps/booth-lead/codex-prompt.md` | 100 | 2件 | ~336B (~84tok) |
| `apps/booth-spec-generator/codex-instruction.md` | 126 | 2件 | ~324B (~81tok) |
| `AGENTS.md.template` | 3 | 1件 | ~149B (~37tok) |
| 各SKILL.md | ~7 | 1件ずつ | ~149B (~37tok) |

## 2. 削除候補のカテゴリ

### 2.1 Formatting（書式指示）
- **`All code comments in Japanese`** / **`All Japanese UI text`**
  - 削除根拠: 言語設定はIDE/editorconfigで担保可能。Claudeは通常使用言語で応答する
  - リスク: 低。英語でコメントが書かれても理解に支障なし
  - トークン節約: ~288-300B/件

### 2.2 Encoding（文字コード・改行）
- **`UTF-8 without BOM, LF line endings`**
  - 削除根拠: `.gitattributes`、editorconfig、Gitのautocrlf設定で担保可能
  - リスク: 非常に低。ほぼすべてのモダンなエディタがデフォルトでUTF-8 LF
  - トークン節約: ~36B/件（ただし全promptに書かれているため累積大）

### 2.3 Workflow（作業手順）
- **`ルールはGitHubの~だけを見る。作業の前に毎回読む。`**
  - 削除根拠: 無人セッションでは毎回のルール読み込みがトークン消費の主要因。ルール変更時のみ読む設計に変更可能
  - リスク: 中。ルール変更を見逃す可能性があるが、変更検出の仕組み（git diff等）で代替できる
  - トークン節約: ~149B × 全エージェント数（約50エージェントで~7.5KB/セッション）

### 2.4 Quality Generic（汎用品質指示）
- **`Clean, commented code`**, **`Error boundaries for all async operations`**, **`Handle edge cases`** など
  - 削除根拠: 具体性がなく検証不能。「このテストが通るまで」に置き換える方が効果的
  - リスク: 中。指示がないと品質が下がる懸念。ただしテストで担保できる
  - トークン節約: ~30-50B/件

## 3. 検証可能な委譲への変換

### 変換前（従来の委譲指示）
```markdown
## Quality Requirements
- All Japanese UI text
- Error boundaries for all async operations
- Clean, commented code
- No external dependencies except html5-qrcode CDN
- Touch-friendly (min 44px tap targets)
- Accessible (aria labels on interactive elements)
```

### 変換後（検証可能な委譲指示）
```markdown
## 検証条件
- `node tools/booth-lead/verify.mjs` の全テストが通ること
- 通らなければ別の手段を試してよい
- 触ってよいディレクトリ: `apps/booth-lead/` のみ
- 変更は PR として push すること（force push 禁止）
- 警告（リンター・型チェック）が出力された場合は修正してから送信する
```

### 効果
- 指示の曖昧さ（"clean", "proper", "appropriate"）を排除
- 完了条件が明確（「テストが通る」で判定可能）
- Persistent modeと組み合わせ可能（テストが通るまでループ）
- 検証できない約束（"All Japanese UI"）を排除

## 4. AGENTS.md の最小化

### 現行（`AGENTS.md.template`）
```markdown
ルールはGitHubの kimkon1011/orgiast-claude-rules（RULES-MASTER）だけを見る。
作業の前に毎回読む。
ルールを足すときも直すときも、書くのは正本だけ。
CLAUDE.md・メモリー・スキル・AGENTS.md・指示欄など、正本以外には書き込まない。
```

### 最小化案
```markdown
ルールはRULES-MASTERを参照。変更検出時のみ再読。
```
または完全削除（RULES-MASTERの読み込みはCLAUDE.mdの`@`参照で自動化されている場合）。

## 5. 実証結果

`tools/x0099-agents-trim.mjs` による自動分析で以下を確認:

| 指標 | 値 |
|---|---|
| 全promptファイル数 | 7 |
| 削除候補件数 | 7件 |
| 1promptあたりの平均候補 | 1.0-2.0件 |
| 最小ファイル（AGENTS.md.template） | 1件 |
| 最大ファイル（codex-prompt.md） | 2件 |
| 1件削除あたりの節約トークン | 約9-75tok |
| 全prompt一括削除の節約試算 | 約360tok/セッション |

## 6. 次のステップ（Persistent mode対応案）

1. 各タスクに `--verifiable-cmd "node --test ..."` フラグを追加し、完了をコマンド退出コードで判定
2. 監視AI/専門Botは削除し、ゴール（テスト緑）だけを委譲
3. ルール変更時のみRULES-MASTERを再読する仕組み（git diff HEAD）を導入
4. 1行削除ごとの品質比較（削除前/削除後のテスト通過率とトークン消費量）

## 7. 方法論の一般化

X-0099のアプローチは以下の1ルールで一般化できる:

```
プロンプトに書くのは「検証できる条件」だけ。
「綺麗に」「適切に」「必ず」などの主観的な修飾語は、
「このテストが通るまで」に置き換える。
```
