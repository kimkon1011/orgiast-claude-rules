import test from 'node:test';
import assert from 'node:assert/strict';
import { listFiles } from './drive-files.mjs';

test('listFiles follows every page including duplicate filenames', async () => {
  const urls = [];
  const files = await listFiles('fake-token', 'parent', { apiFn: async (token, url) => {
    urls.push(url);
    return { json: async () => urls.length === 1
      ? { files: [{ id: 'old', name: 'summary-014.md' }], nextPageToken: 'next+/=' }
      : { files: [{ id: 'new', name: 'summary-014.md' }] } };
  } });
  assert.deepEqual(files.map(file => file.id), ['old', 'new']);
  assert.equal(new URL(urls[1]).searchParams.get('pageToken'), 'next+/=');
});

test('listFiles rejects failed pages, malformed responses and looping pagination', async () => {
  for (const result of [{ error: { code: 403 } }, {}, { files: [], nextPageToken: 'loop' }]) {
    await assert.rejects(listFiles('fake-token', 'parent', { apiFn: async () => ({ json: async () => result }) }));
  }
  assert.deepEqual(await listFiles('fake-token', 'parent', { apiFn: async () => ({ json: async () => ({ files: [] }) }) }), []);
});
