import { readFile } from 'node:fs/promises';
import { isEntry } from './is-entry.mjs';
import { BEEPER_PLACE_RE, countCategories, countProviderNames } from './lib/search-widen-terms.mjs';

// 探した場所の分類用パターン
const DRIVE_RE = /drive|ドライブ/i;
const GMAIL_RE = /gmail|メール/i;
const CONVERSATION_RE = /会話|チャット|gb-reports|案件フォルダ|サイト/;

// 探す作業を金さんに返している質問のパターン
const KIM_SEARCH_RE = /場所を教えて|あれば教えて|なければ.{0,6}(ない|なし).{0,6}返|置いていれば/;

// AIが確かめられる事柄のパターン
const AI_CHECKABLE_RE = /印刷(さ)?れ(た|ました)|届(い)?(た|きました)か|送(っ)?(た|信した|りました)か|誰が.{0,10}(取得|申請|発行)|いつ.{0,10}取得/;

// 別の保存先パターン
const STORAGE_RE = /drive|ドライブ|gmail|freee|line|beeper|discord|gb-reports|案件フォルダ|会話|チャット/i;

export function judge(input) {
  const {
    question = '',
    targetType,
    searchedPlaces = [],
    itemOwner,
    itemHandledBy = null,
    askTarget,
    yesNoForm = false,
    found = false,
    // 拡張フィールド（探す→広げて再捜索→聞く ルール）
    firstSearchTerms = [],
    widenedTerms = [],
    widenedPlaces = [],
    parallelAsk = false,
    accountsSearched = [],
    searchedTerms = '',
  } = input;

  const reasons = [];
  const warnings = [];

  // 0. 探して見つかった場合は質問自体を送らない
  if (found === true) {
    return { verdict: 'pass', reasons: ['探して見つかったので質問不要（送らない）'] };
  }

  // 拡張チェック: 新フィールドが与えられた場合のみ実行（後方互換）
  const hasWidenFields = firstSearchTerms.length > 0 || widenedTerms.length > 0 ||
    widenedPlaces.length > 0 || parallelAsk || accountsSearched.length > 0;

  if (hasWidenFields) {
    // A. 質問の送信と捜索を並行させていないか
    if (parallelAsk === true) {
      reasons.push('質問の送信と捜索を並行させている');
    }

    // B. 探す範囲を広げた再捜索をしているか
    if (widenedTerms.length === 0) {
      reasons.push('探す範囲を広げた再捜索をしていない');
    } else {
      // C. 広げた語が2カテゴリ未満
      const catCount = countCategories(widenedTerms);
      if (catCount < 2) {
        reasons.push('広げ方が足りない（場所・用途・主要事業者・表記ゆれのうち2種類以上）');
      }

      // D. 事業者名を1社に絞っていないか
      const firstProviderCount = countProviderNames(firstSearchTerms);
      if (firstProviderCount === 1) {
        const widenedProviderCount = countProviderNames(widenedTerms);
        if (widenedProviderCount < 2) {
          reasons.push('事業者名を1社に絞っている（推測で決めつけない）');
        }
      }
    }

    // E. 別アカウント・別の保存先
    if (accountsSearched.length <= 1) {
      warnings.push('別アカウント（kim@/seisaku-team@等）を探していない');
      if (widenedPlaces.length === 0) {
        reasons.push('別の保存先（Drive・Gmail・freee・gb-reports等）を探していない');
      }
    }

    // F. 質問する場合、探した語と場所の列挙が必須
    if (targetType && !searchedTerms) {
      reasons.push('どこを・どの言葉で探したか列挙が無い');
    }

    // G. 質問する場合、標準リストの Beeper全チャット（全サービス・個人・グループ）を探したか
    if (targetType) {
      const allPlaces = [...searchedPlaces, ...widenedPlaces, ...accountsSearched];
      if (!allPlaces.some((p) => BEEPER_PLACE_RE.test(p))) {
        reasons.push('Beeper全チャット（LINE・Messenger・Discord・WhatsApp等の全サービス、個人・グループすべて）を探していない');
      }
    }
  }

  // 1. 金さん本人の物を社員に聞かない
  if (itemOwner === 'kim' && targetType === 'staff') {
    reasons.push('金さん本人の書類・カード・個人情報の写しは社員に聞かない');
  }

  // 2. 探した場所の一覧が必須
  if (searchedPlaces.length === 0) {
    reasons.push('探した場所の一覧が無い（Drive・Gmail・過去の会話・案件フォルダを先に探す）');
  }

  // 3. 金さんに聞く場合の追加チェック
  if (targetType === 'kim') {
    // 3a. 探す範囲の網羅性
    const hasDrive = searchedPlaces.some((p) => DRIVE_RE.test(p));
    const hasGmail = searchedPlaces.some((p) => GMAIL_RE.test(p));
    const hasConversation = searchedPlaces.some((p) => CONVERSATION_RE.test(p));
    if (!hasDrive || !hasGmail || !hasConversation) {
      reasons.push('探す範囲が足りない');
    }
    // 3b. はい／いいえで答えられる形か
    if (yesNoForm === false) {
      reasons.push('金さんが はい／いいえ で答えられる形でない');
    }
    // 3c. 探す作業を金さんに返していないか（yesNoFormでもblock）
    if (KIM_SEARCH_RE.test(question)) {
      reasons.push('探す作業を金さんに返している');
    }
    // 3d. AIが確かめられることを聞いていないか
    if (AI_CHECKABLE_RE.test(question)) {
      reasons.push('AIが確かめられること（プリンタ履歴・受信箱・記録）を聞いている');
    }
  }

  // 4. 社員に聞く場合は、その物を実際に扱った・持っている人に限る
  if (targetType === 'staff' && itemOwner !== 'kim') {
    if (askTarget !== itemHandledBy) {
      reasons.push('聞く相手がその物を実際に扱った・持っている人ではない');
    }
  }

  // 5. 全項目合格
  if (reasons.length === 0) {
    const result = { verdict: 'pass', reasons: ['全項目合格'] };
    if (warnings.length > 0) result.warnings = warnings;
    return result;
  }
  const result = { verdict: 'block', reasons };
  if (warnings.length > 0) result.warnings = warnings;
  return result;
}

// CLI: node tools/ask-self-search-check.mjs --file <input.json>
if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2);
  const fileIndex = args.indexOf('--file');
  if (fileIndex === -1 || !args[fileIndex + 1]) {
    console.error('使い方: node tools/ask-self-search-check.mjs --file <input.json>');
    process.exit(1);
  }
  try {
    const raw = await readFile(args[fileIndex + 1], 'utf8');
    const input = JSON.parse(raw);
    const result = judge(input);
    console.log(JSON.stringify(result, null, 2));
    if (result.verdict === 'block') {
      process.exit(2);
    }
  } catch (err) {
    console.error(`エラー: ${err.message}`);
    process.exit(1);
  }
}
