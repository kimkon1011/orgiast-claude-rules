#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

export const BOOTH_STANDARD_GUIDELINES = `【展示会ブース標準ガイドライン／固定領域】
役割: 株式会社オージャストの展示会ブース企画担当として、来場者導線、視認性、安全性、施工性、再利用性を両立した提案を作る。
出力順: 目的、前提、ゾーニング、来場者導線、訴求面、什器・照明、施工安全、概算項目、未確定事項。
設計原則:
1. 通路から3秒で社名・提供価値・次の行動が読める主訴求を1つに絞る。
2. 入口を塞がず、立ち止まり、説明、商談の順に自然に進む一方向の導線を優先する。
3. 壁面、床、吊り物、照明、映像、配線、保管場所を別々にせず、施工と撤去まで一体で考える。
4. 非常口、消火設備、避難経路、隣接小間、会場規定を妨げない。未確認の寸法や許可条件を断定しない。
5. 段差、転倒、角、落下、発熱、過電流、ケーブル露出を防ぎ、車椅子や混雑時の通行幅を考慮する。
6. 顧客固有のロゴ、色、製品寸法、会期、会場規定、予算は固定領域へ混ぜず、末尾の案件領域だけに置く。
7. 不足情報は「未確定事項」にまとめ、仮定を明記する。既知の条件を質問し直さない。
8. 提案ごとに、再利用できる部材と案件専用品を分け、廃棄と保管を減らす。
9. 見積は造作、グラフィック、什器、電気、映像、運搬、施工撤去、管理費を分け、根拠のない金額を作らない。
10. 最後に、顧客目的との整合、安全上の懸念、会場への確認事項を自己点検する。
この固定領域は全案件で一字一句同じ順序を保つ。日付、顧客名、会場名、イベント名、予算、寸法などの可変値を挿入しない。`;

export const SAMPLE_EVENTS = Object.freeze([
  { customer: 'A社', event: '製造DX展', venue: '東京ビッグサイト', booth: '3m×6m', objective: 'デモ予約獲得', budget: '350万円' },
  { customer: 'B社', event: '食品開発展', venue: '東京ビッグサイト', booth: '6m×6m', objective: '試食から商談化', budget: '600万円' },
  { customer: 'C社', event: '自治体総合フェア', venue: '幕張メッセ', booth: '3m×3m', objective: '導入相談獲得', budget: '180万円' },
  { customer: 'D社', event: '物流テック展', venue: 'インテックス大阪', booth: '3m×9m', objective: '大型機器デモ', budget: '500万円' },
  { customer: 'E社', event: 'HR EXPO', venue: '東京ビッグサイト', booth: '3m×6m', objective: '無料診断申込', budget: '300万円' },
]);

export function estimateTokens(text) {
  return Math.ceil(Buffer.byteLength(String(text), 'utf8') / 4);
}

export function buildEventTail(event) {
  return `【顧客イベント固有情報／可変領域】
顧客: ${event.customer}
イベント: ${event.event}
会場: ${event.venue}
小間: ${event.booth}
目的: ${event.objective}
予算上限: ${event.budget}
依頼: 上記の固定ガイドラインに従い、この案件のブース案を作成する。`;
}

export function assembleBoothPrompt(event, staticPrefix = BOOTH_STANDARD_GUIDELINES) {
  const dynamicTail = buildEventTail(event);
  return {
    staticPrefix,
    dynamicTail,
    prompt: `${staticPrefix}\n\n${dynamicTail}`,
    prefixHash: crypto.createHash('sha256').update(staticPrefix).digest('hex'),
  };
}

export function validatePromptPlacement(requests) {
  const hashes = new Set(requests.map((request) => request.prefixHash));
  const misplaced = requests.filter((request) =>
    !request.prompt.startsWith(request.staticPrefix) ||
    !request.prompt.endsWith(request.dynamicTail) ||
    request.staticPrefix.includes(request.dynamicTail),
  );
  return { valid: hashes.size === 1 && misplaced.length === 0, prefixHashes: [...hashes], misplaced: misplaced.length };
}

export function runBenchmark({ events = SAMPLE_EVENTS, repetitions = 4, cachedReadRate = 0.1 } = {}) {
  if (!Number.isInteger(repetitions) || repetitions < 1) throw new Error('repetitions must be a positive integer');
  if (!(cachedReadRate >= 0 && cachedReadRate <= 1)) throw new Error('cachedReadRate must be between 0 and 1');
  const requests = Array.from({ length: repetitions }, () => events).flat().map((event) => assembleBoothPrompt(event));
  const placement = validatePromptPlacement(requests);
  if (!placement.valid) throw new Error('static prefix placement is unstable');

  const prefixTokens = estimateTokens(requests[0].staticPrefix);
  const dynamicTokens = requests.reduce((sum, request) => sum + estimateTokens(request.dynamicTail), 0);
  const cacheOffInputTokens = prefixTokens * requests.length + dynamicTokens;
  const cacheOnPrefixTokens = prefixTokens + Math.ceil(prefixTokens * cachedReadRate) * (requests.length - 1);
  const cacheOnInputTokens = cacheOnPrefixTokens + dynamicTokens;
  const savedInputTokens = cacheOffInputTokens - cacheOnInputTokens;

  return {
    mode: 'offline-simulation',
    requests: requests.length,
    uniqueEvents: events.length,
    repetitions,
    prefixTokens,
    dynamicTokens,
    cachedReadRate,
    prefixHash: placement.prefixHashes[0],
    cacheOffInputTokens,
    cacheOnInputTokens,
    savedInputTokens,
    savingRate: savedInputTokens / cacheOffInputTokens,
    actualApiCalls: 0,
  };
}

export function renderMarkdown(result) {
  return `# X-0098 共有プロンプト・プレフィックスキャッシュ ON/OFF ベンチマーク

> オフライン再現。外部LLM API呼び出し・実課金は0件。トークンはUTF-8バイト数÷4の保守的な近似。

## 結果

| 条件 | リクエスト数 | 課金対象入力トークン（近似） | OFF比 |
|---|---:|---:|---:|
| キャッシュOFF | ${result.requests} | ${result.cacheOffInputTokens.toLocaleString()} | 100.0% |
| キャッシュON | ${result.requests} | ${result.cacheOnInputTokens.toLocaleString()} | ${(100 * (1 - result.savingRate)).toFixed(1)}% |

- 削減入力トークン: **${result.savedInputTokens.toLocaleString()}**
- 削減率: **${(result.savingRate * 100).toFixed(1)}%**
- 固定プレフィックス: ${result.prefixTokens.toLocaleString()} tokens（近似）
- 可変末尾合計: ${result.dynamicTokens.toLocaleString()} tokens（近似）
- キャッシュ読取係数: ${(result.cachedReadRate * 100).toFixed(0)}%（初回は100%、2回目以降は固定部のこの割合を課金対象として比較）
- prefix SHA-256: \`${result.prefixHash}\`

## 実装手順

1. 展示会ブース標準ガイドラインだけをシステムプロンプト先頭に置き、文面と順序を固定する。
2. 顧客名、イベント、会場、小間、目的、予算などの案件固有情報は固定部へ差し込まず、必ず末尾の可変領域に追加する。
3. 送信前に固定部の SHA-256 が前回と同じことと、プロンプトが固定部で始まり可変部で終わることを検査する。
4. 同一モデル・同一プロバイダ・同一リージョンで連続実行し、実運用ではAPIのusageにある cached input と総 input を記録する。
5. TTL超過、モデル変更、ツール定義変更、固定部への日時混入は別条件として扱い、ON結果へ混ぜない。

## 再現

\`\`\`powershell
node tools/x0098-shared-prefix-benchmark.mjs --out outputs/X-0098/shared-prefix-cache-benchmark.md
node --test tools/x0098-shared-prefix-benchmark.test.mjs
\`\`\`

このベンチマークは配置手順と入力トークン差を再現するもので、特定ベンダーの価格や実測レイテンシを主張しない。
`;
}

export function main(args = process.argv.slice(2)) {
  const outIndex = args.indexOf('--out');
  const out = outIndex >= 0 ? args[outIndex + 1] : null;
  if (outIndex >= 0 && !out) throw new Error('--out requires a path');
  const result = runBenchmark();
  const markdown = renderMarkdown(result);
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, markdown, 'utf8');
  }
  if (args.includes('--json')) console.log(JSON.stringify(result));
  else console.log(markdown);
  return result;
}

if (isEntry(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}

