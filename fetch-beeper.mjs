import { listMessages, searchMessages, listChats } from './tools/beeper-api.mjs';

// 指定の chat id のメッセージを取得する
async function fetchMessages() {
  const chatId = '!PzK2rdTmHnnQsqRdU7HL:beeper.local';
  try {
    // 最新50件を取得（direction古い方から引くには cursor / direction を使う）
    const msgs = await listMessages(chatId, { limit: 50 });
    console.log('=== chatId:', chatId, '=== メッセージ一覧（最新50件）');
    console.log(JSON.stringify(msgs, null, 2));
  } catch (e) {
    console.error('listMessages エラー:', e.message);
  }
}

// 全チャット横断検索
async function searchAll() {
  const keywords = ['ベストワン', 'ネクステージ', '12/11', '新横浜'];
  for (const kw of keywords) {
    try {
      console.log(`\n=== 検索: "${kw}" ===`);
      const res = await searchMessages(kw, { limit: 10 });
      console.log(JSON.stringify(res, null, 2));
    } catch (e) {
      console.error(`searchMessages("${kw}") エラー:`, e.message);
    }
  }
}

// チャット一覧から '佐藤優奈 & 澤山' を探す
async function findChatAndFetch() {
  try {
    let cursor = undefined;
    let found = null;
    for (let i = 0; i < 5; i++) {
      const chats = await listChats({ limit: 50, cursor });
      if (!chats || !chats.chats || chats.chats.length === 0) break;
      for (const ch of chats.chats) {
        if (ch.name && (ch.name.includes('佐藤優奈') || ch.name.includes('澤山') || ch.name.includes('さとう') || ch.name.includes('Satou'))) {
          if (ch.name.includes('佐藤優奈') && ch.name.includes('澤山')) {
            found = ch;
          }
        }
      }
      if (!chats.cursor) break;
      cursor = chats.cursor;
    }
    if (found) {
      console.log(`\n=== チャット見つかった: ${found.name} (id=${found.id}) ===`);
      const msgs = await listMessages(found.id, { limit: 50 });
      console.log(JSON.stringify(msgs, null, 2));
    } else {
      console.log('\n=== "佐藤優奈 & 澤山" という名前のチャットは見つかりませんでした ===');
      // 代わりに全チャット一覧（名前のみ）を出す
      console.log('全チャット名一覧:');
      let c2 = undefined;
      for (let i = 0; i < 5; i++) {
        const chats = await listChats({ limit: 50, cursor: c2 });
        if (!chats || !chats.chats) break;
        for (const ch of chats.chats) {
          console.log(`  id=${ch.id}  name=${ch.name || '(no name)'}  account=${ch.account || '?'}`);
        }
        if (!chats.cursor) break;
        c2 = chats.cursor;
      }
    }
  } catch (e) {
    console.error('findChatAndFetch エラー:', e.message);
  }
}

async function main() {
  // 指示(1): chat id のメッセージ取得
  await fetchMessages();
  // 指示(2): 全チャット横断検索
  await searchAll();
  // 指示(3): チャット検索＋メッセージ取得
  await findChatAndFetch();
}

main().catch(e => console.error(e));