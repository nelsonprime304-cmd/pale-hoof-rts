import {
  BG_LIFE_Y,
  BUNKER_X,
  GROUND_BASE_Y,
  HEALTHY_BASE_X,
  MOUNTAIN_BASE_X,
  MOUNTAIN_ELEVATION_PX,
  MOUNTAIN_LEFT_X,
  MOUNTAIN_RIGHT_X,
  MYCELIUM_SEG_WIDTH,
  RAMP_FOOT_X,
  RAMP_TOP_X,
  ROAD_BOT_Y,
  ROAD_TOP_Y,
  SKY_HORIZON_Y,
  VIEW_H,
  zToScreenY,
} from '../core/constants';
import { getElevationOffsetY } from '../core/diplomacy';
import { PAL, lerpHex } from '../core/palette';
import type {
  BackgroundProp,
  BuildNode,
  DesertCaravan,
  MineralVein,
  TowerStructure,
  WorldState,
} from '../core/types';
import { canConstructTower } from '../sim/commands';
import { BAYER_4X4, pEllipse, pLine, px } from './pixelCanvas';

/**
 * Renders the continuous 3-Biome (or 4-Biome Peñón de Canterlot) Gothic Pixel-Art Panorama:
 * Refugio -> Desierto Neutral (+ Elevated Aguja de Canterlot) -> Zona Infectada (El Nido).
 */
export function renderSkyAndParallax(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
): void {
  const centerWorldX = camX + viewW * 0.5;
  const desertBlend = Math.max(0, Math.min(1, (centerWorldX - (state.biomeRefugioEnd - 220)) / 420));
  const nestBlend = Math.max(0, Math.min(1, (centerWorldX - (state.biomeDesiertoEnd - 220)) / 420));
  const dark = state.darkness;

  let topDay = lerpHex('#333840', '#543c2c', desertBlend);
  topDay = lerpHex(topDay, '#2e1d22', nestBlend);
  let midDay = lerpHex('#565558', '#8a6242', desertBlend);
  midDay = lerpHex(midDay, '#4f2b30', nestBlend);
  let horDay = lerpHex('#84786e', '#b88b5d', desertBlend);
  horDay = lerpHex(horDay, '#6e3a38', nestBlend);

  const topCol = lerpHex(topDay, '#0d090c', dark);
  const midCol = lerpHex(midDay, '#1d1115', dark);
  const horCol = lerpHex(horDay, '#3a171c', dark);

  const band1 = 56;
  const band2 = 122;
  ctx.fillStyle = topCol;
  ctx.fillRect(0, 0, viewW, band1);
  drawDitherStrip(ctx, 0, band1 - 12, viewW, 24, topCol, midCol);
  ctx.fillStyle = midCol;
  ctx.fillRect(0, band1 + 12, viewW, band2 - (band1 + 12));
  drawDitherStrip(ctx, 0, band2 - 14, viewW, 28, midCol, horCol);
  ctx.fillStyle = horCol;
  ctx.fillRect(0, band2 + 14, viewW, SKY_HORIZON_Y - (band2 + 14) + 12);

  if (dark > 0.25) {
    ctx.fillStyle = dark > 0.65 ? PAL.bone : PAL.ashLight;
    for (let i = 0; i < 42; i++) {
      const sx = (((i * 97 + 19) % viewW) - (Math.floor(camX * 0.04) % viewW) + viewW) % viewW;
      const sy = (i * 43 + 11) % (SKY_HORIZON_Y - 56);
      if ((i + Math.floor(state.time * 2)) % 9 !== 0) {
        ctx.fillRect(sx, sy, 1, 1);
      }
    }
  }

  const celestialX = Math.round(((state.dayTime * 1.4) % 1) * (viewW + 80) - 40);
  const celestialArc = Math.sin(((state.dayTime * 2) % 1) * Math.PI);
  const celestialY = Math.round(115 - celestialArc * 78);
  if (state.isNight) {
    pEllipse(ctx, celestialX, celestialY, 16, 16, PAL.bloodDark);
    pEllipse(ctx, celestialX, celestialY, 13, 13, PAL.bloodMid);
    pEllipse(ctx, celestialX - 2, celestialY - 2, 9, 9, PAL.bloodFresh);
    px(ctx, celestialX + 4, celestialY + 3, PAL.bloodDark, 4, 3);
    px(ctx, celestialX - 6, celestialY + 4, PAL.bloodDark, 3, 2);
  } else {
    pEllipse(ctx, celestialX, celestialY, 13, 13, PAL.tallowMid);
    pEllipse(ctx, celestialX, celestialY, 9, 9, PAL.tallowPale);
  }

  const cloudCol = lerpHex(
    lerpHex('#6c645f', '#9c7858', desertBlend),
    '#2b191d',
    Math.max(dark * 0.85, nestBlend * 0.7),
  );
  for (let i = 0; i < 12; i++) {
    const cx = Math.floor(
      (((i * 118 + state.time * 4 - camX * 0.12) % (viewW + 140)) + viewW + 140) % (viewW + 140) - 70,
    );
    const cy = 26 + ((i * 23) % 68);
    const cw = 32 + (i % 4) * 18;
    px(ctx, cx, cy, cloudCol, cw, 4);
    px(ctx, cx + 6, cy - 3, cloudCol, cw - 12, 3);
    px(ctx, cx + 10, cy + 4, cloudCol, cw - 20, 2);
  }

  renderFarSilhouettes(ctx, state, camX, viewW, dark);
  renderMidParallax(ctx, state, camX, viewW, dark);
}

function drawDitherStrip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colA: string,
  colB: string,
): void {
  ctx.fillStyle = colA;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = colB;
  for (let row = 0; row < h; row += 2) {
    const t = row / Math.max(1, h);
    const bRow = BAYER_4X4[(y + row) & 3]!;
    for (let col = 0; col < w; col += 2) {
      if (t > bRow[(x + col) & 3]!) {
        ctx.fillRect(x + col, y + row, 2, 2);
      }
    }
  }
}

function renderFarSilhouettes(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
  dark: number,
): void {
  const refCol = lerpHex('#2b282b', '#140f12', dark);
  const desCol = lerpHex('#573c2a', '#1b1111', dark);
  const nidCol = lerpHex('#2a181c', '#10080a', dark);

  const canterX = Math.round(130 - camX * 0.18);
  if (canterX > -220 && canterX < viewW + 220) {
    ctx.fillStyle = refCol;
    for (let x = -90; x <= 140; x += 2) {
      const h = Math.max(0, 62 - Math.abs(x - 15) * 0.52 + Math.sin(x * 0.08) * 6);
      ctx.fillRect(canterX + x, SKY_HORIZON_Y - Math.round(h), 2, Math.round(h) + 18);
    }
    px(ctx, canterX + 6, SKY_HORIZON_Y - 82, refCol, 6, 28);
    px(ctx, canterX + 18, SKY_HORIZON_Y - 94, refCol, 8, 38);
    px(ctx, canterX + 20, SKY_HORIZON_Y - 102, refCol, 4, 8);
    px(ctx, canterX + 30, SKY_HORIZON_Y - 74, refCol, 6, 22);
    px(ctx, canterX + 21, SKY_HORIZON_Y - 78, PAL.tallowMid, 1, 2);
  }

  for (let i = 0; i < 11; i++) {
    const worldAnchor = 1050 + i * 210;
    const mx = Math.round(worldAnchor * 0.25 - camX * 0.22 + 120);
    if (mx < -120 || mx > viewW + 120) continue;
    const mh = 28 + (i % 3) * 14;
    const mw = 68 + (i % 2) * 32;
    px(ctx, mx, SKY_HORIZON_Y - mh, desCol, mw, mh + 12);
    px(ctx, mx - 12, SKY_HORIZON_Y - Math.round(mh * 0.65), desCol, mw + 24, Math.round(mh * 0.65) + 12);
  }

  const nestX = Math.round((state.infectedBase.x - 170) * 0.25 - camX * 0.22 + 40);
  if (nestX > -240 && nestX < viewW + 240) {
    ctx.fillStyle = nidCol;
    for (let k = 0; k < 6; k++) {
      const sx = nestX + k * 34;
      const sh = 42 + ((k * 19) % 38);
      px(ctx, sx, SKY_HORIZON_Y - sh, nidCol, 14, sh + 16);
      px(ctx, sx + 4, SKY_HORIZON_Y - sh - 16, nidCol, 6, 16);
      pLine(ctx, sx, SKY_HORIZON_Y - 12, sx + 18, SKY_HORIZON_Y - sh + 6, PAL.bloodDry, 2);
    }
  }
}

function renderMidParallax(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
  dark: number,
): void {
  const step = 4;
  for (let sx = 0; sx < viewW; sx += step) {
    const wx = camX + sx;
    const ridgeX = wx * 0.5;
    let h = 16;
    let col: string = PAL.slateDark;

    if (wx < state.biomeRefugioEnd) {
      h = 20 + Math.round(Math.sin(ridgeX * 0.03) * 8 + ((Math.floor(ridgeX / 12) * 7) % 10));
      col = lerpHex('#242123', '#100c0d', dark);
    } else if (wx < state.biomeDesiertoEnd) {
      h = 14 + Math.round(Math.sin(ridgeX * 0.015) * 10 + Math.cos(ridgeX * 0.04) * 5);
      col = lerpHex('#4a3324', '#18100f', dark);
    } else {
      h = 18 + Math.round(Math.abs(Math.sin(ridgeX * 0.05)) * 18);
      col = lerpHex('#2c181d', '#11070a', dark);
    }
    ctx.fillStyle = col;
    ctx.fillRect(sx, SKY_HORIZON_Y - h + 6, step, h + 16);
  }
}

/**
 * Renders ground planes, living background biome turf, combat Z-band road,
 * dynamic Mycelium/Carrion carpet, persistent Gore Decals, Peñón de Canterlot 2.5D Mountain,
 * Props, Veins, Bunker, Main Bases, and all Gothic Towers / Canterlot Legacy Relics!
 */
export function renderGroundAndStructures(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
): void {
  const startX = Math.max(0, Math.floor(camX) - 16);
  const endX = Math.min(state.worldWidth, Math.ceil(camX + viewW) + 16);
  const refEnd = state.biomeRefugioEnd;
  const desEnd = state.biomeDesiertoEnd;
  const segCount = state.myceliumGrid.length;

  // 1. Background diorama strip & Combat valley road
  const chunk = 8;
  for (let wx = Math.floor(startX / chunk) * chunk; wx < endX; wx += chunk) {
    const sx = Math.round(wx - camX);
    let bgGround: string = PAL.slateDark;
    let roadTop: string = PAL.woodDark;
    let roadMain: string = PAL.slateDark;
    let fgDark: string = PAL.abyss;

    if (wx < refEnd) {
      bgGround = '#2d2824';
      roadTop = '#3e352e';
      roadMain = '#332b26';
      fgDark = '#171211';
    } else if (wx < desEnd) {
      bgGround = '#694a31';
      roadTop = '#7d5b3e';
      roadMain = '#63462e';
      fgDark = '#291c14';
    } else {
      bgGround = '#331d21';
      roadTop = '#401e23';
      roadMain = '#2c1519';
      fgDark = '#14090b';
    }

    ctx.fillStyle = bgGround;
    ctx.fillRect(sx, SKY_HORIZON_Y, chunk, ROAD_TOP_Y - SKY_HORIZON_Y);
    ctx.fillStyle = roadTop;
    ctx.fillRect(sx, ROAD_TOP_Y, chunk, 6);
    ctx.fillStyle = roadMain;
    ctx.fillRect(sx, ROAD_TOP_Y + 6, chunk, GROUND_BASE_Y - (ROAD_TOP_Y + 6));
    ctx.fillStyle = fgDark;
    ctx.fillRect(sx, GROUND_BASE_Y, chunk, VIEW_H - GROUND_BASE_Y);

    const h1 = (Math.imul(wx ^ 0x9e3779b9, 2246822519) >>> 16) & 255;
    const h2 = (Math.imul((wx + 37) ^ 0x85ebca6b, 3266489917) >>> 16) & 255;
    if (h1 < 90) {
      ctx.fillStyle = wx < refEnd ? PAL.slateMid : wx < desEnd ? PAL.sandLight : PAL.fleshDark;
      ctx.fillRect(sx + (h1 % 5), ROAD_TOP_Y + 8 + (h2 % 38), 3 + (h1 % 3), 1);
    }
    if (h2 < 85) {
      ctx.fillStyle = wx < desEnd ? PAL.sandAbyss : PAL.abyss;
      ctx.fillRect(sx + (h2 % 4), ROAD_TOP_Y + 11 + ((h1 * 3) % 34), 3, 1);
    }
  }

  // 2. Continuous Organic Carrion Mycelium / Flesh Carpet spreading across the valley road
  for (let wx = Math.floor(startX / 4) * 4; wx < endX; wx += 4) {
    const segFloat = wx / MYCELIUM_SEG_WIDTH;
    const s0 = Math.max(0, Math.min(segCount - 1, Math.floor(segFloat)));
    const s1 = Math.max(0, Math.min(segCount - 1, s0 + 1));
    const frac = segFloat - Math.floor(segFloat);
    const cov = state.myceliumGrid[s0]! * (1 - frac) + state.myceliumGrid[s1]! * frac;
    if (cov <= 0.08) continue;

    const sx = Math.round(wx - camX);
    const waveTop = Math.round(Math.sin(wx * 0.09 + state.time * 1.4) * 3 + Math.cos(wx * 0.21) * 2);
    const waveBot = Math.round(Math.cos(wx * 0.08 - state.time * 1.1) * 3);
    const fullH = ROAD_BOT_Y - ROAD_TOP_Y + 8;
    const bandH = Math.max(6, Math.round(cov * fullH));
    const yTop = ROAD_TOP_Y + Math.round((fullH - bandH) * 0.5) + waveTop;
    const yH = Math.max(4, bandH + waveBot);

    ctx.fillStyle = PAL.bloodDry;
    ctx.fillRect(sx, yTop, 4, yH);
    if (yH > 8) {
      ctx.fillStyle = PAL.bloodDark;
      ctx.fillRect(sx, yTop + 3, 4, yH - 6);
    }
    const veinY = yTop + Math.round(yH * 0.5 + Math.sin(wx * 0.06) * (yH * 0.24));
    ctx.fillStyle = PAL.bloodMid;
    ctx.fillRect(sx, veinY, 4, 2);
    if ((wx * 13) % 37 === 0 && cov > 0.35) {
      px(ctx, sx, veinY - 2, PAL.bileMid, 3, 2);
      px(ctx, sx + 1, veinY - 2, PAL.sporePale, 1, 1);
    }
  }

  // 2b. EL PEÑÓN DE CANTERLOT (Elevated 2.5D Granite & Weathered Marble Plateau + Single Ramp!)
  if (state.canterlotBase && MOUNTAIN_RIGHT_X + 80 > camX && RAMP_FOOT_X - 80 < camX + viewW) {
    drawCanterlotMountainAndRamp(ctx, state, camX);
  }

  // 3. Persistent Seeded Gore, Bone & Burrow Crater Decals (elevation-aware!)
  for (const d of state.decals) {
    if (d.x < camX - 36 || d.x > camX + viewW + 36) continue;
    const sx = Math.round(d.x - camX);
    const elevY = getElevationOffsetY(d.elevation, d.x);
    const sy = zToScreenY(d.z) - elevY;
    const j1 = (d.seed % 7) - 3;
    const j2 = ((d.seed >> 3) % 5) - 2;
    const j3 = ((d.seed >> 6) % 9) - 4;

    if (d.kind === 'blood_pool') {
      pEllipse(ctx, sx, sy, d.size, Math.max(2, Math.round(d.size * 0.36)), PAL.bloodDark);
      pEllipse(ctx, sx + j1, sy + (j2 & 1), Math.max(2, Math.round(d.size * 0.6)), Math.max(1, Math.round(d.size * 0.24)), PAL.bloodMid);
      px(ctx, sx - d.size - 2 + j2, sy + 1, PAL.bloodDark, 3, 2);
      px(ctx, sx + d.size + j1, sy - 1, PAL.bloodFresh, 2, 1);
    } else if (d.kind === 'viscera') {
      pEllipse(ctx, sx, sy, d.size, Math.max(2, Math.round(d.size * 0.4)), PAL.bloodDry);
      pEllipse(ctx, sx + j1, sy, Math.round(d.size * 0.55), 2, PAL.bloodDark);
      px(ctx, sx - 4 + j2, sy - 1, PAL.fleshMid, 4, 2);
      px(ctx, sx + j1, sy, PAL.fleshPale, 3, 1);
      px(ctx, sx + 3 + j2, sy, PAL.bone, 2, 1);
      px(ctx, sx - 1 + j3, sy + 1, PAL.bloodBright, 2, 1);
    } else if (d.kind === 'bone_bits') {
      px(ctx, sx - 4 + j1, sy, PAL.bloodDry, 8, 2);
      px(ctx, sx - 3 + j2, sy - 1, PAL.boneShadow, 4, 1);
      px(ctx, sx + 2 + j1, sy, PAL.bone, 3, 2);
      px(ctx, sx - 5, sy + 1, PAL.bone, 2, 1);
    } else if (d.kind === 'bile_stain') {
      pEllipse(ctx, sx, sy, d.size, Math.max(2, Math.round(d.size * 0.38)), PAL.bileDark);
      pEllipse(ctx, sx + j1, sy, Math.round(d.size * 0.5), 2, PAL.bileMid);
      px(ctx, sx - 2 + j2, sy - 1, PAL.bileLight, 4, 2);
    } else if (d.kind === 'burrow_hole') {
      pEllipse(ctx, sx, sy, d.size + 2, 7, PAL.ink);
      pEllipse(ctx, sx, sy, d.size - 1, 5, PAL.bloodDry);
      pEllipse(ctx, sx, sy + 1, Math.round(d.size * 0.6), 3, PAL.abyss);
      px(ctx, sx - d.size + 2, sy - 4, PAL.fleshMid, 4, 2);
      px(ctx, sx + d.size - 6, sy - 3, PAL.bone, 3, 2);
      px(ctx, sx - 3, sy - 5, PAL.bloodBright, 5, 2);
    } else if (d.kind === 'scorch') {
      pEllipse(ctx, sx, sy, d.size, Math.max(2, Math.round(d.size * 0.35)), PAL.abyss);
      px(ctx, sx - 2 + j2, sy, PAL.slateDark, 5, 1);
    }
  }

  // 4. Living Background Props
  for (const prop of state.props) {
    if (prop.x < camX - 90 || prop.x > camX + viewW + 90) continue;
    drawBackgroundProp(ctx, prop, Math.round(prop.x - camX), state.time);
  }

  // 5. Sanctuary Safe Bunker
  if (BUNKER_X > camX - 90 && BUNKER_X < camX + viewW + 90) {
    drawSanctuaryBunker(ctx, state, Math.round(BUNKER_X - camX));
  }

  // 6. Main Bases (Bastión del Refugio, Corazón del Nido, and Trono de la Aguja de Canterlot!)
  if (HEALTHY_BASE_X > camX - 110 && HEALTHY_BASE_X < camX + viewW + 110) {
    drawHealthyMainBase(ctx, state, Math.round(HEALTHY_BASE_X - camX));
  }
  if (state.infectedBase.x > camX - 110 && state.infectedBase.x < camX + viewW + 110) {
    drawInfectedMainBase(ctx, state, Math.round(state.infectedBase.x - camX));
  }
  if (state.canterlotBase && MOUNTAIN_BASE_X > camX - 120 && MOUNTAIN_BASE_X < camX + viewW + 120) {
    drawCanterlotMainBase(ctx, state, Math.round(MOUNTAIN_BASE_X - camX));
  }

  // 7. Desert Mineral Veins
  for (const v of state.veins) {
    if (v.x < camX - 50 || v.x > camX + viewW + 50) continue;
    const isSurged = state.amberSurgeTimer > 0 && state.amberSurgeVeinId === v.id;
    drawMineralVein(ctx, v, Math.round(v.x - camX), zToScreenY(v.z), state.time, isSurged);
  }

  // 7b. Dynamic Contested Desert Objective: Lost Canterlot Supply Caravan
  if (state.caravan && state.caravan.x > camX - 70 && state.caravan.x < camX + viewW + 70) {
    drawDesertCaravan(ctx, state.caravan, Math.round(state.caravan.x - camX), state.time);
  }

  // 8. Tactical Build Nodes, Buried Desert Relics & All 14 Constructed Structures
  for (const node of state.buildNodes) {
    if (node.x < camX - 70 || node.x > camX + viewW + 70) continue;
    drawBuildNodeAndTower(ctx, state, node, Math.round(node.x - camX));
  }
}

/**
 * Renders the monumental elevated Peñón de Canterlot (granite & weathered marble plateau,
 * sheer eastern cliff, ancient gothic arches, torn royal crimson banners, and the SINGLE
 * stepped stone ascent ramp from RAMP_FOOT_X to RAMP_TOP_X).
 */
function drawCanterlotMountainAndRamp(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
): void {
  const topY = ROAD_TOP_Y - MOUNTAIN_ELEVATION_PX;
  const platLeft = Math.round(RAMP_TOP_X - camX);
  const platRight = Math.round(MOUNTAIN_RIGHT_X - camX);
  const platW = platRight - platLeft;
  const cliffBot = ROAD_TOP_Y + 4;
  const cliffH = cliffBot - topY;

  // 1. Massive weathered marble/granite mountain cliff body under the summit
  px(ctx, platLeft - 6, topY + 26, PAL.ink, platW + 24, cliffH - 24);
  px(ctx, platLeft - 4, topY + 28, PAL.slateDark, platW + 20, cliffH - 26);
  // Chiseled vertical granite buttresses & carved ruined cathedral relief arches along cliff face!
  for (let bx = platLeft + 14; bx < platRight - 14; bx += 56) {
    px(ctx, bx, topY + 28, PAL.marbleDark, 14, cliffH - 26);
    px(ctx, bx + 2, topY + 28, PAL.marbleMid, 4, cliffH - 28);
    // Dark recessed gothic arch niche between buttresses
    px(ctx, bx + 20, topY + 34, PAL.abyss, 26, cliffH - 36);
    px(ctx, bx + 22, topY + 32, PAL.slateMid, 22, 3);
    // Torn royal crimson banner hanging over cliff wall
    const sway = Math.round(Math.sin(state.time * 3.2 + bx * 0.05) * 1.5);
    px(ctx, bx + 30, topY + 28, PAL.royalCrimson, 7, 22);
    px(ctx, bx + 31 + sway, topY + 48, PAL.royalCrimsonLight, 5, 6);
    px(ctx, bx + 32, topY + 30, PAL.goldMid, 3, 14);
  }
  // Sheer eastern cliff drop-off crags
  px(ctx, platRight + 6, topY + 32, PAL.ink, 14, cliffH - 30);
  px(ctx, platRight + 8, topY + 38, PAL.slateMid, 12, cliffH - 36);
  px(ctx, platRight + 16, topY + 52, PAL.sandDark, 14, cliffH - 50);

  // 2. Elevated Marble-Cobblestone Summit Road & Gilded Parapet Lip
  px(ctx, platLeft - 2, topY - 2, PAL.ink, platW + 10, 32);
  px(ctx, platLeft, topY, PAL.marbleMid, platW + 6, 6);
  px(ctx, platLeft, topY + 6, PAL.marbleDark, platW + 6, 22);
  // Subtle funeral-gold royal trim line running along the summit terrace
  px(ctx, platLeft + 4, topY + 4, PAL.goldDeep, platW - 2, 2);
  px(ctx, platLeft, topY + 26, PAL.marbleLight, platW + 6, 3);
  px(ctx, platLeft, topY + 29, PAL.goldDeep, platW + 6, 2);

  // 3. THE SINGLE STONE ENTRANCE RAMP (RAMP_FOOT_X = 1760 -> RAMP_TOP_X = 1910)
  const rampStartX = Math.round(RAMP_FOOT_X - camX);
  const rampEndX = Math.round(RAMP_TOP_X - camX);
  const rampSpan = Math.max(1, rampEndX - rampStartX);
  const steps = 30;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const rx = Math.round(rampStartX + t * rampSpan);
    const ry = Math.round(ROAD_TOP_Y - t * MOUNTAIN_ELEVATION_PX);
    const colW = Math.ceil(rampSpan / steps) + 1;
    // Stone support masonry beneath ramp
    px(ctx, rx, ry + 26, PAL.ink, colW, Math.max(2, cliffBot - (ry + 24)));
    px(ctx, rx, ry + 27, PAL.slateDark, colW, Math.max(1, cliffBot - (ry + 26)));
    // Cobblestone stepped ramp deck
    px(ctx, rx, ry - 2, PAL.ink, colW, 30);
    px(ctx, rx, ry, i % 2 === 0 ? PAL.marbleLight : PAL.marbleMid, colW, 5);
    px(ctx, rx, ry + 5, PAL.marbleDark, colW, 21);
    px(ctx, rx, ry + 25, PAL.goldDeep, colW, 2);
  }
  // Ramp entry stone marker & golden torch brazier at RAMP_FOOT_X
  px(ctx, rampStartX - 6, ROAD_TOP_Y - 16, PAL.ink, 8, 22);
  px(ctx, rampStartX - 5, ROAD_TOP_Y - 15, PAL.marbleMid, 6, 20);
  px(ctx, rampStartX - 4, ROAD_TOP_Y - 19, PAL.goldBright, 4, 4);
  // Crisp signifier tag at ramp entrance
  ctx.font = 'bold 6px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.ink;
  ctx.fillText('▲ ACCESO AGUJA', rampStartX + 18, ROAD_TOP_Y - 22);
  ctx.fillStyle = PAL.goldPale;
  ctx.fillText('▲ ACCESO AGUJA', rampStartX + 17, ROAD_TOP_Y - 23);
}

/**
 * Renders El Trono de la Aguja de Canterlot (weathered marble & funeral-gold cathedral fortress
 * perched atop the mountain summit, strictly gothic with ZERO neon).
 */
function drawCanterlotMainBase(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  sx: number,
): void {
  const base = state.canterlotBase;
  if (!base) return;
  const y = ROAD_TOP_Y + 6 - MOUNTAIN_ELEVATION_PX;
  const dmgPct = 1 - base.hp / base.maxHp;

  // Monumental gothic marble keep & gilded flying buttresses
  px(ctx, sx - 42, y - 82, PAL.ink, 84, 82);
  px(ctx, sx - 40, y - 80, PAL.marbleDark, 80, 80);
  px(ctx, sx - 36, y - 78, PAL.marbleMid, 72, 22);
  px(ctx, sx - 34, y - 76, PAL.marbleLight, 68, 6);

  // Twin side cathedral towers + towering central solar spire
  px(ctx, sx - 38, y - 104, PAL.ink, 18, 28);
  px(ctx, sx - 36, y - 102, PAL.marbleMid, 14, 26);
  px(ctx, sx - 34, y - 112, PAL.goldDeep, 10, 10);
  px(ctx, sx + 20, y - 104, PAL.ink, 18, 28);
  px(ctx, sx + 22, y - 102, PAL.marbleMid, 14, 26);
  px(ctx, sx + 24, y - 112, PAL.goldDeep, 10, 10);

  px(ctx, sx - 17, y - 122, PAL.ink, 34, 46);
  px(ctx, sx - 15, y - 120, PAL.marbleLight, 30, 44);
  px(ctx, sx - 11, y - 134, PAL.goldMid, 22, 14);
  px(ctx, sx - 5, y - 144, PAL.goldBright, 10, 10);
  px(ctx, sx - 2, y - 152, PAL.goldPale, 4, 8);

  // Royal Crimson & Gold Rose Window + Imperial Banner
  pEllipse(ctx, sx, y - 92, 9, 9, PAL.ink);
  pEllipse(ctx, sx, y - 92, 7, 7, PAL.royalCrimson);
  pEllipse(ctx, sx, y - 92, 4, 4, PAL.goldBright);
  px(ctx, sx - 1, y - 94, PAL.goldPale, 2, 4);

  const wave = Math.round(Math.sin(state.time * 4.5) * 2);
  px(ctx, sx - 31, y - 126, PAL.goldMid, 2, 16);
  px(ctx, sx - 29, y - 125, PAL.royalCrimson, 14, 7);
  px(ctx, sx - 21, y - 124 + wave, PAL.royalCrimsonLight, 6, 5);
  px(ctx, sx - 25, y - 123, PAL.goldBright, 4, 2);

  // Sealed Gilded Vault Doors
  px(ctx, sx - 15, y - 38, PAL.ink, 30, 38);
  px(ctx, sx - 13, y - 36, PAL.goldDeep, 26, 36);
  px(ctx, sx - 11, y - 34, PAL.goldMid, 10, 34);
  px(ctx, sx + 1, y - 34, PAL.goldMid, 10, 34);
  px(ctx, sx - 1, y - 36, PAL.ink, 2, 36);

  if (dmgPct > 0.25) {
    pLine(ctx, sx - 22, y - 66, sx - 8, y - 36, PAL.ink, 2);
  }
  if (dmgPct > 0.6) {
    pLine(ctx, sx + 22, y - 70, sx + 6, y - 30, PAL.royalCrimson, 2);
  }
  if (base.hitFlash > 0) {
    ctx.fillStyle = 'rgba(242, 223, 160, 0.42)';
    ctx.fillRect(sx - 40, y - 134, 80, 134);
  }

  drawStructureHpBar(ctx, sx, y - 158, 70, base.hp, base.maxHp, PAL.goldBright);
}

function drawDesertCaravan(
  ctx: CanvasRenderingContext2D,
  caravan: DesertCaravan,
  sx: number,
  time: number,
): void {
  const y = ROAD_TOP_Y + 26;
  const pulse = Math.sin(time * 5.2 + caravan.pulsePhase);

  const capCol =
    caravan.capturingFaction === 'canterlot'
      ? PAL.goldPale
      : caravan.capturingFaction === 'healthy'
        ? PAL.tallowPale
        : caravan.capturingFaction === 'infected'
          ? PAL.bloodBright
          : PAL.boneShadow;
  pEllipse(ctx, sx, y + 3, 28 + Math.round(pulse * 2), 7, capCol);
  pEllipse(ctx, sx, y + 3, 24, 5, PAL.sandDark);

  px(ctx, sx - 20, y - 16, PAL.ink, 40, 14);
  px(ctx, sx - 19, y - 15, PAL.woodDark, 38, 12);
  px(ctx, sx - 18, y - 14, PAL.woodMid, 36, 5);
  px(ctx, sx - 12, y - 15, PAL.ironMid, 2, 12);
  px(ctx, sx + 10, y - 15, PAL.ironMid, 2, 12);
  px(ctx, sx - 4, y - 13, PAL.tallowMid, 8, 6);
  px(ctx, sx - 2, y - 12, PAL.amberGlint, 4, 4);
  px(ctx, sx - 16, y - 22, PAL.ink, 24, 7);
  px(ctx, sx - 15, y - 21, PAL.boneShadow, 22, 5);
  px(ctx, sx - 14, y - 20, PAL.parchment, 18, 2);

  px(ctx, sx + 14, y - 8, PAL.ink, 9, 8);
  px(ctx, sx + 15, y - 7, PAL.woodLight, 7, 6);
  px(ctx, sx + 17, y - 6, PAL.amberGlint, 3, 2);

  pEllipse(ctx, sx - 12, y - 2, 6, 6, PAL.ink);
  pEllipse(ctx, sx - 12, y - 2, 4, 4, PAL.woodLight);
  px(ctx, sx - 13, y - 3, PAL.ironLight, 2, 2);
  pEllipse(ctx, sx + 11, y - 1, 5, 5, PAL.ink);
  pEllipse(ctx, sx + 11, y - 1, 3, 3, PAL.woodMid);

  const wave = Math.round(Math.sin(time * 6.5) * 2);
  px(ctx, sx - 16, y - 38, PAL.ironMid, 2, 18);
  px(ctx, sx - 14, y - 37, PAL.tallowBright, 11, 5);
  px(ctx, sx - 5, y - 36 + wave, PAL.tallowMid, 5, 4);

  // 3-way capture bar (0..100 filled in capturingFaction color)
  const barW = 44;
  const bx = Math.round(sx - barW / 2);
  const by = y - 47;
  px(ctx, bx - 1, by - 1, PAL.ink, barW + 2, 6);
  px(ctx, bx, by, PAL.abyss, barW, 4);
  if (caravan.capture > 0 && caravan.capturingFaction) {
    const fw = Math.round((caravan.capture / 100) * barW);
    px(ctx, bx, by, capCol, fw, 4);
  }

  ctx.font = 'bold 7px monospace';
  ctx.textAlign = 'center';
  const secLeft = Math.max(0, Math.ceil(caravan.life));
  const label = `★ CARAVANA ${secLeft}s`;
  ctx.fillStyle = PAL.ink;
  ctx.fillText(label, sx + 1, by - 3);
  ctx.fillStyle = pulse > 0 ? PAL.tallowPale : PAL.amberGlint;
  ctx.fillText(label, sx, by - 4);
}

function drawBackgroundProp(
  ctx: CanvasRenderingContext2D,
  prop: BackgroundProp,
  sx: number,
  time: number,
): void {
  const y = BG_LIFE_Y;
  const shakeX = prop.shakeTimer > 0 ? Math.round(Math.sin(time * 55) * 2) : 0;
  const x = sx + shakeX;

  switch (prop.kind) {
    case 'sanctuary_house': {
      // Gothic weathered timber & stone Equestrian cottage with smoking chimney
      px(ctx, x - 26, y - 34, PAL.slateDark, 52, 34);
      px(ctx, x - 24, y - 32, PAL.woodDark, 48, 30);
      // Timber cross-beams
      px(ctx, x - 24, y - 20, PAL.woodMid, 48, 2);
      px(ctx, x - 2, y - 32, PAL.woodMid, 4, 30);
      // Pitched slate roof
      for (let r = 0; r < 14; r++) {
        px(ctx, x - 30 + r * 2, y - 34 - r, PAL.ironDark, 60 - r * 4, 2);
      }
      // Chimney & rising ash wisp
      px(ctx, x + 12, y - 50, PAL.slateMid, 7, 16);
      const smokeOff = Math.round(Math.sin(time * 2 + x) * 3);
      px(ctx, x + 14 + smokeOff, y - 56, PAL.slateLight, 3, 4);
      // Warm tallow hearth window
      px(ctx, x - 16, y - 16, PAL.ink, 9, 9);
      px(ctx, x - 15, y - 15, PAL.tallowMid, 7, 7);
      px(ctx, x - 14, y - 14, PAL.tallowBright, 3, 3);
      px(ctx, x + 8, y - 16, PAL.ink, 9, 9);
      px(ctx, x + 9, y - 15, PAL.tallowDeep, 7, 7);
      // Wooden door
      px(ctx, x - 4, y - 14, PAL.ink, 8, 14);
      px(ctx, x - 3, y - 13, PAL.woodMid, 6, 13);
      break;
    }
    case 'crate_stack': {
      // Stacked wooden storage crates managed by Sanctuary civilians!
      const boxes = [
        { dx: -14, dy: -11, w: 12, h: 11 },
        { dx: -1, dy: -11, w: 13, h: 11 },
        { dx: -8, dy: -21, w: 12, h: 10 },
      ];
      for (const b of boxes) {
        px(ctx, x + b.dx, y + b.dy, PAL.ink, b.w, b.h);
        px(ctx, x + b.dx + 1, y + b.dy + 1, PAL.woodMid, b.w - 2, b.h - 2);
        px(ctx, x + b.dx + 2, y + b.dy + 2, PAL.woodLight, b.w - 4, 2);
        pLine(ctx, x + b.dx + 1, y + b.dy + 1, x + b.dx + b.w - 2, y + b.dy + b.h - 2, PAL.woodDark, 1);
      }
      break;
    }
    case 'campfire': {
      // Crackling Sanctuary campfire with stone ring
      px(ctx, x - 8, y - 3, PAL.slateMid, 16, 4);
      px(ctx, x - 5, y - 5, PAL.woodDark, 10, 3);
      const flick = Math.floor(time * 9 + x) % 3;
      px(ctx, x - 4, y - 9 - flick, PAL.tallowDeep, 8, 6 + flick);
      px(ctx, x - 3, y - 11 - (flick % 2), PAL.tallowMid, 6, 7);
      px(ctx, x - 1, y - 10, PAL.tallowBright, 3, 5);
      px(ctx, x, y - 8, PAL.tallowPale, 1, 2);
      break;
    }
    case 'mess_table': {
      // Rustic wooden table with ration bowls where civilians eat!
      px(ctx, x - 16, y - 9, PAL.ink, 32, 3);
      px(ctx, x - 15, y - 8, PAL.woodLight, 30, 2);
      px(ctx, x - 13, y - 6, PAL.woodDark, 3, 6);
      px(ctx, x + 10, y - 6, PAL.woodDark, 3, 6);
      // Wooden bowls & bread
      px(ctx, x - 10, y - 11, PAL.boneShadow, 5, 2);
      px(ctx, x + 4, y - 11, PAL.boneShadow, 5, 2);
      px(ctx, x - 2, y - 11, PAL.tallowMid, 4, 2);
      break;
    }
    case 'lantern_post': {
      px(ctx, x - 1, y - 34, PAL.ironDark, 3, 34);
      px(ctx, x - 1, y - 34, PAL.ironMid, 9, 2);
      px(ctx, x + 5, y - 32, PAL.ink, 5, 7);
      px(ctx, x + 6, y - 31, PAL.tallowBright, 3, 5);
      px(ctx, x + 7, y - 30, PAL.tallowPale, 1, 2);
      break;
    }
    case 'quarantine_sign': {
      px(ctx, x - 1, y - 24, PAL.woodDark, 3, 24);
      px(ctx, x - 11, y - 24, PAL.ink, 22, 11);
      px(ctx, x - 10, y - 23, PAL.woodMid, 20, 9);
      px(ctx, x - 7, y - 20, PAL.bloodFresh, 14, 2);
      px(ctx, x - 5, y - 17, PAL.bone, 10, 1);
      break;
    }
    case 'desert_ribcage': {
      // Giant bleached bones jutting from desert sand
      px(ctx, x - 18, y - 3, PAL.sandDark, 36, 4);
      for (let r = -12; r <= 12; r += 6) {
        pLine(ctx, x + r, y - 2, x + r - 3, y - 15, PAL.boneShadow, 2);
        pLine(ctx, x + r - 3, y - 15, x + r + 3, y - 18, PAL.bone, 1);
      }
      break;
    }
    case 'ruined_wagon': {
      px(ctx, x - 18, y - 12, PAL.woodDark, 30, 8);
      px(ctx, x - 16, y - 11, PAL.woodMid, 26, 5);
      pEllipse(ctx, x - 10, y - 4, 6, 6, PAL.woodDark);
      pEllipse(ctx, x - 10, y - 4, 4, 4, PAL.sandDark);
      pLine(ctx, x + 8, y - 10, x + 20, y - 3, PAL.woodLight, 2);
      break;
    }
    case 'desert_spire': {
      px(ctx, x - 14, y - 38, PAL.sandDark, 28, 38);
      px(ctx, x - 10, y - 52, PAL.sandMid, 18, 16);
      px(ctx, x - 6, y - 58, PAL.sandLight, 9, 8);
      break;
    }
    case 'ruin_wall': {
      // Crumbling gothic stone ruin wall extending to road edge so idle Infected bonk right against it!
      const wallBot = ROAD_TOP_Y + 8;
      px(ctx, x - 7, wallBot - 44, PAL.ink, 15, 44);
      px(ctx, x - 6, wallBot - 43, PAL.slateDark, 13, 43);
      px(ctx, x - 5, wallBot - 40, PAL.slateMid, 11, 5);
      px(ctx, x - 5, wallBot - 31, PAL.slateMid, 9, 4);
      px(ctx, x - 5, wallBot - 22, PAL.slateMid, 10, 5);
      px(ctx, x - 4, wallBot - 12, PAL.slateMid, 9, 4);
      // Dried blood smudge & cracks at pony forehead height!
      px(ctx, x - 6, wallBot - 20, PAL.bloodMid, 4, 6);
      px(ctx, x - 5, wallBot - 19, PAL.bloodFresh, 2, 3);
      break;
    }
    case 'flesh_arch': {
      // Blasphemous/Carrion gothic stone arch choked in pulsing crimson tendrils
      px(ctx, x - 24, y - 52, PAL.slateDark, 10, 52);
      px(ctx, x + 14, y - 52, PAL.slateDark, 10, 52);
      px(ctx, x - 24, y - 56, PAL.slateMid, 48, 10);
      pLine(ctx, x - 18, y - 48, x + 16, y - 14, PAL.bloodDark, 3);
      pLine(ctx, x + 18, y - 48, x - 14, y - 24, PAL.fleshMid, 2);
      px(ctx, x - 4, y - 46, PAL.bloodMid, 8, 7);
      break;
    }
    case 'hanging_cocoon': {
      const sway = Math.round(Math.sin(time * 2.2 + x) * 2);
      px(ctx, x - 1, y - 52, PAL.bloodDark, 2, 24);
      pEllipse(ctx, x + sway, y - 24, 6, 9, PAL.fleshDark);
      pEllipse(ctx, x + sway, y - 24, 4, 6, PAL.fleshMid);
      px(ctx, x + sway - 1, y - 26, PAL.bileLight, 2, 3);
      break;
    }
    case 'bone_pile': {
      pEllipse(ctx, x, y - 3, 12, 4, PAL.boneShadow);
      px(ctx, x - 7, y - 6, PAL.bone, 5, 2);
      px(ctx, x + 2, y - 7, PAL.bone, 4, 3);
      px(ctx, x - 2, y - 5, PAL.bloodDark, 4, 2);
      break;
    }
  }
}

function drawSanctuaryBunker(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  sx: number,
): void {
  const y = BG_LIFE_Y + 4;
  // Heavy reinforced stone vault bunker
  px(ctx, sx - 32, y - 40, PAL.ink, 64, 40);
  px(ctx, sx - 30, y - 38, PAL.slateDark, 60, 38);
  px(ctx, sx - 28, y - 36, PAL.slateMid, 56, 8);
  // Sloped iron roof
  px(ctx, sx - 34, y - 43, PAL.ironDark, 68, 5);
  px(ctx, sx - 30, y - 45, PAL.ironMid, 60, 2);

  // Heavy blast doorway (dark interior when open, riveted steel door sliding shut!)
  px(ctx, sx - 12, y - 22, PAL.abyss, 24, 22);
  const openPx = Math.round(state.bunker.doorOpen * 18);
  const doorH = 22 - openPx;
  if (doorH > 0) {
    px(ctx, sx - 11, y - 22, PAL.ironMid, 22, doorH);
    px(ctx, sx - 9, y - 20, PAL.ironDark, 18, Math.max(0, doorH - 4));
    // Painted quarantine stripe on bunker door
    if (doorH > 10) {
      px(ctx, sx - 8, y - 14, PAL.tallowMid, 16, 2);
    }
  }

  // Alarm lantern above door (pulses warm/crimson when bunker alarm is active!)
  const alarmOn = state.bunker.alarmTimer > 0 || state.bunker.shelteredIds.length > 0;
  const flash = Math.floor(state.time * 6) % 2 === 0;
  px(
    ctx,
    sx - 3,
    y - 31,
    alarmOn ? (flash ? PAL.bloodBright : PAL.tallowBright) : PAL.tallowMid,
    6,
    4,
  );

  // Crisp pixel count badge
  ctx.fillStyle = PAL.parchment;
  ctx.font = 'bold 7px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`BÚNKER ${state.bunker.shelteredIds.length}/${state.stats.civiliansAlive}`, sx, y - 48);
}

function drawHealthyMainBase(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  sx: number,
): void {
  const base = state.healthyBase;
  const y = ROAD_TOP_Y + 6;
  const dmgPct = 1 - base.hp / base.maxHp;

  // Massive multi-story gothic stone keep & battlements
  px(ctx, sx - 38, y - 82, PAL.ink, 76, 82);
  px(ctx, sx - 36, y - 80, PAL.slateDark, 72, 80);
  px(ctx, sx - 32, y - 78, PAL.slateMid, 64, 14);
  // Central watch spire
  px(ctx, sx - 18, y - 112, PAL.ink, 36, 34);
  px(ctx, sx - 16, y - 110, PAL.slateMid, 32, 32);
  // Battlement crenels
  for (let cx = -36; cx <= 28; cx += 12) {
    px(ctx, sx + cx, y - 86, PAL.slateLight, 8, 6);
  }
  for (let cx = -16; cx <= 10; cx += 10) {
    px(ctx, sx + cx, y - 116, PAL.ironMid, 6, 6);
  }
  // Equestrian Quarantine Flag fluttering from spire
  const wave = Math.round(Math.sin(state.time * 5) * 2);
  px(ctx, sx - 1, y - 134, PAL.ironLight, 2, 20);
  px(ctx, sx + 1, y - 133, PAL.tallowMid, 16, 8);
  px(ctx, sx + 10, y - 132 + wave, PAL.tallowDeep, 8, 6);
  px(ctx, sx + 5, y - 130, PAL.parchment, 4, 2);

  // Warm tallow hearth arrow slits
  px(ctx, sx - 24, y - 58, PAL.tallowBright, 5, 10);
  px(ctx, sx + 19, y - 58, PAL.tallowBright, 5, 10);
  px(ctx, sx - 4, y - 98, PAL.tallowPale, 8, 12);

  // Fortified iron portcullis gate
  px(ctx, sx - 14, y - 34, PAL.abyss, 28, 34);
  for (let gx = -12; gx <= 10; gx += 5) {
    px(ctx, sx + gx, y - 34, PAL.ironMid, 2, 34);
  }
  px(ctx, sx - 14, y - 22, PAL.ironLight, 28, 2);

  // Structural damage cracks
  if (dmgPct > 0.25) {
    pLine(ctx, sx - 20, y - 70, sx - 6, y - 42, PAL.ink, 2);
  }
  if (dmgPct > 0.6) {
    pLine(ctx, sx + 18, y - 75, sx + 4, y - 35, PAL.bloodDark, 2);
  }
  if (base.hitFlash > 0) {
    ctx.fillStyle = 'rgba(223, 210, 186, 0.35)';
    ctx.fillRect(sx - 36, y - 110, 72, 110);
  }

  drawStructureHpBar(ctx, sx, y - 140, 64, base.hp, base.maxHp, PAL.tallowBright);
}

function drawInfectedMainBase(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  sx: number,
): void {
  const base = state.infectedBase;
  const y = ROAD_TOP_Y + 8;
  const pulse = Math.round(Math.sin(state.time * 4.5) * 2.5);

  // Shattered gothic cathedral stone buttresses framing the organic flesh core
  px(ctx, sx - 44, y - 58, PAL.ink, 14, 58);
  px(ctx, sx - 42, y - 56, PAL.slateDark, 10, 56);
  px(ctx, sx - 40, y - 66, PAL.slateMid, 6, 12);
  px(ctx, sx + 30, y - 54, PAL.ink, 14, 54);
  px(ctx, sx + 32, y - 52, PAL.slateDark, 10, 52);
  px(ctx, sx + 34, y - 62, PAL.slateMid, 6, 12);

  // Organic dark-ink outlined Carrion flesh dome (NO rectangular box!)
  pEllipse(ctx, sx, y - 34, 41 + pulse, 37, PAL.ink);
  pEllipse(ctx, sx, y - 34, 38 + pulse, 34, PAL.bloodDry);
  pEllipse(ctx, sx, y - 38, 30, 27, PAL.fleshDark);
  // Sprawling fleshy root mounds anchoring it into the ground
  pEllipse(ctx, sx - 28, y - 6, 18, 9, PAL.bloodDry);
  pEllipse(ctx, sx + 28, y - 6, 18, 9, PAL.bloodDry);
  // Pulsing arterial heart core inside cathedral ribs
  pEllipse(ctx, sx, y - 40, 14 + pulse, 15 + pulse, PAL.bloodMid);
  pEllipse(ctx, sx - 2, y - 42, 8 + Math.max(0, pulse), 9, PAL.bloodFresh);
  px(ctx, sx - 4, y - 44, PAL.bloodBright, 4, 4);

  // Giant calcified gothic ribs arching around the beating core
  for (let r = -24; r <= 24; r += 12) {
    pLine(ctx, sx + r, y - 8, sx + r * 0.7, y - 78, PAL.ink, 5);
    pLine(ctx, sx + r, y - 8, sx + r * 0.7, y - 78, PAL.boneShadow, 3);
    pLine(ctx, sx + r * 0.7, y - 78, sx + r * 0.3, y - 96, PAL.bone, 2);
  }

  // Towering spore chimneys & writhing flesh tendrils
  px(ctx, sx - 29, y - 103, PAL.ink, 12, 40);
  px(ctx, sx - 28, y - 102, PAL.rotDark, 10, 38);
  px(ctx, sx - 26, y - 104, PAL.bileMid, 6, 4);
  px(ctx, sx + 17, y - 97, PAL.ink, 12, 34);
  px(ctx, sx + 18, y - 96, PAL.rotDark, 10, 32);
  px(ctx, sx + 20, y - 98, PAL.bileLight, 6, 4);

  for (let t = 0; t < 4; t++) {
    const sway = Math.round(Math.sin(state.time * 3.5 + t * 1.6) * 6);
    pLine(ctx, sx - 22 + t * 15, y - 62, sx - 32 + t * 20 + sway, y - 106, PAL.bloodDark, 3);
  }

  if (base.hitFlash > 0) {
    ctx.fillStyle = 'rgba(223, 210, 186, 0.35)';
    pEllipse(ctx, sx, y - 40, 36, 36, 'rgba(223, 210, 186, 0.35)');
  }

  drawStructureHpBar(ctx, sx, y - 116, 68, base.hp, base.maxHp, PAL.bloodBright);
}

function drawMineralVein(
  ctx: CanvasRenderingContext2D,
  v: MineralVein,
  sx: number,
  sy: number,
  time: number,
  isSurged: boolean,
): void {
  // Amber Surge warm golden ground ring!
  if (isSurged) {
    const sp = Math.round(Math.sin(time * 6) * 2);
    pEllipse(ctx, sx, sy, 20 + sp, 7, v.corrupted ? PAL.bileMid : PAL.tallowMid);
  }

  // Cracked stone base
  pEllipse(ctx, sx, sy, 15, 5, PAL.sandAbyss);
  pEllipse(ctx, sx, sy - 1, 12, 4, PAL.slateDark);

  if (v.corrupted) {
    // Pulsing fleshy Spore Vent!
    const p = Math.round(Math.sin(time * 5 + v.pulsePhase) * 1.5);
    pEllipse(ctx, sx, sy - 7, 9 + p, 7 + p, PAL.rotMid);
    pEllipse(ctx, sx, sy - 9, 6, 4, PAL.bileMid);
    px(ctx, sx - 3, sy - 11, PAL.bileLight, 6, 3);
    px(ctx, sx - 1, sy - 12, PAL.sporePale, 2, 2);
  } else {
    // Faceted warm Amber-Quartz crystals (size scales with remaining Amber)
    const ratio = Math.max(0.15, v.amberRemaining / v.amberMax);
    const h1 = Math.round((isSurged ? 22 : 18) * ratio);
    const h2 = Math.round((isSurged ? 16 : 13) * ratio);
    px(ctx, sx - 4, sy - h1, PAL.amberDark, 6, h1);
    px(ctx, sx - 3, sy - h1 + 1, isSurged ? PAL.amberLight : PAL.amberMid, 4, h1 - 2);
    px(ctx, sx - 2, sy - h1 + 1, isSurged ? PAL.tallowPale : PAL.amberGlint, 2, Math.max(2, h1 - 4));

    px(ctx, sx + 3, sy - h2, PAL.amberDark, 5, h2);
    px(ctx, sx + 4, sy - h2 + 1, PAL.amberLight, 3, h2 - 2);

    px(ctx, sx - 9, sy - Math.round(h2 * 0.8), PAL.amberMid, 4, Math.round(h2 * 0.8));

    // Corruption progress bar if a Spore Weaver is currently infecting this vein!
    if (v.corruptProgress > 1) {
      px(ctx, sx - 12, sy - 24, PAL.ink, 24, 4);
      px(ctx, sx - 11, sy - 23, PAL.bileLight, Math.round((v.corruptProgress / 100) * 22), 2);
    }
  }

  if (isSurged) {
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = PAL.ink;
    ctx.fillText('✦ ×2', sx + 1, sy - 25);
    ctx.fillStyle = v.corrupted ? PAL.sporePale : PAL.tallowPale;
    ctx.fillText('✦ ×2', sx, sy - 26);
  }
}

function drawBuildNodeAndTower(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  node: BuildNode,
  sx: number,
): void {
  const elevY = getElevationOffsetY(node.elevation, node.x);
  const y = ROAD_TOP_Y + 4 - elevY;
  const isSelected = state.selectedNodeId === node.id;
  const isLegacy = Boolean(node.legacyKind);

  // Weathered gothic stone (or Canterlot gilded marble!) foundation plinth
  px(ctx, sx - 18, y - 3, PAL.ink, 36, 7);
  px(
    ctx,
    sx - 17,
    y - 2,
    isSelected ? PAL.goldBright : isLegacy ? PAL.marbleMid : PAL.slateMid,
    34,
    5,
  );
  px(ctx, sx - 15, y - 1, isLegacy ? PAL.marbleDark : PAL.slateDark, 30, 3);

  if (isSelected) {
    const selCol = isLegacy ? PAL.goldPale : PAL.tallowPale;
    px(ctx, sx - 21, y - 6, selCol, 5, 1);
    px(ctx, sx - 21, y - 6, selCol, 1, 5);
    px(ctx, sx + 16, y - 6, selCol, 5, 1);
    px(ctx, sx + 20, y - 6, selCol, 1, 5);
  }

  if (!node.tower) {
    const pf = state.playerFaction;
    const probeKind =
      pf === 'canterlot'
        ? node.legacyKind ?? 'desert_obelisk'
        : pf === 'healthy'
          ? 'barricade'
          : 'bone_wall';
    const canBuildHere = pf !== null && canConstructTower(state, pf, node.id, probeKind).ok;
    const pulseOn = canBuildHere && Math.sin(state.time * 4.5 + node.id) > -0.1;

    if (node.isDesertRelic) {
      // Half-buried ancient Canterlot Obelisk ruin jutting out of desert sand!
      px(ctx, sx - 12, y - 16, PAL.ink, 24, 15);
      px(ctx, sx - 11, y - 15, PAL.marbleDark, 22, 14);
      px(ctx, sx - 8, y - 24, PAL.ink, 14, 11);
      px(ctx, sx - 7, y - 23, PAL.marbleMid, 12, 10);
      px(ctx, sx - 3, y - 28, PAL.marbleLight, 6, 5);
      // Faint tarnished-gold rune inlay (pulses when Canterlot elite can awaken it!)
      px(ctx, sx - 2, y - 19, pulseOn ? PAL.goldPale : PAL.goldDeep, 4, 10);
      pLine(ctx, sx - 6, y - 12, sx + 6, y - 4, PAL.ink, 2);
      ctx.font = 'bold 6px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = PAL.ink;
      ctx.fillText('✦ RELIQUIA', sx + 1, y - 31);
      ctx.fillStyle = pulseOn ? PAL.goldPale : PAL.goldMid;
      ctx.fillText('✦ RELIQUIA', sx, y - 32);
      return;
    }

    if (node.elevation === 'mountain' && node.legacyKind) {
      // Fallen Mountain Legacy Ruin awaiting restoration!
      px(ctx, sx - 12, y - 11, PAL.ink, 24, 10);
      px(ctx, sx - 11, y - 10, PAL.marbleDark, 22, 9);
      px(ctx, sx - 5, y - 14, PAL.goldDeep, 10, 4);
      ctx.font = 'bold 6px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = PAL.ink;
      ctx.fillText('RUINA REAL', sx + 1, y - 18);
      ctx.fillStyle = pulseOn ? PAL.goldPale : PAL.marbleLight;
      ctx.fillText('RUINA REAL', sx, y - 19);
      return;
    }

    if (pulseOn) {
      const col = pf === 'healthy' ? PAL.tallowBright : PAL.bloodFresh;
      px(ctx, sx - 19, y - 5, col, 4, 1);
      px(ctx, sx + 15, y - 5, col, 4, 1);
      px(ctx, sx - 4, y - 1, col, 8, 1);
      px(ctx, sx - 1, y - 3, col, 2, 5);
    } else {
      px(ctx, sx - 4, y - 1, PAL.boneShadow, 8, 1);
      px(ctx, sx - 1, y - 3, PAL.boneShadow, 2, 5);
    }
    return;
  }

  drawTowerStructure(ctx, node.tower, sx, y, state.time);
}

function drawTowerStructure(
  ctx: CanvasRenderingContext2D,
  t: TowerStructure,
  sx: number,
  y: number,
  time: number,
): void {
  const pulse = Math.round(Math.sin(time * 5 + t.id) * 1.2);
  const lv2 = t.level === 2;
  let topY = y - 48;

  switch (t.kind) {
    case 'barricade': {
      topY = lv2 ? y - 38 : y - 32;
      const h = lv2 ? 32 : 26;
      px(ctx, sx - 15, y - h, PAL.ink, 30, h);
      px(ctx, sx - 14, y - h + 1, PAL.woodMid, 28, h - 1);
      px(ctx, sx - 14, y - 20, PAL.ironMid, 28, 4);
      px(ctx, sx - 14, y - 10, PAL.ironDark, 28, 4);
      if (lv2) {
        px(ctx, sx - 16, y - 33, PAL.ironLight, 32, 4);
        px(ctx, sx - 14, y - 36, PAL.ironMid, 7, 4);
        px(ctx, sx - 3, y - 36, PAL.ironMid, 6, 4);
        px(ctx, sx + 7, y - 36, PAL.ironMid, 7, 4);
        px(ctx, sx - 2, y - 38, PAL.tallowBright, 4, 2);
      }
      for (let sy = lv2 ? -28 : -22; sy <= -6; sy += 7) {
        pLine(ctx, sx + 13, y + sy, sx + (lv2 ? 23 : 21), y + sy - 2, PAL.ironLight, 2);
      }
      break;
    }
    case 'watchtower': {
      topY = lv2 ? y - 74 : y - 64;
      px(ctx, sx - 13, y - 56, PAL.ink, 26, 56);
      px(ctx, sx - 12, y - 55, lv2 ? PAL.slateDark : PAL.woodDark, 24, 55);
      px(ctx, sx - 10, y - 54, lv2 ? PAL.slateMid : PAL.woodMid, 4, 54);
      px(ctx, sx + 6, y - 54, lv2 ? PAL.slateMid : PAL.woodMid, 4, 54);
      px(ctx, sx - 16, y - 44, PAL.slateMid, 32, 6);
      px(ctx, sx - 15, y - 62, PAL.ironDark, 30, 7);
      if (lv2) {
        px(ctx, sx - 18, y - 45, PAL.ironLight, 36, 2);
        px(ctx, sx - 11, y - 68, PAL.ironMid, 22, 6);
        px(ctx, sx + 2, y - 54, PAL.woodLight, 15, 2);
        const wv = Math.round(Math.sin(time * 6 + t.id));
        px(ctx, sx - 1, y - 76, PAL.ironLight, 2, 10);
        px(ctx, sx + 1, y - 75, PAL.tallowBright, 10, 4);
        px(ctx, sx + 7, y - 74 + wv, PAL.tallowMid, 5, 3);
      }
      px(ctx, sx + 2, y - 49, PAL.woodLight, 14, 3);
      px(ctx, sx - 15, y - 36, PAL.tallowBright, 4, 5);
      break;
    }
    case 'medbay': {
      topY = lv2 ? y - 52 : y - 44;
      px(ctx, sx - 16, y - 34, PAL.ink, 32, 34);
      px(ctx, sx - 15, y - 33, PAL.boneShadow, 30, 33);
      px(ctx, sx - 14, y - 32, PAL.parchment, 28, 20);
      if (lv2) {
        px(ctx, sx - 18, y - 39, PAL.ironDark, 36, 6);
        px(ctx, sx - 12, y - 44, PAL.slateMid, 24, 5);
        px(ctx, sx - 3, y - 49, PAL.tallowPale, 6, 5);
        px(ctx, sx - 17, y - 24, PAL.tallowBright, 3, 5);
        px(ctx, sx + 14, y - 24, PAL.tallowBright, 3, 5);
      }
      px(ctx, sx - 2, y - 28, PAL.bloodFresh, 4, 12);
      px(ctx, sx - 6, y - 24, PAL.bloodFresh, 12, 4);
      px(ctx, sx - 6, y - 12, PAL.tallowMid, 12, 12);
      break;
    }
    case 'pyre_beacon': {
      topY = lv2 ? y - 78 : y - 68;
      px(ctx, sx - 10, y - 52, PAL.ink, 20, 52);
      px(ctx, sx - 9, y - 51, PAL.slateDark, 18, 51);
      px(ctx, sx - 14, y - 56, PAL.ironMid, 28, 7);
      const fl = Math.floor(time * 10 + t.id) % 3;
      if (lv2) {
        px(ctx, sx - 20, y - 48, PAL.ironDark, 8, 5);
        px(ctx, sx + 12, y - 48, PAL.ironDark, 8, 5);
        px(ctx, sx - 18, y - 54 - (fl % 2), PAL.tallowBright, 4, 6);
        px(ctx, sx + 14, y - 54 - ((fl + 1) % 2), PAL.tallowBright, 4, 6);
        px(ctx, sx - 12, y - 74 - fl, PAL.tallowDeep, 24, 20 + fl);
        px(ctx, sx - 8, y - 78 + (fl % 2), PAL.tallowMid, 16, 22);
        px(ctx, sx - 5, y - 73, PAL.tallowBright, 10, 16);
        px(ctx, sx - 2, y - 68, PAL.tallowPale, 4, 9);
      } else {
        px(ctx, sx - 10, y - 66 - fl, PAL.tallowDeep, 20, 12 + fl);
        px(ctx, sx - 7, y - 70 + (fl % 2), PAL.tallowMid, 14, 14);
        px(ctx, sx - 4, y - 66, PAL.tallowBright, 8, 10);
        px(ctx, sx - 2, y - 63, PAL.tallowPale, 4, 5);
      }
      break;
    }
    case 'siege_mortar': {
      topY = lv2 ? y - 60 : y - 54;
      px(ctx, sx - 17, y - 26, PAL.ink, 34, 26);
      px(ctx, sx - 16, y - 25, PAL.slateMid, 32, 25);
      if (lv2) {
        px(ctx, sx - 18, y - 29, PAL.ironDark, 36, 6);
        px(ctx, sx - 15, y - 10, PAL.ironDark, 8, 5);
        px(ctx, sx - 14, y - 14, PAL.ironMid, 6, 4);
        pLine(ctx, sx - 8, y - 26, sx + 15, y - 52, PAL.ironDark, 12);
        pLine(ctx, sx - 5, y - 27, sx + 13, y - 49, PAL.ironLight, 5);
        px(ctx, sx + 11, y - 54, PAL.tallowBright, 7, 5);
      } else {
        pLine(ctx, sx - 6, y - 24, sx + 12, y - 46, PAL.ironDark, 10);
        pLine(ctx, sx - 4, y - 25, sx + 11, y - 44, PAL.ironMid, 5);
        px(ctx, sx + 9, y - 48, PAL.tallowMid, 6, 4);
      }
      break;
    }
    // === CANTERLOT INHERITED LEGACY MONUMENTS & RELICS ===
    case 'canterlot_gate': {
      topY = lv2 ? y - 64 : y - 54;
      const h = lv2 ? 50 : 42;
      px(ctx, sx - 18, y - h, PAL.ink, 36, h);
      px(ctx, sx - 17, y - h + 1, PAL.marbleDark, 34, h - 1);
      px(ctx, sx - 15, y - h + 2, PAL.marbleLight, 30, 8);
      // Gilded sealed portcullis arch
      px(ctx, sx - 10, y - 28, PAL.abyss, 20, 28);
      for (let gx = -8; gx <= 6; gx += 4) {
        px(ctx, sx + gx, y - 28, PAL.goldMid, 2, 28);
      }
      px(ctx, sx - 10, y - 18, PAL.goldBright, 20, 2);
      // Royal crimson shields on pillars
      px(ctx, sx - 16, y - 24, PAL.royalCrimson, 4, 9);
      px(ctx, sx + 12, y - 24, PAL.royalCrimson, 4, 9);
      if (lv2) {
        px(ctx, sx - 19, y - h - 6, PAL.goldMid, 38, 6);
        px(ctx, sx - 4, y - h - 13, PAL.goldBright, 8, 8);
        px(ctx, sx - 2, y - h - 11, PAL.goldPale, 4, 4);
        px(ctx, sx - 17, y - h - 9, PAL.tallowBright, 3, 4);
        px(ctx, sx + 14, y - h - 9, PAL.tallowBright, 3, 4);
      }
      break;
    }
    case 'solar_obelisk':
    case 'desert_obelisk': {
      const isDesert = t.kind === 'desert_obelisk';
      topY = lv2 ? y - 82 : y - 70;
      px(ctx, sx - 11, y - 56, PAL.ink, 22, 56);
      px(ctx, sx - 10, y - 55, PAL.marbleDark, 20, 55);
      px(ctx, sx - 7, y - 54, PAL.marbleLight, 14, 50);
      // Tarnished gold solar conduit rune running up shaft
      px(ctx, sx - 2, y - 50, PAL.goldMid, 4, 42);
      px(ctx, sx - 1, y - 48 + pulse, PAL.goldPale, 2, 16);
      // Floating gilded solar prism crown
      const bob = Math.round(Math.sin(time * 4 + t.id) * 2);
      px(ctx, sx - 6, y - 66 + bob, PAL.ink, 12, 10);
      px(ctx, sx - 5, y - 65 + bob, PAL.goldBright, 10, 8);
      px(ctx, sx - 2, y - 63 + bob, PAL.goldPale, 4, 4);
      if (isDesert) {
        // Sandstone rubble piled around awakened desert base
        px(ctx, sx - 15, y - 6, PAL.sandDark, 30, 6);
        px(ctx, sx - 13, y - 8, PAL.sandMid, 8, 4);
      }
      if (lv2) {
        // Level II twin gilded flanking pylons & tall solar halo!
        px(ctx, sx - 17, y - 38, PAL.marbleMid, 5, 38);
        px(ctx, sx + 12, y - 38, PAL.marbleMid, 5, 38);
        px(ctx, sx - 16, y - 42, PAL.goldBright, 3, 4);
        px(ctx, sx + 13, y - 42, PAL.goldBright, 3, 4);
        px(ctx, sx - 2, y - 77 + bob, PAL.goldPale, 4, 9);
      }
      break;
    }
    case 'relic_vault': {
      topY = lv2 ? y - 68 : y - 56;
      px(ctx, sx - 18, y - 38, PAL.ink, 36, 38);
      px(ctx, sx - 17, y - 37, PAL.marbleMid, 34, 37);
      px(ctx, sx - 15, y - 35, PAL.marbleLight, 30, 8);
      // Vaulted tarnished-gold dome
      pEllipse(ctx, sx, y - 38, 16, 11, PAL.ink);
      pEllipse(ctx, sx, y - 38, 14, 9, PAL.goldMid);
      pEllipse(ctx, sx, y - 40, 9, 5, PAL.goldBright);
      // Crimson drapes & gilded treasury vault arch
      px(ctx, sx - 14, y - 26, PAL.royalCrimson, 4, 24);
      px(ctx, sx + 10, y - 26, PAL.royalCrimson, 4, 24);
      px(ctx, sx - 7, y - 24, PAL.goldDeep, 14, 24);
      px(ctx, sx - 5, y - 22, PAL.goldPale, 10, 4);
      if (lv2) {
        px(ctx, sx - 5, y - 62, PAL.marbleLight, 10, 18);
        px(ctx, sx - 3, y - 66, PAL.goldPale, 6, 5);
      }
      break;
    }
    case 'bone_wall': {
      topY = lv2 ? y - 42 : y - 36;
      const h = lv2 ? 34 : 28;
      px(ctx, sx - 14, y - h, PAL.bloodDry, 28, h);
      pEllipse(ctx, sx, y - Math.round(h / 2), 14, Math.round(h * 0.45), PAL.fleshDark);
      for (let r = -10; r <= 10; r += 5) {
        pLine(ctx, sx + r, y, sx + r - 3, y - (lv2 ? 38 : 30), PAL.bone, 2);
      }
      if (lv2) {
        pLine(ctx, sx - 12, y - 22, sx - 22, y - 28, PAL.bone, 2);
        pLine(ctx, sx - 12, y - 12, sx - 21, y - 15, PAL.boneShadow, 2);
        px(ctx, sx - 5, y - 36, PAL.bloodFresh, 10, 4);
      }
      break;
    }
    case 'bile_cyst': {
      topY = lv2 ? y - 62 : y - 54;
      px(ctx, sx - 11, y - 34, PAL.bloodDry, 22, 34);
      pEllipse(ctx, sx, y - 36, 12 + pulse, 11 + pulse, PAL.fleshDark);
      pEllipse(ctx, sx - 2, y - 38, 7, 6, PAL.bileMid);
      px(ctx, sx - 4, y - 40, PAL.bileLight, 5, 4);
      if (lv2) {
        pEllipse(ctx, sx - 11, y - 45, 7 + pulse, 7, PAL.fleshMid);
        pEllipse(ctx, sx - 11, y - 46, 4, 4, PAL.bileLight);
        pEllipse(ctx, sx + 10, y - 44, 7 - pulse, 6, PAL.fleshMid);
        pEllipse(ctx, sx + 10, y - 45, 4, 3, PAL.sporePale);
        pLine(ctx, sx, y - 46, sx, y - 58, PAL.bone, 2);
      }
      break;
    }
    case 'brood_burrow': {
      topY = lv2 ? y - 44 : y - 38;
      pEllipse(ctx, sx, y - 14, lv2 ? 21 : 18, lv2 ? 17 : 15, PAL.bloodDry);
      pEllipse(ctx, sx, y - 12, lv2 ? 15 : 13, 11, PAL.fleshDark);
      pEllipse(ctx, sx, y - 8, 9, 7, PAL.abyss);
      px(ctx, sx - 4, y - 10, PAL.bloodBright, 2, 2);
      px(ctx, sx + 3, y - 9, PAL.sporePale, 2, 2);
      if (lv2) {
        for (let fx = -10; fx <= 10; fx += 5) {
          px(ctx, sx + fx, y - 18, PAL.bone, 2, 5);
        }
        pLine(ctx, sx - 16, y - 22, sx - 21, y - 34, PAL.boneShadow, 2);
        pLine(ctx, sx + 16, y - 22, sx + 21, y - 34, PAL.boneShadow, 2);
      }
      break;
    }
    case 'spore_stalk': {
      topY = lv2 ? y - 70 : y - 62;
      px(ctx, sx - 6, y - 50, PAL.rotDark, 12, 50);
      pEllipse(ctx, sx, y - 50, 14 + pulse, 7, PAL.bileDark);
      pEllipse(ctx, sx, y - 52, 10, 4, PAL.bileLight);
      px(ctx, sx - 4, y - 53, PAL.sporePale, 3, 2);
      px(ctx, sx + 3, y - 52, PAL.bloodFresh, 3, 2);
      if (lv2) {
        px(ctx, sx - 4, y - 62, PAL.rotMid, 8, 12);
        pEllipse(ctx, sx, y - 62, 11 + pulse, 5, PAL.bileMid);
        px(ctx, sx - 4, y - 64, PAL.sporePale, 8, 2);
        px(ctx, sx - 11, y - 43, PAL.bileLight, 2, 6);
        px(ctx, sx + 9, y - 43, PAL.bileLight, 2, 6);
      }
      break;
    }
    case 'siege_hive': {
      topY = lv2 ? y - 68 : y - 60;
      pEllipse(ctx, sx, y - 24, lv2 ? 20 : 17, 22, PAL.bloodDry);
      pEllipse(ctx, sx, y - 28, (lv2 ? 14 : 12) + pulse, 16, PAL.fleshMid);
      pLine(ctx, sx + 2, y - 34, sx - 12, y - 52, PAL.bloodDark, 8);
      px(ctx, sx - 15, y - 55, PAL.bileLight, 6, 5);
      if (lv2) {
        pLine(ctx, sx - 2, y - 38, sx - 16, y - 62, PAL.bloodMid, 6);
        px(ctx, sx - 19, y - 64, PAL.sporePale, 5, 4);
        pLine(ctx, sx - 14, y - 12, sx - 10, y - 38, PAL.bone, 2);
        pLine(ctx, sx + 14, y - 12, sx + 10, y - 38, PAL.bone, 2);
      }
      break;
    }
  }

  // Structural damage cracks when below 50% HP!
  if (t.hp < t.maxHp * 0.5) {
    const crackCol = t.faction === 'infected' ? PAL.bloodBright : PAL.ink;
    pLine(ctx, sx - 8, y - 22, sx - 2, y - 12, crackCol, 2);
    pLine(ctx, sx + 6, y - 28, sx + 1, y - 16, crackCol, 1);
    if (t.hp < t.maxHp * 0.25) {
      px(ctx, sx - 5, y - 18, PAL.abyss, 4, 4);
      px(ctx, sx + 3, y - 14, PAL.bloodDark, 4, 3);
    }
  }

  // Tier II gilded / calcified crown pip
  if (lv2) {
    px(ctx, sx - 6, topY - 4, PAL.ink, 12, 4);
    px(
      ctx,
      sx - 5,
      topY - 3,
      t.faction === 'canterlot'
        ? PAL.goldPale
        : t.faction === 'healthy'
          ? PAL.tallowPale
          : PAL.bloodBright,
      10,
      2,
    );
  }

  if (t.hitFlash > 0) {
    ctx.fillStyle = 'rgba(223, 210, 186, 0.45)';
    ctx.fillRect(sx - 16, topY, 32, y - topY);
  }

  drawStructureHpBar(
    ctx,
    sx,
    topY - 9,
    30,
    t.hp,
    t.maxHp,
    t.faction === 'canterlot'
      ? PAL.goldBright
      : t.faction === 'healthy'
        ? PAL.tallowBright
        : PAL.bloodFresh,
  );
}

function drawStructureHpBar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  w: number,
  hp: number,
  maxHp: number,
  fill: string,
): void {
  const x = Math.round(cx - w / 2);
  const pct = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  px(ctx, x - 1, y - 1, PAL.ink, w + 2, 5);
  px(ctx, x, y, PAL.abyss, w, 3);
  px(ctx, x, y, fill, Math.round(w * pct), 3);
}
