import {
  BIOME_DESIERTO_END,
  BIOME_REFUGIO_END,
  BUNKER_X,
  HEALTHY_BASE_X,
} from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { emitSound, pushChronicle, spawnUnit } from '../core/state';
import type { WorldState } from '../core/types';
import { damageUnit, spawnFloatingText, spawnGoreBurst, spawnParticle } from './combat';

const CRATE_STATIONS = [385, 695] as const;
const FOOD_STATIONS = [456, 488, 768, 804] as const;
const CHAT_SPOTS = [322, 618, 520] as const;

/**
 * Updates living background Sanctuary Civilians:
 * - Normally eating around mess tables/campfires, hauling storage crates (generating Supplies!),
 *   chatting in pairs, or pacing nervously near the fence.
 * - Immediately react, drop crates, panic, and gallop into the Safe Bunker if Infected approach
 *   the Sanctuary perimeter, a live mutation erupts, or the Evacuation Bell rings.
 * - Slowly emerge once the Sanctuary is clear again.
 */
export function updateCivilians(state: WorldState, dt: number, rng: SeededRng): void {
  if (state.bunker.alarmTimer > 0) {
    state.bunker.alarmTimer = Math.max(0, state.bunker.alarmTimer - dt);
  }

  // Detect any Infected crossing into the Sanctuary perimeter or any mutating pony inside Refugio
  let closestThreatX = Infinity;
  for (const u of state.units) {
    if (u.hp <= 0) continue;
    if (u.faction === 'infected' && u.x < BIOME_REFUGIO_END - 20) {
      if (u.x < closestThreatX) closestThreatX = u.x;
    } else if (u.faction === 'healthy' && u.state === 'mutating' && u.x < BIOME_REFUGIO_END) {
      if (u.x < closestThreatX) closestThreatX = u.x;
    }
  }

  const globalThreat = closestThreatX < BIOME_REFUGIO_END - 20 || state.bunker.alarmTimer > 0;
  let someoneAtDoor = false;
  let activeWorkers = 0;
  let aliveCount = 0;

  for (const civ of state.civilians) {
    if (civ.state === 'dead') continue;
    aliveCount += 1;
    civ.animTime += dt;
    if (civ.speechTimer > 0) {
      civ.speechTimer -= dt;
      if (civ.speechTimer <= 0) civ.speechGlyph = null;
    }

    // Check if an infected civilian mutates (rare, terrifying!)
    if (!civ.sheltered && civ.viralLoad >= 100) {
      civ.state = 'dead';
      civ.hp = 0;
      state.stats.civiliansLost += 1;
      state.stats.liveMutations += 1;
      spawnGoreBurst(state, civ.x, 10, civ.z, 16, rng, true);
      spawnUnit(state, 'erratic', civ.x, rng, {
        z: 0.45,
        alerted: true,
        stance: 'advance',
        name: `${civ.name} (Mutado)`,
      });
      state.bunker.alarmTimer = Math.max(state.bunker.alarmTimer, 12);
      pushChronicle(state, `☠ ¡${civ.name} mutó dentro del Refugio!`, 'horror');
      continue;
    }

    const localDanger =
      globalThreat ||
      (closestThreatX < Infinity && Math.abs(closestThreatX - civ.x) < 340);

    // SHELTERED INSIDE SAFE BUNKER
    if (civ.state === 'sheltered') {
      civ.sheltered = true;
      civ.x = BUNKER_X;
      civ.panic = Math.max(0, civ.panic - dt * 10);
      if (civ.viralLoad > 0 && civ.viralLoad < 65) {
        civ.viralLoad = Math.max(0, civ.viralLoad - dt * 4);
      }
      if (!localDanger) {
        civ.stateTimer -= dt;
        if (civ.stateTimer <= 0) {
          civ.state = 'emerging';
          civ.sheltered = false;
          civ.x = BUNKER_X + 12;
          civ.facing = 1;
          civ.targetX = rng.range(280, 740);
          civ.stateTimer = 2.5;
          const idx = state.bunker.shelteredIds.indexOf(civ.id);
          if (idx >= 0) state.bunker.shelteredIds.splice(idx, 1);
          someoneAtDoor = true;
        }
      } else {
        civ.stateTimer = rng.range(3.5, 6.5);
      }
      continue;
    }

    // TRIGGER FLIGHT TO BUNKER IF DANGER DETECTED!
    if (localDanger && civ.state !== 'fleeing_to_bunker') {
      const wasCalm = civ.panic < 40;
      civ.state = 'fleeing_to_bunker';
      civ.carryingCrate = false;
      civ.panic = 100;
      civ.targetX = BUNKER_X;
      civ.speechGlyph = rng.pick(['!', '¡BÚNKER!', '¡NO!']);
      civ.speechTimer = 1.6;
      if (wasCalm && rng.chance(0.28)) {
        emitSound(state, 'civilian_panic', civ.x, 0.75);
      }
    }

    // FLEEING TO SAFE BUNKER
    if (civ.state === 'fleeing_to_bunker') {
      civ.facing = -1;
      const fleeSpeed = 62 + (civ.tribe === 'pegasus' ? 10 : 0);
      civ.x -= fleeSpeed * dt;
      if (civ.x <= BUNKER_X + 16) {
        someoneAtDoor = true;
      }
      if (civ.x <= BUNKER_X + 4) {
        civ.x = BUNKER_X;
        civ.state = 'sheltered';
        civ.sheltered = true;
        civ.stateTimer = rng.range(4.0, 8.0);
        if (!state.bunker.shelteredIds.includes(civ.id)) {
          state.bunker.shelteredIds.push(civ.id);
        }
      }
      continue;
    }

    // EMERGING BACK INTO SANCTUARY
    if (civ.state === 'emerging') {
      civ.facing = 1;
      civ.x += 34 * dt;
      if (Math.abs(civ.x - civ.targetX) < 14 || civ.stateTimer <= 0) {
        assignCalmCivilianRoutine(civ, rng);
      } else {
        civ.stateTimer -= dt;
      }
      continue;
    }

    // CALM LIVING SANCTUARY ROUTINES
    civ.panic = Math.max(0, civ.panic - dt * 16);
    civ.stateTimer -= dt;

    if (civ.state === 'hauling_crates') {
      activeWorkers += 1;
      if (Math.abs(civ.targetX - civ.x) < 10) {
        if (civ.carryingCrate) {
          // Delivered crate to Bastion -> bonus Supplies!
          civ.carryingCrate = false;
          civ.targetX = rng.pick(CRATE_STATIONS) + rng.range(-12, 12);
          state.healthyEco.primary += 3.5;
          if (rng.chance(0.3)) {
            spawnFloatingText(state, HEALTHY_BASE_X + 24, 34, '+CAJA', PAL.tallowPale, 0.85);
          }
        } else {
          // Picked up crate!
          civ.carryingCrate = true;
          civ.targetX = HEALTHY_BASE_X + rng.range(24, 52);
        }
        if (civ.stateTimer <= 0 && !civ.carryingCrate) {
          assignCalmCivilianRoutine(civ, rng);
        }
      } else {
        const dir = civ.targetX > civ.x ? 1 : -1;
        civ.facing = dir;
        civ.x += dir * (civ.carryingCrate ? 22 : 29) * dt;
      }
    } else if (civ.state === 'eating') {
      activeWorkers += 0.35;
      if (Math.abs(civ.targetX - civ.x) > 8) {
        const dir = civ.targetX > civ.x ? 1 : -1;
        civ.facing = dir;
        civ.x += dir * 24 * dt;
      } else {
        if (rng.chance(0.015)) {
          civ.speechGlyph = '🍞';
          civ.speechTimer = 1.2;
        }
        if (civ.stateTimer <= 0) {
          assignCalmCivilianRoutine(civ, rng);
        }
      }
    } else if (civ.state === 'chatting') {
      activeWorkers += 0.3;
      const partner = civ.partnerId
        ? state.civilians.find((p) => p.id === civ.partnerId && p.state === 'chatting')
        : null;
      if (partner) {
        const desiredX = partner.x + (civ.id < partner.id ? -18 : 18);
        if (Math.abs(civ.x - desiredX) > 6) {
          const dir = desiredX > civ.x ? 1 : -1;
          civ.facing = dir;
          civ.x += dir * 22 * dt;
        } else {
          civ.facing = partner.x >= civ.x ? 1 : -1;
          if (rng.chance(0.018) && !civ.speechGlyph) {
            civ.speechGlyph = rng.pick(['...', '?', '☕', '...']);
            civ.speechTimer = 1.4;
          }
        }
      } else if (Math.abs(civ.targetX - civ.x) > 8) {
        const dir = civ.targetX > civ.x ? 1 : -1;
        civ.facing = dir;
        civ.x += dir * 22 * dt;
      }
      if (civ.stateTimer <= 0) {
        assignCalmCivilianRoutine(civ, rng);
      }
    } else if (civ.state === 'patrol_worry') {
      activeWorkers += 0.25;
      if (Math.abs(civ.targetX - civ.x) > 8) {
        const dir = civ.targetX > civ.x ? 1 : -1;
        civ.facing = dir;
        civ.x += dir * 21 * dt;
      } else {
        civ.facing = 1; // Looking nervously east toward the Desert
        if (rng.chance(0.02) && !civ.speechGlyph) {
          civ.speechGlyph = '?';
          civ.speechTimer = 1.1;
        }
        if (civ.stateTimer <= 0) {
          assignCalmCivilianRoutine(civ, rng);
        }
      }
    }
  }

  // Smooth bunker iron blast door animation
  const doorTarget = someoneAtDoor ? 1 : 0;
  state.bunker.doorOpen += (doorTarget - state.bunker.doorOpen) * Math.min(1, dt * 6);
  state.stats.civiliansAlive = aliveCount;

  // Civilian-driven Healthy Supplies income rate!
  // Resilient garrison rations (6.2/s floor) + calm civilian crate/work bonus (~8.2/s calm)
  const phaseBonus = 1 + (state.outbreakPhase - 1) * 0.08;
  const baseSuppliesRate = (6.2 + activeWorkers * 0.35) * phaseBonus;
  state.healthyEco.primaryRate = Number(baseSuppliesRate.toFixed(1));
  state.healthyEco.primary += baseSuppliesRate * dt;
}

function assignCalmCivilianRoutine(
  civ: WorldState['civilians'][number],
  rng: SeededRng,
): void {
  const roll = rng.next();
  civ.partnerId = null;
  if (roll < 0.42) {
    civ.state = 'hauling_crates';
    civ.carryingCrate = false;
    civ.targetX = rng.pick(CRATE_STATIONS) + rng.range(-14, 14);
    civ.stateTimer = rng.range(10, 18);
  } else if (roll < 0.68) {
    civ.state = 'eating';
    civ.carryingCrate = false;
    civ.targetX = rng.pick(FOOD_STATIONS) + rng.range(-10, 10);
    civ.stateTimer = rng.range(6, 12);
  } else if (roll < 0.88) {
    civ.state = 'chatting';
    civ.carryingCrate = false;
    civ.targetX = rng.pick(CHAT_SPOTS) + rng.range(-18, 18);
    civ.stateTimer = rng.range(6, 11);
  } else {
    civ.state = 'patrol_worry';
    civ.carryingCrate = false;
    civ.targetX = rng.range(830, 1020);
    civ.stateTimer = rng.range(5, 9);
  }
}

/**
 * Updates living Neutral Desert Fauna:
 * - Ash Beetles: small desert critters foraging dunes & scurrying away from combat.
 * - Amber Scorpions: territorial burrow guardians near veins that sting close intruders.
 * - Carrion Vultures: circling overhead in the desert sky, swooping down to scavenge corpses!
 */
export function updateFauna(state: WorldState, dt: number, rng: SeededRng): void {
  // Periodic slow desert wildlife respawn if ecosystem gets depleted
  if (state.fauna.length < 7 && rng.chance(dt * 0.04)) {
    const kind = rng.pick(['ash_beetle', 'carrion_vulture', 'amber_scorpion'] as const);
    const x = rng.range(BIOME_REFUGIO_END + 90, BIOME_DESIERTO_END - 90);
    state.fauna.push({
      id: state.nextEntityId++,
      kind,
      name:
        kind === 'amber_scorpion'
          ? 'Escorpión de Ámbar'
          : kind === 'carrion_vulture'
            ? 'Buitre Carroñero'
            : 'Escarabajo de Ceniza',
      x,
      z: rng.range(0.18, 0.82),
      altitude: kind === 'carrion_vulture' ? 74 : 0,
      vx: 0,
      facing: 1,
      hp: kind === 'amber_scorpion' ? 80 : kind === 'carrion_vulture' ? 48 : 30,
      maxHp: kind === 'amber_scorpion' ? 80 : kind === 'carrion_vulture' ? 48 : 30,
      state: kind === 'carrion_vulture' ? 'circling' : kind === 'amber_scorpion' ? 'guarding' : 'foraging',
      homeX: x,
      targetX: x,
      stateTimer: 3,
      attackTimer: 0,
      animTime: 0,
      biomassValue: kind === 'amber_scorpion' ? 36 : kind === 'carrion_vulture' ? 24 : 15,
      hitFlash: 0,
    });
  }

  for (let i = state.fauna.length - 1; i >= 0; i--) {
    const f = state.fauna[i]!;
    if (f.hp <= 0) {
      state.fauna.splice(i, 1);
      continue;
    }

    f.animTime += dt;
    if (f.hitFlash > 0) f.hitFlash = Math.max(0, f.hitFlash - dt);
    if (f.attackTimer > 0) f.attackTimer = Math.max(0, f.attackTimer - dt);
    f.stateTimer -= dt;

    // Find closest combat pony
    let nearestUnit = null;
    let nearestDist = Infinity;
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      const d = Math.abs(u.x - f.x);
      if (d < nearestDist) {
        nearestDist = d;
        nearestUnit = u;
      }
    }

    if (f.kind === 'ash_beetle') {
      // Skittish small critter: flees combat, otherwise scurries across dunes
      if (nearestUnit && nearestDist < 95) {
        f.state = 'fleeing';
        const away = f.x >= nearestUnit.x ? 1 : -1;
        f.facing = away;
        f.x = Math.max(BIOME_REFUGIO_END + 40, Math.min(BIOME_DESIERTO_END - 40, f.x + away * 52 * dt));
      } else {
        f.state = 'foraging';
        if (f.stateTimer <= 0 || Math.abs(f.targetX - f.x) < 6) {
          f.targetX = Math.max(
            BIOME_REFUGIO_END + 50,
            Math.min(BIOME_DESIERTO_END - 50, f.homeX + rng.range(-120, 120)),
          );
          f.stateTimer = rng.range(2.2, 5.5);
        } else {
          const dir = f.targetX > f.x ? 1 : -1;
          f.facing = dir;
          f.x += dir * 20 * dt;
        }
      }
    } else if (f.kind === 'amber_scorpion') {
      // Territorial burrow defender near veins
      if (nearestUnit && nearestDist < 72 && nearestUnit.altitude < 24) {
        f.state = 'attacking';
        const dir = nearestUnit.x >= f.x ? 1 : -1;
        f.facing = dir;
        if (nearestDist > 20) {
          f.x += dir * 36 * dt;
        } else if (f.attackTimer <= 0) {
          f.attackTimer = 1.25;
          damageUnit(state, nearestUnit, 11, 3, 0, 'neutral', rng);
        }
      } else {
        f.state = 'guarding';
        const dxHome = f.homeX - f.x;
        if (Math.abs(dxHome) > 28) {
          f.facing = dxHome > 0 ? 1 : -1;
          f.x += f.facing * 24 * dt;
        } else if (f.stateTimer <= 0) {
          f.targetX = f.homeX + rng.range(-48, 48);
          f.stateTimer = rng.range(2.5, 5.0);
        } else if (Math.abs(f.targetX - f.x) > 5) {
          f.facing = f.targetX > f.x ? 1 : -1;
          f.x += f.facing * 16 * dt;
        }
      }
    } else if (f.kind === 'carrion_vulture') {
      // Circles high in the desert sky; descends to scavenge unburned corpses when clear!
      let targetCorpse = null;
      let corpseDist = 280;
      for (const c of state.corpses) {
        if (c.incinerated || c.biomassRemaining <= 0) continue;
        const d = Math.abs(c.x - f.x);
        if (d < corpseDist) {
          corpseDist = d;
          targetCorpse = c;
        }
      }

      if (nearestUnit && nearestDist < 78) {
        f.state = 'fleeing';
        f.altitude = Math.min(92, f.altitude + 42 * dt);
        const away = f.x >= nearestUnit.x ? 1 : -1;
        f.facing = away;
        f.x = Math.max(BIOME_REFUGIO_END - 80, Math.min(BIOME_DESIERTO_END + 80, f.x + away * 64 * dt));
      } else if (targetCorpse) {
        f.state = 'scavenging';
        const dx = targetCorpse.x - f.x;
        if (Math.abs(dx) > 10) {
          f.facing = dx > 0 ? 1 : -1;
          f.x += f.facing * 46 * dt;
          f.altitude = Math.max(12, f.altitude - 26 * dt);
        } else {
          f.altitude = Math.max(2, f.altitude - 34 * dt);
          targetCorpse.biomassRemaining = Math.max(0, targetCorpse.biomassRemaining - dt * 4);
          if (rng.chance(0.1)) {
            spawnParticle(state, {
              x: targetCorpse.x + rng.range(-3, 3),
              y: 3,
              z: targetCorpse.z,
              vx: rng.range(-14, 14),
              vy: rng.range(10, 26),
              size: 2,
              color: PAL.bloodMid,
              life: 0.35,
              maxLife: 0.35,
              gravity: 160,
              kind: 'blood',
            });
          }
        }
      } else {
        f.state = 'circling';
        const desiredAlt = 68 + Math.sin(f.animTime * 1.4 + f.id) * 14;
        f.altitude += (desiredAlt - f.altitude) * Math.min(1, dt * 2.5);
        if (Math.abs(f.targetX - f.x) < 18 || f.stateTimer <= 0) {
          f.targetX = rng.range(BIOME_REFUGIO_END + 60, BIOME_DESIERTO_END - 60);
          f.stateTimer = rng.range(4, 9);
        }
        f.facing = f.targetX >= f.x ? 1 : -1;
        f.x += f.facing * 38 * dt;
      }
    }
  }
}
