import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

function violations(output) {
  return output.split('\0').filter(row => /^i\/(?:crlf|mixed)\s+w\/\S*\s+attr\/text(?:=auto)?\s/.test(row));
}

test('reject CRLF and mixed text blobs, independent of checkout EOL', () => {
  const bad = ['i/crlf  w/crlf  attr/text eol=crlf    \tt.ps1', 'i/mixed w/lf    attr/text=auto        \tfile'];
  assert.deepEqual(violations([...bad, 'i/lf    w/crlf  attr/text eol=crlf    \tok.ps1',
    'i/crlf  w/crlf  attr/-text            \tarchive/data'].join('\0')), bad);
});

test('the Git index contains no CRLF or mixed text blobs', () => {
  const output = execFileSync('git', ['ls-files', '--eol', '-z'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
  assert.deepEqual(violations(output), []);
});
