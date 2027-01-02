import test from 'node:test';
import assert from 'node:assert/strict';
import { readLedger } from './recurring-delivery-coverage.mjs';
import { declaresRecurringDelivery, gateVerdict, runGate } from './recurring-delivery-gate.mjs';

const yahoo = readLedger().entries.find(row => row.id === 'yahoo-kantan-monthly-statement');
// 従来の期間単位の検査は、取引指定のない台帳で検証する。
const e = { ...yahoo, requiredPeriods: ['2026-10'], requiredItems: undefined,
  acceptance: { ...yahoo.acceptance, form: { unit: 'per-period', view: '月ごとの明細PDF' }, status: 'confirmed', confirmedBy: yahoo.recipient } };
const ledger = { entries: [e] };
const text = '10月分から毎月明細を置きます。https://drive.google.com/drive/folders/' + e.destination.folderId;
const good = [{ id: e.id, ok: true, missing: [] }];

test('宣言語と通常の完了報告を区別し、通常報告は実測不要', async () => {
  for (const line of [
    '12月分はDriveへ入れた。今後は毎月前月分を入れる', '毎月5日に前月分を自動で追加するようにしました',
    'これからは毎週月曜にレポートをお届けします', '今後は毎月前月分を入れます', '毎週集計を報告します',
    '定期的に資料を共有します', '今後は明細を送ります', '定期ジョブで毎月５日に請求書を格納する',
    '定期便で資料を届ける', '毎朝前日分を置くようにした', '毎営業日にPDFをアップロードするようにします',
    '毎回議事録を提出する', '月次データを配信します', '週次の一覧をお届けする', '毎年書類を送る',
  ]) assert.ok(declaresRecurringDelivery(line), line);
  for (const line of [
    '毎月入れます', '毎週報告します', '定期的に共有します', '今後は送ります', '定期ジョブ', '定期便', '毎月５日',
    '毎月5日が支払日です', '定期ジョブが止まっていました', '毎月の集計が完了しました。別件を送ります。',
    '資料を置きました。完了です。', '毎週の会議資料を送ってください', '今後は気をつけます', '毎月の明細は送りません',
    '毎月の明細を送りますか', '毎月の明細を送る？', '毎月の明細を送りました', '毎月の明細を入れました',
    '毎月の明細を送るようにしてください', '毎月の明細です\n別件を送ります',
  ]) {
    assert.equal(declaresRecurringDelivery(line), false, line);
    assert.equal((await runGate(line, { get ledger() { assert.fail('台帳を読まない'); }, listNames: assert.fail })).ok, true);
  }
});

test('Driveで登録・起点・実測・網羅を全て要求し、正常なら通す', () => {
  assert.equal(gateVerdict(text, ledger, good).ok, true);
  const url = 'https://drive.google.com/open?id=' + e.destination.folderId;
  for (const draft of ['10月から毎月 ' + url + ' に明細を置きます', '10月から毎月明細を置きます（' + url + '）']) {
    assert.equal(gateVerdict(draft, ledger, []).ok, false);
    assert.equal(gateVerdict(draft, ledger, good).ok, true);
  }
  assert.equal(gateVerdict(text + 'x', ledger, good).ok, false);
  assert.equal(gateVerdict(text, { entries: [{ ...e, coverageStart: undefined }] }, good).ok, false);
  assert.equal(gateVerdict(text, ledger, []).ok, false);
  assert.equal(gateVerdict(text, ledger, [{ id: e.id, ok: false, missing: ['2026-10'] }]).ok, false);
});

test('メール未登録や複数宛先の一部未登録を止め、登録済みは通す', () => {
  const mail = '10月から毎週レポートを reports@example.org に送ります';
  assert.equal(gateVerdict(mail, ledger, good).ok, false);
  assert.equal(gateVerdict(text + '\n' + mail, ledger, good).ok, false);
  const registered = { entries: [{ ...e, destination: { kind: 'mail', email: 'reports@example.org' } }] };
  assert.equal(gateVerdict(mail, registered, good).ok, true);
});

test('該当先だけを実測し、取得失敗は保留', async () => {
  const other = { ...e, id: 'other', destination: { kind: 'drive-folder', folderId: 'other' } };
  const options = { ledger: { entries: [e, other] }, now: new Date('2027-01-10') };
  const seen = [];
  const verdict = await runGate(text, { ...options, listNames: async row => {
    seen.push(row.id);
    return ['2026-10', '2026-11', '2026-12'];
  } });
  assert.equal(verdict.ok, true);
  assert.deepEqual(seen, [e.id]);
  assert.equal((await runGate(text, { ...options, listNames: async () => { throw Error('取得失敗'); } })).ok, false);
});

test('起点が12月、配置も12月分だけなら期待0件でも10月の指定があっても保留', async () => {
  for (const requiredPeriods of [undefined, ['2026-10']]) {
    const row = { ...e, coverageStart: '2026-12', requiredPeriods };
    const verdict = await runGate('12月分はDriveへ入れた。今後は毎月前月分を入れる', {
      ledger: { entries: [row] }, deliveryIds: [row.id], now: new Date('2026-12-28T13:26+09:00'),
      listNames: async () => ['2026-12.pdf'],
    });
    assert.equal(verdict.ok, false);
    assert.match(verdict.reason, requiredPeriods ? /2026-10/ : /期待期間が0件/);
  }
});

test('本文に宛先がなくても台帳IDで照合し、未登録・未確認の混在は保留、重複は1回だけ実測', async () => {
  const draft = '10月から毎月明細を置きます。';
  const other = { ...e, id: 'other', destination: { kind: 'mail', address: 'reports@example.org' } };
  const both = { entries: [e, other] };
  assert.equal(gateVerdict(draft, ledger, good, [e.id]).ok, true);
  assert.equal(gateVerdict(draft, ledger, good, [e.id, 'unknown']).ok, false);
  assert.equal(gateVerdict(draft, both, good, [e.id, other.id]).ok, false);
  assert.equal(gateVerdict(text + 'x', ledger, good, [e.id]).ok, false);
  const seen = [];
  const options = { ledger: both, now: new Date('2027-01-10'), deliveryIds: [e.id, other.id, e.id],
    listNames: async row => { seen.push(row.id); return ['2026-10', '2026-11', '2026-12']; } };
  assert.equal((await runGate(text, options)).ok, true);
  assert.deepEqual(seen, [e.id, other.id]);
  assert.equal((await runGate(draft, { ...options, deliveryIds: ['unknown'] })).ok, false);
});

test('12/28のHTML報告は全月配置済みでも起点が必要。hrefだけの宛先も拾う', async () => {
  const html = `<p>辻さん、お疲れ様です。Yahoo!かんたん決済の明細の件です。</p>
<p>・置き場所：Yahoo!かんたん決済明細<br>
<a href="https://drive.google.com/drive/folders/1EhGbsPTL2IY-dB8tubNNzqJNGx57WGXM">https://drive.google.com/drive/folders/1EhGbsPTL2IY-dB8tubNNzqJNGx57WGXM</a><br>
・2026年12月分は、すでにPDFで入れてあります。<br>
・今後も毎月5日ごろに、前月分を同じフォルダへ入れます<br>
</p>`;
  const options = { ledger, now: new Date('2027-01-10'), listNames: async () => ['2026-10', '2026-11', '2026-12'] };
  assert.ok(declaresRecurringDelivery(html));
  const result = await runGate(html, options);
  assert.equal(result.ok, false);
  assert.match(result.reason, /yahoo-kantan-monthly-statement の起点（2026-10）.*本文/);
  const fixed = html.replace('明細の件', '2026年10月分からの明細の件');
  const sample = fixed + '<a href="https://drive.google.com/file/d/detail">詳細</a>';
  const inspect = patch => gateVerdict(sample, { entries: [{ ...yahoo, acceptance: { ...yahoo.acceptance, ...patch } }] }, good);
  assert.match(inspect({}).reason, /見本/);
  assert.match(inspect({ status: 'correction-requested', correction: { requestedAt: '2026-12-28',
    what: '一覧から詳細へ', owner: '018', dueAt: '2026-12-30' } }).reason, /修正依頼/);
  assert.ok(inspect({ status: 'confirmed', confirmedBy: yahoo.recipient }).ok);
  assert.ok((await runGate(fixed, options)).ok);
  const link = html.replace(/>https:[^<]+</, '>こちら<');
  assert.match((await runGate(link.replace('href=', 'title="10月から" href='), options)).reason, /起点/);
  assert.match((await runGate(link + '<style>/* 10月から */</style>', options)).reason, /起点/);
  assert.ok((await runGate(link + '１０月分から', options)).ok);
});

test('丁寧な宣言、連用形、HTMLの文境界と実体参照', () => {
  for (const line of ['毎月明細をお送りする', '毎月明細をお送りします', '毎月明細をお入れします',
    '毎月前月分を同じフォルダへ入れ、連絡します', '毎週PDFを置き、完了を知らせます',
    '<div>毎月<b>明細</b>をお送りします&nbsp;以上</div>']) assert.ok(declaresRecurringDelivery(line), line);
  for (const line of ['毎月入れ、連絡します', 'PDFを置き、連絡します', '毎週資料をお送りしますか？',
    '毎月明細</li><li>別件を置き、連絡します', '毎月資料</div>送ります', '毎月資料</p>送ります',
    '毎月資料<BR />送ります']) assert.equal(declaresRecurringDelivery(line), false, line);
});

test('各周期の起点は数字の境界・明示年を照合し、全角も認める', () => {
  for (const [period, coverageStart, pass, fail] of [
    ['monthly', '2026-10', ['10月分から','２０２６年１０月から','2026-10から','10月〜','10月・11月・12月分'], ['2025年10月から','2026-100']],
    ['monthly', '2026-02', ['２月から','02月から'], ['12月分から','１２月分から']],
    ['yearly', '2024', ['２０２４年'], ['12024年','2025年']],
    ['daily', '2026-10-05', ['10月5日','１０/５','2026-10-05'], ['10/15','10/50','10月5件','2025年10月5日']],
    ['weekly', '2026-W41', ['10月5日','10/5','2026-10-05','２０２６-W４１'], ['2026-W410','10月6日']],
    ['weekly', '2026-10-08', ['10月5日','10/8','2026-W41'], ['10月9日']],
  ]) {
    const row = { ...e, period, coverageStart, periodPattern: undefined, requiredPeriods: undefined };
    for (const value of [...pass, ...fail]) {
      const verdict = gateVerdict(value + '。毎月明細を送ります', { entries: [row] }, good, [e.id]);
      assert.equal(verdict.ok, pass.includes(value), value + ' ' + verdict.reason);
    }
  }
});

test('共用フォルダでは全行の実測を優先し、週初と初回報告日のどちらも通す', () => {
  const entries = readLedger().entries.filter(row => row.id.startsWith('lahaina-')).map(row => ({ ...row,
    acceptance: { ...row.acceptance, status: 'confirmed', confirmedBy: row.recipient } }));
  const draft = '毎週レポートを置きます。' + entries[0].destination.folderId;
  const gaps = entries.map(({ id }) => ({ id, ok: true }));
  const inspect = prefix => gateVerdict(prefix + draft, { entries }, gaps);
  assert.match(inspect('10月から').reason, /weekly-report.*起点/);
  assert.match(inspect('2026-W41から').reason, /monthly-review.*起点/);
  for (const start of ['10月5日','10月8日']) assert.ok(inspect('10月分から。週次は' + start + 'から。').ok);
  gaps[1].ok = false;
  assert.match(inspect('').reason, /monthly-review.*網羅性/);
});

test('直接リンクは指定フォルダかつ対象宛先または宛先不明のときだけ要求', async () => {
  const folder = 'こちらです。https://drive.google.com/drive/folders/';
  const body = folder + yahoo.destination.folderId;
  const recipient = 'keiri2@orgiast.jp';
  for (const to of [recipient, undefined]) {
    assert.match((await runGate(body, { recipient: to })).reason, /ファイルごとの直接リンク/);
  }
  assert.ok((await runGate(folder + readLedger().entries[1].destination.folderId, { recipient })).ok);
  assert.ok((await runGate(body, { recipient: 'other@example.org' })).ok);
  assert.ok((await runGate(body + '\nhttps://drive.google.com/file/d/a\nhttps://drive.google.com/file/d/b', { recipient })).ok);
});
