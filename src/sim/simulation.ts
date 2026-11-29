import {
  ABILITY_SPECS,
  DAY_CYCLE_SECONDS,
  MYCELIUM_SEGMENTS,
} from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { emitSound, pushChronicle, spawnUnit } from '../core/state';
import type { AbilityId, WorldState } from '../core/types';
import { updateCivilians, updateFauna } from './backgroundAI';
import {
  addMyceliumAt,
  damageUnit,
  getViralResistance,
  spawnDecal,
  spawnFloatingText,
  spawnGoreBurst,
  spawnParticle,
  updateProjectiles,
} from './combat';
import { updateCommanderAI } from './commanderAI';
import { updateContagionAndCorpses } from './contagion';
import { updateTowersAndBases } from './towers';
import { updateUnits } from './unitAI';

/**
 * Advances the entire deterministic 3-biome RTS world by `dt` seconds.
 */
export function stepSimulation(state: WorldState, dt: number, rng: SeededRng): void {
  if (state.paused || state.tacticalPause || state.winner) return;

  state.time += dt;
  state.tick += 1;
  if (state.threatHornCooldown > 0) {
    state.threatHornCooldown = Math.max(0, state.threatHornCooldown - dt);
  }

  // 1. Day/Night cycle & smooth Blood-Moon darkness curve
  updateDayNightCycle(state, dt);

  // 2. Outbreak Phase progression (Phases I -> IV)
  updateOutbreakPhase(state);

  // 3. Desert Weather system (Clear / Sandstorm / Spore Rain)
  updateWeather(state, dt, rng);

  // 4. Ability Cooldowns & Active Zone Effects (including Telegraphed Burrow Eruption!)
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

  // 8. Strategic AI Commanders & Wave Director
  updateCommanderAI(state, dt, rng);

  // 9. Transient VFX, Threat Alerts, Props Shake, Beacons, Particles & Floating Texts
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
      '☾ Cae la Luna de Sangre. Enciendan los faros: en la oscuridad los Infectados se vuelven más feroces.',
      'horror',
    );
    emitSound(state, 'phase_shift', 1800, 0.75);
  }
}

function updateOutbreakPhase(state: WorldState): void {
  // Count ONLY mycelium expansion ABOVE the initial 26% Nest baseline so Phase I lasts ~90-120s!
  const extraMycelium = Math.max(0, state.myceliumPercent - 26);
  const score =
    state.time * 0.62 +
    (state.stats.healthyLost + state.stats.infectedSlain) * 3.4 +
    state.stats.liveMutations * 12 +
    extraMycelium * 1.65;

  let targetPhase: 1 | 2 | 3 | 4 = state.outbreakPhase;
  if (score >= 340) targetPhase = 4;
  else if (score >= 220) targetPhase = 3;
  else if (score >= 115) targetPhase = 2;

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
    if (state.weather !== 'clear' && roll < 0.68) {
      state.weather = 'clear';
      state.weatherTimer = rng.range(42, 66);
      pushChronicle(state, 'El cielo del Desierto vuelve a despejarse entre cenizas.', 'info');
    } else if (rng.chance(0.58)) {
      state.weather = 'sandstorm';
      state.weatherTimer = rng.range(28, 44);
      pushChronicle(
        state,
        '🌪 Tormenta de Arena en el Desierto Neutral: visibilidad y alcance reducidos.',
        'warn',
      );
    } else {
      state.weather = 'spore_rain';
      state.weatherTimer = rng.range(24, 38);
      pushChronicle(
        state,
        '☣ Lluvia de Esporas fuera del Refugio: usa Faros y Médicos contra la Carga Viral.',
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
        vx: rng.range(-14, 14),
        vy: rng.range(26, 62),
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
        vy: rng.range(6, 18),
        size: 3,
        color: rng.pick([PAL.bileLight, PAL.sporePale, PAL.bileMid]),
        life: 0.75,
        maxLife: 0.75,
        gravity: -4,
        kind: 'spore',
      });
    } else if (z.kind === 'burrow_telegraph') {
      // Cracking, trembling ground boil throwing upward dirt & gore chunks before eruption!
      if (rng.chance(0.65)) {
        spawnParticle(state, {
          x: z.x + rng.range(-24, 24),
          y: 3,
          z: 0.5,
          vx: rng.range(-38, 38),
          vy: rng.range(36, 92),
          size: rng.chance(0.35) ? 3 : 2,
          color: z.scorched
            ? rng.pick([PAL.tallowBright, PAL.slateLight])
            : rng.pick([PAL.sandDark, PAL.bloodMid, PAL.fleshDark, PAL.boneShadow]),
          life: 0.55,
          maxLife: 0.55,
          gravity: 225,
          kind: 'gore',
        });
      }

      // Check if an active incendiary_fire overlaps this tunnel -> counterplay!
      if (!z.scorched) {
        for (const other of state.zoneEffects) {
          if (other.kind === 'incendiary_fire' && Math.abs(other.x - z.x) <= other.radius + 20) {
            z.scorched = true;
            spawnFloatingText(state, z.x, 32, 'TÚNEL QUEMADO', PAL.tallowBright, 1.3);
          }
        }
      }

      // When telegraph finishes -> erupt units!
      if (z.life <= 0) {
        spawnDecal(state, z.x, 0.5, 'burrow_hole', 18, rng);
        spawnGoreBurst(state, z.x, 8, 0.5, 24, rng, true);
        emitSound(state, 'pustule_burst', z.x, 1.0);
        addMyceliumAt(state, z.x, 0.35, 70);

        const infPop = state.units.filter((u) => u.faction === 'infected' && u.hp > 0).length;
        const capRoom = Math.max(1, state.infectedEco.populationCap + 2 - infPop);

        if (z.scorched) {
          // Counterplay reward: Incendiary Purge killed most of the emerging brood!
          const survivor = spawnUnit(state, 'erratic', z.x, rng, {
            alerted: true,
            stance: 'advance',
          });
          survivor.hp = Math.round(survivor.maxHp * 0.45);
          pushChronicle(state, '🔥 La Purga Incendiaria calcinó casi toda la Eclosión Subterránea.', 'info');
        } else {
          const toSpawn: Array<'erratic' | 'bloater'> =
            state.outbreakPhase >= 2 ? ['erratic', 'bloater'] : ['erratic', 'erratic'];
          for (let k = 0; k < Math.min(toSpawn.length, capRoom); k++) {
            spawnUnit(state, toSpawn[k]!, z.x + rng.range(-24, 24), rng, {
              alerted: true,
              stance: 'advance',
            });
          }
          pushChronicle(state, '☠ ¡El túnel subterráneo revienta escupiendo infectados!', 'horror');
        }
        state.zoneEffects.splice(i, 1);
        continue;
      }
    }

    if (z.tickTimer <= 0) {
      z.tickTimer = 0.5;
      if (z.kind === 'incendiary_fire') {
        addMyceliumAt(state, z.x, -0.08, z.radius);
        for (const u of state.units) {
          if (u.faction === 'infected' && u.hp > 0 && Math.abs(u.x - z.x) <= z.radius && u.altitude < 26) {
            damageUnit(state, u, 16, 12, 0, 'healthy', rng, undefined, { cauterize: true });
          }
        }
        for (const c of state.corpses) {
          if (!c.incinerated && Math.abs(c.x - z.x) <= z.radius) {
            c.incinerated = true;
            c.burnedTimer = 2.0;
            state.stats.corpsesIncinerated += 1;
          }
        }
      } else if (z.kind === 'miasma_cloud') {
        for (const u of state.units) {
          if (u.hp <= 0 || Math.abs(u.x - z.x) > z.radius) continue;
          if (u.faction === 'healthy' && u.state !== 'mutating' && u.altitude < 36) {
            u.viralLoad = Math.min(100, u.viralLoad + 4.4 * getViralResistance(u));
          } else if (u.faction === 'infected') {
            u.hp = Math.min(u.maxHp, u.hp + 5.0);
          }
        }
      } else if (z.kind === 'solar_ward') {
        for (const u of state.units) {
          if (u.faction === 'healthy' && u.hp > 0 && Math.abs(u.x - z.x) <= z.radius) {
            u.viralLoad = Math.max(0, u.viralLoad - 9);
            u.morale = Math.min(100, u.morale + 6.5);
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
  const phaseBonus = 1 + (state.outbreakPhase - 1) * 0.12;

  const healthyAmberRate = 1.38 * phaseBonus;
  state.healthyEco.secondaryRate = Number(healthyAmberRate.toFixed(1));
  state.healthyEco.secondary += healthyAmberRate * dt;

  let mycSum = 0;
  for (let i = 0; i < MYCELIUM_SEGMENTS; i++) {
    mycSum += state.myceliumGrid[i]!;
  }
  state.myceliumPercent = Math.round((mycSum / MYCELIUM_SEGMENTS) * 100);

  let corruptedCount = 0;
  for (const v of state.veins) {
    v.pulsePhase += dt * 2.5;
    if (v.corrupted) {
      corruptedCount += 1;
      v.sporeTickTimer += dt;
      if (v.sporeTickTimer >= 1.2) {
        v.sporeTickTimer = 0;
        addMyceliumAt(state, v.x, 0.022, 60);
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

  const extraMyc = Math.max(0, state.myceliumPercent - 20);
  const infBiomassRate = (5.6 + (state.isNight ? 0.8 : 0)) * phaseBonus;
  const infSporeRate = (1.25 + extraMyc * 0.028 + corruptedCount * 0.9) * phaseBonus;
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

  for (let i = state.combatVfx.length - 1; i >= 0; i--) {
    state.combatVfx[i]!.life -= dt;
    if (state.combatVfx[i]!.life <= 0) state.combatVfx.splice(i, 1);
  }

  for (let i = state.threatAlerts.length - 1; i >= 0; i--) {
    state.threatAlerts[i]!.life -= dt;
    if (state.threatAlerts[i]!.life <= 0) state.threatAlerts.splice(i, 1);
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
