import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runSalesSourceStatus } from './sales-source-status.mjs';
import { evaluate } from './cron-liveness-check.mjs';

const now = new Date('2027-01-02T09:00:00Z');
const ago = hours => new Date(now.getTime() - hours * 3600000).toISOString();
const env = { SUPABASE_URL: 'https://sales.example', SUPABASE_SERVICE_ROLE_KEY: 'test-private-key' };
const latest = (column, hours) => Response.json([{ [column]: ago(hours) }], { headers: { 'Content-Range': '0-0/42' } });
const timeout = () => Response.json({ code: '57014' }, { status: 500 });

async function run(args, respond = () => {}, credentials = env) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const table = url.pathname.split('/').at(-1);
    const params = Object.fromEntries(url.searchParams);
    calls.push({ table, params, options });
    return await respond(table, params) ?? (params.or ? Response.json([]) : latest(params.select, 1));
  };
  let output;
  const code = await runSalesSourceStatus(args, {
    env: credentials, home: 'unused-test-home', fetchImpl, now, stdout: value => { output = value; },
  });
  assert.ok(calls.every(c => c.options.method === 'GET' && c.options.redirect === 'error'));
  assert.doesNotMatch(output, /test-private-key/);
  return { calls, code, output, ...(args.includes('--json') && JSON.parse(output)) };
}

test('上限ちょうどは鮮度内。JST・件数と出どころごとの条件を表示し --check は0', async () => {
  const { sources, code, calls } = await run(['--json', '--check'], (table, p) =>
    latest(p.select, table === 'deals' ? 3 : p.channel === 'eq.proni' ? 54 : 30));
  assert.equal(code, 0);
  assert.equal(calls.length, 5);
  assert.deepEqual(calls.map(c => c.params.channel).filter(Boolean), ['eq.proni', 'ilike.gmail*', 'eq.line']);
  assert.equal(calls.find(c => c.table === 'deals').params.system_of_record, 'eq.sheet');
  assert.ok(calls.every(c => c.params.limit === '1' && c.params.order === c.params.select + '.desc.nullslast'
    && c.options.headers.Prefer === 'count=exact'));
  assert.equal(sources[0].latestJst, '2027-01-01 12:00:00 JST');
  assert.equal(sources.filter(s => s.status === '鮮度内' && s.count === 42).length, 5);
});

test('tl;dv は取り込み対象外と明記し、未取り込みだけでは監視を止めない', async () => {
  const { output, code } = await run(['--check']);
  assert.match(output, /tl;dv.*取り込み対象外.*営業アプリに無い.*tl;dv を直接見ること/);
  assert.equal(code, 0);
});

test('11日前の PRONI は上限超過。既定表示は0、--check は2', async () => {
  const respond = table => table === 'proni_leads' ? latest('scraped_at', 264) : undefined;
  const { code, output } = await run([], respond);
  assert.equal(code, 0);
  assert.match(output, /2026-12-22 18:00:00 JST.*264時間.*30時間.*上限超過/);
  assert.equal((await run(['--check'], respond)).code, 2);
});

test('取得失敗を0件や鮮度内と扱わず、失敗本文を出さず、ほかの情報源は取得する', async () => {
  const { sources, code, output } = await run(['--json', '--check'], (table, p) => {
    if (table === 'proni_leads') return new Response('test-private-key', { status: 403 });
    if (table === 'deals') throw new Error('test-private-key');
    if (p.channel === 'eq.line') return Response.json({ unexpected: true });
  });
  assert.equal(code, 2);
  assert.equal(sources.filter(s => s.status === '取得失敗' && s.count === null).length, 3);
  assert.equal(sources.find(s => s.id === 'gmail').status, '鮮度内');
  assert.doesNotMatch(output, /"count": 0/);
});

test('空の表・壊れた時刻・未来の時刻は鮮度不明として --check で検知する', async () => {
  for (const rows of [[], [{ scraped_at: 'bad' }], [{ scraped_at: ago(-1) }]]) {
    const result = await run(['--json', '--check'], table => table === 'proni_leads' ? Response.json(rows) : undefined);
    assert.equal(result.sources[0].status, '取得失敗');
    assert.equal(result.code, 2);
  }
});

test('資格情報不足では通信せずに取得失敗とする', async () => {
  const { code, output, calls } = await run([], undefined, {});
  assert.equal(calls.length, 0);
  assert.equal(code, 2);
  assert.match(output, /取得失敗/);
});

test('全件集計の時間切れ後は直近の最新時刻のみを使い、部分件数を総数にしない', async () => {
  for (const [hours, status, expectedCode] of [[1, '鮮度内', 0], [31, '上限超過', 2], [null, '取得失敗', 2]]) {
    const { sources, code, calls } = await run(['--json', '--check'], (table, p) => {
      if (p.channel !== 'ilike.gmail*') return;
      if (!p.created_at) return timeout();
      return hours === null ? Response.json([]) : latest('created_at', hours);
    });
    const gmail = sources.find(s => s.id === 'gmail');
    assert.equal(gmail.status, status);
    assert.equal(gmail.count, null);
    assert.equal(code, expectedCode);
    assert.equal(calls.at(-1).params.created_at, 'gte.' + ago(60));
  }
});

test('--deal で古い PRONI 案件の行と出どころ全体の最終取得・一次情報を併記する', async () => {
  const { output, calls } = await run(['--deal', 'テスト社'], (table, p) => {
    if (table === 'proni_leads') return p.or
      ? Response.json([{ case_no: '12345', status: '当選', scraped_at: ago(900) }])
      : latest('scraped_at', 264);
  });
  assert.match(output, /proni_leads.*12345.*当選.*2026-12-22 18:00:00 JST.*上限超過.*古い：一次情報（imitsu.jp マイページ）を直接見ること/);
  const queries = calls.filter(c => c.params.or);
  assert.equal(queries.length, 3);
  assert.match(queries[0].params.or, /raw_text\.imatch\."テスト社"/);
  assert.ok(queries.every(c => c.params.limit === '5' && !/body|raw_text/.test(c.params.select)));
});

test('案件マスター・Gmail 系・LINE・PRONI を区別し、各テーブル5行まで返す', async () => {
  const { deal, code } = await run(['--json', '--check', '--deal', '会社'], (table, p) => {
    if (!p.or) return;
    if (table === 'deals') return Response.json(Array.from({ length: 7 }, (_, deal_no) => ({ deal_no, system_of_record: 'sheet' })));
    if (table === 'channel_messages') return Response.json(['gmail', 'gmail_team', 'line', 'proni'].map(channel => ({ channel })));
  });
  assert.equal(code, 0);
  assert.deepEqual(deal.hits.map(hit => hit.source.id), [...Array(5).fill('deals'), 'gmail', 'gmail', 'line', 'proni_messages']);
  assert.ok(deal.hits.every(hit => hit.source.status === '鮮度内' && !hit.source.note));
});

test('全検索が成功して該当なしの場合だけ営業アプリに無いとし、一次情報を列挙する', async () => {
  const { deal } = await run(['--json', '--deal', '該当なし']);
  assert.equal(deal.message, '営業アプリに無い');
  assert.deepEqual(deal.primary, ['imitsu.jp マイページ', 'imitsu.jp メッセージ', 'Gmail', '案件一覧マスター（シート）', 'LINE グループ', 'tl;dv']);
});

test('一部検索で障害が起きてもほかの一致行を残し、不在と断定しない', async () => {
  const { deal, code } = await run(['--json', '--check', '--deal', '会社'], (table, p) => {
    if (!p.or) return;
    if (table === 'channel_messages') return new Response('test-private-key', { status: 503 });
    if (table === 'proni_leads') return Response.json([{ case_no: '123' }]);
  });
  assert.equal(code, 2);
  assert.equal(deal.hits[0].row.case_no, '123');
  assert.deepEqual(deal.failed, ['channel_messages']);
  assert.match(deal.message, /取得失敗/);
  assert.doesNotMatch(deal.message, /営業アプリに無い/);
});

test('本文検索がタイムアウトしたら期間を分割し、新しい区間から5件で打ち切る', async () => {
  const { deal, calls } = await run(['--json', '--deal', '会社'], (table, p) => {
    if (table !== 'channel_messages') return;
    if (p.order === 'created_at.asc') return latest('created_at', 1000);
    if (!p.or) return;
    if (!p.created_at) return timeout();
    return Response.json(Array.from({ length: 5 }, (_, id) => ({ id, channel: 'line' })));
  });
  assert.equal(deal.hits.length, 5);
  assert.equal(calls.filter(c => c.params.and).length, 1);
  assert.deepEqual(deal.failed, []);
});

test('分割検索は古い側も漏れなく調べ、途中の障害を該当なしと扱わない', async () => {
  for (const fail of [false, true]) {
    const { deal, calls } = await run(['--json', '--deal', '会社'], (table, p) => {
      if (table !== 'channel_messages') return;
      if (p.order === 'created_at.asc') return latest('created_at', 1000);
      if (!p.or) return;
      if (!p.created_at) return timeout();
      if (p.created_at !== 'gte.' + ago(1000)) return Response.json([]);
      return fail ? new Response('', { status: 503 }) : Response.json([{ id: 'old', channel: 'line' }]);
    });
    const [recent, older] = calls.filter(c => c.params.and);
    assert.equal(older.params.and, '(created_at.lt.' + recent.params.created_at.slice(4) + ')');
    if (fail) assert.match(deal.message, /取得失敗/);
    else assert.equal(deal.hits[0].row.id, 'old');
  }
});

test('正規表現・or 式の記号を検索語としてエスケープする', async () => {
  const { calls } = await run(['--deal', 'a.*"),b']);
  const query = calls.find(c => c.params.or).params.or;
  assert.equal(query, '(raw_text.imatch.' + JSON.stringify('a\\.\\*"\\),b') + ')');
  await assert.rejects(run(['--deal', '  ']));
  await assert.rejects(run(['--deal']));
});

test('cron-watch の PRONI は日次1件で、既存の見張りが停止を検知する', () => {
  const entries = JSON.parse(readFileSync(new URL('./cron-watch.json', import.meta.url), 'utf8'));
  const proni = entries.filter(e => e.workflow === 'proni-sync.yml');
  assert.equal(proni.length, 1);
  assert.equal(proni[0].repo, 'kimkon1011/aujust-sales-automation');
  assert.equal(proni[0].everyDays, 1);
  const key = proni[0].repo + '#' + proni[0].workflow;
  assert.equal(evaluate(proni, { [key]: ago(264) }, now.getTime())[0].status, 'stale');
  assert.equal(evaluate(proni, { [key]: ago(24) }, now.getTime())[0].status, 'ok');
});
