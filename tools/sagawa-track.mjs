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

import { isEntry } from './is-entry.mjs';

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
  return text.replace(/&#(x[0-9a-f]+|\d+);/gi, (entity, code) => {
    const value = /^x/i.test(code) ? parseInt(code.slice(1), 16) : Number(code);
    return value <= 0x10ffff ? String.fromCodePoint(value) : entity;
  });
}

/**
 * HTML からテキストを抽出する（タグ除去、script/style 除去、数値文字参照デコード）
 * @param {string} html
 * @returns {string} プレーンテキスト（改行区切り）
 */
function extractPlainText(html) {
  let text = html;
  // script/style/noscript を除去
  text = text
    .replace(/<!--[\s\S]*?-->/g, '')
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
  // タグを除いた後でデコードし、文字参照の <...> をタグ扱いしない。
  text = decodeNumericEntities(text);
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
  // script/style 内の偽のラベル・状態は抽出対象にしない。
  html = html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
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
    fetchedAt: null, // 純粋関数。取得時刻は通信側で付与する。
  };

  const lines = text.split('\n');

  // ── 該当なしの検出 ──
  if (text.includes('該当なし') || text.includes('データが登録されておりません')) {
    result.error = lines.find(line => line.includes('データが登録されておりません')) || '該当なし';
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
    result.error = lines.find(line => /サービス.*(?:停止|利用でき)|メンテナンス|照会できません/.test(line))
      || '送り状番号をページから抽出できませんでした';
    return result;
  }

  // ラベルとセルの境界を保ち、空欄を隣の項目で補わない。
  const fields = new Map();
  for (const match of html.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>\s*<td\b[^>]*>([\s\S]*?)<\/td>/gi)) {
    fields.set(extractPlainText(match[1]), extractPlainText(match[2]) || null);
  }
  const state = html.match(/<span\b[^>]*class=["'][^"']*\bstate\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  result.status = state ? extractPlainText(state[1]) || null : null;
  const detail = html.match(/<td\b[^>]*colspan=["']?3["']?[^>]*>([\s\S]*?)<\/td>/i);
  result.statusDetail = detail ? extractPlainText(detail[1].split(/<dl\b/i)[0]) || null : null;
  for (const match of html.matchAll(/<dt\b[^>]*>([^<]*)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)) {
    if (/^配達予定日[\s：:]*$/.test(extractPlainText(match[1]))) {
      result.scheduledDeliveryDate = extractPlainText(match[2]) || null;
    }
  }
  result.shippedDate = fields.get('出荷日') ?? null;
  const officeName = value => value?.split(/TEL\s*[:：]|FAX\s*[:：]/i)[0].trim() || null;
  result.pickupOffice = officeName(fields.get('集荷に関するお問い合せ'));
  result.deliveryOffice = officeName(fields.get('配達に関するお問い合せ'));
  result.packageCount = fields.get('お荷物個数') ?? null;

  for (const table of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    if (!/荷物状況\n日時\n担当営業所/.test(extractPlainText(table[1]))) continue;
    for (const row of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)]
        .map(cell => extractPlainText(cell[1]) || null);
      if (cells.length !== 3) continue;
      result.history.push({
        status: cells[0]?.replace(/^[↓⇓→⇒]\s*/, '') || null,
        datetime: cells[1],
        office: cells[2],
      });
    }
  }
  result.ok = Boolean(result.status && (result.statusDetail || result.shippedDate || result.history.length));
  if (!result.ok) {
    result.error = result.statusDetail || fields.get('詳細表示') || '追跡結果をページから抽出できませんでした';
  }

  return result;
}

/**
 * 佐川急便の追跡 API を呼び出す
 * @param {string} trackingNumber - 12桁の送り状番号
 * @returns {Promise<object>} 追跡結果
 */
export async function fetchSagawaTracking(trackingNumber, { fetchImpl = globalThis.fetch } = {}) {
  const url = `${SAGAWA_URL}${trackingNumber}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetchImpl(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'ja,en;q=0.9',
      },
      signal: controller.signal,
    });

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
    parsed.fetchedAt = new Date().toISOString();

    // okurijoNo が未設定なら補完
    if (!parsed.okurijoNo) {
      parsed.okurijoNo = trackingNumber;
    } else if (parsed.okurijoNo !== trackingNumber) {
      return { ...parseSagawaHtml(''), okurijoNo: trackingNumber, ok: false,
        error: '照会番号と応答ページの送り状番号が一致しません', fetchedAt: parsed.fetchedAt };
    }

    return parsed;
  } catch (err) {
    const errorMessage = controller.signal.aborted || err.name === 'AbortError'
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
  } finally {
    // 本文の受信完了までタイムアウトを維持し、通信失敗時もタイマーを解放。
    clearTimeout(timeoutId);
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

export async function main(argv = process.argv.slice(2), {
  fetchTracking = fetchSagawaTracking,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  out = console.log,
  err = console.error,
} = {}) {
  const wantJson = argv.includes('--json');
  const args = argv.filter(arg => arg !== '--json');

  if (args.length === 0) {
    err('使用方法: node tools/sagawa-track.mjs <送り状番号> [<送り状番号> ...] [--json]');
    return 1;
  }

  const results = [];
  let requested = false;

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
    if (requested) {
      await sleep(1000);
    }

    const result = await fetchTracking(normalized);
    requested = true;
    results.push(result);
  }

  if (wantJson) {
    out(JSON.stringify(results, null, 2));
  } else {
    for (let i = 0; i < results.length; i++) {
      if (i > 0) out('');
      out(formatHuman(results[i]));
    }
  }

  // 1件でもエラーがあれば exit 1
  const hasError = results.some(r => !r.ok);
  return hasError ? 1 : 0;
}

// ── 直接実行されたときだけ main() を呼ぶ ────────────────────────────────
if (isEntry(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(err => {
    console.error('FATAL:', err.message);
    process.exitCode = 2;
  });
}
