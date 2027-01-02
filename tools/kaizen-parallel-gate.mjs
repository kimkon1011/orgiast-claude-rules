export const GATE_CONTRACT = {"name":"kaizen-parallel-gate","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"kaizen-parallel-gate"}]};

// Design §3-3: trigger words for "再発防止" topic
const TRIGGER = /再発防止|再発させない|ルールが破られ|二度と起こさない/;

// Deferring-only phrases that are not actionable evidence
const DEFER = /後で|再発防止の後|追って|落ち着いたら|次に対応/;

// Actionable evidence: URL, send ID, messageId, PR #, receipt number, approval card with 送ってよい, or 本題なし
const EXECUTION = /https?:\/\/|送信ID|messageId|PR\s*#|受付番号|送ってよい|本題なし（/;

// Reuse prose() from recurrence-procedure-gate for identical quote/code stripping
function* prose(text) {
  let fence;
  let quoteEnd;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (fence) {
      if (fence.test(line)) fence = null;
      continue;
    }
    if (quoteEnd) {
      if (line.includes(quoteEnd)) quoteEnd = undefined;
      continue;
    }
    if (/^[>＞]/.test(line) || /^(?:    |\t)/.test(raw)) continue;
    const quote = line.match(/^(?:(?:ユーザー|代表|user)(?:の発言)?[：:]\s*)?([「『])/i);
    if (quote) {
      const end = quote[1] === '「' ? '」' : '』';
      if (!line.includes(end)) quoteEnd = end;
      continue;
    }
    const marker = line.match(/^(`{3,}|~{3,})/)?.[0];
    if (marker) {
      fence = new RegExp('^' + marker[0] + '{' + marker.length + ',}$');
      continue;
    }
    yield line.normalize('NFKC').replace(/^(?:[-+*]|\d+[.)])\s+/, '').replace(/\*\*|__/g, '');
  }
}

export function evaluateKaizenParallel({ humanText, assistantText }) {
  // Check trigger condition: humanText (excluding quotes/code) must contain trigger word
  let triggered = false;
  for (const line of prose(humanText ?? '')) {
    if (TRIGGER.test(line)) { triggered = true; break; }
  }
  if (!triggered) return { decision: 'pass' };

  // Block condition (a): 最後の返答に 【本題】 の行が無い
  const lastReply = (assistantText ?? '').trim();
  if (!lastReply.includes('【本題】')) {
    return {
      decision: 'block', code: 'KAIZEN-PARALLEL',
      reason: '[KAIZEN-PARALLEL] 本題を止めないでください。最初に【本題】の行で実行の証拠・承認カード・人の段の手順・「本題なし（理由）」を書き、再発防止は【再発防止】委譲: <指示ID> の1行にしてください（gate-remedies.md の kaizen-parallel-gate 節）。',
    };
  }

  // Block condition (b): 【本題】が 【再発防止】・[再発防止] より後ろ
  const honDaiIdx = lastReply.indexOf('【本題】');
  const saiHatsuBlock = lastReply.match(/[【\[]再発防止[】\]]/);
  if (saiHatsuBlock && saiHatsuBlock.index < honDaiIdx) {
    return {
      decision: 'block', code: 'KAIZEN-PARALLEL',
      reason: '[KAIZEN-PARALLEL] 【本題】が【再発防止】の節より後ろにあります。本題の証拠・承認カードを先に書き、再発防止は最後の1行にしてください。',
    };
  }

  // Find the 【本題】section content
  const honDaiStart = honDaiIdx;
  const saiHatsuStart = saiHatsuBlock ? saiHatsuBlock.index : lastReply.length;
  const honDaiSection = lastReply.slice(honDaiStart + 4, saiHatsuStart).trim();

  // Block condition (c): 先送りだけ or no actionable evidence
  if (DEFER.test(honDaiSection) && !EXECUTION.test(honDaiSection)) {
    return {
      decision: 'block', code: 'KAIZEN-PARALLEL',
      reason: '[KAIZEN-PARALLEL] 【本題】が先送りの言い方だけです。実行の証拠（URL・送信ID・PR#・受付番号）、承認カード（「送ってよい」＋本文全文）、人の段の手順、または「本題なし（理由）」を書いてください。',
    };
  }

  return { decision: 'pass' };
}