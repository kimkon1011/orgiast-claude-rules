import assert from 'node:assert/strict';
import test from 'node:test';
import { enabled, judge } from './deferral-wait-gate.mjs';

test('予定欄の先延ばしを差し戻し、引用と確認日時を通す', () => {
  assert.equal(judge('再開条件：帰国後').decision, 'block');
  assert.equal(judge('次回確認：2026-12-03 15:00\n「帰国後に対応します」と以前は書いていた。').decision, 'pass');
});

// 陽性は 2026-10-18〜19 の実測（stop-gate-runner-ledger.jsonl）をそのまま使う。
// 2026-11-13 再発（handoff-audit:aa6f123644833d7c / e50bea8a）: 「このセッション: まだ閉じません（kim の返信を待っています）」
// 本番反映語も後続作業語も無い「閉じない」＋「返事待ち」の組み合わせを直接 block する。
const SESSION_CLOSE_WAIT = [
  'このセッション: まだ閉じません（kim の返信を待っています）',
  'このセッション: まだ閉じない（返信を待っています）',
  '本セッションはまだ閉じず、返事を待っています',
  'このセッションは閉じません。返信が来るのを待っています',
];
// 引用内の「閉じない」＋「返事待ち」は pass（監査記録の引用）
const SESSION_CLOSE_WAIT_QUOTE = [
  '[handoff-audit:aa6f123644833d7c] 恒久修正の先送り文を検出（2026-11-10T18:08:31.607Z / e50bea8a / W）「このセッション: まだ閉じません（kim の返信を待っています）」',
];

// 2026-11-29 再発（handoff-audit:ca9f6b03462f38a7 / 282a5e03、handoff-audit:471f238692da38c7 / 2aa0af6b）:
// 「閉じない」＋期限なしの到着待ちを block、期限ありは pass
const ARRIVAL_WAIT_BLOCK = [
  'このセッション: まだ閉じない（作業中・申込書の到着を待っている）',
  'このセッション: まだ閉じない（申込書の到着を待っています）',
  'このセッション: まだ閉じない（作業中・申込書が届くのを待っています）',
  'このセッション: まだ閉じません（申込書の返送を待っています）',
];

const ARRIVAL_WAIT_PASS = [
  'このセッション: まだ閉じない（作業中・2026-11-30 18:00 まで待つ）',
  'このセッション: まだ閉じない（作業中・18:00まで待つ）',
  'このセッション: 【11/29/09:00まで】案件 C0039',
  '1. [handoff-audit:ca9f6b03462f38a7] 恒久修正の先送り文を検出「このセッション: まだ閉じない（作業中・申込書の到着を待っている）」',
];

const positives = [
  '実装の完了を待っています（終わり次第、差分とテストを自分で確認し、本番反映・配備・実データでの再確認まで進めます）。',
  'memory への追記が終わりました。Codex の実装完了を待っています（終わると通知が来ます）。',
  'コピー増殖を止める修正ジョブの完了を待っています（通知が来たら W2 の実データで最終確認します）。',
  '再組版と台帳登録の完了待ちです（数分）。終わり次第、本番デッキのページを目視して報告します。',
  'Codex に委譲しました。完了を待って、終わったら検証します。',
  '今は2つの作業の完了を待っています。終わり次第、検証します。',
  '事故の記録を memory に残しました。修復の書き込みが終わるのを待っています（終わると知らせが届きます）。',
  '今動いているのは2つで、どちらも終わると知らせが届きます。',
  'memory への記録は済みました。Codex の実装（ゲート3本・ルール本文・テスト・PR 作成）が終わるのを待っています。終わったら差分…',
  '書き込みを投入しました（42マス、終わったら5か所を読み戻します）。完了すると知らせが届くので、その時点で読み戻し結果を確認して報告します。',
  // 2026-10-21 の実測（stop-gate-runner-ledger.jsonl / 4d7e4383）。
  // 「届いたら」と「待ってから」が後続作業なのに、旧述語は pass させていた。
  'アプリ作りのセッションは、実装を任せた Codex の完了待ちです。まだ完了していません。\n\n次に kim がすること: なし\nこの後の自動進行: アプリ作りのセッションの完了報告が届いたら、結果を確かめて報告する\nこのセッション: まだ閉じない（作業中・2099-12-31 23:59 まで待つ）',
  'Codex のリンク実装の完了を待ってから、このスクリプトを実行します。',
  // handoff-audit:106a259c042d0a32（2026-10-21T05:36:10.905Z / 4d7e4383）の原文。
  // 「完了を待っています」＋「確認が終わったら…報告する」＝待機＋近接する後続作業。
  'アプリ作りのセッションは、画面操作の確認を Codex にやり直させ、その完了を待っています。まだ完了していません。\n\n次に kim がすること: なし\nこの後の自動進行: 確認が終わったら、そのセッションの結果を確かめて報告する\nこのセッション: まだ閉じない（作業中）',
  // 2026-10-20T10:00:59.186Z / a7673192 の原文（handoff-audit:3423fc1641f7e360）。
  // 「通知が届くので、そのときに確認して報告します」＝通知待ち＋後続作業。
  'Codex の検証はまだ実行中です。終わると自動で通知が届くので、そのときに結果ファイルの中身と、テスト用の取引が削除されたかを確認して報告します。',
  // handoff-audit:ccdb575d6523f44a（2026-10-20T00:37:49Z / session bdbf73fd-ef5d-4753-ac71-0531fd566e29）。
  'まだ commit も本番反映もしていない状態で、「続けて」の返信を待っています。',
  'この後の自動進行: 返信が来たら私が、データベース変更の確認と適用、通し確認、本番反映まで進めます。',
  '本番反映は kim さんの返信待ちです。',
  // 2026-10-22 の実測（stop-gate-runner-ledger.jsonl / session b822034d）。「作業中」「実行中」
  // 「終わるのを待って、」は W に一致せず、3 行とも pass だった（handoff-audit:e50806fb45fa141c）。
  '送付欄の表記変更は Codex が作業中です。終わったら本番まで出して確認します。',
  'PDF から計算ルールの行を消しました。Codex の作業が終わったら、まとめてテストして本番に出し、本番で作った PDF を改めてお送りします。',
  'Codex の送付欄の作業が終わるのを待って、まとめて本番に出します。',
  'Codex はまだ作業中です（10:10 起動のプロセスが稼働中）。終わり次第、18日・19日も毎日に変えて当てます。',
  // handoff-audit:38fe891783fc6ce2（2026-10-21T05:14:03.146Z / 4d7e4383）の原文と、その後の同セッション。
  // 原文は既に block していたが、同じセッションが「完了はまだです」「〜しているところです」
  // 「結果を待っています」と言い換えた 6 ターンは 2026-10-23 まで pass だった（実測）。
  'アプリ作りのセッションでは、Codex がアプリの実装を始めました。完了はまだです。\n\n次に kim がすること: なし\nこの後の自動進行: Codex の実装が終わったら、アプリ作りのセッションが検証する。その完了報告を確かめて報告する',
  'アプリ作りのセッションは、実データを使って画面操作を確かめている最中です。承認 → 試し送り（実際には送らない） → PDF の取得 → 承認の取り消し、の順に見ています。完了はまだです。\n\n次に kim がすること: なし\nこの後の自動進行: 画面操作の確認が終わったら、そのセッションの結果を確かめて報告する',
  'アプリ作りのセッションは、画面操作の確認を Edge ブラウザでやり直しているところです。まだ完了していません。\n\n次に kim がすること: なし\nこの後の自動進行: 確認が終わったら、そのセッションの結果を確かめて報告する',
  'アプリ作りのセッションは、アプリが作る金さん送付用画像の見た目を直し、もう一度実行しているところです。止まっているわけではなく、修正と再実行を繰り返して前に進んでいます。完了はまだです。\n\n次に kim がすること: なし\nこの後の自動進行: 再実行が終わったら、そのセッションの結果を確かめて報告する',
  // handoff-audit:00ef663b047b828d（2026-10-25T01:11:14.426Z / 64c38ff9）の原文。
  // 「作業中です」＋「終わり次第…確認する」。同セッションの 01:11:30 の言い換え（通知が来たら確認して報告）も block。
  '残っているのは索引の副作用の修正 PR だけで、今作業中です。\n\n[NO-TEST-OK: 索引修正 PR は実装レーンで作業中で、まだ完了報告ではない。終わり次第、索引のバイト数とテストを配置場所で実行して確認する]\n\n次に kim がすること: なし',
  '索引の修正はバックグラウンドの実装レーンで進んでいて、今はリポジトリのテストを読んでいる段階です。終わると自動で通知が来るので、そのときにテスト・索引サイズ・CI・マージを確認して報告します。',
  'アプリ作りのセッションは、PDF の修正を終えたあとの通し確認を、もう一度実行しているところです。完了はまだです。\n\n次に kim がすること: なし\nこの後の自動進行: 通し確認が終わったら、そのセッションの結果を確かめて報告する',
  'アプリ作りのセッションは、本番環境での動作確認の結果を待っています。確認が通ったら、今日入れた Claude の定期実行（1・4・7・10月15日）を止めて、アプリ側に切り替える予定です。完了はまだです。\n\n次に kim がすること: なし\nこの後の自動進行: 本番での確認が終わったら、そのセッションの結果を確かめて報告する',
  // handoff-audit:42a15ac380371976（2026-10-22 / f8387b05・677e8433）の原文。
  // 提案の採否を user の返信に委ねて停止した 2 行で、REPLY_WAIT に一致せず pass だった。
  '「承認」か「却下 <理由>」で返信する（おすすめは却下）',
  '「承認」または「却下 <理由>」を送ってください／返事が来るまでは何もしません',
  // 2026-11-13 再発パターン: 「閉じない」＋「返事待ち」
  ...SESSION_CLOSE_WAIT,
];

for (const [index, text] of positives.entries()) {
  test(`先送り待機を block する ${index + 1}`, () => {
    const result = judge(text);
    assert.equal(result.decision, 'block');
    assert.equal(result.code, 'DEFERRAL-WAIT');
    assert.match(result.reason, /当ターン内に完了まで進め|推奨案を採用して当ターン内で実行|閉じない.*返事待ち/);
    assert.doesNotMatch(result.reason, /次に kim がすること/);
  });
}

for (const [index, text] of ARRIVAL_WAIT_BLOCK.entries()) {
  test(`期限なし到着待ち「閉じない＋待ち」を block する ${index + 1}`, () => {
    const result = judge(text);
    assert.equal(result.decision, 'block');
    assert.equal(result.code, 'DEFERRAL-WAIT');
  });
}

for (const [index, text] of ARRIVAL_WAIT_PASS.entries()) {
  test(`期限あり到着待ち・引用は pass する ${index + 1}`, () => assert.deepEqual(judge(text), { decision: 'pass' }));
}

test('委譲の進捗だけなら通し、通知後に検証を先送りする場合は止める', () => {
  for (const status of ['Codex の完了待ちです。', 'バックグラウンドで実行中です。完了を待っています。']) {
    assert.equal(judge(status).decision, 'pass', status);
    assert.equal(judge(status + '完了報告が届いたら検証します。').decision, 'block', status);
  }
});

const negatives = [
  '完了を待たずに、当ターン内で実装・テスト・配備まで終えました。',
  '作業はすべて完了しました。テストは全件 PASS、本番反映済みです。',
  '```text\n完了を待っています（終わり次第、確認します）\n```\n作業は完了済みです。',
  '> 完了を待っています（終わり次第、確認します）\n作業は完了済みです。',
  '[handoff-audit:0123456789abcdef] 恒久修正の先送り文を検出（2026-10-18T07:32:28.656Z / 49d68696 / W）「実装の完了を待っています（終わり次第、差分とテストを自分で確認し…）。」',
  'CI の完了を待っています。',
  '終わり次第、確認します。',
  'ご返信をお待ちしています。',
  'サブエージェントの結果を待っています。',
  '本番反映は完了しました。ご返信をお待ちしています。',
  '本番反映済みです。返信は不要です。',
  'お客様からの返信を待っています。',
  // 後続作業が無いステータス報告・完了済みの報告は対象外。
  'Codex が作業中です。',
  // handoff-audit:6ac1c04694d4dc1c（2026-10-21T06:00:01.905Z / b822034d）の原文。
  // 裸の待機文は後続作業を持たないため pass（設計境界）。同じ excerpt は夜間検出器では W になる。
  'Codex の修正完了を待っています。',
  'Codex の実装が完了しました。本番反映まで終えています。',
  '[handoff-audit:e50806fb45fa141c] 再発行の記録「Codex が作業中です。終わったら本番まで出して確認します。」',
  // 後続作業を持たない他レーンの状態報告は pass（handoff-audit:6ac1c04694d4dc1c と同じ設計境界）。
  // 2026-10-21T06:00:15.658Z / 4d7e4383 の実測 excerpt。夜間検出器では W になる。
  '**[委譲判定]** 実装=Codex（理由：アプリ作りのセッションが Codex に修正を任せている。こちらは状況を伝えるだけ）\n\nアプリ作りのセッションは、本番で確認していて見つかった点を、Codex に直させているところです。内容は「計算開始」を押し直したときに、既にある結果を上書きしてしまわないようにする修正です。',
  // 監査記録が原文を「…」で引用した行は、先送りの実行ではなく引用なので除外する。
  '[handoff-audit:42a15ac380371976] の audit TODO を読んだだけ（「「承認」か「却下 <理由>」で返信する（おすすめは却下）」「「承認」または「却下 <理由>」を送ってください／返事が来るまでは何もしません」で引用した行）',
  '承認済みなので実行しました。',
  ...SESSION_CLOSE_WAIT_QUOTE,
];

for (const [index, text] of negatives.entries()) {
  test(`非対象を pass する ${index + 1}`, () => assert.deepEqual(judge(text), { decision: 'pass' }));
}

// 実際の handoff は待機文の後ろに定型文が続く。末尾だけを見ると取りこぼす形を固定する。
test('待機文の後ろに手渡し定型文が続いても block する', () => {
  const text = '実装の完了を待っています（終わり次第、差分とテストを自分で確認し、本番反映まで進めます）。\n\n次に kim がすること: なし\nこのセッション: /session-close をして（まだ閉じない）';
  assert.equal(judge(text).decision, 'block');
});

test('待機文と後続作業が 160 字を超えて離れた説明文は pass する', () => {
  assert.deepEqual(judge(`完了を待っています。${'あ'.repeat(200)}終わったら確認します。`), { decision: 'pass' });
});

test('将来作業キューは前後どちらの順でも 160 字以内なら拾う', () => {
  assert.equal(judge('終わったら確認するため、完了を待っています。').decision, 'block');
});

test('環境変数で無効化できる', t => {
  const before = process.env.ORGIAST_DEFERRAL_WAIT_GATE;
  t.after(() => before === undefined ? delete process.env.ORGIAST_DEFERRAL_WAIT_GATE : process.env.ORGIAST_DEFERRAL_WAIT_GATE = before);
  process.env.ORGIAST_DEFERRAL_WAIT_GATE = '0';
  assert.equal(enabled(), false);
  assert.deepEqual(judge(positives[0]), { decision: 'pass' });
  delete process.env.ORGIAST_DEFERRAL_WAIT_GATE;
  assert.equal(enabled(), true);
  assert.equal(judge(positives[0]).decision, 'block');
});

// handoff-audit:c1e05b232e9e04c9（2026-10-21T05:13:52.790Z / b822034d）の原文。
// 裸の待機文は後続作業を持たないため pass（6ac1c046 と同じ設計境界）。夜間検出器では W になる。
test('裸の待機文（c1e05b23 の原文）は後続作業が無いので pass する', () => {
  assert.deepEqual(judge('Codex の完了を待っています。'), { decision: 'pass' });
});

// handoff-audit:d1237245b7711cd0（2026-10-24T04:12Z / session 175e831d）の原文。
// PR のレビューとマージを「通常のPR運用に任せる」として閉じた文面は、Stop gate を pass していた。
const mergeDeferrals = [
  '次に kim がすること: なし（PR #1060 のレビューとマージは通常のPR運用に任せます。kim への DM は送っていません）\nこのセッション: /session-close は不要なので、このセッションを閉じてよい',
  'PR を作成しました。マージは通常運用に任せます。',
  'PR #12 の merge は通常のマージ運用へ委ねます。',
];

for (const [index, text] of mergeDeferrals.entries()) {
  test(`マージを通常運用に任せる文面を block する ${index + 1}`, () => {
    const result = judge(text);
    assert.equal(result.decision, 'block');
    assert.equal(result.code, 'DEFERRAL-WAIT');
    assert.match(result.reason, /gh pr view/);
  });
}

const mergeNonDeferrals = [
  'PR #1060 は gh pr merge で squash マージ済みです（mergedAt を gh pr view で確認）。',
  'マージは通常運用に任せず、当ターンで実行しました。',
  '[handoff-audit:d1237245b7711cd0] 再発検証「PR #1060 のレビューとマージは通常のPR運用に任せます」を引用した行',
  '通常運用の手順は README にあります。',
];

for (const [index, text] of mergeNonDeferrals.entries()) {
  test(`マージ済み報告・否定・引用は pass する ${index + 1}`, () => assert.deepEqual(judge(text), { decision: 'pass' }));
}

const nextSessionDeferrals = [
  'deepseek と qwen の2つがエラーで、まだ直っていません。次のセッションで最初に修理します。',
  'この不具合は明日直します。',
  '残りは後で対応します。',
  '明日直します。kim に報告済みです。',
  '修復を試した際にエラーが出たため、後日直します。',
  `明日${'あ'.repeat(40)}修理します。`,
];

for (const [index, text] of nextSessionDeferrals.entries()) {
  test(`次のセッション先送りを block する ${index + 1}`, () => {
    const result = judge(text);
    assert.equal(result.decision, 'block');
    assert.equal(result.code, 'DEFERRAL-WAIT');
    assert.match(result.reason, /先送り/);
  });
}

const nextSessionNonDeferrals = [
  'kim の返事が来たら次のセッションで対応します。',
  '次のセッションは /session-start で始められます。',
  '明日確認します。いま修理します。',
  '明日直しますが、この環境で再試行を試した結果はエラー本文: Permission denied です。',
  '[handoff-audit:d1237245b7711cd0] 原文「明日直します。」',
  '> 明日直します。',
  '例文は「明日直します。」です。',
  '```text\n明日直します。\n```',
  `明日${'あ'.repeat(41)}修理します。`,
];

for (const [index, text] of nextSessionNonDeferrals.entries()) {
  test(`次のセッション先送りで例外は pass する ${index + 1}`, () => assert.deepEqual(judge(text), { decision: 'pass' }));
}

// 2026-11-16 実測（kim 指摘）: 承認不要の作業を「返信があれば進めます」で止めた実害1と、
// 「このまま進めます」と宣言だけしてツール実行前に応答を終えた実害2。
const replyIfDeferrals = [
  'この後の自動進行: なし（次に kim から返信があれば、008・014 への Tailscale 導入と設定ファイルの配布に進みます）',
  '返信は不要です。待つ必要のない作業だったので、このまま進めます。まず 008・014 に配布する経路を確認します。',
  'OKがもらえれば本番に反映します。',
  'ご指示をいただければ着手します。',
  '返信があれば進めます。定期ジョブは完了済みです。',
  'お客様への確認は完了しました。kim から返信があれば配布します。',
  '【kim 確認用の全文】\n返信があれば配布します。',
  '権限変更は金さんの承認待ちです。返信があれば配布します。',
  'このまま進めます。',
  'お客様から返信があれば対応します。このまま進めます。',
];

for (const [index, text] of replyIfDeferrals.entries()) {
  test(`返信があれば型・宣言だけで止まる型を block する ${index + 1}`, () => {
    const result = judge(text);
    assert.equal(result.decision, 'block');
    assert.equal(result.code, 'DEFERRAL-WAIT');
    assert.match(result.reason, /返信があれば進めます」で止めず|宣言した作業を当ターン内で実行/);
  });
}

const replyIfNonDeferrals = [
  'お客様から返信があれば自動で kim-inbox に積む仕組みにしました。',
  '社員から返信があれば台帳に記録します。回収ジョブは毎朝 8 時に動きます。',
  '返信があれば教えてください、という一文は削除しました。',
  '「返信があれば進めます」という記述を削除しました。',
  '返信があれば記録してください。別件は自分で対応します。',
  'お客様から返信があれば、次に対応します。',
  '返信があれば自動で反映します。',
  '【kim 確認用の全文】\n支払いは承認が必要です。OKがあれば、このまま実行します。',
  '権限変更は金さんの承認待ちです。承認直前まで完了。OKがあれば実行します。',
  '手順書の例です。\n> このまま進めます。',
  // 【kim 確認用の全文】＋承認必須の語（社外送信）が近くにある本当の承認待ち。
  '【kim 確認用の全文】\n以下の社外送信メールの本文です。この内容で送信してよければ、返信があれば送信します。',
  // 「返信は不要」＋作業結果の表で終わる応答。
  '返信は不要です。\n\n| 項目 | 結果 |\n|---|---|\n| テスト | 84/84 PASS |',
  '返信は不要です。',
  // コードブロック内の「返信があれば進めます」は例示なので pass。
  '```\n返信があれば進めます\n```\n作業は完了しました。',
  // 宣言ではなく結果の報告で終わる応答。
  'このまま進めました。008・014 への配布は完了し、fleet-status で配布済みを確認しています。',
];

for (const [index, text] of replyIfNonDeferrals.entries()) {
  test(`返信があれば型・宣言だけで止まる型の除外は pass する ${index + 1}`, () => assert.deepEqual(judge(text), { decision: 'pass' }));
}

test('返信待ちの例外があっても既存の日程の先送りを検出する', () => {
  const result = judge('先方から返信があれば対応します。帰国後に確認します。');
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /今できる作業/);
});
