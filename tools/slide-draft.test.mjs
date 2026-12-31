import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../skills/slide-draft/draft.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'slide-draft-'));
const run = (dir, ...colors) => spawnSync(process.execPath, [cli, dir, 'A&B <展示>', ...colors]);
for (const color of ['#00A89D', '#1D4ED8']) {
  test('50ページと表2枚を生成 ' + color, () => {
    const dir = join(root, color);
    const result = run(dir, ...(color === '#00A89D' ? [] : [color]));
    assert.equal(result.status, 0, result.stderr.toString());
    const read = name => readFileSync(join(dir, name), 'utf8');
    assert.equal(read('proposal.md').match(/^## /gm).length, 50);
    assert.equal(read('design-system.md').match(/^## /gm).length, 5);
    const html = read('tables.html');
    assert.ok(html.includes('--accent: ' + color));
    assert.equal(html.match(/<table /g).length, 2);
    assert.equal(html.match(/A&amp;B &lt;展示&gt;/g).length, 2);
    assert.notEqual(run(dir, '#000000').status, 0);
    assert.equal(read('tables.html'), html);
  });
}
test('不正な色では出力先を作らない', () => {
  const dir = join(root, 'invalid');
  assert.notEqual(run(dir, 'red;}').status, 0);
  assert.equal(existsSync(dir), false);
});
