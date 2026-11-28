import { PAL } from '../core/palette';
import type { CivilianPony, CombatUnit, DesertFauna, PonyTribe, UnitKind } from '../core/types';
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
    const isApex = u.kind === 'apex_chimera' || u.kind === 'apex_moth' || u.kind === 'hero_crown' || u.kind === 'hero_dawn';
    const isHeavy = u.kind === 'bloater' || u.kind === 'ripper' || isApex;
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
    const shW = Math.round((isApex ? 28 : 16) * shadowScale);
    dest.fillRect(Math.round(screenX - shW / 2), Math.round(groundY - 2), shW, 4);

    if (u.kind === 'apex_chimera') {
      this.drawChimeraBoss(s, cx, footY, frame, u);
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
    const isHero = u.kind === 'hero_dawn' || u.kind === 'hero_crown' || u.kind === 'apex_moth';
    const scale = isHero ? 1.26 : u.kind === 'ripper' ? 1.15 : 1.0;

    // Special posture offsets for iconic infected "harmless" antics & combat animations!
    let headOffX = 0;
    let headOffY = 0;
    let bodyBob = Math.round(Math.abs(swing) * -1.4);
    if (u.state === 'wall_bonking') {
      // Lunges forehead forward into the stone wall, then recoils dazed!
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
    } else if (u.state === 'fighting' && u.attackTimer > 0.65) {
      headOffX = 3;
    }

    const coat = u.coatColor;
    const dark = u.coatDark;
    const mane = u.maneColor;

    const hipX = cx - Math.round(6 * scale);
    const shoulderX = cx + Math.round(5 * scale);
    const bodyY = footY - Math.round(12 * scale) + bodyBob;

    // === 1. BACK WING (if winged) ===
    if (u.tribe === 'pegasus') {
      this.drawWing(s, cx - 1, bodyY - 2, frame, u.altitude > 6, inf, isHero, true);
    }

    // === 2. TAIL (flowing MLP mane/tail silhouette) ===
    const tailSway = Math.round(Math.sin(u.animTime * 6 + u.animPhase) * 2);
    pLine(s, hipX - 3, bodyY, hipX - 8, bodyY + 3 + tailSway, mane, Math.round(2 * scale));
    pLine(s, hipX - 8, bodyY + 3 + tailSway, hipX - 10, bodyY + 8, dark, 2);

    // === 3. FAR-SIDE LEGS (darker shaded) ===
    const legH = Math.round(10 * scale);
    const farRearX = hipX + Math.round(-swing * 4);
    const farFrontX = shoulderX + Math.round(swing * 4);
    pLine(s, hipX - 1, bodyY + 2, farRearX, footY, dark, 2);
    pLine(s, shoulderX - 1, bodyY + 2, farFrontX, footY, dark, 2);

    // === 4. BARREL TORSO (curved equine chest & flank) ===
    pEllipse(s, cx, bodyY, Math.round(8 * scale), Math.round(4.4 * scale), coat);
    // Belly & back shading
    px(s, cx - Math.round(6 * scale), bodyY + Math.round(2 * scale), dark, Math.round(12 * scale), 2);
    // Exposed ribs on gaunt Stage IV Ripper / Howler!
    if (u.kind === 'ripper' || u.kind === 'howler') {
      px(s, cx - 4, bodyY - 1, PAL.bloodDark, 8, 4);
      px(s, cx - 3, bodyY - 1, PAL.bone, 1, 3);
      px(s, cx - 1, bodyY - 1, PAL.bone, 1, 3);
      px(s, cx + 1, bodyY - 1, PAL.bone, 1, 3);
      px(s, cx + 3, bodyY - 1, PAL.bone, 1, 3);
    }

    // Viral stage dark veins on healthy infected ponies!
    if (!inf && u.viralLoad >= 30) {
      px(s, cx - 2, bodyY - 1, PAL.bloodDark, 4, 1);
      px(s, cx + 1, bodyY, PAL.bileDark, 3, 2);
      if (u.viralLoad >= 65) {
        px(s, cx - 4, bodyY - 2, PAL.bloodMid, 2, 3);
        px(s, cx + 2, bodyY - 2, PAL.bloodFresh, 2, 2);
      }
    }

    // === 5. NEAR-SIDE LEGS (brighter with hooves) ===
    const nearRearX = hipX + Math.round(swing * 4.5);
    const nearFrontX = shoulderX + Math.round(-swing * 4.5);
    pLine(s, hipX, bodyY + 2, nearRearX, footY - 1, coat, 2);
    pLine(s, shoulderX, bodyY + 2, nearFrontX, footY - 1, coat, 2);
    // Hooves (or bone claws for Ripper!)
    const hoofCol = u.kind === 'ripper' ? PAL.bone : PAL.ink;
    px(s, nearRearX, footY - 1, hoofCol, 2, 2);
    px(s, nearFrontX, footY - 1, hoofCol, 2, 2);
    if (u.kind === 'ripper') {
      // Jagged bone blade forelimbs
      pLine(s, nearFrontX + 1, footY - 4, nearFrontX + 5, footY - 1, PAL.bone, 1);
      px(s, nearFrontX + 5, footY - 1, PAL.bloodFresh, 2, 1);
    }

    // === 6. NECK & HEAD (Classic curved MLP silhouette!) ===
    const neckTopX = shoulderX + Math.round(3 * scale) + headOffX;
    const neckTopY = bodyY - Math.round((u.kind === 'howler' ? 11 : 7) * scale) + headOffY;
    pLine(s, shoulderX + 1, bodyY - 1, neckTopX, neckTopY + 2, coat, Math.round(3.5 * scale));
    // Mane running down back of neck
    pLine(s, shoulderX - 1, bodyY - 2, neckTopX - 2, neckTopY, mane, 2);

    // Equine head & rounded muzzle
    const headR = Math.round(4.2 * scale);
    pEllipse(s, neckTopX + 1, neckTopY, headR, headR, coat);
    // Distinct MLP snout extending forward!
    px(s, neckTopX + headR - 1, neckTopY, coat, 4, 3);
    px(s, neckTopX + headR, neckTopY + 2, dark, 3, 1);

    // Infected gaping/unhinged bloody jaw!
    if (inf && (u.alerted || u.kind === 'ripper' || u.kind === 'howler' || u.state === 'clowning')) {
      px(s, neckTopX + headR - 1, neckTopY + 2, PAL.bloodDry, 5, 3);
      px(s, neckTopX + headR, neckTopY + 2, PAL.bone, 1, 1);
      px(s, neckTopX + headR + 2, neckTopY + 2, PAL.bone, 1, 1);
      px(s, neckTopX + headR + 1, neckTopY + 4, PAL.bloodFresh, 2, 2);
    }

    // Expressive pointed pony ear (pinned back if panicked/frenzy/infected predator!)
    const earPinned = u.state === 'panicking' || u.state === 'frenzy' || (inf && u.alerted);
    if (earPinned) {
      px(s, neckTopX - 3, neckTopY - headR, coat, 3, 2);
      px(s, neckTopX - 2, neckTopY - headR + 1, dark, 2, 1);
    } else {
      px(s, neckTopX - 1, neckTopY - headR - 3, coat, 2, 4);
      px(s, neckTopX, neckTopY - headR - 2, dark, 1, 2);
    }

    // Forelock mane tuft
    px(s, neckTopX - 2, neckTopY - headR, mane, 5, 2);
    px(s, neckTopX + 1, neckTopY - headR + 1, mane, 3, 1);

    // Large expressive MLP gothic eye!
    if (inf) {
      px(s, neckTopX + 2, neckTopY - 2, PAL.abyss, 3, 3);
      px(s, neckTopX + 3, neckTopY - 1, u.alerted ? PAL.bloodBright : PAL.sporePale, 1, 1);
      // Extra uncanny eye on Stage IV/V horrors
      if (u.kind === 'ripper' || u.kind === 'apex_moth') {
        px(s, neckTopX, neckTopY - 3, PAL.bloodBright, 1, 1);
      }
    } else {
      px(s, neckTopX + 2, neckTopY - 2, u.viralLoad >= 65 ? PAL.bloodMid : PAL.parchment, 2, 3);
      px(s, neckTopX + 3, neckTopY - 1, u.viralLoad >= 65 ? PAL.ink : PAL.shadow, 1, 2);
    }

    // === 7. UNICORN HORN ===
    if (u.tribe === 'unicorn') {
      if (inf) {
        // Jagged splintered bleeding bone-horn!
        pLine(s, neckTopX + 3, neckTopY - headR, neckTopX + 7, neckTopY - headR - 5, PAL.boneShadow, 2);
        px(s, neckTopX + 6, neckTopY - headR - 4, PAL.bloodFresh, 2, 2);
        px(s, neckTopX + 8, neckTopY - headR - 6, PAL.bileLight, 1, 2);
      } else {
        const hornCol = u.kind === 'hero_crown' || u.kind === 'purifier' ? PAL.tallowPale : PAL.bone;
        pLine(s, neckTopX + 3, neckTopY - headR, neckTopX + 7, neckTopY - headR - 5, hornCol, 1);
        if (u.kind === 'purifier' || u.kind === 'hero_crown') {
          // Warm tallow-gold gothic halo glint (NO neon)
          px(s, neckTopX + 7, neckTopY - headR - 6, PAL.tallowBright, 2, 2);
        }
      }
    }

    // === 8. CLASS-SPECIFIC GEAR, ARMOR & MUTATIONS ===
    this.drawClassGear(s, cx, bodyY, neckTopX, neckTopY, headR, u);

    // === 9. FRONT WING (if Pegasus) ===
    if (u.tribe === 'pegasus') {
      this.drawWing(s, cx + 1, bodyY - 1, frame, u.altitude > 6, inf, isHero, false);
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
  ): void {
    const flap = flying ? Math.sin((frame / 6) * Math.PI * 2) : 0;
    const len = isHero ? 15 : 10;
    const colMain = infected
      ? isBack
        ? PAL.fleshDark
        : PAL.fleshMid
      : isBack
        ? PAL.boneShadow
        : PAL.parchment;
    const colTip = infected ? PAL.bileMid : PAL.coatIvoryDark;

    if (!flying) {
      // Folded gothic feathered/tattered wing along flank
      pEllipse(s, wx - 4, wy, 5, 2, colMain);
      px(s, wx - 8, wy, colTip, 3, 2);
      return;
    }

    const tipX = wx - Math.round(len * 0.7);
    const tipY = wy - Math.round(flap * len * 0.85) - (isBack ? 4 : 2);
    pLine(s, wx, wy, tipX, tipY, colMain, isHero ? 3 : 2);
    pLine(s, wx - 2, wy + 1, tipX + 2, tipY + 3, colTip, 2);
    if (infected) {
      // Tattered shredded gaps + bone spine
      pLine(s, wx, wy, tipX, tipY, PAL.bone, 1);
      px(s, tipX, tipY + 2, PAL.bloodFresh, 2, 2);
    }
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
        // Leather mining helmet with tiny warm tallow lamp speck
        px(s, hx - 3, hy - hr - 1, PAL.woodMid, 7, 3);
        px(s, hx + 3, hy - hr, PAL.tallowBright, 2, 2);
        // Pickaxe strapped on flank
        pLine(s, cx - 2, bodyY - 2, cx + 6, bodyY - 8, PAL.woodLight, 1);
        px(s, cx + 4, bodyY - 9, PAL.ironLight, 4, 2);
        // Glowing Amber ore sack when carrying!
        if (u.carryOre > 2) {
          px(s, cx - 5, bodyY - 5, PAL.woodDark, 6, 4);
          px(s, cx - 4, bodyY - 6, PAL.amberLight, 4, 2);
          px(s, cx - 3, bodyY - 6, PAL.amberGlint, 2, 1);
        }
        break;
      }
      case 'guard': {
        // Iron gothic kettle helm
        px(s, hx - 4, hy - hr - 1, PAL.ironMid, 9, 3);
        px(s, hx - 3, hy - hr - 2, PAL.ironLight, 6, 1);
        // Heavy riveted kite shield in front of chest
        px(s, cx + 7, bodyY - 4, PAL.ironDark, 4, 11);
        px(s, cx + 8, bodyY - 3, PAL.ironLight, 2, 9);
        px(s, cx + 8, bodyY, PAL.bloodMid, 2, 2);
        // Upright halberd polearm
        pLine(s, cx + 6, bodyY + 4, cx + 10, bodyY - 12, PAL.woodLight, 1);
        px(s, cx + 9, bodyY - 13, PAL.ironLight, 4, 3);
        break;
      }
      case 'crossbow': {
        // Hooded quarantine cloak & muzzle cloth
        px(s, hx - 4, hy - hr - 1, PAL.slateDark, 8, 3);
        px(s, hx + 2, hy + 1, PAL.boneShadow, 4, 2);
        // Heavy crossbow mounted at shoulder
        px(s, cx + 3, bodyY - 5, PAL.woodMid, 10, 2);
        px(s, cx + 11, bodyY - 7, PAL.ironLight, 2, 6);
        break;
      }
      case 'pegasus_lancer': {
        // Steel chestplate + long cavalry lance!
        px(s, cx + 2, bodyY - 3, PAL.ironMid, 6, 5);
        pLine(s, cx - 2, bodyY - 2, cx + 16, bodyY + (u.state === 'diving' ? 6 : -1), PAL.ironLight, 1);
        px(s, cx + 15, bodyY + (u.state === 'diving' ? 5 : -2), PAL.parchment, 2, 2);
        break;
      }
      case 'medic': {
        // Quarantine satchel with dark crimson cross + hooded mantle
        px(s, cx - 4, bodyY - 3, PAL.parchment, 7, 5);
        px(s, cx - 2, bodyY - 2, PAL.bloodFresh, 3, 1);
        px(s, cx - 1, bodyY - 3, PAL.bloodFresh, 1, 3);
        px(s, hx - 4, hy - hr - 1, PAL.slateMid, 7, 2);
        break;
      }
      case 'purifier': {
        // Dark gothic robe + gilded collar + alchemical censer
        px(s, cx - 6, bodyY - 3, PAL.slateDark, 12, 6);
        px(s, cx - 5, bodyY - 3, PAL.tallowMid, 10, 1);
        px(s, hx - 4, hy - hr - 1, PAL.abyss, 7, 3);
        break;
      }
      case 'hero_dawn': {
        // Flowing crimson-slate war cloak + steel crest + wing glaive!
        pLine(s, cx + 2, bodyY - 3, cx - 12, bodyY + 3, PAL.bloodDark, 3);
        px(s, hx - 4, hy - hr - 2, PAL.ironLight, 8, 3);
        px(s, hx - 2, hy - hr - 4, PAL.tallowBright, 3, 2);
        pLine(s, cx + 3, bodyY, cx + 19, bodyY - 4, PAL.parchment, 2);
        break;
      }
      case 'hero_crown': {
        // Tarnished gold royal crown + sanctuary cloak + blazing golden orb!
        px(s, cx - 8, bodyY - 4, PAL.coatPlumDark, 16, 8);
        px(s, cx - 6, bodyY - 4, PAL.tallowMid, 12, 2);
        px(s, hx - 2, hy - hr - 4, PAL.tallowBright, 5, 3);
        px(s, hx - 1, hy - hr - 5, PAL.tallowPale, 1, 2);
        px(s, hx + 1, hy - hr - 5, PAL.tallowPale, 1, 2);
        break;
      }
      case 'erratic': {
        // Fungal pustules bursting on shoulder
        px(s, cx + 1, bodyY - 5, PAL.bloodMid, 3, 3);
        px(s, cx + 2, bodyY - 5, PAL.bileLight, 2, 1);
        break;
      }
      case 'spore_weaver': {
        // Bulbous fungal mushroom growth & spore sacs on back!
        pEllipse(s, cx - 1, bodyY - 6, 6, 3, PAL.bileDark);
        px(s, cx - 4, bodyY - 8, PAL.bileLight, 6, 2);
        px(s, cx - 2, bodyY - 7, PAL.sporePale, 2, 1);
        px(s, cx + 2, bodyY - 7, PAL.bloodFresh, 2, 1);
        break;
      }
      case 'apex_moth': {
        // Enormous fungal spore filaments trailing behind
        pLine(s, cx - 6, bodyY - 2, cx - 18, bodyY + 4, PAL.bileMid, 2);
        px(s, cx - 16, bodyY + 2, PAL.sporePale, 3, 2);
        px(s, hx - 2, hy - hr - 4, PAL.bileLight, 2, 4);
        px(s, hx + 2, hy - hr - 4, PAL.bileLight, 2, 4);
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
   * Patient Zero: Coloso Quimérico (Stage V Apex Boss) — towering gothic Carrion nightmare!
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

    // Writhing background Carrion flesh tendrils
    for (let t = -1; t <= 1; t++) {
      const tx = cx - 16 - t * 4;
      const ty = bodyY + t * 6 + Math.round(Math.sin(u.animTime * 5 + t * 2) * 4);
      pLine(s, cx - 8, bodyY, tx, ty, PAL.bloodDark, 3);
      px(s, tx, ty, PAL.bloodFresh, 2, 2);
    }

    // 4 heavy multi-jointed monstrous legs
    const s1 = Math.round(Math.sin(frame) * 4);
    pLine(s, cx - 11, bodyY + 6, cx - 14 + s1, footY, PAL.bloodDry, 4);
    pLine(s, cx - 4, bodyY + 7, cx - 5 - s1, footY, PAL.fleshDark, 4);
    pLine(s, cx + 6, bodyY + 7, cx + 8 + s1, footY, PAL.fleshDark, 4);
    pLine(s, cx + 12, bodyY + 6, cx + 15 - s1, footY, PAL.bloodDark, 4);

    // Massive hunched equine-chimera body with open exposed ribcage & beating crimson heart!
    pEllipse(s, cx, bodyY, 17, 11, PAL.fleshDark);
    pEllipse(s, cx + 2, bodyY - 2, 13, 8, PAL.bloodDry);
    // Beating crimson core inside ribs
    pEllipse(s, cx + 1, bodyY, 5 + pulse, 4 + pulse, PAL.bloodBright);
    // White calcified rib arches over heart
    for (let r = -6; r <= 8; r += 4) {
      pLine(s, cx + r, bodyY - 7, cx + r + 1, bodyY + 5, PAL.bone, 2);
    }

    // Shattered bone wings arching from back
    pLine(s, cx - 4, bodyY - 8, cx - 20, bodyY - 20 + sway, PAL.boneShadow, 3);
    pLine(s, cx - 20, bodyY - 20 + sway, cx - 12, bodyY - 6, PAL.bloodMid, 2);

    // Towering twisted neck & split alicorn skull-muzzle
    const hx = cx + 15;
    const hy = bodyY - 14 + Math.round(sway * 0.6);
    pLine(s, cx + 8, bodyY - 5, hx, hy + 4, PAL.fleshMid, 6);
    pEllipse(s, hx, hy, 7, 6, PAL.fleshDark);
    // Unhinged jaw & fangs
    px(s, hx + 4, hy + 1, PAL.bloodDry, 8, 6);
    px(s, hx + 5, hy + 1, PAL.bone, 2, 2);
    px(s, hx + 9, hy + 1, PAL.bone, 2, 2);
    // Cluster of glowing arterial crimson eyes
    px(s, hx + 1, hy - 3, PAL.bloodBright, 2, 2);
    px(s, hx + 4, hy - 4, PAL.bloodBright, 2, 1);
    px(s, hx - 2, hy - 1, PAL.sporePale, 2, 1);
    // Giant jagged shattered horn!
    pLine(s, hx + 3, hy - 5, hx + 12, hy - 15, PAL.bone, 3);
    px(s, hx + 10, hy - 13, PAL.bloodFresh, 3, 3);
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
    const sw = 30;
    const sh = 26;
    const s = this.sctx;
    s.clearRect(0, 0, this.scratch.width, this.scratch.height);
    const cx = 15;
    const by = 21;

    dest.fillStyle = 'rgba(11, 8, 9, 0.34)';
    dest.fillRect(Math.round(screenX - 6), Math.round(groundY - 2), 12, 3);

    if (f.kind === 'ash_beetle') {
      const leg = Math.round(Math.sin(f.animTime * 14));
      pEllipse(s, cx, by - 3, 5, 3, PAL.slateDark);
      px(s, cx - 3, by - 5, PAL.sandMid, 5, 2);
      px(s, cx - 4 + leg, by - 1, PAL.ink, 2, 2);
      px(s, cx + 2 - leg, by - 1, PAL.ink, 2, 2);
    } else if (f.kind === 'amber_scorpion') {
      const leg = Math.round(Math.sin(f.animTime * 10));
      pEllipse(s, cx, by - 3, 6, 3, PAL.amberDark);
      px(s, cx - 3, by - 5, PAL.amberMid, 6, 2);
      // Curved arched stinger tail
      pLine(s, cx - 5, by - 4, cx - 8, by - 10, PAL.amberDark, 2);
      pLine(s, cx - 8, by - 10, cx - 3, by - 12, PAL.amberLight, 2);
      px(s, cx - 1, by - 12, PAL.amberGlint, 2, 2);
      // Front pincers
      px(s, cx + 6, by - 5, PAL.amberMid, 4, 2);
      px(s, cx + 6, by - 2, PAL.amberMid, 4, 2);
      px(s, cx - 3 + leg, by - 1, PAL.sandAbyss, 2, 2);
      px(s, cx + 2 - leg, by - 1, PAL.sandAbyss, 2, 2);
    } else {
      // Carrion Vulture (circling or pecking corpses)
      const flap = Math.round(Math.sin(f.animTime * 9) * 5);
      pEllipse(s, cx, by - 7, 5, 3, PAL.shadow);
      // Bare pale vulture neck & hooked beak
      px(s, cx + 4, by - 9, PAL.fleshSick, 3, 3);
      px(s, cx + 7, by - 9, PAL.bone, 3, 2);
      px(s, cx + 9, by - 8, PAL.boneShadow, 1, 2);
      if (f.altitude > 6) {
        pLine(s, cx - 1, by - 8, cx - 9, by - 11 + flap, PAL.slateDark, 3);
        pLine(s, cx + 1, by - 8, cx + 8, by - 12 - flap, PAL.slateMid, 2);
      } else {
        pEllipse(s, cx - 2, by - 7, 5, 2, PAL.slateDark);
        px(s, cx - 1, by - 4, PAL.boneShadow, 1, 4);
        px(s, cx + 2, by - 4, PAL.boneShadow, 1, 4);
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
}
