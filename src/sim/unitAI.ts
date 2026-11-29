import {
  AIR_CRUISE_ALT,
  BIOME_DESIERTO_END,
  HEALTHY_BASE_X,
  INFECTED_BASE_X,
  NEST_BONK_WALL_XS,
  TOWER_SPECS,
  UNIT_SPECS,
  WORLD_WIDTH,
} from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { emitSound } from '../core/state';
import type { CombatUnit, MineralVein, TowerStructure, WorldState } from '../core/types';
import {
  addMyceliumAt,
  alertNearbyInfected,
  applyMoraleDeltaNear,
  damageBase,
  damageCivilian,
  damageFauna,
  damageTower,
  damageUnit,
  getMyceliumAt,
  getVeteranDamageMult,
  isLitAt,
  spawnCombatVfx,
  spawnFloatingText,
  spawnParticle,
  spawnProjectile,
} from './combat';

/**
 * Deep Individual Utility + FSM AI for every Healthy & Infected combat pony:
 * - Solid wall collision (barricades & bone walls genuinely block ground pushes!)
 * - Active class identities (Guard Shield Wall, Crossbow Slow, Pegasus Dive Bonus,
 *   Purifier Cauterization & Vein Cleansing, Arcanista Area Purge, Errático Pack Frenzy)
 * - Mechanical Light vs Darkness at Blood Moon night!
 * - Reliable player orders, hold leash, Sapper survival vs Scorpions, and Nest wall-bonking antics!
 */
export function updateUnits(state: WorldState, dt: number, rng: SeededRng): void {
  for (let i = state.units.length - 1; i >= 0; i--) {
    const u = state.units[i]!;
    if (u.hp <= 0) {
      state.units.splice(i, 1);
      continue;
    }

    const spec = UNIT_SPECS[u.kind];
    u.animTime += dt;
    if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt);
    if (u.attackTimer > 0) u.attackTimer = Math.max(0, u.attackTimer - dt);
    if (u.frenzyTimer > 0) u.frenzyTimer = Math.max(0, u.frenzyTimer - dt);
    if (u.bonkCooldown > 0) u.bonkCooldown = Math.max(0, u.bonkCooldown - dt);
    if (u.slowTimer > 0) u.slowTimer = Math.max(0, u.slowTimer - dt);
    if (u.facingLockTimer > 0) u.facingLockTimer = Math.max(0, u.facingLockTimer - dt);
    if (u.heroSkillCooldown > 0) u.heroSkillCooldown = Math.max(0, u.heroSkillCooldown - dt);
    if (u.speechTimer > 0) {
      u.speechTimer -= dt;
      if (u.speechTimer <= 0) u.speechGlyph = null;
    }
    u.lastAttackProgress = spec.attackCooldown > 0 ? Math.max(0, u.attackTimer / spec.attackCooldown) : 0;

    // Atmospheric micro-feedback: wounded blood drips & critical viral spore wisps
    if (u.hp < u.maxHp * 0.35 && rng.chance(0.055)) {
      spawnParticle(state, {
        x: u.x + rng.range(-5, 5),
        y: u.altitude + rng.range(6, 13),
        z: u.z,
        vx: rng.range(-6, 6),
        vy: rng.range(-4, 6),
        size: 1.5,
        color: u.faction === 'infected' ? PAL.bloodDark : PAL.bloodFresh,
        life: 0.42,
        maxLife: 0.42,
        gravity: 165,
        kind: 'blood',
      });
    }
    if (u.faction === 'healthy' && u.viralLoad >= 68 && rng.chance(0.075)) {
      spawnParticle(state, {
        x: u.x + rng.range(-6, 6),
        y: u.altitude + rng.range(10, 18),
        z: u.z,
        vx: rng.range(-8, 8),
        vy: rng.range(10, 22),
        size: 1.8,
        color: rng.pick([PAL.bileLight, PAL.sporePale]),
        life: 0.55,
        maxLife: 0.55,
        gravity: -8,
        kind: 'spore',
      });
    }

    if (u.state === 'mutating') {
      u.vx = 0;
      u.vz = 0;
      continue;
    }

    if (u.faction === 'healthy') {
      updateHealthyPonyAI(state, u, dt, rng);
    } else {
      updateInfectedPonyAI(state, u, dt, rng);
    }

    // Solid Wall Collision: ground units cannot walk straight past enemy Barricades / Bone Walls!
    if (!spec.isFlying) {
      enforceSolidWallCollision(state, u);
    }

    // Balanced Z-band depth separation (deterministic tie-breaker by ID)
    applyDepthSeparation(state, u, dt);

    u.x = Math.max(120, Math.min(WORLD_WIDTH - 120, u.x));
    u.z = Math.max(0.1, Math.min(0.92, u.z));
  }
}

function enforceSolidWallCollision(state: WorldState, u: CombatUnit): void {
  const enemyFaction = u.faction === 'healthy' ? 'infected' : 'healthy';
  for (const node of state.buildNodes) {
    if (!node.tower || node.tower.faction !== enemyFaction || node.tower.hp <= 0) continue;
    if (!TOWER_SPECS[node.tower.kind].isWall) continue;
    if (u.faction === 'healthy' && u.x > node.x - 22 && u.x < node.x + 12) {
      u.x = node.x - 22;
      if (u.vx > 0) u.vx = 0;
    } else if (u.faction === 'infected' && u.x < node.x + 22 && u.x > node.x - 12) {
      u.x = node.x + 22;
      if (u.vx < 0) u.vx = 0;
    }
  }
}

function applyDepthSeparation(state: WorldState, u: CombatUnit, dt: number): void {
  let pushZ = 0;
  for (const other of state.units) {
    if (other.id === u.id || other.hp <= 0) continue;
    if (Math.abs(other.altitude - u.altitude) > 22) continue;
    const dx = Math.abs(other.x - u.x);
    if (dx < 16) {
      const dz = u.z - other.z;
      if (Math.abs(dz) < 0.14) {
        const dir = dz === 0 ? (u.id > other.id ? 1 : -1) : dz > 0 ? 1 : -1;
        pushZ += dir * 0.45;
      }
    }
  }
  u.z += pushZ * dt;
}

function getEffectiveSpeed(state: WorldState, u: CombatUnit): number {
  const spec = UNIT_SPECS[u.kind];
  let spd = spec.speed;
  if (u.slowTimer > 0) {
    spd *= 0.72; // Crossbow Containment Bolt slow!
  }
  if (u.faction === 'healthy') {
    if (u.viralLoad >= 65) spd *= 0.74;
    else if (u.viralLoad >= 30) spd *= 0.88;
    if (state.weather === 'sandstorm' && u.x > 1160 && u.x < 2440) spd *= 0.86;
  } else {
    // Mechanical Light vs Darkness: Night speed buff ONLY applies in darkness!
    if (state.isNight && !isLitAt(state, u.x)) spd *= 1.2;
    if (getMyceliumAt(state, u.x) > 0.25 && !spec.isFlying) spd *= 1.12;
    if (u.frenzyTimer > 0) spd *= 1.26;
  }
  return spd;
}

function updateHealthyPonyAI(
  state: WorldState,
  u: CombatUnit,
  dt: number,
  rng: SeededRng,
): void {
  const spec = UNIT_SPECS[u.kind];
  const speed = getEffectiveSpeed(state, u);
  const lit = isLitAt(state, u.x);

  // Active Hero Trait: Arcanista de la Corona passive Area Viral Purge pulse every ~3s without interrupting her beam!
  if (u.kind === 'hero_crown') {
    u.stateTimer -= dt;
    if (u.stateTimer <= 0) {
      u.stateTimer = 2.8;
      let purgedAny = false;
      for (const ally of state.units) {
        if (ally.faction === 'healthy' && ally.hp > 0 && Math.abs(ally.x - u.x) <= 125) {
          if (ally.viralLoad > 0 && ally.state !== 'mutating') {
            ally.viralLoad = Math.max(0, ally.viralLoad - 22);
            purgedAny = true;
          }
          if (ally.hp < ally.maxHp) {
            ally.hp = Math.min(ally.maxHp, ally.hp + 14);
            purgedAny = true;
          }
        }
      }
      if (purgedAny) {
        spawnCombatVfx(state, {
          kind: 'howl_ring',
          x: u.x,
          y: 16,
          z: u.z,
          facing: u.facing,
          life: 0.4,
          maxLife: 0.4,
          color: PAL.tallowPale,
          radius: 95,
        });
        emitSound(state, 'heal_chime', u.x, 0.45);
      }
    }
  }

  // Morale dynamics (light & heroes stabilize morale; night darkness & Howlers/Apex drain it)
  let moraleDelta = 2.2;
  if (u.x < 780 || lit) moraleDelta += 3.2;
  if (state.isNight && !lit && u.x > 1100) moraleDelta -= 1.3;

  for (const other of state.units) {
    if (other.hp <= 0 || other.id === u.id) continue;
    const d = Math.abs(other.x - u.x);
    if (other.faction === 'healthy') {
      const os = UNIT_SPECS[other.kind];
      if (os.moraleAura && d < 165) moraleDelta += os.moraleAura * 0.42;
    } else if (other.faction === 'infected') {
      const os = UNIT_SPECS[other.kind];
      if (os.fearAura && d < 175) moraleDelta -= os.fearAura * 0.24;
    }
  }
  if (spec.isHero) moraleDelta += 12;
  u.morale = Math.max(0, Math.min(100, u.morale + moraleDelta * dt));

  if (u.morale < 14 && !spec.isHero) {
    u.state = 'panicking';
    u.facing = -1;
    u.vx = -speed * 1.1;
    u.x += u.vx * dt;
    if (!u.speechGlyph && rng.chance(0.05)) {
      u.speechGlyph = '!';
      u.speechTimer = 1.0;
    }
    if (u.x <= HEALTHY_BASE_X + 160) {
      u.morale = Math.min(100, u.morale + 24 * dt);
    }
    return;
  }

  if (u.stance === 'retreat') {
    const safeX = findNearestHealthyDropoffX(state, u.x);
    if (Math.abs(u.x - safeX) > 28) {
      u.state = 'moving';
      moveUnitTowardX(u, safeX, speed * 1.05, dt);
      maintainFlyingAltitude(u, dt, false);
      return;
    }
    u.stance = 'hold';
    u.holdAnchorX = safeX;
  }

  // MEDIC SUPPORT: Priority #1 = Purge high viral load, #2 = Heal HP, #3 = Safe corpse incineration!
  if (u.kind === 'medic') {
    const handled = runMedicSupportAI(state, u, speed, dt, rng);
    if (handled) return;
  }

  // SAPPER ECONOMY: If explicitly ordered by player (`orderX`), march there first (unless fleeing); otherwise auto-mine/repair
  if (spec.canMine && u.orderTargetId === null) {
    if (u.orderX !== null) {
      if (Math.abs(u.orderX - u.x) <= 14) {
        u.orderX = null;
        u.vx = 0;
      } else {
        u.state = 'moving';
        moveUnitTowardX(u, u.orderX, speed, dt);
        return;
      }
    }
    if (u.stance !== 'hold') {
      const handled = runSapperEconomyAI(state, u, speed, dt, rng);
      if (handled) return;
    }
  }

  // SIGHT RANGE (reduced in desert sandstorms or unlit Blood Moon darkness!)
  let sightMod = 1.0;
  if (state.weather === 'sandstorm' && u.x > 1160 && u.x < 2440) sightMod *= 0.75;
  if (state.isNight && !lit) sightMod *= 0.82;
  const effectiveSight = spec.sightRange * sightMod;

  // Hold Leash: only applies once unit has reached its destination (`orderX === null`)!
  const holdAnchor = u.stance === 'hold' && u.orderX === null ? (u.holdAnchorX ?? u.x) : null;
  if (holdAnchor !== null && Math.abs(u.x - holdAnchor) > 115) {
    u.state = 'moving';
    moveUnitTowardX(u, holdAnchor, speed, dt);
    maintainFlyingAltitude(u, dt, false);
    return;
  }

  const target = acquireBestEnemyTarget(state, u, effectiveSight);

  if (target.unit) {
    const enemy = target.unit;
    const dist = Math.abs(enemy.x - u.x);
    const enemySpec = UNIT_SPECS[enemy.kind];

    // Intelligent Kiting with hysteresis (enter < 56px, keep backing off until 82px -> ZERO oscillation!)
    const wantsKite = u.state === 'kiting' ? dist < 82 : dist < 56;
    if (
      !spec.isFlying &&
      spec.attackRange >= 120 &&
      !enemySpec.isFlying &&
      wantsKite &&
      u.attackTimer > 0.22 &&
      u.x > HEALTHY_BASE_X + 60
    ) {
      u.state = 'kiting';
      const awayDir: 1 | -1 = enemy.x >= u.x ? -1 : 1;
      if (dist > 4) setUnitFacingSmooth(u, enemy.x >= u.x ? 1 : -1, 0.22);
      u.vx = awayDir * speed * 0.85;
      u.x += u.vx * dt;
      return;
    }

    if (spec.isFlying && enemy.altitude < 22) {
      runAerialDiveAttack(state, u, enemy, speed, dt, rng);
      return;
    }

    if (dist > 4) setUnitFacingSmooth(u, enemy.x >= u.x ? 1 : -1, 0.2);
    if (dist <= spec.attackRange) {
      u.state = 'fighting';
      u.vx = 0;
      if (spec.isFlying) {
        u.altitude += (enemy.altitude - u.altitude) * Math.min(1, dt * 4);
      }
      if (u.attackTimer <= 0) {
        performUnitAttack(state, u, enemy, rng);
      }
    } else if (holdAnchor === null || Math.abs(enemy.x - holdAnchor) <= 115) {
      u.state = 'moving';
      moveUnitTowardX(u, enemy.x, speed, dt);
      maintainFlyingAltitude(u, dt, false);
    } else {
      u.state = 'idle';
      u.vx = 0;
    }
    return;
  }

  if (target.tower) {
    engageEnemyTower(state, u, target.tower, speed, dt, rng);
    return;
  }

  if (target.base) {
    engageEnemyBase(state, u, speed, dt, rng);
    return;
  }

  // PURIFIER VEIN CLEANSING: Purify Corrupted Desert Veins back into Amber Veins when safe!
  if (u.kind === 'purifier' || u.kind === 'hero_crown') {
    for (const v of state.veins) {
      if (v.corrupted && Math.abs(v.x - u.x) <= 130) {
        u.state = 'purging';
        u.vx = 0;
        if (Math.abs(v.x - u.x) > 4) setUnitFacingSmooth(u, v.x >= u.x ? 1 : -1, 0.25);
        v.corruptProgress = Math.max(0, v.corruptProgress - 18 * dt);
        addMyceliumAt(state, v.x, -0.07 * dt, 55);
        if (rng.chance(0.25)) {
          spawnCombatVfx(state, {
            kind: 'heal_beam',
            x: u.x + u.facing * 8,
            y: 18,
            z: u.z,
            x2: v.x,
            y2: 10,
            facing: u.facing,
            life: 0.16,
            maxLife: 0.16,
            color: PAL.tallowPale,
          });
        }
        if (v.corruptProgress <= 0) {
          v.corrupted = false;
          spawnFloatingText(state, v.x, 28, 'VETA PURIFICADA', PAL.amberGlint, 1.4);
          emitSound(state, 'beam_purge', v.x, 0.75);
        }
        return;
      }
    }
  }

  // Only defend against Amber Scorpions if they are attacking nearby or directly blocking our path (don't chase peaceful wildlife!)
  if (!spec.canMine && u.kind !== 'medic' && !spec.isFlying) {
    for (const f of state.fauna) {
      if (f.hp <= 0 || f.kind !== 'amber_scorpion') continue;
      const d = Math.abs(f.x - u.x);
      const triggerRange = f.state === 'attacking' ? Math.min(spec.attackRange + 10, 95) : 44;
      if (d <= triggerRange) {
        if (d > 4) setUnitFacingSmooth(u, f.x >= u.x ? 1 : -1, 0.25);
        if (d <= spec.attackRange + 12) {
          u.state = 'fighting';
          u.vx = 0;
          if (u.attackTimer <= 0) {
            u.attackTimer = spec.attackCooldown;
            damageFauna(state, f, spec.attackDamage, 'healthy', rng);
            emitSound(state, spec.attackRange >= 85 ? 'crossbow' : 'melee_clang', u.x, 0.5);
          }
        } else {
          u.state = 'moving';
          moveUnitTowardX(u, f.x, speed, dt);
        }
        return;
      }
    }
  }

  maintainFlyingAltitude(u, dt, false);
  // True RTS Attack-Move destination: advance toward `orderX` whenever path ahead is clear!
  if (u.orderX !== null) {
    if (Math.abs(u.orderX - u.x) <= 14) {
      u.orderX = null;
      u.vx = 0;
      if (u.stance === 'hold') u.holdAnchorX = u.x;
    } else {
      u.state = 'moving';
      moveUnitTowardX(u, u.orderX, speed, dt);
    }
    return;
  }

  if (u.stance === 'advance') {
    u.state = 'moving';
    moveUnitTowardX(u, INFECTED_BASE_X - 42, speed, dt);
  } else if (holdAnchor !== null && Math.abs(u.x - holdAnchor) > 16) {
    u.state = 'moving';
    moveUnitTowardX(u, holdAnchor, speed * 0.85, dt);
  } else {
    u.state = 'idle';
    u.vx = 0;
    u.facing = 1;
  }
}

function runMedicSupportAI(
  state: WorldState,
  u: CombatUnit,
  speed: number,
  dt: number,
  rng: SeededRng,
): boolean {
  let urgentPatient: CombatUnit | null = null;
  let bestScore = 0;

  for (const ally of state.units) {
    if (ally.faction !== 'healthy' || ally.hp <= 0 || ally.id === u.id || ally.state === 'mutating') {
      continue;
    }
    const dist = Math.abs(ally.x - u.x);
    if (dist > 340) continue;
    let score = 0;
    if (ally.viralLoad >= 15) {
      score += 80 + ally.viralLoad * 1.8;
    }
    const missingHpPct = 1 - ally.hp / ally.maxHp;
    if (missingHpPct > 0.08) {
      score += missingHpPct * 65;
    }
    score -= dist * 0.14;
    if (score > bestScore) {
      bestScore = score;
      urgentPatient = ally;
    }
  }

  if (urgentPatient) {
    const dist = Math.abs(urgentPatient.x - u.x);
    if (dist > 4) setUnitFacingSmooth(u, urgentPatient.x >= u.x ? 1 : -1, 0.25);
    if (dist <= 96) {
      u.vx = 0;
      const purging = urgentPatient.viralLoad > 0;
      u.state = purging ? 'purging' : 'healing';
      if (u.attackTimer <= 0) {
        u.attackTimer = 0.8;
        urgentPatient.hp = Math.min(urgentPatient.maxHp, urgentPatient.hp + 22);
        if (purging) {
          urgentPatient.viralLoad = Math.max(0, urgentPatient.viralLoad - 34);
        }
        urgentPatient.morale = Math.min(100, urgentPatient.morale + 7);
        // Secondary quarantine mist lightly cleanses nearby squadmates around the patient
        for (const near of state.units) {
          if (
            near.id !== urgentPatient.id &&
            near.faction === 'healthy' &&
            near.hp > 0 &&
            near.state !== 'mutating' &&
            Math.abs(near.x - urgentPatient.x) <= 46
          ) {
            if (near.viralLoad > 0) near.viralLoad = Math.max(0, near.viralLoad - 6);
            if (near.hp < near.maxHp) near.hp = Math.min(near.maxHp, near.hp + 4);
          }
        }
        emitSound(state, 'heal_chime', u.x, 0.45);
        spawnCombatVfx(state, {
          kind: 'heal_beam',
          x: u.x + u.facing * 8,
          y: 16,
          z: u.z,
          x2: urgentPatient.x,
          y2: urgentPatient.altitude + 14,
          facing: u.facing,
          life: 0.24,
          maxLife: 0.24,
          color: purging ? PAL.tallowPale : PAL.parchment,
        });
        for (let k = 0; k < 5; k++) {
          spawnParticle(state, {
            x: urgentPatient.x + rng.range(-8, 8),
            y: urgentPatient.altitude + rng.range(6, 18),
            z: urgentPatient.z,
            vx: rng.range(-10, 10),
            vy: rng.range(16, 36),
            size: 2,
            color: purging ? PAL.tallowPale : PAL.parchment,
            life: 0.55,
            maxLife: 0.55,
            gravity: -10,
            kind: 'heal',
          });
        }
      }
      return true;
    } else {
      u.state = 'moving';
      moveUnitTowardX(u, urgentPatient.x, speed, dt);
      return true;
    }
  }

  // Safely incinerate nearby unburned corpses ONLY when no enemy is right next to the Medic!
  const enemyVeryClose = state.units.some(
    (e) => e.faction === 'infected' && e.hp > 0 && Math.abs(e.x - u.x) < 95,
  );
  if (!enemyVeryClose) {
    for (const c of state.corpses) {
      if (!c.incinerated && Math.abs(c.x - u.x) < 120) {
        if (Math.abs(c.x - u.x) > 42) {
          u.state = 'moving';
          moveUnitTowardX(u, c.x, speed, dt);
        } else if (u.attackTimer <= 0) {
          u.state = 'purging';
          u.vx = 0;
          u.attackTimer = 0.7;
          u.facing = c.x >= u.x ? 1 : -1;
          c.incinerated = true;
          c.burnedTimer = 2.4;
          state.stats.corpsesIncinerated += 1;
          emitSound(state, 'incinerate', c.x, 0.55);
          spawnFloatingText(state, c.x, 16, 'INCINERADO', PAL.tallowBright, 0.9);
        }
        return true;
      }
    }
  }

  return false;
}

function runSapperEconomyAI(
  state: WorldState,
  u: CombatUnit,
  speed: number,
  dt: number,
  rng: SeededRng,
): boolean {
  // Flee with hysteresis (enter < 84px, keep fleeing until > 135px -> ZERO edge vibration!)
  const fleeRange = u.state === 'kiting' ? 135 : 84;
  for (const e of state.units) {
    if (e.faction === 'infected' && e.hp > 0 && Math.abs(e.x - u.x) < fleeRange) {
      u.state = 'kiting';
      moveUnitTowardX(u, HEALTHY_BASE_X, speed * 1.12, dt);
      return true;
    }
  }
  const scorpFleeRange = u.state === 'kiting' ? 76 : 46;
  for (const f of state.fauna) {
    if (f.hp > 0 && f.kind === 'amber_scorpion' && f.state === 'attacking' && Math.abs(f.x - u.x) < scorpFleeRange) {
      u.state = 'kiting';
      moveUnitTowardX(u, HEALTHY_BASE_X, speed * 1.1, dt);
      return true;
    }
  }

  // Repair nearby damaged Healthy tower
  for (const node of state.buildNodes) {
    if (
      node.tower &&
      node.tower.faction === 'healthy' &&
      node.tower.hp < node.tower.maxHp * 0.92 &&
      Math.abs(node.x - u.x) < 160
    ) {
      if (Math.abs(node.x - u.x) > 26) {
        u.state = 'moving';
        moveUnitTowardX(u, node.x, speed, dt);
      } else {
        u.state = 'mining';
        u.vx = 0;
        u.facing = node.x >= u.x ? 1 : -1;
        node.tower.hp = Math.min(node.tower.maxHp, node.tower.hp + 18 * dt);
        if (rng.chance(0.08)) {
          emitSound(state, 'mine_clink', node.x, 0.35);
        }
      }
      return true;
    }
  }

  const anyActiveVein = state.veins.some((v) => !v.corrupted && v.amberRemaining > 0);

  // Deliver full load OR deliver partial load if no veins remain!
  if (u.carryOre >= u.carryMax || (!anyActiveVein && u.carryOre >= 1)) {
    const dropX = findNearestHealthyDropoffX(state, u.x);
    if (Math.abs(u.x - dropX) > 26) {
      u.state = 'returning_ore';
      moveUnitTowardX(u, dropX, speed * 0.94, dt);
    } else {
      state.healthyEco.secondary += u.carryOre;
      state.stats.amberHarvested += u.carryOre;
      spawnFloatingText(state, dropX, 34, `+${Math.round(u.carryOre)} ÁMBAR`, PAL.amberGlint, 1.1);
      u.carryOre = 0;
      u.state = 'idle';
    }
    return true;
  }

  let targetVein: MineralVein | null = null;
  if (u.targetVeinId !== null) {
    const v = state.veins.find((x) => x.id === u.targetVeinId);
    if (v && !v.corrupted && v.amberRemaining > 0) targetVein = v;
  }
  if (!targetVein) {
    let bestScore = Infinity;
    for (const v of state.veins) {
      if (v.corrupted || v.amberRemaining <= 0) continue;
      const isSurged = state.amberSurgeTimer > 0 && state.amberSurgeVeinId === v.id;
      const d = Math.abs(v.x - u.x) - (isSurged ? 260 : 0);
      if (d < bestScore) {
        bestScore = d;
        targetVein = v;
      }
    }
    u.targetVeinId = targetVein ? targetVein.id : null;
  }

  if (targetVein) {
    const dx = Math.abs(targetVein.x - u.x);
    if (dx > 22) {
      u.state = 'moving';
      moveUnitTowardX(u, targetVein.x, speed, dt);
    } else {
      u.state = 'mining';
      u.vx = 0;
      u.facing = targetVein.x >= u.x ? 1 : -1;
      const isSurged = state.amberSurgeTimer > 0 && state.amberSurgeVeinId === targetVein.id;
      const mineRate = isSurged ? 19.0 : 9.5;
      const mined = Math.min(targetVein.amberRemaining, mineRate * dt);
      targetVein.amberRemaining -= mined;
      u.carryOre += mined;
      if (u.attackTimer <= 0) {
        u.attackTimer = 0.72;
        emitSound(state, 'mine_clink', targetVein.x, 0.45);
        for (let s = 0; s < 3; s++) {
          spawnParticle(state, {
            x: targetVein.x + rng.range(-4, 4),
            y: 12,
            z: targetVein.z,
            vx: rng.range(-30, 30),
            vy: rng.range(24, 54),
            size: 2,
            color: rng.pick([PAL.amberGlint, PAL.amberLight]),
            life: 0.35,
            maxLife: 0.35,
            gravity: 170,
            kind: 'spark',
          });
        }
      }
    }
    return true;
  }

  return false;
}

function updateInfectedPonyAI(
  state: WorldState,
  u: CombatUnit,
  dt: number,
  rng: SeededRng,
): void {
  const spec = UNIT_SPECS[u.kind];
  const speed = getEffectiveSpeed(state, u);

  if (u.orderX !== null) {
    u.alerted = true;
  }

  // Local Pheromone Beacon check (strictly within 560px radius, not map-wide!)
  const rawBeacon = state.beacons.length > 0 ? state.beacons[state.beacons.length - 1]! : null;
  const localBeacon = rawBeacon && Math.abs(rawBeacon.x - u.x) <= 560 ? rawBeacon : null;

  const nightSightMult = state.isNight && !isLitAt(state, u.x) ? 1.25 : 1.0;
  const target = acquireBestEnemyTarget(state, u, spec.sightRange * nightSightMult);

  if (target.unit || target.tower || target.base || localBeacon || u.frenzyTimer > 0) {
    if (!u.alerted) {
      u.alerted = true;
      u.speechGlyph = '!';
      u.speechTimer = 0.85;
      alertNearbyInfected(state, u.x, 150);
    }
  }

  // "SEEMINGLY HARMLESS" INSTINCTIVE NEST ROUTINES (wall-bonking, clowning, bone-poking!)
  if (!u.alerted && u.x >= BIOME_DESIERTO_END - 40) {
    if (spec.isFlying) {
      // Unalerted Winged Stalker lazily circles above the Nest ruins until wave/alert!
      u.state = 'stumble_wander';
      maintainFlyingAltitude(u, dt, false);
      const patrolX = 2940 + Math.sin(u.animTime * 0.45 + u.animPhase) * 240;
      moveUnitTowardX(u, patrolX, speed * 0.42, dt);
      return;
    }
    runSeeminglyHarmlessNestAI(state, u, speed, dt, rng);
    return;
  }

  // SPORE WEAVER: Corrupt Desert Mineral Veins into pulsing Spore Vents!
  if (spec.canCorruptVein && !target.unit) {
    const handled = runSporeWeaverCorruptAI(state, u, speed, dt, rng);
    if (handled) return;
  }

  // WOUNDED INFECTED FEED ON FRESH CORPSES
  if (!spec.isFlying && u.hp < u.maxHp * 0.72 && !target.unit) {
    for (const c of state.corpses) {
      if (!c.incinerated && c.biomassRemaining > 2 && Math.abs(c.x - u.x) < 110) {
        if (Math.abs(c.x - u.x) > 16) {
          u.state = 'moving';
          moveUnitTowardX(u, c.x, speed, dt);
        } else {
          u.state = 'feeding';
          u.vx = 0;
          const bite = Math.min(c.biomassRemaining, 10 * dt);
          c.biomassRemaining -= bite;
          u.hp = Math.min(u.maxHp, u.hp + bite * 1.25);
          state.infectedEco.primary += bite * 0.55;
          state.stats.biomassHarvested += bite * 0.55;
          if (rng.chance(0.1)) {
            spawnParticle(state, {
              x: c.x,
              y: 5,
              z: c.z,
              vx: rng.range(-18, 18),
              vy: rng.range(18, 38),
              size: 2,
              color: PAL.bloodFresh,
              life: 0.4,
              maxLife: 0.4,
              gravity: 190,
              kind: 'blood',
            });
          }
        }
        return;
      }
    }
  }

  // OPPORTUNISTIC BITE ON CLOSE DESERT FAUNA (never detour/chase tiny critters across the desert!)
  if (!target.unit && u.x > 1140 && u.x < 2480) {
    for (const f of state.fauna) {
      if (f.hp <= 0) continue;
      if (Math.abs(f.altitude - u.altitude) > 26) continue;
      const d = Math.abs(f.x - u.x);
      const opportunismRange = spec.isFlying && f.kind === 'carrion_vulture' ? 64 : 38;
      if (d < opportunismRange) {
        if (d > 4) setUnitFacingSmooth(u, f.x >= u.x ? 1 : -1, 0.25);
        if (d <= spec.attackRange + 8) {
          u.state = 'fighting';
          u.vx = 0;
          if (u.attackTimer <= 0) {
            u.attackTimer = spec.attackCooldown;
            damageFauna(state, f, spec.attackDamage, 'infected', rng);
            emitSound(state, 'bite', u.x, 0.55);
          }
        } else {
          u.state = 'moving';
          moveUnitTowardX(u, f.x, speed, dt);
        }
        return;
      }
    }
  }

  // MAUL FLEEING SANCTUARY CIVILIANS if Infected breach the Refugio
  if (u.x < 1180) {
    let preyCiv = null;
    let bestD = 180;
    for (const civ of state.civilians) {
      if (civ.state === 'dead' || civ.sheltered) continue;
      const d = Math.abs(civ.x - u.x);
      if (d < bestD) {
        bestD = d;
        preyCiv = civ;
      }
    }
    if (preyCiv && (!target.unit || bestD < Math.abs(target.unit.x - u.x) - 35)) {
      if (bestD <= spec.attackRange + 10) {
        u.state = 'frenzy';
        u.vx = 0;
        if (bestD > 4) setUnitFacingSmooth(u, preyCiv.x >= u.x ? 1 : -1, 0.22);
        if (u.attackTimer <= 0) {
          u.attackTimer = spec.attackCooldown;
          damageCivilian(state, preyCiv, spec.attackDamage, spec.viralInflict * 1.4, rng);
          emitSound(state, 'bite', u.x, 0.8);
        }
      } else {
        u.state = 'frenzy';
        moveUnitTowardX(u, preyCiv.x, speed * 1.12, dt);
        if (spec.isFlying) u.altitude = Math.max(12, u.altitude - 45 * dt);
      }
      return;
    }
  }

  // HOWLER SUPPORT: scream shockwave shatters Healthy morale & buffs nearby Infected into Frenzy!
  if (u.kind === 'howler' && target.unit && Math.abs(target.unit.x - u.x) <= spec.attackRange) {
    u.state = 'fighting';
    u.vx = 0;
    if (Math.abs(target.unit.x - u.x) > 4) setUnitFacingSmooth(u, target.unit.x >= u.x ? 1 : -1, 0.24);
    if (u.attackTimer <= 0) {
      u.attackTimer = spec.attackCooldown;
      emitSound(state, 'hysteria_shriek', u.x, 0.65);
      spawnCombatVfx(state, {
        kind: 'howl_ring',
        x: u.x,
        y: 18,
        z: u.z,
        facing: u.facing,
        life: 0.38,
        maxLife: 0.38,
        color: PAL.bloodBright,
        radius: 105,
      });
      applyMoraleDeltaNear(state, u.x, 185, 'healthy', -8);
      for (const ally of state.units) {
        if (ally.faction === 'infected' && ally.hp > 0 && Math.abs(ally.x - u.x) < 140) {
          ally.frenzyTimer = Math.max(ally.frenzyTimer, 2.2);
          ally.alerted = true;
        }
      }
      damageUnit(state, target.unit, spec.attackDamage, spec.armorPen, spec.viralInflict, 'infected', rng, u);
    }
    return;
  }

  // ENGAGE ENEMY COMBAT UNIT
  if (target.unit) {
    const enemy = target.unit;
    const dist = Math.abs(enemy.x - u.x);

    if (spec.isFlying && enemy.altitude < 22 && u.kind === 'winged_stalker') {
      runAerialDiveAttack(state, u, enemy, speed, dt, rng);
      return;
    }

    if (dist > 4) setUnitFacingSmooth(u, enemy.x >= u.x ? 1 : -1, 0.2);
    if (dist <= spec.attackRange) {
      u.state = u.frenzyTimer > 0 ? 'frenzy' : 'fighting';
      u.vx = 0;
      if (spec.isFlying) {
        u.altitude += (enemy.altitude - u.altitude) * Math.min(1, dt * 4);
      }
      if (u.attackTimer <= 0) {
        performUnitAttack(state, u, enemy, rng);
      }
    } else {
      u.state = u.frenzyTimer > 0 ? 'frenzy' : 'moving';
      moveUnitTowardX(u, enemy.x, speed, dt);
      maintainFlyingAltitude(u, dt, false);
    }
    return;
  }

  if (target.tower) {
    engageEnemyTower(state, u, target.tower, speed, dt, rng);
    return;
  }

  if (target.base) {
    engageEnemyBase(state, u, speed, dt, rng);
    return;
  }

  maintainFlyingAltitude(u, dt, false);
  // True RTS Attack-Move destination for Infected orders!
  if (u.orderX !== null) {
    if (Math.abs(u.orderX - u.x) <= 14) {
      u.orderX = null;
      u.vx = 0;
    } else {
      u.state = 'moving';
      moveUnitTowardX(u, u.orderX, speed, dt);
    }
    return;
  }

  if (localBeacon) {
    if (Math.abs(localBeacon.x - u.x) > 34) {
      u.state = 'moving';
      moveUnitTowardX(u, localBeacon.x, speed, dt);
      return;
    }
  }

  if (u.stance === 'advance') {
    u.state = 'moving';
    moveUnitTowardX(u, HEALTHY_BASE_X + 42, speed, dt);
  } else {
    if (u.x > 2520 && !state.isNight && u.frenzyTimer <= 0) {
      u.alerted = false;
    }
    u.state = 'idle';
    u.vx = 0;
    u.facing = -1;
  }
}

function runSeeminglyHarmlessNestAI(
  state: WorldState,
  u: CombatUnit,
  speed: number,
  dt: number,
  rng: SeededRng,
): void {
  u.stateTimer -= dt;

  if (
    u.state !== 'wall_bonking' &&
    u.state !== 'clowning' &&
    u.state !== 'corpse_poking' &&
    u.state !== 'stumble_wander'
  ) {
    pickHarmlessNestAntic(u, rng);
  }

  if (u.state === 'wall_bonking') {
    const wallX = u.bonkWallX ?? rng.pick(NEST_BONK_WALL_XS);
    u.bonkWallX = wallX;
    const standX = wallX - 15;
    u.z += (0.1 - u.z) * Math.min(1, dt * 3);
    if (Math.abs(u.x - standX) > 6) {
      moveUnitTowardX(u, standX, speed * 0.48, dt);
    } else {
      u.vx = 0;
      u.facing = 1;
      if (u.bonkCooldown <= 0) {
        u.bonkCooldown = rng.range(1.6, 3.0);
        emitSound(state, 'wall_bonk', wallX, 0.52);
        u.speechGlyph = rng.pick(['*TOC*', '?', '...']);
        u.speechTimer = 0.85;
        const prop = state.props.find((p) => p.kind === 'ruin_wall' && Math.abs(p.x - wallX) < 12);
        if (prop) prop.shakeTimer = 0.25;
        for (let k = 0; k < 5; k++) {
          spawnParticle(state, {
            x: wallX - 4,
            y: 16 + rng.range(-3, 5),
            z: u.z,
            vx: rng.range(-26, -4),
            vy: rng.range(14, 38),
            size: 2,
            color: rng.pick([PAL.boneShadow, PAL.ashLight, PAL.slateLight]),
            life: 0.42,
            maxLife: 0.42,
            gravity: 140,
            kind: 'dust',
          });
        }
      }
      if (u.stateTimer <= 0) {
        pickHarmlessNestAntic(u, rng);
      }
    }
  } else if (u.state === 'clowning') {
    u.vx = Math.sin(u.animTime * 2.6 + u.animPhase) * 14;
    u.x += u.vx * dt;
    if (Math.abs(u.vx) > 4) {
      setUnitFacingSmooth(u, u.vx > 0 ? 1 : -1, 0.55);
    }
    if (rng.chance(0.012)) {
      emitSound(state, 'clown_giggle', u.x, 0.42);
      u.speechGlyph = rng.pick(['je...', '??', ':)']);
      u.speechTimer = 1.0;
    }
    if (u.stateTimer <= 0) {
      pickHarmlessNestAntic(u, rng);
    }
  } else if (u.state === 'corpse_poking') {
    // Actually walk over to nearby bone pile or corpse to poke it curiously!
    const boneProp = state.props.find((p) => p.kind === 'bone_pile' && Math.abs(p.x - u.x) < 260);
    if (boneProp && Math.abs(boneProp.x - u.x) > 16) {
      moveUnitTowardX(u, boneProp.x, speed * 0.4, dt);
    } else {
      u.vx = 0;
      if (rng.chance(0.012)) {
        u.speechGlyph = '...';
        u.speechTimer = 0.9;
      }
    }
    if (u.stateTimer <= 0) {
      pickHarmlessNestAntic(u, rng);
    }
  } else {
    const targetX = u.bonkWallX ?? 2980;
    if (Math.abs(u.x - targetX) > 14) {
      moveUnitTowardX(u, targetX, speed * 0.35, dt);
    } else {
      u.vx = 0;
    }
    if (u.stateTimer <= 0) {
      pickHarmlessNestAntic(u, rng);
    }
  }
}

function pickHarmlessNestAntic(u: CombatUnit, rng: SeededRng): void {
  const roll = rng.next();
  if (roll < 0.44) {
    u.state = 'wall_bonking';
    u.bonkWallX = rng.pick(NEST_BONK_WALL_XS);
    u.stateTimer = rng.range(6, 12);
  } else if (roll < 0.74) {
    u.state = 'clowning';
    u.stateTimer = rng.range(4, 8);
  } else if (roll < 0.88) {
    u.state = 'corpse_poking';
    u.stateTimer = rng.range(3.5, 6.5);
  } else {
    u.state = 'stumble_wander';
    u.bonkWallX = rng.range(2600, 3290);
    u.stateTimer = rng.range(4, 7);
  }
}

function runSporeWeaverCorruptAI(
  state: WorldState,
  u: CombatUnit,
  speed: number,
  dt: number,
  rng: SeededRng,
): boolean {
  let bestVein: MineralVein | null = null;
  let bestD = Infinity;
  for (const v of state.veins) {
    if (v.corrupted) continue;
    const d = Math.abs(v.x - u.x);
    if (d < bestD) {
      bestD = d;
      bestVein = v;
    }
  }
  if (!bestVein) return false;
  if (u.stance === 'hold' && bestD > 160) return false;

  if (bestD > 26) {
    u.state = 'moving';
    moveUnitTowardX(u, bestVein.x, speed, dt);
  } else {
    u.state = 'corrupting_vein';
    u.vx = 0;
    if (bestD > 4) setUnitFacingSmooth(u, bestVein.x >= u.x ? 1 : -1, 0.3);
    bestVein.corruptProgress = Math.min(100, bestVein.corruptProgress + 15 * dt);
    addMyceliumAt(state, bestVein.x, 0.08 * dt, 55);
    if (rng.chance(0.18)) {
      spawnParticle(state, {
        x: bestVein.x + rng.range(-8, 8),
        y: 12,
        z: bestVein.z,
        vx: rng.range(-12, 12),
        vy: rng.range(12, 32),
        size: 2,
        color: rng.pick([PAL.bileLight, PAL.sporePale, PAL.bloodMid]),
        life: 0.5,
        maxLife: 0.5,
        gravity: -10,
        kind: 'spore',
      });
    }
    if (bestVein.corruptProgress >= 100) {
      bestVein.corrupted = true;
      state.stats.veinsCorrupted += 1;
      state.infectedEco.secondary += 22;
      addMyceliumAt(state, bestVein.x, 0.48, 85);
      spawnFloatingText(state, bestVein.x, 28, 'VETA CORRUPTA', PAL.bileLight, 1.4);
      emitSound(state, 'build_flesh', bestVein.x, 0.85);
    }
  }
  return true;
}

function runAerialDiveAttack(
  state: WorldState,
  u: CombatUnit,
  enemy: CombatUnit,
  speed: number,
  dt: number,
  rng: SeededRng,
): void {
  const spec = UNIT_SPECS[u.kind];
  const dist = Math.abs(enemy.x - u.x);

  if (u.diveState === 'recovering') {
    u.state = 'moving';
    u.altitude = Math.min(AIR_CRUISE_ALT, u.altitude + 72 * dt);
    // Pull cleanly back toward friendly air side instead of flipping facing against enemy.x every frame!
    const pullBackDir: 1 | -1 = u.faction === 'healthy' ? -1 : 1;
    moveUnitTowardX(u, enemy.x + pullBackDir * 58, speed * 0.82, dt);
    if (u.altitude >= AIR_CRUISE_ALT - 6) {
      u.diveState = 'cruising';
    }
    return;
  }

  if (dist > 6) {
    setUnitFacingSmooth(u, enemy.x >= u.x ? 1 : -1, 0.25);
  }

  if (dist < 115 && u.attackTimer <= 0.35) {
    u.diveState = 'diving';
    u.state = 'diving';
    if (dist > 8) {
      moveUnitTowardX(u, enemy.x, speed * 1.25, dt);
    } else {
      u.vx = 0;
    }
    u.altitude = Math.max(12, u.altitude - 105 * dt);
    if (dist <= spec.attackRange + 8 && u.altitude <= 26 && u.attackTimer <= 0) {
      // Active Class Trait: Pegasus dive-bomb bonus (+40%) vs Infected backline supports!
      const isBacklineTarget = enemy.kind === 'spore_weaver' || enemy.kind === 'howler';
      performUnitAttack(state, u, enemy, rng, isBacklineTarget ? 1.4 : 1.0);
      u.diveState = 'recovering';
    }
  } else {
    u.state = 'moving';
    maintainFlyingAltitude(u, dt, false);
    moveUnitTowardX(u, enemy.x, speed, dt);
  }
}

function performUnitAttack(
  state: WorldState,
  attacker: CombatUnit,
  target: CombatUnit,
  rng: SeededRng,
  damageMult = 1.0,
): void {
  const spec = UNIT_SPECS[attacker.kind];
  const vetMult = getVeteranDamageMult(attacker);
  const totalDamageMult = damageMult * vetMult;

  // Active Trait: Errático Pack Frenzy (+10% attack speed per 2 nearby Erráticos, max +30%)
  let packMult = 1.0;
  if (attacker.kind === 'erratic') {
    let pack = 0;
    for (const ally of state.units) {
      if (ally.id !== attacker.id && ally.kind === 'erratic' && ally.hp > 0 && Math.abs(ally.x - attacker.x) < 75) {
        pack += 1;
      }
    }
    packMult = Math.max(0.7, 1 - Math.floor(pack / 2) * 0.1);
  }

  attacker.attackTimer = spec.attackCooldown * packMult * (attacker.frenzyTimer > 0 ? 0.78 : 1.0);

  if (spec.attackRange >= 85) {
    const dx = target.x - attacker.x;
    const dy = target.altitude + 12 - (attacker.altitude + 14);
    const dist = Math.max(1, Math.hypot(dx, dy));
    const isBeam = attacker.kind === 'purifier' || attacker.kind === 'hero_crown';
    const isBile = attacker.faction === 'infected';
    const isCrossbow = attacker.kind === 'crossbow';
    const projSpeed = isBeam ? 360 : isBile ? 215 : 300;

    spawnProjectile(state, {
      faction: attacker.faction,
      kind: isBeam ? 'beam' : isBile ? 'bile' : 'bolt',
      x: attacker.x + attacker.facing * 10,
      y: attacker.altitude + 14,
      z: attacker.z,
      vx: (dx / dist) * projSpeed,
      vy: (dy / dist) * projSpeed + (isBile ? 24 : 6),
      gravity: isBeam ? 0 : isBile ? 80 : 18,
      targetX: target.x,
      targetY: target.altitude + 12,
      targetId: target.id,
      damage: spec.attackDamage * totalDamageMult,
      armorPen: spec.armorPen,
      viralInflict: spec.viralInflict,
      splashRadius: attacker.kind === 'apex_moth' ? 32 : 0,
      canHitAir: Boolean(spec.canHitAir),
      life: 1.8,
      maxLife: 1.8,
      color: isBeam ? PAL.tallowPale : isBile ? PAL.bileLight : PAL.parchment,
      cauterize: isBeam,
      slowDuration: isCrossbow ? 1.3 : 0,
      attackerId: attacker.id,
    });

    emitSound(
      state,
      isBeam ? 'beam_purge' : isBile ? 'pustule_burst' : 'crossbow',
      attacker.x,
      isBeam ? 0.65 : 0.55,
    );
  } else {
    // Mechanical Light vs Darkness: Night damage bonus ONLY in darkness!
    const nightDarkBonus =
      attacker.faction === 'infected' && state.isNight && !isLitAt(state, attacker.x) ? 1.18 : 1.0;
    const ripperShadowPen =
      attacker.kind === 'ripper' && state.isNight && !isLitAt(state, attacker.x) ? 6 : 0;

    damageUnit(
      state,
      target,
      spec.attackDamage * totalDamageMult * nightDarkBonus,
      spec.armorPen + ripperShadowPen,
      spec.viralInflict,
      attacker.faction,
      rng,
      attacker,
    );

    // Emit crisp pixel Combat VFX (slash arc, blood claw X, or fang bite flash!)
    const vfxKind =
      attacker.faction === 'healthy'
        ? 'slash'
        : attacker.kind === 'ripper' || attacker.kind === 'apex_chimera'
          ? 'claw'
          : 'bite';
    spawnCombatVfx(state, {
      kind: vfxKind,
      x: target.x,
      y: target.altitude + 13,
      z: target.z,
      facing: attacker.facing,
      life: 0.2,
      maxLife: 0.2,
      color: vfxKind === 'slash' ? PAL.parchment : PAL.bloodBright,
      radius: spec.isHero ? 16 : 11,
    });

    emitSound(
      state,
      attacker.faction === 'infected' ? 'bite' : 'melee_clang',
      attacker.x,
      0.55,
    );
  }
}

function engageEnemyTower(
  state: WorldState,
  u: CombatUnit,
  tower: TowerStructure,
  speed: number,
  dt: number,
  rng: SeededRng,
): void {
  const spec = UNIT_SPECS[u.kind];
  const vetMult = getVeteranDamageMult(u);
  const dist = Math.abs(tower.x - u.x);
  u.facing = tower.x >= u.x ? 1 : -1;
  if (dist <= spec.attackRange + 16) {
    u.state = 'fighting';
    u.vx = 0;
    if (spec.isFlying && spec.attackRange < 60) {
      u.altitude = Math.max(22, u.altitude - 65 * dt);
    }
    if (u.attackTimer <= 0) {
      u.attackTimer = spec.attackCooldown;
      if (spec.attackRange >= 85) {
        const isBeam = u.kind === 'purifier' || u.kind === 'hero_crown';
        const isBile = u.faction === 'infected';
        // Aim properly downward from flying units (fixes apex_moth overshooting towers!)
        const startY = u.altitude + 14;
        const dx = tower.x - u.x;
        const dy = 24 - startY;
        const dLen = Math.max(1, Math.hypot(dx, dy));
        const spd = isBeam ? 340 : 240;
        spawnProjectile(state, {
          faction: u.faction,
          kind: isBeam ? 'beam' : isBile ? 'bile' : 'bolt',
          x: u.x + u.facing * 10,
          y: startY,
          z: u.z,
          vx: (dx / dLen) * spd,
          vy: (dy / dLen) * spd + (isBile && startY < 30 ? 22 : 0),
          gravity: isBeam ? 0 : 65,
          targetX: tower.x,
          targetY: 24,
          targetId: null,
          damage: spec.attackDamage * vetMult,
          armorPen: spec.armorPen,
          viralInflict: 0,
          splashRadius: 0,
          canHitAir: false,
          life: 1.6,
          maxLife: 1.6,
          color: isBeam ? PAL.tallowPale : isBile ? PAL.bileLight : PAL.parchment,
          attackerId: u.id,
        });
      } else {
        damageTower(state, tower, spec.attackDamage * vetMult, spec.armorPen, rng);
        spawnCombatVfx(state, {
          kind: u.faction === 'healthy' ? 'slash' : 'claw',
          x: tower.x - u.facing * 8,
          y: 18,
          z: u.z,
          facing: u.facing,
          life: 0.18,
          maxLife: 0.18,
          color: u.faction === 'healthy' ? PAL.parchment : PAL.bloodBright,
          radius: 12,
        });
        emitSound(state, u.faction === 'infected' ? 'flesh_tear' : 'melee_clang', tower.x, 0.5);
      }
    }
  } else {
    u.state = 'moving';
    moveUnitTowardX(u, tower.x, speed, dt);
    maintainFlyingAltitude(u, dt, false);
  }
}

function engageEnemyBase(
  state: WorldState,
  u: CombatUnit,
  speed: number,
  dt: number,
  rng: SeededRng,
): void {
  const spec = UNIT_SPECS[u.kind];
  const vetMult = getVeteranDamageMult(u);
  const enemyBase = u.faction === 'healthy' ? state.infectedBase : state.healthyBase;
  const dist = Math.abs(enemyBase.x - u.x);
  u.facing = enemyBase.x >= u.x ? 1 : -1;
  if (dist <= spec.attackRange + 36) {
    u.state = 'fighting';
    u.vx = 0;
    if (spec.isFlying && spec.attackRange < 60) {
      u.altitude = Math.max(28, u.altitude - 65 * dt);
    }
    if (u.attackTimer <= 0) {
      u.attackTimer = spec.attackCooldown;
      if (spec.attackRange >= 85) {
        const isBeam = u.kind === 'purifier' || u.kind === 'hero_crown';
        const isBile = u.faction === 'infected';
        const startY = u.altitude + 14;
        const dx = enemyBase.x - u.x;
        const dy = 36 - startY;
        const dLen = Math.max(1, Math.hypot(dx, dy));
        const spd = isBeam ? 350 : 250;
        spawnProjectile(state, {
          faction: u.faction,
          kind: isBeam ? 'beam' : isBile ? 'bile' : 'bolt',
          x: u.x + u.facing * 10,
          y: startY,
          z: u.z,
          vx: (dx / dLen) * spd,
          vy: (dy / dLen) * spd,
          gravity: isBeam ? 0 : 45,
          targetX: enemyBase.x,
          targetY: 36,
          targetId: null,
          damage: spec.attackDamage * vetMult,
          armorPen: spec.armorPen,
          viralInflict: 0,
          splashRadius: 0,
          canHitAir: false,
          life: 1.6,
          maxLife: 1.6,
          color: isBeam ? PAL.tallowPale : isBile ? PAL.bileLight : PAL.parchment,
          attackerId: u.id,
        });
        emitSound(state, isBeam ? 'beam_purge' : isBile ? 'pustule_burst' : 'crossbow', u.x, 0.55);
      } else {
        damageBase(state, enemyBase, spec.attackDamage * vetMult, rng);
        spawnCombatVfx(state, {
          kind: u.faction === 'healthy' ? 'slash' : 'claw',
          x: enemyBase.x - u.facing * 24,
          y: 26,
          z: u.z,
          facing: u.facing,
          life: 0.2,
          maxLife: 0.2,
          color: u.faction === 'healthy' ? PAL.parchment : PAL.bloodBright,
          radius: 14,
        });
        emitSound(state, u.faction === 'infected' ? 'flesh_tear' : 'melee_clang', enemyBase.x, 0.65);
      }
    }
  } else {
    u.state = 'moving';
    moveUnitTowardX(u, enemyBase.x, speed, dt);
    maintainFlyingAltitude(u, dt, false);
  }
}

function acquireBestEnemyTarget(
  state: WorldState,
  u: CombatUnit,
  sight: number,
): { unit: CombatUnit | null; tower: TowerStructure | null; base: boolean } {
  const spec = UNIT_SPECS[u.kind];
  const enemyFaction = u.faction === 'healthy' ? 'infected' : 'healthy';

  if (u.orderTargetId !== null) {
    const forced = state.units.find(
      (x) => x.id === u.orderTargetId && x.hp > 0 && x.faction === enemyFaction,
    );
    if (forced && (spec.canHitAir || forced.altitude < 24)) {
      return { unit: forced, tower: null, base: false };
    }
    u.orderTargetId = null;
  }

  // First check blocking enemy WALLS (`isWall`) directly in front of ground melee units!
  let blockingWall: TowerStructure | null = null;
  let blockingWallDist = sight + 24;
  let bestTower: TowerStructure | null = null;
  let bestTowerDist = sight + 24;

  for (const node of state.buildNodes) {
    if (!node.tower || node.tower.faction !== enemyFaction) continue;
    const d = Math.abs(node.x - u.x);
    if (d < bestTowerDist) {
      bestTowerDist = d;
      bestTower = node.tower;
    }
    if (TOWER_SPECS[node.tower.kind].isWall && d < blockingWallDist) {
      blockingWallDist = d;
      blockingWall = node.tower;
    }
  }

  let bestUnit: CombatUnit | null = null;
  let bestScore = -Infinity;

  for (const e of state.units) {
    if (e.hp <= 0 || e.faction !== enemyFaction) continue;
    if (!spec.canHitAir && e.altitude > 24) continue;
    const dist = Math.abs(e.x - u.x);
    if (dist > sight) continue;

    // Ground melee cannot reach a unit standing behind an intact enemy Wall!
    if (blockingWall && !spec.isFlying && spec.attackRange < 55) {
      const wallBetween =
        (u.faction === 'healthy' && blockingWall.x > u.x && e.x > blockingWall.x) ||
        (u.faction === 'infected' && blockingWall.x < u.x && e.x < blockingWall.x);
      if (wallBetween) continue;
    }

    let score = 260 - dist;
    if (spec.isFlying && UNIT_SPECS[e.kind].isFlying) score += 95;
    if (u.kind === 'winged_stalker' && (e.kind === 'medic' || e.kind === 'crossbow')) score += 80;
    if (u.kind === 'pegasus_lancer' && (e.kind === 'spore_weaver' || e.kind === 'howler')) score += 75;
    if (u.kind === 'bloater' && e.kind === 'guard') score += 45;
    if (u.faction === 'healthy' && spec.attackRange >= 120 && (e.kind === 'bloater' || e.kind === 'howler')) {
      score += 55;
    }

    if (score > bestScore) {
      bestScore = score;
      bestUnit = e;
    }
  }

  if (blockingWall && !spec.isFlying && blockingWallDist < 48 && !bestUnit) {
    return { unit: null, tower: blockingWall, base: false };
  }
  if (bestUnit) return { unit: bestUnit, tower: null, base: false };
  if (bestTower) return { unit: null, tower: bestTower, base: false };

  const enemyBase = u.faction === 'healthy' ? state.infectedBase : state.healthyBase;
  if (Math.abs(enemyBase.x - u.x) <= sight + 55) {
    return { unit: null, tower: null, base: true };
  }

  return { unit: null, tower: null, base: false };
}

function setUnitFacingSmooth(u: CombatUnit, desired: 1 | -1, lockSec = 0.22): void {
  if (desired !== u.facing && u.facingLockTimer <= 0) {
    u.facing = desired;
    u.facingLockTimer = lockSec;
  }
}

function moveUnitTowardX(u: CombatUnit, targetX: number, speed: number, dt: number): void {
  const dx = targetX - u.x;
  if (Math.abs(dx) <= 3.5) {
    u.vx = 0;
    return;
  }
  const dir: 1 | -1 = dx > 0 ? 1 : -1;
  setUnitFacingSmooth(u, dir, 0.22);
  const step = Math.min(Math.abs(dx), speed * dt);
  u.vx = dir * speed;
  u.x += dir * step;
}

function maintainFlyingAltitude(u: CombatUnit, dt: number, diving: boolean): void {
  const spec = UNIT_SPECS[u.kind];
  if (!spec.isFlying || diving) return;
  const desired = AIR_CRUISE_ALT + Math.sin(u.animTime * 2.4 + u.animPhase) * 6;
  u.altitude += (desired - u.altitude) * Math.min(1, dt * 3.5);
}

function findNearestHealthyDropoffX(state: WorldState, x: number): number {
  let bestX = HEALTHY_BASE_X + 26;
  let bestD = Math.abs(x - bestX);
  for (const node of state.buildNodes) {
    if (node.tower && node.tower.faction === 'healthy' && node.tower.kind === 'medbay') {
      const d = Math.abs(x - node.x);
      if (d < bestD) {
        bestD = d;
        bestX = node.x;
      }
    }
  }
  return bestX;
}
