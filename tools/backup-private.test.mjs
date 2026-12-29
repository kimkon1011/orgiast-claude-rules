import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ensureBackupsPrivate } from './lib/backup-private.mjs';

const owner = 'backup@example.test';
const folder = 'application/vnd.google-apps.folder';
const domain = { id: 'company', type: 'domain' };

function fakeDrive({ roots = ['root'], children = {}, acl = { root: [domain] }, failure, stale } = {}) {
  const deletes = [];
  const getToken = async options => {
    assert.deepEqual(options, { impersonate: owner });
    return 'fake';
  };
  async function api(token, url, { method = 'GET' } = {}) {
    assert.equal(token, 'fake');
    const { pathname, searchParams } = new URL(url);
    const match = /^\/drive\/v3\/files(?:\/([\w-]+)\/permissions(?:\/([\w-]+))?)?$/.exec(pathname);
    assert.ok(match);
    const [, id, permission] = match;
    if (method === 'DELETE') {
      assert.ok(id && permission);
      deletes.push([id, permission]);
      if (failure) throw failure;
      if (!stale) acl[id] = acl[id].filter(p => p.id !== permission);
      return new Response(null, { status: 204 });
    }
    assert.equal(method, 'GET');
    const q = searchParams.get('q');
    let rows;
    if (id) {
      rows = acl[id] ?? [];
    } else {
      assert.match(q, /trashed=false/);
      const parent = /'([\w-]+)' in parents/.exec(q);
      if (parent) rows = children[parent[1]] ?? [];
      else {
        assert.match(q, /name='Claude-Backups'/);
        assert.match(q, /'me' in owners/);
        assert.ok(q.includes(`mimeType='${folder}'`));
        rows = roots.map(id => ({ id }));
      }
    }
    const index = Number(searchParams.get('pageToken'));
    return Response.json({
      [id ? 'permissions' : 'files']: rows.slice(index, index + 1),
      nextPageToken: index + 1 < rows.length ? String(index + 1) : undefined,
    });
  }
  return { deletes, run: (dryRun = false) => ensureBackupsPrivate({ owner, getToken, api, dryRun }) };
}

test('domain だけを外し、user・group・anyone を保持して報告する', async () => {
  const keep = ['user', 'group', 'anyone'].map(type => ({ type, id: type }));
  const acl = { root: [...keep, domain, { ...domain, id: 'other' }] };
  const drive = fakeDrive({ acl });
  const result = await drive.run();
  assert.equal(result.ok, true);
  assert.equal(result.anyoneShared, 1);
  assert.deepEqual(acl.root, keep);
  assert.deepEqual(drive.deletes, [['root', 'company'], ['root', 'other']]);
});

test('複数のルートと配下の全ページを走査し、子孫の共有は項目単位で数える', async () => {
  const drive = fakeDrive({
    roots: ['one', 'two'],
    children: { one: [{ id: 'a' }, { id: 'b', mimeType: folder }], b: [{ id: 'c' }] },
    acl: { one: [domain], two: [domain], c: [domain, { ...domain, id: 'other' }, { type: 'anyone' }] },
  });
  const result = await drive.run();
  assert.equal(result.folders, 2);
  assert.equal(result.scanned, 3);
  assert.equal(result.descendantDomain, 1);
  assert.equal(result.anyoneShared, 1);
  assert.deepEqual(drive.deletes, [['one', 'company'], ['two', 'company']]);
});

test('403 cannotDeletePermission は pending として扱う', async () => {
  const failure = new Error('403 {"error":{"errors":[{"reason":"cannotDeletePermission"}]}}');
  const result = await fakeDrive({ failure }).run();
  assert.equal(result.pending, 1);
  assert.equal(result.ok, true);
});

test('他の403や500は呼び出し元へ返す', async () => {
  for (const message of ['403 forbidden', '500 cannotDeletePermission']) {
    const failure = new Error(message);
    await assert.rejects(fakeDrive({ failure }).run(), error => error === failure);
  }
});

test('DELETE 成功後に domain が残れば読み戻し不合格', async () => {
  const result = await fakeDrive({ stale: true }).run();
  assert.equal(result.remaining, 1);
  assert.equal(result.ok, false);
});

test('dry-run は共有状態を報告し、DELETE しない', async () => {
  const drive = fakeDrive();
  const result = await drive.run(true);
  assert.equal(result.remaining, 1);
  assert.equal(result.ok, true);
  assert.deepEqual(drive.deletes, []);
});

test('対象フォルダがなければ確認成功にしない', async () => {
  assert.equal((await fakeDrive({ roots: [] }).run()).ok, false);
});

test('Drive と rclone の保存先作成後、zip 転送前だけに確認する', () => {
  const ps = readFileSync(new URL('./backup-claude-to-drive.ps1', import.meta.url), 'utf8');
  assert.match(ps, /New-Item .*\$script:driveBackup -Force .*\s+Invoke-BackupPrivate\s+Copy-Item -LiteralPath \$localZip/);
  assert.match(ps, /Invoke-BackupPrivate -RcloneExe \$rcloneExePath -Destination \$rcloneDest[\s\S]*?Send-ToRclone -ZipPath/);
  assert.match(ps, /if \(\$DryRun -or \$localFallback\) \{ return \}[\s\S]*?mkdir \$Destination[\s\S]*?'backup-private.mjs'/);
  assert.equal(ps.match(/^\s*Invoke-BackupPrivate\b/gm).length, 2);
});
