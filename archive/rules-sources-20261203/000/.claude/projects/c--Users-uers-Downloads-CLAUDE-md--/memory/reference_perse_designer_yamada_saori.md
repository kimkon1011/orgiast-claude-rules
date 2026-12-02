---
name: reference-perse-designer-yamada-saori
description: 「パースは山田さんに依頼」の山田さん＝山田さおり（沙織・合同会社R design）。Discord s.yamada.1021 / user_id 1382621893105942589。discord-dm.mjs では名前解決できないので MCP send_dm を使う
metadata:
  node_type: memory
  type: reference
  originSessionId: edb4d88d-c037-41c4-81e0-321624c111b9
  modified: 2026-10-27T09:20:25.212Z
---

- 展示会ブースの提案パースを外注する相手は **山田さおり様**（山田沙織・合同会社R design・kappamaru1021@gmail.com）。営業の山田豪さん、広報の山田千絵美さんとは別人。
- 連絡手段は Discord（username `s.yamada.1021`、user_id `1382621893105942589`）。メールで依頼すると「Discord ではなくメールなのは初めて」と戸惑われた（2026-07-23）。
- `tools/discord-dm.mjs` は「山田沙織」「s.yamada.1021」「メールアドレス」のどれでも RECIPIENT_UNRESOLVED になった（2026-10-27 実測）。Discord MCP の `search_members query="s.yamada"` で ID が取れるので、`send_dm` に user_id を渡して送る。
- 依頼は Discord チャンネル「山田さん（デザイナー）×オージャスト」（channel 1384031978344415283）に `<@1382621893105942589>` のメンションを付けて投稿する。DM ではない。
- 料金（2026-07-07 に本人が提示した、kim と取り決めた表。案件管理表のシート2 H1 にもある）: 36㎡以下は提案パース ¥20,000、修正 ¥10,000/回、1案追加 ¥10,000、受注後の制作納品 ¥40,000。37㎡以上は 9㎡ ごとに +20%。修正は全体で3回まで。週末は稼働しないので、期日は平日に置く。
- 依頼文は Growi「オージャストオリジナルブース【Re:ブース】」の「クリエイター依頼作業手順」テンプレート（cache part03.txt 11410行付近）を使う。提案パースの費用は 20,000 円、受注後は追加で 40,000 円。
- 依頼前に、デザイナー様案件管理表（1wSC43hPKE1B7MLSBs0RdGOnA27aZkk4lRLdX1wvvkMY・シート「デザイナー様用」）に行を追加する。

**How to apply:** 「パースは山田さんに依頼」と言われたら、宛先を確認し直さずにこの memory の内容で準備する。
