// 探す範囲を広げるためのカテゴリ別語彙表
// ask-self-search-check.mjs と delegation-prompt-check.mjs から共用

// 探す場所の標準リスト（kim 2026-11-30 t1211u）。共通ルール・委任文テンプレートと同文言
export const STANDARD_SEARCH_PLACES = [
  'Beeper全チャット（LINE・Messenger・Discord・WhatsAppなど全サービス、個人・グループすべて）',
  '全メールアカウント（kim@・seisaku-team@・saiyo@ほか、この組織で使う各Gmail）',
  'Google Drive',
  'freee',
  '過去の会話',
  'gb-reports',
  '案件フォルダ',
  '追いかけ台帳',
  '会議記録',
  'マッチングサイト',
  '案件一覧マスター',
];

// Beeper全チャットを探したと読める語（Beeper経由の各サービス名を含む）
export const BEEPER_PLACE_RE = /beeper|ビーパー/i;

// 用途カテゴリ
export const USAGE_TERMS = [
  'wi-fi', 'wifi', 'wi_fi', 'ネット', 'ネットワーク',
  '光', '回線', 'インターネット', 'インターネット接続',
  '通信', 'プロバイダ', 'プロバイダー',
  '電話', '固定電話', '携帯', 'モバイル',
  'ルーター', 'ルータ', 'モデム', 'ONU',
  '工事', '開通', '申込', '申し込み', '契約',
  '料金', 'プラン', '速度',
];

// 主要事業者名
export const PROVIDER_TERMS = [
  '楽天ひかり', '楽天光', '楽天モバイル', 'Rakuten Hikari', 'Rakuten',
  'NTT', 'NTT西日本', 'NTT東日本', 'NTT東', 'NTT西',
  'フレッツ', 'フレッツ光',
  'ソフトバンク', 'SoftBank', 'ソフトバンク光',
  'au', 'auひかり', 'au光', 'KDDI',
  'ドコモ', 'docomo', 'ドコモ光', 'docomo光',
  'ビッグローブ', 'BIGLOBE',
  'ニフティ', '@nifty', 'Nifty',
  'OCN', 'So-net', 'ソネット',
  'ぷらら', 'plala',
  'eonet', 'エネット',
  'ケイ・オプティコム', 'mineo',
  'J:COM', 'JCOM', 'jcom',
  'NURO', 'NURO光',
  '光回線', '光ファイバー',
];

// 表記ゆれ・英字パターン
export const VARIATION_TERMS = [
  // 楽天系
  '楽天ひかり', '楽天光', '楽天ヒカリ', 'Rakuten Hikari', 'Rakuten hikari', 'rakuten hikari',
  // NTT系
  'NTT', 'NTT西日本', 'NTT東日本', 'エヌ・ティ・ティ',
  // フレッツ系
  'フレッツ', 'flets', 'Flets', 'FLETS',
  // ソフトバンク系
  'ソフトバンク', 'SoftBank', 'softbank', 'ソフトバンク光',
  // au系
  'au', 'AU', 'エーユー', 'KDDI',
  // ドコモ系
  'ドコモ', 'docomo', 'DOCOMO',
  // 全角半角
  'Wi-Fi', 'WiFi', 'wi-fi', 'wifi', 'Wifi',
  // 略称
  'プロバイダ', 'プロバイダー', 'ISP',
];

// カテゴリ判定: 与えられた語群が各カテゴリに属するかを返す
export function categorizeTerms(terms) {
  const cats = { usage: false, provider: false, variation: false, place: false };
  if (!terms || !Array.isArray(terms)) return cats;
  for (const t of terms) {
    const lower = t.toLowerCase();
    if (USAGE_TERMS.some((u) => lower.includes(u.toLowerCase()))) cats.usage = true;
    if (PROVIDER_TERMS.some((p) => lower.includes(p.toLowerCase()))) cats.provider = true;
    if (VARIATION_TERMS.some((v) => lower.includes(v.toLowerCase()))) cats.variation = true;
  }
  return cats;
}

// カテゴリカウント: 2以上なら十分
export function countCategories(terms) {
  const cats = categorizeTerms(terms);
  return Object.values(cats).filter(Boolean).length;
}

// 主要事業者が1社だけか（firstSearchTerms の事業者判定用）
export function countProviderNames(terms) {
  if (!terms || !Array.isArray(terms)) return 0;
  const found = new Set();
  for (const t of terms) {
    const lower = t.toLowerCase();
    for (const p of PROVIDER_TERMS) {
      if (lower.includes(p.toLowerCase())) {
        // 親子関係の重複除去: NTT西日本 にマッチしたら NTT はカウントしない
        let parent = false;
        for (const existing of found) {
          if (lower.includes(existing.toLowerCase()) || existing.toLowerCase().includes(lower)) {
            parent = true;
            break;
          }
        }
        if (!parent) found.add(p);
      }
    }
  }
  return found.size;
}
