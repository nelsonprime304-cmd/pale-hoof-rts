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
    if (civ.facingLockTimer > 0) civ.facingLockTimer = Math.max(0, civ.facingLockTimer - dt);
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
          civ.facingLockTimer = 0.4;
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
        const dir: 1 | -1 = civ.targetX > civ.x ? 1 : -1;
        setEntityFacingSmooth(civ, dir, 0.25);
        civ.x += dir * (civ.carryingCrate ? 22 : 29) * dt;
      }
    } else if (civ.state === 'eating') {
      activeWorkers += 0.35;
      if (Math.abs(civ.targetX - civ.x) > 8) {
        const dir: 1 | -1 = civ.targetX > civ.x ? 1 : -1;
        setEntityFacingSmooth(civ, dir, 0.25);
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
        if (Math.abs(civ.x - desiredX) > 9) {
          const dir: 1 | -1 = desiredX > civ.x ? 1 : -1;
          setEntityFacingSmooth(civ, dir, 0.35);
          civ.x += dir * 22 * dt;
        } else {
          const facePartner: 1 | -1 = partner.x >= civ.x ? 1 : -1;
          setEntityFacingSmooth(civ, facePartner, 0.4);
          if (rng.chance(0.018) && !civ.speechGlyph) {
            civ.speechGlyph = rng.pick(['...', '?', '☕', '...']);
            civ.speechTimer = 1.4;
          }
        }
      } else if (Math.abs(civ.targetX - civ.x) > 8) {
        const dir: 1 | -1 = civ.targetX > civ.x ? 1 : -1;
        setEntityFacingSmooth(civ, dir, 0.25);
        civ.x += dir * 22 * dt;
      }
      if (civ.stateTimer <= 0) {
        assignCalmCivilianRoutine(civ, rng);
      }
    } else if (civ.state === 'patrol_worry') {
      activeWorkers += 0.25;
      if (Math.abs(civ.targetX - civ.x) > 8) {
        const dir: 1 | -1 = civ.targetX > civ.x ? 1 : -1;
        setEntityFacingSmooth(civ, dir, 0.25);
        civ.x += dir * 21 * dt;
      } else {
        setEntityFacingSmooth(civ, 1, 0.4); // Looking nervously east toward the Desert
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

function setEntityFacingSmooth(
  entity: { facing: 1 | -1; facingLockTimer: number },
  desired: 1 | -1,
  lockSec: number,
): void {
  if (desired !== entity.facing && entity.facingLockTimer <= 0) {
    entity.facing = desired;
    entity.facingLockTimer = lockSec;
  }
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
 * Updates living Neutral Desert Fauna with realistic, independent wildlife behaviors:
 * - Ash Beetles: peaceful independent dune foragers with natural stop-and-dig pauses;
 *   only dart away in one committed direction if a ground pony nearly steps on them (<34px).
 * - Amber Scorpions: solitary burrow dwellers basking motionless near rocks/veins, taking
 *   short deliberate prowls within home turf; NEVER chase ponies across the desert — they only
 *   sting defensively if a ground pony enters immediate personal space (<34px near burrow).
 * - Carrion Vultures: majestically glide wide thermals high in the sky (ignoring ground ponies
 *   far below), cautiously spiral down to land & peck unburned corpses when safe, and launch
 *   a committed takeoff climb if approached on the ground.
 */
export function updateFauna(state: WorldState, dt: number, rng: SeededRng): void {
  // Periodic slow desert wildlife respawn if ecosystem gets depleted
  if (state.fauna.length < 7 && rng.chance(dt * 0.04)) {
    const kind = rng.pick(['ash_beetle', 'carrion_vulture', 'amber_scorpion'] as const);
    const x = rng.range(BIOME_REFUGIO_END + 90, BIOME_DESIERTO_END - 90);
    const z = rng.range(0.18, 0.82);
    const dir: 1 | -1 = rng.chance(0.5) ? 1 : -1;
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
      z,
      altitude: kind === 'carrion_vulture' ? rng.range(68, 92) : 0,
      vx: 0,
      facing: dir,
      hp: kind === 'amber_scorpion' ? 80 : kind === 'carrion_vulture' ? 48 : 30,
      maxHp: kind === 'amber_scorpion' ? 80 : kind === 'carrion_vulture' ? 48 : 30,
      state: kind === 'carrion_vulture' ? 'circling' : kind === 'amber_scorpion' ? 'guarding' : 'foraging',
      homeX: x,
      targetX: kind === 'carrion_vulture' ? Math.max(1220, Math.min(2380, x + dir * 300)) : x,
      targetZ: z,
      stateTimer: rng.range(2.5, 5.5),
      pauseTimer: kind === 'carrion_vulture' ? 0 : rng.range(1.2, 3.2),
      fleeTimer: 0,
      facingLockTimer: 0,
      attackTimer: 0,
      animTime: rng.range(0, 6),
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
    if (f.facingLockTimer > 0) f.facingLockTimer = Math.max(0, f.facingLockTimer - dt);
    if (f.pauseTimer > 0) f.pauseTimer = Math.max(0, f.pauseTimer - dt);
    if (f.fleeTimer > 0) f.fleeTimer = Math.max(0, f.fleeTimer - dt);
    f.stateTimer -= dt;

    // Separate closest ground unit vs closest altitude-matched unit so birds ignore ground ponies!
    let nearestGround = null;
    let nearestGroundDist = Infinity;
    let nearestSameAlt = null;
    let nearestSameAltDist = Infinity;

    for (const u of state.units) {
      if (u.hp <= 0) continue;
      const d = Math.abs(u.x - f.x);
      if (u.altitude < 16 && d < nearestGroundDist) {
        nearestGroundDist = d;
        nearestGround = u;
      }
      if (Math.abs(u.altitude - f.altitude) < 28 && d < nearestSameAltDist) {
        nearestSameAltDist = d;
        nearestSameAlt = u;
      }
    }

    if (f.kind === 'ash_beetle') {
      // Independent dune critter: scurry -> pause/forage -> scurry; only brief committed dart if nearly stepped on!
      if (f.fleeTimer > 0) {
        f.state = 'fleeing';
        const nextX = f.x + f.facing * 44 * dt;
        if (nextX <= BIOME_REFUGIO_END + 42 || nextX >= BIOME_DESIERTO_END - 42) {
          // Reached desert edge: hunker down calmly instead of spinning against the border!
          f.vx = 0;
          f.fleeTimer = 0;
          f.pauseTimer = 1.6;
        } else {
          f.vx = f.facing * 44;
          f.x = nextX;
        }
      } else if (nearestGround && nearestGroundDist < 34) {
        // Nearly stepped on -> pick ONE committed escape direction and dart away for 1.5s!
        let escapeDir: 1 | -1 = f.x >= nearestGround.x ? 1 : -1;
        if (f.x < BIOME_REFUGIO_END + 90) escapeDir = 1;
        else if (f.x > BIOME_DESIERTO_END - 90) escapeDir = -1;
        f.facing = escapeDir;
        f.facingLockTimer = 0.6;
        f.fleeTimer = 1.5;
        f.pauseTimer = 0;
        f.state = 'fleeing';
        f.vx = escapeDir * 44;
      } else {
        f.state = 'foraging';
        if (f.pauseTimer > 0) {
          // Sitting peacefully nibbling ash & twitching antennae
          f.vx = 0;
        } else {
          const dx = f.targetX - f.x;
          const dz = f.targetZ - f.z;
          if (Math.abs(dx) < 6 || f.stateTimer <= 0) {
            // Arrived: pause naturally, then pick a fresh independent spot around dunes
            f.vx = 0;
            f.pauseTimer = rng.range(1.8, 4.4);
            f.targetX = Math.max(
              BIOME_REFUGIO_END + 55,
              Math.min(BIOME_DESIERTO_END - 55, f.homeX + rng.range(-150, 150)),
            );
            f.targetZ = rng.range(0.18, 0.84);
            f.stateTimer = rng.range(3.5, 7.5);
          } else {
            const dir: 1 | -1 = dx > 0 ? 1 : -1;
            setEntityFacingSmooth(f, dir, 0.38);
            f.vx = f.facing * 17;
            f.x += f.vx * dt;
            if (Math.abs(dz) > 0.02) {
              f.z += Math.sign(dz) * Math.min(Math.abs(dz), 0.09 * dt);
            }
          }
        }
      }
    } else if (f.kind === 'amber_scorpion') {
      // Solitary burrow guardian: basks motionless, prowls slowly in its own tiny turf, NEVER chases ponies!
      const intrudingNearBurrow =
        nearestGround &&
        nearestGroundDist < 34 &&
        Math.abs(nearestGround.x - f.homeX) <= 68;
      const provokedClose = nearestGround && f.hitFlash > 0 && nearestGroundDist < 42;

      if (intrudingNearBurrow || provokedClose) {
        // Defensive stand-your-ground sting — does NOT chase ponies across the desert!
        f.state = 'attacking';
        const dx = nearestGround!.x - f.x;
        if (Math.abs(dx) > 5) {
          setEntityFacingSmooth(f, dx > 0 ? 1 : -1, 0.35);
        }
        if (nearestGroundDist > 21 && Math.abs(f.x - f.homeX) < 58) {
          f.vx = f.facing * 24;
          f.x += f.vx * dt;
        } else {
          f.vx = 0;
          if (nearestGroundDist <= 26 && f.attackTimer <= 0) {
            f.attackTimer = 1.35;
            damageUnit(state, nearestGround!, 10, 3, 0, 'neutral', rng);
          }
        }
      } else {
        f.state = 'guarding';
        if (f.pauseTimer > 0) {
          // Motionless scorpion basking in desert sun
          f.vx = 0;
        } else {
          const dxHome = f.homeX - f.x;
          if (Math.abs(dxHome) > 60) {
            // Walk unhurriedly back to home burrow turf
            const dir: 1 | -1 = dxHome > 0 ? 1 : -1;
            setEntityFacingSmooth(f, dir, 0.4);
            f.vx = f.facing * 18;
            f.x += f.vx * dt;
          } else {
            const dx = f.targetX - f.x;
            const dz = f.targetZ - f.z;
            if (Math.abs(dx) < 6 || f.stateTimer <= 0) {
              // Long realistic motionless ambush/basking pause
              f.vx = 0;
              f.pauseTimer = rng.range(2.8, 6.2);
              f.targetX = Math.max(
                BIOME_REFUGIO_END + 65,
                Math.min(BIOME_DESIERTO_END - 65, f.homeX + rng.range(-52, 52)),
              );
              f.targetZ = rng.range(0.2, 0.82);
              f.stateTimer = rng.range(3.0, 6.5);
            } else {
              const dir: 1 | -1 = dx > 0 ? 1 : -1;
              setEntityFacingSmooth(f, dir, 0.42);
              f.vx = f.facing * 14;
              f.x += f.vx * dt;
              if (Math.abs(dz) > 0.02) {
                f.z += Math.sign(dz) * Math.min(Math.abs(dz), 0.06 * dt);
              }
            }
          }
        }
      }
    } else if (f.kind === 'carrion_vulture') {
      // Majestic soaring scavenger: wide high thermals (ignores ground ponies far below!),
      // lands gently on quiet unburned corpses to peck, and takes off smoothly if disturbed!
      const disturbedOnGround = f.altitude < 38 && nearestGround && nearestGroundDist < 85;
      const disturbedInAir = nearestSameAlt && nearestSameAltDist < 55;

      if (f.fleeTimer > 0) {
        // Committed takeoff climb back to safe cruising thermals (never flips mid-escape!)
        f.state = 'fleeing';
        f.altitude = Math.min(92, f.altitude + 38 * dt);
        const nextX = f.x + f.facing * 56 * dt;
        if (nextX <= BIOME_REFUGIO_END + 30) {
          f.facing = 1;
          f.facingLockTimer = 0.8;
        } else if (nextX >= BIOME_DESIERTO_END - 30) {
          f.facing = -1;
          f.facingLockTimer = 0.8;
        } else {
          f.x = nextX;
        }
        f.vx = f.facing * 56;
        if (f.altitude >= 76 && f.fleeTimer < 1.2) {
          f.fleeTimer = 0;
          f.targetX = Math.max(
            BIOME_REFUGIO_END + 90,
            Math.min(BIOME_DESIERTO_END - 90, f.x + f.facing * rng.range(240, 420)),
          );
          f.stateTimer = rng.range(5, 10);
        }
      } else if (disturbedOnGround || disturbedInAir) {
        const threat = disturbedOnGround ? nearestGround! : nearestSameAlt!;
        let escapeDir: 1 | -1 = f.x >= threat.x ? 1 : -1;
        if (f.x < BIOME_REFUGIO_END + 120) escapeDir = 1;
        else if (f.x > BIOME_DESIERTO_END - 120) escapeDir = -1;
        f.facing = escapeDir;
        f.facingLockTimer = 0.85;
        f.fleeTimer = 2.4;
        f.state = 'fleeing';
        f.vx = escapeDir * 56;
      } else {
        // Look for a QUIET unburned corpse (no ponies standing right next to it!)
        let quietCorpse = null;
        let corpseDist = 260;
        for (const c of state.corpses) {
          if (c.incinerated || c.biomassRemaining <= 0) continue;
          if (c.x < BIOME_REFUGIO_END - 40 || c.x > BIOME_DESIERTO_END + 40) continue;
          const d = Math.abs(c.x - f.x);
          if (d >= corpseDist) continue;
          const ponyNearCorpse = state.units.some(
            (u) => u.hp > 0 && u.altitude < 20 && Math.abs(u.x - c.x) < 110,
          );
          if (!ponyNearCorpse) {
            corpseDist = d;
            quietCorpse = c;
          }
        }

        if (quietCorpse) {
          f.state = 'scavenging';
          const dx = quietCorpse.x - f.x;
          if (Math.abs(dx) > 12) {
            const dir: 1 | -1 = dx > 0 ? 1 : -1;
            setEntityFacingSmooth(f, dir, 0.45);
            f.vx = f.facing * 42;
            f.x += f.vx * dt;
            f.altitude = Math.max(10, f.altitude - 24 * dt);
            f.z += (quietCorpse.z - f.z) * Math.min(1, dt * 1.8);
          } else {
            f.vx = 0;
            f.altitude = Math.max(0, f.altitude - 30 * dt);
            if (f.altitude <= 2) {
              // Grounded & pecking rhythmically at the corpse
              quietCorpse.biomassRemaining = Math.max(0, quietCorpse.biomassRemaining - dt * 3.5);
              if (rng.chance(0.08)) {
                spawnParticle(state, {
                  x: quietCorpse.x + rng.range(-3, 3),
                  y: 3,
                  z: quietCorpse.z,
                  vx: rng.range(-12, 12),
                  vy: rng.range(10, 24),
                  size: 2,
                  color: PAL.bloodMid,
                  life: 0.35,
                  maxLife: 0.35,
                  gravity: 160,
                  kind: 'blood',
                });
              }
            }
          }
        } else {
          // Wide, lazy thermal soaring high across the Neutral Desert sky
          f.state = 'circling';
          const desiredAlt = 74 + Math.sin(f.animTime * 0.85 + f.id * 1.7) * 14;
          f.altitude += (desiredAlt - f.altitude) * Math.min(1, dt * 1.8);
          const dx = f.targetX - f.x;
          if (Math.abs(dx) < 26 || f.stateTimer <= 0) {
            // Bank smoothly in wide opposing sweeps across the desert sky
            const nextDir: 1 | -1 = f.x > 1800 ? -1 : 1;
            const span = rng.range(280, 520);
            f.targetX = Math.max(
              BIOME_REFUGIO_END + 70,
              Math.min(BIOME_DESIERTO_END - 70, f.x + nextDir * span),
            );
            f.stateTimer = rng.range(7, 13);
          }
          const dir: 1 | -1 = f.targetX >= f.x ? 1 : -1;
          setEntityFacingSmooth(f, dir, 0.7);
          f.vx = f.facing * 32;
          f.x += f.vx * dt;
        }
      }
    }
  }
}
