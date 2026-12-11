import * as THREE from 'three';

export type TextureFamily =
  | 'masonry'
  | 'stone'
  | 'facade'
  | 'wood'
  | 'metal'
  | 'terrain'
  | 'paving'
  | 'roof'
  | 'interior'
  | 'foliage'
  | 'industrial'
  | 'alien';

export type TexturePatternKind =
  | 'brick'
  | 'stone-blocks'
  | 'curtain-wall'
  | 'wood-planks'
  | 'metal-panels'
  | 'terrain-organic'
  | 'terrain-strata'
  | 'terrain-ripples'
  | 'terrain-hex'
  | 'terrain-cracks'
  | 'paving-grid'
  | 'roof-tiles'
  | 'fabric-weave'
  | 'foliage-canopy'
  | 'bark-grain'
  | 'corrugated'
  | 'solar-grid'
  | 'checker-tile';

export interface ProceduralTextureDescriptor {
  id: string;
  label: string;
  family: TextureFamily;
  pattern: TexturePatternKind;
  baseHex: string;
  secondaryHex: string;
  accentHex: string;
  roughness: number;
  metalness: number;
  bumpScale: number;
  repeatX: number;
  repeatY: number;
  seed: number;
}

function makeRng(seed: number): () => number {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a >= 0.999 ? `rgb(${cr},${cg},${cb})` : `rgba(${cr},${cg},${cb},${a.toFixed(2)})`;
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

type RawEntry = [
  id: string,
  label: string,
  family: TextureFamily,
  pattern: TexturePatternKind,
  baseHex: string,
  secondaryHex: string,
  accentHex: string,
  roughness: number,
  metalness: number,
  bumpScale: number,
  repeatX?: number,
  repeatY?: number,
];

const RAW_TEXTURE_SPECS: RawEntry[] = [
  // ===================== 1. MASONRY & BRICK (30) =====================
  ['brick_red_classic', 'Classic Red Brick', 'masonry', 'brick', '#9f4a38', '#7d3426', '#bfb7aa', 0.86, 0.04, 0.34],
  ['brick_aged_soot', 'Aged London Soot Brick', 'masonry', 'brick', '#78483c', '#52342c', '#8f887d', 0.9, 0.04, 0.38],
  ['brick_brownstone', 'Brooklyn Brownstone', 'masonry', 'brick', '#7e5544', '#634032', '#9e8c7e', 0.88, 0.04, 0.36],
  ['brick_cream_buff', 'Cream Buff Brick', 'masonry', 'brick', '#d4c29e', '#baa580', '#dfd6c2', 0.84, 0.03, 0.3],
  ['brick_whitewash', 'Whitewashed Cottage Brick', 'masonry', 'brick', '#e6e2d8', '#cbc5b8', '#b5afa2', 0.86, 0.02, 0.28],
  ['brick_terracotta', 'Mediterranean Terracotta', 'masonry', 'brick', '#c86844', '#a44e2e', '#d6c3a5', 0.85, 0.03, 0.32],
  ['brick_charcoal', 'Modern Charcoal Brick', 'masonry', 'brick', '#3a3f47', '#292d34', '#6b7280', 0.84, 0.08, 0.3],
  ['brick_clinker', 'Glazed Clinker Brick', 'masonry', 'brick', '#5c2d28', '#3e1e1c', '#989088', 0.68, 0.14, 0.35],
  ['brick_ochre', 'Ochre Sunbaked Brick', 'masonry', 'brick', '#c69353', '#a37238', '#d9c5a0', 0.88, 0.03, 0.34],
  ['brick_mossy', 'Moss-Draped Ruin Brick', 'masonry', 'brick', '#7b4d3e', '#4c6638', '#8c887c', 0.92, 0.02, 0.4],
  ['brick_roman', 'Roman Thin Masonry', 'masonry', 'brick', '#b56e52', '#96543a', '#cfc2ae', 0.88, 0.03, 0.36],
  ['brick_industrial', 'Factory Warehouse Brick', 'masonry', 'brick', '#8c3d30', '#5a261e', '#76716a', 0.88, 0.06, 0.38],
  ['brick_pastel_pink', 'Pastel Coral Brick', 'masonry', 'brick', '#d9998a', '#be7d6e', '#e5dcd2', 0.84, 0.02, 0.28],
  ['brick_sage', 'Painted Sage Brick', 'masonry', 'brick', '#7d9380', '#637866', '#b8c4b8', 0.82, 0.03, 0.28],
  ['brick_cobalt', 'Painted Cobalt Brick', 'masonry', 'brick', '#3d5a80', '#2c4362', '#8fa3b8', 0.8, 0.05, 0.28],
  ['brick_cinder', 'Grey Cinderblock', 'masonry', 'stone-blocks', '#868c94', '#6f757d', '#585d64', 0.92, 0.04, 0.36],
  ['brick_cinder_painted', 'Painted School Cinderblock', 'masonry', 'stone-blocks', '#d8d5c8', '#c6c2b4', '#a8a496', 0.82, 0.03, 0.26],
  ['brick_adobe', 'Southwestern Adobe Mud', 'masonry', 'terrain-organic', '#cfa174', '#b68356', '#e0be96', 0.94, 0.01, 0.32],
  ['brick_rammed_earth', 'Layered Rammed Earth', 'masonry', 'terrain-strata', '#ba8f64', '#946a44', '#d6b68c', 0.92, 0.02, 0.34],
  ['brick_stucco_cream', 'Venetian Cream Stucco', 'masonry', 'terrain-organic', '#e7dec8', '#d2c5aa', '#f4eee0', 0.86, 0.02, 0.22],
  ['brick_stucco_ochre', 'Tuscan Ochre Stucco', 'masonry', 'terrain-organic', '#d9a45b', '#be883f', '#ecc280', 0.88, 0.02, 0.24],
  ['brick_stucco_terracotta', 'Sienna Villa Stucco', 'masonry', 'terrain-organic', '#c86c4c', '#a85134', '#df8c6c', 0.88, 0.02, 0.24],
  ['brick_stucco_white', 'Santorini Limewash', 'masonry', 'terrain-organic', '#f3f5f8', '#dce3ec', '#ffffff', 0.84, 0.02, 0.2],
  ['brick_stucco_blue', 'Chefchaouen Blue Plaster', 'masonry', 'terrain-organic', '#5897d4', '#3b79b8', '#8cc0ef', 0.85, 0.02, 0.24],
  ['brick_stucco_mint', 'Art Deco Mint Stucco', 'masonry', 'terrain-organic', '#96cfc0', '#77b4a4', '#bfe7dc', 0.82, 0.03, 0.2],
  ['brick_stucco_peach', 'Miami Peach Stucco', 'masonry', 'terrain-organic', '#eab090', '#d29372', '#f7cbb2', 0.82, 0.02, 0.2],
  ['brick_plaster_cracked', 'Cracked Historic Plaster', 'masonry', 'terrain-cracks', '#d4ccb8', '#aba18c', '#635c50', 0.9, 0.02, 0.36],
  ['brick_tudor_plaster', 'Tudor Timber & Plaster', 'masonry', 'paving-grid', '#e5dec9', '#4a3222', '#cbc2ab', 0.86, 0.03, 0.32],
  ['brick_japanese_shikkui', 'Japanese Shikkui Plaster', 'masonry', 'terrain-organic', '#eceae2', '#d7d4c8', '#98948a', 0.84, 0.02, 0.18],
  ['brick_klinker_yellow', 'Nordic Yellow Brick', 'masonry', 'brick', '#ccb06a', '#ad914d', '#cfc7b2', 0.85, 0.03, 0.32],

  // ===================== 2. STONE, MARBLE & GRANITE (28) =====================
  ['stone_limestone', 'Parisian Haussmann Limestone', 'stone', 'stone-blocks', '#dfd6c2', '#cbc0a8', '#9c927d', 0.84, 0.03, 0.32],
  ['stone_sandstone_gold', 'Golden Ashlar Sandstone', 'stone', 'stone-blocks', '#d8b67c', '#bc985e', '#8e6f42', 0.88, 0.03, 0.36],
  ['stone_sandstone_red', 'Red Agra Sandstone', 'stone', 'stone-blocks', '#b55640', '#923d2b', '#702e20', 0.86, 0.04, 0.36],
  ['stone_granite_grey', 'Polished Grey Granite', 'stone', 'stone-blocks', '#868d96', '#697079', '#a9b0b8', 0.56, 0.12, 0.24],
  ['stone_granite_pink', 'Aberdeen Pink Granite', 'stone', 'stone-blocks', '#a88480', '#876662', '#c8aaa6', 0.62, 0.1, 0.26],
  ['stone_marble_carrara', 'Carrara White Marble', 'stone', 'terrain-cracks', '#eef0f3', '#d4dae2', '#8f9aa8', 0.24, 0.08, 0.12],
  ['stone_marble_nero', 'Nero Marquina Black Marble', 'stone', 'terrain-cracks', '#24272d', '#15181d', '#d8dce3', 0.22, 0.14, 0.12],
  ['stone_marble_verde', 'Verde Alpi Green Marble', 'stone', 'terrain-cracks', '#2f5c4a', '#1d3e31', '#a7cfc0', 0.26, 0.1, 0.14],
  ['stone_marble_rose', 'Rosa Verona Marble', 'stone', 'terrain-cracks', '#cfa29a', '#b08078', '#f0dcd8', 0.28, 0.08, 0.14],
  ['stone_travertine', 'Roman Travertine', 'stone', 'terrain-strata', '#dfd0b4', '#c5b392', '#9c8a6c', 0.72, 0.04, 0.26],
  ['stone_castle_ashlar', 'Medieval Castle Stone', 'stone', 'stone-blocks', '#7a7d80', '#5c5f63', '#42454a', 0.92, 0.04, 0.42],
  ['stone_castle_moss', 'Highland Mossy Castle', 'stone', 'stone-blocks', '#6e736e', '#4f5d48', '#3c423b', 0.94, 0.03, 0.44],
  ['stone_drywall', 'Cotswold Dry-Stone Wall', 'stone', 'brick', '#b2a68c', '#8e8268', '#5e5544', 0.94, 0.02, 0.44],
  ['stone_basalt_hex', 'Icelandic Hex Basalt', 'stone', 'terrain-hex', '#3c4048', '#272a30', '#585e68', 0.86, 0.12, 0.46],
  ['stone_obsidian', 'Volcanic Glass Obsidian', 'stone', 'terrain-cracks', '#1d1f26', '#101218', '#5c6680', 0.18, 0.26, 0.22],
  ['stone_slate_dark', 'Welsh Dark Slate', 'stone', 'terrain-strata', '#424954', '#2e343d', '#68717e', 0.78, 0.1, 0.34],
  ['stone_slate_green', 'Cumbrian Green Slate', 'stone', 'terrain-strata', '#53685e', '#3c4f46', '#7b9187', 0.8, 0.08, 0.34],
  ['stone_chalk_white', 'Dover White Chalk Cliff', 'stone', 'terrain-strata', '#ecebe4', '#d4d2c7', '#b5b2a6', 0.92, 0.01, 0.34],
  ['stone_canyon_red', 'Navajo Layered Sandstone', 'stone', 'terrain-strata', '#c4603c', '#984226', '#df945d', 0.9, 0.02, 0.42],
  ['stone_canyon_ochre', 'Badlands Painted Strata', 'stone', 'terrain-strata', '#cf864e', '#a85332', '#e8c488', 0.9, 0.02, 0.4],
  ['stone_karst_grey', 'Guilin Karst Limestone', 'stone', 'terrain-strata', '#8e928d', '#697067', '#4f6c4a', 0.9, 0.03, 0.42],
  ['stone_jade_carved', 'Imperial Carved Jade', 'stone', 'terrain-organic', '#4a9876', '#2e7456', '#8cd4b2', 0.34, 0.12, 0.18],
  ['stone_terrazzo_light', 'Venetian Light Terrazzo', 'stone', 'terrain-organic', '#e2dfd7', '#9c8c7c', '#5a6b78', 0.36, 0.08, 0.14],
  ['stone_terrazzo_dark', 'Charcoal Terrazzo', 'stone', 'terrain-organic', '#3b3f46', '#78808a', '#c8b496', 0.38, 0.1, 0.14],
  ['stone_concrete_raw', 'Brutalist Board-Formed Concrete', 'stone', 'metal-panels', '#92969c', '#777b82', '#5c6066', 0.88, 0.05, 0.34],
  ['stone_concrete_precast', 'Precast Architectural Concrete', 'stone', 'stone-blocks', '#b2b6bc', '#989ca2', '#757980', 0.84, 0.05, 0.28],
  ['stone_quartz_crystal', 'Amethyst Quartz Geode', 'stone', 'terrain-hex', '#8a5cd6', '#5a32a8', '#d4b4ff', 0.22, 0.24, 0.38],
  ['stone_emerald_crystal', 'Emerald Crystal Cluster', 'stone', 'terrain-hex', '#24b47e', '#127a52', '#8cf5cc', 0.22, 0.24, 0.38],

  // ===================== 3. ARCHITECTURAL FACADES & CURTAIN WALLS (24) =====================
  ['facade_glass_sky', 'Sky-Blue Curtain Wall', 'facade', 'curtain-wall', '#5f8db8', '#2a4a6e', '#a8cce8', 0.16, 0.42, 0.24],
  ['facade_glass_emerald', 'Emerald Mirror Skyscraper', 'facade', 'curtain-wall', '#3a7c74', '#1d4d48', '#8ad0c6', 0.14, 0.45, 0.24],
  ['facade_glass_gold', 'Dubai Gold Curtain Wall', 'facade', 'curtain-wall', '#b8964e', '#6e5420', '#eed286', 0.16, 0.52, 0.24],
  ['facade_glass_silver', 'Platinum Mirror Tower', 'facade', 'curtain-wall', '#9cb0c4', '#4e6276', '#d8e6f4', 0.14, 0.48, 0.24],
  ['facade_glass_smoked', 'Smoked Obsidian Curtain Wall', 'facade', 'curtain-wall', '#2d3748', '#151c28', '#687c96', 0.16, 0.44, 0.24],
  ['facade_glass_bronze', 'Seagram Bronze Curtain Wall', 'facade', 'curtain-wall', '#6b5340', '#3d2c20', '#a6886c', 0.2, 0.46, 0.26],
  ['facade_glass_teal', 'Cyan Futuristic Curtain Wall', 'facade', 'curtain-wall', '#348ea8', '#184e62', '#8ce0f5', 0.15, 0.42, 0.24],
  ['facade_glass_rose', 'Rose-Tinted Glass Tower', 'facade', 'curtain-wall', '#a8707c', '#623842', '#e0b0ba', 0.18, 0.4, 0.24],
  ['facade_artdeco_gold', 'Art Deco Limestone & Brass', 'facade', 'curtain-wall', '#d6c8a8', '#786846', '#e0b858', 0.52, 0.24, 0.3],
  ['facade_artdeco_navy', 'Art Deco Navy & Gold', 'facade', 'curtain-wall', '#2c3d58', '#19253a', '#d8b254', 0.48, 0.28, 0.3],
  ['facade_tokyo_neon', 'Shinjuku Neon Office Grid', 'facade', 'curtain-wall', '#323c4e', '#1a202c', '#38bdf8', 0.32, 0.34, 0.28],
  ['facade_cyber_magenta', 'Neon Magenta Tower Grid', 'facade', 'curtain-wall', '#2d2842', '#171426', '#f472b6', 0.3, 0.36, 0.28],
  ['facade_brutalist_rib', 'Brutalist Concrete Ribs', 'facade', 'curtain-wall', '#8c9096', '#5c6066', '#b8bcc2', 0.84, 0.08, 0.38],
  ['facade_haussmann', 'Haussmann Stone & Balcony', 'facade', 'curtain-wall', '#dcd3be', '#666052', '#f2ece0', 0.74, 0.08, 0.32],
  ['facade_brownstone_win', 'Brownstone Sash Windows', 'facade', 'curtain-wall', '#855846', '#382a24', '#c9a992', 0.78, 0.08, 0.32],
  ['facade_georgian_brick', 'Georgian Brick & White Trim', 'facade', 'curtain-wall', '#9c4b3a', '#30343c', '#eef0f2', 0.76, 0.06, 0.32],
  ['facade_japanese_wood', 'Machiya Cedar Lattice', 'facade', 'curtain-wall', '#6b472c', '#2e1d11', '#d8c8a8', 0.78, 0.05, 0.34],
  ['facade_nordic_cladding', 'Nordic Timber Cladding', 'facade', 'wood-planks', '#b88652', '#946538', '#422c18', 0.78, 0.04, 0.3],
  ['facade_modern_white', 'Minimalist White Modernist', 'facade', 'curtain-wall', '#eceff4', '#475569', '#94a3b8', 0.48, 0.14, 0.22],
  ['facade_terracotta_louver', 'Terracotta Louver Facade', 'facade', 'curtain-wall', '#c06642', '#4a3026', '#e49876', 0.68, 0.12, 0.32],
  ['facade_green_living', 'Biophilic Green Wall Tower', 'facade', 'curtain-wall', '#488444', '#2a4a2a', '#90b8c8', 0.72, 0.12, 0.34],
  ['facade_gothic_tracery', 'Gothic Cathedral Tracery', 'facade', 'curtain-wall', '#bdb4a2', '#524c42', '#8aa4c2', 0.82, 0.06, 0.38],
  ['facade_diagrid_steel', 'Steel Diagrid Exoskeleton', 'facade', 'curtain-wall', '#64788c', '#334155', '#cbd5e1', 0.28, 0.48, 0.3],
  ['facade_warehouse_loft', 'Industrial Steel-Sash Loft', 'facade', 'curtain-wall', '#8c4434', '#282c34', '#728498', 0.72, 0.18, 0.34],

  // ===================== 4. WOOD, TIMBER & SHINGLES (24) =====================
  ['wood_oak_natural', 'Natural Oak Planks', 'wood', 'wood-planks', '#a87c4f', '#895e36', '#613f20', 0.76, 0.03, 0.28],
  ['wood_oak_dark', 'Smoked Dark Oak', 'wood', 'wood-planks', '#5a3e28', '#412b1a', '#2c1c10', 0.74, 0.04, 0.28],
  ['wood_walnut', 'American Walnut', 'wood', 'wood-planks', '#6b4730', '#4d301e', '#362012', 0.68, 0.05, 0.26],
  ['wood_pine_light', 'Scandinavian Pale Pine', 'wood', 'wood-planks', '#d8b684', '#be9a68', '#987648', 0.74, 0.02, 0.24],
  ['wood_cedar_red', 'Western Red Cedar', 'wood', 'wood-planks', '#a45436', '#823d24', '#5c2816', 0.78, 0.03, 0.3],
  ['wood_teak_deck', 'Marine Teak Decking', 'wood', 'wood-planks', '#9e6c3e', '#7c512a', '#24201c', 0.66, 0.05, 0.26],
  ['wood_cherry', 'Warm Cherry Wood', 'wood', 'wood-planks', '#9a4834', '#783222', '#542014', 0.62, 0.06, 0.24],
  ['wood_mahogany', 'Polished Mahogany', 'wood', 'wood-planks', '#722c20', '#521c14', '#38100a', 0.48, 0.08, 0.22],
  ['wood_birch_ply', 'Birch Plywood Panels', 'wood', 'wood-planks', '#e0cfa8', '#cbb78e', '#aa946c', 0.72, 0.02, 0.2],
  ['wood_bamboo_slat', 'Woven Bamboo Slats', 'wood', 'wood-planks', '#c8a85c', '#a88840', '#7e6226', 0.68, 0.04, 0.28],
  ['wood_driftwood', 'Bleached Coastal Driftwood', 'wood', 'wood-planks', '#aba498', '#8d867a', '#6a6358', 0.9, 0.02, 0.36],
  ['wood_barn_red', 'Painted Red Barn Siding', 'wood', 'wood-planks', '#9c3228', '#7a241c', '#4a1410', 0.84, 0.03, 0.32],
  ['wood_barn_weathered', 'Weathered Grey Barnwood', 'wood', 'wood-planks', '#7c766e', '#615b54', '#46413b', 0.9, 0.02, 0.36],
  ['wood_log_cabin', 'Hewn Timber Cabin Logs', 'wood', 'wood-planks', '#885c38', '#684224', '#422814', 0.86, 0.02, 0.42],
  ['wood_charred_sugi', 'Shou Sugi Ban Charred Cedar', 'wood', 'wood-planks', '#282626', '#191818', '#423d3a', 0.82, 0.08, 0.38],
  ['wood_parquet_gold', 'Versailles Parquet Flooring', 'wood', 'checker-tile', '#b8844c', '#986634', '#6c441e', 0.48, 0.06, 0.2],
  ['wood_clapboard_white', 'New England White Clapboard', 'wood', 'wood-planks', '#eceee9', '#d5d8d0', '#aeb2aa', 0.78, 0.02, 0.26],
  ['wood_clapboard_blue', 'Cape Cod Slate Clapboard', 'wood', 'wood-planks', '#6b849c', '#526a82', '#3a4e62', 0.8, 0.03, 0.26],
  ['wood_clapboard_yellow', 'Key West Butter Clapboard', 'wood', 'wood-planks', '#e4c86e', '#caa94e', '#9c7e2e', 0.8, 0.02, 0.26],
  ['wood_boardwalk', 'Weathered Pier Boardwalk', 'wood', 'wood-planks', '#94826e', '#766654', '#463c30', 0.88, 0.02, 0.34],
  ['wood_crate', 'Shipping Timber Crate', 'wood', 'paving-grid', '#c69e68', '#a47e4c', '#6e522e', 0.86, 0.02, 0.32],
  ['wood_shingle_wall', 'Cedar Shingle Siding', 'wood', 'roof-tiles', '#9e7450', '#7e5838', '#523822', 0.86, 0.02, 0.36],
  ['wood_ebony', 'Polished Ebony Trim', 'wood', 'wood-planks', '#2b2422', '#1c1715', '#423835', 0.42, 0.1, 0.18],
  ['wood_cork', 'Acoustic Cork Wall', 'wood', 'terrain-organic', '#b68c5c', '#966e40', '#d2ae82', 0.9, 0.01, 0.3],

  // ===================== 5. METALS & ARCHITECTURAL PANELS (22) =====================
  ['metal_brushed_steel', 'Brushed Stainless Steel', 'metal', 'metal-panels', '#b4bec8', '#98a4b0', '#dce4ec', 0.32, 0.76, 0.18],
  ['metal_titanium', 'Guggenheim Titanium Panels', 'metal', 'metal-panels', '#c2c8ce', '#9ea6ae', '#e6ecf2', 0.28, 0.82, 0.2],
  ['metal_copper_new', 'Polished Architectural Copper', 'metal', 'metal-panels', '#c8764c', '#a25632', '#eaa076', 0.26, 0.84, 0.18],
  ['metal_copper_patina', 'Verdigris Copper Patina', 'metal', 'terrain-organic', '#5ba48e', '#3e7c6a', '#88cbb6', 0.64, 0.42, 0.26],
  ['metal_bronze_dark', 'Statuary Dark Bronze', 'metal', 'metal-panels', '#564434', '#3c2e22', '#8a7056', 0.42, 0.72, 0.22],
  ['metal_brass_gold', 'Brushed Architectural Brass', 'metal', 'metal-panels', '#cca44e', '#a68032', '#ecd080', 0.28, 0.84, 0.18],
  ['metal_corten_rust', 'Corten Weathering Steel', 'metal', 'terrain-organic', '#9c4c2a', '#74341a', '#c26e44', 0.82, 0.48, 0.34],
  ['metal_galvanized', 'Galvanized Zinc Cladding', 'metal', 'metal-panels', '#9ca4ac', '#808890', '#bec6ce', 0.48, 0.66, 0.22],
  ['metal_corrugated_silver', 'Corrugated Steel Siding', 'metal', 'corrugated', '#9aa2ac', '#6d757e', '#c6ced6', 0.5, 0.64, 0.38],
  ['metal_corrugated_rust', 'Rusted Corrugated Iron', 'metal', 'corrugated', '#8c4c34', '#5c2e1e', '#b47458', 0.78, 0.44, 0.42],
  ['metal_corrugated_blue', 'Painted Blue Shed Siding', 'metal', 'corrugated', '#3b6a94', '#264a6c', '#6a98c0', 0.54, 0.42, 0.36],
  ['metal_corrugated_green', 'Painted Green Hangar Siding', 'metal', 'corrugated', '#3d6e54', '#284c38', '#6a9c80', 0.54, 0.42, 0.36],
  ['metal_aluminum_white', 'Alucobond White Cladding', 'metal', 'metal-panels', '#e2e6ec', '#c8ced6', '#8c949e', 0.38, 0.46, 0.16],
  ['metal_aluminum_dark', 'Anodized Gunmetal Cladding', 'metal', 'metal-panels', '#3d444e', '#282e36', '#66707c', 0.36, 0.68, 0.18],
  ['metal_riveted_hull', 'Riveted Ship Hull Steel', 'metal', 'metal-panels', '#5a6672', '#404a54', '#7e8a96', 0.52, 0.68, 0.32],
  ['metal_gold_leaf', 'Temple Gold Leaf', 'metal', 'metal-panels', '#e4b840', '#ba8e20', '#fce080', 0.22, 0.88, 0.16],
  ['metal_cast_iron', 'Victorian Cast Iron', 'metal', 'terrain-organic', '#2e3238', '#1e2126', '#4a5058', 0.62, 0.66, 0.28],
  ['metal_chrome', 'Mirror Chrome Trim', 'metal', 'metal-panels', '#dce2ea', '#b8c2ce', '#ffffff', 0.12, 0.92, 0.1],
  ['metal_diamond_plate', 'Industrial Diamond Tread', 'metal', 'checker-tile', '#7e8690', '#5a626c', '#aeb6c0', 0.46, 0.72, 0.34],
  ['metal_aircraft_skin', 'Aircraft Fuselage Aluminum', 'metal', 'metal-panels', '#d6dce4', '#b4bcc6', '#eef2f6', 0.28, 0.74, 0.18],
  ['metal_oxidized_iron', 'Red Bridge Oxide Steel', 'metal', 'metal-panels', '#a83c2c', '#822a1e', '#cc5c4a', 0.58, 0.48, 0.24],
  ['metal_matte_black', 'Powder-Coated Matte Black', 'metal', 'metal-panels', '#24272c', '#181a1e', '#3c4048', 0.58, 0.42, 0.16],

  // ===================== 6. NATURAL TERRAINS & BIOME SURFACES (48) =====================
  ['terrain_meadow_lush', 'Lush Emerald Meadow', 'terrain', 'terrain-organic', '#4a883c', '#366b2b', '#74b054', 0.92, 0.01, 0.34, 14, 14],
  ['terrain_alpine_grass', 'Alpine Wildflower Turf', 'terrain', 'terrain-organic', '#5c9844', '#427632', '#e8d464', 0.9, 0.01, 0.32, 14, 14],
  ['terrain_forest_moss', 'Deep Forest Moss & Needles', 'terrain', 'terrain-organic', '#325a2e', '#4c3e2a', '#588240', 0.94, 0.01, 0.38, 12, 12],
  ['terrain_rainforest_floor', 'Tropical Rainforest Humus', 'terrain', 'terrain-organic', '#265228', '#3c3220', '#407a34', 0.9, 0.02, 0.38, 12, 12],
  ['terrain_redwood_duff', 'Redwood Bark & Fern Duff', 'terrain', 'terrain-organic', '#4a3a2a', '#2e4e2c', '#6e4e36', 0.94, 0.01, 0.38, 12, 12],
  ['terrain_autumn_leaves', 'New England Autumn Floor', 'terrain', 'terrain-organic', '#b4622e', '#7e3e20', '#d8a23e', 0.92, 0.01, 0.36, 12, 12],
  ['terrain_sakura_petals', 'Sakura Petal Grass', 'terrain', 'terrain-organic', '#5a8e46', '#f4b4cc', '#78aa5a', 0.9, 0.01, 0.3, 12, 12],
  ['terrain_lavender_rows', 'Provence Lavender Rows', 'terrain', 'terrain-ripples', '#7c5ca8', '#5c7c46', '#a886d4', 0.9, 0.01, 0.36, 12, 12],
  ['terrain_tulip_stripes', 'Dutch Striped Tulip Fields', 'terrain', 'terrain-ripples', '#d64458', '#eab838', '#4a8838', 0.88, 0.01, 0.32, 12, 12],
  ['terrain_vineyard_rows', 'Sunlit Vineyard Terraces', 'terrain', 'terrain-ripples', '#6c8840', '#967c56', '#4c6a2c', 0.9, 0.01, 0.34, 12, 12],
  ['terrain_rice_paddies', 'Flooded Terraced Rice', 'terrain', 'terrain-strata', '#689c42', '#4c785c', '#8cc058', 0.52, 0.08, 0.28, 12, 12],
  ['terrain_farmland_crop', 'Plowed Farmland & Wheat', 'terrain', 'terrain-ripples', '#b89a4c', '#6e5638', '#5c883c', 0.92, 0.01, 0.34, 14, 14],
  ['terrain_bamboo_moss', 'Kyoto Bamboo Moss Floor', 'terrain', 'terrain-organic', '#4a7a3a', '#6e7c44', '#2e5628', 0.92, 0.01, 0.34, 12, 12],
  ['terrain_savanna_dry', 'Golden Acacia Savanna', 'terrain', 'terrain-organic', '#b89c4e', '#8c763c', '#d4ba6c', 0.92, 0.01, 0.34, 14, 14],
  ['terrain_steppe_grass', 'Mongolian Steppe Grass', 'terrain', 'terrain-organic', '#8c9450', '#70763e', '#b2b470', 0.92, 0.01, 0.32, 14, 14],
  ['terrain_mediterranean', 'Olive Scrub & Limestone Soil', 'terrain', 'terrain-organic', '#989658', '#bfa672', '#647640', 0.92, 0.01, 0.36, 14, 14],
  ['terrain_sahara_dunes', 'Sahara Golden Sand Ripples', 'terrain', 'terrain-ripples', '#e2be80', '#c49856', '#f2d6a0', 0.9, 0.01, 0.32, 16, 16],
  ['terrain_namib_red_sand', 'Namib Red Sand Dunes', 'terrain', 'terrain-ripples', '#c87248', '#a0522e', '#df9268', 0.9, 0.01, 0.34, 16, 16],
  ['terrain_white_sands', 'White Sands Gypsum Dunes', 'terrain', 'terrain-ripples', '#ece8de', '#d6cfc0', '#ffffff', 0.88, 0.02, 0.28, 16, 16],
  ['terrain_oasis_sand', 'Oasis Damp Palm Sand', 'terrain', 'terrain-organic', '#c8b07a', '#528044', '#e4cfa0', 0.86, 0.02, 0.3, 12, 12],
  ['terrain_canyon_strata', 'Grand Canyon Stratified Rock', 'terrain', 'terrain-strata', '#bc5c3a', '#8e3e24', '#de9c68', 0.92, 0.02, 0.44, 10, 10],
  ['terrain_badlands_clay', 'Badlands Cracked Terracotta', 'terrain', 'terrain-cracks', '#c8764a', '#984e30', '#dfb07c', 0.92, 0.02, 0.4, 10, 10],
  ['terrain_salt_flats', 'Uyuni Hex Salt Crust', 'terrain', 'terrain-hex', '#e8edf2', '#cfd8e2', '#ffffff', 0.38, 0.06, 0.24, 14, 14],
  ['terrain_alkali_playa', 'Cracked Alkali Desert Playa', 'terrain', 'terrain-cracks', '#d8ccb6', '#b8a890', '#8c7e6a', 0.9, 0.01, 0.34, 14, 14],
  ['terrain_snow_powder', 'Fresh Alpine Powder Snow', 'terrain', 'terrain-organic', '#eef4fa', '#d6e4f2', '#ffffff', 0.72, 0.04, 0.2, 14, 14],
  ['terrain_tundra_frost', 'Arctic Permafrost & Lichen', 'terrain', 'terrain-organic', '#b8c4ce', '#7c8a7e', '#e2ebf4', 0.86, 0.03, 0.32, 12, 12],
  ['terrain_glacier_ice', 'Deep Crevasse Glacier Ice', 'terrain', 'terrain-cracks', '#8cc8e8', '#4e96c4', '#d8f0fc', 0.22, 0.14, 0.32, 10, 10],
  ['terrain_pack_ice', 'Sea Pack Ice Plates', 'terrain', 'terrain-hex', '#d8eaf6', '#7cb4d6', '#f4f9fc', 0.32, 0.1, 0.28, 12, 12],
  ['terrain_volcanic_ash', 'Volcanic Black Basalt Ash', 'terrain', 'terrain-organic', '#34363c', '#222428', '#52565e', 0.94, 0.06, 0.42, 12, 12],
  ['terrain_lava_crust', 'Cooling Magma Crust', 'terrain', 'terrain-cracks', '#2a2628', '#181618', '#ff5a1f', 0.86, 0.12, 0.44, 10, 10],
  ['terrain_sulfur_crust', 'Geothermal Sulfur Terrace', 'terrain', 'terrain-strata', '#d4c454', '#989e46', '#e6e0b8', 0.78, 0.06, 0.34, 12, 12],
  ['terrain_geothermal_pool', 'Silica Sinter & Mineral Crust', 'terrain', 'terrain-organic', '#d8d6c8', '#4ab8c4', '#e09848', 0.56, 0.1, 0.3, 12, 12],
  ['terrain_basalt_coast', 'Black Sand & Basalt Coast', 'terrain', 'terrain-hex', '#30343a', '#484e56', '#666e78', 0.84, 0.1, 0.4, 12, 12],
  ['terrain_mangrove_mud', 'Tidal Mangrove Silt', 'terrain', 'terrain-organic', '#4e4838', '#343c2c', '#6e644c', 0.68, 0.06, 0.34, 12, 12],
  ['terrain_cypress_bayou', 'Mossy Bayou Marshland', 'terrain', 'terrain-organic', '#3e5436', '#2a3a26', '#64764c', 0.74, 0.05, 0.34, 12, 12],
  ['terrain_peat_bog', 'Highland Heather Peat Bog', 'terrain', 'terrain-organic', '#544638', '#6c5268', '#4a6438', 0.88, 0.03, 0.36, 12, 12],
  ['terrain_coral_sand', 'Turquoise Coral Atoll Sand', 'terrain', 'terrain-ripples', '#efe2c0', '#88d8cc', '#faf2dc', 0.84, 0.02, 0.26, 14, 14],
  ['terrain_pebble_beach', 'Coastal Shingle Pebbles', 'terrain', 'terrain-hex', '#8c8a84', '#686660', '#b4aea4', 0.88, 0.04, 0.4, 14, 14],
  ['terrain_chalk_downs', 'White Chalk & Coastal Turf', 'terrain', 'terrain-strata', '#dcdcd2', '#648e48', '#f0f0e8', 0.9, 0.02, 0.34, 12, 12],
  ['terrain_karst_jungle', 'Karst Limestone & Jungle', 'terrain', 'terrain-strata', '#426e3a', '#7c827a', '#2e522a', 0.9, 0.02, 0.4, 12, 12],
  ['terrain_alpine_scree', 'High Alpine Granite Scree', 'terrain', 'terrain-cracks', '#82868c', '#5e6268', '#c8ced6', 0.92, 0.04, 0.42, 12, 12],
  ['terrain_red_clay', 'Outback Red Iron Clay', 'terrain', 'terrain-cracks', '#b04e32', '#863620', '#cc6e4c', 0.92, 0.02, 0.38, 14, 14],
  ['terrain_mud_wet', 'Rain-Soaked Mud Track', 'terrain', 'terrain-organic', '#584432', '#3a2c20', '#745c44', 0.54, 0.08, 0.36, 12, 12],
  ['terrain_riverbed', 'Smooth River Cobbles', 'terrain', 'terrain-hex', '#6e7270', '#4e5250', '#969a96', 0.62, 0.08, 0.38, 12, 12],
  ['terrain_crystal_mesa', 'Crystalline Mineral Mesa', 'terrain', 'terrain-hex', '#6e5e94', '#4a3c6c', '#a896d8', 0.42, 0.22, 0.38, 12, 12],
  ['terrain_ocean_seabed', 'Deep Ocean Sandy Seabed', 'terrain', 'terrain-ripples', '#2a4a58', '#1c3642', '#446e7e', 0.92, 0.02, 0.28, 16, 16],
  ['terrain_lunar_dust', 'Lunar Cratered Regolith', 'terrain', 'terrain-organic', '#9c9ea2', '#74767a', '#bec0c4', 0.96, 0.02, 0.4, 14, 14],
  ['terrain_martian_dust', 'Martian Iron Oxide Regolith', 'terrain', 'terrain-ripples', '#bc623e', '#8e4226', '#d8825c', 0.94, 0.03, 0.38, 14, 14],

  // ===================== 7. ROADS, PAVING & PLAZAS (22) =====================
  ['paving_asphalt_fresh', 'Fresh Blacktop Asphalt', 'paving', 'terrain-organic', '#2a2e36', '#1e2228', '#424854', 0.86, 0.05, 0.26],
  ['paving_asphalt_worn', 'Weathered Cracked Asphalt', 'paving', 'terrain-cracks', '#424750', '#2d3138', '#646a74', 0.9, 0.04, 0.34],
  ['paving_cobble_roman', 'Roman Sampietrini Cobble', 'paving', 'brick', '#565a62', '#3c4048', '#787e88', 0.84, 0.08, 0.42],
  ['paving_cobble_paris', 'Parisian Granite Setts', 'paving', 'brick', '#74787e', '#565a60', '#969aa0', 0.82, 0.08, 0.38],
  ['paving_herringbone', 'Red Herringbone Pavers', 'paving', 'brick', '#9c5442', '#7c3e30', '#b89c88', 0.84, 0.04, 0.34],
  ['paving_plaza_marble', 'Civic Plaza Marble Tiles', 'paving', 'paving-grid', '#dad6cc', '#c0bab0', '#9c968c', 0.48, 0.08, 0.18],
  ['paving_plaza_granite', 'Modern Plaza Granite Slabs', 'paving', 'paving-grid', '#8c929a', '#70767e', '#aeb4bc', 0.68, 0.08, 0.22],
  ['paving_sidewalk_nyc', 'City Concrete Sidewalk', 'paving', 'paving-grid', '#9a9ea4', '#80848a', '#64686e', 0.86, 0.04, 0.28],
  ['paving_flagstone', 'Garden Slate Flagstones', 'paving', 'terrain-hex', '#6e747a', '#52585e', '#4c6640', 0.86, 0.05, 0.36],
  ['paving_terracotta_patio', 'Terracotta Courtyard Tile', 'paving', 'paving-grid', '#c06a44', '#9e5030', '#d8bfa4', 0.78, 0.04, 0.28],
  ['paving_checker_plaza', 'Black & White Checker Plaza', 'paving', 'checker-tile', '#e6e4dc', '#282c32', '#989690', 0.42, 0.08, 0.16],
  ['paving_gravel_park', 'Crushed Park Gravel Path', 'paving', 'terrain-organic', '#b8ae9a', '#968c78', '#d4ccb8', 0.94, 0.02, 0.36],
  ['paving_dirt_road', 'Country Dirt Track', 'paving', 'terrain-ripples', '#987a56', '#785c3c', '#b49872', 0.94, 0.01, 0.36],
  ['paving_runway_tarmac', 'Airport Runway Tarmac', 'paving', 'paving-grid', '#343840', '#242830', '#e6e8ec', 0.84, 0.06, 0.26],
  ['paving_tactile_yellow', 'Station Tactile Paving', 'paving', 'paving-grid', '#e4b838', '#c49820', '#f6d468', 0.74, 0.04, 0.34],
  ['paving_brick_walk', 'Historic Brick Promenade', 'paving', 'brick', '#a65846', '#844232', '#c8b4a0', 0.84, 0.04, 0.34],
  ['paving_zen_gravel', 'Japanese Raked Zen Gravel', 'paving', 'terrain-ripples', '#d6d2c8', '#bab6ac', '#eceae2', 0.92, 0.02, 0.3],
  ['paving_stone_steps', 'Carved Temple Stone Steps', 'paving', 'stone-blocks', '#a8a294', '#868072', '#645e52', 0.88, 0.03, 0.36],
  ['paving_track_ballast', 'Railway Crushed Ballast', 'paving', 'terrain-organic', '#6a6660', '#4c4842', '#8c867e', 0.96, 0.04, 0.44],
  ['paving_turf_stadium', 'Manicured Stadium Turf', 'paving', 'terrain-ripples', '#3a8c3c', '#2c722e', '#62b25e', 0.86, 0.01, 0.22],
  ['paving_tennis_clay', 'Red Clay Court Surface', 'paving', 'terrain-organic', '#c4623c', '#a84e2c', '#f0f2f4', 0.88, 0.01, 0.24],
  ['paving_track_running', 'Synthetic Running Track', 'paving', 'terrain-ripples', '#b84838', '#983828', '#f0f2f4', 0.82, 0.02, 0.22],

  // ===================== 8. ROOFS & DOMES (18) =====================
  ['roof_terracotta_tile', 'Spanish Terracotta Roof', 'roof', 'roof-tiles', '#c25e3c', '#984226', '#df8460', 0.82, 0.04, 0.42],
  ['roof_slate_blue', 'French Mansard Blue Slate', 'roof', 'roof-tiles', '#465262', '#303a48', '#687688', 0.72, 0.12, 0.36],
  ['roof_slate_black', 'Charcoal Slate Shingles', 'roof', 'roof-tiles', '#34383e', '#22252a', '#525860', 0.76, 0.1, 0.36],
  ['roof_kawara_grey', 'Japanese Kawara Ceramic Tile', 'roof', 'roof-tiles', '#4c525a', '#323840', '#747c86', 0.64, 0.14, 0.4],
  ['roof_imperial_gold', 'Forbidden City Glazed Gold', 'roof', 'roof-tiles', '#d49a2a', '#a87416', '#f2c458', 0.36, 0.28, 0.38],
  ['roof_thatch_reed', 'Cottage Thatched Reed', 'roof', 'terrain-ripples', '#a68c58', '#826a3c', '#c6ae7a', 0.96, 0.01, 0.44],
  ['roof_cedar_shake', 'Alpine Cedar Shake Roof', 'roof', 'roof-tiles', '#7e5a3e', '#5e4028', '#9c785a', 0.88, 0.02, 0.4],
  ['roof_zinc_seam', 'Standing-Seam Zinc Roof', 'roof', 'corrugated', '#76808a', '#56606a', '#9ea8b2', 0.46, 0.64, 0.3],
  ['roof_copper_green', 'Cathedral Patina Dome', 'roof', 'corrugated', '#549c88', '#387464', '#7ec4b0', 0.56, 0.48, 0.28],
  ['roof_asphalt_shingle', 'Suburban Asphalt Shingles', 'roof', 'roof-tiles', '#545860', '#3e4248', '#72767e', 0.88, 0.04, 0.36],
  ['roof_asphalt_brown', 'Suburban Brown Shingles', 'roof', 'roof-tiles', '#6e5242', '#523b2e', '#8c6e5c', 0.88, 0.04, 0.36],
  ['roof_snow_dusted', 'Snow-Covered Alpine Roof', 'roof', 'roof-tiles', '#dce6f0', '#b4c4d4', '#ffffff', 0.76, 0.04, 0.3],
  ['roof_metal_red', 'Red Standing-Seam Barn Roof', 'roof', 'corrugated', '#a8342a', '#80221a', '#cc564a', 0.48, 0.46, 0.32],
  ['roof_metal_green', 'Forest Green Metal Roof', 'roof', 'corrugated', '#326848', '#204a32', '#528c68', 0.48, 0.46, 0.32],
  ['roof_flat_gravel', 'Skyscraper Ballast Flat Roof', 'roof', 'terrain-organic', '#767a80', '#5a5e64', '#94989e', 0.92, 0.04, 0.34],
  ['roof_flat_membrane', 'White Cool-Roof Membrane', 'roof', 'metal-panels', '#dce0e6', '#c2c8d0', '#9ca2aa', 0.76, 0.08, 0.18],
  ['roof_green_turf', 'Nordic Living Grass Roof', 'roof', 'terrain-organic', '#4e843c', '#386428', '#76a852', 0.92, 0.01, 0.36],
  ['roof_glass_skylight', 'Atrium Glass Skylight Grid', 'roof', 'paving-grid', '#8ec4e2', '#4c7894', '#d8f0fc', 0.16, 0.38, 0.24],

  // ===================== 9. INTERIORS, FABRICS & TILES (20) =====================
  ['int_carpet_hotel', 'Grand Hotel Geometric Carpet', 'interior', 'fabric-weave', '#7e2a38', '#c89e48', '#4e1822', 0.92, 0.01, 0.22],
  ['int_carpet_office_blue', 'Corporate Blue Carpet Tile', 'interior', 'fabric-weave', '#3e546c', '#2e4054', '#58708a', 0.92, 0.01, 0.2],
  ['int_carpet_office_grey', 'Modern Slate Carpet Tile', 'interior', 'fabric-weave', '#626872', '#4c525a', '#7c828c', 0.92, 0.01, 0.2],
  ['int_carpet_cinema', 'Cinema Starlight Carpet', 'interior', 'fabric-weave', '#321c48', '#c03854', '#e8b848', 0.9, 0.02, 0.22],
  ['int_carpet_persian', 'Woven Persian Rug', 'interior', 'fabric-weave', '#962e2e', '#243c5c', '#d8b464', 0.9, 0.01, 0.24],
  ['int_tile_subway', 'Glossy White Subway Tile', 'interior', 'brick', '#eef2f5', '#dce2e8', '#98a2ac', 0.24, 0.06, 0.22],
  ['int_tile_ceramic_blue', 'Mediterranean Azulejo Tile', 'interior', 'checker-tile', '#eef2f8', '#2e68a8', '#7ca8d8', 0.26, 0.06, 0.2],
  ['int_tile_diner', 'Retro Diner Checker Tile', 'interior', 'checker-tile', '#f0f0ec', '#222428', '#b8b8b4', 0.3, 0.06, 0.16],
  ['int_tile_mall_cream', 'Mall Polished Porcelain', 'interior', 'paving-grid', '#e8e2d6', '#d2cabd', '#b8afa0', 0.22, 0.08, 0.14],
  ['int_tile_hospital', 'Clinical Mint Vinyl Tile', 'interior', 'paving-grid', '#d8ebe6', '#c0dcd4', '#a4c4bc', 0.36, 0.04, 0.12],
  ['int_wallpaper_stripe', 'Boutique Striped Wallpaper', 'interior', 'corrugated', '#e8dec8', '#d2c2a2', '#f6f0e4', 0.82, 0.02, 0.14],
  ['int_wallpaper_damask', 'Victorian Emerald Wallpaper', 'interior', 'fabric-weave', '#2e5848', '#1e3e32', '#64927c', 0.8, 0.04, 0.18],
  ['int_velvet_crimson', 'Theater Crimson Velvet', 'interior', 'fabric-weave', '#8c1c28', '#5e1018', '#b83240', 0.94, 0.01, 0.26],
  ['int_velvet_royal', 'Royal Sapphire Velvet', 'interior', 'fabric-weave', '#223a78', '#142450', '#3e5ca8', 0.94, 0.01, 0.26],
  ['int_linen_warm', 'Woven Warm Linen Fabric', 'interior', 'fabric-weave', '#dfd6c4', '#c8bda8', '#efe8dc', 0.92, 0.01, 0.2],
  ['int_leather_tan', 'Saddle Tan Leather', 'interior', 'terrain-organic', '#9c6238', '#7a4824', '#bc8254', 0.56, 0.06, 0.22],
  ['int_leather_black', 'Executive Black Leather', 'interior', 'terrain-organic', '#26282c', '#181a1e', '#3e4248', 0.48, 0.08, 0.2],
  ['int_acoustic_ceiling', 'Drop-Ceiling Acoustic Grid', 'interior', 'paving-grid', '#e4e6e8', '#ced2d6', '#9ca2a8', 0.88, 0.02, 0.22],
  ['int_wood_slat_wall', 'Modern Acoustic Wood Slats', 'interior', 'corrugated', '#a87c4e', '#2c241e', '#c89e6c', 0.72, 0.04, 0.34],
  ['int_neon_arcade', 'Retro Arcade Neon Carpet', 'interior', 'fabric-weave', '#1c1836', '#ec4899', '#22d3ee', 0.86, 0.04, 0.2],

  // ===================== 10. FOLIAGE & BARK (14) =====================
  ['foliage_oak', 'Temperate Oak Canopy', 'foliage', 'foliage-canopy', '#447c38', '#2c5824', '#6ea44e', 0.88, 0.01, 0.34],
  ['foliage_pine', 'Evergreen Pine Needles', 'foliage', 'foliage-canopy', '#2a5838', '#1a3c24', '#467a52', 0.88, 0.01, 0.36],
  ['foliage_sakura', 'Sakura Pink Blossoms', 'foliage', 'foliage-canopy', '#f4a4c0', '#dc7ea0', '#fde0ea', 0.84, 0.01, 0.3],
  ['foliage_autumn_red', 'Crimson Maple Leaves', 'foliage', 'foliage-canopy', '#c83e28', '#922616', '#e87c38', 0.86, 0.01, 0.34],
  ['foliage_autumn_gold', 'Golden Aspen Leaves', 'foliage', 'foliage-canopy', '#dba22e', '#b47c18', '#f4cc58', 0.86, 0.01, 0.32],
  ['foliage_palm', 'Tropical Palm Fronds', 'foliage', 'foliage-canopy', '#488c34', '#2e6420', '#78b44c', 0.82, 0.02, 0.34],
  ['foliage_bamboo', 'Jade Bamboo Leaves', 'foliage', 'foliage-canopy', '#5c9a42', '#3e7228', '#86be5e', 0.82, 0.02, 0.3],
  ['foliage_acacia', 'Olive Acacia Canopy', 'foliage', 'foliage-canopy', '#7c9442', '#586c2c', '#a2b662', 0.88, 0.01, 0.34],
  ['foliage_cypress', 'Mediterranean Cypress', 'foliage', 'foliage-canopy', '#385c36', '#243e22', '#567c4e', 0.88, 0.01, 0.34],
  ['foliage_cactus', 'Ribbed Saguaro Cactus', 'foliage', 'corrugated', '#4a8048', '#305c30', '#70a468', 0.82, 0.02, 0.36],
  ['bark_oak', 'Deep Furrowed Oak Bark', 'foliage', 'bark-grain', '#644c3a', '#443224', '#826854', 0.94, 0.01, 0.44],
  ['bark_birch', 'Silver White Birch Bark', 'foliage', 'bark-grain', '#e4e0d8', '#3a3430', '#c8c2b6', 0.88, 0.02, 0.34],
  ['bark_redwood', 'Fibrous Giant Redwood Bark', 'foliage', 'bark-grain', '#7c422c', '#542818', '#9e5c42', 0.94, 0.01, 0.44],
  ['bark_palm', 'Ringed Palm Trunk', 'foliage', 'terrain-strata', '#88725a', '#64503c', '#a89278', 0.92, 0.01, 0.4],

  // ===================== 11. INDUSTRIAL & INFRASTRUCTURE (14) =====================
  ['ind_container_red', 'Cargo Container Crimson', 'industrial', 'corrugated', '#b4342c', '#88221c', '#d45248', 0.58, 0.42, 0.38],
  ['ind_container_blue', 'Cargo Container Maersk Blue', 'industrial', 'corrugated', '#2e74a8', '#1e527a', '#5698ca', 0.58, 0.42, 0.38],
  ['ind_container_green', 'Cargo Container Evergreen', 'industrial', 'corrugated', '#286c4c', '#1a4a34', '#488e6c', 0.58, 0.42, 0.38],
  ['ind_container_orange', 'Cargo Container Hapag Orange', 'industrial', 'corrugated', '#d46a24', '#a44c14', '#ec8e4a', 0.58, 0.42, 0.38],
  ['ind_solar_panel', 'Photovoltaic Solar Array', 'industrial', 'solar-grid', '#1a2e52', '#0e1c36', '#94b8e2', 0.18, 0.56, 0.22],
  ['ind_hazard_stripe', 'Safety Hazard Striping', 'industrial', 'corrugated', '#eab308', '#18181b', '#facc15', 0.64, 0.12, 0.2],
  ['ind_steel_grate', 'Industrial Steel Grating', 'industrial', 'checker-tile', '#58606a', '#24282e', '#868e98', 0.52, 0.72, 0.36],
  ['ind_concrete_dam', 'Hydroelectric Dam Concrete', 'industrial', 'stone-blocks', '#8c9094', '#6e7276', '#54585c', 0.9, 0.04, 0.34],
  ['ind_silo_steel', 'Ribbed Grain Silo Steel', 'industrial', 'corrugated', '#b4bcc4', '#8e969e', '#d6dee6', 0.42, 0.72, 0.32],
  ['ind_tarp_canvas', 'Market Awning Canvas', 'industrial', 'corrugated', '#c83e34', '#f2efe8', '#982a22', 0.88, 0.01, 0.22],
  ['ind_tarp_blue', 'Waterproof Utility Tarp', 'industrial', 'fabric-weave', '#2a64a8', '#1c487c', '#4c86c8', 0.72, 0.06, 0.22],
  ['ind_pipe_insulation', 'Refinery Silver Piping', 'industrial', 'metal-panels', '#a8b2bc', '#828c96', '#d0dae4', 0.38, 0.74, 0.24],
  ['ind_turbine_white', 'Wind Turbine Fiberglass', 'industrial', 'metal-panels', '#edf0f4', '#d6dce2', '#ffffff', 0.36, 0.18, 0.12],
  ['ind_greenhouse_glass', 'Botanical Greenhouse Glass', 'industrial', 'paving-grid', '#b4dce8', '#7aa4b2', '#eef8fc', 0.18, 0.28, 0.22],

  // ===================== 12. EXOPLANET & COSMIC SURFACES (10) =====================
  ['alien_europa_ice', 'Europa Red-Lineae Ice', 'alien', 'terrain-cracks', '#c6d8e6', '#9a6858', '#e6f0f8', 0.32, 0.12, 0.34],
  ['alien_titan_dunes', 'Titan Hydrocarbon Dunes', 'alien', 'terrain-ripples', '#c88838', '#965e1e', '#e2aa5c', 0.86, 0.04, 0.32],
  ['alien_kepler_moss', 'Kepler-442b Crimson Moss', 'alien', 'terrain-organic', '#3ca67e', '#8c3e5a', '#6cd4a8', 0.88, 0.02, 0.34],
  ['alien_biolum_soil', 'Bioluminescent Spore Soil', 'alien', 'terrain-organic', '#26384c', '#1c6e8c', '#48e6d4', 0.76, 0.08, 0.34],
  ['alien_purple_regolith', 'Violet Exoplanet Regolith', 'alien', 'terrain-ripples', '#6c5288', '#4a3662', '#9478b4', 0.9, 0.04, 0.36],
  ['alien_sulfur_io', 'Volcanic Io Sulfur Plain', 'alien', 'terrain-organic', '#d8c442', '#b86824', '#f2e878', 0.86, 0.04, 0.36],
  ['alien_metallic_hull', 'Alien Megastructure Alloy', 'alien', 'terrain-hex', '#3c485c', '#242c3a', '#68d4f4', 0.26, 0.82, 0.32],
  ['alien_obsidian_hex', 'Crystalline Basalt World', 'alien', 'terrain-hex', '#262432', '#161420', '#7e5cd6', 0.34, 0.42, 0.4],
  ['alien_methane_ice', 'Frozen Nitrogen Glacier', 'alien', 'terrain-cracks', '#a8d2ec', '#70a4c8', '#dceefa', 0.26, 0.16, 0.3],
  ['alien_amber_desert', 'Amber Silica Exodesert', 'alien', 'terrain-ripples', '#d6963c', '#a86e20', '#f0ba64', 0.88, 0.04, 0.34],
];

export const TEXTURE_CATALOG: readonly ProceduralTextureDescriptor[] = RAW_TEXTURE_SPECS.map(
  (entry, idx) => ({
    id: entry[0],
    label: entry[1],
    family: entry[2],
    pattern: entry[3],
    baseHex: entry[4],
    secondaryHex: entry[5],
    accentHex: entry[6],
    roughness: entry[7],
    metalness: entry[8],
    bumpScale: entry[9],
    repeatX: entry[10] ?? 4,
    repeatY: entry[11] ?? 4,
    seed: 1009 + idx * 7919,
  })
);

export const TEXTURE_CATALOG_COUNT = TEXTURE_CATALOG.length;

const DESCRIPTOR_MAP = new Map<string, ProceduralTextureDescriptor>(
  TEXTURE_CATALOG.map((d) => [d.id, d])
);

const FAMILY_INDEX = new Map<TextureFamily, ProceduralTextureDescriptor[]>();
for (const desc of TEXTURE_CATALOG) {
  let list = FAMILY_INDEX.get(desc.family);
  if (!list) {
    list = [];
    FAMILY_INDEX.set(desc.family, list);
  }
  list.push(desc);
}

/**
 * Fast, deterministic 256x256 procedural Canvas painter (<1ms per texture!).
 * Generates crisp albedo textures across all 18 pattern algorithms.
 */
function paintTextureCanvas(desc: ProceduralTextureDescriptor, size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(desc.seed);
  const base = hexToRgb(desc.baseHex);
  const sec = hexToRgb(desc.secondaryHex);
  const acc = hexToRgb(desc.accentHex);

  ctx.fillStyle = desc.baseHex;
  ctx.fillRect(0, 0, size, size);

  switch (desc.pattern) {
    case 'brick': {
      ctx.fillStyle = desc.accentHex;
      ctx.fillRect(0, 0, size, size);
      const rows = 12;
      const cols = 6;
      const bh = size / rows;
      const bw = size / cols;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (bw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const t = rnd() * 0.72;
          const col = mixRgb(base, sec, t);
          const jitter = (rnd() - 0.5) * 18;
          ctx.fillStyle = rgbStr(col[0] + jitter, col[1] + jitter * 0.85, col[2] + jitter * 0.75);
          ctx.fillRect(c * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
        }
      }
      // Subtle weathering streaks
      for (let i = 0; i < 180; i++) {
        ctx.fillStyle = rgbStr(sec[0], sec[1], sec[2], 0.14);
        ctx.fillRect(rnd() * size, rnd() * size, 2 + rnd() * 6, 3 + rnd() * 14);
      }
      break;
    }

    case 'stone-blocks': {
      ctx.fillStyle = desc.accentHex;
      ctx.fillRect(0, 0, size, size);
      const rows = 8;
      const cols = 4;
      const bh = size / rows;
      const bw = size / cols;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (bw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const col = mixRgb(base, sec, rnd() * 0.65);
          ctx.fillStyle = rgbStr(col[0], col[1], col[2]);
          ctx.fillRect(c * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
          ctx.strokeStyle = rgbStr(acc[0], acc[1], acc[2], 0.35);
          ctx.lineWidth = 1;
          ctx.strokeRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
        }
      }
      for (let i = 0; i < 420; i++) {
        const col = rnd() > 0.5 ? acc : sec;
        ctx.fillStyle = rgbStr(col[0], col[1], col[2], 0.18);
        ctx.fillRect(rnd() * size, rnd() * size, 2, 2);
      }
      break;
    }

    case 'curtain-wall': {
      // Modern architectural glass / framed facade grid
      ctx.fillStyle = desc.secondaryHex;
      ctx.fillRect(0, 0, size, size);
      const cols = 8;
      const rows = 8;
      const cw = size / cols;
      const ch = size / rows;
      for (let r = 0; r < rows; r++) {
        const spandrelH = ch * 0.24;
        ctx.fillStyle = rgbStr(sec[0] * 0.85, sec[1] * 0.85, sec[2] * 0.85);
        ctx.fillRect(0, r * ch, size, spandrelH);
        for (let c = 0; c < cols; c++) {
          const lit = rnd() > 0.62;
          const paneCol = lit ? mixRgb(base, acc, 0.35 + rnd() * 0.45) : mixRgb(base, sec, 0.25 + rnd() * 0.35);
          const grad = ctx.createLinearGradient(c * cw, r * ch + spandrelH, c * cw, (r + 1) * ch);
          grad.addColorStop(0, rgbStr(paneCol[0] + 22, paneCol[1] + 22, paneCol[2] + 22));
          grad.addColorStop(1, rgbStr(paneCol[0] - 18, paneCol[1] - 18, paneCol[2] - 18));
          ctx.fillStyle = grad;
          ctx.fillRect(c * cw + 2, r * ch + spandrelH + 1, cw - 4, ch - spandrelH - 3);
        }
      }
      break;
    }

    case 'wood-planks': {
      const planks = 8;
      const ph = size / planks;
      for (let r = 0; r < planks; r++) {
        const y = r * ph;
        const shift = (r % 3) * (size / 3);
        for (let seg = -1; seg <= 2; seg++) {
          const x = seg * (size * 0.5) + shift;
          const col = mixRgb(base, sec, rnd() * 0.6);
          ctx.fillStyle = rgbStr(col[0], col[1], col[2]);
          ctx.fillRect(x, y + 1, size * 0.5 - 1, ph - 2);
          ctx.strokeStyle = rgbStr(acc[0], acc[1], acc[2], 0.55);
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x, y, size * 0.5, ph);
        }
        // Wood grain streaks
        for (let g = 0; g < 18; g++) {
          ctx.fillStyle = rgbStr(sec[0], sec[1], sec[2], 0.16);
          ctx.fillRect(0, y + rnd() * ph, size, 1.2);
        }
      }
      break;
    }

    case 'metal-panels': {
      const grad = ctx.createLinearGradient(0, 0, size, size);
      grad.addColorStop(0, desc.baseHex);
      grad.addColorStop(0.5, desc.accentHex);
      grad.addColorStop(1, desc.secondaryHex);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 240; i++) {
        const y = rnd() * size;
        ctx.fillStyle = rnd() > 0.5 ? rgbStr(acc[0], acc[1], acc[2], 0.12) : rgbStr(sec[0], sec[1], sec[2], 0.12);
        ctx.fillRect(0, y, size, 1.2);
      }
      ctx.strokeStyle = rgbStr(sec[0] * 0.65, sec[1] * 0.65, sec[2] * 0.65, 0.45);
      ctx.lineWidth = 1.5;
      for (let p = 0; p < size; p += 64) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
        ctx.stroke();
      }
      break;
    }

    case 'corrugated': {
      const ribs = 16;
      const rw = size / ribs;
      for (let i = 0; i < ribs; i++) {
        const x = i * rw;
        const g = ctx.createLinearGradient(x, 0, x + rw, 0);
        g.addColorStop(0, desc.secondaryHex);
        g.addColorStop(0.42, desc.accentHex);
        g.addColorStop(0.75, desc.baseHex);
        g.addColorStop(1, desc.secondaryHex);
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, rw, size);
      }
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = rgbStr(sec[0], sec[1], sec[2], 0.14);
        ctx.fillRect(rnd() * size, rnd() * size, 3, 2);
      }
      break;
    }

    case 'terrain-organic': {
      // Soft natural mottled soil / grass / foliage / rock texture
      for (let i = 0; i < 140; i++) {
        const x = rnd() * size;
        const y = rnd() * size;
        const rad = 10 + rnd() * 34;
        const col = rnd() > 0.35 ? sec : acc;
        ctx.fillStyle = rgbStr(col[0], col[1], col[2], 0.18 + rnd() * 0.18);
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 720; i++) {
        const col = rnd() > 0.5 ? acc : sec;
        ctx.fillStyle = rgbStr(col[0], col[1], col[2], 0.32);
        ctx.fillRect(rnd() * size, rnd() * size, 2 + rnd() * 3, 2 + rnd() * 3);
      }
      break;
    }

    case 'terrain-strata': {
      const bands = 22;
      const bh = size / bands;
      for (let b = 0; b < bands; b++) {
        const t = (Math.sin(b * 0.9 + desc.seed * 0.01) * 0.5 + 0.5);
        const col = b % 5 === 0 ? mixRgb(base, acc, 0.55) : mixRgb(base, sec, t);
        ctx.fillStyle = rgbStr(col[0], col[1], col[2]);
        ctx.fillRect(0, b * bh, size, bh + 1);
      }
      for (let i = 0; i < 380; i++) {
        const col = rnd() > 0.5 ? acc : sec;
        ctx.fillStyle = rgbStr(col[0], col[1], col[2], 0.24);
        ctx.fillRect(rnd() * size, rnd() * size, 8 + rnd() * 24, 2);
      }
      break;
    }

    case 'terrain-ripples': {
      for (let y = 0; y < size; y += 8) {
        const wave = Math.sin((y / size) * Math.PI * 10 + desc.seed) * 10;
        const col = y % 16 === 0 ? acc : sec;
        ctx.strokeStyle = rgbStr(col[0], col[1], col[2], 0.42);
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(size * 0.33, y + wave, size * 0.66, y - wave, size, y);
        ctx.stroke();
      }
      for (let i = 0; i < 420; i++) {
        const col = rnd() > 0.5 ? acc : sec;
        ctx.fillStyle = rgbStr(col[0], col[1], col[2], 0.22);
        ctx.fillRect(rnd() * size, rnd() * size, 2, 2);
      }
      break;
    }

    case 'terrain-hex': {
      // Hexagonal / polygonal basalt, salt flats, or crystal cells
      const r = 20;
      const dx = r * 1.5;
      const dy = r * Math.sqrt(3);
      for (let row = -1; row < size / dy + 2; row++) {
        for (let colI = -1; colI < size / dx + 2; colI++) {
          const cx = colI * dx;
          const cy = row * dy + (colI % 2 === 0 ? 0 : dy * 0.5);
          const col = mixRgb(base, sec, rnd() * 0.55);
          ctx.fillStyle = rgbStr(col[0], col[1], col[2]);
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const px = cx + Math.cos(a) * (r - 1.2);
            const py = cy + Math.sin(a) * (r - 1.2);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = rgbStr(acc[0], acc[1], acc[2], 0.55);
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
      break;
    }

    case 'terrain-cracks': {
      for (let i = 0; i < 80; i++) {
        const col = mixRgb(base, sec, rnd());
        ctx.fillStyle = rgbStr(col[0], col[1], col[2], 0.22);
        ctx.beginPath();
        ctx.arc(rnd() * size, rnd() * size, 12 + rnd() * 32, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = rgbStr(acc[0], acc[1], acc[2], 0.72);
      ctx.lineWidth = 1.8;
      for (let c = 0; c < 18; c++) {
        let px = rnd() * size;
        let py = rnd() * size;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let s = 0; s < 6; s++) {
          px += (rnd() - 0.5) * 48;
          py += (rnd() - 0.5) * 48;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      break;
    }

    case 'paving-grid': {
      const step = 32;
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step) {
          const col = mixRgb(base, sec, rnd() * 0.4);
          ctx.fillStyle = rgbStr(col[0], col[1], col[2]);
          ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
        }
      }
      ctx.strokeStyle = rgbStr(acc[0], acc[1], acc[2], 0.52);
      ctx.lineWidth = 1.5;
      for (let p = 0; p < size; p += step) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
        ctx.stroke();
      }
      break;
    }

    case 'roof-tiles': {
      const rows = 10;
      const cols = 8;
      const rh = size / rows;
      const cw = size / cols;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const col = mixRgb(base, sec, rnd() * 0.55);
          ctx.fillStyle = rgbStr(col[0], col[1], col[2]);
          ctx.fillRect(c * cw + off + 1, r * rh + 1, cw - 2, rh - 2);
          ctx.fillStyle = rgbStr(acc[0], acc[1], acc[2], 0.25);
          ctx.fillRect(c * cw + off + 2, r * rh + 2, cw - 4, 4);
        }
        ctx.fillStyle = rgbStr(sec[0] * 0.5, sec[1] * 0.5, sec[2] * 0.5, 0.45);
        ctx.fillRect(0, (r + 1) * rh - 3, size, 3);
      }
      break;
    }

    case 'fabric-weave': {
      for (let y = 0; y < size; y += 8) {
        ctx.fillStyle = y % 16 === 0 ? rgbStr(sec[0], sec[1], sec[2], 0.28) : rgbStr(acc[0], acc[1], acc[2], 0.2);
        ctx.fillRect(0, y, size, 3);
      }
      for (let x = 0; x < size; x += 8) {
        ctx.fillStyle = x % 16 === 0 ? rgbStr(acc[0], acc[1], acc[2], 0.22) : rgbStr(sec[0], sec[1], sec[2], 0.24);
        ctx.fillRect(x, 0, 3, size);
      }
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = rgbStr(acc[0], acc[1], acc[2], 0.22);
        ctx.fillRect(rnd() * size, rnd() * size, 4, 4);
      }
      break;
    }

    case 'foliage-canopy': {
      ctx.fillStyle = desc.secondaryHex;
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 320; i++) {
        const x = rnd() * size;
        const y = rnd() * size;
        const col = rnd() > 0.35 ? base : acc;
        ctx.fillStyle = rgbStr(col[0], col[1], col[2], 0.78);
        ctx.beginPath();
        ctx.ellipse(x, y, 5 + rnd() * 9, 3 + rnd() * 6, rnd() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'bark-grain': {
      for (let i = 0; i < 120; i++) {
        const x = rnd() * size;
        const col = rnd() > 0.4 ? sec : acc;
        ctx.strokeStyle = rgbStr(col[0], col[1], col[2], 0.55);
        ctx.lineWidth = 1.5 + rnd() * 3.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + (rnd() - 0.5) * 14, size * 0.33, x + (rnd() - 0.5) * 14, size * 0.66, x, size);
        ctx.stroke();
      }
      break;
    }

    case 'solar-grid': {
      ctx.fillStyle = desc.baseHex;
      ctx.fillRect(0, 0, size, size);
      const cell = 32;
      for (let y = 0; y < size; y += cell) {
        for (let x = 0; x < size; x += cell) {
          const g = ctx.createLinearGradient(x, y, x + cell, y + cell);
          g.addColorStop(0, desc.baseHex);
          g.addColorStop(1, desc.secondaryHex);
          ctx.fillStyle = g;
          ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
        }
      }
      ctx.strokeStyle = desc.accentHex;
      ctx.lineWidth = 2;
      for (let p = 0; p < size; p += cell) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
        ctx.stroke();
      }
      break;
    }

    case 'checker-tile': {
      const step = 32;
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step) {
          const alt = ((x / step) + (y / step)) % 2 === 0;
          ctx.fillStyle = alt ? desc.baseHex : desc.secondaryHex;
          ctx.fillRect(x, y, step, step);
          ctx.strokeStyle = rgbStr(acc[0], acc[1], acc[2], 0.35);
          ctx.strokeRect(x + 0.5, y + 0.5, step - 1, step - 1);
        }
      }
      break;
    }
  }

  return canvas;
}

function createFastBumpCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const size = 128;
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(source, 0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    const v = Math.max(0, Math.min(255, Math.round(128 + (lum - 128) * 1.9)));
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

export interface ProceduralTextureLibrary {
  readonly count: number;
  getDescriptor(id: string): ProceduralTextureDescriptor;
  listByFamily(family: TextureFamily): readonly ProceduralTextureDescriptor[];
  getTexture(id: string): THREE.CanvasTexture;
  getBumpTexture(id: string): THREE.CanvasTexture;
  getSharedMaterial(id: string, opts?: { vertexColors?: boolean; withBump?: boolean }): THREE.MeshStandardMaterial;
  dispose(): void;
}

/**
 * Lazy-cached, VRAM-budgeted Procedural PBR Texture Library containing 250+ unique named textures!
 * Zero startup cost: textures are baked in <1ms only when first requested and shared across chunks/models.
 */
export function createProceduralTextureLibrary(maxAnisotropy: number): ProceduralTextureLibrary {
  const clampedAniso = Math.min(4, Math.max(1, maxAnisotropy));
  const diffuseCache = new Map<string, THREE.CanvasTexture>();
  const bumpCache = new Map<string, THREE.CanvasTexture>();
  const canvasCache = new Map<string, HTMLCanvasElement>();
  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  const MAX_CANVAS_CACHE = 48;

  const getDescriptor = (id: string): ProceduralTextureDescriptor => {
    return DESCRIPTOR_MAP.get(id) ?? TEXTURE_CATALOG[0];
  };

  const getOrPaintCanvas = (desc: ProceduralTextureDescriptor): HTMLCanvasElement => {
    let c = canvasCache.get(desc.id);
    if (!c) {
      c = paintTextureCanvas(desc, 256);
      canvasCache.set(desc.id, c);
      if (canvasCache.size > MAX_CANVAS_CACHE) {
        const oldestKey = canvasCache.keys().next().value;
        if (oldestKey) canvasCache.delete(oldestKey);
      }
    }
    return c;
  };

  const getTexture = (id: string): THREE.CanvasTexture => {
    const existing = diffuseCache.get(id);
    if (existing) return existing;
    const desc = getDescriptor(id);
    const canvas = getOrPaintCanvas(desc);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(desc.repeatX, desc.repeatY);
    tex.anisotropy = clampedAniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    diffuseCache.set(id, tex);
    return tex;
  };

  const getBumpTexture = (id: string): THREE.CanvasTexture => {
    const existing = bumpCache.get(id);
    if (existing) return existing;
    const desc = getDescriptor(id);
    const srcCanvas = getOrPaintCanvas(desc);
    const bumpCanvas = createFastBumpCanvas(srcCanvas);
    const tex = new THREE.CanvasTexture(bumpCanvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(desc.repeatX, desc.repeatY);
    tex.anisotropy = clampedAniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    bumpCache.set(id, tex);
    return tex;
  };

  const getSharedMaterial = (
    id: string,
    opts?: { vertexColors?: boolean; withBump?: boolean }
  ): THREE.MeshStandardMaterial => {
    const vc = Boolean(opts?.vertexColors);
    const wb = opts?.withBump !== false;
    const key = `${id}|vc:${vc ? 1 : 0}|b:${wb ? 1 : 0}`;
    const existing = matCache.get(key);
    if (existing) return existing;

    const desc = getDescriptor(id);
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: getTexture(desc.id),
      bumpMap: wb ? getBumpTexture(desc.id) : null,
      bumpScale: wb ? desc.bumpScale : 0,
      roughness: desc.roughness,
      metalness: desc.metalness,
      vertexColors: vc,
    });
    matCache.set(key, mat);
    return mat;
  };

  const listByFamily = (family: TextureFamily): readonly ProceduralTextureDescriptor[] => {
    return FAMILY_INDEX.get(family) ?? [];
  };

  const dispose = () => {
    for (const m of matCache.values()) m.dispose();
    matCache.clear();
    for (const t of diffuseCache.values()) t.dispose();
    diffuseCache.clear();
    for (const b of bumpCache.values()) b.dispose();
    bumpCache.clear();
    canvasCache.clear();
  };

  return {
    count: TEXTURE_CATALOG_COUNT,
    getDescriptor,
    listByFamily,
    getTexture,
    getBumpTexture,
    getSharedMaterial,
    dispose,
  };
}
