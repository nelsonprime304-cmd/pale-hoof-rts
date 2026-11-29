import {
  ABILITY_SPECS,
  DAY_CYCLE_SECONDS,
  MOUNTAIN_LEFT_X,
  MOUNTAIN_RIGHT_X,
} from '../core/constants';
import { areFactionsHostile, shiftCanterlotRefugioTrust } from '../core/diplomacy';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { allocateId, emitSound, pushChronicle, pushThreatAlert, spawnUnit } from '../core/state';
import type { AbilityId, PlayableFaction, WorldState } from '../core/types';
import { updateCivilians, updateFauna } from './backgroundAI';
import {
  addMyceliumAt,
  damageUnit,
  getViralResistance,
  notifyDiplomacyTransition,
  spawnDecal,
  spawnFloatingText,
  spawnGoreBurst,
  spawnParticle,
  updateProjectiles,
} from './combat';
import { updateCommanderAI } from './commanderAI';
import { canTriggerCelestiaJudgment, triggerCelestiaJudgment } from './commands';
import { updateContagionAndCorpses } from './contagion';
import { enqueueDialogue, updateDialogueSystem } from './dialogue';
import { updateTowersAndBases } from './towers';
import { updateUnits } from './unitAI';

/**
 * Advances the entire deterministic 3-biome (or 4-biome Peñón de Canterlot) RTS world by `dt` seconds.
 */
export function stepSimulation(state: WorldState, dt: number, rng: SeededRng): void {
  if (state.paused || state.tacticalPause || state.winner) return;

  state.time += dt;
  state.tick += 1;
  if (state.threatHornCooldown > 0) {
    state.threatHornCooldown = Math.max(0, state.threatHornCooldown - dt);
  }

  // 1. Day/Night cycle, smooth Blood-Moon darkness curve & Nocturnal Events of Luna
  updateDayNightCycle(state, dt);

  // 2. Outbreak Phase progression (Phases I -> IV) & Phase IV Awakening of Celestia
  updateOutbreakPhase(state);
  updateCelestiaEvent(state, dt, rng);

  // 3. Desert Weather system (Clear / Sandstorm / Spore Rain)
  updateWeather(state, dt, rng);

  // 4. Ability Cooldowns & Active Zone Effects (including Telegraphed Burrow Eruption!)
  updateAbilitiesAndZones(state, dt, rng);

  // 5. Dynamic Neutral Desert Objectives (3-way Contested Caravans & Amber Vein Surges!)
  updateDesertEvents(state, dt, rng);

  // 6. Passive & Asymmetric Vein/Mycelium/Relic Economy
  updateEconomyAndVeins(state, dt, rng);

  // 7. Living Background Ecosystems (Sanctuary Civilians & Desert Fauna)
  updateCivilians(state, dt, rng);
  updateFauna(state, dt, rng);

  // 8. Individual Pony Combat AI, Contagion/Mutations, Towers & Projectiles
  updateUnits(state, dt, rng);
  updateContagionAndCorpses(state, dt, rng);
  updateTowersAndBases(state, dt, rng);
  updateProjectiles(state, dt, rng);

  // 9. Strategic AI Commanders & Wave Director
  updateCommanderAI(state, dt, rng);

  // 10. Tragic Ex-Friend Battlefield Dialogues, Atmospheric Biome Motes & Transient VFX
  updateDialogueSystem(state, dt);
  emitBiomeAmbientMotes(state, rng);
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
    state.lunarEventNightIndex += 1;
    const hasLunaOrSpire =
      Boolean(state.canterlotBase && state.canterlotBase.hp > 0) ||
      state.units.some((u) => u.kind === 'spire_commander' && u.hp > 0);
    const isVigil = hasLunaOrSpire && state.lunarEventNightIndex % 2 === 1;
    state.lunarEvent = isVigil ? 'vigilia_lunar' : 'marea_pesadilla';

    emitSound(state, 'lunar_vigil', state.worldWidth * 0.5, 0.85);
    if (isVigil) {
      pushChronicle(
        state,
        '☾ VIGILIA LUNAR DE PRINCESA LUNA: El eclipse plateado fortalece a Luna y a la Guardia de la Aguja durante la noche.',
        'warn',
      );
      enqueueDialogue(
        state,
        {
          id: `lunar_vigil_${state.lunarEventNightIndex}`,
          speakerId: 'luna',
          speakerName: 'Princesa Luna',
          speakerTitle: 'Regente de la Vigilia',
          speakerFaction: 'canterlot',
          text: 'El velo nocturno desciende sobre el valle. ¡Guardia de la Aguja, que brillen vuestras lanzas bajo mi eclipse!',
          duration: 5.5,
          tone: 'solemn',
        },
        { dedupeKey: `lunar_vigil_${state.lunarEventNightIndex}` },
      );
    } else {
      pushChronicle(
        state,
        '☾ MAREA DE PESADILLA: La Luna de Sangre excita a la Plaga en la oscuridad. ¡Enciendan los faros y purguen las sombras!',
        'horror',
      );
      const usePinkie =
        state.outbreakPhase < 2 || state.units.some((u) => u.kind === 'apex_pinkie' && u.hp > 0);
      enqueueDialogue(
        state,
        {
          id: `nightmare_tide_${state.lunarEventNightIndex}`,
          speakerId: usePinkie ? 'pinkie_pie' : 'fluttershy',
          speakerName: usePinkie ? 'Pinkie Pie' : 'Fluttershy',
          speakerTitle: usePinkie ? 'Heraldo de la Histeria' : 'Madre de la Polilla',
          speakerFaction: 'infected',
          text: usePinkie
            ? '¡Se apagó el sol, se apagó el sol! ¡Ahora nadie puede vernos cuando abrimos las puertas!'
            : 'La oscuridad es tan tibia... salgan del refugio, que las polillas ya cantan...',
          duration: 5.5,
          tone: 'horror',
        },
        { dedupeKey: `nightmare_tide_${state.lunarEventNightIndex}` },
      );
    }
  } else if (prevNight && !state.isNight) {
    state.lunarEvent = 'none';
  }
}

function updateOutbreakPhase(state: WorldState): void {
  const extraMycelium = Math.max(0, state.myceliumPercent - 26);
  const score =
    state.time * 0.62 +
    (state.stats.healthyLost + state.stats.infectedSlain + state.stats.canterlotLost) * 3.4 +
    state.stats.liveMutations * 12 +
    extraMycelium * 1.65;

  let targetPhase: 1 | 2 | 3 | 4 = state.outbreakPhase;
  if (score >= 340) targetPhase = 4;
  else if (score >= 220) targetPhase = 3;
  else if (score >= 115) targetPhase = 2;

  if (targetPhase > state.outbreakPhase) {
    state.outbreakPhase = targetPhase;
    state.stats.maxPhaseReached = Math.max(state.stats.maxPhaseReached, targetPhase);
    emitSound(state, 'phase_shift', state.worldWidth * 0.5, 0.95);
    const msgs: Record<1 | 2 | 3 | 4, string> = {
      1: 'FASE I DEL BROTE.',
      2: '⚠ FASE II DEL BROTE: Rainbow Dash, Fluttershy, Cadance, Twilight Sparkle y Princesa Luna desbloqueadas.',
      3: '☠ FASE III — COLAPSO: Zecora y Rarity (Tejedora de Cristal Corrupto) emergen en el frente.',
      4: '☀ FASE IV — JUICIO DE CENIZA: El Sello de Princesa Celestia tiembla en el cielo ([T] Juicio Solar disponible).',
    };
    pushChronicle(state, msgs[targetPhase], targetPhase >= 3 ? 'horror' : 'warn');
  }
}

function updateCelestiaEvent(state: WorldState, dt: number, rng: SeededRng): void {
  const ev = state.celestiaEvent;

  // Auto-awaken Celestia in Spectator / Infected AI runs once Phase IV or base crisis hits
  if (!ev.triggered && canTriggerCelestiaJudgment(state, null).ok) {
    const autoAllowed = state.playerFaction === null || state.playerFaction === 'infected';
    if (autoAllowed) {
      ev.autoTriggerTimer -= dt;
      if (ev.autoTriggerTimer <= 0) {
        triggerCelestiaJudgment(state, rng, null);
      }
    }
  }

  if (!ev.active) return;

  ev.timer -= dt;
  ev.tickTimer -= dt;
  const progress = Math.max(0, Math.min(1, 1 - ev.timer / Math.max(0.1, ev.duration)));
  const startX = Math.max(920, state.biomeRefugioEnd - 120);
  const endX = Math.min(state.worldWidth - 260, state.biomeDesiertoEnd + 420);
  ev.beamX = startX + (endX - startX) * progress;

  // Drift burning antique-gold ash cinders along the sweeping Solar Cathedral Pillar
  if (rng.chance(0.75)) {
    spawnParticle(state, {
      x: ev.beamX + rng.range(-78, 78),
      y: rng.range(10, 170),
      z: rng.range(0.12, 0.88),
      elevation: 'valley',
      vx: rng.range(-18, 22),
      vy: rng.range(-26, 20),
      size: rng.chance(0.45) ? 3 : 2,
      color: rng.pick([PAL.goldPale, PAL.goldBright, PAL.parchment, PAL.tallowMid]),
      life: 0.72,
      maxLife: 0.72,
      gravity: 16,
      kind: 'spark',
    });
  }

  if (ev.tickTimer <= 0) {
    ev.tickTimer = 0.42;
    const beamRad = 155;
    addMyceliumAt(state, ev.beamX, -0.45, beamRad);

    const invoker: PlayableFaction =
      ev.invokedBy ?? (state.canterlotBase && state.canterlotBase.hp > 0 ? 'canterlot' : 'healthy');
    for (const u of state.units) {
      if (u.hp <= 0 || Math.abs(u.x - ev.beamX) > beamRad) continue;
      const isHostile = u.faction === 'infected' || areFactionsHostile(state, invoker, u.faction);
      if (isHostile) {
        damageUnit(state, u, u.faction === 'infected' ? 68 : 42, 24, 0, invoker, rng, undefined, {
          cauterize: true,
          isSplash: true,
        });
      } else {
        u.hp = Math.min(u.maxHp, u.hp + 42);
        if (u.state !== 'mutating') {
          u.viralLoad = Math.max(0, u.viralLoad - 45);
        }
        u.morale = Math.min(100, u.morale + 25);
        u.hasteTimer = Math.max(u.hasteTimer, 3.0);
      }
    }

    for (const c of state.corpses) {
      if (!c.incinerated && Math.abs(c.x - ev.beamX) <= beamRad) {
        c.incinerated = true;
        c.burnedTimer = 2.4;
        state.stats.corpsesIncinerated += 1;
      }
    }

    for (const v of state.veins) {
      if (v.corrupted && Math.abs(v.x - ev.beamX) <= beamRad) {
        v.corrupted = false;
        v.corruptProgress = 0;
        spawnFloatingText(state, v.x, 30, 'VETA PURIFICADA', PAL.goldPale, 1.4);
      }
    }
  }

  if (ev.timer <= 0) {
    ev.active = false;
    ev.timer = 0;
    pushChronicle(
      state,
      '☀ La grieta solar de Celestia se cierra entre cenizas... el sello en lo alto queda mortalmente agrietado.',
      'warn',
    );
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

      if (!z.scorched) {
        for (const other of state.zoneEffects) {
          if (other.kind === 'incendiary_fire' && Math.abs(other.x - z.x) <= other.radius + 20) {
            z.scorched = true;
            spawnFloatingText(state, z.x, 32, 'TÚNEL QUEMADO', PAL.tallowBright, 1.3);
          }
        }
      }

      if (z.life <= 0) {
        spawnDecal(state, z.x, 0.5, 'burrow_hole', 18, rng);
        spawnGoreBurst(state, z.x, 8, 0.5, 24, rng, true);
        emitSound(state, 'pustule_burst', z.x, 1.0);
        addMyceliumAt(state, z.x, 0.35, 70);

        const infPop = state.units.filter((u) => u.faction === 'infected' && u.hp > 0).length;
        const capRoom = Math.max(1, state.infectedEco.populationCap + 2 - infPop);

        if (z.scorched) {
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
        if (z.elevation === 'valley') {
          addMyceliumAt(state, z.x, -0.08, z.radius);
        }
        for (const u of state.units) {
          if (
            areFactionsHostile(state, 'healthy', u.faction) &&
            u.elevation === z.elevation &&
            u.hp > 0 &&
            Math.abs(u.x - z.x) <= z.radius &&
            u.altitude < 26
          ) {
            damageUnit(state, u, 16, 12, 0, 'healthy', rng, undefined, { cauterize: true });
          }
        }
        for (const c of state.corpses) {
          if (!c.incinerated && c.elevation === z.elevation && Math.abs(c.x - z.x) <= z.radius) {
            c.incinerated = true;
            c.burnedTimer = 2.0;
            state.stats.corpsesIncinerated += 1;
          }
        }
      } else if (z.kind === 'miasma_cloud') {
        for (const u of state.units) {
          if (u.hp <= 0 || u.elevation !== z.elevation || Math.abs(u.x - z.x) > z.radius) continue;
          if (areFactionsHostile(state, 'infected', u.faction) && u.state !== 'mutating' && u.altitude < 36) {
            const cap = u.faction === 'canterlot' ? 28 : 100;
            u.viralLoad = Math.min(cap, u.viralLoad + 4.4 * getViralResistance(u));
          } else if (u.faction === 'infected') {
            u.hp = Math.min(u.maxHp, u.hp + 5.0);
          }
        }
      } else if (z.kind === 'solar_ward') {
        for (const u of state.units) {
          if (u.faction === 'healthy' && u.elevation === z.elevation && u.hp > 0 && Math.abs(u.x - z.x) <= z.radius) {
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

function updateDesertEvents(state: WorldState, dt: number, rng: SeededRng): void {
  // 1. Active Amber Vein Surge timer + warm golden mineral glints
  if (state.amberSurgeTimer > 0) {
    state.amberSurgeTimer = Math.max(0, state.amberSurgeTimer - dt);
    const vein = state.veins.find((v) => v.id === state.amberSurgeVeinId);
    if (vein && rng.chance(0.28)) {
      spawnParticle(state, {
        x: vein.x + rng.range(-12, 12),
        y: rng.range(6, 18),
        z: vein.z,
        vx: rng.range(-10, 10),
        vy: rng.range(18, 42),
        size: 2,
        color: vein.corrupted ? PAL.sporePale : rng.pick([PAL.amberGlint, PAL.tallowPale]),
        life: 0.55,
        maxLife: 0.55,
        gravity: -10,
        kind: vein.corrupted ? 'spore' : 'spark',
      });
    }
    if (state.amberSurgeTimer <= 0) {
      state.amberSurgeVeinId = null;
    }
  }

  // 2. Active Lost Supply Caravan 3-way tug-of-war capture objective
  if (state.caravan) {
    const c = state.caravan;
    c.pulsePhase += dt * 3.2;
    c.life -= dt;

    const power: Record<PlayableFaction, number> = { healthy: 0, infected: 0, canterlot: 0 };
    for (const u of state.units) {
      if (u.hp <= 0 || u.state === 'mutating' || u.elevation !== 'valley') continue;
      if (Math.abs(u.x - c.x) <= 95 && u.altitude < 45) {
        power[u.faction] += u.faction === 'canterlot' ? 1.5 : 1;
      }
    }

    const sorted: Array<[PlayableFaction, number]> = [
      ['healthy', power.healthy],
      ['infected', power.infected],
      ['canterlot', power.canterlot],
    ];
    sorted.sort((a, b) => b[1] - a[1]);

    const leader = sorted[0]!;
    const runnerUp = sorted[1]!;
    const advantage = leader[1] - runnerUp[1];

    if (leader[1] > 0 && advantage > 0) {
      const domFaction = leader[0];
      const rate = Math.min(2.6, advantage) * 14 * dt;
      if (c.capturingFaction === null || c.capturingFaction === domFaction) {
        c.capturingFaction = domFaction;
        c.capture = Math.min(100, c.capture + rate);
      } else {
        c.capture -= rate * 1.15;
        if (c.capture <= 0) {
          c.capture = Math.abs(c.capture);
          c.capturingFaction = domFaction;
        }
      }
    } else if (c.capture > 0.5) {
      c.capture = Math.max(0, c.capture - 4 * dt);
      if (c.capture <= 0) c.capturingFaction = null;
    }

    if (c.capture >= 100 && c.capturingFaction) {
      const winner = c.capturingFaction;
      state.stats.caravansCaptured += 1;
      emitSound(state, winner === 'canterlot' ? 'canterlot_chime' : 'objective_capture', c.x, 0.95);

      if (winner === 'healthy') {
        state.healthyEco.primary += c.rewardPrimary;
        state.healthyEco.secondary += c.rewardSecondary;
        state.stats.amberHarvested += c.rewardSecondary;
        // Minor diplomatic friction if Refugio seized a Caravan right next to Canterlot elites
        if (state.canterlotBase && power.canterlot > 0) {
          shiftCanterlotRefugioTrust(state, -14, (n, p) => notifyDiplomacyTransition(state, n, p));
        }
        spawnFloatingText(
          state,
          c.x,
          36,
          `+${c.rewardPrimary} SUM +${c.rewardSecondary} ÁMBAR`,
          PAL.tallowPale,
          1.8,
        );
        for (let i = 0; i < 16; i++) {
          const a = rng.range(Math.PI * 0.1, Math.PI * 0.9);
          const spd = rng.range(36, 95);
          spawnParticle(state, {
            x: c.x + rng.range(-12, 12),
            y: 12,
            z: 0.45,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd + 14,
            size: 2.5,
            color: rng.pick([PAL.tallowPale, PAL.amberGlint, PAL.parchment]),
            life: 0.75,
            maxLife: 0.75,
            gravity: 135,
            kind: 'spark',
          });
        }
        pushChronicle(
          state,
          `★ ¡Caravana de Canterlot rescatada! (+${c.rewardPrimary} Suministros, +${c.rewardSecondary} Ámbar).`,
          'info',
        );
      } else if (winner === 'canterlot') {
        const goldGain = Math.round(c.rewardPrimary * 1.35);
        const aetherGain = Math.round(c.rewardSecondary * 1.25);
        state.canterlotEco.primary += goldGain;
        state.canterlotEco.secondary += aetherGain;
        spawnFloatingText(
          state,
          c.x,
          36,
          `+${goldGain} ORO +${aetherGain} ÉTER`,
          PAL.goldPale,
          1.8,
        );
        for (let i = 0; i < 18; i++) {
          const a = rng.range(Math.PI * 0.1, Math.PI * 0.9);
          const spd = rng.range(36, 95);
          spawnParticle(state, {
            x: c.x + rng.range(-12, 12),
            y: 12,
            z: 0.45,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd + 14,
            size: 2.5,
            color: rng.pick([PAL.goldPale, PAL.goldBright, PAL.royalCrimsonLight]),
            life: 0.75,
            maxLife: 0.75,
            gravity: 135,
            kind: 'spark',
          });
        }
        pushChronicle(
          state,
          `⚜ ¡Los Remanentes de Canterlot reclaman su Caravana Real! (+${goldGain} Oro, +${aetherGain} Éter).`,
          'info',
        );
      } else {
        const bioGain = Math.round(c.rewardPrimary * 0.92);
        state.infectedEco.primary += bioGain;
        state.infectedEco.secondary += c.rewardSecondary;
        state.stats.biomassHarvested += bioGain;
        addMyceliumAt(state, c.x, 0.24, 75);
        spawnFloatingText(
          state,
          c.x,
          36,
          `+${bioGain} BIO +${c.rewardSecondary} ESP`,
          PAL.bloodBright,
          1.8,
        );
        spawnGoreBurst(state, c.x, 12, 0.45, 18, rng, true);
        pushChronicle(
          state,
          `☣ ¡La horda devora la Caravana perdida! (+${bioGain} Biomasa, +${c.rewardSecondary} Esporas).`,
          'horror',
        );
      }

      state.caravan = null;
      return;
    }

    if (c.life <= 0) {
      pushChronicle(state, 'La caravana del Desierto quedó sepultada bajo las cenizas.', 'info');
      state.caravan = null;
    }
    return;
  }

  // 3. Schedule next dynamic Neutral Desert event (alternates Caravan <-> Amber Vein Surge)
  state.desertEventTimer -= dt;
  if (state.desertEventTimer <= 0) {
    state.desertEventTimer = rng.range(76, 98);
    const isCaravan = state.desertEventToggle % 2 === 0;
    state.desertEventToggle += 1;

    if (isCaravan) {
      const spawnX = state.canterlotBase
        ? Math.round(rng.chance(0.5) ? rng.range(1380, 1700) : rng.range(2640, 2940))
        : Math.round(rng.range(1440, 2140));
      state.caravan = {
        id: allocateId(state),
        x: spawnX,
        capture: 0,
        capturingFaction: null,
        life: 68,
        maxLife: 68,
        pulsePhase: 0,
        rewardPrimary: 95,
        rewardSecondary: 35,
      };
      emitSound(state, 'threat_horn', spawnX, 0.6);
      pushThreatAlert(state, spawnX, '★ CARAVANA PERDIDA', 'warn', 6.0);
      pushChronicle(
        state,
        '★ ¡Caravana de Suministros avistada en el Desierto! Controla el terreno para reclamar el botín.',
        'warn',
      );
    } else if (state.veins.length > 0) {
      const richVeins = state.veins.filter((v) => v.amberRemaining > 20);
      const chosen = richVeins.length > 0 ? rng.pick(richVeins) : rng.pick(state.veins);
      if (chosen.amberRemaining < 40) {
        chosen.amberRemaining = Math.min(chosen.amberMax, chosen.amberRemaining + 95);
      }
      state.amberSurgeVeinId = chosen.id;
      state.amberSurgeTimer = 26;
      emitSound(state, 'mine_clink', chosen.x, 0.75);
      pushThreatAlert(state, chosen.x, '✦ AFLORAMIENTO ÁMBAR', 'warn', 5.5);
      pushChronicle(
        state,
        '✦ Afloramiento de Ámbar Rico en el Desierto: extracción y esporas ×2 durante 26s.',
        'info',
      );
    }
  }
}

function updateEconomyAndVeins(state: WorldState, dt: number, rng: SeededRng): void {
  const phaseBonus = 1 + (state.outbreakPhase - 1) * 0.12;

  if (state.healthyBase.hp > 0) {
    const healthyAmberRate = 1.15 * phaseBonus;
    state.healthyEco.secondaryRate = Number(healthyAmberRate.toFixed(1));
    state.healthyEco.secondary += healthyAmberRate * dt;
  } else {
    state.healthyEco.primaryRate = 0;
    state.healthyEco.secondaryRate = 0;
  }

  const segCount = Math.max(1, state.myceliumGrid.length);
  let mycSum = 0;
  for (let i = 0; i < segCount; i++) {
    mycSum += state.myceliumGrid[i]!;
  }
  state.myceliumPercent = Math.round((mycSum / segCount) * 100);

  let corruptedPower = 0;
  for (const v of state.veins) {
    v.pulsePhase += dt * 2.5;
    if (v.corrupted) {
      const isSurged = state.amberSurgeTimer > 0 && state.amberSurgeVeinId === v.id;
      corruptedPower += isSurged ? 2 : 1;
      v.sporeTickTimer += dt;
      if (v.sporeTickTimer >= 1.2) {
        v.sporeTickTimer = 0;
        addMyceliumAt(state, v.x, isSurged ? 0.038 : 0.022, 60);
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

  if (state.infectedBase.hp > 0) {
    const extraMyc = Math.max(0, state.myceliumPercent - 20);
    const threeWayPlagueMult = state.canterlotBase ? 1.56 : 1.12;
    const infBiomassRate = (8.1 + (state.isNight ? 1.85 : 0)) * phaseBonus * threeWayPlagueMult;
    const infSporeRate =
      (1.75 + extraMyc * 0.03 + corruptedPower * 0.95) * phaseBonus * threeWayPlagueMult;
    state.infectedEco.primaryRate = Number(infBiomassRate.toFixed(1));
    state.infectedEco.secondaryRate = Number(infSporeRate.toFixed(1));
    state.infectedEco.primary += infBiomassRate * dt;
    state.infectedEco.secondary += infSporeRate * dt;
  } else {
    state.infectedEco.primaryRate = 0;
    state.infectedEco.secondaryRate = 0;
  }

  // Canterlot Inherited Royal Vault + Awakened Desert Relics Economy
  if (state.canterlotBase && state.canterlotBase.hp > 0) {
    let vaultGoldBonus = 0;
    let vaultAetherBonus = 0;
    let desertRelicCount = 0;
    for (const node of state.buildNodes) {
      if (!node.tower || node.tower.faction !== 'canterlot') continue;
      if (node.tower.kind === 'relic_vault') {
        vaultGoldBonus += node.tower.level === 2 ? 6.0 : 3.5;
        vaultAetherBonus += node.tower.level === 2 ? 0.9 : 0.4;
      } else if (node.tower.kind === 'desert_obelisk') {
        desertRelicCount += node.tower.level === 2 ? 1.5 : 1;
      }
    }
    const goldRate = (9.2 + vaultGoldBonus) * phaseBonus;
    const aetherRate = (2.3 + vaultAetherBonus + desertRelicCount * 1.4) * phaseBonus;
    state.canterlotEco.primaryRate = Number(goldRate.toFixed(1));
    state.canterlotEco.secondaryRate = Number(aetherRate.toFixed(1));
    state.canterlotEco.primary += goldRate * dt;
    state.canterlotEco.secondary += aetherRate * dt;
  }
}

function emitBiomeAmbientMotes(state: WorldState, rng: SeededRng): void {
  if (state.particles.length > 360 || !rng.chance(0.28)) return;
  const roll = rng.next();
  if (state.canterlotBase && roll < 0.22) {
    // Canterlot Aguja summit drifting funeral-gold ash & incense embers
    spawnParticle(state, {
      x: rng.range(MOUNTAIN_LEFT_X + 20, MOUNTAIN_RIGHT_X - 20),
      y: rng.range(12, 95),
      z: rng.range(0.15, 0.85),
      elevation: 'mountain',
      vx: rng.range(-8, 12),
      vy: rng.range(5, 16),
      size: 1.5,
      color: rng.chance(0.55) ? PAL.goldBright : PAL.marbleLight,
      life: 2.1,
      maxLife: 2.1,
      gravity: -3,
      kind: 'spark',
    });
  } else if (roll < 0.44) {
    // Refugio drifting warm hearth ash / embers
    spawnParticle(state, {
      x: rng.range(140, state.biomeRefugioEnd - 40),
      y: rng.range(18, 125),
      z: rng.range(0.1, 0.85),
      vx: rng.range(-8, 10),
      vy: rng.range(4, 14),
      size: 1.4,
      color: rng.chance(0.32) ? PAL.tallowMid : PAL.ashLight,
      life: 2.2,
      maxLife: 2.2,
      gravity: -2,
      kind: 'smoke',
    });
  } else if (roll < 0.72) {
    // Neutral Desert blowing dust wisps
    spawnParticle(state, {
      x: rng.range(state.biomeRefugioEnd + 20, state.biomeDesiertoEnd - 20),
      y: rng.range(6, 75),
      z: rng.range(0.15, 0.9),
      vx: rng.range(-24, -10),
      vy: rng.range(-3, 5),
      size: 1.5,
      color: rng.pick([PAL.sandLight, PAL.sandPale]),
      life: 1.8,
      maxLife: 1.8,
      gravity: 0,
      kind: 'dust',
    });
  } else {
    // Infected Nest drifting dark crimson-olive spore snow
    spawnParticle(state, {
      x: rng.range(state.biomeDesiertoEnd + 40, state.worldWidth - 120),
      y: rng.range(24, 130),
      z: rng.range(0.1, 0.9),
      vx: rng.range(-12, 8),
      vy: rng.range(-10, -3),
      size: 1.7,
      color: rng.pick([PAL.bileMid, PAL.rotLight, PAL.sporePale]),
      life: 2.4,
      maxLife: 2.4,
      gravity: 0,
      kind: 'spore',
    });
  }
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
