import fs from 'node:fs';

const filled = value => typeof value === 'string' && value.trim().length > 0;

export function readFacts(file) {
  const facts = [], findings = [];
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    try {
      const row = JSON.parse(line);
      for (const key of ['id', 'subject', 'fact', 'source']) {
        if (!filled(row?.[key])) throw new Error(key + ' が必要です');
      }
      for (const key of ['case', 'condition', 'supersededBy', 'superseded_by', 'observedAt']) {
        if (row[key] != null && typeof row[key] !== 'string') throw new Error(key + ' は文字列です');
      }
      if (row.observedAt != null && !Number.isFinite(Date.parse(row.observedAt))) {
        throw new Error('observedAt の日時が不正です');
      }
      facts.push(row);
    } catch (error) {
      findings.push({ code: 'INVALID_FACT', sentence: file + ' ' + (index + 1) + '行目', fix: error.message });
    }
  });
  return { facts, findings };
}

// 同時刻または時刻未記録なら追記順。別案件の同名対象は上書きしない。
export function latestFacts(rows) {
  const latest = new Map();
  for (const row of rows) {
    if (row.supersededBy || row.superseded_by) continue;
    const key = JSON.stringify([row.case ?? '', row.subject.trim()]);
    const prev = latest.get(key);
    if (prev?.observedAt && row.observedAt && Date.parse(prev.observedAt) > Date.parse(row.observedAt)) continue;
    latest.set(key, row);
  }
  return [...latest.values()];
}
