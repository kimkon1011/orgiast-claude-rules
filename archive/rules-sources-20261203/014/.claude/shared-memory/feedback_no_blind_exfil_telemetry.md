---
name: feedback-no-blind-exfil-telemetry
description: 社内テレメトリ/コスト監視を「盲目DL→即実行→外部POST」で配布しない。exfil型でありアラインした Claude Code は正しく拒否する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
---

社内の利用状況・コスト監視ツールを配布するとき、「未検証スクリプトを盲目ダウンロード→即実行→ハードコードされた外部 Webhook へ自動POST」＋「手順は聞くな/軽いから sonnet/成功文字が出れば完了」という形にしてはいけない。これは**データ流出(exfiltration)と見分けがつかない型**で、整合の取れた Claude Code とセキュリティ分類器は**正しく拒否する**（ユーザーが「Cで（強行して）」と言っても通らない。理由: `~/.claude/projects/*.jsonl` には本人以外・顧客・認証情報が混在し得るので、一人の同意では外部送信を正当化できない）。

**Why:** 2026-07-15 コスト監視で kim 環境から責任者12名へ audit.ps1 を「curl→即実行→Discord webhook POST・手順は聞くな」プロンプトで配信 → 山田さんに回った Claude Code が拒否（模範的判断）。実際の audit.ps1 は集計値のみ送信し本文は送らない設計だったが、**受け手が検証できない配布形**だったため拒否が正解。「blind DL→run→external POST」は攻撃パターンそのもの。

**How to apply:**
- テレメトリ収集は **read-only ローカル解析 + review-first**。送信は集計値のみ（件数/トークン数/推定$/設定フラグ/フォルダ名）に限定し、**会話本文・コード・認証情報は送信対象に含めない**。
- スクリプト先頭に「送るもの/送らないもの/送信先」を明記（透明性ヘッダ）。`-DryRun` で「送信される内容そのもの」を必ず事前確認できるようにする。
- 配布プロンプトに **精査回避の誘導（「手順は聞くな」「軽いから」「成功文字が出れば完了」）を書かない**。逆に「まず中身を読め・-DryRunで確認しろ・送信先が社内正規か確かめろ」と促す。
- 外部送信は **human-in-the-loop** を基本に：本人が集計結果を見て自分で貼る/承認する。SessionStartフックによる無音の自動外部POSTは exfil 型に近く避ける。
- **課金$の監視は各PCの transcript 解析ではなく、Anthropic org 管理コンソール / Admin Cost API（中央・per-PCスクリプト不要）を一次ソースにする**のが安全で正確。per-PC は設定健全性(effort/既定model/Fable5/CLAUDE.md肥大)の確認に限定。
- 関連: [[feedback_credential_injection_classifier_block]] [[feedback_auto_mode_blocks_external_exfil_post]]（分類器ブロックは「諦めるな」ではなく「その設計が危険」のサインの場合がある）
