import { PAL } from '../core/palette';
import type { CivilianPony, CombatUnit, Corpse, DesertFauna } from '../core/types';
import { applyInkOutline, pEllipse, pLine, px } from './pixelCanvas';

/**
 * High-detail Blasphemous / Carrion Gothic Pixel-Art Pony & Fauna Renderer.
 * Every pony is drawn onto a crisp offscreen pixel scratchpad with a genuine 1px
 * gothic ink outline so silhouettes stay razor-sharp at 60 FPS with zero subpixel blur!
 */
export class PixelSpriteEngine {
  private scratch: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;

  constructor() {
    this.scratch = document.createElement('canvas');
    this.scratch.width = 76;
    this.scratch.height = 68;
    const ctx = this.scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D context unavailable for sprite scratchpad');
    ctx.imageSmoothingEnabled = false;
    this.sctx = ctx;
  }

  /**
   * Renders any Healthy or Infected Combat Pony with crisp anatomical MLP proportions,
   * class gear, grotesque infection stage mutations, viral symptoms, and frame-by-frame motion.
   */
  drawCombatUnit(
    dest: CanvasRenderingContext2D,
    u: CombatUnit,
    screenX: number,
    groundY: number,
  ): void {
    const isApex =
      u.kind === 'apex_chimera' ||
      u.kind === 'apex_moth' ||
      u.kind === 'apex_pinkie' ||
      u.kind === 'hero_applejack' ||
      u.kind === 'hero_crown' ||
      u.kind === 'hero_dawn' ||
      u.kind === 'hero_shining' ||
      u.kind === 'hero_cadance' ||
      u.kind === 'hero_twilight' ||
      u.kind === 'spire_commander' ||
      u.kind === 'marble_sentinel';
    const isHeavy = u.kind === 'bloater' || u.kind === 'ripper' || u.faction === 'canterlot' || isApex;
    const sw = isApex ? 68 : isHeavy ? 52 : 44;
    const sh = isApex ? 62 : isHeavy ? 48 : 42;

    const s = this.sctx;
    s.clearRect(0, 0, this.scratch.width, this.scratch.height);

    const cx = Math.floor(sw / 2);
    const footY = sh - 4;
    const moving = Math.abs(u.vx) > 4 || u.state === 'diving' || u.state === 'frenzy';
    const frame = Math.floor(u.animTime * (u.state === 'frenzy' ? 12 : moving ? 9 : 4)) % 6;
    const swing = moving ? Math.sin((frame / 6) * Math.PI * 2) : 0;

    // Ground shadow
    const shadowScale = Math.max(0.45, 1 - u.altitude / 120);
    dest.fillStyle = 'rgba(11, 8, 9, 0.42)';
    const shW = Math.round((isApex ? 28 : u.faction === 'canterlot' ? 20 : 16) * shadowScale);
    dest.fillRect(Math.round(screenX - shW / 2), Math.round(groundY - 2), shW, 4);

    if (u.kind === 'apex_chimera') {
      this.drawChimeraBoss(s, cx, footY, frame, u);
    } else if (u.kind === 'marble_sentinel') {
      this.drawMarbleSentinel(s, cx, footY, swing, frame, u);
    } else if (u.kind === 'bloater') {
      this.drawBloaterPony(s, cx, footY, swing, frame, u);
    } else {
      this.drawArticulatedPony(s, cx, footY, swing, frame, u);
    }

    // Hit flash tint
    if (u.hitFlash > 0) {
      s.globalCompositeOperation = 'source-atop';
      s.fillStyle = 'rgba(223, 210, 186, 0.58)';
      s.fillRect(0, 0, sw, sh);
      s.globalCompositeOperation = 'source-over';
    }

    // Crisp 1px Blasphemous-style gothic ink outline strictly within (sw, sh)
    applyInkOutline(this.scratch, [11, 8, 9, 255], sw, sh);

    const drawY = Math.round(groundY - u.altitude - footY);
    const shakeX =
      u.state === 'mutating'
        ? Math.round(Math.sin(u.animTime * 48) * 2)
        : u.viralLoad >= 65 && u.faction === 'healthy'
          ? Math.round(Math.sin(u.animTime * 28) * 0.8)
          : 0;

    dest.save();
    dest.translate(Math.round(screenX + shakeX), drawY);
    if (u.facing < 0) {
      dest.scale(-1, 1);
    }
    dest.drawImage(this.scratch, 0, 0, sw, sh, -cx, 0, sw, sh);
    dest.restore();
  }

  private drawArticulatedPony(
    s: CanvasRenderingContext2D,
    cx: number,
    footY: number,
    swing: number,
    frame: number,
    u: CombatUnit,
  ): void {
    const inf = u.faction === 'infected';
    const isCanterlot = u.faction === 'canterlot';
    const isHero =
      u.kind === 'hero_applejack' ||
      u.kind === 'hero_dawn' ||
      u.kind === 'hero_crown' ||
      u.kind === 'apex_moth' ||
      u.kind === 'apex_pinkie' ||
      u.kind === 'hero_shining' ||
      u.kind === 'hero_cadance' ||
      u.kind === 'hero_twilight' ||
      u.kind === 'spire_commander';
    const hasWings = u.tribe === 'pegasus' || u.tribe === 'alicorn';
    const hasHorn = u.tribe === 'unicorn' || u.tribe === 'alicorn';
    const scale = isHero ? 1.26 : u.kind === 'ripper' ? 1.15 : isCanterlot ? 1.12 : 1.0;

    // Special posture offsets for iconic infected "harmless" antics & combat animations!
    let headOffX = 0;
    let headOffY = 0;
    let bodyBob = Math.round(Math.abs(swing) * -1.4);
    if (u.state === 'wall_bonking') {
      const bonkCycle = u.bonkCooldown > 1.2 ? 0 : Math.max(0, 1 - u.bonkCooldown / 0.35);
      headOffX = Math.round(bonkCycle * 6);
      headOffY = Math.round(bonkCycle * 2);
      bodyBob = bonkCycle > 0.5 ? 1 : 0;
    } else if (u.state === 'clowning') {
      bodyBob = frame % 2 === 0 ? -3 : 0;
      headOffY = frame % 3 === 0 ? -2 : 2;
      headOffX = frame % 2 === 0 ? -1 : 2;
    } else if (u.state === 'corpse_poking' || u.state === 'feeding') {
      headOffX = 4;
      headOffY = 7;
    } else if (u.kind === 'howler') {
      headOffX = -1;
      headOffY = -5;
    } else if (u.kind === 'apex_pinkie') {
      // Unhinged erratic leaning gait!
      headOffX = 3;
      headOffY = frame % 2 === 0 ? -2 : 1;
    } else if ((u.state === 'fighting' || u.state === 'frenzy') && u.lastAttackProgress > 0.72) {
      headOffX = 4;
      bodyBob = -1;
    } else if (u.state === 'mining' && u.lastAttackProgress > 0.65) {
      headOffX = 3;
      headOffY = 2;
    }

    const coat = u.coatColor;
    const dark = u.coatDark;
    const mane = u.maneColor;

    const hipX = cx - Math.round(6 * scale);
    const shoulderX = cx + Math.round(5 * scale);
    const bodyY = footY - Math.round(12 * scale) + bodyBob;

    // === 1. BACK WING (if Pegasus or Alicorn) ===
    if (hasWings) {
      this.drawWing(s, cx - 1, bodyY - 2, frame, u.altitude > 6 || u.tribe === 'alicorn', inf, isHero, true, isCanterlot);
    }

    // === 2. TAIL (flowing MLP mane/tail silhouette) ===
    const tailSway = Math.round(Math.sin(u.animTime * 6 + u.animPhase) * 2);
    pLine(s, hipX - 3, bodyY, hipX - 8, bodyY + 3 + tailSway, mane, Math.round(2 * scale));
    pLine(s, hipX - 8, bodyY + 3 + tailSway, hipX - 10, bodyY + 8, dark, 2);
    if (u.kind === 'hero_dawn') {
      // Muted tricolor ash streak on Rainbow Dash's tail (zero neon!)
      pLine(s, hipX - 4, bodyY + 1, hipX - 9, bodyY + 4 + tailSway, PAL.tallowBright, 1);
      pLine(s, hipX - 5, bodyY + 2, hipX - 10, bodyY + 6 + tailSway, PAL.coatSlate, 1);
    }

    // === 3. FAR-SIDE LEGS (darker shaded) ===
    const farRearX = hipX + Math.round(-swing * 4);
    const farFrontX = shoulderX + Math.round(swing * 4);
    pLine(s, hipX - 1, bodyY + 2, farRearX, footY, dark, 2);
    pLine(s, shoulderX - 1, bodyY + 2, farFrontX, footY, dark, 2);

    // === 4. BARREL TORSO (curved equine chest & flank) ===
    pEllipse(s, cx, bodyY, Math.round(8 * scale), Math.round(4.4 * scale), coat);
    px(s, cx - Math.round(6 * scale), bodyY + Math.round(2 * scale), dark, Math.round(12 * scale), 2);
    if (u.tribe === 'zebra') {
      // Crisp charcoal-ink zebra stripes on Zecora!
      px(s, cx - 6, bodyY - 3, PAL.ink, 2, 6);
      px(s, cx - 2, bodyY - 4, PAL.ink, 2, 7);
      px(s, cx + 2, bodyY - 4, PAL.ink, 2, 7);
      px(s, cx + 6, bodyY - 3, PAL.ink, 2, 5);
    }
    if (u.kind === 'ripper' || u.kind === 'howler') {
      px(s, cx - 4, bodyY - 1, PAL.bloodDark, 8, 4);
      px(s, cx - 3, bodyY - 1, PAL.bone, 1, 3);
      px(s, cx - 1, bodyY - 1, PAL.bone, 1, 3);
      px(s, cx + 1, bodyY - 1, PAL.bone, 1, 3);
      px(s, cx + 3, bodyY - 1, PAL.bone, 1, 3);
    }

    if (!inf && !isCanterlot && u.viralLoad >= 30) {
      px(s, cx - 2, bodyY - 1, PAL.bloodDark, 4, 1);
      px(s, cx + 1, bodyY, PAL.bileDark, 3, 2);
      if (u.viralLoad >= 65) {
        px(s, cx - 4, bodyY - 2, PAL.bloodMid, 2, 3);
        px(s, cx + 2, bodyY - 2, PAL.bloodFresh, 2, 2);
      }
    }

    // === 5. NEAR-SIDE LEGS (brighter with hooves / gilded greaves for Canterlot!) ===
    const nearRearX = hipX + Math.round(swing * 4.5);
    const nearFrontX = shoulderX + Math.round(-swing * 4.5);
    pLine(s, hipX, bodyY + 2, nearRearX, footY - 1, coat, 2);
    pLine(s, shoulderX, bodyY + 2, nearFrontX, footY - 1, coat, 2);
    const hoofCol = isCanterlot
      ? u.kind === 'spire_commander'
        ? PAL.ironMid
        : PAL.goldMid
      : u.kind === 'ripper' || u.kind === 'apex_pinkie'
        ? PAL.bone
        : PAL.ink;
    px(s, nearRearX, footY - 1, hoofCol, 2, 2);
    px(s, nearFrontX, footY - 1, hoofCol, 2, 2);
    if (isCanterlot) {
      const greaveCol = u.kind === 'spire_commander' ? PAL.ironDark : PAL.goldDeep;
      px(s, nearRearX, footY - 3, greaveCol, 2, 2);
      px(s, nearFrontX, footY - 3, greaveCol, 2, 2);
    }
    if (u.kind === 'ripper' || u.kind === 'apex_pinkie') {
      pLine(s, nearFrontX + 1, footY - 4, nearFrontX + 5, footY - 1, PAL.bone, 1);
      px(s, nearFrontX + 5, footY - 1, PAL.bloodFresh, 2, 1);
    }

    // === 6. NECK & HEAD ===
    const neckTopX = shoulderX + Math.round(3 * scale) + headOffX;
    const neckTopY = bodyY - Math.round((u.kind === 'howler' ? 11 : 7) * scale) + headOffY;
    pLine(s, shoulderX + 1, bodyY - 1, neckTopX, neckTopY + 2, coat, Math.round(3.5 * scale));
    pLine(s, shoulderX - 1, bodyY - 2, neckTopX - 2, neckTopY, mane, 2);

    const headR = Math.round(4.2 * scale);
    pEllipse(s, neckTopX + 1, neckTopY, headR, headR, coat);
    px(s, neckTopX + headR - 1, neckTopY, coat, 4, 3);
    px(s, neckTopX + headR, neckTopY + 2, dark, 3, 1);

    if (
      inf &&
      (u.alerted || u.kind === 'ripper' || u.kind === 'howler' || u.kind === 'apex_pinkie' || u.state === 'clowning')
    ) {
      px(s, neckTopX + headR - 1, neckTopY + 2, PAL.bloodDry, u.kind === 'apex_pinkie' ? 6 : 5, 3);
      px(s, neckTopX + headR, neckTopY + 2, PAL.bone, 1, 1);
      px(s, neckTopX + headR + 2, neckTopY + 2, PAL.bone, 1, 1);
      px(s, neckTopX + headR + 1, neckTopY + 4, PAL.bloodFresh, 2, 2);
    }

    const earPinned = u.state === 'panicking' || u.state === 'frenzy' || (inf && u.alerted);
    if (earPinned) {
      px(s, neckTopX - 3, neckTopY - headR, coat, 3, 2);
      px(s, neckTopX - 2, neckTopY - headR + 1, dark, 2, 1);
    } else {
      px(s, neckTopX - 1, neckTopY - headR - 3, coat, 2, 4);
      px(s, neckTopX, neckTopY - headR - 2, dark, 1, 2);
    }

    px(s, neckTopX - 2, neckTopY - headR, mane, 5, 2);
    px(s, neckTopX + 1, neckTopY - headR + 1, mane, 3, 1);

    if (inf) {
      px(s, neckTopX + 2, neckTopY - 2, PAL.abyss, 3, 3);
      px(s, neckTopX + 3, neckTopY - 1, u.alerted || u.kind === 'apex_pinkie' ? PAL.bloodBright : PAL.sporePale, 1, 1);
      if (u.kind === 'ripper' || u.kind === 'apex_moth') {
        px(s, neckTopX, neckTopY - 3, PAL.bloodBright, 1, 1);
      }
    } else if (isCanterlot) {
      px(s, neckTopX + 2, neckTopY - 2, PAL.abyss, 3, 2);
      px(s, neckTopX + 3, neckTopY - 2, u.kind === 'spire_commander' ? PAL.bone : PAL.goldPale, 1, 1);
    } else {
      px(s, neckTopX + 2, neckTopY - 2, u.viralLoad >= 65 ? PAL.bloodMid : PAL.parchment, 2, 3);
      px(s, neckTopX + 3, neckTopY - 1, u.viralLoad >= 65 ? PAL.ink : PAL.shadow, 1, 2);
    }

    // === 7. UNICORN / ALICORN HORN ===
    if (hasHorn) {
      if (inf) {
        pLine(s, neckTopX + 3, neckTopY - headR, neckTopX + 7, neckTopY - headR - 5, PAL.boneShadow, 2);
        px(s, neckTopX + 6, neckTopY - headR - 4, PAL.bloodFresh, 2, 2);
        px(s, neckTopX + 8, neckTopY - headR - 6, PAL.bileLight, 1, 2);
      } else {
        const hornCol =
          u.kind === 'spire_commander'
            ? PAL.bone
            : isCanterlot
              ? PAL.goldPale
              : u.kind === 'purifier'
                ? PAL.tallowPale
                : PAL.bone;
        const hornLen = u.tribe === 'alicorn' ? 7 : 5;
        pLine(s, neckTopX + 3, neckTopY - headR, neckTopX + 3 + hornLen, neckTopY - headR - hornLen, hornCol, 1);
        if (u.kind === 'purifier' || isCanterlot) {
          px(
            s,
            neckTopX + 3 + hornLen,
            neckTopY - headR - hornLen - 1,
            u.kind === 'spire_commander' ? PAL.bone : isCanterlot ? PAL.goldBright : PAL.tallowBright,
            2,
            2,
          );
        }
      }
    }

    // === 8. CLASS-SPECIFIC GEAR, ARMOR & MUTATIONS ===
    this.drawClassGear(s, cx, bodyY, neckTopX, neckTopY, headR, u);

    // === 9. FRONT WING (if Pegasus or Alicorn) ===
    if (hasWings) {
      this.drawWing(s, cx + 1, bodyY - 1, frame, u.altitude > 6 || u.tribe === 'alicorn', inf, isHero, false, isCanterlot);
    }
  }

  private drawWing(
    s: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    frame: number,
    flying: boolean,
    infected: boolean,
    isHero: boolean,
    isBack: boolean,
    isCanterlot = false,
  ): void {
    const flap = flying ? Math.sin((frame / 6) * Math.PI * 2) : 0;
    const len = isHero || isCanterlot ? 15 : 10;
    const colMain = isCanterlot
      ? isBack
        ? PAL.goldMid
        : PAL.marbleLight
      : infected
        ? isBack
          ? PAL.fleshDark
          : PAL.fleshMid
        : isBack
          ? PAL.boneShadow
          : PAL.parchment;
    const colTip = isCanterlot ? PAL.goldBright : infected ? PAL.bileMid : PAL.coatIvoryDark;

    if (!flying) {
      pEllipse(s, wx - 4, wy, 5, 2, colMain);
      px(s, wx - 8, wy, colTip, 3, 2);
      return;
    }

    const tipX = wx - Math.round(len * 0.7);
    const tipY = wy - Math.round(flap * len * 0.85) - (isBack ? 4 : 2);
    pLine(s, wx, wy, tipX, tipY, colMain, isHero || isCanterlot ? 3 : 2);
    pLine(s, wx - 2, wy + 1, tipX + 2, tipY + 3, colTip, 2);
    if (infected) {
      pLine(s, wx, wy, tipX, tipY, PAL.bone, 1);
      px(s, tipX, tipY + 2, PAL.bloodFresh, 2, 2);
    } else if (isCanterlot) {
      // Gilded feather vane armor edge
      pLine(s, wx, wy - 1, tipX, tipY - 1, PAL.goldPale, 1);
    }
  }

  /**
   * Renders the hulking living marble-and-gold Canterlot construct: Centinela de Mármol!
   */
  private drawMarbleSentinel(
    s: CanvasRenderingContext2D,
    cx: number,
    footY: number,
    swing: number,
    _frame: number,
    u: CombatUnit,
  ): void {
    const bob = Math.round(Math.abs(swing) * -1.2);
    const bodyY = footY - 19 + bob;
    const strike = u.state === 'fighting' && u.lastAttackProgress > 0.65 ? 5 : 0;

    // Massive carved marble pillar legs with funeral-gold knee caps
    const rearX = cx - 9 + Math.round(swing * 4);
    const frontX = cx + 8 + Math.round(-swing * 4);
    pLine(s, cx - 8, bodyY + 5, rearX, footY, PAL.marbleDark, 4);
    pLine(s, cx + 7, bodyY + 5, frontX, footY, PAL.marbleDark, 4);
    px(s, rearX - 1, footY - 3, PAL.goldMid, 4, 3);
    px(s, frontX - 1, footY - 3, PAL.goldMid, 4, 3);

    // Monumental barrel stone torso & imperial crimson cloth tabard
    pEllipse(s, cx, bodyY, 13, 8, PAL.marbleMid);
    px(s, cx - 10, bodyY - 5, PAL.marbleLight, 20, 4);
    px(s, cx - 5, bodyY - 1, PAL.royalCrimson, 10, 9);
    px(s, cx - 2, bodyY, PAL.goldBright, 4, 7);
    // Tarnished gold shoulder pauldrons & ancient gold cracks
    pEllipse(s, cx + 9, bodyY - 4, 6, 5, PAL.goldMid);
    px(s, cx + 7, bodyY - 6, PAL.goldPale, 4, 2);
    pLine(s, cx - 7, bodyY - 2, cx - 2, bodyY + 3, PAL.goldDeep, 1);

    // Armored stone helm & horned gilded solar faceplate
    const hx = cx + 11 + strike;
    const hy = bodyY - 11;
    pEllipse(s, hx, hy, 6, 6, PAL.marbleLight);
    px(s, hx + 2, hy - 2, PAL.goldMid, 6, 5);
    px(s, hx + 4, hy - 1, PAL.goldPale, 2, 2); // Glowing gold slit
    // Crown horns
    pLine(s, hx - 2, hy - 5, hx - 4, hy - 12, PAL.goldBright, 2);
    pLine(s, hx + 2, hy - 5, hx + 5, hy - 11, PAL.goldBright, 2);

    // Giant gilded marble war-halberd / siege maul!
    pLine(s, cx + 9, bodyY + 6, cx + 18 + strike, bodyY - 19, PAL.goldDeep, 2);
    px(s, cx + 15 + strike, bodyY - 24, PAL.marbleLight, 7, 8);
    px(s, cx + 16 + strike, bodyY - 23, PAL.goldBright, 5, 3);
  }

  private drawClassGear(
    s: CanvasRenderingContext2D,
    cx: number,
    bodyY: number,
    hx: number,
    hy: number,
    hr: number,
    u: CombatUnit,
  ): void {
    switch (u.kind) {
      case 'sapper': {
        px(s, hx - 3, hy - hr - 1, PAL.woodMid, 7, 3);
        px(s, hx + 3, hy - hr, PAL.tallowBright, 2, 2);
        pLine(s, cx - 2, bodyY - 2, cx + 6, bodyY - 8, PAL.woodLight, 1);
        px(s, cx + 4, bodyY - 9, PAL.ironLight, 4, 2);
        if (u.carryOre > 2) {
          px(s, cx - 5, bodyY - 5, PAL.woodDark, 6, 4);
          px(s, cx - 4, bodyY - 6, PAL.amberLight, 4, 2);
          px(s, cx - 3, bodyY - 6, PAL.amberGlint, 2, 1);
        }
        break;
      }
      case 'guard': {
        px(s, hx - 4, hy - hr - 1, PAL.ironMid, 9, 3);
        px(s, hx - 3, hy - hr - 2, PAL.ironLight, 6, 1);
        px(s, cx + 7, bodyY - 4, PAL.ironDark, 4, 11);
        px(s, cx + 8, bodyY - 3, PAL.ironLight, 2, 9);
        px(s, cx + 8, bodyY, PAL.bloodMid, 2, 2);
        pLine(s, cx + 6, bodyY + 4, cx + 10, bodyY - 12, PAL.woodLight, 1);
        px(s, cx + 9, bodyY - 13, PAL.ironLight, 4, 3);
        break;
      }
      case 'crossbow': {
        px(s, hx - 4, hy - hr - 1, PAL.slateDark, 8, 3);
        px(s, hx + 2, hy + 1, PAL.boneShadow, 4, 2);
        px(s, cx + 3, bodyY - 5, PAL.woodMid, 10, 2);
        px(s, cx + 11, bodyY - 7, PAL.ironLight, 2, 6);
        break;
      }
      case 'pegasus_lancer': {
        px(s, cx + 2, bodyY - 3, PAL.ironMid, 6, 5);
        pLine(s, cx - 2, bodyY - 2, cx + 16, bodyY + (u.state === 'diving' ? 6 : -1), PAL.ironLight, 1);
        px(s, cx + 15, bodyY + (u.state === 'diving' ? 5 : -2), PAL.parchment, 2, 2);
        break;
      }
      case 'medic': {
        px(s, cx - 4, bodyY - 3, PAL.parchment, 7, 5);
        px(s, cx - 2, bodyY - 2, PAL.bloodFresh, 3, 1);
        px(s, cx - 1, bodyY - 3, PAL.bloodFresh, 1, 3);
        px(s, hx - 4, hy - hr - 1, PAL.slateMid, 7, 2);
        break;
      }
      case 'purifier': {
        px(s, cx - 6, bodyY - 3, PAL.slateDark, 12, 6);
        px(s, cx - 5, bodyY - 3, PAL.tallowMid, 10, 1);
        px(s, hx - 4, hy - hr - 1, PAL.abyss, 7, 3);
        break;
      }
      case 'hero_applejack': {
        // Dried-crimson neckerchief, bandaged flank, weathered Stetson hat & orchard iron sledge-halberd!
        px(s, cx + 2, bodyY - 4, PAL.bloodDark, 8, 5);
        px(s, cx + 5, bodyY - 3, PAL.bloodMid, 4, 3);
        px(s, cx - 5, bodyY - 2, PAL.parchment, 5, 3); // Field bandage
        px(s, cx - 3, bodyY - 1, PAL.bloodMid, 2, 1);
        // Iconic wide Stetson hat with torn brim
        px(s, hx - 6, hy - hr - 1, PAL.woodDark, 15, 2);
        px(s, hx - 4, hy - hr - 4, PAL.woodMid, 10, 4);
        px(s, hx - 3, hy - hr - 3, PAL.woodLight, 7, 2);
        px(s, hx - 4, hy - hr - 2, PAL.rustDark, 10, 1);
        // Heavy iron-bound orchard pole-maul
        pLine(s, cx + 6, bodyY + 4, cx + 15, bodyY - 13, PAL.woodLight, 2);
        px(s, cx + 12, bodyY - 16, PAL.ironMid, 6, 5);
        px(s, cx + 14, bodyY - 15, PAL.ironLight, 3, 2);
        break;
      }
      case 'hero_dawn': {
        // Rainbow Dash: crimson tattered cloak, muted tricolor ash mane, cracked aviator goggles & sky-lance!
        pLine(s, cx + 2, bodyY - 3, cx - 12, bodyY + 3, PAL.bloodDark, 3);
        px(s, cx - 4, bodyY - 4, PAL.parchment, 5, 3); // Wing bandage
        px(s, hx - 4, hy - hr - 2, PAL.bloodFresh, 4, 2);
        px(s, hx, hy - hr - 3, PAL.tallowBright, 3, 2);
        px(s, hx + 2, hy - hr - 1, PAL.ironLight, 5, 2); // Cracked goggles
        px(s, hx + 4, hy - hr - 1, PAL.tallowPale, 2, 1);
        pLine(s, cx + 3, bodyY, cx + 20, bodyY - 4, PAL.parchment, 2);
        px(s, cx + 19, bodyY - 5, PAL.ironLight, 3, 2);
        break;
      }
      case 'hero_crown': {
        // Zecora: weathered hemp shaman cloak, heavy brass neck rings & smoking alchemical incense staff!
        px(s, cx - 8, bodyY - 4, PAL.woodDark, 15, 7);
        px(s, cx - 7, bodyY - 4, PAL.woodMid, 12, 2);
        px(s, cx + 5, bodyY - 5, PAL.goldMid, 4, 5); // Brass neck rings
        px(s, cx + 5, bodyY - 4, PAL.goldBright, 4, 1);
        px(s, hx - 4, hy - hr - 3, PAL.woodMid, 8, 4); // Shaman hood
        px(s, hx - 2, hy - hr - 5, PAL.parchment, 3, 2); // Striped mohawk tuft
        const sw = Math.round(Math.sin(u.animTime * 5) * 2);
        pLine(s, cx + 8, bodyY + 4, cx + 14, bodyY - 14, PAL.woodLight, 2);
        px(s, cx + 13, bodyY - 15 + sw, PAL.goldBright, 4, 4);
        px(s, cx + 14, bodyY - 17 + sw, PAL.tallowPale, 2, 2);
        break;
      }
      // === CANTERLOT ELITE REMNANTS (Gilded Plague Masks, Marble Plate, Royal Crimson Cloaks!) ===
      case 'solar_halberdier': {
        pLine(s, cx + 1, bodyY - 3, cx - 11, bodyY + 2, PAL.royalCrimson, 3);
        px(s, cx - 2, bodyY - 4, PAL.goldMid, 10, 6);
        px(s, cx + 1, bodyY - 3, PAL.marbleLight, 5, 3);
        px(s, hx - 4, hy - hr - 2, PAL.goldMid, 9, 4);
        px(s, hx + hr - 1, hy - 1, PAL.goldBright, 5, 3);
        px(s, hx + hr + 3, hy + 1, PAL.goldPale, 2, 2);
        px(s, hx - 3, hy - hr - 5, PAL.royalCrimsonLight, 4, 3);
        pLine(s, cx + 7, bodyY + 5, cx + 13, bodyY - 15, PAL.goldDeep, 2);
        px(s, cx + 11, bodyY - 18, PAL.goldBright, 5, 6);
        px(s, cx + 12, bodyY - 19, PAL.goldPale, 2, 3);
        break;
      }
      case 'vault_marksman': {
        px(s, cx - 6, bodyY - 4, PAL.royalCrimson, 12, 6);
        px(s, cx - 4, bodyY - 4, PAL.goldMid, 8, 2);
        px(s, hx - 4, hy - hr - 2, PAL.royalCrimson, 8, 4);
        px(s, hx + hr - 1, hy - 1, PAL.goldBright, 6, 3);
        px(s, hx + hr + 4, hy + 1, PAL.goldPale, 2, 1);
        px(s, cx + 3, bodyY - 5, PAL.goldDeep, 12, 3);
        px(s, cx + 12, bodyY - 8, PAL.goldBright, 2, 8);
        px(s, cx + 14, bodyY - 5, PAL.goldPale, 3, 2);
        break;
      }
      case 'royal_seraph': {
        pLine(s, cx + 1, bodyY - 3, cx - 10, bodyY + 2, PAL.royalCrimson, 2);
        px(s, cx + 1, bodyY - 4, PAL.goldBright, 7, 5);
        px(s, hx - 3, hy - hr - 2, PAL.goldBright, 8, 3);
        px(s, hx + hr - 1, hy - 1, PAL.goldPale, 5, 2);
        pLine(s, cx - 2, bodyY - 2, cx + 18, bodyY + (u.state === 'diving' ? 6 : -2), PAL.goldBright, 2);
        px(s, cx + 17, bodyY + (u.state === 'diving' ? 5 : -3), PAL.goldPale, 3, 2);
        break;
      }
      case 'reliquary_keeper': {
        px(s, cx - 7, bodyY - 4, PAL.royalCrimson, 14, 8);
        px(s, cx - 6, bodyY - 4, PAL.goldBright, 12, 2);
        px(s, hx - 4, hy - hr - 3, PAL.marbleLight, 8, 4);
        px(s, hx + hr - 1, hy - 1, PAL.goldBright, 5, 3);
        const censerY = bodyY - 1 + Math.round(Math.sin(u.animTime * 5) * 2);
        pLine(s, cx + 7, bodyY - 5, cx + 12, censerY, PAL.goldMid, 1);
        px(s, cx + 10, censerY, PAL.goldBright, 4, 4);
        px(s, cx + 11, censerY + 1, PAL.goldPale, 2, 2);
        break;
      }
      case 'hero_shining': {
        // Shining Armor: imperial crimson captain cape, tall plumed broken helm, tower kite shield & halberd!
        pLine(s, cx + 2, bodyY - 4, cx - 13, bodyY + 3, PAL.royalCrimson, 4);
        px(s, cx - 2, bodyY - 5, PAL.goldMid, 11, 7);
        px(s, cx + 8, bodyY - 6, PAL.goldBright, 5, 14); // Heavy Royal Kite Shield
        px(s, cx + 9, bodyY - 4, PAL.royalCrimsonLight, 3, 9);
        px(s, cx + 10, bodyY - 1, PAL.goldPale, 1, 3);
        px(s, hx - 4, hy - hr - 3, PAL.goldBright, 9, 4); // Shattered captain helm
        px(s, hx - 5, hy - hr - 6, PAL.royalCrimsonLight, 7, 3); // Crimson crest
        pLine(s, cx + 7, bodyY + 5, cx + 15, bodyY - 18, PAL.goldDeep, 2);
        px(s, cx + 13, bodyY - 21, PAL.goldPale, 4, 6);
        break;
      }
      case 'hero_cadance': {
        // Princess Cadance: mourning burgundy mantle, tilted gold diadem, half-raised gilded plague veil & reliquary staff!
        pLine(s, cx + 2, bodyY - 4, cx - 13, bodyY + 4, PAL.royalCrimson, 4);
        px(s, cx - 5, bodyY - 4, PAL.goldMid, 11, 6);
        px(s, cx - 3, bodyY - 3, PAL.goldPale, 7, 2);
        px(s, hx - 3, hy - hr - 4, PAL.goldBright, 7, 3); // Diadem
        px(s, hx - 1, hy - hr - 5, PAL.royalCrimsonLight, 2, 2);
        px(s, hx + hr - 2, hy, PAL.goldMid, 5, 3); // Half-lifted gilded plague veil
        pLine(s, cx + 7, bodyY + 4, cx + 15, bodyY - 16, PAL.goldMid, 2);
        pEllipse(s, cx + 15, bodyY - 17, 3, 3, PAL.goldBright);
        px(s, cx + 14, bodyY - 18, PAL.goldPale, 2, 2);
        break;
      }
      case 'hero_twilight': {
        // Twilight Sparkle: dark-indigo scholar mantle with burgundy stripe, floating chained grimoire & arcane gold focus!
        pLine(s, cx + 2, bodyY - 4, cx - 13, bodyY + 4, '#1b1826', 4);
        px(s, cx - 6, bodyY - 4, PAL.ironDark, 12, 7);
        px(s, cx - 5, bodyY - 4, PAL.goldMid, 10, 2);
        px(s, hx - 3, hy - hr - 2, PAL.royalCrimsonLight, 4, 2); // Burgundy mane streak
        px(s, hx - 2, hy - hr - 4, PAL.goldBright, 5, 2);
        // Floating chained archivist grimoire hovering behind/beside shoulder!
        const bob = Math.round(Math.sin(u.animTime * 4.5) * 2);
        px(s, cx + 12, bodyY - 12 + bob, PAL.woodDark, 6, 7);
        px(s, cx + 13, bodyY - 11 + bob, PAL.parchment, 4, 5);
        px(s, cx + 14, bodyY - 10 + bob, PAL.goldBright, 2, 2);
        break;
      }
      case 'spire_commander': {
        // Princess Luna: obsidian nocturnal cloak, silver-pewter crescent crown, lunar half-mask & crescent halberd!
        pLine(s, cx + 3, bodyY - 4, cx - 15, bodyY + 4, PAL.abyss, 4);
        pLine(s, cx + 1, bodyY - 4, cx - 13, bodyY + 2, PAL.ironLight, 1);
        px(s, cx - 4, bodyY - 5, PAL.ironDark, 12, 7);
        px(s, cx - 2, bodyY - 4, PAL.ironLight, 8, 2);
        // Crescent lunar diadem + pewter half-mask
        px(s, hx - 4, hy - hr - 3, PAL.ironMid, 9, 3);
        px(s, hx - 1, hy - hr - 6, PAL.bone, 3, 4);
        px(s, hx, hy - hr - 6, PAL.abyss, 2, 3);
        px(s, hx + hr - 1, hy, PAL.ironMid, 5, 3);
        // Towering silver-gold Lunar Crescent Halberd
        pLine(s, cx + 5, bodyY + 2, cx + 22, bodyY - 9, PAL.ironLight, 2);
        px(s, cx + 20, bodyY - 12, PAL.bone, 4, 6);
        px(s, cx + 22, bodyY - 11, PAL.abyss, 2, 4);
        break;
      }
      case 'erratic': {
        px(s, cx + 1, bodyY - 5, PAL.bloodMid, 3, 3);
        px(s, cx + 2, bodyY - 5, PAL.bileLight, 2, 1);
        break;
      }
      case 'spore_weaver': {
        pEllipse(s, cx - 1, bodyY - 6, 6, 3, PAL.bileDark);
        px(s, cx - 4, bodyY - 8, PAL.bileLight, 6, 2);
        px(s, cx - 2, bodyY - 7, PAL.sporePale, 2, 1);
        px(s, cx + 2, bodyY - 7, PAL.bloodFresh, 2, 1);
        break;
      }
      case 'apex_moth': {
        // Fluttershy (Madre de la Polilla): huge eyespot fungal moth mantle, wilted rose hair & feathered antennae!
        pLine(s, cx - 5, bodyY - 2, cx - 19, bodyY + 4, PAL.bileMid, 3);
        px(s, cx - 16, bodyY + 1, PAL.sporePale, 4, 3);
        px(s, cx - 15, bodyY + 2, PAL.abyss, 2, 1); // Moth eyespot
        px(s, hx - 4, hy - hr, PAL.coatRoseDark, 5, 8); // Wilted matted hair curtain
        pLine(s, hx - 2, hy - hr - 1, hx - 6, hy - hr - 7, PAL.bileLight, 2);
        pLine(s, hx + 2, hy - hr - 1, hx + 6, hy - hr - 7, PAL.bileLight, 2);
        px(s, hx - 7, hy - hr - 7, PAL.sporePale, 2, 1);
        px(s, hx + 5, hy - hr - 7, PAL.sporePale, 2, 1);
        break;
      }
      case 'apex_pinkie': {
        // Pinkie Pie (Heraldo de la Histeria): flat jagged stringy dried-crimson mane & torn blood-splattered grin!
        px(s, cx - 6, bodyY - 4, PAL.bloodDry, 12, 4);
        px(s, cx - 3, bodyY - 2, PAL.bloodFresh, 6, 2);
        // Jagged deflated hair strands hanging across forehead & neck
        px(s, hx - 5, hy - hr - 2, PAL.royalCrimson, 8, 3);
        px(s, hx - 4, hy - hr + 1, PAL.royalCrimsonLight, 3, 7);
        px(s, hx - 1, hy - hr - 1, PAL.bloodDark, 3, 4);
        // Grotesque stretched blood smile
        px(s, hx + 1, hy + 1, PAL.bloodBright, 6, 2);
        px(s, hx + 2, hy + 1, PAL.bone, 1, 1);
        px(s, hx + 4, hy + 1, PAL.bone, 1, 1);
        break;
      }
      default:
        break;
    }
  }

  /**
   * Grotesquely swollen Stage IV Hinchado Reventador with pulsing pustules.
   */
  private drawBloaterPony(
    s: CanvasRenderingContext2D,
    cx: number,
    footY: number,
    swing: number,
    frame: number,
    u: CombatUnit,
  ): void {
    const pulse = Math.round(Math.sin(u.animTime * 6) * 1.2);
    const bodyY = footY - 13;

    // Thick dragging legs
    pLine(s, cx - 7, bodyY + 4, cx - 8 + Math.round(swing * 3), footY, u.coatDark, 3);
    pLine(s, cx + 6, bodyY + 4, cx + 7 - Math.round(swing * 3), footY, u.coatDark, 3);

    // Huge bloated asymmetrical torso
    pEllipse(s, cx - 1, bodyY, 12 + pulse, 8 + pulse, u.coatColor);
    pEllipse(s, cx - 2, bodyY - 2, 9, 6, PAL.fleshDark);

    // Pulsing sickly yellow-crimson rupture blisters!
    pEllipse(s, cx - 5, bodyY - 5, 4, 3, PAL.bileMid);
    px(s, cx - 6, bodyY - 6, PAL.sporePale, 2, 2);
    pEllipse(s, cx + 3, bodyY - 4, 4, 4, PAL.bloodMid);
    px(s, cx + 2, bodyY - 5, PAL.bloodBright, 2, 2);
    px(s, cx - 1, bodyY + 1, PAL.bileLight, 3, 2);

    // Small slumped head jutting forward
    pEllipse(s, cx + 11, bodyY - 2, 4, 4, u.coatColor);
    px(s, cx + 13, bodyY, PAL.bloodDry, 4, 3);
    px(s, cx + 12, bodyY - 3, PAL.bloodBright, 2, 1);
    void frame;
  }

  /**
   * Rarity — Tejedora de Cristal Corrupto (Stage V Apex Boss):
   * Cracked porcelain-ivory horror draped in tattered plum velvet, erupting with
   * jagged burgundy-ruby crystal spires from her split ribcage and shattered horn!
   */
  private drawChimeraBoss(
    s: CanvasRenderingContext2D,
    cx: number,
    footY: number,
    frame: number,
    u: CombatUnit,
  ): void {
    const sway = Math.sin(u.animTime * 4) * 2;
    const pulse = Math.round(Math.sin(u.animTime * 7) * 1.5);
    const bodyY = footY - 24;

    // Writhing crystalline-bone couture tendrils trailing behind
    for (let t = -1; t <= 1; t++) {
      const tx = cx - 16 - t * 4;
      const ty = bodyY + t * 6 + Math.round(Math.sin(u.animTime * 5 + t * 2) * 4);
      pLine(s, cx - 8, bodyY, tx, ty, t === 0 ? PAL.coatPlumDark : PAL.royalCrimson, 3);
      px(s, tx, ty, PAL.bloodBright, 2, 2);
    }

    // 4 heavy cracked-porcelain legs stained in coagulated crimson
    const s1 = Math.round(Math.sin(frame) * 4);
    pLine(s, cx - 11, bodyY + 6, cx - 14 + s1, footY, PAL.fleshDark, 4);
    pLine(s, cx - 4, bodyY + 7, cx - 5 - s1, footY, PAL.boneShadow, 4);
    pLine(s, cx + 6, bodyY + 7, cx + 8 + s1, footY, PAL.coatIvory, 4);
    pLine(s, cx + 12, bodyY + 6, cx + 15 - s1, footY, PAL.fleshDark, 4);

    // Towering cracked porcelain torso split open by corrupted burgundy crystal heart & ribs!
    pEllipse(s, cx, bodyY, 17, 11, PAL.coatIvoryDark);
    pEllipse(s, cx + 1, bodyY - 3, 14, 7, PAL.coatIvory);
    pEllipse(s, cx + 2, bodyY, 11, 7, PAL.bloodDry);
    // Pulsing corrupted ruby-crystal core inside open ribcage
    pEllipse(s, cx + 1, bodyY, 5 + pulse, 4 + pulse, PAL.royalCrimsonLight);
    px(s, cx, bodyY - 1, PAL.bloodBright, 3, 2);
    for (let r = -6; r <= 8; r += 4) {
      pLine(s, cx + r, bodyY - 7, cx + r + 1, bodyY + 5, PAL.bone, 2);
    }

    // Jagged corrupted crimson-burgundy crystal spires erupting from her back!
    pLine(s, cx - 5, bodyY - 7, cx - 16, bodyY - 22 + sway, PAL.royalCrimson, 4);
    pLine(s, cx - 5, bodyY - 7, cx - 15, bodyY - 21 + sway, PAL.bloodBright, 2);
    pLine(s, cx + 1, bodyY - 8, cx - 5, bodyY - 24 + sway, PAL.coatPlum, 3);
    pLine(s, cx + 1, bodyY - 8, cx - 4, bodyY - 23 + sway, PAL.royalCrimsonLight, 1);

    // Towering porcelain neck, ruined coiled dark-plum mane & fractured skull-muzzle
    const hx = cx + 15;
    const hy = bodyY - 14 + Math.round(sway * 0.6);
    pLine(s, cx + 8, bodyY - 5, hx, hy + 4, PAL.coatIvory, 6);
    pEllipse(s, hx, hy, 7, 6, PAL.coatIvory);
    pEllipse(s, hx - 5, hy - 2, 5, 4, PAL.coatPlumDark); // Ruined curled mane
    px(s, hx - 6, hy + 1, PAL.coatPlum, 4, 6);
    // Split jaw & bone fangs
    px(s, hx + 4, hy + 1, PAL.bloodDry, 8, 6);
    px(s, hx + 5, hy + 1, PAL.bone, 2, 2);
    px(s, hx + 9, hy + 1, PAL.bone, 2, 2);
    // Hollow socket with crystal glint
    px(s, hx + 1, hy - 3, PAL.abyss, 4, 3);
    px(s, hx + 3, hy - 2, PAL.bloodBright, 2, 1);
    // Giant jagged crystal-overgrown unicorn horn!
    pLine(s, hx + 3, hy - 5, hx + 13, hy - 16, PAL.bone, 3);
    pLine(s, hx + 7, hy - 9, hx + 14, hy - 15, PAL.royalCrimsonLight, 2);
    px(s, hx + 11, hy - 15, PAL.bloodBright, 3, 3);
  }

  /**
   * Renders living background Sanctuary Civilian Ponies (eating, hauling crates, chatting, fleeing).
   */
  drawCivilian(
    dest: CanvasRenderingContext2D,
    civ: CivilianPony,
    screenX: number,
    groundY: number,
  ): void {
    if (civ.sheltered || civ.state === 'dead') return;
    const sw = 38;
    const sh = 34;
    const s = this.sctx;
    s.clearRect(0, 0, this.scratch.width, this.scratch.height);

    const cx = 19;
    const footY = 30;
    const moving =
      civ.state === 'hauling_crates' ||
      civ.state === 'fleeing_to_bunker' ||
      civ.state === 'emerging' ||
      civ.state === 'patrol_worry';
    const spd = civ.state === 'fleeing_to_bunker' ? 14 : 7;
    const swing = moving ? Math.sin(civ.animTime * spd) : 0;
    const eating = civ.state === 'eating';
    const bodyY = footY - 10;

    // Ground shadow
    dest.fillStyle = 'rgba(11, 8, 9, 0.35)';
    dest.fillRect(Math.round(screenX - 7), Math.round(groundY - 2), 14, 3);

    // Tail
    pLine(s, cx - 6, bodyY, cx - 10, bodyY + 4, civ.maneColor, 2);
    // Legs
    pLine(s, cx - 5, bodyY + 2, cx - 5 - Math.round(swing * 4), footY, civ.coatDark, 2);
    pLine(s, cx + 4, bodyY + 2, cx + 4 + Math.round(swing * 4), footY, civ.coatDark, 2);
    // Body
    pEllipse(s, cx, bodyY, 7, 4, civ.coatColor);
    // Near legs
    pLine(s, cx - 4, bodyY + 2, cx - 4 + Math.round(swing * 4), footY, civ.coatColor, 2);
    pLine(s, cx + 5, bodyY + 2, cx + 5 - Math.round(swing * 4), footY, civ.coatColor, 2);

    // Cozy civilian scarf
    px(s, cx + 4, bodyY - 2, PAL.rustMid, 4, 3);

    // Neck & Head (lowered when eating at mess table!)
    const hx = cx + (eating ? 9 : 7);
    const hy = bodyY - (eating ? 0 : 6) + (eating ? Math.round(Math.sin(civ.animTime * 5) * 1.5) : 0);
    pLine(s, cx + 5, bodyY - 1, hx, hy + 1, civ.coatColor, 3);
    pEllipse(s, hx, hy, 4, 3.5, civ.coatColor);
    px(s, hx + 3, hy, civ.coatColor, 3, 2);
    // Ear (pinned if fleeing!)
    if (civ.state === 'fleeing_to_bunker') {
      px(s, hx - 3, hy - 3, civ.coatColor, 3, 2);
    } else {
      px(s, hx - 1, hy - 6, civ.coatColor, 2, 3);
    }
    // Mane
    px(s, hx - 2, hy - 4, civ.maneColor, 4, 2);
    // Wide eyes (extra wide when panicking!)
    px(s, hx + 1, hy - 2, PAL.parchment, 2, 2);
    px(s, hx + 2, hy - 1, PAL.ink, 1, 1);

    // Unicorn horn / folded Pegasus wing
    if (civ.tribe === 'unicorn') {
      pLine(s, hx + 2, hy - 3, hx + 5, hy - 7, PAL.bone, 1);
    } else if (civ.tribe === 'pegasus') {
      pEllipse(s, cx - 1, bodyY - 1, 4, 2, civ.coatDark);
    }

    // Wooden Storage Crate balanced on back when hauling crates!
    if (civ.carryingCrate) {
      px(s, cx - 5, bodyY - 10, PAL.woodMid, 10, 8);
      px(s, cx - 4, bodyY - 9, PAL.woodLight, 8, 6);
      pLine(s, cx - 4, bodyY - 9, cx + 3, bodyY - 4, PAL.woodDark, 1);
      px(s, cx - 5, bodyY - 10, PAL.woodDark, 10, 1);
    }

    applyInkOutline(this.scratch, [11, 8, 9, 255], sw, sh);
    dest.save();
    dest.translate(Math.round(screenX), Math.round(groundY - footY));
    if (civ.facing < 0) dest.scale(-1, 1);
    dest.drawImage(this.scratch, 0, 0, sw, sh, -cx, 0, sw, sh);
    dest.restore();
  }

  /**
   * Renders Neutral Desert Fauna: Ash Beetles, Amber Scorpions, and Carrion Vultures.
   */
  drawFauna(
    dest: CanvasRenderingContext2D,
    f: DesertFauna,
    screenX: number,
    groundY: number,
  ): void {
    const sw = 42;
    const sh = 32;
    const s = this.sctx;
    s.clearRect(0, 0, this.scratch.width, this.scratch.height);
    const cx = 21;
    const by = 27;

    // Ground shadow scales softly with altitude for soaring vultures
    const shadowHalfW = f.kind === 'carrion_vulture' ? Math.max(4, Math.round(9 - f.altitude * 0.045)) : 6;
    dest.fillStyle = f.altitude > 20 ? 'rgba(11, 8, 9, 0.22)' : 'rgba(11, 8, 9, 0.36)';
    dest.fillRect(Math.round(screenX - shadowHalfW), Math.round(groundY - 2), shadowHalfW * 2, 3);

    const moving = Math.abs(f.vx) > 2;

    if (f.kind === 'ash_beetle') {
      const leg = moving ? Math.round(Math.sin(f.animTime * 16)) : 0;
      const antTwitch = !moving && Math.sin(f.animTime * 5 + f.id) > 0.65 ? 1 : 0;
      // 6 crisp legs (only scuttle when actually walking!)
      px(s, cx - 5 + leg, by - 1, PAL.ink, 2, 2);
      px(s, cx - 1 - leg, by - 1, PAL.ink, 2, 2);
      px(s, cx + 3 + leg, by - 1, PAL.ink, 2, 2);
      // Domed ash-carapace with subtle dust ridge & head
      pEllipse(s, cx, by - 3, 5, 3, PAL.slateDark);
      px(s, cx - 3, by - 5, PAL.sandMid, 5, 2);
      px(s, cx - 1, by - 6, PAL.boneShadow, 2, 1);
      px(s, cx + 4, by - 3, PAL.abyss, 2, 2);
      // Tiny foraging antennae
      px(s, cx + 6, by - 4 - antTwitch, PAL.sandDark, 2, 1);
      px(s, cx + 6, by - 2, PAL.sandDark, 1, 1);
    } else if (f.kind === 'amber_scorpion') {
      const leg = moving ? Math.round(Math.sin(f.animTime * 12)) : 0;
      const tailSway = Math.round(Math.sin(f.animTime * (f.state === 'attacking' ? 10 : 2.1) + f.id));
      const strike = f.state === 'attacking' && f.attackTimer > 0.95 ? 2 : 0;
      // Articulated legs (still when basking!)
      px(s, cx - 4 + leg, by - 1, PAL.sandAbyss, 2, 2);
      px(s, cx - 1 - leg, by - 1, PAL.sandAbyss, 2, 2);
      px(s, cx + 2 + leg, by - 1, PAL.sandAbyss, 2, 2);
      // Segmented dark-amber thorax
      pEllipse(s, cx, by - 3, 6, 3, PAL.amberDark);
      px(s, cx - 4, by - 5, PAL.amberMid, 7, 2);
      px(s, cx - 2, by - 5, PAL.amberLight, 2, 1);
      // Curved arched segmented stinger tail with glowing amber barb
      pLine(s, cx - 5, by - 4, cx - 9, by - 9 + tailSway, PAL.amberDark, 2);
      pLine(s, cx - 9, by - 9 + tailSway, cx - 4 + strike, by - 12 + tailSway, PAL.amberMid, 2);
      px(s, cx - 2 + strike, by - 12 + tailSway, PAL.amberLight, 2, 2);
      px(s, cx + strike, by - 12 + tailSway, PAL.amberGlint, 1, 1);
      // Expressive front pincers (snap open wider when defending!)
      const pincerOpen = f.state === 'attacking' ? 1 : 0;
      pLine(s, cx + 5, by - 4, cx + 9 + strike, by - 6 - pincerOpen, PAL.amberMid, 2);
      pLine(s, cx + 5, by - 2, cx + 9 + strike, by - 1 + pincerOpen, PAL.amberDark, 2);
      px(s, cx + 9 + strike, by - 6 - pincerOpen, PAL.amberLight, 2, 1);
      px(s, cx + 9 + strike, by - 1 + pincerOpen, PAL.amberLight, 2, 1);
    } else {
      // Carrion Vulture — multi-phase gothic bird animation (glide / thermal flap / stoop / grounded peck!)
      if (f.altitude > 5) {
        const isClimbing = f.state === 'fleeing' || f.altitude < 48;
        const isStooping = f.state === 'scavenging' && f.altitude < 55;
        // Real vultures soar wide ~70% of the time, punctuated by slow heavy wingbeats!
        const soarCycle = (f.animTime * 0.55 + f.id * 0.7) % 1;
        const activeFlap = isClimbing || soarCycle < 0.34;
        const flapPhase = isClimbing
          ? f.animTime * 11.5 + f.id
          : soarCycle * (Math.PI * 4 / 0.34); // exactly 2 smooth beats per cycle!
        const sinF = activeFlap ? Math.sin(flapPhase) : Math.sin(f.animTime * 2.2 + f.id) * 0.14;
        const cosF = activeFlap ? Math.cos(flapPhase) : 0;
        const bodyBob = activeFlap ? Math.round(-sinF * 1.4) : 0;
        const vy = by - 13 + bodyBob;

        // 1. Far wing (darker shadow plumage behind torso for genuine 3D depth)
        const glideLift = activeFlap ? 0 : 5;
        const farTipY = vy - Math.round(sinF * 8) - glideLift - (isStooping ? 3 : 2);
        const farMidY = vy - Math.round(sinF * 4) - Math.floor(glideLift * 0.5) - 2;
        pLine(s, cx - 2, vy - 1, cx - 8, farMidY, PAL.abyss, 3);
        pLine(s, cx - 8, farMidY, cx - 14, farTipY, PAL.shadow, 2);
        // Splayed far primary tip feathers
        px(s, cx - 16, farTipY - 1, PAL.slateDark, 2, 1);
        px(s, cx - 15, farTipY + 1, PAL.slateDark, 2, 1);

        // 2. Fanned gothic tail feathers
        pLine(s, cx - 4, vy + 1, cx - 10, vy + 2 - Math.round(sinF * 1), PAL.shadow, 3);
        px(s, cx - 12, vy + 1, PAL.slateDark, 2, 1);
        px(s, cx - 11, vy + 3, PAL.slateDark, 2, 1);

        // 3. Dark feathered body + pale ruffed vulture collar
        pEllipse(s, cx, vy, 6, 3, PAL.shadow);
        px(s, cx - 3, vy - 2, PAL.slateDark, 6, 2);
        px(s, cx + 4, vy - 2, PAL.boneShadow, 2, 3); // Neck ruff

        // 4. Bare hunched fleshy neck & hooked carrion beak
        px(s, cx + 6, vy - 2, PAL.fleshSick, 4, 2);
        px(s, cx + 9, vy - 2, PAL.bone, 3, 2);
        px(s, cx + 11, vy - 1, PAL.boneShadow, 1, 2); // Hook tip
        px(s, cx + 8, vy - 2, PAL.abyss, 1, 1); // Dark eye

        // 5. Dangling talons when landing/stooping
        if (isStooping) {
          px(s, cx, vy + 3, PAL.boneShadow, 1, 3);
          px(s, cx + 2, vy + 3, PAL.boneShadow, 1, 3);
        }

        // 6. Near wing (layered plumage, articulated wrist bend & feathered primaries!)
        const nearMidX = cx + (isStooping ? -3 : 1) + Math.round(cosF * 2);
        const nearMidY = vy - Math.round(sinF * 5) - Math.floor(glideLift * 0.5) - (isStooping ? 3 : 1);
        const nearTipX = cx + (isStooping ? -10 : -5) + Math.round(cosF * 3);
        const nearTipY = vy - Math.round(sinF * 10) - glideLift - (isStooping ? 5 : 2);
        pLine(s, cx + 1, vy - 1, nearMidX, nearMidY, PAL.slateDark, 3);
        pLine(s, nearMidX, nearMidY, nearTipX, nearTipY, PAL.slateMid, 3);
        pLine(s, nearMidX, nearMidY - 1, nearTipX, nearTipY - 1, PAL.slateLight, 1);
        // Splayed dark primary finger feathers at wingtip
        px(s, nearTipX - 2, nearTipY - 1, PAL.slateDark, 2, 1);
        px(s, nearTipX - 3, nearTipY + 1, PAL.shadow, 2, 1);
        px(s, nearTipX - 1, nearTipY + 2, PAL.slateDark, 2, 1);
      } else {
        // Grounded perched Carrion Vulture — rhythmic head-dip pecking animation!
        const peckPhase = (f.animTime * 1.9 + f.id) % 1;
        const pecking = f.state === 'scavenging' && peckPhase < 0.42;
        const dip = pecking ? Math.round(Math.sin((peckPhase / 0.42) * Math.PI) * 5) : 0;
        const bodyY = by - 7;

        // Perched scaly vulture legs & claws
        px(s, cx - 2, by - 4, PAL.boneShadow, 1, 4);
        px(s, cx + 1, by - 4, PAL.boneShadow, 1, 4);
        px(s, cx - 2, by - 1, PAL.boneShadow, 3, 1);
        px(s, cx + 1, by - 1, PAL.boneShadow, 3, 1);

        // Hunched dark torso & layered folded wings + tail
        pLine(s, cx - 4, bodyY + 1, cx - 10, bodyY + 4, PAL.abyss, 2);
        pEllipse(s, cx - 1, bodyY, 6, 4, PAL.shadow);
        pEllipse(s, cx - 2, bodyY, 5, 3, PAL.slateDark);
        px(s, cx - 5, bodyY - 1, PAL.slateMid, 5, 1);
        // Pale neck ruff
        px(s, cx + 3, bodyY - 2 + Math.floor(dip * 0.4), PAL.boneShadow, 3, 3);
        // Articulated bare neck dipping down into corpse when pecking!
        pLine(
          s,
          cx + 5,
          bodyY - 1 + Math.floor(dip * 0.4),
          cx + 8 + (dip > 2 ? 1 : 0),
          bodyY - 2 + dip,
          PAL.fleshSick,
          2,
        );
        // Hooked bone beak
        px(s, cx + 9 + (dip > 2 ? 1 : 0), bodyY - 2 + dip, PAL.bone, 3, 2);
        px(s, cx + 11 + (dip > 2 ? 1 : 0), bodyY - 1 + dip, PAL.boneShadow, 1, 2);
        px(s, cx + 8, bodyY - 2 + dip, PAL.abyss, 1, 1);
      }
    }

    if (f.hitFlash > 0) {
      s.globalCompositeOperation = 'source-atop';
      s.fillStyle = 'rgba(223, 210, 186, 0.55)';
      s.fillRect(0, 0, sw, sh);
      s.globalCompositeOperation = 'source-over';
    }

    applyInkOutline(this.scratch, [11, 8, 9, 255], sw, sh);
    dest.save();
    dest.translate(Math.round(screenX), Math.round(groundY - f.altitude - by));
    if (f.facing < 0) dest.scale(-1, 1);
    dest.drawImage(this.scratch, 0, 0, sw, sh, -cx, 0, sw, sh);
    dest.restore();
  }

  /**
   * Renders visceral Blasphemous / Carrion pixel-art corpses with crisp 1px ink outline:
   * - Asymmetrical seeded ground blood/bile pool (or soot/ash ring when incinerated)
   * - Collapsed anatomical equine silhouette: open crimson abdomen, protruding curved white ribs,
   *   spilling intestines/viscera, broken twisted neck & snout, splayed hooves, scavenging decay
   * - Bespoke variants for Pegasus wings, splintered Unicorn horns, hollowed ruptured Bloater,
   *   Coloso Chimera giant ribcage, and all 3 Desert Fauna species
   * - 3-phase repugnant mycelium/tendril reanimation & burning charred skeletons!
   */
  drawCorpse(
    dest: CanvasRenderingContext2D,
    c: Corpse,
    screenX: number,
    groundY: number,
    time: number,
  ): void {
    const isBoss =
      c.unitKind === 'apex_chimera' ||
      c.unitKind === 'apex_moth' ||
      c.unitKind === 'apex_pinkie' ||
      c.unitKind === 'hero_applejack' ||
      c.unitKind === 'hero_crown' ||
      c.unitKind === 'hero_dawn' ||
      c.unitKind === 'hero_shining' ||
      c.unitKind === 'hero_cadance' ||
      c.unitKind === 'hero_twilight' ||
      c.unitKind === 'spire_commander';
    const isBloater = c.unitKind === 'bloater';
    const isFauna = c.tribe === 'fauna';
    const isInf = c.faction === 'infected';

    // 1. Ground pool underneath corpse (ash/soot if incinerated; seeded jagged blood/bile puddle otherwise!)
    const sx = Math.round(screenX);
    const gy = Math.round(groundY);
    const seedA = (c.id * 37) % 7 - 3;
    const seedB = (c.id * 53) % 5 - 2;

    if (c.incinerated) {
      pEllipse(dest, sx, gy, isBoss ? 19 : 13, 4, PAL.abyss);
      pEllipse(dest, sx + seedA, gy + 1, isBoss ? 13 : 9, 3, PAL.slateDark);
    } else {
      const poolRx = isBoss ? 21 : isBloater ? 18 : isFauna ? 9 : 14;
      const mainPool = isInf ? PAL.bloodDry : PAL.bloodDark;
      const shinePool = isBloater ? PAL.bileMid : isInf ? PAL.bloodMid : PAL.bloodFresh;
      pEllipse(dest, sx, gy, poolRx, 4, mainPool);
      pEllipse(dest, sx + seedA, gy + 1, Math.round(poolRx * 0.65), 3, shinePool);
      // Satellite splatter drops
      px(dest, sx - poolRx - 2 + seedB, gy + 1, mainPool, 3, 2);
      px(dest, sx + poolRx - 1, gy - 1 + (seedA & 1), shinePool, 2, 2);
      if (isBloater || isInf) {
        px(dest, sx + seedB * 2, gy + 2, PAL.bileDark, 5, 2);
      }
    }

    const sw = isBoss || isBloater ? 54 : 42;
    const sh = isBoss || isBloater ? 34 : 28;
    const s = this.sctx;
    s.clearRect(0, 0, this.scratch.width, this.scratch.height);

    const cx = Math.floor(sw / 2);
    const by = sh - 4;
    const reanim = c.reanimateProgress;

    // 3-phase repugnant reanimation vertical lift & spasm shake!
    let liftY = 0;
    let twitchX = 0;
    if (!c.incinerated && reanim >= 15) {
      if (reanim >= 75) {
        liftY = 5;
        twitchX = Math.round(Math.sin(time * 34 + c.id) * 1.5);
      } else if (reanim >= 45) {
        liftY = 2;
        twitchX = Math.round(Math.sin(time * 24 + c.id));
      } else if (Math.sin(time * 12 + c.id) > 0.78) {
        twitchX = 1;
      }
    }

    const bodyY = by - 5 - liftY;

    // Reanimation writhing tendrils anchoring levitating corpse to ground!
    if (!c.incinerated && reanim >= 45) {
      const tendrilCount = reanim >= 75 ? 4 : 2;
      for (let t = 0; t < tendrilCount; t++) {
        const tx = cx - 9 + t * 6;
        const sway = Math.round(Math.sin(time * 14 + t * 2 + c.id) * 2);
        pLine(s, tx, by, tx + sway, bodyY + 1, t % 2 === 0 ? PAL.bloodFresh : PAL.bileLight, 2);
      }
    }

    if (c.incinerated) {
      this.drawCharredSkeletonCorpse(s, cx, by, isBoss, time, c.id, c.burnedTimer);
    } else if (isFauna) {
      this.drawFaunaCorpse(s, cx, by, c);
    } else if (isBloater) {
      this.drawRupturedBloaterCorpse(s, cx, bodyY, by, c);
    } else if (c.unitKind === 'apex_chimera') {
      this.drawChimeraBossCorpse(s, cx, bodyY, by);
    } else {
      this.drawEquineGoreCorpse(s, cx, bodyY, by, c, isBoss, reanim);
    }

    // Reanimation phase 1-3 surface hyphae & waking crimson eye!
    if (!c.incinerated && reanim >= 15) {
      px(s, cx - 5, bodyY - 2, PAL.bileLight, 4, 1);
      px(s, cx + 1, bodyY, PAL.bloodBright, 3, 2);
      if (reanim >= 45) {
        pLine(s, cx - 2, bodyY - 1, cx - 4, bodyY - 6, PAL.bloodFresh, 2);
        pLine(s, cx + 2, bodyY - 1, cx + 5, bodyY - 7, PAL.bileLight, 1);
      }
    }

    applyInkOutline(this.scratch, [11, 8, 9, 255], sw, sh);
    dest.save();
    dest.translate(sx + twitchX, gy - by);
    if (c.facing < 0) dest.scale(-1, 1);
    dest.drawImage(this.scratch, 0, 0, sw, sh, -cx, 0, sw, sh);
    dest.restore();
  }

  private drawEquineGoreCorpse(
    s: CanvasRenderingContext2D,
    cx: number,
    bodyY: number,
    by: number,
    c: Corpse,
    isHero: boolean,
    reanim: number,
  ): void {
    const bioPct = c.biomassRemaining / Math.max(1, c.maxBiomass);
    const sc = isHero ? 1.25 : 1.0;
    const coat = c.coatColor;
    const dark = c.coatDark;

    // 1. Splayed crooked back legs & hooves
    pLine(s, cx - Math.round(7 * sc), bodyY + 1, cx - Math.round(13 * sc), by, dark, 2);
    px(s, cx - Math.round(14 * sc), by - 1, PAL.ink, 2, 2);
    pLine(s, cx - Math.round(5 * sc), bodyY + 2, cx - Math.round(10 * sc), by + 1, coat, 2);

    // 2. Matted bloody tail sprawling behind
    pLine(s, cx - Math.round(8 * sc), bodyY, cx - Math.round(14 * sc), bodyY - 2, c.maneColor, 2);
    px(s, cx - Math.round(12 * sc), bodyY - 1, PAL.bloodDark, 3, 2);

    // 3. Collapsed equine torso (degrades into exposed bloody skeleton as scavenged!)
    if (bioPct > 0.3) {
      pEllipse(s, cx - 1, bodyY, Math.round(9 * sc), Math.round(4.2 * sc), coat);
      px(s, cx - Math.round(7 * sc), bodyY + 2, dark, Math.round(13 * sc), 2);
    } else {
      // Heavily scavenged carcass -> bloody spine & shreds of hide
      pLine(s, cx - 9, bodyY, cx + 7, bodyY, PAL.boneShadow, 2);
      px(s, cx - 6, bodyY - 1, PAL.bloodDark, 10, 3);
    }

    // 4. Split open abdominal gore cavity + protruding curved white ribs + spilling intestines!
    pEllipse(s, cx, bodyY, Math.round(6 * sc), Math.round(3.2 * sc), PAL.bloodDry);
    px(s, cx - 4, bodyY - 1, PAL.bloodDark, 8, 3);
    // 4 jagged protruding curved white bone ribs!
    const ribSpan = bioPct > 0.65 ? 3 : 4;
    for (let r = 0; r < ribSpan; r++) {
      const rx = cx - 4 + r * 3;
      pLine(s, rx, bodyY + 2, rx + 1, bodyY - 4, PAL.boneShadow, 1);
      px(s, rx + 1, bodyY - 4, PAL.bone, 1, 2);
    }
    // Spilling pale-crimson intestines / viscera pooling beneath torn belly!
    if (bioPct > 0.25) {
      px(s, cx - 3, bodyY + 2, PAL.fleshMid, 6, 3);
      px(s, cx - 1, bodyY + 3, PAL.fleshPale, 4, 2);
      px(s, cx + 2, bodyY + 2, PAL.bloodBright, 3, 2);
      px(s, cx - 4, bodyY + 3, PAL.bloodFresh, 2, 2);
    }

    // 5. Bent front legs collapsed forward
    pLine(s, cx + Math.round(5 * sc), bodyY + 1, cx + Math.round(9 * sc), by, coat, 2);
    px(s, cx + Math.round(9 * sc), by - 1, c.unitKind === 'ripper' ? PAL.bone : PAL.ink, 2, 2);

    // 6. Broken twisted neck & collapsed equine head (3 distinct poses by variant!)
    const headDrop = c.variant === 0 ? 1 : c.variant === 1 ? -2 : 3;
    const hx = cx + Math.round(10 * sc) + (c.variant === 2 ? 2 : 0);
    const hy = bodyY + headDrop;
    // Torn arterial neck wound
    pLine(s, cx + Math.round(5 * sc), bodyY - 1, hx - 2, hy, c.variant === 2 ? PAL.bloodFresh : coat, 3);
    px(s, cx + Math.round(6 * sc), bodyY, PAL.bloodMid, 3, 2);

    // Equine skull/head & rounded muzzle lying in blood
    const headCol = bioPct > 0.3 ? coat : PAL.boneShadow;
    pEllipse(s, hx, hy, Math.round(3.8 * sc), Math.round(3.2 * sc), headCol);
    px(s, hx + 2, hy, headCol, 4, 2);
    // Slack bloody jaw & protruding pale tongue
    px(s, hx + 3, hy + 2, PAL.bloodDry, 3, 2);
    px(s, hx + 4, hy + 3, PAL.fleshPale, 2, 1);
    // Blood-soaked mane & limp ear
    px(s, hx - 3, hy - 3, c.maneColor, 5, 2);
    px(s, hx - 2, hy - 4, dark, 2, 2);
    // Hollow dead eye (or waking crimson/spore eye during reanimation!)
    px(s, hx + 1, hy - 1, PAL.abyss, 2, 2);
    if (reanim >= 45) {
      px(s, hx + 1, hy - 1, PAL.bloodBright, 1, 1);
    }

    // 7. Tribe-specific visceral details: broken Pegasus/Alicorn wing & splintered Unicorn/Alicorn horn!
    if (c.tribe === 'pegasus' || c.tribe === 'alicorn') {
      const inf = c.faction === 'infected';
      const wMain = inf ? PAL.fleshMid : PAL.boneShadow;
      const wTip = inf ? PAL.bileMid : PAL.parchment;
      pLine(s, cx - 1, bodyY - 2, cx - 8, bodyY - 9, wMain, 3);
      pLine(s, cx - 8, bodyY - 9, cx - 12, bodyY - 6, wTip, 2);
      px(s, cx - 5, bodyY - 5, PAL.bloodFresh, 2, 2);
      px(s, cx - 13, by - 1, wTip, 3, 1);
      px(s, cx - 10, by, PAL.bloodMid, 2, 1);
    }
    if (c.tribe === 'unicorn' || c.tribe === 'alicorn') {
      pLine(s, hx + 2, hy - 3, hx + 6, hy - 6, PAL.bone, 1);
      px(s, hx + 3, hy - 4, PAL.bloodFresh, 2, 2);
      if (c.faction === 'infected') {
        px(s, hx + 6, hy - 6, PAL.bileLight, 2, 1);
      }
    }

    // Fallen canonical hero relic beside body!
    if (c.unitKind === 'hero_applejack') {
      px(s, hx + 4, by - 3, PAL.woodMid, 7, 2); // Fallen Stetson hat
      px(s, hx + 5, by - 5, PAL.woodLight, 5, 2);
    } else if (c.unitKind === 'hero_crown') {
      px(s, hx + 6, by - 2, PAL.goldBright, 4, 2); // Brass censer
    } else if (c.unitKind === 'hero_dawn') {
      pLine(s, cx - 12, by - 1, cx + 14, by - 1, PAL.ironLight, 1);
    } else if (c.unitKind === 'spire_commander' || c.unitKind === 'hero_cadance' || c.unitKind === 'hero_twilight') {
      px(s, hx + 5, by - 3, c.unitKind === 'spire_commander' ? PAL.bone : PAL.goldBright, 5, 2); // Fallen diadem/crown
    }
  }

  private drawRupturedBloaterCorpse(
    s: CanvasRenderingContext2D,
    cx: number,
    bodyY: number,
    by: number,
    c: Corpse,
  ): void {
    // Hollowed-out exploded pustule carcass with outward torn flesh flaps & bile crater!
    pEllipse(s, cx, bodyY + 1, 14, 5, PAL.bloodDry);
    pEllipse(s, cx, bodyY, 11, 4, PAL.fleshDark);
    // Outward peeled skin flaps
    pLine(s, cx - 9, bodyY, cx - 14, bodyY - 6, c.coatColor, 3);
    pLine(s, cx + 8, bodyY, cx + 13, bodyY - 5, c.coatDark, 3);
    // Exposed cracked spine & ribs inside green-crimson bile crater
    pLine(s, cx - 8, bodyY, cx + 8, bodyY, PAL.boneShadow, 2);
    for (let r = -6; r <= 6; r += 3) {
      px(s, cx + r, bodyY - 3, PAL.bone, 1, 4);
    }
    px(s, cx - 5, bodyY + 1, PAL.bileLight, 4, 2);
    px(s, cx + 2, bodyY, PAL.bloodBright, 4, 2);
    px(s, cx - 1, bodyY + 2, PAL.sporePale, 3, 2);
    // Slumped detached head at right
    pEllipse(s, cx + 14, by - 3, 4, 3, c.coatColor);
    px(s, cx + 15, by - 2, PAL.bloodFresh, 3, 2);
  }

  private drawChimeraBossCorpse(
    s: CanvasRenderingContext2D,
    cx: number,
    bodyY: number,
    by: number,
  ): void {
    // Massive felled gothic abomination: giant ribcage mound, dead tendrils, cracked horned skull!
    pEllipse(s, cx - 2, bodyY, 18, 8, PAL.bloodDry);
    pEllipse(s, cx - 2, bodyY - 1, 14, 6, PAL.fleshDark);
    px(s, cx - 6, bodyY - 1, PAL.bloodMid, 10, 5);
    // Giant arched pale ribs
    for (let r = -10; r <= 8; r += 4) {
      pLine(s, cx + r, bodyY + 4, cx + r + 1, bodyY - 8, PAL.boneShadow, 2);
      px(s, cx + r + 1, bodyY - 8, PAL.bone, 2, 2);
    }
    // Spilled viscera & broken bone wing
    px(s, cx - 8, bodyY + 4, PAL.fleshPale, 12, 3);
    pLine(s, cx - 6, bodyY - 5, cx - 20, bodyY - 12, PAL.boneShadow, 3);
    // Cracked giant alicorn skull
    pEllipse(s, cx + 15, by - 5, 6, 5, PAL.boneShadow);
    px(s, cx + 16, by - 6, PAL.abyss, 3, 2);
    pLine(s, cx + 17, by - 9, cx + 23, by - 15, PAL.bone, 2);
    px(s, cx + 19, by - 11, PAL.bloodFresh, 2, 2);
  }

  private drawFaunaCorpse(
    s: CanvasRenderingContext2D,
    cx: number,
    by: number,
    c: Corpse,
  ): void {
    if (c.unitKind === 'ash_beetle') {
      // Overturned dark chitin shell, legs curled upward
      pEllipse(s, cx, by - 3, 5, 3, PAL.slateDark);
      px(s, cx - 3, by - 2, PAL.bileMid, 6, 2);
      px(s, cx - 4, by - 6, PAL.ink, 1, 3);
      px(s, cx, by - 7, PAL.ink, 1, 3);
      px(s, cx + 3, by - 6, PAL.ink, 1, 3);
    } else if (c.unitKind === 'amber_scorpion') {
      // Shattered amber carapace + detached broken stinger tail
      pEllipse(s, cx - 1, by - 3, 6, 3, PAL.amberDark);
      px(s, cx - 3, by - 4, PAL.amberMid, 5, 2);
      px(s, cx - 1, by - 3, PAL.bloodFresh, 3, 2);
      pLine(s, cx - 8, by - 2, cx - 12, by - 6, PAL.amberLight, 2);
      px(s, cx - 12, by - 7, PAL.amberGlint, 2, 2);
    } else {
      // Fallen carrion vulture with broken wing spread & bare bloody neck
      pEllipse(s, cx, by - 3, 5, 3, PAL.shadow);
      pLine(s, cx - 2, by - 4, cx - 10, by - 8, PAL.slateDark, 3);
      px(s, cx + 4, by - 3, PAL.fleshSick, 4, 2);
      px(s, cx + 8, by - 3, PAL.bone, 3, 2);
      px(s, cx, by - 2, PAL.bloodFresh, 3, 2);
    }
  }

  private drawCharredSkeletonCorpse(
    s: CanvasRenderingContext2D,
    cx: number,
    by: number,
    isBoss: boolean,
    time: number,
    id: number,
    burnedTimer: number,
  ): void {
    const r = isBoss ? 14 : 9;
    // Blackened charred carcass silhouette
    pEllipse(s, cx, by - 4, r, 4, PAL.abyss);
    // Exposed ash-white charred ribcage & equine skull!
    pLine(s, cx - r + 2, by - 4, cx + r - 3, by - 4, PAL.slateLight, 2);
    for (let x = -r + 4; x <= r - 5; x += 3) {
      px(s, cx + x, by - 7, PAL.boneShadow, 1, 5);
    }
    pEllipse(s, cx + r - 1, by - 4, 3, 3, PAL.ashLight);
    px(s, cx + r, by - 5, PAL.abyss, 2, 1);

    // Glowing orange-gold ember cracks along scorched bones
    const pulse = Math.floor(time * 8 + id) % 2;
    px(s, cx - 3, by - 4, pulse ? PAL.tallowBright : PAL.tallowMid, 4, 1);
    px(s, cx + 2, by - 5, PAL.tallowDeep, 3, 2);

    // Flickering multi-tongue pixel flames while actively burning
    if (burnedTimer > 0.2) {
      const f1 = Math.floor(time * 11 + id) % 3;
      const f2 = Math.floor(time * 9 + id * 3) % 3;
      px(s, cx - 5, by - 10 - f1, PAL.tallowDeep, 5, 6 + f1);
      px(s, cx - 4, by - 11 - (f1 % 2), PAL.tallowMid, 3, 6);
      px(s, cx - 3, by - 9, PAL.tallowBright, 2, 3);

      px(s, cx + 1, by - 9 - f2, PAL.tallowDeep, 5, 5 + f2);
      px(s, cx + 2, by - 10, PAL.tallowBright, 2, 5);
      px(s, cx + 2, by - 8, PAL.tallowPale, 1, 2);
    }
  }
}
