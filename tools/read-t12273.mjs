// T-12273 の詳細をタスク台帳シートから直接読み取る
import { googleRoute, channelRequest } from './lib/gws-proxy.mjs';

const SHEET_ID = '1WtsSiDlId8EgyzA15pJbeCGfvMHUgBqrUMmucax4A24';
const range = encodeURIComponent('タスク!A:O');

async function main() {
  const { service, path } = googleRoute(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${range}`);
  const result = await channelRequest(service, { query: { path } });
  const rows = result.values || [];
  // ヘッダー行をスキップ
  const header = rows[0] || [];
  const data = rows.slice(1);
  console.log('Header:', JSON.stringify(header));
  // T-12273 を検索（列0=taskId）
  const target = data.filter(row => String(row[0] || '').trim() === 'T-12273');
  if (target.length) {
    console.log('Found T-12273:', JSON.stringify(target[0]));
  } else {
    console.log('T-12273 not found in raw sheet data');
    // 状態が完了以外の全タスクから探す
    const incomplete = data.filter(row => String(row[12] || '').trim() !== '完了');
    console.log(`Total incomplete tasks: ${incomplete.length}`);
    // T-12273 を部分一致で検索
    const partial = data.filter(row => String(row[0] || '').includes('12273') || String(row[5] || '').includes('見積書'));
    console.log(`Partial match (12273/見積書): ${partial.length}`);
    for (const row of partial) {
      console.log(JSON.stringify(row));
    }
  }
}
main().catch(e => { console.error(e.message); process.exit(1); });