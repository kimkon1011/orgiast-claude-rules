export const NOTIFICATION_SENDER_PATTERNS = [
  /noreply/i,
  /no-reply/i,
  /notifications@/i,
  /donotreply/i,
  /mailer-daemon/i,
  /apps-scripts-notifications/i,
];

const NOTIFICATION_SUBJECT_PATTERN = /^Summary of failures(?: for Google Apps Script)?\b/i;

export function isNotificationSender({ sender = '', subject = '', automated = false } = {}) {
  return Boolean(automated)
    || NOTIFICATION_SENDER_PATTERNS.some(pattern => pattern.test(String(sender)))
    || NOTIFICATION_SUBJECT_PATTERN.test(String(subject).trim());
}
