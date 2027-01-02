import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCli } from './order-backlog-watch.mjs';

const iso = minutes => new Date(Date.parse('2026-12-15T12:00:00+09:00') + minutes * 60000).toISOString();

function fixture(t, pc, count) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backlog-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  const pad = n => String(n).padStart(2, '0');
  const ids = Array.from({ length: count }, (_, i) =>
    `20261215-${pad(9 + Math.floor(i / 60))}${pad(i % 60)}-${pc}-work`);
  const orders = list => write(`order-${pc}.md`, list.map(id => `## 指示 ${id}\n`).join('\n'));
  if (count !== null) orders(ids);
  const beat = (minute, text = '') => {
    write(`latest-order-poll-${pc}.md`, text);
    write(`latest-order-poll-${pc}.modified`, iso(minute));
  };
  const usage = minute => {
    write(`usage-${pc}.md`, '使用量');
    write(`usage-${pc}.modified`, iso(minute));
  };
  const ack = data => write(`order-pickup-ack-${pc}.json`, JSON.stringify({ done: [], executed: [], launched: [], ...data }));
  const run = (minute = 0, ...args) => runCli(['--fixture-dir', dir, '--pcs', pc, '--now', iso(minute),
    '--summary-file', path.join(dir, 'summary-000.md'), ...args]);
  return { dir, ids, orders, beat, usage, ack, run, read, write, summary: () => read('summary-000.md') };
}

test('019: 心拍と受領記録が正常でも usage の50時間停止を通知する', async t => {
  const f = fixture(t, '019', 0);
  f.beat(-1);
  f.ack({ lastDoneAt: iso(-2) });
  f.usage(-3000);
  const result = await f.run();
  const reason = 'Drive上の usage-019.md が3000分前から更新なし（Drive同期停止の疑い）';
  assert.equal(result.pcs[0].usageAgeMin, 3000);
  assert.deepEqual(result.pcs[0].reasons, [reason]);
  assert.equal(result.appended, true);
  assert.ok(f.summary().includes(reason));
  const status = f.read('order-backlog-status.md');
  assert.match(status, /心拍経過 \| usage経過 \| 判定/);
  assert.match(status, /\| 019 .*\| 1分 \| 3000分 \|/);
});

test('019: usage は59分で正常、60分ちょうどで通知する', async t => {
  const f = fixture(t, '019', 0);
  f.beat(0);
  f.ack({});
  f.usage(-59);
  const fresh = await f.run();
  assert.equal(fresh.pcs[0].alert, false);
  assert.equal(fresh.appended, false);
  const stale = await f.run(1);
  assert.equal(stale.pcs[0].alert, true);
  assert.equal(stale.appended, true);
  assert.match(f.summary(), /usage-019\.md が60分前/);
});

test('019: usage 停止は30分後に抑止、60分後に再通知し、更新後の解消は1回', async t => {
  const f = fixture(t, '019', 0);
  f.beat(0);
  f.ack({});
  f.usage(-60);
  assert.equal((await f.run()).appended, true);
  const first = f.summary();
  assert.equal((await f.run(30)).appended, false);
  assert.equal(f.summary(), first);
  f.beat(60);
  assert.equal((await f.run(60)).appended, true);
  assert.match(f.summary().slice(first.length), /usage-019\.md が120分前/);
  f.usage(61);
  assert.equal((await f.run(61)).appended, true);
  assert.equal((await f.run(62)).appended, false);
  assert.equal(f.summary().match(/解消/g).length, 1);
});

test('019: usage がない場合も時刻不明の場合も通知せず、表に「なし」と表示する', async t => {
  const f = fixture(t, '019', 0);
  f.beat(0);
  f.ack({});
  for (const unknownTime of [false, true]) {
    if (unknownTime) f.write('usage-019.md', '使用量');
    const result = await f.run();
    assert.equal(result.pcs[0].usageAgeMin, null);
    assert.equal(result.pcs[0].alert, false);
    assert.equal(result.appended, false);
    assert.match(f.read('order-backlog-status.md'), /\| 019 .*\| 0分 \| なし \| 正常 \|/);
  }
});

test('019: 未稼働なら古い usage があっても通知しない', async t => {
  const f = fixture(t, '019', null);
  f.usage(-3000);
  const result = await f.run();
  assert.equal(result.pcs[0].inactive, true);
  assert.equal(result.pcs[0].alert, false);
  assert.equal(result.appended, false);
  assert.ok(f.read('order-backlog-status.md').includes('| 019 | - | - | - | - | - | 未稼働 |'));
});

test('014: 件数と実行停止をまとめて追記し、先頭5件を古い順に示す', async t => {
  const f = fixture(t, '014', 12);
  f.orders([...f.ids].reverse());
  f.beat(-2);
  f.ack({ lastDoneAt: iso(-90) });
  f.write('summary-000.md', '既存の記録');
  const result = await f.run();
  assert.equal(result.appended, true);
  assert.deepEqual(result.pcs[0], { pc: '014', measurable: true, inactive: false, pending: 12, oldestPendingId: f.ids[0], oldestPendingMin: 180,
    lastExecAt: iso(-90), sinceLastExecMin: 90, heartbeatAgeMin: 2, usageAgeMin: null, alert: true,
    reasons: ['未実行12件（上限10件）', '実行記録なし90分で未実行12件'] });
  assert.match(f.summary(), /^既存の記録\n\n## 指示滞留アラート 2026-12-15 12:00 JST/);
  assert.ok(f.summary().includes('先頭: ' + f.ids.slice(0, 5).join(', ') + '\n'));
  assert.match(f.summary(), /対応のお願い（ふわ）/);
  assert.match(f.read('order-backlog-status.md'), /^最終計測: 2026-12-15 12:00 JST[\s\S]+\| 014 \| 12 \|/);
});

test('健全な2件は追記なし。再発行・期間外・実行済みを除外', async t => {
  const f = fixture(t, '004', 5);
  f.orders([...f.ids, f.ids[0] + '-r1', f.ids[1] + '-to008-r2', '20261212-1159-004-old']);
  f.beat(-1, '指示ID: ' + f.ids[2]);
  f.ack({ lastDoneAt: iso(-9), done: [f.ids[3]], executed: [f.ids[4]] });
  const result = await f.run();
  assert.equal(result.pcs[0].pending, 2);
  assert.equal(result.pcs[0].alert, false);
  assert.equal(result.appended, false);
  assert.ok(!fs.existsSync(path.join(f.dir, 'summary-000.md')));
});

test('008: 心拍が33時間前。dry-runでは状態・表・summaryを書かない', async t => {
  const f = fixture(t, '008', 3);
  f.beat(-1980);
  f.ack({ lastDoneAt: iso(-8) });
  const before = fs.readdirSync(f.dir);
  const result = await f.run(0, '--dry-run');
  assert.deepEqual(result.pcs[0].reasons, ['ポーラー心拍が1980分前で停止']);
  assert.equal(result.appended, false);
  assert.deepEqual(fs.readdirSync(f.dir), before);
});

test('000: 同期済みアラートを実行と誤認せず、30分後は抑止、解消は1回', async t => {
  const f = fixture(t, '000', 12);
  f.beat(0);
  f.ack({ lastDoneAt: iso(-90) });
  await f.run();
  const first = f.summary();
  const again = await f.run(30);
  assert.equal(again.pcs[0].pending, 12);
  assert.equal(again.appended, false);
  assert.equal(f.summary(), first);
  f.ack({ executed: f.ids });
  assert.equal((await f.run(45)).appended, true);
  f.beat(60);
  assert.equal((await f.run(60)).appended, false);
  assert.equal(f.summary().match(/解消/g).length, 1);
});

test('初回の証跡は時刻不明。新たな実行を観測後はその時刻を保持', async t => {
  const f = fixture(t, '011', 3);
  f.ack({ done: [f.ids[0]], launched: [f.ids[1]] });
  const [row] = (await f.run()).pcs;
  assert.equal(row.lastExecAt, null);
  assert.deepEqual(row.reasons, ['実行記録が取れず最古の未実行が178分前', '心拍ファイルなし']);
  f.ack({ done: [f.ids[1]], lastDoneAt: iso(-90) });
  assert.equal((await f.run(15)).pcs[0].lastExecAt, iso(15));
  assert.equal((await f.run(30)).pcs[0].sinceLastExecMin, 15);
  f.ack({ done: [f.ids[1]], lastDoneAt: iso(35) });
  assert.equal((await f.run(45)).pcs[0].sinceLastExecMin, 10);
});

test('理由ごとに再通知を抑止し、新しい理由だけを追記する', async t => {
  const f = fixture(t, '019', 11);
  f.beat(-45);
  f.ack({ lastDoneAt: iso(-60) });
  assert.deepEqual((await f.run()).pcs[0].reasons, ['未実行11件（上限10件）']);
  const first = f.summary();
  assert.equal((await f.run(15)).appended, true);
  const next = f.summary().slice(first.length);
  assert.doesNotMatch(next, /上限/);
  assert.match(next, /実行記録なし75分.*ポーラー心拍が60分/);
  assert.equal((await f.run(45)).appended, false);
  assert.equal((await f.run(60)).appended, true);
  assert.equal(f.summary().match(/上限/g).length, 2);
});

test('既定の9台を計測し、対象を絞った再計測でも他PCの状態を保持する', async t => {
  const f = fixture(t, '015', 1);
  const result = await runCli(['--fixture-dir', f.dir, '--now', iso(0),
    '--summary-file', path.join(f.dir, 'summary-000.md')]);
  assert.deepEqual(result.pcs.map(r => r.pc), ['000', '004', '008', '011', '014', '015', '017', '018', '019']);
  assert.deepEqual(result.pcs.filter(r => r.alert).map(r => r.pc), ['015']);
  assert.equal(f.read('order-backlog-status.md').match(/^\| \d{3} \|/gm).length, 9);
  const partial = await f.run(15, '--pcs', '014,008');
  assert.deepEqual(partial.pcs.map(r => r.pc), ['014', '008']);
  assert.equal((await f.run(30)).appended, false);
});

test('000: ack がない81件は推定のみで noack を1440分ごとに記録', async t => {
  const f = fixture(t, '000', 81);
  f.beat(0);
  const [row] = (await f.run()).pcs;
  assert.equal(row.measurable, false);
  assert.equal(row.pending, 81);
  assert.deepEqual(row.reasons, ['受領記録 order-pickup-ack-000.json が Drive に無く、未実行件数を正確に数えられない（推定81件）']);
  assert.deepEqual(JSON.parse(f.read('order-backlog-state.json')).pcs['000'].lastAlertAt, { noack: iso(0) });
  assert.match(f.read('order-backlog-status.md'), /受領記録なし（推定81件・計測不能）/);
  assert.doesNotMatch(f.summary(), /未実行81件|最古|上限|振り替える/);
  f.beat(1439);
  assert.equal((await f.run(1439)).appended, false);
  assert.equal((await f.run(1440)).appended, true);
});

test('004: summary の見出しで再発行の完了を報告した元指示を除外する', async t => {
  const f = fixture(t, '004', 1);
  f.beat(0);
  f.ack({});
  f.write('summary-004.md', `前文\n## ${f.ids[0]}／再発行 ${f.ids[0]}-r1 完了\n`);
  const [row] = (await f.run()).pcs;
  assert.equal(row.pending, 0);
  assert.equal(row.lastExecAt, null);
});

test('004: summary 本文で起動しないと述べただけの指示は残す', async t => {
  const f = fixture(t, '004', 1);
  f.beat(0);
  f.ack({});
  f.write('summary-004.md', `## 別件の報告\nこの指示は起動しない: ${f.ids[0]}\n`);
  const [row] = (await f.run()).pcs;
  assert.equal(row.pending, 1);
  assert.equal(row.oldestPendingId, f.ids[0]);
});

test('004: done と doneAt の再発行IDから元指示を除外し、類似の末尾は残す', async t => {
  const f = fixture(t, '004', 4);
  f.beat(0);
  const [a, b, c, d] = f.ids;
  f.ack({ done: [a + '-r1', d + '-r1-extra'], doneAt: {
    [b + '-to000-r12']: iso(-10), [c + '-reissue']: iso(-5),
  } });
  const [row] = (await f.run()).pcs;
  assert.equal(row.pending, 1);
  assert.equal(row.oldestPendingId, d);
  assert.equal(row.lastExecAt, null);
  assert.deepEqual(JSON.parse(f.read('order-backlog-state.json')).pcs['004'].seenDone, [a + '-r1', d + '-r1-extra']);
});

test('004: doneAt だけの受領記録でも再発行の完了を認識する', async t => {
  const f = fixture(t, '004', 1);
  f.beat(0);
  f.write('order-pickup-ack-004.json', JSON.stringify({ doneAt: { [f.ids[0] + '-r2']: iso(-5) } }));
  const [row] = (await f.run()).pcs;
  assert.equal(row.measurable, true);
  assert.equal(row.pending, 0);
  assert.equal(row.lastExecAt, null);
});

test('014: summary 本文のみのIDは未実行。起動・実行・latest は完了時刻を更新しない', async t => {
  const f = fixture(t, '014', 4);
  f.orders([...f.ids, f.ids[1] + '.extra']);
  f.beat(0);
  f.ack({ lastDoneAt: iso(-90) });
  await f.run();
  f.write('summary-014.md', f.ids[0]);
  f.beat(10, '指示ID：' + f.ids[3]);
  f.ack({ lastDoneAt: iso(-90), executed: [f.ids[1]], launched: [f.ids[1] + '_extra', f.ids[2]] });
  const [row] = (await f.run(10)).pcs;
  assert.equal(row.pending, 1);
  assert.equal(row.oldestPendingId, f.ids[0]);
  assert.equal(row.lastExecAt, iso(-90));
});

test('壊れた ack でも空の order があれば心拍の欠落・停止を独立して記録', async t => {
  const f = fixture(t, '008', 0);
  f.write('order-pickup-ack-008.json', '{');
  assert.equal((await f.run()).pcs[0].measurable, false);
  assert.match(f.summary(), /推定0件.*心拍ファイルなし/);
  f.write('order-pickup-ack-008.json', '{"done":"bad"}');
  f.beat(-60);
  assert.equal((await f.run(10)).pcs[0].measurable, false);
  assert.match(f.summary(), /ポーラー心拍が70分前で停止/);
  assert.equal(f.summary().match(/受領記録/g).length, 1);
  f.ack({});
  assert.deepEqual((await f.run(70)).pcs[0].reasons, ['ポーラー心拍が130分前で停止']);
});

test('017: 心拍と order の両方がなければ未稼働で通知しない', async t => {
  const f = fixture(t, '017', null);
  const result = await f.run();
  assert.equal(result.pcs[0].alert, false);
  assert.equal(result.appended, false);
  assert.match(f.read('order-backlog-status.md'), /\| 017 .* 未稼働 \|/);
});

test('1台のorder取得失敗でも他PCを計測し、未実行0件の正常と誤報しない', async t => {
  const f = fixture(t, '011', 0);
  const other = fixture(t, '014', 0);
  for (const name of fs.readdirSync(other.dir)) fs.copyFileSync(path.join(other.dir, name), path.join(f.dir, name));
  f.beat(0);
  f.ack({});
  f.write('latest-order-poll-014.md', '');
  f.write('latest-order-poll-014.modified', iso(0));
  f.write('order-pickup-ack-014.json', JSON.stringify({ done: [], executed: [], launched: [] }));
  const base = (await import('./order-pickup-watch.mjs')).fixtureDeps(f.dir);
  const error = new Error('channel gws: HTTP 413 response_too_large');
  const io = { ...base, read: name => name === 'order-011.md' ? Promise.reject(error) : base.read(name) };
  const result = await runCli(['--pcs', '011,014', '--now', iso(0), '--summary-file', path.join(f.dir, 'summary-000.md')], { io });
  assert.equal(result.pcs[0].measurable, false);
  assert.equal(result.pcs[0].inactive, false);
  assert.match(result.pcs[0].reasons[0], /order-011\.md: channel gws: HTTP 413/);
  assert.equal(result.pcs[1].measurable, true);
  assert.equal(result.pcs[1].pending, 0);
  assert.doesNotMatch(f.read('order-backlog-status.md'), /\| 011 .*\| 正常 \|/);
  assert.match(f.read('order-backlog-status.md'), /\| 011 .*order-011\.md: channel gws: HTTP 413/);
});

test('取得失敗はneedsActionにし、1440分間は再通知を抑止する', async t => {
  const f = fixture(t, '011', 0);
  f.beat(0);
  f.ack({});
  const base = (await import('./order-pickup-watch.mjs')).fixtureDeps(f.dir);
  const io = { ...base, read: name => name === 'order-011.md' ? Promise.reject(new Error('channel gws: HTTP 413')) : base.read(name) };
  const run = minute => runCli(['--pcs', '011', '--now', iso(minute), '--summary-file', path.join(f.dir, 'summary-000.md')], { io });
  assert.equal((await run(0)).appended, true);
  assert.match(f.summary(), /対応のお願い（ふわ）/);
  const first = f.summary();
  f.beat(1439);
  assert.equal((await run(1439)).appended, false);
  assert.equal(f.summary(), first);
  f.beat(1440);
  assert.equal((await run(1440)).appended, true);
});

test('重複対策は状況表とsummaryに1件1行で出し、再計測で二重通知しない', async t => {
  const f = fixture(t, '000', 0);
  f.write('order-000.md', '## 指示 20261215-1100-000-unlock-014\n014のロック解除\n## 指示 20261215-1110-000-again\n014のロック解除');
  f.beat(0);
  f.ack({ lastDoneAt: iso(-5) });
  assert.equal((await f.run()).repeats.length, 1);
  assert.equal((await f.run(1)).appended, false);
  for (const text of [f.summary(), f.read('order-backlog-status.md')]) {
    assert.equal(text.match(/同じ対策の繰り返し/g).length, 1);
    assert.match(text, /1110-000-again.*014.*unlock-request.*2回目/);
  }
});

const askCard = ['## EC-transfer 2026-12-15 11:55', '【金さんへ】', '```',
  '次の順でお願いします。', '① 暗証番号を入れる', '```', ''].join('\n');

test('依頼違反は初回だけ通知し、消えた後の再発は通知する。dry-runは書き込まない', async t => {
  const f = fixture(t, '004', null);
  f.write('summary-004.md', askCard + askCard);
  const before = fs.readdirSync(f.dir);
  const dry = await f.run(0, '--dry-run');
  assert.equal(dry.askCards.length, 2);
  assert.deepEqual(fs.readdirSync(f.dir), before);
  assert.equal((await f.run()).appended, true);
  const first = f.summary();
  assert.match(first, /金さんへの依頼の様式違反（R-1682）: 004 EC-transfer — PLACE_LINE_MISSING\+PLACE_SERVICE_UNKNOWN/);
  assert.equal(first.match(/R-1682/g).length, 1);
  assert.doesNotMatch(first, /対応のお願い/);
  const second = await f.run(15);
  assert.deepEqual(second.askCards, dry.askCards);
  assert.equal(second.appended, false);
  assert.equal(f.summary(), first);
  f.write('summary-004.md', '');
  await f.run(30);
  assert.deepEqual(JSON.parse(f.read('order-backlog-state.json')).askCardKeys, []);
  f.write('summary-004.md', askCard);
  assert.equal((await f.run(45)).appended, true);
});

test('取得失敗・走査失敗でも通知履歴を保ち、滞留計測を続ける', async t => {
  const f = fixture(t, '004', 1);
  f.beat(0);
  f.ack({ lastDoneAt: iso(0) });
  f.write('summary-004.md', askCard);
  await f.run();
  const base = (await import('./order-pickup-watch.mjs')).fixtureDeps(f.dir);
  const args = ['--pcs', '004', '--now', iso(1), '--summary-file', path.join(f.dir, 'summary-000.md')];
  const io = { ...base, read: name => name === 'summary-004.md' ? Promise.reject(new Error('offline')) : base.read(name) };
  await runCli(args, { io });
  assert.match(f.read('order-backlog-status.md'), /現在 0 件）\n- 未検査: 004/);
  const result = await runCli(args, { io: base, places: [{}] });
  assert.match(f.read('order-backlog-status.md'), /現在 0 件）\n- 未検査: 004/);
  assert.equal(result.pcs[0].pending, 1);
  assert.match(f.summary(), /依頼様式の走査に失敗: 004 .+/);
  await f.run(2);
  assert.equal(f.summary().match(/R-1682/g).length, 1);
});

test('消えた通知行だけ再通知し、残っている行は再通知しない', async t => {
  const f = fixture(t, '004', null);
  f.write('summary-004.md', askCard + askCard + askCard.replace('EC-transfer', 'EC-other'));
  await f.run();
  const overwritten = f.summary().replace(/^- .*EC-transfer .*$/m, '');
  f.write('summary-000.md', overwritten);
  await f.run(1, '--dry-run');
  assert.equal(f.summary(), overwritten);
  assert.equal((await f.run(2)).appended, true);
  const restored = f.summary();
  assert.equal(restored.match(/004 EC-transfer — /g).length, 1);
  assert.equal(restored.match(/004 EC-other — /g).length, 1);
  assert.equal((await f.run(3)).appended, false);
  assert.equal(f.summary(), restored);
  fs.unlinkSync(path.join(f.dir, 'summary-000.md'));
  assert.equal((await f.run(4)).appended, true);
  assert.equal(f.summary().match(/R-1682/g).length, 2);
});

test('状態表は通知の有無にかかわらず現在の違反を毎回全件載せる', async t => {
  const f = fixture(t, '004', null);
  f.write('summary-004.md', askCard + askCard.replace('EC-transfer', 'EC-other'));
  for (const minute of [0, 1]) {
    const { askCards, appended } = await f.run(minute);
    assert.equal(appended, minute === 0);
    assert.equal(askCards.length, 2);
    assert.ok(f.read('order-backlog-status.md').endsWith([
      '## 金さんへ渡してはいけない依頼（R-1682・現在 2 件）',
      ...askCards.map(card => `- 004 ${card.label}: ${card.messages.join('／')}`),
      '## 書いたのに届いていないカード（R-1684・現在 0 件）', '',
    ].join('\n')));
  }
});

test('状態表は報告ファイルがない未検査のPCと検査済みの0件を区別する', async t => {
  const f = fixture(t, '004', null);
  const heading = '## 金さんへ渡してはいけない依頼（R-1682・現在 0 件）\n';
  await f.run();
  const delivery = '## 書いたのに届いていないカード（R-1684・現在 0 件）\n';
  assert.ok(f.read('order-backlog-status.md').endsWith(
    heading + '- 未検査: 004\n' + delivery + '- 未検査: 004（報告ファイル取得不可）\n'));
  f.write('summary-004.md', '');
  await f.run(1);
  assert.ok(f.read('order-backlog-status.md').endsWith(heading + delivery));
});

test('書いたのに届いていないカードを検出する', async t => {
  const f = fixture(t, '004', null);

  const summaryText = `
## 実行カード EC-004-49（発行：2026-12-15 09:00・期限 …・EC-004-44 の差し替え）
実行者：グロボ

内容
`;
  f.write('summary-004.md', summaryText);

  const mockSearch = async (query) => [];

  await runDelivery(f, 0, mockSearch);

  const statusContent = f.read('order-backlog-status.md');
  assert.ok(statusContent.includes('## 書いたのに届いていないカード（R-1684・現在 1 件）'));
  assert.ok(statusContent.includes('- 004 EC-004-49: グロボ宛・発行から3時間・次の担当=カードを書いた004'));
});

function runDelivery(f, minute, searchCards, pcs = '004') {
  return runCli(['--fixture-dir', f.dir, '--pcs', pcs, '--now', iso(minute),
    '--summary-file', path.join(f.dir, 'summary-000.md')], { searchCards });
}

const executionCard = '## 実行カード EC-1-5（発行：2026-12-15 09:00）\n実行者：グロボ\n';

test('未達の再通知は24時間後、通知が消えた場合は直ちに復元する', async t => {
  const f = fixture(t, '004', null);
  f.write('summary-004.md', executionCard);
  const run = minute => runDelivery(f, minute, async () => []);
  await run(0);
  assert.match(f.summary(), /R-1684）: 004 EC-1-5 — グロボ宛.*。書いた席が届けて、届いた時刻を記録する/);
  assert.equal((await run(1439)).appended, false);
  assert.equal((await run(1440)).appended, true);
  assert.equal(f.summary().match(/R-1684/g).length, 2);
  f.write('summary-000.md', '');
  assert.equal((await run(1441)).appended, true);
  assert.equal((await run(1442)).appended, false);
  assert.equal(f.summary().match(/R-1684/g).length, 1);
  await runDelivery(f, 1443, async () => ({ items: [
    { chatID: '!wrinhfRUHrfLAwlhg7wV:beeper.local', timestamp: iso(0), text: 'EC-1-5' },
  ] }));
  assert.match(f.read('order-backlog-status.md'), /R-1684・現在 0 件）\n$/);
});

test('fixtureの検索未指定と検索失敗は未検査。滞留・様式検査も続行する', async t => {
  const f = fixture(t, '004', 1);
  f.beat(0);
  f.ack({});
  f.write('summary-004.md', executionCard + askCard);
  await f.run();
  assert.match(f.read('order-backlog-status.md'), /R-1684・現在 0 件）\n- 未検査: 004 EC-1-5（fixture/);
  const result = await runDelivery(f, 1, async () => { throw new Error('offline'); });
  assert.equal(result.askCards.length, 1);
  assert.equal(result.pcs[0].pending, 1);
  assert.match(f.read('order-backlog-status.md'), /- 未検査: 004 EC-1-5（offline）/);
  assert.doesNotMatch(f.summary(), /R-1684/);
});

test('検索は全PCで30回まで。上限内は検査し、次の実行では再開する', async t => {
  const f = fixture(t, '004', null);
  f.write('summary-004.md', Array.from({ length: 30 }, (_, i) => executionCard.replace('EC-1-5', 'EC-2-' + i)).join(''));
  f.write('summary-005.md', executionCard);
  let calls = 0;
  const search = async () => { calls++; return []; };
  await runDelivery(f, 0, search, '004,005');
  assert.equal(calls, 30);
  assert.match(f.read('order-backlog-status.md'), /R-1684・現在 30 件）/);
  assert.match(f.read('order-backlog-status.md'), /未検査: 005 EC-1-5（検索回数上限/);
  await runDelivery(f, 1, search, '005');
  assert.equal(calls, 31);
});

test('応答がない検索は45秒で打ち切り、残りも未検査にする', async t => {
  const f = fixture(t, '004', null);
  f.write('summary-004.md', executionCard + executionCard.replace('EC-1-5', 'EC-1-6'));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  await runDelivery(f, 0, () => {
    calls++;
    t.mock.timers.tick(45_000);
    return new Promise(() => {});
  });
  assert.equal(calls, 1);
  const status = f.read('order-backlog-status.md');
  assert.match(status, /R-1684・現在 0 件）/);
  assert.equal(status.match(/未検査: 004 EC-1-[56]（検索時間上限/g).length, 2);
});

test('金さん宛はIDだけの言及を明記し、本文が届いたら状態表から外す', async t => {
  const f = fixture(t, '004', null);
  const body = '画面の右上にある設定ボタンを開き、選択した項目が一覧に表示されることを確認してください。';
  f.write('summary-004.md', executionCard.replace('実行者：グロボ', '【金さんへ】\n' + body));
  const hit = text => ({ chatID: '!Ep7cuzVgYq9LtPfOWU1T:beeper.local', timestamp: iso(0), text });
  await runDelivery(f, 0, async () => [hit('EC-1-5')]);
  for (const text of [f.read('order-backlog-status.md'), f.summary()]) {
    assert.match(text, /004 EC-1-5.*金さん宛.*IDの言及だけで本文は未達/);
  }
  await runDelivery(f, 1, async query => query.length >= 20 && body.startsWith(query) ? [hit(body)] : []);
  assert.match(f.read('order-backlog-status.md'), /R-1684・現在 0 件）\n$/);
});
