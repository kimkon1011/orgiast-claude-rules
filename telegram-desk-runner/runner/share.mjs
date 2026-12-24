import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, lstat, writeFile, rename, utimes, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { sensitive, digest } from '../src/text.js';
import { knownPc } from '../src/routing.js';

export const generated = ['request.md','history.md','history-full.md','rules.md','result.json','approval.json',
  'approved.json','result.json.invalid','approval.json.invalid','kaizen.json','kaizen-board.json','kaizen.json.invalid'];
const excluded = new Set([...generated,'attachments','manifest.json','.git','node_modules']);
const limit = 50*1024*1024;
const safe = path => typeof path === 'string' && path.split('/').every(part =>
  part && !/[. ]$|[\\:\x00-\x1f<>?"*|]|\.env|token|secret|credential|key|^\.desk-tmp-|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)
  && !excluded.has(part.toLowerCase()));
const stat = path => lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e; });
const hidden = bytes => {
  const text = bytes.toString();
  return sensitive(text) || (!text.includes('\0') && text.split(/\r?\n/).some(line => sensitive(line)));
};
const file = s => s.isFile() && s.nlink === 1 && s.size <= limit;
const validCase = id => typeof id === 'string' && /^[\w-]+$/.test(id);

async function directory(path, create = false) {
  if (create) await mkdir(path,{ mode:0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e; });
  if (!(await lstat(path)).isDirectory()) throw Error('作業フォルダが不正です');
}

export async function caseDir(root,id) {
  if (!validCase(id)) throw Error('案件番号が不正です');
  const base = join(root,'cases');
  await directory(base,true);
  const dir = join(base,id);
  await directory(dir,true);
  return dir;
}

async function destination(dir,path) {
  await directory(dir);
  const parts = path.split('/');
  for (const part of parts.slice(0,-1)) {
    dir = join(dir,part);
    await directory(dir,true);
  }
  return join(dir,parts.at(-1));
}

function validEntry(e) {
  return safe(e?.path) && Number.isSafeInteger(e.size) && e.size>=0 && e.size<=limit
    && /^[a-f0-9]{64}$/.test(e.sha256) && Number.isFinite(Date.parse(e.modifiedAt)) && knownPc(e.pc);
}

// 保存先は案件単位で開く。マニフェストは全ファイルの書き込み成功後にだけ更新する。
export function createShare({ pc, storage }) {
  const stats = { skipped:0,failures:0,consecutive:0 };
  async function sync(push,id,dir) {
    if (!storage) return;
    try {
      if (!validCase(id) || !knownPc(pc)) throw Error();
      await directory(dir);
      const remote = await storage(id);
      const data = await remote.read('manifest.json');
      const entries = data == null ? [] : JSON.parse(data.toString()).files;
      if (!Array.isArray(entries)) throw Error();
      const files = new Map();
      for (const e of entries) {
        if (!validEntry(e)) { stats.skipped++; continue; }
        files.set(e.path,e);
      }
      if (!push) {
        for (const e of files.values()) {
          const path = await destination(dir,e.path);
          const local = await stat(path);
          const mtime = Date.parse(e.modifiedAt);
          if (local && (!file(local) || Math.trunc(local.mtimeMs)>=mtime)) continue;
          const bytes = await remote.read(e.path);
          if (!bytes || bytes.length !== e.size || digest(bytes) !== e.sha256) throw Error();
          if (hidden(bytes)) { stats.skipped++; continue; }
          await destination(dir,e.path);
          const tmp = join(dirname(path),'.desk-tmp-'+randomUUID());
          await writeFile(tmp,bytes,{flag:'wx',mode:0o600});
          try {
            await utimes(tmp,new Date(),new Date(mtime));
            await rename(tmp,path);
          } finally { await unlink(tmp).catch(() => {}); }
        }
      } else {
        const changes = [];
        async function visit(base) {
          await directory(join(dir,base));
          for (const name of await readdir(join(dir,base))) {
            const path = base ? base+'/'+name : name;
            if (!safe(path)) { stats.skipped++; continue; }
            const local = join(dir,path);
            const s = await lstat(local);
            if (s.isDirectory()) { await visit(path); continue; }
            if (!file(s)) { stats.skipped++; continue; }
            const old = files.get(path);
            if (old && Date.parse(old.modifiedAt)>Math.trunc(s.mtimeMs)) continue;
            const bytes = await readFile(local);
            const after = await lstat(local);
            if (!file(after) || after.ino !== s.ino || after.mtimeMs !== s.mtimeMs || bytes.length !== s.size) {
              stats.skipped++;
              continue;
            }
            if (bytes.length>limit || hidden(bytes)) { stats.skipped++; continue; }
            const sha256 = digest(bytes);
            if (old?.sha256 === sha256) continue;
            changes.push({ path,sha256 });
            files.set(path,{ path,size:bytes.length,sha256,modifiedAt:s.mtime.toISOString(),pc });
          }
        }
        await visit('');
        if (changes.length || !data) {
          // 後続のフォルダ・ファイルが公開状態なら、先頭の本文も送らない。
          const manifest = 'manifest.json';
          for (const { path } of changes) await remote.prepare?.(path);
          await remote.prepare?.(manifest);
          for (const { path,sha256 } of changes) {
            const local = await destination(dir,path);
            if (!file(await lstat(local))) throw Error();
            const bytes = await readFile(local);
            if (digest(bytes) !== sha256) throw Error();
            await remote.write(path,bytes);
          }
          await remote.write(manifest,Buffer.from(JSON.stringify({ files:[...files.values()] })));
        }
      }
      stats.consecutive = 0;
    } catch {
      stats.failures++;
      stats.consecutive++;
    }
  }
  return { status:() => storage ? { ...stats } : 'off',
    pull:(id,dir) => sync(false,id,dir),push:(id,dir) => sync(true,id,dir) };
}

export function driveStorage(parent,lib,auth) {
  return async id => {
    const signal = AbortSignal.timeout(90_000);
    const token = await auth.getDriveToken({signal});
    const apiFn = async (t,url,options={}) => {
      const response = await auth.driveApi(t,url,{ ...options,signal });
      if (!response.ok) throw Error(response.status+' '+await response.text());
      return response;
    };
    const filesUrl = 'https://www.googleapis.com/drive/v3/files';
    const permissions = async target => {
      const url = new URL(filesUrl+'/'+encodeURIComponent(target)+'/permissions');
      url.searchParams.set('fields','nextPageToken,permissions(id,type,permissionDetails(inherited))');
      url.searchParams.set('pageSize','100');
      const entries = [];
      do {
        const page = await (await apiFn(token,url.href)).json();
        if (!Array.isArray(page.permissions)) throw Error();
        entries.push(...page.permissions);
        if (!page.nextPageToken) return entries;
        url.searchParams.set('pageToken',page.nextPageToken);
      } while (!signal.aborted);
      throw Error();
    };
    const broad = p => p.type === 'domain' || p.type === 'anyone';
    const inherited = p => p.permissionDetails?.length && p.permissionDetails.every(d => d.inherited === true);
    const narrow = async (target,parentId) => {
      if (target === parent) throw Error();
      let entries = await permissions(target);
      const denied = new Set();
      let changed = false;
      for (const p of entries) {
        if (!broad(p) || (parentId && inherited(p))) continue;
        if (!p.id) throw Error();
        const url = filesUrl+'/'+encodeURIComponent(target)+'/permissions/'+encodeURIComponent(p.id);
        try {
          await apiFn(token,url,{method:'DELETE'});
          changed = true;
        } catch (error) {
          // drive-auth は非2xxのステータスとJSON本文を例外にする。
          if (!parentId || !/^403\s/.test(error.message)) throw error;
          const body = JSON.parse(error.message.slice(4));
          if (!body.error?.errors?.some(e => e.reason === 'cannotDeletePermission')) throw error;
          denied.add(p.id);
        }
      }
      if (changed || denied.size) entries = await permissions(target);
      if (denied.size || entries.some(p => broad(p) && inherited(p))) {
        if (!parentId || (await permissions(parentId)).some(broad)) throw Error();
      }
      for (const p of entries) {
        if (p.type === 'user' || (p.type === 'group' && (parentId || inherited(p)))) continue;
        if (parentId && broad(p) && (inherited(p) || (denied.has(p.id)
          && !p.permissionDetails?.some(d => d.inherited === false)))) continue;
        throw Error();
      }
    };
    const folders = new Map();
    const folder = async (name,base) => {
      const key = JSON.stringify([base,name]);
      if (folders.has(key)) return folders.get(key);
      const result = await lib.findOrCreateFolder(token,name,base,{apiFn});
      if (!result.id) throw Error();
      await narrow(result.id);
      folders.set(key,result.id);
      return result.id;
    };
    const root = await folder(id,parent);
    async function locate(path) {
      const parts = path.split('/');
      const name = parts.pop();
      let parentId = root;
      for (const part of parts) parentId = await folder(part,parentId);
      const [first] = await lib.findByTitle(token,name,parentId,{apiFn});
      return { name,parentId,fileId:first?.id };
    }
    const prepared = new Map();
    const mimeType = 'application/octet-stream';
    async function prepare(path) {
      if (prepared.has(path)) return prepared.get(path);
      const entry = await locate(path);
      if (!entry.fileId) {
        // 検査に失敗した空ファイルを次回「既存」として使わない。
        const response = await apiFn(token,filesUrl+'?fields=id',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({name:'.desk-tmp-'+randomUUID(),parents:[entry.parentId],mimeType}),
        });
        entry.fileId = (await response.json()).id;
        if (!entry.fileId) throw Error();
        await narrow(entry.fileId,entry.parentId);
        entry.created = true;
      }
      prepared.set(path,entry);
      return entry;
    }
    return {
      prepare,
      async read(path) {
        const { fileId } = await locate(path);
        return fileId ? lib.downloadFileContent(token,fileId,{apiFn}) : null;
      },
      async write(path,content) {
        const { name,parentId,fileId,created } = await prepare(path);
        await lib.uploadFileContent(token,{ fileId,name,parentId,content,mimeType,contentType:mimeType,apiFn });
        if (created) await apiFn(token,filesUrl+'/'+encodeURIComponent(fileId)+'?fields=id',{
          method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name}),
        });
        prepared.delete(path);
      },
    };
  };
}

export function configuredShare(env,pc) {
  const parent = env.RUNNER_SHARE_FOLDER_ID;
  const path = env.RUNNER_DRIVE_LIB || join(homedir(),'.claude','nightly-repo','tools','lib','drive-files.mjs');
  if (!parent || !existsSync(path)) return createShare({pc});
  return createShare({pc,storage:async id => {
    const lib = await import(pathToFileURL(path));
    const auth = await import(pathToFileURL(join(dirname(path),'drive-auth.mjs')));
    return driveStorage(parent,lib,auth)(id);
  }});
}
