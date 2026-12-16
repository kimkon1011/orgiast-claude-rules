import fs from 'node:fs';
import path from 'node:path';
import { getDriveToken } from './drive-auth.mjs';
import { gwsFetch } from './gws-proxy.mjs';
import { downloadFileContent } from './drive-files.mjs';
import { fullDraftText, GMAIL_READONLY_SCOPE } from '../gmail-draft.mjs';
import { listMessages } from '../beeper-api.mjs';
import { originalPlainText } from './original-text-check.mjs';

const failure = reason => Object.assign(new Error(reason), { safeReason: reason });

export function createOriginalResolver({ fetchImpl = gwsFetch, getToken = getDriveToken, home } = {}) {
  return async ref => {
    try {
      let text;
      if (ref.kind === 'file') {
        if (!path.isAbsolute(ref.id) && !path.win32.isAbsolute(ref.id)) throw failure('ファイルは絶対パスで指定してください');
        text = fs.readFileSync(ref.id, 'utf8');
      } else if (ref.kind === 'beeper') {
        const split = ref.id.lastIndexOf('#'), chatID = ref.id.slice(0, split), messageId = ref.id.slice(split + 1);
        if (split < 1 || !messageId) throw failure('Beeper参照の形式が不正です');
        let cursor;
        const seen = new Set();
        do {
          const page = await listMessages(chatID, { limit: 100, cursor }, { fetchImpl, ...(home ? { env: { ...process.env, ORGIAST_HOME: home } } : {}) });
          const message = (page.items || page.messages || []).find(row => String(row.id) === messageId);
          if (message) { text = originalPlainText(message.text || ''); break; }
          cursor = page.nextCursor || (page.hasMore ? page.oldestCursor : null);
          if (cursor && seen.has(cursor)) throw failure('Beeperのページ取得が進みません');
          seen.add(cursor);
        } while (cursor);
        if (text === undefined) throw failure('Beeperに該当メッセージがありません');
      } else if (['gmail', 'doc', 'drive'].includes(ref.kind)) {
        const signal = AbortSignal.timeout(20000);
        const token = await getToken({ ...(ref.kind === 'gmail' ? { scope: GMAIL_READONLY_SCOPE, impersonate: ref.user || 'seisaku-team@orgiast.jp' } : {}), home, signal, fetchImpl });
        const request = async (_token, url) => {
          const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${_token}` }, signal });
          if (!response.ok) throw failure(`原文取得 HTTP ${response.status}`);
          return response;
        };
        if (ref.kind === 'gmail') {
          const draft = /^r/u.test(ref.id);
          const response = await request(token, `https://gmail.googleapis.com/gmail/v1/users/me/${draft ? 'drafts' : 'messages'}/${encodeURIComponent(ref.id)}?format=full`);
          const data = await response.json();
          text = originalPlainText(fullDraftText(draft ? data.message?.payload : data.payload));
        } else if (ref.kind === 'doc') {
          text = await (await request(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(ref.id)}/export?mimeType=text%2Fplain`)).text();
        } else text = (await downloadFileContent(token, encodeURIComponent(ref.id), { apiFn: request })).toString('utf8');
      } else throw failure('未対応の原文参照です');
      if (!text?.trim()) throw failure('原文が空です');
      return { text, source: ref.raw };
    } catch (error) {
      if (error.safeReason) throw error;
      const reason = error.code === 'ENOENT' ? '原文ファイルがありません' : error.code === 'EACCES' ? '原文の読み取り権限がありません' : error.name === 'TimeoutError' || error.name === 'AbortError' ? '原文取得が時間切れです' : '原文取得に失敗しました（接続・権限・参照先を確認してください）';
      throw failure(reason);
    }
  };
}
