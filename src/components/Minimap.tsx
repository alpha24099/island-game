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
    const { chests, structures, remotePlayers } = engine.getMapEntities();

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

    // Unopened chests inside discovered landmarks
    for (const c of chests) {
      if (c.opened) continue;
      if (!hud.discoveredLandmarks.includes(c.landmarkId)) continue;
      const cx = c.x * scale;
      const cy = c.y * scale;
      ctx.fillStyle = c.hasRelic ? '#38bdf8' : '#fde047';
      ctx.beginPath();
      ctx.arc(cx, cy, size > 220 ? 4.2 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Remote teammates
    for (const rp of remotePlayers) {
      if (rp.name === hud.playerName && Math.hypot(rp.x - hud.playerX, rp.y - hud.playerY) < 4) {
        continue;
      }
      const rx = rp.x * scale;
      const ry = rp.y * scale;
      ctx.fillStyle = rp.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rx, ry, size > 220 ? 5 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Local player dot
    const px = hud.playerX * scale;
    const py = hud.playerY * scale;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, size > 220 ? 5.8 : 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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
