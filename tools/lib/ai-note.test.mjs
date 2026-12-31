import test from 'node:test';
import assert from 'node:assert/strict';
import { stripAiNote } from './ai-note.mjs';
import { AI_FOOTER } from '../followup-ledger.mjs';

test('注記行だけを出現順に記録し、末尾の空行を除く', () => {
  const removed = [
    AI_FOOTER, 'AIが作成しています', '※本メールは社長の指示によりAIが代理で送信しております。',
    '（この連絡は代表の指示でAIが下書きしています。）', '(本返信はAIが作成・送信しております)',
    '※（このメッセージはAIが作成しています）', '（※AIが下書きしております）',
  ];
  const text = '冒頭  \r\n本文';
  assert.deepEqual(stripAiNote(text + '\r\n\r\n' + removed.join('\r\n') + '\r\n  \r\n'), { text, removed });
  assert.equal(stripAiNote('前\n' + removed[1] + '\n後').text, '前\n後');
});

test('本文中の表現・対象外の文・空白と改行を維持する', () => {
  const text = ['AIで作成した資料を添付します', 'AI導入補助金の件です', '資料はAIが作成しています。',
    'AIが作成しています。確認をお願いします。', '（AIが下書きしています', 'AIが作成しました。', '※（※AIが作成しています）', '（AIが作成しています。）。', '  ', ''].join('\r\n');
  assert.deepEqual(stripAiNote(text), { text, removed: [] });
});

test('指示者にさん・様が付く注記は独立した行だけ取り除く', () => {
  const removed = ['代表さんの指示でAIが作成しています。', '社長様の指示によりAIが代理で送信しております。'];
  const text = '資料は代表さんの指示でAIが作成しています。ご確認ください。';
  assert.deepEqual(stripAiNote([text, ...removed].join('\n')), { text, removed });
});
