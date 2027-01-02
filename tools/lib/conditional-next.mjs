// 条件つき次の手（「Aが決まったらBをする」）の純粋ロジック。ネットワーク・台帳I/Oなし。
// 既存の followup-ledger の行（note 列）に JSON を埋め込む方式にして、シート列の追加なしで全PCに届ける。
// 新規ファイルにした理由: followup-ledger.mjs は2000行超で、判定ロジックを単体テストするため分離。
// 評価は LLM を使わない（正規表現・件数・状態の機械判定のみ）。

import { validateThenActionTiming } from './send-timing.mjs';
export const DETECT_KINDS = Object.freeze(['message_match', 'calendar_event', 'gmail_thread', 'ledger_complete', 'manual_evidence', 'route_ok', 'kim_inbox_answered']);
export const COND_STATES = Object.freeze(['待機中', '条件成立→起動待ち', '起動済み', '期限切れ', '曖昧で差戻し', '完了']);
export const OPEN_STATES = Object.freeze(['待機中', '条件成立→起動待ち']);

const MARK_RE = /\[COND\]([\s\S]*?)\[\/COND\]/;
// 「決まったら」だけ等、検知に使えない語。パターンがこれだけなら曖昧として拒否する。
const GENERIC_WORDS = /^(決まったら|確定したら|返事が来たら|返信が来たら|連絡が来たら|連絡があったら|決まり次第|わかったら|分かったら|その後|あとで|後で|終わったら|できたら|出たら|来たら|条件|返事|返信|連絡|確定|決定)$/;
const TRIVIAL_PATTERNS = new Set(['.', '.*', '.+', '^', '$', '\\S', '\\w', '\\s', '[\\s\\S]*', '[\\s\\S]+']);

export function parseDetectList(text) {
  // 形式: "kind:pattern" を ";;" で複数連結。例: message_match:ご変更承りました;;ledger_complete:REQ-1
  return String(text || '').split(';;').map((s) => s.trim()).filter(Boolean).map((item) => {
    const i = item.indexOf(':');
    if (i < 0) return { kind: '', pattern: item };
    return { kind: item.slice(0, i).trim(), pattern: item.slice(i + 1).trim() };
  });
}

export function validateSpec(input = {}) {
  const errors = [];
  const condition = String(input.condition || '').trim();
  const thenAction = String(input.thenAction || '').trim();
  const due = String(input.due || '').trim();
  const detects = Array.isArray(input.detect) ? input.detect : parseDetectList(input.detect);
  if (!condition) errors.push('条件(--after)が空');
  if (!thenAction) errors.push('次の手(--then)が空');
  if (!due) errors.push('期限(--due)が空（条件が成立しない場合に拾う期限が必須）');
  else if (!Number.isFinite(Date.parse(due))) errors.push(`期限が日時として読めない: ${due}`);
  if (!detects.length) errors.push('検知方法(--detect kind:パターン)が無い。「決まったら」だけの条件は登録できない');
  for (const d of detects) {
    if (!DETECT_KINDS.includes(d.kind)) { errors.push(`検知方法が不明: "${d.kind}"（${DETECT_KINDS.join('/')} のどれか）`); continue; }
    const p = String(d.pattern || '').trim();
    if (!p) { errors.push(`${d.kind} のパターンが空`); continue; }
    if (d.kind === 'ledger_complete' || d.kind === 'manual_evidence' || d.kind === 'route_ok') {
      if (d.kind === 'route_ok' && !/^[A-Za-z0-9][A-Za-z0-9._:@-]{1,100}$/.test(p)) {
        errors.push(`route_ok の経路IDが不正: "${p}"`);
      }
      continue;
    }
    if (GENERIC_WORDS.test(p) || TRIVIAL_PATTERNS.has(p) || p.length < 2) { errors.push(`パターンが曖昧: "${p}"（成立を示す具体的な語・日付・件名を入れる）`); continue; }
    try {
      const re = new RegExp(p, 'i');
      if (re.test('')) errors.push(`パターンが空文字に一致する（曖昧）: "${p}"`);
    } catch { errors.push(`パターンが正規表現として不正: "${p}"`); }
  }
  const inboxId = condition.match(/ki-\d{14}-[0-9a-f]{4}/)?.[0];
  if (inboxId && !detects.some(d => d.kind === 'kim_inbox_answered' && d.pattern === inboxId)) errors.push(`承認は kim_inbox_answered:${inboxId} で自動検知する`);
  const timingError = validateThenActionTiming(thenAction);
  if (timingError) errors.push(timingError);
  const mode = String(input.mode || 'all');
  if (!['all', 'any'].includes(mode)) errors.push(`--mode は all か any: ${mode}`);
  return { ok: errors.length === 0, errors, detects, mode };
}

export function buildSpec(input, { now = new Date() } = {}) {
  const v = validateSpec(input);
  if (!v.ok) return { ok: false, errors: v.errors };
  const dependsOn = Array.isArray(input.dependsOn) ? input.dependsOn : String(input.dependsOn || '').split(/[,\s]+/).filter(Boolean);
  return {
    ok: true,
    spec: {
      v: 1,
      condition: String(input.condition).trim(),
      thenAction: String(input.thenAction).trim(),
      detect: v.detects,
      mode: v.mode,
      dependsOn,
      due: String(input.due).trim(),
      state: '待機中',
      createdAt: now.toISOString(),
      hits: [],
      firedAt: '',
      delayMin: 0,
    },
  };
}

export function encodeSpec(spec) { return `[COND]${JSON.stringify(spec)}[/COND]`; }

export function decodeSpec(note) {
  const m = MARK_RE.exec(String(note || ''));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

export function withSpecInNote(note, spec) {
  const text = String(note || '');
  const enc = encodeSpec(spec);
  return MARK_RE.test(text) ? text.replace(MARK_RE, () => enc) : `${text}${text ? ' ' : ''}${enc}`;
}

export function specOf(row) { return decodeSpec(row?.note); }

function testRe(pattern, text) {
  try { return new RegExp(pattern, 'i').test(String(text || '')); } catch { return false; }
}

// 1つの検知を評価。data = { messages, calendarEvents, gmailMessages, rowsById, manualEvidence }
export function evaluateDetect(d, data = {}) {
  if (d.kind === 'message_match') {
    const hit = (data.messages || []).find((m) => !m.isSelf && testRe(d.pattern, m.text));
    return hit ? { met: true, at: hit.at || '', evidence: `message ${hit.id || ''}: ${String(hit.text).slice(0, 80)}` } : { met: false };
  }
  if (d.kind === 'calendar_event') {
    const hit = (data.calendarEvents || []).find((e) => testRe(d.pattern, `${e.summary || ''} ${e.start || ''} ${e.description || ''}`));
    return hit ? { met: true, at: hit.updated || hit.start || '', evidence: `calendar ${hit.eventId || hit.id || ''}: ${hit.summary || ''} ${hit.start || ''}` } : { met: false };
  }
  if (d.kind === 'gmail_thread') {
    const hit = (data.gmailMessages || []).find((m) => testRe(d.pattern, `${m.subject || ''} ${m.snippet || ''} ${m.from || ''}`));
    return hit ? { met: true, at: hit.date || hit.internalDate || '', evidence: `gmail ${hit.threadId || hit.id || ''}: ${hit.subject || ''}` } : { met: false };
  }
  if (d.kind === 'ledger_complete') {
    const row = data.rowsById?.[d.pattern];
    return row && row.status === '完了' ? { met: true, at: row.updatedAt || '', evidence: `ledger ${d.pattern} 完了` } : { met: false };
  }
  if (d.kind === 'kim_inbox_answered' || d.kind === 'manual_evidence') {
    const id = String(d.pattern || '').match(/ki-\d{14}-[0-9a-f]{4}/)?.[0];
    const item = data.kimInbox?.[id];
    if (item?.status === 'answered') return { met: true, at: item.answeredAt || '', evidence: `kim-inbox ${id} answered` };
    if (d.kind === 'kim_inbox_answered') return { met: false };
  }
  if (d.kind === 'manual_evidence') {
    return data.manualEvidence ? { met: true, at: '', evidence: `manual: ${String(data.manualEvidence).slice(0, 80)}` } : { met: false };
  }
  if (d.kind === 'route_ok') {
    const route = data.routeHealth?.routes?.[d.pattern];
    if (route?.state === 'up') {
      const updatedAt = Date.parse(data.routeHealth.updatedAt || '');
      const nowMs = data.now ? Date.parse(data.now) : Date.now();
      const staleMinutes = data.routeHealth.staleMinutes ?? 60;
      if (!updatedAt || (nowMs - updatedAt) > staleMinutes * 60_000) return { met: false };
      return { met: true, at: route.upSince || '', evidence: `route ${d.pattern} up since ${route.upSince}（連続成功 ${route.consecutiveOk}回）` };
    }
    return { met: false };
  }
  return { met: false };
}

export function evaluateSpec(spec, data = {}) {
  const results = (spec.detect || []).map((d) => ({ d, r: evaluateDetect(d, data) }));
  const met = spec.mode === 'any' ? results.some((x) => x.r.met) : results.length > 0 && results.every((x) => x.r.met);
  const hits = results.filter((x) => x.r.met).map((x) => ({ kind: x.d.kind, pattern: x.d.pattern, at: x.r.at, evidence: x.r.evidence }));
  return { met, hits, results };
}

// 条件が成立している時刻（最も遅い成立 = 全条件が揃った時）から起動までの遅れ（分）
export function lagMinutes(hits, now) {
  const times = hits.map((h) => Date.parse(h.at)).filter(Number.isFinite);
  if (!times.length) return 0;
  const basis = Math.max(...times);
  return Math.max(0, Math.round((now.getTime() - basis) / 60_000));
}

export function isExpired(spec, now) {
  const due = Date.parse(spec.due);
  return Number.isFinite(due) && now.getTime() > due;
}

// idを閉じるときの警告対象。ledger_complete でその id を検知している被依存は次回 check で自動起動するので除外。
export function openDependents(items, id) {
  const out = [];
  for (const r of items) {
    if (r.id === id || r.status === '完了') continue;
    const s = specOf(r);
    if (!s || !OPEN_STATES.includes(s.state)) continue;
    const depends = (s.dependsOn || []).includes(id);
    if (!depends) continue;
    const auto = (s.detect || []).some((d) => d.kind === 'ledger_complete' && d.pattern === id);
    out.push({ id: r.id, condition: s.condition, thenAction: s.thenAction, auto });
  }
  return out;
}

export function ownUnfired(row) {
  const s = specOf(row);
  return s && OPEN_STATES.includes(s.state) ? s : null;
}

const WAIT_WORDS = /(金さん待ち|返信待ち|返事待ち|返事を待|返答待ち|待機|が決まったら|が確定したら|決まってから|確定してから|返事が来たら|返信が来たら|未送信|後で送る|次の一手[:：]\s*.*(決まっ|確定|返事|返信|来たら)|障害|故障|復旧待ち|復旧したら|直ったら|送れていない|認証(の)?故障|HTTP 5\d\d)/;

export function findUnwatchedOutageRows(rows, { now, days = 7 } = {}) {
  const nowDate = now ? new Date(now) : new Date();
  const cutoff = new Date(nowDate.getTime() - days * 24 * 60 * 60 * 1000);
  const outageRe = /障害|故障|復旧待ち|HTTP 5\d\d|認証失敗|送れていない|経路.{0,6}(止ま|落ち)/;
  const result = [];
  for (const row of rows) {
    if (row.status === '完了') continue;
    if (row.updatedAt && new Date(row.updatedAt) < cutoff) continue;
    const text = `${row.task || ''} ${row.statusReason || ''} ${row.note || ''}`;
    if (!outageRe.test(text)) continue;
    const s = specOf(row);
    const hasRouteOk = s && OPEN_STATES.includes(s.state) && (s.detect || []).some(d => d.kind === 'route_ok');
    if (hasRouteOk) continue;
    result.push({ id: row.id, reason: text.slice(0, 200) });
  }
  return result;
}

// STATUS 本文に待ち語があるのに、対応する条件つき行が無いものを警告。
// rows = 台帳の全行。key = 案件フォルダ名など。STATUS 内に `台帳: <ID>` があり実在すれば合格。
export function checkStatusAgainstLedger({ key = '', text = '', rows = [] } = {}) {
  const t = String(text || '');
  if (!WAIT_WORDS.test(t)) return { wait: false, ok: true, reason: '待ち語なし' };
  const stateLine = /状態[:：]\s*(完了)/.test(t);
  if (stateLine && !/(金さん待ち|返信待ち|返事待ち|未送信)/.test(t)) return { wait: false, ok: true, reason: '完了' };
  const ids = [...t.matchAll(/台帳[:：]\s*([A-Za-z0-9_\-]+)/g)].map((m) => m[1]);
  const byId = rows.find((r) => ids.includes(r.id) && r.status !== '完了');
  if (byId) return { wait: true, ok: true, reason: `台帳行あり: ${byId.id}` };
  const lowKey = String(key || '').toLowerCase();
  const byKey = lowKey && rows.find((r) => r.status !== '完了' && specOf(r) && [r.id, r.caseName, r.note, r.task].some((v) => String(v || '').toLowerCase().includes(lowKey)));
  if (byKey) return { wait: true, ok: true, reason: `条件つき行あり: ${byKey.id}` };
  return {
    wait: true, ok: false,
    reason: '待ち事項があるのに条件つき次の手が台帳に無い。`followup-ledger add --after <条件> --then <次の手> --detect <kind:パターン> --due <期限> ...` で登録し、STATUS に `台帳: <ID>` を書く',
  };
}
