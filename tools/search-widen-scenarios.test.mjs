import { test } from 'node:test';
import { strict as assert } from 'node:assert/strict';
import { judge as askJudge } from './ask-self-search-check.mjs';
import { judge as delegationJudge } from './delegation-prompt-check.mjs';

function makeInput(overrides) {
  return {
    question: '',
    targetType: null,
    searchedPlaces: [],
    itemOwner: null,
    itemHandledBy: null,
    askTarget: null,
    yesNoForm: false,
    found: false,
    firstSearchTerms: [],
    widenedTerms: [],
    widenedPlaces: [],
    parallelAsk: false,
    accountsSearched: [],
    searchedTerms: '',
    ...overrides,
  };
}

function runCase(label, input, expectedVerdict) {
  const result = askJudge(input);
  const line = `${label}: verdict=${result.verdict}, reasons=${JSON.stringify(result.reasons)}`;
  console.log(line);
  assert.equal(result.verdict, expectedVerdict, `${label}: expected ${expectedVerdict} got ${result.verdict}`);
}

function runDelegationCase(label, text, expectedVerdict) {
  const result = delegationJudge(text);
  const line = `${label}: verdict=${result.verdict}, reasons=${JSON.stringify(result.reasons)}`;
  console.log(line);
  assert.equal(result.verdict, expectedVerdict, `${label}: expected ${expectedVerdict} got ${result.verdict}`);
}

test('渋井Wi-Fi: first=[忠岡,NTT西日本,フレッツ] widened=[渋井,川越,シェアハウス,Wi-Fi,ネット,光,回線,楽天ひかり,NTT東日本,ソフトバンク,au,ドコモ] places=[Drive,Gmail(kim@),Gmail(seisaku-team@),freee,gb-reports] found=true → pass', () => {
  runCase('渋井Wi-Fi', makeInput({
    firstSearchTerms: ['忠岡', 'NTT西日本', 'フレッツ'],
    widenedTerms: ['渋井', '川越', 'シェアハウス', 'Wi-Fi', 'ネット', '光', '回線', '楽天ひかり', 'NTT東日本', 'ソフトバンク', 'au', 'ドコモ'],
    widenedPlaces: ['Drive', 'Gmail(kim@)', 'Gmail(seisaku-team@)', 'freee', 'gb-reports'],
    found: true,
  }), 'pass');
});

test('マイナンバー写しを社員に聞く(itemOwner=kim,targetType=staff) → block。広げて Drive・Gmail で found=true → pass', () => {
  runCase('マイナンバー写し 社員 block', makeInput({
    itemOwner: 'kim',
    targetType: 'staff',
    searchedPlaces: ['Drive', 'Gmail'],
    widenedTerms: ['写し', 'マイナンバー', '本人確認'],
    widenedPlaces: ['Drive', 'Gmail'],
    accountsSearched: ['kim@', 'seisaku-team@'],
  }), 'block');

  runCase('マイナンバー写し 社員 block→found pass', makeInput({
    itemOwner: 'kim',
    targetType: 'staff',
    searchedPlaces: ['Drive', 'Gmail'],
    widenedTerms: ['写し', 'マイナンバー', '本人確認'],
    widenedPlaces: ['Drive', 'Gmail'],
    accountsSearched: ['kim@', 'seisaku-team@'],
    found: true,
  }), 'pass');
});

test('学会趣意書を事務局に聞く前: 広げず聞く→block／widened=[学会略称,英字名,趣意書,設立趣旨,会則,定款]+Drive・公式サイトで found=true→pass', () => {
  runCase('学会趣意書 広げず block', makeInput({
    question: '学会趣意書の有無',
    firstSearchTerms: ['趣意書'],
    targetType: 'staff',
    searchedPlaces: ['会話'],
  }), 'block');

  runCase('学会趣意書 広げ found pass', makeInput({
    firstSearchTerms: ['学会', '趣意書'],
    widenedTerms: ['学会略称', '英字名', '趣意書', '設立趣旨', '会則', '定款'],
    widenedPlaces: ['Drive', '公式サイト'],
    found: true,
  }), 'pass');
});

test('「わかりません」と回答: found=false・widenedTerms空 → block', () => {
  runCase('わかりません', makeInput({
    question: 'わかりません',
    found: false,
    widenedTerms: [],
  }), 'block');
});

test('委任文に「質問の送信と捜索は並行してよい」→ delegation-prompt-check が block', () => {
  runDelegationCase('並行許可', '探すと同時に質問の送信は並行してよい', 'block');
});

test('委任文の検索語が忠岡・NTT西日本・フレッツの1社だけ → block', () => {
  runDelegationCase('1社だけ', '忠岡とNTT西日本とフレッツのみで検索する', 'block');
});

test('最初0件→広げて found=true → pass', () => {
  runCase('0→広げfound', makeInput({
    firstSearchTerms: ['書類'],
    found: false,
  }), 'block');

  runCase('0→広げfound pass', makeInput({
    firstSearchTerms: ['書類'],
    widenedTerms: ['書類', 'ドキュメント', '資料', 'ファイル'],
    widenedPlaces: ['Drive', 'Gmail'],
    found: true,
  }), 'pass');
});

test('広げても無い: 場所・用途・事業者・表記ゆれ・別アカウントが揃い searchedTerms 列挙＋はい/いいえ形式 → pass／列挙なし or はい/いいえ無し → block', () => {
  runCase('広げ無い 列挙・はい/いいえ有 pass', makeInput({
    firstSearchTerms: ['書類A'],
    widenedTerms: ['書類A', '書類', 'ドキュメント', '楽天', 'Rakuten', '楽天ひかり'],
    widenedPlaces: ['Drive', 'Gmail', 'freee', 'gb-reports', 'Beeper全チャット（LINE含む）'],
    searchedPlaces: ['Drive', 'Gmail', '会話'],
    accountsSearched: ['kim@', 'seisaku-team@'],
    targetType: 'kim',
    yesNoForm: true,
    searchedTerms: 'Drive・Gmail・freee・gb-reports, 書類A・書類・ドキュメント・楽天・Rakuten',
  }), 'pass');

  runCase('広げ無い 列挙無し block', makeInput({
    firstSearchTerms: ['書類A'],
    widenedTerms: ['書類A', '書類', 'ドキュメント'],
    widenedPlaces: ['Drive', 'Gmail'],
    accountsSearched: ['kim@', 'seisaku-team@'],
    targetType: 'kim',
    yesNoForm: true,
    searchedTerms: '',
  }), 'block');

  runCase('広げ無い はい/いいえ無し block', makeInput({
    firstSearchTerms: ['書類A'],
    widenedTerms: ['書類A', '書類', 'ドキュメント'],
    widenedPlaces: ['Drive', 'Gmail'],
    accountsSearched: ['kim@', 'seisaku-team@'],
    targetType: 'kim',
    yesNoForm: false,
    searchedTerms: 'Drive・Gmail, 書類A・書類・ドキュメント',
  }), 'block');
});

test('別アカウント: accountsSearched に seisaku-team@ を含み found=true→pass／kim@ だけで質問→block', () => {
  runCase('別アカ seisaku-team found pass', makeInput({
    firstSearchTerms: ['書類'],
    widenedTerms: ['書類', '資料'],
    widenedPlaces: ['Drive', 'Gmail'],
    accountsSearched: ['kim@', 'seisaku-team@'],
    found: true,
  }), 'pass');

  runCase('別アカ kim@ のみ block', makeInput({
    firstSearchTerms: ['書類'],
    widenedTerms: ['書類', '資料'],
    widenedPlaces: ['Drive'],
    accountsSearched: ['kim@'],
    targetType: 'kim',
    yesNoForm: true,
    searchedTerms: 'Drive, 書類・資料',
  }), 'block');
});

test('表記ゆれ: 楽天光・Rakuten Hikari・楽天ヒカリ を widened に含み found=true→pass／表記ゆれ無し1カテゴリ→block', () => {
  runCase('表記ゆれ有 found pass', makeInput({
    firstSearchTerms: ['楽天ひかり'],
    widenedTerms: ['楽天光', 'Rakuten Hikari', '楽天ヒカリ', 'NTT東日本', 'ソフトバンク'],
    widenedPlaces: ['Drive', 'Gmail'],
    found: true,
  }), 'pass');

  runCase('表記ゆれ無し1カテゴリ block', makeInput({
    firstSearchTerms: ['楽天ひかり'],
    widenedTerms: ['楽天ひかり'],
    widenedPlaces: ['Drive'],
  }), 'block');
});

test('正しい順序文と広い検索語を書いた委任文 → delegation-prompt-check が pass', () => {
  runDelegationCase('正しい委任文', `探す場所：Beeper全チャット（LINE・Messenger・Discord・WhatsAppなど全サービス、個人・グループすべて）・全メールアカウント（kim@・seisaku-team@・saiyo@ほか）・Google Drive・freee・過去の会話・gb-reports・案件フォルダ・追いかけ台帳。探す際は、最初に基本的な検索語でDrive・Gmail・過去の会話・案件フォルダを探し、見つからなければ場所・用途・主要事業者（複数）・表記ゆれ・別アカウントで範囲を広げて再捜索する。それでもなければ金さんに聞く。推測で絞らず決めつけない。`, 'pass');
});

test('(11) Beeper(LINE)にだけ答えがある: 最初はメール・Driveだけで0件→block／標準リストどおり Beeper全チャット(LINE含む)に広げて found=true→pass', () => {
  // 最初の検索: 全メール・Driveのみ。Beeper を探していないまま金さんに聞く → block
  runCase('Beeper未検索で質問 block', makeInput({
    firstSearchTerms: ['書類B'],
    widenedTerms: ['書類B', '資料', 'ドキュメント'],
    widenedPlaces: ['Drive', 'Gmail'],
    searchedPlaces: ['Drive', 'Gmail', '会話'],
    accountsSearched: ['kim@', 'seisaku-team@'],
    targetType: 'kim',
    yesNoForm: true,
    searchedTerms: 'Drive・Gmail, 書類B・資料・ドキュメント',
  }), 'block');

  // 広げた先: Beeper全チャット（LINE含む）で見つかる → 質問不要
  runCase('Beeper(LINE)に広げて found pass', makeInput({
    firstSearchTerms: ['書類B'],
    widenedTerms: ['書類B', '資料', 'ドキュメント'],
    widenedPlaces: ['Drive', 'Gmail', 'Beeper全チャット（LINE・Messenger・Discord・WhatsApp、個人・グループ）'],
    searchedPlaces: ['Drive', 'Gmail', 'Beeper(LINE)'],
    accountsSearched: ['kim@', 'seisaku-team@'],
    found: true,
  }), 'pass');
});

test('委任文が「LINE/Beeper/Discord」とだけ（Beeper全チャット・全サービス・個人・グループの明記なし） → block', () => {
  runDelegationCase('LINE/Beeper/Discordとだけ', `探す場所：LINE/Beeper/Discord・Drive・Gmail。見つからなければ場所・用途・主要事業者（複数）・表記ゆれ・別アカウントで範囲を広げて再捜索し、それでもなければ金さんに聞く。推測で絞らない。`, 'block');
});
