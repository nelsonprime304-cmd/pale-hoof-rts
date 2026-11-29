import {
  DIFFICULTY_MODS,
  MOUNTAIN_RIGHT_X,
  MYCELIUM_SEG_WIDTH,
  RAMP_FOOT_X,
  TOWER_SPECS,
  UNIT_SPECS,
} from '../core/constants';
import {
  areFactionsHostile,
  canEngageElevation,
  getAllBases,
  getElevationOffsetY,
  getHostileBases,
  shiftCanterlotRefugioTrust,
} from '../core/diplomacy';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { allocateId, emitSound, pushChronicle, pushThreatAlert } from '../core/state';
import type {
  CivilianPony,
  CombatUnit,
  CombatVfx,
  Corpse,
  DesertFauna,
  DiplomacyStance,
  ElevationLayer,
  Faction,
  MainBase,
  Particle,
  PlayableFaction,
  Projectile,
  TowerStructure,
  WorldState,
} from '../core/types';
import { triggerHeroFallDialogue } from './dialogue';

export function notifyDiplomacyTransition(
  state: WorldState,
  newStance: DiplomacyStance,
  _prevStance: DiplomacyStance,
): void {
  const alertX = state.canterlotBase?.x ?? 2100;
  emitSound(state, 'diplomacy_shift', alertX, 0.9);
  if (newStance === 'hostile') {
    pushChronicle(
      state,
      '⚔ ¡RUPTURA DIPLOMÁTICA! Los Remanentes de Canterlot declaran PURGA HOSTIL contra el Refugio.',
      'danger',
    );
    if (state.playerFaction === 'healthy' || state.playerFaction === 'canterlot') {
      pushThreatAlert(state, alertX, 'CANTERLOT HOSTIL', 'horror', 5.5);
    }
  } else if (newStance === 'truce') {
    pushChronicle(
      state,
      '☀ ¡TREGUA ARMADA! Los Remanentes de Canterlot extienden pacto de protección al Refugio.',
      'info',
    );
  } else {
    pushChronicle(
      state,
      '⚖ La Aguja de Canterlot retorna a postura NEUTRAL frente al Refugio.',
      'warn',
    );
  }
}

export function spawnFloatingText(
  state: WorldState,
  x: number,
  y: number,
  text: string,
  color: string,
  life = 1.1,
  elevation: ElevationLayer = 'valley',
): void {
  if (state.floatingTexts.length > 48) state.floatingTexts.shift();
  state.floatingTexts.push({ x, y, elevation, text, color, life, maxLife: life });
}

export function spawnCombatVfx(state: WorldState, vfx: Omit<CombatVfx, 'id'>): void {
  if (state.combatVfx.length > 64) state.combatVfx.shift();
  state.combatVfx.push({ ...vfx, id: allocateId(state) });
}

export function spawnParticle(state: WorldState, p: Particle): void {
  if (state.particles.length > 460) {
    state.particles.shift();
  }
  state.particles.push(p);
}

/**
 * Returns true if world position X is illuminated by a Healthy or Canterlot light source
 * (Bastión, Aguja, Watchtower, Solar Obelisk, Pyre Beacon, Purifier, Heroes, Solar Ward, or Incendiary Fire).
 * Used mechanically for Night Vision, Infected Shadow-Ambush bonuses, and Spore resistance!
 */
export function isLitAt(
  state: WorldState,
  x: number,
  elevation: ElevationLayer = 'valley',
): boolean {
  if (
    elevation === 'valley' &&
    state.healthyBase.hp > 0 &&
    Math.abs(state.healthyBase.x - x) <= state.healthyBase.lightRadius
  ) {
    return true;
  }
  if (
    elevation === 'mountain' &&
    state.canterlotBase &&
    state.canterlotBase.hp > 0 &&
    Math.abs(state.canterlotBase.x - x) <= state.canterlotBase.lightRadius
  ) {
    return true;
  }
  for (const node of state.buildNodes) {
    if (
      node.tower &&
      node.elevation === elevation &&
      (node.tower.faction === 'healthy' || node.tower.faction === 'canterlot')
    ) {
      const r = TOWER_SPECS[node.tower.kind].lightRadius;
      if (r > 0 && Math.abs(node.x - x) <= r) return true;
    }
  }
  for (const z of state.zoneEffects) {
    if (
      z.elevation === elevation &&
      (z.kind === 'solar_ward' || z.kind === 'incendiary_fire') &&
      Math.abs(z.x - x) <= z.radius + 35
    ) {
      return true;
    }
  }
  for (const u of state.units) {
    if (u.elevation === elevation && (u.faction === 'healthy' || u.faction === 'canterlot') && u.hp > 0) {
      const r = UNIT_SPECS[u.kind].lightRadius;
      if (r && r >= 60 && Math.abs(u.x - x) <= r) return true;
    }
  }
  return false;
}

/**
 * Fixed upward physics (+vy = UP): launches crisp visceral blood droplets, gore gibs, and bone chips in real arcs!
 */
export function spawnGoreBurst(
  state: WorldState,
  x: number,
  y: number,
  z: number,
  count: number,
  rng: SeededRng,
  infectedBlood = false,
  elevation: ElevationLayer = 'valley',
  isMarble = false,
): void {
  const mult = state.settings.highGore ? 1 : 0.45;
  const total = Math.max(3, Math.round(count * mult));
  const colors = isMarble
    ? [PAL.marbleLight, PAL.marbleMid, PAL.goldMid, PAL.goldBright, PAL.slateLight]
    : infectedBlood
      ? [PAL.bloodDark, PAL.bloodMid, PAL.bileMid, PAL.fleshDark, PAL.bloodBright]
      : [PAL.bloodFresh, PAL.bloodBright, PAL.bloodMid, PAL.bloodDark, PAL.fleshMid];

  for (let i = 0; i < total; i++) {
    const angle = rng.range(Math.PI * 0.14, Math.PI * 0.86); // +sin(angle) > 0 -> UPWARD!
    const spd = rng.range(36, 118);
    const isBone = !isMarble && rng.chance(0.14);
    spawnParticle(state, {
      x: x + rng.range(-5, 5),
      y: y + rng.range(2, 10),
      z,
      elevation,
      vx: Math.cos(angle) * spd + rng.range(-22, 22),
      vy: Math.sin(angle) * spd + rng.range(18, 52),
      size: isBone ? 2 : rng.chance(0.35) ? 3 : 2,
      color: isBone ? PAL.bone : rng.pick(colors),
      life: rng.range(0.4, 1.05),
      maxLife: 1.05,
      gravity: 240,
      kind: isMarble ? 'dust' : isBone ? 'bone' : rng.chance(0.3) ? 'gore' : 'blood',
    });
  }
}

export function spawnDecal(
  state: WorldState,
  x: number,
  z: number,
  kind: WorldState['decals'][number]['kind'],
  size: number,
  rng: SeededRng,
  elevation: ElevationLayer = 'valley',
): void {
  if (state.decals.length > 200) {
    state.decals.shift();
  }
  state.decals.push({
    x: Math.max(40, Math.min(state.worldWidth - 40, x)),
    z: Math.max(0.05, Math.min(0.95, z)),
    elevation,
    kind,
    size,
    seed: rng.int(1, 99999),
    alpha: 0.92,
  });
}

export function addMyceliumAt(state: WorldState, x: number, amount: number, radiusPx = 45): void {
  const segCount = state.myceliumGrid.length;
  const segRadius = Math.max(1, Math.ceil(radiusPx / MYCELIUM_SEG_WIDTH));
  const centerIdx = Math.floor(x / MYCELIUM_SEG_WIDTH);
  for (let d = -segRadius; d <= segRadius; d++) {
    const i = centerIdx + d;
    if (i >= 0 && i < segCount) {
      const falloff = 1 - Math.abs(d) / (segRadius + 1);
      state.myceliumGrid[i] = Math.max(0, Math.min(1, state.myceliumGrid[i]! + amount * falloff));
    }
  }
}

export function getMyceliumAt(state: WorldState, x: number): number {
  const segCount = state.myceliumGrid.length;
  const idx = Math.max(0, Math.min(segCount - 1, Math.floor(x / MYCELIUM_SEG_WIDTH)));
  return state.myceliumGrid[idx] ?? 0;
}

export function createCorpse(
  state: WorldState,
  opts: {
    x: number;
    z: number;
    elevation?: ElevationLayer;
    faction: Faction;
    tribe: Corpse['tribe'];
    unitKind: Corpse['unitKind'];
    coatColor: string;
    coatDark: string;
    maneColor: string;
    facing: 1 | -1;
    biomass: number;
    isBackground?: boolean;
  },
  rng: SeededRng,
): void {
  if (state.corpses.length > 70) {
    state.corpses.shift();
  }
  state.corpses.push({
    id: allocateId(state),
    x: opts.x,
    z: opts.z,
    elevation: opts.elevation ?? 'valley',
    faction: opts.faction,
    tribe: opts.tribe,
    unitKind: opts.unitKind,
    coatColor: opts.coatColor,
    coatDark: opts.coatDark,
    maneColor: opts.maneColor,
    facing: opts.facing,
    variant: rng.int(0, 2) as 0 | 1 | 2,
    isBackground: opts.isBackground,
    biomassRemaining: opts.biomass,
    maxBiomass: Math.max(1, opts.biomass),
    decayTimer: 72,
    reanimateProgress: 0,
    incinerated: false,
    burnedTimer: 0,
  });
}

export function applyMoraleDeltaNear(
  state: WorldState,
  x: number,
  radius: number,
  faction: PlayableFaction,
  delta: number,
): void {
  for (const u of state.units) {
    if (u.faction !== faction || u.hp <= 0) continue;
    if (Math.abs(u.x - x) <= radius) {
      u.morale = Math.max(0, Math.min(100, u.morale + delta));
    }
  }
}

export function alertNearbyInfected(state: WorldState, x: number, radius: number): void {
  for (const u of state.units) {
    if (u.faction !== 'infected' || u.hp <= 0) continue;
    if (Math.abs(u.x - x) <= radius) {
      if (!u.alerted) {
        u.alerted = true;
        u.speechGlyph = '!';
        u.speechTimer = 0.8;
      }
    }
  }
}

export function isGuardBraced(state: WorldState, u: CombatUnit): boolean {
  if (u.kind !== 'guard') return false;
  if (u.stance === 'hold') return true;
  return state.buildNodes.some(
    (n) => n.tower && n.tower.kind === 'barricade' && Math.abs(n.x - u.x) <= 56,
  );
}

export function getVeteranTitle(rank: 0 | 1 | 2 | 3): string {
  if (rank === 3) return 'Leyenda';
  if (rank === 2) return 'Sobreviviente';
  if (rank === 1) return 'Veterano';
  return '';
}

export function getVeteranDamageMult(u: CombatUnit): number {
  return 1 + u.veteranRank * 0.1;
}

export function getViralResistance(u: CombatUnit): number {
  if (u.kind === 'marble_sentinel') return 0; // Living marble-gold construct: 100% immune
  if (u.kind === 'spire_commander') return 0.06;
  if (u.kind === 'hero_shining' || u.kind === 'hero_cadance' || u.kind === 'hero_twilight') return 0.08;
  if (u.faction === 'canterlot') return 0.12; // Gilded plague masks resist 88% contagion!
  let base = 1.0;
  if (u.kind === 'purifier' || u.kind === 'hero_crown') base = 0.35;
  else if (u.kind === 'hero_dawn' || u.kind === 'hero_applejack') base = 0.4;
  else if (u.kind === 'medic') base = 0.65;
  else if (u.kind === 'guard') base = 0.72;
  const vetMult = u.veteranRank === 3 ? 0.75 : u.veteranRank === 2 ? 0.82 : u.veteranRank === 1 ? 0.9 : 1.0;
  return base * vetMult;
}

function checkVeterancyPromotion(state: WorldState, killerUnit: CombatUnit, rng: SeededRng): void {
  if (killerUnit.hp <= 0) return;
  const t1 = killerUnit.faction === 'infected' ? 2 : 3;
  const t2 = killerUnit.faction === 'infected' ? 5 : 7;
  const t3 = killerUnit.faction === 'infected' ? 9 : 12;
  const targetRank: 0 | 1 | 2 | 3 =
    killerUnit.kills >= t3 ? 3 : killerUnit.kills >= t2 ? 2 : killerUnit.kills >= t1 ? 1 : 0;
  if (targetRank <= killerUnit.veteranRank) return;

  const baseMaxHp = UNIT_SPECS[killerUnit.kind].maxHp;
  const newMaxHp = Math.round(baseMaxHp * (1 + targetRank * 0.1));
  const hpDelta = Math.max(0, newMaxHp - killerUnit.maxHp);
  killerUnit.veteranRank = targetRank;
  killerUnit.maxHp = newMaxHp;
  killerUnit.hp = Math.min(newMaxHp, killerUnit.hp + hpDelta);
  if (killerUnit.faction === 'healthy') {
    killerUnit.morale = Math.min(100, killerUnit.morale + 18);
  }

  const stars = '★'.repeat(targetRank);
  const rankLabel = targetRank === 3 ? 'LEYENDA' : targetRank === 2 ? 'SOBREVIVIENTE' : 'VETERANO';
  const color =
    killerUnit.faction === 'canterlot'
      ? PAL.goldPale
      : killerUnit.faction === 'healthy'
        ? PAL.tallowPale
        : PAL.bloodBright;
  spawnFloatingText(
    state,
    killerUnit.x,
    killerUnit.altitude + 28,
    `${stars} ${rankLabel}`,
    color,
    1.45,
    killerUnit.elevation,
  );
  emitSound(state, 'veteran_rank', killerUnit.x, 0.72);

  for (let i = 0; i < 10; i++) {
    const a = rng.range(Math.PI * 0.12, Math.PI * 0.88);
    const spd = rng.range(30, 82);
    spawnParticle(state, {
      x: killerUnit.x + rng.range(-6, 6),
      y: killerUnit.altitude + 12,
      z: killerUnit.z,
      elevation: killerUnit.elevation,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd + 14,
      size: 2,
      color:
        killerUnit.faction === 'canterlot'
          ? rng.pick([PAL.goldBright, PAL.goldPale])
          : killerUnit.faction === 'healthy'
            ? rng.pick([PAL.tallowPale, PAL.amberGlint])
            : rng.pick([PAL.bloodBright, PAL.bone]),
      life: rng.range(0.45, 0.85),
      maxLife: 0.85,
      gravity: 130,
      kind: killerUnit.faction === 'infected' ? 'bone' : 'spark',
    });
  }

  if (targetRank === 3) {
    const spec = UNIT_SPECS[killerUnit.kind];
    pushChronicle(
      state,
      `★★★ ${killerUnit.name} (${spec.shortName}) alcanza rango LEYENDA tras ${killerUnit.kills} bajas.`,
      killerUnit.faction === state.playerFaction ? 'info' : 'warn',
    );
  }
}

export function damageUnit(
  state: WorldState,
  target: CombatUnit,
  rawDamage: number,
  armorPen: number,
  viralInflict: number,
  attackerFaction: Faction,
  rng: SeededRng,
  attackerUnit?: CombatUnit,
  opts?: { cauterize?: boolean; slowDuration?: number; isSplash?: boolean },
): void {
  if (target.hp <= 0) return;
  const spec = UNIT_SPECS[target.kind];

  // Emergent Canterlot <-> Refugio provocation: attacking each other rapidly breaks neutrality!
  if (
    (attackerFaction === 'healthy' && target.faction === 'canterlot') ||
    (attackerFaction === 'canterlot' && target.faction === 'healthy')
  ) {
    if (state.diplomacy.canterlotRefugioStance !== 'hostile') {
      shiftCanterlotRefugioTrust(state, -35, (next, prev) =>
        notifyDiplomacyTransition(state, next, prev),
      );
    }
  }

  // Apply difficulty damage multiplier when AI hurts player faction
  const diffMult =
    state.playerFaction && target.faction === state.playerFaction && attackerFaction !== target.faction
      ? DIFFICULTY_MODS[state.difficulty].enemyDamageMult
      : 1.0;

  // Active Class Trait: Guard Shield Wall (+3 armor & -32% rupture splash when braced!) + Veterancy armor
  const braced = isGuardBraced(state, target);
  const bonusArmor = (braced ? 3 : 0) + target.veteranRank;
  const splashMitigation = braced && opts?.isSplash ? 0.68 : 1.0;

  const effectiveArmor = Math.max(0, spec.armor + bonusArmor - armorPen);
  const finalDamage = Math.max(2, (rawDamage * diffMult - effectiveArmor * 0.72) * splashMitigation);
  target.hp -= finalDamage;
  target.hitFlash = 0.16;

  // Crossbow / Vault Marksman Containment Slow!
  if (opts?.slowDuration && opts.slowDuration > 0) {
    target.slowTimer = Math.max(target.slowTimer, opts.slowDuration);
  }

  // Taking damage snaps infected out of goofy wall-bonking immediately!
  if (target.faction === 'infected' && !target.alerted) {
    target.alerted = true;
    alertNearbyInfected(state, target.x, 180);
  }

  // Viral load injection (Healthy fully vulnerable; Canterlot gilded masks cap trace exposure)
  if ((target.faction === 'healthy' || target.faction === 'canterlot') && viralInflict > 0 && target.state !== 'mutating') {
    const resistance = getViralResistance(target) * splashMitigation;
    if (resistance > 0) {
      const prev = target.viralLoad;
      const cap = target.faction === 'canterlot' ? 28 : 100;
      target.viralLoad = Math.min(cap, target.viralLoad + viralInflict * resistance);
      if (target.faction === 'healthy') {
        if (prev < 38 && target.viralLoad >= 38) {
          spawnFloatingText(state, target.x, 22, 'CONTAGIO', PAL.bileLight, 1.0, target.elevation);
        } else if (prev < 70 && target.viralLoad >= 70) {
          spawnFloatingText(state, target.x, 26, '¡CRÍTICO!', PAL.bloodBright, 1.3, target.elevation);
          pushThreatAlert(state, target.x, 'CONTAGIO CRÍTICO', 'warn', 4.5);
          pushChronicle(
            state,
            `⚠ ${target.name} (${spec.shortName}) muestra síntomas críticos de mutación.`,
            'warn',
          );
        }
      }
    }
  }

  // Slight morale loss when struck (Canterlot elites never suffer morale panic)
  if (target.faction === 'healthy') {
    target.morale = Math.max(0, target.morale - Math.min(7, finalDamage * 0.13));
  }

  spawnGoreBurst(
    state,
    target.x,
    target.altitude + 10,
    target.z,
    Math.min(11, Math.ceil(finalDamage / 6)),
    rng,
    target.faction === 'infected',
    target.elevation,
    target.kind === 'marble_sentinel',
  );

  if (target.hp <= 0) {
    handleUnitDeath(state, target, attackerFaction, rng, attackerUnit, Boolean(opts?.cauterize));
  }
}

export function handleUnitDeath(
  state: WorldState,
  unit: CombatUnit,
  killerFaction: Faction,
  rng: SeededRng,
  killerUnit?: CombatUnit,
  cauterized = false,
): void {
  const spec = UNIT_SPECS[unit.kind];
  const isMarble = unit.kind === 'marble_sentinel';
  if (killerUnit) {
    killerUnit.kills += 1;
    checkVeterancyPromotion(state, killerUnit, rng);
  }

  spawnGoreBurst(
    state,
    unit.x,
    unit.altitude + 10,
    unit.z,
    spec.isHero ? 32 : 16,
    rng,
    unit.faction === 'infected',
    unit.elevation,
    isMarble,
  );
  const corpseElev: ElevationLayer =
    unit.elevation === 'mountain' &&
    (!state.canterlotBase || unit.x < RAMP_FOOT_X + 4 || unit.x > MOUNTAIN_RIGHT_X - 14)
      ? 'valley'
      : unit.elevation;

  spawnDecal(
    state,
    unit.x,
    unit.z,
    cauterized || isMarble ? 'scorch' : unit.faction === 'infected' ? 'viscera' : 'blood_pool',
    spec.isHero ? 17 : 10,
    rng,
    corpseElev,
  );
  if (rng.chance(0.45) && !cauterized && !isMarble) {
    spawnDecal(state, unit.x + rng.range(-8, 8), unit.z, 'bone_bits', 7, rng, corpseElev);
  }

  // Active Trait: Cauterized kills (Purifier / Solar Halberdier / Pyre Beacon / Obelisk) vaporize Bloaters cleanly!
  if (cauterized || isMarble) {
    if (cauterized) {
      state.stats.corpsesIncinerated += 1;
      if (corpseElev === 'valley') {
        addMyceliumAt(state, unit.x, -0.1, 55);
      }
      spawnCombatVfx(state, {
        kind: 'cauterize',
        x: unit.x,
        y: unit.altitude + 12,
        z: unit.z,
        elevation: unit.elevation,
        facing: unit.facing,
        life: 0.34,
        maxLife: 0.34,
        color: killerFaction === 'canterlot' ? PAL.goldBright : PAL.tallowPale,
        radius: 18,
      });
      if (spec.rupturesOnDeath) {
        spawnFloatingText(
          state,
          unit.x,
          26,
          'CAUTERIZADO',
          killerFaction === 'canterlot' ? PAL.goldPale : PAL.tallowPale,
          1.15,
          unit.elevation,
        );
      }
    }
  } else {
    createCorpse(
      state,
      {
        x: unit.x,
        z: unit.z,
        elevation: corpseElev,
        faction: unit.faction,
        tribe: unit.tribe,
        unitKind: unit.kind,
        coatColor: unit.coatColor,
        coatDark: unit.coatDark,
        maneColor: unit.maneColor,
        facing: unit.facing,
        biomass: spec.biomassValue,
      },
      rng,
    );
  }

  if (unit.faction === 'healthy') {
    state.stats.healthyLost += 1;
    applyMoraleDeltaNear(state, unit.x, 135, 'healthy', spec.isHero ? -24 : -7);
    emitSound(state, 'flesh_tear', unit.x, 0.85);
    if (killerFaction === 'infected') {
      const instantBio = Math.round(spec.biomassValue * 0.22);
      state.infectedEco.primary += instantBio;
      state.stats.biomassHarvested += instantBio;
    } else if (killerFaction === 'canterlot') {
      shiftCanterlotRefugioTrust(state, -30, (n, p) => notifyDiplomacyTransition(state, n, p));
    }
    if (spec.isHero) {
      pushChronicle(state, `☠ Ha caído ${spec.name}. La moral del Refugio se estremece.`, 'danger');
      triggerHeroFallDialogue(state, unit);
    }
  } else if (unit.faction === 'canterlot') {
    state.stats.canterlotLost += 1;
    emitSound(state, isMarble ? 'mortar_boom' : 'flesh_tear', unit.x, 0.82);
    if (killerFaction === 'infected' && !isMarble) {
      const instantBio = Math.round(spec.biomassValue * 0.25);
      state.infectedEco.primary += instantBio;
      state.stats.biomassHarvested += instantBio;
    } else if (killerFaction === 'healthy') {
      shiftCanterlotRefugioTrust(state, -45, (n, p) => notifyDiplomacyTransition(state, n, p));
    }
    if (spec.isHero) {
      pushChronicle(
        state,
        `☠ Ha caído ${spec.name} de los Remanentes de Canterlot.`,
        state.playerFaction === 'canterlot' ? 'danger' : 'warn',
      );
      triggerHeroFallDialogue(state, unit);
    }
  } else {
    state.stats.infectedSlain += 1;
    emitSound(state, cauterized ? 'incinerate' : 'flesh_tear', unit.x, 0.72);
    if (killerFaction === 'healthy' && spec.isHero) {
      state.healthyEco.primary += 20;
    } else if (killerFaction === 'canterlot') {
      if (spec.isHero) {
        state.canterlotEco.primary += 35;
      }
      // Purging Infected near Refugio OR shoulder-to-shoulder with Healthy defenders builds organic Trust!
      const nearRefugio = unit.x < state.biomeRefugioEnd + 240;
      const aidingHealthyAlly = state.units.some(
        (a) =>
          a.faction === 'healthy' &&
          a.hp > 0 &&
          a.elevation === unit.elevation &&
          Math.abs(a.x - unit.x) <= 220,
      );
      if (nearRefugio || aidingHealthyAlly) {
        const trustGain = spec.isHero ? 18 : nearRefugio ? 6 : 4;
        shiftCanterlotRefugioTrust(state, trustGain, (n, p) =>
          notifyDiplomacyTransition(state, n, p),
        );
      }
    }
    if (spec.isHero) {
      pushChronicle(state, `⚔ ${spec.name} ha sido abatido entre restos purulentos.`, 'info');
      applyMoraleDeltaNear(state, unit.x, 300, 'healthy', 18);
      triggerHeroFallDialogue(state, unit);
    }
  }

  // Pustule rupture splash on Bloater / Apex Chimera death (prevented if Cauterized!)
  if (spec.rupturesOnDeath && !cauterized) {
    const splashRad = unit.kind === 'apex_chimera' ? 94 : 65;
    const splashDmg = unit.kind === 'apex_chimera' ? 60 : 34;
    const splashViral = unit.kind === 'apex_chimera' ? 32 : 22;

    emitSound(state, 'pustule_burst', unit.x, 1.0);
    spawnDecal(state, unit.x, unit.z, 'bile_stain', 18, rng, unit.elevation);
    if (unit.elevation === 'valley') {
      addMyceliumAt(state, unit.x, 0.19, 62);
    }

    // Upward exploding pustule fountain (+vy!)
    for (let i = 0; i < 26; i++) {
      const a = rng.range(Math.PI * 0.08, Math.PI * 0.92);
      const s = rng.range(36, 130);
      spawnParticle(state, {
        x: unit.x + rng.range(-5, 5),
        y: 12,
        z: unit.z,
        elevation: unit.elevation,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s + rng.range(18, 45),
        size: rng.chance(0.4) ? 3 : 2,
        color: rng.pick([PAL.bileLight, PAL.bloodFresh, PAL.sporePale, PAL.bloodDark]),
        life: rng.range(0.45, 1.15),
        maxLife: 1.15,
        gravity: 215,
        kind: 'spore',
      });
    }

    for (const other of state.units) {
      if (other.id === unit.id || other.hp <= 0 || !areFactionsHostile(state, 'infected', other.faction)) {
        continue;
      }
      if (!canEngageElevation(unit.elevation, unit.x, other.elevation, other.x, false)) continue;
      if (Math.abs(other.x - unit.x) <= splashRad && other.altitude < 36) {
        damageUnit(state, other, splashDmg, 8, splashViral, 'infected', rng, undefined, {
          isSplash: true,
        });
      }
    }
    for (const node of state.buildNodes) {
      if (
        node.tower &&
        areFactionsHostile(state, 'infected', node.tower.faction) &&
        node.tower.elevation === unit.elevation &&
        Math.abs(node.x - unit.x) <= splashRad + 16
      ) {
        damageTower(state, node.tower, splashDmg * 1.25, 8, rng);
      }
    }
  }
}

export function damageTower(
  state: WorldState,
  tower: TowerStructure,
  rawDamage: number,
  armorPen: number,
  rng: SeededRng,
): void {
  if (tower.hp <= 0) return;
  const spec = TOWER_SPECS[tower.kind];
  const armor = Math.max(0, spec.armor - armorPen);
  const dmg = Math.max(3, rawDamage - armor * 0.65);
  tower.hp -= dmg;
  tower.hitFlash = 0.16;

  // Upward splinter / marble / flesh debris (+vy!)
  for (let i = 0; i < 5; i++) {
    spawnParticle(state, {
      x: tower.x + rng.range(-12, 12),
      y: rng.range(12, 36),
      z: 0.4,
      elevation: tower.elevation,
      vx: rng.range(-46, 46),
      vy: rng.range(28, 80),
      size: 2,
      color:
        tower.faction === 'canterlot'
          ? rng.pick([PAL.marbleLight, PAL.goldMid])
          : tower.faction === 'healthy'
            ? PAL.woodLight
            : PAL.fleshMid,
      life: 0.55,
      maxLife: 0.55,
      gravity: 210,
      kind: tower.faction === 'infected' ? 'gore' : 'dust',
    });
  }

  if (tower.hp <= 0) {
    const node = state.buildNodes.find((n) => n.id === tower.nodeId);
    if (node) {
      node.tower = null;
      const legacyNote = node.legacyKind ? ' (Ruina restaurable por Canterlot)' : '';
      pushChronicle(
        state,
        `Estructura destruida: ${spec.name} en ${node.label}.${legacyNote}`,
        tower.faction === state.playerFaction ? 'danger' : 'info',
      );
      emitSound(state, 'mortar_boom', tower.x, 0.75);
      spawnDecal(
        state,
        tower.x,
        0.45,
        tower.faction === 'infected' ? 'viscera' : 'scorch',
        18,
        rng,
        tower.elevation,
      );
    }
  }
}

export function damageBase(
  state: WorldState,
  base: MainBase,
  rawDamage: number,
  rng: SeededRng,
): void {
  if (base.hp <= 0 || state.winner) return;
  base.hp = Math.max(0, base.hp - rawDamage);
  base.hitFlash = 0.18;

  // Offscreen warning + threat horn when player's Main Base is under attack!
  if (state.playerFaction === base.faction) {
    const label =
      base.faction === 'healthy'
        ? 'BASTIÓN ATACADO'
        : base.faction === 'canterlot'
          ? '¡AGUJA ATACADA!'
          : 'NIDO ATACADO';
    pushThreatAlert(state, base.x, label, 'horror', 4.5);
    if (state.threatHornCooldown <= 0) {
      state.threatHornCooldown = 7.5;
      emitSound(state, 'threat_horn', base.x, 0.9);
    }
  }

  // Upward stone/marble/gore chunks (+vy!)
  for (let i = 0; i < 6; i++) {
    spawnParticle(state, {
      x: base.x + rng.range(-24, 24),
      y: rng.range(20, 62),
      z: 0.4,
      elevation: base.elevation,
      vx: rng.range(-60, 60),
      vy: rng.range(35, 95),
      size: 3,
      color:
        base.faction === 'canterlot'
          ? rng.pick([PAL.marbleLight, PAL.goldMid])
          : base.faction === 'healthy'
            ? PAL.boneShadow
            : PAL.bloodFresh,
      life: 0.65,
      maxLife: 0.65,
      gravity: 210,
      kind: base.faction === 'infected' ? 'gore' : 'dust',
    });
  }

  if (base.hp <= 0) {
    emitSound(state, 'mortar_boom', base.x, 1.0);
    if (state.mapPreset === 'classic_2way') {
      if (base.faction === 'healthy') {
        state.winner = 'infected';
        state.victoryReason =
          'El Bastión del Refugio ha caído. La plaga devora los últimos vestigios de Equestria.';
        pushChronicle(state, '☠ EL REFUGIO HA CAÍDO. VICTORIA DE LOS INFECTADOS.', 'horror');
      } else {
        state.winner = 'healthy';
        state.victoryReason =
          'El Corazón del Nido ha sido purgado hasta las cenizas. La cuarentena ha prevalecido.';
        pushChronicle(state, '☀ EL CORAZÓN DEL NIDO HA SIDO PURGADO. VICTORIA DEL REFUGIO.', 'info');
      }
      return;
    }

    // 3-way map base fall handling
    if (base.faction === 'healthy') {
      pushChronicle(state, '☠ El Bastión del Refugio ha caído en la guerra a tres bandos.', 'horror');
    } else if (base.faction === 'canterlot') {
      pushChronicle(state, '☠ El Trono de la Aguja de Canterlot se derrumba entre mármol y ceniza.', 'horror');
    } else {
      pushChronicle(state, '☀ El Corazón del Nido ha sido purgado hasta las cenizas.', 'info');
    }

    const aliveBases = getAllBases(state).filter((b) => b.hp > 0);
    if (aliveBases.length === 1) {
      const champ = aliveBases[0]!;
      state.winner = champ.faction;
      state.victoryReason =
        champ.faction === 'canterlot'
          ? 'La Aguja de Canterlot permanece inviolada sobre las cenizas del valle. El sello real prevalece.'
          : champ.faction === 'healthy'
            ? 'El Refugio ha sobrevivido al colapso de tres bandos y ha reclamado el valle.'
            : 'Ni el Refugio ni los sellos de Canterlot detuvieron la marea. La Plaga gobierna Equestria.';
    } else if (
      state.infectedBase.hp <= 0 &&
      state.healthyBase.hp > 0 &&
      state.canterlotBase &&
      state.canterlotBase.hp > 0 &&
      state.diplomacy.canterlotRefugioStance !== 'hostile'
    ) {
      // Both Refugio and Canterlot survived and are NOT hostile -> joint Purge victory!
      let victor: PlayableFaction;
      if (state.playerFaction === 'canterlot') {
        victor = 'canterlot';
      } else if (state.playerFaction === 'healthy') {
        victor = 'healthy';
      } else {
        // In Spectator mode, credit whichever surviving faction carried more kills/valor!
        const cKills = state.units
          .filter((u) => u.faction === 'canterlot')
          .reduce((acc, u) => acc + u.kills, 0);
        const hKills = state.units
          .filter((u) => u.faction === 'healthy')
          .reduce((acc, u) => acc + u.kills, 0);
        victor = cKills > hKills ? 'canterlot' : 'healthy';
      }
      state.winner = victor;
      state.victoryReason =
        state.diplomacy.canterlotRefugioStance === 'truce'
          ? 'Bajo Tregua Armada, el Refugio y los Remanentes de Canterlot purgaron juntos el Corazón del Nido.'
          : 'Con el Nido reducido a cenizas y paz armada bajo la Aguja, la cuarentena ha triunfado.';
    }
  }
}

export function damageCivilian(
  state: WorldState,
  civ: CivilianPony,
  damage: number,
  viral: number,
  rng: SeededRng,
): void {
  if (civ.state === 'dead' || civ.sheltered) return;
  civ.hp -= damage;
  civ.viralLoad = Math.min(100, civ.viralLoad + viral);
  civ.panic = 100;
  spawnGoreBurst(state, civ.x, 8, civ.z, 9, rng, false);

  if (state.playerFaction === 'healthy') {
    pushThreatAlert(state, civ.x, 'CIVILES BAJO ATAQUE', 'horror', 4.5);
    if (state.threatHornCooldown <= 0) {
      state.threatHornCooldown = 7.0;
      emitSound(state, 'threat_horn', civ.x, 0.85);
    }
  }

  if (civ.hp <= 0) {
    civ.state = 'dead';
    civ.hp = 0;
    state.stats.civiliansLost += 1;
    state.stats.civiliansAlive = Math.max(0, state.stats.civiliansAlive - 1);
    spawnDecal(state, civ.x, civ.z, 'blood_pool', 10, rng);
    createCorpse(
      state,
      {
        x: civ.x,
        z: civ.z,
        faction: 'healthy',
        tribe: civ.tribe,
        unitKind: 'civilian',
        coatColor: civ.coatColor,
        coatDark: civ.coatDark,
        maneColor: civ.maneColor,
        facing: civ.facing,
        biomass: 26,
        isBackground: true,
      },
      rng,
    );
    state.infectedEco.primary += 18;
    state.stats.biomassHarvested += 18;
    applyMoraleDeltaNear(state, civ.x, 380, 'healthy', -16);
    emitSound(state, 'civilian_panic', civ.x, 1.0);
    pushChronicle(state, `☠ ¡${civ.name} fue devorado antes de alcanzar el Búnker!`, 'horror');
  }
}

export function damageFauna(
  state: WorldState,
  fauna: DesertFauna,
  damage: number,
  attackerFaction: Faction,
  rng: SeededRng,
): void {
  if (fauna.hp <= 0) return;
  fauna.hp -= damage;
  fauna.hitFlash = 0.16;
  spawnGoreBurst(state, fauna.x, fauna.altitude + 6, fauna.z, 6, rng, false);

  if (fauna.hp <= 0) {
    createCorpse(
      state,
      {
        x: fauna.x,
        z: fauna.z,
        faction: 'neutral',
        tribe: 'fauna',
        unitKind: fauna.kind,
        coatColor: fauna.kind === 'amber_scorpion' ? PAL.amberMid : PAL.slateDark,
        coatDark: fauna.kind === 'amber_scorpion' ? PAL.amberDark : PAL.shadow,
        maneColor: PAL.ink,
        facing: fauna.facing,
        biomass: Math.round(fauna.biomassValue * 0.6),
      },
      rng,
    );
    spawnDecal(state, fauna.x, fauna.z, 'blood_pool', 7, rng);
    if (attackerFaction === 'infected') {
      const instantBio = Math.round(fauna.biomassValue * 0.5);
      state.infectedEco.primary += instantBio;
      state.stats.biomassHarvested += instantBio;
      spawnFloatingText(state, fauna.x, 16, `+${instantBio} BIO`, PAL.bloodBright, 1.0);
    } else if (attackerFaction === 'healthy' && fauna.kind === 'amber_scorpion') {
      state.healthyEco.secondary += 15;
      state.stats.amberHarvested += 15;
      spawnFloatingText(state, fauna.x, 16, '+15 ÁMBAR', PAL.amberGlint, 1.1);
    } else if (attackerFaction === 'canterlot' && fauna.kind === 'amber_scorpion') {
      state.canterlotEco.secondary += 12;
      spawnFloatingText(state, fauna.x, 16, '+12 ÉTER', PAL.goldBright, 1.1);
    }
  }
}

export function spawnProjectile(state: WorldState, p: Omit<Projectile, 'id'>): void {
  if (state.projectiles.length > 140) state.projectiles.shift();
  state.projectiles.push({
    ...p,
    id: allocateId(state),
  });
}

function projectileCanHitElevation(
  p: Projectile,
  targetElev: ElevationLayer,
  targetX: number,
  targetAltitude = 0,
): boolean {
  if (p.elevation === targetElev) return true;
  // Flying targets in open sky can always be struck by AA projectiles
  if (p.canHitAir && targetAltitude > 24) return true;
  // High-ground Mountain projectiles can strike down into the Valley, NEVER valley shots up through 66px cliff rock!
  if (p.elevation === 'mountain' && targetElev === 'valley') return true;
  return Math.abs(targetX - RAMP_FOOT_X) <= 72;
}

export function updateProjectiles(state: WorldState, dt: number, rng: SeededRng): void {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i]!;
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy -= p.gravity * dt;

    if (p.kind === 'mortar' || p.kind === 'fire_bomb') {
      if (rng.chance(0.65)) {
        spawnParticle(state, {
          x: p.x,
          y: p.y,
          z: p.z,
          elevation: p.elevation,
          vx: rng.range(-10, 10),
          vy: rng.range(8, 24),
          size: 2,
          color: rng.chance(0.5) ? PAL.tallowMid : PAL.slateLight,
          life: 0.35,
          maxLife: 0.35,
          gravity: -15,
          kind: 'smoke',
        });
      }
    } else if (p.kind === 'bile' || p.kind === 'spore_pod') {
      if (rng.chance(0.45)) {
        spawnParticle(state, {
          x: p.x,
          y: p.y,
          z: p.z,
          elevation: p.elevation,
          vx: rng.range(-8, 8),
          vy: rng.range(2, 12),
          size: 2,
          color: PAL.bileLight,
          life: 0.3,
          maxLife: 0.3,
          gravity: 40,
          kind: 'spore',
        });
      }
    } else if (p.kind === 'gold_lance') {
      if (rng.chance(0.55)) {
        spawnParticle(state, {
          x: p.x,
          y: p.y,
          z: p.z,
          elevation: p.elevation,
          vx: rng.range(-10, 10),
          vy: rng.range(-6, 12),
          size: 2,
          color: rng.chance(0.5) ? PAL.goldBright : PAL.goldPale,
          life: 0.22,
          maxLife: 0.22,
          gravity: 10,
          kind: 'spark',
        });
      }
    }

    let impacted = false;

    // Direct unit hits (including aerial targets even when splashRadius > 0, fixing apex_moth!)
    if (p.splashRadius <= 0 || p.canHitAir) {
      for (const u of state.units) {
        if (u.hp <= 0 || !areFactionsHostile(state, p.faction, u.faction)) continue;
        if (!p.canHitAir && u.altitude > 26) continue;
        if (p.splashRadius > 0 && u.altitude <= 20) continue; // ground splash handled at impact
        if (!projectileCanHitElevation(p, u.elevation, u.x, u.altitude)) continue;
        const dx = Math.abs(u.x - p.x);
        const pWorldY = getElevationOffsetY(p.elevation, p.x) + p.y;
        const uWorldY = getElevationOffsetY(u.elevation, u.x) + u.altitude + 12;
        const dy = Math.abs(uWorldY - pWorldY);
        if (dx <= UNIT_SPECS[u.kind].radius + 8 && dy <= 28) {
          if (p.splashRadius > 0) {
            resolveSplashImpact(state, p, rng);
          } else {
            const attackerUnit = p.attackerId
              ? state.units.find((x) => x.id === p.attackerId && x.hp > 0)
              : undefined;
            damageUnit(state, u, p.damage, p.armorPen, p.viralInflict, p.faction, rng, attackerUnit, {
              cauterize: p.cauterize,
              slowDuration: p.slowDuration,
            });
            if (p.cauterize && u.elevation === 'valley') {
              addMyceliumAt(state, u.x, -0.08, 40);
            }
          }
          impacted = true;
          break;
        }
      }
    }

    if (!impacted && p.splashRadius <= 0) {
      for (const node of state.buildNodes) {
        if (node.tower && areFactionsHostile(state, p.faction, node.tower.faction)) {
          if (!projectileCanHitElevation(p, node.tower.elevation, node.x)) continue;
          if (Math.abs(node.x - p.x) <= 24 && p.y <= 58) {
            damageTower(state, node.tower, p.damage, p.armorPen, rng);
            impacted = true;
            break;
          }
        }
      }
    }

    if (!impacted && p.splashRadius <= 0) {
      for (const enemyBase of getHostileBases(state, p.faction)) {
        if (!projectileCanHitElevation(p, enemyBase.elevation, enemyBase.x)) continue;
        if (Math.abs(enemyBase.x - p.x) <= 48 && p.y <= 88) {
          damageBase(state, enemyBase, p.damage, rng);
          impacted = true;
          break;
        }
      }
    }

    // Ground impact (especially for mortars, spore pods, fire bombs)
    if (!impacted && (p.y <= 2 || p.life <= 0)) {
      impacted = true;
      if (p.splashRadius > 0) {
        resolveSplashImpact(state, p, rng);
      }
    }

    if (impacted) {
      state.projectiles.splice(i, 1);
    }
  }
}

function resolveSplashImpact(state: WorldState, p: Projectile, rng: SeededRng): void {
  const attackerUnit = p.attackerId
    ? state.units.find((x) => x.id === p.attackerId && x.hp > 0)
    : undefined;
  emitSound(state, p.kind === 'spore_pod' ? 'pustule_burst' : 'mortar_boom', p.x, 0.9);
  spawnDecal(
    state,
    p.x,
    p.z,
    p.kind === 'spore_pod' ? 'bile_stain' : 'scorch',
    p.kind === 'mortar' ? 16 : 13,
    rng,
    p.elevation,
  );

  // Upward explosion fountain (+vy!)
  for (let i = 0; i < 18; i++) {
    const a = rng.range(Math.PI * 0.08, Math.PI * 0.92);
    const spd = rng.range(42, 130);
    spawnParticle(state, {
      x: p.x + rng.range(-6, 6),
      y: 4,
      z: p.z,
      elevation: p.elevation,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd + rng.range(16, 40),
      size: rng.chance(0.4) ? 3 : 2,
      color:
        p.kind === 'spore_pod'
          ? rng.pick([PAL.bileLight, PAL.bloodFresh, PAL.sporePale])
          : p.faction === 'canterlot'
            ? rng.pick([PAL.goldBright, PAL.goldPale, PAL.tallowBright])
            : rng.pick([PAL.tallowBright, PAL.tallowMid, PAL.rustMid, PAL.slateLight]),
      life: rng.range(0.4, 0.95),
      maxLife: 0.95,
      gravity: 225,
      kind: p.kind === 'spore_pod' ? 'spore' : 'fire',
    });
  }

  for (const u of state.units) {
    if (u.hp <= 0 || !areFactionsHostile(state, p.faction, u.faction)) continue;
    if (u.altitude > 32 && !p.canHitAir) continue;
    if (u.elevation !== p.elevation && !(p.canHitAir && u.altitude > 24)) continue;
    const dist = Math.abs(u.x - p.x);
    if (dist <= p.splashRadius) {
      const falloff = 1 - (dist / p.splashRadius) * 0.45;
      damageUnit(
        state,
        u,
        p.damage * falloff,
        p.armorPen,
        p.viralInflict * falloff,
        p.faction,
        rng,
        attackerUnit,
        { cauterize: p.kind === 'fire_bomb' || p.cauterize, isSplash: true },
      );
    }
  }

  for (const node of state.buildNodes) {
    if (
      node.tower &&
      areFactionsHostile(state, p.faction, node.tower.faction) &&
      node.tower.elevation === p.elevation
    ) {
      if (Math.abs(node.x - p.x) <= p.splashRadius + 20) {
        damageTower(state, node.tower, p.damage * 0.95, p.armorPen, rng);
      }
    }
  }

  for (const enemyBase of getHostileBases(state, p.faction)) {
    if (enemyBase.elevation === p.elevation && Math.abs(enemyBase.x - p.x) <= p.splashRadius + 40) {
      damageBase(state, enemyBase, p.damage * 0.85, rng);
    }
  }

  // Incendiary bombs burn corpses, cleanse corrupted veins, scorch burrow telegraphs & shrink mycelium!
  if (p.kind === 'fire_bomb' || p.kind === 'mortar') {
    for (const c of state.corpses) {
      if (!c.incinerated && c.elevation === p.elevation && Math.abs(c.x - p.x) <= p.splashRadius) {
        c.incinerated = true;
        c.burnedTimer = 2.8;
        state.stats.corpsesIncinerated += 1;
      }
    }
    if (p.kind === 'fire_bomb' && p.elevation === 'valley') {
      addMyceliumAt(state, p.x, -0.35, p.splashRadius);
      for (const v of state.veins) {
        if (v.corrupted && Math.abs(v.x - p.x) <= p.splashRadius + 20) {
          v.corruptProgress = Math.max(0, v.corruptProgress - 45);
          if (v.corruptProgress <= 0) {
            v.corrupted = false;
            spawnFloatingText(state, v.x, 28, 'VETA PURIFICADA', PAL.amberGlint, 1.4);
          }
        }
      }
      for (const z of state.zoneEffects) {
        if (z.kind === 'burrow_telegraph' && Math.abs(z.x - p.x) <= p.splashRadius + 25) {
          z.scorched = true;
        }
      }
    }
  } else if (p.kind === 'spore_pod' && p.elevation === 'valley') {
    addMyceliumAt(state, p.x, 0.16, 65);
  }

  alertNearbyInfected(state, p.x, 240);
}
