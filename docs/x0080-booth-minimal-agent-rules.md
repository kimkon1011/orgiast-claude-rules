# X-0080 展示会ブース提案AIの最小ルール

014の展示会ブース提案では、`config/x0080-booth-minimal-rules.json` を使う。専門Botへの固定委譲、ツール呼び出しごとの監視AI、進展のない自動引き継ぎは使わない。

承認で停止するのは次の5操作だけとする。

1. 見積の社外送信 (`estimate_external_send`)
2. 図面の社外送信 (`drawing_external_send`)
3. 本番公開 (`production_publish`)
4. ファイル削除 (`file_delete`)
5. 契約文面の確定 (`contract_text_finalize`)

調査、下書き、テスト、可逆なローカル編集はこのポリシーの承認対象にしない。`requiredBots` は空、`toolMonitor` と `idleHandoff` は無効である。Claude API、Claudeモデル、Claudeへの自動フォールバックは追加しない。
