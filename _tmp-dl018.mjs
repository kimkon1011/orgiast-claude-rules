import fs from 'node:fs';
import { getOrderDriveToken, findOrderDriveFile } from './tools/lib/drive-order-append.mjs';
import { driveApi } from './tools/lib/drive-auth.mjs';
const token = await getOrderDriveToken();
for (const name of ['order-backlog-status.md','summary-000.md']) {
  const f = await findOrderDriveFile({ name, token });
  console.log(name, '=>', f ? `${f.id} ${f.modifiedTime}` : 'NOT FOUND');
  if (f) {
    const res = await driveApi(token, `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`);
    const text = await res.text();
    fs.writeFileSync(`C:/Users/kimko/gb-reports/_x18-${name}`, text);
    console.log('  saved', text.length, 'chars');
  }
}
