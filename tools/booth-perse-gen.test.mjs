import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { parseArgs, applyBaseMetadata, requireDimensionReference, loadKey, buildPrompt, generate, runAll, buildRetryCommand, appendHistory, readHistory } from './booth-perse-gen.mjs';
import { assignConcepts, STRUCTURE_CONCEPTS } from './booth-perse-concepts.mjs';

const tempDir = (t, prefix) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('OpenAI Image API preserves reference order and records requested model when response omits it', async (t) => {
  const dir = tempDir(t, 'perse-image-');
  const refs = ['base.png', 'previous.png'].map((name) => path.join(dir, name));
  refs.forEach((file, i) => writeFileSync(file, `reference-${i}`));
  const out = path.join(dir, 'result.png');
  const result = await generate({ key: 'test', text: 'keep geometry', refs, out, model: 'openai/gpt-5.4-image-2',
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://openrouter.ai/api/v1/images');
      const body = JSON.parse(options.body);
      assert.equal(body.prompt, 'keep geometry');
      assert.equal(body.output_format, 'png');
      assert.equal(body.messages, undefined);
      assert.deepEqual(body.input_references.map(r => Buffer.from(r.image_url.url.split(',')[1], 'base64').toString()), ['reference-0', 'reference-1']);
      return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('image bytes').toString('base64') }], usage: { cost: .15 } }));
    } });
  assert.equal(readFileSync(out, 'utf8'), 'image bytes');
  assert.deepEqual(result, { model: 'openai/gpt-5.4-image-2', cost: .15, endpoint: 'images' });
});

test('HTTP failure retains full error and never falls back to another provider', async (t) => {
  const out = path.join(tempDir(t, 'perse-fail-'), 'result.png');
  const errorBody = JSON.stringify({ error: { message: `Complexity 'none' is not supported ${'detail '.repeat(60)}` } });
  let calls = 0;
  await assert.rejects(generate({ key: 'test', text: 'test', refs: [], out, model: 'openai/gpt-5.4-image-2', fetchImpl: async () => {
    calls += 1;
    return new Response(errorBody, { status: 502 });
  } }), error => error.message === `HTTP 502 ${errorBody}`);
  assert.equal(calls, 1);
  assert.equal(existsSync(out), false);
});

test('explicit non-OpenAI model keeps chat image response compatibility', async (t) => {
  const out = path.join(tempDir(t, 'perse-chat-'), 'result.png');
  await generate({ key: 'test', text: 'test', refs: [], out, model: 'google/gemini-2.5-flash-image', fetchImpl: async (url) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,aW1hZ2U=' } }] } }] }));
  } });
  assert.equal(readFileSync(out, 'utf8'), 'image');
});

test('buildPrompt: どの案にも高さ3.6mと明るさの指示が必ず入る', () => {
  const t = buildPrompt('BRIEF', { add: 'PLAN SIMPLE: white panels about 2.7 m high' });
  assert.match(t, /MUST NOT exceed 3\.6 m/);
  assert.doesNotMatch(t, /taller than neighbouring/);
  assert.match(t, /BRIGHT/);
  assert.match(t, /multiple people about 1\.7 m tall/);
  assert.match(t, /only about twice a person's height \(3\.6 m\)/);
  assert.match(t, /6 m width is about 1\.7 times its 3\.6 m height/);
  assert.match(t, /wider than tall/);
  assert.match(t, /hall ceiling is more than 10 m high/);
  assert.match(t, /Adjacent exhibition booths are only about 2\.7-3\.6 m high/);
  assert.ok(t.indexOf('MANDATORY HEIGHT') > t.indexOf('PLAN SIMPLE'), '案の記述より後ろに置き、低い高さの記述を上書きする');
});

test('buildPrompt: 13.5×9m・正面/右開放と閉鎖壁を反映する', () => {
  const prompt = buildPrompt('BRIEF', { add: 'PLAN' }, 3.6, [], 13.5, 9, ['front', 'right']);
  assert.match(prompt, /footprint is 13\.5 m wide by 9 m deep/);
  assert.match(prompt, /13\.5 m width is about 3\.8 times its 3\.6 m height/);
  assert.match(prompt, /Keep the front and right sides open\./);
  assert.match(prompt, /Keep the left and back sides closed by walls\./);
  assert.doesNotMatch(prompt, /Keep the three open sides open/);
});

test('buildPrompt: 既定寸法・開放面では従来文を維持する', () => {
  const prompt = buildPrompt('BRIEF', { add: 'PLAN' });
  assert.match(prompt, /footprint is 6 m wide by 6 m deep\. Its 6 m width is about 1\.7 times its 3\.6 m height\./);
  assert.match(prompt, /Keep the three open sides open\./);
});

test('base meta の寸法を既定にし、明示オプションを優先する', (t) => {
  const dir = tempDir(t, 'perse-meta-');
  const base = path.join(dir, 'u.png');
  writeFileSync(base, 'png');
  writeFileSync(path.join(dir, 'u.json'), JSON.stringify({ width_m: 13.5, depth_m: 9, open_sides: ['front', 'right'] }));
  const fromMeta = applyBaseMetadata(parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--base', base]));
  assert.deepEqual({ width: fromMeta.width, depth: fromMeta.depth, openSides: fromMeta.openSides }, { width: 13.5, depth: 9, openSides: ['front', 'right'] });
  const explicit = applyBaseMetadata(parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--base', base, '--width', '7', '--open', 'front,left']));
  assert.deepEqual({ width: explicit.width, depth: explicit.depth, openSides: explicit.openSides }, { width: 7, depth: 9, openSides: ['front', 'left'] });
});

test('applyBaseMetadata: truss false のメタで noTruss を立てる', (t) => {
  const dir = tempDir(t, 'perse-no-truss-meta-');
  const base = path.join(dir, 'u.png');
  writeFileSync(base, 'png');
  writeFileSync(path.join(dir, 'u.json'), JSON.stringify({ truss: false }));
  const opts = applyBaseMetadata(parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--base', base]));
  assert.equal(opts.noTruss, true);
});

test('parseArgs: booth dimensions と open sides を検証する', () => {
  const opts = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--width', '13.5', '--depth', '9', '--open', 'front,right']);
  assert.deepEqual({ width: opts.width, depth: opts.depth, openSides: opts.openSides }, { width: 13.5, depth: 9, openSides: ['front', 'right'] });
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--width', '0']), /--width/);
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--open', 'front,roof']), /--open/);
});

test('parseArgs: fidelity・類似閾値・再生成無効化を検証する', () => {
  const defaults = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o']);
  assert.deepEqual({ fidelity: defaults.fidelity, minDistance: defaults.minDistance, diversityRetry: defaults.diversityRetry }, { fidelity: 'envelope', minDistance: 10, diversityRetry: true });
  const opts = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--fidelity', 'strict', '--min-distance', '14', '--no-diversity-retry']);
  assert.deepEqual({ fidelity: opts.fidelity, minDistance: opts.minDistance, diversityRetry: opts.diversityRetry }, { fidelity: 'strict', minDistance: 14, diversityRetry: false });
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--fidelity', 'loose']), /--fidelity/);
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--min-distance', '65']), /--min-distance/);
});

test('parseArgs: --no-truss を読める', () => {
  const opts = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--no-truss']);
  assert.equal(opts.noTruss, true);
});

test('parseArgs: --model で OpenRouter の画像モデルを切り替えられる', () => {
  const defaults = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o']);
  assert.equal(defaults.model, undefined);
  assert.deepEqual(defaults.providers, ['openai', 'gemini']);
  const o = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--model', 'google/gemini-2.5-flash-image']);
  assert.equal(o.model, 'google/gemini-2.5-flash-image');
  assert.equal(o.providers, undefined);
});

test('parseArgs: --providers を検証し重複を除く', () => {
  assert.deepEqual(parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--providers', 'openai']).providers, ['openai']);
  assert.deepEqual(parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--providers', 'gemini,openai,gemini']).providers, ['gemini', 'openai']);
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--providers', '']), /使い方/);
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--providers', 'claude']), /使い方/);
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--model', 'x', '--providers', 'openai']), /同時に指定/);
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--model']), /--model は空/);
});

const imageResponse = () => new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('openai').toString('base64') }] }));
const chatResponse = () => new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${Buffer.from('gemini').toString('base64')}` } }] } }] }));

test('runAll: 3案を両プロバイダへ送り6個のプロバイダ別ファイルを作る', async (t) => {
  const outDir = tempDir(t, 'perse-all-');
  const plans = ['ume', 'take', 'matsu'].map((id) => ({ id, label: id, add: id }));
  const calls = [];
  const results = await runAll({ plans, key: 'test', common: 'brief', outDir, fetchImpl: async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, model: body.model });
    return url.endsWith('/images') ? imageResponse() : chatResponse();
  } });
  assert.equal(results.length, 6);
  assert.equal(calls.filter((c) => c.url.endsWith('/images')).length, 3);
  assert.equal(calls.filter((c) => c.url.endsWith('/chat/completions')).length, 3);
  assert.deepEqual(results.map((r) => path.basename(r.out)), plans.flatMap((p) => [`perse-${p.id}-openai.png`, `perse-${p.id}-gemini.png`]));
  results.forEach((r) => assert.equal(existsSync(r.out), true));
});

test('runAll: OpenAI失敗をGeminiで代替せず本文を保持する', async (t) => {
  const outDir = tempDir(t, 'perse-no-fallback-');
  const models = [];
  const results = await runAll({ plans: [{ id: 'ume', label: '梅', add: 'plan' }], key: 'test', common: 'brief', outDir,
    fetchImpl: async (url, options) => {
      const model = JSON.parse(options.body).model;
      models.push(model);
      return url.endsWith('/images') ? new Response('complete failure body', { status: 500 }) : chatResponse();
    } });
  assert.deepEqual(models, ['openai/gpt-5.4-image-2', 'google/gemini-3-pro-image']);
  assert.equal(results[0].ok, false);
  assert.match(results[0].error, /complete failure body/);
  assert.equal(results[1].ok, true);
});

test('runAll: --only相当の1案とGeminiだけなら1回、明示modelなら従来名で1回', async (t) => {
  const outDir = tempDir(t, 'perse-single-');
  const plan = { id: 'take', label: '竹', add: 'plan' };
  let calls = 0;
  const fetchImpl = async (url) => { calls += 1; return url.endsWith('/images') ? imageResponse() : chatResponse(); };
  const gemini = await runAll({ plans: [plan], providers: ['gemini'], key: 'test', common: 'brief', outDir, fetchImpl });
  assert.equal(calls, 1);
  assert.equal(path.basename(gemini[0].out), 'perse-take-gemini.png');
  const legacy = await runAll({ plans: [plan], model: 'openai/gpt-5.4-image-2', key: 'test', common: 'brief', outDir, fetchImpl });
  assert.equal(calls, 2);
  assert.equal(legacy[0].provider, null);
  assert.equal(path.basename(legacy[0].out), 'perse-take.png');
});

test('buildRetryCommand: 元の全入力と失敗providerを保持しbaseをrefとして重複させない', () => {
  const opts = parseArgs([
    '--brief', 'brief files/common brief.txt',
    '--plans', 'plans.json',
    '--out', 'render output',
    '--base', 'base files/underlay.png',
    '--blender-out', 'blender output',
    '--text', 'DEMO',
    '--text', 'Fine Steel',
    '--ref', 'refs/logo one.png',
    '--ref', 'refs/product.png',
    '--max-height', '4',
  ]);
  const command = buildRetryCommand(opts, { id: 'take', provider: 'gemini', model: 'google/gemini-3-pro-image' });
  assert.equal(command, 'node tools/booth-perse-gen.mjs --brief "brief files/common brief.txt" --plans plans.json --out "render output" --base "base files/underlay.png" --blender-out "blender output" --text DEMO --text "Fine Steel" --ref "refs/logo one.png" --ref refs/product.png --max-height 4 --fidelity envelope --only take --providers gemini');
  assert.equal(command.match(/base files\/underlay\.png/g)?.length, 1);
});

test('buildRetryCommand: provider null の失敗は --model で再生成する', () => {
  const opts = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--model', 'custom/image-model']);
  assert.equal(
    buildRetryCommand(opts, { id: 'ume', provider: null, model: 'custom/image-model' }),
    'node tools/booth-perse-gen.mjs --brief b --plans p --out o --fidelity envelope --only ume --model custom/image-model',
  );
});

test('parseArgs: --base を寸法下絵として読む', () => {
  const o = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--base', 'underlay.png', '--ref', 'logo.png']);
  assert.equal(o.base, 'underlay.png');
  assert.deepEqual(o.refs, ['logo.png']);
});

test('requireDimensionReference: 寸法既知なのに --base / --blender-out が無ければ手順付きで止まる', () => {
  const opts = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--max-height', '3.6']);
  assert.throws(
    () => requireDimensionReference(opts),
    /render-dimension-underlay\.py[\s\S]*--base/,
  );
});

test('requireDimensionReference: 読める --base または Blender パースがあれば通る', (t) => {
  const dir = tempDir(t, 'perse-dimension-');
  const base = path.join(dir, 'underlay.png');
  writeFileSync(base, 'underlay');
  writeFileSync(path.join(dir, 'persp_front_left.png'), 'perspective');
  const withBase = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--base', base]);
  const withBlender = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--blender-out', dir]);
  assert.equal(requireDimensionReference(withBase), withBase);
  assert.equal(requireDimensionReference(withBlender), withBlender);
});

test('dimension reference fails closed for empty/missing files and empty Blender directories', (t) => {
  const dir = tempDir(t, 'perse-empty-');
  const empty = path.join(dir, 'empty.png');
  writeFileSync(empty, '');
  for (const options of [{}, { base: empty }, { base: path.join(dir, 'missing.png') }, { blenderOut: dir }, { blenderOut: path.join(dir, 'missing') }]) {
    assert.throws(() => requireDimensionReference({ maxHeight: 3.6, ...options }), /--base/);
  }
});

test('CLI rejects missing dimension reference before opening brief or loading credentials', () => {
  const run = spawnSync(process.execPath, ['tools/booth-perse-gen.mjs', '--brief', 'missing', '--plans', 'missing', '--out', 'unused', '--max-height', '3.6'], { encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /render-dimension-underlay\.py/);
  assert.doesNotMatch(run.stderr, /ENOENT|OPENROUTER/);
});

test('parseArgs: --only で再生成する案を1件に絞れる', () => {
  const o = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--only', 'premium']);
  assert.equal(o.only, 'premium');
});

test('buildPrompt: 下絵の外形と人物スケールを固定し日本語文字を禁止する', () => {
  const t = buildPrompt('BRIEF', { add: 'PLAN' }, 3.6, [], 6, 6, ['front', 'left', 'right'], false, 'strict');
  assert.match(t, /FIRST reference image is a dimensionally accurate 3D underlay/);
  assert.match(t, /all four column positions/);
  assert.match(t, /person's size and position EXACTLY/);
  assert.match(t, /Do not draw Japanese text/);
  assert.match(t, /only readable text allowed is the text explicitly quoted in the brief above/);
  assert.match(t, /Do not invent brand names or logos/);
  const formerBrand = ['Grid', 'Beyond'].join('');
  assert.doesNotMatch(t, new RegExp(formerBrand));
});

test('assignConcepts: 3案の構造・素材・照明を重複させず、指定と履歴とrngを反映する', () => {
  const plans = [{ id: 'ume', concept: 'timber-frame' }, { id: 'take' }, { id: 'matsu' }];
  const a = assignConcepts({ plans, history: ['floating-ring', 'gate-tunnel'], rng: () => 0.5 });
  const b = assignConcepts({ plans, history: ['floating-ring', 'gate-tunnel'], rng: () => 0.5 });
  assert.equal(a[0].concept, 'timber-frame');
  assert.deepEqual(a.map((item) => item.concept), b.map((item) => item.concept));
  assert.equal(new Set(a.map((item) => item.concept)).size, 3);
  assert.equal(new Set(a.map((item) => item.material.id)).size, 3);
  assert.equal(new Set(a.map((item) => item.lighting.id)).size, 3);
  assert.equal(a.some((item) => ['floating-ring', 'gate-tunnel'].includes(item.concept)), false);
});

test('buildPrompt envelope: conceptを先頭に置き、他案との差・固定範囲・必須節を保つ', () => {
  const assigned = assignConcepts({ plans: [{ id: 'ume', add: 'UNIQUE PLAN BODY' }, { id: 'take', add: 'B' }, { id: 'matsu', add: 'C' }], rng: () => 0.2 });
  const prompt = buildPrompt('COMMON BRIEF BODY', assigned[0], 3.6, [], 6, 6, ['front', 'left', 'right'], false, 'envelope', assigned);
  assert.ok(prompt.indexOf('DESIGN CONCEPT FOR THIS PLAN') < prompt.indexOf('UNIQUE PLAN BODY'));
  assert.ok(prompt.indexOf('UNIQUE PLAN BODY') < prompt.indexOf('COMMON BRIEF BODY'));
  assert.match(prompt, new RegExp(assigned[1].conceptSpec.label));
  assert.match(prompt, new RegExp(assigned[2].conceptSpec.label));
  assert.doesNotMatch(prompt, /size and position EXACTLY/);
  assert.match(prompt, /camera position and field of view/);
  assert.match(prompt, /outer envelope \(width and depth range\)/);
  assert.match(prompt, /maximum height, open sides, and every person's size/);
  for (const section of ['MANDATORY HEIGHT & LIGHT', 'MANDATORY HUMAN SCALE', 'MANDATORY PROPORTIONS', 'MANDATORY HALL SCALE', 'MANDATORY TEXT']) assert.match(prompt, new RegExp(section));
});

test('buildPrompt puts title first and makes its palette and signature mandatory', () => {
  const plan = { id: 'forest', title: 'Forest Lounge', add: 'premium', titleIntent: 'A calm clearing for conversation.', structure: 'An open grove around a central lounge.', palette: { dominant: ['moss green #58734A', 'sand #D8C9A7'], accent: ['navy #001F3F'], tone: 'warm' }, materials: 'oak and linen', signature: 'one luminous tree canopy' };
  const prompt = buildPrompt('brand navy and cyan', plan, 3.6, [], 6, 3, ['front'], false, 'envelope', [plan, { id: 'gate', title: 'Light Gate', palette: { tone: 'cool' } }]);
  assert.equal(prompt.split('\n')[0], 'PLAN TITLE: "Forest Lounge" — THIS TITLE IS THE PRIMARY DESIGN DRIVER.');
  assert.match(prompt, /dominant moss green #58734A, sand #D8C9A7/);
  assert.match(prompt, /Brand colours from the common brief appear only as accents/);
  assert.match(prompt, /SIGNATURE ELEMENT: one luminous tree canopy/);
  assert.match(prompt, /do NOT copy that box-shaped truss/);
  assert.match(prompt, /markers for people's positions/);
});

const pngBytes = (reverse = false) => {
  const width = 9; const height = 8; const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1); raw[row] = 0;
    for (let x = 0; x < width; x += 1) raw.fill(reverse ? 255 - x * 28 : x * 28, row + 1 + x * 3, row + 1 + x * 3 + 3);
  }
  const chunk = (type, body) => { const header = Buffer.alloc(8); header.writeUInt32BE(body.length); header.write(type, 4); return Buffer.concat([header, body, Buffer.alloc(4)]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};

test('runAll: トラスなしの外形指定を多様化の再生成にも引き継ぐ', async (t) => {
  const prompts = [];
  const plans = [{ id: 'a', label: 'A', add: 'A' }, { id: 'b', label: 'B', add: 'B' }];
  await runAll({ plans, providers: ['openai'], key: 'test', common: 'brief', noTruss: true,
    outDir: tempDir(t, 'perse-no-truss-'), rng: () => 0.3, fetchImpl: async (_, options) => {
      prompts.push(JSON.parse(options.body).prompt);
      return new Response(JSON.stringify({ data: [{ b64_json: pngBytes(false).toString('base64') }] }));
    } });
  assert.equal(prompts.length, 3);
  for (const prompt of prompts) {
    assert.match(prompt, /NO TRUSS/);
    assert.match(prompt, /grey dimensional guide/);
    assert.doesNotMatch(prompt, /white rectangular frame|truss top edge|column positions/i);
  }
});

test('runAll: 類似画像の後案だけ別conceptで1回再生成しdiversityへ記録する', async (t) => {
  const outDir = tempDir(t, 'perse-diversity-'); let calls = 0;
  const plans = [{ id: 'ume', label: '梅', add: 'A' }, { id: 'take', label: '竹', add: 'B' }];
  const results = await runAll({ plans, providers: ['openai'], key: 'test', common: 'brief', outDir, rng: () => 0.3, fetchImpl: async () => {
    calls += 1; const bytes = pngBytes(calls === 3);
    return new Response(JSON.stringify({ data: [{ b64_json: bytes.toString('base64') }] }));
  } });
  assert.equal(calls, 3);
  assert.equal(results[0].diversity.retried, false);
  assert.equal(results[1].diversity.retried, true);
  assert.equal(results[1].diversity.comparisons[0].distance, 0);
  assert.notEqual(results[1].concept, results[1].diversity.previousConcept);
});

test('runAll: close colour histograms regenerate only the later plan with another tone', async (t) => {
  const solidPng = (rgb) => {
    const width = 9; const height = 8; const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) raw.set(rgb, y * (width * 3 + 1) + 1 + x * 3);
    const chunk = (type, body) => { const header = Buffer.alloc(8); header.writeUInt32BE(body.length); header.write(type, 4); return Buffer.concat([header, body, Buffer.alloc(4)]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  };
  const outDir = tempDir(t, 'perse-colour-diversity-'); let calls = 0;
  const plans = [{ id: 'a', title: 'Red Room', add: 'A', palette: { dominant: ['red #ff0000', 'rose #dd8899'], accent: [], tone: 'warm' } }, { id: 'b', title: 'Red Gate', add: 'B', palette: { dominant: ['red #ff0000', 'coral #ff8877'], accent: [], tone: 'vivid' } }];
  const results = await runAll({ plans, providers: ['openai'], key: 'test', common: 'brief', outDir, minDistance: 0, fetchImpl: async () => {
    calls += 1; const bytes = calls < 3 ? solidPng([255, 0, 0]) : solidPng([0, 0, 255]);
    return new Response(JSON.stringify({ data: [{ b64_json: bytes.toString('base64') }] }));
  } });
  assert.equal(calls, 3); assert.equal(results[0].diversity.retried, false); assert.equal(results[1].diversity.retried, true);
  assert.equal(results[1].diversity.comparisons[0].status, 'colour-too-similar'); assert.equal(results[1].diversity.comparisons[0].colourDistance, 0);
  assert.notEqual(results[1].palette.tone, 'vivid'); assert.ok(results[1].diversity.postRetryComparisons[0].colourDistance > 1.5);
});

test('履歴を追記し直近50件だけ保持する', (t) => {
  const file = path.join(tempDir(t, 'perse-history-'), 'history.json');
  writeFileSync(file, 'invalid');
  assert.deepEqual(readHistory(file), []);
  appendHistory(file, Array.from({ length: 55 }, (_, i) => ({ concept: `c${i}` })));
  const history = readHistory(file);
  assert.equal(history.length, 50);
  assert.equal(history[0].concept, 'c5');
});

test('catalogには12個以上の構造conceptがある', () => assert.ok(STRUCTURE_CONCEPTS.length >= 12));

test('buildPrompt: noTruss のときトラス文言を除き禁止を明示する', () => {
  const prompt = buildPrompt('BRIEF', { add: 'PLAN' }, 3.6, [], 6, 6, ['front', 'left', 'right'], true);
  assert.doesNotMatch(prompt, /truss top edge/i);
  assert.doesNotMatch(prompt, /column positions/i);
  assert.doesNotMatch(prompt, /ceiling truss/i);
  assert.match(prompt, /NO TRUSS/);
  assert.match(prompt, /wall top edges, wall positions/);
});

test('buildPrompt: noTruss でなければ従来のトラス文言を維持する', () => {
  assert.match(buildPrompt('BRIEF', { add: 'PLAN' }), /truss top edge/);
});

test('parseArgs/buildPrompt: 複数の --text だけを許可文字として列挙する', () => {
  const o = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--text', 'DEMO', '--text', 'Fine Steel']);
  assert.deepEqual(o.texts, ['DEMO', 'Fine Steel']);
  const prompt = buildPrompt('BRIEF', { add: 'PLAN' }, o.maxHeight, o.texts);
  assert.match(prompt, /The only readable text allowed anywhere is: "DEMO", "Fine Steel"\./);
});

test('parseArgs: --max-height で会場の上限に合わせられ、既定は3.6', () => {
  assert.equal(parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o']).maxHeight, 3.6);
  const o = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--max-height', '4.5']);
  assert.equal(o.maxHeight, 4.5);
  assert.match(buildPrompt('B', { add: 'P' }, o.maxHeight), /MUST NOT exceed 4\.5 m/);
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--max-height', 'x']), /--max-height/);
});

test('parseArgs: 必須3項目と複数の --ref を読む', () => {
  const o = parseArgs(['--brief', 'b.txt', '--plans', 'p.json', '--out', 'out', '--ref', 'logo.png', '--ref', 'photo.jpg']);
  assert.equal(o.brief, 'b.txt');
  assert.equal(o.plans, 'p.json');
  assert.equal(o.out, 'out');
  assert.deepEqual(o.refs, ['logo.png', 'photo.jpg']);
});

test('parseArgs: --blender-out を読み、refs は初期状態で空', () => {
  const o = parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--blender-out', 'blender-out']);
  assert.equal(o.blenderOut, 'blender-out');
  assert.deepEqual(o.refs, []);
});

test('parseArgs: 必須項目が欠けたら使い方付きで止まる', () => {
  assert.throws(() => parseArgs(['--brief', 'b.txt', '--out', 'out']), /--plans is required/);
});

test('parseArgs: 知らないオプションは止まる', () => {
  assert.throws(() => parseArgs(['--brief', 'b', '--plans', 'p', '--out', 'o', '--unknown', 'x']), /unknown option/);
});

test('loadKey: openrouter.env の OPENROUTER_API_KEY を読む', (t) => {
  const home = tempDir(t, 'perse-');
  mkdirSync(path.join(home, '.claude'));
  writeFileSync(path.join(home, '.claude', 'openrouter.env'), 'export OPENROUTER_API_KEY="sk-test"\n');
  assert.equal(loadKey(home), 'sk-test');
});

test('loadKey: キーが無ければ止まる', (t) => {
  const home = tempDir(t, 'perse-');
  mkdirSync(path.join(home, '.claude'));
  writeFileSync(path.join(home, '.claude', 'openrouter.env'), 'OTHER=1\n');
  assert.throws(() => loadKey(home), /OPENROUTER_API_KEY/);
});
