export const WORLD_SIZE = 3200;
export const ISLAND_CENTER = WORLD_SIZE / 2;

export type ResourceKey = 'wood' | 'stone' | 'food' | 'iron' | 'crystal' | 'gold';

export type Inventory = Record<ResourceKey, number> & {
  relics: number;
};

export type BiomeType =
  | 'deep_water'
  | 'shallow_water'
  | 'sand'
  | 'grass'
  | 'jungle'
  | 'ruins'
  | 'crystal'
  | 'volcano';

export type ResourceNodeKind =
  | 'palm_tree'
  | 'jungle_tree'
  | 'berry_bush'
  | 'stone_rock'
  | 'iron_vein'
  | 'crystal_spire'
  | 'wreck_crate';

export interface ResourceNode {
  id: string;
  kind: ResourceNodeKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  radius: number;
  variant: number;
  respawnAt: number; // 0 when alive, timestamp ms when depleted
}

export interface TreasureChest {
  id: string;
  x: number;
  y: number;
  buried: boolean;
  opened: boolean;
  openedBy?: string;
  landmarkId: LandmarkId;
  hasRelic: boolean;
  goldAmount: number;
  bonusResource: ResourceKey;
  bonusAmount: number;
}

export type StructureKind =
  | 'campfire'
  | 'house'
  | 'watchtower'
  | 'farm'
  | 'wall'
  | 'beacon';

export interface Structure {
  id: string;
  kind: StructureKind;
  x: number;
  y: number;
  level: 1 | 2 | 3;
  hp: number;
  maxHp: number;
  ownerId: string;
  ownerName: string;
  radius: number;
  // For farm food generation or turret cooldown
  readyFood?: number;
  lastActionAt?: number;
}

export type EnemyKind = 'crab' | 'boar' | 'stalker' | 'guardian' | 'dakat' | 'dakat_queen';

export type AvatarStyle = 'heroine' | 'queen' | 'explorer';

export interface AvatarStyleDef {
  id: AvatarStyle;
  label: string;
  tagline: string;
}

export const AVATAR_STYLES: AvatarStyleDef[] = [
  { id: 'heroine', label: 'Heroine', tagline: 'Female · Blossom & Sash' },
  { id: 'queen', label: 'Island Queen', tagline: 'Female · Tiara & Royal Cape' },
  { id: 'explorer', label: 'Explorer', tagline: 'Male · Tactical Commando' },
];

export type IslandThemeId = 'tropical' | 'blossom' | 'frostbloom' | 'crimson';

export interface IslandMapDef {
  index: number;
  id: IslandThemeId;
  name: string;
  chapterTitle: string;
  subtitle: string;
  description: string;
  accentColor: string;
  swatches: [string, string, string];
  enemyHpScale: number;
  hasQueenBoss: boolean;
  queenTitle: string;
}

export const ISLAND_MAPS: IslandMapDef[] = [
  {
    index: 0,
    id: 'tropical',
    name: 'Tidebreak Cove',
    chapterTitle: 'Chapter I · Signals in the Surf',
    subtitle: 'Golden beaches, emerald jungle & Captain Maya’s distress signal',
    description: 'Build your first camp, rescue Captain Maya from Island Dakats, and light the Sun Beacon.',
    accentColor: '#f5b841',
    swatches: ['#1d95b5', '#e8ca8c', '#3ea65b'],
    enemyHpScale: 1,
    hasQueenBoss: false,
    queenTitle: 'Dakat Scout',
  },
  {
    index: 1,
    id: 'blossom',
    name: 'Coral Blossom Atoll',
    chapterTitle: 'Chapter II · Petals on the Tide',
    subtitle: 'Rose-coral sands, sakura meadows & hidden sea-queen chests',
    description: 'Sail to a dreamy blossom archipelago, deepen your bond with Maya, and challenge Zara’s vanguard.',
    accentColor: '#fb7185',
    swatches: ['#1fa8a8', '#f2b8c6', '#e07aa0'],
    enemyHpScale: 1.25,
    hasQueenBoss: true,
    queenTitle: 'Dakat Queen Zara',
  },
  {
    index: 2,
    id: 'frostbloom',
    name: 'Moonveil Frostbloom Isle',
    chapterTitle: 'Chapter III · Crown of the Sea Queen',
    subtitle: 'Sapphire twilight sea, frost-mint snow plains & crystal pines',
    description: 'Brave icy moonlit cliffs, break the Dakat blockade, and defeat Queen Zara in a royal duel.',
    accentColor: '#7dd3fc',
    swatches: ['#1e3a78', '#d9ecff', '#8b5cf6'],
    enemyHpScale: 1.5,
    hasQueenBoss: true,
    queenTitle: 'Frost Queen Zara',
  },
  {
    index: 3,
    id: 'crimson',
    name: 'Crimson Ember Sanctuary',
    chapterTitle: 'Chapter IV · Empress of the Horizon',
    subtitle: 'Obsidian surf, golden-ash shores & volcanic royal citadel',
    description: 'Conquer the final volcanic stronghold, defeat Empress Zara, and become Archipelago Legend.',
    accentColor: '#f97316',
    swatches: ['#2b172c', '#d97742', '#ef4444'],
    enemyHpScale: 1.8,
    hasQueenBoss: true,
    queenTitle: 'Empress Zara',
  },
];

export interface CompanionState {
  name: string;
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  rescued: boolean;
  bondLevel: number;
  bondXp: number;
  bondXpNext: number;
  walkCycle: number;
  sittingFire: boolean;
  restingHouse: boolean;
  speechText: string | null;
  speechUntil: number;
  lastShotAt: number;
  lastHealAt: number;
}

export interface StoryDialogueCard {
  id: string;
  chapterLabel: string;
  title: string;
  speakerName: string;
  speakerRole: string;
  speakerPortrait: 'maya' | 'zara' | 'hero';
  body: string;
  rewardText?: string;
  ctaLabel?: string;
  unlockIslandIndex?: number;
}

export interface ActiveQuestView {
  id: string;
  chapterTag: string;
  title: string;
  objective: string;
  progressText: string;
  rewardText: string;
  isEndgameBounty?: boolean;
  completedStoryCount: number;
  totalStoryCount: number;
}

export interface EnemyEntity {
  id: string;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  homeX: number;
  homeY: number;
  hp: number;
  maxHp: number;
  radius: number;
  facing: number;
  state: 'idle' | 'chase' | 'windup' | 'attack' | 'retreat';
  stateTimer: number;
  targetX: number;
  targetY: number;
  hitFlashUntil: number;
}

export type LandmarkId =
  | 'castaway_cove'
  | 'shipwreck_reef'
  | 'sun_temple'
  | 'crystal_grotto'
  | 'obsidian_caldera';

export interface LandmarkDef {
  id: LandmarkId;
  name: string;
  subtitle: string;
  x: number;
  y: number;
  radius: number;
  accentColor: string;
}

export type WeatherType = 'clear' | 'rain' | 'storm';

export interface PlayerGear {
  toolTier: 1 | 2 | 3;
  hasLantern: boolean;
  hasBackpack: boolean;
}

export type PlayerActivity = 'active' | 'sitting_fire' | 'resting_house';

export type MatchPhase = 'waiting' | 'countdown' | 'active' | 'ended';

export interface StormZoneState {
  centerX: number;
  centerY: number;
  radius: number;
  targetRadius: number;
  phase: number;
  damagePerSec: number;
}

export interface MatchLeaderboardEntry {
  id: string;
  name: string;
  color: string;
  kills: number;
  alive: boolean;
  placement: number;
}

export interface MatchState {
  phase: MatchPhase;
  countdownSec: number;
  aliveCount: number;
  totalPlayers: number;
  zone: StormZoneState;
  winnerId?: string;
  winnerName?: string;
  winnerColor?: string;
  winnerKills?: number;
  leaderboard?: MatchLeaderboardEntry[];
}

export interface RemotePlayerState {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  toolTier: 1 | 2 | 3;
  hasLantern: boolean;
  swingAt: number;
  alive: boolean;
  kills: number;
  hitFlashUntil?: number;
  activity?: PlayerActivity;
  pingText?: string;
  pingAt?: number;
}

export interface PingEvent {
  id: string;
  playerId: string;
  playerName: string;
  color: string;
  text: string;
  x: number;
  y: number;
  createdAt: number;
}

export interface StructureRecipe {
  kind: StructureKind;
  name: string;
  levelNames: [string, string, string];
  description: string;
  radius: number;
  maxHpByLevel: [number, number, number];
  costs: [
    Partial<Record<ResourceKey, number>>,
    Partial<Record<ResourceKey, number>>,
    Partial<Record<ResourceKey, number>>,
  ];
  hotkey: string;
}

export interface CraftItemRecipe {
  id: 'tool_iron' | 'tool_rune' | 'lantern' | 'backpack' | 'feast';
  name: string;
  description: string;
  cost: Partial<Record<ResourceKey, number>>;
  oneTime: boolean;
  requires?: 'tool_iron';
}

export const STRUCTURE_RECIPES: Record<StructureKind, StructureRecipe> = {
  campfire: {
    kind: 'campfire',
    name: 'Campfire',
    levelNames: ['Campfire', 'Stone Hearth', 'Eternal Bonfire'],
    description: 'Warm light at night & heals nearby survivors.',
    radius: 24,
    maxHpByLevel: [110, 180, 280],
    costs: [
      { wood: 6, stone: 4 },
      { wood: 10, stone: 8, iron: 2 },
      { wood: 12, stone: 10, crystal: 3 },
    ],
    hotkey: '1',
  },
  house: {
    kind: 'house',
    name: 'Cabin',
    levelNames: ['Beach Hut', 'Timber Cabin', 'Island Keep'],
    description: 'Storm shelter, respawn point & +Max HP aura.',
    radius: 44,
    maxHpByLevel: [240, 420, 700],
    costs: [
      { wood: 12, stone: 6 },
      { wood: 18, stone: 12, iron: 4 },
      { wood: 24, stone: 18, iron: 8, crystal: 4 },
    ],
    hotkey: '2',
  },
  watchtower: {
    kind: 'watchtower',
    name: 'Watchtower',
    levelNames: ['Lookout Tower', 'Ballista Tower', 'Rune Spire'],
    description: 'Auto-fires bolts at hostile wildlife & night stalkers.',
    radius: 28,
    maxHpByLevel: [180, 300, 460],
    costs: [
      { wood: 10, stone: 8, iron: 2 },
      { wood: 14, stone: 12, iron: 5 },
      { wood: 16, stone: 16, iron: 8, crystal: 4 },
    ],
    hotkey: '3',
  },
  farm: {
    kind: 'farm',
    name: 'Berry Plot',
    levelNames: ['Berry Patch', 'Tropical Garden', 'Sun Conservatory'],
    description: 'Grows fresh island berries automatically.',
    radius: 28,
    maxHpByLevel: [100, 160, 240],
    costs: [
      { wood: 8, food: 3 },
      { wood: 10, stone: 6, food: 4 },
      { wood: 12, stone: 8, crystal: 2 },
    ],
    hotkey: '4',
  },
  wall: {
    kind: 'wall',
    name: 'Timber Wall',
    levelNames: ['Timber Wall', 'Stone Wall', 'Bastion Wall'],
    description: 'Blocks raiders and fortifies your camp.',
    radius: 24,
    maxHpByLevel: [200, 380, 620],
    costs: [
      { wood: 5, stone: 3 },
      { wood: 6, stone: 8 },
      { wood: 8, stone: 12, iron: 3 },
    ],
    hotkey: '5',
  },
  beacon: {
    kind: 'beacon',
    name: 'Sun Beacon',
    levelNames: ['Signal Pyre', 'Island Lighthouse', 'Grand Sun Beacon'],
    description: 'Upgrade to Lv 3 or gather 3 Relics to master the island!',
    radius: 36,
    maxHpByLevel: [300, 500, 800],
    costs: [
      { wood: 18, stone: 16, iron: 6, crystal: 3 },
      { wood: 20, stone: 18, iron: 8, crystal: 5 },
      { wood: 24, stone: 22, iron: 10, crystal: 8 },
    ],
    hotkey: '6',
  },
};

export const STRUCTURE_ORDER: StructureKind[] = [
  'campfire',
  'house',
  'watchtower',
  'farm',
  'wall',
  'beacon',
];

export const CRAFT_RECIPES: CraftItemRecipe[] = [
  {
    id: 'tool_iron',
    name: 'Iron Hatchet & Spear',
    description: '2x harvest speed & +14 melee damage.',
    cost: { wood: 8, iron: 4 },
    oneTime: true,
  },
  {
    id: 'tool_rune',
    name: 'Rune-Forged Blade',
    description: '3x harvest speed, +28 damage & golden cleave arc.',
    cost: { wood: 10, iron: 7, crystal: 4 },
    oneTime: true,
    requires: 'tool_iron',
  },
  {
    id: 'lantern',
    name: 'Explorer Lantern',
    description: 'Bright personal glow at night & slows stalkers.',
    cost: { wood: 6, iron: 3, crystal: 2 },
    oneTime: true,
  },
  {
    id: 'backpack',
    name: 'Voyager Pack',
    description: '+40 Max Stamina & +20% sprint speed.',
    cost: { wood: 8, food: 5, iron: 3 },
    oneTime: true,
  },
  {
    id: 'feast',
    name: 'Cooked Island Feast',
    description: 'Instant +65 HP & +65 Hunger boost.',
    cost: { food: 5 },
    oneTime: false,
  },
];

export const LANDMARKS: LandmarkDef[] = [
  {
    id: 'castaway_cove',
    name: 'Castaway Cove',
    subtitle: 'Sunlit southern beach & calm lagoon',
    x: 1600,
    y: 2220,
    radius: 320,
    accentColor: '#f5b841',
  },
  {
    id: 'shipwreck_reef',
    name: 'Sunken Galleon Reef',
    subtitle: 'Half-buried pirate hull & salvage crates',
    x: 780,
    y: 1840,
    radius: 290,
    accentColor: '#38bdf8',
  },
  {
    id: 'sun_temple',
    name: 'Sunken Sun Temple',
    subtitle: 'Ancient rune pillars & stone guardians',
    x: 2360,
    y: 1280,
    radius: 300,
    accentColor: '#f59e0b',
  },
  {
    id: 'crystal_grotto',
    name: 'Amethyst Grotto Ridge',
    subtitle: 'Glowing crystal spires & rich iron veins',
    x: 920,
    y: 1020,
    radius: 280,
    accentColor: '#c084fc',
  },
  {
    id: 'obsidian_caldera',
    name: 'Obsidian Caldera',
    subtitle: 'Volcanic northern peak & rare relics',
    x: 1660,
    y: 720,
    radius: 270,
    accentColor: '#fb7185',
  },
];

export const SURVIVOR_COLORS = [
  '#f59e0b',
  '#38bdf8',
  '#34d399',
  '#f472b6',
  '#a78bfa',
  '#fb7185',
];

export function createStarterInventory(): Inventory {
  return {
    wood: 10,
    stone: 6,
    food: 6,
    iron: 0,
    crystal: 0,
    gold: 0,
    relics: 0,
  };
}

export function canAfford(
  inv: Inventory,
  cost: Partial<Record<ResourceKey, number>>
): boolean {
  for (const [k, v] of Object.entries(cost)) {
    if (!v) continue;
    if ((inv[k as ResourceKey] ?? 0) < v) return false;
  }
  return true;
}

export function deductCost(
  inv: Inventory,
  cost: Partial<Record<ResourceKey, number>>
): Inventory {
  const next = { ...inv };
  for (const [k, v] of Object.entries(cost)) {
    if (!v) continue;
    next[k as ResourceKey] = Math.max(0, (next[k as ResourceKey] ?? 0) - v);
  }
  return next;
}

// WebSocket protocol messages
export type ClientMessage =
  | {
      type: 'join';
      roomCode?: string;
      playerName: string;
      color?: string;
    }
  | {
      type: 'move';
      x: number;
      y: number;
      facing: number;
      hp: number;
      maxHp: number;
      toolTier: 1 | 2 | 3;
      hasLantern: boolean;
      activity?: PlayerActivity;
    }
  | {
      type: 'swing';
      facing: number;
    }
  | {
      type: 'hit_node';
      nodeId: string;
      damage: number;
    }
  | {
      type: 'open_chest';
      chestId: string;
    }
  | {
      type: 'place_structure';
      kind: StructureKind;
      x: number;
      y: number;
    }
  | {
      type: 'upgrade_structure';
      structureId: string;
    }
  | {
      type: 'repair_structure';
      structureId: string;
    }
  | {
      type: 'harvest_farm';
      structureId: string;
    }
  | {
      type: 'hit_enemy';
      enemyId: string;
      damage: number;
      knockX: number;
      knockY: number;
    }
  | {
      type: 'hit_player';
      targetId: string;
      damage: number;
      knockX: number;
      knockY: number;
    }
  | {
      type: 'hit_structure';
      structureId: string;
      damage: number;
    }
  | {
      type: 'start_match';
    }
  | {
      type: 'rematch';
    }
  | {
      type: 'report_death';
      cause: string;
    }
  | {
      type: 'ping';
      text: string;
      x: number;
      y: number;
    };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      roomCode: string;
      seed: number;
      dayNumber: number;
      timeOfDay: number;
      weather: WeatherType;
      players: RemotePlayerState[];
      nodes: ResourceNode[];
      chests: TreasureChest[];
      structures: Structure[];
      enemies: EnemyEntity[];
      match: MatchState;
    }
  | {
      type: 'players_sync';
      players: RemotePlayerState[];
      dayNumber: number;
      timeOfDay: number;
      weather: WeatherType;
      enemies: EnemyEntity[];
      match: MatchState;
    }
  | {
      type: 'player_joined';
      player: RemotePlayerState;
      match: MatchState;
    }
  | {
      type: 'player_left';
      playerId: string;
      match: MatchState;
    }
  | {
      type: 'player_damaged';
      targetId: string;
      attackerId?: string;
      attackerName?: string;
      damage: number;
      newHp: number;
      knockX: number;
      knockY: number;
      source: 'player' | 'turret' | 'storm';
    }
  | {
      type: 'player_eliminated';
      victimId: string;
      victimName: string;
      killerId?: string;
      killerName?: string;
      cause: string;
      aliveCount: number;
      bounty?: Partial<Record<ResourceKey, number>>;
    }
  | {
      type: 'match_started';
      match: MatchState;
    }
  | {
      type: 'match_ended';
      match: MatchState;
    }
  | {
      type: 'match_reset';
      seed: number;
      dayNumber: number;
      timeOfDay: number;
      weather: WeatherType;
      players: RemotePlayerState[];
      nodes: ResourceNode[];
      chests: TreasureChest[];
      structures: Structure[];
      enemies: EnemyEntity[];
      match: MatchState;
    }
  | {
      type: 'node_updated';
      node: ResourceNode;
      harvesterId?: string;
      yieldResource?: ResourceKey;
      yieldAmount?: number;
      secondaryResource?: ResourceKey;
      secondaryAmount?: number;
    }
  | {
      type: 'chest_opened';
      chest: TreasureChest;
      openerId: string;
      openerName: string;
    }
  | {
      type: 'structure_placed';
      structure: Structure;
    }
  | {
      type: 'structure_updated';
      structure: Structure;
    }
  | {
      type: 'structure_removed';
      structureId: string;
    }
  | {
      type: 'farm_harvested';
      structureId: string;
      harvesterId: string;
      amount: number;
    }
  | {
      type: 'enemy_killed';
      enemyId: string;
      killerId: string;
      x: number;
      y: number;
      loot: Partial<Record<ResourceKey, number>>;
    }
  | {
      type: 'turret_shot';
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      level: 1 | 2 | 3;
    }
  | {
      type: 'ping';
      ping: PingEvent;
    }
  | {
      type: 'error';
      message: string;
    };
