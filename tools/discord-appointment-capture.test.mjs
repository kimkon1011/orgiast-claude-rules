import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { capture, parseTemplate, detectMessages } from './discord-appointment-capture.mjs';
test('澤山さん定型から会社・担当・メール・日時を抽出',()=>{const x=parseTemplate('企業名：不二化成株式会社\nアポ取得日：2026/12/8 14:00\nご担当者：森様\nメールアドレス：n-mori@fuji-kasei.com\nヒアリング内容：他社事例');assert.equal(x.client,'不二化成株式会社');assert.equal(x.email,'n-mori@fuji-kasei.com');assert.match(x.appointment,/12\/8/);});
test('全種類のDiscordチャットから送付依頼を検出',()=>{const chats=[{id:'guild'},{id:'group'},{id:'dm'}], h=new Map(chats.map(c=>[c.id,[{id:c.id,text:'URLの送付お願い',timestamp:'2026-11-26T00:00:00Z'}]]));assert.equal(detectMessages(chats,h,Date.parse('2026-11-25')).length,3);});

test('会議案内の下書きにはAI注記を付けない', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fixture-draft-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const text = 'アポ獲得 企業名：架空テスト窓口 連絡先：fixture@example.invalid';
  assert.ok(parseTemplate(text).email);
  const api = {
    getAccounts: async () => [{ id: 'fixture', network: 'discord' }],
    listChats: async () => ({ items: [{ id: 'room' }] }),
    listMessages: async () => ({ items: [{ id: 'msg', text, timestamp: new Date().toISOString() }] }),
  };
  assert.equal((await capture({ api, home, root: home })).created, 1);
  const item = JSON.parse(fs.readFileSync(path.join(home, 'inbox', 'dc-room-msg-1.json'), 'utf8'));
  const draft = fs.readFileSync(item.body_path, 'utf8');
  assert.match(draft, /オンラインお打ち合わせのご案内/);
  assert.doesNotMatch(draft, /AIが/);
});
