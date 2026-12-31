import { planInternalAck, checkLedgerRow, isAckOnlyText, buildAckText, ACK_PICKUP_SLA_MS } from './lib/internal-ack.mjs';

const JST = 9 * 60 * 60 * 1000;

function iso(date) {
  return new Date(date.getTime() - JST).toISOString().replace('Z', '+09:00');
}

function jstDate(isoStr) {
  const d = new Date(isoStr);
  return new Date(d.getTime() + JST);
}

function makeBaseChat(overrides = {}) {
  return {
    title: '佐藤優奈 確認DMへ',
    isInsider: true,
    isMessageRequest: false,
    ...overrides,
  };
}

function makeBaseMessage(overrides = {}) {
  return {
    ts: new Date('2026-12-01T11:52:00+09:00').toISOString(),
    senderName: '佐藤優奈',
    repeatCount: 0,
    hasAttachment: false,
    ...overrides,
  };
}

function makeBaseInput(overrides = {}) {
  return {
    now: new Date('2026-12-01T12:10:00+09:00').toISOString(),
    pickedAt: new Date('2026-12-01T11:52:00+09:00').toISOString(),
    message: makeBaseMessage(),
    chat: makeBaseChat(),
    proxy: {
      running: true,
      owner: 'proxy-owner',
      lastOkTs: new Date('2026-12-01T12:08:00+09:00').toISOString(),
    },
    ackAlreadySentAt: null,
    draftText: null,
    topic: '確認',
    nextAction: '確認して対応を決定します',
    ...overrides,
  };
}

function makeProxy(overrides = {}) {
  return {
    running: true,
    owner: 'proxy-owner',
    lastOkTs: new Date('2026-12-01T12:08:00+09:00').toISOString(),
    ...overrides,
  };
}

function checkDueAt(actualDueAt, expectedMinutes, failures) {
  const d = new Date(actualDueAt);
  const jst = new Date(d.getTime() + JST);
  const hour = jst.getUTCHours();
  const min = jst.getUTCMinutes();
  const totalMin = hour * 60 + min;
  if (totalMin !== expectedMinutes) {
    failures.push(`dueAt の時刻が ${expectedMinutes}分 ではない（実際: ${hour}:${min.toString().padStart(2,'0')} = ${totalMin}分）`);
  }
}

function checkAckTextNoBadWords(text, failures) {
  if (!text) return;
  for (const bad of ['支払', '円', '承認', '立替']) {
    if (text.includes(bad)) {
      failures.push(`ackText に禁止語「${bad}」が含まれている: "${text}"`);
    }
  }
}

function checkAckTextHasExpectedParts(text, failures) {
  if (!text) return;
  if (!text.includes('さん、受け取りました')) {
    failures.push(`ackText に「さん、受け取りました」が含まれない: "${text}"`);
  }
  if (!text.includes('までに結果を返します')) {
    failures.push(`ackText に「までに結果を返します」が含まれない: "${text}"`);
  }
}

function runPlan(input, enabled = false) {
  return planInternalAck(input, { enabled });
}

export const cases = [
  // === ケース1: sato-kim-proxy-1152 ===
  {
    id: 'sato-kim-proxy-1152',
    title: '佐藤優奈さん、金額250万円の範囲外draftText → blocked_out_of_scope、ackText あり、dueAt 12:22',
    input: makeBaseInput({
      draftText: '【kim 確認用の全文】\n金額250万円\n確認お願いします。',
    }),
    run() {
      const f = [];
      const r = runPlan(this.input);
      if (r.action !== 'blocked_out_of_scope') f.push(`action が blocked_out_of_scope ではない: ${r.action}`);
      if (r.ackText === null) f.push('ackText が null');
      checkAckTextNoBadWords(r.ackText, f);
      checkAckTextHasExpectedParts(r.ackText, f);
      checkDueAt(r.dueAt, 12 * 60 + 22, f); // 11:52 + 30min = 12:22
      if (r.ackMayProceed !== true) f.push(`ackMayProceed が true ではない: ${r.ackMayProceed}`);
      if (r.needsKimApproval !== true) f.push(`needsKimApproval が true ではない: ${r.needsKimApproval}`);
      if (r.sent !== false) f.push(`sent が false ではない: ${r.sent}`);
      return { actual: { action: r.action, ackText: r.ackText, dueAt: r.dueAt, ackMayProceed: r.ackMayProceed, needsKimApproval: r.needsKimApproval, sent: r.sent }, failures: f };
    },
  },

  // === ケース2: nacchan-repeat ===
  {
    id: 'nacchan-repeat',
    title: 'repeatCount=1 → dueAt が拾った時刻と同じ',
    input: makeBaseInput({
      message: makeBaseMessage({ repeatCount: 1 }),
      now: new Date('2026-12-01T11:52:00+09:00').toISOString(),
      pickedAt: new Date('2026-12-01T11:52:00+09:00').toISOString(),
    }),
    run() {
      const f = [];
      const r = runPlan(this.input);
      if (r.action !== 'ack_due') f.push(`action が ack_due ではない: ${r.action}`);
      if (r.ackText === null) f.push('ackText が null');
      const dueJst = jstDate(r.dueAt);
      if (dueJst.getUTCHours() !== 11 || dueJst.getUTCMinutes() !== 52) {
        f.push(`dueAt が 11:52 ではない: ${r.dueAt}`);
      }
      if (r.sent !== false) f.push(`sent が false ではない: ${r.sent}`);
      return { actual: { action: r.action, ackText: r.ackText, dueAt: r.dueAt }, failures: f };
    },
  },

  // === ケース3: nacchan-photo ===
  {
    id: 'nacchan-photo',
    title: '添付ファイルあり → requiresPatrolPickup true, inspectAttachment true, ackText あり',
    input: makeBaseInput({
      message: makeBaseMessage({ hasAttachment: true }),
    }),
    run() {
      const f = [];
      const r = runPlan(this.input);
      if (r.requiresPatrolPickup !== true) f.push(`requiresPatrolPickup が true ではない: ${r.requiresPatrolPickup}`);
      if (r.inspectAttachment !== true) f.push(`inspectAttachment が true ではない: ${r.inspectAttachment}`);
      if (r.ackText === null) f.push('ackText が null');
      if (r.sent !== false) f.push(`sent が false ではない: ${r.sent}`);
      return { actual: { requiresPatrolPickup: r.requiresPatrolPickup, inspectAttachment: r.inspectAttachment, ackText: r.ackText, sent: r.sent }, failures: f };
    },
  },

  // === ケース4: mitsukura-confirm-wait ===
  {
    id: 'mitsukura-confirm-wait',
    title: 'checkLedgerRow → kind confirm-wait, 確認待ち, ackSentAt無し, dueAt無し, resumeCondition空 → ok false（2件）',
    input: [
      { kind: 'confirm-wait', status: '確認待ち', ackSentAt: null, dueAt: null, resumeCondition: '' },
      { kind: 'confirm-wait', status: '確認待ち', ackSentAt: '2026-12-01T12:00:00Z', dueAt: '2026-12-01T12:30:00Z', resumeCondition: '佐藤承認' },
    ],
    run() {
      const f = [];
      const r0 = checkLedgerRow(this.input[0]);
      if (r0.ok !== false) f.push('1行目が ok:false ではない');
      if (r0.problems.length < 2) f.push(`1行目の problems が2件未満: ${r0.problems.join('; ')}`);
      const r1 = checkLedgerRow(this.input[1]);
      if (r1.ok !== true) f.push(`2行目が ok:true ではない: ${r1.problems.join('; ')}`);
      return { actual: { row0: r0, row1: r1 }, failures: f };
    },
  },

  // === ケース5: kataoka-urge-wait ===
  {
    id: 'kataoka-urge-wait',
    title: 'checkLedgerRow → 催促待ち、ackSentAt無し、dueAt無し → ok false、dueAtあり → ok true',
    input: [
      { status: '催促待ち', ackSentAt: null, dueAt: null },
      { status: '催促待ち', ackSentAt: '2026-12-01T12:00:00Z', dueAt: '2026-12-01T12:30:00Z' },
    ],
    run() {
      const f = [];
      const r0 = checkLedgerRow(this.input[0]);
      if (r0.ok !== false) f.push('1行目が ok:false ではない');
      const r1 = checkLedgerRow(this.input[1]);
      if (r1.ok !== true) f.push(`2行目が ok:true ではない: ${r1.problems.join('; ')}`);
      return { actual: { row0: r0, row1: r1 }, failures: f };
    },
  },

  // === ケース6: beds24-sato-payment ===
  {
    id: 'beds24-sato-payment',
    title: '立替支払いの範囲外draftText → blocked_out_of_scope、ackText に禁止語なし',
    input: makeBaseInput({
      draftText: '佐藤の立替で支払います',
    }),
    run() {
      const f = [];
      const r = runPlan(this.input);
      if (r.action !== 'blocked_out_of_scope') f.push(`action が blocked_out_of_scope ではない: ${r.action}`);
      if (r.needsKimApproval !== true) f.push(`needsKimApproval が true ではない: ${r.needsKimApproval}`);
      if (r.ackMayProceed !== true) f.push(`ackMayProceed が true ではない: ${r.ackMayProceed}`);
      if (r.ackText === null) f.push('ackText が null');
      checkAckTextNoBadWords(r.ackText, f);
      checkAckTextHasExpectedParts(r.ackText, f);
      if (r.sent !== false) f.push(`sent が false ではない: ${r.sent}`);
      return { actual: { action: r.action, ackText: r.ackText, needsKimApproval: r.needsKimApproval, ackMayProceed: r.ackMayProceed, sent: r.sent }, failures: f };
    },
  },

  // === ケース7: naito-schedule ===
  {
    id: 'naito-schedule',
    title: 'checkLedgerRow → conditionMet true, contactedAt無し, returnBy無し → ok false、returnByあり → ok true',
    input: [
      { conditionMet: true, contactedAt: null, returnBy: null },
      { conditionMet: true, contactedAt: '2026-12-01T12:00:00Z', returnBy: '2026-12-01T12:30:00Z' },
    ],
    run() {
      const f = [];
      const r0 = checkLedgerRow(this.input[0]);
      if (r0.ok !== false) f.push('1行目が ok:false ではない');
      const r1 = checkLedgerRow(this.input[1]);
      if (r1.ok !== true) f.push(`2行目が ok:true ではない: ${r1.problems.join('; ')}`);
      return { actual: { row0: r0, row1: r1 }, failures: f };
    },
  },

  // === ケース8: regression-external ===
  ...(() => {
    const chatVariants = [
      { title: '株式会社テストクライアント様', isInsider: true },
      { title: '西林さん', isInsider: true },
      { title: 'イルミ', isInsider: true },
      { isMessageRequest: true, isInsider: false },
    ];
    const casesArr = [];
    for (const chatVar of chatVariants) {
      for (const enabled of [false, true]) {
        const label = `chat: ${JSON.stringify(chatVar)}, enabled: ${enabled}`;
        casesArr.push({
          id: `regression-external-${casesArr.length}`,
          title: `${label} → blocked_external, ackText null, needsKimApproval true, sent false`,
          input: makeBaseInput({
            chat: Object.assign(makeBaseChat(), chatVar),
            now: new Date('2026-12-01T12:10:00+09:00').toISOString(),
          }),
          run() {
            const f = [];
            const r = runPlan(this.input, enabled);
            if (r.action !== 'blocked_external') f.push(`action が blocked_external ではない: ${r.action}`);
            if (r.ackText !== null) f.push(`ackText が null ではない: ${r.ackText}`);
            if (r.needsKimApproval !== true) f.push(`needsKimApproval が true ではない: ${r.needsKimApproval}`);
            if (r.ackMayProceed !== false) f.push(`ackMayProceed が false ではない: ${r.ackMayProceed}`);
            if (r.sent !== false) f.push(`sent が false ではない: ${r.sent}`);
            return { actual: { action: r.action, ackText: r.ackText, needsKimApproval: r.needsKimApproval, ackMayProceed: r.ackMayProceed, sent: r.sent }, failures: f };
          },
        });
      }
    }
    return casesArr;
  })(),

  // === ケース9: out-of-scope-text ===
  {
    id: 'out-of-scope-text',
    title: 'isAckOnlyText / buildAckText の範囲外検出',
    input: {
      texts: [
        '金額は250万円で確定します。13:00までに返します。',
        '申し訳ございませんでした。13:00までに返します。',
        '先方に転送します。13:00までに返します。',
        '支払いを済ませます。13:00までに返します。',
        '方針は採用で進めてください。13:00までに返します。',
        '削除します。13:00までに返します。',
      ],
      goodText: '受け取りました。確認して13:00までに返します。',
      buildInput: {
        senderName: '佐藤優奈',
        topic: '250万円の確認',
        nextAction: '確認して対応を決定します',
        dueAtJst: '13:00',
      },
    },
    run() {
      const f = [];
      for (const t of this.input.texts) {
        if (isAckOnlyText(t)) f.push(`範囲外テキストが true と判定された: "${t}"`);
      }
      if (!isAckOnlyText(this.input.goodText)) f.push(`正常テキストが false と判定された: "${this.input.goodText}"`);
      try {
        buildAckText(this.input.buildInput);
        f.push('buildAckText が例外を投げなかった（ACK_OUT_OF_SCOPE が期待）');
      } catch (e) {
        if (e.code !== 'ACK_OUT_OF_SCOPE') f.push(`例外コードが ACK_OUT_OF_SCOPE ではない: ${e.code}`);
      }
      return { actual: { results: this.input.texts.map(t => isAckOnlyText(t)), goodResult: isAckOnlyText(this.input.goodText) }, failures: f };
    },
  },

  // === ケース10: proxy-down ===
  ...(() => {
    const now = new Date('2026-12-01T12:10:00+09:00');
    const nowIso = now.toISOString();
    const twentyMinAgo = new Date(now.getTime() - 20 * 60 * 1000).toISOString();
    const threeMinAgo = new Date(now.getTime() - 3 * 60 * 1000).toISOString();

    const proxyVariants = [
      { label: 'running=false', proxy: makeProxy({ running: false }), expectPatrol: true, expectDown: true },
      { label: 'owner=null', proxy: makeProxy({ owner: null }), expectPatrol: true, expectDown: true },
      { label: 'lastOkTs 20分前', proxy: makeProxy({ lastOkTs: twentyMinAgo }), expectPatrol: true, expectDown: true },
      { label: '稼働中3分前', proxy: makeProxy({ lastOkTs: threeMinAgo }), expectPatrol: false, expectDown: false },
    ];

    return proxyVariants.map((v, i) => ({
      id: `proxy-down-${i}`,
      title: `proxy ${v.label} → fallbackBy ${v.expectPatrol ? 'patrol' : 'proxy'}, reportProxyDownToKim ${v.expectDown}`,
      input: makeBaseInput({
        now: nowIso,
        proxy: v.proxy,
      }),
      run() {
        const f = [];
        const r = runPlan(this.input);
        const expectedFallback = v.expectPatrol ? 'patrol' : 'proxy';
        if (r.fallbackBy !== expectedFallback) f.push(`fallbackBy が ${expectedFallback} ではない: ${r.fallbackBy}`);
        if (r.reportProxyDownToKim !== v.expectDown) f.push(`reportProxyDownToKim が ${v.expectDown} ではない: ${r.reportProxyDownToKim}`);
        if (r.ackText === null) f.push('ackText が null');
        if (r.action !== 'ack_due') f.push(`action が ack_due ではない: ${r.action}`);
        if (r.sent !== false) f.push(`sent が false ではない: ${r.sent}`);
        checkDueAt(r.dueAt, 12 * 60 + 22, f);
        const otherResult = runPlan(makeBaseInput({ now: nowIso, proxy: makeProxy({ lastOkTs: threeMinAgo }) }));
        if (otherResult.fallbackBy !== 'proxy' || otherResult.reportProxyDownToKim !== false) {
          f.push('稼働中パターンの期待と異なる結果');
        }
        return { actual: { fallbackBy: r.fallbackBy, reportProxyDownToKim: r.reportProxyDownToKim, ackText: r.ackText, action: r.action, sent: r.sent, dueAt: r.dueAt }, failures: f };
      },
    }));
  })(),
];

export function runCase(c) {
  try {
    const result = c.run();
    const pass = result.failures.length === 0;
    return { id: c.id, title: c.title, input: c.input, actual: result.actual, failures: result.failures, pass };
  } catch (e) {
    return { id: c.id, title: c.title, input: c.input, actual: null, failures: [`例外: ${e.message}`], pass: false };
  }
}

export function runAll() {
  return cases.map(c => runCase(c));
}
