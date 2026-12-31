import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  openTask, tickTask, escalatedTask, closeTask, statusTask, listTasks,
} from './stuck-task-gate.mjs';

const NOW = 1_700_000_000_000; // 2023-11-14T22:26:40.000Z

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'stuck-task-gate-test-'));
}

function futureTime(minutes = 60) {
  return NOW + minutes * 60 * 1000;
}

describe('stuck-task-gate', () => {
  describe('open', () => {
    it('1. #105再現: kind=purchase, expires=十分先 で open → tick 3回で block', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-105';
      const expires = new Date(NOW + 24 * 60 * 60 * 1000).toISOString();

      const openResult = openTask({
        taskId, what: 'ラハイナ向けプリンターを購入', doneWhen: '注文番号が発行される',
        kind: 'purchase', expires, actorAccount: 'lahaina@example.com', home, now: NOW,
      });
      assert.equal(openResult.exitCode, 0, `open が成功すること: ${JSON.stringify(openResult)}`);

      // 1回目: OK
      const r1 = tickTask({ taskId, observation: '楽天のログイン画面のまま', route: 'rakuten-browser', home, now: futureTime(1) });
      assert.equal(r1.exitCode, 0, `tick 1回目は OK: ${JSON.stringify(r1)}`);

      // 2回目: OK
      const r2 = tickTask({ taskId, observation: '楽天のログイン画面のまま', route: 'rakuten-browser', home, now: futureTime(2) });
      assert.equal(r2.exitCode, 0, `tick 2回目は OK: ${JSON.stringify(r2)}`);

      // 3回目: block (state=escalate)
      const r3 = tickTask({ taskId, observation: '楽天のログイン画面のまま', route: 'rakuten-browser', home, now: futureTime(3) });
      assert.equal(r3.exitCode, 2, `tick 3回目で block すること: ${JSON.stringify(r3)}`);
      assert.ok(r3.reason.includes('同じ経路で同じ結果が3回'), `理由に「3回」を含む: ${r3.reason}`);

      // state が escalate になっていることを確認
      const status = statusTask({ taskId, home });
      assert.ok(status.data.includes('escalate'), `state が escalate になっている: ${status.data}`);
    });

    it('2. 経路切替でカウントが戻る', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-route-switch';

      openTask({ taskId, what: 'テスト', doneWhen: '注文番号が届く', home, now: NOW });

      tickTask({ taskId, observation: '同じ画面', route: 'route-a', home, now: futureTime(1) });
      tickTask({ taskId, observation: '同じ画面', route: 'route-a', home, now: futureTime(2) });

      // 経路を変えて tick → ブロックしない
      const r3 = tickTask({ taskId, observation: '同じ画面', route: 'route-b', home, now: futureTime(3) });
      assert.equal(r3.exitCode, 0, `経路切替でカウントが戻りブロックしない: ${JSON.stringify(r3)}`);
    });

    it('3. escalated で解除', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-escalate-release';

      openTask({ taskId, what: 'テスト', doneWhen: '注文番号が届く', home, now: NOW });

      // 3回同じ observation + route → block
      tickTask({ taskId, observation: '変わらず', route: 'default', home, now: futureTime(1) });
      tickTask({ taskId, observation: '変わらず', route: 'default', home, now: futureTime(2) });
      const r3 = tickTask({ taskId, observation: '変わらず', route: 'default', home, now: futureTime(3) });
      assert.equal(r3.exitCode, 2, '3回目で escalate');

      // escalated で解除
      const esc = escalatedTask({ taskId, to: '別の店', note: '楽天の在庫がないのでAmazonに切り替え', home, now: futureTime(4) });
      assert.equal(esc.exitCode, 0, `escalated が成功: ${JSON.stringify(esc)}`);

      // 解除後の tick はブロックしない（連続カウントがリセットされている）
      const r4 = tickTask({ taskId, observation: '変わらず', route: 'default', home, now: futureTime(5) });
      assert.equal(r4.exitCode, 0, `escalated 解除後の tick はブロックしない: ${JSON.stringify(r4)}`);
    });

    it('4. 期限切迫: 残り30分で tick → block', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-urgent';
      const expires = new Date(NOW + 60 * 60 * 1000).toISOString(); // 1時間後

      openTask({
        taskId, what: '購入', doneWhen: '注文番号が発行される',
        kind: 'purchase', expires, actorAccount: 'test@example.com', home, now: NOW,
      });

      // 残り30分（期限の25% = 15分未満ではないが、60分未満には該当する）
      const r1 = tickTask({ taskId, observation: 'ログイン画面', home, now: NOW + 30 * 60 * 1000 });
      assert.equal(r1.exitCode, 2, `残り30分で block: ${JSON.stringify(r1)}`);
      assert.ok(r1.reason.includes('期限が迫っています'), `理由に期限切迫を含む: ${r1.reason}`);
    });

    it('5. 期限超過: expires を過ぎて tick → block, state=expired', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-expired';
      const expires = new Date(NOW + 60 * 60 * 1000).toISOString();

      openTask({
        taskId, what: '購入', doneWhen: '注文番号が発行される',
        kind: 'purchase', expires, actorAccount: 'test@example.com', home, now: NOW,
      });

      // 期限を過ぎて tick
      const r1 = tickTask({ taskId, observation: 'ログイン画面', home, now: NOW + 2 * 60 * 60 * 1000 });
      assert.equal(r1.exitCode, 2, `期限超過で block: ${JSON.stringify(r1)}`);
      assert.equal(r1.state, 'expired', `state=expired: ${r1.state}`);

      const status = statusTask({ taskId, home });
      assert.ok(status.data.includes('expired'), `永続化された state が expired: ${status.data}`);
    });

    it('6. 期限は連続回数より優先: 期限超過かつ連続1回目でも expired', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-expire-before-consecutive';
      const expires = new Date(NOW + 5 * 60 * 1000).toISOString(); // 5分後

      openTask({
        taskId, what: '購入', doneWhen: '注文番号が発行される',
        kind: 'purchase', expires, actorAccount: 'test@example.com', home, now: NOW,
      });

      // 1回目だが期限超過
      const r1 = tickTask({ taskId, observation: 'ログイン画面', home, now: NOW + 10 * 60 * 1000 });
      assert.equal(r1.exitCode, 2, '期限超過で block（連続1回目でも）');
      assert.equal(r1.state, 'expired', 'state=expired');
    });

    it('7. purchase で expires 無し → open が block', (t) => {
      const result = openTask({
        taskId: 'test-no-expires', what: '購入', doneWhen: '注文番号が発行される',
        kind: 'purchase', home: makeTempHome(), now: NOW,
      });
      assert.equal(result.exitCode, 2, 'purchase で expires 無しは block');
      assert.ok(result.reason.includes('--expires'), `理由に --expires を含む: ${result.reason}`);
    });

    it('8. purchase で actor-account 無し → open が block', (t) => {
      const result = openTask({
        taskId: 'test-no-actor', what: '購入', doneWhen: '注文番号が発行される',
        kind: 'purchase', expires: new Date(NOW + 86400000).toISOString(), home: makeTempHome(), now: NOW,
      });
      assert.equal(result.exitCode, 2, 'purchase で actor-account 無しは block');
      assert.ok(result.reason.includes('--actor-account'), `理由に --actor-account を含む: ${result.reason}`);
    });

    it('9. done-when が曖昧語のみ → open が block', (t) => {
      const result = openTask({
        taskId: 'test-vague', what: '購入', doneWhen: '購入を完了する', home: makeTempHome(), now: NOW,
      });
      assert.equal(result.exitCode, 2, 'doneWhen に実物の語が無ければ block');
      assert.ok(result.reason.includes('実物の語'), `理由に「実物の語」を含む: ${result.reason}`);
    });

    it('10. close に evidence の未確定語 → block', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-uncertain-close';

      openTask({ taskId, what: '購入', doneWhen: '注文番号が発行される', home, now: NOW });

      const result = closeTask({ taskId, evidence: 'お届け先画面まで進んだので届くはず', home, now: NOW });
      assert.equal(result.exitCode, 2, '未確定語を含む evidence は block');
      assert.ok(result.reason.includes('実物ではありません'), `理由: ${result.reason}`);
    });

    it('11. close で actor-account 不一致 → block', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-wrong-actor';

      openTask({
        taskId, what: '購入', doneWhen: '注文番号が発行される',
        kind: 'purchase', expires: new Date(NOW + 86400000).toISOString(),
        actorAccount: 'correct@example.com', home, now: NOW,
      });

      const result = closeTask({ taskId, evidence: '注文番号 1234-5678', actorAccount: 'personal@example.com', home, now: NOW });
      assert.equal(result.exitCode, 2, 'actor-account 不一致は block');
      assert.ok(result.reason.includes('操作主体のアカウントが宣言と違います'), `理由: ${result.reason}`);
    });

    it('12. 正常系: open → tick → close が成功する', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-normal';

      const openResult = openTask({
        taskId, what: 'ラハイナ向けプリンターを購入', doneWhen: '注文番号が発行される',
        kind: 'purchase', expires: new Date(NOW + 86400000).toISOString(),
        actorAccount: 'lahaina@example.com', home, now: NOW,
      });
      assert.equal(openResult.exitCode, 0, 'open 成功');

      const tickResult = tickTask({ taskId, observation: '商品ページを開いた', route: 'rakuten', home, now: futureTime(1) });
      assert.equal(tickResult.exitCode, 0, 'tick 成功');

      const closeResult = closeTask({ taskId, evidence: '注文番号 1234-5678', actorAccount: 'lahaina@example.com', home, now: futureTime(2) });
      assert.equal(closeResult.exitCode, 0, `close 成功: ${JSON.stringify(closeResult)}`);

      // state が closed であること
      const status = statusTask({ taskId, home });
      assert.ok(status.data.includes('closed'), `state=closed: ${status.data}`);
      assert.ok(status.data.includes('1234-5678'), `evidence が保存されている: ${status.data}`);
    });

    it('13. 二重 open → block', (t) => {
      const home = makeTempHome();
      t.after(() => fs.rmSync(home, { recursive: true }));
      const taskId = 'test-duplicate';

      const r1 = openTask({ taskId, what: 'テスト', doneWhen: '注文番号が届く', home, now: NOW });
      assert.equal(r1.exitCode, 0, '1回目の open 成功');

      const r2 = openTask({ taskId, what: '同じIDで再開', doneWhen: '注文番号が届く', home, now: NOW });
      assert.equal(r2.exitCode, 2, '2回目の open は block');
      assert.ok(r2.reason.includes('すでに open'), `理由: ${r2.reason}`);
    });
  });
});