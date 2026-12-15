#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { DEFAULT_KEY, mintDwdToken } from './lib/gmail-auth.mjs';
import { encodedWord, GMAIL_COMPOSE_SCOPE, GMAIL_READONLY_SCOPE, DEFAULT_USER } from './gmail-draft.mjs';
import { getDriveToken, getLocalGoogleToken, driveApi } from './lib/drive-auth.mjs';
import { gwsFetch } from './lib/gws-proxy.mjs';
import { loadLedger } from './internal-recipient-gmail-guard.mjs';
import { addItem } from './kim-inbox.mjs';
import { resolveOutDir as resolveMailOutDir } from './mail-watch-dwd.mjs';
import { checkAttachments, loadConfig, sha256 } from './lib/confidential-attachment.mjs';
import { gmailJson, fetchAttachments, attachmentParts, messageHeaders, hasExternalRecipient, decodeMimeSubject, isProxyReadFailure } from './lib/confidential-attachment-gmail.mjs';

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const USAGE = '使い方: node tools/confidential-attachment-watch.mjs [--dry-run] [--drive-hours <時間:既定48>] [--audit-sent --days <日数:既定7> --max <対象メール数:全アカウント合計>] [--json]\n通常実行は下書き件名・Drive名を変更し社内報告します。--dry-run / --audit-sent は読み取りのみ。';
const safeId = value => String(value).replace(/[^A-Za-z0-9_.-]/gu, '_');
const line = value => String(value ?? '').replace(/[\r\n]+/gu, ' ');
const isUninspected = item => ['no_text', 'garbled', 'too_large', 'extract_error'].includes(item.kind);
async function forEachConcurrent(items, concurrency, visit) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) await visit(items[next++]);
  }));
}
function writeAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, value, { mode: 0o600 }); fs.renameSync(temp, file);
}

export function markSubject(raw, subject, prefix) {
  // latin1 の往復で本文・添付のオクテットを保つ。折り返し Subject も全体を置換する。
  const bytes = Buffer.from(raw, 'base64url'), source = bytes.toString('latin1');
  const split = /\r?\n\r?\n/u.exec(source);
  if (!split) throw new Error('元メールのヘッダ境界がありません');
  const headers = source.slice(0, split.index), tail = source.slice(split.index);
  if (decodeMimeSubject(subject).startsWith(prefix)) return raw;
  const chunks = []; let chunk = '';
  for (const char of prefix + decodeMimeSubject(subject).replace(/[\r\n]/gu, ' ')) {
    if (Buffer.byteLength(chunk + char) > 42) { chunks.push(chunk); chunk = ''; }
    chunk += char;
  }
  chunks.push(chunk);
  const eol = headers.includes('\r\n') ? '\r\n' : '\n';
  const replacement = `Subject: ${chunks.map(encodedWord).join(`${eol} `)}`;
  const pattern = /^Subject:[^\r\n]*(?:\r?\n[ \t][^\r\n]*)*/gimu;
  let used = false;
  const updated = headers.replace(pattern, () => { if (used) throw new Error('Subject ヘッダが重複しています'); used = true; return replacement; });
  return Buffer.from((used ? updated : `${updated}${eol}${replacement}`) + tail, 'latin1').toString('base64url');
}

function acquireLock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, 'wx', 0o600); fs.writeFileSync(fd, String(process.pid));
      return () => { fs.closeSync(fd); if (fs.readFileSync(file, 'utf8') === String(process.pid)) fs.unlinkSync(file); };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const pid = Number(fs.readFileSync(file, 'utf8'));
      try { if (!Number.isInteger(pid) || pid <= 0) throw new Error('ロックの所有者が不明です'); process.kill(pid, 0); }
      catch (probe) { if (probe.code === 'ESRCH') { fs.unlinkSync(file); continue; } }
      throw new Error('別の confidential-attachment-watch が実行中です');
    }
  }
  throw new Error('見回りロックを取得できません');
}

export function renderStatus(result) {
  const rows = [`# 添付の社内情報見回り`, `計測時刻: ${result.checkedAt}`, `モード: ${result.mode}`, '取得元: Gmail DWD / Drive DWD（全ドライブ）'];
  for (const [name, stage] of Object.entries(result.stages)) {
    rows.push(`\n## ${name}`, stage.errors.length ? '件数・ヒット: 未計測（一部の取得・検査・処理に失敗）' : `件数: ${stage.checked} / ヒット: ${stage.hits.length} / 再利用: ${stage.cached}`);
    for (const hit of stage.hits) {
      const rb = hit.renameBlocked ? '【改名できず】' : '';
      const replacement = hit.oldId ? ` / 旧ID: ${line(hit.oldId)} / 新ID: ${line(hit.newDraftId)} / バックアップ: ${line(hit.backup)}` : '';
      rows.push(`- ${rb}${line(hit.user || '')} ${line(hit.id)}: ${line(hit.name || hit.subject)} / ${hit.blocked.map(item => `${line(item.name)}: ${item.hits.map(mark => mark.word).join('・')}`).join('、')}${replacement}`);
    }
    rows.push(`未検査（文字なし・文字化け・取得不可・抽出失敗）: ${(stage.uninspected ?? []).length}件`);
    for (const item of stage.uninspected ?? []) {
      const reason = item.kind === 'too_large' ? `大きすぎて取得不可（${Math.ceil((item.size ?? 0) / 1024)} KB）` : item.kind;
      rows.push(`- 未検査: ${line(item.id)} ${line(item.subject)} / ${line(item.name)} (${reason})`);
    }
    for (const error of stage.errors) rows.push(`- 未計測: ${line(error.id)} ${line(error.error)}`);
  }
  if (result.limitReached) rows.push(`\n監査上限: ${result.max}件で終了（残りは未走査）`);
  return rows.join('\n') + '\n';
}

export async function runWatch({ dryRun = false, auditSent = false, days = 7, driveHours = 48, max, deps = {} } = {}) {
  if (![days, driveHours].every(value => Number.isFinite(value) && value > 0)) throw new Error('日数・時間は正の数で指定してください');
  if (max !== undefined && (!auditSent || !Number.isSafeInteger(max) || max < 1)) throw new Error('--max は --audit-sent と正の整数で指定してください');
  const home = deps.home ?? os.homedir(), config = deps.config ?? loadConfig();
  const checkedAt = new Date(deps.now ?? Date.now()).toISOString();
  const stateFile = path.join(home, '.claude/state/confidential-attachment-watch.json');
  const readOnly = dryRun || auditSent, release = acquireLock(`${stateFile}.lock`);
  const reports = deps.reportsDir ?? (deps.home ? path.join(home, 'gb-reports') : path.dirname(resolveMailOutDir()));
  const result = { ok: true, checkedAt, mode: auditSent ? 'audit-sent' : dryRun ? 'dry-run' : 'watch', stages: {} };
  const stage = name => (result.stages[name] ??= { checked: 0, cached: 0, hits: [], uninspected: [], errors: [] });
  const fail = (target, id, error) => { target.errors.push({ id, error: error.message }); result.ok = false; };
  const fetchImpl = deps.fetchImpl ?? gwsFetch;
  const configHash = sha256(JSON.stringify({ config, inspectorVersion: 2 }));
  const attachmentCache = new Map(), extractionCache = new Map();
  const extractDeps = { ...deps.extractDeps, extractErrorKind: 'extract_error', ...(auditSent ? { extractionCache } : {}) };
  const reportUnreadable = (target, id, subject, check) => {
    for (const item of check.unreadable.filter(isUninspected)) target.uninspected.push({ id, name: item.name, kind: item.kind, ...(item.size !== undefined ? { size: item.size } : {}), ...(subject ? { subject: decodeMimeSubject(subject) } : {}) });
    const errors = check.unreadable.filter(item => !isUninspected(item));
    if (errors.length) fail(target, id, new Error(`添付を読めません: ${errors.map(item => item.name).join('、')}`));
    return errors.length === 0;
  };
  const progress = deps.stderr ?? (text => console.error(text));
  let auditListed = 0, auditCompleted = 0;
  let state = { messages: {}, processed: {}, drive: {}, actions: {}, attachments: {} };
  const save = () => { if (!readOnly) writeAtomic(stateFile, JSON.stringify(state, null, 2) + '\n'); };
  const finish = () => {
    result.status = renderStatus(result);
    if (!readOnly) {
      result.statusFile = path.join(reports, 'confidential-attachment-watch', `status-${safeId(deps.hostname ?? os.hostname())}.md`);
      writeAtomic(result.statusFile, result.status);
    }
    return result;
  };
  const inbox = async (key, text) => (deps.addItem ?? addItem)(home, { kind: 'info', forceKind: true, source: 'confidential-attachment-watch', from: deps.hostname ?? os.hostname(), dedupeKey: key, text });
  try {
    if (fs.existsSync(stateFile)) state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) };
    for (const user of config.users) {
      if (auditSent && max !== undefined && auditListed >= max) break;
      const target = stage(`${auditSent ? '送信済み' : '下書き'} ${user}`);
      try {
        const getToken = deps.getToken ?? (options => mintDwdToken({ ...options, keyPath: DEFAULT_KEY, fetchImpl }));
        const token = await getToken({ user, scope: GMAIL_READONLY_SCOPE });
        const options = { token, fetchImpl, user, allowedUsers: config.users, directFetch: deps.directFetch, localTokenOptions: deps.localTokenOptions,
          allowTooLarge: true, unavailableAttachments: state.attachments,
          rememberUnavailable: (key, value) => { state.attachments[key] = value; if (!dryRun) writeAtomic(stateFile, JSON.stringify(state, null, 2) + '\n'); },
          ...(auditSent ? { attachmentCache } : {}) };
        let composeToken, pageToken;
        const collection = auditSent ? 'messages' : 'drafts', query = auditSent ? `in:sent has:attachment newer_than:${days}d` : 'in:drafts has:attachment';
        do {
          const params = new URLSearchParams({ q: query, maxResults: String(auditSent && max !== undefined ? Math.min(100, max - auditListed) : 100), ...(pageToken ? { pageToken } : {}) });
          if (auditSent) progress(`[audit-sent] ${user}: 一覧取得、完了 ${auditCompleted}件 / 検査 ${target.checked}件`);
          const listed = await gmailJson(`/${collection}?${params}`, options);
          const entries = (listed[collection] ?? []).slice(0, auditSent && max !== undefined ? max - auditListed : undefined);
          if (auditSent) auditListed += entries.length;
          await forEachConcurrent(entries, 2, async entry => {
            try {
              if (auditSent) {
                const metadata = await gmailJson(`/messages/${encodeURIComponent(entry.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Bcc`, options);
                if (!hasExternalRecipient(messageHeaders(metadata), (deps.loadLedger ?? loadLedger)())) return;
              }
              const full = await gmailJson(`/${collection}/${encodeURIComponent(entry.id)}?format=full`, options);
              const message = auditSent ? full : full.message, headers = messageHeaders(message);
              if (!message?.id) throw new Error('メール ID を取得できません');
              if (!hasExternalRecipient(headers, (deps.loadLedger ?? loadLedger)())) return;
              const messageKey = `${user}:${message.id}`;
              const fingerprint = sha256(JSON.stringify({ configHash, parts: attachmentParts(message.payload) }));
              const cached = !readOnly && state.messages[messageKey];
              const check = cached?.fingerprint === fingerprint ? cached.check : await checkAttachments(await fetchAttachments(message, options), { config, deps: extractDeps });
              if (cached?.fingerprint === fingerprint) target.cached++;
              target.checked++;
              const cacheable = reportUnreadable(target, entry.id, headers.subject, check);
              if (check.blocked.length) {
                const hit = { id: entry.id, user, subject: headers.subject, blocked: check.blocked };
                target.hits.push(hit);
                if (!readOnly) {
                  const eventKey = `${messageKey}:${sha256(JSON.stringify(check.blocked.map(item => [item.sha256, item.name, item.hits])))}`;
                  const action = state.actions[eventKey] ??= { dedupeKey: eventKey };
                  if (!decodeMimeSubject(headers.subject).startsWith(config.subjectPrefix) && !action.replaced) {
                    const original = await gmailJson(`/drafts/${encodeURIComponent(entry.id)}?format=raw`, options);
                    if (!original.message?.raw || original.message.id !== message.id) throw new Error('検査後に下書きが変わりました。次回再検査します');
                    if (!action.backup) {
                      action.backup = path.join(home, '.claude/state/confidential-attachment-watch/backup', `${safeId(entry.id)}-${Date.now()}.eml`);
                      writeAtomic(action.backup, Buffer.from(original.message.raw, 'base64url')); save();
                    }
                    action.oldId = entry.id;
                    composeToken ??= await getToken({ user, scope: GMAIL_COMPOSE_SCOPE });
                    const newRaw = markSubject(original.message.raw, headers.subject ?? '', config.subjectPrefix);
                    const created = await gmailJson('/drafts', { token: composeToken, fetchImpl, method: 'POST', body: { message: { raw: newRaw, ...(original.message.threadId ? { threadId: original.message.threadId } : {}) } } });
                    if (!created.id) throw new Error('新しい下書きの作成に失敗しました');
                    action.newDraftId = created.id;
                    // 新しい下書きを読み戻して Subject を確認
                    const readback = await gmailJson(`/drafts/${encodeURIComponent(created.id)}?format=full`, { token: composeToken, fetchImpl });
                    const readSubject = decodeMimeSubject(messageHeaders(readback.message ?? readback).subject ?? '');
                    if (!readSubject.startsWith(config.subjectPrefix)) {
                      // 不一致: 新しい下書きを削除し元を残す
                      const delUrl = `https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(created.id)}`;
                      const deleted = await fetchImpl(delUrl, { method: 'DELETE', headers: { Authorization: `Bearer ${composeToken}` } });
                      if (!deleted.ok) throw new Error(`確認不一致の新しい下書きを削除できません (${deleted.status})`);
                      action.verificationFailed = true;
                      save();
                      throw new Error('新しい下書きの件名確認が不一致');
                    } else {
                      // 一致: 元の下書きを削除
                      const delUrl = `https://gmail.googleapis.com/gmail/v1/users/me/drafts/${encodeURIComponent(entry.id)}`;
                      const deleted = await fetchImpl(delUrl, { method: 'DELETE', headers: { Authorization: `Bearer ${composeToken}` } });
                      if (!deleted.ok) throw new Error(`元の下書きを削除できません (${deleted.status})`);
                      action.updatedMessageId = created.message?.id;
                      action.replaced = true;
                      if (action.updatedMessageId) {
                        const newKey = `${user}:${action.updatedMessageId}`;
                        state.actions[`${newKey}:${eventKey.slice(messageKey.length + 1)}`] = action;
                        if (cacheable) state.messages[newKey] = { fingerprint, check };
                      }
                      // 報告が失敗して再実行されても、削除済みの旧下書きが一覧に一時的に残る場合は再取得しない。
                      if (cacheable) state.messages[messageKey] = { fingerprint, check };
                      save();
                    }
                  }
                  if (action.oldId) Object.assign(hit, { oldId: action.oldId, newDraftId: action.newDraftId, backup: action.backup });
                  const detail = check.blocked.map(item => `${item.name}: ${item.hits.map(hit => hit.word).join('・')}`).join('\n');
                  if (!action.inbox) {
                    await inbox(`confidential-attachment:${action.dedupeKey ?? eventKey}`, `送らないでください。下書きの添付に社内情報を検出しました。\n旧下書きID: ${action.oldId}\n新下書きID: ${action.newDraftId}\n件名: ${headers.subject}\n宛先: ${[headers.to, headers.cc, headers.bcc].filter(Boolean).join(', ')}\n${detail}\n取り消し方: ${action.backup ? `バックアップ「${action.backup}」の .eml から下書きを作り直し、新しい下書きを削除してください。` : '既に印付きです。この見回り以前のバックアップを確認してください。'}原価入り添付を差し替えてから再検査してください。`);
                    action.inbox = true; save();
                  }
                  if (!action.outbox) {
                    writeAtomic(path.join(reports, 'push-outbox', `confidential-attachment-${safeId(entry.id)}.md`), `送らないでください。添付に社内情報を検出しました。\n旧下書き: ${action.oldId}\n新下書き: ${action.newDraftId}\nバックアップ: ${action.backup}\n${detail}\n`);
                    action.outbox = true; save();
                  }
                  for (const item of check.results) state.processed[`${messageKey}:${item.sha256}`] = { at: checkedAt, draftId: entry.id };
                  if (action.updatedMessageId) {
                    const newKey = `${user}:${action.updatedMessageId}`;
                    state.actions[`${newKey}:${eventKey.slice(messageKey.length + 1)}`] = action;
                    // 件名だけの更新後は次回 full を読み、添付 ID が同じならキャッシュを使う。
                    if (cacheable) state.messages[newKey] = { fingerprint, check };
                    for (const item of check.results) state.processed[`${newKey}:${item.sha256}`] = { at: checkedAt, draftId: entry.id };
                  }
                }
              }
              if (!readOnly && cacheable) {
                state.messages[messageKey] = { fingerprint, check };
                for (const item of check.results) state.processed[`${messageKey}:${item.sha256}`] = { at: checkedAt, draftId: entry.id };
                save();
              }
            } catch (error) { fail(target, entry.id, error); }
            finally {
              if (auditSent) { auditCompleted++; progress(`[audit-sent] ${user}: 完了 ${auditCompleted}/${auditListed}件 / 検査 ${target.checked}件 / ヒット ${target.hits.length}件 / 未検査 ${target.uninspected.length}件 / エラー ${target.errors.length}件`); }
            }
          });
          if (auditSent && max !== undefined && auditListed >= max) { result.max = max; result.limitReached = true; break; }
          pageToken = listed.nextPageToken;
        } while (pageToken);
      } catch (error) { fail(target, user, error); }
    }
    if (!auditSent) {
      const target = stage('Drive PDF');
      try {
        // 既存の DWD/proxy は drive スコープを使う。dry-run は下の GET 以外へ進まない。
        const token = await (deps.getDriveToken ?? getDriveToken)({ impersonate: DEFAULT_USER });
        const api = async (url, options = {}) => (deps.driveApi ?? driveApi)(token, url, { ...options, signal: AbortSignal.timeout(30000) });
        const since = new Date(Date.parse(checkedAt) - driveHours * 3600000).toISOString();
        let pageToken;
        do {
          const params = new URLSearchParams({ q: `mimeType='application/pdf' and trashed=false and (createdTime > '${since}' or modifiedTime > '${since}')`, supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', corpora: 'allDrives', pageSize: '100', fields: 'nextPageToken,incompleteSearch,files(id,name,modifiedTime,version,capabilities(canRename))', ...(pageToken ? { pageToken } : {}) });
          const listed = await (await api(`${DRIVE}?${params}`)).json();
          if (listed.incompleteSearch) fail(target, 'allDrives', new Error('全ドライブの検索が未完了です'));
          for (const file of listed.files ?? []) {
            try {
              if (file.name.startsWith(config.renamePrefix) || !/見積|御見積|請求|estimate|quote/iu.test(file.name)) continue;
              const previous = state.drive[file.id];
              if (!readOnly && previous?.done && previous.version === file.version && previous.modifiedTime === file.modifiedTime && previous.name === file.name && previous.configHash === configHash) {
                target.cached++;
                if (previous.check) reportUnreadable(target, file.id, undefined, previous.check);
                continue;
              }
              const mediaUrl = `${DRIVE}/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`;
              let mediaResponse;
              try { mediaResponse = await api(mediaUrl); }
              catch (error) {
                if (!deps.signal?.aborted && config.users.includes(DEFAULT_USER) && DEFAULT_USER !== 'kim@orgiast.jp' && isProxyReadFailure(error)) {
                  const localToken = await (deps.getLocalGoogleToken ?? getLocalGoogleToken)({ ...(deps.localTokenOptions ?? {}), impersonate: DEFAULT_USER, scope: 'https://www.googleapis.com/auth/drive', signal: deps.signal });
                  if (localToken) {
                    mediaResponse = await (deps.directFetch ?? globalThis.fetch)(mediaUrl, { method: 'GET', headers: { Authorization: `Bearer ${localToken}` }, signal: deps.signal, redirect: 'error' });
                    if (!mediaResponse.ok) throw Object.assign(new Error(`Drive API GET 失敗 (${mediaResponse.status})`), { status: mediaResponse.status });
                  } else throw error;
                } else throw error;
              }
              const data = Buffer.from(await mediaResponse.arrayBuffer());
              const check = await checkAttachments([{ name: file.name, mimeType: 'application/pdf', data }], { config, deps: deps.extractDeps }); target.checked++;
              const cacheable = reportUnreadable(target, file.id, undefined, check);
              if (check.blocked.length) {
                const hit = { id: file.id, name: file.name, blocked: check.blocked };
                target.hits.push(hit);
                if (!readOnly) {
                  const record = state.drive[file.id] = { ...previous, originalName: previous?.originalName ?? file.name, name: file.name, version: file.version, modifiedTime: file.modifiedTime, configHash, sha256: check.results[0].sha256, check, done: false }; save();
                  let renameSucceeded = false;
                  if (file.capabilities?.canRename) {
                    try {
                      await api(`${DRIVE}/${encodeURIComponent(file.id)}?supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: config.renamePrefix + file.name }) });
                      renameSucceeded = true;
                    } catch (error) {
                      if (/403/u.test(error?.message ?? '') || error?.status === 403) {
                        hit.renameBlocked = true;
                        record.renameBlocked = true;
                      }
                      else throw error;
                    }
                  } else fail(target, file.id, new Error('原価入り PDF の改名権限がありません'));
                  // 報告は改名試行の後に送り、結果を反映する
                  if (record.reportedSha !== record.sha256) {
                    const detail = check.blocked.flatMap(item => item.hits.map(hit => hit.word)).join('・');
                    let message;
                    if (hit.renameBlocked) {
                      message = `送付禁止の PDF を検出しました。\nファイル名: ${file.name}\nhttps://drive.google.com/file/d/${file.id}/view\n検出語: ${detail}\n改名できなかった（中継が書き込み拒否）。名前の先頭に【社内用・原価入り・送付禁止】を付けてください。`;
                      writeAtomic(path.join(reports, 'push-outbox', `confidential-attachment-drive-${safeId(file.id)}.md`), `送付禁止の PDF を検出しました。改名できなかった（中継が書き込み拒否）。\nファイル: ${file.name}\nhttps://drive.google.com/file/d/${file.id}/view\n検出語: ${detail}\n名前の先頭に【社内用・原価入り・送付禁止】を付けてください。\n`);
                    } else if (renameSucceeded) {
                      message = `送付禁止の PDF を検出しました。\nDrive ID: ${file.id}\n添付名: ${file.name}\n検出語: ${detail}\n名前の先頭に ${config.renamePrefix} を付けました。取り消す場合の元の名前: ${file.name}`;
                    } else {
                      message = `送付禁止の PDF を検出しました。\nDrive ID: ${file.id}\n添付名: ${file.name}\n検出語: ${detail}\n改名権限がありません。送付しないでください。`;
                    }
                    await inbox(`confidential-attachment:drive:${file.id}:${record.sha256}`, message);
                    record.reportedSha = record.sha256; save();
                  }
                  if (renameSucceeded || hit.renameBlocked) record.done = true;
                  save();
                }
              } else if (!readOnly && cacheable) { state.drive[file.id] = { name: file.name, version: file.version, modifiedTime: file.modifiedTime, configHash, check, done: true }; save(); }
            } catch (error) { fail(target, file.id, error); }
          }
          pageToken = listed.nextPageToken;
        } while (pageToken);
      } catch (error) { fail(target, 'Drive', error); }
    }
    return finish();
  } catch (error) {
    fail(stage('見回りの状態'), 'watch', error);
    return finish();
  } finally { release(); }
}

export async function runCli({ argv = process.argv.slice(2), deps = {} } = {}) {
  const stdout = deps.stdout ?? console.log;
  if (argv.includes('--help')) { stdout(USAGE); return 0; }
  try {
    const options = { deps };
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--json') continue;
      if (argv[i] === '--dry-run') { options.dryRun = true; continue; }
      if (argv[i] === '--audit-sent') { options.auditSent = true; continue; }
      if (!['--days', '--drive-hours', '--max'].includes(argv[i]) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(USAGE);
      const key = { '--days': 'days', '--drive-hours': 'driveHours', '--max': 'max' }[argv[i]]; options[key] = Number(argv[++i]);
    }
    if (options.days && !options.auditSent) throw new Error('--days は --audit-sent と指定してください');
    const result = await runWatch(options); stdout(JSON.stringify(result)); return result.ok ? 0 : 3;
  } catch (error) { stdout(JSON.stringify({ ok: false, error: error.message, status: '未計測' })); return 3; }
}
if (isEntry(import.meta.url)) process.exitCode = await runCli();
