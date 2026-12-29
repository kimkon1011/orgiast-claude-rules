# PR #2520 Follow-up Cross-check (2026-12-01)

## 確認内容
PR #2520（docs(onboarding): bash-delegation 閾値の記述を 2000 字に合わせる）の後続横断確認。同じ「6000字超→2000字超」変更が漏れている箇所がないか確認。

## 結果

| ファイル | 状態 | 備考 |
|---------|------|------|
| ONBOARDING.md:1395 | ✅ 2000字超に更新済み | 正しく反映 |
| docs/specs/claude-only-hard-guard-spec.md:43 | ❌ **6000字超のまま** | 仕様文書の更新漏れ。推奨: "2000字超"に訂正 |
| wt/fix-grok-billing-classify/docs/specs/claude-only-hard-guard-spec.md:43 | ❌ 同じく6000字超のまま | worktreeコピー、merge時に取り込まれる |

## 関連TODO
- 残るTODO 19件中、item #12（本確認）完了。
- item #19 X-0033 も実装済み・全PC標準化済みで事実上done。
- 他のTODOはC0040関連（items #3/#5/#7/#11/#17）が未着手。