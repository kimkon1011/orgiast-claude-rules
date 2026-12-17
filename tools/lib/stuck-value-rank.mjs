/**
 * stuck-value-rank.mjs — 詰まり（承認待ち・対策待ち）を効果額で順位付ける純関数群
 *
 * このモジュールは I/O を行わず、すべての関数は引数で与えられた値のみから結果を計算する。
 */

// ── Value 解決 ────────────────────────────────────────────────

/**
 * 1件の value 記述から長期効果額（円）と日次損失（円）を計算する。
 * value が無い／数値として解釈できない場合は known:false を返す。
 *
 * @param {object} item  - { value?: { unitYen, perMonth, oneTimeYen, months, basis } }
 * @param {number} [defaultMonths=12]
 * @returns {{ known:boolean, longTermYen:number, dailyLossYen:number }}
 */
export function longTermValue(item, defaultMonths = 12) {
  const v = item?.value;
  if (!v || typeof v !== 'object') return { known: false, longTermYen: 0, dailyLossYen: 0 };
  const unitYen = Number(v.unitYen) || 0;
  const perMonth = Number(v.perMonth) || 0;
  const oneTimeYen = Number(v.oneTimeYen) || 0;
  const months = Number(v.months) || defaultMonths;
  if (!unitYen && !perMonth && !oneTimeYen) return { known: false, longTermYen: 0, dailyLossYen: 0 };
  const longTermYen = oneTimeYen + unitYen * perMonth * months;
  const dailyLossYen = unitYen * perMonth / 30;
  return { known: true, longTermYen, dailyLossYen };
}

/**
 * unlocks 参照を解決し、各 item に解決済みの長期効果額・日次損失を設定する。
 * unlocks 先が見つからない id は warnings に追加する。循環参照も検出して warnings に追加する。
 *
 * @param {object[]} items  - 各 item に少なくとも id プロパティが必要
 * @returns {{ items:object[], warnings:string[] }}
 */
export function resolveValues(items) {
  const warnings = [];
  const map = new Map(items.map(i => [i.id, i]));
  const resolved = new Set();

  function visit(item, visited) {
    if (resolved.has(item.id)) return;
    visited.add(item.id);

    const own = longTermValue(item);
    const unlockIds = item.unlocks;
    let unlockTotal = 0;
    let unlockDaily = 0;
    let unlockKnown = false;
    let isPrereq = false;
    let cycleDetected = false;

    if (Array.isArray(unlockIds) && unlockIds.length > 0) {
      isPrereq = true;
      for (const uid of unlockIds) {
        const target = map.get(uid);
        if (!target) {
          warnings.push(`存在しない id を参照: ${item.id} → ${uid}`);
          continue;
        }
        // 循環検出: 既に訪問中の id を参照したら循環
        if (visited.has(target.id)) {
          warnings.push(`循環参照を検出: ${[...visited, target.id].join(' → ')}`);
          cycleDetected = true;
          continue;
        }
        visit(target, visited);
        if (target._valueKnown && !target._cycleDetected) {
          unlockTotal += target._longTermYen;
          unlockDaily += target._dailyLossYen;
          unlockKnown = true;
        }
      }
    }

    // 前提の場合は unlocks 先（なければ自分の値）と自分の値の大きい方
    const known = own.known || unlockKnown;
    const longTermYen = isPrereq ? Math.max(own.longTermYen, unlockTotal) : own.longTermYen;
    const dailyLossYen = isPrereq ? Math.max(own.dailyLossYen, unlockDaily) : own.dailyLossYen;

    item._longTermYen = known ? longTermYen : 0;
    item._dailyLossYen = known ? dailyLossYen : 0;
    item._valueKnown = known;
    item._isPrerequisite = isPrereq && !cycleDetected; // 循環の前提は足さない
    if (cycleDetected) item._cycleDetected = true;
    resolved.add(item.id);
    visited.delete(item.id);
  }

  for (const item of items) {
    if (!resolved.has(item.id)) {
      visit(item, new Set());
    }
  }

  return { items, warnings };
}

/**
 * 効果額に基づくティア分類。
 * A = 前提（unlocks あり）かつ解決後の値が known、または長期効果額 >= aYen
 * B = >= bYen
 * C = それ未満
 * U = 効果額未記入（unknown）
 *
 * @param {object} item          - resolveValues 後の item（_longTermYen, _valueKnown, _isPrerequisite が設定済み）
 * @param {object} [config]      - { aYen, bYen }
 * @param {number} [config.aYen=1000000]
 * @param {number} [config.bYen=100000]
 * @returns {'A'|'B'|'C'|'U'}
 */
export function tierOf(item, config = {}) {
  const { aYen = 1000000, bYen = 100000 } = config;
  if (!item._valueKnown) return 'U';
  if (item._isPrerequisite || item._longTermYen >= aYen) return 'A';
  if (item._longTermYen >= bYen) return 'B';
  return 'C';
}

// ── 並び替え ──────────────────────────────────────────────────

/**
 * 詰まりの一覧を優先順に並べ替える。
 * 並び順: ① tier U と 前提（tier A かつ isPrerequisite） ② 長期効果額の降順 ③ deadlineAt の昇順（無しは最後）④ firstSeenAt の昇順
 * ただし U（未記入）は前提の次に置き、下位に沈めない。
 *
 * @param {object[]} items       - resolveValues 済みの item 配列
 * @param {object}   options
 * @param {number|string|Date} options.now - 現在時刻（ソートには使わないが rankStuck の出力に含める）
 * @param {object}   [options.tierConfig]  - tierOf に渡す閾値
 * @returns {{ rank:number, tier:string, longTermYen:number, dailyLossYen:number, isPrerequisite:boolean, needsEstimate:boolean, item:object }[]}
 */
export function rankStuck(items, { now, tierConfig } = {}) {
  const resolved = resolveValues(items);
  const ranked = resolved.items.map(item => {
    const t = tierOf(item, tierConfig);
    return { item, tier: t, longTermYen: item._longTermYen, dailyLossYen: item._dailyLossYen,
      isPrerequisite: item._isPrerequisite, needsEstimate: t === 'U' };
  });

  ranked.sort((a, b) => {
    // U 同士は互いに等価
    if (a.needsEstimate && b.needsEstimate) return 0;
    // U は A の次（A < U < その他）
    if (a.needsEstimate && !b.needsEstimate) {
      if (b.tier === 'A') return 1; // A < U
      return -1; // U < 非A
    }
    if (!a.needsEstimate && b.needsEstimate) {
      if (a.tier === 'A') return -1; // A < U
      return 1; // U < 非A
    }

    // 前提（AかつisPrerequisite）同士、または通常の A など
    const aPrio = (a.tier === 'A' && a.isPrerequisite) ? 0 : 1;
    const bPrio = (b.tier === 'A' && b.isPrerequisite) ? 0 : 1;
    if (aPrio !== bPrio) return aPrio - bPrio;

    // 長期効果額の降順
    if (b.longTermYen !== a.longTermYen) return b.longTermYen - a.longTermYen;

    // deadlineAt の昇順（無しは最後）
    const ad = a.item.deadlineAt ? Date.parse(a.item.deadlineAt) : Infinity;
    const bd = b.item.deadlineAt ? Date.parse(b.item.deadlineAt) : Infinity;
    if (Number.isFinite(ad) && !Number.isFinite(bd)) return -1;
    if (!Number.isFinite(ad) && Number.isFinite(bd)) return 1;
    if (ad !== bd) return (ad || Infinity) - (bd || Infinity);

    // firstSeenAt の昇順
    return Date.parse(a.item.firstSeenAt) - Date.parse(b.item.firstSeenAt);
  });

  return ranked.map((entry, index) => ({ ...entry, rank: index + 1 }));
}

// ── Policy For Item ────────────────────────────────────────────

/**
 * アイテムの value/unlocks から chasePolicy を計算する。
 * temp 作成・tierOf・chasePolicy の重複をこの関数に集約する。
 * value/unlocks が無い、または tier C/U の場合は null を返す。
 *
 * @param {object} item      - { value?, unlocks?, ... }
 * @param {object} [tierConfig] - valueTiers config ({ aYen, bYen, aIntervalHours, ... })
 * @returns {object|null}
 */
export function policyForItem(item, tierConfig = {}) {
  if (!item.value && !(Array.isArray(item.unlocks) && item.unlocks.length > 0)) return null;
  const ltv = longTermValue(item);
  const temp = {
    _longTermYen: ltv.known ? ltv.longTermYen : 0,
    _valueKnown: ltv.known,
    _isPrerequisite: Array.isArray(item.unlocks) && item.unlocks.length > 0,
  };
  const tier = tierOf(temp, tierConfig);
  if (tier === 'C') return null;
  return chasePolicy(tier, tierConfig);
}

// ── Daily Loop Plan ────────────────────────────────────────────

/**
 * 今日の対策の優先順位を決める。
 * 未解消の前提の詰まりが1件でもあればそれらを先頭に置き、
 * 新しい対策（newMeasures）は前提の最大値より効果が大きいものだけ前提より前に置ける。
 *
 * @param {object[]} items       - 現存する詰まりの配列（resolveValues 未処理でよい）
 * @param {object[]} newMeasures - 新しい対策の配列、各 { id, value: { unitYen, perMonth, oneTimeYen, months } }
 * @param {object}   [options]
 * @param {number|string|Date} [options.now]
 * @returns {{ order:object[], firstAction:object|null, reason:string, changeMethod:boolean }}
 */
export function dailyLoopPlan(items, newMeasures = [], { now } = {}) {
  const resolved = resolveValues(items);
  const nowDate = now ? new Date(now) : new Date();

  // 前提（unlocks あり・解決待ち）
  const prerequisites = resolved.items.filter(i => i._isPrerequisite);
  const maxPrereqValue = prerequisites.reduce((max, i) => Math.max(max, i._longTermYen || 0), 0);

  // 前提によって blocked されている件（id がいずれかの前提の unlocks に含まれる）
  const prereqIds = new Set(prerequisites.map(i => i.id));
  const blockedById = new Map(); // targetId → blockerId
  for (const p of prerequisites) {
    if (Array.isArray(p.unlocks)) {
      for (const uid of p.unlocks) {
        blockedById.set(uid, p.id);
      }
    }
  }

  const blocked = [];
  const mainItems = [];
  for (const item of resolved.items) {
    if (blockedById.has(item.id) && !item._isPrerequisite) {
      blocked.push({ ...item, blockedBy: blockedById.get(item.id) });
    } else {
      mainItems.push(item);
    }
  }

  // mainItems から前提を除く
  const nonPrereq = mainItems.filter(i => !i._isPrerequisite);

  // 効果額未記入（U）の件
  const needsEstimate = nonPrereq.filter(i => !i._valueKnown);
  // 残り（前提でない詰まり）
  const restItems = nonPrereq.filter(i => i._valueKnown);

  // 新しい対策の評価
  const measured = newMeasures.map(m => {
    const ltv = longTermValue(m);
    return { ...m, _longTermYen: ltv.known ? ltv.longTermYen : 0, _valueKnown: ltv.known };
  });

  // 前提より効果が大きい対策
  const highValueMeasures = measured.filter(m => m._longTermYen > maxPrereqValue);
  // 残りの対策
  const lowValueMeasures = measured.filter(m => m._longTermYen <= maxPrereqValue);

  highValueMeasures.sort((a, b) => b._longTermYen - a._longTermYen);

  // 並び順: ① 前提（長期効果額降順）
  prerequisites.sort((a, b) => (b._longTermYen || 0) - (a._longTermYen || 0));

  // ② 効果額未記入（firstSeenAt 昇順）
  needsEstimate.sort((a, b) => Date.parse(a.firstSeenAt) - Date.parse(b.firstSeenAt));

  // ③ 残り（前提でない詰まりと低評価対策）を一緒に rankStuck 順: 長期効果額降順 → deadlineAt 昇順 → firstSeenAt 昇順
  const restCombined = [...restItems, ...lowValueMeasures];
  const sortRest = (a, b) => {
    const ltA = a._longTermYen || 0;
    const ltB = b._longTermYen || 0;
    if (ltB !== ltA) return ltB - ltA;
    const ad = a.deadlineAt ? Date.parse(a.deadlineAt) : Infinity;
    const bd = b.deadlineAt ? Date.parse(b.deadlineAt) : Infinity;
    if (ad !== bd) return (ad || Infinity) - (bd || Infinity);
    const af = a.firstSeenAt ? Date.parse(a.firstSeenAt) : Infinity;
    const bf = b.firstSeenAt ? Date.parse(b.firstSeenAt) : Infinity;
    return (af || Infinity) - (bf || Infinity);
  };
  restCombined.sort(sortRest);

  const order = [
    ...highValueMeasures,
    ...prerequisites,
    ...needsEstimate,
    ...restCombined,
  ];

  // changeMethod 判定: 前提の詰まりが unresolvedDays >= 2
  let changeMethod = false;
  for (const p of prerequisites) {
    const firstSeen = p.firstSeenAt ? Date.parse(p.firstSeenAt) : null;
    if (firstSeen && nowDate.getTime() - firstSeen >= 2 * 86400000) {
      changeMethod = true;
      break;
    }
  }

  const firstAction = order.length > 0 ? {
    id: order[0].id,
    title: order[0].title || order[0].id,
    longTermYen: order[0]._longTermYen || 0,
  } : null;

  let reason;
  if (highValueMeasures.length > 0) {
    reason = `新しい対策（最大 ${highValueMeasures[0]._longTermYen.toLocaleString()}円）が前提の詰まり（最大 ${maxPrereqValue.toLocaleString()}円）より効果が大きいため、先に着手`;
  } else if (prerequisites.length > 0) {
    reason = `前提の詰まり（最大 ${maxPrereqValue.toLocaleString()}円）が未解消のため、それを優先`;
  } else {
    reason = '前提の詰まりなし、通常順';
  }

  return { order, firstAction, reason, changeMethod, blocked };
}

// ── Chase Policy ──────────────────────────────────────────────

/**
 * ティアごとの追いかけ方針を返す。
 *
 * @param {'A'|'B'|'C'|'U'} tier
 * @param {object}          [config] - オーバーライド用
 * @returns {object|null}
 */
export function chasePolicy(tier, config = {}) {
  if (tier === 'A') {
    return {
      intervalHours: config.aIntervalHours ?? 24,
      firstEscalateAfter: config.aFirstEscalateAfter ?? 3,
      escalate: config.aEscalate ?? 'kim-inbox',
      afterEscalateIntervalHours: config.aAfterEscalateIntervalHours ?? 48,
      maxPosts: config.aMaxPosts ?? 7,
      onMax: config.aOnMax ?? 'incident-candidate',
      stopNoDeadline: false,
    };
  }
  if (tier === 'B') {
    return {
      intervalHours: config.bIntervalHours ?? 48,
      maxPosts: config.bMaxPosts ?? 3,
      escalate: config.bEscalate ?? 'kim-inbox',
      stopNoDeadline: false,
    };
  }
  // C / U → null（既存の動きに任せる。ただし U は stopNoDeadline: false）
  return null;
}

// ── Next Chase ────────────────────────────────────────────────

/**
 * import { isQuiet } from './approval-chat-watch.mjs';
 * すでに同ファイルに isQuiet があるが、循環 import を避けるため in-house 版を実装する。
 */
function isoParts(value) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value)).map(x => [x.type, x.value]));
}

function minutesOfDay(value) {
  const q = isoParts(value);
  return Number(q.hour) * 60 + Number(q.minute);
}
function hm(value) {
  const [h, m] = String(value).split(':').map(Number);
  return h * 60 + m;
}
function isQuietLocal(now, config) {
  const n = minutesOfDay(now), start = hm(config?.quietHours?.start || '23:00'), end = hm(config?.quietHours?.end || '07:00');
  return start > end ? n >= start || n < end : n >= start && n < end;
}

/**
 * この件の次の再提示が必要かどうかを判定する。
 *
 * @param {object}   item            - { tier, deadlineAt, firstSeenAt }
 * @param {object}   options
 * @param {Date|number|string} options.now
 * @param {string[]} options.posts   - 過去の再提示時刻（ISO 文字列）の配列
 * @param {object}   options.config  - approval-chat-watch の config（quietHours など）
 * @returns {{ due:boolean, stage:string }}
 *   - stage: 'repost' | 'kim-inbox' | 'incident-candidate' | 'stop'
 */
export function nextChase(item, { now, posts = [], config } = {}) {
  const nowDate = new Date(now);
  const nowMs = nowDate.getTime();
  const policy = chasePolicy(item.tier, config?.valueTiers);
  const quiet = config?.quietHours || { start: '23:00', end: '07:00', advanceFrom: '22:00' };

  // C / U → 既存ロジックに任せる（due:false を返す）
  if (!policy) {
    // ただし U は stopNoDeadline:false なので完全に既存 stageAt 任せ
    return { due: false, stage: null };
  }

  // 23:00〜07:00 は due にしない
  if (isQuietLocal(nowDate, config)) {
    // 22:00〜23:00 で翌朝7時までに due になる件は前倒し
    const advanceFrom = hm(quiet.advanceFrom || '22:00');
    const quietStart = hm(quiet.start || '23:00');
    const n = minutesOfDay(nowDate);
    if (n >= advanceFrom && n < quietStart) {
      // 翌朝7時までに due になるか？
      const q = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(nowDate).map(x => [x.type, x.value]));
      const tomorrowMorning = Date.parse(`${q.year}-${q.month}-${q.day}T${quiet.end || '07:00'}:00+09:00`) + 86400000;
      const hoursUntilMorning = (tomorrowMorning - nowMs) / 3600000;
      if (posts.length === 0 || nowMs - Date.parse(posts[posts.length - 1]) >= (policy.intervalHours - 1) * 3600000) {
        // 前倒し due の場合、間隔が近いので due にする
        if (hoursUntilMorning <= policy.intervalHours + 1) {
          return { due: true, stage: determineStage(item, posts, policy) };
        }
      }
    }
    return { due: false, stage: null };
  }

  // deadlineAt があり既存の stageAt で段階3以上ならそちらも due（早いほう）
  // 実際の due 判定
  const lastPost = posts.length > 0 ? Date.parse(posts[posts.length - 1]) : 0;
  const timeSinceLastPost = lastPost > 0 ? (nowMs - lastPost) / 3600000 : Infinity;

  // エスカレーション後の間隔 check
  const escalationStage = determineEscalationStage(item, posts, policy);
  let effectiveInterval;
  if (escalationStage === 'escalated' && policy.afterEscalateIntervalHours) {
    effectiveInterval = policy.afterEscalateIntervalHours;
  } else {
    effectiveInterval = policy.intervalHours;
  }

  const due = timeSinceLastPost >= effectiveInterval;
  const stage = due ? determineStage(item, posts, policy) : null;

  return { due, stage: due ? stage : null };
}

function determineEscalationStage(item, posts, policy) {
  // A の firstEscalateAfter 回数で kim-inbox へ
  if (posts.length >= policy.firstEscalateAfter + 1) {
    return 'escalated';
  }
  return 'normal';
}

function determineStage(item, posts, policy) {
  const postCount = posts.length;

  // A tier: firstEscalateAfter counts of repost, then kim-inbox, then incident-candidate at maxPosts
  if (policy.firstEscalateAfter !== undefined) {
    if (postCount >= policy.maxPosts) {
      return 'incident-candidate';
    }
    if (postCount >= policy.firstEscalateAfter) {
      return 'kim-inbox';
    }
    return 'repost';
  }

  // B tier: 1 repost, then kim-inbox, then stop at maxPosts
  if (postCount >= policy.maxPosts) {
    return 'stop';
  }
  if (postCount >= 1) {
    return 'kim-inbox';
  }
  return 'repost';
}

// ── Format ────────────────────────────────────────────────────

/**
 * 1行の追いかけ行を生成する。
 *
 * @param {object} item - { longTermYen, dailyLossYen, deadlineAt, blocker, replyExample, tier }
 * @returns {string}
 */
export function formatChaseLine(item) {
  const yenPart = item._longTermYen > 0
    ? `効果 長期約${Math.round(item._longTermYen / 10000)}万円（1日あたり約${Math.round(item._dailyLossYen)}円の損）`
    : item._valueKnown ? `効果 長期約${Math.round(item._longTermYen / 10000)}万円`
    : '';
  const deadlinePart = item.deadlineAt
    ? `｜崩れる期限 ${jstDate(item.deadlineAt)}`
    : '｜崩れる期限 未記入';
  const blockerPart = `｜止まっている理由: ${item.blocker || '未記入'}`;
  const replyPart = `｜返事の例: ${item.replyExample || '未記入'}`;
  if (!yenPart) return `${deadlinePart}${blockerPart}${replyPart}`;
  return `${yenPart}${deadlinePart}${blockerPart}${replyPart}`;
}

function jstDate(value) {
  if (!value) return '未記入';
  const d = new Date(value);
  const q = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map(x => [x.type, x.value]));
  return `${q.year}-${q.month}-${q.day} ${q.hour}:${q.minute} JST`;
}