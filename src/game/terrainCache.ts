import { WORLD_SIZE } from '../shared/types.ts';
import { fbm, getBiomeAt, getIslandElevation } from '../shared/worldGen.ts';

export const TERRAIN_CANVAS_SIZE = 800; // 4 world pixels per terrain pixel (each 32px Minecraft block = 8px tile)

// Generates a crisp, tactile Minecraft-inspired voxel-tile island terrain bitmap with 4 distinct archipelago map themes
export function buildTerrainCanvas(seed: number, islandIndex = 0): HTMLCanvasElement {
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

      const blockCenterX = (bx + 0.5) * tilePx * scale;
      const blockCenterY = (by + 0.5) * tilePx * scale;
      const elev = getIslandElevation(blockCenterX, blockCenterY, seed);
      const biome = getBiomeAt(blockCenterX, blockCenterY, seed);

      const pixHash =
        (((px * 374761393 + py * 668265263 + seed * 1442695041) ^ (px * 1274126177)) >>> 0) %
        100;
      const blockHash =
        (((bx * 73856093) ^ (by * 19349663) ^ (seed * 83492791)) >>> 0) % 100;
      const blockTint = (blockHash / 100 - 0.5) * 14;
      const pixelGrain = (pixHash / 100 - 0.5) * 16;
      const macroTex = (fbm(wx * 0.015, wy * 0.015, seed + 77) - 0.5) * 20;

      let bevel = 0;
      const isLand = biome !== 'deep_water' && biome !== 'shallow_water';
      if (isLand) {
        if (tx === 0 || ty === 0) bevel = 9;
        else if (tx === tilePx - 1 || ty === tilePx - 1) bevel = -11;
      }

      const southElev = getIslandElevation(blockCenterX, blockCenterY + tilePx * scale, seed);
      const cliffStep = isLand && elev - southElev > 0.045 && ty >= tilePx - 2 ? -26 : 0;

      let r = 14;
      let g = 75;
      let b = 104;

      if (islandIndex === 1) {
        // ISLAND 2: CORAL BLOSSOM ATOLL — turquoise seas, rose-coral pink sands, blossom meadows & jade groves
        if (biome === 'deep_water') {
          const t = Math.max(0, Math.min(1, elev / 0.3));
          r = 12 + t * 20;
          g = 86 + t * 50;
          b = 112 + t * 44;
          if (ty === 2 && (tx + by) % 4 === 0) {
            r += 16;
            g += 22;
            b += 20;
          }
        } else if (biome === 'shallow_water') {
          const t = Math.max(0, Math.min(1, (elev - 0.3) / 0.08));
          r = 46 + t * 64;
          g = 176 + t * 38;
          b = 186 + t * 24;
          if (elev > 0.362) {
            r += 50;
            g += 26;
            b += 34;
          }
        } else if (biome === 'sand') {
          const t = (elev - 0.38) / 0.11;
          r = 242 + t * 8 + blockTint * 0.5;
          g = 192 + t * 10 + blockTint * 0.5 + macroTex * 0.35;
          b = 198 + t * 10 + blockTint * 0.4;
        } else if (biome === 'grass') {
          r = 108 + blockTint + macroTex * 0.6;
          g = 176 + blockTint + macroTex * 0.7;
          b = 126 + blockTint * 0.6;
          // Abundant pink sakura & hibiscus blossom petals on ground!
          if (blockHash > 74 && tx === 3 && ty === 3) {
            r = 252;
            g = 148;
            b = 184;
          } else if (blockHash < 18 && tx === 4 && ty === 4) {
            r = 255;
            g = 228;
            b = 238;
          }
        } else if (biome === 'jungle') {
          r = 68 + blockTint * 0.7 + macroTex * 0.5;
          g = 138 + blockTint + macroTex * 0.6;
          b = 102 + blockTint * 0.6;
          if (blockHash > 84 && tx === 2 && ty === 5) {
            r = 244;
            g = 114;
            b = 182;
          }
        } else if (biome === 'ruins') {
          const checker = ((bx + by) % 2) * 10;
          r = 178 + checker + blockTint * 0.5;
          g = 152 + checker + blockTint * 0.5;
          b = 156 + checker + blockTint * 0.4;
        } else if (biome === 'crystal') {
          r = 132 + blockTint * 0.8 + macroTex * 0.5;
          g = 86 + blockTint * 0.7;
          b = 156 + blockTint + macroTex * 0.7;
        } else if (biome === 'volcano') {
          const dPeak = Math.hypot(wx - 1660, wy - 720);
          if (dPeak < 76 && (blockHash > 70 || macroTex > 4)) {
            r = 251;
            g = 113;
            b = 133;
          } else {
            r = 88 + blockTint * 0.8;
            g = 62 + blockTint * 0.7;
            b = 82 + blockTint * 0.7;
          }
        }
      } else if (islandIndex === 2) {
        // ISLAND 3: MOONVEIL FROSTBLOOM ISLE — midnight sapphire sea, silver-snow beaches, frost-mint tundra & violet pines
        if (biome === 'deep_water') {
          const t = Math.max(0, Math.min(1, elev / 0.3));
          r = 14 + t * 18;
          g = 34 + t * 38;
          b = 86 + t * 56;
          if (ty === 2 && (tx + by) % 4 === 0) {
            r += 18;
            g += 24;
            b += 30;
          }
        } else if (biome === 'shallow_water') {
          const t = Math.max(0, Math.min(1, (elev - 0.3) / 0.08));
          r = 56 + t * 58;
          g = 122 + t * 54;
          b = 188 + t * 38;
          if (elev > 0.362) {
            r += 54;
            g += 58;
            b += 46;
          }
        } else if (biome === 'sand') {
          const t = (elev - 0.38) / 0.11;
          r = 204 + t * 22 + blockTint * 0.4;
          g = 224 + t * 18 + blockTint * 0.4;
          b = 242 + t * 10 + blockTint * 0.3;
        } else if (biome === 'grass') {
          r = 166 + blockTint * 0.7 + macroTex * 0.6;
          g = 206 + blockTint * 0.7 + macroTex * 0.6;
          b = 222 + blockTint * 0.6;
          if (blockHash > 84 && tx === 3 && ty === 3) {
            r = 192;
            g = 132;
            b = 252;
          }
        } else if (biome === 'jungle') {
          r = 72 + blockTint * 0.7 + macroTex * 0.5;
          g = 114 + blockTint * 0.8 + macroTex * 0.6;
          b = 144 + blockTint * 0.8;
        } else if (biome === 'ruins') {
          const checker = ((bx + by) % 2) * 12;
          r = 128 + checker + blockTint * 0.5;
          g = 148 + checker + blockTint * 0.5;
          b = 182 + checker + blockTint * 0.5;
        } else if (biome === 'crystal') {
          r = 112 + blockTint * 0.8 + macroTex * 0.6;
          g = 94 + blockTint * 0.7;
          b = 194 + blockTint + macroTex * 0.8;
        } else if (biome === 'volcano') {
          const dPeak = Math.hypot(wx - 1660, wy - 720);
          if (dPeak < 76 && (blockHash > 70 || macroTex > 4)) {
            r = 56;
            g = 189;
            b = 248;
          } else {
            r = 56 + blockTint * 0.7;
            g = 64 + blockTint * 0.7;
            b = 98 + blockTint * 0.8;
          }
        }
      } else if (islandIndex >= 3) {
        // ISLAND 4: CRIMSON EMBER SANCTUARY — obsidian sea, amber-gold ash beaches & royal volcanic citadel
        if (biome === 'deep_water') {
          const t = Math.max(0, Math.min(1, elev / 0.3));
          r = 34 + t * 24;
          g = 18 + t * 18;
          b = 44 + t * 26;
          if (ty === 2 && (tx + by) % 4 === 0) {
            r += 24;
            g += 12;
            b += 14;
          }
        } else if (biome === 'shallow_water') {
          const t = Math.max(0, Math.min(1, (elev - 0.3) / 0.08));
          r = 98 + t * 58;
          g = 48 + t * 38;
          b = 64 + t * 28;
          if (elev > 0.362) {
            r += 62;
            g += 34;
            b += 18;
          }
        } else if (biome === 'sand') {
          const t = (elev - 0.38) / 0.11;
          r = 196 + t * 18 + blockTint * 0.6;
          g = 136 + t * 14 + blockTint * 0.5;
          b = 94 + t * 8 + blockTint * 0.4;
        } else if (biome === 'grass') {
          r = 128 + blockTint + macroTex * 0.7;
          g = 88 + blockTint * 0.7 + macroTex * 0.5;
          b = 66 + blockTint * 0.6;
          if (blockHash > 86 && tx === 3 && ty === 3) {
            r = 251;
            g = 191;
            b = 36;
          }
        } else if (biome === 'jungle') {
          r = 86 + blockTint * 0.7 + macroTex * 0.5;
          g = 56 + blockTint * 0.6;
          b = 58 + blockTint * 0.6;
        } else if (biome === 'ruins') {
          const checker = ((bx + by) % 2) * 12;
          r = 148 + checker + blockTint * 0.5;
          g = 112 + checker + blockTint * 0.4;
          b = 88 + checker + blockTint * 0.4;
        } else if (biome === 'crystal') {
          r = 148 + blockTint * 0.8 + macroTex * 0.6;
          g = 62 + blockTint * 0.6;
          b = 116 + blockTint * 0.8;
        } else if (biome === 'volcano') {
          const dPeak = Math.hypot(wx - 1660, wy - 720);
          if (dPeak < 95 && (blockHash > 62 || macroTex > 3)) {
            r = 255;
            g = 132;
            b = 38;
          } else {
            r = 56 + blockTint * 0.7;
            g = 42 + blockTint * 0.6;
            b = 46 + blockTint * 0.6;
          }
        }
      } else {
        // ISLAND 1: TIDEBREAK COVE — classic golden tropical survival island
        if (biome === 'deep_water') {
          const t = Math.max(0, Math.min(1, elev / 0.3));
          r = 12 + t * 14;
          g = 64 + t * 46;
          b = 104 + t * 48;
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
