import { getDriveToken } from './drive-auth.mjs';

export function extractMeetInfo(event) {
  const hangoutLink = event.hangoutLink || '';
  let meetUrl = hangoutLink;
  if (!meetUrl && event.conferenceData?.entryPoints) {
    const videoEntry = event.conferenceData.entryPoints.find(e => e.entryPointType === 'video');
    if (videoEntry?.uri) meetUrl = videoEntry.uri;
  }
  if (!meetUrl) return null;

  const match = meetUrl.match(/meet\.google\.com\/([a-z0-9-]+)/i);
  const conferenceCode = match ? match[1].toLowerCase() : (event.conferenceData?.conferenceId || null);
  if (!conferenceCode) return null;

  return { meetUrl, conferenceCode };
}

export function extractCueDocIds(description = '') {
  const lines = (description || '').replace(/<(?:br\b[^>]*|\/(?:p|div|li))>/gi, '\n')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/<a\b[^>]*href=["']?([^"'\s>]+)[^>]*>/gi, ' $1 ')
    .replace(/<[^>]*>/g, '').split(/\r?\n/);
  return lines.flatMap(line => {
    const marker = line.match(/📝カンペ（社内用）\s*[:：](.*)/u);
    if (!marker) return [];
    return [...new Set(Array.from(marker[1].matchAll(/https:\/\/docs\.google\.com\/(?:a\/[^/]+\/)?document\/(?:u\/\d+\/)?d\/([\w-]+)/gi), m => m[1]))];
  });
}

export function sameMeeting(event, copy) {
  const code = extractMeetInfo(event)?.conferenceCode;
  return Boolean(code && code === extractMeetInfo(copy)?.conferenceCode &&
    Date.parse(event.start?.dateTime) === Date.parse(copy.start?.dateTime));
}

export function resolveCueDoc({ event, copies = [], stateDocId }) {
  const organizer = event.organizer?.email?.toLowerCase();
  const matching = copies.map(c => c.event ? { ...c.event, calendarId: c.calendarId } : c)
    .filter(c => sameMeeting(event, c));
  const isOrganizer = c => c.organizer?.self || (organizer && c.calendarId?.toLowerCase() === organizer);
  const ids = new Map();
  function add(copy, source) {
    for (const id of extractCueDocIds(copy.description)) if (!ids.has(id)) ids.set(id, source);
  }
  for (const copy of matching.filter(isOrganizer)) add(copy, 'organizer');
  add(event, 'event');
  for (const copy of matching) add(copy, 'copy');
  if (stateDocId && !ids.has(stateDocId)) ids.set(stateDocId, 'state');
  const [docId = null, ...conflicts] = ids.keys();
  return { docId, source: ids.get(docId) ?? null, conflicts };
}

export async function fetchEventCopies({ event, calendars, getToken = getDriveToken, fetchImpl = globalThis.fetch, signal }) {
  const copies = [];
  const kim = 'kim@orgiast.jp';
  for (const calendarId of new Set(calendars ?? [event.organizer?.email, kim])) {
    if (!calendarId || !event.id) continue;
    const impersonate = /@orgiast\.jp$/i.test(calendarId) ? calendarId : kim;
    const token = await getToken({ impersonate, scope: 'https://www.googleapis.com/auth/calendar.events', signal });
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(event.id)}`;
    const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` }, signal });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`予定取得失敗 HTTP ${res.status}`);
    copies.push({ ...await res.json(), calendarId });
  }
  return copies;
}
