import {
  BG_LIFE_Y,
  BIOME_DESIERTO_END,
  BIOME_REFUGIO_END,
  HEALTHY_BASE_X,
  INFECTED_BASE_X,
  ROAD_TOP_Y,
  TOWER_SPECS,
  UNIT_SPECS,
  VIEW_H,
  VIEW_W,
  zToScreenY,
} from '../core/constants';
import { PAL } from '../core/palette';
import type { WorldState } from '../core/types';
import { BAYER_4X4 } from './pixelCanvas';

interface LightSource {
  x: number;
  y: number;
  r: number;
  warmth: number; // 0 = faint crimson/neutral, 1 = tallow torchlight
}

/**
 * Renders crisp Bayer 4x4 ordered-dithered Gothic Night Darkness + Warm Lantern Pools
 * (ZERO blurry neon bloom!) AND Desert Sandstorm / Spore Rain weather effects.
 */
export class PixelLightingRenderer {
  private lightCanvas: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;
  private readonly scale = 4; // 160x90 dithered pixel light grid for crisp 60fps performance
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
    // 1. Weather effects (Sandstorm in Desert, Spore Rain across battlefield)
    this.renderWeather(ctx, state, camX, viewW);

    // 2. Bayer 4x4 Ordered-Dithered Night Darkness & Torch/Quarantine Light Cones!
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

    // Campfires & Lantern Posts in Refugio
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

    // Main Bases
    if (HEALTHY_BASE_X - camX > -220 && HEALTHY_BASE_X - camX < viewW + 220) {
      lights.push({ x: HEALTHY_BASE_X - camX, y: ROAD_TOP_Y - 46, r: 175 + flick, warmth: 1 });
    }
    if (INFECTED_BASE_X - camX > -140 && INFECTED_BASE_X - camX < viewW + 140) {
      lights.push({ x: INFECTED_BASE_X - camX, y: ROAD_TOP_Y - 40, r: 62, warmth: 0 });
    }

    // Built Towers (Watchtowers, Medbays, Pyre Beacons illuminate huge quarantine pools!)
    for (const node of state.buildNodes) {
      if (!node.tower) continue;
      const spec = TOWER_SPECS[node.tower.kind];
      const sx = node.x - camX;
      if (sx < -spec.lightRadius || sx > viewW + spec.lightRadius) continue;
      lights.push({
        x: sx,
        y: ROAD_TOP_Y - 32,
        r: spec.lightRadius + (node.tower.kind === 'pyre_beacon' ? flick * 2 : 0),
        warmth: node.tower.faction === 'healthy' ? 1 : 0,
      });
    }

    // Illuminated Units (Purifiers, Arcanista, Capitana, Medics, Sappers)
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      const spec = UNIT_SPECS[u.kind];
      if (!spec.lightRadius) continue;
      const sx = u.x - camX;
      if (sx < -spec.lightRadius || sx > viewW + spec.lightRadius) continue;
      lights.push({
        x: sx,
        y: zToScreenY(u.z) - u.altitude - 14,
        r: spec.lightRadius,
        warmth: 1,
      });
    }

    // Active Zone Effects (Incendiary Fire & Solar Ward tear open night darkness!)
    for (const z of state.zoneEffects) {
      if (z.kind !== 'incendiary_fire' && z.kind !== 'solar_ward') continue;
      const sx = z.x - camX;
      lights.push({
        x: sx,
        y: ROAD_TOP_Y - 12,
        r: z.radius + 45,
        warmth: 1,
      });
    }

    // Burning incinerated corpses glow warmly in the night
    for (const c of state.corpses) {
      if (!c.incinerated || c.burnedTimer <= 0.2) continue;
      const sx = c.x - camX;
      if (sx < -50 || sx > viewW + 50) continue;
      lights.push({
        x: sx,
        y: zToScreenY(c.z) - 6,
        r: 44 + flick,
        warmth: 1,
      });
    }

    const data = this.imgData.data;
    const lw = this.lw;
    const lh = this.lh;
    const sc = this.scale;
    const baseDarkAlpha = state.darkness * 0.72; // Deep gothic dread while preserving silhouettes!

    for (let gy = 0; gy < lh; gy++) {
      const py = gy * sc + 2;
      const bRow = BAYER_4X4[gy & 3]!;
      for (let gx = 0; gx < lw; gx++) {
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
          // Subtle warm tallow-parchment lantern glaze (muted, zero neon!)
          data[idx] = 196;
          data[idx + 1] = 132;
          data[idx + 2] = 64;
          data[idx + 3] = Math.round(illum * 26 * state.darkness);
        } else if (shadowLevel > bayer * 0.22) {
          // True quantized crisp pixel darkness steps!
          const quant = Math.round((Math.round(shadowLevel * 4) / 4) * 255);
          data[idx] = 13;
          data[idx + 1] = 8;
          data[idx + 2] = 12;
          data[idx + 3] = Math.min(200, quant);
        } else {
          data[idx + 3] = 0;
        }
      }
    }

    this.lctx.putImageData(this.imgData, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.lightCanvas, 0, 0, lw, lh, 0, 0, viewW, VIEW_H);
  }

  private renderWeather(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    camX: number,
    viewW: number,
  ): void {
    const t = state.time;

    // Subtle ash motes always drifting over gothic wasteland
    ctx.fillStyle = PAL.ashLight;
    for (let i = 0; i < 18; i++) {
      const ax = (((i * 73 - t * 14 - camX * 0.6) % viewW) + viewW) % viewW;
      const ay = (((i * 41 + t * 8) % (VIEW_H - 40)) + (VIEW_H - 40)) % (VIEW_H - 40);
      ctx.fillRect(Math.floor(ax), Math.floor(ay), 1, 1);
    }

    if (state.weather === 'sandstorm' && state.weatherIntensity > 0.05) {
      // Strongest across the Neutral Desert biome!
      const centerX = camX + viewW * 0.5;
      const inDesert = centerX > BIOME_REFUGIO_END - 220 && centerX < BIOME_DESIERTO_END + 220 ? 1 : 0.45;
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
