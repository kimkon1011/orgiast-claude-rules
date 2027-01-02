export const GATE_CONTRACT = {"name":"warning-without-ledger-gate","remedies":[{"kind":"repo-file","ref":"tools/gate-remedies.md","section":"warning-without-ledger-gate"}]};

import { stripExcluded } from './unregistered-promise-gate.mjs';

const WARNING = /期限(?:が|は|の)?(?:迫|切れ|切迫|を過ぎ)|が必要です|要対応|追います|明日(?:に|また)?確認|様子を見ます|承認が必要|確認待ち|(?:のため|なので|により|で)[、\s]*(?:一旦|いったん)?(?:止めました|停止しました|見送り|見送ります|保留します)/u;
const EVIDENCE = /\bRL-[a-z0-9][\w-]*\b|https?:\/\/[^\s。]+\/pull\/\d+\b|(?:送信\s*ID|受付番号|message[_ -]?ID)\s*[:：=#は]?\s*[$!]?[a-z0-9][\w-]*|(?:読み戻し|実測)(?:値|結果|で|は|を|が|した|約|済み)?[\s:：=（(]*[+\-¥￥]?\d|(?:読み戻し|実測)(?:値|結果)?[\s:：=]+(?:OK|true|false|成功|正常|表示あり|https?:\/\/\S+)/iu;
const RESOLVED = /(?:解消|解除|解決|復旧|完了|対応|延長|更新|承認|確認|再開|修正|再発行|提出|送信)(?:済み?(?:です)?|しました|できました|しています|した)[。!！]?$|(?:必要|待ち|要対応)(?:はありません|ではありません|は不要|の項目はありません|は解消)|(?:確認待ち|要対応)[：: ]*0件[。!！]?$/u;

function sentences(text) {
  let excludedDepth = 0;
  const prose = stripExcluded(text)
    .replace(/(\x60+)([^\r\n]*?)\1/gu, (_, ticks, inner) => /^RL-[\w-]+$/i.test(inner) ? inner : ' ')
    .replace(/“[^”]*”|"[^"\r\n]*"/gu, ' ');
  return prose.split(/\r?\n/).flatMap(line => {
    const heading = line.trim().replace(/\*\*/g, '').match(/^(?:(#{1,6})\s*|【([^】]+)】|([^：:]+)[：:]$|(?=^(?:事故|事実|経緯|決まり)$))(.*)$/u);
    if (heading) {
      const depth = heading[1]?.length ?? 1;
      if (depth <= excludedDepth) excludedDepth = 0;
      if (!excludedDepth && /^(?:\d+[.)、]\s*)?(?:事故|事実|経緯|決まり)/u.test(heading[2] || heading[3] || heading[4])) excludedDepth = depth;
    }
    return excludedDepth ? [] : line.replace(/\*\*/g, '').match(/[^。！？!?\r\n]+[。！？!?]?/gu)?.map(s => s.trim()).filter(Boolean) ?? [];
  });
}

export function evaluateWarningWithoutLedger(text) {
  const lines = sentences(text);
  const hit = lines.some((line, i) => WARNING.test(line) && !/(?:[？?]|ですか。?|ますか。?)$/u.test(line)
    && !RESOLVED.test(line) && !lines.slice(Math.max(0, i - 1), i + 2).some(s => EVIDENCE.test(s)));
  return hit ? {
    decision: 'block', code: 'WARNING-WITHOUT-LEDGER',
    reason: '警告・先送りで終わっています。tools/reality-ledger.mjs warn で実体の物差しと次の一手を登録し RL-id を書くか、今ここで実行してください',
  } : { decision: 'pass' };
}
