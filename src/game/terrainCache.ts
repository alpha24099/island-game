import { WORLD_SIZE } from '../shared/types.ts';
import { fbm, getBiomeAt, getIslandElevation } from '../shared/worldGen.ts';

export const TERRAIN_CANVAS_SIZE = 800; // 4 world pixels per terrain pixel (each 32px Minecraft block = 8px tile)

// Generates a crisp, tactile Minecraft-inspired voxel-tile island terrain bitmap with beveled block shading
export function buildTerrainCanvas(seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TERRAIN_CANVAS_SIZE;
  canvas.height = TERRAIN_CANVAS_SIZE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(TERRAIN_CANVAS_SIZE, TERRAIN_CANVAS_SIZE);
  const data = img.data;
  const scale = WORLD_SIZE / TERRAIN_CANVAS_SIZE;
  const tilePx = 8; // 8px on terrain canvas = 32x32 world block

  for (let py = 0; py < TERRAIN_CANVAS_SIZE; py++) {
    const wy = py * scale;
    const by = Math.floor(py / tilePx);
    const ty = py % tilePx;

    for (let px = 0; px < TERRAIN_CANVAS_SIZE; px++) {
      const wx = px * scale;
      const bx = Math.floor(px / tilePx);
      const tx = px % tilePx;

      // Sample center of voxel block for crisp biome block edges + smooth elevation blend
      const blockCenterX = (bx + 0.5) * tilePx * scale;
      const blockCenterY = (by + 0.5) * tilePx * scale;
      const elev = getIslandElevation(blockCenterX, blockCenterY, seed);
      const biome = getBiomeAt(blockCenterX, blockCenterY, seed);

      // Deterministic pixel speckle inside each block (classic Minecraft block grain)
      const pixHash =
        (((px * 374761393 + py * 668265263 + seed * 1442695041) ^ (px * 1274126177)) >>> 0) %
        100;
      const blockHash =
        (((bx * 73856093) ^ (by * 19349663) ^ (seed * 83492791)) >>> 0) % 100;
      const blockTint = (blockHash / 100 - 0.5) * 14;
      const pixelGrain = (pixHash / 100 - 0.5) * 16;
      const macroTex = (fbm(wx * 0.015, wy * 0.015, seed + 77) - 0.5) * 20;

      // Subtle voxel bevel: top/left rim lighter, bottom/right rim darker on solid land blocks
      let bevel = 0;
      const isLand = biome !== 'deep_water' && biome !== 'shallow_water';
      if (isLand) {
        if (tx === 0 || ty === 0) bevel = 9;
        else if (tx === tilePx - 1 || ty === tilePx - 1) bevel = -11;
      }

      // Check northern/southern neighbor elevation to paint subtle Minecraft cliff step edges
      const southElev = getIslandElevation(blockCenterX, blockCenterY + tilePx * scale, seed);
      const cliffStep = isLand && elev - southElev > 0.045 && ty >= tilePx - 2 ? -26 : 0;

      let r = 14;
      let g = 75;
      let b = 104;

      if (biome === 'deep_water') {
        const t = Math.max(0, Math.min(1, elev / 0.3));
        r = 12 + t * 14;
        g = 64 + t * 46;
        b = 104 + t * 48;
        // Subtle water shimmer pixel pattern
        if (ty === 2 && (tx + by) % 4 === 0) {
          r += 12;
          g += 18;
          b += 20;
        }
      } else if (biome === 'shallow_water') {
        const t = Math.max(0, Math.min(1, (elev - 0.3) / 0.08));
        r = 26 + t * 44;
        g = 152 + t * 48;
        b = 178 + t * 24;
        if (elev > 0.362) {
          r += 46;
          g += 38;
          b += 26;
        }
      } else if (biome === 'sand') {
        const t = (elev - 0.38) / 0.11;
        r = 230 + t * 12 + blockTint * 0.6 + macroTex * 0.5;
        g = 202 + t * 10 + blockTint * 0.5 + macroTex * 0.4;
        b = 140 + t * 8 + blockTint * 0.4;
      } else if (biome === 'grass') {
        r = 92 + blockTint + macroTex * 0.7;
        g = 164 + blockTint + macroTex * 0.8;
        b = 76 + blockTint * 0.6;
        // Tiny pixel grass blades / wildflowers on some blocks
        if (blockHash > 88 && tx === 3 && ty === 3) {
          r = 248;
          g = 220;
          b = 96;
        } else if (blockHash < 10 && tx === 4 && ty === 4) {
          r = 244;
          g = 114;
          b = 142;
        }
      } else if (biome === 'jungle') {
        r = 50 + blockTint * 0.8 + macroTex * 0.6;
        g = 126 + blockTint + macroTex * 0.7;
        b = 58 + blockTint * 0.6;
      } else if (biome === 'ruins') {
        // Carved mossy cobblestone blocks
        const checker = ((bx + by) % 2) * 10;
        const mossy = blockHash > 62 ? 16 : 0;
        r = 136 + checker - mossy * 0.4 + blockTint * 0.6;
        g = 138 + checker + mossy + blockTint * 0.6;
        b = 112 + checker - mossy * 0.5 + blockTint * 0.5;
      } else if (biome === 'crystal') {
        r = 84 + blockTint * 0.8 + macroTex * 0.6;
        g = 78 + blockTint * 0.7 + macroTex * 0.5;
        b = 128 + blockTint + macroTex * 0.8;
      } else if (biome === 'volcano') {
        const dPeak = Math.hypot(wx - 1660, wy - 720);
        if (dPeak < 76 && (blockHash > 72 || macroTex > 4)) {
          r = 248;
          g = 118;
          b = 42;
        } else {
          r = 68 + blockTint * 0.8;
          g = 58 + blockTint * 0.7;
          b = 60 + blockTint * 0.7;
        }
      }

      const idx = (py * TERRAIN_CANVAS_SIZE + px) * 4;
      const totalMod = pixelGrain * 0.55 + bevel + cliffStep;
      data[idx] = Math.max(0, Math.min(255, Math.round(r + totalMod)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g + totalMod)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b + totalMod)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Paint crisp landmark ground features directly onto the cached terrain
  const s = 1 / scale;

  // 1. Sunken Galleon Reef (West Cove): Wooden ship hull silhouette in sand & surf
  ctx.save();
  ctx.translate(780 * s, 1840 * s);
  ctx.rotate(-0.35);
  ctx.fillStyle = '#4f321e';
  ctx.strokeStyle = '#261409';
  ctx.lineWidth = 2;
  ctx.fillRect(-26, -10, 52, 20);
  ctx.strokeRect(-26, -10, 52, 20);
  ctx.fillStyle = '#734b2c';
  ctx.fillRect(-21, -6, 40, 12);
  ctx.fillStyle = '#3b2414';
  ctx.fillRect(-3, -3, 6, 6);
  ctx.restore();

  // 2. Sunken Sun Temple (NE): Ancient stone block courtyard & amber rune square
  ctx.save();
  ctx.translate(2360 * s, 1280 * s);
  ctx.fillStyle = 'rgba(176, 166, 134, 0.85)';
  ctx.strokeStyle = 'rgba(72, 66, 48, 0.85)';
  ctx.lineWidth = 2;
  ctx.fillRect(-34, -34, 68, 68);
  ctx.strokeRect(-34, -34, 68, 68);
  ctx.strokeStyle = 'rgba(245, 178, 56, 0.72)';
  ctx.lineWidth = 2;
  ctx.strokeRect(-18, -18, 36, 36);
  ctx.restore();

  // 3. Obsidian Caldera (North): Glowing magma pit
  ctx.save();
  ctx.translate(1660 * s, 720 * s);
  const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 26);
  grad.addColorStop(0, 'rgba(255, 155, 56, 0.92)');
  grad.addColorStop(0.55, 'rgba(218, 64, 30, 0.56)');
  grad.addColorStop(1, 'rgba(70, 50, 50, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return canvas;
}
