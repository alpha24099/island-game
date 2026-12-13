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
  hostile?: boolean;
  damage?: number;
  speed?: number;
  label?: string;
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

  // 1. Smooth high-resolution organic tropical battleground terrain
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(terrainCanvas, 0, 0, WORLD_SIZE, WORLD_SIZE);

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
      draw: () => drawResourceNode(ctx, node, now, shadowDx, shadowDy, state.islandIndex ?? 0),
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
    if (proj.hostile) {
      ctx.fillStyle = proj.color;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.arc(2, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = proj.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-13, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();
      ctx.fillStyle = '#fff1f2';
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(4, -4);
      ctx.lineTo(4, 4);
      ctx.closePath();
      ctx.fill();
    } else {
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
    }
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
  shadowDy: number,
  islandIndex = 0
): void {
  const damaged = node.hp < node.maxHp;
  const sway = Math.sin(now * 0.002 + node.x * 0.025 + node.y * 0.01) * 3.2;
  const leanDir = (node.variant % 2 === 0 ? 1 : -1) * (0.75 + (node.variant % 3) * 0.2);

  ctx.save();
  ctx.translate(node.x, node.y);

  // Realistic soft dappled sun-cast ground shadow
  const shadowGrad = ctx.createRadialGradient(
    shadowDx * 0.85,
    shadowDy + 2,
    node.radius * 0.15,
    shadowDx * 0.85,
    shadowDy + 2,
    node.radius * 1.38
  );
  shadowGrad.addColorStop(0, 'rgba(8, 18, 14, 0.38)');
  shadowGrad.addColorStop(0.65, 'rgba(8, 18, 14, 0.22)');
  shadowGrad.addColorStop(1, 'rgba(8, 18, 14, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(
    shadowDx * 0.85,
    shadowDy + 2,
    node.radius * 1.35,
    node.radius * 0.72,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  if (node.kind === 'palm_tree') {
    // Realistic Free Fire Bermuda coastal palm tree — organic curved ringed trunk & feathered tropical fronds
    const crownX = leanDir * 14 + sway * 0.55;
    const crownY = -52;

    // Ground roots & sandy mound
    ctx.fillStyle = '#5c3c20';
    ctx.beginPath();
    ctx.ellipse(0, 2, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Curved tapering organic trunk built from smooth ringed bark segments
    const segments = 9;
    for (let i = 0; i < segments; i++) {
      const t0 = i / segments;
      const t1 = (i + 1) / segments;
      const bx0 = leanDir * (t0 * t0) * 14 + sway * t0 * 0.55;
      const by0 = -t0 * 52;
      const bx1 = leanDir * (t1 * t1) * 14 + sway * t1 * 0.55;
      const by1 = -t1 * 52;
      const w0 = 6.8 - t0 * 2.8;
      const w1 = 6.8 - t1 * 2.8;

      ctx.fillStyle = i % 2 === 0 ? '#8c6038' : '#7a512d';
      ctx.beginPath();
      ctx.moveTo(bx0 - w0, by0);
      ctx.lineTo(bx1 - w1, by1);
      ctx.lineTo(bx1 + w1, by1);
      ctx.lineTo(bx0 + w0, by0);
      ctx.closePath();
      ctx.fill();

      // Sunlit left bark rim & dark bark ring crease
      ctx.fillStyle = 'rgba(232, 188, 132, 0.34)';
      ctx.beginPath();
      ctx.moveTo(bx0 - w0, by0);
      ctx.lineTo(bx1 - w1, by1);
      ctx.lineTo(bx1 - w1 * 0.25, by1);
      ctx.lineTo(bx0 - w0 * 0.25, by0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(44, 26, 12, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx1 - w1, by1);
      ctx.lineTo(bx1 + w1, by1);
      ctx.stroke();
    }

    // Realistic coconut cluster nestled under the fronds
    const coconuts: Array<[number, number]> = [
      [-5, 4],
      [4, 5],
      [0, 8],
    ];
    for (const [cx, cy] of coconuts) {
      ctx.fillStyle = '#4e2b14';
      ctx.beginPath();
      ctx.arc(crownX + cx, crownY + cy, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7c4a26';
      ctx.beginPath();
      ctx.arc(crownX + cx - 1.2, crownY + cy - 1.2, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7 lush arching feathered palm fronds with central ribs & tropical sun highlights
    const frondColors =
      islandIndex === 1
        ? ['#2d8a58', '#44ab6e', '#f472b6']
        : islandIndex === 2
          ? ['#2c6e78', '#4b939e', '#dbeafe']
          : islandIndex >= 3
            ? ['#5a7a38', '#7d9e44', '#d97706']
            : ['#1f7a38', '#32a34c', '#65d16e'];

    const frondCount = 7;
    for (let i = 0; i < frondCount; i++) {
      const baseAngle = (i / frondCount) * Math.PI * 2 + 0.25 + sway * 0.018;
      const frondLen = 30 + (i % 2) * 5;
      ctx.save();
      ctx.translate(crownX, crownY);
      ctx.rotate(baseAngle);

      // Outer lush feathered leaf blade silhouette
      ctx.fillStyle = i % 2 === 0 ? frondColors[0] : frondColors[1];
      ctx.strokeStyle = 'rgba(14, 48, 22, 0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(frondLen * 0.38, -11, frondLen, -1);
      ctx.quadraticCurveTo(frondLen * 0.72, 2, frondLen * 0.84, 5);
      ctx.quadraticCurveTo(frondLen * 0.44, 10, 0, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sunlit upper frond leaflets highlight
      ctx.fillStyle = frondColors[2];
      ctx.globalAlpha = islandIndex === 1 && i % 2 === 1 ? 0.55 : 0.42;
      ctx.beginPath();
      ctx.moveTo(3, -1);
      ctx.quadraticCurveTo(frondLen * 0.42, -8, frondLen * 0.86, -1.5);
      ctx.quadraticCurveTo(frondLen * 0.42, -1.5, 3, 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      // Central palm rib
      ctx.strokeStyle = 'rgba(182, 224, 134, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(frondLen * 0.5, -2.5, frondLen * 0.92, -0.5);
      ctx.stroke();
      ctx.restore();
    }

    // Soft bright crown heart
    ctx.fillStyle = frondColors[2];
    ctx.beginPath();
    ctx.arc(crownX, crownY, 3.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (node.kind === 'jungle_tree') {
    // Realistic Free Fire battleground banyan / rainforest canopy tree (adapts to all 4 island biomes)
    const canopyTheme =
      islandIndex === 1
        ? {
            deep: '#831843',
            mid: '#db2777',
            bright: '#f9a8d4',
            highlight: '#ffe4ef',
            trunk: '#5b3926',
          }
        : islandIndex === 2
          ? {
              deep: '#1b4353',
              mid: '#2f6d7e',
              bright: '#7dd3fc',
              highlight: '#f0f9ff',
              trunk: '#47362e',
            }
          : islandIndex >= 3
            ? {
                deep: '#45281c',
                mid: '#854d0e',
                bright: '#d97706',
                highlight: '#fcd34d',
                trunk: '#3b241c',
              }
            : {
                deep: '#15542b',
                mid: '#248240',
                bright: '#46b557',
                highlight: '#8ae070',
                trunk: '#573620',
              };

    // Flared organic tree roots & shaded gnarled trunk
    ctx.fillStyle = canopyTheme.trunk;
    ctx.strokeStyle = '#26160c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-13, 6);
    ctx.quadraticCurveTo(-7, -2, -7, -26);
    ctx.lineTo(7, -26);
    ctx.quadraticCurveTo(7, -2, 13, 6);
    ctx.quadraticCurveTo(4, 3, 0, 7);
    ctx.quadraticCurveTo(-4, 3, -13, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bark sunlight edge
    ctx.fillStyle = 'rgba(196, 148, 102, 0.28)';
    ctx.fillRect(-5, -24, 3.5, 26);

    const sx = sway * 0.42;
    // Deep lower foliage shadow cluster
    const baseLobes: Array<[number, number, number]> = [
      [-18 + sx * 0.5, -30, 17],
      [18 + sx * 0.5, -29, 16],
      [0 + sx * 0.5, -26, 20],
      [-12 + sx * 0.7, -42, 17],
      [13 + sx * 0.7, -41, 16],
    ];
    ctx.fillStyle = canopyTheme.deep;
    for (const [lx, ly, lr] of baseLobes) {
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rich mid-canopy leafy volumes
    const midLobes: Array<[number, number, number]> = [
      [-15 + sx * 0.7, -36, 15],
      [15 + sx * 0.7, -35, 14.5],
      [0 + sx * 0.85, -44, 18],
      [-6 + sx * 0.8, -32, 14],
      [8 + sx * 0.8, -33, 13],
    ];
    ctx.fillStyle = canopyTheme.mid;
    for (const [lx, ly, lr] of midLobes) {
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sunlit bright upper foliage crown clusters (NW sunlight direction)
    const brightLobes: Array<[number, number, number]> = [
      [-12 + sx * 0.9, -43, 11.5],
      [4 + sx, -50, 12],
      [-3 + sx * 0.9, -39, 10.5],
      [11 + sx * 0.85, -40, 9.5],
    ];
    ctx.fillStyle = canopyTheme.bright;
    for (const [lx, ly, lr] of brightLobes) {
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp sunlit leaf-tip dapple highlights
    ctx.fillStyle = canopyTheme.highlight;
    ctx.globalAlpha = 0.72;
    const flecks: Array<[number, number, number]> = [
      [-13 + sx, -47, 5.2],
      [-2 + sx, -53, 5.8],
      [7 + sx, -46, 4.4],
      [-7 + sx, -40, 4],
    ];
    for (const [fx, fy, fr] of flecks) {
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (node.kind === 'berry_bush') {
    // Organic lush berry shrub with layered foliage & glossy ripe berries
    const shrubLobes: Array<[number, number, number, string]> = [
      [-10, -5, 11, '#185e2e'],
      [10, -5, 11, '#185e2e'],
      [0, -9, 13, '#227c3d'],
      [-7, -12, 9.5, '#2fa34e'],
      [6, -11, 9, '#2fa34e'],
      [-2, -14, 7.5, '#4fc966'],
    ];
    for (const [lx, ly, lr, col] of shrubLobes) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
    }
    // Glossy red tropical berries & tiny blossom buds
    const berries: Array<[number, number]> = [
      [-9, -8],
      [6, -10],
      [0, -4],
      [9, -3],
      [-4, -15],
      [3, -15],
    ];
    for (const [bx, by] of berries) {
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc(bx, by, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fecdd3';
      ctx.beginPath();
      ctx.arc(bx - 1, by - 1, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (node.kind === 'stone_rock') {
    // Organic multi-faceted coastal boulder with moss & sunlit ridges
    ctx.fillStyle = '#6c747e';
    ctx.strokeStyle = '#2d333b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-20, 4);
    ctx.lineTo(-17, -11);
    ctx.lineTo(-4, -19);
    ctx.lineTo(13, -15);
    ctx.lineTo(21, -2);
    ctx.lineTo(16, 9);
    ctx.lineTo(-12, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sunlit NW top rock facet
    ctx.fillStyle = '#a5aeb8';
    ctx.beginPath();
    ctx.moveTo(-16, -9);
    ctx.lineTo(-4, -18);
    ctx.lineTo(10, -13);
    ctx.lineTo(2, -4);
    ctx.lineTo(-12, -2);
    ctx.closePath();
    ctx.fill();

    // Shaded SE rock face
    ctx.fillStyle = '#4f5761';
    ctx.beginPath();
    ctx.moveTo(2, -4);
    ctx.lineTo(13, -14);
    ctx.lineTo(20, -2);
    ctx.lineTo(15, 8);
    ctx.lineTo(-2, 8);
    ctx.closePath();
    ctx.fill();

    // Organic tropical moss patch
    ctx.fillStyle = 'rgba(72, 148, 72, 0.72)';
    ctx.beginPath();
    ctx.ellipse(-8, -11, 6, 3.2, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (node.kind === 'iron_vein') {
    // Organic dark basalt ore outcrop with gleaming metallic copper-iron seams
    ctx.fillStyle = '#4e545e';
    ctx.strokeStyle = '#20242b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-21, 5);
    ctx.lineTo(-17, -12);
    ctx.lineTo(-3, -20);
    ctx.lineTo(15, -14);
    ctx.lineTo(21, 0);
    ctx.lineTo(14, 10);
    ctx.lineTo(-13, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#747c87';
    ctx.beginPath();
    ctx.moveTo(-15, -10);
    ctx.lineTo(-3, -18);
    ctx.lineTo(10, -12);
    ctx.lineTo(0, -4);
    ctx.closePath();
    ctx.fill();

    // Gleaming metallic ore veins
    const veins: Array<[number, number, number, number]> = [
      [-11, -8, 8, 5],
      [4, -7, 9, 5.5],
      [-3, 1, 8, 4.5],
    ];
    for (const [vx, vy, vw, vh] of veins) {
      ctx.fillStyle = '#d49562';
      ctx.beginPath();
      ctx.ellipse(vx, vy, vw * 0.55, vh * 0.55, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde6c4';
      ctx.beginPath();
      ctx.ellipse(vx - 1.2, vy - 1, vw * 0.24, vh * 0.22, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (node.kind === 'crystal_spire') {
    const pulse = 0.75 + Math.sin(now * 0.005 + node.x) * 0.25;
    ctx.fillStyle = `rgba(192, 132, 252, ${0.28 * pulse})`;
    ctx.beginPath();
    ctx.arc(0, -10, 28, 0, Math.PI * 2);
    ctx.fill();

    const shards = [
      [-13, 5, -17, -19, -3, -2, '#7e22ce'],
      [11, 5, 18, -17, 4, -2, '#9333ea'],
      [-8, 6, 0, -30, 9, 6, '#c084fc'],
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
    // Realistic tactical wooden battleground supply crate with steel corner brackets
    ctx.fillStyle = '#9c6838';
    ctx.strokeStyle = '#3d2410';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-16, -15, 32, 26, 3);
    ctx.fill();
    ctx.stroke();

    // Horizontal weathered plank grooves
    ctx.strokeStyle = '#5c3818';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-15, -6);
    ctx.lineTo(15, -6);
    ctx.moveTo(-15, 3);
    ctx.lineTo(15, 3);
    ctx.stroke();

    // Diagonal structural brace
    ctx.strokeStyle = '#734822';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-13, -12);
    ctx.lineTo(13, 8);
    ctx.stroke();

    // Reinforced gunmetal steel corner brackets
    ctx.fillStyle = '#475569';
    ctx.fillRect(-16, -15, 6, 6);
    ctx.fillRect(10, -15, 6, 6);
    ctx.fillRect(-16, 5, 6, 6);
    ctx.fillRect(10, 5, 6, 6);
  }

  if (damaged) {
    const pct = Math.max(0, node.hp / node.maxHp);
    ctx.fillStyle = 'rgba(15, 12, 10, 0.8)';
    ctx.fillRect(-18, -60, 36, 5);
    ctx.fillStyle = '#f5b841';
    ctx.fillRect(-17, -59, 34 * pct, 3);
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

// Shared sculpted realistic human head & hair helpers for unmistakable male vs. female characters
function drawRealisticFemaleHead(
  ctx: CanvasRenderingContext2D,
  opts: {
    y: number;
    skin: string;
    hairDark: string;
    hairSheen: string;
    lipColor: string;
    eyeX: number;
    eyeY: number;
    hairSway: number;
    adornment: 'hibiscus' | 'tiara' | 'queen_crown';
    isHit?: boolean;
    scale?: number;
  }
): void {
  const sc = opts.scale ?? 1;
  ctx.save();
  ctx.translate(0, opts.y);
  ctx.scale(sc, sc);

  // Slender neck with warm shading
  ctx.fillStyle = opts.isHit ? '#ffffff' : '#dea985';
  ctx.beginPath();
  ctx.roundRect(-2.6, 5, 5.2, 5.5, 2);
  ctx.fill();

  // Flowing long wavy back hair locks swaying naturally in the tropical breeze
  ctx.fillStyle = opts.hairDark;
  ctx.beginPath();
  ctx.moveTo(-9.5, -5);
  ctx.quadraticCurveTo(-13.5 + opts.hairSway * 0.5, 4, -11.5 + opts.hairSway, 17);
  ctx.quadraticCurveTo(-5 + opts.hairSway * 0.6, 21, 0 + opts.hairSway * 0.5, 18.5);
  ctx.quadraticCurveTo(6 + opts.hairSway * 0.6, 21, 11.5 + opts.hairSway, 17);
  ctx.quadraticCurveTo(13.5 + opts.hairSway * 0.5, 4, 9.5, -5);
  ctx.arc(0, -5, 9.5, 0, Math.PI, true);
  ctx.closePath();
  ctx.fill();

  // Soft oval sculpted human face with delicate jawline & warm lighting
  const faceGrad = ctx.createRadialGradient(-2, -3, 1.5, 0, 0, 10);
  if (opts.isHit) {
    faceGrad.addColorStop(0, '#ffffff');
    faceGrad.addColorStop(1, '#ffffff');
  } else {
    faceGrad.addColorStop(0, '#ffe0c4');
    faceGrad.addColorStop(0.68, opts.skin);
    faceGrad.addColorStop(1, '#d69d78');
  }
  ctx.fillStyle = faceGrad;
  ctx.strokeStyle = 'rgba(74, 42, 26, 0.55)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(0, -9.2);
  ctx.bezierCurveTo(7.4, -9.2, 8.2, -1.5, 6.2, 3.8);
  ctx.quadraticCurveTo(3.2, 7.6, 0, 8);
  ctx.quadraticCurveTo(-3.2, 7.6, -6.2, 3.8);
  ctx.bezierCurveTo(-8.2, -1.5, -7.4, -9.2, 0, -9.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (!opts.isHit) {
    // Soft romantic rose-peach cheek blush
    ctx.fillStyle = 'rgba(244, 114, 148, 0.28)';
    ctx.beginPath();
    ctx.ellipse(-4.3 + opts.eyeX * 0.35, 1.4 + opts.eyeY * 0.3, 2.2, 1.25, 0, 0, Math.PI * 2);
    ctx.ellipse(4.3 + opts.eyeX * 0.35, 1.4 + opts.eyeY * 0.3, 2.2, 1.25, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive almond eyes with curved upper eyelashes, dark iris & bright white catchlight
    const ex = opts.eyeX;
    const ey = opts.eyeY;
    for (const side of [-1, 1]) {
      const cx = side * 3.1 + ex;
      const cy = -0.8 + ey;
      // Eye white
      ctx.fillStyle = '#fff9f5';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 2.05, 1.35, 0, 0, Math.PI * 2);
      ctx.fill();
      // Deep expressive iris
      ctx.fillStyle = opts.adornment === 'queen_crown' ? '#92400e' : '#261714';
      ctx.beginPath();
      ctx.arc(cx + ex * 0.15, cy, 1.15, 0, Math.PI * 2);
      ctx.fill();
      // Catchlight sparkle
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx - 0.35, cy - 0.4, 0.45, 0, Math.PI * 2);
      ctx.fill();
      // Curved upper eyelash & graceful arched brow
      ctx.strokeStyle = '#1b1110';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(cx - (side < 0 ? 2.4 : 2.0), cy - 0.3);
      ctx.quadraticCurveTo(cx, cy - 1.9, cx + (side > 0 ? 2.4 : 2.0), cy - 0.5);
      ctx.stroke();

      ctx.strokeStyle = opts.hairDark;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(cx - 1.9, cy - 2.6);
      ctx.quadraticCurveTo(cx, cy - 3.6, cx + 1.9, cy - 2.5);
      ctx.stroke();
    }

    // Soft rose-coral sculpted lips with warm gentle smile
    ctx.strokeStyle = opts.lipColor;
    ctx.lineWidth = 1.45;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-2.1 + ex * 0.45, 4.1 + ey * 0.3);
    ctx.quadraticCurveTo(ex * 0.45, 5.5 + ey * 0.3, 2.1 + ex * 0.45, 4.1 + ey * 0.3);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 210, 220, 0.55)';
    ctx.beginPath();
    ctx.arc(ex * 0.45, 4.6 + ey * 0.3, 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Swept parted bangs & soft wavy side strands framing cheekbones
  ctx.fillStyle = opts.hairDark;
  ctx.beginPath();
  ctx.moveTo(-8.8, -4.5);
  ctx.quadraticCurveTo(-5, -11.5, 0, -10.8);
  ctx.quadraticCurveTo(6.5, -11.5, 9, -4);
  ctx.quadraticCurveTo(4.2, -5.8, 1.5, -6.8);
  ctx.quadraticCurveTo(-3.5, -5.2, -8.8, -4.5);
  ctx.closePath();
  ctx.fill();

  // Flowing side hair locks framing cheeks down over shoulders
  ctx.beginPath();
  ctx.moveTo(-8.2, -5);
  ctx.quadraticCurveTo(-10.2, 2, -8.5 + opts.hairSway * 0.4, 11);
  ctx.quadraticCurveTo(-6.2, 4, -6.5, -3);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(8.2, -5);
  ctx.quadraticCurveTo(10.2, 2, 8.5 + opts.hairSway * 0.4, 11);
  ctx.quadraticCurveTo(6.2, 4, 6.5, -3);
  ctx.closePath();
  ctx.fill();

  // Glossy hair highlight arc
  ctx.strokeStyle = opts.hairSheen;
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-5, -8.2);
  ctx.quadraticCurveTo(0, -9.8, 5, -7.8);
  ctx.stroke();

  // Signature feminine adornment
  if (opts.adornment === 'hibiscus') {
    ctx.save();
    ctx.translate(6.8, -6.8);
    ctx.fillStyle = '#fb7185';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 2.4, Math.sin(a) * 2.4, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(0, 0, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (opts.adornment === 'tiara' || opts.adornment === 'queen_crown') {
    const isZara = opts.adornment === 'queen_crown';
    ctx.fillStyle = '#f5be3b';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-7.2, -7.5);
    ctx.lineTo(-6.2, isZara ? -15 : -13);
    ctx.lineTo(-2.5, -10.2);
    ctx.lineTo(0, isZara ? -16.8 : -14.8);
    ctx.lineTo(2.5, -10.2);
    ctx.lineTo(6.2, isZara ? -15 : -13);
    ctx.lineTo(7.2, -7.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isZara ? '#f43f5e' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, isZara ? -11.4 : -10.6, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawRealisticMaleHead(
  ctx: CanvasRenderingContext2D,
  opts: {
    y: number;
    skin: string;
    hairColor: string;
    bandanaColor?: string;
    eyeX: number;
    eyeY: number;
    masked?: boolean;
    isHit?: boolean;
  }
): void {
  ctx.save();
  ctx.translate(0, opts.y);

  // Sturdy athletic neck
  ctx.fillStyle = opts.isHit ? '#ffffff' : '#c68d65';
  ctx.fillRect(-3.6, 4.5, 7.2, 5.5);

  // Sculpted masculine face with stronger chiseled jawline
  const faceGrad = ctx.createRadialGradient(-2, -3, 1.5, 0, 0, 10.5);
  if (opts.isHit) {
    faceGrad.addColorStop(0, '#ffffff');
    faceGrad.addColorStop(1, '#ffffff');
  } else {
    faceGrad.addColorStop(0, '#f4c79c');
    faceGrad.addColorStop(0.68, opts.skin);
    faceGrad.addColorStop(1, '#b87f58');
  }
  ctx.fillStyle = faceGrad;
  ctx.strokeStyle = 'rgba(54, 30, 18, 0.6)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -9.5);
  ctx.bezierCurveTo(8.2, -9.5, 8.6, -1.5, 7.2, 3.8);
  ctx.lineTo(4.5, 7.2);
  ctx.lineTo(0, 8.2);
  ctx.lineTo(-4.5, 7.2);
  ctx.lineTo(-7.2, 3.8);
  ctx.bezierCurveTo(-8.6, -1.5, -8.2, -9.5, 0, -9.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (!opts.isHit) {
    const ex = opts.eyeX;
    const ey = opts.eyeY;
    // Focused masculine eyes & thicker straight brows
    for (const side of [-1, 1]) {
      const cx = side * 3.2 + ex;
      const cy = -1 + ey;
      ctx.fillStyle = '#fff9f5';
      ctx.fillRect(cx - 1.8, cy - 0.9, 3.6, 1.9);
      ctx.fillStyle = opts.masked ? '#fbbf24' : '#1b1412';
      ctx.beginPath();
      ctx.arc(cx + ex * 0.15, cy, 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1f1510';
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(cx - 2.2, cy - 2.3);
      ctx.lineTo(cx + 2.2, cy - 2.0);
      ctx.stroke();
    }

    if (opts.masked) {
      // Tactical bandit face wrap over nose/mouth
      ctx.fillStyle = '#18181b';
      ctx.beginPath();
      ctx.moveTo(-7.4, 0.5);
      ctx.lineTo(7.4, 0.5);
      ctx.lineTo(5.6, 7.4);
      ctx.lineTo(0, 8.6);
      ctx.lineTo(-5.6, 7.4);
      ctx.closePath();
      ctx.fill();
    } else {
      // Subtle masculine jawline stubble & calm resolute mouth
      ctx.fillStyle = 'rgba(72, 46, 30, 0.18)';
      ctx.beginPath();
      ctx.arc(0, 4.8, 5.2, 0.15, Math.PI - 0.15);
      ctx.fill();

      ctx.strokeStyle = '#8b4e38';
      ctx.lineWidth = 1.25;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2.1 + ex * 0.4, 4.4 + ey * 0.25);
      ctx.lineTo(2.1 + ex * 0.4, 4.4 + ey * 0.25);
      ctx.stroke();
    }
  }

  // Short rugged swept commando hair OR Dakat crimson bandana
  if (opts.masked) {
    ctx.fillStyle = opts.bandanaColor ?? '#dc2626';
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-8.6, -4);
    ctx.quadraticCurveTo(0, -12, 8.6, -4);
    ctx.lineTo(8.2, -2.5);
    ctx.quadraticCurveTo(0, -5, -8.2, -2.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = opts.hairColor;
    ctx.beginPath();
    ctx.moveTo(-8.4, -3.5);
    ctx.quadraticCurveTo(-9, -10.5, -2, -11.5);
    ctx.lineTo(2.5, -12);
    ctx.quadraticCurveTo(9.2, -10, 8.5, -3.5);
    ctx.quadraticCurveTo(4, -6.2, 0, -5.8);
    ctx.quadraticCurveTo(-4, -6.2, -8.4, -3.5);
    ctx.closePath();
    ctx.fill();

    // Subtle tactical headband strip in player tunic accent
    if (opts.bandanaColor) {
      ctx.fillStyle = opts.bandanaColor;
      ctx.fillRect(-7.8, -5.4, 15.6, 2);
    }
  }

  ctx.restore();
}

function drawEnemy(ctx: CanvasRenderingContext2D, e: EnemyEntity, now: number): void {
  const isHit = now < e.hitFlashUntil;
  const bob = Math.sin(now * 0.012 + e.x) * 2.2;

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

  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath();
  ctx.ellipse(0, 12, e.radius * 0.88, e.radius * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();

  if (e.kind === 'dakat_queen') {
    // DAKAT QUEEN ZARA — Realistic charismatic female pirate queen boss with flowing midnight hair, ruby crown & slit royal corsair coat
    const hairSway = Math.sin(now * 0.006 + e.x) * 2.6;
    const aura = 0.24 + Math.sin(now * 0.008) * 0.1;

    ctx.fillStyle = `rgba(244, 63, 94, ${aura.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 2, 32, 0, Math.PI * 2);
    ctx.fill();

    // Flowing royal crimson cloak behind her
    ctx.fillStyle = '#9f1239';
    ctx.strokeStyle = '#4c0519';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-11, -13 + bob);
    ctx.quadraticCurveTo(-20 + hairSway * 0.5, 4 + bob, -18 + hairSway, 16 + bob);
    ctx.quadraticCurveTo(0, 20 + bob, 18 + hairSway, 16 + bob);
    ctx.quadraticCurveTo(20 + hairSway * 0.5, 4 + bob, 11, -13 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Slender high-booted legs with stride
    const legSwing = Math.sin(now * 0.012 + e.x) * 2.6;
    ctx.fillStyle = '#1f121c';
    ctx.beginPath();
    ctx.roundRect(-6.5, 7 + legSwing * 0.4, 4.2, 10, 2);
    ctx.roundRect(2.3, 7 - legSwing * 0.4, 4.2, 10, 2);
    ctx.fill();

    // Dual gilded pirate cutlasses
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 14, -4 + bob);
      ctx.rotate(e.state === 'attack' ? side * 1.25 : side * 0.42);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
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

    // Hourglass sculpted corsair bodice + flared battle skirt
    ctx.fillStyle = isHit ? '#ffffff' : '#2a1226';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-9, -13 + bob);
    ctx.quadraticCurveTo(-5.5, -2 + bob, -6.5, 1 + bob);
    ctx.lineTo(-12.5, 13 + bob);
    ctx.quadraticCurveTo(0, 16 + bob, 12.5, 13 + bob);
    ctx.lineTo(6.5, 1 + bob);
    ctx.quadraticCurveTo(5.5, -2 + bob, 9, -13 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Golden corset trim & waist sash
    ctx.fillStyle = '#f5be3b';
    ctx.fillRect(-6.5, -0.5 + bob, 13, 2.8);
    ctx.fillRect(-1.4, -12 + bob, 2.8, 12);

    // Graceful arms
    ctx.strokeStyle = isHit ? '#ffffff' : '#e9b796';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8.5, -10 + bob);
    ctx.lineTo(-13.5, -3 + bob);
    ctx.moveTo(8.5, -10 + bob);
    ctx.lineTo(13.5, -3 + bob);
    ctx.stroke();

    // Sculpted realistic female head with ruby crown
    drawRealisticFemaleHead(ctx, {
      y: -22 + bob,
      skin: '#f0be99',
      hairDark: '#191024',
      hairSheen: 'rgba(192, 132, 252, 0.35)',
      lipColor: '#e11d48',
      eyeX: Math.cos(e.facing) * 1.4,
      eyeY: Math.sin(e.facing) * 0.8,
      hairSway,
      adornment: 'queen_crown',
      isHit,
      scale: 1.08,
    });

    // Boss Nameplate
    ctx.font = '800 11px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(15, 8, 12, 0.94)';
    ctx.strokeText('DAKAT QUEEN ZARA', 0, -47);
    ctx.fillStyle = '#fde047';
    ctx.fillText('DAKAT QUEEN ZARA', 0, -47);
  } else if (e.kind === 'dakat') {
    // ISLAND DAKAT (Realistic Muscular Male Sea Raider) — broad shoulders, tactical vest, crimson bandana & cutlass
    const dir = Math.cos(e.facing) >= 0 ? 1 : -1;
    const legSwing = Math.sin(now * 0.012 + e.x) * 3;

    // Rugged combat boots & dark cargo pants
    ctx.fillStyle = '#27272a';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-7, 6 + legSwing * 0.4, 5.2, 9, 2);
    ctx.roundRect(1.8, 6 - legSwing * 0.4, 5.2, 9, 2);
    ctx.fill();
    ctx.stroke();

    // Curved steel cutlass machete
    ctx.save();
    ctx.translate(dir * 13, -3 + bob);
    ctx.rotate(e.state === 'attack' ? dir * 1.15 : dir * 0.35);
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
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

    // Broad athletic male torso with tactical raider vest & crimson sash
    ctx.fillStyle = isHit ? '#ffffff' : '#1f1d24';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-11.5, -11 + bob);
    ctx.lineTo(11.5, -11 + bob);
    ctx.lineTo(8.5, 7 + bob);
    ctx.lineTo(-8.5, 7 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crimson waist sash & cross-chest strap
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-8.8, 2 + bob, 17.6, 3.8);
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-8, -10 + bob);
    ctx.lineTo(7, 3 + bob);
    ctx.stroke();

    // Muscular forearms
    ctx.strokeStyle = isHit ? '#ffffff' : '#d69d72';
    ctx.lineWidth = 4.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10.5, -8 + bob);
    ctx.lineTo(-13, 0 + bob);
    ctx.moveTo(10.5, -8 + bob);
    ctx.lineTo(13, -1 + bob);
    ctx.stroke();

    // Realistic masked male raider head + fluttering bandana tail
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(dir * -8, -24 + bob);
    ctx.lineTo(dir * -15, -18 + bob);
    ctx.lineTo(dir * -11, -16 + bob);
    ctx.closePath();
    ctx.fill();

    drawRealisticMaleHead(ctx, {
      y: -20 + bob,
      skin: '#dba47a',
      hairColor: '#18181b',
      bandanaColor: '#dc2626',
      eyeX: Math.cos(e.facing) * 1.4,
      eyeY: Math.sin(e.facing) * 0.8,
      masked: true,
      isHit,
    });

    if (e.state !== 'idle') {
      ctx.font = '700 10px "Outfit", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15, 10, 10, 0.9)';
      ctx.strokeText('ISLAND DAKAT', 0, -35);
      ctx.fillStyle = '#fda4af';
      ctx.fillText('ISLAND DAKAT', 0, -35);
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
    ctx.beginPath();
    ctx.ellipse(0, -1 + bob, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const dir = Math.cos(e.facing) >= 0 ? 1 : -1;
    ctx.fillStyle = '#d6a488';
    ctx.beginPath();
    ctx.ellipse(dir * 14, 0 + bob, 6, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(dir * 16, 1 + bob);
    ctx.lineTo(dir * 22, -4 + bob);
    ctx.lineTo(dir * 18, 3 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(dir * 8, -5 + bob, 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === 'stalker') {
    ctx.fillStyle = isHit ? '#ffffff' : 'rgba(59, 16, 94, 0.92)';
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -4 + bob, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.arc(-4.5, -6 + bob, 2.3, 0, Math.PI * 2);
    ctx.arc(4.5, -6 + bob, 2.3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = isHit ? '#ffffff' : '#6b7280';
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-22, -22 + bob, 44, 36, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(0, -4 + bob, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(-12, -16 + bob, 5, 4);
    ctx.fillRect(7, -16 + bob, 5, 4);
  }

  if (e.hp < e.maxHp || e.kind === 'dakat_queen') {
    const pct = Math.max(0, e.hp / e.maxHp);
    const barW = e.kind === 'dakat_queen' ? 56 : 36;
    const barY = e.kind === 'dakat_queen' ? -e.radius - 20 : -e.radius - 15;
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
  const breath = Math.sin(now * 0.0038) * 1.1;
  const bob = isSitting ? breath : Math.sin(comp.walkCycle * 10) * 2;
  const hairSway = Math.sin(now * 0.0045 + comp.x * 0.05) * (isSitting ? 1.4 : 2.6);
  const starlight = comp.bondLevel >= 3;

  ctx.save();
  ctx.translate(comp.x, comp.y);

  // If trapped awaiting rescue, draw pulsing rose rescue ring; otherwise warm romantic rose aura
  if (!comp.rescued) {
    const pulse = 0.45 + Math.sin(now * 0.007) * 0.3;
    ctx.strokeStyle = `rgba(251, 113, 133, ${pulse.toFixed(3)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 26 + Math.sin(now * 0.007) * 4, 0, Math.PI * 2);
    ctx.stroke();
  } else if (isSitting || comp.bondLevel >= 2) {
    // Soft romantic golden-rose warmth halo & drifting petals around Captain Maya
    const glow = (isSitting ? 0.24 : 0.14) + Math.sin(now * 0.005) * 0.06;
    const halo = ctx.createRadialGradient(0, -6, 4, 0, -6, 28);
    halo.addColorStop(0, `rgba(251, 113, 133, ${glow.toFixed(3)})`);
    halo.addColorStop(0.6, `rgba(253, 224, 71, ${(glow * 0.45).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(251, 113, 133, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, -6, 28, 0, Math.PI * 2);
    ctx.fill();

    // Subtle drifting rose petals / tiny heart glints when sitting warmly together at bonfire
    if (isSitting || starlight) {
      for (let i = 0; i < 3; i++) {
        const phase = ((now * 0.00055 + i * 0.33) % 1);
        const px = Math.sin(now * 0.003 + i * 2.4) * 14;
        const py = -12 - phase * 26;
        ctx.fillStyle = i === 1 ? `rgba(254, 240, 138, ${(1 - phase) * 0.85})` : `rgba(251, 113, 133, ${(1 - phase) * 0.85})`;
        ctx.beginPath();
        ctx.ellipse(px, py, 2.4, 1.4, phase * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Soft ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, isSitting ? 8 : 13, 13, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSitting) {
    // Captain Maya seated gracefully beside the player behind the bonfire
    const flicker = 0.2 + Math.sin(now * 0.018) * 0.07;

    // Slender legs tucked comfortably toward the flames
    ctx.fillStyle = '#472c26';
    ctx.strokeStyle = '#1f1210';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(-6.5, 2, 4.8, 8.5, 2.4);
    ctx.roundRect(1.7, 2, 4.8, 8.5, 2.4);
    ctx.fill();
    ctx.stroke();

    // Draped rose-coral navigator dress/skirt & fitted bodice
    ctx.fillStyle = '#e11d48';
    ctx.strokeStyle = '#4c0519';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-7.5, -11 + bob);
    ctx.quadraticCurveTo(-5, -2 + bob, -6, 0 + bob);
    ctx.lineTo(-10.5, 7 + bob);
    ctx.quadraticCurveTo(0, 10 + bob, 10.5, 7 + bob);
    ctx.lineTo(6, 0 + bob);
    ctx.quadraticCurveTo(5, -2 + bob, 7.5, -11 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Golden silk waist sash & warm neckline
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-6, -1 + bob, 12, 2.4);
    ctx.fillStyle = '#f8cfa6';
    ctx.beginPath();
    ctx.ellipse(0, -10.5 + bob, 4.5, 2.2, 0, 0, Math.PI);
    ctx.fill();

    // Graceful arms & hands warming gently by the bonfire
    const rub = Math.sin(now * 0.0055) * 1;
    ctx.strokeStyle = '#f8cfa6';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-7.2, -8.5 + bob);
    ctx.quadraticCurveTo(-9, -1 + bob, -4.2, 2.5 + bob + rub);
    ctx.moveTo(7.2, -8.5 + bob);
    ctx.quadraticCurveTo(9, -1 + bob, 4.2, 2.5 + bob - rub);
    ctx.stroke();

    drawRealisticFemaleHead(ctx, {
      y: -19 + bob,
      skin: '#f6c8a2',
      hairDark: '#2c1715',
      hairSheen: 'rgba(253, 186, 116, 0.45)',
      lipColor: '#e11d48',
      eyeX: 0,
      eyeY: 0.4,
      hairSway,
      adornment: 'hibiscus',
    });

    // Warm golden bonfire glow across her face & dress
    ctx.fillStyle = `rgba(255, 170, 72, ${flicker.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, -4 + bob, 10, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Active standing/adventuring Captain Maya with realistic feminine silhouette & recurve bow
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

    // Slender legs & leather adventure boots animated smoothly
    const legSwing = Math.sin(comp.walkCycle * 10) * 3.2;
    ctx.fillStyle = '#f2bf96';
    ctx.beginPath();
    ctx.roundRect(-5.2, 4 + legSwing * 0.35, 3.6, 5.5, 1.8);
    ctx.roundRect(1.6, 4 - legSwing * 0.35, 3.6, 5.5, 1.8);
    ctx.fill();
    ctx.fillStyle = '#4a2b20';
    ctx.beginPath();
    ctx.roundRect(-5.4, 8 + legSwing * 0.4, 4, 5.5, 1.8);
    ctx.roundRect(1.4, 8 - legSwing * 0.4, 4, 5.5, 1.8);
    ctx.fill();

    // Flowing rose-coral explorer tunic & pleated skirt with hourglass waist
    ctx.fillStyle = '#e11d48';
    ctx.strokeStyle = '#4c0519';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-7.6, -11.5 + bob);
    ctx.quadraticCurveTo(-5, -2.5 + bob, -5.8, 0 + bob);
    ctx.lineTo(-10.8, 8.5 + bob);
    ctx.quadraticCurveTo(0, 11.2 + bob, 10.8, 8.5 + bob);
    ctx.lineTo(5.8, 0 + bob);
    ctx.quadraticCurveTo(5, -2.5 + bob, 7.6, -11.5 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Golden silk sash & fluttering scarf tail
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-5.8, -1 + bob, 11.6, 2.5);
    ctx.beginPath();
    ctx.moveTo(4, 0.5 + bob);
    ctx.quadraticCurveTo(9 + hairSway * 0.5, 4 + bob, 7 + hairSway, 9.5 + bob);
    ctx.lineTo(4.5 + hairSway * 0.6, 9 + bob);
    ctx.closePath();
    ctx.fill();

    // Warm neckline & graceful arms
    ctx.fillStyle = '#f6c8a2';
    ctx.beginPath();
    ctx.ellipse(0, -11 + bob, 4.4, 2.2, 0, 0, Math.PI);
    ctx.fill();

    ctx.strokeStyle = '#f6c8a2';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-7.4, -9 + bob);
    ctx.lineTo(-10.5, -2 + bob - legSwing * 0.3);
    ctx.moveTo(7.4, -9 + bob);
    ctx.lineTo(10.5, -2 + bob + legSwing * 0.3);
    ctx.stroke();

    drawRealisticFemaleHead(ctx, {
      y: -20 + bob,
      skin: '#f6c8a2',
      hairDark: '#2c1715',
      hairSheen: 'rgba(253, 186, 116, 0.45)',
      lipColor: '#e11d48',
      eyeX: Math.cos(comp.facing) * 1.4,
      eyeY: Math.sin(comp.facing) * 0.8,
      hairSway,
      adornment: 'hibiscus',
    });
  }

  // Companion Nameplate
  ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(15, 12, 10, 0.9)';
  const tag = comp.rescued ? `${comp.name} · ♥${comp.bondLevel}` : `${comp.name} (Rescue!)`;
  ctx.strokeText(tag, 0, -37);
  ctx.fillStyle = comp.rescued ? '#fbcfe8' : '#fde047';
  ctx.fillText(tag, 0, -37);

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
    ctx.roundRect(-tw / 2, -66, tw, 22, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff1f2';
    ctx.fillText(activeSpeech, 0, -51);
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
  const isFemale = style === 'heroine' || style === 'queen';
  const isSitting = p.activity === 'sitting_fire';
  const breath = Math.sin(p.now * 0.0035) * 1.1;
  const bob = isSitting ? breath : Math.sin(p.walkCycle * 10) * 2.1;
  const hairSway = Math.sin(p.now * 0.0045 + p.x * 0.04) * (isSitting ? 1.4 : 2.6);

  ctx.save();
  ctx.translate(p.x, p.y);

  if (p.dashing) {
    ctx.fillStyle = 'rgba(255, 245, 210, 0.32)';
    ctx.beginPath();
    ctx.arc(-Math.cos(p.facing) * 12, -Math.sin(p.facing) * 12, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft realistic ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath();
  ctx.ellipse(0, isSitting ? 8 : 13, 14, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSitting) {
    // REALISTIC SEATED POSE BEHIND BONFIRE — distinct sculpted female vs. male anatomy warming hands by firelight!
    const flicker = 0.22 + Math.sin(p.now * 0.018) * 0.08;
    const rub = Math.sin(p.now * 0.006) * 1.1;

    if (isFemale) {
      // Royal crimson cape behind Island Queen
      if (style === 'queen') {
        ctx.fillStyle = '#be123c';
        ctx.strokeStyle = '#4c0519';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-9, -11 + bob);
        ctx.lineTo(-14, 8 + bob);
        ctx.lineTo(14, 8 + bob);
        ctx.lineTo(9, -11 + bob);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Slender legs/boots tucked forward
      ctx.fillStyle = '#472d25';
      ctx.strokeStyle = '#1c1512';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-6.5, 2, 4.8, 8.5, 2.2);
      ctx.roundRect(1.7, 2, 4.8, 8.5, 2.2);
      ctx.fill();
      ctx.stroke();

      // Draped fitted explorer tunic & flared skirt
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-7.8, -11 + bob);
      ctx.quadraticCurveTo(-5, -2 + bob, -6, 0 + bob);
      ctx.lineTo(-10.5, 7 + bob);
      ctx.quadraticCurveTo(0, 10 + bob, 10.5, 7 + bob);
      ctx.lineTo(6, 0 + bob);
      ctx.quadraticCurveTo(5, -2 + bob, 7.8, -11 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.fillRect(-6, -1 + bob, 12, 2.4);
      ctx.fillStyle = '#fbd3a9';
      ctx.beginPath();
      ctx.ellipse(0, -10.5 + bob, 4.4, 2.2, 0, 0, Math.PI);
      ctx.fill();

      // Graceful arms warming hands toward fire
      ctx.strokeStyle = '#fbd3a9';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-7.4, -8.5 + bob);
      ctx.quadraticCurveTo(-9, -1 + bob, -4.2, 2.5 + bob + rub);
      ctx.moveTo(7.4, -8.5 + bob);
      ctx.quadraticCurveTo(9, -1 + bob, 4.2, 2.5 + bob - rub);
      ctx.stroke();

      drawRealisticFemaleHead(ctx, {
        y: -19 + bob,
        skin: '#f8cba4',
        hairDark: style === 'queen' ? '#241221' : '#311b14',
        hairSheen: style === 'queen' ? 'rgba(245, 190, 59, 0.35)' : 'rgba(253, 186, 116, 0.4)',
        lipColor: style === 'queen' ? '#e11d48' : '#f43f5e',
        eyeX: 0,
        eyeY: 0.4,
        hairSway,
        adornment: style === 'queen' ? 'tiara' : 'hibiscus',
      });
    } else {
      // Rugged Male Commando seated behind bonfire
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-8.5, 2, 6.2, 9, 2.5);
      ctx.roundRect(2.3, 2, 6.2, 9, 2.5);
      ctx.fill();
      ctx.stroke();

      // Tactical backpack resting behind shoulders
      ctx.fillStyle = '#6b4728';
      ctx.beginPath();
      ctx.roundRect(-12, -12 + bob, 24, 11, 3);
      ctx.fill();
      ctx.stroke();

      // Broad athletic torso with tactical vest
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-11, -11 + bob);
      ctx.lineTo(11, -11 + bob);
      ctx.lineTo(8.5, 5 + bob);
      ctx.lineTo(-8.5, 5 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Chest harness & belt
      ctx.fillStyle = '#292524';
      ctx.fillRect(-7.5, -10 + bob, 3, 13);
      ctx.fillRect(4.5, -10 + bob, 3, 13);
      ctx.fillRect(-8.5, 1 + bob, 17, 3);

      // Strong forearms warming hands by fire
      ctx.strokeStyle = '#f0be96';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, -8 + bob);
      ctx.quadraticCurveTo(-11, -0.5 + bob, -5, 2.8 + bob + rub);
      ctx.moveTo(10, -8 + bob);
      ctx.quadraticCurveTo(11, -0.5 + bob, 5, 2.8 + bob - rub);
      ctx.stroke();

      drawRealisticMaleHead(ctx, {
        y: -19 + bob,
        skin: '#e9b68e',
        hairColor: '#251a15',
        bandanaColor: p.color,
        eyeX: 0,
        eyeY: 0.4,
      });
    }

    // Flickering warm orange bonfire glow cast across front of character
    ctx.fillStyle = `rgba(255, 168, 64, ${flicker.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, -3 + bob, 11, 15, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Active standing/walking realistic Free Fire–style survivor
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

    const swingOffset =
      p.swingProgress > 0 ? Math.sin(p.swingProgress * Math.PI) * 1.45 - 0.65 : 0.3;
    const toolAngle = p.facing + swingOffset;
    ctx.save();
    ctx.translate(Math.cos(toolAngle) * 14, Math.sin(toolAngle) * 14 - 4 + bob);
    ctx.rotate(toolAngle);
    ctx.strokeStyle = '#784824';
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(18, 0);
    ctx.stroke();
    ctx.fillStyle = p.toolTier === 3 ? '#c084fc' : p.toolTier === 2 ? '#e2e8f0' : '#94a3b8';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(13, -6);
    ctx.lineTo(22, -4);
    ctx.lineTo(22, 6);
    ctx.lineTo(13, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const legSwing = Math.sin(p.walkCycle * 10) * 3.2;

    if (isFemale) {
      // Royal crimson flowing cape for Island Queen
      if (style === 'queen') {
        ctx.fillStyle = '#be123c';
        ctx.strokeStyle = '#4c0519';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-9, -11 + bob);
        ctx.quadraticCurveTo(-16 + hairSway * 0.5, 3 + bob, -15 + hairSway, 13 + bob);
        ctx.quadraticCurveTo(0, 16 + bob, 15 + hairSway, 13 + bob);
        ctx.quadraticCurveTo(16 + hairSway * 0.5, 3 + bob, 9, -11 + bob);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Slender feminine legs & laced adventure boots
      ctx.fillStyle = p.isHurt ? '#ffffff' : '#f2c199';
      ctx.beginPath();
      ctx.roundRect(-5.2, 4 + legSwing * 0.35, 3.6, 5.5, 1.8);
      ctx.roundRect(1.6, 4 - legSwing * 0.35, 3.6, 5.5, 1.8);
      ctx.fill();
      ctx.fillStyle = style === 'queen' ? '#3b1526' : '#4a2b20';
      ctx.beginPath();
      ctx.roundRect(-5.4, 8 + legSwing * 0.4, 4, 5.8, 1.8);
      ctx.roundRect(1.4, 8 - legSwing * 0.4, 4, 5.8, 1.8);
      ctx.fill();

      // Hourglass sculpted tunic bodice + flared pleated skirt
      ctx.fillStyle = p.isHurt ? '#ffffff' : p.color;
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-7.8, -11.5 + bob);
      ctx.quadraticCurveTo(-5, -2.5 + bob, -5.8, 0 + bob);
      ctx.lineTo(-10.8, 8.5 + bob);
      ctx.quadraticCurveTo(0, 11.4 + bob, 10.8, 8.5 + bob);
      ctx.lineTo(5.8, 0 + bob);
      ctx.quadraticCurveTo(5, -2.5 + bob, 7.8, -11.5 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden waist sash & soft neckline
      ctx.fillStyle = '#fde047';
      ctx.fillRect(-5.8, -1 + bob, 11.6, 2.5);
      ctx.fillStyle = p.isHurt ? '#ffffff' : '#f8cba4';
      ctx.beginPath();
      ctx.ellipse(0, -11 + bob, 4.4, 2.2, 0, 0, Math.PI);
      ctx.fill();

      // Graceful arms swinging in stride
      ctx.strokeStyle = p.isHurt ? '#ffffff' : '#f8cba4';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-7.5, -9 + bob);
      ctx.lineTo(-10.8, -2 + bob - legSwing * 0.35);
      ctx.moveTo(7.5, -9 + bob);
      ctx.lineTo(10.8, -2 + bob + legSwing * 0.35);
      ctx.stroke();

      drawRealisticFemaleHead(ctx, {
        y: -20 + bob,
        skin: '#f8cba4',
        hairDark: style === 'queen' ? '#241221' : '#311b14',
        hairSheen: style === 'queen' ? 'rgba(245, 190, 59, 0.38)' : 'rgba(253, 186, 116, 0.42)',
        lipColor: style === 'queen' ? '#e11d48' : '#f43f5e',
        eyeX: Math.cos(p.facing) * 1.4,
        eyeY: Math.sin(p.facing) * 0.8,
        hairSway,
        adornment: style === 'queen' ? 'tiara' : 'hibiscus',
        isHit: p.isHurt,
      });
    } else {
      // Realistic Athletic Male Tactical Commando (Free Fire–inspired silhouette)
      // Tactical backpack
      ctx.fillStyle = '#6b4728';
      ctx.strokeStyle = '#2d1c0d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-13, -10 + bob, 7.5, 13, 2.5);
      ctx.fill();
      ctx.stroke();

      // Sturdy cargo trousers & combat boots
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(-7, 5 + legSwing * 0.4, 5.4, 9, 2);
      ctx.roundRect(1.6, 5 - legSwing * 0.4, 5.4, 9, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1c1917';
      ctx.fillRect(-7, 11.5 + legSwing * 0.4, 5.4, 2.8);
      ctx.fillRect(1.6, 11.5 - legSwing * 0.4, 5.4, 2.8);

      // Broad V-taper masculine torso & tactical vest
      ctx.fillStyle = p.isHurt ? '#ffffff' : p.color;
      ctx.strokeStyle = '#1c1917';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-11.5, -11.5 + bob);
      ctx.lineTo(11.5, -11.5 + bob);
      ctx.lineTo(8.4, 6.5 + bob);
      ctx.lineTo(-8.4, 6.5 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Dark tactical chest rig & utility belt pouches
      ctx.fillStyle = '#27272a';
      ctx.fillRect(-7.5, -10.5 + bob, 3.2, 13.5);
      ctx.fillRect(4.3, -10.5 + bob, 3.2, 13.5);
      ctx.fillRect(-8.6, 2.2 + bob, 17.2, 3.4);
      ctx.fillStyle = '#f5b841';
      ctx.fillRect(-2, 2.6 + bob, 4, 2.6);

      // Strong muscular arms
      ctx.strokeStyle = p.isHurt ? '#ffffff' : '#e9b68e';
      ctx.lineWidth = 4.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10.5, -8.5 + bob);
      ctx.lineTo(-13, -1 + bob - legSwing * 0.35);
      ctx.moveTo(10.5, -8.5 + bob);
      ctx.lineTo(13, -1 + bob + legSwing * 0.35);
      ctx.stroke();

      drawRealisticMaleHead(ctx, {
        y: -20 + bob,
        skin: '#e9b68e',
        hairColor: '#251a15',
        bandanaColor: p.color,
        eyeX: Math.cos(p.facing) * 1.4,
        eyeY: Math.sin(p.facing) * 0.8,
        isHit: p.isHurt,
      });
    }

    if (p.hasLantern) {
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(9, -4 + bob, 5, 6.5, 1.5);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Nameplate & PvP Health Bar for remote survivors
  if (!p.isLocal) {
    ctx.font = '700 11.5px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15,12,10,0.88)';
    const label = isSitting ? `${p.name} (Warming Up)` : p.name;
    const labelY = p.isRival ? -42 : -36;
    ctx.strokeText(label, 0, labelY);
    ctx.fillStyle = p.isRival ? '#fda4af' : '#f8f2e8';
    ctx.fillText(label, 0, labelY);

    if (p.isRival && p.hp !== undefined && p.maxHp) {
      const pct = Math.max(0, Math.min(1, p.hp / p.maxHp));
      ctx.fillStyle = 'rgba(15, 12, 10, 0.86)';
      ctx.fillRect(-19, -37, 38, 6);
      ctx.fillStyle = pct > 0.45 ? '#fb7185' : '#ef4444';
      ctx.fillRect(-18, -36, 36 * pct, 4);
    }

    if (p.pingText) {
      const tw = ctx.measureText(p.pingText).width + 14;
      ctx.fillStyle = 'rgba(20,17,14,0.92)';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-tw / 2, -72, tw, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff8eb';
      ctx.fillText(p.pingText, 0, -57);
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
