#!/usr/bin/env node
import { getDriveToken, driveApi } from '../lib/drive-auth.mjs';

// gb-reports/open-work-shared.md — 未完作業の正本（指示 20261209-1320-019-shared-list）。
export const FILE_ID = '1Z7qqpimqgW9Gz7k4iSJeYaHqAbQwCSag';
const MAX_LENGTH = 6000;

export async function fetchOpenWorkShared({ getToken = getDriveToken, api = driveApi } = {}) {
  const token = await getToken({ impersonate: 'seisaku-team@orgiast.jp' });
  const res = await api(token, `https://www.googleapis.com/drive/v3/files/${FILE_ID}?alt=media`);
  return res.text();
}

export function formatContext(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return '';
  const body = trimmed.length <= MAX_LENGTH
    ? trimmed
    : `${trimmed.slice(0, MAX_LENGTH)}\n…(以降省略。全文は Drive gb-reports/open-work-shared.md を参照)`;
  return `## 未完作業の共通リスト（gb-reports/open-work-shared.md）\n自分の担当行を確認し、状態が変わったら summary への記録と同時にこの共通リストも更新すること。\n\n${body}`;
}

try {
  const additionalContext = formatContext(await fetchOpenWorkShared());
  if (!additionalContext) throw new Error('empty');
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } }));
} catch (error) {
  console.error(`open-work-shared.md を読み込めません: ${error?.message || error}`);
  process.exitCode = 2;
}
