import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  userConfigPath,
  repoConfigPath,
  readConfig,
  writeConfig,
  resolveToken,
  findFolder,
  createFolder,
  findFile,
  createFile,
  readFromDrive,
  writeToDrive,
  DRIVE_FOLDER_NAME,
  DRIVE_FILE_NAME,
  MAX_RETRIES,
  RETRY_DELAY_MS,
} from './fleet-directives-drive.mjs';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tempDir(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-drive-test-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

/** Build a minimal Response-like object. */
function response({ ok = true, status = 200, body = '{}', etag = '"abc-123"' } = {}) {
  return {
    ok,
    status,
    headers: { get: () => etag },
    text: async () => body,
    json: async () => JSON.parse(body),
  };
}

// ---------------------------------------------------------------------------
// 1. Constants
// ---------------------------------------------------------------------------

test('constants are exported', () => {
  assert.equal(DRIVE_FOLDER_NAME, '_fleet-directives');
  assert.equal(DRIVE_FILE_NAME, 'fleet-directives.json');
  assert.equal(MAX_RETRIES, 3);
  assert.equal(RETRY_DELAY_MS, 500);
});

// ---------------------------------------------------------------------------
// 2. userConfigPath / repoConfigPath
// ---------------------------------------------------------------------------

test('userConfigPath uses ~/.claude/config/...', () => {
  const got = userConfigPath('/home/testuser');
  assert.equal(got, path.join('/home', 'testuser', '.claude', 'config', 'fleet-directives-source.json'));
});

test('repoConfigPath uses <repo>/config/...', () => {
  const got = repoConfigPath('/repo');
  assert.equal(got, path.join('/repo', 'config', 'fleet-directives-source.json'));
});

// ---------------------------------------------------------------------------
// 3. readConfig
// ---------------------------------------------------------------------------

test('readConfig returns null when no config file exists', () => {
  const dir = tempDir({ after: () => {} });
  const result = readConfig({ home: dir, repoDir: dir });
  assert.strictEqual(result, null);
});

test('readConfig reads from explicit configFile', () => {
  const dir = tempDir({ after: () => {} });
  const cfgPath = path.join(dir, 'custom.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ driveFileId: 'file-1', driveFolderId: 'folder-1' }));
  const result = readConfig({ home: dir, repoDir: dir, configFile: cfgPath });
  assert.deepEqual(result, { driveFileId: 'file-1', driveFolderId: 'folder-1' });
});

test('readConfig prefers configFile over repoDir over home', () => {
  const dir = tempDir({ after: () => {} });
  // All three exist
  const explicitPath = path.join(dir, 'explicit.json');
  const repoPath = repoConfigPath(dir);
  const userPath = userConfigPath(dir);

  fs.mkdirSync(path.dirname(repoPath), { recursive: true });
  fs.mkdirSync(path.dirname(userPath), { recursive: true });

  fs.writeFileSync(explicitPath, JSON.stringify({ driveFileId: 'from-explicit', driveFolderId: 'f-explicit' }));
  fs.writeFileSync(repoPath, JSON.stringify({ driveFileId: 'from-repo', driveFolderId: 'f-repo' }));
  fs.writeFileSync(userPath, JSON.stringify({ driveFileId: 'from-user', driveFolderId: 'f-user' }));

  const result = readConfig({ home: dir, repoDir: dir, configFile: explicitPath });
  assert.deepEqual(result, { driveFileId: 'from-explicit', driveFolderId: 'f-explicit' });
});

test('readConfig falls back to repo config when explicit missing', () => {
  const dir = tempDir({ after: () => {} });
  const repoPath = repoConfigPath(dir);
  const userPath = userConfigPath(dir);

  fs.mkdirSync(path.dirname(repoPath), { recursive: true });
  fs.mkdirSync(path.dirname(userPath), { recursive: true });

  fs.writeFileSync(repoPath, JSON.stringify({ driveFileId: 'from-repo', driveFolderId: 'f-repo' }));
  fs.writeFileSync(userPath, JSON.stringify({ driveFileId: 'from-user', driveFolderId: 'f-user' }));

  const result = readConfig({ home: dir, repoDir: dir });
  assert.deepEqual(result, { driveFileId: 'from-repo', driveFolderId: 'f-repo' });
});

test('readConfig falls back to user config when repo missing', () => {
  const dir = tempDir({ after: () => {} });
  const userPath = userConfigPath(dir);
  fs.mkdirSync(path.dirname(userPath), { recursive: true });
  fs.writeFileSync(userPath, JSON.stringify({ driveFileId: 'from-user', driveFolderId: 'f-user' }));

  const result = readConfig({ home: dir, repoDir: dir });
  assert.deepEqual(result, { driveFileId: 'from-user', driveFolderId: 'f-user' });
});

test('readConfig skips malformed files and tries next', () => {
  const dir = tempDir({ after: () => {} });
  const repoPath = repoConfigPath(dir);
  const userPath = userConfigPath(dir);

  fs.mkdirSync(path.dirname(repoPath), { recursive: true });
  fs.mkdirSync(path.dirname(userPath), { recursive: true });

  fs.writeFileSync(repoPath, '{bad json');
  fs.writeFileSync(userPath, JSON.stringify({ driveFileId: 'from-user', driveFolderId: 'f-user' }));

  const result = readConfig({ home: dir, repoDir: dir });
  assert.deepEqual(result, { driveFileId: 'from-user', driveFolderId: 'f-user' });
});

test('readConfig skips file missing driveFileId field', () => {
  const dir = tempDir({ after: () => {} });
  const userPath = userConfigPath(dir);
  fs.mkdirSync(path.dirname(userPath), { recursive: true });
  fs.writeFileSync(userPath, JSON.stringify({ something: 'else' }));

  const result = readConfig({ home: dir, repoDir: dir });
  assert.strictEqual(result, null);
});

test('readConfig strips BOM', () => {
  const dir = tempDir({ after: () => {} });
  const userPath = userConfigPath(dir);
  fs.mkdirSync(path.dirname(userPath), { recursive: true });
  fs.writeFileSync(userPath, '\uFEFF' + JSON.stringify({ driveFileId: 'bom-file', driveFolderId: 'bom-folder' }));

  const result = readConfig({ home: dir, repoDir: dir });
  assert.deepEqual(result, { driveFileId: 'bom-file', driveFolderId: 'bom-folder' });
});

// ---------------------------------------------------------------------------
// 4. writeConfig
// ---------------------------------------------------------------------------

test('writeConfig writes to both user and repo config paths', () => {
  const dir = tempDir({ after: () => {} });
  const repoDir = path.join(dir, 'repo');
  fs.mkdirSync(repoDir, { recursive: true });

  writeConfig(dir, repoDir, { driveFileId: 'file-x', driveFolderId: 'folder-y' });

  const userPath = userConfigPath(dir);
  const repoPath = repoConfigPath(repoDir);

  assert.ok(fs.existsSync(userPath));
  assert.ok(fs.existsSync(repoPath));

  const userParsed = JSON.parse(fs.readFileSync(userPath, 'utf8'));
  const repoParsed = JSON.parse(fs.readFileSync(repoPath, 'utf8'));

  assert.deepEqual(userParsed, { driveFileId: 'file-x', driveFolderId: 'folder-y' });
  assert.deepEqual(repoParsed, { driveFileId: 'file-x', driveFolderId: 'folder-y' });
});

test('writeConfig creates intermediate directories', () => {
  const dir = tempDir({ after: () => {} });
  const deepRepo = path.join(dir, 'a', 'b', 'c');
  writeConfig(dir, deepRepo, { driveFileId: 'f', driveFolderId: 'g' });
  assert.ok(fs.existsSync(repoConfigPath(deepRepo)));
});

// ---------------------------------------------------------------------------
// 5. resolveToken
// ---------------------------------------------------------------------------

test('resolveToken delegates to getToken', async () => {
  let called = false;
  const getToken = async ({ scope, signal, fetchImpl }) => {
    called = true;
    assert.equal(scope, 'https://www.googleapis.com/auth/drive');
    assert.equal(signal, 'mock-signal');
    assert.equal(fetchImpl, 'mock-fetch');
    return 'tok-abc';
  };
  const token = await resolveToken({ getToken, signal: 'mock-signal', fetchImpl: 'mock-fetch' });
  assert.equal(called, true);
  assert.equal(token, 'tok-abc');
});

// ---------------------------------------------------------------------------
// 6. findFolder / createFolder
// ---------------------------------------------------------------------------

test('findFolder returns folder when found', async () => {
  const apiFn = async () =>
    response({ body: JSON.stringify({ files: [{ id: 'folder-1', name: DRIVE_FOLDER_NAME }] }) });

  const result = await findFolder('token', DRIVE_FOLDER_NAME, { apiFn });
  assert.deepEqual(result, { id: 'folder-1', name: DRIVE_FOLDER_NAME });
});

test('findFolder returns null when no folder exists', async () => {
  const apiFn = async () => response({ body: JSON.stringify({ files: [] }) });
  const result = await findFolder('token', DRIVE_FOLDER_NAME, { apiFn });
  assert.strictEqual(result, null);
});

test('findFolder escapes single quotes in folder name', async () => {
  let capturedUrl = '';
  const apiFn = async (token, url) => {
    capturedUrl = url;
    return response({ body: JSON.stringify({ files: [] }) });
  };
  await findFolder('token', "it's a folder", { apiFn });
  // encodeURIComponent turns \' into %5C%27 (backslash + quote)
  assert.ok(capturedUrl.includes('%5C') || capturedUrl.includes('%27'));
  // Also verify the unquoted folder name is present somewhere in the URL
  assert.ok(capturedUrl.includes('folder'));
});

test('createFolder sends POST and returns created folder', async () => {
  let postMethod, postHeaders, postBody;
  const apiFn = async (token, url, opts) => {
    if (opts?.method === 'POST' && url.includes('files')) {
      postMethod = opts.method;
      postHeaders = opts.headers;
      postBody = opts.body;
      return response({ body: JSON.stringify({ id: 'new-folder', name: DRIVE_FOLDER_NAME }) });
    }
    // permissions check returns empty list
    if (url.includes('permissions')) {
      return response({ body: JSON.stringify({ permissions: [] }) });
    }
    return response({ body: '{}' });
  };

  const result = await createFolder('token', DRIVE_FOLDER_NAME, { apiFn });
  assert.equal(postMethod, 'POST');
  assert.equal(postHeaders['Content-Type'], 'application/json; charset=UTF-8');
  assert.deepEqual(result, { id: 'new-folder', name: DRIVE_FOLDER_NAME });

  const parsed = JSON.parse(postBody);
  assert.equal(parsed.name, DRIVE_FOLDER_NAME);
  assert.equal(parsed.mimeType, 'application/vnd.google-apps.folder');
});

// ---------------------------------------------------------------------------
// 7. findFile / createFile
// ---------------------------------------------------------------------------

test('findFile returns file when found', async () => {
  const apiFn = async () =>
    response({ body: JSON.stringify({ files: [{ id: 'file-99', name: DRIVE_FILE_NAME }] }) });

  const result = await findFile('token', DRIVE_FILE_NAME, 'folder-1', { apiFn });
  assert.deepEqual(result, { id: 'file-99', name: DRIVE_FILE_NAME });
});

test('findFile returns null when not found', async () => {
  const apiFn = async () => response({ body: JSON.stringify({ files: [] }) });
  const result = await findFile('token', DRIVE_FILE_NAME, 'folder-1', { apiFn });
  assert.strictEqual(result, null);
});

test('findFile encodes folderId in query', async () => {
  let capturedUrl = '';
  const apiFn = async (_token, url) => {
    capturedUrl = url;
    return response({ body: JSON.stringify({ files: [] }) });
  };
  await findFile('token', 'test.json', 'my-folder-id', { apiFn });
  assert.ok(capturedUrl.includes('my-folder-id'));
  // Query is URL-encoded, so name='test.json' becomes name%3D'test.json' etc.
  assert.ok(capturedUrl.includes('test.json'));
});

test('createFile sends multipart upload and returns id', async () => {
  let capturedMethod, capturedHeaders, capturedBody;
  const apiFn = async (token, url, opts) => {
    capturedMethod = opts.method;
    capturedHeaders = opts.headers;
    capturedBody = opts.body;
    return response({ body: JSON.stringify({ id: 'new-file' }) });
  };

  const result = await createFile('token', DRIVE_FILE_NAME, 'folder-1', { apiFn });
  assert.equal(capturedMethod, 'POST');
  assert.ok(capturedHeaders['Content-Type'].startsWith('multipart/related; boundary='));
  assert.deepEqual(result, { id: 'new-file' });
  assert.ok(capturedBody.includes(DRIVE_FILE_NAME));
  assert.ok(capturedBody.includes('folder-1'));
  // JSON.stringify with null, 2 produces "directives": [] (with a space)
  assert.ok(capturedBody.includes('"directives": [') || capturedBody.includes('"directives":[]'));
});

// ---------------------------------------------------------------------------
// 8. readFromDrive  --  full integration with mocks
// ---------------------------------------------------------------------------

test('readFromDrive reads from file ID when config exists', async () => {
  const dir = tempDir({ after: () => {} });
  // Pre-write config so readConfig finds fileId/folderId
  writeConfig(dir, dir, { driveFileId: 'file-from-config', driveFolderId: 'folder-from-config' });

  const apiFn = async (token, url) => {
    assert.ok(url.includes('file-from-config'));
    return response({
      body: JSON.stringify({ directives: [{ id: 'd1' }] }),
      etag: '"etag-1"',
    });
  };
  const getToken = async () => 'tok-read';

  const result = await readFromDrive({ home: dir, repoDir: dir, apiFn, getToken });
  assert.deepEqual(result.data, { directives: [{ id: 'd1' }] });
  assert.equal(result.etag, '"etag-1"');
  assert.equal(result.fileId, 'file-from-config');
  assert.equal(result.folderId, 'folder-from-config');
});

test('readFromDrive searches by name when no config exists', async () => {
  const dir = tempDir({ after: () => {} });
  // No config files at all

  const getToken = async () => 'tok-search';
  let callCount = 0;
  const apiFn = async (token, url) => {
    callCount++;
    if (url.includes('q=')) {
      // search call -- first for folder, then for file
      if (callCount === 1) {
        return response({ body: JSON.stringify({ files: [{ id: 'found-folder', name: DRIVE_FOLDER_NAME }] }) });
      }
      return response({ body: JSON.stringify({ files: [{ id: 'found-file', name: DRIVE_FILE_NAME }] }) });
    }
    // actual file read
    return response({ body: JSON.stringify({ directives: [] }), etag: '"etag-searched"' });
  };

  const result = await readFromDrive({ home: dir, repoDir: dir, apiFn, getToken });
  assert.deepEqual(result.data, { directives: [] });
  assert.equal(result.etag, '"etag-searched"');
  assert.equal(result.fileId, 'found-file');
  assert.equal(result.folderId, 'found-folder');

  // Config should have been written back after first successful read
  const cfg = readConfig({ home: dir, repoDir: dir });
  assert.deepEqual(cfg, { driveFileId: 'found-file', driveFolderId: 'found-folder' });
});

test('readFromDrive throws FOLDER_NOT_FOUND when folder missing', async () => {
  const dir = tempDir({ after: () => {} });
  const getToken = async () => 'tok-no-folder';
  const apiFn = async () => response({ body: JSON.stringify({ files: [] }) });

  await assert.rejects(
    () => readFromDrive({ home: dir, repoDir: dir, apiFn, getToken }),
    (err) => {
      assert.equal(err.code, 'FOLDER_NOT_FOUND');
      assert.ok(err.message.includes(DRIVE_FOLDER_NAME));
      return true;
    },
  );
});

test('readFromDrive writes config back after first successful read', async () => {
  const dir = tempDir({ after: () => {} });
  const getToken = async () => 'tok-writeback';
  let callIdx = 0;
  const apiFn = async (token, url) => {
    callIdx++;
    if (callIdx === 1) return response({ body: JSON.stringify({ files: [{ id: 'fb-folder', name: DRIVE_FOLDER_NAME }] }) });
    if (callIdx === 2) return response({ body: JSON.stringify({ files: [{ id: 'fb-file', name: DRIVE_FILE_NAME }] }) });
    return response({ body: JSON.stringify({ version: 1, directives: [] }), etag: '"etag-wb"' });
  };

  await readFromDrive({ home: dir, repoDir: dir, apiFn, getToken });

  // Config should now exist
  const cfg = readConfig({ home: dir, repoDir: dir });
  assert.notStrictEqual(cfg, null);
  assert.equal(cfg.driveFileId, 'fb-file');
  assert.equal(cfg.driveFolderId, 'fb-folder');
});

test('readFromDrive uses explicit configFile', async () => {
  const dir = tempDir({ after: () => {} });
  const cfgPath = path.join(dir, 'explicit-cfg.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ driveFileId: 'explicit-file', driveFolderId: 'explicit-folder' }));

  const getToken = async () => 'tok-explicit';
  const apiFn = async (token, url) => {
    assert.ok(url.includes('explicit-file'));
    return response({ body: JSON.stringify({ directives: [] }), etag: '"etag-explicit"' });
  };

  const result = await readFromDrive({ home: dir, repoDir: dir, configFile: cfgPath, apiFn, getToken });
  assert.equal(result.fileId, 'explicit-file');
  assert.equal(result.folderId, 'explicit-folder');
});

test('readFromDrive passes token when provided', async () => {
  const dir = tempDir({ after: () => {} });
  writeConfig(dir, dir, { driveFileId: 'file-t', driveFolderId: 'folder-t' });

  const apiFn = async (token) => {
    assert.equal(token, 'pre-given-token');
    return response({ body: JSON.stringify({ directives: [] }), etag: '"etag-t"' });
  };

  const result = await readFromDrive({ home: dir, repoDir: dir, token: 'pre-given-token', apiFn });
  assert.equal(result.fileId, 'file-t');
});

// ---------------------------------------------------------------------------
// 9. writeToDrive  --  PATCH with etag, 412 retry, etc.
// ---------------------------------------------------------------------------

test('writeToDrive PATCH with etag (If-Match)', async () => {
  let capturedHeaders;
  const apiFn = async (token, url, opts) => {
    capturedHeaders = opts.headers;
    return response({ body: '{}', etag: '"new-etag"' });
  };

  const result = await writeToDrive(
    { directives: [{ id: 'x' }] },
    { fileId: 'file-w', etag: '"etag-old"', apiFn, home: os.homedir(), repoDir: os.homedir() },
  );
  assert.equal(capturedHeaders['If-Match'], '"etag-old"');
  assert.equal(result.fileId, 'file-w');
  assert.equal(result.etag, '"new-etag"');
});

test('writeToDrive 412 retry with re-read, then success', async () => {
  const dir = tempDir({ after: () => {} });
  let attempt = 0;

  // Pre-write config so readFromDrive during retry has a file to read
  writeConfig(dir, dir, { driveFileId: 'file-retry', driveFolderId: 'folder-retry' });

  const apiFn = async (token, url, opts) => {
    attempt++;
    if (attempt === 1) {
      // First attempt: 412 conflict
      return { ok: false, status: 412, headers: { get: () => null }, text: async () => 'Precondition Failed', json: async () => ({}) };
    }
    if (attempt === 2) {
      // Retry's re-read (readFromDrive) -- file read request
      return response({ body: JSON.stringify({ directives: [] }), etag: '"etag-refreshed"' });
    }
    if (attempt === 3) {
      // Second write attempt: success
      return response({ body: '{}', etag: '"etag-after-retry"' });
    }
    throw new Error(`unexpected call #${attempt}`);
  };
  const getToken = async () => 'tok-retry';

  const result = await writeToDrive(
    { directives: [{ id: 'y' }] },
    { fileId: 'file-retry', etag: '"etag-old"', apiFn, getToken, home: dir, repoDir: dir, maxRetries: 3, retryDelayMs: 1 },
  );
  assert.equal(attempt, 3);
  assert.equal(result.fileId, 'file-retry');
  assert.equal(result.etag, '"etag-after-retry"');
});

test('writeToDrive failure after max retries', async () => {
  const dir = tempDir({ after: () => {} });
  writeConfig(dir, dir, { driveFileId: 'file-fail', driveFolderId: 'folder-fail' });

  let attempt = 0;
  const apiFn = async (token, url, opts) => {
    attempt++;
    // Always return 412, and for retry re-reads return a "successful" re-read
    if (attempt % 2 === 0) {
      // re-read call from readFromDrive
      return response({ body: JSON.stringify({ directives: [] }), etag: '"etag-stale"' });
    }
    return { ok: false, status: 412, headers: { get: () => null }, text: async () => 'Conflict', json: async () => ({}) };
  };
  const getToken = async () => 'tok-fail';

  await assert.rejects(
    () => writeToDrive(
      { directives: [] },
      { fileId: 'file-fail', etag: '"etag-start"', apiFn, getToken, home: dir, repoDir: dir, maxRetries: 3, retryDelayMs: 1 },
    ),
    (err) => {
      // After maxRetries (3), the 4th attempt (attempt=3) still 412 and
      // attempt < maxRetries (3 < 3) is false → throws inside the loop
      assert.ok(err.message.includes('Drive 書き込み失敗'));
      assert.equal(err.status, 412);
      return true;
    },
  );
});

test('writeToDrive non-412 error throws immediately', async () => {
  const apiFn = async () => ({
    ok: false,
    status: 403,
    headers: { get: () => null },
    text: async () => 'Forbidden',
    json: async () => ({}),
  });

  await assert.rejects(
    () => writeToDrive(
      { directives: [] },
      { fileId: 'file-403', etag: '"etag"', apiFn, home: os.homedir() },
    ),
    (err) => {
      assert.equal(err.status, 403);
      assert.ok(err.message.includes('403'));
      return true;
    },
  );
});

test('writeToDrive resolves fileId from config when not given', async () => {
  const dir = tempDir({ after: () => {} });
  writeConfig(dir, dir, { driveFileId: 'file-from-cfg', driveFolderId: 'folder-from-cfg' });

  let callCount = 0;
  const apiFn = async (token, url, opts) => {
    callCount++;
    if (callCount === 1) {
      // readFromDrive call (file read)
      return response({ body: JSON.stringify({ directives: [] }), etag: '"etag-cfg"' });
    }
    // write attempt
    return response({ body: '{}', etag: '"etag-wrote"' });
  };
  const getToken = async () => 'tok-no-fileid';

  const result = await writeToDrive(
    { directives: [] },
    { apiFn, getToken, home: dir, repoDir: dir },
  );
  assert.equal(result.fileId, 'file-from-cfg');
  assert.equal(result.etag, '"etag-wrote"');
});

// ---------------------------------------------------------------------------
// 10. Integration: readFromDrive 404 fallback
// ---------------------------------------------------------------------------

test('readFromDrive falls back to search when cached file returns 404', async () => {
  const dir = tempDir({ after: () => {} });
  writeConfig(dir, dir, { driveFileId: 'stale-file-id', driveFolderId: 'stale-folder-id' });

  let callIdx = 0;
  const apiFn = async (token, url) => {
    callIdx++;
    if (callIdx === 1) {
      // First call: read by fileId fails with 404-like error
      const err = new Error('404: file not found');
      err.message = '404';
      throw err;
    }
    if (callIdx === 2) {
      // Search for folder
      return response({ body: JSON.stringify({ files: [{ id: 'recovered-folder', name: DRIVE_FOLDER_NAME }] }) });
    }
    if (callIdx === 3) {
      // Search for file
      return response({ body: JSON.stringify({ files: [{ id: 'recovered-file', name: DRIVE_FILE_NAME }] }) });
    }
    // Read file
    return response({ body: JSON.stringify({ directives: [{ id: 'recovered' }] }), etag: '"etag-recovered"' });
  };
  const getToken = async () => 'tok-404-fallback';

  const result = await readFromDrive({ home: dir, repoDir: dir, apiFn, getToken });
  assert.equal(result.fileId, 'recovered-file');
  assert.equal(result.folderId, 'recovered-folder');
  assert.deepEqual(result.data, { directives: [{ id: 'recovered' }] });
});

test('readFromDrive re-throws non-404 errors from direct read', async () => {
  const dir = tempDir({ after: () => {} });
  writeConfig(dir, dir, { driveFileId: 'file', driveFolderId: 'folder' });

  const apiFn = async () => {
    const err = new Error('Network failure');
    err.message = 'Network failure'; // not 404
    throw err;
  };
  const getToken = async () => 'tok-err';

  await assert.rejects(
    () => readFromDrive({ home: dir, repoDir: dir, apiFn, getToken }),
    (err) => {
      assert.ok(err.message.includes('Network failure'));
      return true;
    },
  );
});

// ---------------------------------------------------------------------------
// 11. resolveOwner
// ---------------------------------------------------------------------------

test('resolveOwner returns owner from config when present', async () => {
  const dir = tempDir({ after: () => {} });
  const userPath = userConfigPath(dir);
  fs.mkdirSync(path.dirname(userPath), { recursive: true });
  fs.writeFileSync(userPath, JSON.stringify({ driveFileId: 'f', driveFolderId: 'g', owner: 'custom@orgiast.jp' }));
  const { resolveOwner } = await import('./fleet-directives-drive.mjs');
  const owner = resolveOwner({ home: dir, repoDir: dir });
  assert.equal(owner, 'custom@orgiast.jp');
});

test('resolveOwner falls back to default when no config owner', async () => {
  const dir = tempDir({ after: () => {} });
  const { resolveOwner } = await import('./fleet-directives-drive.mjs');
  const owner = resolveOwner({ home: dir, repoDir: dir });
  assert.ok(typeof owner === 'string');
  assert.ok(owner.includes('@'));
});

test('resolveOwner returns default when config lacks owner field', async () => {
  const dir = tempDir({ after: () => {} });
  const userPath = userConfigPath(dir);
  fs.mkdirSync(path.dirname(userPath), { recursive: true });
  fs.writeFileSync(userPath, JSON.stringify({ driveFileId: 'f', driveFolderId: 'g' }));
  const { resolveOwner } = await import('./fleet-directives-drive.mjs');
  const owner = resolveOwner({ home: dir, repoDir: dir });
  assert.ok(typeof owner === 'string');
});

// ---------------------------------------------------------------------------
// 12. createFolder permission cleanup
// ---------------------------------------------------------------------------

test('createFolder removes domain permissions after creation', async () => {
  const calls = [];
  const apiFn = async (token, url, opts) => {
    calls.push({ url, method: opts?.method || 'GET' });
    if (opts?.method === 'POST' && url.includes('files')) {
      return response({ body: JSON.stringify({ id: 'new-folder', name: 'test' }) });
    }
    if (url.includes('permissions') && (opts?.method === 'GET' || !opts?.method)) {
      return response({ body: JSON.stringify({ permissions: [{ id: 'perm-domain', type: 'domain' }] }) });
    }
    if (opts?.method === 'DELETE') {
      return { ok: true, status: 204, headers: { get: () => '' }, text: async () => '', json: async () => ({}) };
    }
    return response({ body: '{}' });
  };
  const logs = [];
  const result = await createFolder('tok', 'test-folder', { apiFn, log: msg => logs.push(msg) });
  assert.equal(result.id, 'new-folder');
  assert.ok(calls.some(c => c.method === 'DELETE'));
  assert.ok(logs.some(msg => msg.includes('ドメイン共有を削除')));
});

test('createFolder warns when permission check fails', async () => {
  const apiFn = async (token, url, opts) => {
    if (opts?.method === 'POST' && url.includes('files')) {
      return response({ body: JSON.stringify({ id: 'new-folder' }) });
    }
    if (url.includes('permissions') && (opts?.method === 'GET' || !opts?.method)) {
      throw new Error('permission read failed');
    }
    return response({ body: '{}' });
  };
  const logs = [];
  const result = await createFolder('tok', 'test-folder', { apiFn, log: msg => logs.push(msg) });
  assert.equal(result.id, 'new-folder');
  assert.ok(logs.some(msg => msg.includes('警告')));
});