import { plainText } from './approval-chat-watch.mjs';

const OP = /開いて|開き|開く|ログイン|サインイン|入力|入れる|入れ直|再設定|引き継い|ダブルクリック|クリック|押して|追加して|貼り付け|貼って|インストール|再起動|設定して|操作して|スマホで.{0,10}(?:開|返|操作)|パソコンの前|PCの前|セッションを開|画面で.{0,6}(?:押|入力|承認して)/i;
const REQUEST = /ください|下さい|していただければ|してもらえれば|していただけますか|をお願いします/;
const KIM = /金さん(?:が|に|自身|ご自身|の操作)/;
const OTHER = /[\p{L}]+さん(?:が|に|自身|ご自身)/gu;
const ZERO = /手間(?:は|が)?ゼロ|手間なし|操作は(?:要りません|不要)|金さんの操作(?:は|を)?(?:求めません|不要|なし)/;
const HUMAN = /本人認証|3Dセキュア|決済の認証/i;
const CREDENTIAL_CARD = /(?:安全な)?入力カード|入力用のカード/;
const CARD_ACTION = /入力|入れ|貼り付け|貼って|貼る|設定/;
const DECISION_REQUEST = /(?:判断|決め|選(?:ん|び|ぶ)|教え|返事|確認).{0,12}(?:ください|下さい|していただければ|してもらえれば|していただけますか|をお願いします)/;
const CONNECTED_OPERATION = /開いて|開き|入力して|ログインして|サインインして|押して|設定して|引き継いで|貼って|インストールして|追加して|クリックして/;
const PAST_OR_NEGATIVE = /(?:ました|ません|ではありません|必要は(?:ありません|ない)|しません|済み|ていた|た(?:とき|ので|ため|が|ら))(?=\s|$|[、,:：（(])/;
const OPTION_OR_PROPOSAL = /^(?:\d+(?:-\d+)?(?:[.．:：]|\s)|\([a-z]\)|[A-Z]案|[-・])|(?:案|方法|形)|(?:する|入れる|開く)形にすれば|初回だけ金さん/;
const finding = (code, severity, quote, message) => ({ code, severity, quote, message });

function activeText(text) {
  return plainText(String(text ?? '').replace(/<blockquote\b[^>]*>[\s\S]*?<\/blockquote>/gi, ''))
    .split('\n').filter(line => !/^\s*>/.test(line)).join('\n')
    .replace(/「[^」]*」|『[^』]*』/g, quote => {
      const inner = quote.slice(1, -1);
      return REQUEST.test(inner) || KIM.test(inner) ? '' : inner;
    });
}

function proceduralSteps(source) {
  const lines = source.split('\n');
  const candidates = lines.map((line, index) => {
    const trimmed = line.trim();
    const numbered = /^(?:\d+(?:[-.)．:：]|\s)|[①-⑳]|[-・])\s*/u.test(trimmed);
    const body = trimmed.replace(/^(?:\d+(?:[-.)．:：]|\s)|[①-⑳]|[-・])\s*/u, '');
    const operation = OP.test(body) && /ます[。．]?$/u.test(body)
      && !/(?:ました|ています)[。．]?$/u.test(body)
      && !REQUEST.test(body)
      && (body.match(/[。．]/gu)?.length || 0) <= 1;
    return { index, body, numbered, operation };
  });
  for (let i = 0; i < candidates.length; i++) {
    if (!candidates[i].operation) continue;
    const steps = [candidates[i]];
    let j = i + 1;
    while (j < candidates.length && !candidates[j].body) j++;
    if (j < candidates.length && candidates[j].operation
      && (candidates[i].numbered || candidates[j].numbered || j > i + 1)) steps.push(candidates[j]);
    if (steps.length >= 2) return steps.map(step => step.body).join('\n');
  }
  return '';
}

export function checkKimOp(text) {
  const source = activeText(text), findings = [];
  const steps = proceduralSteps(source);
  if (steps) findings.push(finding('KIM_OP_OPTION', 'reject', steps, '金さんに操作を求める案を出さず、AI側で実行する経路に変える'));
  const units = source.split(/\n|[。！？!?]|(?<!\S)(?=(?:\d+[.．:：]|\([a-z]\)|[A-Z]案)[ \t]*)|(?:^|\s)[・-]\s*/u).map(s => s.trim()).filter(Boolean);
  for (const quote of units) {
    const withoutApproval = quote.replace(/(?:ログイン|サインイン)(?=承認)/g, '')
      .replace(/(?:画面で.{0,6})?承認(?:カード)?を(?:タップ|クリック|押す|押して)|確定ボタンを押す/g, '');
    if (/(?:タップ|承認カード|承認を押|確定ボタンを押す)/.test(quote) && !OP.test(withoutApproval)) continue;
    // 本人認証に必要なアプリ起動・バナータップ・認証完了も本人認証の一部として扱う。
    const rest = quote.replace(/(?:決済の)?本人認証|3Dセキュア|決済の認証/gi, '')
      .replace(/(?:認証)?コード(?:を)?入力(?:して)?/g, '')
      .replace(/(?:PayPay)?アプリを開(?:いて|き|く)?/gi, '')
      .replace(/(?:ホーム画面の)?[^、。]{0,40}バナーをタップ(?:し|して)?/g, '')
      .replace(/認証を完了(?:し|して)?/g, '');
    if (HUMAN.test(quote) && !OP.test(rest)) {
      findings.push(finding('HUMAN_ONLY_DISCLOSED', 'info', quote, '決済の本人認証だけを明示しています'));
      continue;
    }
    // 資格情報の入力カードは専用ゲートが管理する。カード外の操作が同じ文にあれば免除しない。
    if (CREDENTIAL_CARD.test(quote) && CARD_ACTION.test(quote)) {
      const outsideCard = quote
        .replace(/(?:このチャットに出ている|チャットに出ている|安全な)?(?:入力カード|入力用のカード)(?:に|へ)?[\s\S]*?(?:入力して|入れて|貼り付けて|貼って|貼る|設定して)(?:ください|下さい|いただければ|もらえれば|いただけますか)?/g, '');
      if (!OP.test(outsideCard)) {
        findings.push(finding('CREDENTIAL_CARD', 'info', quote, '資格情報は安全な入力カードで受け取ります'));
        continue;
      }
    }
    if (!OP.test(quote)) continue;
    const actors = [...quote.matchAll(OTHER)].map(m => m[0]);
    // 括弧の補足中の金さんと、実際に操作する他の人を混同しない。
    const actionClause = quote.replace(/[（(][^）)]*[）)]/g, '');
    if (actors.some(actor => !actor.includes('金さん')) && !KIM.test(actionClause)) continue;
    const requested = REQUEST.test(quote);
    if (requested && DECISION_REQUEST.test(quote) && !CONNECTED_OPERATION.test(quote)) continue;
    if (!KIM.test(actionClause) && !requested
      && !(KIM.test(quote) && OPTION_OR_PROPOSAL.test(quote))) continue;
    if (!requested && PAST_OR_NEGATIVE.test(quote)
      && !OPTION_OR_PROPOSAL.test(quote) && !/金さんの操作.{0,30}(?:か|どちら)/.test(quote)) continue;
    if (!requested && KIM.test(actionClause)
      && !OPTION_OR_PROPOSAL.test(quote)
      && !/金さんの操作/.test(quote)
      && !/(?:します|する|してください|していただ)/.test(quote)) continue;
    if (/(?:操作|入力|ログイン|サインイン).{0,8}(?:不要|求めません|頼まない|必要ありません)/.test(quote) && !REQUEST.test(quote)) continue;
    findings.push(finding('KIM_OP_OPTION', 'reject', quote, '金さんに操作を求める案を出さず、AI側で実行する経路に変える'));
  }
  if (findings.some(row => row.code === 'KIM_OP_OPTION')) {
    if (ZERO.test(source)) findings.push(finding('KIM_OP_WITH_ZERO_ALT', 'reject', source.match(ZERO)[0],
      '手間ゼロの案があるなら、金さんの操作の案は出さずに手間ゼロの案を実行して報告に変える'));
    const lines = source.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const quote = [lines[i], lines[i + 1] || ''].join('\n');
      if (/犠牲にしていないか/.test(lines[i]) && /していません|求めていません/.test(quote))
        findings.push(finding('SELFCHECK_MISMATCH', 'reject', quote, '操作を求める案と自問の答えが一致していません'));
    }
  }
  return { ok: !findings.some(row => row.severity === 'reject'), findings };
}

export function formatKimOpFindings(findings = []) {
  return ['金さんの操作チェック: 差し戻し', ...findings.map(row => `- ${row.code}: ${row.message}（${row.quote}）`),
    '直し方: AI側の実行・振り替えを進め、結果の報告に変えてください。'].join('\n');
}
