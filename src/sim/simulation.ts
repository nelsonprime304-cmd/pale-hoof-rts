import {
  ABILITY_SPECS,
  DAY_CYCLE_SECONDS,
  MYCELIUM_SEGMENTS,
} from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { emitSound, pushChronicle } from '../core/state';
import type { AbilityId, WorldState } from '../core/types';
import { updateCivilians, updateFauna } from './backgroundAI';
import { addMyceliumAt, damageUnit, spawnParticle, updateProjectiles } from './combat';
import { updateCommanderAI } from './commanderAI';
import { updateContagionAndCorpses } from './contagion';
import { updateTowersAndBases } from './towers';
import { updateUnits } from './unitAI';

/**
 * Advances the entire deterministic 3-biome RTS world by `dt` seconds.
 * Pure simulation (zero DOM/Canvas coupling) so it can be unit-tested at 1000x speed!
 */
export function stepSimulation(state: WorldState, dt: number, rng: SeededRng): void {
  if (state.paused || state.tacticalPause || state.winner) return;

  state.time += dt;
  state.tick += 1;

  // 1. Day/Night cycle & smooth Blood-Moon darkness curve
  updateDayNightCycle(state, dt);

  // 2. Outbreak Phase progression (Phases I -> IV)
  updateOutbreakPhase(state);

  // 3. Desert Weather system (Clear / Sandstorm / Spore Rain)
  updateWeather(state, dt, rng);

  // 4. Ability Cooldowns & Active Zone Effects (Incendiary Fire, Miasma Cloud, Solar Ward)
  updateAbilitiesAndZones(state, dt, rng);

  // 5. Passive & Asymmetric Vein/Mycelium Economy
  updateEconomyAndVeins(state, dt, rng);

  // 6. Living Background Ecosystems (Sanctuary Civilians & Desert Fauna)
  updateCivilians(state, dt, rng);
  updateFauna(state, dt, rng);

  // 7. Individual Pony Combat AI, Contagion/Mutations, Towers & Projectiles
  updateUnits(state, dt, rng);
  updateContagionAndCorpses(state, dt, rng);
  updateTowersAndBases(state, dt, rng);
  updateProjectiles(state, dt, rng);

  // 8. Strategic AI Commanders (for whichever faction(s) are AI-controlled)
  updateCommanderAI(state, dt, rng);

  // 9. Update Props shake, Beacons, Particles & Floating Texts
  updateTransientEffects(state, dt);
}

function updateDayNightCycle(state: WorldState, dt: number): void {
  const prevNight = state.isNight;
  state.dayTime += dt / DAY_CYCLE_SECONDS;
  if (state.dayTime >= 1) {
    state.dayTime -= 1;
    state.dayNumber += 1;
    pushChronicle(state, `☀ Amanece el Día ${state.dayNumber} sobre el Refugio.`, 'info');
  }

  // Smooth darkness curve: 0 during day (0.08..0.52), rising at dusk (0.52..0.64), full blood moon night (0.64..0.94), dawn (0.94..0.08)
  const t = state.dayTime;
  let dark = 0;
  if (t >= 0.52 && t < 0.64) {
    dark = (t - 0.52) / 0.12;
  } else if (t >= 0.64 && t < 0.94) {
    dark = 1;
  } else if (t >= 0.94) {
    dark = 1 - (t - 0.94) / 0.14;
  } else if (t < 0.08) {
    dark = (0.08 - t) / 0.14;
  }
  state.darkness = Math.max(0, Math.min(1, dark));
  state.isNight = state.darkness >= 0.55;

  if (!prevNight && state.isNight) {
    pushChronicle(
      state,
      '☾ Cae la Luna de Sangre. Enciendan los faros: los Infectados se vuelven más feroces.',
      'horror',
    );
    emitSound(state, 'phase_shift', 1800, 0.75);
  }
}

function updateOutbreakPhase(state: WorldState): void {
  const score =
    state.time * 0.65 +
    (state.stats.healthyLost + state.stats.infectedSlain) * 3.8 +
    state.stats.liveMutations * 12 +
    state.myceliumPercent * 1.4;

  let targetPhase: 1 | 2 | 3 | 4 = state.outbreakPhase;
  if (score >= 310) targetPhase = 4;
  else if (score >= 195) targetPhase = 3;
  else if (score >= 85) targetPhase = 2;

  if (targetPhase > state.outbreakPhase) {
    state.outbreakPhase = targetPhase;
    state.stats.maxPhaseReached = Math.max(state.stats.maxPhaseReached, targetPhase);
    emitSound(state, 'phase_shift', 1800, 0.95);
    const msgs: Record<1 | 2 | 3 | 4, string> = {
      1: 'FASE I DEL BROTE.',
      2: '⚠ FASE II DEL BROTE: Purificadores, Desgarradores, Faros, Obuses y Héroes Ápex I desbloqueados.',
      3: '☠ FASE III — COLAPSO: Arcanista de la Corona y Paciente Cero: Coloso Quimérico disponibles.',
      4: '☠ FASE IV — JUICIO DE CENIZA: Infección total; velocidad de producción y ferocidad al límite.',
    };
    pushChronicle(state, msgs[targetPhase], targetPhase >= 3 ? 'horror' : 'warn');
  }
}

function updateWeather(state: WorldState, dt: number, rng: SeededRng): void {
  state.weatherTimer -= dt;
  if (state.weatherTimer <= 0) {
    const roll = rng.next();
    if (state.weather !== 'clear' && roll < 0.62) {
      state.weather = 'clear';
      state.weatherTimer = rng.range(38, 62);
      pushChronicle(state, 'El cielo del Desierto vuelve a despejarse entre cenizas.', 'info');
    } else if (roll < 0.54) {
      state.weather = 'sandstorm';
      state.weatherTimer = rng.range(28, 46);
      pushChronicle(
        state,
        '🌪 Tormenta de Arena en el Desierto Neutral: visibilidad y alcance reducidos.',
        'warn',
      );
    } else {
      state.weather = 'spore_rain';
      state.weatherTimer = rng.range(26, 42);
      pushChronicle(
        state,
        '☣ Lluvia de Esporas sobre el frente: aumenta la Carga Viral a cielo abierto.',
        'horror',
      );
    }
  }

  const targetIntensity = state.weather === 'clear' ? 0 : 1;
  state.weatherIntensity += (targetIntensity - state.weatherIntensity) * Math.min(1, dt * 0.6);
}

function updateAbilitiesAndZones(state: WorldState, dt: number, rng: SeededRng): void {
  for (const id of Object.keys(ABILITY_SPECS) as AbilityId[]) {
    if (state.abilityCooldowns[id] > 0) {
      state.abilityCooldowns[id] = Math.max(0, state.abilityCooldowns[id] - dt);
    }
  }

  for (let i = state.zoneEffects.length - 1; i >= 0; i--) {
    const z = state.zoneEffects[i]!;
    z.life -= dt;
    z.tickTimer -= dt;

    if (z.kind === 'incendiary_fire' && rng.chance(0.55)) {
      spawnParticle(state, {
        x: z.x + rng.range(-z.radius, z.radius),
        y: rng.range(2, 12),
        z: rng.range(0.15, 0.85),
        vx: rng.range(-12, 12),
        vy: rng.range(24, 58),
        size: rng.chance(0.4) ? 3 : 2,
        color: rng.pick([PAL.tallowBright, PAL.tallowMid, PAL.rustMid]),
        life: 0.5,
        maxLife: 0.5,
        gravity: -16,
        kind: 'fire',
      });
    } else if (z.kind === 'miasma_cloud' && rng.chance(0.45)) {
      spawnParticle(state, {
        x: z.x + rng.range(-z.radius, z.radius),
        y: rng.range(4, 34),
        z: rng.range(0.15, 0.85),
        vx: rng.range(-14, 14),
        vy: rng.range(4, 16),
        size: 3,
        color: rng.pick([PAL.bileLight, PAL.sporePale, PAL.bileMid]),
        life: 0.75,
        maxLife: 0.75,
        gravity: -4,
        kind: 'spore',
      });
    }

    if (z.tickTimer <= 0) {
      z.tickTimer = 0.5;
      if (z.kind === 'incendiary_fire') {
        addMyceliumAt(state, z.x, -0.06);
        for (const u of state.units) {
          if (u.faction === 'infected' && u.hp > 0 && Math.abs(u.x - z.x) <= z.radius && u.altitude < 26) {
            damageUnit(state, u, 14, 10, 0, 'healthy', rng);
          }
        }
        for (const c of state.corpses) {
          if (!c.incinerated && Math.abs(c.x - z.x) <= z.radius) {
            c.incinerated = true;
            c.burnedTimer = 1.5;
            state.stats.corpsesIncinerated += 1;
          }
        }
      } else if (z.kind === 'miasma_cloud') {
        for (const u of state.units) {
          if (u.hp <= 0 || Math.abs(u.x - z.x) > z.radius) continue;
          if (u.faction === 'healthy') {
            u.viralLoad = Math.min(100, u.viralLoad + 6.5);
          } else {
            u.hp = Math.min(u.maxHp, u.hp + 7);
          }
        }
      } else if (z.kind === 'solar_ward') {
        for (const u of state.units) {
          if (u.faction === 'healthy' && u.hp > 0 && Math.abs(u.x - z.x) <= z.radius) {
            u.viralLoad = Math.max(0, u.viralLoad - 8);
            u.morale = Math.min(100, u.morale + 6);
          }
        }
      }
    }

    if (z.life <= 0) {
      state.zoneEffects.splice(i, 1);
    }
  }
}

function updateEconomyAndVeins(state: WorldState, dt: number, rng: SeededRng): void {
  const phaseBonus = 1 + (state.outbreakPhase - 1) * 0.14;

  // Healthy passive Amber refinery trickle (Desert Sapper mining multiplies this strongly!)
  const healthyAmberRate = 1.25 * phaseBonus;
  state.healthyEco.secondaryRate = Number(healthyAmberRate.toFixed(1));
  state.healthyEco.secondary += healthyAmberRate * dt;

  // Compute total mycelium coverage %
  let mycSum = 0;
  for (let i = 0; i < MYCELIUM_SEGMENTS; i++) {
    mycSum += state.myceliumGrid[i]!;
  }
  state.myceliumPercent = Math.round((mycSum / MYCELIUM_SEGMENTS) * 100);

  // Corrupted veins pump Spores & spread Mycelium!
  let corruptedCount = 0;
  for (const v of state.veins) {
    v.pulsePhase += dt * 2.5;
    if (v.corrupted) {
      corruptedCount += 1;
      v.sporeTickTimer += dt;
      if (v.sporeTickTimer >= 1.2) {
        v.sporeTickTimer = 0;
        addMyceliumAt(state, v.x, 0.025);
        if (rng.chance(0.6)) {
          spawnParticle(state, {
            x: v.x + rng.range(-8, 8),
            y: 12,
            z: v.z,
            vx: rng.range(-8, 8),
            vy: rng.range(12, 26),
            size: 2,
            color: PAL.bileLight,
            life: 0.7,
            maxLife: 0.7,
            gravity: -6,
            kind: 'spore',
          });
        }
      }
    }
  }

  // Infected passive Biomass (Nest heart) + Spores (from Mycelium % + Corrupted Desert Veins)
  const infBiomassRate = (4.8 + (state.isNight ? 1.1 : 0)) * phaseBonus;
  const infSporeRate = (1.15 + state.myceliumPercent * 0.036 + corruptedCount * 1.15) * phaseBonus;
  state.infectedEco.primaryRate = Number(infBiomassRate.toFixed(1));
  state.infectedEco.secondaryRate = Number(infSporeRate.toFixed(1));
  state.infectedEco.primary += infBiomassRate * dt;
  state.infectedEco.secondary += infSporeRate * dt;
}

function updateTransientEffects(state: WorldState, dt: number): void {
  for (const prop of state.props) {
    if (prop.shakeTimer > 0) prop.shakeTimer = Math.max(0, prop.shakeTimer - dt);
  }

  for (let i = state.beacons.length - 1; i >= 0; i--) {
    state.beacons[i]!.life -= dt;
    if (state.beacons[i]!.life <= 0) state.beacons.splice(i, 1);
  }

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i]!;
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy -= p.gravity * dt;
    if (p.y < 0) {
      p.y = 0;
      p.vx *= 0.45;
      p.vy = 0;
    }
    if (p.life <= 0) state.particles.splice(i, 1);
  }

  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const f = state.floatingTexts[i]!;
    f.life -= dt;
    f.y += 14 * dt;
    if (f.life <= 0) state.floatingTexts.splice(i, 1);
  }
}
