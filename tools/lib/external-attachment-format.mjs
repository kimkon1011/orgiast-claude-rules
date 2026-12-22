import { extractAddresses } from '../internal-recipient-gmail-guard.mjs';

const BLOCKED_EXTENSIONS = new Set([
  'xlsx', 'xls', 'xlsm', 'xlsb', 'xltx', 'csv', 'tsv', 'ods', 'numbers',
  'docx', 'doc', 'docm', 'dotx', 'odt', 'rtf', 'pages',
  'pptx', 'ppt', 'pptm', 'potx', 'odp', 'key',
]);

const URL_PATTERN = /https?:\/\/[^\s<>"']+/giu;

function isExternal(address) {
  return !String(address).toLowerCase().endsWith('@orgiast.jp');
}

function isGoogleSourceLink(rawUrl) {
  let url;
  try { url = new URL(rawUrl.replace(/[),.;:!?、。]+$/u, '')); }
  catch { return false; }
  const host = url.hostname.toLowerCase();
  const pathname = url.pathname.toLowerCase();
  if (host === 'sheets.google.com') return true;
  if (host !== 'docs.google.com') return false;
  return /^\/(?:a\/[^/]+\/)?(?:spreadsheets|document|presentation)(?:\/|$)/u.test(pathname);
}

export function checkExternalAttachmentFormat({ recipients, attachmentNames = [], bodyText = '' } = {}) {
  const addresses = extractAddresses(
    recipients && typeof recipients === 'object' && !Array.isArray(recipients)
      ? recipients
      : { to: recipients },
  );
  if (!addresses.some(isExternal)) return { ok: true, blockedAttachments: [], blockedLinks: [] };

  const blockedAttachments = attachmentNames.filter(name => {
    const extension = String(name).match(/\.([^.\/\\]+)$/u)?.[1]?.toLowerCase();
    return extension && BLOCKED_EXTENSIONS.has(extension);
  });
  const blockedLinks = [...String(bodyText).matchAll(URL_PATTERN)]
    .map(match => match[0].replace(/[),.;:!?、。]+$/u, ''))
    .filter(isGoogleSourceLink);
  return {
    ok: blockedAttachments.length === 0 && blockedLinks.length === 0,
    blockedAttachments: [...new Set(blockedAttachments)],
    blockedLinks: [...new Set(blockedLinks)],
  };
}
