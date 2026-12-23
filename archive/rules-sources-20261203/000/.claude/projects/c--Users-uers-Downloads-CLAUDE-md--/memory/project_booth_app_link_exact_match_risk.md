---
name: project_booth_app_link_exact_match_risk
description: aujust→ブース制作アプリの案件連携は会社名+案件名の完全一致でしか既存行を再利用しない設計。表記ゆれで新規案件IDが誤って作られるリスク
metadata: 
  node_type: memory
  type: project
  originSessionId: 432d0d06-4a52-4804-b10c-6649d712c8c1
  modified: 2026-09-01T17:59:46.970Z
---

`aujust-deploy/src/lib/booth-app-link.ts` の `linkDealToBoothApp()` は、ブース制作アプリの
案件一覧 Sheet(`1mEa2mLEz0fv7RJIjRu9XsdwzJ-J-DcWw_E0Hyl7ll5A`)の既存行を再利用するかどうかを
**B列(クライアント名)+C列(案件名)の完全一致(`===`)**だけで判定する。正規化・fuzzy match は無い。

**Why**: 2026-09-02、booth 側「ファインスチール様=C0041」と aujust 側「ファインスティールエンジニアリング」
(スチール/スティール表記ゆれ)が突合できているかを観測した際に発覚。完全一致設計だと、aujust から
見積/実施計画リンクを作った時に既存の C0041 行を再利用せず**別の新規案件ID**が作られ、重複 Drive
フォルダ・重複実施計画書を招く。実際に別ペア(ファインスティール vs マークスライフ)で 2026-06-15 に
似た構図(名前の近さによる誤結びつけ)が channel_messages 側で起きていた実例あり(コミット `f605464` で
defensive filter 済み、`scripts/investigate-finesteel-markslife.ts` に調査ログが残る)。

**How to apply**: booth 側の案件IDと aujust 側の顧客/案件名がペアで出てくる作業(見積連携・突合調査)を
するときは、この完全一致の弱さを前提に置く。表記ゆれ(スチール/スティール、法人格の有無、「様」等の
敬称)がある顧客では、新規行が誤って作られていないか booth 側シート(案件一覧)を実際に見て確認すること。
直すなら正規化(全角/半角・法人格除去・敬称除去・長音/拗音ゆれ吸収)した fuzzy match への変更が候補だが、
誤って別会社を同一と誤認するリスクとのトレードオフがあるため設計は要検討(未着手)。

関連: [[feedback_same_company_multiple_contacts_not_duplicate]] — 同じ「ファインスティール」表記揺れ調査で、
customers 側の3件重複は**実は表記ゆれではなく別人3名**だったと判明した実例。表記ゆれ疑いは必ず実データで
裏を取ること(重複だと決めつけない)。
