export const GROBO_ROUTE_TEMPLATE = `【グロボ経路】依頼済み <ID> 結果: <失敗|不可|止まった|待ち|実行中|成功> <理由>
【グロボ経路】人のみ: <理由>`;

const PC_OP_PATTERNS = [
  { kind: 'file-exec', re: /(?:ダブルクリック|実行して|起動して|再起動|インストール|ランチャー|\.(?:cmd|bat|ps1|exe|lnk))/ },
  { kind: 'login-approval', re: /(?:ログイン承認|サインイン|ログインして|2段階|二段階|承認(?:して|を押|ボタン)|許可(?:して|を押|ボタン))/ },
  { kind: 'screen-op', re: /(?:クリック|ボタンを押|押して|タップ|選んで|チェックを入れ|開いて)/ }
];

const ASK_PATTERNS = /ください|下さい|いただけ|頂け|もらえ|ほしい|欲しい|お願いします|お願いいたします|お願いできますか|助かります/;

const EXCLUDE_FULL = /不要|しません|しなくて(?:よい|大丈夫)/;
const AI_ADDRESSED = /(?:グロボ|Claude Code|claude -p)(?:に|へ|で|：|:)/;
const AI_USER_WORDS = /金さん|ユーザー|お手元/;

const GROBO_LINE_PREFIX = /^【グロボ経路】/;

export function detectPcOpAsks(text) {
  const sentences = text.split(/[。！？!?\n\r]+/).filter(s => s.trim());
  const results = [];
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    const excluded = s.match(EXCLUDE_FULL);
    if (excluded && !ASK_PATTERNS.test(s.slice(excluded.index + excluded[0].length))) continue;
    if (AI_ADDRESSED.test(s) && !AI_USER_WORDS.test(s)) continue;
    if (GROBO_LINE_PREFIX.test(s)) continue;
    if (!ASK_PATTERNS.test(s)) continue;
    let kind = null;
    for (const pat of PC_OP_PATTERNS) {
      if (pat.re.test(s)) {
        kind = pat.kind;
        break;
      }
    }
    if (kind) results.push({ sentence: s, kind });
  }
  return results;
}

const GROBO_RESULT_RE = /結果[:：]\s*(失敗|不可|止まった|待ち|実行中|成功)/;
const GROBO_ID_RE = /依頼済み\s+(\S+)/;
const GROBO_REASON_RE = /結果[:：]\s*(?:失敗|不可|止まった|待ち|実行中|成功)\s+(.+)/;
const GROBO_ONLY_RE = /人のみ[:：]\s*(.+)/;

const GROBO_RESULT_PENDING = /待ち|実行中/;
const GROBO_RESULT_SUCCESS = /成功/;
const GROBO_RESULT_FAIL = /失敗|不可|止まった/;

export const HUMAN_ONLY_RE = /スマホ|携帯|SMS|生体|指紋|顔認証|本人確認|パスキー|物理|電源ボタン|USB|ハードウェアキー|セキュリティキー|支払い(?:の)?承認|社外送信(?:の)?承認|署名/;

export function parseGroboRoute(text) {
  const lines = text.split(/\r?\n/);
  const routes = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('【グロボ経路】')) continue;
    const body = trimmed.slice(7);
    const onlyMatch = body.match(GROBO_ONLY_RE);
    if (onlyMatch) {
      routes.push({ raw: trimmed, status: 'human-only', reason: onlyMatch[1].trim() });
      continue;
    }
    const idMatch = body.match(GROBO_ID_RE);
    const resultMatch = body.match(GROBO_RESULT_RE);
    const reasonMatch = body.match(GROBO_REASON_RE);
    let id = null;
    if (idMatch) {
      const rawId = idMatch[1];
      const afterId = body.slice(idMatch.index + idMatch[0].length);
      let idStr = rawId;
      if (afterId.includes('結果')) {
        const resultIdx = afterId.indexOf('結果');
        const between = body.slice(idMatch.index + idMatch[1].length, idMatch.index + idMatch[1].length + resultIdx);
        idStr = body.slice(idMatch.index + idMatch[0].length - rawId.length, idMatch.index + idMatch[0].length + resultIdx).trim();
        if (idStr.startsWith(rawId)) {
          idStr = rawId;
        } else {
          idStr = between.trim();
        }
      } else {
        idStr = body.slice(idMatch.index + '依頼済み'.length).trim();
      }
      if (/^(?:\d{8}-\d{4}-[\w-]+|スレッド[:：]\S+|https?:\/\/\S+)$/.test(idStr)) {
        id = idStr;
      }
    }
    routes.push({
      raw: trimmed,
      status: resultMatch ? resultMatch[1] : 'unknown',
      id: id,
      result: resultMatch ? resultMatch[1] : null,
      reason: reasonMatch ? reasonMatch[1].trim() : ''
    });
  }
  return routes;
}

export function evaluateGroboRoute(text) {
  const asks = detectPcOpAsks(text);
  if (asks.length === 0) return { ok: true, asks, routes: [], findings: [] };

  const routes = parseGroboRoute(text);
  if (routes.length === 0) {
    return {
      ok: false, asks, routes,
      findings: [{
        code: 'GROBO_ROUTE_MISSING',
        severity: 'reject',
        message: 'PC上の操作は金さんへ頼む前に、グロボへ「担当PCの Claude Code に claude -p で実行させて」と依頼し、本文に【グロボ経路】依頼済み <ID> 結果: … を書く。人にしかできない操作なら【グロボ経路】人のみ: <理由> を書く。',
        sentence: asks[0].sentence
      }]
    };
  }

  const findings = [];
  for (const route of routes) {
    if (route.status === 'human-only') {
      if (!HUMAN_ONLY_RE.test(route.reason)) {
        findings.push({
          code: 'GROBO_HUMAN_ONLY_WEAK',
          severity: 'reject',
          message: '「人のみ」の理由が不十分です。スマホ・SMS・生体認証・物理キー・支払い承認など、本当にPCから操作できない理由を書いてください。',
          sentence: route.raw
        });
      }
    } else {
      if (!route.id) {
        findings.push({
          code: 'GROBO_ROUTE_NO_ID',
          severity: 'reject',
          message: 'グロボ経路に依頼ID（指示ID・スレッド・URL）を書いてください。',
          sentence: route.raw
        });
      }
      if (!route.result) {
        findings.push({
          code: 'GROBO_ROUTE_NO_RESULT',
          severity: 'reject',
          message: 'グロボの結果（失敗・不可・止まった と理由）を書く',
          sentence: route.raw
        });
      }
      if (route.result && GROBO_RESULT_PENDING.test(route.result)) {
        findings.push({
          code: 'GROBO_PENDING',
          severity: 'reject',
          message: 'グロボが実行中です。結果を待ってから判断します。人に頼まないでください。',
          sentence: route.raw
        });
      }
      if (route.result && GROBO_RESULT_SUCCESS.test(route.result)) {
        findings.push({
          code: 'GROBO_DONE_BUT_ASKED',
          severity: 'reject',
          message: 'グロボ経路で既に成功しています。人に頼む必要はありません。',
          sentence: route.raw
        });
      }
      if (route.result && GROBO_RESULT_FAIL.test(route.result) && route.reason.length < 10) {
        findings.push({
          code: 'GROBO_ROUTE_NO_REASON',
          severity: 'reject',
          message: 'グロボ経路の失敗理由を具体的に書いてください（10文字以上）。',
          sentence: route.raw
        });
      }
    }
  }

  const ok = findings.length === 0;
  return { ok, asks, routes, findings };
}
