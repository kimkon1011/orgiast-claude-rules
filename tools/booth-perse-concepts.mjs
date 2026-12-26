export const STRUCTURE_CONCEPTS = [
  { id: 'floating-ring', label: '浮遊リング型キャノピー', scale: 'bold', prompt: 'Main structure: a suspended-looking lightweight ring canopy within the height limit. Layout: an open island plan with a curved welcome counter off-centre and circulation flowing around a central demo. Ceiling: the ring is the sole overhead gesture, with no perimeter truss forest.' },
  { id: 'gate-tunnel', label: 'ゲート・トンネル型', scale: 'bold', prompt: 'Main structure: a sequence of broad portal frames forming a walk-through tunnel. Layout: a clear axial visitor route with service counters along one side and an open destination display. Ceiling: repeated portals create a rhythmic partial roof while remaining single-storey.' },
  { id: 'gallery-court', label: 'ギャラリー中庭型', scale: 'medium', prompt: 'Main structure: enclosing gallery walls framing an open central court. Layout: exhibits line the perimeter, a compact reception sits at one corner, and circulation loops around the centre. Ceiling: mostly open, with only slim edge lighting.' },
  { id: 'stage-theatre', label: 'ステージ・シアター型', scale: 'bold', prompt: 'Main structure: a low presentation stage with a strong scenic back wall. Layout: audience benches face the stage, while reception and product display sit laterally without blocking sightlines. Ceiling: a shallow lighting header focuses attention on the stage.' },
  { id: 'louver-pavilion', label: '格子ルーバー・パビリオン', scale: 'medium', prompt: 'Main structure: a pavilion of widely spaced vertical louvers. Layout: diagonal entrances cut through the lattice, with a central consultation table and perimeter product plinths. Ceiling: an open slatted crown continues the lattice rhythm.' },
  { id: 'wave-wall', label: '曲面ウェーブ壁', scale: 'medium', prompt: 'Main structure: one continuous sweeping curved wall. Layout: the wall guides a flowing S-shaped route past a curved counter and two display bays. Ceiling: no full canopy; a slim curved light ribbon echoes the wall.' },
  { id: 'box-modules', label: '積み木ボックス・モジュール', scale: 'medium', prompt: 'Main structure: offset rectilinear box modules at varied low heights. Layout: modules separate reception, demonstration and meeting pockets with staggered counters. Ceiling: only a few cantilevered box headers, all within the height envelope.' },
  { id: 'counter-poles', label: '低層カウンター＋単独ポール', scale: 'light', prompt: 'Main structure: an intentionally low, open field of freestanding counters with one slender high sign pole within the limit. Layout: several separated service islands leave generous cross circulation. Ceiling: entirely open with no canopy.' },
  { id: 'tension-fabric', label: 'テンション膜ファブリック', scale: 'bold', prompt: 'Main structure: bright tensioned fabric sails supported by minimal masts. Layout: a soft triangular circulation plan surrounds a central product island and a low curved reception desk. Ceiling: separate taut fabric planes float below the maximum height.' },
  { id: 'timber-frame', label: '木製フレーム軸組', scale: 'light', prompt: 'Main structure: an exposed post-and-beam timber frame with large open bays. Layout: a simple front desk, a rear consultation table and clear straight circulation between them. Ceiling: sparse timber beams remain visibly open rather than forming a solid roof.' },
  { id: 'led-wireframe', label: 'LEDライン・ワイヤーフレーム', scale: 'bold', prompt: 'Main structure: an airy three-dimensional wireframe traced by luminous LED tubes. Layout: angular circulation crosses between a central demo bar and two detached information counters. Ceiling: luminous lines sketch an asymmetric crown without solid mass.' },
  { id: 'island-lounge', label: '島型ラウンジ中心', scale: 'light', prompt: 'Main structure: low perimeter markers around a welcoming central lounge island. Layout: seating occupies the centre, with reception and displays as detached edge islands and wide paths on all open sides. Ceiling: open, with one compact halo above the lounge.' },
  { id: 'fan-radial', label: '放射ファン型', scale: 'medium', prompt: 'Main structure: several fan-shaped fins radiating from a branded hub. Layout: wedge-shaped demonstration zones open toward separate aisles, with the reception counter at the hub edge. Ceiling: radial light blades stop well below the height limit.' },
  { id: 'arcade-frames', label: 'アーケード連続フレーム', scale: 'light', prompt: 'Main structure: a calm row of shallow open frames defining small bays. Layout: a side promenade links reception, display and meeting bays without a central obstruction. Ceiling: each bay has a thin open lintel, not a continuous roof.' },
];

export const MATERIAL_PALETTES = [
  { id: 'white-aluminium', label: '白アルミ＋乳半アクリル', prompt: 'matte white aluminium, translucent acrylic and restrained brushed metal' },
  { id: 'warm-timber', label: '明るい木＋白左官', prompt: 'pale natural timber, warm white plaster and clear glass' },
  { id: 'polished-metal', label: '鏡面金属＋透明材', prompt: 'polished stainless steel, clear polycarbonate and crisp white panels' },
  { id: 'fabric-soft', label: 'テキスタイル＋吸音フェルト', prompt: 'light woven fabric, pale acoustic felt and slim powder-coated frames' },
  { id: 'colour-block', label: '鮮色カラーブロック', prompt: 'saturated colour-block panels balanced with clean white surfaces' },
  { id: 'stone-biophilic', label: '明石調＋植栽', prompt: 'light stone textures, planted accents and pale metallic trim' },
  { id: 'recycled-board', label: '再生ボード＋クラフト材', prompt: 'refined recycled board, light kraft textures and white structural edges' },
];

export const LIGHTING_MOODS = [
  { id: 'daylight-wash', label: '昼光ウォッシュ', prompt: 'very bright neutral daylight wash with evenly illuminated graphics and no dark corners' },
  { id: 'warm-gallery', label: '明るいウォームギャラリー', prompt: 'bright warm-white gallery lighting with high vertical illumination and crisp accents' },
  { id: 'cool-tech', label: '明るいクールテック', prompt: 'bright cool-white technical lighting with luminous edges and strong facial illumination' },
  { id: 'colour-accent', label: '白色主体＋カラーアクセント', prompt: 'bright white ambient lighting with selective vivid colour accents, never dim or nightclub-like' },
  { id: 'backlit-graphic', label: '全面バックライト', prompt: 'high-output backlit graphics plus bright ceiling spots for an evenly luminous stand' },
  { id: 'sunlit-soft', label: '柔らかい自然光調', prompt: 'soft sunlit ambience at high brightness with broad diffuse sources and sparkling highlights' },
];

export const FLOOR_FINISHES = [
  { id: 'light-terrazzo', label: 'ライトテラゾー', prompt: 'light terrazzo floor' },
  { id: 'timber-plank', label: '明るい木床', prompt: 'pale timber plank floor' },
  { id: 'white-vinyl', label: '白いシームレス床', prompt: 'seamless warm-white vinyl floor' },
  { id: 'graphic-carpet', label: 'グラフィックカーペット', prompt: 'bright patterned carpet tiles defining circulation zones' },
  { id: 'metal-grid', label: '金属調グリッド床', prompt: 'light metallic grid-pattern resilient floor' },
];

const shuffle = (items, rng) => items.map((value) => ({ value, n: rng() })).sort((a, b) => a.n - b.n).map(({ value }) => value);

export function assignConcepts({ plans, history = [], rng = Math.random }) {
  const recent = new Map(history.map((entry, index) => [typeof entry === 'string' ? entry : entry.concept, index]));
  const used = new Set();
  const chooseConcept = (plan, index) => {
    if (plan.concept) {
      const fixed = STRUCTURE_CONCEPTS.find((item) => item.id === plan.concept);
      if (!fixed) throw new Error(`unknown booth concept: ${plan.concept}`);
      if (used.has(fixed.id)) throw new Error(`duplicate fixed booth concept: ${fixed.id}`);
      return fixed;
    }
    const desired = index === 0 ? 'light' : index === plans.length - 1 ? 'bold' : 'medium';
    const ranked = shuffle(STRUCTURE_CONCEPTS.filter((item) => !used.has(item.id)), rng).sort((a, b) => {
      const scale = Number(a.scale !== desired) - Number(b.scale !== desired);
      if (scale) return scale;
      const ah = recent.has(a.id) ? recent.get(a.id) : -1;
      const bh = recent.has(b.id) ? recent.get(b.id) : -1;
      return ah - bh;
    });
    return ranked[0];
  };
  const materials = shuffle(MATERIAL_PALETTES, rng);
  const lighting = shuffle(LIGHTING_MOODS, rng);
  const floors = shuffle(FLOOR_FINISHES, rng);
  return plans.map((plan, index) => {
    const concept = chooseConcept(plan, index);
    used.add(concept.id);
    return { ...plan, concept: concept.id, conceptSpec: concept, material: materials[index % materials.length], lighting: lighting[index % lighting.length], floor: floors[index % floors.length] };
  });
}

export function unusedConceptFor(plan, plans, rng = Math.random) {
  const used = new Set(plans.map((item) => item.concept));
  const candidates = shuffle(STRUCTURE_CONCEPTS.filter((item) => !used.has(item.id)), rng);
  const replacement = candidates.find((item) => item.scale === plan.conceptSpec?.scale) || candidates[0];
  return replacement ? { ...plan, concept: replacement.id, conceptSpec: replacement } : plan;
}
