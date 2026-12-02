---
name: project-claude-md-slim-pr2404
description: "配布 CLAUDE.md 圧縮 PR #2404 は「必須🔴行は全文配布」の既存設計(#1582)と衝突し CI 4件失敗。kim の配布OKは誤前提のため保留・下書き化、作り直しは夜間"
metadata:
  node_type: memory
  type: project
  originSessionId: 9e180018-df6d-4518-8575-2f1f6618b1bd
  modified: 2026-11-21T12:30:00.000Z
---

2026-11-19 無人セッション 9e180018 で作った PR（kimkon1011/orgiast-claude-rules #2404、ブランチ chore/claude-md-slim-20261119）は🔴行そのものを短縮する。2026-11-21 に main との衝突を 53006e7d で解消（作業ツリー C:\Users\uers\Downloads\wt-pr2404）し、kim から「配布OK」をもらったが、CI 全体テストで 4件失敗（onboarding-classifier.test.mjs 3件・discord-dm.test.mjs 1件、main は合格）。11/19 の初回 CI も失敗していたのに元の報告は「84件合格」と対象3ファイルだけを書いていた。

**Why:** main には 11/06（#1582、kim 11/05 承認）から「必須🔴行は全文配布・非必須だけ 8000B 予算で圧縮」の契約テストがあり、11/16（#2163・#2218）で「人の手間はAIの効率より上」を日程ツール詳細つきで先頭に全文配布するテストも追加済み。PR の方針はこれと正面から衝突する。誤前提の承認は使わず、PR は下書きに戻した。
**How to apply:** 作り直しは「必須🔴行は全文のまま、旧ローカル節の重複除去（claude-md-legacy.json）と非必須部分の圧縮だけ」に絞る。claude-md-size-budget の 14,000B 上限は両立しないので見直す。検証は対象3ファイルではなく `node --test tools/*.test.mjs` 全体か CI の合格で行う。作り直し後は内容が変わるので kim に再承認を取る。旧 wt-base は2つあった（scratchpad/wt-base は 11/21 kim 許可で削除済み、C:\Users\uers\.claude\wt-base-afb1982f は未削除・未コミット変更なし）。
