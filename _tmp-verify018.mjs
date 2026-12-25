import { getOrderDriveToken } from './tools/lib/drive-order-append.mjs';
import { driveApi } from './tools/lib/drive-auth.mjs';
const token = await getOrderDriveToken();
const res = await driveApi(token, 'https://www.googleapis.com/drive/v3/files/1WXOTvu6PQWPJmue2WhMT0xt8Vth6_tRp?alt=media&supportsAllDrives=true');
const text = await res.text();
console.log('chars=', text.length, '／ 再発行IDあり=', text.includes('20261225-0900-000-stop-reissue-runaway-to018-r1'));
console.log(text.slice(-220));
