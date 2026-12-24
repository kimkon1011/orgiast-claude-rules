# Decision Records

過去の判断を絶対視せず、前提を確認する。前提が成立していれば議論を繰り返さず、変化時は旧記録を残して新しいDecisionから`supersedes:`で結ぶ。

金さんへの質問・確認の再発防止は、アーキテクチャ用の DEC-xxxx とは別に [kim-decision-ledger.md](kim-decision-ledger.md)（正本: `config/kim-decision-ledger.json`）を使う。質問を出す前に必ず照合する。

| ID | 日付 | status | 一行要約 |
|---|---|---|---|
| [DEC-0001](DEC-0001-adopt-commander-protocols.md) | 2026-09-17 | ACTIVE | 司令塔型プロトコルは未導入4要素だけを既存体系へ追加する |
| [DEC-0002](DEC-0002-r640-linux-guacamole.md) | 2026-10-15 | ACTIVE | 社員用リモート環境を Windows デスクトップ20台から R640 Linux + Guacamole へ集約する |
| [DEC-0003](DEC-0003-memoryserve-split.md) | 2026-10-15 | ACTIVE | memory 配信口を keyserve から分離し、認証を /api/keys へ委譲する |
| [DEC-0004](DEC-0004-warehouse-feedback-shared-form.md) | 2026-10-15 | ACTIVE | 倉庫アプリの不具合・要望は中継 secret 不要の方式B（共通フォームへのリンク）で通知を届ける |
| [DEC-0005](DEC-0005-deadline-ledger.md) | 2026-11-03 | ACTIVE | 期限のある義務はスプレッドシートの期限台帳＋夜間自動検出＋毎朝追跡＋kim-inbox 期限レーンで届ける（カレンダーのみ・外部SaaSは不採用） |
