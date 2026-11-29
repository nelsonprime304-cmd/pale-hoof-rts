import {
  ABILITY_SPECS,
  BG_LIFE_Y,
  MOUNTAIN_LEFT_X,
  MOUNTAIN_RIGHT_X,
  RAMP_FOOT_X,
  ROAD_TOP_Y,
  UNIT_SPECS,
  VIEW_H,
  VIEW_W,
  zToScreenY,
} from '../core/constants';
import { getElevationOffsetY, getEntityGroundY } from '../core/diplomacy';
import { PAL } from '../core/palette';
import type { CameraState, CombatUnit, CombatVfx, WorldState } from '../core/types';
import { renderGroundAndStructures, renderSkyAndParallax } from './backgroundRenderer';
import { PixelLightingRenderer } from './lightingRenderer';
import { pEllipse, pLine, px } from './pixelCanvas';
import { PixelSpriteEngine } from './spriteRenderer';

/**
 * Shared 2x-zoom vertical viewport crop (kept 100% synchronized between GameRenderer & InputController):
 * shifts slightly higher when focused over Peñón de Canterlot so the Summit Citadel, Obelisks,
 * flyers, and HP bars remain completely visible and clickable at 2x zoom!
 */
export function getZoom2xSrcY(state: WorldState, camX: number): number {
  const centerX = camX + VIEW_W * 0.25;
  if (state.canterlotBase && centerX >= RAMP_FOOT_X - 40 && centerX <= MOUNTAIN_RIGHT_X + 60) {
    return 72;
  }
  return 98;
}

export interface DragBoxState {
  active: boolean;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

export interface EdgeAlertHitbox {
  x: number;
  y: number;
  w: number;
  h: number;
  targetWorldX: number;
}

/**
 * Master HD Pixel-Art Frame Compositor (640x360 crisp internal framebuffer ->
 * nearest-neighbor upscale to full PC/mobile viewport + interactive multi-biome Minimap).
 */
export class GameRenderer {
  private buffer: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private sprites: PixelSpriteEngine;
  private lighting: PixelLightingRenderer;
  public edgeAlertHitboxes: EdgeAlertHitbox[] = [];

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
    const camX = Math.max(0, Math.min(state.worldWidth - effectiveViewW, camera.x));
    const sxShake = state.settings.screenShake ? Math.round(camera.shakeX) : 0;
    const syShake = state.settings.screenShake ? Math.round(camera.shakeY) : 0;

    ctx.save();
    ctx.translate(sxShake, syShake);

    // 1. Continuous Multi-Biome Sky, Sun/Blood Moon & Parallax Mountains/Cathedrals
    renderSkyAndParallax(ctx, state, camX, effectiveViewW);

    // 2. Ground, Mycelium Carpet, Peñón de Canterlot Mountain, Decals, Props, Bunker, Bases, Veins & Towers
    renderGroundAndStructures(ctx, state, camX, effectiveViewW);

    // 3. Living Background Sanctuary Civilians & Background Civilian Corpses
    for (const c of state.corpses) {
      if (!c.isBackground) continue;
      if (c.x < camX - 36 || c.x > camX + effectiveViewW + 36) continue;
      this.sprites.drawCorpse(ctx, c, Math.round(c.x - camX), BG_LIFE_Y + Math.round(c.z * 14), state.time);
    }

    for (const civ of state.civilians) {
      if (civ.sheltered || civ.state === 'dead') continue;
      if (civ.x < camX - 36 || civ.x > camX + effectiveViewW + 36) continue;
      const sx = Math.round(civ.x - camX);
      const cy = BG_LIFE_Y + Math.round(civ.z * 14);
      pEllipse(ctx, sx, cy + 1, 7, 2, 'rgba(11, 8, 9, 0.45)');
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

    // 4. Depth-sorted Road & Summit Corpses
    const roadCorpses = state.corpses
      .filter((c) => !c.isBackground && c.x >= camX - 42 && c.x <= camX + effectiveViewW + 42)
      .sort((a, b) => a.z - b.z);
    for (const c of roadCorpses) {
      const cy = getEntityGroundY(c.z, c.elevation, c.x);
      this.sprites.drawCorpse(ctx, c, Math.round(c.x - camX), cy, state.time);
    }

    // 5. Active Ground Zone Effects
    drawZoneEffects(ctx, state, camX, effectiveViewW);

    // 6. Pheromone Beacons
    for (const b of state.beacons) {
      const sx = Math.round(b.x - camX);
      if (sx < -20 || sx > effectiveViewW + 20) continue;
      const pulse = Math.round(Math.sin(state.time * 8) * 3);
      pLine(ctx, sx, ROAD_TOP_Y - 26, sx, ROAD_TOP_Y + 18, PAL.bileLight, 2);
      pEllipse(ctx, sx, ROAD_TOP_Y - 26, 6 + pulse, 4, PAL.bileMid);
      px(ctx, sx - 2, ROAD_TOP_Y - 27, PAL.sporePale, 4, 2);
    }

    // 7. Depth-Sorted Combat Units & Neutral Desert Fauna (2.5D Elevation-aware + Ground Shadows!)
    type DrawItem = { sortY: number; draw: () => void };
    const drawList: DrawItem[] = [];

    for (const f of state.fauna) {
      if (f.hp <= 0 || f.x < camX - 36 || f.x > camX + effectiveViewW + 36) continue;
      const gy = zToScreenY(f.z);
      const sx = Math.round(f.x - camX);
      drawList.push({
        sortY: gy + (f.altitude > 10 ? 220 : 0),
        draw: () => {
          const shW = f.kind === 'carrion_vulture' ? 5 : f.kind === 'amber_scorpion' ? 7 : 5;
          pEllipse(ctx, sx, gy + 1, shW, 2, f.altitude > 10 ? 'rgba(11, 8, 9, 0.25)' : 'rgba(11, 8, 9, 0.45)');
          this.sprites.drawFauna(ctx, f, sx, gy);
        },
      });
    }

    for (const u of state.units) {
      if (u.hp <= 0 || u.x < camX - 52 || u.x > camX + effectiveViewW + 52) continue;
      const gy = getEntityGroundY(u.z, u.elevation, u.x);
      // Scale behind-cliff sort smoothly by ramp climb so units meeting at the ramp mouth sort cleanly!
      const rampClimb =
        u.elevation === 'mountain'
          ? Math.max(0, Math.min(1, (u.x - RAMP_FOOT_X) / Math.max(1, 150)))
          : 0;
      drawList.push({
        sortY: gy - rampClimb * 120 + (u.altitude > 10 ? 340 : 0),
        draw: () => {
          const sx = Math.round(u.x - camX);
          const spec = UNIT_SPECS[u.kind];
          const shadowW =
            u.kind === 'apex_chimera' || u.kind === 'marble_sentinel'
              ? 14
              : spec.isHero
                ? 11
                : 9;
          pEllipse(
            ctx,
            sx,
            gy + 1,
            u.altitude > 10 ? Math.max(5, shadowW - 3) : shadowW,
            u.altitude > 10 ? 2 : 3,
            u.altitude > 10 ? 'rgba(11, 8, 9, 0.34)' : 'rgba(11, 8, 9, 0.5)',
          );
          if (u.selected || (state.inspected.kind === 'unit' && state.inspected.id === u.id)) {
            drawSelectionRing(ctx, sx, gy, u);
          }
          this.sprites.drawCombatUnit(ctx, u, sx, gy);
          drawUnitStatusBars(ctx, u, sx, gy - u.altitude);
          if (u.speechGlyph) {
            const barOffset =
              (u.kind === 'apex_chimera' || u.kind === 'marble_sentinel'
                ? 62
                : spec.isHero
                  ? 50
                  : 38) + (u.veteranRank > 0 ? 11 : 4);
            drawSpeechBadge(
              ctx,
              sx,
              gy - u.altitude - barOffset,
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

    // 8. Non-emissive Projectiles & Particles + Combat Slash/Bite VFX
    drawProjectiles(ctx, state, camX, effectiveViewW, false);
    drawParticles(ctx, state, camX, effectiveViewW, false);
    drawCombatVfx(ctx, state.combatVfx, camX, effectiveViewW);

    // 9. Bayer 4x4 Ordered-Dithered Night Darkness + Desert Weather
    this.lighting.renderAtmosphere(ctx, state, camX, effectiveViewW);

    // 10. Post-Darkness Emissive Pass: Celestia Pillar of Judgment, Solar Beams, Gold Lances, Fire, Sparks & Glowing Eyes
    if (state.celestiaEvent.active) {
      drawCelestiaJudgmentPillar(ctx, state, camX, effectiveViewW);
    }
    drawProjectiles(ctx, state, camX, effectiveViewW, true);
    drawParticles(ctx, state, camX, effectiveViewW, true);
    if (state.darkness > 0.35) {
      drawNightGlowingEyes(ctx, state, camX, effectiveViewW);
    }

    // 11. Floating Combat Text
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    for (const ft of state.floatingTexts) {
      const sx = Math.round(ft.x - camX);
      if (sx < -40 || sx > effectiveViewW + 40) continue;
      const elevY = getElevationOffsetY(ft.elevation, ft.x);
      const sy = Math.round(ROAD_TOP_Y - ft.y - elevY);
      ctx.fillStyle = PAL.ink;
      ctx.fillText(ft.text, sx + 1, sy + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, sx, sy);
    }

    // 12. Ability Targeting Overlay (honors Burrow Eruption Sanctuary boundary clamp!)
    if (state.targetingAbility) {
      const spec = ABILITY_SPECS[state.targetingAbility];
      const clampedHoverX =
        state.targetingAbility === 'burrow_eruption'
          ? Math.max(state.biomeRefugioEnd + 60, hoverWorldX)
          : hoverWorldX;
      const tx = Math.round(clampedHoverX - camX);
      ctx.strokeStyle =
        spec.faction === 'canterlot'
          ? PAL.goldBright
          : spec.faction === 'healthy'
            ? PAL.tallowBright
            : PAL.bloodBright;
      ctx.lineWidth = 1;
      ctx.strokeRect(tx - spec.radius, ROAD_TOP_Y - 40, spec.radius * 2, 92);
      ctx.fillStyle =
        spec.faction === 'canterlot'
          ? 'rgba(222, 187, 94, 0.16)'
          : spec.faction === 'healthy'
            ? 'rgba(223, 161, 78, 0.14)'
            : 'rgba(163, 36, 40, 0.18)';
      ctx.fillRect(tx - spec.radius, ROAD_TOP_Y - 40, spec.radius * 2, 92);
      ctx.fillStyle = PAL.parchment;
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`TOCAR / CLIC · ${spec.shortName.toUpperCase()}`, tx, ROAD_TOP_Y - 46);
    }

    // 13. Box Selection Marquee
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

    ctx.restore();

    tctx.imageSmoothingEnabled = false;
    tctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

    if (camera.zoom === 1) {
      tctx.drawImage(this.buffer, 0, 0, VIEW_W, VIEW_H, 0, 0, targetCanvas.width, targetCanvas.height);
    } else {
      const srcW = VIEW_W / 2;
      const srcH = VIEW_H / 2;
      const srcY = getZoom2xSrcY(state, camX);
      tctx.drawImage(this.buffer, 0, srcY, srcW, srcH, 0, 0, targetCanvas.width, targetCanvas.height);
    }

    this.renderPostZoomOverlays(tctx, targetCanvas, state, camX, effectiveViewW);
  }

  private renderPostZoomOverlays(
    tctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    state: WorldState,
    camX: number,
    effectiveViewW: number,
  ): void {
    const cw = canvas.width;
    const ch = canvas.height;
    const scale = cw / VIEW_W;

    const biomeX = camX + effectiveViewW * 0.5;
    const isCanterlotView =
      Boolean(state.canterlotBase) && biomeX >= MOUNTAIN_LEFT_X - 80 && biomeX <= MOUNTAIN_RIGHT_X + 80;
    let biomeTitle: string;
    if (isCanterlotView) {
      biomeTitle = 'BIOMA IV · PEÑÓN DE CANTERLOT';
    } else if (biomeX < state.biomeRefugioEnd) {
      biomeTitle = 'BIOMA I · EL REFUGIO';
    } else if (biomeX < state.biomeDesiertoEnd) {
      biomeTitle = 'BIOMA II · DESIERTO NEUTRAL';
    } else {
      biomeTitle = 'BIOMA III · EL NIDO';
    }
    const fontPx = Math.max(10, Math.round(8 * scale));
    const titleY = Math.max(fontPx + 4, 13 * scale);
    tctx.font = `bold ${fontPx}px monospace`;
    tctx.textAlign = 'left';
    const titleW = tctx.measureText(biomeTitle).width;
    tctx.fillStyle = 'rgba(11, 8, 9, 0.56)';
    tctx.fillRect(6 * scale, titleY - fontPx, titleW + 10 * scale, fontPx + 5 * scale);
    tctx.fillStyle = PAL.ink;
    tctx.fillText(biomeTitle, 11 * scale, titleY + 1);
    tctx.fillStyle = isCanterlotView ? PAL.goldPale : PAL.bone;
    tctx.fillText(biomeTitle, 10 * scale, titleY);

    if (state.tacticalPause && !state.paused && !state.winner) {
      const bw = 208 * scale;
      const bh = 18 * scale;
      const bx = cw - bw - 12 * scale;
      const by = 8 * scale;
      tctx.fillStyle = 'rgba(11, 8, 9, 0.84)';
      tctx.fillRect(bx, by, bw, bh);
      tctx.strokeStyle = PAL.tallowMid;
      tctx.lineWidth = Math.max(1, scale * 0.7);
      tctx.strokeRect(bx, by, bw, bh);
      tctx.fillStyle = PAL.tallowPale;
      tctx.textAlign = 'center';
      tctx.fillText('PAUSA TÁCTICA · [ESPACIO]', bx + bw * 0.5, by + 12 * scale);
    }

    this.edgeAlertHitboxes = [];
    const pulse = Math.sin(state.time * 10) > -0.25;
    let leftSlot = 0;
    let rightSlot = 0;
    const fontSz = Math.max(11, Math.round(8 * scale));
    tctx.font = `bold ${fontSz}px monospace`;
    const alertBaseY = state.activeDialogue ? 66 : 34;

    for (const alert of state.threatAlerts) {
      const offLeft = alert.x < camX + 12;
      const offRight = alert.x > camX + effectiveViewW - 12;
      if (!offLeft && !offRight) continue;

      const text = offLeft ? `◀ ${alert.label}` : `${alert.label} ▶`;
      const padX = 8 * scale;
      const bw = tctx.measureText(text).width + padX * 2;
      const bh = 18 * scale;
      const slot = offLeft ? leftSlot++ : rightSlot++;
      const bx = offLeft ? 8 * scale : cw - bw - 8 * scale;
      const by = (alertBaseY + slot * 22) * scale;

      tctx.fillStyle = alert.severity === 'horror' ? 'rgba(79, 18, 21, 0.92)' : 'rgba(65, 42, 18, 0.9)';
      tctx.fillRect(bx, by, bw, bh);
      tctx.strokeStyle = pulse
        ? alert.severity === 'horror'
          ? PAL.bloodBright
          : PAL.tallowBright
        : PAL.boneShadow;
      tctx.lineWidth = Math.max(1.5, scale * 0.8);
      tctx.strokeRect(bx, by, bw, bh);

      tctx.fillStyle = PAL.parchment;
      tctx.textAlign = 'left';
      tctx.fillText(text, bx + padX, by + 12.5 * scale);

      this.edgeAlertHitboxes.push({
        x: bx / cw,
        y: by / ch,
        w: bw / cw,
        h: bh / ch,
        targetWorldX: alert.x,
      });
    }
  }

  /**
   * Renders the Interactive Panoramic Minimap (supports both Classic 3600px & Peñón de Canterlot 4400px!).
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
    const ww = state.worldWidth;
    const segCount = state.myceliumGrid.length;
    ctx.imageSmoothingEnabled = false;

    const refW = Math.round((state.biomeRefugioEnd / ww) * w);
    const desW = Math.round(((state.biomeDesiertoEnd - state.biomeRefugioEnd) / ww) * w);
    ctx.fillStyle = '#25211f';
    ctx.fillRect(0, 0, refW, h);
    ctx.fillStyle = '#4f3827';
    ctx.fillRect(refW, 0, desW, h);
    ctx.fillStyle = '#2b151a';
    ctx.fillRect(refW + desW, 0, w - refW - desW, h);

    ctx.fillStyle = PAL.ink;
    ctx.fillRect(refW, 0, 1, h);
    ctx.fillRect(refW + desW, 0, 1, h);

    // Elevated Canterlot Mountain Plateau band on Minimap!
    if (state.canterlotBase) {
      const mLeft = Math.round((MOUNTAIN_LEFT_X / ww) * w);
      const mRight = Math.round((MOUNTAIN_RIGHT_X / ww) * w);
      ctx.fillStyle = PAL.marbleDark;
      ctx.fillRect(mLeft, 6, mRight - mLeft, Math.round(h * 0.36));
      ctx.fillStyle = PAL.goldMid;
      ctx.fillRect(mLeft, 6, mRight - mLeft, 2);
      // Aguja main base beacon
      if (state.canterlotBase.hp > 0) {
        ctx.fillStyle = PAL.goldBright;
        ctx.fillRect(Math.round((state.canterlotBase.x / ww) * w) - 3, 8, 6, Math.round(h * 0.32));
      }
    }

    for (let i = 0; i < segCount; i++) {
      const cov = state.myceliumGrid[i]!;
      if (cov <= 0.1) continue;
      const mx = Math.floor((i / segCount) * w);
      const mw = Math.ceil(w / segCount);
      ctx.fillStyle = cov > 0.5 ? PAL.bloodMid : PAL.bloodDark;
      ctx.fillRect(mx, h - 10, mw, 6);
    }

    for (const z of state.zoneEffects) {
      const mx = Math.round((z.x / ww) * w);
      const mr = Math.max(4, Math.round((z.radius / ww) * w));
      ctx.fillStyle =
        z.kind === 'incendiary_fire'
          ? 'rgba(223, 161, 78, 0.55)'
          : z.kind === 'solar_ward'
            ? 'rgba(240, 206, 139, 0.45)'
            : z.kind === 'burrow_telegraph'
              ? 'rgba(191, 54, 56, 0.85)'
              : 'rgba(117, 125, 70, 0.5)';
      ctx.fillRect(mx - mr, 8, mr * 2, h - 16);
    }

    for (const v of state.veins) {
      const mx = Math.round((v.x / ww) * w);
      const isSurged = state.amberSurgeTimer > 0 && state.amberSurgeVeinId === v.id;
      ctx.fillStyle = v.corrupted ? PAL.bileLight : PAL.amberGlint;
      ctx.fillRect(mx - 2, Math.round(h * 0.66), 4, 4);
      if (isSurged) {
        const sr = 4 + Math.round((state.time * 12) % 5);
        ctx.strokeStyle = v.corrupted ? PAL.sporePale : PAL.tallowPale;
        ctx.lineWidth = 1;
        ctx.strokeRect(mx - sr, Math.round(h * 0.66) + 2 - sr, sr * 2, sr * 2);
      }
    }

    if (state.caravan) {
      const cx = Math.round((state.caravan.x / ww) * w);
      const cy = Math.round(h * 0.56);
      const col =
        state.caravan.capturingFaction === 'canterlot'
          ? PAL.goldPale
          : state.caravan.capturingFaction === 'healthy'
            ? PAL.tallowPale
            : state.caravan.capturingFaction === 'infected'
              ? PAL.bloodBright
              : PAL.amberGlint;
      ctx.fillStyle = PAL.ink;
      ctx.fillRect(cx - 4, cy - 4, 8, 8);
      ctx.fillStyle = col;
      ctx.fillRect(cx - 3, cy - 3, 6, 6);
      const cr = 5 + Math.round((state.time * 14) % 7);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - cr, cy - cr, cr * 2, cr * 2);
    }

    for (const n of state.buildNodes) {
      const mx = Math.round((n.x / ww) * w);
      const my = n.elevation === 'mountain' ? 14 : Math.round(h * 0.48);
      ctx.fillStyle = !n.tower
        ? n.isDesertRelic
          ? PAL.goldDeep
          : PAL.slateLight
        : n.tower.faction === 'canterlot'
          ? PAL.goldBright
          : n.tower.faction === 'healthy'
            ? PAL.tallowPale
            : PAL.bloodBright;
      ctx.fillRect(mx - 2, my, 4, 6);
    }

    if (state.healthyBase.hp > 0) {
      ctx.fillStyle = PAL.tallowBright;
      ctx.fillRect(Math.round((state.healthyBase.x / ww) * w) - 3, 14, 6, h - 22);
    }
    if (state.infectedBase.hp > 0) {
      ctx.fillStyle = PAL.bloodBright;
      ctx.fillRect(Math.round((state.infectedBase.x / ww) * w) - 3, 14, 6, h - 22);
    }

    ctx.fillStyle = PAL.parchment;
    for (const c of state.civilians) {
      if (c.state === 'dead' || c.sheltered) continue;
      ctx.fillRect(Math.round((c.x / ww) * w), 18, 2, 2);
    }

    ctx.fillStyle = PAL.sandPale;
    for (const f of state.fauna) {
      const mx = Math.round((f.x / ww) * w);
      const my = f.altitude > 10 ? 12 : Math.round(h * 0.76);
      ctx.fillRect(mx, my, 2, 2);
    }

    for (const u of state.units) {
      if (u.hp <= 0) continue;
      const mx = Math.round((u.x / ww) * w);
      const my =
        u.elevation === 'mountain'
          ? 16
          : u.altitude > 10
            ? 14
            : Math.round(h * 0.58 + u.z * 14);
      const isHero = UNIT_SPECS[u.kind].isHero;
      ctx.fillStyle =
        u.faction === 'canterlot'
          ? PAL.goldPale
          : u.faction === 'healthy'
            ? u.viralLoad >= 65
              ? PAL.bileLight
              : PAL.tallowPale
            : PAL.bloodBright;
      ctx.fillRect(mx - (isHero ? 2 : 1), my - (isHero ? 2 : 1), isHero ? 5 : 3, isHero ? 5 : 3);
    }

    for (const alert of state.threatAlerts) {
      const mx = Math.round((alert.x / ww) * w);
      const r = 4 + Math.round((state.time * 18) % 10);
      ctx.strokeStyle = alert.severity === 'horror' ? PAL.bloodBright : PAL.tallowBright;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(mx - r, Math.round(h / 2) - r, r * 2, r * 2);
    }

    if (state.celestiaEvent.active) {
      const bx = Math.round((state.celestiaEvent.beamX / ww) * w);
      ctx.fillStyle = 'rgba(237, 213, 156, 0.55)';
      ctx.fillRect(bx - 5, 2, 10, h - 4);
      ctx.fillStyle = PAL.goldPale;
      ctx.fillRect(bx - 2, 2, 4, h - 4);
    }

    if (state.darkness > 0.2) {
      ctx.fillStyle = `rgba(11, 8, 12, ${(state.darkness * 0.35).toFixed(2)})`;
      ctx.fillRect(0, 0, w, h);
    }

    const viewSpan = VIEW_W / camera.zoom;
    const vx = Math.round((camera.x / ww) * w);
    const vw = Math.max(14, Math.round((viewSpan / ww) * w));
    ctx.strokeStyle = PAL.parchment;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx + 0.5, 1.5, vw - 1, h - 3);
  }
}

function drawCelestiaJudgmentPillar(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
): void {
  const sx = Math.round(state.celestiaEvent.beamX - camX);
  if (sx < -160 || sx > viewW + 160) return;

  const env = Math.sin(
    Math.max(0, Math.min(1, state.celestiaEvent.timer / Math.max(0.1, state.celestiaEvent.duration))) * Math.PI,
  );
  const pulse = Math.round(Math.sin(state.time * 24) * 3);
  const outerW = Math.round((68 + pulse) * (0.45 + env * 0.55));
  const midW = Math.round((38 + pulse * 0.6) * (0.45 + env * 0.55));
  const coreW = Math.max(6, Math.round(14 * (0.45 + env * 0.55)));
  const groundY = ROAD_TOP_Y + 26;

  // Monumental gothic antique-gold & bone-parchment cathedral column (ZERO neon!)
  ctx.fillStyle = `rgba(156, 109, 39, ${(0.18 * env).toFixed(3)})`;
  ctx.fillRect(sx - outerW, 0, outerW * 2, groundY + 12);

  ctx.fillStyle = `rgba(214, 164, 78, ${(0.28 * env).toFixed(3)})`;
  ctx.fillRect(sx - midW, 0, midW * 2, groundY + 6);

  ctx.fillStyle = `rgba(237, 213, 156, ${(0.52 * env).toFixed(3)})`;
  ctx.fillRect(sx - coreW, 0, coreW * 2, groundY + 2);

  // Pixel-stepped vertical ash-gold flares along the pillar edges
  for (let row = 8; row < groundY; row += 14) {
    const jitter = Math.round(Math.sin(state.time * 18 + row * 0.3) * 4);
    px(ctx, sx - midW - 2 + jitter, row, PAL.goldBright, 2, 6);
    px(ctx, sx + midW + jitter, row + 4, PAL.goldBright, 2, 6);
  }

  // Blazing antique-gold ground impact seal & scorching concentric ellipse
  pEllipse(ctx, sx, groundY, outerW + 16, 12, `rgba(156, 109, 39, ${(0.34 * env).toFixed(3)})`);
  pEllipse(ctx, sx, groundY, midW + 6, 8, `rgba(214, 164, 78, ${(0.48 * env).toFixed(3)})`);
  pEllipse(ctx, sx, groundY, coreW + 6, 5, PAL.goldPale);
  px(ctx, sx - coreW, groundY - 2, PAL.parchment, coreW * 2, 3);
}

function drawZoneEffects(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
): void {
  for (const z of state.zoneEffects) {
    const sx = Math.round(z.x - camX);
    if (sx + z.radius < -24 || sx - z.radius > viewW + 24) continue;

    if (z.kind === 'burrow_telegraph') {
      const prog = 1 - z.life / z.maxLife;
      const shake = Math.round(Math.sin(state.time * 42) * (1 + prog * 2));
      const gy = ROAD_TOP_Y + 22;
      const rx = Math.round(12 + prog * 14);
      const ry = Math.round(4 + prog * 6);

      pEllipse(ctx, sx + shake, gy, rx + 4, ry + 2, PAL.ink);
      pEllipse(ctx, sx + shake, gy, rx + 2, ry + 1, z.scorched ? PAL.tallowDeep : PAL.bloodDry);
      pEllipse(ctx, sx + shake, gy - 1, Math.max(4, rx - 3), Math.max(2, ry - 1), z.scorched ? PAL.tallowBright : PAL.fleshMid);
      pLine(ctx, sx - rx - 8, gy + 1, sx + rx + 8, gy + 1, PAL.ink, 2);
      pLine(ctx, sx - rx, gy - 4, sx + rx, gy + 5, PAL.bloodBright, 1);

      const bw = 34;
      px(ctx, sx - bw / 2 - 1, gy - 26, PAL.ink, bw + 2, 5);
      px(ctx, sx - bw / 2, gy - 25, PAL.abyss, bw, 3);
      px(ctx, sx - bw / 2, gy - 25, z.scorched ? PAL.tallowBright : PAL.bloodBright, Math.round(bw * prog), 3);
      drawSpeechBadge(
        ctx,
        sx,
        gy - 30,
        z.scorched ? 'QUEMADO' : '⚠ ECLOSIÓN',
        z.scorched ? PAL.tallowPale : PAL.bloodBright,
      );
    } else if (z.kind === 'miasma_cloud') {
      const layers = 5;
      for (let k = 0; k < layers; k++) {
        const ox = Math.round(Math.sin(state.time * 1.4 + k * 1.7) * 14);
        const cx = sx + (k - 2) * Math.round(z.radius * 0.36) + ox;
        const cy = ROAD_TOP_Y + 6 - (k % 2) * 12;
        pEllipse(ctx, cx, cy, Math.round(z.radius * 0.42), 18, 'rgba(75, 84, 46, 0.22)');
        pEllipse(ctx, cx, cy - 6, Math.round(z.radius * 0.28), 11, 'rgba(117, 125, 70, 0.16)');
      }
    } else if (z.kind === 'solar_ward') {
      ctx.fillStyle = 'rgba(223, 161, 78, 0.14)';
      for (let b = -2; b <= 2; b++) {
        const bx = sx + b * Math.round(z.radius * 0.34);
        for (let row = 0; row < 120; row += 4) {
          const drift = Math.round((120 - row) * 0.18);
          ctx.fillRect(bx + drift - 9, ROAD_TOP_Y - 82 + row, 18, 4);
        }
      }
    } else if (z.kind === 'incendiary_fire') {
      pEllipse(ctx, sx, ROAD_TOP_Y + 22, z.radius, 12, 'rgba(125, 68, 29, 0.3)');
      for (let fx = -z.radius + 12; fx < z.radius - 10; fx += 20) {
        const fl = Math.floor(state.time * 11 + fx) % 4;
        px(ctx, sx + fx, ROAD_TOP_Y + 14 - fl, PAL.tallowMid, 6, 8 + fl);
        px(ctx, sx + fx + 2, ROAD_TOP_Y + 16 - (fl % 2), PAL.tallowBright, 3, 5);
      }
    }
  }
}

function drawCombatVfx(
  ctx: CanvasRenderingContext2D,
  list: readonly CombatVfx[],
  camX: number,
  viewW: number,
): void {
  for (const v of list) {
    const sx = Math.round(v.x - camX);
    if (sx < -40 || sx > viewW + 40) continue;
    const elevY = getElevationOffsetY(v.elevation, v.x);
    const sy = Math.round(zToScreenY(v.z) - v.y - elevY);
    const t = 1 - v.life / Math.max(0.01, v.maxLife);
    const r = v.radius ?? 12;

    if (v.kind === 'slash') {
      const d = v.facing;
      pLine(ctx, sx - d * 5, sy - 9, sx + d * 8, sy - 2, v.color, 2);
      pLine(ctx, sx + d * 8, sy - 2, sx + d * 4, sy + 8, PAL.ironLight, 2);
    } else if (v.kind === 'claw') {
      pLine(ctx, sx - 8, sy - 8, sx + 8, sy + 7, PAL.bloodBright, 2);
      pLine(ctx, sx - 5, sy - 10, sx + 10, sy + 4, PAL.bloodFresh, 1);
      pLine(ctx, sx + 7, sy - 7, sx - 7, sy + 7, PAL.bone, 1);
    } else if (v.kind === 'bite') {
      px(ctx, sx - 5, sy - 5, PAL.bone, 2, 3);
      px(ctx, sx + 3, sy - 5, PAL.bone, 2, 3);
      px(ctx, sx - 4, sy + 2, PAL.bone, 2, 3);
      px(ctx, sx + 2, sy + 2, PAL.bone, 2, 3);
      px(ctx, sx - 3, sy - 2, PAL.bloodBright, 6, 4);
    } else if (v.kind === 'howl_ring' || v.kind === 'cauterize') {
      const curR = Math.max(4, Math.round(r * (0.25 + t * 0.95)));
      ctx.strokeStyle = v.color;
      ctx.lineWidth = v.kind === 'cauterize' ? 2 : 1;
      ctx.strokeRect(sx - curR, sy - Math.round(curR * 0.55), curR * 2, Math.round(curR * 1.1));
    } else if (v.kind === 'heal_beam' && v.x2 !== undefined && v.y2 !== undefined) {
      const sx2 = Math.round(v.x2 - camX);
      const sy2 = Math.round(zToScreenY(v.z) - v.y2 - elevY);
      pLine(ctx, sx, sy, sx2, sy2, PAL.tallowMid, 2);
      pLine(ctx, sx, sy, sx2, sy2, v.color, 1);
    }
  }
}

function drawNightGlowingEyes(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
): void {
  for (const u of state.units) {
    if (u.hp <= 0) continue;
    if (u.x < camX - 24 || u.x > camX + viewW + 24) continue;
    const gy = getEntityGroundY(u.z, u.elevation, u.x);
    const spec = UNIT_SPECS[u.kind];
    if (u.faction === 'infected' && u.alerted) {
      const ox =
        u.kind === 'apex_chimera'
          ? 16
          : spec.isHero
            ? 12
            : u.kind === 'bloater'
              ? 10
              : 9;
      const oy =
        u.kind === 'apex_chimera'
          ? 36
          : spec.isHero
            ? 24
            : u.kind === 'bloater'
              ? 15
              : u.kind === 'howler'
                ? 23
                : 19;
      const sx = Math.round(u.x - camX) + u.facing * ox;
      const sy = Math.round(gy - u.altitude - oy);
      px(ctx, sx, sy, PAL.bloodBright, 2, 1);
    } else if (u.faction === 'canterlot') {
      const ox = u.kind === 'marble_sentinel' ? 11 : spec.isHero ? 12 : 10;
      const oy = u.kind === 'marble_sentinel' ? 32 : spec.isHero ? 25 : 21;
      const sx = Math.round(u.x - camX) + u.facing * ox;
      const sy = Math.round(gy - u.altitude - oy);
      px(ctx, sx, sy, PAL.goldPale, 2, 1);
    }
  }
}

function drawSelectionRing(
  ctx: CanvasRenderingContext2D,
  sx: number,
  gy: number,
  u: CombatUnit,
): void {
  const r = UNIT_SPECS[u.kind].radius + 2;
  const col =
    u.faction === 'canterlot'
      ? PAL.goldPale
      : u.faction === 'healthy'
        ? PAL.tallowPale
        : PAL.bloodBright;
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
  const barW = spec.isHero || u.kind === 'marble_sentinel' ? 30 : u.faction === 'canterlot' ? 20 : 16;
  const topY =
    baseY - (u.kind === 'apex_chimera' || u.kind === 'marble_sentinel' ? 56 : spec.isHero ? 44 : 32);
  const bx = Math.round(sx - barW / 2);

  if (u.veteranRank > 0) {
    const pipGap = 5;
    const totalW = (u.veteranRank - 1) * pipGap + 3;
    const startX = Math.round(sx - totalW / 2);
    const py = topY - 6;
    const col =
      u.faction === 'canterlot'
        ? PAL.goldPale
        : u.faction === 'healthy'
          ? PAL.tallowPale
          : PAL.bloodBright;
    for (let r = 0; r < u.veteranRank; r++) {
      const pxX = startX + r * pipGap;
      px(ctx, pxX, py, PAL.ink, 3, 3);
      px(ctx, pxX + 1, py - 1, col, 1, 5);
      px(ctx, pxX - 1, py + 1, col, 5, 1);
      px(ctx, pxX + 1, py + 1, PAL.parchment, 1, 1);
    }
  }

  const show =
    u.hp < u.maxHp ||
    u.selected ||
    spec.isHero ||
    u.faction === 'canterlot' ||
    u.veteranRank > 0 ||
    (u.faction === 'healthy' && u.viralLoad >= 20);
  if (!show) return;

  px(ctx, bx - 1, topY - 1, PAL.ink, barW + 2, 4);
  px(ctx, bx, topY, PAL.abyss, barW, 2);
  const hpW = Math.round(barW * Math.max(0, u.hp / u.maxHp));
  px(
    ctx,
    bx,
    topY,
    u.faction === 'canterlot'
      ? PAL.goldBright
      : u.faction === 'healthy'
        ? PAL.tallowBright
        : PAL.bloodFresh,
    hpW,
    2,
  );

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

function drawProjectiles(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
  emissiveOnly: boolean,
): void {
  for (const p of state.projectiles) {
    const isEmissive = p.kind === 'beam' || p.kind === 'gold_lance' || p.kind === 'fire_bomb';
    if (isEmissive !== emissiveOnly) continue;
    const sx = Math.round(p.x - camX);
    if (sx < -24 || sx > viewW + 24) continue;
    const elevY = getElevationOffsetY(p.elevation, p.x);
    const sy = Math.round(zToScreenY(p.z) - p.y - elevY);

    const speed = Math.max(1, Math.hypot(p.vx, p.vy));
    const ux = p.vx / speed;
    const uy = -p.vy / speed;

    if (p.kind === 'gold_lance') {
      const tx = sx - Math.round(ux * 18);
      const ty = sy - Math.round(uy * 18);
      pLine(ctx, sx, sy, tx, ty, PAL.goldMid, 3);
      pLine(ctx, sx, sy, tx, ty, PAL.goldPale, 1);
    } else if (p.kind === 'beam') {
      const tx = sx - Math.round(ux * 14);
      const ty = sy - Math.round(uy * 14);
      pLine(ctx, sx, sy, tx, ty, PAL.tallowMid, 3);
      pLine(ctx, sx, sy, tx, ty, PAL.tallowPale, 1);
    } else if (p.kind === 'mortar' || p.kind === 'fire_bomb') {
      pEllipse(ctx, sx, sy, 3, 3, PAL.ink);
      px(ctx, sx - 1, sy - 1, p.faction === 'canterlot' ? PAL.goldBright : PAL.tallowBright, 2, 2);
    } else if (p.kind === 'bile' || p.kind === 'spore_pod') {
      const r = p.kind === 'spore_pod' ? 4 : 2;
      pEllipse(ctx, sx, sy, r, r, PAL.bileDark);
      px(ctx, sx - 1, sy - 1, PAL.sporePale, 2, 2);
    } else {
      const tx = sx - Math.round(ux * 6);
      const ty = sy - Math.round(uy * 6);
      pLine(ctx, sx, sy, tx, ty, PAL.parchment, 1);
      px(ctx, sx, sy, PAL.ironLight, 2, 2);
    }
  }
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  camX: number,
  viewW: number,
  emissiveOnly: boolean,
): void {
  for (const p of state.particles) {
    const isEmissive = p.kind === 'fire' || p.kind === 'spark' || p.kind === 'heal';
    if (isEmissive !== emissiveOnly) continue;
    const sx = Math.round(p.x - camX);
    if (sx < -10 || sx > viewW + 10) continue;
    const elevY = getElevationOffsetY(p.elevation, p.x);
    const sy = Math.round(zToScreenY(p.z) - p.y - elevY);

    if (p.kind === 'heal') {
      px(ctx, sx - 1, sy, p.color, 3, 1);
      px(ctx, sx, sy - 1, p.color, 1, 3);
    } else if (p.kind === 'gore') {
      px(ctx, sx, sy, PAL.ink, p.size + 1, p.size + 1);
      px(ctx, sx, sy, p.color, p.size, p.size);
    } else if (p.kind === 'blood' && Math.abs(p.vy) > 35) {
      px(ctx, sx, sy, p.color, p.size, p.size + 1);
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(sx, sy, p.size, p.size);
    }
  }
}
