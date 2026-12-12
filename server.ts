import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ClientMessage,
  EnemyEntity,
  PingEvent,
  RemotePlayerState,
  ResourceKey,
  ResourceNode,
  ServerMessage,
  STRUCTURE_RECIPES,
  Structure,
  SURVIVOR_COLORS,
  TreasureChest,
  WeatherType,
} from './src/shared/types.ts';
import {
  createEnemy,
  generateIslandWorld,
  getSpawnPoint,
  isBuildableLand,
  isWalkableLand,
} from './src/shared/worldGen.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientConn {
  ws: WebSocket;
  playerId: string;
  roomCode: string;
}

interface RoomState {
  code: string;
  seed: number;
  dayNumber: number;
  timeOfDay: number; // 0..1 (0.25 = dawn, 0.5 = noon, 0.75 = dusk, 0.0/1.0 = midnight)
  weather: WeatherType;
  weatherTimer: number;
  players: Map<string, RemotePlayerState>;
  clients: Map<string, WebSocket>;
  nodes: Map<string, ResourceNode>;
  chests: Map<string, TreasureChest>;
  structures: Map<string, Structure>;
  enemies: Map<string, EnemyEntity>;
  lastActivityAt: number;
  nextEntityId: number;
}

const rooms = new Map<string, RoomState>();

function randomRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? randomRoomCode() : code;
}

function getOrCreateRoom(requestedCode?: string): RoomState {
  const normalized = (requestedCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (normalized && rooms.has(normalized)) {
    return rooms.get(normalized)!;
  }

  const code = normalized || randomRoomCode();
  const seed = Math.floor(Math.random() * 899999) + 100000;
  const generated = generateIslandWorld(seed);

  const room: RoomState = {
    code,
    seed,
    dayNumber: 1,
    timeOfDay: 0.34, // Bright morning start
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
  };
  rooms.set(code, room);
  return room;
}

function sendMsg(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: RoomState, msg: ServerMessage, excludePlayerId?: string): void {
  const payload = JSON.stringify(msg);
  for (const [pid, ws] of room.clients.entries()) {
    if (excludePlayerId && pid === excludePlayerId) continue;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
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
  }
}

// Authoritative server simulation tick (10Hz) for multiplayer rooms
const TICK_MS = 100;
setInterval(() => {
  const now = Date.now();
  const dt = TICK_MS / 1000;

  for (const [code, room] of rooms.entries()) {
    if (room.clients.size === 0) {
      if (now - room.lastActivityAt > 10 * 60 * 1000) {
        rooms.delete(code);
      }
      continue;
    }

    room.lastActivityAt = now;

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

    // 4. Farms grow berries & Watchtowers shoot nearby enemies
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
        const cooldown = s.level === 1 ? 1500 : s.level === 2 ? 1050 : 700;
        const range = s.level === 1 ? 260 : s.level === 2 ? 320 : 390;
        const dmg = s.level === 1 ? 16 : s.level === 2 ? 26 : 40;
        if (now - (s.lastActionAt ?? 0) >= cooldown) {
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
            nearest.hp -= dmg;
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
    const stalkerCount = Array.from(room.enemies.values()).filter((e) => e.kind === 'stalker').length;
    const dakatCount = Array.from(room.enemies.values()).filter((e) => e.kind === 'dakat').length;
    if (isNight && stalkerCount < Math.min(5, 2 + room.players.size) && Math.random() < 0.025) {
      const playersArr = Array.from(room.players.values());
      if (playersArr.length > 0) {
        const anchor = playersArr[Math.floor(Math.random() * playersArr.length)];
        const angle = Math.random() * Math.PI * 2;
        const dist = 360 + Math.random() * 140;
        const sx = anchor.x + Math.cos(angle) * dist;
        const sy = anchor.y + Math.sin(angle) * dist;
        if (isWalkableLand(sx, sy, room.seed)) {
          const id = `enemy_${room.nextEntityId++}`;
          room.enemies.set(id, createEnemy(id, 'stalker', sx, sy));
        }
      }
    }

    if (dakatCount < Math.min(5, 3 + room.players.size) && Math.random() < 0.012) {
      const playersArr = Array.from(room.players.values());
      if (playersArr.length > 0) {
        const anchor = playersArr[Math.floor(Math.random() * playersArr.length)];
        const angle = Math.random() * Math.PI * 2;
        const dist = 420 + Math.random() * 160;
        const sx = anchor.x + Math.cos(angle) * dist;
        const sy = anchor.y + Math.sin(angle) * dist;
        if (isBuildableLand(sx, sy, room.seed)) {
          const id = `enemy_${room.nextEntityId++}`;
          room.enemies.set(id, createEnemy(id, 'dakat', sx, sy));
        }
      }
    }

    // Keep baseline wildlife alive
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
    const playersList = Array.from(room.players.values());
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
      for (const p of playersList) {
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
        // Gentle patrol around home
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

      // Collide with walls / solid structures
      let blocked = !isWalkableLand(nx, ny, room.seed);
      if (!blocked) {
        for (const s of room.structures.values()) {
          if (s.kind === 'farm') continue;
          const d = Math.hypot(nx - s.x, ny - s.y);
          if (d < s.radius + enemy.radius) {
            blocked = true;
            // Hostile enemies gnaw on walls/structures during chase/attack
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

    // 7. Broadcast room sync snapshot
    broadcast(room, {
      type: 'players_sync',
      players: Array.from(room.players.values()),
      dayNumber: room.dayNumber,
      timeOfDay: room.timeOfDay,
      weather: room.weather,
      enemies: Array.from(room.enemies.values()),
    });
  }
}, TICK_MS);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = 3000;

  app.use(express.json());

  // Health & active room lookup endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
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
    });
  });

  // WebSocket server mounted on the same HTTP server at /ws
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    let conn: ClientConn | null = null;

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'join') {
        const room = getOrCreateRoom(msg.roomCode);
        const playerId = `p_${Math.random().toString(36).slice(2, 9)}`;
        const cleanName = (msg.playerName || 'Castaway').trim().slice(0, 18) || 'Castaway';
        const color =
          msg.color && SURVIVOR_COLORS.includes(msg.color)
            ? msg.color
            : SURVIVOR_COLORS[room.players.size % SURVIVOR_COLORS.length];
        const spawn = getSpawnPoint();

        const player: RemotePlayerState = {
          id: playerId,
          name: cleanName,
          color,
          x: spawn.x + (Math.random() - 0.5) * 60,
          y: spawn.y + (Math.random() - 0.5) * 60,
          facing: 0,
          hp: 100,
          maxHp: 100,
          toolTier: 1,
          hasLantern: false,
          swingAt: 0,
        };

        conn = { ws, playerId, roomCode: room.code };
        room.players.set(playerId, player);
        room.clients.set(playerId, ws);
        room.lastActivityAt = Date.now();

        sendMsg(ws, {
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
        });

        broadcast(room, { type: 'player_joined', player }, playerId);
        return;
      }

      if (!conn) return;
      const room = rooms.get(conn.roomCode);
      if (!room) return;
      const player = room.players.get(conn.playerId);
      if (!player) return;

      switch (msg.type) {
        case 'move': {
          player.x = msg.x;
          player.y = msg.y;
          player.facing = msg.facing;
          player.hp = msg.hp;
          player.maxHp = msg.maxHp;
          player.toolTier = msg.toolTier;
          player.hasLantern = msg.hasLantern;
          player.activity = msg.activity ?? 'active';
          break;
        }
        case 'swing': {
          player.facing = msg.facing;
          player.swingAt = Date.now();
          break;
        }
        case 'hit_node': {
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
              harvesterId: conn.playerId,
              yieldResource: loot.primary,
              yieldAmount: loot.amount,
              secondaryResource: loot.secondary,
              secondaryAmount: loot.secondaryAmount,
            });
          } else {
            broadcast(room, {
              type: 'node_updated',
              node,
              harvesterId: conn.playerId,
            });
          }
          break;
        }
        case 'open_chest': {
          const chest = room.chests.get(msg.chestId);
          if (!chest || chest.opened) return;
          chest.opened = true;
          chest.openedBy = player.name;
          broadcast(room, {
            type: 'chest_opened',
            chest,
            openerId: conn.playerId,
            openerName: player.name,
          });
          break;
        }
        case 'place_structure': {
          const recipe = STRUCTURE_RECIPES[msg.kind];
          if (!recipe) return;
          if (!isBuildableLand(msg.x, msg.y, room.seed)) return;
          // Prevent overlap with existing structures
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
            ownerId: conn.playerId,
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
          const s = room.structures.get(msg.structureId);
          if (!s) return;
          s.hp = s.maxHp;
          broadcast(room, { type: 'structure_updated', structure: s });
          break;
        }
        case 'harvest_farm': {
          const s = room.structures.get(msg.structureId);
          if (!s || s.kind !== 'farm' || !s.readyFood || s.readyFood <= 0) return;
          const amount = s.readyFood;
          s.readyFood = 0;
          s.lastActionAt = Date.now();
          broadcast(room, { type: 'structure_updated', structure: s });
          broadcast(room, {
            type: 'farm_harvested',
            structureId: s.id,
            harvesterId: conn.playerId,
            amount,
          });
          break;
        }
        case 'hit_enemy': {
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
              killerId: conn.playerId,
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
            playerId: conn.playerId,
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
    });

    ws.on('close', () => {
      if (!conn) return;
      const room = rooms.get(conn.roomCode);
      if (!room) return;
      room.players.delete(conn.playerId);
      room.clients.delete(conn.playerId);
      broadcast(room, { type: 'player_left', playerId: conn.playerId });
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
