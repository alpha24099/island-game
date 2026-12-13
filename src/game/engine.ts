import {
  ActiveQuestView,
  AvatarStyle,
  canAfford,
  ClientMessage,
  CompanionState,
  CRAFT_RECIPES,
  CraftItemRecipe,
  createStarterInventory,
  deductCost,
  EnemyEntity,
  Inventory,
  ISLAND_MAPS,
  LANDMARKS,
  LandmarkId,
  MatchState,
  PingEvent,
  PlayerActivity,
  PlayerGear,
  RemotePlayerState,
  ResourceKey,
  ResourceNode,
  ServerMessage,
  StoryDialogueCard,
  STRUCTURE_RECIPES,
  Structure,
  StructureKind,
  TreasureChest,
  WeatherType,
  WORLD_SIZE,
} from '../shared/types.ts';
import {
  createEnemy,
  generateIslandWorld,
  getBiomeAt,
  getIslandElevation,
  getSpawnPoint,
  isBuildableLand,
  isWalkableLand,
} from '../shared/worldGen.ts';
import { soundEngine } from './audio.ts';
import { auth } from './firebase.ts';
import { FirebaseArenaClient } from './firebaseMultiplayer.ts';
import {
  FloatingText,
  getNightFactor,
  Particle,
  Projectile,
  renderGameWorld,
} from './renderer.ts';
import { buildTerrainCanvas } from './terrainCache.ts';

export type PlayMode = 'solo' | 'multiplayer';
export type ConnectionStatus = 'offline' | 'connecting' | 'connected' | 'error';

export interface ToastNotice {
  id: string;
  title: string;
  detail?: string;
  accent: string;
}

export interface NearbyStructureInfo {
  id: string;
  kind: StructureKind;
  name: string;
  level: 1 | 2 | 3;
  hp: number;
  maxHp: number;
  readyFood: number;
  upgradeCost: Partial<Record<ResourceKey, number>> | null;
  canUpgrade: boolean;
  needsRepair: boolean;
}

export interface HudSnapshot {
  mode: PlayMode;
  roomCode: string | null;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  playerName: string;
  playerColor: string;
  avatarStyle: AvatarStyle;
  currentIslandIndex: number;
  unlockedIslands: number[];
  masteredIslands: number[];
  voyageCount: number;
  companion: CompanionState | null;
  activeQuest: ActiveQuestView | null;
  queenAliveOnIsland: boolean;
  canGiftMaya: boolean;
  hp: number;
  maxHp: number;
  hunger: number;
  maxHunger: number;
  stamina: number;
  maxStamina: number;
  inventory: Inventory;
  gear: PlayerGear;
  dayNumber: number;
  timeOfDay: number;
  weather: WeatherType;
  sheltered: boolean;
  nearFire: boolean;
  currentBiome: string;
  discoveredLandmarks: LandmarkId[];
  chestsOpened: number;
  chestsTotal: number;
  structuresCount: number;
  highestHouseLevel: number;
  beaconLevel: number;
  buildModeKind: StructureKind | null;
  nearbyStructure: NearbyStructureInfo | null;
  onlinePlayers: Array<{
    id: string;
    name: string;
    color: string;
    hp: number;
    maxHp: number;
    alive: boolean;
    kills: number;
  }>;
  localPlayerId: string;
  match: MatchState | null;
  localKills: number;
  isSpectating: boolean;
  spectateTargetName: string | null;
  outsideSafeZone: boolean;
  soloGoalText: string;
  playerX: number;
  playerY: number;
  activity: PlayerActivity;
  activityTargetName: string | null;
  canSleepToDawn: boolean;
  canInteractLabel: string | null;
  victoryAchieved: boolean;
  isDead: boolean;
  score: number;
  stats: {
    resourcesGathered: number;
    enemiesDefeated: number;
    structuresBuilt: number;
    treasuresFound: number;
  };
}

interface SoloSaveData {
  seed: number;
  playerName: string;
  playerColor: string;
  avatarStyle?: AvatarStyle;
  currentIslandIndex?: number;
  unlockedIslands?: number[];
  masteredIslands?: number[];
  queenDefeatedOnIslands?: number[];
  storyStep?: number;
  bountyIndex?: number;
  bountyProgress?: number;
  voyageCount?: number;
  hasSatByFire?: boolean;
  hasRestedInCabin?: boolean;
  companion?: {
    rescued: boolean;
    bondLevel: number;
    bondXp: number;
  };
  x: number;
  y: number;
  hp: number;
  hunger: number;
  dayNumber: number;
  timeOfDay: number;
  inventory: Inventory;
  gear: PlayerGear;
  discoveredLandmarks: LandmarkId[];
  structures: Structure[];
  openedChestIds: string[];
  stats: HudSnapshot['stats'];
}

const SOLO_SAVE_KEY = 'tidebreak_solo_save_v1';

export function hasSoloSave(): boolean {
  try {
    return Boolean(localStorage.getItem(SOLO_SAVE_KEY));
  } catch {
    return false;
  }
}

export function clearSoloSave(): void {
  try {
    localStorage.removeItem(SOLO_SAVE_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onToast: (toast: ToastNotice) => void;
  onStoryCard: (card: StoryDialogueCard) => void;
  onVictory: () => void;
  onGameOver: () => void;
  onTogglePause: () => void;
  onToggleMap: () => void;
  onToggleCraft: () => void;
}

export class SurvivalGameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private terrainCanvas: HTMLCanvasElement | null = null;
  private callbacks: EngineCallbacks;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private running = false;
  private paused = false;

  // World & networking (Firebase Cloud Multiplayer + WS/SSE Local Fallback)
  private mode: PlayMode = 'solo';
  private seed = 202642;
  private roomCode: string | null = null;
  private ws: WebSocket | null = null;
  private sseSource: EventSource | null = null;
  private pollTimer: number | null = null;
  private pollInFlight = false;
  private pollConsecutiveErrors = 0;
  private firebaseClient: FirebaseArenaClient | null = null;
  private transportMode: 'none' | 'ws' | 'sse' | 'poll' | 'firebase' = 'none';
  private wsFallbackTimer: number | null = null;
  private connectionStatus: ConnectionStatus = 'offline';
  private connectionError: string | null = null;
  private localPlayerId = 'local_player';

  // Battle Royale PvP Match State
  private match: MatchState | null = null;
  private localKills = 0;
  private isSpectating = false;
  private spectateTargetId: string | null = null;

  // World entities
  private nodes: Map<string, ResourceNode> = new Map();
  private chests: Map<string, TreasureChest> = new Map();
  private structures: Map<string, Structure> = new Map();
  private enemies: Map<string, EnemyEntity> = new Map();
  private remotePlayers: Map<string, RemotePlayerState> = new Map();
  private remoteDisplayPos: Map<string, { x: number; y: number; facing: number }> = new Map();
  private nextLocalId = 1;

  // Local player state
  private playerName = 'Castaway';
  private playerColor = '#f59e0b';
  private avatarStyle: AvatarStyle = 'heroine';
  private px = 1600;
  private py = 2190;
  private pvx = 0;
  private pvy = 0;
  private facing = -Math.PI / 2;
  private hp = 100;
  private maxHp = 100;
  private hunger = 100;
  private maxHunger = 100;
  private stamina = 100;
  private maxStamina = 100;
  private walkCycle = 0;
  private swingTimer = 0;
  private swingCooldown = 0;
  private dashTimer = 0;
  private dashCooldown = 0;
  private invulnUntil = 0;
  private hitFlashUntil = 0;
  private inventory: Inventory = createStarterInventory();
  private gear: PlayerGear = { toolTier: 1, hasLantern: false, hasBackpack: false };
  private discoveredLandmarks: Set<LandmarkId> = new Set(['castaway_cove']);
  private victoryDismissed = false;
  private victoryAchieved = false;
  private isDead = false;
  private stats = {
    resourcesGathered: 0,
    enemiesDefeated: 0,
    structuresBuilt: 0,
    treasuresFound: 0,
  };

  // Multi-Island Archipelago, Story Quests & Companion Captain Maya
  private currentIslandIndex = 0;
  private unlockedIslands: Set<number> = new Set([0]);
  private masteredIslands: Set<number> = new Set();
  private queenDefeatedOnIslands: Set<number> = new Set();
  private storyStep = 0;
  private bountyIndex = 0;
  private bountyProgress = 0;
  private voyageCount = 0;
  private hasSatByFire = false;
  private hasRestedInCabin = false;
  private companion: CompanionState | null = null;
  private mayaAmbientTimer = 18;

  // Time & weather
  private dayNumber = 1;
  private timeOfDay = 0.34;
  private weather: WeatherType = 'clear';
  private weatherTimer = 55;
  private lightningAlpha = 0;
  private dakatRaidTimer = 42;
  private enemyShotCooldowns: Map<string, number> = new Map();
  private lastEatAt = 0;
  private lastGiftAt = 0;
  private lastHazardWarnAt = 0;

  // Realistic Rest / Bonfire Sitting activity state
  private activity: PlayerActivity = 'active';
  private activityTargetId: string | null = null;
  private sleepingToDawn = false;
  private fireCrackleTimer = 0;

  // Camera & Juice
  private cameraX = 1600;
  private cameraY = 2190;
  private cameraZoom = 1;
  private viewportW = 1280;
  private viewportH = 720;
  private shakeMag = 0;
  private hitstopTimer = 0;
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private projectiles: Projectile[] = [];
  private pings: PingEvent[] = [];

  // Input state (held vs edge-triggered + mobile touch joystick & action controls)
  private heldKeys: Set<string> = new Set();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchAttackHeld = false;
  private hasPointerAim = false;
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private mouseDown = false;
  private buildModeKind: StructureKind | null = null;
  private lastNetSyncAt = 0;
  private lastHudPushAt = 0;
  private lastSaveAt = 0;

  // Bound DOM listeners for clean teardown
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private onMouseMoveBound: (e: MouseEvent) => void;
  private onMouseDownBound: (e: MouseEvent) => void;
  private onMouseUpBound: () => void;
  private onTouchStartBound: (e: TouchEvent) => void;
  private onContextMenuBound: (e: MouseEvent) => void;
  private onResizeBound: () => void;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;

    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onBlurBound = this.handleBlur.bind(this);
    this.onMouseMoveBound = this.handleMouseMove.bind(this);
    this.onMouseDownBound = this.handleMouseDown.bind(this);
    this.onMouseUpBound = this.handleMouseUp.bind(this);
    this.onTouchStartBound = this.handleCanvasTouchStart.bind(this);
    this.onContextMenuBound = this.handleContextMenu.bind(this);
    this.onResizeBound = this.handleResize.bind(this);

    this.attachEvents();
    this.handleResize();
  }

  private attachEvents(): void {
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('orientationchange', this.onResizeBound);
    document.addEventListener('fullscreenchange', this.onResizeBound);
    window.visualViewport?.addEventListener('resize', this.onResizeBound);
    this.canvas.addEventListener('mousemove', this.onMouseMoveBound);
    this.canvas.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    this.canvas.addEventListener('touchstart', this.onTouchStartBound, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenuBound);
  }

  public destroy(): void {
    this.stop();
    this.disconnectSocket();
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('orientationchange', this.onResizeBound);
    document.removeEventListener('fullscreenchange', this.onResizeBound);
    window.visualViewport?.removeEventListener('resize', this.onResizeBound);
    this.canvas.removeEventListener('mousemove', this.onMouseMoveBound);
    this.canvas.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    this.canvas.removeEventListener('touchstart', this.onTouchStartBound);
    this.canvas.removeEventListener('contextmenu', this.onContextMenuBound);
  }

  private getBaseZoom(): number {
    const minDim = Math.min(this.viewportW, this.viewportH);
    if (minDim < 580) {
      return Math.max(0.72, Math.min(0.92, minDim / 560));
    }
    return 1;
  }

  public handleResize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vv = window.visualViewport;
    const w = Math.max(240, Math.round(vv?.width ?? window.innerWidth));
    const h = Math.max(240, Math.round(vv?.height ?? window.innerHeight));
    this.viewportW = w;
    this.viewportH = h;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Mobile Touch Controls API
  public setTouchMove(dx: number, dy: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, dx));
    this.touchMoveY = Math.max(-1, Math.min(1, dy));
    if (Math.hypot(this.touchMoveX, this.touchMoveY) > 0.15) {
      soundEngine.unlock();
      // When moving with joystick on mobile, preview build ghost ahead of player unless user tapped a spot
      this.hasPointerAim = false;
    }
  }

  public setTouchAttackHeld(held: boolean): void {
    this.touchAttackHeld = held;
    if (held && !this.paused && !this.isDead) {
      soundEngine.unlock();
      if (this.activity !== 'active') {
        this.exitActivity();
      }
      if (this.buildModeKind) {
        this.tryPlaceStructureAtCursor();
      } else {
        this.triggerSwing(true);
      }
    }
  }

  public triggerTouchDash(): void {
    if (this.paused || this.isDead) return;
    soundEngine.unlock();
    if (this.activity !== 'active') {
      this.exitActivity();
    }
    this.tryDash();
  }

  public placeStructureNow(): void {
    if (this.paused || this.isDead || !this.buildModeKind) return;
    soundEngine.unlock();
    this.tryPlaceStructureAtCursor();
  }

  public hasActiveBuildMode(): boolean {
    return this.buildModeKind !== null;
  }

  public cancelBuildMode(): void {
    if (!this.buildModeKind) return;
    this.buildModeKind = null;
    this.pushHudSnapshot(true);
  }

  public getTerrainCanvas(): HTMLCanvasElement | null {
    return this.terrainCanvas;
  }

  public getMapEntities(): {
    chests: TreasureChest[];
    structures: Structure[];
    remotePlayers: RemotePlayerState[];
    enemies: EnemyEntity[];
  } {
    return {
      chests: Array.from(this.chests.values()),
      structures: Array.from(this.structures.values()),
      remotePlayers: Array.from(this.remotePlayers.values()),
      enemies: Array.from(this.enemies.values()),
    };
  }

  public async startSolo(
    playerName: string,
    playerColor: string,
    continueSaved = false,
    avatarStyle?: AvatarStyle
  ): Promise<void> {
    this.disconnectSocket();
    this.mode = 'solo';
    this.roomCode = null;
    this.connectionStatus = 'offline';
    this.connectionError = null;
    this.localPlayerId = 'local_player';
    this.playerName = playerName.trim() || 'Castaway';
    this.playerColor = playerColor;
    if (avatarStyle) this.avatarStyle = avatarStyle;
    this.resetTransientState();

    let saved: SoloSaveData | null = null;
    if (continueSaved) {
      try {
        const raw = localStorage.getItem(SOLO_SAVE_KEY);
        if (raw) saved = JSON.parse(raw) as SoloSaveData;
      } catch {
        saved = null;
      }
    }

    const islandIndex = saved?.currentIslandIndex ?? 0;
    this.currentIslandIndex = Math.max(0, Math.min(ISLAND_MAPS.length - 1, islandIndex));
    this.unlockedIslands = new Set(saved?.unlockedIslands ?? [0]);
    this.unlockedIslands.add(0);
    this.unlockedIslands.add(this.currentIslandIndex);
    this.masteredIslands = new Set(saved?.masteredIslands ?? []);
    this.queenDefeatedOnIslands = new Set(saved?.queenDefeatedOnIslands ?? []);
    this.storyStep = saved?.storyStep ?? 0;
    this.bountyIndex = saved?.bountyIndex ?? 0;
    this.bountyProgress = saved?.bountyProgress ?? 0;
    this.voyageCount = saved?.voyageCount ?? 0;
    this.hasSatByFire = saved?.hasSatByFire ?? false;
    this.hasRestedInCabin = saved?.hasRestedInCabin ?? false;
    if (saved?.avatarStyle && !avatarStyle) {
      this.avatarStyle = saved.avatarStyle;
    }

    const seed = saved?.seed ?? (Math.floor(Math.random() * 899999) + 100000);
    this.seed = seed;
    const generated = generateIslandWorld(seed, this.currentIslandIndex);
    this.nodes = new Map(generated.nodes.map((n) => [n.id, n]));
    this.chests = new Map(generated.chests.map((c) => [c.id, c]));
    this.enemies = new Map(generated.enemies.map((e) => [e.id, e]));
    this.structures = new Map();

    // Remove Queen Zara if already defeated on this island in saved state
    if (this.queenDefeatedOnIslands.has(this.currentIslandIndex)) {
      for (const [eid, e] of Array.from(this.enemies.entries())) {
        if (e.kind === 'dakat_queen') this.enemies.delete(eid);
      }
    }

    this.terrainCanvas = buildTerrainCanvas(seed, this.currentIslandIndex);

    if (saved) {
      this.px = saved.x;
      this.py = saved.y;
      this.hp = Math.max(25, saved.hp);
      this.hunger = Math.max(25, saved.hunger);
      this.dayNumber = saved.dayNumber;
      this.timeOfDay = saved.timeOfDay;
      this.inventory = { ...createStarterInventory(), ...saved.inventory };
      this.gear = { ...saved.gear };
      this.discoveredLandmarks = new Set(saved.discoveredLandmarks);
      this.stats = { ...saved.stats };
      for (const s of saved.structures) {
        this.structures.set(s.id, s);
      }
      for (const cid of saved.openedChestIds) {
        const ch = this.chests.get(cid);
        if (ch) ch.opened = true;
      }
      const rescued = saved.companion?.rescued ?? this.currentIslandIndex > 0;
      const bondLevel = Math.max(1, Math.min(5, saved.companion?.bondLevel ?? 1));
      const bondXp = saved.companion?.bondXp ?? 0;
      this.companion = this.createCompanionState(
        rescued ? this.px + 42 : 1930,
        rescued ? this.py + 12 : 2060,
        rescued,
        bondLevel,
        bondXp
      );
      if (!rescued && this.currentIslandIndex === 0) {
        this.spawnMayaGuardDakats();
      }
      // If old save already mastered Island 1, immediately unlock Island 2 so player can sail!
      let maxBeacon = 0;
      for (const s of this.structures.values()) {
        if (s.kind === 'beacon' && s.level > maxBeacon) maxBeacon = s.level;
      }
      if (maxBeacon >= 3 || (maxBeacon >= 1 && this.inventory.relics >= 3)) {
        this.masteredIslands.add(this.currentIslandIndex);
        if (this.currentIslandIndex + 1 < ISLAND_MAPS.length) {
          this.unlockedIslands.add(this.currentIslandIndex + 1);
        }
      }
      const islandDef = ISLAND_MAPS[this.currentIslandIndex];
      this.pushToast(
        `${islandDef.name} Loaded`,
        `Resumed Day ${this.dayNumber} · ${islandDef.chapterTitle}`,
        islandDef.accentColor
      );
    } else {
      const sp = getSpawnPoint();
      this.px = sp.x;
      this.py = sp.y;
      this.hp = 100;
      this.hunger = 100;
      this.dayNumber = 1;
      this.timeOfDay = 0.34;
      this.inventory = createStarterInventory();
      this.gear = { toolTier: 1, hasLantern: false, hasBackpack: false };
      this.discoveredLandmarks = new Set(['castaway_cove']);
      this.stats = {
        resourcesGathered: 0,
        enemiesDefeated: 0,
        structuresBuilt: 0,
        treasuresFound: 0,
      };
      this.companion = this.createCompanionState(1930, 2060, false, 1, 0);
      this.spawnMayaGuardDakats();
      this.pushToast(
        'Chapter I · Tidebreak Cove',
        'Light a Campfire, rescue Captain Maya east of the beach, and chart new islands!',
        '#f5b841'
      );
    }

    this.cameraX = this.px;
    this.cameraY = this.py;
    this.recomputeMaxStats();
    this.evaluateStoryProgress(false);
    this.startLoop();
    this.pushHudSnapshot(true);
  }

  public async sailToIsland(targetIndex: number): Promise<void> {
    if (this.mode !== 'solo') return;
    const clamped = Math.max(0, Math.min(ISLAND_MAPS.length - 1, targetIndex));
    if (!this.unlockedIslands.has(clamped)) {
      this.pushToast(
        'Island Chart Locked',
        'Complete the current island mastery or story quest to unlock this sea route!',
        '#fb7185'
      );
      return;
    }

    const def = ISLAND_MAPS[clamped];
    this.currentIslandIndex = clamped;
    this.voyageCount += 1;
    this.victoryAchieved = false;
    this.victoryDismissed = false;
    this.activity = 'active';
    this.activityTargetId = null;
    this.sleepingToDawn = false;
    this.buildModeKind = null;
    this.paused = false;

    const newSeed = Math.floor(Math.random() * 899999) + 100000;
    this.seed = newSeed;
    const generated = generateIslandWorld(newSeed, clamped);
    this.nodes = new Map(generated.nodes.map((n) => [n.id, n]));
    this.chests = new Map(generated.chests.map((c) => [c.id, c]));
    this.enemies = new Map(generated.enemies.map((e) => [e.id, e]));
    this.structures = new Map();
    this.discoveredLandmarks = new Set(['castaway_cove']);

    // Keep gear, gold, iron, crystal & grant fresh voyage camp supplies; reset island relics for the new map!
    this.inventory = {
      wood: Math.max(14, Math.min(this.inventory.wood, 34)),
      stone: Math.max(10, Math.min(this.inventory.stone, 26)),
      food: Math.max(10, Math.min(this.inventory.food, 24)),
      iron: this.inventory.iron,
      crystal: this.inventory.crystal,
      gold: this.inventory.gold,
      relics: 0,
    };

    const sp = getSpawnPoint();
    this.px = sp.x;
    this.py = sp.y;
    this.cameraX = sp.x;
    this.cameraY = sp.y;
    this.timeOfDay = 0.34;
    this.weather = 'clear';
    this.recomputeMaxStats();
    this.hp = this.maxHp;
    this.hunger = 100;
    this.stamina = this.maxStamina;

    // Bring Captain Maya right onto the new island shore with you!
    if (this.companion) {
      this.companion.rescued = true;
      this.companion.x = sp.x + 44;
      this.companion.y = sp.y + 10;
      this.companion.sittingFire = false;
      this.companion.restingHouse = false;
      this.setMayaSpeech(`Welcome to ${def.name}!`, 5500);
    } else {
      this.companion = this.createCompanionState(sp.x + 44, sp.y + 10, true, 1, 0);
    }

    this.terrainCanvas = buildTerrainCanvas(newSeed, clamped);

    soundEngine.playDiscovery();
    this.spawnBurst(this.px, this.py, def.accentColor, 26);

    if (this.storyStep >= 8 && this.bountyIndex % 4 === 3) {
      this.advanceEndgameBounty(1);
    }

    this.evaluateStoryProgress(true);
    this.saveSoloProgress();
    this.pushHudSnapshot(true);

    const introBodies: Record<number, string> = {
      0: 'Back on the golden shores of Tidebreak Cove! A brand-new coast awaits your base and treasures.',
      1: 'Pink coral sands and drifting sakura petals! Captain Maya spots ancient treasure glints across the atoll — and Dakat Queen Zara’s vanguard is watching from the north.',
      2: 'Moonlight shimmers across frosted cliffs and crystal pines. Frost Queen Zara rules these waters from the northern caldera — stay warm by your bonfire and prepare for a royal duel!',
      3: 'Volcanic embers rise from the obsidian shore! Empress Zara awaits at the peak of Crimson Ember Sanctuary. Defeat her and raise the Grand Sun Beacon to become Legend of the Archipelago!',
    };

    this.callbacks.onStoryCard({
      id: `voyage_${clamped}_${Date.now()}`,
      chapterLabel: def.chapterTitle,
      title: `Arrived at ${def.name}`,
      speakerName: 'Captain Maya',
      speakerRole: `Island Navigator · Bond Lv ${this.companion.bondLevel}`,
      speakerPortrait: 'maya',
      body: introBodies[clamped] ?? def.description,
      rewardText: 'Kept all forged gear, Gold & Maya’s Bond + Fresh Voyage Supplies!',
      ctaLabel: 'Explore New Island',
    });
  }

  public startMultiplayer(
    playerName: string,
    playerColor: string,
    requestedRoomCode?: string,
    avatarStyle?: AvatarStyle,
    forceDirectServer = false
  ): void {
    this.disconnectSocket();
    this.mode = 'multiplayer';
    this.currentIslandIndex = 0;
    this.companion = null;
    this.playerName = playerName.trim() || 'Castaway';
    this.playerColor = playerColor;
    if (avatarStyle) this.avatarStyle = avatarStyle;
    this.connectionStatus = 'connecting';
    this.connectionError = null;
    this.resetTransientState();
    this.inventory = createStarterInventory();
    this.gear = { toolTier: 1, hasLantern: false, hasBackpack: false };
    this.discoveredLandmarks = new Set(['castaway_cove']);
    this.stats = {
      resourcesGathered: 0,
      enemiesDefeated: 0,
      structuresBuilt: 0,
      treasuresFound: 0,
    };

    const normalizedRoom = requestedRoomCode?.trim().toUpperCase() || undefined;

    // Primary Cloud Transport: Firebase Firestore (with mobile-safe long-polling)
    if (!forceDirectServer && auth.currentUser && auth.currentUser.emailVerified) {
      this.transportMode = 'firebase';
      const fbClient = new FirebaseArenaClient(
        (msg) => {
          void this.handleServerMessage(msg);
        },
        (errorMessage) => {
          this.connectionStatus = 'error';
          this.connectionError = errorMessage;
          this.pushHudSnapshot(true);
        }
      );
      this.firebaseClient = fbClient;
      void fbClient.connect(this.playerName, this.playerColor, normalizedRoom);
      this.pushHudSnapshot(true);
      return;
    }

    let settled = false;

    const triggerHttpFallback = () => {
      if (settled || this.mode !== 'multiplayer') return;
      settled = true;
      if (this.wsFallbackTimer !== null) {
        window.clearTimeout(this.wsFallbackTimer);
        this.wsFallbackTimer = null;
      }
      if (this.ws) {
        try {
          this.ws.onopen = null;
          this.ws.onmessage = null;
          this.ws.onerror = null;
          this.ws.onclose = null;
          this.ws.close();
        } catch {
          // ignore
        }
        this.ws = null;
      }
      void this.connectViaHttpSseOrPoll(normalizedRoom);
    };

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      this.transportMode = 'ws';

      // If WebSocket handshake doesn't open within 2.8s (common on mobile carriers), switch to HTTP fallback
      this.wsFallbackTimer = window.setTimeout(() => {
        if (!settled && this.connectionStatus === 'connecting') {
          triggerHttpFallback();
        }
      }, 2800);

      ws.onopen = () => {
        if (settled) {
          ws.close();
          return;
        }
        const joinMsg: ClientMessage = {
          type: 'join',
          roomCode: normalizedRoom,
          playerName: this.playerName,
          color: this.playerColor,
        };
        ws.send(JSON.stringify(joinMsg));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as ServerMessage;
          if (msg.type === 'welcome') {
            settled = true;
            if (this.wsFallbackTimer !== null) {
              window.clearTimeout(this.wsFallbackTimer);
              this.wsFallbackTimer = null;
            }
          }
          void this.handleServerMessage(msg);
        } catch {
          // ignore malformed packets
        }
      };

      ws.onerror = () => {
        if (!settled) {
          triggerHttpFallback();
        }
      };

      ws.onclose = () => {
        if (!settled) {
          triggerHttpFallback();
          return;
        }
        if (this.mode === 'multiplayer' && this.connectionStatus === 'connected' && this.transportMode === 'ws') {
          this.connectionStatus = 'error';
          this.connectionError = 'Disconnected from island arena on mobile network. Tap Quick Match to reconnect.';
          this.pushHudSnapshot(true);
        }
      };
    } catch {
      triggerHttpFallback();
    }

    this.pushHudSnapshot(true);
  }

  private startHttpPollingLoop(roomCode: string, playerId: string): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.transportMode = 'poll';
    this.pollInFlight = false;
    this.pollConsecutiveErrors = 0;

    const doPoll = async () => {
      if (
        this.mode !== 'multiplayer' ||
        this.transportMode !== 'poll' ||
        this.pollInFlight
      ) {
        return;
      }
      this.pollInFlight = true;
      try {
        const controller = new AbortController();
        const tid = window.setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(
          `/api/mp/poll?room=${encodeURIComponent(roomCode)}&playerId=${encodeURIComponent(playerId)}`,
          {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            signal: controller.signal,
          }
        );
        window.clearTimeout(tid);

        if (resp.status === 404) {
          this.disconnectSocket();
          this.connectionStatus = 'error';
          this.connectionError = 'Arena session expired. Tap Quick Match to rejoin.';
          this.pushHudSnapshot(true);
          return;
        }
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as { ok: boolean; messages?: ServerMessage[] };
        this.pollConsecutiveErrors = 0;
        if (Array.isArray(data.messages)) {
          for (const msg of data.messages) {
            await this.handleServerMessage(msg);
          }
        }
      } catch {
        this.pollConsecutiveErrors += 1;
        if (this.pollConsecutiveErrors >= 12) {
          this.disconnectSocket();
          this.connectionStatus = 'error';
          this.connectionError = 'Lost mobile data connection to arena server. Check signal and tap Quick Match to retry.';
          this.pushHudSnapshot(true);
        }
      } finally {
        this.pollInFlight = false;
      }
    };

    void doPoll();
    this.pollTimer = window.setInterval(() => {
      void doPoll();
    }, 320);
  }

  private async connectViaHttpSseOrPoll(requestedRoomCode?: string): Promise<void> {
    const isMobileUa =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 12000);
      const resp = await fetch('/api/mp/join', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          roomCode: requestedRoomCode,
          playerName: this.playerName,
          color: this.playerColor,
          mode: isMobileUa ? 'poll' : 'sse',
        }),
      });
      window.clearTimeout(timeoutId);

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const welcome = (await resp.json()) as ServerMessage;
      if (welcome.type !== 'welcome') {
        throw new Error('Unexpected join payload');
      }

      if (isMobileUa) {
        // Pure HTTP JSON polling works reliably through every Android mobile carrier proxy & CGNAT
        this.transportMode = 'poll';
        await this.handleServerMessage(welcome);
        this.startHttpPollingLoop(welcome.roomCode, welcome.playerId);
        return;
      }

      this.transportMode = 'sse';
      await this.handleServerMessage(welcome);

      const streamUrl = `/api/mp/stream?room=${encodeURIComponent(welcome.roomCode)}&playerId=${encodeURIComponent(welcome.playerId)}`;
      const es = new EventSource(streamUrl, { withCredentials: true });
      this.sseSource = es;
      let sseOpened = false;

      const switchToPolling = () => {
        if (this.mode !== 'multiplayer' || this.transportMode !== 'sse') return;
        try {
          es.close();
        } catch {
          // ignore
        }
        this.sseSource = null;
        this.startHttpPollingLoop(welcome.roomCode, welcome.playerId);
      };

      const openGuard = window.setTimeout(() => {
        if (!sseOpened) switchToPolling();
      }, 3000);

      es.onopen = () => {
        sseOpened = true;
        window.clearTimeout(openGuard);
      };

      es.onmessage = (ev) => {
        sseOpened = true;
        window.clearTimeout(openGuard);
        try {
          const msg = JSON.parse(ev.data) as ServerMessage;
          void this.handleServerMessage(msg);
        } catch {
          // ignore
        }
      };

      es.onerror = () => {
        window.clearTimeout(openGuard);
        switchToPolling();
      };
    } catch {
      this.transportMode = 'none';
      this.connectionStatus = 'error';
      this.connectionError =
        'Could not reach multiplayer server on this mobile network. Sign in with Google for Cloud PvP, or play Solo Island offline anytime!';
      this.pushHudSnapshot(true);
    }
  }

  public requestStartMatch(): void {
    if (this.mode === 'multiplayer') {
      this.sendWs({ type: 'start_match' });
    }
  }

  public requestRematch(): void {
    if (this.mode === 'multiplayer') {
      if (this.transportMode === 'firebase') {
        this.startMultiplayer(this.playerName, this.playerColor, 'QUICK');
        return;
      }
      this.sendWs({ type: 'rematch' });
    }
  }

  public cycleSpectateTarget(): void {
    const aliveOthers = Array.from(this.remotePlayers.values()).filter(
      (p) => p.alive && p.id !== this.localPlayerId
    );
    if (aliveOthers.length === 0) return;
    const idx = aliveOthers.findIndex((p) => p.id === this.spectateTargetId);
    const next = aliveOthers[(idx + 1) % aliveOthers.length];
    this.spectateTargetId = next.id;
    this.pushHudSnapshot(true);
  }

  private async handleServerMessage(msg: ServerMessage): Promise<void> {
    switch (msg.type) {
      case 'welcome': {
        this.localPlayerId = msg.playerId;
        this.roomCode = msg.roomCode;
        this.seed = msg.seed;
        this.dayNumber = msg.dayNumber;
        this.timeOfDay = msg.timeOfDay;
        this.weather = msg.weather;
        this.match = msg.match;
        this.connectionStatus = 'connected';
        this.connectionError = null;

        this.nodes = new Map(msg.nodes.map((n) => [n.id, n]));
        this.chests = new Map(msg.chests.map((c) => [c.id, c]));
        this.structures = new Map(msg.structures.map((s) => [s.id, s]));
        this.enemies = new Map(msg.enemies.map((e) => [e.id, e]));
        this.remotePlayers = new Map(msg.players.map((p) => [p.id, p]));

        const me = this.remotePlayers.get(this.localPlayerId);
        const sp = getSpawnPoint();
        this.px = me?.x ?? sp.x;
        this.py = me?.y ?? sp.y;
        this.cameraX = this.px;
        this.cameraY = this.py;
        this.hp = me?.alive === false ? 0 : 100;
        this.hunger = 100;
        this.localKills = me?.kills ?? 0;
        this.isSpectating = me ? !me.alive : false;
        this.isDead = this.isSpectating;

        this.terrainCanvas = buildTerrainCanvas(msg.seed);

        this.recomputeMaxStats();
        this.startLoop();
        this.pushToast(
          `Joined Survival Arena ${msg.roomCode}`,
          this.isSpectating
            ? 'Match already underway — spectating until next round!'
            : 'Gather loot, build defenses & fight rivals! Last survivor wins!',
          '#38bdf8'
        );
        this.pushHudSnapshot(true);
        break;
      }
      case 'players_sync': {
        if (this.transportMode !== 'firebase') {
          this.dayNumber = msg.dayNumber;
          this.timeOfDay = msg.timeOfDay;
          this.weather = msg.weather;
          this.enemies = new Map(msg.enemies.map((e) => [e.id, e]));
        }
        this.match = msg.match;
        this.remotePlayers = new Map(msg.players.map((p) => [p.id, p]));
        const me = this.remotePlayers.get(this.localPlayerId);
        if (me) {
          this.localKills = me.kills;
          if (!me.alive && !this.isSpectating) {
            this.isSpectating = true;
            this.isDead = true;
            this.hp = 0;
          }
        }
        break;
      }
      case 'player_joined': {
        this.remotePlayers.set(msg.player.id, msg.player);
        this.match = msg.match;
        this.pushToast(
          `${msg.player.name} entered the arena!`,
          msg.match.phase === 'countdown'
            ? `Battle Royale starts in ${msg.match.countdownSec}s!`
            : 'Prepare weapons & base — PvP survival!',
          msg.player.color
        );
        soundEngine.playPing();
        this.pushHudSnapshot(true);
        break;
      }
      case 'player_left': {
        const gone = this.remotePlayers.get(msg.playerId);
        this.remotePlayers.delete(msg.playerId);
        this.remoteDisplayPos.delete(msg.playerId);
        this.match = msg.match;
        if (gone) {
          this.pushToast(`${gone.name} left the arena`, undefined, '#94a3b8');
        }
        this.pushHudSnapshot(true);
        break;
      }
      case 'player_damaged': {
        const targetRemote = this.remotePlayers.get(msg.targetId);
        if (targetRemote) {
          targetRemote.hp = msg.newHp;
          targetRemote.hitFlashUntil = Date.now() + 180;
        }
        if (msg.targetId === this.localPlayerId) {
          if (this.activity !== 'active' && msg.source !== 'storm') {
            this.exitActivity();
          }
          this.hp = msg.newHp;
          this.hitFlashUntil = Date.now() + 190;
          this.shakeMag = Math.max(this.shakeMag, msg.source === 'storm' ? 4 : 8.5);
          this.pvx += msg.knockX;
          this.pvy += msg.knockY;
          soundEngine.playHurt();
          this.spawnBurst(this.px, this.py, msg.source === 'storm' ? '#c084fc' : '#fb7185', 9);
          this.addFloatingText(
            this.px,
            this.py - 30,
            msg.source === 'storm' ? `-${msg.damage} STORM` : `-${msg.damage}`,
            msg.source === 'storm' ? '#e879f9' : '#fb7185',
            1.15
          );
          this.pushHudSnapshot(true);
        } else if (targetRemote) {
          this.spawnBurst(targetRemote.x, targetRemote.y, '#fb7185', 7);
        }
        break;
      }
      case 'player_eliminated': {
        const victim = this.remotePlayers.get(msg.victimId);
        if (victim) {
          victim.alive = false;
          victim.hp = 0;
          this.spawnBurst(victim.x, victim.y, '#ef4444', 22);
        }
        if (msg.killerId === this.localPlayerId) {
          this.localKills += 1;
          this.stats.enemiesDefeated += 1;
          this.hp = Math.min(this.maxHp, this.hp + 25);
          soundEngine.playTreasure();
          this.addFloatingText(this.px, this.py - 36, 'ELIMINATED! +25 HP', '#fde047', 1.25);
          if (msg.bounty) {
            let offset = 16;
            for (const [k, v] of Object.entries(msg.bounty)) {
              if (!v) continue;
              this.grantResource(k as ResourceKey, v, this.px, this.py - offset);
              offset += 16;
            }
          }
        }
        if (msg.victimId === this.localPlayerId) {
          this.hp = 0;
          this.isDead = true;
          this.isSpectating = true;
          this.activity = 'active';
          this.buildModeKind = null;
          this.heldKeys.clear();
          this.mouseDown = false;
          this.touchAttackHeld = false;
          this.touchMoveX = 0;
          this.touchMoveY = 0;
          this.cycleSpectateTarget();
          this.pushToast(
            'You Were Eliminated!',
            `Defeated by ${msg.cause}. Watching remaining ${msg.aliveCount} survivors...`,
            '#ef4444'
          );
        } else {
          this.pushToast(
            msg.killerName
              ? `${msg.killerName} eliminated ${msg.victimName}!`
              : `${msg.victimName} fell to ${msg.cause}`,
            `${msg.aliveCount} survivor${msg.aliveCount === 1 ? '' : 's'} remaining`,
            '#fb7185'
          );
        }
        this.pushHudSnapshot(true);
        break;
      }
      case 'match_started': {
        this.match = msg.match;
        this.isSpectating = false;
        this.isDead = false;
        this.victoryAchieved = false;
        this.victoryDismissed = false;
        this.hp = this.maxHp;
        soundEngine.playRaidHorn();
        this.pushToast(
          'BATTLE ROYALE BEGINS!',
          'Fight rival survivors & stay inside the shrinking Safe Zone — Last one standing wins!',
          '#ef4444'
        );
        this.pushHudSnapshot(true);
        break;
      }
      case 'match_ended': {
        this.match = msg.match;
        this.victoryAchieved = true;
        this.heldKeys.clear();
        this.mouseDown = false;
        this.touchAttackHeld = false;
        soundEngine.playTreasure();
        this.callbacks.onVictory();
        this.pushHudSnapshot(true);
        break;
      }
      case 'match_reset': {
        this.seed = msg.seed;
        this.dayNumber = msg.dayNumber;
        this.timeOfDay = msg.timeOfDay;
        this.weather = msg.weather;
        this.match = msg.match;
        this.nodes = new Map(msg.nodes.map((n) => [n.id, n]));
        this.chests = new Map(msg.chests.map((c) => [c.id, c]));
        this.structures = new Map(msg.structures.map((s) => [s.id, s]));
        this.enemies = new Map(msg.enemies.map((e) => [e.id, e]));
        this.remotePlayers = new Map(msg.players.map((p) => [p.id, p]));
        this.remoteDisplayPos.clear();
        this.inventory = createStarterInventory();
        this.gear = { toolTier: 1, hasLantern: false, hasBackpack: false };
        this.discoveredLandmarks = new Set(['castaway_cove']);
        this.localKills = 0;
        this.isSpectating = false;
        this.isDead = false;
        this.paused = false;
        this.victoryAchieved = false;
        this.victoryDismissed = false;
        this.activity = 'active';
        this.activityTargetId = null;
        this.buildModeKind = null;
        this.hp = 100;
        this.maxHp = 100;
        this.hunger = 100;
        this.stamina = 100;

        const me = this.remotePlayers.get(this.localPlayerId);
        if (me) {
          this.px = me.x;
          this.py = me.y;
          this.cameraX = me.x;
          this.cameraY = me.y;
        }

        const { buildTerrainCanvas } = await import('./terrainCache.ts');
        this.terrainCanvas = buildTerrainCanvas(msg.seed);
        this.pushToast('New Battle Royale Round!', 'Fresh island generated — loot up & prepare to fight!', '#38bdf8');
        this.pushHudSnapshot(true);
        break;
      }
      case 'node_updated': {
        this.nodes.set(msg.node.id, msg.node);
        if (msg.harvesterId === this.localPlayerId && msg.yieldResource && msg.yieldAmount) {
          this.grantResource(msg.yieldResource, msg.yieldAmount, msg.node.x, msg.node.y);
          if (msg.secondaryResource && msg.secondaryAmount) {
            this.grantResource(msg.secondaryResource, msg.secondaryAmount, msg.node.x, msg.node.y - 16);
          }
          this.stats.resourcesGathered += msg.yieldAmount + (msg.secondaryAmount ?? 0);
          this.spawnBurst(msg.node.x, msg.node.y, '#d9a441', 12);
          this.pushHudSnapshot(true);
        }
        break;
      }
      case 'chest_opened': {
        this.chests.set(msg.chest.id, msg.chest);
        this.spawnBurst(msg.chest.x, msg.chest.y, '#fde047', 24);
        soundEngine.playTreasure();
        if (msg.openerId === this.localPlayerId) {
          this.applyChestReward(msg.chest);
        } else {
          this.pushToast(
            `${msg.openerName} looted a Treasure Chest!`,
            'Hunt rivals to steal their advantage!',
            '#f5be3b'
          );
        }
        this.pushHudSnapshot(true);
        break;
      }
      case 'structure_placed': {
        if (!this.structures.has(msg.structure.id)) {
          this.structures.set(msg.structure.id, msg.structure);
          this.spawnBurst(msg.structure.x, msg.structure.y, '#fde68a', 14);
          this.recomputeMaxStats();
          this.pushHudSnapshot(true);
        }
        break;
      }
      case 'structure_updated': {
        this.structures.set(msg.structure.id, msg.structure);
        this.recomputeMaxStats();
        this.pushHudSnapshot(true);
        break;
      }
      case 'structure_removed': {
        this.structures.delete(msg.structureId);
        this.recomputeMaxStats();
        this.pushHudSnapshot(true);
        break;
      }
      case 'farm_harvested': {
        if (msg.harvesterId === this.localPlayerId) {
          this.grantResource('food', msg.amount, this.px, this.py - 18);
          soundEngine.playEat();
          this.pushHudSnapshot(true);
        }
        break;
      }
      case 'enemy_killed': {
        this.enemies.delete(msg.enemyId);
        this.spawnBurst(msg.x, msg.y, '#fb7185', 16);
        if (msg.killerId === this.localPlayerId) {
          this.stats.enemiesDefeated += 1;
          let offset = 0;
          for (const [k, v] of Object.entries(msg.loot)) {
            if (!v) continue;
            this.grantResource(k as ResourceKey, v, msg.x, msg.y - offset);
            offset += 16;
          }
          this.pushHudSnapshot(true);
        }
        break;
      }
      case 'turret_shot': {
        this.projectiles.push({
          fromX: msg.fromX,
          fromY: msg.fromY,
          toX: msg.toX,
          toY: msg.toY,
          progress: 0,
          color: msg.level === 3 ? '#c084fc' : msg.level === 2 ? '#38bdf8' : '#fde047',
        });
        soundEngine.playArrow();
        break;
      }
      case 'ping': {
        this.pings.push(msg.ping);
        soundEngine.playPing();
        break;
      }
      case 'error': {
        this.connectionError = msg.message;
        this.pushHudSnapshot(true);
        break;
      }
    }
  }

  private sendWs(msg: ClientMessage): void {
    if (this.mode !== 'multiplayer') return;
    if (this.transportMode === 'firebase' && this.firebaseClient) {
      this.firebaseClient.send(msg);
      return;
    }
    if (this.transportMode === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (
      (this.transportMode === 'sse' || this.transportMode === 'poll') &&
      this.roomCode &&
      this.localPlayerId
    ) {
      void fetch('/api/mp/action', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: this.roomCode,
          playerId: this.localPlayerId,
          msg,
        }),
      }).catch(() => {});
    }
  }

  private disconnectSocket(): void {
    if (this.wsFallbackTimer !== null) {
      window.clearTimeout(this.wsFallbackTimer);
      this.wsFallbackTimer = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.pollInFlight = false;
    this.pollConsecutiveErrors = 0;
    if (this.firebaseClient) {
      try {
        this.firebaseClient.disconnect();
      } catch {
        // ignore
      }
      this.firebaseClient = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    const hadHttpTransport =
      this.sseSource !== null || this.transportMode === 'sse' || this.transportMode === 'poll';
    if (this.sseSource) {
      try {
        this.sseSource.close();
      } catch {
        // ignore
      }
      this.sseSource = null;
    }
    if (hadHttpTransport && this.roomCode && this.localPlayerId) {
      void fetch('/api/mp/leave', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode: this.roomCode, playerId: this.localPlayerId }),
      }).catch(() => {});
    }
    this.transportMode = 'none';
  }

  private resetTransientState(): void {
    this.paused = false;
    this.isDead = false;
    this.isSpectating = false;
    this.spectateTargetId = null;
    this.match = null;
    this.localKills = 0;
    this.victoryAchieved = false;
    this.victoryDismissed = false;
    this.buildModeKind = null;
    this.particles = [];
    this.floatingTexts = [];
    this.projectiles = [];
    this.pings = [];
    this.heldKeys.clear();
    this.mouseDown = false;
    this.touchAttackHeld = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.remotePlayers.clear();
    this.remoteDisplayPos.clear();
    this.shakeMag = 0;
    this.hitstopTimer = 0;
    this.stamina = 100;
    this.activity = 'active';
    this.activityTargetId = null;
    this.sleepingToDawn = false;
    this.cameraZoom = 1;
    this.dakatRaidTimer = 42;
    this.enemyShotCooldowns.clear();
  }

  public stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public leaveSession(): void {
    if (this.mode === 'solo' && !this.isDead) {
      this.saveSoloProgress();
    }
    this.stop();
    this.disconnectSocket();
    this.connectionStatus = 'offline';
    this.connectionError = null;
    this.roomCode = null;
    this.resetTransientState();
    this.pushHudSnapshot(true);
  }

  private startLoop(): void {
    this.stop();
    this.handleResize();
    this.running = true;
    this.lastFrameTime = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      if (!this.paused && (!this.isDead || this.isSpectating)) {
        this.update(dt, now);
      }
      this.render(now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public setPaused(p: boolean): void {
    this.paused = p;
    if (p) {
      this.heldKeys.clear();
      this.mouseDown = false;
    }
  }

  public selectBuildKind(kind: StructureKind | null): void {
    this.buildModeKind = this.buildModeKind === kind ? null : kind;
    this.pushHudSnapshot(true);
  }

  public eatFood(): void {
    if (this.isDead || this.paused) return;
    const now = Date.now();
    if (now - this.lastEatAt < 1800) {
      this.addFloatingText(this.px, this.py - 28, 'Chewing...', '#cbd5e1');
      return;
    }
    if (this.inventory.food <= 0) {
      this.pushToast('No Food Left', 'Pick berries or chop coconut palms for food!', '#fb7185');
      return;
    }
    if (this.hp >= this.maxHp && this.hunger >= this.maxHunger) {
      this.addFloatingText(this.px, this.py - 28, 'Already Full', '#cbd5e1');
      return;
    }
    this.lastEatAt = now;
    this.inventory.food -= 1;
    this.hp = Math.min(this.maxHp, this.hp + 15);
    this.hunger = Math.min(this.maxHunger, this.hunger + 24);
    soundEngine.playEat();
    this.spawnBurst(this.px, this.py - 10, '#34d399', 10);
    this.addFloatingText(this.px, this.py - 30, '+15 HP · +24 Food', '#4ade80');
    this.pushHudSnapshot(true);
  }

  public craftItem(recipeId: CraftItemRecipe['id']): void {
    const recipe = CRAFT_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return;

    if (recipe.id === 'tool_iron' && this.gear.toolTier >= 2) return;
    if (recipe.id === 'tool_rune' && (this.gear.toolTier >= 3 || this.gear.toolTier < 2)) return;
    if (recipe.id === 'lantern' && this.gear.hasLantern) return;
    if (recipe.id === 'backpack' && this.gear.hasBackpack) return;

    if (!canAfford(this.inventory, recipe.cost)) {
      this.pushToast('Not Enough Resources', `Gather more materials to craft ${recipe.name}.`, '#fb7185');
      return;
    }

    this.inventory = deductCost(this.inventory, recipe.cost);

    if (recipe.id === 'tool_iron') {
      this.gear.toolTier = 2;
      this.pushToast('Crafted Iron Hatchet & Spear', '2x harvest speed & stronger combat strikes!', '#38bdf8');
    } else if (recipe.id === 'tool_rune') {
      this.gear.toolTier = 3;
      this.pushToast('Forged Rune Blade', '3x harvest speed & golden cleave waves!', '#c084fc');
    } else if (recipe.id === 'lantern') {
      this.gear.hasLantern = true;
      this.pushToast('Equipped Explorer Lantern', 'Bright personal aura through dark nights!', '#fde047');
    } else if (recipe.id === 'backpack') {
      this.gear.hasBackpack = true;
      this.recomputeMaxStats();
      this.pushToast('Equipped Voyager Pack', '+40 Max Stamina & +20% sprint speed!', '#34d399');
    } else if (recipe.id === 'feast') {
      this.hp = Math.min(this.maxHp, this.hp + 65);
      this.hunger = Math.min(this.maxHunger, this.hunger + 65);
      this.addFloatingText(this.px, this.py - 32, 'FEAST! +65 HP', '#4ade80', 1.15);
    }

    soundEngine.playUpgrade();
    this.spawnBurst(this.px, this.py - 8, '#f5be3b', 16);
    this.pushHudSnapshot(true);
  }

  public sendQuickPing(text: string): void {
    const clean = text.trim().slice(0, 48);
    if (!clean) return;
    const ping: PingEvent = {
      id: `ping_${Date.now()}`,
      playerId: this.localPlayerId,
      playerName: this.playerName,
      color: this.playerColor,
      text: clean,
      x: this.px,
      y: this.py,
      createdAt: Date.now(),
    };
    this.pings.push(ping);
    soundEngine.playPing();
    if (this.mode === 'multiplayer') {
      this.sendWs({ type: 'ping', text: clean, x: this.px, y: this.py });
    }
  }

  public upgradeNearbyStructure(targetId?: string): void {
    const s = targetId ? this.structures.get(targetId) : this.findNearestStructure(105);
    if (!s || s.level === 3) return;

    const recipe = STRUCTURE_RECIPES[s.kind];
    const nextIdx: 1 | 2 = s.level === 1 ? 1 : 2;
    const cost = recipe.costs[nextIdx];
    if (!canAfford(this.inventory, cost)) {
      this.pushToast('Need More Materials', 'Gather resources to upgrade this structure.', '#fb7185');
      return;
    }

    this.inventory = deductCost(this.inventory, cost);
    soundEngine.playUpgrade();
    this.spawnBurst(s.x, s.y - 10, '#fde047', 20);

    const nextLv: 2 | 3 = s.level === 1 ? 2 : 3;
    if (this.mode === 'multiplayer') {
      this.sendWs({ type: 'upgrade_structure', structureId: s.id });
    } else {
      s.level = nextLv;
      s.maxHp = recipe.maxHpByLevel[nextIdx];
      s.hp = s.maxHp;
      this.recomputeMaxStats();
      this.checkVictory();
    }

    const nextName = recipe.levelNames[nextIdx];
    this.addFloatingText(s.x, s.y - 38, `Upgraded to ${nextName}!`, '#fde047', 1.15);
    this.pushHudSnapshot(true);
  }

  public repairNearbyStructure(targetId?: string): void {
    const s = targetId ? this.structures.get(targetId) : this.findNearestStructure(105);
    if (!s || s.hp >= s.maxHp) return;
    if (this.inventory.wood < 2) {
      this.pushToast('Need 2 Wood', 'Chop trees to repair damaged base structures.', '#fb7185');
      return;
    }
    this.inventory.wood -= 2;
    soundEngine.playBuild();
    this.spawnBurst(s.x, s.y, '#34d399', 10);
    if (this.mode === 'multiplayer') {
      this.sendWs({ type: 'repair_structure', structureId: s.id });
    } else {
      s.hp = s.maxHp;
    }
    this.addFloatingText(s.x, s.y - 30, 'Repaired!', '#4ade80');
    this.pushHudSnapshot(true);
  }

  public interactNearby(): void {
    if (this.isDead || this.paused) return;

    // 0. Priority: Rescue Captain Maya if she is trapped nearby!
    if (this.mode === 'solo' && this.companion && !this.companion.rescued) {
      if (Math.hypot(this.companion.x - this.px, this.companion.y - this.py) < 105) {
        this.rescueCompanionMaya();
        return;
      }
    }

    // 1. Priority: Open nearest Treasure Chest
    let nearestChest: TreasureChest | null = null;
    let bestChestDist = 78;
    for (const c of this.chests.values()) {
      if (c.opened) continue;
      const d = Math.hypot(c.x - this.px, c.y - this.py);
      if (d < bestChestDist) {
        bestChestDist = d;
        nearestChest = c;
      }
    }
    if (nearestChest) {
      if (this.mode === 'multiplayer') {
        this.sendWs({ type: 'open_chest', chestId: nearestChest.id });
      } else {
        nearestChest.opened = true;
        nearestChest.openedBy = this.playerName;
        this.applyChestReward(nearestChest);
        this.spawnBurst(nearestChest.x, nearestChest.y, '#fde047', 26);
        soundEngine.playTreasure();
        this.pushHudSnapshot(true);
      }
      return;
    }

    // 2. Harvest ripe Berry Farm
    for (const s of this.structures.values()) {
      if (s.kind === 'farm' && s.readyFood && s.readyFood > 0) {
        if (Math.hypot(s.x - this.px, s.y - this.py) < 88) {
          if (this.mode === 'multiplayer' && this.transportMode !== 'firebase') {
            this.sendWs({ type: 'harvest_farm', structureId: s.id });
          } else {
            const amt = s.readyFood;
            s.readyFood = 0;
            s.lastActionAt = Date.now();
            this.grantResource('food', amt, s.x, s.y - 16);
            soundEngine.playEat();
            this.pushHudSnapshot(true);
          }
          return;
        }
      }
    }

    // 3. Repair or Upgrade nearby structure
    const nearStruct = this.findNearestStructure(105);
    if (nearStruct) {
      if (nearStruct.hp < nearStruct.maxHp) {
        this.repairNearbyStructure(nearStruct.id);
      } else if (nearStruct.level < 3) {
        this.upgradeNearbyStructure(nearStruct.id);
      }
    }
  }

  public toggleRestOrSit(targetId?: string): void {
    if (this.isDead || this.paused) return;
    if (this.activity !== 'active') {
      this.exitActivity();
      return;
    }

    const candidate = targetId
      ? this.structures.get(targetId) ?? null
      : this.findNearestStructure(125);
    if (!candidate || (candidate.kind !== 'house' && candidate.kind !== 'campfire')) {
      this.pushToast(
        'Build a Cabin or Campfire First',
        'Walk near your created House to rest or near a Campfire to sit behind the flames.',
        '#f5b841'
      );
      return;
    }

    this.buildModeKind = null;
    this.pvx = 0;
    this.pvy = 0;
    this.activityTargetId = candidate.id;

    if (candidate.kind === 'campfire') {
      // Position player neatly behind the bonfire on the handcrafted sitting log, facing the flames!
      this.px = candidate.x;
      this.py = candidate.y - 26;
      this.facing = Math.PI / 2;
      this.activity = 'sitting_fire';
      this.sleepingToDawn = false;
      this.fireCrackleTimer = 0.25;
      this.hasSatByFire = true;
      soundEngine.playFireCrackle();
      this.spawnBurst(candidate.x, candidate.y - 6, '#fde047', 10);
      if (this.companion?.rescued) {
        this.setMayaSpeech('This bonfire feels so warm...', 4800);
      }
      this.pushToast(
        'Sitting Behind the Bonfire',
        'Warming up by the flames · Recovering HP & Stamina · Move or press R to stand up.',
        '#fb923c'
      );
      this.evaluateStoryProgress(true);
    } else {
      // Step inside your created house to rest!
      this.px = candidate.x;
      this.py = candidate.y;
      this.facing = Math.PI / 2;
      this.activity = 'resting_house';
      this.hasRestedInCabin = true;
      const isDuskOrNight = this.timeOfDay > 0.68 || this.timeOfDay < 0.25;
      this.sleepingToDawn = this.mode === 'solo' && isDuskOrNight;
      soundEngine.playRestChime();
      this.pushToast(
        this.sleepingToDawn ? 'Sleeping Until Morning...' : 'Resting Inside Your Cabin',
        this.sleepingToDawn
          ? 'Fast-forwarding safely through the night inside your shelter.'
          : 'Safe from Dakats & storms · Rapidly restoring HP · Press R or move to step outside.',
        '#f5b841'
      );
      this.evaluateStoryProgress(true);
    }
    this.pushHudSnapshot(true);
  }

  public exitActivity(): void {
    if (this.activity === 'active') return;
    if (this.activity === 'resting_house' && this.activityTargetId) {
      const house = this.structures.get(this.activityTargetId);
      if (house) {
        this.px = house.x;
        this.py = house.y + house.radius + 16;
      }
    }
    this.activity = 'active';
    this.activityTargetId = null;
    this.sleepingToDawn = false;
    this.pushHudSnapshot(true);
  }

  public sleepUntilDawn(): void {
    if (this.activity !== 'resting_house' || this.mode !== 'solo') return;
    this.sleepingToDawn = true;
    soundEngine.playRestChime();
    this.pushToast('Sleeping Until Sunrise...', 'Passing the night peacefully in your cabin.', '#a78bfa');
    this.pushHudSnapshot(true);
  }

  public roastFoodAtBonfire(): void {
    if (this.activity !== 'sitting_fire') return;
    if (this.inventory.food <= 0) {
      this.pushToast('No Food to Roast', 'Gather berries or coconuts to roast over the fire.', '#fb7185');
      return;
    }
    this.inventory.food -= 1;
    this.hp = Math.min(this.maxHp, this.hp + 38);
    this.hunger = Math.min(this.maxHunger, this.hunger + 45);
    soundEngine.playEat();
    soundEngine.playFireCrackle();
    this.spawnBurst(this.px, this.py + 22, '#fde047', 14);
    this.addFloatingText(this.px, this.py - 28, 'Roasted! +38 HP · +45 Food', '#fde047', 1.1);
    this.pushHudSnapshot(true);
  }

  public continueEndlessAfterVictory(): void {
    this.victoryDismissed = true;
    this.paused = false;
    this.pushHudSnapshot(true);
  }

  public respawnAtBase(): void {
    this.isDead = false;
    this.paused = false;
    this.activity = 'active';
    this.activityTargetId = null;
    this.sleepingToDawn = false;
    // Respawn at highest-level house if one exists, else Castaway Cove
    let respawnX = getSpawnPoint().x;
    let respawnY = getSpawnPoint().y;
    let bestHouseLevel = 0;
    for (const s of this.structures.values()) {
      if (s.kind === 'house' && s.level >= bestHouseLevel) {
        bestHouseLevel = s.level;
        respawnX = s.x;
        respawnY = s.y + 62;
      }
    }
    this.px = respawnX;
    this.py = respawnY;
    this.cameraX = respawnX;
    this.cameraY = respawnY;
    this.hp = this.maxHp;
    this.hunger = 80;
    this.stamina = this.maxStamina;
    this.invulnUntil = Date.now() + 2500;
    this.pushToast(
      bestHouseLevel > 0 ? 'Respawned at Your Cabin' : 'Washed Back to Castaway Cove',
      'Your structures and gear remain intact.',
      '#34d399'
    );
    this.pushHudSnapshot(true);
  }

  private applyChestReward(chest: TreasureChest): void {
    this.inventory.gold += chest.goldAmount;
    this.inventory[chest.bonusResource] += chest.bonusAmount;
    this.stats.treasuresFound += 1;
    this.addFloatingText(chest.x, chest.y - 24, `+${chest.goldAmount} Gold`, '#fde047', 1.2);
    this.addFloatingText(
      chest.x,
      chest.y - 44,
      `+${chest.bonusAmount} ${chest.bonusResource.toUpperCase()}`,
      '#38bdf8',
      1.05
    );
    if (this.mode === 'solo' && this.storyStep >= 8 && this.bountyIndex % 4 === 1) {
      this.advanceEndgameBounty(1);
    }
    if (chest.hasRelic) {
      this.inventory.relics += 1;
      const islandName = ISLAND_MAPS[this.currentIslandIndex]?.name ?? 'Island';
      this.pushToast(
        `Ancient Relic Found! (${this.inventory.relics}/3)`,
        `Collect 3 Relics & light the Sun Beacon to master ${islandName}!`,
        '#f5be3b'
      );
      this.checkVictory();
    } else {
      this.pushToast(
        'Hidden Treasure Uncovered!',
        `Found ${chest.goldAmount} Gold and ${chest.bonusAmount} ${chest.bonusResource}.`,
        '#f5be3b'
      );
    }
    if (this.mode === 'solo') {
      this.evaluateStoryProgress(true);
    }
  }

  private checkVictory(): void {
    if (this.mode !== 'solo') return;
    let maxBeacon = 0;
    for (const s of this.structures.values()) {
      if (s.kind === 'beacon' && s.level > maxBeacon) {
        maxBeacon = s.level;
      }
    }
    const masteredNow = maxBeacon >= 3 || (maxBeacon >= 1 && this.inventory.relics >= 3);
    if (masteredNow) {
      this.masteredIslands.add(this.currentIslandIndex);
      if (this.currentIslandIndex + 1 < ISLAND_MAPS.length) {
        this.unlockedIslands.add(this.currentIslandIndex + 1);
      }
      this.evaluateStoryProgress(true);
      this.saveSoloProgress();
      if (!this.victoryAchieved) {
        this.victoryAchieved = true;
        soundEngine.playTreasure();
        if (!this.victoryDismissed) {
          this.callbacks.onVictory();
        }
      }
    }
  }

  private recomputeMaxStats(): void {
    let bestHouse = 0;
    for (const s of this.structures.values()) {
      if (s.kind === 'house' && s.level > bestHouse) {
        bestHouse = s.level;
      }
    }
    const houseBonus = bestHouse === 3 ? 80 : bestHouse === 2 ? 45 : bestHouse === 1 ? 20 : 0;
    this.maxHp = 100 + houseBonus;
    this.hp = Math.min(this.maxHp, this.hp);
    this.maxStamina = this.gear.hasBackpack ? 140 : 100;
    this.stamina = Math.min(this.maxStamina, this.stamina);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    // Do not steal keys when typing in inputs (Title screen / room join / chat)
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    const code = e.code;
    soundEngine.unlock();

    if (code === 'Escape') {
      if (this.buildModeKind) {
        this.buildModeKind = null;
        this.pushHudSnapshot(true);
      } else {
        this.callbacks.onTogglePause();
      }
      return;
    }

    if (this.paused || this.isDead) return;

    this.heldKeys.add(code);

    if (code === 'Space') {
      e.preventDefault();
      if (this.buildModeKind) {
        this.tryPlaceStructureAtCursor();
      } else {
        this.triggerSwing(true);
      }
    } else if (code === 'KeyE') {
      this.interactNearby();
    } else if (code === 'KeyR') {
      this.toggleRestOrSit();
    } else if (code === 'KeyU') {
      this.upgradeNearbyStructure();
    } else if (code === 'KeyF') {
      this.eatFood();
    } else if (code === 'KeyB') {
      this.exitActivity();
      this.selectBuildKind(this.buildModeKind ? null : 'campfire');
    } else if (code === 'KeyC') {
      this.callbacks.onToggleCraft();
    } else if (code === 'KeyM') {
      this.callbacks.onToggleMap();
    } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      this.exitActivity();
      this.tryDash();
    } else if (code === 'Digit1') {
      this.selectBuildKind('campfire');
    } else if (code === 'Digit2') {
      this.selectBuildKind('house');
    } else if (code === 'Digit3') {
      this.selectBuildKind('watchtower');
    } else if (code === 'Digit4') {
      this.selectBuildKind('farm');
    } else if (code === 'Digit5') {
      this.selectBuildKind('wall');
    } else if (code === 'Digit6') {
      this.selectBuildKind('beacon');
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.heldKeys.delete(e.code);
  }

  private handleBlur(): void {
    this.heldKeys.clear();
    this.mouseDown = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchAttackHeld = false;
  }

  private handleMouseMove(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
    this.hasPointerAim = true;
  }

  private handleCanvasTouchStart(e: TouchEvent): void {
    if (this.paused || this.isDead) return;
    if (e.touches.length === 0) return;
    e.preventDefault();
    soundEngine.unlock();
    const touch = e.changedTouches[0] || e.touches[0];
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = touch.clientX - rect.left;
    this.mouseScreenY = touch.clientY - rect.top;
    this.hasPointerAim = true;

    if (this.buildModeKind) {
      this.tryPlaceStructureAtCursor();
    } else {
      if (this.activity !== 'active') {
        this.exitActivity();
      }
      this.triggerSwing(false);
    }
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.paused || this.isDead) return;
    soundEngine.unlock();
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
    this.hasPointerAim = true;

    if (e.button === 2) {
      if (this.buildModeKind) {
        this.buildModeKind = null;
        this.pushHudSnapshot(true);
      } else {
        this.interactNearby();
      }
      return;
    }

    if (e.button === 0) {
      if (this.buildModeKind) {
        this.tryPlaceStructureAtCursor();
      } else {
        if (this.activity !== 'active') {
          this.exitActivity();
        }
        this.mouseDown = true;
        this.triggerSwing(false);
      }
    }
  }

  private handleMouseUp(): void {
    this.mouseDown = false;
  }

  private handleContextMenu(e: MouseEvent): void {
    e.preventDefault();
  }

  private getCursorWorldPos(): { x: number; y: number } {
    const w = this.viewportW;
    const h = this.viewportH;
    const z = this.cameraZoom || 1;
    return {
      x: this.cameraX - w / (2 * z) + this.mouseScreenX / z,
      y: this.cameraY - h / (2 * z) + this.mouseScreenY / z,
    };
  }

  private getBuildGhostPos(): { x: number; y: number; valid: boolean } | null {
    if (!this.buildModeKind) return null;
    const recipe = STRUCTURE_RECIPES[this.buildModeKind];
    let gx: number;
    let gy: number;

    if (!this.hasPointerAim) {
      // Smart placement right in front of the survivor (ideal for Android touch & keyboard!)
      const aheadDist = recipe.radius + 44;
      gx = this.px + Math.cos(this.facing) * aheadDist;
      gy = this.py + Math.sin(this.facing) * aheadDist;
    } else {
      const cursor = this.getCursorWorldPos();
      const dx = cursor.x - this.px;
      const dy = cursor.y - this.py;
      const dist = Math.hypot(dx, dy);
      const maxReach = 220;
      gx = cursor.x;
      gy = cursor.y;
      if (dist > maxReach) {
        gx = this.px + (dx / dist) * maxReach;
        gy = this.py + (dy / dist) * maxReach;
      }
    }

    // Snap cleanly to 24px grid for neat village layouts
    gx = Math.round(gx / 24) * 24;
    gy = Math.round(gy / 24) * 24;

    let valid = isBuildableLand(gx, gy, this.seed) && canAfford(this.inventory, recipe.costs[0]);
    if (valid && Math.hypot(gx - this.px, gy - this.py) < recipe.radius + 14) {
      valid = false;
    }
    if (valid) {
      for (const s of this.structures.values()) {
        if (Math.hypot(s.x - gx, s.y - gy) < s.radius + recipe.radius - 4) {
          valid = false;
          break;
        }
      }
    }
    return { x: gx, y: gy, valid };
  }

  private tryPlaceStructureAtCursor(): void {
    if (!this.buildModeKind) return;
    const ghost = this.getBuildGhostPos();
    if (!ghost) return;
    const recipe = STRUCTURE_RECIPES[this.buildModeKind];

    if (!canAfford(this.inventory, recipe.costs[0])) {
      this.pushToast('Not Enough Materials', `Gather more resources to build ${recipe.name}.`, '#fb7185');
      return;
    }
    if (!ghost.valid) {
      this.addFloatingText(ghost.x, ghost.y - 20, 'Blocked / Too Close', '#fda4af');
      return;
    }

    this.inventory = deductCost(this.inventory, recipe.costs[0]);
    this.stats.structuresBuilt += 1;
    soundEngine.playBuild();
    this.shakeMag = Math.max(this.shakeMag, 4);

    if (this.mode === 'multiplayer') {
      this.sendWs({
        type: 'place_structure',
        kind: this.buildModeKind,
        x: ghost.x,
        y: ghost.y,
      });
    } else {
      const s: Structure = {
        id: `local_struct_${this.nextLocalId++}`,
        kind: this.buildModeKind,
        x: ghost.x,
        y: ghost.y,
        level: 1,
        hp: recipe.maxHpByLevel[0],
        maxHp: recipe.maxHpByLevel[0],
        ownerId: this.localPlayerId,
        ownerName: this.playerName,
        radius: recipe.radius,
        readyFood: this.buildModeKind === 'farm' ? 0 : undefined,
        lastActionAt: Date.now(),
      };
      this.structures.set(s.id, s);
      this.spawnBurst(s.x, s.y, '#fde68a', 16);
      this.recomputeMaxStats();
      this.checkVictory();
      this.evaluateStoryProgress(true);
      if (this.storyStep >= 8 && this.bountyIndex % 4 === 3) {
        this.advanceEndgameBounty(1);
      }
    }

    this.addFloatingText(ghost.x, ghost.y - 28, `Built ${recipe.name}!`, '#fde047');
    // Keep wall mode active for easy fencing; exit build mode for single structures
    if (this.buildModeKind !== 'wall') {
      this.buildModeKind = null;
    }
    this.pushHudSnapshot(true);
  }

  private tryDash(): void {
    if (this.dashCooldown > 0 || this.stamina < 24) return;
    this.stamina -= 24;
    this.dashTimer = 0.19;
    this.dashCooldown = 0.65;
    this.invulnUntil = Math.max(this.invulnUntil, Date.now() + 260);
    soundEngine.playDash();
    this.spawnBurst(this.px, this.py + 8, '#e7d5b5', 8);
  }

  private triggerSwing(autoTargetNearest: boolean): void {
    if (this.swingCooldown > 0 || this.isSpectating) return;

    const pvpActive = this.mode === 'multiplayer' && this.match?.phase === 'active';

    if (autoTargetNearest) {
      // Face nearest rival player (in PvP), enemy, or resource node within range
      let bestDist = pvpActive ? 112 : 98;
      let targetX: number | null = null;
      let targetY: number | null = null;

      if (pvpActive) {
        for (const rp of this.remotePlayers.values()) {
          if (rp.id === this.localPlayerId || !rp.alive) continue;
          const d = Math.hypot(rp.x - this.px, rp.y - this.py);
          if (d < bestDist) {
            bestDist = d;
            targetX = rp.x;
            targetY = rp.y;
          }
        }
      }

      if (targetX === null) {
        bestDist = 98;
        for (const e of this.enemies.values()) {
          const d = Math.hypot(e.x - this.px, e.y - this.py);
          if (d < bestDist) {
            bestDist = d;
            targetX = e.x;
            targetY = e.y;
          }
        }
      }
      if (targetX === null) {
        for (const n of this.nodes.values()) {
          if (n.respawnAt > 0) continue;
          const d = Math.hypot(n.x - this.px, n.y - this.py);
          if (d < bestDist) {
            bestDist = d;
            targetX = n.x;
            targetY = n.y;
          }
        }
      }
      if (targetX !== null && targetY !== null) {
        this.facing = Math.atan2(targetY - this.py, targetX - this.px);
      }
    } else {
      const cursor = this.getCursorWorldPos();
      this.facing = Math.atan2(cursor.y - this.py, cursor.x - this.px);
    }

    this.swingTimer = 0.22;
    this.swingCooldown = this.gear.toolTier === 3 ? 0.26 : this.gear.toolTier === 2 ? 0.3 : 0.34;
    this.sendWs({ type: 'swing', facing: this.facing });

    const reach = this.gear.toolTier === 3 ? 76 : this.gear.toolTier === 2 ? 66 : 60;
    const hitCenterX = this.px + Math.cos(this.facing) * 34;
    const hitCenterY = this.py + Math.sin(this.facing) * 34;
    const meleeDamage = this.gear.toolTier === 3 ? 36 : this.gear.toolTier === 2 ? 24 : 14;
    const pvpDamage = this.gear.toolTier === 3 ? 34 : this.gear.toolTier === 2 ? 24 : 16;
    const harvestPower = this.gear.toolTier === 3 ? 45 : this.gear.toolTier === 2 ? 28 : 16;

    let hitSomething = false;

    // 0. PvP Battle Royale: Strike Rival Survivors & Rival Structures!
    if (pvpActive) {
      for (const rp of this.remotePlayers.values()) {
        if (rp.id === this.localPlayerId || !rp.alive) continue;
        const disp = this.remoteDisplayPos.get(rp.id);
        const rx = disp?.x ?? rp.x;
        const ry = disp?.y ?? rp.y;
        const dist = Math.hypot(rx - hitCenterX, ry - hitCenterY);
        if (dist <= reach * 0.72 + 18) {
          hitSomething = true;
          const ang = Math.atan2(ry - this.py, rx - this.px);
          const knockX = Math.cos(ang) * 210;
          const knockY = Math.sin(ang) * 210;
          soundEngine.playHitEnemy();
          this.spawnBurst(rx, ry, '#fb7185', 11);
          this.addFloatingText(rx, ry - 26, `-${pvpDamage}`, '#fde047', 1.15);
          this.shakeMag = Math.max(this.shakeMag, 5.2);
          this.sendWs({
            type: 'hit_player',
            targetId: rp.id,
            damage: pvpDamage,
            knockX,
            knockY,
          });
        }
      }

      if (!hitSomething) {
        for (const s of this.structures.values()) {
          if (s.ownerId === this.localPlayerId) continue;
          const dist = Math.hypot(s.x - hitCenterX, s.y - hitCenterY);
          if (dist <= reach * 0.68 + s.radius) {
            hitSomething = true;
            soundEngine.playChop(true);
            this.spawnBurst(s.x, s.y - 6, '#e2a76f', 8);
            this.addFloatingText(s.x, s.y - 24, `-${pvpDamage}`, '#fca5a5', 1.0);
            this.sendWs({
              type: 'hit_structure',
              structureId: s.id,
              damage: pvpDamage,
            });
            break;
          }
        }
      }
    }

    // 1. Strike enemies in arc
    for (const enemy of Array.from(this.enemies.values())) {
      const dist = Math.hypot(enemy.x - hitCenterX, enemy.y - hitCenterY);
      if (dist <= reach * 0.68 + enemy.radius) {
        hitSomething = true;
        const ang = Math.atan2(enemy.y - this.py, enemy.x - this.px);
        const kbResist =
          enemy.kind === 'dakat_queen' || enemy.kind === 'guardian'
            ? 0.32
            : enemy.kind === 'dakat' || enemy.kind === 'boar'
              ? 0.58
              : 0.85;
        const knockX = Math.cos(ang) * 195 * kbResist;
        const knockY = Math.sin(ang) * 195 * kbResist;
        soundEngine.playHitEnemy();
        this.spawnBurst(enemy.x, enemy.y, '#fda4af', 9);
        this.addFloatingText(enemy.x, enemy.y - 24, `-${meleeDamage}`, '#fff1f2', 1.05);
        this.shakeMag = Math.max(this.shakeMag, 4.5);

        if (this.mode === 'multiplayer' && this.transportMode !== 'firebase') {
          this.sendWs({
            type: 'hit_enemy',
            enemyId: enemy.id,
            damage: meleeDamage,
            knockX,
            knockY,
          });
        } else {
          enemy.hp -= meleeDamage;
          enemy.hitFlashUntil = Date.now() + 140;
          enemy.vx += knockX;
          enemy.vy += knockY;
          if (enemy.hp <= 0) {
            this.hitstopTimer = 0.04;
            this.shakeMag = Math.max(this.shakeMag, 7);
            this.enemies.delete(enemy.id);
            this.stats.enemiesDefeated += 1;
            this.spawnBurst(enemy.x, enemy.y, '#fb7185', 18);
            this.grantLocalEnemyLoot(enemy);
            this.pushHudSnapshot(true);
          }
        }
      }
    }

    // 2. Harvest resource nodes in arc
    for (const node of this.nodes.values()) {
      if (node.respawnAt > 0) continue;
      const dist = Math.hypot(node.x - hitCenterX, node.y - hitCenterY);
      if (dist <= reach * 0.65 + node.radius) {
        hitSomething = true;
        const isStone = node.kind === 'stone_rock' || node.kind === 'iron_vein' || node.kind === 'crystal_spire';
        if (isStone) soundEngine.playMine();
        else soundEngine.playChop(this.gear.toolTier > 1);

        const chipColor =
          node.kind === 'crystal_spire'
            ? '#c084fc'
            : node.kind === 'berry_bush'
              ? '#ff4d6d'
              : isStone
                ? '#cbd5e1'
                : '#b47c44';
        this.spawnBurst(node.x, node.y - 8, chipColor, 7);
        this.shakeMag = Math.max(this.shakeMag, 2.8);

        if (this.mode === 'multiplayer' && this.transportMode !== 'firebase') {
          this.sendWs({
            type: 'hit_node',
            nodeId: node.id,
            damage: harvestPower,
          });
        } else {
          node.hp = Math.max(0, node.hp - harvestPower);
          if (node.hp <= 0) {
            this.hitstopTimer = 0.032;
            node.respawnAt = Date.now() + 45000;
            this.spawnBurst(node.x, node.y - 10, chipColor, 15);
            this.grantLocalNodeLoot(node);
            this.pushHudSnapshot(true);
          }
        }
        // Only harvest 1 node per swing unless Rune Blade (cleaves up to 2!)
        if (this.gear.toolTier < 3) break;
      }
    }

    if (!hitSomething) {
      soundEngine.playSwing();
    }
  }

  private grantLocalNodeLoot(node: ResourceNode): void {
    const map: Record<
      ResourceNode['kind'],
      [ResourceKey, number, ResourceKey?, number?]
    > = {
      palm_tree: ['wood', 4, 'food', 1],
      jungle_tree: ['wood', 6],
      berry_bush: ['food', 4],
      stone_rock: ['stone', 4],
      iron_vein: ['iron', 3, 'stone', 2],
      crystal_spire: ['crystal', 2, 'stone', 2],
      wreck_crate: ['wood', 4, 'iron', 2],
    };
    const [r1, a1, r2, a2] = map[node.kind];
    this.grantResource(r1, a1, node.x, node.y - 12);
    this.stats.resourcesGathered += a1;
    if (r2 && a2) {
      this.grantResource(r2, a2, node.x, node.y - 30);
      this.stats.resourcesGathered += a2;
    }
  }

  private grantLocalEnemyLoot(enemy: EnemyEntity): void {
    const lootMap: Record<EnemyEntity['kind'], Partial<Record<ResourceKey, number>>> = {
      crab: { food: 3, gold: 12 },
      boar: { food: 5, wood: 2, gold: 18 },
      stalker: { crystal: 2, gold: 28 },
      guardian: { stone: 6, iron: 3, crystal: 2, gold: 45 },
      dakat: { gold: 38, iron: 3, food: 3, wood: 4 },
      dakat_queen: { gold: 180, crystal: 6, iron: 6, food: 6 },
    };
    let offset = 0;
    for (const [k, v] of Object.entries(lootMap[enemy.kind])) {
      if (!v) continue;
      this.grantResource(k as ResourceKey, v, enemy.x, enemy.y - offset);
      offset += 18;
    }
    if (this.mode === 'solo') {
      if (this.companion?.rescued) {
        this.addCompanionBondXp(enemy.kind === 'dakat_queen' ? 40 : 8);
      }
      if (this.storyStep >= 8 && this.bountyIndex % 4 === 0) {
        this.advanceEndgameBounty(1);
      }
      if (enemy.kind === 'dakat_queen') {
        this.handleQueenBossDefeated();
      }
      this.evaluateStoryProgress(true);
    }
  }

  private grantResource(key: ResourceKey, amount: number, x: number, y: number): void {
    this.inventory[key] += amount;
    const colors: Record<ResourceKey, string> = {
      wood: '#e2a76f',
      stone: '#cbd5e1',
      food: '#4ade80',
      iron: '#f5b878',
      crystal: '#d8b4fe',
      gold: '#fde047',
    };
    const label = key.charAt(0).toUpperCase() + key.slice(1);
    this.addFloatingText(x, y, `+${amount} ${label}`, colors[key]);
  }

  private update(dt: number, now: number): void {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    // Spectator Mode Update (when eliminated in Multiplayer Battle Royale)
    if (this.isSpectating && this.mode === 'multiplayer') {
      this.shakeMag = Math.max(0, this.shakeMag - dt * 22);
      this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 2.4);
      for (const rp of this.remotePlayers.values()) {
        if (rp.id === this.localPlayerId) continue;
        const cur = this.remoteDisplayPos.get(rp.id) ?? { x: rp.x, y: rp.y, facing: rp.facing };
        const lerp = 1 - Math.exp(-12 * dt);
        cur.x += (rp.x - cur.x) * lerp;
        cur.y += (rp.y - cur.y) * lerp;
        cur.facing = rp.facing;
        this.remoteDisplayPos.set(rp.id, cur);
      }

      // Smoothly track living spectated survivor
      let target = this.spectateTargetId ? this.remotePlayers.get(this.spectateTargetId) : undefined;
      if (!target || !target.alive) {
        const aliveList = Array.from(this.remotePlayers.values()).filter(
          (p) => p.alive && p.id !== this.localPlayerId
        );
        target = aliveList[0];
        this.spectateTargetId = target?.id ?? null;
      }
      if (target) {
        const disp = this.remoteDisplayPos.get(target.id);
        const tx = disp?.x ?? target.x;
        const ty = disp?.y ?? target.y;
        const camLerp = 1 - Math.exp(-7 * dt);
        this.cameraX += (tx - this.cameraX) * camLerp;
        this.cameraY += (ty - this.cameraY) * camLerp;
      }
      const baseZ = this.getBaseZoom();
      this.cameraZoom += (baseZ - this.cameraZoom) * (1 - Math.exp(-5 * dt));

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
        else {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 0.94;
          p.vy *= 0.94;
        }
      }
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ft = this.floatingTexts[i];
        ft.life -= dt;
        if (ft.life <= 0) this.floatingTexts.splice(i, 1);
        else ft.y += ft.vy * dt;
      }
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const pr = this.projectiles[i];
        pr.progress += dt * 4.8;
        if (pr.progress >= 1) this.projectiles.splice(i, 1);
      }
      this.pings = this.pings.filter((p) => now - p.createdAt < 6500);
      if (now - this.lastHudPushAt > 120) {
        this.lastHudPushAt = now;
        this.pushHudSnapshot(false);
      }
      return;
    }

    // Hold-click or Hold-touch continuous harvesting & fighting
    if (this.mouseDown && !this.buildModeKind && this.swingCooldown <= 0) {
      this.triggerSwing(false);
    } else if (this.touchAttackHeld && !this.buildModeKind && this.swingCooldown <= 0) {
      this.triggerSwing(true);
    }

    this.swingTimer = Math.max(0, this.swingTimer - dt);
    this.swingCooldown = Math.max(0, this.swingCooldown - dt);
    this.dashTimer = Math.max(0, this.dashTimer - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.shakeMag = Math.max(0, this.shakeMag - dt * 22);
    this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 2.4);

    // 1. Player Movement (Keyboard WASD/Arrows + Android Virtual Touch Joystick!)
    let ix = 0;
    let iy = 0;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) iy -= 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) iy += 1;
    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) ix -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) ix += 1;

    if (ix === 0 && iy === 0 && Math.hypot(this.touchMoveX, this.touchMoveY) > 0.08) {
      ix = this.touchMoveX;
      iy = this.touchMoveY;
    }

    // Moving or clicking smoothly stands you up from bonfire or exits house
    if ((Math.abs(ix) > 0.12 || Math.abs(iy) > 0.12) && this.activity !== 'active') {
      this.exitActivity();
    }

    if (this.activity === 'active') {
      const mag = Math.hypot(ix, iy);
      if (mag > 0.01) {
        const clampedMag = Math.min(1, mag);
        ix = (ix / mag) * clampedMag;
        iy = (iy / mag) * clampedMag;
        if (this.swingTimer <= 0) {
          this.facing = Math.atan2(iy, ix);
        }
        this.walkCycle += dt * (this.dashTimer > 0 ? 2.4 : 1.15) * clampedMag;
      }

      const elev = getIslandElevation(this.px, this.py, this.seed);
      const inWater = elev < 0.39;
      const baseSpeed = this.gear.hasBackpack ? 245 : 206;
      const speed =
        (this.dashTimer > 0 ? baseSpeed * 2.15 : baseSpeed) * (inWater ? 0.72 : 1);

      const targetVx = ix * speed;
      const targetVy = iy * speed;
      const accel = 1 - Math.exp(-16 * dt);
      this.pvx += (targetVx - this.pvx) * accel;
      this.pvy += (targetVy - this.pvy) * accel;

      // Water splash particles while wading
      if (inWater && Math.hypot(this.pvx, this.pvy) > 40 && Math.random() < 0.25) {
        this.particles.push({
          x: this.px + (Math.random() - 0.5) * 14,
          y: this.py + 10,
          vx: (Math.random() - 0.5) * 35,
          vy: (Math.random() - 0.5) * 35,
          life: 0.35,
          maxLife: 0.35,
          size: 3.5,
          color: '#e0f7ff',
        });
      }

      const tryMove = (nx: number, ny: number): boolean => {
        if (!isWalkableLand(nx, ny, this.seed)) return false;
        for (const n of this.nodes.values()) {
          if (n.respawnAt > 0 || n.kind === 'berry_bush') continue;
          if (Math.hypot(nx - n.x, ny - n.y) < n.radius + 9) return false;
        }
        for (const s of this.structures.values()) {
          if (s.kind === 'farm' || s.kind === 'campfire') continue;
          if (Math.hypot(nx - s.x, ny - s.y) < s.radius + 8) return false;
        }
        return true;
      };

      const nextX = this.px + this.pvx * dt;
      const nextY = this.py + this.pvy * dt;
      if (tryMove(nextX, this.py)) this.px = nextX;
      if (tryMove(this.px, nextY)) this.py = nextY;
    } else {
      // Ensure structure still exists while sitting/resting
      if (!this.activityTargetId || !this.structures.has(this.activityTargetId)) {
        this.exitActivity();
      } else if (this.activity === 'sitting_fire') {
        this.fireCrackleTimer -= dt;
        if (this.fireCrackleTimer <= 0) {
          this.fireCrackleTimer = 0.65 + Math.random() * 1.1;
          soundEngine.playFireCrackle();
        }
        // Cozy recovery behind the bonfire (now meaningfully needed!)
        this.hp = Math.min(this.maxHp, this.hp + 5.2 * dt);
        this.stamina = Math.min(this.maxStamina, this.stamina + 26 * dt);
      } else if (this.activity === 'resting_house') {
        this.hp = Math.min(this.maxHp, this.hp + 10.5 * dt);
        this.stamina = Math.min(this.maxStamina, this.stamina + 32 * dt);
        const house = this.structures.get(this.activityTargetId);
        if (house && Math.random() < 0.14) {
          this.particles.push({
            x: house.x + 20 + (Math.random() - 0.5) * 6,
            y: house.y - 46,
            vx: 8 + Math.random() * 8,
            vy: -24 - Math.random() * 14,
            life: 1.1,
            maxLife: 1.1,
            size: 6,
            color: 'rgba(226, 232, 240, 0.55)',
          });
        }
      }
    }

    // Smooth camera follow + responsive mobile baseZoom + cozy zoom when sitting/resting!
    const baseZ = this.getBaseZoom();
    const targetZoom = this.activity === 'active' ? baseZ : baseZ * 1.24;
    this.cameraZoom += (targetZoom - this.cameraZoom) * (1 - Math.exp(-5 * dt));

    const camLerp = 1 - Math.exp(-9 * dt);
    const camTargetY = this.activity === 'sitting_fire' ? this.py + 12 : this.py;
    this.cameraX += (this.px - this.cameraX) * camLerp;
    this.cameraY += (camTargetY - this.cameraY) * camLerp;
    const halfW = this.viewportW / (2 * this.cameraZoom);
    const halfH = this.viewportH / (2 * this.cameraZoom);
    this.cameraX = Math.max(halfW, Math.min(WORLD_SIZE - halfW, this.cameraX));
    this.cameraY = Math.max(halfH, Math.min(WORLD_SIZE - halfH, this.cameraY));

    // Stamina regen
    this.stamina = Math.min(this.maxStamina, this.stamina + 22 * dt);

    // 2. Landmark Discovery check
    for (const lm of LANDMARKS) {
      if (!this.discoveredLandmarks.has(lm.id)) {
        if (Math.hypot(this.px - lm.x, this.py - lm.y) < lm.radius * 0.85) {
          this.discoveredLandmarks.add(lm.id);
          this.inventory.gold += 35;
          soundEngine.playDiscovery();
          this.pushToast(`Discovered ${lm.name}!`, `${lm.subtitle} · +35 Gold`, lm.accentColor);
          this.pushHudSnapshot(true);
        }
      }
    }

    // 3. Survival vitals (meaningful hunger, freezing nights, tropical storms, volcanic heat)
    const { sheltered, nearFire } = this.getShelterStatus();
    const isNightNow = getNightFactor(this.timeOfDay) > 0.62;
    const curBiome = getBiomeAt(this.px, this.py, this.seed);
    const hungerDrain =
      this.activity === 'resting_house'
        ? 0.25
        : this.activity === 'sitting_fire'
          ? 0.42
          : sheltered
            ? 0.9
            : 1.45;
    this.hunger = Math.max(0, this.hunger - hungerDrain * dt);

    // Passive standing near shelter only gives gentle warmth; Sit at Bonfire or Rest in Cabin for real healing!
    if ((nearFire || sheltered) && this.activity === 'active') {
      this.hp = Math.min(this.maxHp, this.hp + (sheltered ? 1.1 : 0.7) * dt);
    }
    if (this.hunger <= 0 && this.activity !== 'resting_house') {
      this.hp = Math.max(0, this.hp - 6.5 * dt);
      if (now - this.lastHazardWarnAt > 7500) {
        this.lastHazardWarnAt = now;
        this.addFloatingText(this.px, this.py - 30, 'STARVING!', '#fb7185', 1.15);
      }
    }
    // Freezing Night / Frostbloom Isle chill drains HP unless near Campfire, sheltered, or carrying Lantern!
    const frostChill =
      this.mode === 'solo' &&
      this.activity === 'active' &&
      !sheltered &&
      !nearFire &&
      !this.gear.hasLantern &&
      (isNightNow || (this.currentIslandIndex === 2 && getNightFactor(this.timeOfDay) > 0.25));
    if (frostChill) {
      const chillRate = this.currentIslandIndex === 2 ? 3.8 : 2.3;
      this.hp = Math.max(0, this.hp - chillRate * dt);
      if (now - this.lastHazardWarnAt > 8500) {
        this.lastHazardWarnAt = now;
        this.addFloatingText(this.px, this.py - 32, 'FREEZING! Find Fire', '#7dd3fc', 1.1);
      }
    }
    // Obsidian Caldera volcanic scorch hazard
    if (this.mode === 'solo' && curBiome === 'volcano' && this.activity === 'active' && !sheltered) {
      this.hp = Math.max(0, this.hp - 3.6 * dt);
      if (now - this.lastHazardWarnAt > 6500) {
        this.lastHazardWarnAt = now;
        this.addFloatingText(this.px, this.py - 32, 'VOLCANIC HEAT!', '#fb923c', 1.1);
      }
    }
    // Fierce Tropical Storm & Lightning Strikes
    if (this.weather === 'storm' && !sheltered && !nearFire && this.activity === 'active') {
      this.hp = Math.max(0, this.hp - 4.8 * dt);
      if (Math.random() < 0.0085) {
        this.lightningAlpha = 0.65;
        this.shakeMag = Math.max(this.shakeMag, 8.5);
        if (now >= this.invulnUntil) {
          this.hp = Math.max(0, this.hp - 16);
          this.invulnUntil = now + 550;
          this.hitFlashUntil = now + 200;
          soundEngine.playHurt();
          this.spawnBurst(this.px, this.py, '#7dd3fc', 16);
          this.addFloatingText(this.px, this.py - 34, '-16 LIGHTNING!', '#38bdf8', 1.25);
          this.pushHudSnapshot(true);
        }
      }
    }

    // Ambient campfire embers & curling realistic woodsmoke
    for (const s of this.structures.values()) {
      if (s.kind === 'campfire') {
        if (Math.random() < 0.16) {
          this.particles.push({
            x: s.x + (Math.random() - 0.5) * 14,
            y: s.y - 10,
            vx: (Math.random() - 0.5) * 18,
            vy: -32 - Math.random() * 25,
            life: 0.72,
            maxLife: 0.72,
            size: 3.2,
            color: Math.random() < 0.5 ? '#fde047' : '#f97316',
          });
        }
        if (Math.random() < 0.06) {
          this.particles.push({
            x: s.x + (Math.random() - 0.5) * 8,
            y: s.y - 22,
            vx: 6 + (Math.random() - 0.5) * 10,
            vy: -20 - Math.random() * 14,
            life: 1.0,
            maxLife: 1.0,
            size: 6,
            color: 'rgba(203, 213, 225, 0.35)',
          });
        }
      }
    }

    // 4. World simulation tick (day/night, weather, respawns, farms, watchtowers, enemies)
    if (this.mode === 'solo' || this.transportMode === 'firebase') {
      this.updateSoloWorld(dt, now);
    }
    if (this.mode === 'multiplayer') {
      for (const rp of this.remotePlayers.values()) {
        if (rp.id === this.localPlayerId) continue;
        const cur = this.remoteDisplayPos.get(rp.id) ?? { x: rp.x, y: rp.y, facing: rp.facing };
        const lerp = 1 - Math.exp(-10 * dt);
        cur.x += (rp.x - cur.x) * lerp;
        cur.y += (rp.y - cur.y) * lerp;
        cur.facing = rp.facing;
        this.remoteDisplayPos.set(rp.id, cur);
      }
    }

    // 5. Enemy contact damage against local player (safe when resting inside created House!)
    if (now >= this.invulnUntil && this.activity !== 'resting_house') {
      const islandDmgScale =
        this.mode === 'solo'
          ? this.currentIslandIndex === 0
            ? 1.0
            : this.currentIslandIndex === 1
              ? 1.22
              : this.currentIslandIndex === 2
                ? 1.45
                : 1.7
          : 1.0;
      const nightBonus = isNightNow ? 1.2 : 1.0;

      for (const enemy of this.enemies.values()) {
        const d = Math.hypot(enemy.x - this.px, enemy.y - this.py);
        if (d < enemy.radius + 18 && (enemy.state === 'attack' || enemy.state === 'chase' || enemy.state === 'windup')) {
          if (this.activity === 'sitting_fire') this.exitActivity();
          const baseDmg =
            enemy.kind === 'dakat_queen'
              ? 34
              : enemy.kind === 'guardian'
                ? 28
                : enemy.kind === 'dakat'
                  ? 24
                  : enemy.kind === 'stalker'
                    ? 22
                    : enemy.kind === 'boar'
                      ? 18
                      : 12;
          const dmg = Math.round(baseDmg * islandDmgScale * nightBonus);
          this.hp = Math.max(0, this.hp - dmg);
          this.invulnUntil = now + 520;
          this.hitFlashUntil = now + 200;
          this.shakeMag = Math.max(this.shakeMag, 9);
          soundEngine.playHurt();
          this.addFloatingText(this.px, this.py - 28, `-${dmg}`, '#fb7185', 1.2);
          this.spawnBurst(this.px, this.py, '#fb7185', 12);
          const ang = Math.atan2(this.py - enemy.y, this.px - enemy.x);
          this.pvx += Math.cos(ang) * 260;
          this.pvy += Math.sin(ang) * 260;
          this.pushHudSnapshot(true);
          break;
        }
      }
    }

    // Death check
    if (this.hp <= 0 && !this.isDead) {
      if (this.mode === 'multiplayer') {
        if (this.match?.phase === 'active') {
          this.isDead = true;
          this.isSpectating = true;
          this.heldKeys.clear();
          this.mouseDown = false;
          this.touchAttackHeld = false;
          this.sendWs({ type: 'report_death', cause: this.hunger <= 0 ? 'Starvation' : 'Island Wildlife' });
          this.pushHudSnapshot(true);
          return;
        } else {
          // Warmup lobby: auto-heal back up so players stay ready
          this.hp = this.maxHp;
          this.hunger = 80;
        }
      } else {
        this.isDead = true;
        this.heldKeys.clear();
        this.mouseDown = false;
        this.callbacks.onGameOver();
        this.pushHudSnapshot(true);
        return;
      }
    }

    // 6. Update particles, floating texts, projectiles, pings
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const spd = pr.speed ?? 4.8;
      pr.progress += dt * spd;
      if (pr.hostile && this.activity !== 'resting_house' && !this.isDead && !this.isSpectating) {
        const curX = pr.fromX + (pr.toX - pr.fromX) * Math.min(1, pr.progress);
        const curY = pr.fromY + (pr.toY - pr.fromY) * Math.min(1, pr.progress);
        if (Math.hypot(curX - this.px, curY - this.py) < 22 && now >= this.invulnUntil) {
          if (this.activity === 'sitting_fire') this.exitActivity();
          const dmg = pr.damage ?? 18;
          this.hp = Math.max(0, this.hp - dmg);
          this.invulnUntil = now + 480;
          this.hitFlashUntil = now + 190;
          this.shakeMag = Math.max(this.shakeMag, 7.5);
          soundEngine.playHurt();
          this.spawnBurst(this.px, this.py, pr.color, 12);
          this.addFloatingText(this.px, this.py - 30, `-${dmg}${pr.label ? ` ${pr.label}` : ''}`, '#fb7185', 1.15);
          this.pushHudSnapshot(true);
          this.projectiles.splice(i, 1);
          continue;
        }
      }
      if (pr.progress >= 1) {
        this.spawnBurst(pr.toX, pr.toY, pr.color, 6);
        this.projectiles.splice(i, 1);
      }
    }

    this.pings = this.pings.filter((p) => now - p.createdAt < 6500);

    // 7. Network position sync (~16Hz) in multiplayer
    if (this.mode === 'multiplayer' && now - this.lastNetSyncAt > 62) {
      this.lastNetSyncAt = now;
      this.sendWs({
        type: 'move',
        x: Math.round(this.px * 10) / 10,
        y: Math.round(this.py * 10) / 10,
        facing: Math.round(this.facing * 100) / 100,
        hp: Math.round(this.hp),
        maxHp: this.maxHp,
        toolTier: this.gear.toolTier,
        hasLantern: this.gear.hasLantern,
        activity: this.activity,
      });
    }

    // 8. Autosave Solo every 6 seconds
    if (this.mode === 'solo' && now - this.lastSaveAt > 6000) {
      this.lastSaveAt = now;
      this.saveSoloProgress();
    }

    // 9. Throttled HUD snapshot push (~10Hz)
    if (now - this.lastHudPushAt > 100) {
      this.lastHudPushAt = now;
      this.pushHudSnapshot(false);
    }
  }

  private updateSoloWorld(dt: number, now: number): void {
    // Day/night (~150s per day; fast-forwards cleanly at 14x speed when sleeping through night in your cabin!)
    const timeRate = this.sleepingToDawn ? 14 : 1;
    this.timeOfDay += (dt * timeRate) / 150;
    if (this.timeOfDay >= 1) {
      this.timeOfDay -= 1;
      this.dayNumber += 1;
      this.pushToast(`Day ${this.dayNumber} Dawn`, 'The island awakens under golden light.', '#f5b841');
    }
    if (this.sleepingToDawn && this.timeOfDay >= 0.29 && this.timeOfDay <= 0.45) {
      this.sleepingToDawn = false;
      this.hp = this.maxHp;
      this.stamina = this.maxStamina;
      soundEngine.playDiscovery();
      this.exitActivity();
      this.pushToast(`Good Morning · Day ${this.dayNumber}`, 'You slept soundly in your cabin and woke fully rested!', '#fde047');
    }

    const isNight = getNightFactor(this.timeOfDay) > 0.6;

    // Weather transitions
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      if (this.weather === 'clear') {
        this.weather = Math.random() < 0.55 ? 'rain' : 'storm';
        this.weatherTimer = 28 + Math.random() * 18;
        if (this.weather === 'storm') {
          this.pushToast('Tropical Storm Approaching!', 'Take shelter near a Cabin or Campfire.', '#38bdf8');
        }
      } else {
        this.weather = 'clear';
        this.weatherTimer = 68 + Math.random() * 40;
      }
    }

    // Respawn nodes
    for (const node of this.nodes.values()) {
      if (node.respawnAt > 0 && now >= node.respawnAt) {
        node.hp = node.maxHp;
        node.respawnAt = 0;
      }
    }

    // Farms & Watchtowers
    for (const s of this.structures.values()) {
      if (s.kind === 'farm') {
        const interval = s.level === 1 ? 16000 : s.level === 2 ? 11000 : 7500;
        const maxReady = s.level * 3;
        const cur = s.readyFood ?? 0;
        if (cur < maxReady && now - (s.lastActionAt ?? 0) >= interval) {
          s.readyFood = cur + 1;
          s.lastActionAt = now;
        }
      } else if (s.kind === 'watchtower') {
        const cooldown = s.level === 1 ? 1750 : s.level === 2 ? 1250 : 900;
        const range = s.level === 1 ? 250 : s.level === 2 ? 310 : 370;
        const dmg = s.level === 1 ? 14 : s.level === 2 ? 22 : 34;
        if (now - (s.lastActionAt ?? 0) >= cooldown) {
          let nearest: EnemyEntity | null = null;
          let bestDist = range;
          for (const e of this.enemies.values()) {
            const d = Math.hypot(e.x - s.x, e.y - s.y);
            if (d < bestDist) {
              bestDist = d;
              nearest = e;
            }
          }
          if (nearest) {
            s.lastActionAt = now;
            nearest.hp -= dmg;
            nearest.hitFlashUntil = now + 140;
            this.projectiles.push({
              fromX: s.x,
              fromY: s.y - 24,
              toX: nearest.x,
              toY: nearest.y,
              progress: 0,
              color: s.level === 3 ? '#c084fc' : s.level === 2 ? '#38bdf8' : '#fde047',
            });
            soundEngine.playArrow();
            if (nearest.hp <= 0) {
              this.enemies.delete(nearest.id);
              this.stats.enemiesDefeated += 1;
              this.spawnBurst(nearest.x, nearest.y, '#fb7185', 14);
              this.grantLocalEnemyLoot(nearest);
            }
          }
        }
      }
    }

    // Night stalker spawn & fiercer periodic Island Dakat bandit raids!
    const hpScale =
      this.currentIslandIndex === 0
        ? 1.1
        : this.currentIslandIndex === 1
          ? 1.4
          : this.currentIslandIndex === 2
            ? 1.75
            : 2.15;
    const stalkers = Array.from(this.enemies.values()).filter((e) => e.kind === 'stalker').length;
    if (isNight && stalkers < 5 && Math.random() < 0.018 && !this.sleepingToDawn) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 310 + Math.random() * 140;
      const sx = this.px + Math.cos(ang) * dist;
      const sy = this.py + Math.sin(ang) * dist;
      if (isWalkableLand(sx, sy, this.seed)) {
        const id = `local_enemy_${this.nextLocalId++}`;
        const st = createEnemy(id, 'stalker', sx, sy, hpScale);
        st.homeX = this.px;
        st.homeY = this.py;
        this.enemies.set(id, st);
      }
    }

    this.dakatRaidTimer -= dt;
    const dakats = Array.from(this.enemies.values()).filter((e) => e.kind === 'dakat').length;
    if (this.dakatRaidTimer <= 0 && !this.sleepingToDawn) {
      this.dakatRaidTimer = Math.max(38, 62 - this.currentIslandIndex * 6) + Math.random() * 18;
      const maxDakats = 8 + this.currentIslandIndex * 2;
      if (dakats < maxDakats) {
        const raidCount = this.currentIslandIndex >= 2 ? 3 : 2;
        let spawned = 0;
        for (let i = 0; i < raidCount; i++) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 340 + Math.random() * 110;
          const sx = this.px + Math.cos(ang) * dist;
          const sy = this.py + Math.sin(ang) * dist;
          if (isBuildableLand(sx, sy, this.seed)) {
            const id = `local_dakat_${this.nextLocalId++}`;
            const dakat = createEnemy(id, 'dakat', sx, sy, hpScale);
            dakat.homeX = this.px;
            dakat.homeY = this.py;
            this.enemies.set(id, dakat);
            spawned++;
          }
        }
        if (spawned > 0) {
          soundEngine.playRaidHorn();
          this.pushToast(
            'Island Dakats Raiding!',
            `${spawned} armed raiders closing in — dodge their daggers or take cover!`,
            '#ef4444'
          );
        }
      }
    }

    // Enemy AI (faster, sharper lunges + ranged dagger/bolt attacks!)
    const islandDmgScale =
      this.currentIslandIndex === 0
        ? 1.0
        : this.currentIslandIndex === 1
          ? 1.22
          : this.currentIslandIndex === 2
            ? 1.45
            : 1.7;

    for (const enemy of this.enemies.values()) {
      enemy.stateTimer = Math.max(0, enemy.stateTimer - dt);
      const playerHiddenInHouse = this.activity === 'resting_house';
      const distToPlayer = playerHiddenInHouse
        ? 9999
        : Math.hypot(this.px - enemy.x, this.py - enemy.y);
      const aggroRange =
        enemy.kind === 'dakat_queen'
          ? 480
          : enemy.kind === 'stalker'
            ? 440
            : enemy.kind === 'dakat'
              ? 400
              : enemy.kind === 'guardian'
                ? 330
                : enemy.kind === 'boar'
                  ? 295
                  : 265;
      const baseSpd =
        enemy.kind === 'crab'
          ? 106
          : enemy.kind === 'boar'
            ? 144
            : enemy.kind === 'dakat_queen'
              ? 168
              : enemy.kind === 'dakat'
                ? 158
                : enemy.kind === 'stalker'
                  ? this.gear.hasLantern && distToPlayer < 190
                    ? 112
                    : 168
                  : 102;

      // Ranged Attacks for Dakats (throwing dagger), Guardians (rune shockbolt), & Queen Zara (3-way crimson barrage!)
      if (
        !playerHiddenInHouse &&
        distToPlayer > 105 &&
        distToPlayer < (enemy.kind === 'dakat_queen' ? 380 : 300) &&
        (enemy.kind === 'dakat' || enemy.kind === 'dakat_queen' || enemy.kind === 'guardian')
      ) {
        const nextReadyAt = this.enemyShotCooldowns.get(enemy.id) ?? 0;
        if (now >= nextReadyAt) {
          const cd =
            enemy.kind === 'dakat_queen'
              ? 2200
              : enemy.kind === 'guardian'
                ? 2800
                : 3100;
          this.enemyShotCooldowns.set(enemy.id, now + cd + Math.random() * 500);
          const aimAng = Math.atan2(this.py - enemy.y, this.px - enemy.x);
          enemy.facing = aimAng;
          soundEngine.playArrow();

          if (enemy.kind === 'dakat_queen') {
            // 3-way Crimson Fan Volley from Queen Zara!
            const fanAngles = [-0.24, 0, 0.24];
            for (const offset of fanAngles) {
              const a = aimAng + offset;
              this.projectiles.push({
                fromX: enemy.x,
                fromY: enemy.y - 10,
                toX: enemy.x + Math.cos(a) * 340,
                toY: enemy.y + Math.sin(a) * 340,
                progress: 0,
                color: '#f43f5e',
                hostile: true,
                damage: Math.round(24 * islandDmgScale),
                speed: 2.0,
                label: 'ZARA',
              });
            }
          } else {
            const projDist = Math.min(310, distToPlayer + 55);
            this.projectiles.push({
              fromX: enemy.x,
              fromY: enemy.y - 10,
              toX: enemy.x + Math.cos(aimAng) * projDist,
              toY: enemy.y + Math.sin(aimAng) * projDist,
              progress: 0,
              color: enemy.kind === 'guardian' ? '#c084fc' : '#ef4444',
              hostile: true,
              damage: Math.round((enemy.kind === 'guardian' ? 22 : 17) * islandDmgScale),
              speed: 2.15,
              label: enemy.kind === 'guardian' ? 'BOLT' : 'DAGGER',
            });
          }
        }
      }

      if (enemy.state === 'windup') {
        enemy.vx *= 0.85;
        enemy.vy *= 0.85;
        if (enemy.stateTimer <= 0) {
          enemy.state = 'attack';
          enemy.stateTimer = 0.3;
          const ang = Math.atan2(enemy.targetY - enemy.y, enemy.targetX - enemy.x);
          enemy.facing = ang;
          enemy.vx = Math.cos(ang) * baseSpd * 2.75;
          enemy.vy = Math.sin(ang) * baseSpd * 2.75;
        }
      } else if (enemy.state === 'attack') {
        if (enemy.stateTimer <= 0) {
          enemy.state = 'retreat';
          enemy.stateTimer = 0.34;
          enemy.vx *= 0.4;
          enemy.vy *= 0.4;
        }
      } else if (enemy.state === 'retreat') {
        enemy.vx *= 0.86;
        enemy.vy *= 0.86;
        if (enemy.stateTimer <= 0) enemy.state = 'idle';
      } else if (distToPlayer < aggroRange) {
        const ang = Math.atan2(this.py - enemy.y, this.px - enemy.x);
        enemy.facing = ang;
        if (distToPlayer < (enemy.kind === 'guardian' || enemy.kind === 'dakat_queen' ? 98 : 82)) {
          enemy.state = 'windup';
          enemy.stateTimer = enemy.kind === 'guardian' ? 0.38 : enemy.kind === 'dakat_queen' ? 0.25 : 0.3;
          enemy.targetX = this.px;
          enemy.targetY = this.py;
          enemy.vx = 0;
          enemy.vy = 0;
        } else {
          enemy.state = 'chase';
          enemy.vx = Math.cos(ang) * baseSpd;
          enemy.vy = Math.sin(ang) * baseSpd;
        }
      } else {
        const dHome = Math.hypot(enemy.homeX - enemy.x, enemy.homeY - enemy.y);
        if (dHome > 130) {
          const ang = Math.atan2(enemy.homeY - enemy.y, enemy.homeX - enemy.x);
          enemy.facing = ang;
          enemy.vx = Math.cos(ang) * baseSpd * 0.45;
          enemy.vy = Math.sin(ang) * baseSpd * 0.45;
        } else if (enemy.stateTimer <= 0) {
          const ang = Math.random() * Math.PI * 2;
          enemy.facing = ang;
          enemy.vx = Math.cos(ang) * baseSpd * 0.25;
          enemy.vy = Math.sin(ang) * baseSpd * 0.25;
          enemy.stateTimer = 1.6 + Math.random() * 2;
        }
      }

      const nx = enemy.x + enemy.vx * dt;
      const ny = enemy.y + enemy.vy * dt;
      let blocked = !isWalkableLand(nx, ny, this.seed);
      if (!blocked) {
        for (const s of this.structures.values()) {
          if (s.kind === 'farm') continue;
          if (Math.hypot(nx - s.x, ny - s.y) < s.radius + enemy.radius) {
            blocked = true;
            if (enemy.state === 'attack' || enemy.state === 'chase') {
              s.hp -= (enemy.kind === 'guardian' || enemy.kind === 'dakat_queen' ? 22 : 12) * dt;
              if (s.hp <= 0) {
                this.structures.delete(s.id);
                this.recomputeMaxStats();
                this.pushToast('Structure Destroyed!', 'Reinforce your camp with Walls & Watchtowers.', '#fb7185');
              }
            }
            break;
          }
        }
      }
      if (!blocked) {
        enemy.x = nx;
        enemy.y = ny;
      } else {
        enemy.vx *= -0.4;
        enemy.vy *= -0.4;
      }
    }

    // Companion Captain Maya AI (Solo mode)
    if (this.mode === 'solo' && this.companion) {
      this.updateCompanion(dt, now);
    }
  }

  private render(now: number): void {
    if (!this.terrainCanvas) return;
    const w = this.viewportW;
    const h = this.viewportH;
    const shakeX = this.shakeMag > 0.2 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const shakeY = this.shakeMag > 0.2 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;

    // Build interpolated remote players array
    const interpolatedRemotes: RemotePlayerState[] = [];
    for (const rp of this.remotePlayers.values()) {
      if (rp.id === this.localPlayerId) continue;
      const disp = this.remoteDisplayPos.get(rp.id);
      interpolatedRemotes.push(
        disp ? { ...rp, x: disp.x, y: disp.y, facing: disp.facing } : rp
      );
    }

    const interactPrompt = this.isSpectating ? null : this.computeInteractPrompt();
    const isPvpActive = this.mode === 'multiplayer' && this.match?.phase === 'active';
    const compassTarget = this.computeCompassTarget();

    renderGameWorld(this.ctx, w, h, this.terrainCanvas, {
      now,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      lightningAlpha: this.lightningAlpha,
      cameraX: this.cameraX,
      cameraY: this.cameraY,
      cameraZoom: this.cameraZoom,
      shakeX,
      shakeY,
      isPvpActive,
      isSpectating: this.isSpectating,
      islandIndex: this.currentIslandIndex,
      companion: this.mode === 'solo' ? this.companion : null,
      stormZone: this.mode === 'multiplayer' ? this.match?.zone ?? null : null,
      compassTarget,
      localPlayer: {
        id: this.localPlayerId,
        name: this.playerName,
        color: this.playerColor,
        avatarStyle: this.avatarStyle,
        x: this.px,
        y: this.py,
        facing: this.facing,
        hp: this.hp,
        maxHp: this.maxHp,
        toolTier: this.gear.toolTier,
        hasLantern: this.gear.hasLantern,
        walkCycle: this.walkCycle,
        swingProgress: this.swingTimer > 0 ? this.swingTimer / 0.22 : 0,
        dashTimer: this.dashTimer,
        hitFlashUntil: this.hitFlashUntil,
        activity: this.activity,
        activityTargetId: this.activityTargetId,
      },
      remotePlayers: interpolatedRemotes,
      nodes: Array.from(this.nodes.values()),
      chests: Array.from(this.chests.values()),
      structures: Array.from(this.structures.values()),
      enemies: Array.from(this.enemies.values()),
      particles: this.particles,
      floatingTexts: this.floatingTexts,
      projectiles: this.projectiles,
      pings: this.pings,
      buildGhost:
        !this.isSpectating && this.buildModeKind
          ? (() => {
              const g = this.getBuildGhostPos();
              return g ? { kind: this.buildModeKind, x: g.x, y: g.y, valid: g.valid } : null;
            })()
          : null,
      interactPrompt,
    });
  }

  private computeCompassTarget(): { x: number; y: number; label: string; color: string } | null {
    // Multiplayer Active PvP: Guide survivor back inside Safe Zone if outside
    if (this.mode === 'multiplayer' && this.match?.phase === 'active' && !this.isSpectating) {
      const z = this.match.zone;
      if (Math.hypot(this.px - z.centerX, this.py - z.centerY) > z.radius - 30) {
        return { x: z.centerX, y: z.centerY, label: 'SAFE ZONE', color: '#f43f5e' };
      }
      return null;
    }

    // Solo Mode: Always guide player toward their active Story Quest / Boss / Relic / Beacon!
    if (this.mode === 'solo') {
      // 1. Rescue Captain Maya first!
      if (this.companion && !this.companion.rescued) {
        return { x: this.companion.x, y: this.companion.y, label: 'RESCUE MAYA', color: '#fb7185' };
      }
      // 2. Guide to Dakat Queen Zara on Maps 2-4 when she is alive and quest targets her (or island mastered)
      const queen = Array.from(this.enemies.values()).find((e) => e.kind === 'dakat_queen');
      if (queen && (this.storyStep >= 5 || this.victoryAchieved)) {
        return {
          x: queen.x,
          y: queen.y,
          label: ISLAND_MAPS[this.currentIslandIndex]?.queenTitle.toUpperCase() ?? 'QUEEN ZARA',
          color: '#f43f5e',
        };
      }
      // 3. Guide to Ancient Relics / Sun Beacon on current island
      if (!this.victoryAchieved) {
        if (this.inventory.relics < 3) {
          let bestChest: TreasureChest | null = null;
          let bestDist = Infinity;
          for (const c of this.chests.values()) {
            if (c.opened || !c.hasRelic) continue;
            const d = Math.hypot(c.x - this.px, c.y - this.py);
            if (d < bestDist) {
              bestDist = d;
              bestChest = c;
            }
          }
          if (bestChest) {
            return { x: bestChest.x, y: bestChest.y, label: 'ANCIENT RELIC', color: '#38bdf8' };
          }
        } else {
          for (const s of this.structures.values()) {
            if (s.kind === 'beacon') {
              return { x: s.x, y: s.y, label: 'SUN BEACON', color: '#fde047' };
            }
          }
        }
      }
      // 4. After mastering an island, point to any unopened treasure chest or Queen boss
      if (queen) {
        return { x: queen.x, y: queen.y, label: 'QUEEN ZARA', color: '#f43f5e' };
      }
      for (const c of this.chests.values()) {
        if (!c.opened) {
          return { x: c.x, y: c.y, label: 'TREASURE', color: '#fde047' };
        }
      }
    }
    return null;
  }

  private computeInteractPrompt(): { x: number; y: number; label: string; sublabel?: string } | null {
    if (this.buildModeKind) return null;

    // Rescue Captain Maya prompt
    if (this.mode === 'solo' && this.companion && !this.companion.rescued) {
      if (Math.hypot(this.companion.x - this.px, this.companion.y - this.py) < 110) {
        return {
          x: this.companion.x,
          y: this.companion.y,
          label: '[E] Rescue Captain Maya!',
          sublabel: 'Recruit her as your loyal Archer & Navigator',
        };
      }
    }

    // Nearest unopened chest
    for (const c of this.chests.values()) {
      if (c.opened) continue;
      if (Math.hypot(c.x - this.px, c.y - this.py) < 78) {
        return {
          x: c.x,
          y: c.y,
          label: c.buried ? '[E] Dig Up Treasure' : '[E] Open Treasure Chest',
          sublabel: c.hasRelic ? 'Contains Ancient Relic' : undefined,
        };
      }
    }

    // Nearest ripe farm
    for (const s of this.structures.values()) {
      if (s.kind === 'farm' && s.readyFood && s.readyFood > 0) {
        if (Math.hypot(s.x - this.px, s.y - this.py) < 88) {
          return {
            x: s.x,
            y: s.y,
            label: `[E] Harvest +${s.readyFood} Berries`,
          };
        }
      }
    }

    // Nearest upgradable/repairable/cozy structure
    if (this.activity !== 'active') return null;

    const near = this.findNearestStructure(118);
    if (near) {
      const recipe = STRUCTURE_RECIPES[near.kind];
      const name = recipe.levelNames[near.level - 1];
      if (near.kind === 'campfire') {
        return {
          x: near.x,
          y: near.y,
          label: `[R] Sit Behind ${name}`,
          sublabel: near.level < 3 ? `[U] Upgrade to Lv ${near.level + 1}` : 'Warm up & roast food',
        };
      }
      if (near.kind === 'house') {
        return {
          x: near.x,
          y: near.y,
          label: `[R] Rest Inside ${name}`,
          sublabel: near.level < 3 ? `[U] Upgrade to Lv ${near.level + 1}` : 'Safe shelter & sleep till dawn',
        };
      }
      if (near.hp < near.maxHp) {
        return {
          x: near.x,
          y: near.y,
          label: `[E] Repair ${name} (2 Wood)`,
          sublabel: near.level < 3 ? `[U] Upgrade to Lv ${near.level + 1}` : undefined,
        };
      }
      if (near.level !== 3) {
        const nextIdx: 1 | 2 = near.level === 1 ? 1 : 2;
        const cost = recipe.costs[nextIdx];
        const costStr = Object.entries(cost)
          .map(([k, v]) => `${v} ${k}`)
          .join(' · ');
        return {
          x: near.x,
          y: near.y,
          label: `[U] Upgrade ${name} → Lv ${near.level + 1}`,
          sublabel: costStr,
        };
      }
    }

    return null;
  }

  private findNearestStructure(maxDist: number): Structure | null {
    let best: Structure | null = null;
    let bestDist = maxDist;
    for (const s of this.structures.values()) {
      const d = Math.hypot(s.x - this.px, s.y - this.py);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }

  private getShelterStatus(): { sheltered: boolean; nearFire: boolean } {
    let sheltered = false;
    let nearFire = false;
    for (const s of this.structures.values()) {
      const d = Math.hypot(s.x - this.px, s.y - this.py);
      if (s.kind === 'house' && d < 165 + s.level * 30) sheltered = true;
      if (s.kind === 'campfire' && d < 170 + s.level * 45) nearFire = true;
    }
    return { sheltered, nearFire };
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 120;
      const life = 0.32 + Math.random() * 0.34;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life,
        maxLife: life,
        size: 3 + Math.random() * 3.5,
        color,
      });
    }
  }

  private addFloatingText(
    x: number,
    y: number,
    text: string,
    color: string,
    scale = 1
  ): void {
    this.floatingTexts.push({
      x,
      y,
      vy: -36,
      text,
      color,
      life: 1.05,
      maxLife: 1.05,
      scale,
    });
  }

  private pushToast(title: string, detail: string | undefined, accent: string): void {
    this.callbacks.onToast({
      id: `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      detail,
      accent,
    });
  }

  private createCompanionState(
    x: number,
    y: number,
    rescued: boolean,
    bondLevel: number,
    bondXp: number
  ): CompanionState {
    return {
      name: 'Captain Maya',
      x,
      y,
      facing: Math.PI,
      hp: 140,
      maxHp: 140,
      rescued,
      bondLevel,
      bondXp,
      bondXpNext: bondLevel * 60,
      walkCycle: 0,
      sittingFire: false,
      restingHouse: false,
      speechText: rescued ? 'Ready for adventure!' : 'Help! Dakats trapped me!',
      speechUntil: Date.now() + 4500,
      lastShotAt: 0,
      lastHealAt: 0,
    };
  }

  private spawnMayaGuardDakats(): void {
    const guards = [
      { id: 'maya_guard_1', x: 1890, y: 2020 },
      { id: 'maya_guard_2', x: 1975, y: 2100 },
    ];
    for (const g of guards) {
      if (!this.enemies.has(g.id)) {
        this.enemies.set(g.id, createEnemy(g.id, 'dakat', g.x, g.y, 0.85));
      }
    }
  }

  private setMayaSpeech(text: string, durationMs = 4200): void {
    if (!this.companion) return;
    this.companion.speechText = text;
    this.companion.speechUntil = Date.now() + durationMs;
  }

  private rescueCompanionMaya(): void {
    if (!this.companion || this.companion.rescued) return;
    this.companion.rescued = true;
    this.companion.bondLevel = Math.max(1, this.companion.bondLevel);
    this.setMayaSpeech('You saved me! I’ll sail with you!', 5500);
    soundEngine.playDiscovery();
    this.spawnBurst(this.companion.x, this.companion.y, '#fb7185', 24);
    this.inventory.gold += 50;
    this.inventory.food += 6;
    this.evaluateStoryProgress(true);
    this.saveSoloProgress();
    this.pushHudSnapshot(true);

    this.callbacks.onStoryCard({
      id: `maya_rescued_${Date.now()}`,
      chapterLabel: 'Chapter I · Ally Found',
      title: 'Captain Maya Joins Your Voyage!',
      speakerName: 'Captain Maya',
      speakerRole: 'Island Navigator & Archer · Bond Lv 1',
      speakerPortrait: 'maya',
      body: '“Thank you! Dakat Queen Zara’s raiders ambushed my sloop and stole my archipelago charts. With my bow at your side, we’ll conquer Tidebreak Cove and sail across the Pink-Sand Blossom Atoll, Moonveil Isle, and beyond!”',
      rewardText: '+50 Gold · +6 Food · Maya now fights Dakats & heals you!',
      ctaLabel: 'Adventure Together!',
    });
  }

  public giftCompanion(): void {
    if (this.mode !== 'solo' || !this.companion || !this.companion.rescued || this.isDead || this.paused) {
      return;
    }
    const now = Date.now();
    if (now - this.lastGiftAt < 6000) {
      this.addFloatingText(this.companion.x, this.companion.y - 30, 'Still enjoying snack!', '#fbcfe8');
      return;
    }
    if (this.inventory.food < 2) {
      this.pushToast('Need 2 Food', 'Gather berries or coconuts to share a meal with Captain Maya!', '#fb7185');
      return;
    }
    this.lastGiftAt = now;
    this.inventory.food -= 2;
    this.hp = Math.min(this.maxHp, this.hp + 15);
    this.stamina = Math.min(this.maxStamina, this.stamina + 25);
    soundEngine.playEat();
    soundEngine.playRestChime();
    this.spawnBurst(this.companion.x, this.companion.y - 10, '#fb7185', 16);
    this.addFloatingText(this.px, this.py - 30, 'Maya’s Blessing! +15 HP', '#fbcfe8', 1.1);

    const lines = [
      'Best island berries ever! Stay strong!',
      'Thank you! My bow is sharper with you here.',
      'Let’s sit by the bonfire together tonight!',
      'Queen Zara won’t stand a chance against us!',
      'These islands feel like home with you.',
    ];
    this.setMayaSpeech(lines[Math.floor(Math.random() * lines.length)], 4600);
    this.addCompanionBondXp(35);
    this.evaluateStoryProgress(true);
    this.saveSoloProgress();
    this.pushHudSnapshot(true);
  }

  private addCompanionBondXp(amount: number): void {
    if (!this.companion || !this.companion.rescued) return;
    if (this.companion.bondLevel >= 5) {
      this.companion.bondXp = this.companion.bondXpNext;
      return;
    }
    this.companion.bondXp += amount;
    while (this.companion.bondXp >= this.companion.bondXpNext && this.companion.bondLevel < 5) {
      this.companion.bondXp -= this.companion.bondXpNext;
      this.companion.bondLevel += 1;
      this.companion.bondXpNext = this.companion.bondLevel * 60;
      soundEngine.playUpgrade();
      this.spawnBurst(this.companion.x, this.companion.y - 8, '#fde047', 24);
      this.addFloatingText(
        this.companion.x,
        this.companion.y - 36,
        `Maya Bond Lv ${this.companion.bondLevel}!`,
        '#fbcfe8',
        1.25
      );
      if (this.companion.bondLevel === 3) {
        this.pushToast(
          'Starlight Bow Awakened!',
          'Captain Maya’s Bond reached Lv 3 — her arrows now blaze with golden Starlight!',
          '#fb7185'
        );
      } else {
        this.pushToast(
          `Captain Maya Bond Lv ${this.companion.bondLevel}!`,
          'Stronger archer strikes & faster navigator healing!',
          '#fb7185'
        );
      }
    }
  }

  private updateCompanion(dt: number, now: number): void {
    const comp = this.companion;
    if (!comp) return;

    if (!comp.rescued) {
      comp.sittingFire = false;
      comp.restingHouse = false;
      comp.facing = Math.atan2(this.py - comp.y, this.px - comp.x);
      // Auto-rescue if player walks right up to her or clears both nearby Dakat guards
      const distPlayer = Math.hypot(this.px - comp.x, this.py - comp.y);
      const guardsAlive = this.enemies.has('maya_guard_1') || this.enemies.has('maya_guard_2');
      if (distPlayer < 64 || (distPlayer < 170 && !guardsAlive)) {
        this.rescueCompanionMaya();
      }
      return;
    }

    // Rest inside cabin with player
    if (this.activity === 'resting_house') {
      comp.restingHouse = true;
      comp.sittingFire = false;
      comp.x = this.px;
      comp.y = this.py;
      return;
    }
    comp.restingHouse = false;

    // Sit neatly beside the player on the bonfire log!
    if (this.activity === 'sitting_fire') {
      comp.sittingFire = true;
      const targetX = this.px + 22;
      const targetY = this.py;
      comp.x += (targetX - comp.x) * Math.min(1, dt * 8);
      comp.y += (targetY - comp.y) * Math.min(1, dt * 8);
      comp.facing = Math.PI / 2;
      return;
    }
    comp.sittingFire = false;

    // Smoothly follow behind player
    const desiredX = this.px - Math.cos(this.facing) * 44 + 14;
    const desiredY = this.py - Math.sin(this.facing) * 44 + 10;
    const dx = desiredX - comp.x;
    const dy = desiredY - comp.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 340) {
      // Catch up cleanly if player dashed across a ridge
      comp.x = this.px + 32;
      comp.y = this.py + 12;
    } else if (dist > 22) {
      const spd = Math.min(225, 115 + dist * 0.9);
      const nx = comp.x + (dx / dist) * spd * dt;
      const ny = comp.y + (dy / dist) * spd * dt;
      if (isWalkableLand(nx, ny, this.seed)) {
        comp.x = nx;
        comp.y = ny;
      } else {
        comp.x += (dx / dist) * spd * 0.5 * dt;
        comp.y += (dy / dist) * spd * 0.5 * dt;
      }
      comp.facing = Math.atan2(dy, dx);
      comp.walkCycle += dt * 1.15;
    }

    // Archer Combat AI: assists player without solo-clearing every fight
    const cooldownMs = Math.max(1250, 1950 - comp.bondLevel * 140);
    const range = comp.bondLevel >= 3 ? 275 : 230;
    if (now - comp.lastShotAt >= cooldownMs) {
      let nearest: EnemyEntity | null = null;
      let bestDist = range;
      for (const e of this.enemies.values()) {
        const d = Math.hypot(e.x - comp.x, e.y - comp.y);
        if (d < bestDist) {
          bestDist = d;
          nearest = e;
        }
      }
      if (nearest) {
        comp.lastShotAt = now;
        comp.facing = Math.atan2(nearest.y - comp.y, nearest.x - comp.x);
        const dmg = 10 + comp.bondLevel * 4;
        nearest.hp -= dmg;
        nearest.hitFlashUntil = now + 140;
        this.projectiles.push({
          fromX: comp.x,
          fromY: comp.y - 10,
          toX: nearest.x,
          toY: nearest.y,
          progress: 0,
          color: comp.bondLevel >= 3 ? '#fde047' : '#fb7185',
        });
        soundEngine.playArrow();
        if (Math.random() < 0.2) {
          this.setMayaSpeech(
            nearest.kind === 'dakat_queen' ? 'Watch out for Queen Zara!' : 'Take this!',
            2400
          );
        }
        if (nearest.hp <= 0) {
          this.enemies.delete(nearest.id);
          this.stats.enemiesDefeated += 1;
          this.spawnBurst(nearest.x, nearest.y, '#fb7185', 16);
          this.grantLocalEnemyLoot(nearest);
          this.pushHudSnapshot(true);
        }
      }
    }

    // Periodic Navigator Blossom Heal only when player is genuinely low HP
    if (this.hp < this.maxHp * 0.45 && now - comp.lastHealAt > 26000) {
      comp.lastHealAt = now;
      const healAmt = 10 + comp.bondLevel * 3;
      this.hp = Math.min(this.maxHp, this.hp + healAmt);
      this.spawnBurst(this.px, this.py - 8, '#f9a8d4', 12);
      this.addFloatingText(this.px, this.py - 32, `Maya Heal +${healAmt} HP`, '#fbcfe8');
      this.setMayaSpeech('Hold on! Patching you up!', 3600);
      soundEngine.playRestChime();
    }

    // Occasional friendly exploration commentary
    this.mayaAmbientTimer -= dt;
    if (this.mayaAmbientTimer <= 0) {
      this.mayaAmbientTimer = 28 + Math.random() * 20;
      if (now >= comp.speechUntil) {
        const islandLines = [
          `Look how vibrant ${ISLAND_MAPS[this.currentIslandIndex].name} is!`,
          'Follow the compass arrow — treasure awaits!',
          'Share 2 Food with me anytime for a Bond boost!',
          'Let’s rest at a Cabin or sit by the Bonfire soon.',
        ];
        this.setMayaSpeech(islandLines[Math.floor(Math.random() * islandLines.length)], 4000);
      }
    }
  }

  private handleQueenBossDefeated(): void {
    const def = ISLAND_MAPS[this.currentIslandIndex];
    this.queenDefeatedOnIslands.add(this.currentIslandIndex);
    if (this.currentIslandIndex + 1 < ISLAND_MAPS.length) {
      this.unlockedIslands.add(this.currentIslandIndex + 1);
    }
    if (this.storyStep >= 8 && this.bountyIndex % 4 === 2) {
      this.advanceEndgameBounty(1);
    }
    soundEngine.playTreasure();
    this.saveSoloProgress();

    const nextIsland = ISLAND_MAPS[this.currentIslandIndex + 1];
    this.callbacks.onStoryCard({
      id: `queen_defeated_${this.currentIslandIndex}_${Date.now()}`,
      chapterLabel: def.chapterTitle,
      title: `${def.queenTitle} Defeated!`,
      speakerName: def.queenTitle,
      speakerRole: 'Rival Pirate Sovereign',
      speakerPortrait: 'zara',
      body: nextIsland
        ? `“Impossible... you and Captain Maya broke my guard! Fine — take my royal chest. If you dare chase my flagship to ${nextIsland.name}, my armada will be waiting!”`
        : '“You bested my Crimson Citadel and claimed the crown of the archipelago... The seas are yours, Island Legend!”',
      rewardText: nextIsland
        ? `+180 Gold · +6 Crystal · Unlocked New Map: ${nextIsland.name}!`
        : '+180 Gold · +6 Crystal · Empress Zara Vanquished!',
      ctaLabel: nextIsland ? `Chart ${nextIsland.name}` : 'Celebrate Victory',
      unlockIslandIndex: nextIsland?.index,
    });
  }

  private advanceEndgameBounty(delta: number): void {
    const targets = [4, 2, 1, 1];
    const target = targets[this.bountyIndex % 4];
    this.bountyProgress += delta;
    if (this.bountyProgress >= target) {
      this.bountyProgress = 0;
      const completedIdx = this.bountyIndex % 4;
      this.bountyIndex += 1;
      const goldBonus = 85 + completedIdx * 35;
      this.inventory.gold += goldBonus;
      this.inventory.crystal += 3;
      this.addCompanionBondXp(30);
      soundEngine.playTreasure();
      this.pushToast(
        'Archipelago Contract Complete!',
        `+${goldBonus} Gold · +3 Crystal · Next contract auto-assigned!`,
        '#fde047'
      );
    }
  }

  private evaluateStoryProgress(notify: boolean): void {
    if (this.mode !== 'solo') return;
    let safety = 0;
    while (safety++ < 8 && this.storyStep < 8) {
      let done = false;
      const chestsOpenedHere = Array.from(this.chests.values()).filter((c) => c.opened).length;
      const hasBeacon = Array.from(this.structures.values()).some((s) => s.kind === 'beacon');

      if (this.storyStep === 0) {
        done = this.hasSatByFire;
      } else if (this.storyStep === 1) {
        done = Boolean(this.companion?.rescued);
      } else if (this.storyStep === 2) {
        done = this.hasRestedInCabin;
      } else if (this.storyStep === 3) {
        done = this.masteredIslands.has(0) || this.unlockedIslands.has(1);
      } else if (this.storyStep === 4) {
        done = this.currentIslandIndex >= 1 && (chestsOpenedHere >= 3 || this.masteredIslands.has(1));
      } else if (this.storyStep === 5) {
        done =
          (this.companion?.bondLevel ?? 1) >= 3 &&
          (this.queenDefeatedOnIslands.has(1) || this.masteredIslands.has(1));
      } else if (this.storyStep === 6) {
        done = this.queenDefeatedOnIslands.has(2) || this.masteredIslands.has(2);
      } else if (this.storyStep === 7) {
        done =
          this.currentIslandIndex === 3 &&
          this.queenDefeatedOnIslands.has(3) &&
          (hasBeacon || this.masteredIslands.has(3));
      }

      if (!done) break;

      const completedStep = this.storyStep;
      this.storyStep += 1;

      if (completedStep === 0 && notify) {
        this.inventory.gold += 25;
        this.inventory.wood += 6;
        soundEngine.playDiscovery();
        this.pushToast('Quest Complete: Light the First Flame!', '+25 Gold · +6 Wood · Next: Rescue Captain Maya!', '#f5b841');
      } else if (completedStep === 1 && notify) {
        // Rescue story card already celebrates this!
      } else if (completedStep === 2 && notify) {
        this.inventory.gold += 50;
        this.inventory.iron += 5;
        soundEngine.playDiscovery();
        this.pushToast('Quest Complete: Cozy Sanctuary!', '+50 Gold · +5 Iron · Next: Master Tidebreak Cove!', '#4ade80');
      } else if (completedStep === 3) {
        this.unlockedIslands.add(1);
        if (notify) {
          this.inventory.gold += 120;
          this.inventory.crystal += 4;
          this.pushToast(
            'New Map Unlocked: Coral Blossom Atoll!',
            'Open Map (M) or Victory Screen to sail to the Pink-Sand Blossom Island!',
            '#fb7185'
          );
        }
      } else if (completedStep === 4 && notify) {
        this.inventory.gold += 100;
        this.inventory.iron += 6;
        this.addCompanionBondXp(50);
        soundEngine.playDiscovery();
        this.pushToast('Quest Complete: Blossom Treasure Hunt!', '+100 Gold · +6 Iron · +50 Maya Bond!', '#fb7185');
      } else if (completedStep === 5) {
        this.unlockedIslands.add(2);
        if (notify) {
          this.inventory.gold += 160;
          this.inventory.crystal += 6;
          this.pushToast(
            'New Map Unlocked: Moonveil Frostbloom Isle!',
            'Sail to the Frostbloom Isle to face Frost Queen Zara!',
            '#7dd3fc'
          );
        }
      } else if (completedStep === 6) {
        this.unlockedIslands.add(3);
        if (notify) {
          this.inventory.gold += 220;
          this.inventory.crystal += 8;
          this.pushToast(
            'Final Map Unlocked: Crimson Ember Sanctuary!',
            'Sail to the volcanic citadel for the final showdown with Empress Zara!',
            '#f97316'
          );
        }
      } else if (completedStep === 7 && notify) {
        this.inventory.gold += 400;
        soundEngine.playTreasure();
        this.callbacks.onStoryCard({
          id: `archipelago_legend_${Date.now()}`,
          chapterLabel: 'Grand Finale · Legend Crowned',
          title: 'Sovereign of the Archipelago!',
          speakerName: 'Captain Maya',
          speakerRole: `First Mate · Bond Lv ${this.companion?.bondLevel ?? 3}`,
          speakerPortrait: 'maya',
          body: '“Every island from golden Tidebreak Cove to Crimson Ember Sanctuary sings our name! From now on, endless Archipelago Contracts will keep new treasures, voyages, and battles coming whenever you wish to sail!”',
          rewardText: '+400 Gold · Endless Archipelago Contracts Unlocked!',
          ctaLabel: 'Continue Legendary Voyages',
        });
      }
    }
  }

  private getActiveQuestView(): ActiveQuestView | null {
    if (this.mode !== 'solo') return null;
    const totalStoryCount = 8;
    const chestsOpenedHere = Array.from(this.chests.values()).filter((c) => c.opened).length;
    const bondLv = this.companion?.bondLevel ?? 1;

    if (this.storyStep === 0) {
      return {
        id: 'q1',
        chapterTag: 'Ch. I · Task 1/8',
        title: 'Light the First Flame',
        objective: 'Build a Campfire (1) & Sit behind it (R)',
        progressText: this.hasSatByFire ? '1/1' : '0/1',
        rewardText: '+25 Gold · +6 Wood',
        completedStoryCount: 0,
        totalStoryCount,
      };
    }
    if (this.storyStep === 1) {
      return {
        id: 'q2',
        chapterTag: 'Ch. I · Task 2/8',
        title: 'Rescue Captain Maya',
        objective: 'Follow the pink arrow east & rescue Maya (E)',
        progressText: this.companion?.rescued ? '1/1' : '0/1',
        rewardText: 'Recruit Archer Ally · +50 Gold',
        completedStoryCount: 1,
        totalStoryCount,
      };
    }
    if (this.storyStep === 2) {
      return {
        id: 'q3',
        chapterTag: 'Ch. I · Task 3/8',
        title: 'Build a Cozy Cabin',
        objective: 'Build a Cabin (2) & Rest inside (R)',
        progressText: this.hasRestedInCabin ? '1/1' : '0/1',
        rewardText: '+50 Gold · +5 Iron',
        completedStoryCount: 2,
        totalStoryCount,
      };
    }
    if (this.storyStep === 3) {
      return {
        id: 'q4',
        chapterTag: 'Ch. I Finale · 4/8',
        title: 'Master Tidebreak Cove',
        objective: 'Find 3 Relics & light Sun Beacon (6) to unlock Map 2',
        progressText: `${this.inventory.relics}/3 Relics`,
        rewardText: 'Unlock Coral Blossom Atoll!',
        completedStoryCount: 3,
        totalStoryCount,
      };
    }
    if (this.storyStep === 4) {
      return {
        id: 'q5',
        chapterTag: 'Ch. II · Task 5/8',
        title: 'Sail to Coral Blossom Atoll',
        objective:
          this.currentIslandIndex < 1
            ? 'Open Map (M) → Sail to Coral Blossom Atoll!'
            : 'Open 3 Treasure Chests on Coral Blossom Atoll',
        progressText: this.currentIslandIndex < 1 ? 'Open Voyage Map' : `${Math.min(3, chestsOpenedHere)}/3 Chests`,
        rewardText: '+100 Gold · +50 Maya Bond',
        completedStoryCount: 4,
        totalStoryCount,
      };
    }
    if (this.storyStep === 5) {
      return {
        id: 'q6',
        chapterTag: 'Ch. II Finale · 6/8',
        title: 'Starlight Bow & Queen Zara',
        objective: 'Reach Maya Bond Lv 3 (Gift Food) & defeat Queen Zara on Map 2',
        progressText: `Bond Lv ${bondLv}/3 · ${this.queenDefeatedOnIslands.has(1) ? 'Zara Beat' : 'Zara Alive'}`,
        rewardText: 'Unlock Moonveil Frostbloom Isle!',
        completedStoryCount: 5,
        totalStoryCount,
      };
    }
    if (this.storyStep === 6) {
      return {
        id: 'q7',
        chapterTag: 'Ch. III · Task 7/8',
        title: 'Duel of the Frost Queen',
        objective:
          this.currentIslandIndex < 2
            ? 'Open Map (M) → Sail to Moonveil Frostbloom Isle!'
            : 'Defeat Frost Queen Zara in the northern tundra',
        progressText: this.currentIslandIndex < 2 ? 'Sail to Map 3' : 'Boss Active',
        rewardText: 'Unlock Crimson Ember Sanctuary!',
        completedStoryCount: 6,
        totalStoryCount,
      };
    }
    if (this.storyStep === 7) {
      return {
        id: 'q8',
        chapterTag: 'Ch. IV Finale · 8/8',
        title: 'Empress of the Archipelago',
        objective:
          this.currentIslandIndex < 3
            ? 'Open Map (M) → Sail to Crimson Ember Sanctuary!'
            : 'Defeat Empress Zara & build a Sun Beacon (6)',
        progressText: this.queenDefeatedOnIslands.has(3) ? 'Build Beacon' : 'Defeat Empress',
        rewardText: '+400 Gold · Endless Contracts!',
        completedStoryCount: 7,
        totalStoryCount,
      };
    }

    // Infinite Endgame Archipelago Contracts
    const idx = this.bountyIndex % 4;
    const contracts = [
      { title: 'Dakat Patrol Bounty', objective: 'Defeat 4 Island Dakats or wildlife', target: 4, reward: '+85 Gold · +3 Crystal' },
      { title: 'Treasure Hunter Contract', objective: 'Open 2 Hidden Treasure Chests', target: 2, reward: '+120 Gold · +3 Crystal' },
      { title: 'Royal Showdown Contract', objective: 'Defeat Dakat Queen Zara on Maps 2–4', target: 1, reward: '+155 Gold · +3 Crystal' },
      { title: 'Archipelago Builder', objective: 'Sail to any Island Map or build a Structure', target: 1, reward: '+190 Gold · +3 Crystal' },
    ];
    const c = contracts[idx];
    return {
      id: `bounty_${this.bountyIndex}`,
      chapterTag: `Contract #${this.bountyIndex + 1}`,
      title: c.title,
      objective: c.objective,
      progressText: `${Math.min(c.target, this.bountyProgress)}/${c.target}`,
      rewardText: c.reward,
      isEndgameBounty: true,
      completedStoryCount: 8,
      totalStoryCount,
    };
  }

  private saveSoloProgress(): void {
    if (this.mode !== 'solo') return;
    try {
      const data: SoloSaveData = {
        seed: this.seed,
        playerName: this.playerName,
        playerColor: this.playerColor,
        avatarStyle: this.avatarStyle,
        currentIslandIndex: this.currentIslandIndex,
        unlockedIslands: Array.from(this.unlockedIslands),
        masteredIslands: Array.from(this.masteredIslands),
        queenDefeatedOnIslands: Array.from(this.queenDefeatedOnIslands),
        storyStep: this.storyStep,
        bountyIndex: this.bountyIndex,
        bountyProgress: this.bountyProgress,
        voyageCount: this.voyageCount,
        hasSatByFire: this.hasSatByFire,
        hasRestedInCabin: this.hasRestedInCabin,
        companion: this.companion
          ? {
              rescued: this.companion.rescued,
              bondLevel: this.companion.bondLevel,
              bondXp: this.companion.bondXp,
            }
          : undefined,
        x: Math.round(this.px),
        y: Math.round(this.py),
        hp: Math.round(this.hp),
        hunger: Math.round(this.hunger),
        dayNumber: this.dayNumber,
        timeOfDay: this.timeOfDay,
        inventory: this.inventory,
        gear: this.gear,
        discoveredLandmarks: Array.from(this.discoveredLandmarks),
        structures: Array.from(this.structures.values()),
        openedChestIds: Array.from(this.chests.values())
          .filter((c) => c.opened)
          .map((c) => c.id),
        stats: this.stats,
      };
      localStorage.setItem(SOLO_SAVE_KEY, JSON.stringify(data));
    } catch {
      // ignore quota errors
    }
  }

  private pushHudSnapshot(force: boolean): void {
    if (!force && !this.running) return;

    const { sheltered, nearFire } = this.getShelterStatus();
    const biome = getBiomeAt(this.px, this.py, this.seed);
    const biomeLabels: Record<typeof biome, string> = {
      deep_water: 'Deep Ocean',
      shallow_water: this.currentIslandIndex === 2 ? 'Glacial Cove' : 'Turquoise Lagoon',
      sand:
        this.currentIslandIndex === 1
          ? 'Coral Pink Beach'
          : this.currentIslandIndex === 2
            ? 'Frost Shore'
            : this.currentIslandIndex === 3
              ? 'Golden Ash Coast'
              : 'Sunlit Beach',
      grass:
        this.currentIslandIndex === 1
          ? 'Blossom Meadow'
          : this.currentIslandIndex === 2
            ? 'Snowbloom Tundra'
            : this.currentIslandIndex === 3
              ? 'Ember Highlands'
              : 'Coastal Meadow',
      jungle:
        this.currentIslandIndex === 1
          ? 'Sakura Grove'
          : this.currentIslandIndex === 2
            ? 'Moonveil Pines'
            : this.currentIslandIndex === 3
              ? 'Scorched Timber'
              : 'Emerald Jungle',
      ruins: 'Sun Temple Ruins',
      crystal: 'Crystal Ridge',
      volcano: 'Obsidian Caldera',
    };

    const nearStruct = this.findNearestStructure(108);
    let nearbyStructure: NearbyStructureInfo | null = null;
    if (nearStruct) {
      const recipe = STRUCTURE_RECIPES[nearStruct.kind];
      const upgCost =
        nearStruct.level === 1
          ? recipe.costs[1]
          : nearStruct.level === 2
            ? recipe.costs[2]
            : null;
      nearbyStructure = {
        id: nearStruct.id,
        kind: nearStruct.kind,
        name: recipe.levelNames[nearStruct.level - 1],
        level: nearStruct.level,
        hp: Math.round(nearStruct.hp),
        maxHp: nearStruct.maxHp,
        readyFood: nearStruct.readyFood ?? 0,
        upgradeCost: upgCost,
        canUpgrade: upgCost ? canAfford(this.inventory, upgCost) : false,
        needsRepair: nearStruct.hp < nearStruct.maxHp,
      };
    }

    let highestHouseLevel = 0;
    let beaconLevel = 0;
    for (const s of this.structures.values()) {
      if (s.kind === 'house' && s.level > highestHouseLevel) highestHouseLevel = s.level;
      if (s.kind === 'beacon' && s.level > beaconLevel) beaconLevel = s.level;
    }

    const chestsArr = Array.from(this.chests.values());
    const chestsOpened = chestsArr.filter((c) => c.opened).length;

    const onlinePlayers =
      this.mode === 'multiplayer'
        ? Array.from(this.remotePlayers.values()).map((p) => ({
            id: p.id,
            name: p.name,
            color: p.color,
            hp: Math.round(p.hp),
            maxHp: p.maxHp,
            alive: p.alive,
            kills: p.kills,
          }))
        : [
            {
              id: this.localPlayerId,
              name: this.playerName,
              color: this.playerColor,
              hp: Math.round(this.hp),
              maxHp: this.maxHp,
              alive: !this.isDead,
              kills: this.localKills,
            },
          ];

    const outsideSafeZone =
      this.mode === 'multiplayer' &&
      this.match?.phase === 'active' &&
      !this.isSpectating &&
      Math.hypot(this.px - this.match.zone.centerX, this.py - this.match.zone.centerY) >
        this.match.zone.radius;

    const spectateTargetName = this.spectateTargetId
      ? this.remotePlayers.get(this.spectateTargetId)?.name ?? null
      : null;

    const activeQuest = this.getActiveQuestView();
    const islandDef = ISLAND_MAPS[this.currentIslandIndex] ?? ISLAND_MAPS[0];
    const soloGoalText = activeQuest
      ? `${islandDef.name} · ${activeQuest.title} (${activeQuest.progressText})`
      : `${islandDef.name} · Explore Archipelago`;

    const queenAliveOnIsland = Array.from(this.enemies.values()).some((e) => e.kind === 'dakat_queen');

    const score =
      this.inventory.gold +
      this.stats.structuresBuilt * 45 +
      this.stats.enemiesDefeated * 30 +
      this.localKills * 150 +
      this.discoveredLandmarks.size * 80 +
      this.inventory.relics * 250 +
      this.masteredIslands.size * 500;

    this.callbacks.onHudUpdate({
      mode: this.mode,
      roomCode: this.roomCode,
      connectionStatus: this.connectionStatus,
      connectionError: this.connectionError,
      playerName: this.playerName,
      playerColor: this.playerColor,
      avatarStyle: this.avatarStyle,
      currentIslandIndex: this.currentIslandIndex,
      unlockedIslands: Array.from(this.unlockedIslands).sort((a, b) => a - b),
      masteredIslands: Array.from(this.masteredIslands).sort((a, b) => a - b),
      voyageCount: this.voyageCount,
      companion: this.mode === 'solo' && this.companion ? { ...this.companion } : null,
      activeQuest,
      queenAliveOnIsland,
      canGiftMaya:
        this.mode === 'solo' &&
        Boolean(this.companion?.rescued) &&
        this.inventory.food >= 2,
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      hunger: Math.round(this.hunger),
      maxHunger: this.maxHunger,
      stamina: Math.round(this.stamina),
      maxStamina: this.maxStamina,
      inventory: { ...this.inventory },
      gear: { ...this.gear },
      dayNumber: this.dayNumber,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      sheltered,
      nearFire,
      currentBiome: biomeLabels[biome],
      discoveredLandmarks: Array.from(this.discoveredLandmarks),
      chestsOpened,
      chestsTotal: chestsArr.length,
      structuresCount: this.structures.size,
      highestHouseLevel,
      beaconLevel,
      buildModeKind: this.buildModeKind,
      nearbyStructure,
      onlinePlayers,
      localPlayerId: this.localPlayerId,
      match: this.match ? { ...this.match, zone: { ...this.match.zone } } : null,
      localKills: this.localKills,
      isSpectating: this.isSpectating,
      spectateTargetName,
      outsideSafeZone,
      soloGoalText,
      playerX: this.px,
      playerY: this.py,
      activity: this.activity,
      activityTargetName: this.activityTargetId
        ? (() => {
            const st = this.structures.get(this.activityTargetId!);
            if (!st) return null;
            return STRUCTURE_RECIPES[st.kind].levelNames[st.level - 1];
          })()
        : null,
      canSleepToDawn:
        this.mode === 'solo' &&
        this.activity === 'resting_house' &&
        (this.timeOfDay > 0.65 || this.timeOfDay < 0.25) &&
        !this.sleepingToDawn,
      canInteractLabel: this.isSpectating ? null : this.getQuickInteractLabel(),
      victoryAchieved: this.victoryAchieved,
      isDead: this.isDead,
      score,
      stats: { ...this.stats },
    });
  }

  private getQuickInteractLabel(): string | null {
    if (this.mode === 'solo' && this.companion && !this.companion.rescued) {
      if (Math.hypot(this.companion.x - this.px, this.companion.y - this.py) < 110) {
        return 'Rescue';
      }
    }
    for (const c of this.chests.values()) {
      if (!c.opened && Math.hypot(c.x - this.px, c.y - this.py) < 82) {
        return c.buried ? 'Dig' : 'Open';
      }
    }
    for (const s of this.structures.values()) {
      if (s.kind === 'farm' && s.readyFood && s.readyFood > 0 && Math.hypot(s.x - this.px, s.y - this.py) < 92) {
        return 'Harvest';
      }
    }
    const near = this.findNearestStructure(115);
    if (near && near.hp < near.maxHp) return 'Repair';
    return null;
  }
}
