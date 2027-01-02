/**
 * public-text-check.mjs
 * 公開リポジトリ向けテキストの機密情報検査。
 * 新APIのみ:
 *   checkPublicText(text, { names: [...] }) → { text, hits: [{ kind, match, index }] }
 *   loadNames(repoRoot) → string[]
 *
 * CLI: node tools/public-text-check.mjs <ファイルかフォルダ>...
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
let romajiNamesCache = null;

// ── 置き換え ──
// \b は CJK 文字では機能しないため、日本語パターンには使わない
const REPLACEMENTS = [
  { pattern: /野村\s*功勇/g, replacement: '代表' },
  { pattern: /金功勇/g, replacement: '代表' },
  { pattern: /金\s*功勇/g, replacement: '代表' },
  { pattern: /金さん/g, replacement: '代表' },
  { pattern: /kim\s*さん/gi, replacement: '代表' },
  { pattern: /Kim\s*さん/g, replacement: '代表' },
  // 代表の名前のカタカナ表記
  { pattern: /キム・コンヨン/g, replacement: '代表' },
  { pattern: /キム\s*コンヨン/g, replacement: '代表' },
  { pattern: /キムコンヨン/g, replacement: '代表' },
  { pattern: /コンヨン/g, replacement: '代表' },
];

// ── 許容するパターン ──
// 注意: isAllowed は match 全体がパターンに合致するかで判定する。
// 部分一致による誤検出を避けるため、パターンは ^...$ で完全一致させる。
const ALLOWED_PATTERNS = [
  /^オージャスト$/,
  /^Orgiast$/i,
  /^orgiast\.jp$/i,
  /^github\.com\/kimkon1011\/orgiast-claude-rules/, // URL全体に含まれる
  /^\bClaude\b$/,
  /^\bCodex\b$/,
  /^\bGemini\b$/,
  /^\bChatGPT\b$/,
  /^\bGrok\b$/,
  /^\bBeeper\b$/,
  /^\bTelegram\b$/,
  /^\bGoogle\b$/,
  /^\bDiscord\b$/,
  /^\bLINE\b$/,
  /^\bMessenger\b$/,
  /^\bWhatsApp\b$/,
  /^\bMeta\s*Muse\b$/,
  /^R-\d{3,4}$/,
  /^\d{3}$/, // PC番号 (000, 011 etc.) — マッチ全体が3桁の数字のみ
];

// ── 検出パターン（新API用） ──
const PUBLIC_PATTERNS = [
  {
    kind: 'email',
    pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
  },
  {
    kind: 'phone',
    // 0始まり・ハイフン区切り2〜4桁-2〜4桁-3〜4桁、または0始まり10〜11桁連続、または+81
    pattern: /(?:0\d{1,4}-\d{2,4}-\d{3,4}|0\d{9,10}|\+81[-\s]?\d{1,4}[-\s]?\d{1,4}[-\s]?\d{4})(?!\s*年|\s*月|\s*日|\s*時|\s*分)/g,
  },
  {
    kind: 'private_url',
    pattern: /(?:docs|drive|script)\.google\.com\/(?:spreadsheets\/d\/|document\/d\/|presentation\/d\/|forms\/d\/|file\/d\/|drive\/folders\/|d\/)?[a-zA-Z0-9_-]{20,}/g,
  },
  {
    kind: 'long_number',
    pattern: /\b\d{10,}\b/g,
  },
  {
    kind: 'opaque_id',
    pattern: /\b[a-zA-Z0-9_-]{25,60}\b/g,
  },
  {
    kind: 'address',
    pattern: /〒\d{3}[─—\-]\d{4}|\b\d{3}[─—\-]\d{4}\b/g,
  },
  {
    // 建物名＋部屋番号（例: 〇〇ハイツ301）は住所として止める
    kind: 'address',
    pattern: /[\u4E00-\u9FFF\u30A0-\u30FF]{1,10}(?:ハイツ|マンション|コーポ|レジデンス|ハウス|荘)\s*\d{2,4}/g,
  },
  {
    kind: 'company',
    // 会社の形: 「株式会社」「有限会社」「合同会社」「（株）」「(株)」の語が文中にある時だけ。
    // 単独の「合」「会」などの1字には当てない（{2,20} で最低2字必要）。
    pattern: /(?:株式会社|有限会社|合同会社|（株）|\(株\))\s*[^\s。、\n]{2,20}|[^\s。、\n]{2,20}\s*(?:株式会社|有限会社|合同会社|（株）|\(株\))/g,
  },
];

// ── 一般語として除外する敬称前の語 ──
const EXCLUDED_HONORIFICS = new Set([
  '代表', 'お客様', 'お客', '担当者様', '担当者', '皆様', '皆さん',
  '相手', 'ご担当者様', 'ご担当者', '各位', '関係者様', '関係者',
  'スタッフ', 'スタッフ様', 'スタッフさん',
  // 一般語・複合語として除外（「様」の前に2字以上）
  '担当様', '先方様', '相手様', '会社様', '技術会社様', '業者様',
  'みなさん', 'お疲れ様', 'お疲れさま',
  // 「様」が語の一部の複合語（「全仕様」「人間と同様」のように末尾一致で除外される）
  '仕様', '同様', '模様', '多様', '異様', '各様',
]);

function nameList(value) {
  return Array.isArray(value) && value.every(n => typeof n === 'string' && n.trim());
}

// ── 新API: 人名を config JSON から読み込む ──
// 読むのは config/staff-locations.json の people[].names と
// config/internal-senders.json の lineDisplayNames だけ。
export function loadNames(repoRoot, { strict = false, privateNames } = {}) {
  const names = new Set();
  const configDir = path.join(repoRoot, 'config');
  if (!strict && !fs.existsSync(configDir)) return [];

  // 1. staff-locations.json → people[].names
  const staffPath = path.join(configDir, 'staff-locations.json');
  if (strict || fs.existsSync(staffPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(staffPath, 'utf-8'));
      if (strict && (!Array.isArray(data.people) || !data.people.every(p => nameList(p.names)))) throw Error('staff');
      if (data.people && Array.isArray(data.people)) {
        for (const person of data.people) {
          if (Array.isArray(person.names)) {
            for (const n of person.names) {
              if (typeof n === 'string' && n.length > 0) {
                addName(n, names);
              }
            }
          }
        }
      }
    } catch (error) {
      if (strict) throw error;
      // 読めないファイルは飛ばす
    }
  }

  // 2. internal-senders.json → lineDisplayNames
  const sendersPath = path.join(configDir, 'internal-senders.json');
  if (strict || fs.existsSync(sendersPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(sendersPath, 'utf-8'));
      if (strict && !nameList(data.lineDisplayNames)) throw Error('senders');
      if (Array.isArray(data.lineDisplayNames)) {
        for (const n of data.lineDisplayNames) {
          if (typeof n === 'string' && n.length > 0) {
            addName(n, names);
          }
        }
      }
    } catch (error) {
      if (strict) throw error;
      // 読めないファイルは飛ばす
    }
  }

  // 3. 公開しない名前の一覧（リポジトリの外。名簿から名前を抜いたあとも検査が効くように）
  for (const n of (privateNames ?? readPrivateNames()).names) addName(n, names);

  return [...names];
}

// 公開リポジトリに置かない名前の一覧を読む。
// 既定: ~/.claude/private/public-text-names.json（{ "names": [漢字・かなの名前], "romaji": [ローマ字名] }）
// 環境変数 PUBLIC_TEXT_PRIVATE_NAMES でファイルを差し替えられる。無ければ空。
export function readPrivateNames({ strict = false, home = os.homedir() } = {}) {
  const file = process.env.PUBLIC_TEXT_PRIVATE_NAMES
    || path.join(home, '.claude', 'private', 'public-text-names.json');
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (strict && (!nameList(data.names) || (data.romaji !== undefined && !nameList(data.romaji)))) throw Error('names');
    const pick = (a) => (Array.isArray(a) ? a.filter(x => typeof x === 'string' && x.trim()) : []);
    return { names: pick(data.names), romaji: pick(data.romaji).map(x => x.trim().toLowerCase()) };
  } catch (error) {
    if (strict) throw error;
    return { names: [], romaji: [] };
  }
}

// 閲覧ページへの転用では、一部の名簿だけで検査を続けない。キャッシュも使わない。
export function loadRequiredNames(repoRoot, home) {
  const options = { strict: true, privateNames: readPrivateNames({ strict: true, home }) };
  return { names: loadNames(repoRoot, options), romajiNames: loadRomajiNames(repoRoot, options) };
}

function addName(str, set) {
  // 全角・半角の括弧より後ろは捨てる（「山田花子（LINE hanako）」→「山田花子」）
  const stripped = str.replace(/[（(][^）)]*[）)]/g, '').trim();
  if (stripped.length > 0) addNameImpl(stripped, set);
  // 元の文字列も追加（括弧がない場合など）
  const trimmed = str.trim();
  if (trimmed !== stripped && trimmed.length > 0) addNameImpl(trimmed, set);
}

function addNameImpl(name, set) {
  if (name.length < 2) return;
  // ASCII だけの語は捨てる
  if (/^[a-zA-Z0-9\s_.@+-]+$/.test(name)) return;
  // 次の語は名前として扱わない
  const excluded = new Set(['ふわ', 'グロボ', '代表', '金さん']);
  if (excluded.has(name)) return;
  // 一般名詞・役割名の除外
  if (/^(?:カフェ|大阪|東京|埼玉|倉庫|オージャスト|Orgiast|株式会社|有限会社|合同会社|スタッフ|担当者|お客様|皆様|東邦鋼業|東邦鋼業の社員|カフェのスタッフ|カフェスタッフ)$/i.test(name)) return;

  set.add(name);
  // 空白を取り除いた形も加える
  const noSpace = name.replace(/\s+/g, '');
  if (noSpace !== name && noSpace.length >= 2) {
    set.add(noSpace);
  }
  // 漢字3〜4文字の氏名は、名字だけ（先頭2文字）の書き方も止める（例「佐藤に確認」）。
  // 2026-12-26 一般化の監査で、氏名は止まるのに名字だけが残る漏れが見つかったため。
  const surnameExcluded = new Set(['東邦']); // 自社グループ名
  if (/^[\u4E00-\u9FFF]{3,4}$/.test(noSpace)) {
    const surname = noSpace.slice(0, 2);
    if (!surnameExcluded.has(surname)) set.add(surname);
  }
}

// ── ローマ字名（社内アドレスの@の前）を config JSON から読み込む ──
// config/ の直下の *.json をすべて文字列として読み、
// `<英字で始まる3文字以上の英数字・.・_・->@orgiast.jp` の@の前を集める（重複なし）。
// 次の役割用・代表用の語は除く: kim, info, saiyo, keiri, keiri2, seisaku-team, eigyou, support, admin, noreply, no-reply
export function loadRomajiNames(repoRoot, { strict = false, privateNames } = {}) {
  const names = new Set();
  const configDir = path.join(repoRoot, 'config');
  if (!strict && !fs.existsSync(configDir)) return [];

  const excluded = new Set(['kim', 'info', 'saiyo', 'keiri', 'keiri2', 'seisaku-team', 'eigyou', 'support', 'admin', 'noreply', 'no-reply']);
  const emailPattern = /([a-zA-Z][a-zA-Z0-9._-]{2,})@orgiast\.jp/g;

  let entries;
  try {
    entries = fs.readdirSync(configDir);
  } catch (error) {
    if (strict) throw error;
    return [];
  }

  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    const filePath = path.join(configDir, entry);
    let content;
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch (error) {
      if (strict) throw error;
      continue;
    }
    emailPattern.lastIndex = 0;
    let m;
    while ((m = emailPattern.exec(content)) !== null) {
      const local = m[1].toLowerCase();
      if (!excluded.has(local)) {
        names.add(local);
      }
    }
  }

  // 名簿の英字表記（例「Taro Yamada」「Yamada.T」）の4文字以上の語もローマ字名にする
  try {
    const staff = JSON.parse(fs.readFileSync(path.join(configDir, 'staff-locations.json'), 'utf-8'));
    for (const p of staff.people || []) {
      for (const n of p.names || []) {
        if (typeof n !== 'string' || !/^[\x20-\x7E]+$/.test(n)) continue;
        for (const w of n.toLowerCase().split(/[^a-z]+/)) if (w.length >= 4 && !excluded.has(w)) names.add(w);
      }
    }
  } catch (error) {
    if (strict) throw error;
    // 読めなければ飛ばす
  }

  // 公開しない名前の一覧のローマ字名
  for (const r of (privateNames ?? readPrivateNames()).romaji) if (!excluded.has(r)) names.add(r);

  return [...names];
}

// ── 新API: 公開テキスト検査 ──
// checkPublicText(text, { names = [], romajiNames })
//   → { text: 置き換え後の文字列, hits: [{ kind, match, index }] }
//   置き換えたものは hits に入れない。
//   names: loadNames で取得した人名配列
//   romajiNames: loadRomajiNames で取得したローマ字名配列。
//     渡されなかったときは、モジュールのあるリポジトリの config から自動読込（1回キャッシュ）。
export function checkPublicText(text, { names = [], romajiNames } = {}) {
  // romajiNames が渡されなかったら自動読込
  if (romajiNames === undefined) {
    romajiNames = romajiNamesCache ?? (romajiNamesCache = loadRomajiNames(REPO_ROOT));
  }
  // 1. 置き換えを先に適用
  let replacedText = text;
  for (const r of REPLACEMENTS) {
    replacedText = replacedText.replace(r.pattern, r.replacement);
  }

  const hits = [];
  const emailRanges = [];
  const lines = replacedText.split('\n');

  // 2. パターン検査
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];

    for (const p of PUBLIC_PATTERNS) {
      p.pattern.lastIndex = 0;
      let m;
      while ((m = p.pattern.exec(line)) !== null) {
        const match = m[0];

        // 許容パターンに合致するか
        if (isAllowed(match, line)) continue;

        // opaque_id は英字と数字の両方を含む必要がある
        if (p.kind === 'opaque_id') {
          if (!/[a-zA-Z]/.test(match) || !/[0-9]/.test(match)) continue;
        }

        // long_number と opaque_id の重複防止
        if (p.kind === 'opaque_id' && /^\d{10,}$/.test(match)) continue;

        // phone: 日付・時刻・連番（2025〜2027 で始まる 8 桁以上）は除外
        if (p.kind === 'phone') {
          if (/^20[25-7]\d{4,}/.test(match)) continue;
        }

        // company: 自社名（オージャスト）を含むものは許す
        if (p.kind === 'company') {
          if (/オージャスト|Orgiast/i.test(match)) continue;
        }

        const idx = m.index + (lineIdx > 0 ? lines.slice(0, lineIdx).join('\n').length + 1 : 0);
        hits.push({
          kind: p.kind,
          match: match.length > 50 ? match.slice(0, 50) + '...' : match,
          index: idx,
        });
        if (p.kind === 'email') {
          emailRanges.push({ start: idx, end: idx + match.length - 1 });
        }
      }
    }

    // url_unlisted: 許可リストにないURL
    const urlPattern = /https?:\/\/[^\s<>"']+/g;
    urlPattern.lastIndex = 0;
    let um;
    while ((um = urlPattern.exec(line)) !== null) {
      const url = um[0];
      if (isUrlAllowed(url)) continue;
      hits.push({
        kind: 'url_unlisted',
        match: url.length > 50 ? url.slice(0, 50) + '...' : url,
        index: um.index + (lineIdx > 0 ? lines.slice(0, lineIdx).join('\n').length + 1 : 0),
      });
    }

    // url_unlisted: 許可リストにない裸のドメイン（プロトコルなし）
    // 裸のドメイン（プロトコルなし）。(?<![/@\w.]) でURL内やメール・サブドメイン内のマッチを防止
    const bareDomainPattern = /(?<![/@\w.])(?:[\w-]+\.)+(?:co\.jp|or\.jp|ne\.jp|jp|com|net|app)\b/gi;
    bareDomainPattern.lastIndex = 0;
    let bm;
    while ((bm = bareDomainPattern.exec(line)) !== null) {
      const domain = bm[0].toLowerCase();
      if (isBareDomainAllowed(domain)) continue;
      hits.push({
        kind: 'url_unlisted',
        match: domain.length > 50 ? domain.slice(0, 50) + '...' : domain,
        index: bm.index + (lineIdx > 0 ? lines.slice(0, lineIdx).join('\n').length + 1 : 0),
      });
    }

    // address: 都道府県＋市区町村の並び
    const addrPattern = /(?:北海道|東京都|(?:大阪|京都|神奈川|埼玉|千葉|兵庫|愛知|広島|福岡|宮城)府|青森県|岩手県|宮城県|秋田県|山形県|福島県|茨城県|栃木県|群馬県|埼玉県|千葉県|東京都|神奈川県|新潟県|富山県|石川県|福井県|山梨県|長野県|岐阜県|静岡県|愛知県|三重県|滋賀県|京都府|大阪府|兵庫県|奈良県|和歌山県|鳥取県|島根県|岡山県|広島県|山口県|徳島県|香川県|愛媛県|高知県|福岡県|佐賀県|長崎県|熊本県|大分県|宮崎県|鹿児島県|沖縄県)\s*(?:[^\s。、\n]{2,}(?:市|区|町|村))/g;
    addrPattern.lastIndex = 0;
    let am;
    while ((am = addrPattern.exec(line)) !== null) {
      const match = am[0];
      if (isAllowed(match, line)) continue;
      const alreadyExists = hits.some(h => h.kind === 'address' && h.match === match);
      if (alreadyExists) continue;
      hits.push({
        kind: 'address',
        match: match.length > 50 ? match.slice(0, 50) + '...' : match,
        index: am.index + (lineIdx > 0 ? lines.slice(0, lineIdx).join('\n').length + 1 : 0),
      });
    }
  }

  // 3. 敬称（honorific）の検査
  // 様/御中/さん/氏/先生/殿 の前に漢字・カタカナ・ひらがな・英字が2文字以上続く語があれば当てる
  // ただし「様式」「様子」「様々」「様相」のように「様」の後ろに文字が続いて別の語になるものは当てない
  // 末尾の制約（空白・句読点・行末）は外し、文中の「山田商事様の」「SNT様と」も当てる
  // 名前に使える文字は漢字・カタカナ（・は除く）・ひらがな・英数字のみ
  const honorificPattern = /([\u4E00-\u9FFF\uF900-\uFAFF\u30A0-\u30FA\u30FC-\u30FF\u3040-\u309Fa-zA-Z0-9]{2,}?)(様|御中|さん|氏|先生|殿)(?!式|子|々|相)/g;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    honorificPattern.lastIndex = 0;
    let m;
    while ((m = honorificPattern.exec(line)) !== null) {
      const name = m[1];
      const suffix = m[2];
      // 漢字・カタカナ・ひらがな・英字を最低1文字含む（記号・数字だけの語は除外）
      if (!/[\u3000-\u9FFF\uF900-\uFAFF\u30A0-\u30FF\u3040-\u309Fa-zA-Z]/.test(name)) continue;
      if (name.length < 2) continue;
      // 一般語の除外（完全一致または末尾一致）
      const fullMatch = name + suffix;
      if (EXCLUDED_HONORIFICS.has(fullMatch)) continue;
      // 「をお客様」→末尾が「お客様」なら除外
      if ([...EXCLUDED_HONORIFICS].some(e => fullMatch.endsWith(e) && fullMatch !== e)) continue;
      const match = m[0];
      if (isAllowed(match, line)) continue;
      hits.push({
        kind: 'honorific',
        match: match.length > 50 ? match.slice(0, 50) + '...' : match,
        index: m.index + (lineIdx > 0 ? lines.slice(0, lineIdx).join('\n').length + 1 : 0),
      });
    }
  }

  // 4. 人名（person）の検査
  if (names.length > 0) {
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      for (const name of names) {
        if (name.length < 2) continue;
        // 一般名詞の除外
        if (/^(?:カフェ|大阪|東京|埼玉|倉庫|代表|オージャスト|Orgiast|株式会社|有限会社|合同会社|スタッフ|担当者|お客様|皆様)$/i.test(name)) continue;

        const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const nameRegex = new RegExp(escapedName, 'g');
        let m;
        while ((m = nameRegex.exec(line)) !== null) {
          if (m[0] === '代表') continue;
          if (isAllowed(m[0], line)) continue;
          // 既に honorific で検出済みか
          const alreadyExists = hits.some(h => h.kind === 'honorific' && h.match.includes(m[0]));
          if (alreadyExists) continue;
          hits.push({
            kind: 'person',
            match: m[0],
            index: m.index + (lineIdx > 0 ? lines.slice(0, lineIdx).join('\n').length + 1 : 0),
          });
        }
      }
    }
  }

  // 5. ローマ字名（person）の検査 — 社内アドレスの@の前の語
  if (romajiNames.length > 0) {
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      for (const rn of romajiNames) {
        if (rn.length < 2) continue;
        const escaped = rn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rnRegex = new RegExp(escaped, 'gi');
        let m;
        while ((m = rnRegex.exec(line)) !== null) {
          const matchStr = m[0];
          // 置き換え後の「代表」は飛ばす
          if (matchStr === '代表') continue;
          if (isAllowed(matchStr, line)) continue;

          // 前後が英字でないこと（大文字小文字区別しない）
          const before = line[m.index - 1];
          const after = line[m.index + matchStr.length];
          if (before && /[a-zA-Z]/.test(before)) continue;
          if (after && /[a-zA-Z]/.test(after)) continue;

          // メールアドレスの範囲（email hit）と重なる位置は飛ばす
          const pos = m.index + (lineIdx > 0 ? lines.slice(0, lineIdx).join('\n').length + 1 : 0);
          const inEmail = emailRanges.some(r => pos >= r.start && pos <= r.end);
          if (inEmail) continue;

          hits.push({
            kind: 'person',
            match: matchStr,
            index: pos,
          });
        }
      }
    }
  }

  // 5. 口座番号: 「口座」「普通」「当座」の語と同じ行にある7桁の数字だけ
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (/口座|普通|当座/.test(line)) {
      const acctPattern = /\b\d{7}\b/g;
      let m;
      while ((m = acctPattern.exec(line)) !== null) {
        // 日付（2025〜2027 で始まる 8 桁の一部としての 7 桁）は除外
        if (/^20[25-7]\d{4}$/.test(m[0])) continue;
        hits.push({
          kind: 'bank_account',
          match: m[0],
          index: m.index + (lineIdx > 0 ? lines.slice(0, lineIdx).join('\n').length + 1 : 0),
        });
      }
    }
  }

  return { text: replacedText, hits };
}

function isAllowed(match, line) {
  // 完全一致パターン: match 全体が許容パターンに合致するか
  for (const ap of ALLOWED_PATTERNS) {
    if (ap.test(match)) return true;
  }
  // 特定のURLを含む文字列は許容
  if (match.includes('github.com/kimkon1011/orgiast-claude-rules')) return true;
  return false;
}

// ── URL許可リスト（url_unlisted 用） ──
const ALLOWED_URL_HOSTS = new Set([
  'localhost', '127.0.0.1',
  'googleapis.com', 'developers.google.com', 'console.developers.google.com',
  'admin.google.com', 'aistudio.google.com', 'console.cloud.google.com',
  'code.claude.com', 'docs.anthropic.com', 'claude.ai',
  'developers.beeper.com',
  'registry.npmjs.org', 'npmjs.com', 'pypi.org', 'qiita.com',
  'api.openai.com', 'platform.openai.com',
  'console.neon.tech',
]);

function isHostAllowed(hostname) {
  if (ALLOWED_URL_HOSTS.has(hostname)) return true;
  for (const allowed of ALLOWED_URL_HOSTS) {
    if (hostname.endsWith('.' + allowed)) return true;
  }
  return false;
}

function hasPlaceholderId(pathname) {
  // URLエンコード（%3C → < など）を戻してから検査
  const decoded = decodeURIComponent(pathname);
  // Google Docs系のパスからID部分を抽出
  const idMatch = decoded.match(
    /\/(?:spreadsheets\/d\/|document\/d\/|presentation\/d\/|forms\/d\/|file\/d\/|drive\/folders\/|d\/)([^/?#]+)/
  );
  if (idMatch) {
    const id = idMatch[1];
    // 置き換え記号（<…> / {…} / ... / …）なら許す
    return /^<.+>$/.test(id) || /^\{.+\}$/.test(id) || /^\.\.\.$/.test(id) || /^…$/.test(id);
  }
  // IDを含まないパス（ルートや /edit など）は許す
  return true;
}

function isUrlAllowed(url) {
  try {
    const u = new URL(url);
    const hostname = u.hostname.toLowerCase();
    const pathname = u.pathname;

    // 基本許可ホスト（完全一致かサブドメイン）
    if (isHostAllowed(hostname)) return true;

    // github.com/kimkon1011/orgiast-claude-rules のみ許可
    if ((hostname === 'github.com' || hostname.endsWith('.github.com')) &&
        pathname.startsWith('/kimkon1011/orgiast-claude-rules')) {
      return true;
    }
    // raw.githubusercontent.com/kimkon1011/orgiast-claude-rules のみ許可
    if ((hostname === 'raw.githubusercontent.com' || hostname.endsWith('.raw.githubusercontent.com')) &&
        pathname.startsWith('/kimkon1011/orgiast-claude-rules')) {
      return true;
    }

    // discord.com はルートか /developers のみ許可
    if ((hostname === 'discord.com' || hostname.endsWith('.discord.com')) &&
        (pathname === '/' || pathname === '' || pathname.startsWith('/developers'))) {
      return true;
    }

    // Google Docs系はプレースホルダIDのときだけ許可
    if (['docs.google.com', 'drive.google.com', 'script.google.com', 'sheets.google.com'].includes(hostname) ||
        hostname.endsWith('.docs.google.com') || hostname.endsWith('.drive.google.com') ||
        hostname.endsWith('.script.google.com') || hostname.endsWith('.sheets.google.com')) {
      return hasPlaceholderId(pathname);
    }

    return false;
  } catch {
    return false;
  }
}

function isBareDomainAllowed(domain) {
  const hostname = domain.toLowerCase();
  // 基本許可ホスト
  if (isHostAllowed(hostname)) return true;
  // Google Docs系の裸ドメインはパスがないので許す
  if (['docs.google.com', 'drive.google.com', 'script.google.com', 'sheets.google.com'].includes(hostname)) {
    return true;
  }
  // よくある公開ドメイン
  if (['github.com', 'raw.githubusercontent.com', 'discord.com', 'npmjs.com', 'pypi.org', 'qiita.com'].includes(hostname)) {
    return true;
  }
  return false;
}

// ── CLI ──
function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    process.stderr.write('Usage: node tools/public-text-check.mjs <file_or_dir>...\n');
    process.exit(1);
  }

  // 位置引数でファイル/フォルダを指定
  const allHits = [];
  const names = loadNames(REPO_ROOT);

  for (const arg of args) {
    const resolvedPath = path.resolve(arg);
    if (!fs.existsSync(resolvedPath)) {
      process.stderr.write(`File not found: ${arg}\n`);
      continue;
    }

    const stat = fs.statSync(resolvedPath);
    if (stat.isDirectory()) {
      scanDirectory(resolvedPath, resolvedPath, allHits, names);
    } else {
      const parentDir = path.dirname(resolvedPath);
      scanFile(parentDir, resolvedPath, allHits, names);
    }
  }

  // 結果を出力（match の文字列は出さない）
  const output = allHits.map(h => ({
    kind: h.kind,
    file: h.relativeFile,
    line: h.line,
  }));

  process.stdout.write(JSON.stringify(output, null, 2) + '\n');
  process.exit(allHits.length > 0 ? 1 : 0);
}

function scanDirectory(rootDir, dirPath, allHits, names) {
  let entries;
  try {
    entries = fs.readdirSync(dirPath);
  } catch {
    return;
  }
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        if (entry === 'node_modules' || entry === '.git') continue;
        scanDirectory(rootDir, fullPath, allHits, names);
      } else if (stat.isFile() && /\.(md|txt|json|yml|yaml|mjs|js|ts)$/i.test(entry)) {
        scanFile(rootDir, fullPath, allHits, names);
      }
    } catch {
      // 権限エラーなどは飛ばす
    }
  }
}

function scanFile(rootDir, filePath, allHits, names) {
  let content;
  try {
    content = fs.readFileSync(filePath, 'utf-8');
  } catch {
    return;
  }

  const result = checkPublicText(content, { names });
  const relativeFile = path.relative(rootDir, filePath);

  for (const hit of result.hits) {
    const lineNum = findLineNumber(content, hit.index);
    allHits.push({
      kind: hit.kind,
      relativeFile,
      line: lineNum,
    });
  }
}

function findLineNumber(text, index) {
  if (index <= 0) return 1;
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

if (process.argv[1] && (process.argv[1].endsWith('public-text-check.mjs') || process.argv[1].endsWith('public-text-check'))) {
  main();
}
