import fs from 'node:fs';
import { sendMessage } from './beeper-api.mjs';

const chatID = '!U3Fjh0wqKJ9WTrNBvF7f:beeper.local';
const text = fs.readFileSync('C:/Users/USER/gb-offload-tmp/hourly-1130-17/body-utf8.md', 'utf8').trim();

try {
  const result = await sendMessage(chatID, text);
  console.log(JSON.stringify({ status: 'sent', messageID: result?.id || result?.messageID || '(unknown)', full: JSON.stringify(result) }));
} catch (err) {
  console.error(JSON.stringify({ status: 'error', message: err.message, code: err.code }));
  process.exit(1);
}