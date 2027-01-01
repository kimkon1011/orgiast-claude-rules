import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadInternalPeopleEmails } from './internal-people.mjs';

const defaultFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'config', 'internal-senders.json');

function readConfig(home) {
  let file;
  if (typeof home === 'string' && home) {
    if (home.endsWith('.json') && fs.existsSync(home)) {
      file = home;
    } else if (fs.existsSync(path.join(home, 'config', 'internal-senders.json'))) {
      file = path.join(home, 'config', 'internal-senders.json');
    } else if (fs.existsSync(path.join(home, 'internal-senders.json'))) {
      file = path.join(home, 'internal-senders.json');
    }
  }
  if (!file) {
    if (fs.existsSync(defaultFile)) {
      file = defaultFile;
    } else {
      file = path.join(process.cwd(), 'config', 'internal-senders.json');
    }
  }
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

export function loadInternalSenders(home) {
  const config = readConfig(home);
  const people = loadInternalPeopleEmails({
    home: typeof home === 'string' && home && !home.endsWith('.json') ? home : undefined,
  });
  if (!people.size) return config;
  return { ...config, emailAddresses: [...new Set([...(config.emailAddresses ?? []), ...people])] };
}

export function isInternalBeeperChat(chatId, { home } = {}) {
  const trimmed = String(chatId ?? '').trim();
  if (!trimmed) return false;
  try {
    const config = readConfig(home);
    const chats = config?.beeperInternalChats;
    if (!Array.isArray(chats)) return false;
    return chats.some(row => {
      const id = String(row?.chatId ?? '').trim();
      return id === trimmed;
    });
  } catch {
    return false;
  }
}
