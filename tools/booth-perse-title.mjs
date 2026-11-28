import { assignConcepts } from './booth-perse-concepts.mjs';

export const DEFAULT_TITLE_MODEL = 'google/gemini-2.5-flash';
const TONES = new Set(['light', 'dark', 'warm', 'cool', 'vivid', 'muted']);
const forbiddenModel = (model) => /anthropic|claude/i.test(model);

function splitColors(value) {
  const colors = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === '(') depth += 1;
    else if (value[index] === ')') depth = Math.max(0, depth - 1);
    const isAnd = depth === 0 && /^\s+and\s+/i.test(value.slice(index));
    if (depth === 0 && (value[index] === ',' || value[index] === ';' || isAnd)) {
      colors.push(value.slice(start, index).trim());
      if (isAnd) index += value.slice(index).match(/^\s+and\s+/i)[0].length - 1;
      start = index + 1;
    }
  }
  colors.push(value.slice(start).trim());
  return colors.filter(Boolean);
}

function normalizeColors(value) {
  if (typeof value === 'string') return splitColors(value);
  if (!Array.isArray(value)) return value;
  return value.map((color) => {
    if (!color || typeof color !== 'object') return String(color).trim();
    const name = String(color.name ?? '').trim();
    const hex = String(color.hex ?? '').trim();
    return name && hex ? `${name} (${hex})` : name || hex;
  }).filter(Boolean);
}

function normalize(palette) {
  if (!palette) return palette;
  palette.dominant = normalizeColors(palette.dominant);
  palette.accent = normalizeColors(palette.accent);
  if (typeof palette.tone === 'string') {
    const lowerTone = palette.tone.toLowerCase();
    for (const validTone of TONES) {
      if (lowerTone.includes(validTone)) {
        palette.tone = validTone;
        break;
      }
    }
  }

  return palette;
}

function validate(value, plans) {
  if (!Array.isArray(value) || value.length !== plans.length) throw new Error('title response must contain every plan');
  const ids = new Set(plans.map((plan) => plan.id));
  const tones = new Set();
  for (const item of value) {
    if (!ids.delete(item?.id) || !item.titleIntent || !item.structure || !item.materials || !item.signature) throw new Error('title response has missing or mismatched fields');
    item.palette = normalize(item.palette);
    if (!item.palette || !Array.isArray(item.palette.dominant) || item.palette.dominant.length < 1 || !Array.isArray(item.palette.accent) || !TONES.has(item.palette.tone)) throw new Error('invalid title palette');
    if (tones.has(item.palette.tone)) throw new Error('palette tones must be unique');
    tones.add(item.palette.tone);
  }
  return value;
}

function promptFor(plans, common) {
  const input = plans.map((plan) => ({ id: plan.id, title: plan.title || plan.label, add: plan.add }));
  return `Interpret three exhibition-booth proposal titles as the primary design drivers. Return JSON only: an object {"plans":[...]} whose plans array contains {id,titleIntent,structure,palette:{dominant,accent,tone},materials,signature}. titleIntent is 1-2 English sentences. dominant and accent must each be JSON arrays of colour names with HEX values (dominant needs at least one item; accent may be empty); tone is exactly one of light, dark, warm, cool, vivid, muted. Make all dominant hues and tones substantially different and do not repeat a structural type. Brand colours may appear only as accents, logos and limited graphics. Every structure must be single-storey and within the stated maximum height. Structure must concretely specify main structure, floor layout and ceiling treatment. signature is one unmistakable title-defining element.\nCOMMON BRIEF:\n${common}\nPLANS:\n${JSON.stringify(input)}`;
}

export async function interpretTitles({ plans, common, key, fetchImpl = fetch, model = DEFAULT_TITLE_MODEL, history = [], rng = Math.random }) {
  if (forbiddenModel(model)) throw new Error('Claude/Anthropic models are forbidden for title interpretation');
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: promptFor(plans, common) }] }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${await response.text()}`);
      const body = await response.json();
      const parsed = JSON.parse(body.choices?.[0]?.message?.content || '');
      const items = validate(Array.isArray(parsed) ? parsed : parsed.plans, plans);
      return plans.map((plan) => ({ ...plan, title: plan.title || plan.label, ...items.find((item) => item.id === plan.id), interpreter: 'llm' }));
    } catch (error) { lastError = error; }
  }
  console.error(`[title-interpreter] 2回失敗したためカタログへフォールバック: ${lastError?.message || lastError}`);
  return assignConcepts({ plans, history, rng }).map((plan) => ({ ...plan, title: plan.title || plan.label, interpreter: 'catalog-fallback', interpreterError: String(lastError?.message || lastError) }));
}
