---
name: feedback-delegated-llm-fabricates-citations
description: 委譲先LLM(Gemini等)が返す「根拠URL」は実在確認するまで採用しない。数字は概ね合っていてもURLだけ捏造される
metadata:
  node_type: memory
  type: feedback
  count: 2
---

安いAI／無料枠のLLMへ調査を委譲したとき、返ってきた**根拠URLを引用元として採用してはいけない**。必ず WebFetch で実在と掲載内容を確認してから、数字を成果物（原価表・見積・報告書）に入れる。

**Why**: 2026-09-04、C0039（医療法人阡周会様 病院の外壁イルミネーション装飾・施工依頼）の高所作業車の積算を Gemini(`gemini-3.1-pro-preview`) に調べさせた。返ってきた回答は**もっともらしく、価格も後から検証したら概ね正しかった**（アクティオ 9.9m の 57,200円/日 は実在した）。しかし**提示された根拠URL 2本は両方とも 404**（`aktio.co.jp/service/procedure/individual/price/` と `nipporen.co.jp/car/car_c00090.html`）。正しいURLは別パス（`aktio.co.jp/guide/rental_form/no_code/price_list/`）だった。**「価格が合っている」ことと「URLが実在する」ことは独立に外れる**。URLだけ見て裏が取れたと錯覚すると、検証したつもりで捏造を成果物に通してしまう。

**How to apply**:
- 委譲先の回答に URL が付いていたら、**採用する数字が乗っているURLは全部 WebFetch する**。404 や別内容なら、その数字は「未検証」として扱う（数字ごと捨てなくてよいが、自分で一次ソースを取り直す）
- 一次ソースの取り直しは **WebSearch → 実URLを取得 → WebFetch で掲載額を引用**の順。検索結果のスニペットの数字も一次確認まではメモ扱い
- 顧客見積・原価表・kim への判断材料に入れる数字は、**掲載ページを自分で開いて引用できた分だけ**にする
- 委譲は無駄ではない。今回も「オペレーター付き専門業者が大阪に実在する」という**方向性の発見**は Gemini 経由が最短だった。**方向づけは委譲、確定は自分で一次確認**が正しい分担
- 関連: [[feedback_verify_model_facts_against_official]] [[feedback_no_hallucination_business_data]] [[project_gemini_cli_integration]] [[feedback_free_search_before_metered]]
