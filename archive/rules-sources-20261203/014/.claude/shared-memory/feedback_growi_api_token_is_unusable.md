---
name: feedback-growi-api-token-is-unusable
description: orgiast-manual.com の Growi は API トークン認証が使えない。v1 API(_api/*)がサーバ側で一律403、v3 APIはトークンを無視してセッションを要求する。トークンを発行させる依頼は無意味
metadata:
  node_type: memory
  type: feedback
---

**Growi(orgiast-manual.com / GROWI v13.9.1「オージャストWiki」)に API トークンで繋ぐ経路は存在しない。**
2026-09-01 に kim へトークンを発行してもらったが、**どの方式でも通らなかった**。

**Why:** 実測結果（トークンあり/なし・ブラウザUA・各種ヘッダで総当たり）
| 経路 | 結果 |
|---|---|
| `/_api/pages.list?access_token=` (v1) | **403 Forbidden** |
| `/_api/<存在しないpath>` (v1) | **403 Forbidden**（＝トークンと無関係にv1経路ごと遮断） |
| `/_api/v3/pages/list` + `access_token=` / `Bearer` / `x-access-token` | **302 → /login**（＝トークンを完全に無視） |
| `/_api/v3/healthcheck`, `/_api/v3/statistics/user` | **200（認証不要の公開エンドポイント）** |
| `GET /login` | 200（セッションログインの口は開いている） |
| `POST /login`（CSRFなし） | 403（csurf の正常な挙動） |

- **`statistics/user` が 200 を返すのを「トークンが効いた」と誤読しないこと。** トークン無しでも同じ 200 が返る公開エンドポイント。
  認証の成否は**トークンを外した同じリクエスト**と比較して判定する
- ブラウザ UA でも 403 は解けない（UA ベースの WAF ではない）
- v1 だけが遮断され v3 は生きている＝**誰かが意図的に旧 API を止めた設定**。
  変更するにはサーバ側に入る必要があるが [[reference-growi-server-ownership]] のとおり依頼先が無い

**How to apply:**
- **Growi へ自動アクセスするなら、残る手段はセッションログインのみ**
  （`GET /login` で CSRF トークンと Cookie を取得 → `POST /login` に ID/パスワード + CSRF → 以後 v3 API）。
  これは API トークンでは代替できず、**Growi の ID とパスワードそのもの**が要る
- したがって「Growi の API トークンを発行してください」という依頼は**出してはいけない**（発行させても使えない）
- 発行済みトークンは `~/.claude/growi.env` に保管（現状は使い道なし）

関連: [[reference-growi-server-ownership]] [[project-growi-manual-cli]] [[feedback-growi-export-rule]]
