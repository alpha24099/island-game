import express, { type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type ClientMessage,
  type EnemyEntity,
  ISLAND_CENTER,
  type MatchLeaderboardEntry,
  type MatchPhase,
  type MatchState,
  type PingEvent,
  type RemotePlayerState,
  type ResourceKey,
  type ResourceNode,
  type ServerMessage,
  type StormZoneState,
  STRUCTURE_RECIPES,
  type Structure,
  SURVIVOR_COLORS,
  type TreasureChest,
  type WeatherType,
} from './src/shared/types.ts';
import {
  createEnemy,
  generateIslandWorld,
  getBattleRoyaleSpawnPoint,
  isBuildableLand,
  isWalkableLand,
} from './src/shared/worldGen.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientTransport {
  kind: 'ws' | 'sse' | 'poll';
  ws?: WebSocket;
  sseRes?: Response;
  pollQueue?: ServerMessage[];
  lastSeenAt: number;
  alivePing?: boolean;
}

interface ClientConn {
  playerId: string;
  roomCode: string;
}

interface RoomState {
  code: string;
  seed: number;
  dayNumber: number;
  timeOfDay: number;
  weather: WeatherType;
  weatherTimer: number;
  players: Map<string, RemotePlayerState>;
  clients: Map<string, ClientTransport>;
  nodes: Map<string, ResourceNode>;
  chests: Map<string, TreasureChest>;
  structures: Map<string, Structure>;
  enemies: Map<string, EnemyEntity>;
  lastActivityAt: number;
  nextEntityId: number;
  // Battle Royale PvP Match State
  matchPhase: MatchPhase;
  countdownSec: number;
  zone: StormZoneState;
  zoneTickAccum: number;
  eliminationOrder: string[]; // First eliminated at index 0
  winnerId?: string;
  winnerName?: string;
  winnerColor?: string;
  winnerKills?: number;
  lastPvpHitAt: Map<string, number>;
}

const rooms = new Map<string, RoomState>();

const ZONE_PHASES: Array<{ radius: number; shrinkRate: number; damagePerSec: number }> = [
  { radius: 1460, shrinkRate: 0, damagePerSec: 3 },
  { radius: 1020, shrinkRate: 14, damagePerSec: 4 },
  { radius: 660, shrinkRate: 13, damagePerSec: 6 },
  { radius: 360, shrinkRate: 11, damagePerSec: 8 },
  { radius: 150, shrinkRate: 9, damagePerSec: 11 },
  { radius: 45, shrinkRate: 6, damagePerSec: 15 },
];

function createInitialZone(seed: number): StormZoneState {
  const angle = ((seed % 360) * Math.PI) / 180;
  const offset = 120 + (seed % 210);
  const cx = Math.round(ISLAND_CENTER + Math.cos(angle) * offset);
  const cy = Math.round(ISLAND_CENTER + Math.sin(angle) * offset);
  return {
    centerX: cx,
    centerY: cy,
    radius: ZONE_PHASES[0].radius,
    targetRadius: ZONE_PHASES[1].radius,
    phase: 1,
    damagePerSec: ZONE_PHASES[0].damagePerSec,
  };
}

function buildMatchState(room: RoomState): MatchState {
  const playersArr = Array.from(room.players.values());
  const alivePlayers = playersArr.filter((p) => p.alive);

  let leaderboard: MatchLeaderboardEntry[] | undefined;
  if (room.matchPhase === 'ended') {
    const entries: MatchLeaderboardEntry[] = [];
    // Winner first (alive or last standing)
    const sorted = [...playersArr].sort((a, b) => {
      if (a.id === room.winnerId) return -1;
      if (b.id === room.winnerId) return 1;
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      const idxA = room.eliminationOrder.indexOf(a.id);
      const idxB = room.eliminationOrder.indexOf(b.id);
      if (idxA !== idxB) return idxB - idxA; // Eliminated later = higher placement
      return b.kills - a.kills;
    });
    sorted.forEach((p, i) => {
      entries.push({
        id: p.id,
        name: p.name,
        color: p.color,
        kills: p.kills,
        alive: p.alive,
        placement: i + 1,
      });
    });
    leaderboard = entries;
  }

  return {
    phase: room.matchPhase,
    countdownSec: Math.ceil(room.countdownSec),
    aliveCount: alivePlayers.length,
    totalPlayers: playersArr.length,
    zone: { ...room.zone },
    winnerId: room.winnerId,
    winnerName: room.winnerName,
    winnerColor: room.winnerColor,
    winnerKills: room.winnerKills,
    leaderboard,
  };
}

function randomRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? randomRoomCode() : code;
}

function getOrCreateRoom(requestedCode?: string): RoomState {
  const normalized = (requestedCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  if (normalized && rooms.has(normalized)) {
    return rooms.get(normalized)!;
  }

  // If "QUICK" requested, try joining an existing open waiting/countdown room first
  if (normalized === 'QUICK') {
    for (const existing of rooms.values()) {
      if (
        (existing.matchPhase === 'waiting' || existing.matchPhase === 'countdown') &&
        existing.players.size < 12
      ) {
        return existing;
      }
    }
  }

  const code = normalized && normalized !== 'QUICK' ? normalized : randomRoomCode();
  const seed = Math.floor(Math.random() * 899999) + 100000;
  const generated = generateIslandWorld(seed);

  const room: RoomState = {
    code,
    seed,
    dayNumber: 1,
    timeOfDay: 0.34,
    weather: 'clear',
    weatherTimer: 95,
    players: new Map(),
    clients: new Map(),
    nodes: new Map(generated.nodes.map((n) => [n.id, n])),
    chests: new Map(generated.chests.map((c) => [c.id, c])),
    structures: new Map(),
    enemies: new Map(generated.enemies.map((e) => [e.id, e])),
    lastActivityAt: Date.now(),
    nextEntityId: 1000,
    matchPhase: 'waiting',
    countdownSec: 0,
    zone: createInitialZone(seed),
    zoneTickAccum: 0,
    eliminationOrder: [],
    lastPvpHitAt: new Map(),
  };
  rooms.set(code, room);
  return room;
}

function enqueuePollMessage(transport: ClientTransport, msg: ServerMessage): void {
  if (!transport.pollQueue) transport.pollQueue = [];
  // Replace older players_sync snapshot so slow mobile data queues stay compact and fresh
  if (msg.type === 'players_sync') {
    const existingIdx = transport.pollQueue.findIndex((m) => m.type === 'players_sync');
    if (existingIdx >= 0) {
      transport.pollQueue[existingIdx] = msg;
      return;
    }
  }
  transport.pollQueue.push(msg);
  if (transport.pollQueue.length > 60) {
    transport.pollQueue.shift();
  }
}

function sendToTransport(transport: ClientTransport, msg: ServerMessage): void {
  if (transport.kind === 'poll') {
    enqueuePollMessage(transport, msg);
    return;
  }
  const payload = JSON.stringify(msg);
  if (transport.kind === 'ws' && transport.ws) {
    if (transport.ws.readyState === WebSocket.OPEN) {
      transport.ws.send(payload);
    }
  } else if (transport.kind === 'sse' && transport.sseRes && !transport.sseRes.writableEnded) {
    try {
      transport.sseRes.write(`data: ${payload}\n\n`);
    } catch {
      // client closed stream
    }
  }
}

function broadcast(room: RoomState, msg: ServerMessage, excludePlayerId?: string): void {
  let payload: string | null = null;
  for (const [pid, transport] of room.clients.entries()) {
    if (excludePlayerId && pid === excludePlayerId) continue;
    if (transport.kind === 'poll') {
      enqueuePollMessage(transport, msg);
      continue;
    }
    if (payload === null) payload = JSON.stringify(msg);
    if (transport.kind === 'ws' && transport.ws) {
      if (transport.ws.readyState === WebSocket.OPEN) {
        transport.ws.send(payload);
      }
    } else if (transport.kind === 'sse' && transport.sseRes && !transport.sseRes.writableEnded) {
      try {
        transport.sseRes.write(`data: ${payload}\n\n`);
      } catch {
        // ignore closed stream
      }
    }
  }
}

function getNodeLoot(kind: ResourceNode['kind']): {
  primary: ResourceKey;
  amount: number;
  secondary?: ResourceKey;
  secondaryAmount?: number;
} {
  switch (kind) {
    case 'palm_tree':
      return { primary: 'wood', amount: 4, secondary: 'food', secondaryAmount: 1 };
    case 'jungle_tree':
      return { primary: 'wood', amount: 6 };
    case 'berry_bush':
      return { primary: 'food', amount: 4 };
    case 'stone_rock':
      return { primary: 'stone', amount: 4 };
    case 'iron_vein':
      return { primary: 'iron', amount: 3, secondary: 'stone', secondaryAmount: 2 };
    case 'crystal_spire':
      return { primary: 'crystal', amount: 2, secondary: 'stone', secondaryAmount: 2 };
    case 'wreck_crate':
      return { primary: 'wood', amount: 4, secondary: 'iron', secondaryAmount: 2 };
  }
}

function getEnemyLoot(kind: EnemyEntity['kind']): Partial<Record<ResourceKey, number>> {
  switch (kind) {
    case 'crab':
      return { food: 3, gold: 12 };
    case 'boar':
      return { food: 5, wood: 2, gold: 18 };
    case 'stalker':
      return { crystal: 2, gold: 28 };
    case 'guardian':
      return { stone: 6, iron: 3, crystal: 2, gold: 45 };
    case 'dakat':
      return { gold: 38, iron: 3, food: 3, wood: 4 };
    case 'dakat_queen':
      return { gold: 120, crystal: 8, iron: 8, food: 6 };
  }
}

function startBattleMatch(room: RoomState): void {
  if (room.matchPhase === 'active') return;
  room.matchPhase = 'active';
  room.countdownSec = 0;
  room.eliminationOrder = [];
  room.winnerId = undefined;
  room.winnerName = undefined;
  room.winnerColor = undefined;
  room.winnerKills = undefined;
  room.zone = createInitialZone(room.seed);
  room.zoneTickAccum = 0;

  for (const p of room.players.values()) {
    p.alive = true;
    p.hp = p.maxHp;
    p.kills = 0;
  }

  broadcast(room, {
    type: 'match_started',
    match: buildMatchState(room),
  });
}

function resetMatchForRematch(room: RoomState): void {
  const newSeed = Math.floor(Math.random() * 899999) + 100000;
  const generated = generateIslandWorld(newSeed);
  room.seed = newSeed;
  room.dayNumber = 1;
  room.timeOfDay = 0.34;
  room.weather = 'clear';
  room.weatherTimer = 95;
  room.nodes = new Map(generated.nodes.map((n) => [n.id, n]));
  room.chests = new Map(generated.chests.map((c) => [c.id, c]));
  room.structures = new Map();
  room.enemies = new Map(generated.enemies.map((e) => [e.id, e]));
  room.eliminationOrder = [];
  room.winnerId = undefined;
  room.winnerName = undefined;
  room.winnerColor = undefined;
  room.winnerKills = undefined;
  room.zone = createInitialZone(newSeed);
  room.zoneTickAccum = 0;

  let slot = 0;
  for (const p of room.players.values()) {
    const sp = getBattleRoyaleSpawnPoint(slot++, newSeed);
    p.x = sp.x;
    p.y = sp.y;
    p.hp = 100;
    p.maxHp = 100;
    p.toolTier = 1;
    p.hasLantern = false;
    p.alive = true;
    p.kills = 0;
    p.activity = 'active';
  }

  if (room.players.size >= 2) {
    room.matchPhase = 'countdown';
    room.countdownSec = 10;
  } else {
    room.matchPhase = 'waiting';
    room.countdownSec = 0;
  }

  broadcast(room, {
    type: 'match_reset',
    seed: room.seed,
    dayNumber: room.dayNumber,
    timeOfDay: room.timeOfDay,
    weather: room.weather,
    players: Array.from(room.players.values()),
    nodes: Array.from(room.nodes.values()),
    chests: Array.from(room.chests.values()),
    structures: Array.from(room.structures.values()),
    enemies: Array.from(room.enemies.values()),
    match: buildMatchState(room),
  });
}

function checkBattleRoyaleWinner(room: RoomState): void {
  if (room.matchPhase !== 'active') return;
  const alivePlayers = Array.from(room.players.values()).filter((p) => p.alive);
  if (alivePlayers.length <= 1) {
    room.matchPhase = 'ended';
    const winner = alivePlayers[0];
    if (winner) {
      room.winnerId = winner.id;
      room.winnerName = winner.name;
      room.winnerColor = winner.color;
      room.winnerKills = winner.kills;
    } else {
      const lastId = room.eliminationOrder[room.eliminationOrder.length - 1];
      const fallback = lastId ? room.players.get(lastId) : undefined;
      room.winnerId = fallback?.id;
      room.winnerName = fallback?.name ?? 'The Island';
      room.winnerColor = fallback?.color ?? '#f5b841';
      room.winnerKills = fallback?.kills ?? 0;
    }
    broadcast(room, {
      type: 'match_ended',
      match: buildMatchState(room),
    });
  }
}

function eliminatePlayer(
  room: RoomState,
  victim: RemotePlayerState,
  cause: string,
  killer?: RemotePlayerState
): void {
  if (!victim.alive) return;
  victim.alive = false;
  victim.hp = 0;
  victim.activity = 'active';
  if (!room.eliminationOrder.includes(victim.id)) {
    room.eliminationOrder.push(victim.id);
  }

  let bounty: Partial<Record<ResourceKey, number>> | undefined;
  if (killer && killer.id !== victim.id) {
    killer.kills += 1;
    killer.hp = Math.min(killer.maxHp, killer.hp + 25);
    bounty = { gold: 25, wood: 6, iron: 4, food: 4, crystal: 2 };
  }

  const aliveCount = Array.from(room.players.values()).filter((p) => p.alive).length;

  broadcast(room, {
    type: 'player_eliminated',
    victimId: victim.id,
    victimName: victim.name,
    killerId: killer?.id,
    killerName: killer?.name,
    cause,
    aliveCount,
    bounty,
  });

  if (room.matchPhase === 'active') {
    checkBattleRoyaleWinner(room);
  }
}

function applyAuthoritativeDamage(
  room: RoomState,
  target: RemotePlayerState,
  damage: number,
  source: 'player' | 'turret' | 'storm',
  knockX: number,
  knockY: number,
  attacker?: RemotePlayerState
): void {
  if (!target.alive) return;
  const dmg = Math.max(1, Math.min(90, Math.round(damage)));
  target.hp = Math.max(0, target.hp - dmg);
  target.hitFlashUntil = Date.now() + 180;
  if (source === 'player' || source === 'turret') {
    target.activity = 'active';
  }

  broadcast(room, {
    type: 'player_damaged',
    targetId: target.id,
    attackerId: attacker?.id,
    attackerName: attacker?.name,
    damage: dmg,
    newHp: target.hp,
    knockX,
    knockY,
    source,
  });

  if (target.hp <= 0) {
    const cause =
      source === 'storm'
        ? 'the Storm Zone'
        : source === 'turret'
          ? `${attacker?.name ?? 'Rival'}'s Watchtower`
          : attacker?.name ?? 'a Rival Survivor';
    eliminatePlayer(room, target, cause, attacker);
  }
}

function joinPlayerToRoom(
  room: RoomState,
  transport: ClientTransport,
  playerName: string,
  requestedColor?: string
): { playerId: string; player: RemotePlayerState; welcomeMsg: ServerMessage } {
  const playerId = `p_${Math.random().toString(36).slice(2, 9)}`;
  const cleanName = (playerName || 'Castaway').trim().slice(0, 18) || 'Castaway';
  const color =
    requestedColor && SURVIVOR_COLORS.includes(requestedColor)
      ? requestedColor
      : SURVIVOR_COLORS[room.players.size % SURVIVOR_COLORS.length];

  const spawn = getBattleRoyaleSpawnPoint(room.players.size, room.seed);
  // If joining after a battle is already active/ended, join as spectator until next match
  const canPlayNow = room.matchPhase === 'waiting' || room.matchPhase === 'countdown';

  const player: RemotePlayerState = {
    id: playerId,
    name: cleanName,
    color,
    x: spawn.x,
    y: spawn.y,
    facing: 0,
    hp: canPlayNow ? 100 : 0,
    maxHp: 100,
    toolTier: 1,
    hasLantern: false,
    swingAt: 0,
    alive: canPlayNow,
    kills: 0,
    activity: 'active',
  };

  room.players.set(playerId, player);
  room.clients.set(playerId, transport);
  room.lastActivityAt = Date.now();

  // Auto-start 15s Battle Royale countdown when 2nd survivor joins waiting room!
  if (room.matchPhase === 'waiting' && room.players.size >= 2) {
    room.matchPhase = 'countdown';
    room.countdownSec = 15;
  }

  const match = buildMatchState(room);
  const welcomeMsg: ServerMessage = {
    type: 'welcome',
    playerId,
    roomCode: room.code,
    seed: room.seed,
    dayNumber: room.dayNumber,
    timeOfDay: room.timeOfDay,
    weather: room.weather,
    players: Array.from(room.players.values()),
    nodes: Array.from(room.nodes.values()),
    chests: Array.from(room.chests.values()),
    structures: Array.from(room.structures.values()),
    enemies: Array.from(room.enemies.values()),
    match,
  };

  broadcast(room, { type: 'player_joined', player, match }, playerId);
  return { playerId, player, welcomeMsg };
}

function removePlayerFromRoom(roomCode: string, playerId: string): void {
  const room = rooms.get(roomCode);
  if (!room) return;
  const leaving = room.players.get(playerId);
  room.players.delete(playerId);
  room.clients.delete(playerId);
  room.lastPvpHitAt.delete(playerId);

  if (leaving && leaving.alive && room.matchPhase === 'active') {
    if (!room.eliminationOrder.includes(playerId)) {
      room.eliminationOrder.push(playerId);
    }
    checkBattleRoyaleWinner(room);
  } else if (room.matchPhase === 'countdown' && room.players.size < 2) {
    room.matchPhase = 'waiting';
    room.countdownSec = 0;
  }

  broadcast(room, {
    type: 'player_left',
    playerId,
    match: buildMatchState(room),
  });
}

function handleRoomAction(room: RoomState, playerId: string, msg: ClientMessage): void {
  const player = room.players.get(playerId);
  if (!player) return;
  const transport = room.clients.get(playerId);
  if (transport) transport.lastSeenAt = Date.now();
  room.lastActivityAt = Date.now();

  switch (msg.type) {
    case 'move': {
      if (!player.alive) return;
      player.x = msg.x;
      player.y = msg.y;
      player.facing = msg.facing;
      // In active PvP, allow healing increases (eating/campfire) while server owns combat damage
      if (room.matchPhase === 'active') {
        player.maxHp = Math.max(100, Math.min(220, msg.maxHp));
        if (msg.hp > player.hp) {
          player.hp = Math.min(player.maxHp, msg.hp);
        } else if (msg.hp < player.hp) {
          // Allow client-reported wildlife/hunger damage to sync down
          player.hp = Math.max(0, msg.hp);
        }
      } else {
        player.hp = msg.hp;
        player.maxHp = msg.maxHp;
      }
      player.toolTier = msg.toolTier;
      player.hasLantern = msg.hasLantern;
      player.activity = msg.activity ?? 'active';
      break;
    }
    case 'swing': {
      if (!player.alive) return;
      player.facing = msg.facing;
      player.swingAt = Date.now();
      break;
    }
    case 'hit_player': {
      if (!player.alive) return;
      // PvP fighting is allowed during active Battle Royale (and skirmish if 2+ in room!)
      if (room.matchPhase !== 'active') return;
      const target = room.players.get(msg.targetId);
      if (!target || !target.alive || target.id === playerId) return;

      const now = Date.now();
      const lastHit = room.lastPvpHitAt.get(playerId) ?? 0;
      if (now - lastHit < 220) return; // Anti-spam cooldown

      const dist = Math.hypot(target.x - player.x, target.y - player.y);
      const maxReach = player.toolTier === 3 ? 118 : 96;
      if (dist > maxReach) return;

      room.lastPvpHitAt.set(playerId, now);
      const baseDmg = player.toolTier === 3 ? 34 : player.toolTier === 2 ? 24 : 16;
      const clampedDmg = Math.min(baseDmg + 6, Math.max(10, msg.damage));
      applyAuthoritativeDamage(
        room,
        target,
        clampedDmg,
        'player',
        Math.max(-240, Math.min(240, msg.knockX)),
        Math.max(-240, Math.min(240, msg.knockY)),
        player
      );
      break;
    }
    case 'hit_structure': {
      if (!player.alive || room.matchPhase !== 'active') return;
      const s = room.structures.get(msg.structureId);
      if (!s || s.ownerId === playerId) return;
      const dist = Math.hypot(s.x - player.x, s.y - player.y);
      if (dist > s.radius + 95) return;
      const dmg = Math.max(8, Math.min(48, msg.damage));
      s.hp -= dmg;
      if (s.hp <= 0) {
        room.structures.delete(s.id);
        broadcast(room, { type: 'structure_removed', structureId: s.id });
      } else {
        broadcast(room, { type: 'structure_updated', structure: s });
      }
      break;
    }
    case 'start_match': {
      if (room.matchPhase === 'waiting' || room.matchPhase === 'countdown') {
        if (room.players.size >= 2) {
          startBattleMatch(room);
        }
      }
      break;
    }
    case 'rematch': {
      if (room.matchPhase === 'ended') {
        resetMatchForRematch(room);
      }
      break;
    }
    case 'report_death': {
      if (!player.alive) return;
      if (room.matchPhase === 'active') {
        eliminatePlayer(room, player, msg.cause || 'the Wild Island');
      } else {
        // In waiting warmup, simply heal back to full
        player.hp = player.maxHp;
      }
      break;
    }
    case 'hit_node': {
      if (!player.alive) return;
      const node = room.nodes.get(msg.nodeId);
      if (!node || node.respawnAt > 0) return;
      const dmg = Math.max(5, Math.min(60, msg.damage));
      node.hp = Math.max(0, node.hp - dmg);
      if (node.hp <= 0) {
        node.respawnAt = Date.now() + 45000;
        const loot = getNodeLoot(node.kind);
        broadcast(room, {
          type: 'node_updated',
          node,
          harvesterId: playerId,
          yieldResource: loot.primary,
          yieldAmount: loot.amount,
          secondaryResource: loot.secondary,
          secondaryAmount: loot.secondaryAmount,
        });
      } else {
        broadcast(room, {
          type: 'node_updated',
          node,
          harvesterId: playerId,
        });
      }
      break;
    }
    case 'open_chest': {
      if (!player.alive) return;
      const chest = room.chests.get(msg.chestId);
      if (!chest || chest.opened) return;
      chest.opened = true;
      chest.openedBy = player.name;
      broadcast(room, {
        type: 'chest_opened',
        chest,
        openerId: playerId,
        openerName: player.name,
      });
      break;
    }
    case 'place_structure': {
      if (!player.alive) return;
      const recipe = STRUCTURE_RECIPES[msg.kind];
      if (!recipe) return;
      if (!isBuildableLand(msg.x, msg.y, room.seed)) return;
      for (const existing of room.structures.values()) {
        if (Math.hypot(existing.x - msg.x, existing.y - msg.y) < existing.radius + recipe.radius - 4) {
          return;
        }
      }
      const s: Structure = {
        id: `struct_${room.nextEntityId++}`,
        kind: msg.kind,
        x: Math.round(msg.x),
        y: Math.round(msg.y),
        level: 1,
        hp: recipe.maxHpByLevel[0],
        maxHp: recipe.maxHpByLevel[0],
        ownerId: playerId,
        ownerName: player.name,
        radius: recipe.radius,
        readyFood: msg.kind === 'farm' ? 0 : undefined,
        lastActionAt: Date.now(),
      };
      room.structures.set(s.id, s);
      broadcast(room, { type: 'structure_placed', structure: s });
      break;
    }
    case 'upgrade_structure': {
      if (!player.alive) return;
      const s = room.structures.get(msg.structureId);
      if (!s || s.level >= 3) return;
      const recipe = STRUCTURE_RECIPES[s.kind];
      const nextLv = (s.level + 1) as 2 | 3;
      s.level = nextLv;
      s.maxHp = recipe.maxHpByLevel[nextLv - 1];
      s.hp = s.maxHp;
      broadcast(room, { type: 'structure_updated', structure: s });
      break;
    }
    case 'repair_structure': {
      if (!player.alive) return;
      const s = room.structures.get(msg.structureId);
      if (!s) return;
      s.hp = s.maxHp;
      broadcast(room, { type: 'structure_updated', structure: s });
      break;
    }
    case 'harvest_farm': {
      if (!player.alive) return;
      const s = room.structures.get(msg.structureId);
      if (!s || s.kind !== 'farm' || !s.readyFood || s.readyFood <= 0) return;
      const amount = s.readyFood;
      s.readyFood = 0;
      s.lastActionAt = Date.now();
      broadcast(room, { type: 'structure_updated', structure: s });
      broadcast(room, {
        type: 'farm_harvested',
        structureId: s.id,
        harvesterId: playerId,
        amount,
      });
      break;
    }
    case 'hit_enemy': {
      if (!player.alive) return;
      const enemy = room.enemies.get(msg.enemyId);
      if (!enemy) return;
      const dmg = Math.max(5, Math.min(80, msg.damage));
      enemy.hp -= dmg;
      enemy.hitFlashUntil = Date.now() + 140;
      enemy.vx += msg.knockX;
      enemy.vy += msg.knockY;
      if (enemy.hp <= 0) {
        const loot = getEnemyLoot(enemy.kind);
        room.enemies.delete(enemy.id);
        broadcast(room, {
          type: 'enemy_killed',
          enemyId: enemy.id,
          killerId: playerId,
          x: enemy.x,
          y: enemy.y,
          loot,
        });
      }
      break;
    }
    case 'ping': {
      const cleanText = (msg.text || '').trim().slice(0, 48);
      if (!cleanText) return;
      const ping: PingEvent = {
        id: `ping_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        playerId,
        playerName: player.name,
        color: player.color,
        text: cleanText,
        x: msg.x,
        y: msg.y,
        createdAt: Date.now(),
      };
      player.pingText = cleanText;
      player.pingAt = Date.now();
      broadcast(room, { type: 'ping', ping });
      break;
    }
  }
}

// Authoritative server simulation tick (10Hz)
const TICK_MS = 100;
setInterval(() => {
  const now = Date.now();
  const dt = TICK_MS / 1000;

  for (const [code, room] of rooms.entries()) {
    // Prune stale SSE clients that vanished without closing cleanly (>25s silence)
    for (const [pid, t] of room.clients.entries()) {
      if (t.kind === 'sse' && now - t.lastSeenAt > 25000) {
        removePlayerFromRoom(code, pid);
      }
    }

    if (room.clients.size === 0) {
      if (now - room.lastActivityAt > 10 * 60 * 1000) {
        rooms.delete(code);
      }
      continue;
    }

    room.lastActivityAt = now;

    // 0. Battle Royale Countdown & Shrinking Storm Zone
    if (room.matchPhase === 'countdown') {
      if (room.players.size < 2) {
        room.matchPhase = 'waiting';
        room.countdownSec = 0;
      } else {
        room.countdownSec -= dt;
        if (room.countdownSec <= 0) {
          startBattleMatch(room);
        }
      }
    } else if (room.matchPhase === 'active') {
      const phaseIdx = Math.min(ZONE_PHASES.length - 1, room.zone.phase);
      const targetSpec = ZONE_PHASES[phaseIdx];
      room.zone.targetRadius = targetSpec.radius;
      room.zone.damagePerSec = targetSpec.damagePerSec;

      if (room.zone.radius > targetSpec.radius) {
        room.zone.radius = Math.max(targetSpec.radius, room.zone.radius - targetSpec.shrinkRate * dt);
      } else if (room.zone.phase < ZONE_PHASES.length - 1) {
        room.zone.phase += 1;
      }

      // Tick Storm Zone damage every 1 second for survivors outside safe circle
      room.zoneTickAccum += dt;
      if (room.zoneTickAccum >= 1.0) {
        room.zoneTickAccum -= 1.0;
        for (const p of room.players.values()) {
          if (!p.alive) continue;
          const distFromCenter = Math.hypot(p.x - room.zone.centerX, p.y - room.zone.centerY);
          if (distFromCenter > room.zone.radius) {
            applyAuthoritativeDamage(room, p, room.zone.damagePerSec, 'storm', 0, 0);
          }
        }
      }

      checkBattleRoyaleWinner(room);
    }

    // 1. Advance day/night clock (~150 seconds per full day)
    room.timeOfDay += dt / 150;
    if (room.timeOfDay >= 1) {
      room.timeOfDay -= 1;
      room.dayNumber += 1;
    }

    const isNight = room.timeOfDay < 0.22 || room.timeOfDay > 0.78;

    // 2. Weather transitions
    room.weatherTimer -= dt;
    if (room.weatherTimer <= 0) {
      const r = Math.random();
      if (room.weather === 'clear') {
        room.weather = r < 0.55 ? 'rain' : 'storm';
        room.weatherTimer = 32 + Math.random() * 20;
      } else {
        room.weather = 'clear';
        room.weatherTimer = 70 + Math.random() * 45;
      }
    }

    // 3. Respawn depleted resource nodes
    for (const node of room.nodes.values()) {
      if (node.respawnAt > 0 && now >= node.respawnAt) {
        node.hp = node.maxHp;
        node.respawnAt = 0;
        broadcast(room, { type: 'node_updated', node });
      }
    }

    // 4. Farms grow berries & Watchtowers shoot nearby enemies AND rival players in active PvP!
    for (const s of room.structures.values()) {
      if (s.kind === 'farm') {
        const interval = s.level === 1 ? 18000 : s.level === 2 ? 12000 : 8000;
        const maxReady = s.level * 3;
        const current = s.readyFood ?? 0;
        if (current < maxReady && now - (s.lastActionAt ?? 0) >= interval) {
          s.readyFood = current + 1;
          s.lastActionAt = now;
          broadcast(room, { type: 'structure_updated', structure: s });
        }
      } else if (s.kind === 'watchtower') {
        const cooldown = s.level === 1 ? 1500 : s.level === 2 ? 1050 : 750;
        const range = s.level === 1 ? 260 : s.level === 2 ? 320 : 390;
        const dmg = s.level === 1 ? 14 : s.level === 2 ? 22 : 32;
        if (now - (s.lastActionAt ?? 0) >= cooldown) {
          // Priority 1 in active PvP: shoot rival players!
          let rivalTarget: RemotePlayerState | null = null;
          let bestRivalDist = range;
          if (room.matchPhase === 'active') {
            for (const p of room.players.values()) {
              if (!p.alive || p.id === s.ownerId || p.activity === 'resting_house') continue;
              const d = Math.hypot(p.x - s.x, p.y - s.y);
              if (d < bestRivalDist) {
                bestRivalDist = d;
                rivalTarget = p;
              }
            }
          }

          if (rivalTarget) {
            s.lastActionAt = now;
            const ang = Math.atan2(rivalTarget.y - s.y, rivalTarget.x - s.x);
            broadcast(room, {
              type: 'turret_shot',
              fromX: s.x,
              fromY: s.y - 18,
              toX: rivalTarget.x,
              toY: rivalTarget.y,
              level: s.level,
            });
            const owner = room.players.get(s.ownerId);
            applyAuthoritativeDamage(
              room,
              rivalTarget,
              dmg,
              'turret',
              Math.cos(ang) * 90,
              Math.sin(ang) * 90,
              owner
            );
            continue;
          }

          // Priority 2: shoot hostile wildlife / Island Dakats
          let nearest: EnemyEntity | null = null;
          let bestDist = range;
          for (const e of room.enemies.values()) {
            const d = Math.hypot(e.x - s.x, e.y - s.y);
            if (d < bestDist) {
              bestDist = d;
              nearest = e;
            }
          }
          if (nearest) {
            s.lastActionAt = now;
            nearest.hp -= dmg + 4;
            nearest.hitFlashUntil = now + 140;
            broadcast(room, {
              type: 'turret_shot',
              fromX: s.x,
              fromY: s.y - 18,
              toX: nearest.x,
              toY: nearest.y,
              level: s.level,
            });
            if (nearest.hp <= 0) {
              const loot = getEnemyLoot(nearest.kind);
              room.enemies.delete(nearest.id);
              broadcast(room, {
                type: 'enemy_killed',
                enemyId: nearest.id,
                killerId: s.ownerId,
                x: nearest.x,
                y: nearest.y,
                loot,
              });
            }
          }
        }
      }
    }

    // 5. Night Shadow Stalker & Island Dakat raid spawning
    const alivePlayersList = Array.from(room.players.values()).filter((p) => p.alive);
    const stalkerCount = Array.from(room.enemies.values()).filter((e) => e.kind === 'stalker').length;
    const dakatCount = Array.from(room.enemies.values()).filter((e) => e.kind === 'dakat').length;

    if (isNight && alivePlayersList.length > 0 && stalkerCount < Math.min(5, 2 + alivePlayersList.length) && Math.random() < 0.025) {
      const anchor = alivePlayersList[Math.floor(Math.random() * alivePlayersList.length)];
      const angle = Math.random() * Math.PI * 2;
      const dist = 360 + Math.random() * 140;
      const sx = anchor.x + Math.cos(angle) * dist;
      const sy = anchor.y + Math.sin(angle) * dist;
      if (isWalkableLand(sx, sy, room.seed)) {
        const id = `enemy_${room.nextEntityId++}`;
        room.enemies.set(id, createEnemy(id, 'stalker', sx, sy));
      }
    }

    if (alivePlayersList.length > 0 && dakatCount < Math.min(5, 3 + alivePlayersList.length) && Math.random() < 0.012) {
      const anchor = alivePlayersList[Math.floor(Math.random() * alivePlayersList.length)];
      const angle = Math.random() * Math.PI * 2;
      const dist = 420 + Math.random() * 160;
      const sx = anchor.x + Math.cos(angle) * dist;
      const sy = anchor.y + Math.sin(angle) * dist;
      if (isBuildableLand(sx, sy, room.seed)) {
        const id = `enemy_${room.nextEntityId++}`;
        room.enemies.set(id, createEnemy(id, 'dakat', sx, sy));
      }
    }

    if (room.enemies.size < 10 && Math.random() < 0.015) {
      const kinds: EnemyEntity['kind'][] = ['crab', 'boar', 'boar'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const rx = 650 + Math.random() * 1900;
      const ry = 650 + Math.random() * 1700;
      if (isBuildableLand(rx, ry, room.seed)) {
        const id = `enemy_${room.nextEntityId++}`;
        room.enemies.set(id, createEnemy(id, kind, rx, ry));
      }
    }

    // 6. Enemy AI movement & telegraphed lunges
    for (const enemy of room.enemies.values()) {
      enemy.stateTimer = Math.max(0, enemy.stateTimer - dt);

      let targetPlayer: RemotePlayerState | null = null;
      let nearestDist =
        enemy.kind === 'stalker'
          ? 380
          : enemy.kind === 'dakat'
            ? 340
            : enemy.kind === 'guardian'
              ? 280
              : 230;
      for (const p of alivePlayersList) {
        if (p.hp <= 0 || p.activity === 'resting_house') continue;
        const d = Math.hypot(p.x - enemy.x, p.y - enemy.y);
        if (d < nearestDist) {
          nearestDist = d;
          targetPlayer = p;
        }
      }

      const speed =
        enemy.kind === 'crab'
          ? 78
          : enemy.kind === 'boar'
            ? 105
            : enemy.kind === 'dakat'
              ? 116
              : enemy.kind === 'stalker'
                ? 122
                : 74;

      if (enemy.state === 'windup') {
        enemy.vx *= 0.8;
        enemy.vy *= 0.8;
        if (enemy.stateTimer <= 0) {
          enemy.state = 'attack';
          enemy.stateTimer = 0.28;
          const ang = Math.atan2(enemy.targetY - enemy.y, enemy.targetX - enemy.x);
          enemy.facing = ang;
          enemy.vx = Math.cos(ang) * speed * 2.55;
          enemy.vy = Math.sin(ang) * speed * 2.55;
        }
      } else if (enemy.state === 'attack') {
        if (enemy.stateTimer <= 0) {
          enemy.state = 'retreat';
          enemy.stateTimer = 0.7;
          enemy.vx *= 0.35;
          enemy.vy *= 0.35;
        }
      } else if (enemy.state === 'retreat') {
        enemy.vx *= 0.85;
        enemy.vy *= 0.85;
        if (enemy.stateTimer <= 0) {
          enemy.state = 'idle';
        }
      } else if (targetPlayer) {
        const ang = Math.atan2(targetPlayer.y - enemy.y, targetPlayer.x - enemy.x);
        enemy.facing = ang;
        if (nearestDist < (enemy.kind === 'guardian' ? 88 : 72)) {
          enemy.state = 'windup';
          enemy.stateTimer = enemy.kind === 'guardian' ? 0.65 : 0.48;
          enemy.targetX = targetPlayer.x;
          enemy.targetY = targetPlayer.y;
          enemy.vx = 0;
          enemy.vy = 0;
        } else {
          enemy.state = 'chase';
          enemy.vx = Math.cos(ang) * speed;
          enemy.vy = Math.sin(ang) * speed;
        }
      } else {
        const dHome = Math.hypot(enemy.homeX - enemy.x, enemy.homeY - enemy.y);
        if (dHome > 130) {
          const ang = Math.atan2(enemy.homeY - enemy.y, enemy.homeX - enemy.x);
          enemy.facing = ang;
          enemy.vx = Math.cos(ang) * speed * 0.5;
          enemy.vy = Math.sin(ang) * speed * 0.5;
        } else if (enemy.stateTimer <= 0) {
          const ang = Math.random() * Math.PI * 2;
          enemy.facing = ang;
          enemy.vx = Math.cos(ang) * speed * 0.25;
          enemy.vy = Math.sin(ang) * speed * 0.25;
          enemy.stateTimer = 1.5 + Math.random() * 2;
        }
      }

      const nx = enemy.x + enemy.vx * dt;
      const ny = enemy.y + enemy.vy * dt;

      let blocked = !isWalkableLand(nx, ny, room.seed);
      if (!blocked) {
        for (const s of room.structures.values()) {
          if (s.kind === 'farm') continue;
          const d = Math.hypot(nx - s.x, ny - s.y);
          if (d < s.radius + enemy.radius) {
            blocked = true;
            if (enemy.state === 'attack' || enemy.state === 'chase') {
              s.hp -= enemy.kind === 'guardian' ? 4 : 2;
              if (s.hp <= 0) {
                room.structures.delete(s.id);
                broadcast(room, { type: 'structure_removed', structureId: s.id });
              } else {
                broadcast(room, { type: 'structure_updated', structure: s });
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

    // 7. Broadcast room sync snapshot (players, enemies, clock, and Battle Royale match state)
    broadcast(room, {
      type: 'players_sync',
      players: Array.from(room.players.values()),
      dayNumber: room.dayNumber,
      timeOfDay: room.timeOfDay,
      weather: room.weather,
      enemies: Array.from(room.enemies.values()),
      match: buildMatchState(room),
    });
  }
}, TICK_MS);

// Keepalive heartbeat for WebSockets, SSE streams, and mobile HTTP polling clients
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    for (const [pid, transport] of room.clients.entries()) {
      if (transport.kind === 'ws' && transport.ws) {
        if (transport.alivePing === false) {
          transport.ws.terminate();
          removePlayerFromRoom(code, pid);
          continue;
        }
        transport.alivePing = false;
        if (transport.ws.readyState === WebSocket.OPEN) {
          transport.ws.ping();
        }
      } else if (transport.kind === 'sse' && transport.sseRes && !transport.sseRes.writableEnded) {
        try {
          transport.sseRes.write(': ping\n\n');
        } catch {
          removePlayerFromRoom(code, pid);
        }
      } else if (transport.kind === 'poll') {
        if (now - transport.lastSeenAt > 45000) {
          removePlayerFromRoom(code, pid);
        }
      }
    }
  }
}, 20000);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  // Cache static image assets on mobile devices so reloads over cellular are instant
  app.use('/src/assets', (_req, res, next) => {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    next();
  });

  // Health & active room lookup endpoints
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const list = Array.from(rooms.values())
      .filter((r) => r.players.size > 0)
      .map((r) => ({
        code: r.code,
        players: r.players.size,
        phase: r.matchPhase,
      }));
    res.json({ rooms: list });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ exists: false });
      return;
    }
    res.json({
      exists: true,
      code: room.code,
      players: room.players.size,
      dayNumber: room.dayNumber,
      phase: room.matchPhase,
    });
  });

  // HTTP + SSE / Pure HTTP Poll Real-Time Fallback Transport
  // Guarantees multiplayer works even when mobile carrier proxies block WebSockets and buffer SSE
  app.post('/api/mp/join', (req, res) => {
    const body = req.body as
      | { roomCode?: string; playerName?: string; color?: string; mode?: 'sse' | 'poll' }
      | undefined;
    const room = getOrCreateRoom(body?.roomCode);
    const usePoll = body?.mode === 'poll';
    const transport: ClientTransport = {
      kind: usePoll ? 'poll' : 'sse',
      pollQueue: [],
      lastSeenAt: Date.now(),
    };
    const { welcomeMsg } = joinPlayerToRoom(
      room,
      transport,
      body?.playerName || 'Castaway',
      body?.color
    );
    res.json(welcomeMsg);
  });

  app.get('/api/mp/stream', (req, res) => {
    const roomCode = String(req.query.room || '').trim().toUpperCase();
    const playerId = String(req.query.playerId || '').trim();
    const room = rooms.get(roomCode);
    const transport = room?.clients.get(playerId);
    if (!room || !transport) {
      res.status(404).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    transport.kind = 'sse';
    transport.sseRes = res;
    transport.lastSeenAt = Date.now();
    res.write(': connected\n\n');

    req.on('close', () => {
      if (transport.kind === 'sse' && transport.sseRes === res) {
        // Keep room slot alive briefly as poll transport in case mobile data switches from SSE to polling
        transport.kind = 'poll';
        transport.sseRes = undefined;
        transport.pollQueue = transport.pollQueue || [];
        transport.lastSeenAt = Date.now();
      }
    });
  });

  app.get('/api/mp/poll', (req, res) => {
    const roomCode = String(req.query.room || '').trim().toUpperCase();
    const playerId = String(req.query.playerId || '').trim();
    const room = rooms.get(roomCode);
    const transport = room?.clients.get(playerId);
    if (!room || !transport) {
      res.status(404).json({ ok: false, messages: [] });
      return;
    }
    transport.kind = 'poll';
    transport.sseRes = undefined;
    transport.lastSeenAt = Date.now();
    const messages = transport.pollQueue ? transport.pollQueue.splice(0) : [];
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, messages });
  });

  app.post('/api/mp/action', (req, res) => {
    const body = req.body as {
      roomCode?: string;
      playerId?: string;
      msg?: ClientMessage;
    };
    const roomCode = (body?.roomCode || '').trim().toUpperCase();
    const playerId = (body?.playerId || '').trim();
    const room = rooms.get(roomCode);
    const transport = room?.clients.get(playerId);
    if (!room || !playerId || !body?.msg) {
      res.status(404).json({ ok: false });
      return;
    }
    if (transport) {
      transport.lastSeenAt = Date.now();
    }
    handleRoomAction(room, playerId, body.msg);
    res.json({ ok: true });
  });

  app.post('/api/mp/leave', (req, res) => {
    const body = req.body as { roomCode?: string; playerId?: string };
    if (body?.roomCode && body?.playerId) {
      removePlayerFromRoom(body.roomCode.trim().toUpperCase(), body.playerId.trim());
    }
    res.json({ ok: true });
  });

  // WebSocket server mounted on the same HTTP server at /ws
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    let conn: ClientConn | null = null;
    const transport: ClientTransport = {
      kind: 'ws',
      ws,
      lastSeenAt: Date.now(),
      alivePing: true,
    };

    ws.on('pong', () => {
      transport.alivePing = true;
      transport.lastSeenAt = Date.now();
    });

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'join') {
        const room = getOrCreateRoom(msg.roomCode);
        const { playerId, welcomeMsg } = joinPlayerToRoom(
          room,
          transport,
          msg.playerName || 'Castaway',
          msg.color
        );
        conn = { playerId, roomCode: room.code };
        sendToTransport(transport, welcomeMsg);
        return;
      }

      if (!conn) return;
      const room = rooms.get(conn.roomCode);
      if (!room) return;
      handleRoomAction(room, conn.playerId, msg);
    });

    ws.on('close', () => {
      if (!conn) return;
      removePlayerFromRoom(conn.roomCode, conn.playerId);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Tidebreak server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Tidebreak server:', err);
  process.exit(1);
});
