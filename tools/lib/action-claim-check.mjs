import { detectClaims, detectUnexecutedPlans } from './action-claim.mjs';
import { parseEvidenceTags, verifyClaim } from './action-evidence.mjs';

export async function checkActionClaims(text, { at, deps } = {}) {
  const tags = parseEvidenceTags(text);
  const findings = [];
  for (const claim of detectClaims(text).claims) {
    const verification = await verifyClaim(claim, { at, tags, context: text, deps });
    if (verification.status !== 'VERIFIED') {
      const hard = claim.inDraft || (verification.status === 'MISSING' && tags.length > 0);
      findings.push({ kind: 'UNBACKED_CLAIM', claim, verification, hard, recordOnly: !hard });
    }
  }
  for (const plan of detectUnexecutedPlans(text)) findings.push({ kind: 'PLAN_UNEXECUTED', plan, hard: true, recordOnly: false });
  return findings;
}
