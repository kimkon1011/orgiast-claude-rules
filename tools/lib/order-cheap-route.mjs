// order-poll-018 向け 安いAI振り分け判定 純関数モジュール
// LLM 呼び出し・ファイル I/O を行わない（15分毎のポーラーで同期的に使う前提）
// 戻り値の reason は必ず非空（空になりそうなら既定文で埋める）

/**
 * @param {object} order - { id, body, kind }
 * @param {object} routing - cheap-ai-routing.json をパースしたオブジェクト
 * @returns {{ routed: boolean, category: string, lane: string, provider: string|null, model: string|null, reason: string }}
 */
export function decideCheapRoute(order, routing) {
  const body = order.id + '\n' + order.body;
  const orderRouting = routing.orderRouting;
  if (!orderRouting || !Array.isArray(orderRouting.rules)) {
    return { routed: false, category: 'unknown', lane: 'claude', provider: null, model: null, reason: '振り分け設定なしのためClaude監督が実行' };
  }

  // 1. routine は設定の routineLane へ
  if (order.kind === 'routine') {
    const lane = routing.routineLane || 'cheap-code';
    const provider = routing.routineProvider || 'deepseek';
    const model = routing.routineModel || 'deepseek/deepseek-v4-flash';
    return {
      routed: true,
      category: 'code_routine',
      lane,
      provider,
      model,
      reason: `code_routine: ${provider}/${model} へ振り分け（kind=routine）`,
    };
  }

  // 2. orderRouting.rules を上から順に評価
  const defaultCheap = orderRouting.defaultCheap || { lane: 'llm-ask', provider: 'deepseek', model: 'deepseek/deepseek-v4-flash' };
  const defaultClaudeReason = orderRouting.defaultClaudeReason || 'Claude監督が必要（振り分けルールに該当せず）';

  for (const rule of orderRouting.rules) {
    if (!Array.isArray(rule.match)) continue;
    let matched = false;
    for (const pat of rule.match) {
      try {
        if (new RegExp(pat, 'i').test(body)) { matched = true; break; }
      } catch { /* 無効な正規表現はスキップ */ }
    }
    if (!matched) continue;

    if (rule.route === 'cheap') {
      const cat = routing.categories && routing.categories[rule.category];
      const provider = (cat && cat.provider) || defaultCheap.provider;
      const model = (cat && cat.model) || defaultCheap.model;
      const lane = (cat && cat.lane) || defaultCheap.lane;
      return {
        routed: true,
        category: rule.category,
        lane,
        provider,
        model,
        reason: rule.reason || `${rule.category}: ${provider}/${model} へ振り分け`,
      };
    }

    // route === 'claude'
    return {
      routed: false,
      category: rule.category,
      lane: 'claude',
      provider: null,
      model: null,
      reason: rule.reason || defaultClaudeReason,
    };
  }

  // 3. どの rule にも当たらない
  return {
    routed: false,
    category: 'unknown',
    lane: 'claude',
    provider: null,
    model: null,
    reason: defaultClaudeReason,
  };
}

/**
 * 振り分け結果から cheapAI 表示用文字列を生成。routed 時のみ文字列、not routed 時は null。
 * @param {{ routed: boolean, category: string, provider: string|null, model: string|null }} decision
 * @returns {string|null}
 */
export function formatCheapField(decision) {
  if (!decision.routed) return null;
  const p = decision.provider || '不明';
  const m = decision.model || '不明';
  const c = decision.category || '不明';
  const label = m.startsWith(p + '/') ? m : p + '/' + m;
  return `${label}（${c}）`;
}

/**
 * 振り分け結果から cheapSkipReason 文字列を生成。not routed 時のみ文字列、routed 時は null。
 * @param {{ routed: boolean, reason: string }} decision
 * @returns {string|null}
 */
export function formatCheapSkip(decision) {
  if (decision.routed) return null;
  const r = (decision.reason || '').trim();
  return r ? `回さない: ${r}` : '回さない: Claude監督が実行（理由なし）';
}
