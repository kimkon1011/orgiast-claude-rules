---
name: project_keyserve_enrollment_gap
description: 新規PCが keyserve に登録できない三重の欠陥と enroll トークン運用。2026-09-14 にステートレス enroll（サーバPR #3＋クライアントPR #387）が本番稼働・1行復帰を実測済み
metadata: 
  node_type: memory
  type: project
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-09-13T15:43:00.888Z
---

「導入完了なのに fleet-sheet.env / kimi-api.env が届かず台帳に出ない」（作業用999・2026-09-03 と 09-10、nishi-PC・2026-09-01）の真因。

## 現状（2026-09-14 実測・ここが最新）
- **enroll は本番稼働済み（2026-09-14）**: keyserve PR #3（`POST /api/enroll`・ステートレス署名トークン `ORG1.<pcId>.<exp>.<sig>`）をマージ→`vercel --prod`、クライアント PR #387（秘密解決 primary → enroll → legacy の3段・受領後の primary 自己昇格・`tools/keyserve-enroll.mjs`）をマージ。実測: 実トークン発行 → 隔離 ORGIAST_HOME で1行受領 `{"authVia":"enroll","status":200}` → 自己昇格で enroll.env 削除 → primary/200/12ファイル・既存PC無影響。**下の「手作業4つ」「enroll-secret.mjs 未実装」は解消済みの過去情報**。
- **`tools/enroll-secret.mjs` は存在しない**（→ `tools/keyserve-enroll.mjs` として別形で実装済み）。下の「修正設計」の Codex A / B は**未実装のまま**。
  `~/.claude/next-actions.md` に残る「`enroll-secret.mjs generate` を実行」は**動かない TODO**なので真に受けない。
- 実際の enroll は**手順4つの手作業**で回した（nishi-PC・2026-09-01、所要10分）:
  ① `vercel env add ORGIAST_ENROLL_SECRETS production`（stdin 渡し）② `vercel --prod --yes` で再デプロイ
  ③ 対象PCで `keyserve.env` に書いて `onboarding-sync.mjs --force` を1回 ④受領確認後に `vercel env rm` + 再デプロイ。
  **③の直後に keyserve が primary 入り `keyserve.env` を返すので、enroll トークンは自動で primary に置き換わる**（自己昇格）。
  ②④の再デプロイを飛ばすと env が反映されない（Vercel は env 変更だけでは有効化されない）。
- **Phase D（締め出しの検知）は main にマージ済み**（PR #379・2026-09-12）:
  `tools/keyserve-rotation-gate.mjs`（全PCが primary 認証になるまで legacy 削除を拒否・fail-open なし）/
  各PCが毎晩 authVia を台帳へ報告 / 48h 鍵未受領の自己通報。**legacy を消す前に必ずこのゲートを通す**。

## 三重の欠陥（2026-09-11 実測・背景）
1. **配布**: 公開1行コマンドは `-Webhook` を渡さない。クライアントの秘密解決は `keyserve.env`(primary) → `cost-reporter.env` の webhook(legacy) の2段だけ。**新規PCは秘密ゼロ → 401 → 何も届かない。**
2. **検査**: ラベルだけの cost-reporter.env でも manifest が OK 判定。401 の警告も webhook 経由で送れず沈黙。
3. **サーバ**: `api/keys.js` の primary / LEGACY / ENROLL 照合は健全。だが ENROLL を足す運用ツールが無く手作業だった（現在も同じ）。

## 修正設計（未着手・やるなら次）
- keyserve 側 `tools/enroll-secret.mjs`（generate / add --deploy / probe / remove）。秘密値は表示せず SHA-256 先頭10桁だけ出す。
- client 側: 秘密解決を primary → enroll(`~/.claude/enroll.env`) → legacy にし、`keyserve.env` 受領直後に enroll.env を削除。
  `install-orgiast.ps1 -EnrollToken` で新PCは1行で完結（= enroll を既存インストーラに合流させる）。
- 正本の仕様書: リポジトリの `docs/keyserve-lockout-prevention-spec.md`（A/B/C と、却下した GitHub org 認証案の理由つき）。

## 鉄則
- ローテーションは ①配布 → ②全PC受領確認 → ③legacy 停止 の順（[[feedback_secret_rotation_needs_client_refresh]]）。
  **②は目視ではなく `keyserve-rotation-gate.mjs` で機械判定する**。起動していなかったPCが取り残されるのが唯一の事故経路。
- **GitHub org 所属での認証は採用しない**（2026-09-12 実測で却下）。`install-orgiast.ps1` は git/node しか入れず、
  リポ取得は公開 ZIP なのでメンバーPCに `gh` も GitHub 認証も無い。採用すると全PCに `gh auth login` が増えて手数が**増える**。
- 「ファイルが存在する」は検査にならない。中身（`KEY=値`）を見る。
- 秘密を扱う使い捨てスクリプトを手打ちしない。再利用ツールにして値を出さない設計にする。

関連: [[project_orgiast_keyserve]] [[project_distribution_redesign]] [[project_fleet_pc_reconciliation]]
[[feedback_secret_rotation_needs_client_refresh]] [[feedback_distribution_reaches_which_repo]]
