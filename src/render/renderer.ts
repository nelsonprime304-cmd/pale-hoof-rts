import {
  ABILITY_SPECS,
  BG_LIFE_Y,
  BIOME_DESIERTO_END,
  BIOME_REFUGIO_END,
  MYCELIUM_SEG_WIDTH,
  MYCELIUM_SEGMENTS,
  ROAD_TOP_Y,
  UNIT_SPECS,
  VIEW_H,
  VIEW_W,
  WORLD_WIDTH,
  zToScreenY,
} from '../core/constants';
import { PAL } from '../core/palette';
import type { CameraState, CombatUnit, Corpse, WorldState } from '../core/types';
import { renderGroundAndStructures, renderSkyAndParallax } from './backgroundRenderer';
import { PixelLightingRenderer } from './lightingRenderer';
import { pEllipse, pLine, px } from './pixelCanvas';
import { PixelSpriteEngine } from './spriteRenderer';

export interface DragBoxState {
  active: boolean;
  startX: number; // internal pixel coords
  startY: number;
  curX: number;
  curY: number;
}

/**
 * Master HD Pixel-Art Frame Compositor (640x360 crisp internal framebuffer ->
 * nearest-neighbor upscale to full PC viewport + interactive 3-biome Minimap).
 */
export class GameRenderer {
  private buffer: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private sprites: PixelSpriteEngine;
  private lighting: PixelLightingRenderer;

  constructor() {
    this.buffer = document.createElement('canvas');
    this.buffer.width = VIEW_W;
    this.buffer.height = VIEW_H;
    const ctx = this.buffer.getContext('2d');
    if (!ctx) throw new Error('Could not create internal pixel buffer');
    ctx.imageSmoothingEnabled = false;
    this.bctx = ctx;
    this.sprites = new PixelSpriteEngine();
    this.lighting = new PixelLightingRenderer();
  }

  renderMainView(
    targetCanvas: HTMLCanvasElement,
    state: WorldState,
    camera: CameraState,
    dragBox: DragBoxState,
    hoverWorldX: number,
  ): void {
    const tctx = targetCanvas.getContext('2d');
    if (!tctx) return;

    const ctx = this.bctx;
    ctx.imageSmoothingEnabled = false;

    const effectiveViewW = Math.round(VIEW_W / camera.zoom);
    const camX = Math.max(0, Math.min(WORLD_WIDTH - effectiveViewW, camera.x));
    const sxShake = state.settings.screenShake ? Math.round(camera.shakeX) : 0;
    const syShake = state.settings.screenShake ? Math.round(camera.shakeY) : 0;

    ctx.save();
    ctx.translate(sxShake, syShake);

    // 1. Continuous 3-Biome Sky, Sun/Blood Moon & Parallax Mountains/Cathedrals
    renderSkyAndParallax(ctx, state, camX, VIEW_W);

    // 2. Ground, Mycelium Carpet, Gore Decals, Village Props, Bunker, Bases, Veins & Towers
    renderGroundAndStructures(ctx, state, camX, VIEW_W);

    // 3. Living Background Sanctuary Civilians (drawn on BG_LIFE_Y behind combat road!)
    for (const civ of state.civilians) {
      if (civ.sheltered || civ.state === 'dead') continue;
      if (civ.x < camX - 36 || civ.x > camX + VIEW_W + 36) continue;
      const sx = Math.round(civ.x - camX);
      const cy = BG_LIFE_Y + Math.round(civ.z * 14);
      this.sprites.drawCivilian(ctx, civ, sx, cy);
      if (civ.speechGlyph) {
        drawSpeechBadge(
          ctx,
          sx,
          cy - 30,
          civ.speechGlyph,
          civ.state === 'fleeing_to_bunker' ? PAL.bloodBright : PAL.parchment,
        );
      }
    }

    // 4. Corpses lying on combat road (with reanimation pulse or burning flames!)
    for (const c of state.corpses) {
      if (c.x < camX - 24 || c.x > camX + VIEW_W + 24) continue;
      drawCorpse(ctx, c, Math.round(c.x - camX), zToScreenY(c.z), state.time);
    }

    // 5. Active Ground Zone Effects (Incendiary Fire, Miasma Cloud, Solar Ward)
    for (const z of state.zoneEffects) {
      const sx = Math.round(z.x - camX);
      if (sx + z.radius < -20 || sx - z.radius > VIEW_W + 20) continue;
      if (z.kind === 'miasma_cloud') {
        ctx.fillStyle = 'rgba(75, 84, 46, 0.24)';
        ctx.fillRect(sx - z.radius, ROAD_TOP_Y - 38, z.radius * 2, 86);
      } else if (z.kind === 'solar_ward') {
        ctx.fillStyle = 'rgba(223, 161, 78, 0.16)';
        ctx.fillRect(sx - z.radius, ROAD_TOP_Y - 46, z.radius * 2, 92);
      } else if (z.kind === 'incendiary_fire') {
        ctx.fillStyle = 'rgba(181, 110, 45, 0.22)';
        ctx.fillRect(sx - z.radius, ROAD_TOP_Y - 10, z.radius * 2, 54);
      }
    }

    // 6. Pheromone Beacons (Infected command markers)
    for (const b of state.beacons) {
      const sx = Math.round(b.x - camX);
      if (sx < -20 || sx > VIEW_W + 20) continue;
      const pulse = Math.round(Math.sin(state.time * 8) * 3);
      pLine(ctx, sx, ROAD_TOP_Y - 26, sx, ROAD_TOP_Y + 18, PAL.bileLight, 2);
      pEllipse(ctx, sx, ROAD_TOP_Y - 26, 6 + pulse, 4, PAL.bileMid);
      px(ctx, sx - 2, ROAD_TOP_Y - 27, PAL.sporePale, 4, 2);
    }

    // 7. Depth-Sorted Combat Units & Neutral Desert Fauna!
    type DrawItem = {
      sortY: number;
      draw: () => void;
    };
    const drawList: DrawItem[] = [];

    for (const f of state.fauna) {
      if (f.hp <= 0 || f.x < camX - 36 || f.x > camX + VIEW_W + 36) continue;
      const gy = zToScreenY(f.z);
      drawList.push({
        sortY: gy + (f.altitude > 10 ? 200 : 0),
        draw: () => this.sprites.drawFauna(ctx, f, Math.round(f.x - camX), gy),
      });
    }

    for (const u of state.units) {
      if (u.hp <= 0 || u.x < camX - 48 || u.x > camX + VIEW_W + 48) continue;
      const gy = zToScreenY(u.z);
      drawList.push({
        sortY: gy + (u.altitude > 10 ? 220 : 0),
        draw: () => {
          const sx = Math.round(u.x - camX);
          if (u.selected || (state.inspected.kind === 'unit' && state.inspected.id === u.id)) {
            drawSelectionRing(ctx, sx, gy, u);
          }
          this.sprites.drawCombatUnit(ctx, u, sx, gy);
          drawUnitStatusBars(ctx, u, sx, gy - u.altitude);
          if (u.speechGlyph) {
            drawSpeechBadge(
              ctx,
              sx,
              gy - u.altitude - 34,
              u.speechGlyph,
              u.state === 'mutating' || u.state === 'frenzy'
                ? PAL.bloodBright
                : u.state === 'wall_bonking' || u.state === 'clowning'
                  ? PAL.sporePale
                  : PAL.parchment,
            );
          }
        },
      });
    }

    drawList.sort((a, b) => a.sortY - b.sortY);
    for (const item of drawList) item.draw();

    // 8. Projectiles & Particles
    drawProjectiles(ctx, state, camX);
    drawParticles(ctx, state, camX);

    // 9. Bayer 4x4 Ordered-Dithered Night Darkness + Desert Weather!
    this.lighting.renderAtmosphere(ctx, state, camX, VIEW_W);

    // 10. Crisp Floating Combat Text (drawn above darkness so feedback stays legible!)
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    for (const ft of state.floatingTexts) {
      const sx = Math.round(ft.x - camX);
      if (sx < -40 || sx > VIEW_W + 40) continue;
      const sy = Math.round(ROAD_TOP_Y - ft.y);
      ctx.fillStyle = PAL.ink;
      ctx.fillText(ft.text, sx + 1, sy + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, sx, sy);
    }

    // 11. Ability Targeting Overlay (if player is aiming an active Commander Ability)
    if (state.targetingAbility) {
      const spec = ABILITY_SPECS[state.targetingAbility];
      const tx = Math.round(hoverWorldX - camX);
      ctx.strokeStyle = spec.faction === 'healthy' ? PAL.tallowBright : PAL.bloodBright;
      ctx.lineWidth = 1;
      ctx.strokeRect(tx - spec.radius, ROAD_TOP_Y - 40, spec.radius * 2, 92);
      ctx.fillStyle =
        spec.faction === 'healthy' ? 'rgba(223, 161, 78, 0.14)' : 'rgba(163, 36, 40, 0.18)';
      ctx.fillRect(tx - spec.radius, ROAD_TOP_Y - 40, spec.radius * 2, 92);
      ctx.fillStyle = PAL.parchment;
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`[CLIC IZQ] ${spec.shortName.toUpperCase()}`, tx, ROAD_TOP_Y - 46);
    }

    // 12. Box Selection Marquee
    if (dragBox.active) {
      const x = Math.min(dragBox.startX, dragBox.curX);
      const y = Math.min(dragBox.startY, dragBox.curY);
      const w = Math.abs(dragBox.curX - dragBox.startX);
      const h = Math.abs(dragBox.curY - dragBox.startY);
      ctx.fillStyle = 'rgba(223, 210, 186, 0.12)';
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
      ctx.strokeStyle = PAL.tallowPale;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
    }

    // 13. Subtle Biome Signifier Watermark along top-left edge of pixel canvas
    const biomeX = camX + effectiveViewW * 0.5;
    const biomeTitle =
      biomeX < BIOME_REFUGIO_END
        ? 'BIOMA I · EL REFUGIO (CUARENTENA)'
        : biomeX < BIOME_DESIERTO_END
          ? 'BIOMA II · DESIERTO NEUTRAL (ÁMBAR Y FAUNA)'
          : 'BIOMA III · ZONA INFECTADA (EL NIDO)';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.ink;
    ctx.fillText(biomeTitle, 9, 14);
    ctx.fillStyle = PAL.bone;
    ctx.fillText(biomeTitle, 8, 13);

    // Tactical Pause crisp banner inside canvas
    if (state.tacticalPause && !state.paused && !state.winner) {
      ctx.fillStyle = 'rgba(11, 8, 9, 0.72)';
      ctx.fillRect(VIEW_W / 2 - 96, 10, 192, 16);
      ctx.strokeStyle = PAL.tallowMid;
      ctx.strokeRect(VIEW_W / 2 - 96.5, 10.5, 193, 15);
      ctx.fillStyle = PAL.tallowPale;
      ctx.textAlign = 'center';
      ctx.fillText('PAUSA TÁCTICA · [ESPACIO] REANUDAR', VIEW_W / 2, 21);
    }

    ctx.restore();

    // Upscale internal crisp pixel framebuffer to PC display canvas (nearest-neighbor, 1x or 2x zoom!)
    tctx.imageSmoothingEnabled = false;
    tctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

    if (camera.zoom === 1) {
      tctx.drawImage(this.buffer, 0, 0, VIEW_W, VIEW_H, 0, 0, targetCanvas.width, targetCanvas.height);
    } else {
      // Crisp 2x zoom centered on lower combat/diorama band so ponies look massive & detailed!
      const srcW = VIEW_W / 2;
      const srcH = VIEW_H / 2;
      const srcY = 128; // Focus right on the living village, combat road & aerial layer!
      tctx.drawImage(
        this.buffer,
        0,
        srcY,
        srcW,
        srcH,
        0,
        0,
        targetCanvas.width,
        targetCanvas.height,
      );
    }
  }

  /**
   * Renders the 3-Biome Interactive Panoramic Minimap inside the bottom-left HUD dock.
   */
  renderMinimap(
    canvas: HTMLCanvasElement,
    state: WorldState,
    camera: CameraState,
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.imageSmoothingEnabled = false;

    // 3 Biome backdrop zones
    const refW = Math.round((BIOME_REFUGIO_END / WORLD_WIDTH) * w);
    const desW = Math.round(((BIOME_DESIERTO_END - BIOME_REFUGIO_END) / WORLD_WIDTH) * w);
    ctx.fillStyle = '#25211f';
    ctx.fillRect(0, 0, refW, h);
    ctx.fillStyle = '#4f3827';
    ctx.fillRect(refW, 0, desW, h);
    ctx.fillStyle = '#2b151a';
    ctx.fillRect(refW + desW, 0, w - refW - desW, h);

    // Biome divider lines
    ctx.fillStyle = PAL.ink;
    ctx.fillRect(refW, 0, 1, h);
    ctx.fillRect(refW + desW, 0, 1, h);

    // Mycelium spread strip along ground
    for (let i = 0; i < MYCELIUM_SEGMENTS; i++) {
      const cov = state.myceliumGrid[i]!;
      if (cov <= 0.1) continue;
      const mx = Math.floor((i / MYCELIUM_SEGMENTS) * w);
      const mw = Math.ceil(w / MYCELIUM_SEGMENTS);
      ctx.fillStyle = cov > 0.5 ? PAL.bloodMid : PAL.bloodDark;
      ctx.fillRect(mx, h - 10, mw, 6);
    }

    // Mineral Veins
    for (const v of state.veins) {
      const mx = Math.round((v.x / WORLD_WIDTH) * w);
      ctx.fillStyle = v.corrupted ? PAL.bileLight : PAL.amberGlint;
      ctx.fillRect(mx - 2, Math.round(h * 0.62), 4, 4);
    }

    // Build Nodes & Towers
    for (const n of state.buildNodes) {
      const mx = Math.round((n.x / WORLD_WIDTH) * w);
      ctx.fillStyle = !n.tower
        ? PAL.slateLight
        : n.tower.faction === 'healthy'
          ? PAL.tallowPale
          : PAL.bloodBright;
      ctx.fillRect(mx - 2, Math.round(h * 0.44), 4, 6);
    }

    // Main Bases
    ctx.fillStyle = PAL.tallowBright;
    ctx.fillRect(Math.round((state.healthyBase.x / WORLD_WIDTH) * w) - 3, 14, 6, h - 22);
    ctx.fillStyle = PAL.bloodBright;
    ctx.fillRect(Math.round((state.infectedBase.x / WORLD_WIDTH) * w) - 3, 14, 6, h - 22);

    // Civilians (warm dots in Refugio)
    ctx.fillStyle = PAL.parchment;
    for (const c of state.civilians) {
      if (c.state === 'dead' || c.sheltered) continue;
      const mx = Math.round((c.x / WORLD_WIDTH) * w);
      ctx.fillRect(mx, 18, 2, 2);
    }

    // Desert Fauna (subtle ochre dots)
    ctx.fillStyle = PAL.sandPale;
    for (const f of state.fauna) {
      const mx = Math.round((f.x / WORLD_WIDTH) * w);
      const my = f.altitude > 10 ? 12 : Math.round(h * 0.72);
      ctx.fillRect(mx, my, 2, 2);
    }

    // Combat Units
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      const mx = Math.round((u.x / WORLD_WIDTH) * w);
      const my = u.altitude > 10 ? 14 : Math.round(h * 0.56 + u.z * 14);
      const isHero = UNIT_SPECS[u.kind].isHero;
      ctx.fillStyle =
        u.faction === 'healthy'
          ? u.viralLoad >= 65
            ? PAL.bileLight
            : PAL.tallowPale
          : PAL.bloodBright;
      ctx.fillRect(mx - (isHero ? 2 : 1), my - (isHero ? 2 : 1), isHero ? 5 : 3, isHero ? 5 : 3);
    }

    // Night tint
    if (state.darkness > 0.2) {
      ctx.fillStyle = `rgba(11, 8, 12, ${(state.darkness * 0.35).toFixed(2)})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Camera Viewport Box
    const viewSpan = VIEW_W / camera.zoom;
    const vx = Math.round((camera.x / WORLD_WIDTH) * w);
    const vw = Math.max(14, Math.round((viewSpan / WORLD_WIDTH) * w));
    ctx.strokeStyle = PAL.parchment;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx + 0.5, 1.5, vw - 1, h - 3);
  }
}

function drawSelectionRing(
  ctx: CanvasRenderingContext2D,
  sx: number,
  gy: number,
  u: CombatUnit,
): void {
  const r = UNIT_SPECS[u.kind].radius + 2;
  const col = u.faction === 'healthy' ? PAL.tallowPale : PAL.bloodBright;
  px(ctx, sx - r, gy - 3, col, r * 2, 1);
  px(ctx, sx - r, gy + 1, col, r * 2, 1);
  px(ctx, sx - r, gy - 3, col, 1, 5);
  px(ctx, sx + r - 1, gy - 3, col, 1, 5);
}

function drawUnitStatusBars(
  ctx: CanvasRenderingContext2D,
  u: CombatUnit,
  sx: number,
  baseY: number,
): void {
  const spec = UNIT_SPECS[u.kind];
  const barW = spec.isHero ? 28 : 16;
  const topY = baseY - (spec.isHero ? 44 : 30);
  const bx = Math.round(sx - barW / 2);

  // Show HP bar if injured, selected, hero, or carrying viral load
  const show =
    u.hp < u.maxHp ||
    u.selected ||
    spec.isHero ||
    (u.faction === 'healthy' && u.viralLoad >= 20);
  if (!show) return;

  px(ctx, bx - 1, topY - 1, PAL.ink, barW + 2, 4);
  px(ctx, bx, topY, PAL.abyss, barW, 2);
  const hpW = Math.round(barW * Math.max(0, u.hp / u.maxHp));
  px(ctx, bx, topY, u.faction === 'healthy' ? PAL.tallowBright : PAL.bloodFresh, hpW, 2);

  // Viral Load warning bar directly beneath HP bar on infected Healthy ponies!
  if (u.faction === 'healthy' && u.viralLoad >= 15) {
    const vW = Math.round(barW * Math.min(1, u.viralLoad / 100));
    px(ctx, bx - 1, topY + 3, PAL.ink, barW + 2, 3);
    px(ctx, bx, topY + 4, u.viralLoad >= 65 ? PAL.bloodBright : PAL.bileLight, vW, 1);
  }
}

function drawSpeechBadge(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  text: string,
  color: string,
): void {
  ctx.font = 'bold 7px monospace';
  ctx.textAlign = 'center';
  const tw = Math.max(12, text.length * 5 + 6);
  px(ctx, sx - tw / 2, sy - 7, PAL.ink, tw, 9);
  px(ctx, sx - tw / 2 + 1, sy - 6, PAL.abyss, tw - 2, 7);
  ctx.fillStyle = color;
  ctx.fillText(text, sx, sy);
}

function drawCorpse(
  ctx: CanvasRenderingContext2D,
  c: Corpse,
  sx: number,
  sy: number,
  time: number,
): void {
  pEllipse(ctx, sx, sy, 9, 3, PAL.bloodDark);
  if (c.incinerated) {
    px(ctx, sx - 6, sy - 3, PAL.abyss, 12, 4);
    const fl = Math.floor(time * 10 + c.id) % 2;
    px(ctx, sx - 3, sy - 6 - fl, PAL.tallowMid, 6, 4 + fl);
    px(ctx, sx - 1, sy - 5, PAL.tallowBright, 2, 3);
    return;
  }
  // Fallen pony / fauna silhouette with visible ribs/gore
  px(ctx, sx - 7, sy - 3, PAL.ink, 14, 5);
  px(ctx, sx - 6, sy - 2, c.coatColor, 12, 3);
  px(ctx, sx - 2, sy - 2, PAL.bloodFresh, 4, 2);
  if (c.reanimateProgress > 15) {
    // Pulsing olive tendrils preparing to reanimate!
    const twitch = Math.round(Math.sin(time * 18 + c.id));
    px(ctx, sx - 4 + twitch, sy - 5, PAL.bileLight, 8, 2);
  }
}

function drawProjectiles(ctx: CanvasRenderingContext2D, state: WorldState, camX: number): void {
  for (const p of state.projectiles) {
    const sx = Math.round(p.x - camX);
    if (sx < -20 || sx > VIEW_W + 20) continue;
    const sy = Math.round(zToScreenY(p.z) - p.y);
    if (p.kind === 'beam') {
      const len = p.vx >= 0 ? -12 : 12;
      pLine(ctx, sx, sy, sx + len, sy, PAL.tallowMid, 3);
      pLine(ctx, sx, sy, sx + len, sy, PAL.tallowPale, 1);
    } else if (p.kind === 'mortar' || p.kind === 'fire_bomb') {
      pEllipse(ctx, sx, sy, 3, 3, PAL.ink);
      px(ctx, sx - 1, sy - 1, PAL.tallowBright, 2, 2);
    } else if (p.kind === 'bile' || p.kind === 'spore_pod') {
      const r = p.kind === 'spore_pod' ? 4 : 2;
      pEllipse(ctx, sx, sy, r, r, PAL.bileDark);
      px(ctx, sx - 1, sy - 1, PAL.sporePale, 2, 2);
    } else {
      // Heavy crossbow bolt
      const dir = p.vx >= 0 ? -5 : 5;
      pLine(ctx, sx, sy, sx + dir, sy, PAL.parchment, 1);
      px(ctx, sx, sy, PAL.ironLight, 2, 1);
    }
  }
}

function drawParticles(ctx: CanvasRenderingContext2D, state: WorldState, camX: number): void {
  for (const p of state.particles) {
    const sx = Math.round(p.x - camX);
    if (sx < -10 || sx > VIEW_W + 10) continue;
    const sy = Math.round(zToScreenY(p.z) - p.y);
    ctx.fillStyle = p.color;
    ctx.fillRect(sx, sy, p.size, p.size);
  }
}
