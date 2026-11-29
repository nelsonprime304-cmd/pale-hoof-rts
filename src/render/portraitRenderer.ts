import { PAL } from '../core/palette';
import type { HeroPortraitId } from '../core/types';
import { applyInkOutline, pEllipse, pLine, px } from './pixelCanvas';

const PORTRAIT_SIZE = 36;
const portraitCache = new Map<HeroPortraitId, string>();

/**
 * Procedural Blasphemous / Carrion Gothic HD Pixel-Art Portrait Engine (36x36 native pixels).
 * Strictly ZERO neon: raw bandages, scars, cracked goggles, gilded plague masks,
 * torn fungal moth antennae, fractured porcelain crystal, and Celestia's veiled golden-ash visage.
 * Cached as crisp PNG Data URLs for zero per-frame DOM cost.
 */
export function getHeroPortraitUrl(id: HeroPortraitId): string {
  const cached = portraitCache.get(id);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    return '';
  }

  const canvas = document.createElement('canvas');
  canvas.width = PORTRAIT_SIZE;
  canvas.height = PORTRAIT_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;

  const fg = document.createElement('canvas');
  fg.width = PORTRAIT_SIZE;
  fg.height = PORTRAIT_SIZE;
  const fctx = fg.getContext('2d', { willReadFrequently: true });
  if (!fctx) return '';
  fctx.imageSmoothingEnabled = false;

  // 1. Dark atmospheric oil backdrop tailored to character's faction/aura
  drawPortraitBackdrop(ctx, id);

  // 2. Handcrafted pony bust on transparent layer so applyInkOutline crisps every contour!
  drawCharacterBust(fctx, id);
  applyInkOutline(fg, [11, 8, 9, 255], PORTRAIT_SIZE, PORTRAIT_SIZE);

  // 3. Composite bust over backdrop + subtle vignette & gothic corner rivets
  ctx.drawImage(fg, 0, 0);
  drawGothicFrameOverlay(ctx, id);

  const url = canvas.toDataURL('image/png');
  portraitCache.set(id, url);
  return url;
}

function drawPortraitBackdrop(ctx: CanvasRenderingContext2D, id: HeroPortraitId): void {
  const isInfected = id === 'fluttershy' || id === 'pinkie_pie' || id === 'rarity';
  const isCanterlot =
    id === 'shining_armor' || id === 'cadance' || id === 'twilight_sparkle' || id === 'luna';
  const isCelestia = id === 'celestia';

  const bgTop = isCelestia
    ? '#2b2013'
    : isInfected
      ? '#210c10'
      : isCanterlot
        ? '#1a151c'
        : '#1e1916';
  const bgBot = isCelestia
    ? '#17100b'
    : isInfected
      ? '#120709'
      : isCanterlot
        ? '#110d11'
        : '#120e0d';

  px(ctx, 0, 0, bgTop, PORTRAIT_SIZE, 18);
  px(ctx, 0, 18, bgBot, PORTRAIT_SIZE, 18);

  // Subtle dithered horizon seam + atmospheric halo behind head
  for (let x = 2; x < PORTRAIT_SIZE - 2; x += 2) {
    px(ctx, x, 17, bgBot, 1, 1);
    px(ctx, x + 1, 18, bgTop, 1, 1);
  }

  if (isCelestia) {
    // Cracked antique-gold sun halo behind Celestia's veiled silhouette (zero neon!)
    pEllipse(ctx, 18, 15, 13, 13, '#3b2914');
    pEllipse(ctx, 18, 15, 10, 10, '#593d1b');
    pLine(ctx, 18, 2, 18, 28, '#7a5625', 1);
    pLine(ctx, 5, 15, 31, 15, '#7a5625', 1);
    pLine(ctx, 9, 6, 27, 24, '#66461d', 1);
    pLine(ctx, 27, 6, 9, 24, '#66461d', 1);
  } else if (isCanterlot) {
    // Gothic stained-glass lancet arch in muted slate & antique gold
    pEllipse(ctx, 18, 16, 12, 13, id === 'luna' ? '#1c212c' : '#261e20');
    px(ctx, 6, 16, id === 'luna' ? '#1c212c' : '#261e20', 24, 18);
    if (id === 'luna') {
      // Muted pale-bone crescent moon behind Luna
      pEllipse(ctx, 26, 8, 4, 4, PAL.boneShadow);
      pEllipse(ctx, 24, 7, 3, 3, '#1c212c');
    }
  } else if (isInfected) {
    // Organic fungal-arterial veins creeping along corners
    pLine(ctx, 2, 4, 9, 13, PAL.bloodDry, 1);
    pLine(ctx, 33, 6, 26, 15, PAL.bloodDry, 1);
    pLine(ctx, 4, 32, 11, 23, PAL.bileDark, 1);
    pLine(ctx, 32, 30, 26, 22, PAL.rotMid, 1);
    px(ctx, 7, 9, PAL.bileMid, 1, 1);
    px(ctx, 28, 12, PAL.bloodDark, 1, 1);
  } else {
    // Warm tallow lantern soot halo for Refugio survivors
    pEllipse(ctx, 18, 17, 12, 11, '#2b221b');
    px(ctx, 5, 6, '#362a21', 1, 1);
    px(ctx, 30, 8, '#362a21', 1, 1);
  }
}

function drawGothicFrameOverlay(ctx: CanvasRenderingContext2D, id: HeroPortraitId): void {
  const isInfected = id === 'fluttershy' || id === 'pinkie_pie' || id === 'rarity';
  const isCanterlot =
    id === 'shining_armor' || id === 'cadance' || id === 'twilight_sparkle' || id === 'luna';
  const trim =
    id === 'celestia'
      ? PAL.goldBright
      : isCanterlot
        ? PAL.goldMid
        : isInfected
          ? PAL.bloodMid
          : PAL.ironLight;

  // Inner dark rim + gothic corner studs
  px(ctx, 0, 0, PAL.ink, PORTRAIT_SIZE, 1);
  px(ctx, 0, PORTRAIT_SIZE - 1, PAL.ink, PORTRAIT_SIZE, 1);
  px(ctx, 0, 0, PAL.ink, 1, PORTRAIT_SIZE);
  px(ctx, PORTRAIT_SIZE - 1, 0, PAL.ink, 1, PORTRAIT_SIZE);

  // Riveted corner brackets
  px(ctx, 1, 1, trim, 3, 1);
  px(ctx, 1, 1, trim, 1, 3);
  px(ctx, PORTRAIT_SIZE - 4, 1, trim, 3, 1);
  px(ctx, PORTRAIT_SIZE - 2, 1, trim, 1, 3);
  px(ctx, 1, PORTRAIT_SIZE - 2, trim, 3, 1);
  px(ctx, 1, PORTRAIT_SIZE - 4, trim, 1, 3);
  px(ctx, PORTRAIT_SIZE - 4, PORTRAIT_SIZE - 2, trim, 3, 1);
  px(ctx, PORTRAIT_SIZE - 2, PORTRAIT_SIZE - 4, trim, 1, 3);
}

/**
 * Draws the shared anatomical 3/4 equine head/neck/shoulder base, then layers each
 * canonical character's hair, bandages, scars, masks, mutations, and crowns!
 */
function drawBaseEquineBust(
  s: CanvasRenderingContext2D,
  coat: string,
  dark: string,
  muzzleOpen = false,
): void {
  // Shoulders & neck base
  pEllipse(s, 15, 33, 10, 6, dark);
  pEllipse(s, 14, 32, 9, 5, coat);
  px(s, 11, 22, dark, 8, 10);
  px(s, 12, 22, coat, 6, 10);

  // Back ear
  px(s, 11, 8, dark, 3, 6);
  px(s, 12, 9, coat, 2, 4);

  // Cranium & cheek
  pEllipse(s, 17, 17, 7, 7, coat);
  px(s, 11, 18, dark, 4, 5); // Jaw shadow

  // Distinct MLP 3/4 snout facing right
  px(s, 21, 16, coat, 6, 5);
  px(s, 25, 17, coat, 2, 3);
  px(s, 22, 20, dark, 5, 2); // Chin under-shadow
  px(s, 26, 17, PAL.ink, 1, 1); // Nostril

  if (muzzleOpen) {
    // Unhinged gore jaw
    px(s, 21, 19, PAL.bloodDry, 7, 4);
    px(s, 22, 19, PAL.bone, 1, 1);
    px(s, 24, 19, PAL.bone, 1, 1);
    px(s, 26, 19, PAL.bone, 1, 1);
    px(s, 23, 22, PAL.bloodFresh, 3, 1);
  }
}

function drawCharacterBust(s: CanvasRenderingContext2D, id: HeroPortraitId): void {
  switch (id) {
    case 'applejack': {
      drawBaseEquineBust(s, PAL.coatWheat, PAL.coatWheatDark);
      // Dried-crimson orchard neckerchief + iron buckle
      px(s, 9, 27, PAL.bloodDark, 12, 5);
      px(s, 10, 28, PAL.bloodMid, 9, 3);
      px(s, 18, 29, PAL.bloodFresh, 3, 3);
      // Cheek bandage & battle scar across bridge of snout!
      px(s, 14, 20, PAL.parchment, 5, 3);
      px(s, 15, 21, PAL.bloodMid, 2, 1); // Blood seeping through gauze
      pLine(s, 21, 16, 24, 19, PAL.bloodDark, 1);
      // Freckles & determined amber-green eye
      px(s, 22, 18, PAL.coatWheatDark, 1, 1);
      px(s, 19, 15, PAL.parchment, 3, 3);
      px(s, 20, 15, PAL.bileLight, 2, 2);
      px(s, 21, 16, PAL.ink, 1, 1);
      px(s, 18, 14, PAL.woodDark, 4, 1); // Grim brow
      // Blonde straw mane tuft falling beside face
      px(s, 9, 14, PAL.tallowPale, 4, 12);
      px(s, 10, 16, PAL.tallowBright, 2, 9);
      // Iconic weathered Stetson hat with torn notch!
      px(s, 5, 11, PAL.woodDark, 24, 3);
      px(s, 7, 10, PAL.woodMid, 19, 2);
      px(s, 10, 5, PAL.woodMid, 13, 6);
      px(s, 11, 6, PAL.woodLight, 10, 3);
      px(s, 10, 9, PAL.rustDark, 13, 2); // Hatband
      px(s, 24, 11, PAL.ink, 2, 1); // Tear in brim
      break;
    }

    case 'rainbow_dash': {
      drawBaseEquineBust(s, PAL.coatSlate, PAL.coatSlateDark);
      // Bandaged wing shoulder + torn scarf
      px(s, 6, 26, PAL.parchment, 7, 6);
      px(s, 7, 28, PAL.boneShadow, 5, 1);
      px(s, 9, 29, PAL.bloodMid, 2, 2);
      px(s, 14, 27, PAL.ironDark, 8, 5);
      // Muted tricolor ash mane (dried crimson / ochre / slate — ZERO neon!)
      px(s, 8, 13, PAL.bloodFresh, 4, 11);
      px(s, 10, 11, PAL.tallowBright, 5, 5);
      px(s, 13, 9, PAL.bloodMid, 7, 4);
      px(s, 17, 10, PAL.bileLight, 5, 3);
      px(s, 20, 12, PAL.coatSlateDark, 4, 2);
      // Fierce eyes + cheek smudge
      px(s, 19, 15, PAL.parchment, 3, 3);
      px(s, 20, 16, PAL.bloodFresh, 2, 2);
      px(s, 21, 16, PAL.ink, 1, 1);
      px(s, 18, 14, PAL.ink, 4, 1);
      px(s, 17, 19, PAL.bloodDark, 3, 1);
      // Cracked aviator goggles strapped on brow!
      px(s, 14, 11, PAL.ironDark, 10, 3);
      px(s, 15, 11, PAL.ironLight, 3, 3);
      px(s, 20, 11, PAL.ironLight, 3, 3);
      px(s, 16, 12, PAL.tallowPale, 2, 1);
      px(s, 21, 12, PAL.ink, 1, 2); // Cracked lens
      break;
    }

    case 'zecora': {
      drawBaseEquineBust(s, PAL.coatIvory, PAL.boneShadow);
      // Crisp dark zebra stripes across face, neck, and shoulders!
      px(s, 12, 13, PAL.ink, 2, 4);
      px(s, 15, 12, PAL.ink, 2, 3);
      px(s, 13, 19, PAL.ink, 4, 1);
      px(s, 12, 23, PAL.ink, 5, 1);
      px(s, 13, 25, PAL.ink, 4, 1);
      px(s, 9, 29, PAL.ink, 3, 2);
      px(s, 16, 29, PAL.ink, 3, 2);
      // Mohawk striped crest
      px(s, 10, 6, PAL.parchment, 5, 6);
      px(s, 11, 7, PAL.ink, 3, 1);
      px(s, 11, 9, PAL.ink, 3, 1);
      px(s, 13, 6, PAL.ink, 2, 5);
      // Heavy aged brass shaman neck rings & hoop earring!
      px(s, 11, 25, PAL.goldMid, 9, 2);
      px(s, 11, 27, PAL.goldBright, 9, 1);
      px(s, 11, 28, PAL.goldDeep, 9, 2);
      px(s, 11, 14, PAL.goldBright, 2, 3);
      // Weathered hemp cloak hood framing brow
      px(s, 6, 11, PAL.woodDark, 5, 18);
      px(s, 7, 8, PAL.woodMid, 7, 4);
      px(s, 6, 26, PAL.woodMid, 6, 8);
      // Calm fierce golden-amber eyes + pale ash ritual dots
      px(s, 19, 15, PAL.parchment, 3, 3);
      px(s, 20, 16, PAL.tallowBright, 2, 2);
      px(s, 21, 16, PAL.ink, 1, 1);
      px(s, 18, 19, PAL.parchment, 1, 1);
      px(s, 20, 19, PAL.parchment, 1, 1);
      break;
    }

    case 'shining_armor': {
      drawBaseEquineBust(s, PAL.marbleLight, PAL.marbleMid);
      // Imperial crimson cloak & gilded marble breastplate
      px(s, 6, 26, PAL.royalCrimson, 17, 8);
      px(s, 11, 27, PAL.goldMid, 10, 6);
      px(s, 14, 28, PAL.goldPale, 4, 3);
      // Deep battle scar across brow & stern steel eyes
      pLine(s, 19, 13, 21, 19, PAL.bloodMid, 1);
      px(s, 19, 15, PAL.parchment, 3, 3);
      px(s, 20, 16, PAL.coatSlate, 2, 2);
      px(s, 21, 16, PAL.ink, 1, 1);
      px(s, 18, 14, PAL.coatSlateDark, 4, 1);
      // Unkempt slate-blue captain mane
      px(s, 8, 13, PAL.coatSlateDark, 5, 12);
      px(s, 10, 11, PAL.coatSlate, 5, 5);
      // Shattered gilded Royal Guard helm with crimson crest!
      px(s, 11, 7, PAL.goldMid, 11, 6);
      px(s, 13, 8, PAL.goldBright, 7, 3);
      px(s, 9, 4, PAL.royalCrimsonLight, 9, 4);
      px(s, 12, 5, PAL.royalCrimson, 6, 2);
      px(s, 17, 9, PAL.ink, 2, 3); // Deep crack in helmet
      // Unicorn horn jutting through broken brow-plate
      pLine(s, 22, 12, 28, 5, PAL.marbleLight, 2);
      px(s, 26, 7, PAL.goldPale, 2, 2);
      break;
    }

    case 'cadance': {
      drawBaseEquineBust(s, PAL.coatRose, PAL.coatRoseDark);
      // Royal crimson mourning shawl & gilded reliquary collar
      px(s, 6, 25, PAL.royalCrimson, 17, 9);
      px(s, 9, 26, PAL.goldMid, 12, 3);
      px(s, 14, 27, PAL.goldPale, 3, 2);
      // Long draped funeral-gold & muted-plum hair framing cheeks
      px(s, 7, 13, PAL.coatPlumDark, 6, 15);
      px(s, 9, 12, PAL.goldMid, 4, 12);
      px(s, 12, 9, PAL.goldBright, 9, 4);
      // Half-lowered gilded plague-veil across lower muzzle!
      px(s, 18, 18, PAL.goldMid, 9, 5);
      px(s, 19, 19, PAL.goldBright, 7, 3);
      px(s, 24, 20, PAL.goldDeep, 2, 2); // Filter vents
      // Haunted exhausted eyes + pale tear streak
      px(s, 19, 14, PAL.parchment, 3, 3);
      px(s, 20, 15, PAL.coatPlum, 2, 2);
      px(s, 21, 15, PAL.ink, 1, 1);
      px(s, 19, 17, PAL.marbleLight, 1, 2); // Tear
      // Tilted antique gold diadem + slender alicorn horn
      px(s, 14, 7, PAL.goldBright, 8, 3);
      px(s, 17, 6, PAL.royalCrimsonLight, 2, 2);
      pLine(s, 22, 11, 29, 4, PAL.coatRose, 2);
      px(s, 27, 6, PAL.goldPale, 2, 1);
      break;
    }

    case 'twilight_sparkle': {
      drawBaseEquineBust(s, PAL.coatPlum, PAL.coatPlumDark);
      // Scholarly iron-and-gold quarantine gorget + dark cape
      px(s, 6, 26, PAL.ironDark, 17, 8);
      px(s, 10, 26, PAL.goldMid, 11, 3);
      px(s, 15, 27, PAL.goldBright, 2, 3);
      // Disheveled dark-indigo bangs with muted burgundy streak
      px(s, 7, 12, '#1b1826', 6, 15);
      px(s, 10, 9, '#1b1826', 12, 5);
      px(s, 15, 10, PAL.royalCrimsonLight, 4, 4);
      px(s, 10, 16, PAL.royalCrimson, 2, 8);
      // Sleepless dark circles + intense stressed eyes + cracked glasses rim
      px(s, 18, 17, PAL.abyss, 4, 1); // Exhaustion bag
      px(s, 19, 14, PAL.parchment, 3, 3);
      px(s, 20, 15, PAL.coatPlumDark, 2, 2);
      px(s, 21, 15, PAL.ink, 1, 1);
      px(s, 18, 14, PAL.goldMid, 1, 3); // Spectacle rim
      px(s, 22, 14, PAL.goldMid, 1, 3);
      // Cracked alicorn horn glowing faintly in aged-gold dust
      pLine(s, 22, 12, 29, 4, PAL.coatPlum, 2);
      px(s, 25, 8, PAL.ink, 2, 1); // Hairline magic crack
      px(s, 28, 4, PAL.goldBright, 2, 2);
      break;
    }

    case 'luna': {
      // Subtle pale lunar moonlight rim behind dark-slate bust so silhouette pops cleanly!
      pEllipse(s, 17, 17, 13, 13, '#2b3344');
      pEllipse(s, 17, 17, 11, 11, '#222836');
      drawBaseEquineBust(s, PAL.coatSlateDark, PAL.abyss);
      // Hammered dark-bronze nocturnal plate & obsidian cape
      px(s, 5, 26, PAL.abyss, 19, 8);
      px(s, 9, 26, PAL.ironMid, 12, 5);
      px(s, 14, 27, PAL.bone, 3, 3); // Crescent gorget clasp
      px(s, 15, 27, PAL.abyss, 2, 2);
      // Sweeping charcoal-and-silver mist mane (zero neon!)
      px(s, 5, 10, '#232a3a', 8, 17);
      px(s, 8, 8, PAL.ironLight, 6, 8);
      px(s, 11, 9, '#232a3a', 10, 4);
      px(s, 7, 14, PAL.ironLight, 1, 1);
      px(s, 9, 19, PAL.boneShadow, 1, 1);
      px(s, 12, 11, PAL.bone, 1, 1);
      // Pewter half-mask over lower face + piercing pale-bone lunar eye
      px(s, 19, 18, PAL.ironDark, 8, 4);
      px(s, 20, 19, PAL.ironMid, 6, 2);
      px(s, 18, 14, PAL.abyss, 4, 3);
      px(s, 19, 15, PAL.bone, 3, 2);
      px(s, 20, 15, PAL.ink, 1, 2); // Slit lunar pupil
      // Dark bronze crescent diadem & tall alicorn horn
      px(s, 13, 6, PAL.ironMid, 8, 3);
      px(s, 16, 4, PAL.bone, 3, 4);
      px(s, 17, 4, PAL.abyss, 2, 3);
      pLine(s, 22, 11, 30, 3, PAL.coatSlate, 2);
      px(s, 29, 3, PAL.bone, 2, 2);
      break;
    }

    case 'fluttershy': {
      drawBaseEquineBust(s, PAL.infCoatSick, PAL.infCoatSickDark);
      // Fungal chitin neck growths & spore-crusted collar
      px(s, 8, 25, PAL.bileDark, 14, 9);
      pEllipse(s, 12, 29, 4, 3, PAL.bileMid);
      px(s, 11, 28, PAL.sporePale, 2, 1);
      // Wilted matted dusty-rose mane draping over left side
      px(s, 7, 12, PAL.coatRoseDark, 7, 17);
      px(s, 9, 10, PAL.coatRose, 9, 5);
      px(s, 15, 11, PAL.coatRoseDark, 5, 9); // Curtain over cheek
      // Hollow dark socket with sickly spore iris & arterial tear
      px(s, 19, 14, PAL.abyss, 4, 4);
      px(s, 21, 15, PAL.sporePale, 1, 2);
      px(s, 20, 18, PAL.bloodMid, 1, 4);
      // Feathered moth antennae sprouting from cracked forehead!
      pLine(s, 17, 11, 13, 3, PAL.bileMid, 2);
      pLine(s, 22, 11, 27, 3, PAL.bileMid, 2);
      px(s, 12, 4, PAL.sporePale, 2, 1);
      px(s, 14, 6, PAL.sporePale, 2, 1);
      px(s, 26, 4, PAL.sporePale, 2, 1);
      px(s, 24, 6, PAL.sporePale, 2, 1);
      break;
    }

    case 'pinkie_pie': {
      drawBaseEquineBust(s, PAL.infCoatBruise, PAL.infCoatBruiseDark, false);
      // Splattered dried-crimson collar & rib-like torn fur
      px(s, 8, 26, PAL.bloodDry, 14, 8);
      px(s, 12, 27, PAL.bloodMid, 6, 4);
      // Limp jagged stringy dried-crimson mane (deflated horror Pinkie!)
      px(s, 7, 11, PAL.royalCrimson, 5, 18);
      px(s, 9, 8, PAL.royalCrimsonLight, 11, 5);
      px(s, 12, 12, PAL.bloodDark, 3, 9);
      px(s, 17, 10, PAL.royalCrimson, 5, 3);
      // Stretched wide hysterical grin tearing back across cheek!
      pLine(s, 16, 19, 27, 20, PAL.bloodBright, 1);
      px(s, 17, 19, PAL.bloodDry, 9, 3);
      px(s, 18, 19, PAL.bone, 1, 2);
      px(s, 20, 19, PAL.bone, 1, 2);
      px(s, 22, 19, PAL.bone, 1, 2);
      px(s, 24, 19, PAL.bone, 1, 2);
      // Wide unblinking manic eye with pinhole arterial pupil
      px(s, 18, 13, PAL.bone, 4, 4);
      px(s, 20, 15, PAL.bloodBright, 1, 1);
      px(s, 18, 12, PAL.bloodDry, 4, 1);
      break;
    }

    case 'rarity': {
      drawBaseEquineBust(s, PAL.coatIvory, PAL.fleshDark, true);
      // Ruined couture velvet & protruding rib-crystal shards on chest
      px(s, 6, 26, PAL.rotDark, 17, 8);
      pLine(s, 11, 32, 14, 24, PAL.royalCrimsonLight, 2);
      pLine(s, 18, 32, 21, 25, PAL.bloodBright, 2);
      // Coiled dark-plum ruined mane
      px(s, 7, 12, PAL.coatPlumDark, 6, 15);
      pEllipse(s, 12, 11, 5, 4, PAL.coatPlum);
      px(s, 9, 20, PAL.coatPlum, 4, 6);
      // Cracked porcelain cheek split open with jagged crimson-burgundy crystal spikes!
      pLine(s, 15, 16, 20, 22, PAL.ink, 1);
      pLine(s, 16, 19, 13, 23, PAL.royalCrimsonLight, 2);
      pLine(s, 18, 18, 22, 14, PAL.bloodBright, 2);
      // Hollow abyssal socket with single sharp ruby-crystal glint
      px(s, 18, 14, PAL.abyss, 4, 4);
      px(s, 20, 15, PAL.bloodBright, 2, 1);
      // Broken jagged crystal-overgrown horn!
      pLine(s, 21, 12, 27, 4, PAL.bone, 2);
      px(s, 24, 7, PAL.bloodBright, 3, 3);
      px(s, 27, 3, PAL.royalCrimsonLight, 2, 3);
      break;
    }

    case 'celestia': {
      drawBaseEquineBust(s, PAL.marbleLight, PAL.boneShadow);
      // Funeral-gold & charred silk ceremonial stole
      px(s, 5, 26, PAL.goldDeep, 19, 8);
      px(s, 9, 26, PAL.goldMid, 12, 6);
      px(s, 14, 27, PAL.goldPale, 4, 4);
      // Ashen flowing mane in muted sage-gold-parchment (drained sun!)
      px(s, 6, 10, PAL.coatSageDark, 7, 18);
      px(s, 8, 9, PAL.goldMid, 5, 12);
      px(s, 11, 8, PAL.bone, 10, 4);
      // Sealed golden-ash linen blindfold across eyes, faintly smoldering beneath!
      px(s, 14, 14, PAL.parchment, 12, 4);
      px(s, 15, 15, PAL.goldMid, 10, 2);
      px(s, 20, 15, PAL.goldPale, 2, 2); // Smoldering ember through seal
      px(s, 12, 15, PAL.boneShadow, 3, 2); // Trailing sash
      // Cracked imperial sun crown + tall ivory alicorn horn
      px(s, 12, 6, PAL.goldBright, 10, 3);
      px(s, 13, 4, PAL.goldPale, 2, 3);
      px(s, 17, 3, PAL.goldPale, 2, 4);
      px(s, 21, 5, PAL.goldMid, 2, 2);
      pLine(s, 22, 11, 31, 2, PAL.parchment, 2);
      px(s, 30, 2, PAL.goldPale, 2, 2);
      break;
    }
  }
}
