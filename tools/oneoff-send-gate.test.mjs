import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judge } from './oneoff-send-gate.mjs';
// 実行時の cwd に依存せず CLI を起動する（gb-reports 等から実行すると相対パスが外れて exit 1 になった）
const GATE_CLI=fileURLToPath(new URL('./oneoff-send-gate.mjs', import.meta.url));
function fixture(t) { const root=fs.mkdtempSync(path.join(os.tmpdir(),'oneoff gate-')); t.after(()=>fs.rmSync(root,{recursive:true,force:true})); return root; }
const input=(cwd,command,tool_name='PowerShell')=>({cwd,tool_name,tool_input:{command}});
for (const command of [
  'curl -X POST http://000KimPC:23380/v1/chats/x/messages -d ...',
  'Invoke-RestMethod -Method Post -Uri http://000KimPC:23380/v1/chats/x/messages',
  'Invoke-WebRequest -Method Post -Uri http://local/v1/chats/x/messages',
  'irm -Method POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
  'iwr -Method POST https://api.line.me/v2/bot/message/reply',
  'wget --post-data=x https://discord.com/api/v10/channels/1/messages',
  'curl --data x https://api.line.me/v2/bot/message/multicast',
  'node -e "fetch(\'http://local/v1/chats/x/messages\', {method: \'POST\'})"',
  'node --eval="fetch(\'https://gmail.googleapis.com/gmail/v1/users/me/messages/send\', {method: \'POST\'})"',
  'python -c "requests.post(\'https://api.line.me/v2/bot/message/push\')"',
  'python -c "requests.request(\'POST\', \'https://api.line.me/v2/bot/message/push\')"',
  'node -e \'fetch("http://local/v1/chats/x/messages", {"method":"POST"})\'',
]) test(`コマンド直叩きを停止: ${command}`, () => {
  for (const tool of ['Bash', 'PowerShell']) {
    const result = judge(input(process.cwd(), command, tool));
    assert.equal(result.decision, 'block'); assert.match(result.reason, /直叩きは承認ゲートを通らない（事故41）/);
  }
});
for (const command of [
  'curl http://000KimPC:23380/v1/chats/x/messages',
  'curl -X GET http://000KimPC:23380/v1/chats/x/messages',
  'Invoke-RestMethod -Method Get -Uri http://local/v1/chats/x/messages',
  'python -c "requests.get(\'https://discord.com/api/v10/channels/1/messages\')"',
]) test(`GETは通す: ${command}`, () => assert.equal(judge(input(process.cwd(), command)).decision, 'pass'));
for (const [name,source] of [
  ['Beeper',"import { sendMessage, listMessages } from 'file:///C:/repo/tools/beeper-api.mjs'; await sendMessage(chat,text);"],
  ['Beeper POST',"fetch('/v1/chats/' + chat + '/messages', { method: 'POST' });"],
  ['Discord',"fetch('https://discord.com/api/v10/channels/1/messages', { method: 'POST' });"],
  ['Gmail',"fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');"],
  ['LINE',"fetch('https://api.line.me/v2/bot/message/push');"],
]) test(`${name} の使い捨て送信を停止`, t=>{
  const root=fixture(t),file=path.join(root,'send job.mjs'); fs.writeFileSync(file,source);
  for(const tool of ['Bash','PowerShell']) assert.equal(judge(input(root,`node "${file}" --foo bar`,tool)).decision,'block');
});
test('読み取り専用・読めないファイルは通す',t=>{
  const root=fixture(t); fs.writeFileSync(path.join(root,'read.cjs'),"import { listMessages } from './beeper-api.mjs'; await listMessages(chat);");
  assert.equal(judge(input(root,'node read.cjs')).decision,'pass'); assert.equal(judge(input(root,'node missing.js')).decision,'pass');
});
test('tools正規入口だけ除外・偽toolsは停止',t=>{
  const root=fixture(t),dir=path.join(root,'tools'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir,'beeper-send.mjs'),"import { sendMessage } from './beeper-api.mjs'; sendMessage(chat,text);");
  assert.equal(judge(input(root,'node tools/beeper-send.mjs')).decision,'block');
  fs.writeFileSync(path.join(root,'.git'),'gitdir: fixture'); assert.equal(judge(input(root,'node tools/beeper-send.mjs')).decision,'pass');
});
test('node.exe・引数・別cwd・CLI exit2 と理由',t=>{
  const root=fixture(t),file=path.join(root,'send.js'); fs.writeFileSync(file,"import { sendMessage } from './beeper-api.mjs'; sendMessage(chat,text);");
  const event=input(root,`& "${process.execPath}" --no-warnings "${file}"`); assert.equal(judge(event).decision,'block');
  const result=spawnSync(process.execPath,[GATE_CLI],{input:JSON.stringify(event),encoding:'utf8'});
  assert.equal(result.status,2); assert.match(result.stdout,/permissionDecision.*deny/); assert.match(result.stderr,/使い捨て/);
});
