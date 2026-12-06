import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROSTER_PATH = fileURLToPath(new URL('../../config/internal-senders.json', import.meta.url));
const EXTERNAL_TITLE = /クライアント|西林|イルミ|メッセージリクエスト/;

export function resolveInternalChat({ chatID, roomID, title, roster } = {}) {
  const resolvedRoster = roster ?? JSON.parse(fs.readFileSync(DEFAULT_ROSTER_PATH, 'utf8'));
  const normalizedTitle = String(title ?? '');
  if (EXTERNAL_TITLE.test(normalizedTitle)) {
    return {
      ok: false,
      reason: `社外・要承認のチャットです（タイトル: ${normalizedTitle}）。--internal-opt-in は使えません`,
    };
  }

  const entries = Array.isArray(resolvedRoster?.beeperInternalChats)
    ? resolvedRoster.beeperInternalChats
    : [];
  const entry = entries.find(candidate => {
    if (candidate?.chatId == null) return false;
    const candidateID = String(candidate.chatId);
    return (roomID != null && candidateID === String(roomID))
      || (chatID != null && candidateID === String(chatID));
  });
  if (entry) return { ok: true, entry };

  return {
    ok: false,
    reason: `このチャットは社内名簿（config/internal-senders.json の beeperInternalChats）に登録されていません。登録してから再実行してください（chatID: ${chatID} / roomID: ${roomID}）`,
  };
}
