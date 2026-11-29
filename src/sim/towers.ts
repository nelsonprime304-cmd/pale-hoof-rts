import { TOWER_SPECS } from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { emitSound, spawnUnit } from '../core/state';
import type { CombatUnit, MainBase, PlayableFaction, WorldState } from '../core/types';
import {
  addMyceliumAt,
  damageUnit,
  getMyceliumAt,
  getViralResistance,
  spawnParticle,
  spawnProjectile,
} from './combat';

/**
 * Updates all constructed Towers/Organic Structures and both Main Bases
 * (Bastión del Refugio & Corazón del Nido).
 * Includes real Siege targeting of enemy towers/bases, full-radius Pyre mycelium purge,
 * Pyre cauterization against Bloaters, and resistance-aware Spore Stalk clouds.
 */
export function updateTowersAndBases(state: WorldState, dt: number, rng: SeededRng): void {
  for (const node of state.buildNodes) {
    const t = node.tower;
    if (!t || t.hp <= 0) continue;

    const spec = TOWER_SPECS[t.kind];
    t.animTime += dt;
    if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - dt);
    if (t.attackTimer > 0) t.attackTimer = Math.max(0, t.attackTimer - dt);

    const lvlMult = t.level === 2 ? 1.38 : 1.0;

    // Organic Infected structures regenerate on mycelium & spread creep!
    if (t.faction === 'infected') {
      addMyceliumAt(state, t.x, (t.kind === 'spore_stalk' ? 0.042 : 0.016) * dt, 70);
      if (getMyceliumAt(state, t.x) > 0.25 && t.hp < t.maxHp) {
        t.hp = Math.min(t.maxHp, t.hp + (spec.isWall ? 5.5 : 2.5) * dt);
      }
    }

    // Medbay / Brood Burrow healing & viral purging aura
    if (spec.healRate || spec.purgeRate) {
      t.auraTimer -= dt;
      if (t.auraTimer <= 0) {
        t.auraTimer = 0.75;
        for (const u of state.units) {
          if (u.hp <= 0 || u.faction !== t.faction) continue;
          if (Math.abs(u.x - t.x) <= spec.attackRange) {
            if (spec.healRate && u.hp < u.maxHp) {
              u.hp = Math.min(u.maxHp, u.hp + spec.healRate * 0.75 * lvlMult);
            }
            if (spec.purgeRate && u.faction === 'healthy' && u.viralLoad > 0 && u.state !== 'mutating') {
              u.viralLoad = Math.max(0, u.viralLoad - spec.purgeRate * 0.75 * lvlMult);
            }
          }
        }
      }
    }

    // Pyre Beacon auto-incinerates nearby corpses & pushes back mycelium across its FULL radius!
    if (spec.incinerateRadius) {
      addMyceliumAt(state, t.x, -0.028 * dt, spec.incinerateRadius);
      for (const c of state.corpses) {
        if (!c.incinerated && Math.abs(c.x - t.x) <= spec.incinerateRadius) {
          c.incinerated = true;
          c.burnedTimer = 2.4;
          state.stats.corpsesIncinerated += 1;
          emitSound(state, 'incinerate', c.x, 0.35);
        }
      }
    }

    // Spore Stalk releases toxic viral mist affecting ground Healthy units (respects viral resistance!)
    if (spec.sporeRadius) {
      if (rng.chance(0.28)) {
        spawnParticle(state, {
          x: t.x + rng.range(-16, 16),
          y: rng.range(18, 38),
          z: 0.4,
          vx: rng.range(-18, 18),
          vy: rng.range(8, 22),
          size: 2,
          color: rng.pick([PAL.bileLight, PAL.sporePale, PAL.bileMid]),
          life: 0.85,
          maxLife: 0.85,
          gravity: -6,
          kind: 'spore',
        });
      }
      for (const u of state.units) {
        if (u.hp <= 0 || u.faction !== 'healthy' || u.state === 'mutating') continue;
        if (u.altitude > 34) continue;
        if (Math.abs(u.x - t.x) <= spec.sporeRadius) {
          u.viralLoad = Math.min(100, u.viralLoad + 2.2 * getViralResistance(u) * lvlMult * dt);
        }
      }
    }

    // Brood Burrow spawns free Stage II Erráticos periodically (respects cap)
    if (spec.spawnKind && spec.spawnInterval) {
      t.spawnTimer -= dt * lvlMult;
      if (t.spawnTimer <= 0) {
        t.spawnTimer = spec.spawnInterval;
        const infCount = state.units.filter((u) => u.faction === 'infected' && u.hp > 0).length;
        if (infCount < state.infectedEco.populationCap) {
          spawnUnit(state, spec.spawnKind, t.x - 10, rng, {
            alerted: state.isNight || t.x < 2450,
            stance: state.isNight || t.x < 2450 ? 'advance' : 'hold',
          });
          emitSound(state, 'build_flesh', t.x, 0.45);
        }
      }
    }

    // Offensive firing logic (Siege towers can also target enemy towers & main bases!)
    if (spec.attackDamage > 0 && t.attackTimer <= 0) {
      const targetUnit = findTowerUnitTarget(state, t.x, t.faction, spec.attackRange, spec.canHitAir);
      let aimX: number | null = targetUnit ? targetUnit.x : null;
      let aimY: number = targetUnit ? targetUnit.altitude + 12 : 16;

      if (aimX === null && spec.isSiege) {
        aimX = findSiegeStructureTargetX(state, t.x, t.faction, spec.attackRange);
        aimY = 14;
      }

      if (aimX !== null) {
        t.attackTimer = spec.attackCooldown / (t.level === 2 ? 1.15 : 1.0);
        const dmg = spec.attackDamage * lvlMult;

        if (spec.isWall && targetUnit) {
          damageUnit(state, targetUnit, dmg, 4, spec.viralInflict ?? 0, t.faction, rng);
        } else if (spec.isSiege) {
          const dx = aimX - t.x;
          const flightTime = Math.max(0.75, Math.min(1.5, Math.abs(dx) / 210));
          const vx = dx / flightTime;
          const gravity = 230;
          const startY = 44;
          const vy = (0 - startY + 0.5 * gravity * flightTime * flightTime) / flightTime;
          spawnProjectile(state, {
            faction: t.faction,
            kind: t.faction === 'healthy' ? 'mortar' : 'spore_pod',
            x: t.x,
            y: startY,
            z: 0.42,
            vx,
            vy,
            gravity,
            targetX: aimX,
            targetY: 4,
            targetId: null,
            damage: dmg,
            armorPen: 10,
            viralInflict: spec.viralInflict ?? 0,
            splashRadius: spec.splashRadius ?? 54,
            canHitAir: false,
            life: flightTime + 0.35,
            maxLife: flightTime + 0.35,
            color: t.faction === 'healthy' ? PAL.tallowBright : PAL.bileLight,
          });
          emitSound(state, t.faction === 'healthy' ? 'mortar_boom' : 'pustule_burst', t.x, 0.72);
        } else if (targetUnit) {
          const dx = aimX - t.x;
          const dy = aimY - 42;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const spd = t.faction === 'healthy' ? 320 : 230;
          const isPyre = t.kind === 'pyre_beacon';
          spawnProjectile(state, {
            faction: t.faction,
            kind: isPyre ? 'beam' : t.faction === 'healthy' ? 'bolt' : 'bile',
            x: t.x,
            y: 42,
            z: 0.4,
            vx: (dx / dist) * spd,
            vy: (dy / dist) * spd + (t.faction === 'infected' ? 24 : 4),
            gravity: isPyre ? 0 : t.faction === 'infected' ? 75 : 15,
            targetX: aimX,
            targetY: aimY,
            targetId: targetUnit.id,
            damage: dmg,
            armorPen: isPyre ? 10 : 5,
            viralInflict: spec.viralInflict ?? 0,
            splashRadius: 0,
            canHitAir: spec.canHitAir,
            life: 1.6,
            maxLife: 1.6,
            color: isPyre
              ? PAL.tallowBright
              : t.faction === 'healthy'
                ? PAL.parchment
                : PAL.bileLight,
            cauterize: isPyre,
          });
          emitSound(
            state,
            isPyre ? 'beam_purge' : t.faction === 'healthy' ? 'crossbow' : 'pustule_burst',
            t.x,
            0.55,
          );
        }
      }
    }
  }

  updateMainBaseDefense(state, state.healthyBase, dt, rng);
  updateMainBaseDefense(state, state.infectedBase, dt, rng);
}

function updateMainBaseDefense(
  state: WorldState,
  base: MainBase,
  dt: number,
  rng: SeededRng,
): void {
  if (base.hitFlash > 0) base.hitFlash = Math.max(0, base.hitFlash - dt);
  if (base.attackTimer > 0) base.attackTimer = Math.max(0, base.attackTimer - dt);
  if (base.hp <= 0 || base.attackTimer > 0) return;

  const target = findTowerUnitTarget(state, base.x, base.faction, 290, true);
  if (!target) return;

  base.attackTimer = 0.68;
  const dx = target.x - base.x;
  const dy = target.altitude + 12 - 58;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const spd = base.faction === 'healthy' ? 350 : 255;

  spawnProjectile(state, {
    faction: base.faction,
    kind: base.faction === 'healthy' ? 'bolt' : 'bile',
    x: base.x + (base.faction === 'healthy' ? 18 : -18),
    y: 58,
    z: 0.42,
    vx: (dx / dist) * spd,
    vy: (dy / dist) * spd + (base.faction === 'infected' ? 18 : 0),
    gravity: base.faction === 'infected' ? 60 : 8,
    targetX: target.x,
    targetY: target.altitude + 12,
    targetId: target.id,
    damage: 46,
    armorPen: 12,
    viralInflict: base.faction === 'infected' ? 12 : 0,
    splashRadius: 0,
    canHitAir: true,
    life: 1.5,
    maxLife: 1.5,
    color: base.faction === 'healthy' ? PAL.tallowPale : PAL.bileLight,
  });
  emitSound(state, base.faction === 'healthy' ? 'crossbow' : 'pustule_burst', base.x, 0.55);
  void rng;
}

function findTowerUnitTarget(
  state: WorldState,
  x: number,
  faction: PlayableFaction,
  range: number,
  canHitAir: boolean,
): CombatUnit | null {
  const enemyFaction = faction === 'healthy' ? 'infected' : 'healthy';
  let best: CombatUnit | null = null;
  let bestDist = range + 1;
  for (const u of state.units) {
    if (u.hp <= 0 || u.faction !== enemyFaction) continue;
    if (!canHitAir && u.altitude > 24) continue;
    const d = Math.abs(u.x - x);
    if (d < bestDist) {
      bestDist = d;
      best = u;
    }
  }
  return best;
}

function findSiegeStructureTargetX(
  state: WorldState,
  x: number,
  faction: PlayableFaction,
  range: number,
): number | null {
  const enemyFaction = faction === 'healthy' ? 'infected' : 'healthy';
  let bestX: number | null = null;
  let bestDist = range + 28;
  for (const n of state.buildNodes) {
    if (n.tower && n.tower.faction === enemyFaction) {
      const d = Math.abs(n.x - x);
      if (d < bestDist) {
        bestDist = d;
        bestX = n.x;
      }
    }
  }
  const enemyBase = faction === 'healthy' ? state.infectedBase : state.healthyBase;
  if (Math.abs(enemyBase.x - x) < bestDist + 32) {
    bestX = enemyBase.x;
  }
  return bestX;
}
