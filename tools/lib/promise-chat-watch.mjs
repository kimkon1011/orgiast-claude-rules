// 事故 #100: 発言からの独立した受付。外部入出力は全て呼び出し側が渡す。
import { findMechanismClaims, parseEntityTags, checkMechanismClaims } from './mechanism-claim.mjs';
import { extractDeadline, registerPromise } from './promise-intake.mjs';
import { parseLedger } from '../promise-watch.mjs';

const line = text => String(text).replace(/\s+/g, ' ').trim();

export function deadlineRequest(message) {
  if (!message.fromKim) return null;
  const text = String(message.text).split(/\r?\n/).filter(row => !/^\s*>/.test(row)).join('\n')
    .replace(/```[\s\S]*?```|「[^」]*」|『[^』]*』/g, '');
  if (/[?？]|(?:不要|取り消し|キャンセル|しないで|完了しました|済みです)/.test(text)) return null;
  if (!/(?:まで(?:に)?|今日中|明日中)/.test(text)
    || !/(?:お願い|ください|して|進め|準備を|手配を|対応を|確認を|作成を|頼む|よろしく|を[。！!]?\s*$)/.test(text)) return null;
  return extractDeadline(text, { now: new Date(message.ts) }).deadline;
}

export async function watchPromises(messages, { state, now, config, io, post = false, postSuppressed = false }) {
  const watch = state.promiseWatch ??= { checked: [], pending: {}, notices: {} };
  const result = { registered: [], checks: [], posts: 0, attempts: 0, problems: [] };
  for (const message of messages) {
    if (Date.parse(message.ts) > now) continue;
    const key = `${message.chatID}:${message.id}`;
    if (watch.checked.includes(key) || watch.pending[key]) continue;
    const deadline = deadlineRequest(message);
    const claims = !message.fromKim && findMechanismClaims(message.text);
    if (deadline || claims?.length) watch.pending[key] = { message, deadline: deadline?.toISOString() ?? null };
    else watch.checked.push(key);
  }

  // 猶予中の依頼は発言が次の取得ページから消えても保持する。
  for (const [key, pending] of Object.entries(watch.pending)) {
    const { message } = pending;
    if (message.fromKim && now < Date.parse(message.ts) + (config.registerGraceMinutes ?? 20) * 60000) continue;
    if (!post) continue; // 読み取り・リプレイの既存モードから本番へ書かない。
    try {
      const rows = parseLedger(await io.ledger.read());
      let tasks = [];
      if (!message.fromKim && parseEntityTags(message.text).some(row => row.tag.startsWith('task:'))) {
        try { tasks = await io.readTasks(); }
        catch (error) { result.problems.push({ key, error: `タスク照合不可: ${error.message}` }); }
      }
      const check = message.fromKim ? null : checkMechanismClaims(message.text, {
        ledgerRows: rows, tasks, now,
      });
      if (check) result.checks.push({ messageId: message.id, chatID: message.chatID, ...check });
      if (check?.ok) {
        watch.checked.push(key); delete watch.pending[key]; continue;
      }
      const deadline = pending.deadline ? new Date(pending.deadline)
        : extractDeadline(message.text, { now: new Date(message.ts) }).deadline;
      let text, needsInbox = false;
      if (deadline) {
        // 直前の読み取りと、同じ回に追記した行の双方で重複を防ぐ。
        let row = rows.find(row => row.chat === message.chatID && row.deadline === deadline.getTime());
        if (message.fromKim && row) {
          watch.checked.push(key); delete watch.pending[key]; continue;
        }
        if (!row) {
          const registered = await registerPromise({ from: message.text, executor: 'ふわ',
            doneWhen: line(message.text), chat: message.chatID, now: new Date(now), receivedAt: new Date(message.ts),
            deadline, declarer: '見張り' }, io.ledger);
          row = { promiseId: registered.id };
          result.registered.push({ ...registered, chatID: message.chatID, messageId: message.id });
          text = `${message.fromKim ? 'ふわの登録が無かったため' : '仕組みの主張に有効な実体の札が無かったため（実体なし）'}、${row.promiseId} として代理登録しました`;
        } else text = `仕組みの主張に有効な実体の札がありません（実体なし）。照合対象の既存行は ${row.promiseId} です`;
        text += `（期限 ${deadline.toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' })}）｜${line(message.text).slice(0, 160)}`;
      } else {
        text = `【実体なし・期限不明】仕組みの主張に有効な実体の札がありません｜${line(message.text).slice(0, 160)}`;
        needsInbox = true;
      }
      watch.notices[key] = { chatID: message.chatID, text, needsInbox };
      watch.checked.push(key); delete watch.pending[key];
    } catch (error) {
      result.problems.push({ key, error: error.message });
      await io.inbox(`約束の代理登録・照合が停止: ${error.message}｜${line(message.text).slice(0, 160)}`, `promise-chat:${key}:error`);
    }
  }

  for (const [key, notice] of Object.entries(watch.notices)) {
    if (!post) break;
    if (notice.needsInbox && !notice.inboxed) {
      await io.inbox(notice.text, `promise-chat:${key}`);
      notice.inboxed = true;
    }
    if (postSuppressed || result.attempts >= (config.maxPostsPerRun ?? 3)) continue;
    result.attempts++;
    try {
      await io.send({ chatID: notice.chatID, text: notice.text });
      result.posts++;
    } catch (error) {
      await io.inbox(`${notice.text}｜元チャットへ送信できません: ${error.message}`, `promise-chat:${key}:send-failed`);
      result.problems.push({ key, error: error.message });
    }
    delete watch.notices[key];
  }
  return result;
}

// runOnce の実運用用。必要な発言がある回だけ Drive を開く。
export function promiseChatIo({ getDrive, send, inbox }) {
  let drive;
  const get = async () => drive ??= await getDrive();
  return {
    ledger: {
      async read() { const row = await (await get()).read('promise-ledger.md'); return row.text ?? ''; },
      async write(text) { await (await get()).write('promise-ledger.md', text); },
    },
    async readTasks() {
      const row = await (await get()).read('task-inventory.json');
      return row.text ? JSON.parse(row.text) : []; // 照合できないタスクは合格にしない。
    },
    send, inbox,
  };
}
