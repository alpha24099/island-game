import {
  AvatarStyle,
  CompanionState,
  EnemyEntity,
  LANDMARKS,
  PingEvent,
  PlayerActivity,
  RemotePlayerState,
  ResourceNode,
  StormZoneState,
  STRUCTURE_RECIPES,
  Structure,
  StructureKind,
  TreasureChest,
  WeatherType,
  WORLD_SIZE,
} from '../shared/types.ts';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity?: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale?: number;
}

export interface Projectile {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  progress: number;
  color: string;
}

export interface RenderState {
  now: number;
  timeOfDay: number;
  weather: WeatherType;
  lightningAlpha: number;
  cameraX: number;
  cameraY: number;
  cameraZoom: number;
  shakeX: number;
  shakeY: number;
  isPvpActive?: boolean;
  isSpectating?: boolean;
  islandIndex?: number;
  companion?: CompanionState | null;
  stormZone?: StormZoneState | null;
  compassTarget?: {
    x: number;
    y: number;
    label: string;
    color: string;
  } | null;
  localPlayer: {
    id: string;
    name: string;
    color: string;
    avatarStyle?: AvatarStyle;
    x: number;
    y: number;
    facing: number;
    hp: number;
    maxHp: number;
    toolTier: 1 | 2 | 3;
    hasLantern: boolean;
    walkCycle: number;
    swingProgress: number;
    dashTimer: number;
    hitFlashUntil: number;
    activity: PlayerActivity;
    activityTargetId: string | null;
  };
  remotePlayers: RemotePlayerState[];
  nodes: ResourceNode[];
  chests: TreasureChest[];
  structures: Structure[];
  enemies: EnemyEntity[];
  particles: Particle[];
  floatingTexts: FloatingText[];
  projectiles: Projectile[];
  pings: PingEvent[];
  buildGhost: {
    kind: StructureKind;
    x: number;
    y: number;
    valid: boolean;
  } | null;
  interactPrompt: {
    x: number;
    y: number;
    label: string;
    sublabel?: string;
  } | null;
}

let lightCanvas: HTMLCanvasElement | null = null;
let lightCtx: CanvasRenderingContext2D | null = null;

function ensureLightCanvas(w: number, h: number): CanvasRenderingContext2D | null {
  if (!lightCanvas) {
    lightCanvas = document.createElement('canvas');
  }
  const lw = Math.max(1, Math.floor(w / 2));
  const lh = Math.max(1, Math.floor(h / 2));
  if (lightCanvas.width !== lw || lightCanvas.height !== lh) {
    lightCanvas.width = lw;
    lightCanvas.height = lh;
    lightCtx = lightCanvas.getContext('2d');
  }
  return lightCtx;
}

export function getNightFactor(timeOfDay: number): number {
  if (timeOfDay >= 0.3 && timeOfDay <= 0.68) return 0;
  if (timeOfDay > 0.68 && timeOfDay < 0.84) {
    return (timeOfDay - 0.68) / 0.16;
  }
  if (timeOfDay >= 0.16 && timeOfDay < 0.3) {
    return 1 - (timeOfDay - 0.16) / 0.14;
  }
  return 1;
}

export function renderGameWorld(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  terrainCanvas: HTMLCanvasElement,
  state: RenderState
): void {
  const { now, cameraX, cameraY, cameraZoom, shakeX, shakeY } = state;
  const zoom = cameraZoom || 1;
  const viewW = width / zoom;
  const viewH = height / zoom;
  const viewLeft = cameraX - viewW / 2 + shakeX;
  const viewTop = cameraY - viewH / 2 + shakeY;

  // Dynamic sun shadow offset that moves organically across the day
  const sunAngle = (state.timeOfDay - 0.5) * Math.PI * 1.4;
  const shadowDx = Math.sin(sunAngle) * 10;
  const shadowDy = 5 + Math.abs(Math.sin(sunAngle)) * 3;
  const night = getNightFactor(state.timeOfDay);

  ctx.save();
  const oceanBg =
    state.islandIndex === 1
      ? '#0d566e'
      : state.islandIndex === 2
        ? '#0f2354'
        : state.islandIndex === 3
          ? '#22122b'
          : '#0c4365';
  ctx.fillStyle = oceanBg;
  ctx.fillRect(0, 0, width, height);

  // Apply smooth camera zoom centered on screen
  ctx.scale(zoom, zoom);
  ctx.translate(-viewLeft, -viewTop);

  // 1. Crisp Minecraft-style voxel block terrain
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(terrainCanvas, 0, 0, WORLD_SIZE, WORLD_SIZE);
  ctx.imageSmoothingEnabled = true;

  // 2. Animated ocean wave glints
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 2;
  const startGridX = Math.floor(viewLeft / 180) * 180;
  const startGridY = Math.floor(viewTop / 180) * 180;
  for (let gx = startGridX; gx < viewLeft + viewW + 180; gx += 180) {
    for (let gy = startGridY; gy < viewTop + viewH + 180; gy += 180) {
      const dist = Math.hypot(gx - WORLD_SIZE / 2, gy - WORLD_SIZE / 2);
      if (dist > 1050) {
        const phase = Math.sin(now * 0.002 + gx * 0.01 + gy * 0.01) * 10;
        ctx.beginPath();
        ctx.moveTo(gx - 18 + phase, gy);
        ctx.quadraticCurveTo(gx + phase, gy - 5, gx + 18 + phase, gy);
        ctx.stroke();
      }
    }
  }

  // 3. Soft realistic drifting cloud shadows across sunlit ground
  if (night < 0.7) {
    const cloudAlpha = (1 - night) * (state.weather === 'clear' ? 0.08 : 0.14);
    ctx.fillStyle = `rgba(10, 22, 32, ${cloudAlpha.toFixed(3)})`;
    const drift = (now * 0.018) % WORLD_SIZE;
    for (let i = 0; i < 14; i++) {
      const cx = ((i * 413 + drift) % (WORLD_SIZE + 400)) - 200;
      const cy = ((i * 297 + 140) % (WORLD_SIZE - 200)) + 100;
      if (
        cx + 220 < viewLeft ||
        cx - 220 > viewLeft + viewW ||
        cy + 120 < viewTop ||
        cy - 120 > viewTop + viewH
      ) {
        continue;
      }
      ctx.beginPath();
      ctx.ellipse(cx, cy, 145, 58, 0.12, 0, Math.PI * 2);
      ctx.ellipse(cx + 70, cy + 16, 105, 44, -0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Landmark props (Temple Pillars)
  drawLandmarkProps(ctx, now, viewLeft, viewTop, viewW, viewH);

  // 5. Warm ground light bloom under campfires & occupied houses (looks ultra cozy!)
  for (const s of state.structures) {
    if (
      s.x < viewLeft - 260 ||
      s.x > viewLeft + viewW + 260 ||
      s.y < viewTop - 260 ||
      s.y > viewTop + viewH + 260
    ) {
      continue;
    }
    if (s.kind === 'campfire') {
      const flicker = Math.sin(now * 0.017 + s.x) * 9 + Math.cos(now * 0.029) * 5;
      const r = 115 + s.level * 36 + flicker;
      const g = ctx.createRadialGradient(s.x, s.y, 6, s.x, s.y, r);
      g.addColorStop(0, `rgba(255, 165, 55, ${0.34 + night * 0.28})`);
      g.addColorStop(0.5, `rgba(249, 115, 22, ${0.14 + night * 0.14})`);
      g.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.kind === 'house') {
      const occupied =
        state.localPlayer.activity === 'resting_house' &&
        state.localPlayer.activityTargetId === s.id;
      const r = occupied ? 145 : 95;
      const g = ctx.createRadialGradient(s.x, s.y + 8, 10, s.x, s.y + 8, r);
      g.addColorStop(0, `rgba(253, 210, 88, ${(occupied ? 0.28 : 0.14) + night * 0.22})`);
      g.addColorStop(1, 'rgba(253, 210, 88, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y + 8, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 6. Y-sorted entities in viewport
  const pad = 140;
  type DrawItem = { y: number; draw: () => void };
  const drawList: DrawItem[] = [];

  for (const chest of state.chests) {
    if (
      chest.x < viewLeft - pad ||
      chest.x > viewLeft + viewW + pad ||
      chest.y < viewTop - pad ||
      chest.y > viewTop + viewH + pad
    ) {
      continue;
    }
    drawList.push({
      y: chest.y,
      draw: () => drawTreasureChest(ctx, chest, now),
    });
  }

  for (const node of state.nodes) {
    if (node.respawnAt > 0) continue;
    if (
      node.x < viewLeft - pad ||
      node.x > viewLeft + viewW + pad ||
      node.y < viewTop - pad ||
      node.y > viewTop + viewH + pad
    ) {
      continue;
    }
    drawList.push({
      y: node.y,
      draw: () => drawResourceNode(ctx, node, now, shadowDx, shadowDy),
    });
  }

  // Check which houses have resting players inside
  const restingHouseIds = new Set<string>();
  if (state.localPlayer.activity === 'resting_house' && state.localPlayer.activityTargetId) {
    restingHouseIds.add(state.localPlayer.activityTargetId);
  }
  for (const rp of state.remotePlayers) {
    if (rp.activity === 'resting_house') {
      for (const s of state.structures) {
        if (s.kind === 'house' && Math.hypot(s.x - rp.x, s.y - rp.y) < 90) {
          restingHouseIds.add(s.id);
        }
      }
    }
  }

  for (const structure of state.structures) {
    if (
      structure.x < viewLeft - pad ||
      structure.x > viewLeft + viewW + pad ||
      structure.y < viewTop - pad ||
      structure.y > viewTop + viewH + pad
    ) {
      continue;
    }
    const isOccupiedHouse = restingHouseIds.has(structure.id);
    // Draw wooden sitting log behind campfires slightly before campfire Y so a player sitting behind it layers cleanly
    if (structure.kind === 'campfire') {
      drawList.push({
        y: structure.y - 34,
        draw: () => drawBonfireLogBench(ctx, structure.x, structure.y - 28),
      });
    }
    drawList.push({
      y: structure.y,
      draw: () => drawStructure(ctx, structure, now, shadowDx, shadowDy, isOccupiedHouse),
    });
  }

  for (const enemy of state.enemies) {
    if (
      enemy.x < viewLeft - pad ||
      enemy.x > viewLeft + viewW + pad ||
      enemy.y < viewTop - pad ||
      enemy.y > viewTop + viewH + pad
    ) {
      continue;
    }
    drawList.push({
      y: enemy.y,
      draw: () => drawEnemy(ctx, enemy, now),
    });
  }

  for (const rp of state.remotePlayers) {
    if (rp.id === state.localPlayer.id) continue;
    if (!rp.alive) continue;
    if (rp.activity === 'resting_house') continue; // Inside cabin!
    if (
      rp.x < viewLeft - pad ||
      rp.x > viewLeft + viewW + pad ||
      rp.y < viewTop - pad ||
      rp.y > viewTop + viewH + pad
    ) {
      continue;
    }
    const swingAge = now - rp.swingAt;
    const swingProgress = swingAge < 220 ? 1 - swingAge / 220 : 0;
    drawList.push({
      y: rp.y,
      draw: () =>
        drawSurvivor(ctx, {
          x: rp.x,
          y: rp.y,
          facing: rp.facing,
          color: rp.color,
          name: rp.name,
          toolTier: rp.toolTier,
          hasLantern: rp.hasLantern,
          walkCycle: now * 0.008,
          swingProgress,
          isLocal: false,
          isHurt: now < (rp.hitFlashUntil ?? 0),
          dashing: false,
          activity: rp.activity ?? 'active',
          now,
          pingText: rp.pingAt && now - rp.pingAt < 4500 ? rp.pingText : undefined,
          hp: rp.hp,
          maxHp: rp.maxHp,
          isRival: Boolean(state.isPvpActive),
        }),
    });
  }

  const lp = state.localPlayer;
  if (!state.isSpectating && lp.activity !== 'resting_house') {
    drawList.push({
      y: lp.y,
      draw: () =>
        drawSurvivor(ctx, {
          x: lp.x,
          y: lp.y,
          facing: lp.facing,
          color: lp.color,
          avatarStyle: lp.avatarStyle ?? 'heroine',
          name: lp.name,
          toolTier: lp.toolTier,
          hasLantern: lp.hasLantern,
          walkCycle: lp.walkCycle,
          swingProgress: lp.swingProgress,
          isLocal: true,
          isHurt: now < lp.hitFlashUntil,
          dashing: lp.dashTimer > 0,
          activity: lp.activity,
          now,
        }),
    });
  }

  // Captain Maya — Live Female Companion NPC in-world!
  if (state.companion && !state.companion.restingHouse) {
    const comp = state.companion;
    if (
      comp.x >= viewLeft - pad &&
      comp.x <= viewLeft + viewW + pad &&
      comp.y >= viewTop - pad &&
      comp.y <= viewTop + viewH + pad
    ) {
      drawList.push({
        y: comp.y,
        draw: () => drawCompanionMaya(ctx, comp, now),
      });
    }
  }

  drawList.sort((a, b) => a.y - b.y);
  for (const item of drawList) {
    item.draw();
  }

  // 7. Projectiles
  for (const proj of state.projectiles) {
    const px = proj.fromX + (proj.toX - proj.fromX) * proj.progress;
    const py = proj.fromY + (proj.toY - proj.fromY) * proj.progress;
    const ang = Math.atan2(proj.toY - proj.fromY, proj.toX - proj.fromX);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.strokeStyle = proj.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(8, 0);
    ctx.stroke();
    ctx.fillStyle = '#fff9db';
    ctx.beginPath();
    ctx.arc(8, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 8. Pooled particles (smoke, embers, wood chips, water splashes, sleep Zzz sparkles)
  for (const p of state.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.fillRect(
      p.x - (p.size * (0.4 + alpha * 0.6)) / 2,
      p.y - (p.size * (0.4 + alpha * 0.6)) / 2,
      p.size * (0.4 + alpha * 0.6),
      p.size * (0.4 + alpha * 0.6)
    );
  }
  ctx.globalAlpha = 1;

  // 9. Atmospheric golden fireflies at dusk & night + Island-specific drifting petals / snow / embers!
  if (night > 0.25) {
    const ffAlpha = Math.min(0.85, (night - 0.25) * 1.1);
    for (let i = 0; i < 22; i++) {
      const fx = viewLeft + ((i * 173 + Math.sin(now * 0.0007 + i) * 65) % viewW + viewW) % viewW;
      const fy = viewTop + ((i * 127 + Math.cos(now * 0.0009 + i * 2) * 55) % viewH + viewH) % viewH;
      const pulse = (Math.sin(now * 0.005 + i * 1.9) + 1) * 0.5;
      ctx.fillStyle = `rgba(254, 240, 138, ${(ffAlpha * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (state.islandIndex && state.islandIndex >= 1) {
    const count = 20;
    for (let i = 0; i < count; i++) {
      const speedX = state.islandIndex === 1 ? 0.028 : state.islandIndex === 2 ? 0.015 : 0.012;
      const speedY = state.islandIndex === 3 ? -0.032 : 0.024;
      const ax = viewLeft + ((((i * 191 + now * speedX + Math.sin(now * 0.002 + i) * 24) % viewW) + viewW) % viewW);
      const ay = viewTop + ((((i * 149 + now * speedY) % viewH) + viewH) % viewH);
      if (state.islandIndex === 1) {
        // Drifting pink sakura blossom petals
        ctx.fillStyle = i % 2 === 0 ? 'rgba(251, 146, 184, 0.72)' : 'rgba(255, 228, 238, 0.78)';
        ctx.fillRect(ax, ay, 4, 2.6);
      } else if (state.islandIndex === 2) {
        // Gentle frostbloom snowflakes
        ctx.fillStyle = 'rgba(224, 242, 254, 0.75)';
        ctx.fillRect(ax, ay, 3, 3);
      } else {
        // Rising crimson volcano embers
        ctx.fillStyle = i % 2 === 0 ? 'rgba(251, 146, 60, 0.75)' : 'rgba(254, 240, 138, 0.72)';
        ctx.fillRect(ax, ay, 3, 3);
      }
    }
  }

  // 10. Build ghost
  if (state.buildGhost) {
    drawBuildGhost(ctx, state.buildGhost.kind, state.buildGhost.x, state.buildGhost.y, state.buildGhost.valid, now);
  }

  // 11. World-space multiplayer pings
  for (const ping of state.pings) {
    const age = (now - ping.createdAt) / 1000;
    if (age > 6) continue;
    const alpha = age > 4.5 ? Math.max(0, (6 - age) / 1.5) : 1;
    const pulse = (age * 60) % 40;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ping.color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(ping.x, ping.y, 12 + pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#181411';
    ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
    const w = ctx.measureText(`${ping.playerName}: ${ping.text}`).width + 18;
    ctx.beginPath();
    ctx.roundRect(ping.x - w / 2, ping.y - 44, w, 24, 6);
    ctx.fill();
    ctx.strokeStyle = ping.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#f8f2e8';
    ctx.textAlign = 'center';
    ctx.fillText(`${ping.playerName}: ${ping.text}`, ping.x, ping.y - 28);
    ctx.restore();
  }

  // 12. Floating texts
  for (const ft of state.floatingTexts) {
    const alpha = Math.max(0, ft.life / ft.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${Math.round(14 * (ft.scale ?? 1))}px "Outfit", sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(15, 12, 10, 0.85)';
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }

  // 13. Context interaction prompt
  if (state.interactPrompt) {
    const pr = state.interactPrompt;
    ctx.save();
    ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
    const w = Math.max(ctx.measureText(pr.label).width, pr.sublabel ? ctx.measureText(pr.sublabel).width : 0) + 22;
    const h = pr.sublabel ? 38 : 24;
    const bx = pr.x - w / 2;
    const by = pr.y - h - 26;
    ctx.fillStyle = 'rgba(20, 17, 14, 0.92)';
    ctx.strokeStyle = '#f5b841';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, h, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff5e0';
    ctx.textAlign = 'center';
    ctx.fillText(pr.label, pr.x, by + 16);
    if (pr.sublabel) {
      ctx.font = '500 10.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#d4c8b4';
      ctx.fillText(pr.sublabel, pr.x, by + 31);
    }
    ctx.restore();
  }

  // 13b. Battle Royale Shrinking Storm Zone Barrier (World Space)
  if (state.stormZone && state.isPvpActive) {
    const z = state.stormZone;
    ctx.save();
    // Danger purple/crimson storm overlay outside the safe circle
    ctx.beginPath();
    ctx.rect(-800, -800, WORLD_SIZE + 1600, WORLD_SIZE + 1600);
    ctx.arc(z.centerX, z.centerY, Math.max(10, z.radius), 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(126, 34, 206, 0.28)';
    ctx.fill('evenodd');

    // Pulsing electric storm wall edge
    const pulse = 0.72 + Math.sin(now * 0.006) * 0.25;
    ctx.strokeStyle = `rgba(244, 63, 94, ${pulse.toFixed(3)})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(z.centerX, z.centerY, Math.max(10, z.radius), 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 228, 230, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(z.centerX, z.centerY, Math.max(10, z.radius), 0, Math.PI * 2);
    ctx.stroke();

    // Next Safe Zone target dashed ring
    if (z.targetRadius < z.radius - 10) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.arc(z.centerX, z.centerY, Math.max(10, z.targetRadius), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  ctx.restore();

  // 14. Screen-space Golden Hour Sunset / Night + Dynamic Light Cutouts
  const sunsetBand =
    state.timeOfDay > 0.65 && state.timeOfDay < 0.82
      ? Math.sin(((state.timeOfDay - 0.65) / 0.17) * Math.PI) * 0.22
      : state.timeOfDay > 0.2 && state.timeOfDay < 0.34
        ? Math.sin(((state.timeOfDay - 0.2) / 0.14) * Math.PI) * 0.17
        : 0;

  if (sunsetBand > 0.01) {
    ctx.fillStyle = `rgba(245, 130, 52, ${sunsetBand.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }

  const darkness = Math.min(0.76, night * 0.72 + (state.weather === 'storm' ? 0.16 : state.weather === 'rain' ? 0.07 : 0));
  if (darkness > 0.03) {
    const lctx = ensureLightCanvas(width, height);
    if (lctx && lightCanvas) {
      const lw = lightCanvas.width;
      const lh = lightCanvas.height;
      lctx.globalCompositeOperation = 'source-over';
      lctx.clearRect(0, 0, lw, lh);
      lctx.fillStyle = `rgba(9, 17, 34, ${darkness.toFixed(3)})`;
      lctx.fillRect(0, 0, lw, lh);

      lctx.globalCompositeOperation = 'destination-out';
      const punchLight = (wx: number, wy: number, radius: number, intensity = 1) => {
        const sx = (wx - viewLeft) * zoom * 0.5;
        const sy = (wy - viewTop) * zoom * 0.5;
        const r = radius * zoom * 0.5;
        if (sx + r < 0 || sx - r > lw || sy + r < 0 || sy - r > lh) return;
        const g = lctx.createRadialGradient(sx, sy, r * 0.1, sx, sy, r);
        g.addColorStop(0, `rgba(0,0,0,${intensity})`);
        g.addColorStop(0.65, `rgba(0,0,0,${intensity * 0.55})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        lctx.fillStyle = g;
        lctx.beginPath();
        lctx.arc(sx, sy, r, 0, Math.PI * 2);
        lctx.fill();
      };

      const flicker = Math.sin(now * 0.014) * 9;
      punchLight(lp.x, lp.y, lp.hasLantern ? 280 + flicker : 160, 0.95);
      if (state.companion && state.companion.rescued && !state.companion.restingHouse) {
        punchLight(state.companion.x, state.companion.y, 150, 0.85);
      }
      for (const rp of state.remotePlayers) {
        if (rp.id !== lp.id) {
          punchLight(rp.x, rp.y, rp.hasLantern ? 240 : 120, 0.85);
        }
      }
      for (const s of state.structures) {
        if (s.kind === 'campfire') {
          punchLight(s.x, s.y, (215 + s.level * 70) + flicker, 1);
        } else if (s.kind === 'house') {
          punchLight(s.x, s.y, 195 + s.level * 55, 0.94);
        } else if (s.kind === 'beacon') {
          punchLight(s.x, s.y, 330 + s.level * 120, 1);
        } else if (s.kind === 'watchtower' && s.level === 3) {
          punchLight(s.x, s.y, 175, 0.8);
        }
      }
      punchLight(2360, 1280, 210, 0.65);
      punchLight(1660, 720, 230, 0.72);
      punchLight(920, 1020, 200, 0.58);

      ctx.drawImage(lightCanvas, 0, 0, width, height);
    }
  }

  // 15. Cozy warm vignette when sitting by bonfire or resting in cabin!
  if (lp.activity === 'sitting_fire' || lp.activity === 'resting_house') {
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.28,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.65
    );
    vig.addColorStop(0, 'rgba(255, 190, 92, 0.04)');
    vig.addColorStop(
      1,
      lp.activity === 'sitting_fire'
        ? 'rgba(24, 12, 6, 0.42)'
        : 'rgba(10, 14, 24, 0.48)'
    );
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // 16. Rain / Storm streaks + Lightning
  if (state.weather === 'rain' || state.weather === 'storm') {
    const dropCount = state.weather === 'storm' ? 115 : 55;
    ctx.strokeStyle = state.weather === 'storm' ? 'rgba(205, 232, 255, 0.36)' : 'rgba(205, 232, 255, 0.22)';
    ctx.lineWidth = state.weather === 'storm' ? 1.6 : 1.2;
    ctx.beginPath();
    for (let i = 0; i < dropCount; i++) {
      const rx = ((i * 197 + now * 0.45) % (width + 160)) - 80;
      const ry = ((i * 131 + now * 0.95) % (height + 80)) - 40;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 10, ry + 22);
    }
    ctx.stroke();
  }

  if (state.lightningAlpha > 0.01) {
    ctx.fillStyle = `rgba(235, 245, 255, ${state.lightningAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }

  // 17. Screen-space Directional Compass Arrow (Solo Relic/Beacon Endpoint OR Safe Zone Guide)
  if (state.compassTarget) {
    const ct = state.compassTarget;
    const dx = ct.x - state.cameraX;
    const dy = ct.y - state.cameraY;
    const distWorld = Math.hypot(dx, dy);
    if (distWorld > 210) {
      const ang = Math.atan2(dy, dx);
      const radiusX = Math.max(70, Math.min(width * 0.36, 220));
      const radiusY = Math.max(65, Math.min(height * 0.32, 175));
      const sx = width / 2 + Math.cos(ang) * radiusX;
      const sy = height / 2 + Math.sin(ang) * radiusY;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(ang);
      ctx.fillStyle = ct.color;
      ctx.strokeStyle = '#120e0a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(-8, -8);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15, 12, 10, 0.88)';
      const meters = Math.round(distWorld / 16);
      const tag = `${ct.label} · ${meters}m`;
      ctx.strokeText(tag, sx, sy + 20);
      ctx.fillStyle = ct.color;
      ctx.fillText(tag, sx, sy + 20);
      ctx.restore();
    }
  }
}

function drawBonfireLogBench(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  // Hand-hewn sitting log placed cleanly behind the bonfire
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(-20, 2, 40, 8);
  ctx.fillStyle = '#7c4d25';
  ctx.strokeStyle = '#331d0c';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(-20, -6, 40, 11, 4);
  ctx.fill();
  ctx.stroke();
  // Bark grain & end rings
  ctx.fillStyle = '#c28c54';
  ctx.beginPath();
  ctx.ellipse(-18, -0.5, 3, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#533115';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-10, -2);
  ctx.lineTo(12, -2);
  ctx.moveTo(-6, 2);
  ctx.lineTo(14, 2);
  ctx.stroke();
  ctx.restore();
}

function drawLandmarkProps(
  ctx: CanvasRenderingContext2D,
  now: number,
  viewLeft: number,
  viewTop: number,
  width: number,
  height: number
): void {
  const temple = LANDMARKS[2];
  if (
    temple.x > viewLeft - 240 &&
    temple.x < viewLeft + width + 240 &&
    temple.y > viewTop - 240 &&
    temple.y < viewTop + height + 240
  ) {
    const pillars = [
      [-92, -92],
      [92, -92],
      [-92, 92],
      [92, 92],
    ];
    const glow = 0.55 + Math.sin(now * 0.004) * 0.35;
    for (const [dx, dy] of pillars) {
      const px = temple.x + dx;
      const py = temple.y + dy;
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.fillRect(px - 10, py + 2, 28, 12);
      ctx.fillStyle = '#9b967c';
      ctx.strokeStyle = '#484434';
      ctx.lineWidth = 2;
      ctx.fillRect(px - 12, py - 24, 24, 30);
      ctx.strokeRect(px - 12, py - 24, 24, 30);
      ctx.fillStyle = `rgba(255, 198, 66, ${glow})`;
      ctx.fillRect(px - 4, py - 16, 8, 12);
    }
  }
}

function drawResourceNode(
  ctx: CanvasRenderingContext2D,
  node: ResourceNode,
  now: number,
  shadowDx: number,
  shadowDy: number
): void {
  const damaged = node.hp < node.maxHp;
  const sway = Math.sin(now * 0.0022 + node.x * 0.03) * 2.8;

  ctx.save();
  ctx.translate(node.x, node.y);

  // Dynamic sun-cast ground shadow
  ctx.fillStyle = 'rgba(10, 18, 14, 0.28)';
  ctx.beginPath();
  ctx.ellipse(shadowDx * 0.7, shadowDy, node.radius * 1.02, node.radius * 0.54, 0, 0, Math.PI * 2);
  ctx.fill();

  if (node.kind === 'palm_tree') {
    // Segmented voxel-style palm trunk
    ctx.fillStyle = '#8b5a2b';
    ctx.strokeStyle = '#472a10';
    ctx.lineWidth = 1.6;
    for (let seg = 0; seg < 4; seg++) {
      const sx = seg * 2.2 + sway * (seg * 0.12);
      const sy = -seg * 9;
      ctx.fillRect(sx - 5, sy - 9, 10, 10);
      ctx.strokeRect(sx - 5, sy - 9, 10, 10);
    }
    const crownX = 8 + sway * 0.45;
    const crownY = -38;
    // Blocky coconuts
    ctx.fillStyle = '#5c3317';
    ctx.fillRect(crownX - 4, crownY + 2, 6, 6);
    ctx.fillRect(crownX + 3, crownY + 3, 6, 6);
    // Swaying layered palm fronds
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + sway * 0.02;
      ctx.save();
      ctx.translate(crownX, crownY);
      ctx.rotate(a);
      ctx.fillStyle = i % 2 === 0 ? '#2e9e4f' : '#3fb95b';
      ctx.strokeStyle = '#18542a';
      ctx.lineWidth = 1.4;
      ctx.fillRect(0, -4, 24, 8);
      ctx.strokeRect(0, -4, 24, 8);
      ctx.fillStyle = '#5ad474';
      ctx.fillRect(4, -3, 14, 3);
      ctx.restore();
    }
  } else if (node.kind === 'jungle_tree') {
    // Classic Minecraft blocky oak/jungle trunk + tiered cube canopy
    ctx.fillStyle = '#5b3922';
    ctx.strokeStyle = '#2e1b0f';
    ctx.lineWidth = 1.8;
    ctx.fillRect(-7, -18, 14, 24);
    ctx.strokeRect(-7, -18, 14, 24);
    const cubes = [
      [-24, -36, 48, 22, '#1f7a3e'],
      [-18 + sway * 0.25, -48, 36, 20, '#2fa854'],
      [-10 + sway * 0.35, -54, 20, 12, '#49c568'],
    ] as const;
    for (const [cx, cy, cw, ch, col] of cubes) {
      ctx.fillStyle = col;
      ctx.strokeStyle = '#134724';
      ctx.lineWidth = 1.6;
      ctx.fillRect(cx, cy, cw, ch);
      ctx.strokeRect(cx, cy, cw, ch);
    }
  } else if (node.kind === 'berry_bush') {
    ctx.fillStyle = '#257d3e';
    ctx.strokeStyle = '#144924';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-15, -14, 30, 20);
    ctx.strokeRect(-15, -14, 30, 20);
    ctx.fillStyle = '#31964d';
    ctx.fillRect(-12, -20, 24, 12);
    ctx.strokeRect(-12, -20, 24, 12);
    ctx.fillStyle = '#ff4d6d';
    const berries = [
      [-9, -9],
      [6, -11],
      [0, -4],
      [9, -2],
      [-4, -16],
    ];
    for (const [bx, by] of berries) {
      ctx.fillRect(bx - 2.5, by - 2.5, 5, 5);
    }
  } else if (node.kind === 'stone_rock') {
    ctx.fillStyle = '#8b929a';
    ctx.strokeStyle = '#383e46';
    ctx.lineWidth = 2;
    ctx.fillRect(-19, -15, 38, 24);
    ctx.strokeRect(-19, -15, 38, 24);
    ctx.fillStyle = '#aeb6bf';
    ctx.fillRect(-15, -19, 24, 11);
    ctx.strokeRect(-15, -19, 24, 11);
  } else if (node.kind === 'iron_vein') {
    ctx.fillStyle = '#5e646d';
    ctx.strokeStyle = '#25292e';
    ctx.lineWidth = 2;
    ctx.fillRect(-20, -16, 40, 26);
    ctx.strokeRect(-20, -16, 40, 26);
    // Blocky Minecraft iron ore speckles
    ctx.fillStyle = '#d49a6a';
    ctx.fillRect(-12, -10, 9, 6);
    ctx.fillRect(4, -6, 9, 6);
    ctx.fillRect(-4, 0, 7, 5);
    ctx.fillStyle = '#f5d2ad';
    ctx.fillRect(-10, -9, 4, 2);
    ctx.fillRect(6, -5, 4, 2);
  } else if (node.kind === 'crystal_spire') {
    const pulse = 0.75 + Math.sin(now * 0.005 + node.x) * 0.25;
    ctx.fillStyle = `rgba(192, 132, 252, ${0.26 * pulse})`;
    ctx.beginPath();
    ctx.arc(0, -10, 26, 0, Math.PI * 2);
    ctx.fill();

    const shards = [
      [-12, 4, -16, -18, -3, -2, '#9333ea'],
      [10, 4, 17, -16, 4, -2, '#a855f7'],
      [-8, 6, 0, -28, 9, 6, '#c084fc'],
    ] as const;
    for (const [x1, y1, x2, y2, x3, y3, col] of shards) {
      ctx.fillStyle = col;
      ctx.strokeStyle = '#f3e8ff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (node.kind === 'wreck_crate') {
    ctx.fillStyle = '#a46c37';
    ctx.strokeStyle = '#472a10';
    ctx.lineWidth = 2;
    ctx.fillRect(-16, -16, 32, 28);
    ctx.strokeRect(-16, -16, 32, 28);
    ctx.strokeStyle = '#6d411c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-13, -13);
    ctx.lineTo(13, 9);
    ctx.moveTo(-13, 9);
    ctx.lineTo(13, -13);
    ctx.stroke();
  }

  if (damaged) {
    const pct = Math.max(0, node.hp / node.maxHp);
    ctx.fillStyle = 'rgba(15, 12, 10, 0.8)';
    ctx.fillRect(-18, -56, 36, 5);
    ctx.fillStyle = '#f5b841';
    ctx.fillRect(-17, -55, 34 * pct, 3);
  }

  ctx.restore();
}

function drawTreasureChest(ctx: CanvasRenderingContext2D, chest: TreasureChest, now: number): void {
  ctx.save();
  ctx.translate(chest.x, chest.y);

  if (chest.buried && !chest.opened) {
    ctx.strokeStyle = 'rgba(130, 62, 26, 0.82)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-11, -9);
    ctx.lineTo(11, 9);
    ctx.moveTo(11, -9);
    ctx.lineTo(-11, 9);
    ctx.stroke();

    const gl = (Math.sin(now * 0.007 + chest.x) + 1) * 0.5;
    ctx.fillStyle = `rgba(255, 224, 102, ${0.4 + gl * 0.6})`;
    ctx.fillRect(-2.5, -16 - gl * 4, 5, 5);
    ctx.restore();
    return;
  }

  if (!chest.opened) {
    const pulse = 0.5 + Math.sin(now * 0.006) * 0.3;
    ctx.fillStyle = chest.hasRelic
      ? `rgba(251, 191, 36, ${0.28 * pulse})`
      : `rgba(245, 184, 65, ${0.18 * pulse})`;
    ctx.beginPath();
    ctx.arc(0, -2, chest.hasRelic ? 32 : 24, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(-16, 4, 34, 8);

  ctx.fillStyle = chest.opened ? '#5a3a1e' : '#854d1e';
  ctx.strokeStyle = '#2d1909';
  ctx.lineWidth = 2;
  ctx.fillRect(-16, -12, 32, 22);
  ctx.strokeRect(-16, -12, 32, 22);

  ctx.fillStyle = chest.opened ? '#a18038' : '#f5be3b';
  ctx.fillRect(-16, -4, 32, 4);
  ctx.fillRect(-4, -7, 8, 9);

  if (chest.opened) {
    ctx.fillStyle = '#3d2410';
    ctx.fillRect(-14, -18, 28, 7);
  } else if (chest.hasRelic) {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-3, -5, 6, 5);
  }

  ctx.restore();
}

function drawStructure(
  ctx: CanvasRenderingContext2D,
  s: Structure,
  now: number,
  shadowDx: number,
  shadowDy: number,
  isOccupiedHouse: boolean
): void {
  ctx.save();
  ctx.translate(s.x, s.y);

  ctx.fillStyle = 'rgba(8, 14, 12, 0.3)';
  ctx.beginPath();
  ctx.ellipse(shadowDx * 0.65, shadowDy + 5, s.radius * 0.96, s.radius * 0.54, 0, 0, Math.PI * 2);
  ctx.fill();

  if (s.kind === 'campfire') {
    // Realistic glowing ash bed + stone ring
    ctx.fillStyle = '#291f1a';
    ctx.beginPath();
    ctx.ellipse(0, 1, 16, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glowing red-orange coals
    const coalPulse = 0.6 + Math.sin(now * 0.012) * 0.35;
    ctx.fillStyle = `rgba(239, 68, 68, ${coalPulse})`;
    ctx.beginPath();
    ctx.ellipse(0, 1, 11, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    const stoneCount = s.level === 1 ? 8 : 10;
    for (let i = 0; i < stoneCount; i++) {
      const a = (i / stoneCount) * Math.PI * 2;
      ctx.fillStyle = s.level >= 2 ? '#a8a29e' : '#78716c';
      ctx.strokeStyle = '#292524';
      ctx.lineWidth = 1.5;
      ctx.fillRect(Math.cos(a) * 16 - 4.5, Math.sin(a) * 11 - 4, 9, 8);
      ctx.strokeRect(Math.cos(a) * 16 - 4.5, Math.sin(a) * 11 - 4, 9, 8);
    }

    // Stacked campfire logs (Minecraft campfire style)
    ctx.strokeStyle = '#5c3618';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-11, -5);
    ctx.lineTo(11, 5);
    ctx.moveTo(11, -5);
    ctx.lineTo(-11, 5);
    ctx.stroke();

    // Multi-layered realistic flickering bonfire flames
    const f1 = Math.sin(now * 0.02 + s.x) * 3.5;
    const f2 = Math.cos(now * 0.027 + s.y) * 2.5;
    const scale = 0.95 + s.level * 0.24;

    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.moveTo(-12 * scale, 2);
    ctx.quadraticCurveTo(-7 * scale, (-20 + f2) * scale, -2 * scale, (-28 + f1) * scale);
    ctx.quadraticCurveTo(5 * scale, (-22 - f1) * scale, 12 * scale, 2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(-9 * scale, 2);
    ctx.quadraticCurveTo(-2 * scale, (-20 - f2) * scale, 2 * scale, (-23 + f1) * scale);
    ctx.quadraticCurveTo(7 * scale, (-16 + f2) * scale, 9 * scale, 2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(-5 * scale, 2);
    ctx.quadraticCurveTo(0, (-14 + f1) * scale, 5 * scale, 2);
    ctx.closePath();
    ctx.fill();
  } else if (s.kind === 'house') {
    const winGlow = isOccupiedHouse
      ? `rgba(255, 232, 120, ${0.88 + Math.sin(now * 0.008) * 0.12})`
      : '#f5b841';

    if (s.level === 1) {
      // Craft timber beach hut with horizontal plank lines
      ctx.fillStyle = '#8b5e34';
      ctx.strokeStyle = '#3b2411';
      ctx.lineWidth = 2;
      ctx.fillRect(-30, -18, 60, 34);
      ctx.strokeRect(-30, -18, 60, 34);
      ctx.strokeStyle = 'rgba(42, 24, 10, 0.35)';
      ctx.lineWidth = 1;
      for (let py = -10; py <= 10; py += 8) {
        ctx.beginPath();
        ctx.moveTo(-29, py);
        ctx.lineTo(29, py);
        ctx.stroke();
      }
      // Roof
      ctx.fillStyle = '#d9a441';
      ctx.strokeStyle = '#3b2411';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-38, -14);
      ctx.lineTo(0, -46);
      ctx.lineTo(38, -14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Door & cozy window
      ctx.fillStyle = isOccupiedHouse ? '#451a03' : '#2e1505';
      ctx.fillRect(-8, -2, 16, 18);
      ctx.fillStyle = winGlow;
      ctx.fillRect(14, -8, 10, 10);
      ctx.strokeRect(14, -8, 10, 10);
    } else if (s.level === 2) {
      ctx.fillStyle = '#784824';
      ctx.strokeStyle = '#2e1a0c';
      ctx.lineWidth = 2.2;
      ctx.fillRect(-36, -22, 72, 40);
      ctx.strokeRect(-36, -22, 72, 40);
      // Cobblestone chimney
      ctx.fillStyle = '#64748b';
      ctx.fillRect(16, -48, 12, 22);
      ctx.strokeRect(16, -48, 12, 22);
      // Cedar roof
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.moveTo(-43, -18);
      ctx.lineTo(0, -52);
      ctx.lineTo(43, -18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Glowing timber cabin windows & solid oak door
      ctx.fillStyle = winGlow;
      ctx.fillRect(-26, -8, 12, 11);
      ctx.fillRect(14, -8, 12, 11);
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-8, -4, 16, 22);
    } else {
      ctx.fillStyle = '#7c8591';
      ctx.strokeStyle = '#272c33';
      ctx.lineWidth = 2.4;
      ctx.fillRect(-42, -26, 84, 46);
      ctx.strokeRect(-42, -26, 84, 46);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-46, -34, 16, 26);
      ctx.strokeRect(-46, -34, 16, 26);
      ctx.fillRect(30, -34, 16, 26);
      ctx.strokeRect(30, -34, 16, 26);
      ctx.fillStyle = '#0f766e';
      ctx.beginPath();
      ctx.moveTo(-42, -24);
      ctx.lineTo(0, -58);
      ctx.lineTo(42, -24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = winGlow;
      ctx.fillRect(-28, -10, 12, 12);
      ctx.fillRect(16, -10, 12, 12);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-9, -6, 18, 26);
      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.arc(0, -40, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Floating cozy "Zzz" bubbles when resting inside your created house!
    if (isOccupiedHouse) {
      const zPhase = (now * 0.0014) % 1;
      ctx.save();
      ctx.font = '800 13px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = `rgba(254, 240, 138, ${(1 - zPhase).toFixed(2)})`;
      ctx.fillText('Zzz', 14 + Math.sin(now * 0.004) * 5, -52 - zPhase * 24);
      const zPhase2 = ((now * 0.0014) + 0.5) % 1;
      ctx.font = '700 10px "Outfit", sans-serif';
      ctx.fillStyle = `rgba(186, 230, 253, ${(1 - zPhase2).toFixed(2)})`;
      ctx.fillText('z', 24 + Math.cos(now * 0.004) * 4, -46 - zPhase2 * 22);
      ctx.restore();
    }
  } else if (s.kind === 'watchtower') {
    ctx.fillStyle = s.level === 3 ? '#475569' : '#7c4d25';
    ctx.strokeStyle = '#23170e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, 10);
    ctx.lineTo(-12, -34);
    ctx.lineTo(12, -34);
    ctx.lineTo(18, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = s.level === 3 ? '#1e293b' : '#9c6230';
    ctx.fillRect(-18, -42, 36, 12);
    ctx.strokeRect(-18, -42, 36, 12);
    ctx.fillStyle = s.level === 3 ? '#c084fc' : s.level === 2 ? '#38bdf8' : '#f5b841';
    ctx.beginPath();
    ctx.arc(0, -47, 6 + s.level, 0, Math.PI * 2);
    ctx.fill();
  } else if (s.kind === 'farm') {
    ctx.fillStyle = '#5a3921';
    ctx.strokeStyle = '#8b5e34';
    ctx.lineWidth = 3;
    ctx.fillRect(-24, -18, 48, 36);
    ctx.strokeRect(-24, -18, 48, 36);
    for (let row = -1; row <= 1; row++) {
      ctx.fillStyle = '#2fa854';
      ctx.fillRect(-18, row * 10 - 3, 36, 6);
    }
    if (s.readyFood && s.readyFood > 0) {
      const bob = Math.sin(now * 0.008) * 2;
      ctx.fillStyle = '#ff4d6d';
      for (let i = 0; i < Math.min(6, s.readyFood); i++) {
        const bx = -13 + (i % 3) * 13;
        const by = i < 3 ? -8 : 5;
        ctx.fillRect(bx - 3.5, by + bob - 3.5, 7, 7);
      }
    }
  } else if (s.kind === 'wall') {
    ctx.fillStyle = s.level === 1 ? '#8c582b' : s.level === 2 ? '#808892' : '#475569';
    ctx.strokeStyle = '#251a12';
    ctx.lineWidth = 2;
    ctx.fillRect(-22, -16, 44, 28);
    ctx.strokeRect(-22, -16, 44, 28);
    ctx.fillStyle = s.level === 1 ? '#a86b35' : '#cbd5e1';
    for (let sx = -16; sx <= 16; sx += 10) {
      ctx.fillRect(sx - 3, -22, 6, 8);
    }
  } else if (s.kind === 'beacon') {
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-26, 12);
    ctx.lineTo(-16, -46);
    ctx.lineTo(16, -46);
    ctx.lineTo(26, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = s.level === 3 ? '#f59e0b' : '#dc2626';
    ctx.fillRect(-19, -28, 38, 10);
    ctx.fillRect(-22, -6, 44, 10);
    const pulse = 1 + Math.sin(now * 0.008) * 0.15;
    ctx.fillStyle = 'rgba(253, 224, 71, 0.35)';
    ctx.beginPath();
    ctx.arc(0, -54, (16 + s.level * 6) * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(0, -54, 9 + s.level * 2, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < s.level; i++) {
    ctx.fillStyle = '#f5be3b';
    ctx.beginPath();
    ctx.arc((i - (s.level - 1) / 2) * 8, 19, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (s.hp < s.maxHp) {
    const pct = Math.max(0, s.hp / s.maxHp);
    ctx.fillStyle = 'rgba(15, 12, 10, 0.8)';
    ctx.fillRect(-24, -58, 48, 6);
    ctx.fillStyle = pct > 0.4 ? '#34d399' : '#fb7185';
    ctx.fillRect(-23, -57, 46 * pct, 4);
  }

  ctx.restore();
}

function drawEnemy(ctx: CanvasRenderingContext2D, e: EnemyEntity, now: number): void {
  const isHit = now < e.hitFlashUntil;
  const bob = Math.sin(now * 0.012 + e.x) * 2.5;

  ctx.save();
  ctx.translate(e.x, e.y);

  // Telegraphed lunge windup indicator
  if (e.state === 'windup') {
    const ang = Math.atan2(e.targetY - e.y, e.targetX - e.x);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.92)';
    ctx.fillStyle = 'rgba(251, 113, 133, 0.22)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, e.radius + 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * 60, Math.sin(ang) * 60);
    ctx.stroke();

    ctx.fillStyle = '#fda4af';
    ctx.font = '800 16px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', 0, -e.radius - 16);
  }

  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 10, e.radius * 0.9, e.radius * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (e.kind === 'dakat_queen') {
    // DAKAT QUEEN ZARA (Rival Female Pirate Boss) — golden crown, crimson royal cloak, flowing dark hair & dual blades!
    const dir = Math.cos(e.facing) >= 0 ? 1 : -1;
    const aura = 0.25 + Math.sin(now * 0.008) * 0.12;

    // Crimson boss aura ring
    ctx.fillStyle = `rgba(244, 63, 94, ${aura.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 2, 30, 0, Math.PI * 2);
    ctx.fill();

    // Flowing royal crimson cloak behind her
    ctx.fillStyle = '#9f1239';
    ctx.strokeStyle = '#4c0519';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-14, -12 + bob);
    ctx.lineTo(-19, 14 + bob);
    ctx.lineTo(19, 14 + bob);
    ctx.lineTo(14, -12 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Dual gilded pirate cutlasses
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 15, -4 + bob);
      ctx.rotate(e.state === 'attack' ? side * 1.25 : side * 0.42);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(side * 12, -8, side * 24, -2);
      ctx.lineTo(side * 21, 4);
      ctx.quadraticCurveTo(side * 10, 1, 0, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f5be3b';
      ctx.fillRect(-3, -3, 6, 8);
      ctx.restore();
    }

    // Royal corsair armor tunic with gold trim
    ctx.fillStyle = isHit ? '#ffffff' : '#271224';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2.2;
    ctx.fillRect(-13, -12 + bob, 26, 24);
    ctx.strokeRect(-13, -12 + bob, 26, 24);
    ctx.fillStyle = '#f5be3b';
    ctx.fillRect(-13, 2 + bob, 26, 4);
    ctx.fillRect(-3, -12 + bob, 6, 24);

    // Flowing midnight hair behind head
    ctx.fillStyle = '#181022';
    ctx.fillRect(-13, -27 + bob, 26, 20);

    // Head
    ctx.fillStyle = isHit ? '#ffffff' : '#f1c29b';
    ctx.fillRect(-10, -28 + bob, 20, 16);
    ctx.strokeRect(-10, -28 + bob, 20, 16);

    // Side hair locks
    ctx.fillStyle = '#1f122e';
    ctx.fillRect(-12, -26 + bob, 4, 15);
    ctx.fillRect(8, -26 + bob, 4, 15);

    // Golden Pirate Queen Crown with ruby gem
    ctx.fillStyle = '#f5be3b';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-10, -27 + bob);
    ctx.lineTo(-9, -36 + bob);
    ctx.lineTo(-4, -31 + bob);
    ctx.lineTo(0, -38 + bob);
    ctx.lineTo(4, -31 + bob);
    ctx.lineTo(9, -36 + bob);
    ctx.lineTo(10, -27 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(-2, -33 + bob, 4, 4);

    // Fierce eyes & crimson lip accent
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(dir * 1 - 6, -21 + bob, 3.5, 3);
    ctx.fillRect(dir * 1 + 2.5, -21 + bob, 3.5, 3);
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(-3, -15 + bob, 6, 2);

    // Prominent Boss Nameplate
    ctx.font = '800 11px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(15, 8, 12, 0.94)';
    ctx.strokeText('DAKAT QUEEN ZARA', 0, -45);
    ctx.fillStyle = '#fde047';
    ctx.fillText('DAKAT QUEEN ZARA', 0, -45);
  } else if (e.kind === 'dakat') {
    // ISLAND DAKAT (Sea Bandit Raider) — fierce voxel pirate with red bandanna, eye-mask & curved cutlass!
    const dir = Math.cos(e.facing) >= 0 ? 1 : -1;

    // Curved steel cutlass machete held out aggressively
    ctx.save();
    ctx.translate(dir * 12, -3 + bob);
    ctx.rotate(e.state === 'attack' ? dir * 1.1 : dir * 0.35);
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(10, -6, 20, -2);
    ctx.lineTo(18, 3);
    ctx.quadraticCurveTo(9, 1, 0, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-2, -3, 4, 8);
    ctx.restore();

    // Dark bandit tunic + crimson waist sash
    ctx.fillStyle = isHit ? '#ffffff' : '#1e1b22';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 2;
    ctx.fillRect(-10, -10 + bob, 20, 20);
    ctx.strokeRect(-10, -10 + bob, 20, 20);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-10, 2 + bob, 20, 4);

    // Blocky head + crimson Dakat bandana & dark mask
    ctx.fillStyle = isHit ? '#ffffff' : '#e0a97d';
    ctx.fillRect(-9, -24 + bob, 18, 15);
    ctx.strokeRect(-9, -24 + bob, 18, 15);
    // Crimson head bandana with fluttering tails
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-10, -26 + bob, 20, 7);
    ctx.fillRect(dir * -14, -22 + bob, 5, 7);
    // Black bandit face mask over mouth/nose
    ctx.fillStyle = '#18181b';
    ctx.fillRect(-9, -15 + bob, 18, 6);
    // Intense eyes
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-5, -19 + bob, 3, 2.5);
    ctx.fillRect(2, -19 + bob, 3, 2.5);

    // Crisp "DAKAT" label when active/chasing
    if (e.state !== 'idle') {
      ctx.font = '700 10px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15, 10, 10, 0.9)';
      ctx.strokeText('ISLAND DAKAT', 0, -32);
      ctx.fillStyle = '#fda4af';
      ctx.fillText('ISLAND DAKAT', 0, -32);
    }
  } else if (e.kind === 'crab') {
    ctx.fillStyle = isHit ? '#ffffff' : '#ef4444';
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, bob, 15, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isHit ? '#ffffff' : '#f97316';
    ctx.beginPath();
    ctx.arc(-14, -7 + bob, 6, 0, Math.PI * 2);
    ctx.arc(14, -7 + bob, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(-5, -5 + bob, 2.2, 0, Math.PI * 2);
    ctx.arc(5, -5 + bob, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === 'boar') {
    ctx.fillStyle = isHit ? '#ffffff' : '#7c4a2d';
    ctx.strokeStyle = '#361f12';
    ctx.lineWidth = 2;
    ctx.fillRect(-18, -12 + bob, 36, 22);
    ctx.strokeRect(-18, -12 + bob, 36, 22);
    const dir = Math.cos(e.facing) >= 0 ? 1 : -1;
    ctx.fillStyle = '#d6a488';
    ctx.fillRect(dir * 12, -4 + bob, 9, 9);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(dir * 18, -3 + bob, 5, 3);
    ctx.fillStyle = '#111';
    ctx.fillRect(dir * 7, -8 + bob, 3, 3);
  } else if (e.kind === 'stalker') {
    ctx.fillStyle = isHit ? '#ffffff' : 'rgba(59, 16, 94, 0.92)';
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -4 + bob, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f472b6';
    ctx.fillRect(-6, -8 + bob, 4, 4);
    ctx.fillRect(2, -8 + bob, 4, 4);
  } else {
    ctx.fillStyle = isHit ? '#ffffff' : '#6b7280';
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2.5;
    ctx.fillRect(-22, -22 + bob, 44, 36);
    ctx.strokeRect(-22, -22 + bob, 44, 36);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-6, -10 + bob, 12, 12);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-12, -16 + bob, 5, 4);
    ctx.fillRect(7, -16 + bob, 5, 4);
  }

  if (e.hp < e.maxHp || e.kind === 'dakat_queen') {
    const pct = Math.max(0, e.hp / e.maxHp);
    const barW = e.kind === 'dakat_queen' ? 56 : 36;
    const barY = e.kind === 'dakat_queen' ? -e.radius - 18 : -e.radius - 13;
    ctx.fillStyle = 'rgba(15, 12, 10, 0.85)';
    ctx.fillRect(-barW / 2, barY, barW, 6);
    ctx.fillStyle = e.kind === 'dakat_queen' ? '#f5be3b' : '#fb7185';
    ctx.fillRect(-barW / 2 + 1, barY + 1, (barW - 2) * pct, 4);
  }

  ctx.restore();
}

function drawCompanionMaya(
  ctx: CanvasRenderingContext2D,
  comp: CompanionState,
  now: number
): void {
  const isSitting = comp.sittingFire;
  const breath = Math.sin(now * 0.004) * 1.1;
  const bob = isSitting ? breath : Math.sin(comp.walkCycle * 10) * 2;
  const starlight = comp.bondLevel >= 3;

  ctx.save();
  ctx.translate(comp.x, comp.y);

  // If trapped awaiting rescue, draw pulsing rose rescue ring!
  if (!comp.rescued) {
    const pulse = 0.45 + Math.sin(now * 0.007) * 0.3;
    ctx.strokeStyle = `rgba(251, 113, 133, ${pulse.toFixed(3)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 26 + Math.sin(now * 0.007) * 4, 0, Math.PI * 2);
    ctx.stroke();
  } else if (starlight) {
    // Subtle Starlight Bond aura at Lv 3+
    const glow = 0.16 + Math.sin(now * 0.006) * 0.08;
    ctx.fillStyle = `rgba(251, 113, 133, ${glow.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 2, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, isSitting ? 8 : 12, 13, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSitting) {
    // Sitting warmly beside the player at the bonfire
    ctx.fillStyle = '#3f352c';
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-8, 2, 6, 8);
    ctx.strokeRect(-8, 2, 6, 8);
    ctx.fillRect(2, 2, 6, 8);
    ctx.strokeRect(2, 2, 6, 8);

    // Flowing dark hair back
    ctx.fillStyle = '#2d1a14';
    ctx.fillRect(-11, -22 + bob, 22, 18);

    // Rose-coral navigator cloak & tunic
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(-10, -10 + bob, 20, 15);
    ctx.strokeRect(-10, -10 + bob, 20, 15);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(-9, -10 + bob, 18, 3);

    // Hands warming toward fire
    ctx.fillStyle = '#f8cfa6';
    ctx.fillRect(-7, 1 + bob, 4.5, 5);
    ctx.fillRect(2.5, 1 + bob, 4.5, 5);

    // Head + braided locks + coral hibiscus flower
    ctx.fillStyle = '#f8cfa6';
    ctx.fillRect(-8.5, -23 + bob, 17, 13);
    ctx.strokeRect(-8.5, -23 + bob, 17, 13);
    ctx.fillStyle = '#2d1a14';
    ctx.fillRect(-9.5, -25 + bob, 19, 5);
    ctx.fillRect(-10, -21 + bob, 3.5, 11);
    ctx.fillRect(6.5, -21 + bob, 3.5, 11);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(4, -26 + bob, 5, 5);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(5.5, -24.5 + bob, 2, 2);

    // Warm eyes
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(-4.5, -16 + bob, 2.5, 2.5);
    ctx.fillRect(2, -16 + bob, 2.5, 2.5);
  } else {
    // Navigator Bow held at side
    const bowAngle = comp.facing;
    ctx.save();
    ctx.translate(Math.cos(bowAngle) * 13, Math.sin(bowAngle) * 13 - 4 + bob);
    ctx.rotate(bowAngle);
    ctx.strokeStyle = starlight ? '#fde047' : '#a16207';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 10, -1.1, 1.1);
    ctx.stroke();
    ctx.strokeStyle = starlight ? '#f9a8d4' : '#e2e8f0';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(-1.1) * 10, Math.sin(-1.1) * 10);
    ctx.lineTo(Math.cos(1.1) * 10, Math.sin(1.1) * 10);
    ctx.stroke();
    ctx.restore();

    // Flowing hair silhouette behind shoulders
    ctx.fillStyle = '#2d1a14';
    ctx.fillRect(-11, -22 + bob, 22, 20);

    // Animated legs
    const legSwing = Math.sin(comp.walkCycle * 10) * 3;
    ctx.fillStyle = '#442c24';
    ctx.fillRect(-6.5, 6 + legSwing * 0.4, 4.5, 7);
    ctx.fillRect(2, 6 - legSwing * 0.4, 4.5, 7);

    // Navigator Rose-Gold Tunic & Sash
    ctx.fillStyle = '#e11d48';
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 1.9;
    ctx.fillRect(-9.5, -10 + bob, 19, 17);
    ctx.strokeRect(-9.5, -10 + bob, 19, 17);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-9.5, 1 + bob, 19, 3);

    // Head + braided locks + island hibiscus flower
    ctx.fillStyle = '#f8cfa6';
    ctx.fillRect(-8.5, -24 + bob, 17, 14);
    ctx.strokeRect(-8.5, -24 + bob, 17, 14);
    ctx.fillStyle = '#2d1a14';
    ctx.fillRect(-9.5, -26 + bob, 19, 5);
    ctx.fillRect(-10, -22 + bob, 3.5, 13);
    ctx.fillRect(6.5, -22 + bob, 3.5, 13);
    // Hibiscus hair blossom
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(4, -27 + bob, 5, 5);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(5.5, -25.5 + bob, 2, 2);

    const ex = Math.cos(comp.facing) * 2.5;
    const ey = Math.sin(comp.facing) * 1.4;
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(ex - 4.5, -17 + bob + ey, 2.5, 2.5);
    ctx.fillRect(ex + 2, -17 + bob + ey, 2.5, 2.5);
  }

  // Companion Nameplate
  ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(15, 12, 10, 0.9)';
  const tag = comp.rescued ? `${comp.name} · ♥${comp.bondLevel}` : `${comp.name} (Rescue!)`;
  ctx.strokeText(tag, 0, -33);
  ctx.fillStyle = comp.rescued ? '#fbcfe8' : '#fde047';
  ctx.fillText(tag, 0, -33);

  // Floating Speech Bubble
  const activeSpeech =
    comp.speechText && now < comp.speechUntil
      ? comp.speechText
      : !comp.rescued
        ? 'Help! Dakats trapped me!'
        : null;

  if (activeSpeech) {
    ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
    const tw = ctx.measureText(activeSpeech).width + 16;
    ctx.fillStyle = 'rgba(24, 15, 20, 0.93)';
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-tw / 2, -62, tw, 22, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff1f2';
    ctx.fillText(activeSpeech, 0, -47);
  }

  ctx.restore();
}

function drawSurvivor(
  ctx: CanvasRenderingContext2D,
  p: {
    x: number;
    y: number;
    facing: number;
    color: string;
    avatarStyle?: AvatarStyle;
    name: string;
    toolTier: 1 | 2 | 3;
    hasLantern: boolean;
    walkCycle: number;
    swingProgress: number;
    isLocal: boolean;
    isHurt: boolean;
    dashing: boolean;
    activity: PlayerActivity;
    now: number;
    pingText?: string;
    hp?: number;
    maxHp?: number;
    isRival?: boolean;
  }
): void {
  const style: AvatarStyle = p.avatarStyle ?? 'explorer';
  const isSitting = p.activity === 'sitting_fire';
  const breath = Math.sin(p.now * 0.0035) * 1.1;
  const bob = isSitting ? breath : Math.sin(p.walkCycle * 10) * 2.2;

  ctx.save();
  ctx.translate(p.x, p.y);

  if (p.dashing) {
    ctx.fillStyle = 'rgba(255, 245, 210, 0.32)';
    ctx.beginPath();
    ctx.arc(-Math.cos(p.facing) * 12, -Math.sin(p.facing) * 12, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, isSitting ? 8 : 12, 14, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSitting) {
    // REALISTIC SEATED POSE BEHIND THE BONFIRE — seated on log, knees bent, hands warming toward the flames!
    const flicker = 0.22 + Math.sin(p.now * 0.018) * 0.09;

    // Legs / boots tucked forward toward fire
    ctx.fillStyle = '#3f352c';
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 1.8;
    ctx.fillRect(-9, 2, 7, 9);
    ctx.strokeRect(-9, 2, 7, 9);
    ctx.fillRect(2, 2, 7, 9);
    ctx.strokeRect(2, 2, 7, 9);

    // Explorer backpack resting on back
    ctx.fillStyle = '#8b5a2b';
    ctx.fillRect(-11, -13 + bob, 22, 11);
    ctx.strokeRect(-11, -13 + bob, 22, 11);

    // Seated torso
    ctx.fillStyle = p.color;
    ctx.fillRect(-10, -11 + bob, 20, 16);
    ctx.strokeRect(-10, -11 + bob, 20, 16);

    // Hands stretched slightly forward warming by the bonfire flames!
    const rub = Math.sin(p.now * 0.006) * 1.2;
    ctx.fillStyle = '#fbd3a9';
    ctx.fillRect(-8, 1 + bob + rub, 5, 6);
    ctx.strokeRect(-8, 1 + bob + rub, 5, 6);
    ctx.fillRect(3, 1 + bob - rub, 5, 6);
    ctx.strokeRect(3, 1 + bob - rub, 5, 6);

    // Blocky Minecraft-style head facing forward into firelight (with Heroine/Queen styling!)
    if (style === 'heroine' || style === 'queen') {
      ctx.fillStyle = '#331d15';
      ctx.fillRect(-11, -24 + bob, 22, 16);
    }
    ctx.fillStyle = '#fbd3a9';
    ctx.fillRect(-9, -24 + bob, 18, 14);
    ctx.strokeRect(-9, -24 + bob, 18, 14);
    if (style === 'heroine') {
      ctx.fillStyle = '#331d15';
      ctx.fillRect(-10, -26 + bob, 20, 5);
      ctx.fillRect(-10, -21 + bob, 3, 11);
      ctx.fillRect(7, -21 + bob, 3, 11);
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(4, -27 + bob, 5, 5);
    } else if (style === 'queen') {
      ctx.fillStyle = '#291522';
      ctx.fillRect(-10, -26 + bob, 20, 5);
      ctx.fillRect(-10, -21 + bob, 3, 12);
      ctx.fillRect(7, -21 + bob, 3, 12);
      ctx.fillStyle = '#f5be3b';
      ctx.fillRect(-7, -30 + bob, 14, 5);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-2, -29 + bob, 4, 3);
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(-9, -25 + bob, 18, 5);
    }
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(-5, -17 + bob, 2.5, 2.5);
    ctx.fillRect(2.5, -17 + bob, 2.5, 2.5);

    // Realistic flickering warm orange firelight cast onto the front of face, tunic & hands!
    ctx.fillStyle = `rgba(255, 165, 60, ${flicker.toFixed(3)})`;
    ctx.fillRect(-9, -18 + bob, 18, 25);
  } else {
    // Active standing/walking voxel-styled survivor
    if (p.swingProgress > 0) {
      const arcAlpha = Math.sin(p.swingProgress * Math.PI) * 0.72;
      const radius = p.toolTier === 3 ? 52 : p.toolTier === 2 ? 44 : 38;
      ctx.strokeStyle =
        p.toolTier === 3
          ? `rgba(192, 132, 252, ${arcAlpha})`
          : p.toolTier === 2
            ? `rgba(56, 189, 248, ${arcAlpha})`
            : `rgba(255, 244, 214, ${arcAlpha})`;
      ctx.lineWidth = p.toolTier === 3 ? 9 : 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, -4, radius, p.facing - 1.05, p.facing + 1.05);
      ctx.stroke();
    }

    const swingOffset = p.swingProgress > 0 ? Math.sin(p.swingProgress * Math.PI) * 1.45 - 0.65 : 0.3;
    const toolAngle = p.facing + swingOffset;
    ctx.save();
    ctx.translate(Math.cos(toolAngle) * 14, Math.sin(toolAngle) * 14 - 4 + bob);
    ctx.rotate(toolAngle);
    ctx.strokeStyle = '#784824';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(18, 0);
    ctx.stroke();
    ctx.fillStyle = p.toolTier === 3 ? '#c084fc' : p.toolTier === 2 ? '#cbd5e1' : '#94a3b8';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
    ctx.fillRect(14, -7, 8, 14);
    ctx.strokeRect(14, -7, 8, 14);
    ctx.restore();

    // Explorer backpack
    ctx.fillStyle = '#8b5a2b';
    ctx.strokeStyle = '#3b2411';
    ctx.lineWidth = 1.8;
    ctx.fillRect(-13, -10 + bob, 9, 14);
    ctx.strokeRect(-13, -10 + bob, 9, 14);

    // Blocky legs animated with walk cycle
    const legSwing = Math.sin(p.walkCycle * 10) * 3;
    ctx.fillStyle = '#3f352c';
    ctx.fillRect(-7, 6 + legSwing * 0.4, 5, 7);
    ctx.fillRect(2, 6 - legSwing * 0.4, 5, 7);

    // Royal cape for Island Queen or flowing hair back for Heroine
    if (style === 'queen') {
      ctx.fillStyle = '#be123c';
      ctx.strokeStyle = '#4c0519';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-12, -8 + bob, 24, 18);
      ctx.strokeRect(-12, -8 + bob, 24, 18);
    }
    if (style === 'heroine' || style === 'queen') {
      ctx.fillStyle = style === 'queen' ? '#291522' : '#331d15';
      ctx.fillRect(-11, -24 + bob, 22, 20);
    }

    // Blocky tunic body
    ctx.fillStyle = p.isHurt ? '#ffffff' : p.color;
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 2;
    ctx.fillRect(-10, -10 + bob, 20, 18);
    ctx.strokeRect(-10, -10 + bob, 20, 18);
    if (style === 'heroine' || style === 'queen') {
      // Gold waist sash accent
      ctx.fillStyle = '#fde047';
      ctx.fillRect(-10, 1 + bob, 20, 3);
    }

    // Blocky Minecraft-inspired head + Heroine/Queen/Explorer headgear
    ctx.fillStyle = p.isHurt ? '#ffffff' : '#fbd3a9';
    ctx.fillRect(-9, -25 + bob, 18, 15);
    ctx.strokeRect(-9, -25 + bob, 18, 15);

    if (style === 'heroine') {
      ctx.fillStyle = '#331d15';
      ctx.fillRect(-10, -27 + bob, 20, 5);
      ctx.fillRect(-10.5, -22 + bob, 3.5, 13);
      ctx.fillRect(7, -22 + bob, 3.5, 13);
      // Hibiscus blossom hair clip
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(4, -28 + bob, 5, 5);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(5.5, -26.5 + bob, 2, 2);
    } else if (style === 'queen') {
      ctx.fillStyle = '#291522';
      ctx.fillRect(-10, -27 + bob, 20, 5);
      ctx.fillRect(-10.5, -22 + bob, 3.5, 13);
      ctx.fillRect(7, -22 + bob, 3.5, 13);
      // Golden Island Queen Tiara
      ctx.fillStyle = '#f5be3b';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-8, -26 + bob);
      ctx.lineTo(-7, -33 + bob);
      ctx.lineTo(-3, -29 + bob);
      ctx.lineTo(0, -35 + bob);
      ctx.lineTo(3, -29 + bob);
      ctx.lineTo(7, -33 + bob);
      ctx.lineTo(8, -26 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-1.5, -31 + bob, 3, 3);
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(-9, -26 + bob, 18, 5);
    }

    const ex = Math.cos(p.facing) * 2.8;
    const ey = Math.sin(p.facing) * 1.6;
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(ex - 4.5, -18 + bob + ey, 2.5, 2.5);
    ctx.fillRect(ex + 2, -18 + bob + ey, 2.5, 2.5);

    if (p.hasLantern) {
      ctx.fillStyle = '#fde047';
      ctx.fillRect(9, -4 + bob, 5, 6);
    }
  }

  // Nameplate & PvP Health Bar for remote survivors
  if (!p.isLocal) {
    ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15,12,10,0.88)';
    const label = isSitting ? `${p.name} (Warming Up)` : p.name;
    const labelY = p.isRival ? -39 : -32;
    ctx.strokeText(label, 0, labelY);
    ctx.fillStyle = p.isRival ? '#fda4af' : '#f8f2e8';
    ctx.fillText(label, 0, labelY);

    if (p.isRival && p.hp !== undefined && p.maxHp) {
      const pct = Math.max(0, Math.min(1, p.hp / p.maxHp));
      ctx.fillStyle = 'rgba(15, 12, 10, 0.86)';
      ctx.fillRect(-19, -34, 38, 6);
      ctx.fillStyle = pct > 0.45 ? '#fb7185' : '#ef4444';
      ctx.fillRect(-18, -33, 36 * pct, 4);
    }

    if (p.pingText) {
      const tw = ctx.measureText(p.pingText).width + 14;
      ctx.fillStyle = 'rgba(20,17,14,0.92)';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-tw / 2, -68, tw, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff8eb';
      ctx.fillText(p.pingText, 0, -53);
    }
  }

  ctx.restore();
}

function drawBuildGhost(
  ctx: CanvasRenderingContext2D,
  kind: StructureKind,
  x: number,
  y: number,
  valid: boolean,
  now: number
): void {
  const recipe = STRUCTURE_RECIPES[kind];
  ctx.save();
  ctx.translate(x, y);

  const rangeRadius =
    kind === 'watchtower'
      ? 260
      : kind === 'campfire'
        ? 240
        : kind === 'house'
          ? 200
          : kind === 'beacon'
            ? 340
            : 0;
  if (rangeRadius > 0) {
    ctx.strokeStyle = valid ? 'rgba(52, 211, 153, 0.38)' : 'rgba(251, 113, 133, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, rangeRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const pulse = 0.8 + Math.sin(now * 0.008) * 0.15;
  ctx.fillStyle = valid
    ? `rgba(52, 211, 153, ${0.28 * pulse})`
    : `rgba(251, 113, 133, ${0.32 * pulse})`;
  ctx.strokeStyle = valid ? '#34d399' : '#fb7185';
  ctx.lineWidth = 2.5;
  ctx.fillRect(-recipe.radius, -recipe.radius, recipe.radius * 2, recipe.radius * 2);
  ctx.strokeRect(-recipe.radius, -recipe.radius, recipe.radius * 2, recipe.radius * 2);

  ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = valid ? '#d1fae5' : '#ffe4e6';
  ctx.fillText(valid ? `Click to build ${recipe.name}` : 'Cannot build here', 0, -recipe.radius - 10);

  ctx.restore();
}
