import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from './grobo-direct-exec-audit.mjs';
import { firstLine } from './lib/grobo-direct-exec-core.mjs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function makeScript(cmd, {grok=true}={}) {
  const TM = '__cursor' + 'TimingStart';
  const lines = [`$${TM} = [long](0)`];
  if (grok) lines.push(`Set-Item -LiteralPath 'Env:SAND_DATA_ROOT' -Value ([System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('ZHVtbXk=')))`);
  lines.push(`Set-Item -LiteralPath 'Env:CURSOR_API_KEY' -Value ([System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('Y3Jzcl9EVU1NWV9TRUNSRVRfVkFMVUVfMTIzNDU2Nzg5MGFiY2RlZg==')))`);
  lines.push(`Set-Location 'C:\\Users\\x'`);
  lines.push(`$__cursorCommand = {`);
  lines.push(cmd);
  lines.push(`}`);
  lines.push(`$__cursorBrokenQuote = $__cursorCommand.Ast.Find({`);
  lines.push(`}, $true)`);
  return lines.join('\n');
}

function makeEvents(list) {
  return list.map((event, i) => ({
    timeCreated: event.iso,
    scriptBlockId: 'id-' + i,
    messageNumber: 1,
    messageTotal: 1,
    text: makeScript(event.cmd, {grok: event.grok !== false})
  }));
}

test('firstLine は空行と4種類の準備文を飛ばす', () => {
  const cmd = [
    '', '  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 ; ',
    '$OutputEncoding=[Console]::OutputEncoding',
    " $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; ",
    '', '  Get-Content notes.txt  ', 'Get-Date'
  ].join('\r\n');
  assert.equal(firstLine(cmd), 'Get-Content notes.txt');
  assert.equal(firstLine('  \n '), '');
});

test('firstLine は同じ行の先頭の準備文だけを除く', () => {
  const body = "Write-Output 'a;b'; $OutputEncoding = $enc; Get-Date";
  assert.equal(firstLine('$OutputEncoding = $enc; $ErrorActionPreference="Stop";  ' + body), body);
  for (const line of ['$OtherPreference = 1', '$OutputEncodingExtra = 1', '$OutputEncoding = $enc | Out-File log']) {
    assert.equal(firstLine(line + '\nGet-Date'), line);
  }
});

test('firstLine は準備だけなら最初の非空行を返し、どちらの経路でもマスク後に200字で切る', () => {
  const setup = "$ErrorActionPreference = 'Stop';";
  assert.equal(firstLine(' \n  ' + setup + '  \n$OutputEncoding=$enc'), setup);
  for (const prefix of ['Write-Output ', '$OutputEncoding = ']) {
    const line = prefix + 'token=abc123 ' + 'あ'.repeat(210);
    const expected = prefix + 'token=[MASK] ' + 'あ'.repeat(210);
    assert.equal(firstLine(line), expected.slice(0, 200) + '…');
  }
});

test('(1) 読み取りだけ', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-Content C:\\Users\\x\\notes.txt'},
      {iso: '2026-11-29T01:05:00Z', cmd: 'Get-ChildItem C:\\Users\\x\\Documents'}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.direct, 2);
    assert.strictEqual(record.summary.violations, 2);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(2) 設定ファイル cat', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-Content C:\\Users\\x\\.claude\\nightly-repo\\config\\comms-hub.json -Raw; $token="abcd1234efgh"'}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const recordFileContent = fs.readFileSync(recordPath, 'utf8');
    assert.ok(!recordFileContent.includes('Y3Jzcl9EVU1NWV9TRUNSRVRf'));
    assert.ok(!recordFileContent.includes('ZHVtbXk='));
    assert.ok(!recordFileContent.includes('abcd1234efgh'));
    assert.ok(!recordFileContent.includes('Env:'));
    const record = JSON.parse(recordFileContent);
    assert.strictEqual(record.summary.direct, 1);
    const maskedCommand = record.entries[0].command;
    assert.ok(maskedCommand.includes('[MASK]'));
    assert.ok(!maskedCommand.includes('abcd1234efgh'));
    const maskedTokenTest = (await import('./lib/grobo-direct-exec-core.mjs')).mask('token=abc123');
    assert.ok(maskedTokenTest.includes('[MASK]'));
    assert.ok(!maskedTokenTest.includes('abc123'));
    const maskedCcTest = (await import('./lib/grobo-direct-exec-core.mjs')).mask('4111 1111 1111 1111');
    assert.ok(maskedCcTest.includes('[MASK]'));
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(3) タスク一覧', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-ScheduledTask | ?{$_.TaskName -match \'line\'} | Select TaskName,State'}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.direct, 1);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(4) フォルダ一覧', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-ChildItem C:\\Users\\x\\gb-reports\\gb179-shaho-reply-1128 -Recurse'}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.direct, 1);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(5) 金さんの急ぎ', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-ChildItem C:\\Users\\x\\gb-reports'}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    fs.mkdirSync(path.join(tempDir, '.claude', 'grobo-direct'), {recursive: true});
    fs.writeFileSync(path.join(tempDir, '.claude', 'grobo-direct', 'urgent-approvals.jsonl'), '{"from":"2026-11-29T00:50:00Z","to":"2026-11-29T01:30:00Z","approvedBy":"kim","kimQuote":"急ぎで確認して","source":"Discord DM 2026-11-29 09:50"}');
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.direct, 1);
    assert.strictEqual(record.summary.urgentExempt, 1);
    assert.strictEqual(record.summary.violations, 0);
    assert.strictEqual(record.entries[0].exempt, 'urgent');
    const taskStateFile = path.join(tempDir, 'task-state.json');
    fs.writeFileSync(taskStateFile, JSON.stringify({state: 'Ready'}));
    const morningLines = [];
    await main(['morning-line', '--date', '2026-11-29', '--home', tempDir, '--check-task', '--task-state-json', taskStateFile, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>morningLines.push(line)});
    const hasException = morningLines.some(line => line.includes('例外(急ぎ)'));
    assert.ok(hasException);
    const hasWarning = morningLines.some(line => line.includes('⚠️ グロボ直接実行 '));
    assert.ok(!hasWarning);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(6) 自己判断の急ぎ', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-Content C:\\Users\\x\\a.txt # 急ぎ・軽い読み取りなので直接見る'}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.violations, 1);
    const isUrgentExempt = (await import('./lib/grobo-direct-exec-core.mjs')).isUrgentExempt;
    assert.ok(!isUrgentExempt({time: '2026-11-29T01:00:00Z'}, [{approvedBy:'grok'}]));
    assert.ok(!isUrgentExempt({time: '2026-11-29T01:00:00Z'}, [{approvedBy:'kim', kimQuote:'急いで', source:'test', from:'2026-11-29T00:00:00Z', to:'2026-11-29T02:00:00Z'}]));
    assert.ok(!isUrgentExempt({time: '2026-11-29T01:00:00Z'}, [{approvedBy:'kim', kimQuote:'急ぎ', source:'', from:'2026-11-29T00:00:00Z', to:'2026-11-29T02:00:00Z'}]));
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(7) 起動と読み戻し', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\\Users\\x\\gb-reports\\a\\run-cc.unattended.ps1" -Model sonnet'},
      {iso: '2026-11-29T01:05:00Z', cmd: 'claude -p "do it"'},
      {iso: '2026-11-29T01:10:00Z', cmd: 'Get-Content C:\\Users\\x\\gb-reports\\a\\REPORT.md'},
      {iso: '2026-11-29T01:15:00Z', cmd: 'Get-Content C:\\Users\\x\\gb-reports\\a\\DONE.txt'}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.direct, 0);
    assert.strictEqual(record.summary.launch, 2);
    assert.strictEqual(record.summary.readback, 2);
    const morningLines = [];
    await main(['morning-line', '--date', '2026-11-29', '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>morningLines.push(line)});
    const hasZero = morningLines.some(line => line.includes('0件'));
    assert.ok(hasZero);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(8) 2台', async () => {
  const tempDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  const tempDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events1 = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-Content C:\\Users\\x\\notes.txt'},
      {iso: '2026-11-29T01:05:00Z', cmd: 'Get-ChildItem C:\\Users\\x\\Documents'}
    ]);
    const eventsFile1 = path.join(tempDir1, 'events.json');
    fs.writeFileSync(eventsFile1, JSON.stringify(events1));
    const lines1 = [];
    const exitCode1 = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile1, '--temp-dir', tempDir1, '--home', tempDir1, '--now', '2026-11-30T00:00:00Z', '--pc', '000KIMPC'], {stdout: (line)=>lines1.push(line)});
    assert.strictEqual(exitCode1, 0);
    const events2 = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-ChildItem C:\\Users\\x\\gb-reports'}
    ]);
    const eventsFile2 = path.join(tempDir2, 'events.json');
    fs.writeFileSync(eventsFile2, JSON.stringify(events2));
    const lines2 = [];
    const exitCode2 = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile2, '--temp-dir', tempDir2, '--home', tempDir2, '--now', '2026-11-30T00:00:00Z', '--pc', '008PC'], {stdout: (line)=>lines2.push(line)});
    assert.strictEqual(exitCode2, 0);
    const recordPath1 = path.join(tempDir1, '.claude', 'grobo-direct', '2026-11-29.json');
    const recordPath2 = path.join(tempDir2, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath1));
    assert.ok(fs.existsSync(recordPath2));
    const record1 = JSON.parse(fs.readFileSync(recordPath1, 'utf8'));
    const record2 = JSON.parse(fs.readFileSync(recordPath2, 'utf8'));
    assert.strictEqual(record1.pc, '000KIMPC');
    assert.strictEqual(record1.summary.direct, 2);
    assert.strictEqual(record2.pc, '008PC');
    assert.strictEqual(record2.summary.direct, 1);
  } finally {
    fs.rmSync(tempDir1, {recursive: true, force: true});
    fs.rmSync(tempDir2, {recursive: true, force: true});
  }
});

test('(9) 0件の日', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.total, 0);
    const taskStateFile = path.join(tempDir, 'task-state.json');
    fs.writeFileSync(taskStateFile, JSON.stringify({state: 'Ready'}));
    const morningLines = [];
    await main(['morning-line', '--date', '2026-11-29', '--home', tempDir, '--check-task', '--task-state-json', taskStateFile, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>morningLines.push(line)});
    const hasZero = morningLines.some(line => line.includes('0件'));
    assert.ok(hasZero);
    const hasWarning = morningLines.some(line => line.includes('⚠️'));
    assert.ok(!hasWarning);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(10) 検知停止', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const heartbeatPath = path.join(tempDir, '.claude', 'grobo-direct', 'heartbeat.json');
    let heartbeat = JSON.parse(fs.readFileSync(heartbeatPath, 'utf8'));
    heartbeat.lastRun = '2026-11-28T00:00:00Z';
    fs.writeFileSync(heartbeatPath, JSON.stringify(heartbeat));
    const morningLinesA = [];
    await main(['morning-line', '--date', '2026-11-29', '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>morningLinesA.push(line)});
    const hasStoppedA = morningLinesA.some(line => line.includes('検知が止まっています'));
    assert.ok(hasStoppedA);
    fs.writeFileSync(heartbeatPath, JSON.stringify({...heartbeat, lastRun: new Date().toISOString()}));
    const taskStateFile = path.join(tempDir, 'task-state.json');
    fs.writeFileSync(taskStateFile, JSON.stringify({state: 'Disabled'}));
    const morningLinesB = [];
    await main(['morning-line', '--date', '2026-11-29', '--home', tempDir, '--check-task', '--task-state-json', taskStateFile, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>morningLinesB.push(line)});
    const hasStoppedB = morningLinesB.some(line => line.includes('検知が止まっています'));
    const hasDisabled = morningLinesB.some(line => line.includes('タスク無効'));
    assert.ok(hasStoppedB);
    assert.ok(hasDisabled);
    fs.rmSync(heartbeatPath);
    const morningLinesC = [];
    await main(['morning-line', '--date', '2026-11-29', '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>morningLinesC.push(line)});
    const hasStoppedC = morningLinesC.some(line => line.includes('検知が止まっています'));
    assert.ok(hasStoppedC);
    for (const lines of [morningLinesA, morningLinesB, morningLinesC]) {
      assert.ok(lines.some(line => line.endsWith(': 未確認（検知停止中のため0件とは言えない）')));
      assert.ok(!lines.some(line => line.endsWith(': 0件')));
    }
    const heartbeatState = (await import('./lib/grobo-direct-exec-core.mjs')).heartbeatState;
    const state = heartbeatState({heartbeat: null, taskState: null, nowMs: Date.now()});
    assert.ok(state.stale);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(11) grok=false のイベント', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-Content C:\\Users\\x\\notes.txt', grok: false}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.total, 0);
    const countOtherSources = (await import('./lib/grobo-direct-exec-core.mjs')).countOtherSources;
    assert.strictEqual(countOtherSources(events), 1);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(12) assembleEvents 分割イベント連結', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  try {
    const events = [
      {
        timeCreated: '2026-11-29T01:00:00Z',
        scriptBlockId: 'id-0',
        messageNumber: 2,
        messageTotal: 2,
        text: makeScript('Second part', {grok: true})
      },
      {
        timeCreated: '2026-11-29T01:00:00Z',
        scriptBlockId: 'id-0',
        messageNumber: 1,
        messageTotal: 2,
        text: makeScript('', {grok: true}).split('\n').slice(0, -3).join('\n')
      }
    ];
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z'], {stdout: (line)=>lines.push(line)});
    assert.strictEqual(exitCode, 0);
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    assert.strictEqual(record.summary.total, 1);
    const assembleEvents = (await import('./lib/grobo-direct-exec-core.mjs')).assembleEvents;
    const assembled = assembleEvents(events);
    assert.strictEqual(assembled.length, 1);
    assert.ok(assembled[0].text.includes('Second part'));
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});

test('(13) --upload', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-direct-'));
  const calls = [];
  try {
    const events = makeEvents([
      {iso: '2026-11-29T01:00:00Z', cmd: 'Get-Content C:\\Users\\x\\notes.txt'}
    ]);
    const eventsFile = path.join(tempDir, 'events.json');
    fs.writeFileSync(eventsFile, JSON.stringify(events));
    const lines = [];
    const exitCode = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z', '--upload'], {
      stdout: (line)=>lines.push(line),
      getToken: async()=>'t',
      driveFiles: {
        findOrCreateFolder: async()=>({id:'f'}),
        findByTitle: async()=>[],
        uploadFileContent: async(token, opt)=>{calls.push(opt)}
      }
    });
    assert.strictEqual(exitCode, 0);
    assert.strictEqual(calls.length, 1);
    const callOpt = calls[0];
    assert.ok(callOpt.name.startsWith('grobo-direct-'));
    assert.ok(typeof callOpt.content === 'string');
    assert.ok(!callOpt.content.includes('"command"'));
    assert.ok(!callOpt.content.includes('Y3Jzcl9'));
    const recordPath = path.join(tempDir, '.claude', 'grobo-direct', '2026-11-29.json');
    assert.ok(fs.existsSync(recordPath));
    const heartbeatPath = path.join(tempDir, '.claude', 'grobo-direct', 'heartbeat.json');
    assert.ok(fs.existsSync(heartbeatPath));
    const heartbeat = JSON.parse(fs.readFileSync(heartbeatPath, 'utf8'));
    assert.ok(heartbeat.uploadOk);
    calls.length = 0;
    const mockThrowUpload = async()=>{throw new Error('upload failed')};
    const exitCode2 = await main(['record', '--date', '2026-11-29', '--events-json', eventsFile, '--temp-dir', tempDir, '--home', tempDir, '--now', '2026-11-30T00:00:00Z', '--upload'], {
      stdout: (line)=>lines.push(line),
      getToken: async()=>'t',
      driveFiles: {
        findOrCreateFolder: async()=>({id:'f'}),
        findByTitle: async()=>[],
        uploadFileContent: mockThrowUpload
      }
    });
    assert.strictEqual(exitCode2, 0);
    const heartbeat2 = JSON.parse(fs.readFileSync(heartbeatPath, 'utf8'));
    assert.ok(!heartbeat2.uploadOk);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
});
