#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lines, readClaudeMdParts, ruleBlocks } from './claude-entry-build.mjs';
import { isEntry } from './is-entry.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { isHumanEntry } from './lib/human-turn.mjs';

const header = 'この依頼に関係する社内の決まり（CLAUDE.md の本文と同じ効力）。答える・動く前に当てはめる。';
const target = 4500;
const limit = 7000;

// 依頼の動作・対象から規則の用語を引く。展開した語は再展開しない。
const contact = /送っ|送る|送り|送信|送付|返事|返信|返答|返し|返す|連絡|伝え|伝達|知らせ|案内|報告|共有|メール|下書き|メッセージ|チャット|声を?かけ|\b(?:dm|line|discord|gmail)\b/;
const internal = /社内|社員|スタッフ|メンバー|同僚|チーム|従業員|アシスタント/;
const external = /社外|客(?:様|さま|さん)|顧客|取引先|先方|外注|クライアント|仕入先|得意先/;
const conditions = '条件保持 条件違反';
const followThrough = '決まった社内連絡 その回に送信 決まった連絡 送信の終わり方 終わり方 共通台帳 依頼台帳 完了まで';
const synonyms = [
  // 期限・手配・調査
  [/必着|締め?切|納期|間に合|期日|期限|いつまで|前倒し|郵送|消印|までに(?:届|出|提出|送)/, '期限 着手期限 バッファ 到着日 訪問集約'],
  [/印刷|刷っ|プリント|投函|ポストに|現地|受け?取|届けて|持参|誰に頼|発送|郵送|紙で/, '所在 現地作業 割り振り 一回にまとめる 手間チェック'],
  [/訪問|出張|窓口|役所|取りに行/, '訪問 集約 期限'],
  [/探[しすせ]|さが[しす]|どこ(?:に|で[すし]|だ|[?]|$)|保管先|保存先|見当たら|見つか[らりる]|見つけ|紛失|行方|所在/, '探す範囲 探し終えるまで 先に探す 再捜索'],
  [/調査|裏付け|真偽|事実確認|根拠|裏取り/, '断定 出典 根拠 直接照会'],
  [/聞い|尋ね|問い合わせ|人に頼|頼んで|お願いして/, '聞く前 手間チェック 人への依頼 一回にまとめる'],
  [/手続|代行|代わりに|申請|申し?込|フォーム入力/, '手続き 代行 即時開始'],
  [/搭乗|飛行機|空港|航空券|乗り?継|フライト|ラウンジ/, '空港 フライト 搭乗券'],
  [/旅行|予約|再設計|練り直|組み直|予算|出発時刻|以前の条件/, conditions],
  [/(?:時(?:半|\d+分)?|\d:\d\d|朝|昼|夕方|夜)(?:より|の)?(?:前|後|以[前後降]|遅|早).{0,12}(?:便|発|着|出る|乗る)|(?:便|出発|到着).{0,12}時(?:以[前後降]|より[前後])/, conditions],
  [/(?:別|ほか|他|違う)の?日(?:付|程)?に(?:し|変|ずら|移)|[\d,万千]+円(?:まで|以内|以下|が上限)/, conditions],
  [/(?:(?<![出欠退])席|(?<!郵)便|宿|ホテル|航空券|切符|チケット|手配)(?:.{0,16}[取と]り?(?:直|なお)|[をのはも].{0,16}(?:変更|変え|替え)|変更)/, conditions],
  // 連絡と予定
  [contact, '送信前 返信 整合性チェック 相手発言 ふだんのチャット'],
  [/(?:送っ|出し|返し|(?:送信|連絡|返信|提出)し)(?:(?:て(?:くれ|もらっ))?た(?:の|かな|っけ|よね|か|\?|$)|てい?(?:な[いかく]|ません))|未(?:送信|提出|連絡)/, followThrough],
  [/(?:やる|する|送る|出す|返す)(?:(?:と|って)言って|ことになって)い?た|(?:決めた|決まった|約束した|引き受けた|お願いした).{0,24}(?:件は|どうな|済|まだ|もう|実行|終わ|やった)/, followThrough],
  [/(?:連絡|送信|返信|提出)(?:は|、)?(?:もう|まだ)(?:済|終わ|した|[?]|$)/, followThrough],
  [/メール|gmail|下書き|一斉送信/, 'メール 下書き 宛先 CC 明示承認 本文全文'],
  [internal, '社内連絡 社内宛て 社内メンバー'],
  [external, '社外送信 社外 承認'],
  [/請求|入金|未収|売掛|インボイス/, '請求書 CC 入金 メール 明示承認'],
  [/ブース|出展|展示会/, 'ブース営業 社外メール CC'],
  [/打ち?合わ?せ|打合|ミーティング|会議|商談|予定|日程|候補日|候補枠|空き(?:時間|枠|状況)|空いて|空い[たて]日|都合の(?:いい|良い)|スケジュール|アポ|面談|面接|カレンダー|招待|\b(?:meet|zoom)\b/, '日程調整 カレンダー 招待 会議URL 打合せ 候補日 予定の件名'],
  [/中止|キャンセル|取りやめ|見送り|流れた|白紙に/, '中止 カレンダー 見送り 削除 許可'],
  [/採用|求人|応募|求職|面接|面談|履歴書|候補者/, '採用 応募者 面談 求人 カレンダー'],
  // 承認・費用・仕入れ
  [/整理|片[付づ]け|かたづけ|掃除|断捨離|クリーンアップ|消し|消す|消去|削除|捨て|破棄|取り除|一掃|重複|不要な/, '削除 許可 片付け 不可逆'],
  [/振り?込|決済|支払|払っ|精算|送金|引き落とし/, '支払い 振込 承認'],
  [/契約|プラン|料金|導入|月[額払]|年[額払]|コース|有料|課金|サブスク|利用料|購入|申し?込|解約|費用/, '比較表 課金 承認 契約 月額 無料'],
  [/備品|在庫|棚卸|入庫|出庫|貸出|返却|残数/, '備品 在庫 関数列'],
  [/仕入|発注|原価|見積|積算|調達|送料|運賃|宅配|運送|輸送/, '仕入 見積 送料 梱包 営業 制作'],
  // 作成・編集・共有
  [/企画書|提案書|資料|文書|報告書|ドキュメント|スライド|プレゼン|パワポ|エクセル|ワードで|一覧表|表(?:に|を|で|作成|作っ|が欲しい)|スプシ|シート|\b(?:excel|word|powerpoint|pptx?|xlsx?|docs|sheets|slides|csv)\b/, 'Google形式 Workspace 共有済み 案件Drive スライド 企画書 デザイン 資料 目視 編集権限'],
  [/デザイン|レイアウト|見栄え|冊子|校正|納品|画像生成|バナー/, 'デザイン 企画書 全ページ 目視'],
  [/リンク|アドレス|共有|ショートカット|https?:|\burl\b|開けない|アクセス権/, 'URL アカウント 開く authuser 事前共有'],
  [/ドライブ|\bdrive\b|複製|コピー|共有|編集権限/, 'Drive 編集権限 共有 authuser'],
  [/公開|サイト|ホームページ|リリース|一般向け|外部向け|\b(?:lp|web)\b/, '公開前 prelaunch 実表示 ログアウト'],
  [/ログイン|ログオン|サインイン|パスワード|パスキー|入れない|認証/, '保存ログイン サインイン 資格情報'],
  [/認証コード|確認コード|ワンタイム|二段階|\botp\b/, 'OTP 認証コード 本人確認 保護参照'],
  [/領収|レシート|証憑|写真|署名済|証拠|画像添付/, '証拠画像 受信時 Drive 保存'],
  [/マニュアル|手引|社内規程|社内規定|ナレッジ|wiki|growi/, 'マニュアル Growi wiki 知見'],
  // 開発・運用
  [/\bgas\b|apps?\s*script|スプシ|シート|(?<!キャン)セル|列を|関数|自動集計/, 'GAS clasp シート 関数列 変更後'],
  [/開発|実装|コード変更|不具合|バグ|改修|修正|デプロイ|本番|マージ|プルリク|コミット|\b(?:pr|git|github|push|merge|ci)\b/, 'PR マージ 実装 Codex 変更後 デプロイ'],
  [/配布|配[らりるれっ]|全(?:台|端末|pc)|展開|アップデート|最新版/, '配布 自動更新 converge オプトイン'],
  [/また同じ|繰り返|再発|手戻り|不具合|事故|横展開/, '再発防止 横断修正 事故 機械ゲート 自己改善'],
  [/定期|毎[朝晩日時週月]|巡回|見回り|夜間|夜中|バッチ|自動化|無人|cron/, '定期処理 新着 無人ジョブ inbox 見回り'],
  [/アプリ|スクリプト|\b(?:api|llm)\b|生成ai|自動分類|一括処理/, 'アプリ LLM 他AI 検索 API 費用対効果'],
  [/節約|コスト|安く|削減|利用料|残高|チャージ|従量|ai代|トークン/, '課金 オートチャージ コスト最適化 節約 性能 費用対効果'],
  [/障害|エラー|止ま[っる]|動かない|動かなく|復旧|失敗|落ちた|制限|上限|\b(?:403|429)\b/, '止まった作業 復旧 故障 再開時刻 使用量'],
  [/引き?継|引き?つぎ|引き?つい|再開|続き|続け|別の?(?:席|pc|端末|パソコン)/, '引き継ぎ 引継ぎ セッション 担当PC 再開'],
  [/案件|担当|端末|委任|委譲|立ち上げ/, '担当PC 役割表 開始'],
  [/セッション|次の作業|作業終了|締めくく|クローズ/, 'セッション 引継ぎ 完了 close'],
  [/設定|インストール|セットアップ|初期化|ボタン|ポップアップ/, '設定 操作 通知 事前 自動化'],
  [/モデル|推論|精度|品質|処理速度|軽量化/, 'モデル 性能 effortLevel コスト最適化'],
  [/代替|回避策|別の方法|できない|使えない|つながらない/, '代替経路 直接照会 断定'],
  [/移管|移行|所有者|管理者|オーナー|権限変更/, '移管 所有権 オーナー 権限'],
  [/進捗|進み具合|記録して|忘れ|タスク管理|追跡|追いかけ|リマインド/, '依頼台帳 共通台帳 追いかけ followup'],
  [/前に決|方針|決定|決めた|前にも|以前の|合意済/, '決定台帳 回答済み'],
  [/承認|許可|確認待ち|判断待ち|決裁/, '承認待ち 全文 選択肢'],
  [/手順書|ノウハウ|振り返り|失敗事例|学び|教訓/, '自己改善 学び 手順書 再発防止'],
  [/完了報告|報告して|結果をまとめ|まとめて報告/, '完了報告 検証表 日本語 結論'],
];

function expand(prompt) {
  const groups = synonyms.filter(([pattern]) => pattern.test(prompt)).map(([, words]) => words);
  if (contact.test(prompt)) {
    if (internal.test(prompt)) groups.push('Discord 社内DM 一次返事 社員の質問 困りごと');
    if (external.test(prompt)) groups.push('宛先 明示承認 本文全文 CC 社外へ 社外宛て');
  }
  return new Set(groups.flatMap(group => group.toLowerCase().split(' ')));
}

const bullet = /^[-+*][ \t]+/;
const marked = /^\s*(?:[-+*]\s+)?(?:\*\*|__)?\s*(?:🔴|⚙️|🔁|🛑)/;
const numbered = /^\s*(?:\d+[.)、]|[（(]\d+[)）]|[①-⑳])/;
const meta = /^\s*(?:<!--.*-->|---|#{1,4}(?:\s.*)?)?\s*$/;

function independentItem(line) {
  const item = line.replace(bullet, '').replaceAll('**', '').trim();
  if (/^(?:例[:：]|例外|再発事例|全文|詳細|理由[:：]|検査[:：]|ただし|その(?:場合|際)|また[、は])/.test(item)) return false;
  return /[。:：]|する|ない|禁止|必須|[へる]$/.test(item);
}

// 番号付き手順、コード例、親文が列挙を導くリストは切り離さない。
function boundaries(rows, start, end) {
  const cuts = new Set([start]);
  let fence, procedure = false, parent = '', dependent = false;
  const items = [];
  for (let i = start; i < end; i++) {
    const line = rows[i].trimEnd();
    const delimiter = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (delimiter && delimiter[1].startsWith(fence) && !delimiter[2]) fence = null;
      continue;
    }
    if (delimiter) { fence = delimiter[1]; continue; }
    if (meta.test(line)) continue;
    // 字下げされた補足も、その前の項目の一部。
    if (/^\s/.test(line) && !marked.test(line)) continue;
    if (marked.test(line)) cuts.add(i);
    else if (numbered.test(line)) procedure = true;
    else if (bullet.test(line)) {
      if (!bullet.test(parent)) {
        dependent = /[:：]$|以下|次の|次だけ|とおり|いずれか|次を|に限る|を除く/.test(parent.replaceAll('**', ''));
      }
      if (!dependent && independentItem(line)) items.push(i);
    }
    parent = line;
  }
  if (!procedure && items.length >= 2 && (items.length >= 4 || rows.slice(start, end).join('').length >= 360)) {
    for (const i of items) cuts.add(i);
  }
  return [...cuts, end].sort((a, b) => a - b);
}

// 元の行番号を保ち、検索と表示のときだけ細分化する。所属見出しは本文と別に扱う。
function selectionUnits(rows) {
  const units = [];
  for (const { start, end, title } of ruleBlocks(rows)) {
    const bounds = boundaries(rows, start, end);
    const name = title.replace(/^#+\s*/, '').trim();
    const label = name.split(/[（(。】]/, 1)[0].replace(/^【/, '').slice(0, 42);
    for (let j = 0; j + 1 < bounds.length; j++) {
      const from = bounds[j], to = bounds[j + 1];
      const body = rows.slice(from, to);
      if (body.every(line => meta.test(line))) continue;
      const text = body.join('');
      const child = from !== start;
      units.push({
        start: from, end: to, text,
        title: child ? label : title,
        prefix: child && label ? '【' + label + '】\n' : '',
        // 同じ親の別の決まりを重複として落とさない。
        key: child || !name ? text.trim() : name,
        heading: child ? body[0].slice(0, 42) : title,
      });
    }
  }
  return units;
}

function terms(normalized) {
  const result = new Set();
  // 日付、項番、「作り」「教え」などの活用の断片では拾わない。動作は expand で拾う。
  const text = normalized.replace(/\b\d+(?:[-/:]\d+)+\b/g, ' ');
  for (const word of text.match(/[a-z0-9]+|[ァ-ヶー]+|[\p{Script=Han}々]+/gu) || []) {
    if (/^[a-z0-9ァ-ヶー]/.test(word)) {
      if (!/^(?:ー|\d{1,2}|[a-z])$/.test(word)) result.add(word);
      continue;
    }
    const chars = [...word];
    for (let i = 1; i < chars.length; i++) result.add(chars[i - 1] + chars[i]);
  }
  return result;
}

function rank(prompt, rows) {
  const normalized = prompt.normalize('NFKC').toLowerCase().trim();
  if (/^(?:はい|うん|了解(?:です|しました)?|承知しました|わかりました|ありがとう(?:ございました|ございます)?|ok(?:です)?|助かります|承知(?:です)?)[!。\s]*$/.test(normalized)) return [];
  const extra = expand(normalized);
  const query = terms(normalized);
  for (const time of ['今日', '明日', '昨日', '来週', '今週', '先週', '曜日']) query.delete(time);
  if (!query.size && !extra.size) return [];
  const frequency = new Map();
  const blocks = selectionUnits(rows);
  for (const block of blocks) {
    const text = (block.prefix + block.text).normalize('NFKC').toLowerCase();
    const words = terms(text);
    const hits = new Set([...words].filter(term => query.has(term)));
    // 展開語を再び2文字にすると「会議URL」から単なる「URL」まで拾ってしまう。
    for (const term of extra) {
      if (/^[a-z0-9]+$/.test(term) ? words.has(term) : text.includes(term)) hits.add(term);
    }
    block.hits = hits;
    for (const term of hits) frequency.set(term, (frequency.get(term) || 0) + 1);
  }
  for (const block of blocks) {
    const heading = block.heading.normalize('NFKC').toLowerCase();
    let score = 0;
    for (const term of block.hits) {
      const idf = 2.5 + Math.log((blocks.length + 1) / (frequency.get(term) + 1));
      score += idf * (heading.includes(term) ? 2.3 : 1) * (extra.has(term) ? 1.5 : 1);
    }
    block.score = score / (1 + 0.4 * block.text.length / (block.text.length + 500));
  }
  blocks.sort((a, b) => b.score - a.score || a.start - b.start);
  // 少数の規則だけがある環境でも、固有語の本文一致は長さの補正で落とさない。
  const floor = Math.min(5, (2.5 + Math.log((blocks.length + 1) / 2)) / 1.4);
  const seen = new Set();
  return blocks.filter(block => {
    if (block.score < floor || seen.has(block.key)) return false;
    seen.add(block.key);
    return true;
  });
}

export function claudeEntryContext({ prompt, scheduledWake } = {}, home = process.env.ORGIAST_HOME || os.homedir()) {
  if (scheduledWake || typeof prompt !== 'string' || !isHumanEntry({ type: 'user', message: { content: prompt } })) return '';
  const file = path.resolve(home, '.claude', 'CLAUDE.md');
  if (!fs.existsSync(file)) return '';
  let parts;
  try { parts = readClaudeMdParts(file); }
  catch { return '決まりの参照先を検証できない。CLAUDE.md の復元が必要'; }
  if (!parts.generation) return '';
  const matches = rank(prompt, lines(parts.source));
  let context = header, references = '';
  let count = 0;
  for (const { text, title, start, end, prefix, score } of matches) {
    // 約4500字までは弱い一致も拾う。強い一致と長文の参照には残りの枠を使う。
    if (context.length >= target && score < matches[0].score * 0.5) break;
    if (context.length + references.length + 1 + prefix.length + text.length <= limit) {
      context += '\n' + prefix + text;
      continue;
    }
    if (count === 5) continue;
    const first = parts.map[start], last = parts.map[end - 1];
    const label = title.trim() || '冒頭';
    const ref = `\n- ${label}（${path.join(parts.dir, first.file)}:${first.line}-${last.line}）答える前にこの範囲を Read する`;
    if (context.length + references.length + ref.length <= limit) {
      references += ref;
      count++;
    }
  }
  return context === header && !references ? '' : context + references;
}

if (isEntry(import.meta.url)) {
  try {
    const context = claudeEntryContext(JSON.parse(await readStdinWithTimeout()));
    if (context) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context } }));
  } catch { /* hook は fail-open。 */ }
}
