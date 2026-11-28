import { UNIT_SPECS } from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { emitSound, pushChronicle, spawnUnit } from '../core/state';
import type { CombatUnit, InfectedUnitKind, WorldState } from '../core/types';
import {
  addMyceliumAt,
  applyMoraleDeltaNear,
  getMyceliumAt,
  spawnDecal,
  spawnFloatingText,
  spawnGoreBurst,
  spawnParticle,
} from './combat';

/**
 * Updates live Viral Load incubation on healthy ponies, coughing symptoms,
 * live grotesque transformations into hostile Infected, and corpse decay / reanimation.
 */
export function updateContagionAndCorpses(
  state: WorldState,
  dt: number,
  rng: SeededRng,
): void {
  // 1. Live viral progression on healthy units
  for (let i = state.units.length - 1; i >= 0; i--) {
    const u = state.units[i]!;
    if (u.hp <= 0 || u.faction !== 'healthy') continue;

    // Environmental exposure: Spore Rain or standing on heavy Mycelium
    const myc = getMyceliumAt(state, u.x);
    let envViralRate = 0;
    if (myc > 0.35 && u.altitude < 16) {
      envViralRate += myc * 1.45;
    }
    if (state.weather === 'spore_rain' && u.x > 460) {
      envViralRate += 1.15 * state.weatherIntensity;
    }
    if (envViralRate > 0 && u.kind !== 'purifier' && u.kind !== 'hero_crown') {
      u.viralLoad = Math.min(100, u.viralLoad + envViralRate * dt);
    }

    // Active incubation progression once past Stage I threshold (>= 30%)
    if (u.viralLoad >= 30 && u.state !== 'mutating') {
      const incubationRate = u.viralLoad >= 65 ? 2.4 : 1.1;
      u.viralLoad = Math.min(100, u.viralLoad + incubationRate * dt);

      // Visible symptoms: coughing dark spores/blood & morale drain
      u.coughTimer -= dt;
      if (u.coughTimer <= 0) {
        u.coughTimer = u.viralLoad >= 65 ? rng.range(1.1, 2.0) : rng.range(2.6, 4.4);
        emitSound(state, 'cough', u.x, 0.55);
        u.speechGlyph = u.viralLoad >= 65 ? '☠' : '...';
        u.speechTimer = 0.9;
        for (let k = 0; k < 4; k++) {
          spawnParticle(state, {
            x: u.x + u.facing * 8,
            y: u.altitude + 14,
            z: u.z,
            vx: u.facing * rng.range(12, 28),
            vy: rng.range(4, 18),
            size: 2,
            color: u.viralLoad >= 65 ? PAL.bloodMid : PAL.bileLight,
            life: 0.55,
            maxLife: 0.55,
            gravity: 35,
            kind: 'cough',
          });
        }
        // Nearby healthy units lose morale watching an ally cough blood
        if (u.viralLoad >= 65) {
          applyMoraleDeltaNear(state, u.x, 90, 'healthy', -4);
        }
      }

      // Trigger LIVE MUTATION at 100% Viral Load!
      if (u.viralLoad >= 100) {
        u.state = 'mutating';
        u.mutationTimer = 1.8;
        u.vx = 0;
        u.vz = 0;
        u.speechGlyph = '☠';
        u.speechTimer = 1.8;
        emitSound(state, 'mutation', u.x, 1.0);
        spawnFloatingText(state, u.x, 28, '¡MUTACIÓN!', PAL.bloodBright, 1.6);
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
          y: u.altitude + rng.range(4, 18),
          z: u.z,
          vx: rng.range(-30, 30),
          vy: rng.range(10, 48),
          size: 2,
          color: rng.pick([PAL.bloodBright, PAL.bileLight, PAL.fleshMid]),
          life: 0.45,
          maxLife: 0.45,
          gravity: 160,
          kind: 'gore',
        });
      }
      if (u.mutationTimer <= 0) {
        completeLiveMutation(state, u, rng);
      }
    }
  }

  // 2. Corpse decay, incineration & mycelium reanimation
  for (let i = state.corpses.length - 1; i >= 0; i--) {
    const c = state.corpses[i]!;
    if (c.incinerated) {
      c.burnedTimer -= dt;
      if (rng.chance(0.35)) {
        spawnParticle(state, {
          x: c.x + rng.range(-5, 5),
          y: 4,
          z: c.z,
          vx: rng.range(-6, 6),
          vy: rng.range(18, 42),
          size: 2,
          color: rng.pick([PAL.tallowBright, PAL.tallowMid, PAL.slateLight]),
          life: 0.45,
          maxLife: 0.45,
          gravity: -18,
          kind: 'fire',
        });
      }
      if (c.burnedTimer <= 0) {
        spawnDecal(state, c.x, c.z, 'scorch', 8, rng);
        state.corpses.splice(i, 1);
      }
      continue;
    }

    c.decayTimer -= dt;
    if (c.decayTimer <= 0 || c.biomassRemaining <= 0) {
      state.corpses.splice(i, 1);
      continue;
    }

    // Healthy pony corpses lying on heavy mycelium or during spore rain slowly reanimate!
    if (c.faction === 'healthy' && c.tribe !== 'fauna') {
      const myc = getMyceliumAt(state, c.x);
      let reanimRate = 0;
      if (myc > 0.3) reanimRate += 4.8 * myc;
      if (state.weather === 'spore_rain') reanimRate += 3.2;
      if (state.isNight) reanimRate *= 1.35;

      if (reanimRate > 0) {
        c.reanimateProgress += reanimRate * dt;
        if (c.reanimateProgress >= 100) {
          const risenKind: InfectedUnitKind =
            c.tribe === 'pegasus'
              ? 'winged_stalker'
              : c.tribe === 'unicorn'
                ? 'spore_weaver'
                : 'erratic';
          const risen = spawnUnit(state, risenKind, c.x, rng, {
            z: c.z,
            alerted: true,
            stance: 'advance',
          });
          risen.hp = Math.round(risen.maxHp * 0.72);
          spawnGoreBurst(state, c.x, 8, c.z, 10, rng, true);
          spawnFloatingText(state, c.x, 22, '¡REANIMADO!', PAL.bileLight, 1.3);
          emitSound(state, 'mutation', c.x, 0.75);
          state.corpses.splice(i, 1);
        }
      }
    }
  }
}

function completeLiveMutation(state: WorldState, victim: CombatUnit, rng: SeededRng): void {
  const newKind: InfectedUnitKind =
    victim.tribe === 'pegasus'
      ? 'winged_stalker'
      : victim.tribe === 'unicorn'
        ? 'spore_weaver'
        : victim.kind === 'guard'
          ? 'ripper'
          : 'erratic';

  victim.hp = 0;
  state.stats.healthyLost += 1;
  state.stats.liveMutations += 1;

  spawnGoreBurst(state, victim.x, victim.altitude + 12, victim.z, 22, rng, true);
  spawnDecal(state, victim.x, victim.z, 'viscera', 12, rng);
  addMyceliumAt(state, victim.x, 0.14);

  const mutant = spawnUnit(state, newKind, victim.x, rng, {
    z: victim.z,
    alerted: true,
    stance: 'advance',
    name: `${victim.name} (Mutado)`,
  });
  mutant.frenzyTimer = 5;

  // Massive local morale shock + civilian panic if near Refugio!
  applyMoraleDeltaNear(state, victim.x, 220, 'healthy', -22);
  if (victim.x < 1180) {
    state.bunker.alarmTimer = Math.max(state.bunker.alarmTimer, 10);
    pushChronicle(
      state,
      `☠ ¡BROTE INTERNO! ${victim.name} mutó dentro del Refugio. ¡Los civiles huyen!`,
      'horror',
    );
  }
}

/**
 * Grim Quarantine Action: immediately execute an infected Healthy unit before it turns.
 * Prevents live mutation & incinerates the body at the cost of a small local morale dip.
 */
export function executeQuarantineSacrifice(
  state: WorldState,
  unitId: number,
  rng: SeededRng,
): boolean {
  const u = state.units.find((x) => x.id === unitId && x.hp > 0 && x.faction === 'healthy');
  if (!u || u.viralLoad < 25) return false;

  u.hp = 0;
  state.stats.healthyLost += 1;
  state.stats.quarantineExecutions += 1;
  state.stats.corpsesIncinerated += 1;

  emitSound(state, 'quarantine_exec', u.x, 0.95);
  spawnGoreBurst(state, u.x, u.altitude + 10, u.z, 10, rng, false);
  spawnDecal(state, u.x, u.z, 'scorch', 10, rng);
  spawnFloatingText(state, u.x, 26, 'PURGADO', PAL.tallowBright, 1.4);
  applyMoraleDeltaNear(state, u.x, 120, 'healthy', -6);
  pushChronicle(
    state,
    `Protocolo de Cuarentena aplicado sobre ${u.name}. Contagio contenido.`,
    'warn',
  );
  return true;
}
