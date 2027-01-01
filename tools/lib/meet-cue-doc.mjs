/**
 * meet-cue-doc.mjs
 * Google Docs / Drive API 操作 (DWD)
 */

import { getDriveToken, driveApi, DRIVE_SCOPE } from './drive-auth.mjs';
import { ensureKimEditor, KIM_EMAIL } from './kim-editor.mjs';
import { buildDocHeaderRequests, buildDocCueRequests, meetingDateLabel, formatJstTime, GREETING_LINE } from './meet-cue-core.mjs';

const SEISAKU_TEAM = 'seisaku-team@orgiast.jp';

export async function getDocsToken({ impersonate = SEISAKU_TEAM, getToken = getDriveToken } = {}) {
  return getToken({ impersonate, scope: DRIVE_SCOPE });
}

export async function findOrCreateFolder({ token, api = driveApi, folderName = 'Meetカンペ' } = {}) {
  // Search folder
  const query = `name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&supportsAllDrives=true&fields=files(id,name)`;
  const searchRes = await (await api(token, searchUrl)).json();

  if (searchRes.files && searchRes.files.length > 0) {
    return searchRes.files[0].id;
  }

  // Create folder
  const createRes = await (await api(token, 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  })).json();

  return createRes.id;
}

export async function setupCueDocument({
  title = '',
  staff = '', start, end,
  impersonate = SEISAKU_TEAM,
  getToken = getDriveToken,
  api = driveApi,
  ensureEditor = ensureKimEditor,
} = {}) {
  const token = await getToken({ impersonate, scope: DRIVE_SCOPE });

  // 1. Find or create "Meetカンペ" folder
  const folderId = await findOrCreateFolder({ token, api });

  // 2. Format date and document name in JST
  const dateStr = meetingDateLabel(start, end);
  const docName = `カンペ_${dateStr}_${title || '打合せ'}`;

  // 3. Create Google Doc
  const createRes = await (await api(token, 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: docName,
      mimeType: 'application/vnd.google-apps.document',
      parents: [folderId],
    }),
  })).json();

  const docId = createRes.id;

  // 4. Ensure kim@orgiast.jp writer permissions
  await ensureEditor(docId, { actingUser: impersonate, token, api, created: true });

  // 5. Grant staff writer permissions if different from kim and impersonate
  if (staff && staff.toLowerCase() !== KIM_EMAIL.toLowerCase() && staff.toLowerCase() !== impersonate.toLowerCase()) {
    try {
      await api(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(docId)}/permissions?supportsAllDrives=true&sendNotificationEmail=false`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'writer', type: 'user', emailAddress: staff }),
      });
    } catch (e) {
      // Ignore permission error if staff domain/user fails
      console.error(`meet-cue-doc: staff permission warning (${staff}):`, e.message);
    }
  }

  // 6. Insert Header
  const header = buildDocHeaderRequests({ title, staff: staff || '担当者', start, end });
  await api(token, `https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}:batchUpdate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: header.requests }),
  });

  const staffUrl = `https://docs.google.com/document/d/${docId}/edit?authuser=${encodeURIComponent(staff || impersonate)}`;
  const kimUrl = `https://docs.google.com/document/d/${docId}/edit?authuser=${encodeURIComponent(KIM_EMAIL)}`;

  return {
    docId,
    docName,
    staffUrl,
    kimUrl,
    headerInsertIndex: 1 + header.headerLength,
  };
}

const textOf = elem => elem.paragraph.elements.map(e => e.textRun?.content || '').join('');
const greeting = 'オージャストAIが同席しております』';
const docUrl = id => `https://docs.googleapis.com/v1/documents/${encodeURIComponent(id)}`;

async function loadDoc({ docId, impersonate = SEISAKU_TEAM, getToken = getDriveToken, api = driveApi }) {
  const token = await getToken({ impersonate, scope: DRIVE_SCOPE });
  const url = docUrl(docId);
  const doc = await (await api(token, url)).json();
  const paragraphs = doc.body.content.filter(e => e.paragraph?.elements);
  return { token, url, doc, paragraphs, api };
}

export async function readCueDocument(options) {
  const { paragraphs } = await loadDoc(options);
  const text = paragraphs.map(textOf).join('');
  const memoText = text.replace(/^\d\d:\d\d:\d\d 【(?:言うこと|kimより)】.*\n(?:根拠: .*\n)?(?:資料: .*\n)?\n?/gm, '')
    .split(/\r?\n/).filter(line =>
      !/^\s*(?:※?\s*使い方|---+\s*$|AI同席:|【Meetカンペ】|日時: .* \/ 参加社員:)/.test(line) &&
      !line.includes(greeting)).join('\n').trim();
  return { text, memoText };
}

export async function setDocStatusLine({ text, ...options }) {
  const { token, url, doc, paragraphs, api } = await loadDoc(options);
  const status = paragraphs.find(e => textOf(e).startsWith('AI同席: '));
  const requests = [];
  if (status) {
    if (textOf(status).trimEnd() === text) return;
    const range = { startIndex: status.startIndex, endIndex: status.endIndex - 1 };
    requests.push({ deleteContentRange: { range } },
      { insertText: { location: { index: status.startIndex }, text } });
  } else {
    const heading = paragraphs.find(e => textOf(e).startsWith('【Meetカンペ】'));
    if (!heading) throw new Error('カンペの見出しが見つかりません');
    const last = heading === doc.body.content.at(-1);
    requests.push({ insertText: { location: { index: heading.endIndex - Number(last) },
      text: last ? '\n' + text : text + '\n' } });
  }
  if (!doc.revisionId) throw new Error('revisionId がありません');
  await api(token, url + ':batchUpdate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests, writeControl: { requiredRevisionId: doc.revisionId } }),
  });
}

const normalizeSay = value => value.replace(/\s+/g, ' ').trim();

function hasCueLine(text, say) {
  return text.split(/\r?\n/).some(line => {
    const match = line.match(/^\d{2}:\d{2}:\d{2} 【言うこと】(.*)$/);
    return match && normalizeSay(match[1]) === say;
  });
}

export async function insertCueToDocument({ cue, isKim = false, ...options }) {
  const { token, url, doc, paragraphs, api } = await loadDoc(options);
  const say = normalizeSay(cue.say);
  if (!isKim && hasCueLine(paragraphs.map(textOf).join(''), say)) return 'duplicate';
  const index = await findHeaderInsertIndex({ ...options, doc });
  const atEnd = index === doc.body.content.at(-1)?.endIndex;
  const insertIndex = atEnd ? index - 1 : index;
  const timestampStr = formatJstTime();

  const cueReqs = buildDocCueRequests({
    timestampStr,
    say: cue.say,
    data: cue.data,
    url: cue.material_url || cue.url,
    isKim,
    insertIndex: index,
  });

  if (atEnd) {
    const { insertText } = cueReqs.requests[0];
    insertText.location.index = insertIndex;
    insertText.text = '\n' + insertText.text;
  }
  await api(token, url + ':batchUpdate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: cueReqs.requests,
      ...(doc.revisionId && { writeControl: { requiredRevisionId: doc.revisionId } }) }),
  });
  const { text } = await readCueDocument(options);
  const inserted = timestampStr + (isKim ? ' 【kimより】' : ' 【言うこと】') + cue.say;
  if (!normalizeSay(text).includes(normalizeSay(inserted))) throw new Error('差し込み後の本文に発言がありません');

  return {
    insertedLength: cueReqs.textLength,
    timestampStr,
  };
}

export async function findHeaderInsertIndex(options) {
  const doc = options.doc ?? (await loadDoc(options)).doc;
  const divider = doc.body.content.find(e => e.paragraph && /^-{3,}\s*$/.test(textOf(e)));
  return divider?.endIndex ?? 1;
}

/**
 * F: Doc の冒頭に greeting 行がなければ挿入する（重複防止）
 * 戻り値: { inserted: boolean } — greeting 行を挿入したか、もともとあったか
 */
export async function insertGreetingIfNeeded(options) {
  const { token, url, doc, paragraphs, api } = await loadDoc(options);
  if (paragraphs.some(elem => textOf(elem).includes(greeting))) return { inserted: false };

  const heading = paragraphs.find(elem => textOf(elem).startsWith('【Meetカンペ】'));
  if (!heading?.endIndex) throw new Error('カンペの見出しが見つかりません');
  // Docs requires the insertion point to precede the final newline.
  const atEnd = heading === doc.body.content.at(-1);
  const index = heading.endIndex - Number(atEnd);
  const startIndex = index + Number(atEnd);
  await api(token, `${url}:batchUpdate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(doc.revisionId && { writeControl: { requiredRevisionId: doc.revisionId } }),
      requests: [
        {
          insertText: {
            location: { index },
            text: atEnd ? `\n${GREETING_LINE}` : `${GREETING_LINE}\n\n`,
          },
        },
        {
          updateTextStyle: {
            range: { startIndex, endIndex: startIndex + GREETING_LINE.length },
            textStyle: { bold: true, fontSize: { magnitude: 14, unit: 'PT' } },
            fields: 'bold,fontSize',
          },
        },
      ],
    }),
  });
  return { inserted: true };
}
