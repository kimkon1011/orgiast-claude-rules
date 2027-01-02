import { originalPlainText, splitItems } from './original-text-check.mjs';
import { BEEPER_PLACE_RE, STANDARD_SEARCH_PLACES } from './search-widen-terms.mjs';
import { REPORT_BACK, STAFF_STATUS_QUESTION } from '../self-check-before-asking-guard.mjs';

const aliases = {
  Beeper全チャット: new RegExp(BEEPER_PLACE_RE.source + '|\\bLINE\\b|Messenger|WhatsApp|Discord', 'i'),
  全メールアカウント: /(?:全)?メール(?:アカウント)?|gmail|mail/i,
  'Google Drive': /(?:google\s*)?drive|ドライブ/i,
  過去の会話: /過去の会話|会話|チャット履歴/,
  'gb-reports': /gb[-_ ]?reports/i,
  追いかけ台帳: /追いかけ台帳|follow[-_ ]?up|台帳/i,
  会議記録: /tl;?dv|plaud|会議記録|議事録|文字起こし/i,
  マッチングサイト: /アイミツ|imitsu|PRONI|マッチング(?:サイト)?|比較ビズ|見積サイト/i,
  案件一覧マスター: /案件一覧(?:マスター)?|案件マスター|営業アプリ|アプローチリスト/,
};
const places = STANDARD_SEARCH_PLACES.map(fullName => {
  const name = fullName.split('（')[0];
  const mention = aliases[name] ?? new RegExp(name, 'i');
  return { name, mention, label: new RegExp('^(?:' + mention.source + ')', 'i') };
});

const direct = /ご?確認(?:を)?(?:お願い(?:します|いたします|できますか)|ください|下さい|いただけますか|させてください)|お教え(?:ください|いただけますか)|お知らせください|届いて(?:います|ます|いる)か|届いているでしょうか|どうなって(?:います|ます)か|ご存[知じ]でしょうか/u;
const status = /(?:状況|状態|進捗|検討|納品|発注|入金|契約|手配|確定|失注|見積|受取|到着|発送|支払).{0,16}(?:いかがでしょうか|済み(?:です|でしょう)か|していますか|どうですか|されましたか)|(?:書類|請求書|契約書|記録|連絡|資料|データ|さん|様).{0,24}(?:ありますか|ございますか|どこですか|お持ちですか)/u;
const addressed = /(?:社員|スタッフ|社内|お客様|さん|様|担当者)(?:へ|に).{0,60}?(?:聞く|尋ねる|問い合わせる|質問する|確認してもよいか|確認してよいか)/u;
const questionDraft = /(?:状況確認|状態確認|進捗確認|確認依頼|質問|問い合わせ|聞き取り|(?:社内|社員|スタッフ|さん|様)(?:へ|に)の?確認).{0,40}(?:文案|文面|メール|下書き|送信|送って|送る)/u;

export function isAskDraft(text) {
  return splitItems(text).some(item => item.text.split(/[。\n]/u).some(sentence => {
    if (direct.test(sentence) || status.test(sentence) || addressed.test(sentence)) return true;
    if (questionDraft.test(sentence) && !/(?:送信|送付|作成|提出)(?:済|しました|完了)|送りました|届きました|受信しました/u.test(sentence)) return true;
    // 返信方法の指定や承認操作だけの依頼は、情報を聞く文案に含めない。
    if (/(?:承認|賛否|はい.{0,3}いいえ|可否|どちら|選択肢).{0,12}(?:返信|返して|教えて)|^\s*番号を教えて/u.test(sentence)) return false;
    if (STAFF_STATUS_QUESTION.test(sentence)) return true;
    if (!/(?:情報|状況|状態|結果|資料|記録|履歴|番号|有無|詳細)/u.test(sentence)
      && /見て(?:ください|下さい)|(?:共有|返信)してください/u.test(sentence)) return false;
    return REPORT_BACK.test(sentence);
  }));
}

function absence(sentence) {
  if (/見つか(?:らな(?:い|かった)(?!場合|とき|時|なら)|りません(?:でした)?|っていません)|ヒットし(?:ない|ません|なかった)/u.test(sentence)) return true;
  if (/(?:記録|該当|履歴|証跡|資料|情報|結果|連絡|メール|データ|痕跡|請求書|契約書|議事録)(?:が|は|も)?(?:なし|無し|無い|ない|なかった|ありません)(?!場合|とき|なら)/u.test(sentence)) return true;
  if (/ありませんでした/u.test(sentence) && !/(?:問題|異常|変更|差分|不具合|エラー|影響|必要|漏れ|間違い|ミス)(?:は|が|も)?ありませんでした/u.test(sentence)) return true;
  // 「承認のみ」「残りは署名だけでした」などの作業・決裁の説明を除く。
  if (!/(?:のみ|だけ)(?:でした|です|だった)?[」』）)\s]*$/u.test(sentence)) return false;
  return /検索|探し|調べ|ヒット|\d件|記録|履歴|書類|資料|通知|下書き|メール|連絡|返信|共有|請求|経理|契約書|発注書|納品書|報告書|会議|議事録|添付|投稿|ファイル|結果|見つか|確認でき/u.test(sentence)
    || places.some(place => place.mention.test(sentence));
}

export function isAbsenceClaim(text) {
  return originalPlainText(text).split(/[。\n！？!?]/u).some(absence);
}

// 見出しの直後の同じ行も本文。空行1つはブロック内に残す。
const SECTION = /(?:【(探した範囲|未確認の範囲)】[ \t]*:?|(?:^|\n)[ \t]*(探した範囲|未確認の範囲)[ \t]*:)([\s\S]*?)(?=【[^】\n]+】|\n[ \t]*(?:探した範囲|未確認の範囲)[ \t]*:|\n[ \t]*\n[ \t]*\n|$)/gu;

function counts(body) {
  const value = body.replace(/(\d),(?=\d{3})/g, '$1');
  const opened = value.match(/(?:(?<=件)\s*中|開いた|開封|確認済み?)\s*:?\s*(\d+)\s*件/u);
  const total = value.match(/ヒット\s*:?\s*(\d+)\s*件/u) ?? value.slice(0, opened?.index).match(/(\d+)\s*件/u);
  if (total && opened) return { hits: Number(total[1]), read: Number(opened[1]) };
  if (/全件(?!未|中|の(?:件名|題名|タイトル))/u.test(value) || Number(total?.[1]) === 0) {
    const hits = Number(total?.[1] ?? 0);
    return { hits, read: hits };
  }
  return null;
}

function parseRow(line) {
  const source = line.replace(/^\s*(?:[-*・]|\d+[.)])?\s*/u, '').replaceAll('**', '');
  const place = places.find(p => p.label.test(source));
  if (!place) return;
  // 場所は行頭だけで照合し、検索語や結果に出る別の場所を数えない。
  const body = source.replace(place.label, '').replace(/^[^:/()]*:/u, '').trim();
  const count = counts(body);
  if (!count && /(?:^|[\/\s])(?:対象外|未確認)/u.test(body)) {
    if (!/(?:対象外|未確認)\s*\(\s*[^()\s][^()]*\)/u.test(body)) return;
    return { place, exempt: true };
  }
  return { place, body, count };
}

export function checkAskSearchCoverage(text) {
  const source = originalPlainText(text).normalize('NFKC');
  const blocks = [], unchecked = [];
  const outside = source.replace(SECTION, (_, bracket, plain, body) => {
    ((bracket || plain) === '探した範囲' ? blocks : unchecked).push(body.trim());
    return '\n';
  });
  const claims = [outside, ...unchecked].join('\n').split(/[。\n！？!?]/u).filter(absence);
  if (!isAskDraft(source) && !claims.length && !blocks.some(isAbsenceClaim)) {
    return { ok: true, findings: [], skipped: true };
  }

  const findings = [];
  const reject = (code, message) => findings.push({ code, severity: 'reject', message });
  if (!blocks.length) reject('COVERAGE_MISSING', '【探した範囲】に場所ごとの検索語・ヒット件数・開いた件数・分かったことを書いてください。');
  const claimed = new Set();
  for (const sentence of claims) {
    const named = places.filter(p => p.mention.test(sentence));
    for (const place of named.length ? named : places) claimed.add(place);
  }
  for (const block of blocks) {
    const rows = block.split('\n').map(parseRow).filter(Boolean);
    const seen = new Set(rows.map(row => row.place));
    const missing = places.filter(p => !seen.has(p)).map(p => p.name);
    if (missing.length) reject('COVERAGE_PLACE_MISSING', '【探した範囲】に' + missing.join('・') + 'の行を加え、対象外・未確認の場合は理由を括弧内に書いてください。');
    for (const { place, body, count, exempt } of rows) {
      if (exempt) continue;
      if (!count) {
        findings.push({ code: 'COVERAGE_COUNT_MISSING', severity: 'warn', message: place.name + 'のヒット件数と開いた件数を書いてください。' });
        continue;
      }
      const { hits, read } = count;
      if (hits > read && (hits > 20 || claimed.has(place) || isAbsenceClaim(body))) {
        reject('COVERAGE_SAMPLED', place.name + '：' + hits + '件中' + read + '件しか開いていない。全件の題名を一覧にし、請求・経理・契約・発注・納品・キャンセル・会議ノートなど状態に近い記録を全部開いてから書いてください。');
      }
    }
  }
  if (!unchecked.some(Boolean)) reject('COVERAGE_UNCHECKED_MISSING', '【未確認の範囲】に残った場所と理由を書き、すべて確認した場合は「なし」と書いてください。');
  return { ok: !findings.some(row => row.severity === 'reject'), findings };
}

export function formatAskSearchCoverageFindings(result) {
  const rows = result.findings.filter(row => row.severity === (result.ok ? 'warn' : 'reject'));
  if (!rows.length) return '探した範囲の検査：' + (result.skipped ? '対象外' : '合格');
  const codes = [...new Set(rows.map(row => row.code))];
  return (result.ok ? '【警告・探した範囲 R-1690】' : '【差し戻し・探した範囲 R-1690】')
    + codes.join('・') + ': ' + rows.map(row => row.message).join('\n');
}
