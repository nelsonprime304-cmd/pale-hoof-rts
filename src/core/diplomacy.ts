import {
  MOUNTAIN_ELEVATION_PX,
  RAMP_FOOT_X,
  RAMP_TOP_X,
  ROAD_BOT_Y,
  ROAD_TOP_Y,
} from './constants';
import type {
  BiomeId,
  DiplomacyStance,
  ElevationLayer,
  Faction,
  FactionEconomy,
  MainBase,
  PlayableFaction,
  WorldState,
} from './types';

/**
 * Multi-faction core helpers (v0.2 Foundation for 2-way & 3-way simultaneous warfare):
 * - Hostility matrix & emergent Canterlot <-> Refugio diplomacy
 * - Elevation 2.5D vertical screen offset across the single-chokepoint Mountain Ramp
 * - Dynamic world economy, base, and biome lookup across Classic (3600px) & Peñón (4400px)
 */
export function getActiveFactions(state: WorldState): PlayableFaction[] {
  return state.canterlotBase ? ['healthy', 'infected', 'canterlot'] : ['healthy', 'infected'];
}

export function getFactionEconomy(
  state: WorldState,
  faction: PlayableFaction,
): FactionEconomy {
  if (faction === 'healthy') return state.healthyEco;
  if (faction === 'infected') return state.infectedEco;
  return state.canterlotEco;
}

export function getFactionBase(state: WorldState, faction: PlayableFaction): MainBase | null {
  if (faction === 'healthy') return state.healthyBase;
  if (faction === 'infected') return state.infectedBase;
  return state.canterlotBase;
}

export function getAllBases(state: WorldState): MainBase[] {
  return state.canterlotBase
    ? [state.healthyBase, state.infectedBase, state.canterlotBase]
    : [state.healthyBase, state.infectedBase];
}

export function getBiomeAtWorld(state: WorldState, x: number, elevation: ElevationLayer = 'valley'): BiomeId {
  if (elevation === 'mountain' && state.canterlotBase) return 'aguja';
  if (x < state.biomeRefugioEnd) return 'refugio';
  if (x < state.biomeDesiertoEnd) return 'desierto';
  return 'nido';
}

/**
 * Returns vertical upward offset in internal pixels (0 in valley, smoothly climbs 0..66px on
 * the single stone mountain ramp RAMP_FOOT_X..RAMP_TOP_X, 66px across Canterlot summit).
 */
export function getElevationOffsetY(elevation: ElevationLayer | undefined, x: number): number {
  if (elevation !== 'mountain') return 0;
  if (x <= RAMP_FOOT_X) return 0;
  if (x >= RAMP_TOP_X) return MOUNTAIN_ELEVATION_PX;
  const t = (x - RAMP_FOOT_X) / Math.max(1, RAMP_TOP_X - RAMP_FOOT_X);
  return Math.round(t * MOUNTAIN_ELEVATION_PX);
}

/**
 * Exact visual ground Y coordinate for units, corpses, and road decals on both Valley road
 * and the elevated 2.5D Peñón de Canterlot marble terrace / single stone ramp.
 * Guarantees hooves ALWAYS stay planted cleanly on the marble deck (170..190) — never floating!
 */
export function getEntityGroundY(
  z: number,
  elevation: ElevationLayer | undefined,
  x: number,
): number {
  const clampedZ = Math.max(0, Math.min(1, z));
  if (elevation !== 'mountain') {
    return Math.round(ROAD_TOP_Y + clampedZ * (ROAD_BOT_Y - ROAD_TOP_Y));
  }
  const t = Math.max(0, Math.min(1, (x - RAMP_FOOT_X) / Math.max(1, RAMP_TOP_X - RAMP_FOOT_X)));
  // On the sloped ramp (0 < t < 1), push hooves cleanly down onto the carved stone treads (ry+10..ry+24)
  // rather than perching on the back marble parapet rail (ry-2..ry+2)!
  const rampDrop = t > 0 && t < 1 ? 6 : 2;
  const baseTop = ROAD_TOP_Y + 4 + rampDrop - t * MOUNTAIN_ELEVATION_PX;
  const bandDepth = t > 0 && t < 1 ? 14 : 18;
  return Math.round(baseTop + clampedZ * bandDepth);
}

/**
 * Returns true if two positions on potentially different elevation layers can physically engage
 * in ground melee (same elevation, OR both are directly meeting at the ramp mouth).
 */
export function canEngageElevation(
  elevA: ElevationLayer,
  xA: number,
  elevB: ElevationLayer,
  xB: number,
  isFlyingOrRanged: boolean,
): boolean {
  if (elevA === elevB) return true;
  if (isFlyingOrRanged) return true;
  // Ground units meeting right at the mouth of the single ramp can clash!
  const nearRampA = Math.abs(xA - RAMP_FOOT_X) <= 68;
  const nearRampB = Math.abs(xB - RAMP_FOOT_X) <= 68;
  return nearRampA && nearRampB;
}

/**
 * Core 3-faction Hostility Matrix:
 * - Plague ('infected') is ALWAYS hostile to both Healthy ('healthy') and Canterlot ('canterlot').
 * - Canterlot <-> Refugio starts NEUTRAL ("nunca se sabe") and evolves organically in-match
 *   into TRUCE (Protectorado) or HOSTILE (Purga Total) based on deeds & border violations!
 */
export function areFactionsHostile(
  state: WorldState,
  a: Faction,
  b: Faction,
): boolean {
  if (a === b || a === 'neutral' || b === 'neutral') return false;
  if (a === 'infected' || b === 'infected') return true;
  // Remaining pair is strictly ('healthy', 'canterlot')
  if (!state.canterlotBase) return false;
  return state.diplomacy.canterlotRefugioStance === 'hostile';
}

export function getHostileBases(state: WorldState, faction: PlayableFaction): MainBase[] {
  return getAllBases(state).filter(
    (b) => b.hp > 0 && areFactionsHostile(state, faction, b.faction),
  );
}

/**
 * Shifts emergent trust between Canterlot & Refugio (-100..+100) and updates stance dynamically
 * (unless the player controlling Canterlot manually locked an explicit override stance).
 */
export function shiftCanterlotRefugioTrust(
  state: WorldState,
  delta: number,
  onTransition?: (newStance: DiplomacyStance, prevStance: DiplomacyStance) => void,
): void {
  if (!state.canterlotBase || delta === 0) return;
  const dip = state.diplomacy;
  dip.canterlotRefugioTrust = Math.max(-100, Math.min(100, dip.canterlotRefugioTrust + delta));
  if (dip.playerOverrideStance !== null) return;

  const prev = dip.canterlotRefugioStance;
  let next: DiplomacyStance = prev;
  if (dip.canterlotRefugioTrust <= -30) {
    next = 'hostile';
  } else if (dip.canterlotRefugioTrust >= 45) {
    next = 'truce';
  } else if (prev === 'hostile' && dip.canterlotRefugioTrust >= -10) {
    next = 'neutral';
  } else if (prev === 'truce' && dip.canterlotRefugioTrust <= 20) {
    next = 'neutral';
  }

  if (next !== prev) {
    dip.canterlotRefugioStance = next;
    onTransition?.(next, prev);
  }
}

export function setCanterlotPlayerStance(
  state: WorldState,
  stance: DiplomacyStance,
): void {
  if (!state.canterlotBase) return;
  state.diplomacy.playerOverrideStance = stance;
  state.diplomacy.canterlotRefugioStance = stance;
  if (stance === 'hostile') {
    state.diplomacy.canterlotRefugioTrust = Math.min(state.diplomacy.canterlotRefugioTrust, -50);
  } else if (stance === 'truce') {
    state.diplomacy.canterlotRefugioTrust = Math.max(state.diplomacy.canterlotRefugioTrust, 60);
  } else {
    state.diplomacy.canterlotRefugioTrust = 0;
  }
}
