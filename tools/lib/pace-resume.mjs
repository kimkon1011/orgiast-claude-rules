// Account scope is explicit: another PC on the same exhausted account is not an alternative quota.
export function planPaceResume({ now = Date.now(), account, targetAccount, delegationAvailable = false,
  targetEligible = false, resetAt, nextPatrolAt, retryAt } = {}) {
  if (delegationAvailable && targetEligible && targetAccount && account && targetAccount !== account) {
    return { action: 'delegate-now', resumeAt: new Date(now).toISOString(), scope: 'account', account, targetAccount };
  }
  const candidates = [resetAt, retryAt, nextPatrolAt].map(Date.parse).filter(Number.isFinite);
  const at = candidates.length ? Math.max(now, Math.min(...candidates)) : now;
  return { action: 'recheck', resumeAt: new Date(at).toISOString(), scope: 'account', account };
}
