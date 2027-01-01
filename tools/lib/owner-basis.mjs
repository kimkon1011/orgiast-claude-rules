import { placedAtFromId } from './order-parse.mjs';

export const OWNER_BASIS_TEMPLATE = `担当の根拠: PC役割表#008 「その他イベント・Discord送信」（華為様の新年会＝イベント）
前回の根拠が外れた理由: 送信チェックの担当で判断したが、依頼は新年会の運営なので008に変更`;

export function topicKey(id) {
  return id.replace(/^\d{8}-\d{4}-\d{3}-/, '').replace(/-(?:to\d{3}-)?r\d+$/, '');
}

export function targetPcOf(id, filePc, text = '') {
  if (!/-to\d{3}-r\d+$/.test(id)) return filePc;
  const original = /(?:元の指示(?:ID)?|元ID)[^\r\n]*?\d{8}-\d{4}-(\d{3})-[A-Za-z0-9]/.exec(text);
  return original?.[1] ?? /^\d{8}-\d{4}-(\d{3})-/.exec(id)?.[1] ?? filePc;
}

const normalize = text => text.normalize('NFKC').replace(/\s+/g, '');
const reject = (code, message) => ({ code, severity: 'reject', message });

export function evaluateOwnerBasis({ id = '', enforceFrom, orderText, targetPc, rules }) {
  const start = typeof enforceFrom === 'number' ? enforceFrom : Date.parse(enforceFrom);
  if (placedAtFromId(id) < start || /pace|inbound-event-|fuwa-patrol|ledger-/.test(topicKey(id))) {
    return { ok: true, findings: [], skipped: true };
  }

  const lines = orderText.split(/\r\n?|\n/).filter(line => /^[\s*■・-]*担当の根拠/.test(line));
  const findings = [];
  for (const line of lines) {
    const citations = line.matchAll(/((?:PC役割表|担当表|決まり)#[\w.-]+)\s*(?:「([^」]*)」)?/g);
    for (const [, rowId, quote = ''] of citations) {
      const row = rules.find(r => r.id === rowId);
      if (!row) {
        findings.push(reject('OWNER_BASIS_UNKNOWN_ROW', `引用行 ${rowId} は規則表にありません。--list で行IDを確認できます。`));
        continue;
      }
      const cited = normalize(quote);
      const source = normalize(row.quote);
      // 「民泊」のように原文自体が4文字未満なら全文だけを認める。
      if (!cited || (cited.length < 4 && cited !== source) || !source.includes(cited)) {
        findings.push(reject('OWNER_BASIS_QUOTE_MISMATCH',
          `${rowId} の直後に原文を「」で引用してください。抜粋は4文字以上です。`));
      } else if (row.pc !== targetPc) {
        findings.push(reject('OWNER_BASIS_PC_MISMATCH', `引用した行の担当は ${row.pc} です。宛先PC ${targetPc} と一致しません。`));
      } else {
        return { ok: true, findings: [] };
      }
    }
  }
  if (!lines.length) {
    findings.push(reject('OWNER_BASIS_MISSING', '担当の根拠行がありません。--template で書き方を確認できます。'));
  } else if (!findings.length) {
    findings.push(reject('OWNER_BASIS_NO_CITATION',
      '前例・言葉の表面・誰が似た作業をしているか、では決めない。規則の行を引用する。--list で一覧を確認できます。'));
  }
  return { ok: false, findings };
}

export function findOwnerChurn(orders, { now, windowHours = 24 }) {
  const topics = new Map();
  for (const order of orders) {
    const age = now - order.placedAt;
    if (!(age >= 0 && age <= windowHours * 3600000)) continue;
    const topic = topicKey(order.id);
    if (!topics.has(topic)) topics.set(topic, []);
    topics.get(topic).push(order);
  }

  const findings = [];
  for (const [topic, group] of topics) {
    const changes = [];
    for (const order of group.sort((a, b) => a.placedAt - b.placedAt)) {
      const pc = targetPcOf(order.id, order.pc, order.text);
      if (changes.at(-1)?.pc !== pc) changes.push({ id: order.id, pc, text: order.text });
    }
    if (changes.length < 2) continue;
    const pcs = changes.map(c => c.pc);
    const count = pcs.length - 1;
    const { id, pc } = changes.at(-1);
    findings.push({
      code: 'OWNER_CHURN', topic, id, pc,
      severity: new Set(pcs).size >= 3 || count >= 3 ? 'stop' : 'warn',
      message: `担当が ${count} 回付け替わった（${pcs.join('→')}）。表を開いて照合し直すまで次の付け替えを出さない。000へ上げる`,
    });
    for (const { id, pc, text } of changes.slice(1)) {
      if (/^[\s*■・-]*前回の根拠が外れた理由/m.test(text)) continue;
      findings.push({ topic, id, pc, ...reject('OWNER_CHURN_NO_REASON', '前回の根拠が外れた理由を記述してください。') });
    }
  }
  return findings;
}
