import React, { useEffect, useRef } from 'react';
import { LANDMARKS, WORLD_SIZE } from '../shared/types.ts';
import { HudSnapshot, SurvivalGameEngine } from '../game/engine.ts';

interface MinimapProps {
  engine: SurvivalGameEngine | null;
  hud: HudSnapshot;
  size: number;
  interactive?: boolean;
  onClick?: () => void;
}

export const Minimap: React.FC<MinimapProps> = ({
  engine,
  hud,
  size,
  interactive = false,
  onClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !engine) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const terrain = engine.getTerrainCanvas();
    ctx.clearRect(0, 0, size, size);

    if (terrain) {
      ctx.drawImage(terrain, 0, 0, size, size);
    } else {
      ctx.fillStyle = '#0c4365';
      ctx.fillRect(0, 0, size, size);
    }

    const scale = size / WORLD_SIZE;
    const { chests, structures, remotePlayers, enemies } = engine.getMapEntities();

    // Battle Royale Shrinking Storm Zone overlay on Minimap
    if (hud.mode === 'multiplayer' && hud.match && hud.match.phase === 'active') {
      const z = hud.match.zone;
      const zx = z.centerX * scale;
      const zy = z.centerY * scale;
      const zr = z.radius * scale;
      const ztr = z.targetRadius * scale;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      ctx.arc(zx, zy, Math.max(2, zr), 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(139, 92, 246, 0.34)';
      ctx.fill('evenodd');

      // Current Storm Wall
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = size > 220 ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(zx, zy, Math.max(2, zr), 0, Math.PI * 2);
      ctx.stroke();

      // Next Safe Zone Target Circle
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(zx, zy, Math.max(2, ztr), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Landmarks
    for (const lm of LANDMARKS) {
      const lx = lm.x * scale;
      const ly = lm.y * scale;
      const discovered = hud.discoveredLandmarks.includes(lm.id);
      ctx.save();
      ctx.strokeStyle = discovered ? lm.accentColor : 'rgba(255,255,255,0.4)';
      ctx.lineWidth = size > 220 ? 1.8 : 1.2;
      ctx.beginPath();
      ctx.arc(lx, ly, size > 220 ? 12 : 6, 0, Math.PI * 2);
      ctx.stroke();

      if (size > 220) {
        ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(10, 14, 18, 0.9)';
        const label = discovered ? lm.name : '??? Unknown Site';
        ctx.strokeText(label, lx, ly - 16);
        ctx.fillStyle = discovered ? '#fff6e5' : '#cbd5e1';
        ctx.fillText(label, lx, ly - 16);
      }
      ctx.restore();
    }

    // Structures
    for (const s of structures) {
      const sx = s.x * scale;
      const sy = s.y * scale;
      ctx.fillStyle =
        s.kind === 'house'
          ? '#f5b841'
          : s.kind === 'beacon'
            ? '#fef08a'
            : s.kind === 'campfire'
              ? '#fb923c'
              : '#cbd5e1';
      ctx.fillRect(sx - 2.5, sy - 2.5, 5, 5);
    }

    // Unopened chests (highlight Relic chests clearly!)
    for (const c of chests) {
      if (c.opened) continue;
      if (!c.hasRelic && !hud.discoveredLandmarks.includes(c.landmarkId)) continue;
      const cx = c.x * scale;
      const cy = c.y * scale;
      ctx.fillStyle = c.hasRelic ? '#38bdf8' : '#fde047';
      ctx.beginPath();
      ctx.arc(cx, cy, c.hasRelic ? (size > 220 ? 5.2 : 3.2) : size > 220 ? 4 : 2.4, 0, Math.PI * 2);
      ctx.fill();
      if (c.hasRelic) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Dakat Queen Zara Boss marker (Solo maps 2-4)
    for (const e of enemies) {
      if (e.kind !== 'dakat_queen') continue;
      const bx = e.x * scale;
      const by = e.y * scale;
      ctx.fillStyle = '#f43f5e';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, size > 220 ? 6.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Companion Captain Maya marker (Solo mode)
    if (hud.mode === 'solo' && hud.companion) {
      const mx = hud.companion.x * scale;
      const my = hud.companion.y * scale;
      ctx.fillStyle = '#fb7185';
      ctx.strokeStyle = '#fff1f2';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(mx, my, size > 220 ? 5.2 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Remote players (alive only; red outline in PvP!)
    const isPvp = hud.mode === 'multiplayer' && hud.match?.phase === 'active';
    for (const rp of remotePlayers) {
      if (!rp.alive || rp.id === hud.localPlayerId) continue;
      const rx = rp.x * scale;
      const ry = rp.y * scale;
      ctx.fillStyle = isPvp ? '#fb7185' : rp.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rx, ry, size > 220 ? 5 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Local player dot (hidden if eliminated/spectating)
    if (!hud.isSpectating) {
      const px = hud.playerX * scale;
      const py = hud.playerY * scale;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, size > 220 ? 5.8 : 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }, [engine, hud, size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      onClick={onClick}
      className={`block rounded-lg border border-[#f5e6cc]/25 bg-[#0c4365] ${
        interactive ? 'cursor-pointer hover:border-[#f5b841] transition-colors' : ''
      }`}
    />
  );
};
