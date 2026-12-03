import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// 金さん本人が操作するAIのBeeper chatID（確認済み・2026-12-03時点）
export const KIM_OWN_AI_CHATS = {
  '!YwWznACGzuXQ7e5dcBjZ:beeper.local': 'ふわ(Meta Muse)',
  '!LJGzVBvBS4q30enMdUNd:beeper.local': 'ドット(ChatGPT Dots)',
};

export const handoffApprovalFile = (home = process.env.ORGIAST_HOME || os.homedir()) =>
  path.join(home, '.claude', 'kim-ai-handoff-approvals.json');

export function readHandoffApprovals(home) {
  try {
    const approvals = JSON.parse(fs.readFileSync(handoffApprovalFile(home), 'utf8'));
    return Array.isArray(approvals) ? approvals : [];
  } catch { return []; }
}

export function activeHandoffApproval(approvals, chatId) {
  if (!Array.isArray(approvals)) return null;
  return approvals.find(approval => {
    if (!approval || typeof approval !== 'object') return false;
    const matches = approval.to === '*' || (Array.isArray(approval.to) && approval.to.includes(chatId));
    const revoked = approval.revokedAt !== null && approval.revokedAt !== undefined && approval.revokedAt !== '';
    const expires = approval.expiresAt;
    const unexpired = expires === null || expires === undefined || expires === '' ||
      (Number.isFinite(Date.parse(expires)) && Date.parse(expires) >= Date.now());
    return matches && !revoked && unexpired && Number.isFinite(Date.parse(approval.approvedAt)) &&
      typeof approval.approver === 'string' && approval.approver.trim() &&
      typeof approval.source === 'string' && approval.source.trim();
  }) ?? null;
}

export function hasActiveHandoffApproval(target, { home } = {}) {
  return target?.channel === 'beeper' && Boolean(KIM_OWN_AI_CHATS[target.to]) &&
    Boolean(activeHandoffApproval(readHandoffApprovals(home), target.to));
}
