import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  type ClientMessage,
  ISLAND_CENTER,
  type MatchLeaderboardEntry,
  type MatchPhase,
  type MatchState,
  type RemotePlayerState,
  type ResourceKey,
  type ServerMessage,
  type StormZoneState,
  STRUCTURE_RECIPES,
  type Structure,
  type StructureKind,
  type TreasureChest,
} from '../shared/types.ts';
import { generateIslandWorld, getBattleRoyaleSpawnPoint } from '../shared/worldGen.ts';
import {
  auth,
  db,
  handleFirestoreError,
  isPermissionFirestoreError,
  OperationType,
} from './firebase.ts';

async function withTimeout<T>(
  promise: Promise<T>,
  ms = 14000,
  label = 'Cloud Arena request timed out'
): Promise<T> {
  let timer: number | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(`TIMEOUT: ${label}`)), ms);
      }),
    ]);
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

interface ArenaDoc {
  code: string;
  hostId: string;
  seed: number;
  isPublic: boolean;
  phase: MatchPhase;
  matchStartAtMs: number;
  winnerId: string;
  winnerName: string;
  winnerColor: string;
  winnerKills: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

interface ArenaPlayerDoc {
  uid: string;
  arenaId: string;
  name: string;
  color: string;
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  toolTier: 1 | 2 | 3;
  hasLantern: boolean;
  alive: boolean;
  kills: number;
  activity: 'active' | 'sitting_fire' | 'resting_house';
  swingAt: number;
  pingText: string;
  pingAt: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

interface ArenaStructureDoc {
  id: string;
  arenaId: string;
  kind: StructureKind;
  x: number;
  y: number;
  level: number;
  hp: number;
  maxHp: number;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

interface ArenaEventDoc {
  id: string;
  arenaId: string;
  actorId: string;
  actorName: string;
  kind: 'pvp_hit' | 'chest_open' | 'kill_claim';
  targetId: string;
  damage: number;
  knockX: number;
  knockY: number;
  createdAt?: Timestamp;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeArenaCode(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

function sanitizeColor(hex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#f59e0b';
}

function sanitizeName(name: string): string {
  const clean = (name || 'Castaway').trim().slice(0, 24);
  return clean.length > 0 ? clean : 'Castaway';
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function computeDeterministicStormZone(
  phase: MatchPhase,
  matchStartAtMs: number,
  seed: number,
  now: number
): StormZoneState {
  const offsetAngle = (seed % 360) * (Math.PI / 180);
  const centerX = Math.round(ISLAND_CENTER + Math.cos(offsetAngle) * 140);
  const centerY = Math.round(ISLAND_CENTER + Math.sin(offsetAngle) * 140);

  if (phase !== 'active' || matchStartAtMs <= 0) {
    return {
      centerX,
      centerY,
      radius: 1460,
      targetRadius: 1460,
      phase: 1,
      damagePerSec: 3,
    };
  }

  const elapsedSec = Math.max(0, (now - matchStartAtMs) / 1000);
  const stages = [
    { start: 0, end: 45, from: 1460, to: 1080, phase: 1, dmg: 3 },
    { start: 45, end: 95, from: 1080, to: 680, phase: 2, dmg: 6 },
    { start: 95, end: 150, from: 680, to: 340, phase: 3, dmg: 10 },
    { start: 150, end: 210, from: 340, to: 110, phase: 4, dmg: 15 },
  ];

  for (const s of stages) {
    if (elapsedSec <= s.end) {
      const t = Math.max(0, Math.min(1, (elapsedSec - s.start) / (s.end - s.start)));
      return {
        centerX,
        centerY,
        radius: Math.round(s.from + (s.to - s.from) * t),
        targetRadius: s.to,
        phase: s.phase,
        damagePerSec: s.dmg,
      };
    }
  }

  return {
    centerX,
    centerY,
    radius: 110,
    targetRadius: 110,
    phase: 4,
    damagePerSec: 18,
  };
}

export class FirebaseArenaClient {
  private arenaCode: string | null = null;
  private uid: string | null = null;
  private playerName = 'Castaway';
  private playerColor = '#f59e0b';
  private arenaDoc: ArenaDoc | null = null;
  private players: Map<string, ArenaPlayerDoc> = new Map();
  private structures: Map<string, ArenaStructureDoc> = new Map();
  private chests: Map<string, TreasureChest> = new Map();
  private processedEventIds: Set<string> = new Set();
  private knownPlayerIds: Set<string> = new Set();
  private joinedAtMs = 0;

  private unsubs: Unsubscribe[] = [];
  private tickTimer: number | null = null;
  private lastPositionWriteAt = 0;
  private lastWrittenState = {
    x: -1,
    y: -1,
    hp: 100,
    alive: true,
    kills: 0,
    toolTier: 1,
    activity: 'active',
    swingAt: 0,
    pingAt: 0,
  };
  private localState: ArenaPlayerDoc | null = null;
  private lastStormTickAt = 0;
  private announcedPhase: MatchPhase = 'waiting';
  private pendingTransition = false;
  private destroyed = false;

  private onMessage: (msg: ServerMessage) => void;
  private onError: (message: string) => void;

  constructor(
    onMessage: (msg: ServerMessage) => void,
    onError: (message: string) => void
  ) {
    this.onMessage = onMessage;
    this.onError = onError;
  }

  public async connect(
    playerName: string,
    playerColor: string,
    requestedRoomCode?: string
  ): Promise<void> {
    const user = auth.currentUser;
    if (!user || !user.emailVerified) {
      this.onError('Please sign in with Google to join Cloud PvP Multiplayer.');
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.onError(
        'Mobile data/Wi-Fi appears offline. Reconnect to join Cloud PvP, or play Solo Island offline anytime.'
      );
      return;
    }

    this.destroyed = false;
    this.uid = user.uid;
    this.playerName = sanitizeName(playerName);
    this.playerColor = sanitizeColor(playerColor);
    this.joinedAtMs = Date.now();
    this.processedEventIds.clear();
    this.knownPlayerIds.clear();
    this.players.clear();
    this.structures.clear();

    const normalized = requestedRoomCode?.trim().toUpperCase();
    let targetCode = '';
    let existingArena: ArenaDoc | null = null;

    try {
      if (normalized === 'QUICK') {
        // Find an active open public arena (created in last 25 mins)
        const arenasRef = collection(db, 'arenas');
        const q = query(
          arenasRef,
          where('isPublic', '==', true),
          where('phase', 'in', ['waiting', 'countdown']),
          limit(8)
        );
        const snap = await withTimeout(getDocs(q), 14000, 'Searching public arenas');
        const nowMs = Date.now();
        let bestDoc: ArenaDoc | null = null;
        let bestTime = 0;
        snap.forEach((d) => {
          const data = d.data() as ArenaDoc;
          const updatedMs = data.updatedAt?.toMillis?.() ?? data.createdAt?.toMillis?.() ?? 0;
          if (nowMs - updatedMs < 25 * 60 * 1000 && updatedMs >= bestTime) {
            bestDoc = data;
            bestTime = updatedMs;
          }
        });
        if (bestDoc) {
          existingArena = bestDoc;
          targetCode = (bestDoc as ArenaDoc).code;
        }
      } else if (normalized && /^[A-Z0-9]{4,6}$/.test(normalized)) {
        const ref = doc(db, 'arenas', normalized);
        const snap = await withTimeout(getDoc(ref), 14000, 'Loading arena code');
        if (snap.exists()) {
          const data = snap.data() as ArenaDoc;
          if (data.phase === 'ended') {
            this.onError(`Arena ${normalized} already finished! Create a fresh arena or tap Quick Match.`);
            return;
          }
          existingArena = data;
          targetCode = data.code;
        } else {
          targetCode = normalized;
        }
      }

      if (!existingArena) {
        if (!targetCode) {
          targetCode = makeArenaCode();
        }
        const seed = Math.floor(Math.random() * 899999) + 100000;
        const arenaRef = doc(db, 'arenas', targetCode);
        const newArena = {
          code: targetCode,
          hostId: user.uid,
          seed,
          isPublic: true,
          phase: 'waiting' as MatchPhase,
          matchStartAtMs: 0,
          winnerId: '',
          winnerName: '',
          winnerColor: '',
          winnerKills: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        try {
          await withTimeout(setDoc(arenaRef, newArena), 14000, 'Creating cloud arena');
        } catch (err) {
          if (isPermissionFirestoreError(err)) {
            handleFirestoreError(err, OperationType.CREATE, `arenas/${targetCode}`);
          }
          throw err;
        }
        existingArena = {
          code: targetCode,
          hostId: user.uid,
          seed,
          isPublic: true,
          phase: 'waiting',
          matchStartAtMs: 0,
          winnerId: '',
          winnerName: '',
          winnerColor: '',
          winnerKills: 0,
        };
      }

      if (this.destroyed) return;
      this.arenaCode = targetCode;
      this.arenaDoc = existingArena;
      this.announcedPhase = existingArena.phase;

      // Pick a Battle Royale spawn point around the island based on UID hash
      let slot = 0;
      for (let i = 0; i < user.uid.length; i++) {
        slot = (slot * 31 + user.uid.charCodeAt(i)) % 12;
      }
      const sp = getBattleRoyaleSpawnPoint(slot, existingArena.seed);
      const joinAlive = existingArena.phase !== 'active';

      const myDocPath = `arenas/${targetCode}/players/${user.uid}`;
      const myPlayerRef = doc(db, 'arenas', targetCode, 'players', user.uid);
      const existingPlayerSnap = await withTimeout(
        getDoc(myPlayerRef),
        14000,
        'Checking player slot'
      );

      const initialPlayerData: ArenaPlayerDoc = {
        uid: user.uid,
        arenaId: targetCode,
        name: this.playerName,
        color: this.playerColor,
        x: Math.round(sp.x),
        y: Math.round(sp.y),
        facing: 0,
        hp: joinAlive ? 100 : 0,
        maxHp: 100,
        toolTier: 1,
        hasLantern: false,
        alive: joinAlive,
        kills: 0,
        activity: 'active',
        swingAt: 0,
        pingText: '',
        pingAt: 0,
      };

      try {
        if (existingPlayerSnap.exists()) {
          await withTimeout(
            updateDoc(myPlayerRef, {
              name: initialPlayerData.name,
              color: initialPlayerData.color,
              x: initialPlayerData.x,
              y: initialPlayerData.y,
              facing: initialPlayerData.facing,
              hp: initialPlayerData.hp,
              maxHp: initialPlayerData.maxHp,
              toolTier: initialPlayerData.toolTier,
              hasLantern: initialPlayerData.hasLantern,
              alive: initialPlayerData.alive,
              kills: initialPlayerData.kills,
              activity: initialPlayerData.activity,
              swingAt: initialPlayerData.swingAt,
              pingText: initialPlayerData.pingText,
              pingAt: initialPlayerData.pingAt,
              updatedAt: serverTimestamp(),
            }),
            14000,
            'Updating survivor profile'
          );
        } else {
          await withTimeout(
            setDoc(myPlayerRef, {
              ...initialPlayerData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
            14000,
            'Joining arena'
          );
        }
      } catch (err) {
        if (isPermissionFirestoreError(err)) {
          handleFirestoreError(err, OperationType.WRITE, myDocPath);
        }
        throw err;
      }

      if (this.destroyed) return;
      this.localState = initialPlayerData;
      this.players.set(user.uid, initialPlayerData);
      this.knownPlayerIds.add(user.uid);

      // Load initial players & structures (bounded & rule-aligned)
      const [playersSnap, structuresSnap] = await withTimeout(
        Promise.all([
          getDocs(
            query(
              collection(db, 'arenas', targetCode, 'players'),
              where('arenaId', '==', targetCode),
              limit(24)
            )
          ),
          getDocs(
            query(
              collection(db, 'arenas', targetCode, 'structures'),
              where('arenaId', '==', targetCode),
              limit(80)
            )
          ),
        ]),
        14000,
        'Loading arena players'
      );

      playersSnap.forEach((d) => {
        const p = d.data() as ArenaPlayerDoc;
        this.players.set(p.uid, p);
        this.knownPlayerIds.add(p.uid);
      });
      structuresSnap.forEach((d) => {
        const s = d.data() as ArenaStructureDoc;
        this.structures.set(s.id, s);
      });

      const world = generateIslandWorld(existingArena.seed);
      this.chests = new Map(world.chests.map((c) => [c.id, c]));
      const welcomeMsg: ServerMessage = {
        type: 'welcome',
        playerId: user.uid,
        roomCode: targetCode,
        seed: existingArena.seed,
        dayNumber: 1,
        timeOfDay: 0.34,
        weather: 'clear',
        nodes: world.nodes,
        chests: world.chests,
        structures: Array.from(this.structures.values()).map((s) => this.toStructure(s)),
        enemies: world.enemies,
        players: Array.from(this.players.values()).map((p) => this.toRemotePlayer(p)),
        match: this.buildMatchState(),
      };
      this.onMessage(welcomeMsg);

      // Attach real-time Firestore listeners
      this.attachListeners(targetCode);

      // Start 1Hz deterministic Storm Zone, countdown, and winner check timer
      this.tickTimer = window.setInterval(() => {
        this.runLocalMatchTick();
      }, 1000);
    } catch (err) {
      if (this.destroyed) return;
      const msg =
        err instanceof Error ? err.message : 'Unable to connect to Cloud Arena.';
      if (isPermissionFirestoreError(err)) {
        this.onError('Cloud arena permission denied. Please sign out and sign in with Google again.');
      } else if (msg.startsWith('TIMEOUT:') || /offline|unavailable|network|deadline/i.test(msg)) {
        this.onError(
          'Mobile data connection timed out reaching Cloud PvP. Tap Quick Match to retry, switch to Direct Server PvP, or play Solo Island anytime.'
        );
      } else {
        this.onError(
          'Cloud multiplayer connection failed on your current network. Tap Quick Match to retry or try Direct Server PvP.'
        );
      }
    }
  }

  private attachListeners(arenaCode: string): void {
    // 1. Arena document listener (match phase & winner)
    const arenaPath = `arenas/${arenaCode}`;
    const unsubArena = onSnapshot(
      doc(db, 'arenas', arenaCode),
      (snap) => {
        if (!snap.exists() || this.destroyed) return;
        const next = snap.data() as ArenaDoc;
        const prevPhase = this.announcedPhase;
        this.arenaDoc = next;

        if (next.phase === 'active' && prevPhase !== 'active') {
          this.announcedPhase = 'active';
          this.onMessage({
            type: 'match_started',
            match: this.buildMatchState(),
          });
        } else if (next.phase === 'ended' && prevPhase !== 'ended') {
          this.announcedPhase = 'ended';
          this.onMessage({
            type: 'match_ended',
            match: this.buildMatchState(),
          });
        } else {
          this.announcedPhase = next.phase;
          this.emitPlayersSync();
        }
      },
      (err) => {
        if (isPermissionFirestoreError(err)) {
          handleFirestoreError(err, OperationType.GET, arenaPath);
        }
        console.warn('Arena listener temporary mobile network hiccup:', err.message);
      }
    );
    this.unsubs.push(unsubArena);

    // 2. Players subcollection listener (live positions, HP, kills, pings)
    const playersPath = `arenas/${arenaCode}/players`;
    const unsubPlayers = onSnapshot(
      query(
        collection(db, 'arenas', arenaCode, 'players'),
        where('arenaId', '==', arenaCode),
        limit(24)
      ),
      (snap) => {
        if (this.destroyed) return;
        const seenNow = new Set<string>();
        snap.forEach((d) => {
          const p = d.data() as ArenaPlayerDoc;
          seenNow.add(p.uid);
          const prev = this.players.get(p.uid);
          this.players.set(p.uid, p);

          if (!this.knownPlayerIds.has(p.uid)) {
            this.knownPlayerIds.add(p.uid);
            this.onMessage({
              type: 'player_joined',
              player: this.toRemotePlayer(p),
              match: this.buildMatchState(),
            });
          } else if (
            p.uid !== this.uid &&
            p.pingText &&
            p.pingAt > (prev?.pingAt ?? 0)
          ) {
            this.onMessage({
              type: 'ping',
              ping: {
                id: `ping_${p.uid}_${p.pingAt}`,
                playerId: p.uid,
                playerName: p.name,
                color: p.color,
                x: p.x,
                y: p.y,
                text: p.pingText,
                createdAt: Date.now(),
              },
            });
          }
        });

        for (const existingUid of Array.from(this.players.keys())) {
          if (!seenNow.has(existingUid)) {
            this.players.delete(existingUid);
            this.knownPlayerIds.delete(existingUid);
            this.onMessage({
              type: 'player_left',
              playerId: existingUid,
              match: this.buildMatchState(),
            });
          }
        }

        this.emitPlayersSync();
        this.maybeAdvanceMatchLifecycle();
      },
      (err) => {
        if (isPermissionFirestoreError(err)) {
          handleFirestoreError(err, OperationType.LIST, playersPath);
        }
        console.warn('Players listener temporary mobile network hiccup:', err.message);
      }
    );
    this.unsubs.push(unsubPlayers);

    // 3. Structures subcollection listener (base building, upgrades & raiding)
    const structuresPath = `arenas/${arenaCode}/structures`;
    const unsubStructures = onSnapshot(
      query(
        collection(db, 'arenas', arenaCode, 'structures'),
        where('arenaId', '==', arenaCode),
        limit(80)
      ),
      (snap) => {
        if (this.destroyed) return;
        snap.docChanges().forEach((change) => {
          const s = change.doc.data() as ArenaStructureDoc;
          if (change.type === 'added') {
            if (!this.structures.has(s.id)) {
              this.structures.set(s.id, s);
              this.onMessage({
                type: 'structure_placed',
                structure: this.toStructure(s),
              });
            }
          } else if (change.type === 'modified') {
            this.structures.set(s.id, s);
            this.onMessage({
              type: 'structure_updated',
              structure: this.toStructure(s),
            });
          } else if (change.type === 'removed') {
            this.structures.delete(s.id);
            this.onMessage({
              type: 'structure_removed',
              structureId: s.id,
            });
          }
        });
      },
      (err) => {
        if (isPermissionFirestoreError(err)) {
          handleFirestoreError(err, OperationType.LIST, structuresPath);
        }
        console.warn('Structures listener temporary mobile network hiccup:', err.message);
      }
    );
    this.unsubs.push(unsubStructures);

    // 4. Events subcollection listener (PvP melee hits, kill claims, chest opens)
    const eventsPath = `arenas/${arenaCode}/events`;
    const unsubEvents = onSnapshot(
      query(
        collection(db, 'arenas', arenaCode, 'events'),
        where('arenaId', '==', arenaCode),
        limit(120)
      ),
      (snap) => {
        if (this.destroyed) return;
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const ev = change.doc.data() as ArenaEventDoc;
          if (this.processedEventIds.has(ev.id)) return;
          this.processedEventIds.add(ev.id);

          const createdMs = ev.createdAt?.toMillis?.() ?? Date.now();
          if (ev.kind === 'chest_open') {
            const chest = this.chests.get(ev.targetId);
            if (chest && !chest.opened) {
              chest.opened = true;
              chest.openedBy = ev.actorName;
              this.onMessage({
                type: 'chest_opened',
                chest: { ...chest },
                openerId: ev.actorId,
                openerName: ev.actorName,
              });
            }
            return;
          }

          // Ignore old combat events from before we joined
          if (createdMs < this.joinedAtMs - 2500) return;

          if (ev.kind === 'pvp_hit' && ev.targetId === this.uid && this.localState?.alive) {
            const dmg = clamp(ev.damage, 1, 60);
            const nextHp = Math.max(0, Math.round(this.localState.hp - dmg));
            this.localState.hp = nextHp;
            this.onMessage({
              type: 'player_damaged',
              targetId: this.uid,
              attackerId: ev.actorId,
              attackerName: ev.actorName,
              damage: dmg,
              newHp: nextHp,
              knockX: ev.knockX,
              knockY: ev.knockY,
              source: 'player',
            });

            if (nextHp <= 0) {
              this.handleLocalElimination(ev.actorId, ev.actorName, `Eliminated by ${ev.actorName}`);
            } else {
              void this.flushLocalPlayerState(true);
            }
          } else if (ev.kind === 'kill_claim') {
            const isMeKiller = ev.targetId === this.uid && ev.actorId !== this.uid;
            if (isMeKiller && this.localState) {
              this.localState.kills += 1;
              this.localState.hp = Math.min(this.localState.maxHp, this.localState.hp + 25);
              void this.flushLocalPlayerState(true);
            }
            const bounty: Partial<Record<ResourceKey, number>> = {
              wood: 10,
              stone: 8,
              food: 5,
              gold: 6,
            };
            const aliveCount = Array.from(this.players.values()).filter((p) => p.alive).length;
            this.onMessage({
              type: 'player_eliminated',
              victimId: ev.actorId,
              victimName: ev.actorName,
              killerId: ev.targetId !== ev.actorId ? ev.targetId : undefined,
              killerName: ev.targetId !== ev.actorId ? this.players.get(ev.targetId)?.name : undefined,
              cause: ev.targetId === ev.actorId ? 'Storm Zone' : 'PvP Combat',
              aliveCount,
              bounty: isMeKiller ? bounty : undefined,
            });
          }
        });
      },
      (err) => {
        if (isPermissionFirestoreError(err)) {
          handleFirestoreError(err, OperationType.LIST, eventsPath);
        }
        console.warn('Events listener temporary mobile network hiccup:', err.message);
      }
    );
    this.unsubs.push(unsubEvents);
  }

  private handleLocalElimination(
    killerId: string | undefined,
    killerName: string | undefined,
    cause: string
  ): void {
    if (!this.localState || !this.localState.alive || !this.arenaCode || !this.uid) return;
    this.localState.alive = false;
    this.localState.hp = 0;
    this.players.set(this.uid, { ...this.localState });
    void this.flushLocalPlayerState(true);

    // Emit kill_claim event so killer receives kill credit + bounty
    const evId = `kill_${this.uid.slice(0, 8)}_${Date.now()}`;
    const evPath = `arenas/${this.arenaCode}/events/${evId}`;
    void setDoc(doc(db, 'arenas', this.arenaCode, 'events', evId), {
      id: evId,
      arenaId: this.arenaCode,
      actorId: this.uid,
      actorName: this.playerName,
      kind: 'kill_claim',
      targetId: killerId || this.uid,
      damage: 0,
      knockX: 0,
      knockY: 0,
      createdAt: serverTimestamp(),
    }).catch((err) => {
      handleFirestoreError(err, OperationType.CREATE, evPath);
    });

    const aliveCount = Array.from(this.players.values()).filter((p) => p.alive).length;
    this.onMessage({
      type: 'player_eliminated',
      victimId: this.uid,
      victimName: this.playerName,
      killerId,
      killerName,
      cause,
      aliveCount,
    });
    this.maybeAdvanceMatchLifecycle();
  }

  private runLocalMatchTick(): void {
    if (this.destroyed || !this.arenaDoc || !this.localState || !this.uid) return;
    const now = Date.now();
    this.maybeAdvanceMatchLifecycle();

    // Storm Zone tick on local player during active battle
    if (this.arenaDoc.phase === 'active' && this.localState.alive) {
      const zone = computeDeterministicStormZone(
        this.arenaDoc.phase,
        this.arenaDoc.matchStartAtMs,
        this.arenaDoc.seed,
        now
      );
      const dist = Math.hypot(
        this.localState.x - zone.centerX,
        this.localState.y - zone.centerY
      );
      if (dist > zone.radius && now - this.lastStormTickAt >= 950) {
        this.lastStormTickAt = now;
        const dmg = zone.damagePerSec;
        const nextHp = Math.max(0, Math.round(this.localState.hp - dmg));
        this.localState.hp = nextHp;
        this.onMessage({
          type: 'player_damaged',
          targetId: this.uid,
          damage: dmg,
          newHp: nextHp,
          knockX: 0,
          knockY: 0,
          source: 'storm',
        });
        if (nextHp <= 0) {
          this.handleLocalElimination(undefined, undefined, 'Storm Zone');
        } else {
          void this.flushLocalPlayerState(true);
        }
      }
    }

    this.emitPlayersSync();
  }

  private maybeAdvanceMatchLifecycle(): void {
    if (this.destroyed || !this.arenaDoc || !this.arenaCode || !this.uid || this.pendingTransition) {
      return;
    }
    const arena = this.arenaDoc;
    if (arena.phase === 'ended') return;

    const allPlayers = Array.from(this.players.values());
    const alivePlayers = allPlayers.filter((p) => p.alive);
    const now = Date.now();

    // 1. Waiting -> Countdown when 2+ players join
    if (arena.phase === 'waiting' && allPlayers.length >= 2) {
      this.pendingTransition = true;
      const arenaPath = `arenas/${this.arenaCode}`;
      void updateDoc(doc(db, 'arenas', this.arenaCode), {
        phase: 'countdown',
        matchStartAtMs: now + 15000,
        updatedAt: serverTimestamp(),
      })
        .catch(() => {
          // Another player may have updated simultaneously
        })
        .finally(() => {
          this.pendingTransition = false;
        });
      return;
    }

    // 2. Countdown -> Active once timer hits 0
    if (arena.phase === 'countdown' && arena.matchStartAtMs > 0 && now >= arena.matchStartAtMs) {
      this.pendingTransition = true;
      void updateDoc(doc(db, 'arenas', this.arenaCode), {
        phase: 'active',
        matchStartAtMs: now,
        updatedAt: serverTimestamp(),
      })
        .catch(() => {
          // ignore concurrent transition
        })
        .finally(() => {
          this.pendingTransition = false;
        });
      return;
    }

    // 3. Active -> Ended when 1 or 0 survivors remain (and match had >= 2 players)
    if (arena.phase === 'active' && allPlayers.length >= 2 && alivePlayers.length <= 1) {
      const winner =
        alivePlayers[0] ||
        [...allPlayers].sort((a, b) => b.kills - a.kills)[0];
      if (!winner) return;
      this.pendingTransition = true;
      void updateDoc(doc(db, 'arenas', this.arenaCode), {
        phase: 'ended',
        winnerId: winner.uid,
        winnerName: sanitizeName(winner.name),
        winnerColor: sanitizeColor(winner.color),
        winnerKills: Math.max(0, Math.min(999, Math.floor(winner.kills))),
        updatedAt: serverTimestamp(),
      })
        .catch(() => {
          // ignore concurrent transition
        })
        .finally(() => {
          this.pendingTransition = false;
        });
    }
  }

  public send(msg: ClientMessage): void {
    if (this.destroyed || !this.arenaCode || !this.uid || !this.localState) return;
    const arenaCode = this.arenaCode;
    const uid = this.uid;

    switch (msg.type) {
      case 'move': {
        this.localState.x = clamp(Math.round(msg.x), 0, 3200);
        this.localState.y = clamp(Math.round(msg.y), 0, 3200);
        this.localState.facing = clamp(Number(msg.facing.toFixed(2)), -10, 10);
        this.localState.hp = clamp(Math.round(msg.hp), 0, 200);
        this.localState.maxHp = clamp(Math.round(msg.maxHp), 50, 200);
        this.localState.toolTier = msg.toolTier;
        this.localState.hasLantern = Boolean(msg.hasLantern);
        this.localState.activity = msg.activity ?? 'active';
        this.players.set(uid, { ...this.localState });
        void this.flushLocalPlayerState(false);
        break;
      }

      case 'swing': {
        this.localState.facing = clamp(Number(msg.facing.toFixed(2)), -10, 10);
        this.localState.swingAt = Date.now();
        this.players.set(uid, { ...this.localState });
        void this.flushLocalPlayerState(false);
        break;
      }

      case 'hit_player': {
        if (!this.arenaDoc || this.arenaDoc.phase !== 'active' || !this.localState.alive) return;
        const target = this.players.get(msg.targetId);
        if (!target || !target.alive || target.uid === uid) return;
        const dist = Math.hypot(target.x - this.localState.x, target.y - this.localState.y);
        if (dist > 155) return;

        const ang = Math.atan2(target.y - this.localState.y, target.x - this.localState.x);
        const dmg = clamp(Math.round(msg.damage), 1, 60);
        const evId = `hit_${uid.slice(0, 6)}_${Date.now()}_${Math.floor(Math.random() * 999)}`;
        const evPath = `arenas/${arenaCode}/events/${evId}`;
        void setDoc(doc(db, 'arenas', arenaCode, 'events', evId), {
          id: evId,
          arenaId: arenaCode,
          actorId: uid,
          actorName: this.playerName,
          kind: 'pvp_hit',
          targetId: target.uid,
          damage: dmg,
          knockX: clamp(Math.round(Math.cos(ang) * 180), -300, 300),
          knockY: clamp(Math.round(Math.sin(ang) * 180), -300, 300),
          createdAt: serverTimestamp(),
        }).catch((err) => {
          handleFirestoreError(err, OperationType.CREATE, evPath);
        });
        break;
      }

      case 'place_structure': {
        const recipe = STRUCTURE_RECIPES[msg.kind];
        if (!recipe) return;
        const structId = `st_${uid.slice(0, 6)}_${Date.now()}_${Math.floor(Math.random() * 99)}`;
        const stPath = `arenas/${arenaCode}/structures/${structId}`;
        const maxHp = recipe.maxHpByLevel[0];
        void setDoc(doc(db, 'arenas', arenaCode, 'structures', structId), {
          id: structId,
          arenaId: arenaCode,
          kind: msg.kind,
          x: clamp(Math.round(msg.x), 0, 3200),
          y: clamp(Math.round(msg.y), 0, 3200),
          level: 1,
          hp: maxHp,
          maxHp,
          ownerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          handleFirestoreError(err, OperationType.CREATE, stPath);
        });
        break;
      }

      case 'upgrade_structure': {
        const s = this.structures.get(msg.structureId);
        if (!s || s.ownerId !== uid || s.level >= 3) return;
        const recipe = STRUCTURE_RECIPES[s.kind];
        const nextLevel = Math.min(3, s.level + 1) as 1 | 2 | 3;
        const nextMaxHp = Math.min(2000, recipe.maxHpByLevel[nextLevel - 1]);
        const stPath = `arenas/${arenaCode}/structures/${s.id}`;
        void updateDoc(doc(db, 'arenas', arenaCode, 'structures', s.id), {
          level: nextLevel,
          maxHp: nextMaxHp,
          hp: nextMaxHp,
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          handleFirestoreError(err, OperationType.UPDATE, stPath);
        });
        break;
      }

      case 'repair_structure': {
        const s = this.structures.get(msg.structureId);
        if (!s || s.ownerId !== uid) return;
        const stPath = `arenas/${arenaCode}/structures/${s.id}`;
        void updateDoc(doc(db, 'arenas', arenaCode, 'structures', s.id), {
          hp: s.maxHp,
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          handleFirestoreError(err, OperationType.UPDATE, stPath);
        });
        break;
      }

      case 'hit_structure': {
        const s = this.structures.get(msg.structureId);
        if (!s) return;
        const dmg = clamp(Math.round(msg.damage), 1, 60);
        const nextHp = Math.max(0, Math.round(s.hp - dmg));
        const stPath = `arenas/${arenaCode}/structures/${s.id}`;
        if (nextHp <= 0 && (s.ownerId === uid || s.hp <= 60)) {
          void deleteDoc(doc(db, 'arenas', arenaCode, 'structures', s.id)).catch((err) => {
            handleFirestoreError(err, OperationType.DELETE, stPath);
          });
        } else if (nextHp < s.hp) {
          void updateDoc(doc(db, 'arenas', arenaCode, 'structures', s.id), {
            hp: nextHp,
            updatedAt: serverTimestamp(),
          }).catch((err) => {
            handleFirestoreError(err, OperationType.UPDATE, stPath);
          });
        }
        break;
      }

      case 'open_chest': {
        const evId = `chest_${msg.chestId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const evPath = `arenas/${arenaCode}/events/${evId}`;
        void setDoc(doc(db, 'arenas', arenaCode, 'events', evId), {
          id: evId,
          arenaId: arenaCode,
          actorId: uid,
          actorName: this.playerName,
          kind: 'chest_open',
          targetId: msg.chestId,
          damage: 0,
          knockX: 0,
          knockY: 0,
          createdAt: serverTimestamp(),
        }).catch(() => {
          // Chest may already have been opened by another survivor
        });
        break;
      }

      case 'ping': {
        this.localState.pingText = (msg.text || '').trim().slice(0, 60);
        this.localState.pingAt = Date.now();
        void this.flushLocalPlayerState(true);
        break;
      }

      case 'start_match': {
        if (!this.arenaDoc || this.arenaDoc.phase === 'active' || this.arenaDoc.phase === 'ended') {
          return;
        }
        const arenaPath = `arenas/${arenaCode}`;
        void updateDoc(doc(db, 'arenas', arenaCode), {
          phase: 'active',
          matchStartAtMs: Date.now(),
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          handleFirestoreError(err, OperationType.UPDATE, arenaPath);
        });
        break;
      }

      case 'report_death': {
        this.handleLocalElimination(undefined, undefined, msg.cause || 'Eliminated');
        break;
      }

      case 'rematch': {
        break;
      }
    }
  }

  private async flushLocalPlayerState(force: boolean): Promise<void> {
    if (this.destroyed || !this.arenaCode || !this.uid || !this.localState) return;
    const now = Date.now();
    const st = this.localState;
    const prev = this.lastWrittenState;

    const importantChanged =
      st.alive !== prev.alive ||
      st.kills !== prev.kills ||
      st.hp !== prev.hp ||
      st.toolTier !== prev.toolTier ||
      st.activity !== prev.activity ||
      st.pingAt !== prev.pingAt;

    const movedDist = Math.hypot(st.x - prev.x, st.y - prev.y);
    const minIntervalMs = force || importantChanged ? 220 : 900;

    if (!force && !importantChanged && movedDist < 6 && st.swingAt === prev.swingAt) {
      return;
    }
    if (!force && now - this.lastPositionWriteAt < minIntervalMs) {
      return;
    }

    this.lastPositionWriteAt = now;
    this.lastWrittenState = {
      x: st.x,
      y: st.y,
      hp: st.hp,
      alive: st.alive,
      kills: st.kills,
      toolTier: st.toolTier,
      activity: st.activity,
      swingAt: st.swingAt,
      pingAt: st.pingAt,
    };

    const playerPath = `arenas/${this.arenaCode}/players/${this.uid}`;
    try {
      await updateDoc(doc(db, 'arenas', this.arenaCode, 'players', this.uid), {
        name: st.name,
        color: st.color,
        x: st.x,
        y: st.y,
        facing: st.facing,
        hp: st.hp,
        maxHp: st.maxHp,
        toolTier: st.toolTier,
        hasLantern: st.hasLantern,
        alive: st.alive,
        kills: st.kills,
        activity: st.activity,
        swingAt: st.swingAt,
        pingText: st.pingText,
        pingAt: st.pingAt,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Transient network hiccup; next throttled sync will reconcile
    }
  }

  private buildMatchState(): MatchState {
    const arena = this.arenaDoc;
    const now = Date.now();
    const list = Array.from(this.players.values());
    const aliveCount = list.filter((p) => p.alive).length;
    const phase: MatchPhase = arena?.phase ?? 'waiting';
    const countdownSec =
      phase === 'countdown' && arena?.matchStartAtMs
        ? Math.max(0, Math.ceil((arena.matchStartAtMs - now) / 1000))
        : 0;

    const leaderboard: MatchLeaderboardEntry[] | undefined =
      phase === 'ended'
        ? [...list]
            .sort((a, b) => {
              if (a.uid === arena?.winnerId) return -1;
              if (b.uid === arena?.winnerId) return 1;
              if (a.alive !== b.alive) return a.alive ? -1 : 1;
              return b.kills - a.kills;
            })
            .map((p, idx) => ({
              id: p.uid,
              name: p.name,
              color: p.color,
              kills: p.kills,
              alive: p.alive,
              placement: idx + 1,
            }))
        : undefined;

    return {
      phase,
      countdownSec,
      aliveCount,
      totalPlayers: list.length,
      zone: computeDeterministicStormZone(
        phase,
        arena?.matchStartAtMs ?? 0,
        arena?.seed ?? 123456,
        now
      ),
      winnerId: arena?.winnerId || undefined,
      winnerName: arena?.winnerName || undefined,
      winnerColor: arena?.winnerColor || undefined,
      winnerKills: arena?.winnerKills ?? undefined,
      leaderboard,
    };
  }

  private emitPlayersSync(): void {
    if (this.destroyed) return;
    this.onMessage({
      type: 'players_sync',
      dayNumber: 1,
      timeOfDay: 0.34,
      weather: 'clear',
      players: Array.from(this.players.values()).map((p) => this.toRemotePlayer(p)),
      enemies: [],
      match: this.buildMatchState(),
    });
  }

  private toRemotePlayer(p: ArenaPlayerDoc): RemotePlayerState {
    return {
      id: p.uid,
      name: p.name,
      color: p.color,
      x: p.x,
      y: p.y,
      facing: p.facing,
      hp: p.hp,
      maxHp: p.maxHp,
      toolTier: p.toolTier,
      hasLantern: p.hasLantern,
      swingAt: p.swingAt,
      alive: p.alive,
      kills: p.kills,
      activity: p.activity,
      pingText: p.pingText || undefined,
      pingAt: p.pingAt || undefined,
    };
  }

  private toStructure(s: ArenaStructureDoc): Structure {
    const recipe = STRUCTURE_RECIPES[s.kind];
    const lvl = (s.level === 2 ? 2 : s.level === 3 ? 3 : 1) as 1 | 2 | 3;
    return {
      id: s.id,
      kind: s.kind,
      x: s.x,
      y: s.y,
      level: lvl,
      hp: s.hp,
      maxHp: s.maxHp,
      ownerId: s.ownerId,
      ownerName: this.players.get(s.ownerId)?.name || 'Survivor',
      radius: recipe?.radius ?? 28,
      readyFood: s.kind === 'farm' ? 1 : undefined,
      lastActionAt: 0,
    };
  }

  public disconnect(): void {
    this.destroyed = true;
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    for (const unsub of this.unsubs) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this.unsubs = [];

    if (this.arenaCode && this.uid && this.arenaDoc?.phase !== 'ended') {
      const code = this.arenaCode;
      const uid = this.uid;
      void deleteDoc(doc(db, 'arenas', code, 'players', uid)).catch(() => {
        // ignore cleanup error on page close
      });
    }
    this.arenaCode = null;
    this.uid = null;
    this.localState = null;
  }
}
