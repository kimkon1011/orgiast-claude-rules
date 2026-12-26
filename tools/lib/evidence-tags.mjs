const TAG_RE = /\[証跡\s*[：:]\s*(order-(\d{3})#([^\]\s]+)|beeper#([^\]\s]+)|drive#([^\]\s]+))\]/g;

export function parseEvidenceTags(text) {
  return [...String(text ?? '').matchAll(TAG_RE)].map(m => m[2] ? { type: 'order', pc: m[2], id: m[3], raw: m[1] }
    : m[4] ? { type: 'beeper', id: m[4], raw: m[1] } : { type: 'drive', id: m[5], raw: m[1] });
}
export function stripEvidenceTags(text) { return String(text ?? '').replace(TAG_RE, '').replace(/[ \t]+(?=\n|$)/g, '').replace(/ {2,}/g, ' ').trim(); }
