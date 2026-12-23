import { getChat } from './tools/beeper-api.mjs';
const c = await getChat('!B7bchtTZr9wCb8n741gq:beeper.local');
console.log('title=', c.title, '| network=', c.network || c.accountID);
const ps = c.participants?.items || c.participants || [];
for (const p of ps) console.log('-', p.fullName || p.username || p.id, '|', p.id, '| self=', p.isSelf);
