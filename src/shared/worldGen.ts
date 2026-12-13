import {
  type BiomeType,
  type EnemyEntity,
  ISLAND_CENTER,
  LANDMARKS,
  type ResourceNode,
  type ResourceNodeKind,
  type TreasureChest,
  WORLD_SIZE,
} from './types.ts';

// Deterministic Mulberry32 PRNG so server and client build the exact same island from a seed
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth deterministic 2D value noise for organic coastlines and biome blending
function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function smoothNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const n00 = hash2(xi, yi, seed);
  const n10 = hash2(xi + 1, yi, seed);
  const n01 = hash2(xi, yi + 1, seed);
  const n11 = hash2(xi + 1, yi + 1, seed);
  const nx0 = n00 * (1 - u) + n10 * u;
  const nx1 = n01 * (1 - u) + n11 * u;
  return nx0 * (1 - v) + nx1 * v;
}

export function fbm(x: number, y: number, seed: number): number {
  return (
    smoothNoise(x, y, seed) * 0.6 +
    smoothNoise(x * 2.03 + 17.3, y * 2.03 + 9.1, seed + 13) * 0.28 +
    smoothNoise(x * 4.11 + 31.7, y * 4.11 + 43.2, seed + 29) * 0.12
  );
}

// Returns elevation in [0..1]; <0.30 deep water, <0.37 shallow water, <0.47 sand, >=0.47 land
export function getIslandElevation(x: number, y: number, seed: number): number {
  const dx = (x - ISLAND_CENTER) / 1180;
  const dy = (y - ISLAND_CENTER) / 1120;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const angle = Math.atan2(dy, dx);

  // Sculpt bays and peninsulas gently around the island
  const lobe =
    Math.sin(angle * 3 + (seed % 7)) * 0.07 +
    Math.cos(angle * 5 - 1.2) * 0.045;

  const noise = fbm(x * 0.0022, y * 0.0022, seed);
  let elev = 1.04 - dist * 0.84 + lobe + (noise - 0.5) * 0.34;

  // Guarantee Castaway Cove beach & all 5 landmarks stay reliably on playable land
  for (const lm of LANDMARKS) {
    const ldist = Math.hypot(x - lm.x, y - lm.y);
    if (ldist < lm.radius * 1.1) {
      const boost = (1 - ldist / (lm.radius * 1.1)) * 0.34;
      elev = Math.max(elev, lm.id === 'castaway_cove' ? 0.43 + boost * 0.25 : 0.54 + boost);
    }
  }

  return Math.max(0, Math.min(1, elev));
}

export function getBiomeAt(x: number, y: number, seed: number): BiomeType {
  const elev = getIslandElevation(x, y, seed);
  if (elev < 0.3) return 'deep_water';
  if (elev < 0.38) return 'shallow_water';

  // Landmark biome zones
  const dVolcano = Math.hypot(x - 1660, y - 720);
  if (dVolcano < 300 && elev >= 0.46) return 'volcano';

  const dTemple = Math.hypot(x - 2360, y - 1280);
  if (dTemple < 320 && elev >= 0.45) return 'ruins';

  const dCrystal = Math.hypot(x - 920, y - 1020);
  if (dCrystal < 310 && elev >= 0.45) return 'crystal';

  if (elev < 0.49) return 'sand';
  if (elev < 0.68) return 'grass';
  return 'jungle';
}

export function isWalkableLand(x: number, y: number, seed: number): boolean {
  if (x < 120 || y < 120 || x > WORLD_SIZE - 120 || y > WORLD_SIZE - 120) {
    return false;
  }
  const elev = getIslandElevation(x, y, seed);
  return elev >= 0.31; // Players can wade in shallow water, blocked by deep ocean
}

export function isBuildableLand(x: number, y: number, seed: number): boolean {
  if (x < 180 || y < 180 || x > WORLD_SIZE - 180 || y > WORLD_SIZE - 180) {
    return false;
  }
  const elev = getIslandElevation(x, y, seed);
  return elev >= 0.4; // Must be sand or higher ground
}

export function getSpawnPoint(): { x: number; y: number } {
  return { x: 1600, y: 2190 };
}

export interface GeneratedWorld {
  seed: number;
  nodes: ResourceNode[];
  chests: TreasureChest[];
  enemies: EnemyEntity[];
}

export function generateIslandWorld(seed: number, islandIndex = 0): GeneratedWorld {
  const rand = mulberry32(seed);
  const nodes: ResourceNode[] = [];
  const chests: TreasureChest[] = [];
  const enemies: EnemyEntity[] = [];

  const spawn = getSpawnPoint();
  const hpScale = islandIndex === 0 ? 1.1 : islandIndex === 1 ? 1.4 : islandIndex === 2 ? 1.75 : 2.15;

  const isTooCloseToNodes = (x: number, y: number, minDist: number): boolean => {
    for (const n of nodes) {
      if (Math.hypot(n.x - x, n.y - y) < minDist) return true;
    }
    return false;
  };

  // 1. Place starter friendly nodes right near Castaway Cove so first 15 seconds feel awesome
  const starterSpecs: Array<{ kind: ResourceNodeKind; dx: number; dy: number }> = [
    { kind: 'palm_tree', dx: -135, dy: -65 },
    { kind: 'palm_tree', dx: 145, dy: -55 },
    { kind: 'palm_tree', dx: -95, dy: 90 },
    { kind: 'berry_bush', dx: 110, dy: 65 },
    { kind: 'berry_bush', dx: -165, dy: 30 },
    { kind: 'stone_rock', dx: 185, dy: -120 },
    { kind: 'stone_rock', dx: -185, dy: -140 },
    { kind: 'wreck_crate', dx: -60, dy: 120 },
  ];

  let nodeCounter = 1;
  const makeNode = (kind: ResourceNodeKind, x: number, y: number): ResourceNode => {
    const specs: Record<ResourceNodeKind, { hp: number; radius: number }> = {
      palm_tree: { hp: 40, radius: 22 },
      jungle_tree: { hp: 60, radius: 26 },
      berry_bush: { hp: 25, radius: 18 },
      stone_rock: { hp: 65, radius: 24 },
      iron_vein: { hp: 90, radius: 24 },
      crystal_spire: { hp: 110, radius: 24 },
      wreck_crate: { hp: 35, radius: 20 },
    };
    const s = specs[kind];
    return {
      id: `node_${nodeCounter++}`,
      kind,
      x: Math.round(x),
      y: Math.round(y),
      hp: s.hp,
      maxHp: s.hp,
      radius: s.radius,
      variant: Math.floor(rand() * 3),
      respawnAt: 0,
    };
  };

  for (const s of starterSpecs) {
    nodes.push(makeNode(s.kind, spawn.x + s.dx, spawn.y + s.dy));
  }

  // 2. Scatter biome-matched resource nodes across the island
  for (let attempt = 0; attempt < 920 && nodes.length < 215; attempt++) {
    const x = 340 + rand() * (WORLD_SIZE - 680);
    const y = 340 + rand() * (WORLD_SIZE - 680);
    if (Math.hypot(x - spawn.x, y - spawn.y) < 190) continue;

    const biome = getBiomeAt(x, y, seed);
    if (biome === 'deep_water' || biome === 'shallow_water') continue;
    if (isTooCloseToNodes(x, y, 64)) continue;

    let kind: ResourceNodeKind = 'palm_tree';
    const r = rand();
    if (biome === 'sand') {
      const nearShip = Math.hypot(x - 780, y - 1840) < 300;
      if (nearShip && r < 0.45) kind = 'wreck_crate';
      else if (r < 0.72) kind = 'palm_tree';
      else if (r < 0.88) kind = 'stone_rock';
      else kind = 'wreck_crate';
    } else if (biome === 'grass') {
      if (r < 0.36) kind = 'palm_tree';
      else if (r < 0.58) kind = 'berry_bush';
      else if (r < 0.82) kind = 'stone_rock';
      else kind = 'iron_vein';
    } else if (biome === 'jungle') {
      if (r < 0.48) kind = 'jungle_tree';
      else if (r < 0.72) kind = 'berry_bush';
      else if (r < 0.88) kind = 'stone_rock';
      else kind = 'iron_vein';
    } else if (biome === 'ruins') {
      if (r < 0.35) kind = 'stone_rock';
      else if (r < 0.68) kind = 'iron_vein';
      else if (r < 0.9) kind = 'crystal_spire';
      else kind = 'palm_tree';
    } else if (biome === 'crystal') {
      if (r < 0.48) kind = 'crystal_spire';
      else if (r < 0.82) kind = 'iron_vein';
      else kind = 'stone_rock';
    } else if (biome === 'volcano') {
      if (r < 0.46) kind = 'crystal_spire';
      else if (r < 0.82) kind = 'iron_vein';
      else kind = 'stone_rock';
    }

    nodes.push(makeNode(kind, x, y));
  }

  // 3. Place 8 Hidden Treasure Chests (3 of them hold Ancient Island Relics!)
  const chestSpecs: Array<{
    x: number;
    y: number;
    buried: boolean;
    landmarkId: TreasureChest['landmarkId'];
    hasRelic: boolean;
    gold: number;
    bonus: TreasureChest['bonusResource'];
    bonusAmt: number;
  }> = [
    // Near Castaway Cove hidden buried beach chest (early discovery delight!)
    {
      x: 1855,
      y: 2295,
      buried: true,
      landmarkId: 'castaway_cove',
      hasRelic: false,
      gold: 45,
      bonus: 'iron',
      bonusAmt: 4,
    },
    // Shipwreck Reef — 2 chests (1 Relic!)
    {
      x: 750,
      y: 1810,
      buried: false,
      landmarkId: 'shipwreck_reef',
      hasRelic: true,
      gold: 90,
      bonus: 'iron',
      bonusAmt: 7,
    },
    {
      x: 920,
      y: 1965,
      buried: true,
      landmarkId: 'shipwreck_reef',
      hasRelic: false,
      gold: 55,
      bonus: 'wood',
      bonusAmt: 14,
    },
    // Sun Temple — 2 chests (1 Relic!)
    {
      x: 2375,
      y: 1245,
      buried: false,
      landmarkId: 'sun_temple',
      hasRelic: true,
      gold: 120,
      bonus: 'crystal',
      bonusAmt: 5,
    },
    {
      x: 2210,
      y: 1420,
      buried: true,
      landmarkId: 'sun_temple',
      hasRelic: false,
      gold: 65,
      bonus: 'stone',
      bonusAmt: 15,
    },
    // Crystal Grotto — 1 chest
    {
      x: 895,
      y: 985,
      buried: false,
      landmarkId: 'crystal_grotto',
      hasRelic: false,
      gold: 85,
      bonus: 'crystal',
      bonusAmt: 6,
    },
    // Obsidian Caldera — 2 chests (1 Relic!)
    {
      x: 1665,
      y: 680,
      buried: false,
      landmarkId: 'obsidian_caldera',
      hasRelic: true,
      gold: 150,
      bonus: 'crystal',
      bonusAmt: 7,
    },
    {
      x: 1480,
      y: 830,
      buried: true,
      landmarkId: 'obsidian_caldera',
      hasRelic: false,
      gold: 75,
      bonus: 'iron',
      bonusAmt: 8,
    },
  ];

  chestSpecs.forEach((c, idx) => {
    chests.push({
      id: `chest_${idx + 1}`,
      x: c.x,
      y: c.y,
      buried: c.buried,
      opened: false,
      landmarkId: c.landmarkId,
      hasRelic: c.hasRelic,
      goldAmount: c.gold,
      bonusResource: c.bonus,
      bonusAmount: c.bonusAmt,
    });
  });

  // 4. Spawn patrolling wildlife & ancient guardians (away from immediate spawn)
  const enemySpecs: Array<{ kind: EnemyEntity['kind']; x: number; y: number }> = [
    { kind: 'crab', x: 1260, y: 2150 },
    { kind: 'crab', x: 1960, y: 2160 },
    { kind: 'crab', x: 850, y: 1890 },
    { kind: 'crab', x: 700, y: 1750 },
    { kind: 'boar', x: 1420, y: 1690 },
    { kind: 'boar', x: 1850, y: 1620 },
    { kind: 'boar', x: 1540, y: 1320 },
    { kind: 'boar', x: 1200, y: 1380 },
    { kind: 'guardian', x: 2330, y: 1320 },
    { kind: 'guardian', x: 2430, y: 1200 },
    { kind: 'guardian', x: 1660, y: 760 },
    { kind: 'stalker', x: 950, y: 1050 },
    // Island Dakats (bandit raiders patrolling Shipwreck Cove, Beaches & Jungle trails)
    { kind: 'dakat', x: 890, y: 1760 },
    { kind: 'dakat', x: 1080, y: 1920 },
    { kind: 'dakat', x: 1920, y: 1860 },
    { kind: 'dakat', x: 2080, y: 1500 },
    { kind: 'dakat', x: 1450, y: 1880 },
    { kind: 'dakat', x: 1740, y: 1480 },
    { kind: 'boar', x: 1120, y: 1620 },
    { kind: 'stalker', x: 1480, y: 980 },
  ];

  if (islandIndex >= 1) {
    // Spawn Dakat Queen Zara boss & her royal guard on Islands 2, 3, and 4!
    enemySpecs.push(
      { kind: 'dakat_queen', x: 1680, y: 980 },
      { kind: 'dakat', x: 1580, y: 1020 },
      { kind: 'dakat', x: 1780, y: 1020 },
      { kind: 'dakat', x: 1680, y: 1110 }
    );
  }

  enemySpecs.forEach((e, idx) => {
    enemies.push(createEnemy(`enemy_${idx + 1}`, e.kind, e.x, e.y, hpScale));
  });

  return { seed, nodes, chests, enemies };
}

export function createEnemy(
  id: string,
  kind: EnemyEntity['kind'],
  x: number,
  y: number,
  hpScale = 1
): EnemyEntity {
  const stats: Record<EnemyEntity['kind'], { hp: number; radius: number }> = {
    crab: { hp: 55, radius: 16 },
    boar: { hp: 105, radius: 20 },
    stalker: { hp: 130, radius: 20 },
    guardian: { hp: 200, radius: 26 },
    dakat: { hp: 145, radius: 19 },
    dakat_queen: { hp: 420, radius: 24 },
  };
  const s = stats[kind];
  const scaledHp = Math.round(s.hp * hpScale);
  return {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    homeX: x,
    homeY: y,
    hp: scaledHp,
    maxHp: scaledHp,
    radius: s.radius,
    facing: 0,
    state: 'idle',
    stateTimer: 0,
    targetX: x,
    targetY: y,
    hitFlashUntil: 0,
  };
}

export function getBattleRoyaleSpawnPoint(slotIndex: number, seed: number): { x: number; y: number } {
  const baseAngle = ((slotIndex * 2.399963) + (seed % 360) * (Math.PI / 180)) % (Math.PI * 2);
  for (let attempt = 0; attempt < 24; attempt++) {
    const angle = baseAngle + attempt * 0.28;
    for (const dist of [780, 680, 580, 480]) {
      const x = Math.round(ISLAND_CENTER + Math.cos(angle) * dist);
      const y = Math.round(ISLAND_CENTER + Math.sin(angle) * dist);
      if (isBuildableLand(x, y, seed)) {
        return { x, y };
      }
    }
  }
  return getSpawnPoint();
}

