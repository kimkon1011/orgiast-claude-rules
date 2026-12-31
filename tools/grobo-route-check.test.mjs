import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateGroboRoute, detectPcOpAsks, parseGroboRoute } from './lib/grobo-route-check.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(__dirname, 'fixtures', 'grobo-route-check');
const cli = path.join(__dirname, 'grobo-route-check.mjs');

const FIXTURES = [
  { file: 'bad-cannot-verify-ask.md', ok: false, codes: ['GROBO_ROUTE_MISSING_VERIFY'], exit: 2 },
  { file: 'good-cannot-verify-grobo.md', ok: true, codes: [], exit: 0 },
  { file: 'good-review-question.md', ok: true, codes: [], exit: 0 },
  { file: 'good-resolved.md', ok: true, codes: [], exit: 0 },
  { file: 'real-1243-018-switch.md', ok: false, codes: ['GROBO_ROUTE_MISSING'], exit: 2 },
  { file: 'case-login-approval.md', ok: false, codes: ['GROBO_ROUTE_MISSING'], exit: 2 },
  { file: 'case-screen-op.md', ok: false, codes: ['GROBO_ROUTE_MISSING'], exit: 2 },
  { file: 'case-file-exec.md', ok: false, codes: ['GROBO_ROUTE_MISSING'], exit: 2 },
  { file: 'good-grobo-failed.md', ok: true, codes: [], exit: 0 },
  { file: 'bad-grobo-pending.md', ok: false, codes: ['GROBO_PENDING'], exit: 2 },
  { file: 'bad-grobo-done.md', ok: false, codes: ['GROBO_DONE_BUT_ASKED'], exit: 2 },
  { file: 'good-human-only.md', ok: true, codes: [], exit: 0 },
  { file: 'bad-human-only-weak.md', ok: false, codes: ['GROBO_HUMAN_ONLY_WEAK'], exit: 2 },
  { file: 'good-no-ask.md', ok: true, codes: [], exit: 0 },
  { file: 'good-ai-addressed.md', ok: true, codes: [], exit: 0 }
];

describe('grobo-route-check', () => {
  for (const { file, ok, codes } of FIXTURES) {
    it(file, () => {
      const text = fs.readFileSync(path.join(fixturesDir, file), 'utf8');
      const result = evaluateGroboRoute(text);
      assert.equal(result.ok, ok, `expected ok=${ok} for ${file}`);
      const resultCodes = result.findings.map(f => f.code);
      assert.deepEqual(resultCodes, codes, `expected codes ${JSON.stringify(codes)} got ${JSON.stringify(resultCodes)} for ${file}`);
    });
  }

  describe('detectPcOpAsks', () => {
    it('detects file-exec kind', () => {
      const asks = detectPcOpAsks('018 PC のデスクトップにある切替ファイルをダブルクリックしてください。');
      assert.equal(asks.length, 1);
      assert.equal(asks[0].kind, 'file-exec');
    });

    it('detects login-approval kind', () => {
      const asks = detectPcOpAsks('ログイン承認ボタンを押してください。');
      assert.equal(asks.length, 1);
      assert.equal(asks[0].kind, 'login-approval');
    });

    it('detects screen-op kind', () => {
      const asks = detectPcOpAsks('画面でチェックを入れてください。');
      assert.equal(asks.length, 1);
      assert.equal(asks[0].kind, 'screen-op');
    });

    it('excludes AI-addressed sentences', () => {
      const asks = detectPcOpAsks('グロボに頼んだが止まったので、金さんが切替ファイルをダブルクリックしてください。');
      assert.equal(asks.length, 1);
      assert.equal(asks[0].kind, 'file-exec');
    });

    it('excludes pure AI sentences without user word', () => {
      const asks = detectPcOpAsks('グロボに実行させてください。');
      assert.equal(asks.length, 0);
    });

    it('excludes 【グロボ経路】 lines', () => {
      const asks = detectPcOpAsks('【グロボ経路】依頼済み 123 結果: 失敗 理由');
      assert.equal(asks.length, 0);
    });

    it('detects 助かります', () => {
      const asks = detectPcOpAsks('切替ファイルを実行してもらえると助かります');
      assert.equal(asks.length, 1);
      assert.equal(asks[0].kind, 'file-exec');
    });

    it('ignores questions without PC operation verb', () => {
      const asks = detectPcOpAsks('ボタンの場所を教えてください');
      assert.equal(asks.length, 0);
    });

    it('ignores sentences with 不要', () => {
      const asks = detectPcOpAsks('ダブルクリックは不要です');
      assert.equal(asks.length, 0);
    });
  });

  describe('parseGroboRoute', () => {
    it('parses human-only route', () => {
      const routes = parseGroboRoute('【グロボ経路】人のみ: スマホ操作');
      assert.equal(routes.length, 1);
      assert.equal(routes[0].status, 'human-only');
      assert.equal(routes[0].reason, 'スマホ操作');
    });

    it('parses normal route with ID and result', () => {
      const routes = parseGroboRoute('【グロボ経路】依頼済み 20261215-1246-018-cr-switch 結果: 失敗 理由です');
      assert.equal(routes.length, 1);
      assert.equal(routes[0].id, '20261215-1246-018-cr-switch');
      assert.equal(routes[0].result, '失敗');
      assert.equal(routes[0].reason, '理由です');
    });

    it('parses route with thread ID', () => {
      const routes = parseGroboRoute('【グロボ経路】依頼済み スレッド:grobo-1215 結果: 成功 完了');
      assert.equal(routes.length, 1);
      assert.equal(routes[0].id, 'スレッド:grobo-1215');
    });
  });

  describe('CLI', () => {
    for (const { file, exit } of FIXTURES) {
      it(`CLI --file ${file} exit ${exit}`, () => {
        const result = spawnSync(process.execPath, [cli, '--file', path.join(fixturesDir, file)]);
        assert.equal(result.status, exit, `expected exit ${exit} for ${file}, got ${result.status}`);
        if (exit === 0) {
          assert(result.stdout.toString().includes('合格'));
        } else {
          assert(result.stdout.toString().includes('差し戻し') || result.stderr.toString().includes('差し戻し'));
        }
      });
    }

    it('CLI --template outputs template', () => {
      const result = spawnSync(process.execPath, [cli, '--template']);
      assert.equal(result.status, 0);
      assert(result.stdout.toString().includes('【グロボ経路】'));
    });

    it('CLI without --file shows usage', () => {
      const result = spawnSync(process.execPath, [cli]);
      assert.equal(result.status, 2);
      assert(result.stderr.toString().includes('使い方'));
    });
  });
});

describe('cannot-verify-ask', () => {
  for (const text of [
    'こちらでは照会できません。切替済みでしょうか。',
    '契約が読めません。状況を教えてください。',
    '結果が返ってきません。返事の例：完了',
    '取得できません。「済んだ」／「まだ」',
    '管理画面が開けません。表示は今どうなっていますか？',
    '開けません。確認できましたか？',
    'もう済みですか。API が情報を返しません。',
  ]) it(text, () => {
    const result = evaluateGroboRoute(text);
    assert.deepEqual(result.asks, []);
    assert.equal(result.findings[0].code, 'GROBO_ROUTE_MISSING_VERIFY');
    assert.equal(result.findings[0].severity, 'reject');
  });

  for (const text of [
    'スマホの本人確認は確認できません。済みましたか。',
    '見られません。日程はいつですか。返事の例：明日',
    '見られません。別経路で判定しました。済みましたか。',
    '読めませんでしたが、別の方法で確かめました。済みましたか。',
    '【AI不可】開けません。読めません。\n済みましたか。',
    '確認できません。\n【到達経路】保存ログイン 結果: 失敗 返事の例',
    '分かりません。済みましたか。\n【グロボ経路】人のみ: 生体認証',
    '開けません。調査を続けます。',
    // 「分からない」は原因不明などグロボで読めない場面にも使うため対象外（全PCでの誤差し戻しを避ける）。
    '原因はまだ分かりません。進めてよいですか？',
    // 許可・承認の質問は状態の質問ではない（2026-12-28 実データ再生で誤検知した型）。
    'ログが読めません。コピーを止めて再開してよいですか？',
    // 「できない」文から4文以上離れた質問は対象外。
    'API が情報を返しません。別の経路で進めます。台帳に書きました。見張りを置きました。報告は明朝です。切り替えは済みましたか。',
    '切り替えは済みましたか。',
  ]) it(text, () => assert.equal(evaluateGroboRoute(text).ok, true));
});
