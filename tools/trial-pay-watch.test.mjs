import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from './lib/jp-business-days.mjs';
import { attendance, contract, deadlines, hash, headers, months, notification, parseDoc, payroll, review } from './lib/trial-pay-core.mjs';
import { google, run, sync } from './trial-pay-watch.mjs';
import { TASK_NAME, TASK_TIME, taskCommand } from './trial-pay-watch-register.mjs';

const row = ['', '架空 花子','hana@example.invalid','架空住所','2026/10/01','2026-10-31','','','','','短期','発行済です','https://docs.google.com/document/d/fiction/edit'];
const doc = '時間給：１，２００円 賃金支払日：翌月２５日 週所定労働時間 ２０時間 更新しない';
const sheet = [['1日','21:00','6:00','','','9:00'],['時給','時間','','給与合計'],['1200','9:00','','13,199円']];
const c = { ...contract(row),doc:parseDoc(doc),books:{ '2026-10':attendance(sheet,'2026-10',contract(row)) } };
const today = '2026-11-25';
const key = hash('hana@example.invalid|2026-10-01|2026-10');
const ledgerRow = (...manual) => [key,...Array(16).fill(''),...manual];
const inspect = (person = c, manual = [], day = today) => review([person],[headers,ledgerRow(...manual)],day)[0];
const shifts = (start, count, worked) => Array.from({length:count},(_,i) => ({ date:addDays(start,i),worked }));

test('土日・連休・年始の各締切、年越しと月末', () => {
  assert.equal(deadlines('2026-06').pay,'2026-07-24');
  assert.equal(deadlines('2026-09').pay,'2026-10-23');
  assert.equal(deadlines('2026-04').attendance,'2026-05-01');
  assert.equal(deadlines('2026-11').approval,'2026-12-22');
  assert.equal(deadlines('2026-10').approval,'2026-11-19');
  assert.equal(deadlines('2026-12').pay,'2027-01-25');
  assert.deepEqual(months({start:'2026-12-31',end:'2027-02-01'}),['2026-12','2027-01','2027-02']);
});

test('契約文の全角、更新、出勤簿の給与合計と1円差', () => {
  assert.deepEqual(c.doc,{ rate:1200,payday:'翌月25日',weekly:'20時間',renewal:'更新しない' });
  assert.equal(parseDoc('更新する場合').renewal,'更新する場合');
  assert.equal(inspect().cells[13],13200);
  assert.ok(inspect().warnings.includes('金額差'));
  assert.equal(inspect().cells[0],key);
});

test('始業・終業が両方空なら契約期間内外とも実働の残りや数式エラーを無視する', () => {
  const book = attendance([
    ['1日','','','','','23:00'], ['2日','','','','','#REF!'], ['3日','','','','','23:00'],
  ],'2026-10',{...c,start:'2026-10-02'});
  assert.deepEqual(book,{days:[],outsideDays:[],error:false,hasInput:false,total:null});
  for (const times of [['9:00',''],['','18:00']]) {
    const partial = attendance([['2日',...times,'','','8:00']],'2026-10',c);
    assert.equal(partial.error,true);
    assert.equal(partial.hasInput,true);
  }
});

test('全角時刻で実働が #VALUE! ならE列の休憩を引き、給与に反映して警告も残す', () => {
  const book = attendance([['1日','9：00','18：00','','１：００','#VALUE!']],'2026-10',c);
  assert.deepEqual(book.days,[{date:'2026-10-01',worked:480,night:0}]);
  const result = inspect({...c,books:{'2026-10':book}});
  assert.equal(result.cells[13],9600);
  assert.ok(result.warnings.includes('出勤簿エラー'));
});

test('全角時刻の翌朝終業でも休憩を引き、深夜時間を集計する', () => {
  const book = attendance([['1日','２１：００','６：００','','１：００','#VALUE!']],'2026-10',c);
  assert.deepEqual(book.days,[{date:'2026-10-01',worked:480,night:420}]);
  assert.equal(book.error,true);
});

test('休みの行は実働が残っても数えず、読めない休憩から実働を推測しない', () => {
  const book = attendance([
    ['1日','休み','休み','','','23:00'], ['2日','休み','','','','23:00'],
    ['3日','9：00','18：00','','不明','#VALUE!'],
  ],'2026-10',c);
  assert.deepEqual(book.days,[]);
  assert.equal(book.error,true);
});

test('日8時間と深夜、週40時間の超過は二重に加算しない。第7日は35%', () => {
  const sum = days => payroll(days,1200).get('2026-10').amount;
  assert.equal(sum(shifts('2026-10-04',1,540)),11100);
  assert.equal(sum(shifts('2026-10-04',6,480)),(40+8*1.25)*1200);
  assert.equal(sum(shifts('2026-10-04',7,480)),(40+8*1.25+8*1.35)*1200);
  assert.equal(sum(shifts('2026-10-04',6,540)),(40+14*1.25)*1200);
  assert.equal(sum([{date:'2026-10-04',worked:120,night:120}]),3000);
  assert.equal(payroll(shifts('2026-10-04',2,1),1210).get('2026-10').amount,41);
});

test('月境界でも日曜起算で集計し最低賃金を勤務日に切替', () => {
  const wages = [{from:'2026-10-01',yen:1201},{from:'2026-01-01',yen:1200}];
  const p = payroll(shifts('2026-09-27',6,480),1200,wages);
  assert.equal(p.get('2026-09').low,false);
  assert.equal(p.get('2026-10').low,true);
  assert.equal(p.get('2026-10').amount,21600);
  assert.ok(review([c],[],today,wages)[0].warnings.includes('最低賃金割れ'));
});

test('重複は同じ人の期間が重なる場合だけ。NGは3日前から開始後に切替', () => {
  const ng = {...c,status:'NG: 入力不足',url:''};
  assert.deepEqual(inspect(ng,[],'2026-09-27').warnings,['金額差']);
  assert.ok(inspect(ng,[],'2026-09-28').warnings.includes('契約書未発行'));
  assert.ok(inspect(ng,[],'2026-10-01').warnings.includes('開始済みなのに未発行'));
  const other = {...c,start:'2026-10-31'};
  assert.ok(review([c,other],[],today).every(i => i.warnings.includes('契約の重複')));
  for (const b of [{...other,mail:'other@example.invalid'},{...other,start:'2026-11-01',end:'2026-11-02'}]) {
    assert.ok(review([c,b],[],today).every(i => !i.warnings.includes('契約の重複')));
  }
});

test('勤務不明、勤務なし確認、実働あり、支払実績ありを区別', () => {
  const missing = {...c,books:{}};
  assert.deepEqual(inspect(missing,[],'2026-10-07').warnings,[]);
  assert.deepEqual(inspect(missing,[],'2026-10-08').warnings,['出勤簿なし','勤務の有無を確認']);
  assert.deepEqual(inspect(missing).warnings,['出勤簿なし','勤務の有無を確認']);
  assert.deepEqual(inspect(missing,[today]).warnings,[]);
  assert.ok(inspect(c,[today]).warnings.includes('未払い'));
  assert.deepEqual(inspect(c,['',13200,today,today,today]).warnings,['金額差','精算連絡なし']);
  assert.deepEqual(inspect(c,['',13200,today,today,today,'証拠',today]).warnings,['金額差']);
  const broken = attendance([['2日','9:00','','','','#REF!']],'2026-10',c);
  assert.ok(inspect({...c,books:{'2026-10':broken}}).warnings.includes('出勤簿エラー'));
});

test('前日と同じ警告は重大な2種だけ再通知。同日再実行は抑止', () => {
  const items = [inspect({...c,status:'ERROR',url:''})];
  const first = notification(items,[],today);
  assert.match(first.lines[0],/承認未記録/);
  assert.deepEqual(notification(items,[],today,first.state).lines,[]);
  const next = notification(items,[],addDays(today,1),first.state);
  assert.match(next.lines[0],/開始済みなのに未発行、未払い/);
  assert.doesNotMatch(next.lines[0],/承認|金額/);
});

function fixture() {
  const ledger = [], events = [], logs = [], notices = [], users = [];
  let state;
  const config = { contractSheetId:'answers',contractTab:'回答',managementSheetId:'ledger',managementTab:'管理',sinceStart:'2026-10-01' };
  const io = {
    read: async id => structuredClone(id === 'answers' ? [['見出し'],row] : id === 'ledger' ? ledger : sheet),
    doc: async () => doc,
    list: async user => { users.push(user); return [{id:'book',name:'架空花子 出勤簿'}]; },
    tabs: async () => ['10'],
    write: async (id,data) => {
      events.push('write');
      assert.equal(id,'ledger');
      for (const {range,values:[cells]} of data) {
        const match = range.match(/^'管理'!A(\d+):([QZ])\1$/);
        const n = Number(match[1])-1;
        assert.equal(match[2],n ? 'Q':'Z');
        assert.equal(cells.length,n ? 17:26);
        ledger[n] = [...cells,...(ledger[n]?.slice(cells.length) ?? [])];
      }
    },
  };
  const deps = { today, io, log:s => logs.push(s),error:s => logs.push(s),
    storage:{config:()=>config,previous:()=>state,save:s=>{state=s; events.push('save');}},
    notify:async (_,o)=>{ notices.push(o); events.push('notify'); },
    heartbeat:async h=>{ assert.equal(h.job,TASK_NAME); events.push(h.ok?'ok':'failed'); } };
  return {ledger,events,logs,notices,users,deps,io,config};
}

test('同期は数値を小数2桁で書き、シートの丸めだけを許容する',async () => {
  const check = async (column,value) => {
    const f = fixture();
    const item = inspect();
    item.cells[12] = 14247.333333333334;
    const read = f.io.read;
    f.io.read = async (...args) => {
      const rows = await read(...args);
      if (rows.length) rows[1][column] = value;
      return rows;
    };
    await sync(f.io,f.config,[],[item]);
    assert.equal(f.ledger[1][12],14247.33);
  };
  await check(12,14247.3333333333);
  await assert.rejects(check(12,14247.34));
  await assert.rejects(check(1,c.name+' '));
  await assert.rejects(check(11,'09:00'));
});

test('Google同期は書き込み後だけ表示形式に依存しない数値を読み戻す',async () => {
  const reads = [];
  const item = inspect();
  const api = google(async ()=>'fake',async (_,url,opts) => {
    if (opts?.body) return {};
    const mode = new URL(url).searchParams.get('valueRenderOption');
    reads.push(mode);
    return {json:async()=>({values:mode === 'UNFORMATTED_VALUE' ? [headers,item.cells] : []})};
  });
  await sync(api,fixture().config,[],[item]);
  assert.deepEqual(reads,[null,'UNFORMATTED_VALUE']);
});

test('重複回答をまとめて空行と末尾に連番で追加し、既存行と手入力を守る',async () => {
  const f = fixture();
  const manual = ['確認',13200,today,today,today,'証拠',today,'加入','備考'];
  const note = [...Array(25).fill(''),'手入力'];
  f.ledger.push(headers,note,[],ledgerRow(...manual));
  const person = n => ['', '架空'+n,n+'@example.invalid',...row.slice(3)];
  const read = f.io.read;
  f.io.read = async id => id === 'answers'
    ? [['見出し'],person(1),person(1),row,person(2),person(2),person(3)] : read(id);
  assert.equal(await run(f.deps),0);
  assert.deepEqual(f.ledger[1],note);
  assert.equal(f.ledger[3][0],key);
  assert.deepEqual(f.ledger[3].slice(17),manual);
  assert.deepEqual(f.ledger.slice(2).map(r=>r[1]),['架空1',c.name,'架空2','架空3']);
});

test('dry-run は書込・通知・心拍・履歴なし。通常出力は氏名と金額なし',async () => {
  const f = fixture();
  assert.equal(await run({...f.deps,dryRun:true}),0);
  assert.deepEqual(f.events,[]);
  assert.match(f.logs[0],/対象 1人/);
  assert.equal(await run(f.deps),0);
  assert.doesNotMatch(f.logs.join(''),/架空|1200|13199|13200|hana/);
  assert.doesNotMatch(f.notices[0].text,/1200|13199|13200|hana|住所/);
  assert.match(f.notices[0].text,/未払い.*\nほか：.*\n.*authuser=kim@orgiast.jp/);
  assert.equal(await run({...f.deps,dryRun:true,show:true}),0);
  assert.match(f.logs.at(-1),/架空 花子.*13200/);
});

test('新規・並べ替え・既存の記入欄9列を保護し、翌日は未払いだけ通知',async () => {
  const f = fixture();
  assert.equal(await run(f.deps),0);
  assert.deepEqual(f.ledger[0],headers);
  const manual = ['',13200,today,today,'','証拠','','加入','備考'];
  f.ledger[1].push(...manual);
  f.ledger.splice(1,0,['old','架空 太郎']);
  assert.equal(await run({...f.deps,today:'2026-11-26'}),0);
  assert.deepEqual(f.ledger[1],['old','架空 太郎']);
  assert.equal(f.ledger[2][0],key);
  assert.deepEqual(f.ledger[2].slice(17),manual);
  assert.equal(f.notices.length,2);
  assert.doesNotMatch(f.notices[1].text,/金額差/);
  assert.match(f.notices[1].text,/未払い/);
});

test('出勤簿の代理読取と両方失敗時の件数、読取エラーに個人情報を含めない',async () => {
  const f = fixture();
  f.io.tabs = async (_,u) => { if (u.startsWith('kim@')) throw Error('架空 花子'); return ['10']; };
  assert.equal(await run(f.deps),0);
  assert.deepEqual(f.users,['kim@orgiast.jp','seisaku-team@orgiast.jp']);
  assert.match(f.notices[0].text,/未払い/);
  f.io.tabs = async () => { throw Error('架空 花子'); };
  assert.equal(await run({...f.deps,today:'2026-11-26'}),0);
  assert.match(f.notices[1].text,/読めなかった対象 1件/);
  assert.doesNotMatch(f.notices[1].text,/未払い/);
  assert.doesNotMatch(f.logs.join(''),/架空/);
});

test('回答シート障害と照合不一致は通知し失敗。dry-run障害は通知しない',async () => {
  for (const mode of ['read','write']) {
    const f = fixture();
    f.io[mode] = async () => { if (mode==='read') throw Error('架空 花子 13200'); };
    assert.equal(await run(f.deps),1);
    assert.deepEqual(f.events,['notify','failed']);
    assert.doesNotMatch(f.logs.join(''),/架空|13200/);
    if (mode==='read') {
      assert.match(f.notices[0].text,/回答シートを読めなかった/);
      assert.equal(await run({...f.deps,dryRun:true}),1);
      assert.equal(f.notices.length,1);
    }
  }
});

test('設定なしは明示的に失敗。タスク名と時刻',async () => {
  const f = fixture();
  f.deps.storage.config = () => null;
  assert.equal(await run(f.deps),1);
  assert.match(f.logs[0],/config.json/);
  assert.equal(TASK_NAME,'OrgiastTrialPayWatch');
  assert.equal(TASK_TIME,'07:20');
  assert.match(taskCommand({home:'/fake'}).task,/trial-pay-watch.mjs"/);
});

test('Googleアダプタは指定スコープ、Doc書き出し、ページ送り、RAWで更新',async () => {
  const requests = [];
  const api = google(async ({impersonate,scope}) => {
    assert.equal(scope,'https://www.googleapis.com/auth/drive');
    return impersonate;
  },async (user,url,opts) => {
    requests.push({user,url,opts});
    return {text:async()=>doc,json:async()=>({files:[{name:'出勤簿'}],nextPageToken:url.includes('pageToken')?null:'second'})};
  });
  assert.equal(await api.doc(row[12]),doc);
  assert.match(requests[0].url,/fiction\/export\?mimeType=text%2Fplain/);
  assert.equal((await api.list('kim@orgiast.jp')).length,2);
  await api.write('ledger',[]);
  assert.equal(JSON.parse(requests.at(-1).opts.body).valueInputOption,'RAW');
});

test('点検中に並びが変われば書かず、次の点検は新しい位置に書く', async () => {
  const f = fixture();
  f.ledger.push(headers,ledgerRow('','','','','','','','','保護'),['old']);
  const read = f.io.read;
  let reads = 0;
  f.io.read = async (...args) => {
    if (args[0] === 'ledger' && ++reads === 2) f.ledger.splice(1,2,f.ledger[2],f.ledger[1]);
    return read(...args);
  };
  assert.equal(await run(f.deps),1);
  assert.ok(!f.events.includes('write'));
  assert.equal(await run(f.deps),0);
  assert.equal(f.ledger[2][25],'保護');
  assert.equal(f.ledger[2][1],c.name);
});

test('同日の追加警告で未払いを消さず、翌日は解消した警告を再掲しない', () => {
  const first = notification([inspect()],[],today);
  const second = notification([inspect({...c,status:'NG',url:''})],[],today,first.state);
  assert.match(second.lines[0],/開始済みなのに未発行.*未払い/);
  const third = notification([inspect(c,['',13200,today,today,today])],[],addDays(today,1),second.state);
  assert.match(third.lines[0],/精算連絡なし/);
  assert.doesNotMatch(third.lines[0],/未払い|未発行/);
});

test('名前の途中の出勤簿を拾い、無関係なファイルを除く',async () => {
  const api = google(async ()=>'fake', async () => ({
    json:async()=>({files:[{name:'架空 花子 出勤簿'},{name:'架空 花子 日記'}]}),
  }));
  assert.deepEqual(await api.list('kim@orgiast.jp'),[{name:'架空 花子 出勤簿'}]);
});

test('所有者メール、契約書の読取失敗、勤務なし確認と実働ゼロ',async () => {
  const f = fixture();
  f.io.list = async () => [{name:'出勤簿',id:'book',owners:[{emailAddress:row[2]}]}];
  f.io.doc = async () => { throw Error('架空 花子'); };
  assert.equal(await run(f.deps),0);
  assert.match(f.notices[0].text,/未払い\nほか：契約書を読めなかった 1件/);
  assert.match(f.notices[0].text,/読めなかった対象 1件/);
  assert.equal(f.ledger[1][13],'');
  const empty = {...c,books:{'2026-10':attendance([['1日','','','','','0:00']],'2026-10',c)}};
  assert.deepEqual(inspect(empty,[today]).warnings,[]);
});

test('各期限の当日に警告を出し、記入済みなら出さない', () => {
  assert.deepEqual(inspect(c,[],'2026-11-12').warnings,['金額差']);
  assert.ok(inspect(c,[],'2026-11-13').warnings.includes('金額未確定'));
  assert.deepEqual(inspect(c,['',13200,today],'2026-11-19').warnings,['金額差','承認未記録']);
  assert.deepEqual(inspect(c,['',13200,today,today],'2026-11-24').warnings,['金額差']);
  assert.deepEqual(inspect(c,['',13200,today,today],today).warnings,['金額差','未払い']);
});

test('項目番号付きの週時間、期間合計、時間給、支払日、更新欄を優先', () => {
  for (const weekly of ['40時間','契約期間中の合計80時間']) {
    for (const renewal of ['更新する場合がある','更新しない']) {
      const parsed = parseDoc('更新する場合、更新しない。３ １週間の所定労働時間：'+weekly+
        ' ハ時間給（１，２３１円） 4賃金締切日:毎月月末、賃金支払日:翌月25日 1.契約更新の有無:'+renewal+'。');
      assert.deepEqual(parsed,{rate:1231,weekly,payday:'翌月25日',renewal});
      assert.ok(!inspect({...c,doc:parsed}).warnings.includes('支払日が基準と違う'));
    }
  }
  assert.ok(inspect({...c,doc:parseDoc(doc.replace('翌月','当月'))}).warnings.includes('支払日が基準と違う'));
});

test('58契約の契約書と出勤簿を合わせて6並列、月タブは一括、結果は回答順',async () => {
  const f = fixture();
  const rows = Array.from({length:58},(_,i) => {
    const r = [...row];
    r[1] = '架空'+i;
    r[2] = i+'@example.invalid';
    r[5] = '2026-11-30';
    return r;
  });
  let active = 0, peak = 0, batches = 0;
  const delay = async value => {
    peak = Math.max(peak,++active);
    await new Promise(resolve => setTimeout(resolve,active === 1 ? 12 : 1));
    active--;
    return value;
  };
  const read = f.io.read;
  f.io.read = async id => id === 'answers' ? [['見出し'],...rows] : read(id);
  f.io.list = async () => rows.map(r => ({id:r[1],name:'出勤簿',owners:[{emailAddress:r[2]}]}));
  f.io.doc = () => delay(doc);
  f.io.tabs = () => delay(['設定','10','11']);
  f.io.readBatch = async (_,tabs) => {
    assert.deepEqual(tabs,['10','11']);
    batches++;
    return delay([sheet,sheet]);
  };
  assert.equal(await run(f.deps),0);
  assert.equal(peak,6);
  assert.equal(batches,58);
  assert.deepEqual(f.ledger.slice(1).map(r => r[1]),rows.flatMap(r => [r[1],r[1]]));
  assert.ok(f.ledger.slice(1).every(r => r[11]==='9:00' && r[6]===1200));
});

test('429・5xx の応答と例外を最大3回再試行し、403は即時失敗',async () => {
  for (const [statuses,count] of [[[429,503,500,200],4],[[503,503,503,503],4],[[403],1]]) {
    let calls = 0;
    const waits = [];
    const api = google(async ()=>'fake',async () => {
      const status = statuses[calls++];
      if (status===503) throw Error('503 temporary');
      return {status,text:async()=>doc};
    },async ms=>waits.push(ms));
    if (statuses.at(-1)===200) assert.equal(await api.doc(row[12]),doc);
    else await assert.rejects(api.doc(row[12]));
    assert.equal(calls,count);
    assert.deepEqual(waits.map(ms=>Math.floor(ms/1000)),count===4?[1,2,4]:[]);
  }
});

test('回答のない出勤簿を勤務月だけ追加、日別最低賃金、代理重複・古い更新・既知の氏名と所有者を除く',async () => {
  const f = fixture();
  f.config.minimumWages = [{from:'2026-10-02',yen:1300},{from:'2026-01-01',yen:1200}];
  const file = {id:'extra',name:'出勤簿＿テンプレート_（第３期）架空次郎',modifiedTime:'2026-09-30T15:00:00Z'};
  const old = [...row];
  old[1]='以前 花子'; old[2]='old@example.invalid'; old[4]='2026-01-01';
  const read = f.io.read;
  f.io.read = async id => id==='answers' ? [['見出し'],old] : read(id);
  f.io.list = async () => [file,{...file,id:'old',modifiedTime:'2026-09-30T14:59:59Z'},
    {...file,id:'known',name:'以前花子_出勤簿'},{...file,id:'owner',owners:[{emailAddress:old[2]}]}];
  const reads = [];
  f.io.tabs = async id => { reads.push(id); return ['9','10','11','12']; };
  const hour = d => [d+'日','9:00','10:00','','','1:00'];
  f.io.readBatch = async () => [[hour(1)],[hour(1),hour(2)],[],[hour(3)]];
  assert.equal(await run({...f.deps,today:'2027-01-26'}),0);
  assert.deepEqual(reads,['extra']);
  assert.equal(f.ledger.length,3);
  const [,a,b] = f.ledger;
  assert.deepEqual([a[0],a[1],a[5],a[6],a[9],a[11],a[13]],
    [hash('extra|2026-10'),'架空次郎','回答シートに契約なし','','2026-10','2:00',2500]);
  assert.equal(a[14],'契約書を確認、金額未確定、承認未記録、未払い');
  assert.deepEqual([b[0],b[9],b[13]],[hash('extra|2026-12'),'2026-12',1300]);
  assert.equal(await run({...f.deps,today:'2027-01-26'}),0);
  assert.equal(f.ledger.length,3);
});

test('対象外の契約書ID・メール・出勤簿ID・所有者を読み飛ばして通常の契約は処理',async () => {
  const f = fixture();
  f.config.ignoreEmails=['IGNORE@example.invalid'];
  f.config.ignoreFileIds=['skip','hidden'];
  const read = f.io.read;
  const ignored = [...row], excluded = [...row];
  ignored[2]='ignore@example.invalid';
  excluded[12]=row[12].replace('fiction','skip');
  f.io.read = async id => id==='answers' ? [['見出し'],ignored,excluded,row] : read(id);
  const seen = [];
  f.io.doc = async url => { seen.push(url); return doc; };
  const file = {name:'架空花子 出勤簿',modifiedTime:'2026-10-02'};
  f.io.list = async () => [{...file,id:'hidden'},{...file,id:'bad',owners:[{emailAddress:ignored[2]}]},{...file,id:'book'}];
  f.io.tabs = async id => {seen.push(id); return ['10'];};
  assert.equal(await run(f.deps),0);
  assert.deepEqual(seen,[row[12],'book']);
  assert.equal(f.ledger[1][11],'9:00');
});

test('契約期間外は時刻欠落でも実働があれば警告し計算から除外', () => {
  const person = {...c,start:'2026-10-02',end:'2026-10-15'};
  const book = attendance([sheet[0],['2日','9:00','10:00','','','1:00'],['16日','','11:00','','','2:00']],'2026-10',person);
  const result = inspect({...person,books:{'2026-10':book}});
  assert.equal(book.outsideDays.length,2);
  assert.ok(result.warnings.includes('契約期間外の勤務あり'));
  assert.equal(result.cells[11],'1:00');
  assert.equal(result.cells[13],1200);
});

test('--show だけに不足項目と出勤簿の失敗理由、氏名を出す',async () => {
  for (const reason of ['複数一致','読めない']) {
    const f = fixture();
    f.io.doc = async () => reason==='複数一致'?'時給1200円':'';
    if (reason==='複数一致') f.io.list = async () => ['a','b'].map(id=>({id,name:'出勤簿 架空花子'}));
    else f.io.tabs = async () => {throw Error('秘密');};
    assert.equal(await run({...f.deps,dryRun:true}),0);
    assert.match(f.logs[0],/読めなかった対象 2件/);
    assert.doesNotMatch(f.logs.join(''),/架空|秘密|複数一致|読めない|週時間/);
    assert.equal(await run({...f.deps,dryRun:true,show:true}),0);
    assert.ok(f.logs.includes('出勤簿:'+reason+' 架空 花子'));
    assert.ok(f.logs.includes('契約書:'+(reason==='複数一致'?'':'時給/')+'支払日/週時間/更新 架空 花子'));
    assert.doesNotMatch(f.logs.join(''),/秘密/);
  }
});

test('別月タブだけの期間外勤務も警告し、更新後の契約に含まれる勤務は除く',async () => {
  for (const renewed of [false,true]) {
    const f = fixture();
    const next = [...row];
    next[4]='2026-11-01';
    next[5]='2026-11-30';
    const read = f.io.read;
    f.io.read = async id => id==='answers' && renewed ? [['見出し'],row,next] : read(id);
    f.io.tabs = async () => ['11'];
    assert.equal(await run(f.deps),0);
    assert.equal(f.ledger[1][14].includes('契約期間外の勤務あり'),!renewed);
    assert.equal(f.ledger[1][11],'');
    if (renewed) assert.equal(f.ledger[2][11],'9:00');
  }
});

test('Google一覧で更新日時を取得し、各月の範囲を1リクエストで読む',async () => {
  const urls = [];
  const api = google(async ()=>'fake',async (_,url) => {
    urls.push(new URL(url));
    return {json:async()=>({files:[],valueRanges:[{values:sheet},{}]})};
  });
  await api.list('fake');
  assert.deepEqual(await api.readBatch('book',['10','11'],'fake'),[sheet,[]]);
  assert.equal(urls.length,2);
  assert.match(urls[0].searchParams.get('fields'),/modifiedTime/);
  assert.deepEqual(urls[1].searchParams.getAll('ranges'),["'10'!A:Z","'11'!A:Z"]);
});

test('回答なしで読めない月も報告し、読めた月の勤務と最低賃金未設定時の空欄を維持',async () => {
  const f = fixture();
  f.io.list = async () => [{id:'other',name:'別人_出勤簿',modifiedTime:'2026-12-01'}];
  f.io.tabs = async () => ['10','11'];
  f.io.readBatch = async () => [sheet,[['1日','9:00','','','','#REF!']]];
  assert.equal(await run({...f.deps,show:true}),0);
  assert.ok(f.logs.includes('出勤簿:読めない 別人'));
  assert.equal(f.ledger[2][11],'9:00');
  assert.equal(f.ledger[2][13],'');
  assert.equal(f.ledger.length,3);
});

test('実働ゼロの月だけ勤務確認にし、確認済みなら消す。翌月の勤務は支払対象', () => {
  const empty = attendance([['1日','','','','','0:00'],...sheet.slice(1)],'2026-10',c);
  const person = {...c,end:'2026-11-30',books:{'2026-10':empty,'2026-11':attendance(sheet,'2026-11',{...c,end:'2026-11-30'})}};
  const [oct,nov] = review([person],[],'2026-12-26');
  assert.deepEqual(oct.warnings,['勤務の有無を確認']);
  assert.deepEqual(inspect(person,[today]).warnings,[]);
  assert.deepEqual(nov.warnings,['金額差','金額未確定','承認未記録','未払い']);
});

test('発行済以外でも文書の4項目が揃えば発行状態の確認。欠落・読取失敗なら未発行',async () => {
  for (const content of [doc,'時給1200円',null]) {
    const f = fixture();
    const read = f.io.read;
    f.io.read = async id => id === 'answers' ? [['見出し'],[...row.slice(0,11),'NG',row[12]]] : read(id);
    f.io.doc = async () => { if (!content) throw Error(); return content; };
    assert.equal(await run(f.deps),0);
    const warnings = f.ledger[1][14];
    if (content === doc) {
      assert.match(warnings,/発行の状態を確認/);
      assert.doesNotMatch(warnings,/未発行/);
      assert.match(f.notices[0].text,/ほか：.*発行の状態を確認 1件/);
    } else {
      assert.match(warnings,/開始済みなのに未発行、契約書を読めなかった/);
      assert.doesNotMatch(warnings,/発行の状態を確認/);
    }
  }
});

test('代理ごとに見える候補が違っても対象月の入力が唯一なら採用。複数・不明は採用しない',async () => {
  const blank = [['1日','','','','','0:00']];
  for (const other of [blank,sheet,[['1日','9:00']],null]) {
    const f = fixture();
    f.io.list = async user => (user.startsWith('kim@') ? ['a','b'] : ['b']).map(id => ({id,name:'架空花子 出勤簿'}));
    f.io.tabs = async () => ['10','11'];
    f.io.readBatch = async id => {
      if (id === 'a' && !other) throw Error();
      return id === 'a' ? [other,sheet] : [sheet,blank];
    };
    assert.equal(await run(f.deps),0);
    assert.equal(f.ledger[1][11],other === blank ? '9:00' : '');
    assert.equal(f.ledger[1][14].includes('出勤簿を読めなかった'),other !== blank);
    assert.equal(f.ledger[1][14].includes('未払い'),other === blank);
  }
});

test('通知は指定9種を1人1行で月別に表示し、他の警告は匿名で種類別に集計', () => {
  const types = ['未払い','開始済みなのに未発行','契約書未発行','契約書を確認','最低賃金割れ',
    '支払日が基準と違う','契約の重複','承認未記録','出勤簿エラー'];
  const items = [
    {key:'a',name:'花子',month:'2026-11',warnings:['未払い','勤務の有無を確認']},
    {key:'b',name:'花子',month:'2026-10',warnings:[...types,'金額差']},
    {key:'c',name:'太郎',month:'2026-10',warnings:['勤務の有無を確認']},
  ];
  assert.deepEqual(notification(items,[],today).lines,[
    '花子 2026-10 '+types.join('、')+' ／ 2026-11 未払い',
    'ほか：勤務の有無を確認 2件、金額差 1件',
  ]);
});

test('同姓同名でも別人は分け、氏名付き20行を超えた人数と全員分の集計を表示', () => {
  const items = Array.from({length:22},(_,i) => inspect({...c,mail:i+'@example.invalid'}));
  const {lines} = notification(items,[],today);
  assert.equal(lines.filter(l => l.startsWith(c.name)).length,20);
  assert.deepEqual(lines.slice(20),['ほか2人','ほか：金額差 22件、金額未確定 22件']);
});
