import {
  BG_LIFE_Y,
  HEALTHY_BASE_X,
  MOUNTAIN_ELEVATION_PX,
  ROAD_TOP_Y,
  TOWER_SPECS,
  UNIT_SPECS,
  VIEW_H,
  VIEW_W,
} from '../core/constants';
import { getElevationOffsetY, getEntityGroundY } from '../core/diplomacy';
import { PAL } from '../core/palette';
import type { WorldState } from '../core/types';
import { BAYER_4X4 } from './pixelCanvas';

interface LightSource {
  x: number;
  y: number;
  r: number;
  warmth: number;
}

/**
 * Renders crisp Bayer 4x4 ordered-dithered Gothic Night Darkness + Warm Lantern/Solar Pools
 * (ZERO blurry neon bloom!) AND Desert Sandstorm / Spore Rain weather effects.
 */
export class PixelLightingRenderer {
  private lightCanvas: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;
  private readonly scale = 4;
  private readonly lw = VIEW_W / 4;
  private readonly lh = VIEW_H / 4;
  private imgData: ImageData;

  constructor() {
    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.width = this.lw;
    this.lightCanvas.height = this.lh;
    const ctx = this.lightCanvas.getContext('2d');
    if (!ctx) throw new Error('Light canvas unavailable');
    ctx.imageSmoothingEnabled = false;
    this.lctx = ctx;
    this.imgData = ctx.createImageData(this.lw, this.lh);
  }

  renderAtmosphere(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    camX: number,
    viewW: number,
  ): void {
    this.renderWeather(ctx, state, camX, viewW);
    if (state.settings.ditherLighting && state.darkness > 0.04) {
      this.renderDitheredNight(ctx, state, camX, viewW);
    }
  }

  private renderDitheredNight(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    camX: number,
    viewW: number,
  ): void {
    const lights: LightSource[] = [];
    const flick = Math.sin(state.time * 11) * 3;

    for (const p of state.props) {
      if (p.kind !== 'campfire' && p.kind !== 'lantern_post') continue;
      const sx = p.x - camX;
      if (sx < -160 || sx > viewW + 160) continue;
      lights.push({
        x: sx,
        y: p.kind === 'campfire' ? BG_LIFE_Y - 8 : BG_LIFE_Y - 28,
        r: (p.kind === 'campfire' ? 88 : 74) + flick,
        warmth: 1,
      });
    }

    if (HEALTHY_BASE_X - camX > -220 && HEALTHY_BASE_X - camX < viewW + 220) {
      lights.push({ x: HEALTHY_BASE_X - camX, y: ROAD_TOP_Y - 46, r: 185 + flick, warmth: 1 });
    }
    if (state.infectedBase.x - camX > -200 && state.infectedBase.x - camX < viewW + 200) {
      lights.push({ x: state.infectedBase.x - camX, y: ROAD_TOP_Y - 44, r: 165 + flick, warmth: 0.35 });
    }
    if (
      state.canterlotBase &&
      state.canterlotBase.hp > 0 &&
      state.canterlotBase.x - camX > -240 &&
      state.canterlotBase.x - camX < viewW + 240
    ) {
      lights.push({
        x: state.canterlotBase.x - camX,
        y: ROAD_TOP_Y - 56 - MOUNTAIN_ELEVATION_PX,
        r: 210 + flick,
        warmth: 1,
      });
    }

    for (const node of state.buildNodes) {
      if (!node.tower) continue;
      const spec = TOWER_SPECS[node.tower.kind];
      if (spec.lightRadius <= 0) continue;
      const sx = node.x - camX;
      if (sx < -spec.lightRadius || sx > viewW + spec.lightRadius) continue;
      const elevY = getElevationOffsetY(node.elevation, node.x);
      lights.push({
        x: sx,
        y: ROAD_TOP_Y - 32 - elevY,
        r:
          spec.lightRadius +
          (node.tower.kind === 'pyre_beacon' || node.tower.kind === 'solar_obelisk' ? flick * 2 : 0),
        warmth: node.tower.faction !== 'infected' ? 1 : 0.35,
      });
    }

    for (const u of state.units) {
      if (u.hp <= 0) continue;
      const spec = UNIT_SPECS[u.kind];
      if (!spec.lightRadius) continue;
      const sx = u.x - camX;
      if (sx < -spec.lightRadius || sx > viewW + spec.lightRadius) continue;
      lights.push({
        x: sx,
        y: getEntityGroundY(u.z, u.elevation, u.x) - u.altitude - 14,
        r: spec.lightRadius,
        warmth: u.faction === 'infected' ? 0.35 : 1,
      });
    }

    for (const z of state.zoneEffects) {
      if (z.kind !== 'incendiary_fire' && z.kind !== 'solar_ward') continue;
      const sx = z.x - camX;
      const elevY = getElevationOffsetY(z.elevation, z.x);
      lights.push({
        x: sx,
        y: ROAD_TOP_Y - 12 - elevY,
        r: z.radius + 45,
        warmth: 1,
      });
    }

    if (state.celestiaEvent.active) {
      const bx = state.celestiaEvent.beamX - camX;
      lights.push({
        x: bx,
        y: ROAD_TOP_Y - 40,
        r: 310 + flick * 2,
        warmth: 1,
      });
    }

    for (const c of state.corpses) {
      if (!c.incinerated || c.burnedTimer <= 0.2) continue;
      const sx = c.x - camX;
      if (sx < -50 || sx > viewW + 50) continue;
      lights.push({
        x: sx,
        y: getEntityGroundY(c.z, c.elevation, c.x) - 6,
        r: 44 + flick,
        warmth: 1,
      });
    }

    const data = this.imgData.data;
    const lw = this.lw;
    const lh = this.lh;
    const sc = this.scale;
    // Exact active width in light-grid cells (fixes 50% shifted light pools at 2x zoom!)
    const activeW = Math.min(lw, Math.ceil(viewW / sc));
    const baseDarkAlpha = state.darkness * (state.celestiaEvent.active ? 0.28 : 0.58);

    for (let gy = 0; gy < lh; gy++) {
      const py = gy * sc + 2;
      const bRow = BAYER_4X4[gy & 3]!;
      for (let gx = 0; gx < activeW; gx++) {
        const pxX = gx * sc + 2;
        let illum = 0;
        let warm = 0;

        for (let i = 0; i < lights.length; i++) {
          const L = lights[i]!;
          const dx = pxX - L.x;
          const dy = (py - L.y) * 1.15;
          const dSq = dx * dx + dy * dy;
          const rSq = L.r * L.r;
          if (dSq < rSq) {
            const strength = 1 - Math.sqrt(dSq) / L.r;
            if (strength > illum) {
              illum = strength;
              warm = L.warmth;
            }
          }
        }

        const idx = (gy * lw + gx) * 4;
        const bayer = bRow[gx & 3]!;
        const shadowLevel = Math.max(0, baseDarkAlpha * (1 - illum * 1.25));

        if (illum > 0.25 && warm > 0.5 && illum - bayer * 0.25 > 0.35) {
          data[idx] = 196;
          data[idx + 1] = 132;
          data[idx + 2] = 64;
          data[idx + 3] = Math.round(illum * 26 * state.darkness);
        } else if (illum > 0.25 && warm > 0.2 && warm <= 0.5 && illum - bayer * 0.25 > 0.4) {
          // Subtle desaturated blood-ochre bioluminescence in El Nido (ZERO neon!)
          data[idx] = 148;
          data[idx + 1] = 62;
          data[idx + 2] = 48;
          data[idx + 3] = Math.round(illum * 18 * state.darkness);
        } else if (shadowLevel > bayer * 0.22) {
          const quant = Math.round((Math.round(shadowLevel * 4) / 4) * 255);
          data[idx] = 15;
          data[idx + 1] = 10;
          data[idx + 2] = 14;
          data[idx + 3] = Math.min(168, quant);
        } else {
          data[idx + 3] = 0;
        }
      }
    }

    this.lctx.putImageData(this.imgData, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.lightCanvas, 0, 0, activeW, lh, 0, 0, viewW, VIEW_H);
  }

  private renderWeather(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    camX: number,
    viewW: number,
  ): void {
    const t = state.time;

    ctx.fillStyle = PAL.ashLight;
    for (let i = 0; i < 18; i++) {
      const ax = (((i * 73 - t * 14 - camX * 0.6) % viewW) + viewW) % viewW;
      const ay = (((i * 41 + t * 8) % (VIEW_H - 40)) + (VIEW_H - 40)) % (VIEW_H - 40);
      ctx.fillRect(Math.floor(ax), Math.floor(ay), 1, 1);
    }

    if (state.weather === 'sandstorm' && state.weatherIntensity > 0.05) {
      const centerX = camX + viewW * 0.5;
      const inDesert =
        centerX > state.biomeRefugioEnd - 220 && centerX < state.biomeDesiertoEnd + 220 ? 1 : 0.45;
      const k = state.weatherIntensity * inDesert;

      ctx.fillStyle = `rgba(146, 104, 62, ${(0.22 * k).toFixed(3)})`;
      ctx.fillRect(0, 0, viewW, VIEW_H);

      ctx.fillStyle = PAL.sandPale;
      const count = Math.round(75 * k);
      for (let i = 0; i < count; i++) {
        const sx = (((i * 59 - t * (260 + (i % 5) * 40)) % viewW) + viewW) % viewW;
        const sy = (i * 29 + Math.floor(t * 24)) % (VIEW_H - 20);
        ctx.fillRect(Math.floor(sx), Math.floor(sy), 6 + (i % 6), 1);
      }
    } else if (state.weather === 'spore_rain' && state.weatherIntensity > 0.05) {
      const k = state.weatherIntensity;
      ctx.fillStyle = `rgba(56, 62, 34, ${(0.18 * k).toFixed(3)})`;
      ctx.fillRect(0, 0, viewW, VIEW_H);

      const count = Math.round(68 * k);
      for (let i = 0; i < count; i++) {
        const sx = (((i * 47 - t * 38) % viewW) + viewW) % viewW;
        const sy = (((i * 31 + t * (85 + (i % 4) * 20)) % VIEW_H) + VIEW_H) % VIEW_H;
        ctx.fillStyle = i % 3 === 0 ? PAL.bloodFresh : PAL.sporePale;
        ctx.fillRect(Math.floor(sx), Math.floor(sy), 2, 2);
      }
    }
  }
}
