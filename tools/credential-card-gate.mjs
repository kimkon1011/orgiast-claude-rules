#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { secretKey } from './lib/ai-account-ledger.mjs';
import { loadCardGateConfig, decideCard, checkCardMessage, buildHoldNotice, resolvePreflightDir, appendPreflightRecord, readPreflightRecords, preflightId, replayCases } from './lib/credential-card-gate.mjs';

const flags = {
  preflight: ['domain', 'card-url', 'flow', 'account', 'account-kind', 'vault', 'vault-fetched-at', 'human-knows', 'write', 'dir', 'json'],
  check: ['text-file', 'at', 'dir', 'json'], replay: ['cases', 'json'],
};
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
export async function main(args = process.argv.slice(2), { output = console.log, config = loadCardGateConfig(), now = new Date().toISOString(), env = process.env, home } = {}) {
  try {
    if (args.some(arg => arg.startsWith('--') && secretKey(arg.split('=')[0]))) throw new Error('秘密の引数');
    const command = args[0], options = {};
    if (!Object.hasOwn(flags, command)) throw new Error('コマンド不正');
    for (let i = 1; i < args.length; i++) {
      const key = args[i].slice(2);
      if (!args[i].startsWith('--') || !flags[command].includes(key) || Object.hasOwn(options, key)) throw new Error('引数不正');
      if (['write', 'json'].includes(key)) options[key] = true;
      else {
        if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error('引数不足');
        options[key] = args[++i];
      }
    }
    if (command === 'replay') {
      const data = readJson(options.cases), rows = replayCases(data.cases || data, config);
      const matched = rows.filter(r => r.matched).length;
      output(options.json ? JSON.stringify({ matched, total: rows.length, rows }, null, 2) : `${rows.map(r => `${r.matched ? 'PASS' : 'FAIL'} ${r.id}: ${r.actual}`).join('\n')}\n一致 ${matched}/${rows.length}`);
      return matched === rows.length ? 0 : 1;
    }
    const dir = () => resolvePreflightDir({ dir: options.dir, env, home });
    if (command === 'check') {
      if (!options['text-file'] || !Number.isFinite(Date.parse(options.at))) throw new Error('入力不足');
      const finding = checkCardMessage({ text: fs.readFileSync(options['text-file'], 'utf8'), at: options.at }, { records: readPreflightRecords(dir()), config, now });
      output(options.json ? JSON.stringify(finding, null, 2) : finding ? buildHoldNotice(finding) : 'カード差し戻しなし');
      return finding ? finding.kind === 'CARD_BLOCKED' ? 2 : 3 : 0;
    }
    if ((!options.domain && !options['card-url']) || !options.account || (options['human-knows'] && !['yes', 'no'].includes(options['human-knows']))) throw new Error('入力不足');
    const input = { domain: options.domain, cardUrl: options['card-url'], flow: options.flow, account: options.account,
      accountKind: options['account-kind'], vault: options.vault ? readJson(options.vault) : undefined,
      vaultFetchedAt: options['vault-fetched-at'], humanKnowsPassword: options['human-knows'] ? options['human-knows'] === 'yes' : undefined, now };
    const result = decideCard(input, config);
    if (options.write) {
      result.recordId = preflightId(now);
      appendPreflightRecord(dir(), { ...result, id: result.recordId, at: now, account: input.account });
    }
    // 未保存の判定IDを有効な点検IDとして配らない。
    if (result.verdict === 'OK' && result.recordId) result.cardMessage = `点検ID：${result.recordId}（OK）。${result.domain} の着地＝新しい項目の入力画面。${result.completion}`;
    output(options.json ? JSON.stringify(result, null, 2) : [
      `${result.verdict} ${result.domain}（${result.landing}）`, ...result.reasons.map(r => `${r.code}：${r.text}`),
      ...(result.recordId ? [`点検ID：${result.recordId}`] : []),
      ...(result.verdict === 'OK' ? [result.cardMessage ? `カードに添える文：${result.cardMessage}` : 'カードに添える文の発行には --write で点検記録を保存してください。', result.completion]
        : result.nextRoutes.map(r => `次の経路：${r.route}（人の操作${r.humanTouches}回・${r.measured ? '実測済み' : '未計測'}）`)),
    ].join('\n'));
    return { OK: 0, BLOCK: 2, HOLD: 3 }[result.verdict];
  } catch {
    output('credential-card-gate: 入力または読み書きが不正です。秘密の引数・値は受け付けません（例外原文は非表示）');
    return 64;
  }
}
if (isEntry(import.meta.url)) process.exitCode = await main();
