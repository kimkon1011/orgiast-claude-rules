---
name: feedback-external-knowledge-intake-two-axes
description: 外部知見（オフ会資料・オープンチャット共有・ニュース・他社ルール）の取り込み判定は「安全/手順」と「コスパ/価値創出」の2軸を必ず両方出す。B軸が空の報告は未完了（kim 2026-09-17）
metadata: 
  node_type: memory
  type: feedback
  count: 2
  status: PROMOTED
  critical: true
  promoted_to: 全入口へ昇格 — orgiast-claude-rules protocols/INTAKE-TWO-AXES.md + rules-sync/share-knowledge skill + ai-news-triage/line-digest プロンプト（PR #431）に加え、UserPromptSubmit hook `intake-two-axes-hook.mjs` を `register-hooks.mjs` 経由で全PCへ正規登録しチャット経由も強制（PR #551・2026-09-25 merge）。※2026-09-20 の「settings.json へ登録済み」は実ファイルが無い stale 登録で毎プロンプト ENOENT の無音死だったため、#551 で実体を作り register-hooks の migrate で正規パスへ収束させた
  promoted_at: 2026-09-25
  originSessionId: 2a4b3999-f523-4b8a-9527-c3c2c957032c
  modified: 2026-09-24T18:01:18.065Z
---

2026-09-17、AI廃人部 ふみちゃんの司令塔AI-OS資料を取り込む際、**安全・手順系**（学び台帳/DEC/母数照合/HANDOFF）だけ抽出し、**コスパ・価値創出系**（横断全文検索の文書庫＝本丸、自動ロード層の上限と掃除、委譲しない条件、子セッションのモデル選択、Substack発信）を落とした。kim 指摘「保守的な話だけ抽出してなくない？ ユーザーのコストパフォーマンスを上げる話を省いてないか」→「過去のオープンチャット共有も同じ見落としの可能性があるので再チェック。今後は指摘せずとも漏らさない」。

2026-09-20、同じ出典（AI廃人部）から再取り込みし、今度はB軸（コスパ・価値創出）を全件抽出してルール・memory・hookへ反映した。

**Why:** 監督ルールが「再発防止・検証・安全」を強く要求するため、外部資料を読む時もその軸のフィルタで抜き出しがちになる。だが kim の最上位原則は「ユーザーの手間＝最上位コスト」「費用対効果ファースト」で、外部知見の価値の大半はコスト削減・速度・売上側にある。片軸の抽出は「組み込み完了」と報告しても半分しか届いていない。

**How to apply:**
- 外部知見を取り込む報告は必ず **2軸の表** で出す。A 軸=安全・手順・再発防止、B 軸=コスト削減・速度・自動ロード量・人手削減・売上/発信。**B 軸が空欄なら未完了**として自分で埋め直す
- 「既存と重複」と判定した項目も B 軸で再確認する（思想が既存でも、実装が無い＝コストが払われ続けている場合がある）
- 資料の著者が「本丸」「宝」と呼んでいるものが自分の抽出に入っていなければ、抽出が偏っている合図
- 過去に取り込み済みの共有（LINE オープンチャット取込 `docs/line-openchat-ingest.md`、ai-news-triage、rules-sync merge）も同じ偏りの可能性 → 2軸で再監査する（2026-09-17 時点で未実施・次セッション候補）
- 機械側: 取り込みの入口（rules-sync merge / ai-news-triage / line-openchat-ingest の判定基準）に B 軸の設問を入れる → [[project-commander-protocols-adoption]] の COMMANDER-03 で実装
