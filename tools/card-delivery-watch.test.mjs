import { test } from 'node:test';
import assert from 'node:assert';
import { parseCards, judgeDelivery } from './lib/card-delivery-watch.mjs';

test('parseCards - parses basic card', () => {
  const text = `## 実行カード EC-004-49（発行：2027-01-02 01:49・期限 …・EC-004-44 の差し替え）
内容`;

  const result = parseCards({ pc: 'PC001', text });

  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].id, 'EC-004-49');
  assert.strictEqual(result[0].pc, 'PC001');
  assert.strictEqual(result[0].closed, false);
});

test('parseCards - identifies closed cards', () => {
  const text = `## 実行カード EC-004-49（発行：2027-01-02 01:49・期限 …・完了）
内容`;

  const result = parseCards({ pc: 'PC001', text });

  assert.strictEqual(result[0].closed, true);
});

test('parseCards - identifies non-closed replacement cards', () => {
  const text = `## 実行カード EC-004-49（発行：2027-01-02 01:49・期限 …・EC-004-44 の差し替え）
内容`;

  const result = parseCards({ pc: 'PC001', text });

  assert.strictEqual(result[0].closed, false);
});

test('parseCards - identifies kim audience', () => {
  const text = `## 実行カード EC-004-49（発行：2027-01-02 01:49）
【金さんへ】
内容`;

  const result = parseCards({ pc: 'PC001', text });

  assert.strictEqual(result[0].audience, 'kim');
});

test('parseCards - identifies grobo audience', () => {
  const text = `## 実行カード EC-004-49（発行：2027-01-02 01:49）
実行者：グロボ
内容`;

  const result = parseCards({ pc: 'PC001', text });

  assert.strictEqual(result[0].audience, 'grobo');
});

test('parseCards - parses issued time in different formats', () => {
  const text1 = `## 実行カード EC-004-49（発行：2027-01-02 01:49・期限 …）
内容`;

  const text2 = `## 実行カード EC-004-49（発行：2027/1/2 1:49:30・期限 …）
内容`;

  const result1 = parseCards({ pc: 'PC001', text: text1 });
  const result2 = parseCards({ pc: 'PC001', text: text2 });

  assert.notStrictEqual(result1[0].issuedAt, null);
  assert.notStrictEqual(result2[0].issuedAt, null);
});

test('judgeDelivery - identifies undelivered cards', async () => {
  const cards = [{
    pc: 'PC001',
    id: 'EC-004-49',
    issuedAt: Date.now() - 3 * 60 * 60 * 1000, // 3 hours ago
    audience: 'grobo',
    closed: false
  }];

  const search = async (id) => [];
  const kimChats = ['!Ep7cuzVgYq9LtPfOWU1T:beeper.local'];
  const groboChats = ['!wrinhfRUHrfLAwlhg7wV:beeper.local'];

  const result = await judgeDelivery({
    cards,
    now: Date.now(),
    search,
    kimChats,
    groboChats
  });

  assert.strictEqual(result.undelivered.length, 1);
  assert.strictEqual(result.undelivered[0].id, 'EC-004-49');
});

test('judgeDelivery - identifies delivered cards for grobo', async () => {
  const cards = [{
    pc: 'PC001',
    id: 'EC-004-49',
    issuedAt: Date.now() - 3 * 60 * 60 * 1000, // 3 hours ago
    audience: 'grobo',
    closed: false
  }];

  const search = async (id) => [{
    roomId: '!wrinhfRUHrfLAwlhg7wV:beeper.local',
    content: 'EC-004-49',
    timestamp: new Date().toISOString()
  }];

  const kimChats = ['!Ep7cuzVgYq9LtPfOWU1T:beeper.local'];
  const groboChats = ['!wrinhfRUHrfLAwlhg7wV:beeper.local'];

  const result = await judgeDelivery({
    cards,
    now: Date.now(),
    search,
    kimChats,
    groboChats
  });

  assert.strictEqual(result.undelivered.length, 0);
});

test('judgeDelivery - identifies delivered cards for kim', async () => {
  const cards = [{
    pc: 'PC001',
    id: 'EC-004-49',
    issuedAt: Date.now() - 3 * 60 * 60 * 1000, // 3 hours ago
    audience: 'kim',
    closed: false,
    body: '重要な内容'
  }];

  const search = async (id) => [{
    roomId: '!Ep7cuzVgYq9LtPfOWU1T:beeper.local',
    content: '重要な内容',
    timestamp: new Date().toISOString()
  }];

  const kimChats = ['!Ep7cuzVgYq9LtPfOWU1T:beeper.local'];
  const groboChats = ['!wrinhfRUHrfLAwlhg7wV:beeper.local'];

  const result = await judgeDelivery({
    cards,
    now: Date.now(),
    search,
    kimChats,
    groboChats
  });

  assert.strictEqual(result.undelivered.length, 0);
});

test('judgeDelivery - handles search errors', async () => {
  const cards = [{
    pc: 'PC001',
    id: 'EC-004-49',
    issuedAt: Date.now() - 3 * 60 * 60 * 1000, // 3 hours ago
    audience: 'grobo',
    closed: false
  }];

  const search = async (id) => {
    throw new Error('Search failed');
  };

  const kimChats = ['!Ep7cuzVgYq9LtPfOWU1T:beeper.local'];
  const groboChats = ['!wrinhfRUHrfLAwlhg7wV:beeper.local'];

  const result = await judgeDelivery({
    cards,
    now: Date.now(),
    search,
    kimChats,
    groboChats
  });

  assert.strictEqual(result.unchecked.length, 1);
  assert.strictEqual(result.unchecked[0].id, 'EC-004-49');
});
const issuedAt = Date.parse('2027-01-02T09:00:00+09:00');
const hour = 3600000;
const card = { pc: '004', id: 'EC-1-5', audience: 'grobo', issuedAt };
const judge = (cards, search) => judgeDelivery({ cards, search, now: issuedAt + 3 * hour,
  kimChats: ['k'], groboChats: ['g'] });
const msg = (chatID, text, timestamp = issuedAt) => ({ chatID, text, timestamp });

test('囲み内の見出しを無視し、差し替えた新カードだけが対象になる', async () => {
  const cards = parseCards({ pc: '004', text: [
    '```', '## 実行カード EC-1-3', '```',
    '## 実行カード EC-1-4（発行：2027-01-02 09:00・EC-1-5 へ差し替え）', '実行者：グロボ',
    '## 実行カード EC-1-5（発行：2027/1/2 9:00:01・EC-1-4 の差し替え）',
    '```md', '## 内容', '```', '実行者：グロボ', '別の画面は操作しない',
    '## その他', '【金さんへ】',
    '## 実行カード EC-1-6（発行：2027-02-30 09:00）', '実行者：グロボは操作しない',
  ].join('\r\n') });
  assert.deepStrictEqual(cards.map(c => c.issuedAt), [issuedAt, issuedAt + 1000, null]);
  assert.deepStrictEqual(cards.map(c => c.audience), ['grobo', 'grobo', null]);
  assert.match(cards[1].body, /## 内容/);
  const result = await judge(cards, async () => []);
  assert.deepStrictEqual(result.undelivered.map(c => c.key), ['004/EC-1-5']);
});

test('2時間以内・7日超を除外し、日時不明を数える', async () => {
  const cards = [1, 2, 7 * 24, 169].map(age => ({ ...card, issuedAt: issuedAt + (3 - age) * hour }));
  const result = await judge([...cards, { ...card, issuedAt: null }], async () => []);
  assert.strictEqual(result.undated, 1);
  assert.strictEqual(result.checked, 1);
  assert.strictEqual(result.undelivered[0].ageHours, 168);
});

test('グロボ宛は別室・発行前・EC-1-54 の言及では未達、発行時刻以降の完全一致は配達済み', async () => {
  const items = [msg('k', card.id), msg('g', card.id, issuedAt - 1), msg('g', 'EC-1-54')];
  const run = () => judge([card], async () => ({ items }));
  assert.strictEqual((await run()).undelivered.length, 1);
  items.push(msg('g', '対象（EC-1-5）'));
  assert.strictEqual((await run()).undelivered.length, 0);
});

const sentence = '画面の右上に表示されている設定ボタンを開いて、現在の表示内容に変更がないか確認してください。';
const kim = { ...card, audience: 'kim', body: '【金さんへ】\n```\n短い文。\n' + sentence + '\n```' };

test('金さん宛は囲みと後続本文を正規化して検索し、IDなしの本文でも届いたと判定する', async () => {
  for (const body of [kim.body, '【金さんへ】\n' + sentence]) {
    const queries = [];
    const result = await judge([{ ...kim, body }], async query => {
      queries.push(query);
      return query === sentence.slice(0, 30) ? [msg('k', sentence.replace('右上', '<b>右 上</b>\n'))] : [];
    });
    assert.deepStrictEqual(queries, [card.id, sentence.slice(0, 30)]);
    assert.deepStrictEqual(result.undelivered, []);
    assert.strictEqual(result.checked, 1);
  }
});

test('IDの言及だけなら未達、本文検索に失敗した場合は未検査', async () => {
  const result = await judge([kim], async () => [msg('k', card.id), msg('g', sentence), msg('k', sentence, issuedAt - 1)]);
  assert.strictEqual(result.undelivered[0].mentionedOnly, true);
  const failed = await judge([kim], async query => {
    if (query === card.id) return [msg('k', query)];
    throw new Error('offline');
  });
  assert.deepStrictEqual(failed, { checked: 0, undated: 0, undelivered: [],
    unchecked: [{ pc: card.pc, id: card.id, reason: 'offline' }] });
});

const first = '次回の 作業手順をこの内容で確定してよいですか。';
const second = '確認後に新しい手順を共有フォルダに保存してよいですか。';

test('説明中の宛名を飛ばし、最初の行頭の宛名から番号付き本文を照合する', async () => {
  const cards = parseCards({ pc: card.pc, text: [
    '## 実行カード EC-1-5（発行：2027-01-02 09:00）',
    '実行内容：下の【金さんへ】だけを、指定の会話に1通で出す。',
    '  - **文面・添付：** 【金さんへ】',
    '1. ' + first, '2. ' + second, '【金さんへ】', sentence,
  ].join('\n') });
  const queries = [];
  const result = await judge(cards, async query => {
    queries.push(query);
    return query === first ? [msg('k', `<ol><li>${first}</li><li>${second}</li></ol>`)] : [];
  });
  assert.deepStrictEqual(queries, [card.id, first]);
  assert.strictEqual(result.checked, 1);
  assert.deepStrictEqual(result.undelivered, []);
});

test('1文目が加工されても2文目の全文で判定し、3文目は検索しない', async () => {
  const body = '実行内容：下の【金さんへ】を送る。\n```md\n1) ' + first + '\n(2) ' + second + '\n' + sentence + '\n```';
  const queries = [];
  const result = await judge([{ ...kim, body }], async query => {
    queries.push(query);
    return query === second ? [msg('k', '手順を確定します。\n・**' + second + '**')] : [];
  });
  assert.deepStrictEqual(queries, [card.id, first, second]);
  assert.strictEqual(result.checked, 1);
  assert.deepStrictEqual(result.undelivered, []);
});

test('検索語だけの引用は未達とし、証拠は出現順の3文までに限る', async () => {
  const body = '文面：【金さんへ】\n1 ' + first + second + sentence + '最後の文は検索対象に含めないことを確認します。';
  const queries = [];
  const result = await judge([{ ...kim, body }], async query => {
    queries.push(query);
    return [msg('k', '引用した箇所は「' + sentence.slice(0, 30) + '」です。')];
  });
  assert.deepStrictEqual(queries, [card.id, first, second, sentence.slice(0, 30)]);
  assert.strictEqual(result.undelivered.length, 1);
});

test('短文だけなら本文全体を照合し、後続の管理項目は含めない', async () => {
  for (const label of ['完了条件', '承認後に', '期限']) {
    const body = '【金さんへ】\n- **A&B**\n* `<案>`"\'\n- ' + label + '：' + sentence;
    const run = text => judge([{ ...kim, body }], async () => [msg('k', text)]);
    assert.strictEqual((await run('A&B')).undelivered.length, 1);
    assert.strictEqual((await run(sentence)).undelivered.length, 1);
    const result = await run('<p>A&amp;B&nbsp;</p><p>&lt;案&gt;&quot;&#39;</p>');
    assert.strictEqual(result.checked, 1);
    assert.deepStrictEqual(result.undelivered, []);
  }
});

test('最初の検索結果に別の証拠文があれば追加検索せず、囲みの外は証拠にしない', async () => {
  const body = ['**【金さんへ】**', sentence, '```', first, second, '```', sentence].join('\n');
  const queries = [];
  const result = await judge([{ ...kim, body }], async query => {
    queries.push(query);
    return [msg('k', query === card.id ? sentence : second)];
  });
  assert.deepStrictEqual(queries, [card.id, first]);
  assert.strictEqual(result.checked, 1);
  assert.deepStrictEqual(result.undelivered, []);
});
