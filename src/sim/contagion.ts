import { UNIT_SPECS } from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { emitSound, pushChronicle, pushThreatAlert, spawnUnit } from '../core/state';
import type { CombatUnit, InfectedUnitKind, WorldState } from '../core/types';
import {
  addMyceliumAt,
  applyMoraleDeltaNear,
  getMyceliumAt,
  getViralResistance,
  isLitAt,
  spawnDecal,
  spawnFloatingText,
  spawnGoreBurst,
  spawnParticle,
} from './combat';
import { triggerHeroFallDialogue } from './dialogue';

/**
 * Updates live Viral Load incubation on healthy ponies, coughing symptoms,
 * live grotesque transformations into hostile Infected, Canterlot mask filtration,
 * and corpse decay / reanimation.
 */
export function updateContagionAndCorpses(
  state: WorldState,
  dt: number,
  rng: SeededRng,
): void {
  // 1. Live viral progression on healthy units & active mask filtration on Canterlot elites
  for (let i = state.units.length - 1; i >= 0; i--) {
    const u = state.units[i]!;
    if (u.hp <= 0) continue;

    if (u.faction === 'canterlot') {
      if (u.viralLoad > 0) {
        u.viralLoad = Math.max(0, u.viralLoad - 4.0 * dt);
      }
      continue;
    }

    if (u.faction !== 'healthy') continue;

    const lit = isLitAt(state, u.x);
    const res = getViralResistance(u);

    // Environmental exposure: Spore Rain ONLY outside Sanctuary cover, mitigated by light!
    const myc = u.elevation === 'valley' ? getMyceliumAt(state, u.x) : 0;
    let envViralRate = 0;
    if (myc > 0.35 && u.altitude < 16) {
      envViralRate += myc * 1.35 * (lit ? 0.5 : 1.0);
    }
    if (state.weather === 'spore_rain' && u.x > state.biomeRefugioEnd - 60) {
      envViralRate += 0.95 * state.weatherIntensity * (lit ? 0.3 : 1.0);
    }

    if (envViralRate > 0) {
      u.viralLoad = Math.min(100, u.viralLoad + envViralRate * res * dt);
    } else if (u.viralLoad > 0 && u.viralLoad < 34 && (u.x < state.biomeRefugioEnd || lit)) {
      // Natural immune recovery of mild exposure (<34%) inside safe/lit areas!
      u.viralLoad = Math.max(0, u.viralLoad - 1.0 * dt);
    }

    // Active incubation progression once past Stage I threshold (>= 34%)
    if (u.viralLoad >= 34 && u.state !== 'mutating') {
      const incubationRate = (u.viralLoad >= 68 ? 1.65 : 0.8) * res;
      u.viralLoad = Math.min(100, u.viralLoad + incubationRate * dt);

      // Visible symptoms: coughing dark spores/blood & morale drain
      u.coughTimer -= dt;
      if (u.coughTimer <= 0) {
        u.coughTimer = u.viralLoad >= 68 ? rng.range(1.3, 2.2) : rng.range(2.9, 4.7);
        emitSound(state, 'cough', u.x, 0.55);
        u.speechGlyph = u.viralLoad >= 68 ? '☠' : '...';
        u.speechTimer = 0.9;
        for (let k = 0; k < 4; k++) {
          spawnParticle(state, {
            x: u.x + u.facing * 8,
            y: u.altitude + 14,
            z: u.z,
            elevation: u.elevation,
            vx: u.facing * rng.range(12, 28),
            vy: rng.range(10, 26),
            size: 2,
            color: u.viralLoad >= 68 ? PAL.bloodMid : PAL.bileLight,
            life: 0.55,
            maxLife: 0.55,
            gravity: 55,
            kind: 'cough',
          });
        }
        if (u.viralLoad >= 68) {
          applyMoraleDeltaNear(state, u.x, 85, 'healthy', -3);
        }
      }

      // Trigger LIVE MUTATION at 100% Viral Load!
      if (u.viralLoad >= 100) {
        u.state = 'mutating';
        u.mutationTimer = 2.0;
        u.vx = 0;
        u.vz = 0;
        u.speechGlyph = '☠';
        u.speechTimer = 2.0;
        emitSound(state, 'mutation', u.x, 1.0);
        spawnFloatingText(state, u.x, 28, '¡MUTACIÓN!', PAL.bloodBright, 1.6, u.elevation);
        pushThreatAlert(state, u.x, 'MUTACIÓN EN VIVO', 'horror', 5.0);
        pushChronicle(
          state,
          `☠ ¡${u.name} (${UNIT_SPECS[u.kind].shortName}) está mutando en vivo!`,
          'horror',
        );
      }
    }

    // Active violent mutation countdown
    if (u.state === 'mutating') {
      u.mutationTimer -= dt;
      if (rng.chance(0.45)) {
        spawnParticle(state, {
          x: u.x + rng.range(-6, 6),
          y: u.altitude + rng.range(6, 18),
          z: u.z,
          elevation: u.elevation,
          vx: rng.range(-36, 36),
          vy: rng.range(24, 65),
          size: 2,
          color: rng.pick([PAL.bloodBright, PAL.bileLight, PAL.fleshMid]),
          life: 0.5,
          maxLife: 0.5,
          gravity: 190,
          kind: 'gore',
        });
      }
      if (u.mutationTimer <= 0) {
        completeLiveMutation(state, u, rng);
      }
    }
  }

  // 2. Corpse decay, incineration & mycelium reanimation
  let infPop = state.units.filter((u) => u.faction === 'infected' && u.hp > 0).length;
  for (let i = state.corpses.length - 1; i >= 0; i--) {
    const c = state.corpses[i]!;
    if (c.incinerated) {
      c.burnedTimer -= dt;
      if (rng.chance(0.4)) {
        spawnParticle(state, {
          x: c.x + rng.range(-6, 6),
          y: 5,
          z: c.z,
          elevation: c.elevation,
          vx: rng.range(-7, 7),
          vy: rng.range(20, 46),
          size: 2,
          color: rng.pick([PAL.tallowBright, PAL.tallowMid, PAL.slateLight]),
          life: 0.5,
          maxLife: 0.5,
          gravity: -16,
          kind: rng.chance(0.45) ? 'smoke' : 'fire',
        });
      }
      if (c.burnedTimer <= 0) {
        spawnDecal(state, c.x, c.z, 'scorch', 9, rng, c.elevation);
        state.corpses.splice(i, 1);
      }
      continue;
    }

    c.decayTimer -= dt;
    if (c.decayTimer <= 0 || c.biomassRemaining <= 0) {
      state.corpses.splice(i, 1);
      continue;
    }

    // Healthy pony corpses lying on unlit valley mycelium slowly reanimate!
    if (
      c.faction === 'healthy' &&
      c.elevation === 'valley' &&
      c.tribe !== 'fauna' &&
      !isLitAt(state, c.x, c.elevation) &&
      infPop < state.infectedEco.populationCap
    ) {
      const myc = getMyceliumAt(state, c.x);
      let reanimRate = 0;
      if (myc > 0.32) reanimRate += 3.0 * myc;
      if (state.weather === 'spore_rain' && c.x > state.biomeRefugioEnd) reanimRate += 1.8;
      if (state.isNight) reanimRate *= 1.25;

      if (reanimRate > 0) {
        c.reanimateProgress += reanimRate * dt;
        if (c.reanimateProgress >= 75 && rng.chance(0.2)) {
          spawnParticle(state, {
            x: c.x + rng.range(-5, 5),
            y: 6,
            z: c.z,
            elevation: c.elevation,
            vx: rng.range(-16, 16),
            vy: rng.range(18, 42),
            size: 2,
            color: rng.pick([PAL.bileLight, PAL.bloodBright]),
            life: 0.4,
            maxLife: 0.4,
            gravity: 110,
            kind: 'spore',
          });
        }
        if (c.reanimateProgress >= 100) {
          const risenKind: InfectedUnitKind =
            c.tribe === 'pegasus'
              ? 'winged_stalker'
              : c.tribe === 'unicorn'
                ? 'spore_weaver'
                : 'erratic';
          const risen = spawnUnit(state, risenKind, c.x, rng, {
            z: c.z,
            elevation: c.elevation,
            alerted: true,
            stance: 'advance',
          });
          risen.hp = Math.round(risen.maxHp * 0.62);
          infPop += 1;
          spawnGoreBurst(state, c.x, 8, c.z, 12, rng, true, c.elevation);
          spawnFloatingText(state, c.x, 22, '¡REANIMADO!', PAL.bileLight, 1.3, c.elevation);
          emitSound(state, 'mutation', c.x, 0.75);
          state.corpses.splice(i, 1);
        }
      }
    }
  }
}

function completeLiveMutation(state: WorldState, victim: CombatUnit, rng: SeededRng): void {
  // Phase I guards mutate into Erráticos (Rippers only from Phase II+ to prevent unfair early snowballs!)
  const newKind: InfectedUnitKind =
    victim.tribe === 'pegasus'
      ? 'winged_stalker'
      : victim.tribe === 'unicorn'
        ? 'spore_weaver'
        : victim.kind === 'guard' && state.outbreakPhase >= 2
          ? 'ripper'
          : 'erratic';

  victim.hp = 0;
  state.stats.healthyLost += 1;
  state.stats.liveMutations += 1;
  if (UNIT_SPECS[victim.kind].isHero) {
    triggerHeroFallDialogue(state, victim);
    pushChronicle(state, `☠ ¡TRAGEDIA! ${victim.name} sucumbió a la infección en el frente.`, 'horror');
  }

  spawnGoreBurst(state, victim.x, victim.altitude + 12, victim.z, 24, rng, true, victim.elevation);
  spawnDecal(state, victim.x, victim.z, 'viscera', 13, rng, victim.elevation);
  if (victim.elevation === 'valley') {
    addMyceliumAt(state, victim.x, 0.1, 45);
  }

  const mutant = spawnUnit(state, newKind, victim.x, rng, {
    z: victim.z,
    elevation: victim.elevation,
    alerted: true,
    stance: 'advance',
    name: `${victim.name} (Mutado)`,
  });
  mutant.hp = Math.round(mutant.maxHp * 0.75);
  mutant.frenzyTimer = 3.0;

  applyMoraleDeltaNear(state, victim.x, 180, 'healthy', -12);
  if (victim.x < state.biomeRefugioEnd && victim.elevation === 'valley') {
    state.bunker.alarmTimer = Math.max(state.bunker.alarmTimer, 10);
    pushThreatAlert(state, victim.x, 'BROTE EN REFUGIO', 'horror', 6.0);
    pushChronicle(
      state,
      `☠ ¡BROTE INTERNO! ${victim.name} mutó dentro del Refugio. ¡Los civiles huyen!`,
      'horror',
    );
  }
}

export function executeQuarantineSacrifice(
  state: WorldState,
  unitId: number,
  rng: SeededRng,
): boolean {
  const u = state.units.find((x) => x.id === unitId && x.hp > 0 && x.faction === 'healthy');
  if (!u || u.viralLoad < 25 || UNIT_SPECS[u.kind].isHero) return false;

  u.hp = 0;
  state.stats.healthyLost += 1;
  state.stats.quarantineExecutions += 1;
  state.stats.corpsesIncinerated += 1;

  emitSound(state, 'quarantine_exec', u.x, 0.95);
  spawnGoreBurst(state, u.x, u.altitude + 10, u.z, 12, rng, false, u.elevation);
  spawnDecal(state, u.x, u.z, 'scorch', 10, rng, u.elevation);
  spawnFloatingText(state, u.x, 26, 'PURGADO', PAL.tallowBright, 1.4, u.elevation);
  applyMoraleDeltaNear(state, u.x, 120, 'healthy', -6);
  pushChronicle(
    state,
    `Protocolo de Cuarentena aplicado sobre ${u.name}. Contagio contenido.`,
    'warn',
  );
  return true;
}
