import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendTodo, applyTriageResult, isSelfPublishing, parseArgs, parseVerdict, rewritePendingSection, runTriage } from './ai-news-triage.mjs';

function fixture(t, records, digest = '前\n### 未処理の提案 1件\n- [P-0001] 旧 — 確認（確度: high / 要検証）\n<!-- AI-NEWS-END -->\n後') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-news-triage-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const base = path.join(home, '.claude');
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, 'ai-news-proposals.jsonl'), records.map(JSON.stringify).join('\n') + '\n');
  fs.writeFileSync(path.join(base, 'ai-news-digest.md'), digest);
  fs.writeFileSync(path.join(base, 'next-session.md'), '前\n## 残TODO（次の1件を先頭に）\n説明\n1. 既存TODO\n## 完了\n後\n');
  return { home, base };
}

const proposal = { id: 'P-0001', createdAt: '2026-09-01T00:00:00.000Z', status: 'pending', title: '料金を確認', action: '公式料金を比較する', evidence: 'LINE投稿', category: 'cost', confidence: 'high' };

test('CLI既定値とconfidence指定を解釈する', () => {
  const defaults = parseArgs([]);
  assert.equal(defaults.limit, 3); assert.deepEqual([...defaults.confidence], ['high']); assert.equal(defaults.provider, 'groq'); assert.equal(defaults.budgetSeconds, 900);
  assert.deepEqual([...parseArgs(['--confidence', 'medium,high', '--limit', '2', '--provider', 'deepseek']).confidence], ['medium', 'high']);
  assert.equal(parseArgs(['--budget-seconds', '0']).budgetSeconds, 0);
  assert.throws(() => parseArgs(['--budget-seconds', '-1']), /--budget-seconds/);
  assert.throws(() => parseArgs(['--budget-seconds', 'abc']), /--budget-seconds/);
});

test('判定JSONを復旧し文字数を制限する', () => {
  const result = parseVerdict(`前置き\n\`\`\`json\n{"verdict":"confirmed","finding":"${'あ'.repeat(130)}","adopt":true,"reason":"${'い'.repeat(90)}"}\n\`\`\``);
  assert.equal(result.verdict, 'confirmed'); assert.equal(result.finding.length, 120); assert.equal(result.reason.length, 80);
});

test('判定の表記ゆれと文字列adoptを正規化する', () => {
  assert.deepEqual(parseVerdict('{"verdict":" Confirmed ","adopt":"true"}'), { verdict: 'confirmed', finding: '', adopt: true, reason: '' });
  assert.equal(parseVerdict('{"verdict":"yes","adopt":"1"}').verdict, 'confirmed');
  assert.deepEqual(parseVerdict('{"verdict":"不明","adopt":"no"}'), { verdict: 'unclear', finding: '', adopt: false, reason: '' });
  assert.equal(parseVerdict('{"verdict":"反証","adopt":"false"}').verdict, 'refuted');
});

test('未知のverdictは拒否する', () => {
  assert.throws(() => parseVerdict('{"verdict":"maybe","adopt":true}'), /verdict が不正です/);
});

test('status規則とunclear 3回上限を適用する', () => {
  assert.equal(applyTriageResult(proposal, { verdict: 'confirmed', finding: '', adopt: true }, { now: new Date(0), provider: 'groq' }).status, 'done');
  assert.equal(applyTriageResult(proposal, { verdict: 'confirmed', finding: '', adopt: false }, { now: new Date(0), provider: 'groq' }).status, 'rejected');
  assert.equal(applyTriageResult({ ...proposal, triageAttempts: 2 }, { verdict: 'unclear', finding: '', adopt: false }, { now: new Date(0), provider: 'groq' }).status, 'rejected');
});

test('TODOへ既存番号形式で追記し、見出し不明なら変更しない', () => {
  const input = '## 残TODO（次の1件を先頭に）\n説明\n1. 既存\n## 完了\n';
  const result = appendTodo(input, proposal);
  assert.match(result.text, /説明\n1\. \*\*AIニュース提案 \[P-0001\]: 料金を確認\*\* — 公式料金を比較する\n1\. 既存/);
  assert.equal(appendTodo('## 別の見出し\n1. 既存', proposal).changed, false);
});

test('digestの対象セクションだけを書き換える', () => {
  const input = '前\r\n### 未処理の提案 2件\r\n- [P-0001] 古い1\r\n- [P-0002] 古い2\r\n<!-- AI-NEWS-END -->\r\n後';
  const result = rewritePendingSection(input, [proposal]);
  assert.equal(result.text, '前\r\n### 未処理の提案 1件\r\n- [P-0001] 料金を確認 — 公式料金を比較する（確度: high / 要検証）\r\n<!-- AI-NEWS-END -->\r\n後');
});

test('依存注入した検索とLLMで採用し3ファイルを更新する', async (t) => {
  const { home, base } = fixture(t, [proposal]);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '公式料金表で確認' }] }, groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.test' } }] } }] }) };
  };
  const result = await runTriage({ home, args: [], fetchImpl, geminiApiKey: 'test-key', groqApiKey: '', appendUsage() {}, llm: async (request) => { calls.push(request); return { text: '{"verdict":"confirmed","finding":"公式料金で確認できた","adopt":true,"reason":"削減可能","extra":"無視"}', provider: 'groq' }; }, now: () => new Date('2026-09-05T00:00:00.000Z'), log() {} });
  assert.equal(result.status, 'ok:検証1件 done1 rejected0 pending0'); assert.equal(calls.length, 2);
  const saved = JSON.parse(fs.readFileSync(path.join(base, 'ai-news-proposals.jsonl'), 'utf8'));
  assert.equal(saved.status, 'done'); assert.equal(saved.triageProvider, 'groq'); assert.equal(saved.evidence, 'LINE投稿');
  assert.match(fs.readFileSync(path.join(base, 'next-session.md'), 'utf8'), /AIニュース提案 \[P-0001\]/);
  assert.match(fs.readFileSync(path.join(base, 'ai-news-digest.md'), 'utf8'), /未処理の提案 0件/);
});

test('dry-runは検索と判定を行うがファイルを一切変更しない', async (t) => {
  const { home, base } = fixture(t, [proposal]);
  const files = ['ai-news-proposals.jsonl', 'ai-news-digest.md', 'next-session.md'];
  const before = Object.fromEntries(files.map((name) => [name, fs.readFileSync(path.join(base, name))]));
  const logs = [];
  await runTriage({ home, args: ['--dry-run'], fetchImpl: async () => { throw new Error('直接fetchされるべきでない'); }, search: async () => ({ answer: '不明', urls: [] }), llm: async () => ({ text: '{"verdict":"unclear","finding":"確認不能","adopt":false,"reason":"情報不足"}', provider: 'groq' }), log: (line) => logs.push(line) });
  for (const name of files) assert.deepEqual(fs.readFileSync(path.join(base, name)), before[name]);
  assert.match(logs[0], /^\[dry-run\] P-0001 unclear/);
});

test('--idはconfidenceを無視して1件だけ検証する', async (t) => {
  const low = { ...proposal, confidence: 'low' };
  const { home } = fixture(t, [low]);
  let searches = 0;
  const result = await runTriage({ home, args: ['--id', 'P-0001', '--dry-run'], search: async () => { searches += 1; return { answer: 'なし', urls: [] }; }, llm: async () => ({ text: '{"verdict":"refuted","finding":"否定","adopt":false,"reason":"根拠なし"}', provider: 'groq' }), log() {} });
  assert.equal(searches, 1); assert.equal(result.processed, 1);
});

test('1件の判定失敗を分離し、成功した1件だけ永続化する', async (t) => {
  const second = { ...proposal, id: 'P-0002', title: '正常な提案' };
  const { home, base } = fixture(t, [proposal, second]);
  const logs = [];
  let calls = 0;
  const result = await runTriage({
    home,
    args: ['--limit', '2'],
    search: async () => ({ answer: '結果', urls: [] }),
    llm: async () => ({ text: ++calls === 1 ? '不正JSON' : '{"verdict":"confirmed","finding":"確認済み","adopt":true,"reason":"有用"}', provider: 'groq' }),
    now: () => new Date('2026-09-10T00:00:00.000Z'),
    log: (line) => logs.push(line),
  });
  assert.equal(result.status, 'ok:検証1件 done1 rejected0 pending0 判定失敗1件');
  assert.match(logs[0], /^warn:P-0001 判定失敗:/);
  const saved = readSaved(base);
  assert.equal(saved[0].status, 'pending'); assert.equal(saved[0].triagedAt, undefined); assert.equal(saved[0].triageAttempts, undefined);
  assert.equal(saved[1].status, 'done'); assert.equal(saved[1].triagedAt, '2026-09-10T00:00:00.000Z');
});

test('全件の判定失敗時はerrorを返し、レコードを変更しない', async (t) => {
  const second = { ...proposal, id: 'P-0002' };
  const { home, base } = fixture(t, [proposal, second]);
  const before = fs.readFileSync(path.join(base, 'ai-news-proposals.jsonl'));
  const result = await runTriage({ home, args: ['--limit', '2'], search: async () => ({ answer: '', urls: [] }), llm: async () => ({ text: '不正応答' }), log() {} });
  assert.match(result.status, /^error:判定失敗 2件/);
  assert.deepEqual(fs.readFileSync(path.join(base, 'ai-news-proposals.jsonl')), before);
  for (const record of readSaved(base)) {
    assert.equal(record.status, 'pending'); assert.equal(record.triagedAt, undefined); assert.equal(record.triageAttempts, undefined);
  }
});

test('LLM失敗をstage付きJSONLへ追記する', async (t) => {
  const { home, base } = fixture(t, [proposal]);
  await runTriage({ home, args: [], search: async () => ({ answer: '結果', urls: [] }), llm: async () => { throw new Error('LLM停止'); }, log() {} });
  const failure = JSON.parse(fs.readFileSync(path.join(base, 'ai-news-triage-failures.jsonl'), 'utf8').trim());
  assert.equal(failure.id, proposal.id); assert.equal(failure.stage, 'llm'); assert.equal(failure.message, 'LLM停止');
});

test('LLM例外の失敗レコードに provider / model / attempt を残す', async (t) => {
  const { home, base } = fixture(t, [proposal]);
  await runTriage({ home, args: [], search: async () => ({ answer: '結果', urls: [] }),
    llm: async () => { const e = new Error('全候補が失敗しました: groq:openai/gpt-oss-120b HTTP429'); e.llmAttempt = { provider: 'openrouter', model: 'openai/gpt-oss-120b', attempt: 2, failover: true }; throw e; }, log() {} });
  const failure = JSON.parse(fs.readFileSync(path.join(base, 'ai-news-triage-failures.jsonl'), 'utf8').trim());
  assert.equal(failure.stage, 'llm');
  assert.equal(failure.provider, 'openrouter');
  assert.equal(failure.model, 'openai/gpt-oss-120b');
  assert.equal(failure.attempt, 2);
  assert.equal(failure.failover, true);
});

test('検索失敗をstage付きJSONLへ追記する', async (t) => {
  const { home, base } = fixture(t, [proposal]);
  await runTriage({ home, args: [], search: async () => { throw new Error('検索停止'); }, llm: async () => { throw new Error('呼ばれない'); }, log() {} });
  const failure = JSON.parse(fs.readFileSync(path.join(base, 'ai-news-triage-failures.jsonl'), 'utf8').trim());
  assert.equal(failure.id, proposal.id); assert.equal(failure.stage, 'search'); assert.equal(failure.message, '検索停止');
});

test('runTriageはLLMへ十分なmaxTokensを渡す', async (t) => {
  const { home } = fixture(t, [proposal]); let request;
  await runTriage({ home, args: ['--dry-run'], search: async () => ({ answer: '結果', urls: [] }),
    llm: async (value) => { request = value; return { text: '{"verdict":"unclear","adopt":false}', provider: 'groq' }; }, log() {} });
  assert.ok(request.maxTokens >= 1000);
});

test('判定JSONの解析失敗ログに応答providerを残す', async (t) => {
  const { home, base } = fixture(t, [proposal]);
  await runTriage({ home, args: [], search: async () => ({ answer: '結果', urls: [] }),
    llm: async () => ({ text: '壊れた', provider: 'openrouter' }), log() {} });
  const failure = JSON.parse(fs.readFileSync(path.join(base, 'ai-news-triage-failures.jsonl'), 'utf8').trim());
  assert.equal(failure.provider, 'openrouter');
});

test('判定JSONの解析失敗ログに応答model / attemptを残す', async (t) => {
  const { home, base } = fixture(t, [proposal]);
  await runTriage({ home, args: [], search: async () => ({ answer: '結果', urls: [] }),
    llm: async () => ({ text: '壊れた', provider: 'openrouter', model: 'openai/gpt-oss-120b', attempt: 1, failover: true }), log() {} });
  const failure = JSON.parse(fs.readFileSync(path.join(base, 'ai-news-triage-failures.jsonl'), 'utf8').trim());
  assert.equal(failure.model, 'openai/gpt-oss-120b');
  assert.equal(failure.attempt, 1);
  assert.equal(failure.failover, true);
});

test('isSelfPublishing が自社PR TIMESを検出する', () => {
  assert.ok(isSelfPublishing('https://prtimes.jp/main/html/rd/p/000000038.000055979.html'));
  assert.ok(!isSelfPublishing('https://prtimes.jp/main/html/rd/p/000000001.000000002.html'));
});

test('isSelfPublishing が自社ドメインを検出する', () => {
  assert.ok(isSelfPublishing('https://orgiast.jp/news'));
  assert.ok(isSelfPublishing('https://sub.orgiast.jp/page'));
  assert.ok(isSelfPublishing('https://www.event-shop.jp/booth'));
  assert.ok(isSelfPublishing('https://event-shop.jp/'));
  assert.ok(!isSelfPublishing('https://example.com/news'));
  assert.ok(!isSelfPublishing('https://prtimes.jp/main/html/rd/p/000000003.000000004.html'));
});

test('isSelfPublishing がタイトルから株式会社オージャストを検出する', () => {
  assert.ok(isSelfPublishing('https://external.test', '株式会社オージャスト、新サービス発表'));
  assert.ok(!isSelfPublishing('https://external.test', '他社のニュース'));
});

test('isSelfPublishing が空値やnullを安全に扱う', () => {
  assert.equal(isSelfPublishing(''), false);
  assert.equal(isSelfPublishing(null), false);
  assert.equal(isSelfPublishing(undefined), false);
});

test('自社発信のみの検索結果はLLMを呼ばずunclearを返す', async (t) => {
  const { home } = fixture(t, [proposal]);
  let llmCalled = false;
  const result = await runTriage({
    home,
    args: ['--dry-run'],
    search: async () => ({ answer: 'オージャストのプレスリリース', urls: [{ title: '新サービス発表', url: 'https://prtimes.jp/main/html/rd/p/000000038.000055979.html' }, { title: '会社案内', url: 'https://orgiast.jp/company' }] }),
    llm: async () => { llmCalled = true; return { text: '{"verdict":"confirmed","adopt":true}', provider: 'groq' }; },
    log() {},
  });
  assert.equal(llmCalled, false);
  assert.equal(result.processed, 1);
  assert.equal(result.records[0].verdict, 'unclear');
  assert.equal(result.records[0].adopt, false);
});

test('自社発信と外部URLが混在すると自社のみ除外される', async (t) => {
  const { home } = fixture(t, [proposal]);
  let passedUrls;
  const result = await runTriage({
    home,
    args: ['--dry-run'],
    search: async () => ({ answer: '複数の情報', urls: [{ title: '自社PR', url: 'https://prtimes.jp/main/html/rd/p/000000038.000055979.html' }, { title: '外部記事', url: 'https://example.test/news' }] }),
    llm: async (req) => {
      passedUrls = req.messages[1].content;
      return { text: '{"verdict":"confirmed","finding":"確認済み","adopt":true,"reason":"有用"}', provider: 'groq' };
    },
    log() {},
  });
  assert.equal(result.processed, 1);
  assert.ok(passedUrls.includes('example.test'));
  assert.ok(!passedUrls.includes('prtimes.jp'));
});

function readSaved(base) {
  return fs.readFileSync(path.join(base, 'ai-news-proposals.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
}
