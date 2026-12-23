#!/usr/bin/env node
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCsv, loadGscClicks, loadProofFlags, classify, triage,
  loadScoreboardResults, summarizeScoreboard, verifyReadback,
  renderTriageMarkdown, renderScoreboardMarkdown,
} from './x0086-gsc-triage.mjs';

test('parseCsv: 引用符内のカンマ・改行・CRLF を処理する', () => {
  const rows = parseCsv('a,b,c\r\n"x,1",2,3\r\n"改行\n込み",y,z\n');
  assert.deepEqual(rows[1], ['x,1', '2', '3']);
  assert.equal(rows[2][0], '改行\n込み');
  // 末尾行も取りこぼさない
  assert.equal(rows[2][2], 'z');
});

test('loadGscClicks: 日本語列名と引用符付きカンマ数値を読む', () => {
  // GSC UI書き出しは素の数値。カンマ付きは引用符で1フィールドになる形のみ想定する
  const csv = 'ページ,クリック数,表示回数\nhttps://a/,"1,234",500\nhttps://b/,50,900\n';
  const m = loadGscClicks(csv);
  assert.equal(m['https://a/'], 1234);
  assert.equal(m['https://b/'], 50);
});

test('loadGscClicks: 英語列名でも読める', () => {
  const m = loadGscClicks('page,clicks\nhttps://x/,7\n');
  assert.equal(m['https://x/'], 7);
});

test('loadProofFlags: yes/no/unknown を判別する', () => {
  const csv = 'url,施工写真,実績,機械可読\nhttps://a/,yes,yes,yes\nhttps://b/,no,no,yes\nhttps://c/,yes,no,no\n';
  const m = loadProofFlags(csv);
  assert.equal(m['https://a/'].photos, 'yes');
  assert.equal(m['https://b/'].cases, 'no');
  assert.equal(m['https://c/'].readable, 'no');
});

test('classify: 証明フラグから3分類・未照会を決める', () => {
  assert.equal(classify({ photos: 'yes', cases: 'yes', readable: 'yes' }), 'A');
  assert.equal(classify({ photos: 'no', cases: 'no', readable: 'yes' }), 'B');
  assert.equal(classify({ photos: 'yes', cases: 'no', readable: 'no' }), 'C');
  assert.equal(classify({ photos: 'no', cases: 'no', readable: 'no' }), 'B');
  assert.equal(classify(undefined), '未照会');
  assert.equal(classify({ photos: 'yes', cases: 'no', readable: 'unknown' }), '未照会');
  assert.equal(classify({ photos: 'unknown', cases: 'no', readable: 'yes' }), '未照会');
});

test('triage: 減ったページだけを減少量順に上位N件', () => {
  const before = { a: 100, b: 50, c: 80, d: 10 };
  const after = { a: 60, b: 55, c: 40, d: 10 };
  const proof = { c: { photos: 'yes', cases: 'yes', readable: 'yes' } };
  const rows = triage(before, after, proof, 2);
  // a:-40, c:-40 → 同減少量。b/d は増加・不変で対象外
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => r.delta < 0));
  assert.ok(['a', 'c'].includes(rows[0].url.replace('https://', '')) === true || rows[0].url === 'a' || rows[0].url === 'c');
  const catA = rows.find(r => r.url === 'c');
  assert.equal(catA.category, 'A');
  const catB = rows.find(r => r.url === 'a');
  assert.equal(catB.category, '未照会');
});

test('triage: 上限topNを超える行を切り詰める', () => {
  const before = { p1: 100, p2: 90, p3: 80 };
  const after = { p1: 0, p2: 0, p3: 0 };
  assert.equal(triage(before, after, {}, 2).length, 2);
});

test('loadScoreboardResults: 列名違い・引用符付き質問を読む', () => {
  const csv = 'question_no,question,engine,orgiast_listed,orgiast_url,cited_domains\n1,"ブース,費用",google-proxy,no,,imitsu.jp|hdt.co.jp\n';
  const rows = loadScoreboardResults(csv);
  assert.equal(rows[0].question, 'ブース,費用');
  assert.equal(rows[0].orgiast_listed, 'no');
  assert.equal(rows[0].cited_domains, 'imitsu.jp|hdt.co.jp');
});

test('summarizeScoreboard: 測定済み数と指名率をunknownを分けて数える', () => {
  const rows = [
    { engine: 'google-proxy', orgiast_listed: 'yes', question_no: '1', cited_domains: 'orgiast.jp' },
    { engine: 'google-proxy', orgiast_listed: 'no', question_no: '2', cited_domains: 'a.jp' },
    { engine: 'google-proxy', orgiast_listed: 'unknown', question_no: '3', cited_domains: '' },
  ];
  const s = summarizeScoreboard(rows);
  assert.equal(s.byEngine['google-proxy'].total, 3);
  assert.equal(s.byEngine['google-proxy'].measured, 2);
  assert.equal(s.byEngine['google-proxy'].listed, 1);
  assert.equal(s.questionCount, 3);
  assert.equal(s.domainCount['a.jp'], 1);
});

test('renderScoreboardMarkdown: 測定済み列と率を出す', () => {
  const md = renderScoreboardMarkdown(summarizeScoreboard([
    { engine: 'gemini', orgiast_listed: 'yes', question_no: '1', cited_domains: 'orgiast.jp' },
    { engine: 'gemini', orgiast_listed: 'no', question_no: '2', cited_domains: 'x.jp' },
    { engine: 'gemini', orgiast_listed: 'unknown', question_no: '3', cited_domains: '' },
  ]));
  assert.match(md, /測定済み/);
  assert.match(md, /50\.0%/); // yes1 / 測定済み2。unknownは分母に入れない
});

test('verifyReadback: 正常データは全項目PASS', () => {
  const md = renderTriageMarkdown(triage({ a: 100 }, { a: 40 }, {}, 10), '前', '後');
  const rows = Array.from({ length: 15 }, (_, i) => ({
    question_no: String(i + 1), question: `q${i + 1}`, engine: 'gemini',
    orgiast_listed: 'no', orgiast_url: '', cited_domains: 'x.jp',
  }));
  const res = verifyReadback(md, rows, { questions: 15, top: 10 });
  assert.equal(res.failures.length, 0);
  assert.ok(res.passes.length >= 3);
});

test('verifyReadback: 質問不足・判定無しはFAIL', () => {
  const md = renderTriageMarkdown([], '前', '後');
  const rows = [
    { question_no: '1', question: 'q1', engine: 'gemini', orgiast_listed: 'no', orgiast_url: '', cited_domains: 'x.jp' },
    { question_no: '2', question: 'q2', engine: 'gemini', orgiast_listed: '', orgiast_url: '', cited_domains: '' },
  ];
  const res = verifyReadback(md, rows, { questions: 15, top: 10 });
  assert.ok(res.failures.some(f => f.includes('質問2件')));
  assert.ok(res.failures.some(f => f.includes('判定無し')));
});
