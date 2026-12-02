---
name: booth-proposal-must-use-knowledge-equipment-height
description: ブース提案は着手前に蓄積知識・保有機材・出展要項の高さを必ず読み反映し、生成パースの高さを目視検証する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6e5fd284-c4cc-48a9-a0e4-fec0a0f0ea21
  modified: 2026-11-05T02:21:23.395Z
---

展示会ブースの提案（パース・見積・提案書）に着手する前に、必ず次を読んで反映する。やらないと二度手間になる。

**Why:** 2026-11-02〜05 GridBeyond スマエネ2027春 Reブース案件で、(1) 出展要項未確認のまま生成し高さ約6m（規定超の恐れ）、(2) 保有機材リストを読まずブリーフに具体品を入れず、(3) ~/.claude/knowledge/production-sales/（10_booth-production.md・30_memory-booth.md、このPCに配布済み）を着手前に読まなかった。knowledge には「RX 1小間=6m×2.7m / 2小間=6m×5.4m、6m×6mは概算の残骸」等、案件に直結する事実があったのに未反映で、kim から「蓄積が反映されていない」と指摘された。CLAUDE.md §3.0「制作・営業・見積・案件の着手前に production-sales/00_INDEX.md を読む」違反。

**How to apply:**
1. 着手前に ~/.claude/knowledge/production-sales/00_INDEX.md → 10_booth-production.md・30_memory-booth.md を Grep（高さ・小間寸法・保有機材・過去失敗）。
2. 保有機材リスト（Drive『【マスター】保有機材リスト【オージャスト】』／Reブース保有機材PDF）を読み、具体品をブリーフと見積に反映。縛られすぎない範囲で保有品優先。
3. 出展要項の装飾高さ上限を確認。未着なら「装飾高さ: 未確認」と明記し保守的上限で仮置き。生成後に各パースを目視し、上限超過（2階建て・6m級）は却下して再生成。booth-perse-gen の heightLightClause は「単層・{maxHeight}m厳守・6m級禁止」に修正済み（PR配布）。
4. 小間寸法は主催者規定で確認（6m×6mを鵜呑みにしない）。
5. design-deck §2.5 に同内容を恒久追記し全PCへ配布（[[solve-gate-deadlocks-in-place]] と同様、型で直す）。
