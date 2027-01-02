#!/usr/bin/env node
// ブース提案書のパース（3案）を ChatGPT と Gemini の画像モデルで各1枚作る。
// 使い方: node tools/booth-perse-gen.mjs --brief <共通ブリーフ.txt> --plans <プラン定義.json> --out <出力フォルダ> [--text <許可する文字> ...] [--ref <ロゴ等の画像> ...]
//   プラン定義.json = [{"id":"ume","label":"シンプル","add":"PLAN \"SIMPLE\": ..."}, {...}, {...}]（3件）
//   各プランの画像は <出力フォルダ>/perse-<id>-<provider>.png に保存し、結果を <出力フォルダ>/perse-result.json に書く
// 鍵は ~/.claude/openrouter.env の OPENROUTER_API_KEY（既存配布物）。1枚あたり約 0.15 ドル（2026-10 実測）。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { assignConcepts, unusedConceptFor } from './booth-perse-concepts.mjs';
import { interpretTitles, DEFAULT_TITLE_MODEL } from './booth-perse-title.mjs';
import { pngDHash, hammingDistance, pngColourProfile, colourHistogramDistance } from './lib/png-dhash.mjs';

const USAGE = '使い方: node tools/booth-perse-gen.mjs --brief <brief.txt> --plans <plans.json> --out <dir> [--only <plan-id>] [--providers <openai,gemini>] [--model <OpenRouter model>] [--title-model <OpenRouter text model>] [--base <寸法どおりの下絵.png>] [--fidelity envelope|strict] [--min-distance <0-64>] [--min-colour-distance <0-2>] [--no-diversity-retry] [--width <m>] [--depth <m>] [--open <front,right,left,back の部分集合>] [--no-truss] [--text <許可する文字> ...] [--ref <image> ...] [--blender-out <dir>] [--max-height <m>（会場の装飾高さ上限・既定3.6）]';
const DEFAULT_MODEL = 'openai/gpt-5.4-image-2';
const PROVIDER_MODELS = { openai: DEFAULT_MODEL, gemini: 'google/gemini-3-pro-image' };
const DEFAULT_PROVIDERS = ['openai', 'gemini'];
const DEFAULT_MAX_HEIGHT = 3.6;
const DEFAULT_WIDTH = 6;
const DEFAULT_DEPTH = 6;
const DEFAULT_OPEN_SIDES = ['front', 'left', 'right'];
const VALID_SIDES = ['front', 'right', 'left', 'back'];
const BLENDER_PERSP_FILES = ['persp_front_left.png', 'persp_front_right.png'];
const DEFAULT_HISTORY_PATH = path.join(homedir(), '.claude', 'booth-perse-history.json');

function findBlenderRefs(dir) {
  // 段階 2 の Blender 出力ディレクトリからパース画像を参照画像として自動追加
  try {
    const exists = (f) => { try { return (readFileSync(f).length > 0 && true); } catch { return false; } };
    return BLENDER_PERSP_FILES.filter((f) => exists(path.join(dir, f))).map((f) => path.join(dir, f));
  } catch { return []; }
}

export function parseArgs(argv) {
  const opts = { refs: [], texts: [], maxHeight: DEFAULT_MAX_HEIGHT, width: DEFAULT_WIDTH, depth: DEFAULT_DEPTH, openSides: [...DEFAULT_OPEN_SIDES], providers: [...DEFAULT_PROVIDERS], fidelity: 'envelope', minDistance: 10, minColourDistance: 0.35, titleModel: DEFAULT_TITLE_MODEL, diversityRetry: true, historyPath: DEFAULT_HISTORY_PATH, explicitDimensions: {} };
  let providersSpecified = false;
  let modelSpecified = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === '--brief') { opts.brief = v; i += 1; }
    else if (a === '--plans') { opts.plans = v; i += 1; }
    else if (a === '--out') { opts.out = v; i += 1; }
    else if (a === '--only') { opts.only = v; i += 1; }
    else if (a === '--base') { opts.base = v; i += 1; }
    else if (a === '--text') { opts.texts.push(v); i += 1; }
    else if (a === '--ref') { opts.refs.push(v); i += 1; }
    else if (a === '--blender-out') { opts.blenderOut = v; i += 1; }
    else if (a === '--max-height') { opts.maxHeight = Number(v); i += 1; }
    else if (a === '--width') { opts.width = Number(v); opts.explicitDimensions.width = true; i += 1; }
    else if (a === '--depth') { opts.depth = Number(v); opts.explicitDimensions.depth = true; i += 1; }
    else if (a === '--open') { opts.openSides = (v || '').split(',').map((s) => s.trim()).filter(Boolean); opts.explicitDimensions.openSides = true; i += 1; }
    else if (a === '--fidelity') { opts.fidelity = v; i += 1; }
    else if (a === '--min-distance') { opts.minDistance = Number(v); i += 1; }
    else if (a === '--min-colour-distance') { opts.minColourDistance = Number(v); i += 1; }
    else if (a === '--title-model') { opts.titleModel = v; i += 1; }
    else if (a === '--no-diversity-retry') { opts.diversityRetry = false; }
    else if (a === '--no-truss') { opts.noTruss = true; }
    else if (a === '--model') { modelSpecified = true; opts.model = v; i += 1; }
    else if (a === '--providers') {
      providersSpecified = true;
      opts.providers = [...new Set((v || '').split(',').map((p) => p.trim()).filter(Boolean))];
      i += 1;
    }
    else throw new Error(`unknown option: ${a}\n${USAGE}`);
  }
  for (const k of ['brief', 'plans', 'out']) if (!opts[k]) throw new Error(`--${k} is required\n${USAGE}`);
  if (!(opts.maxHeight > 0)) throw new Error(`--max-height は数値（m）で指定する\n${USAGE}`);
  if (!(opts.width > 0) || !(opts.depth > 0)) throw new Error(`--width と --depth は正の数値（m）で指定する\n${USAGE}`);
  if (opts.openSides.length !== new Set(opts.openSides).size || opts.openSides.some((s) => !VALID_SIDES.includes(s))) throw new Error(`--open は front,right,left,back の部分集合をカンマ区切りで指定する\n${USAGE}`);
  if (!['envelope', 'strict'].includes(opts.fidelity)) throw new Error(`--fidelity は envelope または strict\n${USAGE}`);
  if (!Number.isInteger(opts.minDistance) || opts.minDistance < 0 || opts.minDistance > 64) throw new Error(`--min-distance は0〜64の整数\n${USAGE}`);
  if (!(opts.minColourDistance >= 0 && opts.minColourDistance <= 2)) throw new Error(`--min-colour-distance は0〜2の数値\n${USAGE}`);
  if (!opts.titleModel || /anthropic|claude/i.test(opts.titleModel)) throw new Error(`--title-model にClaude/Anthropicは使用できません\n${USAGE}`);
  if (modelSpecified && !opts.model) throw new Error(`--model は空にできません\n${USAGE}`);
  if (modelSpecified && providersSpecified) throw new Error(`--model と --providers は同時に指定できません\n${USAGE}`);
  if (!opts.providers.length || opts.providers.some((p) => !Object.hasOwn(PROVIDER_MODELS, p))) {
    throw new Error(`--providers は openai,gemini から1つ以上指定する\n${USAGE}`);
  }
  if (opts.model) opts.providers = undefined;
  return opts;
}

export function applyBaseMetadata(opts) {
  if (!opts.base) return opts;
  const candidates = [`${opts.base}.json`, path.join(path.dirname(opts.base), `${path.parse(opts.base).name}.json`), path.join(path.dirname(opts.base), 'underlay-meta.json')];
  const metaFile = candidates.find(existsSync);
  if (!metaFile) return opts;
  const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
  if (!opts.explicitDimensions.width && Number(meta.width_m) > 0) opts.width = Number(meta.width_m);
  if (!opts.explicitDimensions.depth && Number(meta.depth_m) > 0) opts.depth = Number(meta.depth_m);
  if (!opts.explicitDimensions.openSides && Array.isArray(meta.open_sides) && meta.open_sides.every((s) => VALID_SIDES.includes(s))) opts.openSides = [...meta.open_sides];
  if (meta.truss === false) opts.noTruss = true;
  return opts;
}

export function requireDimensionReference(opts) {
  const usable = (file) => {
    try { return readFileSync(file).length > 0; } catch { return false; }
  };
  if (opts.base && usable(opts.base)) return opts;
  if (!opts.base && opts.blenderOut && findBlenderRefs(opts.blenderOut).length) return opts;
  throw new Error([
    `寸法既知のブース（高さ上限 ${opts.maxHeight} m）は読み込み可能な寸法下絵なしで生成できません。`,
    'tools/booth-3d/render-dimension-underlay.py で下絵 PNG を作り、--base <下絵.png> に渡してください。',
    '段階2の Blender 出力を使う場合は --blender-out <出力dir> を指定してください。',
    USAGE,
  ].join('\n'));
}

// 高さと明るさは提案の柱なので、ブリーフに書き忘れても全案へ必ず足す（kim 2026-10-27・サポリス案が2.7mで低かった）。
export function heightLightClause(maxHeight = DEFAULT_MAX_HEIGHT, width = DEFAULT_WIDTH, depth = DEFAULT_DEPTH, noTruss = false) {
  if (noTruss) return `MANDATORY HEIGHT & LIGHT (applies to this plan, overrides any taller height above): this is a SINGLE-STOREY exhibition stand. Its wall and tower banner height is about ${maxHeight} m and MUST NOT exceed ${maxHeight} m. It must look like a normal single-level booth within a ${maxHeight} m decoration limit - NEVER a double-height, two-storey or 5-6 m tall hall structure. NO TRUSS, NO overhead frame, NO columns, NO canopy, NO hanging sign. The highest point is the top edge of the walls / tower banner (about ${maxHeight} m). The booth must also look BRIGHT - noticeably brighter than the neighbouring booths (spotlights and/or backlit light boxes), graphics evenly lit, no dark corners.

MANDATORY HUMAN SCALE: show multiple people about 1.7 m tall in the foreground as explicit scale references. The highest point of the booth (top edge of the walls or tower banner) must be only about twice a person's height (${maxHeight} m) and never higher.

MANDATORY PROPORTIONS: the booth footprint is ${width} m wide by ${depth} m deep. Its ${width} m width is about ${(width / maxHeight).toFixed(1)} times its ${maxHeight} m height. From the front, the overall silhouette must look distinctly wider than tall, never vertically elongated.

MANDATORY HALL SCALE: the exhibition hall ceiling is more than 10 m high and must appear far above the booth. Adjacent exhibition booths are only about 2.7-3.6 m high, similar in height to this booth. Preserve a large visible vertical gap between every booth and the hall ceiling.`;
  return `MANDATORY HEIGHT & LIGHT (applies to this plan, overrides any taller height above): this is a SINGLE-STOREY exhibition stand. Its overall structure/truss height is about ${maxHeight} m and MUST NOT exceed ${maxHeight} m. It must look like a normal single-level booth within a ${maxHeight} m decoration limit - NEVER a double-height, two-storey or 5-6 m tall hall structure. Keep headers and the top logo sign low, around ${maxHeight} m. The booth must also look BRIGHT - noticeably brighter than the neighbouring booths (spotlights and/or backlit light boxes), graphics evenly lit, no dark corners.

MANDATORY HUMAN SCALE: show multiple people about 1.7 m tall in the foreground as explicit scale references. The highest point of the booth (top edge of any truss or upper logo sign) must be only about twice a person's height (${maxHeight} m) and never higher. The clear space from the people's heads to the ceiling truss should be about one person's height.

MANDATORY PROPORTIONS: the booth footprint is ${width} m wide by ${depth} m deep. Its ${width} m width is about ${(width / maxHeight).toFixed(1)} times its ${maxHeight} m height. From the front, the overall silhouette must look distinctly wider than tall, never vertically elongated.

MANDATORY HALL SCALE: the exhibition hall ceiling is more than 10 m high and must appear far above the booth. Adjacent exhibition booths are only about 2.7-3.6 m high, similar in height to this booth. Preserve a large visible vertical gap between every booth and the hall ceiling.`;
}

export function buildPrompt(common, plan, maxHeight = DEFAULT_MAX_HEIGHT, texts = [], width = DEFAULT_WIDTH, depth = DEFAULT_DEPTH, openSides = DEFAULT_OPEN_SIDES, noTruss = false, fidelity = 'strict', otherPlans = []) {
  const textRule = texts.length
    ? `The only readable text allowed anywhere is: ${texts.map((text) => `"${text.replaceAll('"', '\\"')}"`).join(', ')}.`
    : 'The only readable text allowed is the text explicitly quoted in the brief above. Do not invent brand names or logos.';
  const defaultOpen = openSides.length === 3 && DEFAULT_OPEN_SIDES.every((side) => openSides.includes(side));
  const closedSides = VALID_SIDES.filter((side) => !openSides.includes(side));
  const opennessRule = defaultOpen ? 'Keep the three open sides open.' : `Keep the ${openSides.length ? openSides.join(' and ') : 'no'} sides open. Keep the ${closedSides.join(' and ')} sides closed by walls.`;
  const concept = plan.conceptSpec || { label: plan.concept || 'Custom concept', prompt: 'Follow the explicitly supplied plan concept.' };
  const material = plan.material || { label: 'Specified material', prompt: 'use the materials specified by the plan' };
  const lighting = plan.lighting || { label: 'Bright specified lighting', prompt: 'use bright, even lighting' };
  const floor = plan.floor || { label: 'Specified floor', prompt: 'use the floor specified by the plan' };
  const strictRule = noTruss
    ? `MANDATORY BASE-IMAGE FIDELITY: The FIRST reference image is a dimensionally accurate 3D underlay. Preserve its composition, camera position and perspective, booth outer envelope, wall top edges, wall positions, and every person's size and position EXACTLY. Paint in materials, lighting and brand treatment only. Do NOT make the booth envelope, walls, signs, tower banner, or infinity feature taller or larger than the underlay. ${opennessRule}`
    : `MANDATORY BASE-IMAGE FIDELITY: The FIRST reference image is a dimensionally accurate 3D underlay. Preserve its composition, camera position and perspective, booth outer envelope, truss top edge, all four column positions, wall position, and every person's size and position EXACTLY. Paint in materials, lighting and brand treatment only. Do NOT make the booth envelope, canopy, columns, signs, or infinity feature taller or larger than the underlay. ${opennessRule}`;
  const fidelityRule = fidelity === 'strict'
    ? strictRule
    : `MANDATORY BASE-IMAGE FIDELITY: The FIRST reference image is a grey dimensional guide. ${noTruss ? 'The walls indicate' : 'Its white rectangular frame shows'} only the maximum height and outer envelope (width and depth range); it is not a physical skeleton. ${noTruss ? 'Keep the booth free of overhead frames.' : "Unless this plan's structure specifically requires it, do NOT copy that box-shaped truss into the design."} The grey cylinders topped with spheres are markers for people's positions and approximately 1.7 m height, not lighting columns or fixtures; replace them with real people. Preserve only the camera position and field of view, outer envelope, maximum height, open sides, and every person's size as human scale. Do NOT extend any structure, canopy, column or sign outside the outer envelope or above the maximum height. ${opennessRule}`;
  const title = plan.title || plan.label || concept.label;
  const palette = plan.palette || { dominant: [material.label], accent: ['brand colours'], tone: 'distinct' };
  const others = otherPlans.filter((item) => item.id !== plan.id).map((item) => `${item.title || item.label || item.id} (${item.palette?.tone || item.conceptSpec?.label || item.concept})`).filter(Boolean);
  return `PLAN TITLE: "${title}" — THIS TITLE IS THE PRIMARY DESIGN DRIVER.
${plan.titleIntent || `Make the experience and impression of ${title} immediately recognisable.`} At first glance, this must unmistakably look like the booth named by this title. Align every structure, colour, material and light with the title.

STRUCTURE: ${plan.structure || `${concept.label}: ${concept.prompt}`}
COLOUR PALETTE: dominant ${palette.dominant.join(', ')}; accent ${(palette.accent || []).join(', ')}; tone ${palette.tone}. The dominant colours of walls, floor and fixtures MUST be ${palette.dominant.join(', ')}. Brand colours from the common brief appear only as accents, logo and limited graphics (max about 20% of the visible surface).
MATERIALS: ${plan.materials || `${material.label}: ${material.prompt}`}.
SIGNATURE ELEMENT: ${plan.signature || concept.label}.
CATALOG LIGHTING: ${lighting.label}: ${lighting.prompt}. CATALOG FLOOR: ${floor.label}: ${floor.prompt}.

PLAN-SPECIFIC DIRECTION
${plan.add}

COMMON BRIEF
${common}

DIFFERENTIATION: The other proposals are ${others.length ? others.join(' and ') : 'different titles, palette tones and structural concepts'}. Do not overlap their colour tone or structural type. Make this proposal visibly different at first glance in form, floor plan and materials. Do not repeat the same wall layout or counter layout as another proposal.

${heightLightClause(maxHeight, width, depth, noTruss)}

${fidelityRule}

MANDATORY TEXT: Do not draw Japanese text or Japanese signs. ${textRule} No invented words, numbers, prices, or pseudo-lettering.\n`;
}

export function readHistory(historyPath = DEFAULT_HISTORY_PATH) {
  try { const value = JSON.parse(readFileSync(historyPath, 'utf8')); return Array.isArray(value) ? value : []; } catch { return []; }
}

export function appendHistory(historyPath, entries) {
  const next = [...readHistory(historyPath), ...entries].slice(-50);
  mkdirSync(path.dirname(historyPath), { recursive: true });
  writeFileSync(historyPath, JSON.stringify(next, null, 2));
  return next;
}

export function loadKey(home = homedir()) {
  const env = Object.fromEntries(readFileSync(path.join(home, '.claude', 'openrouter.env'), 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^(?:export\s+)?([A-Z_0-9]+)\s*=\s*"?([^"]*)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const key = env.OPENROUTER_API_KEY;
  if (!key) throw new Error('OPENROUTER_API_KEY が ~/.claude/openrouter.env にありません');
  return key;
}

const mime = (p) => (p.endsWith('.png') ? 'image/png' : p.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
const imagePart = (p) => ({ type: 'image_url', image_url: { url: `data:${mime(p)};base64,${readFileSync(p).toString('base64')}` } });

export async function generate({ key, text, refs, out, model, fetchImpl = fetch }) {
  // OpenAI image models use the dedicated Image API; never silently change providers.
  const imageApi = model.startsWith('openai/');
  const body = imageApi
    ? { model, prompt: text, input_references: refs.map(imagePart), aspect_ratio: '16:9', quality: 'high', output_format: 'png', n: 1 }
    : { model, modalities: ['image', 'text'], image_config: { aspect_ratio: '16:9' },
      messages: [{ role: 'user', content: [{ type: 'text', text }, ...refs.map(imagePart)] }] };
  const r = await fetchImpl(`https://openrouter.ai/api/v1/${imageApi ? 'images' : 'chat/completions'}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300_000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text()}`);
  const j = await r.json();
  const url = j.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  const data = imageApi ? j.data?.[0]?.b64_json : url?.match(/^data:image\/[\w.+-]+;base64,(.+)$/s)?.[1];
  if (!data) throw new Error(`画像が返らなかった: ${JSON.stringify(j).slice(0, 300)}`);
  writeFileSync(out, Buffer.from(data, 'base64'));
  return { model: j.model || model, cost: j.usage?.cost ?? null, endpoint: imageApi ? 'images' : 'chat/completions' };
}

export async function runAll({ plans, providers = DEFAULT_PROVIDERS, model, titleModel, key, common, texts = [], refs = [], maxHeight = DEFAULT_MAX_HEIGHT, width = DEFAULT_WIDTH, depth = DEFAULT_DEPTH, openSides = DEFAULT_OPEN_SIDES, noTruss = false, fidelity = 'envelope', minDistance = 10, minColourDistance = 0.35, diversityRetry = true, history = [], historyPath, rng = Math.random, outDir, fetchImpl = fetch }) {
  let assignedPlans = plans.every((plan) => plan.conceptSpec) ? plans : assignConcepts({ plans, history, rng });
  if (titleModel) {
    const interpreted = await interpretTitles({ plans, common, key, fetchImpl, model: titleModel, history, rng });
    assignedPlans = assignedPlans.map((plan) => ({ ...plan, ...interpreted.find((item) => item.id === plan.id), concept: plan.concept, conceptSpec: plan.conceptSpec, material: plan.material, lighting: plan.lighting, floor: plan.floor }));
  } else assignedPlans = assignedPlans.map((plan) => ({ ...plan, title: plan.title || plan.label, interpreter: plan.interpreter || 'catalog-fallback' }));
  const jobs = model
    ? assignedPlans.map((plan) => ({ plan, provider: null, model }))
    : assignedPlans.flatMap((plan) => providers.map((provider) => ({ plan, provider, model: PROVIDER_MODELS[provider] })));
  const makeOne = async ({ plan, provider, model: jobModel }) => {
    const suffix = provider ? `-${provider}` : '';
    const out = path.join(outDir, `perse-${plan.id}${suffix}.png`);
    try {
      const generated = await generate({ key, text: buildPrompt(common, plan, maxHeight, texts, width, depth, openSides, noTruss, fidelity, assignedPlans), refs, out, model: jobModel, fetchImpl });
      return { id: plan.id, label: plan.label, title: plan.title, titleIntent: plan.titleIntent, palette: plan.palette, structure: plan.structure, signature: plan.signature, interpreter: plan.interpreter, interpreterError: plan.interpreterError, provider, model: generated.model, endpoint: generated.endpoint, cost: generated.cost, out, ok: true, error: null, concept: plan.concept, material: plan.material.id, lighting: plan.lighting.id, floor: plan.floor.id, diversity: { retried: false, comparisons: [] } };
    } catch (e) {
      return { id: plan.id, label: plan.label, title: plan.title, titleIntent: plan.titleIntent, palette: plan.palette, structure: plan.structure, signature: plan.signature, interpreter: plan.interpreter, interpreterError: plan.interpreterError, provider, model: jobModel, endpoint: jobModel.startsWith('openai/') ? 'images' : 'chat/completions', cost: null, out, ok: false, error: String(e.message || e), concept: plan.concept, material: plan.material.id, lighting: plan.lighting.id, floor: plan.floor.id, diversity: { retried: false, comparisons: [] } };
    }
  };
  const results = await Promise.all(jobs.map(makeOne));
  const providerKeys = [...new Set(results.map((item) => item.provider ?? `model:${item.model}`))];
  for (const providerKey of providerKeys) {
    const group = results.filter((item) => (item.provider ?? `model:${item.model}`) === providerKey && item.ok);
    const hashes = group.map((item) => pngDHash(item.out));
    const colours = group.map((item) => pngColourProfile(item.out));
    for (let later = 1; later < group.length; later += 1) {
      let retry = false;
      for (let earlier = 0; earlier < later; earlier += 1) {
        const distance = hammingDistance(hashes[earlier], hashes[later]);
        const colourDistance = colourHistogramDistance(colours[earlier], colours[later]);
        const comparison = { against: group[earlier].id, distance, colourDistance, status: distance == null && colourDistance == null ? 'unavailable' : distance != null && distance < minDistance ? 'too-similar' : colourDistance != null && colourDistance < minColourDistance ? 'colour-too-similar' : 'different' };
        group[later].diversity.comparisons.push(comparison);
        if (distance == null) console.log(`[diversity] ${providerKey} ${group[earlier].id}/${group[later].id}: 判定不可`);
        else console.log(`[diversity] ${providerKey} ${group[earlier].id}/${group[later].id}: distance=${distance}`);
        if (colourDistance != null) console.log(`[diversity] ${providerKey} ${group[earlier].id}/${group[later].id}: colourDistance=${colourDistance.toFixed(3)}${colourDistance < minColourDistance ? ' 色調が近すぎる' : ''}`);
        if (diversityRetry && distance != null && distance < minDistance) retry = true;
        if (diversityRetry && colourDistance != null && colourDistance < minColourDistance) retry = true;
      }
      if (retry && !group[later].diversity.retried) {
        const oldPlan = assignedPlans.find((item) => item.id === group[later].id);
        let replacement = unusedConceptFor(oldPlan, assignedPlans, rng);
        if (oldPlan.palette) {
          const tones = ['light', 'dark', 'warm', 'cool', 'vivid', 'muted'];
          const tone = tones.find((candidate) => !assignedPlans.some((item) => item.id !== oldPlan.id && item.palette?.tone === candidate) && candidate !== oldPlan.palette.tone) || tones.find((candidate) => candidate !== oldPlan.palette.tone);
          replacement = { ...replacement, palette: { ...oldPlan.palette, tone }, titleIntent: `${oldPlan.titleIntent || ''} Render this revision with a distinctly ${tone} overall palette.` };
        }
        assignedPlans.splice(assignedPlans.indexOf(oldPlan), 1, replacement);
        const generated = await makeOne({ plan: replacement, provider: group[later].provider, model: group[later].model });
        const retryHash = generated.ok ? pngDHash(generated.out) : null;
        const retryColour = generated.ok ? pngColourProfile(generated.out) : null;
        const postRetryComparisons = group.slice(0, later).map((item, index) => ({ against: item.id, distance: hammingDistance(hashes[index], retryHash), colourDistance: colourHistogramDistance(colours[index], retryColour) }));
        generated.diversity = { retried: true, previousConcept: oldPlan.concept, comparisons: group[later].diversity.comparisons, postRetryComparisons };
        Object.assign(group[later], generated);
        hashes[later] = retryHash;
        colours[later] = retryColour;
      }
    }
  }
  const successes = results.filter((item) => item.ok).map((item) => ({ concept: item.concept, material: item.material, lighting: item.lighting, floor: item.floor, generatedAt: new Date().toISOString() }));
  if (historyPath && successes.length) appendHistory(historyPath, successes);
  return results;
}

const commandArg = (value) => {
  const text = String(value);
  return /\s/.test(text) ? `"${text.replaceAll('"', '\\"')}"` : text;
};

export function buildRetryCommand(opts, result) {
  const args = [
    'node', 'tools/booth-perse-gen.mjs',
    '--brief', opts.brief,
    '--plans', opts.plans,
    '--out', opts.out,
  ];
  if (opts.base) args.push('--base', opts.base);
  if (opts.blenderOut) args.push('--blender-out', opts.blenderOut);
  for (const text of opts.texts) args.push('--text', text);
  for (const ref of opts.refs) args.push('--ref', ref);
  if (opts.maxHeight !== DEFAULT_MAX_HEIGHT) args.push('--max-height', opts.maxHeight);
  if (opts.width !== DEFAULT_WIDTH) args.push('--width', opts.width);
  if (opts.depth !== DEFAULT_DEPTH) args.push('--depth', opts.depth);
  if (opts.openSides.join(',') !== DEFAULT_OPEN_SIDES.join(',')) args.push('--open', opts.openSides.join(','));
  args.push('--fidelity', opts.fidelity);
  if (opts.minDistance !== 10) args.push('--min-distance', opts.minDistance);
  if ((opts.minColourDistance ?? 0.35) !== 0.35) args.push('--min-colour-distance', opts.minColourDistance);
  if (opts.titleModel && opts.titleModel !== DEFAULT_TITLE_MODEL) args.push('--title-model', opts.titleModel);
  if (!opts.diversityRetry) args.push('--no-diversity-retry');
  if (opts.noTruss) args.push('--no-truss');
  args.push('--only', result.id);
  if (result.provider) args.push('--providers', result.provider);
  else args.push('--model', result.model);
  return args.map(commandArg).join(' ');
}

async function main() {
  const opts = applyBaseMetadata(parseArgs(process.argv.slice(2)));
  requireDimensionReference(opts);
  const originalRefs = [...opts.refs];
  if (opts.blenderOut) {
    const blenderRefs = findBlenderRefs(opts.blenderOut);
    if (blenderRefs.length > 0) {
      opts.refs.unshift(...blenderRefs);
      console.error(`[blender-out] ${blenderRefs.length} 件のパース画像を参照画像として追加: ${blenderRefs.join(', ')}`);
    } else {
      // A valid explicit --base was checked above and takes precedence.
      console.error('[blender-out] パース画像なし。検証済みの --base を使用します。');
    }
  }
  let plans = JSON.parse(readFileSync(opts.plans, 'utf8'));
  if (!Array.isArray(plans) || plans.length !== 3) throw new Error('プラン定義は3件（梅・竹・松に当たる3案）にする');
  if (opts.only) {
    plans = plans.filter((plan) => plan.id === opts.only);
    if (plans.length !== 1) throw new Error(`--only に一致するプランがありません: ${opts.only}`);
  }
  const common = readFileSync(opts.brief, 'utf8');
  if (opts.base) opts.refs.unshift(opts.base);
  const key = loadKey();
  mkdirSync(opts.out, { recursive: true });
  const history = readHistory(opts.historyPath);
  const results = await runAll({ plans, providers: opts.providers, model: opts.model, titleModel: opts.titleModel, key, common, texts: opts.texts, refs: opts.refs, maxHeight: opts.maxHeight, width: opts.width, depth: opts.depth, openSides: opts.openSides, noTruss: opts.noTruss, fidelity: opts.fidelity, minDistance: opts.minDistance, minColourDistance: opts.minColourDistance, diversityRetry: opts.diversityRetry, history, historyPath: opts.historyPath, outDir: opts.out });
  writeFileSync(path.join(opts.out, 'perse-result.json'), JSON.stringify(results, null, 2));
  for (const r of results) {
    if (r.ok) console.log(`saved ${r.out} cost ${r.cost}`);
    else {
      console.log(`FAILED ${r.id} (${r.provider ?? r.model}): ${r.error}`);
      console.log(`原因を直してから再実行してください。再生成: ${buildRetryCommand({ ...opts, refs: originalRefs }, r)}`);
    }
  }
  if (results.some((r) => !r.ok)) process.exit(1);
}

if (isEntry(import.meta.url)) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
