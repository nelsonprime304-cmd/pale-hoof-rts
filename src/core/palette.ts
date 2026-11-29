/**
 * Curated Gothic Bloody HD Pixel-Art Palette (Blasphemous / Carrion inspired).
 * Strictly ZERO neon: muted ash, weathered stone, dried timber, parchment,
 * sandstone ochre, rusted iron, tallow firelight, coagulated crimson, and sickly bile.
 */
export const PAL = {
  // Deep gothic inks & shadows
  ink: '#0b0809',
  abyss: '#120d0e',
  shadow: '#1a1415',
  slateDark: '#262022',
  slateMid: '#3a3335',
  slateLight: '#564d4e',
  ashLight: '#7c726f',
  boneShadow: '#9e9284',
  bone: '#c8bca8',
  parchment: '#dfd2ba',

  // Sanctuary timber, iron & hearth firelight (NO neon)
  woodDark: '#2c1d16',
  woodMid: '#493124',
  woodLight: '#6b4935',
  rustDark: '#3f221b',
  rustMid: '#683728',
  ironDark: '#2a2b2f',
  ironMid: '#4a4c52',
  ironLight: '#787b82',
  tallowDeep: '#7d441d',
  tallowMid: '#b56e2d',
  tallowBright: '#dfa14e',
  tallowPale: '#f0ce8b',

  // Desert sandstone, dust & amber mineral
  sandAbyss: '#2b1e16',
  sandDark: '#4d3626',
  sandMid: '#78573b',
  sandLight: '#a67f56',
  sandPale: '#c9a679',
  amberDark: '#693c14',
  amberMid: '#a86420',
  amberLight: '#d49036',
  amberGlint: '#e8c47a',

  // Gore, blood & Carrion organic horror
  bloodDry: '#2e0b0d',
  bloodDark: '#4f1215',
  bloodMid: '#7a191d',
  bloodFresh: '#a32428',
  bloodBright: '#bf3638',
  fleshDark: '#4a2325',
  fleshMid: '#73383a',
  fleshPale: '#9b5957',
  fleshSick: '#8e7868',

  // Spores, mycelium & necrotic bile (muted organic, never radioactive neon)
  bileDark: '#2b301c',
  bileMid: '#4b542e',
  bileLight: '#757d46',
  sporePale: '#9ea169',
  rotDark: '#24191e',
  rotMid: '#3d2830',
  rotLight: '#5e3c45',

  // Equestrian muted coat tones (grounded gothic survival colors)
  coatCream: '#c4b59b',
  coatCreamDark: '#8f806b',
  coatRose: '#9e6b6b',
  coatRoseDark: '#6e4547',
  coatSlate: '#677482',
  coatSlateDark: '#434d59',
  coatWheat: '#b5925b',
  coatWheatDark: '#7d6037',
  coatChestnut: '#7a4b36',
  coatChestnutDark: '#4f2e20',
  coatSage: '#687561',
  coatSageDark: '#424d3d',
  coatIvory: '#d4cab8',
  coatIvoryDark: '#968b79',
  coatPlum: '#634b5c',
  coatPlumDark: '#402e3b',

  // Infected pallid / bruised coats
  infCoatPale: '#7d7a72',
  infCoatPaleDark: '#524f49',
  infCoatBruise: '#5e5359',
  infCoatBruiseDark: '#3b3237',
  infCoatGray: '#696660',
  infCoatGrayDark: '#42403c',
  infCoatSick: '#6b6d58',
  infCoatSickDark: '#444738',

  // Canterlot Remnants — weathered marble, funeral gold & royal burgundy (ZERO neon)
  marbleDark: '#48433e',
  marbleMid: '#857d72',
  marbleLight: '#cfc6b4',
  goldDeep: '#5c3c14',
  goldMid: '#9c6d27',
  goldBright: '#d6a44e',
  goldPale: '#edd59c',
  royalCrimson: '#5c1720',
  royalCrimsonLight: '#8a2531',
} as const;

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

export function lerpHex(a: string, b: string, t: number): string {
  const c1 = hexToRgb(a);
  const c2 = hexToRgb(b);
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(c1.r + (c2.r - c1.r) * k);
  const g = Math.round(c1.g + (c2.g - c1.g) * k);
  const bl = Math.round(c1.b + (c2.b - c1.b) * k);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}
