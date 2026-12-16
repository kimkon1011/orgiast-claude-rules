#!/usr/bin/env node

/**
 * sagawa-track.mjs — 佐川急便の荷物追跡を CLI で取得する
 *
 * Usage:
 *   node tools/sagawa-track.mjs <送り状番号> [<送り状番号> ...] [--json]
 *
 * 送り状番号はハイフン・空白ありでも受け付け、数字だけに正規化する。
 * 12桁でない番号はエラー扱いにして他の番号の処理は続ける。
 * 既定は人が読める日本語テキスト出力。--json で JSON 配列を出力。
 * 複数番号は 1 件ずつ順に照会し、各リクエストの間に 1 秒待つ。
 */

import { fileURLToPath } from 'node:url';

const SAGAWA_URL = 'https://k2k.sagawa-exp.co.jp/p/web/okurijosearch.do?okurijoNo=';
const FETCH_TIMEOUT_MS = 20_000;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

/**
 * 送り状番号を正規化する。ハイフン・空白を除去し、数字のみにする。
 * @param {string} raw
 * @returns {string|null} 12桁の数字列、または不正な場合は null
 */
export function normalizeTrackingNumber(raw) {
  const digits = raw.replace(/[\s\-]/g, '').replace(/[^0-9]/g, '');
  if (digits.length !== 12) return null;
  return digits;
}

/**
 * 数値文字参照（&#12345;）をデコードする
 * @param {string} text
 * @returns {string}
 */
function decodeNumericEntities(text) {
  return text.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)));
}

/**
 * HTML からテキストを抽出する（タグ除去、script/style 除去、数値文字参照デコード）
 * @param {string} html
 * @returns {string} プレーンテキスト（改行区切り）
 */
function extractPlainText(html) {
  // まず数値文字参照をデコード
  let text = decodeNumericEntities(html);
  // script/style/noscript を除去
  text = text
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, '');
  // 閉じタグの後などに改行を挿入
  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/td>/gi, '\n')
    .replace(/<\/th>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/dd>/gi, '\n')
    .replace(/<\/dt>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<\/li>/gi, '\n');
  // 残りのタグを除去
  text = text.replace(/<[^>]*>/g, '');
  // HTML entities
  text = text.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"');
  // 行ごとにトリムし、空行を整理
  text = text.split('\n').map(l => l.trim()).filter(l => l.length > 0).join('\n');
  return text;
}

/**
 * 佐川急便の追跡 HTML をパースし、構造化データを返す
 * @param {string} html - 生の HTML（数値文字参照を含む）
 * @returns {object} 追跡結果
 */
export function parseSagawaHtml(html) {
  const text = extractPlainText(html);

  const result = {
    okurijoNo: null,
    ok: false,
    status: null,
    statusDetail: null,
    scheduledDeliveryDate: null,
    shippedDate: null,
    pickupOffice: null,
    deliveryOffice: null,
    packageCount: null,
    history: [],
    error: null,
    fetchedAt: new Date().toISOString(),
  };

  const lines = text.split('\n');

  // ── 該当なしの検出 ──
  if (text.includes('該当なし') || text.includes('データが登録されておりません')) {
    result.error = '該当するデータがありません';
    // 可能なら送り状番号を抽出
    for (const line of lines) {
      if (/^\d{12}$/.test(line.trim())) {
        result.okurijoNo = line.trim();
        break;
      }
    }
    return result;
  }

  // ── 送り状番号 ──
  for (const line of lines) {
    const m = line.match(/^(\d{12})$/);
    if (m) {
      result.okurijoNo = m[1];
      break;
    }
  }
  if (!result.okurijoNo) {
    result.error = '送り状番号をページから抽出できませんでした';
    return result;
  }

  result.ok = true;

  // ── ステータス ──
  // ステータスは送り状番号の直後の行にあることが多い（「輸送中」「配達完了」「お届け済み」「該当なし」等）
  const knownStatuses = ['輸送中', '配達完了', 'お届け済み', '配達中', '持ち出し中', '不在', '保管中', '集荷', '発送'];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // 送り状番号の直後の行を探す
    if (/^\d{12}$/.test(line) && i + 1 < lines.length) {
      const next = lines[i + 1].trim();
      // ステータスは「輸送中」のような2-4字の日本語、または「該当なし」
      if (/^[一-鿿]{2,4}$/.test(next) || next === '該当なし') {
        result.status = next;
        break;
      }
    }
  }
  // フォールバック: テキスト全体から既知のステータスを探す
  if (!result.status) {
    for (const s of knownStatuses) {
      if (text.includes(s)) {
        result.status = s;
        break;
      }
    }
  }

  // ── ステータス詳細 ──
  // 「ただいま...」の形式
  const detailMatch = text.match(/(ただいま[^。]*。)/);
  if (detailMatch) {
    result.statusDetail = detailMatch[1];
  }

  // ── 配達予定日 ──
  const deliveryMatch = text.match(/(\d+月\d+日)/);
  if (deliveryMatch) {
    result.scheduledDeliveryDate = deliveryMatch[1];
  }

  // ── 出荷日 ──
  const shippedMatch = text.match(/(\d{4}年\d{1,2}月\d{1,2}日)/);
  if (shippedMatch) {
    result.shippedDate = shippedMatch[1];
  }

  // ── 集荷/配達営業所 ──
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '集荷に関するお問い合せ' && i + 1 < lines.length) {
      // 次の行が営業所名（TEL/FAX行はスキップ）
      let j = i + 1;
      while (j < lines.length && (lines[j].startsWith('TEL:') || lines[j].startsWith('FAX:'))) j++;
      if (j < lines.length) {
        result.pickupOffice = lines[j];
      }
    }
    if (line === '配達に関するお問い合せ' && i + 1 < lines.length) {
      let j = i + 1;
      while (j < lines.length && (lines[j].startsWith('TEL:') || lines[j].startsWith('FAX:'))) j++;
      if (j < lines.length) {
        result.deliveryOffice = lines[j];
      }
    }
  }

  // ── お荷物個数 ──
  const countMatch = text.match(/(\d+)個/);
  if (countMatch) {
    result.packageCount = countMatch[0];
  }

  // ── 荷物状況の履歴 ──
  // 「荷物状況」「日時」「担当営業所」のヘッダ以降、
  // 矢印記号（↓⇓→⇒）で始まる行が履歴エントリ
  let inHistory = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '荷物状況') {
      inHistory = true;
      continue;
    }
    if (!inHistory) continue;

    // 矢印記号で始まる行 → 履歴エントリのステータス
    if (/^[↓⇓→⇒]/.test(line)) {
      const status = line.replace(/^[↓⇓→⇒]\s*/, '').trim();
      // 「お荷物状況」や「通知」などの非履歴行をスキップ
      if (status.includes('お荷物') || status.includes('通知') || status.includes('ログイン')) {
        continue;
      }
      // 次の行が日時、その次が営業所
      const datetime = (i + 1 < lines.length) ? lines[i + 1].trim() : '';
      const office = (i + 2 < lines.length) ? lines[i + 2].trim() : '';

      if (status && datetime && /\d/.test(datetime)) {
        result.history.push({
          status,
          datetime,
          office: (office && !office.startsWith('TEL:') && !office.startsWith('FAX:')) ? office : '',
        });
        i += 2;
      }
      continue;
    }

    // 履歴終了条件
    if (line.includes('スマートクラブ') || line.includes('ログイン')) {
      break;
    }
  }

  return result;
}

/**
 * 佐川急便の追跡 API を呼び出す
 * @param {string} trackingNumber - 12桁の送り状番号
 * @returns {Promise<object>} 追跡結果
 */
export async function fetchSagawaTracking(trackingNumber) {
  const url = `${SAGAWA_URL}${trackingNumber}`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'ja,en;q=0.9',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      return {
        okurijoNo: trackingNumber,
        ok: false,
        status: null,
        statusDetail: null,
        scheduledDeliveryDate: null,
        shippedDate: null,
        pickupOffice: null,
        deliveryOffice: null,
        packageCount: null,
        history: [],
        error: `HTTP ${response.status}: ${response.statusText}`,
        fetchedAt: new Date().toISOString(),
      };
    }

    const html = await response.text();
    const parsed = parseSagawaHtml(html);

    // okurijoNo が未設定なら補完
    if (!parsed.okurijoNo) {
      parsed.okurijoNo = trackingNumber;
    }

    return parsed;
  } catch (err) {
    const errorMessage = err.name === 'AbortError'
      ? 'タイムアウト（20秒経過）'
      : `通信エラー: ${err.message}`;

    return {
      okurijoNo: trackingNumber,
      ok: false,
      status: null,
      statusDetail: null,
      scheduledDeliveryDate: null,
      shippedDate: null,
      pickupOffice: null,
      deliveryOffice: null,
      packageCount: null,
      history: [],
      error: errorMessage,
      fetchedAt: new Date().toISOString(),
    };
  }
}

/**
 * 1件の結果を人が読める形式で表示する
 * @param {object} result
 * @returns {string}
 */
function formatHuman(result) {
  const lines = [];
  lines.push(`送り状番号: ${result.okurijoNo || '不明'}`);

  if (!result.ok) {
    lines.push(`状態: エラー — ${result.error}`);
    return lines.join('\n');
  }

  if (result.status) lines.push(`状態: ${result.status}`);
  if (result.statusDetail) lines.push(`  ${result.statusDetail}`);
  if (result.scheduledDeliveryDate) lines.push(`配達予定日: ${result.scheduledDeliveryDate}`);
  if (result.shippedDate) lines.push(`出荷日: ${result.shippedDate}`);
  if (result.pickupOffice) lines.push(`集荷: ${result.pickupOffice}`);
  if (result.deliveryOffice) lines.push(`配達: ${result.deliveryOffice}`);
  if (result.packageCount) lines.push(`個数: ${result.packageCount}`);

  if (result.history && result.history.length > 0) {
    lines.push('');
    lines.push('荷物状況の履歴:');
    for (const h of result.history) {
      const officeStr = h.office ? ` / ${h.office}` : '';
      lines.push(`  ${h.status} / ${h.datetime}${officeStr}`);
    }
  }

  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const jsonFlagIndex = args.indexOf('--json');
  const wantJson = jsonFlagIndex !== -1;
  if (wantJson) args.splice(jsonFlagIndex, 1);

  if (args.length === 0) {
    console.error('使用方法: node tools/sagawa-track.mjs <送り状番号> [<送り状番号> ...] [--json]');
    process.exit(1);
  }

  const results = [];

  for (let i = 0; i < args.length; i++) {
    const raw = args[i];
    const normalized = normalizeTrackingNumber(raw);

    if (!normalized) {
      results.push({
        okurijoNo: raw,
        ok: false,
        status: null,
        statusDetail: null,
        scheduledDeliveryDate: null,
        shippedDate: null,
        pickupOffice: null,
        deliveryOffice: null,
        packageCount: null,
        history: [],
        error: `無効な送り状番号: "${raw}"（12桁の数字である必要があります）`,
        fetchedAt: new Date().toISOString(),
      });
      continue;
    }

    // リクエスト間の待機（最初以外）
    if (i > 0) {
      await new Promise(r => setTimeout(r, 1000));
    }

    const result = await fetchSagawaTracking(normalized);
    results.push(result);
  }

  if (wantJson) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (let i = 0; i < results.length; i++) {
      if (i > 0) console.log('');
      console.log(formatHuman(results[i]));
    }
  }

  // 1件でもエラーがあれば exit 1
  const hasError = results.some(r => !r.ok);
  process.exit(hasError ? 1 : 0);
}

// ── 直接実行されたときだけ main() を呼ぶ ────────────────────────────────
const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] === __filename) {
  main().catch(err => {
    console.error('FATAL:', err.message);
    process.exit(2);
  });
}
