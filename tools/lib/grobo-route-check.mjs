// 事故#103（既知の能力境界を示さず振込入力を人へ渡した）の再発防止を entry-op として既存ゲートへ統合する。
export const GROBO_ROUTE_TEMPLATE = `【グロボ経路】依頼済み <ID> 結果: <失敗|不可|止まった|待ち|実行中|成功> <理由>
【グロボ経路】人のみ: <理由>`;

// 事故#98（給与振込当日の「今のうちにログインできるか試しておいて」依頼）の再発防止。
// AI側の到達経路（保存ログイン・ノウハウ表・過去記録・ブラウザ実地・他席）を1つも試さずに
// 人へ到達確認を依頼した文を差し戻すためのテンプレート。
export const REACH_ROUTE_TEMPLATE = `【到達経路】保存ログイン <対象> 結果: <成功|失敗|無し> <時刻> <理由>
【到達経路】ノウハウ表 <対象> 結果: <成功|失敗|無し> <時刻> <理由>
【到達経路】ブラウザ実地 <対象> 結果: <成功|失敗|無し> <時刻> <理由>
【到達経路】人のみ: <止まった画面・理由>`;

// 事故#103（振込9件の入力作業を、能力境界と代替を示さず人へ渡した）の再発防止。
export const ENTRY_OP_TEMPLATE = `【AI不可】<経路> 結果: <拒否|不可|止まった> <時刻> <理由>
【代替】<一括ファイル|確定直前まで準備|登録済み先|他席|入力表> 結果: <結果>
【人の作業】<回数>回 <分>分 <何を>`;

const PC_OP_PATTERNS = [
  { kind: 'file-exec', re: /(?:ダブルクリック|実行して|起動して|再起動|インストール|ランチャー|\.(?:cmd|bat|ps1|exe|lnk))/ },
  { kind: 'login-approval', re: /(?:ログイン承認|サインイン|ログインして|2段階|二段階|承認(?:して|を押|ボタン)|許可(?:して|を押|ボタン))/ },
  { kind: 'screen-op', re: /(?:クリック|ボタンを押|押して|タップ|選んで|チェックを入れ|開いて)/ }
];

const ASK_PATTERNS = /ください|下さい|いただけ|頂け|もらえ|ほしい|欲しい|お願いします|お願いいたします|お願いできますか|助かります/;

// 到達確認の依頼（reach-check）。既存 kind（file-exec 等）に当たる文は従来どおりその kind に
// なるため、ここにだけ反応する文が reach-check になる。
// 確認して・確認しておいて・チェックして は、レビューの対象語がありアクセスの語が無い場合は
// 正当なレビュー依頼とみなし reach-check にしない（事故#98 の誤検知対策）。
const REACH_ASK_HARD_RE = /ログインできるか|入れるか|開けるか|試して|試しておいて|試してみて|見ておいて|テストして|やってみて|動くか/;
const REACH_ASK_SOFT_RE = /確認して|確認しておいて|チェックして/;
const REVIEW_WORDS_RE = /文面|内容|文案|下書き|案|原稿|金額|見積|日程|宛先|表記|誤字|送ってよいか|よいか|問題ないか|間違い/;
const ACCESS_WORDS_RE = /ログイン|入れる|開ける|アクセス|サイト|口座|画面|アプリ|残高|見られる|動く|使える/;

const EXCLUDE_FULL = /不要|しません|しなくて(?:よい|大丈夫)/;
const AI_ADDRESSED = /(?:グロボ|Claude Code|claude -p)(?:に|へ|で|：|:)/;
const AI_USER_WORDS = /金さん|ユーザー|お手元/;

// 【グロボ経路】行・【到達経路】行は記録の行であり依頼文ではないため、検出から除外する。
const ROUTE_LINE_PREFIX = /^【(?:グロボ経路|到達経路|AI不可|代替|人の作業)】/;
const ENTRY_OP_RE = /入れて|入力して|打ち込んで|転記して|記入して|書き込んで|貼り付けて|コピペして|振り込んで|振込を|送金して|登録して/;
const ENTRY_COMPLETED_RE = /入れておきました|入力しました|振り込みました|振込(?:み)?ました|登録済みです/;

export function detectPcOpAsks(text) {
  const sentences = text.split(/[。！？!?\n\r]+/).filter(s => s.trim());
  const results = [];
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    const excluded = s.match(EXCLUDE_FULL);
    if (excluded && !ASK_PATTERNS.test(s.slice(excluded.index + excluded[0].length))) continue;
    if (AI_ADDRESSED.test(s) && !AI_USER_WORDS.test(s)) continue;
    if (ROUTE_LINE_PREFIX.test(s)) continue;
    if (!ASK_PATTERNS.test(s)) continue;
    let kind = null;
    for (const pat of PC_OP_PATTERNS) {
      if (pat.re.test(s)) {
        kind = pat.kind;
        break;
      }
    }
    if (!kind) {
      if (REACH_ASK_HARD_RE.test(s)) {
        kind = 'reach-check';
      } else if (REACH_ASK_SOFT_RE.test(s)) {
        // 確認して｜確認しておいて｜チェックして の場合はレビュー依頼の誤検知を避ける。
        // レビューの対象語があり、かつアクセスの語が無いなら正当なレビュー依頼とみなす。
        if (!REVIEW_WORDS_RE.test(s) || ACCESS_WORDS_RE.test(s)) {
          kind = 'reach-check';
        }
      }
    }
    if (!kind && ENTRY_OP_RE.test(s) && !ENTRY_COMPLETED_RE.test(s)) {
      // 「入力した内容を確認」のようなレビュー依頼は entry-op ではない。
      if (!REVIEW_WORDS_RE.test(s)) kind = 'entry-op';
    }
    if (kind) results.push({ sentence: s, kind });
  }
  return results;
}

const ENTRY_AI_RE = /^【AI不可】(.+)$/;
const ENTRY_ALT_RE = /^【代替】(.+)$/;
const ENTRY_EFFORT_RE = /^【人の作業】(.+)$/;

export function parseEntryRoutes(text) {
  const parsed = { aiBlocked: [], alternatives: [], humanEffort: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    let m;
    if ((m = line.match(ENTRY_AI_RE))) parsed.aiBlocked.push({ raw: line, body: m[1].trim() });
    else if ((m = line.match(ENTRY_ALT_RE))) parsed.alternatives.push({ raw: line, body: m[1].trim() });
    else if ((m = line.match(ENTRY_EFFORT_RE))) {
      const body = m[1].trim();
      const effort = body.match(/(\d+)回\s+(\d+)分\s*(.*)/);
      parsed.humanEffort.push({ raw: line, body, times: effort ? Number(effort[1]) : null, minutes: effort ? Number(effort[2]) : null, what: effort?.[3]?.trim() ?? '' });
    }
  }
  return parsed;
}

export function evaluateEntryOp(text) {
  const entryAsks = detectPcOpAsks(text).filter(a => a.kind === 'entry-op');
  const entryRoutes = parseEntryRoutes(text);
  const findings = [];
  if (entryAsks.length === 0) return { asked: false, ok: true, entryAsks, entryRoutes, findings };
  if (entryRoutes.aiBlocked.length === 0) findings.push({ code: 'ENTRY_AI_BLOCKED_MISSING', severity: 'reject', message: '【AI不可】行がありません。実測した経路・結果・時刻・理由を書いてください。', sentence: entryAsks[0].sentence });
  else {
    const weak = entryRoutes.aiBlocked.find(r => {
      const detail = r.body.match(/結果[:：]\s*(拒否|不可|止まった)\s+(.+)$/);
      if (!detail) return true;
      const tail = detail[2].trim();
      const reason = tail.replace(/^(?:\d{1,2}:\d{2}(?::\d{2})?|20\d{2}-\d{1,2}-\d{1,2}[T\s][\d:]+)\s+/, '');
      return reason.length < 10;
    });
    if (weak) findings.push({ code: 'ENTRY_AI_BLOCKED_WEAK', severity: 'reject', message: '【AI不可】行は結果（拒否・不可・止まった）と10文字以上の具体的な理由が必要です。', sentence: weak.raw });
  }
  if (entryRoutes.alternatives.length === 0) findings.push({ code: 'ENTRY_ALT_MISSING', severity: 'reject', message: '【代替】行がありません。人へ渡す前に試した代替と結果を書いてください。', sentence: entryAsks[0].sentence });
  if (entryRoutes.humanEffort.length === 0 || entryRoutes.humanEffort.some(e => !Number.isFinite(e.times) || !Number.isFinite(e.minutes))) findings.push({ code: 'ENTRY_EFFORT_MISSING', severity: 'reject', message: '【人の作業】行に回数・分・作業内容を数値で書いてください。', sentence: entryAsks[0].sentence });
  const counts = [...text.matchAll(/(\d+)件/g)].map(m => Number(m[1]));
  if (counts.length > 0 && Math.max(...counts) >= 3 && !entryRoutes.alternatives.some(a => /一括/.test(a.body))) findings.push({ code: 'ENTRY_BULK_NO_BATCH', severity: 'reject', message: '3件以上の作業です。【代替】行に一括化した結果を書いてください。', sentence: entryAsks[0].sentence });
  return { asked: true, ok: findings.length === 0, entryAsks, entryRoutes, findings };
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

// --- 到達経路（事故#98） ---

export const REACH_ROUTE_TYPES = ['保存ログイン', 'ノウハウ表', '過去記録', 'ブラウザ実地', '他席'];

const REACH_LINE_PREFIX = '【到達経路】';
const REACH_ONLY_RE = /人のみ[:：]\s*(.+)/;
const REACH_TYPE_RE = /^(保存ログイン|ノウハウ表|過去記録|ブラウザ実地|他席)(?:\s+(\S+))?\s*結果[:：]\s*(成功|失敗|無し)(?:\s+(.*))?$/;
const REACH_TIME_RE = /^(\d{1,2}:\d{2}(?::\d{2})?|20\d{2}-\d{1,2}-\d{1,2}[T\s][\d:]+)\s*(.*)$/;

export function parseReachRoutes(text) {
  const routes = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(REACH_LINE_PREFIX)) continue;
    const body = trimmed.slice(REACH_LINE_PREFIX.length).trim();
    const only = body.match(REACH_ONLY_RE);
    if (only) {
      routes.push({ raw: trimmed, humanOnly: true, reason: only[1].trim() });
      continue;
    }
    const m = body.match(REACH_TYPE_RE);
    if (m) {
      const tail = (m[4] ?? '').trim();
      let at = null;
      let reason = tail;
      const t = tail.match(REACH_TIME_RE);
      if (t) {
        at = t[1];
        reason = t[2].trim();
      }
      routes.push({ raw: trimmed, humanOnly: false, type: m[1], target: m[2] ?? null, result: m[3], at, reason });
    } else {
      routes.push({ raw: trimmed, humanOnly: false, type: null, target: null, result: null, at: null, reason: body });
    }
  }
  return routes;
}

// 到達確認の「人のみ」に足す理由の語（ワンタイム・OTP・トークン・アプリ承認・承認のタップ）。
// 既存 HUMAN_ONLY_RE と組み合わせて使う。
export const REACH_HUMAN_ONLY_EXTRA_RE = /ワンタイム|OTP|トークン|アプリ(?:で|の)?承認|承認(?:の)?タップ/;
const REACH_HUMAN_ONLY_RE = new RegExp(`${HUMAN_ONLY_RE.source}|${REACH_HUMAN_ONLY_EXTRA_RE.source}`);

// 前もっての試し（しておいて|ておいて|今のうちに|事前に）。登録・保存・初回・設定の語がある文は
// 一回きりの登録として着手時に頼めるため、この限りではない。
const REACH_PRECHECK_RE = /しておいて|ておいて|今のうちに|事前に/;
const REACH_PRECHECK_EXEMPT_RE = /登録|保存|初回|設定/;

// 【到達経路】ブロックが完成しているか（AI側の試行3種＋本人にしかできない一点）。
// 完成しているブロックは、PC操作の依頼文（file-exec 等）の正当な根拠にもなる。
export function reachBlockComplete(reachRoutes) {
  const types = new Set(reachRoutes.filter(r => !r.humanOnly && r.type && r.result).map(r => r.type));
  if (!types.has('保存ログイン') || !types.has('ノウハウ表')) return false;
  if (!types.has('ブラウザ実地') && !types.has('他席')) return false;
  const only = reachRoutes.find(r => r.humanOnly);
  return Boolean(only && REACH_HUMAN_ONLY_RE.test(only.reason));
}

export function evaluateReachCheck(text) {
  const asks = detectPcOpAsks(text);
  const reachAsks = asks.filter(a => a.kind === 'reach-check');
  const reachRoutes = parseReachRoutes(text);
  const base = { reachAsks, reachRoutes, asked: reachAsks.length > 0, complete: reachBlockComplete(reachRoutes) };
  if (reachAsks.length === 0) return { ...base, ok: true, findings: [] };

  const findings = [];
  const types = new Set(reachRoutes.filter(r => !r.humanOnly && r.type && r.result).map(r => r.type));
  const missingTypes = [];
  if (!types.has('保存ログイン')) missingTypes.push('保存ログイン');
  if (!types.has('ノウハウ表')) missingTypes.push('ノウハウ表');
  if (!types.has('ブラウザ実地') && !types.has('他席')) missingTypes.push('ブラウザ実地 か 他席');
  if (missingTypes.length > 0) {
    findings.push({
      code: 'REACH_ROUTE_MISSING',
      severity: 'reject',
      message: `人へ到達確認を頼む前に、AI側の到達経路（保存ログイン・ノウハウ表・過去記録・ブラウザ実地・他席）を試して【到達経路】行に書く。不足: ${missingTypes.join('・')}`,
      sentence: reachAsks[0].sentence
    });
  }
  const only = reachRoutes.find(r => r.humanOnly);
  if (!only) {
    findings.push({
      code: 'REACH_HUMAN_ONLY_MISSING',
      severity: 'reject',
      message: '【到達経路】人のみ: <止まった画面・理由> の行がありません。本人にしかできない一点を書いてください。',
      sentence: reachAsks[0].sentence
    });
  } else if (!REACH_HUMAN_ONLY_RE.test(only.reason)) {
    findings.push({
      code: 'REACH_HUMAN_ONLY_WEAK',
      severity: 'reject',
      message: '「人のみ」の理由が不十分です。ワンタイム・OTP・トークン・アプリ承認・スマホ・生体認証など、本当に本人にしかできない理由を書いてください。',
      sentence: only.raw
    });
  }
  for (const ask of reachAsks) {
    if (REACH_PRECHECK_RE.test(ask.sentence) && !REACH_PRECHECK_EXEMPT_RE.test(ask.sentence)) {
      findings.push({
        code: 'REACH_PRECHECK_ASK',
        severity: 'reject',
        message: '前もっての試しは AI の仕事です。保存ログイン・ノウハウ表・ブラウザ実地・他席をAIが先に試してください（一回きりの登録・保存・初回・設定だけ着手時に頼めます）。',
        sentence: ask.sentence
      });
    }
  }
  return { ...base, ok: findings.length === 0, findings };
}

function groboRouteFindings(routes) {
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
  return findings;
}

const CANNOT_VERIFY_RE = /確かめられません|確認できません|読めません|取得できません|見られません|開けません|返しません|返ってきません|(?:この席|こちら|Claude Code|ふわ|API|トークン|コネクタ)\s*では.*できません/;
const RESOLVED_RE = /(?:確認できました|確かめました|判定しました)(?!か)/;
const QUESTION_RE = /(?:ましたか|ですか|でしょうか|[?？])$|教えて/;
const REPLY_RE = /返事の例|済んだ.*まだ|まだ.*済んだ/;
const APPROVAL_Q_RE = /(?:よい|いい|良い|よろしい|構いません|かまいません)(?:です|でしょう)?か|しますか|進めますか|決めてください|選んでください/;
const NEAR_SENTENCES = 3;

function detectCannotVerifyAsk(text) {
  const sentences = text.split(/\r?\n/).map(line => line.trim())
    .filter(line => !ROUTE_LINE_PREFIX.test(line))
    .flatMap(line => line.split(/[。！!]|(?<=[？?])/)).map(s => s.trim()).filter(Boolean);
  const cannotIdx = sentences.flatMap((s, i) => CANNOT_VERIFY_RE.test(s) && !HUMAN_ONLY_RE.test(s)
    && !RESOLVED_RE.test(s) && !RESOLVED_RE.test(sentences[i + 1] || '') ? [i] : []);
  if (!cannotIdx.length) return null;

  // 「できない」文の近く（前後3文）にある、状態を聞く質問だけを対象にする。
  // 離れた段落の質問や、許可・承認を求める質問（〜してよいですか）は状態の質問ではない
  // （2026-12-28 実データ再生で、長い報告の承認質問を12%誤検知したため）。
  const near = i => cannotIdx.some(c => Math.abs(c - i) <= NEAR_SENTENCES);
  const usable = (s, i) => near(i) && !APPROVAL_Q_RE.test(s) && (!REVIEW_WORDS_RE.test(s) || ACCESS_WORDS_RE.test(s));
  const questions = sentences.map((s, i) => [s, i]).filter(([s]) => QUESTION_RE.test(s));
  const candidates = questions.length ? questions : sentences.map((s, i) => [s, i]).filter(([s]) => REPLY_RE.test(s));
  const hit = candidates.find(([s, i]) => usable(s, i));
  return hit ? { kind: 'cannot-verify-ask', sentence: hit[0] } : null;
}

export function evaluateGroboRoute(text) {
  const asks = detectPcOpAsks(text);
  const verify = detectCannotVerifyAsk(text);
  const verifyFindings = [];
  const routes = parseGroboRoute(text);
  if (verify && !routes.some(r => r.status === 'human-only' || GROBO_ID_RE.test(r.raw))) {
    verifyFindings.push({
      code: 'GROBO_ROUTE_MISSING_VERIFY', severity: 'reject', kind: verify.kind,
      message: 'Claude Code・ふわで確かめられない・できないことを人に聞く前に、その場でグロボの経路（グロボのブラウザで読む・担当PCの Claude Code を起動させる）を試し、本文に【グロボ経路】依頼済み <ID> 結果: … を書く。人にしかできない確認なら【グロボ経路】人のみ: <理由> を書く（R-006 の9）。',
      sentence: verify.sentence
    });
  }
  if (asks.length === 0) {
    return { ok: !verifyFindings.length, asks, routes: [], reachRoutes: [], reach: { asked: false, ok: true, complete: false }, entry: { asked: false, ok: true }, findings: verifyFindings };
  }

  const reach = evaluateReachCheck(text);
  const entry = evaluateEntryOp(text);
  const otherAsks = asks.filter(a => a.kind !== 'reach-check' && a.kind !== 'entry-op');

  const findings = [];
  if (reach.asked) findings.push(...reach.findings);
  if (entry.asked) findings.push(...entry.findings);

  if (otherAsks.length > 0) {
    if (routes.length === 0 && reach.complete) {
      // 【到達経路】ブロックでAI側の試行と本人にしかできない一点が示されているため、
      // 【グロボ経路】行が無くても人への依頼は正当とする。
    } else if (routes.length === 0) {
      findings.push({
        code: 'GROBO_ROUTE_MISSING',
        severity: 'reject',
        message: 'PC上の操作は金さんへ頼む前に、グロボへ「担当PCの Claude Code に claude -p で実行させて」と依頼し、本文に【グロボ経路】依頼済み <ID> 結果: … を書く。人にしかできない操作なら【グロボ経路】人のみ: <理由> を書く。',
        sentence: otherAsks[0].sentence
      });
    } else {
      findings.push(...groboRouteFindings(routes));
    }
  }

  findings.push(...verifyFindings);
  const ok = findings.length === 0;
  return {
    ok, asks, routes,
    reachRoutes: reach.reachRoutes,
    reach: { asked: reach.asked, ok: reach.ok, complete: reach.complete },
    entry,
    findings
  };
}
