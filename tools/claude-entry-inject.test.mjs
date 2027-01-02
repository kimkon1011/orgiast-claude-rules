import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { entryWriter, readClaudeMdParts } from './claude-entry-build.mjs';
import { claudeEntryContext } from './claude-entry-inject.mjs';
import { mergeResults } from './hook-dispatch.mjs';

const header = 'この依頼に関係する社内の決まり（CLAUDE.md の本文と同じ効力）。答える・動く前に当てはめる。';
const warning = '決まりの参照先を検証できない。CLAUDE.md の復元が必要';
const message = '**▶ 送信前の封筒点検**\r\n封の色を記録する。\r\n\r\n';
const sample = message + '## 配線調査\n試験灯を使う。';

function fixture(t, source = sample) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'entry-inject-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, '.claude', 'CLAUDE.md');
  for (const dir of ['.claude', 'config', 'rules']) fs.mkdirSync(path.join(home, dir));
  fs.writeFileSync(file, source);
  fs.writeFileSync(path.join(home, 'config/claude-entry.json'), '{"enabled":true}');
  fs.copyFileSync(new URL('../rules/constitution.md', import.meta.url), path.join(home, 'rules/constitution.md'));
  entryWriter(file, home).save(source);
  const run = input => {
    const result = spawnSync(process.execPath, [path.join(import.meta.dirname, 'claude-entry-inject.mjs')], {
      input, encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home }, windowsHide: true,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return result.stdout;
  };
  const ask = (prompt, extra) => claudeEntryContext({ prompt, ...extra }, home);
  return { file, home, run, ask };
}

test('通常の原文と未設置のPCでは無出力', t => {
  const { file, ask } = fixture(t);
  fs.writeFileSync(file, sample);
  assert.equal(ask('封筒を送って'), '');
  fs.unlinkSync(file);
  assert.equal(ask('封筒を送って'), '');
});

test('stdin から依頼を受け、該当する本文だけを改行ごと渡す', t => {
  const { run, file } = fixture(t);
  const entry = fs.readFileSync(file, 'utf8');
  assert.ok(Buffer.byteLength(entry) <= 5120);
  assert.match(entry, /自動で渡る。渡された決まりは本文と同じ効力/);
  assert.match(entry, /送信・支払い・削除・契約・日程・人への依頼の前には.*Read/);
  assert.deepEqual(JSON.parse(run(JSON.stringify({ prompt: '返事をお願い' }))), {
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: header + '\n' + message },
  });
});

test('言い換えから異なる場面の本文を選ぶ', t => {
  const cases = [
    ['納期に間に合うかな', '着手期限', '黄色'],
    ['現物を受け取って', '所在と割り振り', '青色'],
    ['図面はどこですか', '探す範囲', '白色'],
  ];
  const { ask } = fixture(t, cases.map(([, title, color]) => `# ${title}\n${color}\n`).join(''));
  for (const [prompt, title, color] of cases) assert.equal(ask(prompt), `${header}\n# ${title}\n${color}\n`);
});

test('実行漏れの確認は送信の完結と台帳の追跡を一緒に選ぶ', t => {
  const { ask } = fixture(t, '# 決まった社内連絡\n青い封筒。\n# 送信の終わり方\n緑の印。\n# 共通台帳\n完了まで紫の札。\n');
  for (const prompt of ['もう返したっけ？', 'まだ出してないよ', 'やるって言ってた件は？']) {
    const out = ask(prompt);
    for (const mark of ['青い封筒', '緑の印', '紫の札']) assert.ok(out.includes(mark), prompt);
  }
  assert.equal(ask('お菓子を出してくれる？'), '');
});

test('旅行や予約と書かれていなくても手配の変更から条件保持を選ぶ', t => {
  const { ask } = fixture(t, '# 条件保持\n黄色の札を残す。\n');
  for (const prompt of ['１９時より後の便で', '別の日にずらそう', '席を取り直せる？', '宿を取りなおして', '合計で５千円以内']) {
    assert.match(ask(prompt), /黄色の札/, prompt);
  }
  for (const prompt of ['郵便番号を調べて', '議事録の誤字を直して']) assert.equal(ask(prompt), '');
});

test('英数字は単語単位で照合し、全角と大小文字を正規化する', t => {
  const { ask } = fixture(t, '# BOX12\n金属製\n# toolBox123\n木製\n# 503\n再試行');
  assert.equal(ask('ｂｏｘ１２の材質'), header + '\n# BOX12\n金属製\n');
  assert.equal(ask('box'), '');
  assert.equal(ask('503'), header + '\n# 503\n再試行');
  assert.equal(ask('5030'), '');
});

test('大きいブロックは元の行番号ではなく参照先の連続する全行を指す', t => {
  const large = '<!-- BEGIN: 試験 -->\r\n## 期限台帳\r\n' + '架'.repeat(7200) + '\n<!-- END: 試験 -->';
  const { file, ask } = fixture(t, '# 契約\n別件\n' + sample + '\n' + large);
  const { dir } = readClaudeMdParts(file);
  const out = ask('期限台帳を確認');
  const ref = path.join(dir, 'payments.md');
  assert.equal(out, `${header}\n- ## 期限台帳（${ref}:3-6）答える前にこの範囲を Read する`);
  const [, start, end] = out.match(/:(\d+)-(\d+)）/);
  const actual = fs.readFileSync(ref, 'utf8').split(/(?<=\n)/).slice(Number(start) - 1, Number(end)).join('');
  assert.equal(actual, large);
});

test('合計7000文字以内で全文を優先し、残りは末尾に上位5件まで示す', t => {
  const blocks = Array.from({ length: 13 }, (_, i) => `## 検品記録 ${i + 10}\n${'■'.repeat(1800)}\n`);
  const { ask } = fixture(t, blocks.join(''));
  const out = ask('検品記録');
  assert.ok(out.length <= 7000);
  assert.ok(out.startsWith(header + '\n' + blocks.slice(0, 3).join('\n')));
  assert.equal(out.match(/■/g).length, 1800 * 3);
  assert.equal(out.match(/答える前にこの範囲を Read する/g).length, 5);
  assert.ok(out.includes('## 検品記録 17（'));
  assert.ok(!out.includes('## 検品記録 18'));
});

test('相づち、無関係な依頼、自動起床、完了通知は無出力。同じ文面の人からの依頼は通す', t => {
  const { ask } = fixture(t, sample + '\n# 了解とOK\n合図を決める。');
  for (const text of ['はい', 'ありがとう！', '了解しました', 'OK', 'ＯＫです！', '月の満ち欠け', '<task-notification>封筒を送って</task-notification>']) {
    assert.equal(ask(text), '');
  }
  assert.equal(ask('封筒を送って', { scheduledWake: true }), '');
  assert.ok(ask('封筒を送って', { scheduledWake: false }).includes(message));
  assert.ok(ask('OKです、今日の封筒を送って').includes(message));
  assert.ok(ask('例 <task-notification> の後に封筒を送って').includes(message));
});

test('参照ファイル・対応表・入口の改変は本文を出さず警告1行だけ', t => {
  const { file, ask } = fixture(t);
  const { dir } = readClaudeMdParts(file);
  for (const target of [path.join(dir, 'messages.md'), path.join(dir, 'line-map.json'), file]) {
    const before = fs.readFileSync(target);
    fs.appendFileSync(target, '破損');
    assert.equal(ask('封筒を送って'), warning);
    fs.writeFileSync(target, before);
    assert.ok(ask('封筒を送って').includes(message));
  }
});

test('同じセッションでも圧縮後の再送を dispatcher が消さず、他の通知は重複排除する', t => {
  const { home, ask } = fixture(t);
  const text = ask('封筒を送って');
  const result = (name, additionalContext) => ({ name, status: 0, stdout: JSON.stringify({ hookSpecificOutput: { additionalContext } }) });
  const merge = () => mergeResults('UserPromptSubmit', [
    result('claude-entry-inject.mjs', text), result('other.mjs', '通知'),
  ], { home, sessionId: 'test' }).payload.hookSpecificOutput.additionalContext;
  assert.equal(merge(), text + '\n通知');
  assert.equal(merge(), text);
});

test('空または不正なstdinでもexit 0で無出力', t => {
  const { run } = fixture(t);
  for (const input of ['', '{broken', 'null', '{"prompt":42}']) assert.equal(run(input), '');
});

test('強調や箇条書きが付いた印を個別に選び、短い見出しと改行を保つ', t => {
  const items = ['🔴 温度計は箱に戻す。', '**🔴 気圧計は台に残す。**', '- 🔴 雨量計は乾かす。', '- **🔴 風速計は布で覆う。**'];
  const { ask } = fixture(t, '## 観測所（秋季）\r\n' + items.join('\r\n'));
  for (const [i, word] of ['温度計', '気圧計', '雨量計', '風速計'].entries()) {
    assert.equal(ask(word), header + '\n【観測所】\n' + items[i] + (i === 3 ? '' : '\r\n'));
  }
  const both = ask('気圧計と風速計');
  assert.ok(both.includes(items[1]) && both.includes(items[3]));
});

test('▶ の下でも長い並列の決まりは個別に選び、入れ子の補足は一緒に渡す', t => {
  const item = '- **木管楽器** は控室で調律する。\n  - 小さな部品は箱に戻す。\n';
  const { ask } = fixture(t, '**▶ 演奏会**\n- 舞台には黒い幕をかける。\n' +
    item + '- 椅子は一列に並べる。\n- 終演後は消灯する。\n');
  assert.equal(ask('木管楽器'), header + '\n【演奏会】\n' + item);
});

test('列挙の親文、手順の途中の箇条書き、コード例を分断しない', t => {
  const list = '- 緑茶を用意する。\n- 麦茶を用意する。\n- 紅茶を用意する。\n- 白湯を用意する。\n';
  const groups = [
    '## 休憩\n飲み物は次のどれかにする。\n' + list,
    '## 休憩\n1. 湯を沸かす。\n' + list + '2. 片方の机に置く。\n',
    '## 休憩\n~~~md\n🔴 紅茶\n**🔴 珈琲**\n~~~\n例はここまで。\n',
  ];
  for (const group of groups) assert.equal(fixture(t, group).ask('紅茶'), header + '\n' + group);
});

test('同じ見出しは一度だけ出し、別見出しの弱い一致も余白に入れる', t => {
  const { ask } = fixture(t, '## 園芸用具\n園芸用具と植木鉢と肥料。\n## 園芸用具\n植木鉢の置き場。\n## 散水\n水曜日。\n');
  const out = ask('園芸用具と植木鉢、肥料と散水');
  assert.equal(out.match(/## 園芸用具/g).length, 1);
  assert.match(out, /## 散水/);
});

test('印付きの長文だけが入らない場合は親全体ではなく対応する参照行だけを案内する', t => {
  const { ask, file } = fixture(t, '## 収納\n🔴 木箱\n- **🔴 金庫' + '重'.repeat(7000) + '**\n🔴 本棚\n');
  const { dir, map } = readClaudeMdParts(file);
  const out = ask('金庫と本棚');
  assert.ok(out.includes(path.join(dir, map[2].file) + ':3-3）'));
  assert.match(out, /🔴 本棚/);
  assert.doesNotMatch(out, /重|木箱/);
  assert.ok(out.length <= 7000);
});

test('動作と相手で連絡先の規則を選び、雑談の語尾や数字だけでは出さない', t => {
  const { ask } = fixture(t, '# 連絡方法\n🔴 社内DMは青の印。\n🔴 社外送信には赤の印。\n🔴 削除の許可は紫の印。\n# 今日の記録\n1回、作り方を教えた。\n');
  assert.match(ask('スタッフへ伝えて'), /青の印/);
  assert.match(ask('取引先に知らせて'), /赤の印/);
  assert.match(ask('古い写真を片づけて'), /紫の印/);
  for (const prompt of ['今日の天気は？', 'お菓子の作り方を教えて', '1 + 1 は？']) assert.equal(ask(prompt), '');
});
