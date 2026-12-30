import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { judge } from './lib/search-target-check.mjs';

const base = '元のURLを探して。\n【探す物】出品元のURL\n';
const codes = (...args) => judge(...args).issues.map(i => i.code);

test('対象外と対象の境界、空の見出しは後の行を取り込まない', () => {
  assert.deepEqual(codes('調達候補はありません。'), []);
  for (const request of ['元の掲載URL', 'おおもとのURL', '出品元URL', '出典のURL', '根拠URL', 'URLを探す', 'URLを特定', 'URLを見つける', '探して', '特定して', '探すこと']) {
    assert.deepEqual(codes(request + '\n【探す物】　\n商品名'), ['MISSING_TARGET']);
  }
});

test('原文の語を照合し、見出しや一文字の一致は数えない', () => {
  for (const [word, source] of [['URL','元のurl'], ['価格 12,800円','１２８００円'], ['ライト','赤いライト'], ['看板','看板の件'], ['AB12','ab12']]) {
    assert.deepEqual(codes('探して\r\n【探す物】' + word, source), []);
  }
  assert.deepEqual(codes('探して\n【探す物】別業者の赤い机', '探す物は赤い看板'), ['TARGET_CHANGED']);
});

test('禁止や許可見出しだけでは候補の報告にならない', () => {
  for (const phrase of ['調達候補は出さない', '調達候補、似た商品は出さない', '代わりの候補を答えにしない', '価格が近い商品は出さない', '逆算しない', '【代わりの候補の依頼あり】']) {
    assert.deepEqual(codes(base + phrase), []);
  }
  assert.deepEqual(codes(base + '逆算しないが、似た商品を紹介します。'), ['SUBSTITUTED']);
  assert.deepEqual(codes(base + '調達候補は出さない。別の業者を紹介します。'), ['SUBSTITUTED']);
});

test('元URLに代案を答える場合は明示された依頼が必要', () => {
  const report = base + '【結果】見つけた https://example.com/item\n';
  for (const phrase of ['調達候補', '代わりの品', '価格が合う', '価格が近い', '似た商品', '別の業者', '逆算']) {
    assert.deepEqual(codes(report + phrase, '元のURLを探して'), ['SUBSTITUTED']);
    assert.deepEqual(codes(report + '【代わりの候補の依頼あり】\n' + phrase), []);
  }
});

test('報告の各状態と必要な情報', () => {
  for (const phrase of ['見つかりました', '未発見', 'ありません', '記録なし', '候補', '【結果】不明']) {
    assert.deepEqual(codes(base + phrase), ['MISSING_RESULT']);
  }
  const found = base + '【結果】見つけた\n';
  assert.deepEqual(codes(found), ['MISSING_URL']);
  assert.deepEqual(codes(found + 'https://'), ['MISSING_URL']);
  assert.deepEqual(codes(found + 'http://example.org'), []);
  const pending = base + '【結果】まだ見つからない\n';
  assert.deepEqual(codes(pending), ['MISSING_SEARCHED', 'MISSING_NEXT']);
  assert.deepEqual(codes(pending + '探した場所：メール\n次に探す場所：履歴'), []);
  const absent = base + '【結果】無いと確かめた\n';
  assert.deepEqual(codes(absent), ['MISSING_EVIDENCE']);
  assert.deepEqual(codes(absent + '証拠：全件の検索ログ'), []);
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'search-target-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (name, text) => {
    const file = join(dir, name);
    writeFileSync(file, text);
    return file;
  };
}
function run(name, ...args) {
  const path = fileURLToPath(new URL('./' + name + '-check.mjs', import.meta.url));
  return spawnSync(process.execPath, [path, ...args], { encoding: 'utf8' });
}

test('単独CLIの終了コード、原文、JSONと日本語の修正案', t => {
  const write = fixture(t);
  const file = write('文', base);
  const original = write('原文', '看板');
  const cli = (...args) => run('search-target', ...args);
  assert.equal(cli().status, 1);
  assert.equal(cli('--file', file).status, 0);
  const result = cli('--file', file, '--original', original, '--json');
  assert.equal(result.status, 2);
  const [issue] = JSON.parse(result.stdout).issues;
  assert.equal(issue.code, 'TARGET_CHANGED');
  const plain = cli('--file', file, '--original', original);
  assert.ok(plain.stderr.includes(issue.reason) && plain.stderr.includes(issue.fix));
});

test('既存CLIは注意を標準エラーに出し、合格も差し戻しも維持する', t => {
  const write = fixture(t);
  const valid = '元のURLを探して。範囲を広げて探す。表記ゆれ。Beeper全チャット（個人・グループ）';
  for (const status of [0, 2]) {
    const delegation = run('delegation-prompt', '--text', status ? '元のURLを探して' : valid);
    assert.equal(delegation.status, status, delegation.stderr);
    assert.equal(JSON.parse(delegation.stdout).verdict, status ? 'block' : 'pass');
    const claim = run('unverified-claim', '--file', write('報告', status ? '元のURLはありません。' : valid));
    assert.equal(claim.status, status, claim.stderr);
    for (const result of [delegation, claim]) assert.match(result.stderr, /注意.*MISSING_TARGET/);
  }
});
