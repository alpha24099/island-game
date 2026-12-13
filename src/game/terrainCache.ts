import { WORLD_SIZE } from '../shared/types.ts';
import { fbm, getBiomeAt, getIslandElevation } from '../shared/worldGen.ts';

export const TERRAIN_CANVAS_SIZE = 800; // Smooth high-res organic tropical battleground terrain (4 world px per pixel)

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface TerrainPalette {
  deepWaterA: [number, number, number];
  deepWaterB: [number, number, number];
  shallowWaterA: [number, number, number];
  shallowWaterB: [number, number, number];
  foam: [number, number, number];
  wetSand: [number, number, number];
  drySand: [number, number, number];
  grassLight: [number, number, number];
  grassRich: [number, number, number];
  jungleFloor: [number, number, number];
  jungleDeep: [number, number, number];
  ruinsBase: [number, number, number];
  ruinsMoss: [number, number, number];
  crystalBase: [number, number, number];
  crystalGlow: [number, number, number];
  volcanoRock: [number, number, number];
  volcanoMagma: [number, number, number];
  trailColor: [number, number, number];
  flowerA: [number, number, number];
  flowerB: [number, number, number];
}

function getIslandPalette(islandIndex: number): TerrainPalette {
  if (islandIndex === 1) {
    // Island 2: Coral Blossom Atoll
    return {
      deepWaterA: [10, 68, 102],
      deepWaterB: [22, 118, 148],
      shallowWaterA: [40, 166, 182],
      shallowWaterB: [108, 214, 218],
      foam: [248, 236, 242],
      wetSand: [212, 166, 168],
      drySand: [246, 206, 208],
      grassLight: [112, 186, 122],
      grassRich: [76, 152, 98],
      jungleFloor: [52, 124, 84],
      jungleDeep: [38, 96, 68],
      ruinsBase: [186, 160, 158],
      ruinsMoss: [108, 158, 112],
      crystalBase: [132, 90, 158],
      crystalGlow: [216, 142, 236],
      volcanoRock: [84, 60, 78],
      volcanoMagma: [251, 113, 133],
      trailColor: [204, 158, 146],
      flowerA: [255, 154, 192],
      flowerB: [255, 232, 242],
    };
  }
  if (islandIndex === 2) {
    // Island 3: Moonveil Frostbloom Isle
    return {
      deepWaterA: [12, 30, 74],
      deepWaterB: [28, 66, 128],
      shallowWaterA: [52, 118, 178],
      shallowWaterB: [116, 178, 224],
      foam: [228, 242, 255],
      wetSand: [158, 180, 204],
      drySand: [212, 228, 244],
      grassLight: [168, 204, 216],
      grassRich: [120, 168, 182],
      jungleFloor: [64, 108, 134],
      jungleDeep: [44, 78, 104],
      ruinsBase: [138, 154, 184],
      ruinsMoss: [96, 144, 166],
      crystalBase: [96, 86, 176],
      crystalGlow: [168, 132, 252],
      volcanoRock: [54, 62, 92],
      volcanoMagma: [56, 189, 248],
      trailColor: [148, 166, 186],
      flowerA: [196, 142, 255],
      flowerB: [224, 244, 255],
    };
  }
  if (islandIndex >= 3) {
    // Island 4: Crimson Ember Sanctuary
    return {
      deepWaterA: [26, 16, 40],
      deepWaterB: [56, 30, 62],
      shallowWaterA: [96, 48, 66],
      shallowWaterB: [158, 86, 84],
      foam: [248, 206, 182],
      wetSand: [156, 104, 74],
      drySand: [204, 146, 98],
      grassLight: [142, 104, 68],
      grassRich: [108, 76, 54],
      jungleFloor: [82, 56, 52],
      jungleDeep: [58, 38, 42],
      ruinsBase: [156, 120, 92],
      ruinsMoss: [118, 92, 62],
      crystalBase: [142, 62, 110],
      crystalGlow: [244, 114, 182],
      volcanoRock: [54, 40, 44],
      volcanoMagma: [255, 136, 40],
      trailColor: [164, 112, 74],
      flowerA: [251, 191, 36],
      flowerB: [251, 113, 133],
    };
  }
  // Island 1: Tidebreak Cove — lush Free Fire Bermuda tropical battleground
  return {
    deepWaterA: [8, 52, 92],
    deepWaterB: [18, 102, 142],
    shallowWaterA: [28, 154, 182],
    shallowWaterB: [88, 206, 208],
    foam: [236, 248, 250],
    wetSand: [194, 164, 112],
    drySand: [232, 206, 148],
    grassLight: [116, 174, 74],
    grassRich: [76, 142, 62],
    jungleFloor: [52, 114, 52],
    jungleDeep: [36, 86, 44],
    ruinsBase: [158, 152, 130],
    ruinsMoss: [92, 132, 76],
    crystalBase: [86, 82, 126],
    crystalGlow: [176, 128, 242],
    volcanoRock: [64, 56, 58],
    volcanoMagma: [248, 118, 42],
    trailColor: [182, 148, 104],
    flowerA: [250, 224, 102],
    flowerB: [248, 128, 158],
  };
}

// Generates a smooth, high-resolution, Free Fire–style realistic tropical battleground terrain canvas
export function buildTerrainCanvas(seed: number, islandIndex = 0): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TERRAIN_CANVAS_SIZE;
  canvas.height = TERRAIN_CANVAS_SIZE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(TERRAIN_CANVAS_SIZE, TERRAIN_CANVAS_SIZE);
  const data = img.data;
  const scale = WORLD_SIZE / TERRAIN_CANVAS_SIZE;
  const pal = getIslandPalette(islandIndex);

  for (let py = 0; py < TERRAIN_CANVAS_SIZE; py++) {
    const wy = (py + 0.5) * scale;

    for (let px = 0; px < TERRAIN_CANVAS_SIZE; px++) {
      const wx = (px + 0.5) * scale;

      const elev = getIslandElevation(wx, wy, seed);
      const biome = getBiomeAt(wx, wy, seed);

      // Directional sunlight hillshading from NW -> SE for 3D tropical hillside relief
      const elevSE = getIslandElevation(wx + 7, wy + 7, seed);
      const slopeShade = clamp((elev - elevSE) * 290, -28, 26);

      // Multi-scale organic terrain texture (soil variation, grass dappling, sand ripples)
      const macroTex = fbm(wx * 0.0085, wy * 0.0085, seed + 77);
      const midTex = fbm(wx * 0.028, wy * 0.028, seed + 211);
      const fineHash =
        (((px * 374761393 + py * 668265263 + seed * 1442695041) ^ (px * 1274126177)) >>> 0) %
        1000;
      const microGrain = (fineHash / 1000 - 0.5) * 12;

      let r = 0;
      let g = 0;
      let b = 0;

      if (elev < 0.375) {
        // Ocean: deep cobalt to translucent tropical lagoon turquoise
        const depthT = smoothstep(0.05, 0.30, elev);
        const shallowT = smoothstep(0.28, 0.375, elev);
        const dR = mix(pal.deepWaterA[0], pal.deepWaterB[0], depthT);
        const dG = mix(pal.deepWaterA[1], pal.deepWaterB[1], depthT);
        const dB = mix(pal.deepWaterA[2], pal.deepWaterB[2], depthT);

        const sR = mix(pal.shallowWaterA[0], pal.shallowWaterB[0], shallowT);
        const sG = mix(pal.shallowWaterA[1], pal.shallowWaterB[1], shallowT);
        const sB = mix(pal.shallowWaterA[2], pal.shallowWaterB[2], shallowT);

        r = mix(dR, sR, shallowT);
        g = mix(dG, sG, shallowT);
        b = mix(dB, sB, shallowT);

        // Organic sunlit sea swells
        const swell = Math.sin(wx * 0.032 + wy * 0.018 + macroTex * 5.2);
        if (swell > 0.62) {
          const glint = (swell - 0.62) * 32;
          r += glint * 0.7;
          g += glint * 0.9;
          b += glint;
        }

        // Translucent sunlit shallow caustic shimmer
        if (elev > 0.29) {
          const caustic = (midTex - 0.45) * 26 * shallowT;
          r += caustic * 0.6;
          g += caustic * 0.95;
          b += caustic * 0.85;
        }

        // Crisp organic shoreline surf foam
        const surfWave = Math.sin(wx * 0.045 - wy * 0.035 + macroTex * 6.0) * 0.009;
        const foamOuter =
          smoothstep(0.348, 0.362, elev + surfWave) * (1 - smoothstep(0.365, 0.376, elev + surfWave));
        const foamEdge = smoothstep(0.364, 0.374, elev);
        const foamAmt = clamp(foamEdge * 0.88 + foamOuter * 0.45, 0, 0.92);
        r = mix(r, pal.foam[0], foamAmt);
        g = mix(g, pal.foam[1], foamAmt);
        b = mix(b, pal.foam[2], foamAmt);
      } else {
        // Smooth organic landmass transition: Wet Sand -> Dry Sand -> Sunlit Grass -> Dense Jungle
        const sandToDry = smoothstep(0.375, 0.415, elev);
        const sandToGrass = smoothstep(0.455 + (macroTex - 0.5) * 0.045, 0.505 + (macroTex - 0.5) * 0.045, elev);
        const grassToJungle = smoothstep(0.61 + (macroTex - 0.5) * 0.05, 0.69 + (macroTex - 0.5) * 0.05, elev);

        // Beach sand base with wind-swept subtle ripple shading
        const sandRipple = Math.sin(wx * 0.06 + wy * 0.04 + macroTex * 4) * 4;
        const sandR = mix(pal.wetSand[0], pal.drySand[0], sandToDry) + sandRipple;
        const sandG = mix(pal.wetSand[1], pal.drySand[1], sandToDry) + sandRipple * 0.9;
        const sandB = mix(pal.wetSand[2], pal.drySand[2], sandToDry) + sandRipple * 0.7;

        // Lush multi-tone Bermuda grass with natural sun-dappled meadows
        const meadowBlend = smoothstep(0.32, 0.72, macroTex * 0.7 + midTex * 0.3);
        const grassR = mix(pal.grassRich[0], pal.grassLight[0], meadowBlend);
        const grassG = mix(pal.grassRich[1], pal.grassLight[1], meadowBlend);
        const grassB = mix(pal.grassRich[2], pal.grassLight[2], meadowBlend);

        // Rich shaded jungle canopy floor
        const jungleBlend = smoothstep(0.3, 0.75, midTex);
        const junR = mix(pal.jungleDeep[0], pal.jungleFloor[0], jungleBlend);
        const junG = mix(pal.jungleDeep[1], pal.jungleFloor[1], jungleBlend);
        const junB = mix(pal.jungleDeep[2], pal.jungleFloor[2], jungleBlend);

        r = mix(sandR, grassR, sandToGrass);
        g = mix(sandG, grassG, sandToGrass);
        b = mix(sandB, grassB, sandToGrass);

        r = mix(r, junR, grassToJungle);
        g = mix(g, junG, grassToJungle);
        b = mix(b, junB, grassToJungle);

        // Biome landmark floor blending (Ruins, Crystal Grotto, Obsidian Caldera)
        const dTemple = Math.hypot(wx - 2360, wy - 1280);
        if (dTemple < 290 || biome === 'ruins') {
          const tRuins = clamp(1 - smoothstep(145, 285, dTemple), 0, 1);
          const mossFactor = smoothstep(0.42, 0.68, midTex);
          const stoneR = mix(pal.ruinsBase[0], pal.ruinsMoss[0], mossFactor);
          const stoneG = mix(pal.ruinsBase[1], pal.ruinsMoss[1], mossFactor);
          const stoneB = mix(pal.ruinsBase[2], pal.ruinsMoss[2], mossFactor);
          r = mix(r, stoneR, tRuins * 0.88);
          g = mix(g, stoneG, tRuins * 0.88);
          b = mix(b, stoneB, tRuins * 0.88);
        }

        const dCrystal = Math.hypot(wx - 920, wy - 1080);
        if (dCrystal < 270 || biome === 'crystal') {
          const tCrys = clamp(1 - smoothstep(120, 260, dCrystal), 0, 1);
          const vein = smoothstep(0.58, 0.82, midTex);
          const cR = mix(pal.crystalBase[0], pal.crystalGlow[0], vein * 0.6);
          const cG = mix(pal.crystalBase[1], pal.crystalGlow[1], vein * 0.6);
          const cB = mix(pal.crystalBase[2], pal.crystalGlow[2], vein * 0.6);
          r = mix(r, cR, tCrys * 0.86);
          g = mix(g, cG, tCrys * 0.86);
          b = mix(b, cB, tCrys * 0.86);
        }

        const dVolc = Math.hypot(wx - 1660, wy - 720);
        if (dVolc < 290 || biome === 'volcano') {
          const tVolc = clamp(1 - smoothstep(130, 285, dVolc), 0, 1);
          const crack = dVolc < 105 && midTex > 0.64 ? smoothstep(0.64, 0.78, midTex) : 0;
          const vR = mix(pal.volcanoRock[0], pal.volcanoMagma[0], crack);
          const vG = mix(pal.volcanoRock[1], pal.volcanoMagma[1], crack);
          const vB = mix(pal.volcanoRock[2], pal.volcanoMagma[2], crack);
          r = mix(r, vR, tVolc * 0.92);
          g = mix(g, vG, tVolc * 0.92);
          b = mix(b, vB, tVolc * 0.92);
        }

        // Subtle scattered tropical wildflowers & petals on lush meadows
        if (sandToGrass > 0.75 && grassToJungle < 0.55 && dVolc > 240 && dTemple > 210) {
          const flowerDensity = islandIndex === 1 ? 978 : 991;
          if (fineHash > flowerDensity) {
            r = mix(r, pal.flowerA[0], 0.78);
            g = mix(g, pal.flowerA[1], 0.78);
            b = mix(b, pal.flowerA[2], 0.78);
          } else if (fineHash < (islandIndex === 1 ? 18 : 6)) {
            r = mix(r, pal.flowerB[0], 0.72);
            g = mix(g, pal.flowerB[1], 0.72);
            b = mix(b, pal.flowerB[2], 0.72);
          }
        }

        // Apply 3D hillside lighting & organic micro-texture
        const terrainMod = slopeShade + microGrain + (midTex - 0.5) * 14;
        r += terrainMod;
        g += terrainMod * 0.96;
        b += terrainMod * 0.86;
      }

      const idx = (py * TERRAIN_CANVAS_SIZE + px) * 4;
      data[idx] = clamp(Math.round(r), 0, 255);
      data[idx + 1] = clamp(Math.round(g), 0, 255);
      data[idx + 2] = clamp(Math.round(b), 0, 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Paint organic Free Fire–style dirt footpaths & realistic landmark ground details
  const s = 1 / scale;

  // Winding worn battleground dirt footpaths connecting key island regions
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const trailPaths: Array<Array<[number, number]>> = [
    // Castaway Cove -> Central Crossroads -> Obsidian Caldera
    [
      [1560, 2320],
      [1520, 1980],
      [1590, 1620],
      [1640, 1220],
      [1650, 860],
    ],
    // Central Crossroads -> Shipwreck Reef
    [
      [1550, 1860],
      [1260, 1890],
      [960, 1850],
    ],
    // Central Crossroads -> Sun Temple
    [
      [1610, 1580],
      [1940, 1480],
      [2260, 1320],
    ],
    // Central Crossroads -> Crystal Grotto
    [
      [1570, 1520],
      [1280, 1320],
      [1010, 1140],
    ],
  ];

  const [tr, tg, tb] = pal.trailColor;
  for (const pts of trailPaths) {
    // Soft outer dusty shoulder
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * s, pts[0][1] * s);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = ((pts[i][0] + pts[i + 1][0]) / 2) * s;
      const my = ((pts[i][1] + pts[i + 1][1]) / 2) * s;
      ctx.quadraticCurveTo(pts[i][0] * s, pts[i][1] * s, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0] * s, last[1] * s);
    ctx.strokeStyle = `rgba(${tr}, ${tg}, ${tb}, 0.28)`;
    ctx.lineWidth = 11;
    ctx.stroke();

    // Inner compacted dirt footpath
    ctx.strokeStyle = `rgba(${Math.max(0, tr - 18)}, ${Math.max(0, tg - 16)}, ${Math.max(0, tb - 14)}, 0.42)`;
    ctx.lineWidth = 5.5;
    ctx.stroke();
  }
  ctx.restore();

  // 1. Sunken Galleon Reef (West Cove): Curved weathered wooden ship hull ribs in shallow sand
  ctx.save();
  ctx.translate(780 * s, 1840 * s);
  ctx.rotate(-0.38);
  ctx.fillStyle = 'rgba(28, 16, 8, 0.35)';
  ctx.beginPath();
  ctx.ellipse(2, 4, 30, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tapered wooden ship hull silhouette
  ctx.fillStyle = '#5a3a22';
  ctx.strokeStyle = '#2d1a0d';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-28, 0);
  ctx.quadraticCurveTo(-10, -13, 24, -8);
  ctx.lineTo(28, 0);
  ctx.lineTo(24, 8);
  ctx.quadraticCurveTo(-10, 13, -28, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Weathered deck planking & broken ribs
  ctx.fillStyle = '#7c5334';
  ctx.beginPath();
  ctx.ellipse(-2, 0, 20, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3b2414';
  ctx.lineWidth = 1;
  for (let rx = -16; rx <= 16; rx += 6) {
    ctx.beginPath();
    ctx.moveTo(rx, -6);
    ctx.lineTo(rx, 6);
    ctx.stroke();
  }
  // Broken mast stump
  ctx.fillStyle = '#3d2515';
  ctx.beginPath();
  ctx.arc(-2, 0, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Sunken Sun Temple (NE): Ornate ancient circular stone plaza with weathered tiles & golden rune ring
  ctx.save();
  ctx.translate(2360 * s, 1280 * s);
  const plazaGrad = ctx.createRadialGradient(0, 0, 6, 0, 0, 42);
  plazaGrad.addColorStop(0, 'rgba(186, 174, 146, 0.88)');
  plazaGrad.addColorStop(0.75, 'rgba(148, 140, 118, 0.76)');
  plazaGrad.addColorStop(1, 'rgba(120, 114, 96, 0)');
  ctx.fillStyle = plazaGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 42, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(68, 62, 46, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, 32, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 178, 56, 0.72)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.stroke();

  // Radial ancient temple tile lines
  ctx.strokeStyle = 'rgba(62, 56, 42, 0.45)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
    ctx.lineTo(Math.cos(a) * 32, Math.sin(a) * 32);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Obsidian Caldera (North): Glowing basalt crater with radiant fissures
  ctx.save();
  ctx.translate(1660 * s, 720 * s);
  const magmaColor =
    islandIndex === 2
      ? ['rgba(125, 211, 252, 0.92)', 'rgba(56, 189, 248, 0.55)']
      : islandIndex === 1
        ? ['rgba(253, 164, 175, 0.92)', 'rgba(225, 29, 72, 0.55)']
        : ['rgba(255, 168, 68, 0.94)', 'rgba(220, 62, 24, 0.58)'];
  const grad = ctx.createRadialGradient(0, 0, 3, 0, 0, 28);
  grad.addColorStop(0, magmaColor[0]);
  grad.addColorStop(0.55, magmaColor[1]);
  grad.addColorStop(1, 'rgba(55, 42, 44, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return canvas;
}
