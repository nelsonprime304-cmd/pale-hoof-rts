import {
  MYCELIUM_SEG_WIDTH,
  MYCELIUM_SEGMENTS,
  TOWER_SPECS,
  UNIT_SPECS,
  WORLD_WIDTH,
} from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import { allocateId, emitSound, pushChronicle } from '../core/state';
import type {
  CivilianPony,
  CombatUnit,
  DesertFauna,
  Faction,
  MainBase,
  Particle,
  PlayableFaction,
  Projectile,
  TowerStructure,
  WorldState,
} from '../core/types';

export function spawnFloatingText(
  state: WorldState,
  x: number,
  y: number,
  text: string,
  color: string,
  life = 1.1,
): void {
  if (state.floatingTexts.length > 48) state.floatingTexts.shift();
  state.floatingTexts.push({ x, y, text, color, life, maxLife: life });
}

export function spawnParticle(state: WorldState, p: Particle): void {
  if (state.particles.length > 420) {
    state.particles.shift();
  }
  state.particles.push(p);
}

export function spawnGoreBurst(
  state: WorldState,
  x: number,
  y: number,
  z: number,
  count: number,
  rng: SeededRng,
  infectedBlood = false,
): void {
  const mult = state.settings.highGore ? 1 : 0.45;
  const total = Math.max(2, Math.round(count * mult));
  const colors = infectedBlood
    ? [PAL.bloodDark, PAL.bloodMid, PAL.bileMid, PAL.fleshDark]
    : [PAL.bloodFresh, PAL.bloodBright, PAL.bloodMid, PAL.bloodDark];

  for (let i = 0; i < total; i++) {
    const angle = rng.range(-Math.PI * 0.92, -Math.PI * 0.08);
    const spd = rng.range(24, 115);
    spawnParticle(state, {
      x: x + rng.range(-4, 4),
      y: y + rng.range(0, 8),
      z,
      vx: Math.cos(angle) * spd + rng.range(-18, 18),
      vy: Math.sin(angle) * spd - rng.range(10, 45),
      size: rng.chance(0.32) ? 3 : 2,
      color: rng.pick(colors),
      life: rng.range(0.35, 0.95),
      maxLife: 0.95,
      gravity: 220,
      kind: rng.chance(0.25) ? 'gore' : 'blood',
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
): void {
  if (state.decals.length > 180) {
    state.decals.shift();
  }
  state.decals.push({
    x: Math.max(40, Math.min(WORLD_WIDTH - 40, x)),
    z: Math.max(0.05, Math.min(0.95, z)),
    kind,
    size,
    seed: rng.int(1, 99999),
    alpha: 0.92,
  });
}

export function addMyceliumAt(state: WorldState, x: number, amount: number): void {
  const idx = Math.floor(x / MYCELIUM_SEG_WIDTH);
  for (let d = -1; d <= 1; d++) {
    const i = idx + d;
    if (i >= 0 && i < MYCELIUM_SEGMENTS) {
      const factor = d === 0 ? 1 : 0.45;
      state.myceliumGrid[i] = Math.max(0, Math.min(1, state.myceliumGrid[i]! + amount * factor));
    }
  }
}

export function getMyceliumAt(state: WorldState, x: number): number {
  const idx = Math.max(0, Math.min(MYCELIUM_SEGMENTS - 1, Math.floor(x / MYCELIUM_SEG_WIDTH)));
  return state.myceliumGrid[idx] ?? 0;
}

export function createCorpse(
  state: WorldState,
  x: number,
  z: number,
  faction: Faction,
  tribe: WorldState['corpses'][number]['tribe'],
  coatColor: string,
  biomass: number,
): void {
  if (state.corpses.length > 70) {
    state.corpses.shift();
  }
  state.corpses.push({
    id: allocateId(state),
    x,
    z,
    faction,
    tribe,
    coatColor,
    biomassRemaining: biomass,
    decayTimer: 65,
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

export function damageUnit(
  state: WorldState,
  target: CombatUnit,
  rawDamage: number,
  armorPen: number,
  viralInflict: number,
  attackerFaction: Faction,
  rng: SeededRng,
  attackerUnit?: CombatUnit,
): void {
  if (target.hp <= 0) return;
  const spec = UNIT_SPECS[target.kind];
  const effectiveArmor = Math.max(0, spec.armor - armorPen);
  const finalDamage = Math.max(2, rawDamage - effectiveArmor * 0.72);
  target.hp -= finalDamage;
  target.hitFlash = 0.16;

  // Taking damage snaps infected out of goofy wall-bonking immediately!
  if (target.faction === 'infected' && !target.alerted) {
    target.alerted = true;
    alertNearbyInfected(state, target.x, 190);
  }

  // Healthy viral load injection
  if (target.faction === 'healthy' && viralInflict > 0 && target.state !== 'mutating') {
    const resistance = target.kind === 'purifier' || target.kind === 'hero_crown' ? 0.35 : 1.0;
    const prev = target.viralLoad;
    target.viralLoad = Math.min(100, target.viralLoad + viralInflict * resistance);
    if (prev < 30 && target.viralLoad >= 30) {
      spawnFloatingText(state, target.x, 22, 'CONTAGIO', PAL.bileLight, 1.0);
    } else if (prev < 65 && target.viralLoad >= 65) {
      spawnFloatingText(state, target.x, 26, '¡CRÍTICO!', PAL.bloodBright, 1.3);
      pushChronicle(
        state,
        `⚠ ${target.name} (${spec.shortName}) muestra síntomas críticos de mutación.`,
        'warn',
      );
    }
  }

  // Slight morale loss when struck
  if (target.faction === 'healthy') {
    target.morale = Math.max(0, target.morale - Math.min(9, finalDamage * 0.18));
  }

  spawnGoreBurst(
    state,
    target.x,
    target.altitude + 10,
    target.z,
    Math.min(10, Math.ceil(finalDamage / 7)),
    rng,
    target.faction === 'infected',
  );

  if (target.hp <= 0) {
    handleUnitDeath(state, target, attackerFaction, rng, attackerUnit);
  }
}

export function handleUnitDeath(
  state: WorldState,
  unit: CombatUnit,
  killerFaction: Faction,
  rng: SeededRng,
  killerUnit?: CombatUnit,
): void {
  const spec = UNIT_SPECS[unit.kind];
  if (killerUnit) killerUnit.kills += 1;

  spawnGoreBurst(state, unit.x, unit.altitude + 10, unit.z, spec.isHero ? 30 : 14, rng, unit.faction === 'infected');
  spawnDecal(
    state,
    unit.x,
    unit.z,
    unit.faction === 'infected' ? 'viscera' : 'blood_pool',
    spec.isHero ? 16 : 9,
    rng,
  );
  createCorpse(state, unit.x, unit.z, unit.faction, unit.tribe, unit.coatColor, spec.biomassValue);

  if (unit.faction === 'healthy') {
    state.stats.healthyLost += 1;
    applyMoraleDeltaNear(state, unit.x, 140, 'healthy', spec.isHero ? -28 : -9);
    emitSound(state, 'flesh_tear', unit.x, 0.85);
    if (killerFaction === 'infected') {
      // Immediate fresh kill biomass bonus
      const instantBio = Math.round(spec.biomassValue * 0.45);
      state.infectedEco.primary += instantBio;
      state.stats.biomassHarvested += instantBio;
    }
    if (spec.isHero) {
      pushChronicle(state, `☠ Ha caído ${spec.name}. La moral del Refugio se estremece.`, 'danger');
    }
  } else {
    state.stats.infectedSlain += 1;
    emitSound(state, 'flesh_tear', unit.x, 0.7);
    if (spec.isHero) {
      pushChronicle(state, `⚔ ${spec.name} ha sido abatido entre restos purulentos.`, 'info');
      applyMoraleDeltaNear(state, unit.x, 300, 'healthy', 18);
    }
  }

  // Pustule rupture splash on Bloater / Apex Chimera death!
  if (spec.rupturesOnDeath) {
    const splashRad = unit.kind === 'apex_chimera' ? 96 : 68;
    const splashDmg = unit.kind === 'apex_chimera' ? 75 : 44;
    const splashViral = unit.kind === 'apex_chimera' ? 45 : 34;

    emitSound(state, 'pustule_burst', unit.x, 1.0);
    spawnDecal(state, unit.x, unit.z, 'bile_stain', 18, rng);
    addMyceliumAt(state, unit.x, 0.25);

    for (let i = 0; i < 24; i++) {
      const a = rng.range(0, Math.PI * 2);
      const s = rng.range(28, 125);
      spawnParticle(state, {
        x: unit.x,
        y: 12,
        z: unit.z,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 32,
        size: rng.chance(0.4) ? 3 : 2,
        color: rng.pick([PAL.bileLight, PAL.bloodFresh, PAL.sporePale, PAL.bloodDark]),
        life: rng.range(0.45, 1.1),
        maxLife: 1.1,
        gravity: 190,
        kind: 'spore',
      });
    }

    for (const other of state.units) {
      if (other.id === unit.id || other.hp <= 0 || other.faction !== 'healthy') continue;
      if (Math.abs(other.x - unit.x) <= splashRad && other.altitude < 36) {
        damageUnit(state, other, splashDmg, 8, splashViral, 'infected', rng);
      }
    }
    for (const node of state.buildNodes) {
      if (node.tower && node.tower.faction === 'healthy' && Math.abs(node.x - unit.x) <= splashRad + 16) {
        damageTower(state, node.tower, splashDmg * 1.35, 8, rng);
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

  for (let i = 0; i < 4; i++) {
    spawnParticle(state, {
      x: tower.x + rng.range(-12, 12),
      y: rng.range(8, 36),
      z: 0.4,
      vx: rng.range(-40, 40),
      vy: rng.range(-65, -15),
      size: 2,
      color: tower.faction === 'healthy' ? PAL.woodLight : PAL.fleshMid,
      life: 0.5,
      maxLife: 0.5,
      gravity: 190,
      kind: tower.faction === 'healthy' ? 'dust' : 'gore',
    });
  }

  if (tower.hp <= 0) {
    const node = state.buildNodes.find((n) => n.id === tower.nodeId);
    if (node) {
      node.tower = null;
      pushChronicle(
        state,
        `Estructura destruida: ${spec.name} en ${node.label}.`,
        tower.faction === state.playerFaction ? 'danger' : 'info',
      );
      emitSound(state, 'mortar_boom', tower.x, 0.75);
      spawnDecal(state, tower.x, 0.45, tower.faction === 'healthy' ? 'scorch' : 'viscera', 18, rng);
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

  for (let i = 0; i < 5; i++) {
    spawnParticle(state, {
      x: base.x + rng.range(-24, 24),
      y: rng.range(16, 60),
      z: 0.4,
      vx: rng.range(-55, 55),
      vy: rng.range(-80, -20),
      size: 3,
      color: base.faction === 'healthy' ? PAL.boneShadow : PAL.bloodFresh,
      life: 0.65,
      maxLife: 0.65,
      gravity: 190,
      kind: base.faction === 'healthy' ? 'dust' : 'gore',
    });
  }

  if (base.hp <= 0) {
    if (base.faction === 'healthy') {
      state.winner = 'infected';
      state.victoryReason = 'El Bastión del Refugio ha caído. La plaga devora los últimos vestigios de Equestria.';
      pushChronicle(state, '☠ EL REFUGIO HA CAÍDO. VICTORIA DE LOS INFECTADOS.', 'horror');
    } else {
      state.winner = 'healthy';
      state.victoryReason = 'El Corazón del Nido ha sido purgado hasta las cenizas. La cuarentena ha prevalecido.';
      pushChronicle(state, '☀ EL CORAZÓN DEL NIDO HA SIDO PURGADO. VICTORIA DEL REFUGIO.', 'info');
    }
    emitSound(state, 'mortar_boom', base.x, 1.0);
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
  spawnGoreBurst(state, civ.x, 8, civ.z, 8, rng, false);

  if (civ.hp <= 0) {
    civ.state = 'dead';
    civ.hp = 0;
    state.stats.civiliansLost += 1;
    state.stats.civiliansAlive = Math.max(0, state.stats.civiliansAlive - 1);
    spawnDecal(state, civ.x, civ.z, 'blood_pool', 10, rng);
    createCorpse(state, civ.x, civ.z, 'healthy', civ.tribe, civ.coatColor, 26);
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
  spawnGoreBurst(state, fauna.x, fauna.altitude + 5, fauna.z, 5, rng, false);

  if (fauna.hp <= 0) {
    createCorpse(state, fauna.x, fauna.z, 'neutral', 'fauna', PAL.sandDark, fauna.biomassValue);
    spawnDecal(state, fauna.x, fauna.z, 'blood_pool', 6, rng);
    if (attackerFaction === 'infected') {
      state.infectedEco.primary += fauna.biomassValue;
      state.stats.biomassHarvested += fauna.biomassValue;
      spawnFloatingText(state, fauna.x, 16, `+${fauna.biomassValue} BIO`, PAL.bloodBright, 1.0);
    } else if (attackerFaction === 'healthy' && fauna.kind === 'amber_scorpion') {
      state.healthyEco.secondary += 8;
      spawnFloatingText(state, fauna.x, 16, '+8 ÁMBAR', PAL.amberGlint, 1.0);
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

export function updateProjectiles(state: WorldState, dt: number, rng: SeededRng): void {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i]!;
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy -= p.gravity * dt;

    // Trail particles for heavy/visceral projectiles
    if (p.kind === 'mortar' || p.kind === 'fire_bomb') {
      if (rng.chance(0.65)) {
        spawnParticle(state, {
          x: p.x,
          y: p.y,
          z: p.z,
          vx: rng.range(-10, 10),
          vy: rng.range(8, 22),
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
          vx: rng.range(-8, 8),
          vy: rng.range(-5, 10),
          size: 2,
          color: PAL.bileLight,
          life: 0.3,
          maxLife: 0.3,
          gravity: 40,
          kind: 'spore',
        });
      }
    }

    let impacted = false;

    // Direct target / proximity hit check
    if (p.splashRadius <= 0) {
      const enemyFaction: PlayableFaction = p.faction === 'healthy' ? 'infected' : 'healthy';
      for (const u of state.units) {
        if (u.hp <= 0 || u.faction !== enemyFaction) continue;
        if (!p.canHitAir && u.altitude > 26) continue;
        const dx = Math.abs(u.x - p.x);
        const dy = Math.abs(u.altitude + 12 - p.y);
        if (dx <= UNIT_SPECS[u.kind].radius + 6 && dy <= 22) {
          damageUnit(state, u, p.damage, p.armorPen, p.viralInflict, p.faction, rng);
          impacted = true;
          break;
        }
      }
      if (!impacted) {
        // Check enemy towers
        for (const node of state.buildNodes) {
          if (node.tower && node.tower.faction === enemyFaction) {
            if (Math.abs(node.x - p.x) <= 22 && p.y <= 52) {
              damageTower(state, node.tower, p.damage, p.armorPen, rng);
              impacted = true;
              break;
            }
          }
        }
      }
      if (!impacted) {
        // Check enemy base
        const enemyBase = p.faction === 'healthy' ? state.infectedBase : state.healthyBase;
        if (Math.abs(enemyBase.x - p.x) <= 44 && p.y <= 78) {
          damageBase(state, enemyBase, p.damage, rng);
          impacted = true;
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
  const enemyFaction: PlayableFaction = p.faction === 'healthy' ? 'infected' : 'healthy';
  emitSound(state, p.kind === 'spore_pod' ? 'pustule_burst' : 'mortar_boom', p.x, 0.9);
  spawnDecal(
    state,
    p.x,
    p.z,
    p.kind === 'spore_pod' ? 'bile_stain' : 'scorch',
    p.kind === 'mortar' ? 16 : 13,
    rng,
  );

  for (let i = 0; i < 16; i++) {
    const a = rng.range(-Math.PI, 0);
    const spd = rng.range(30, 120);
    spawnParticle(state, {
      x: p.x + rng.range(-6, 6),
      y: 4,
      z: p.z,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd - 15,
      size: rng.chance(0.4) ? 3 : 2,
      color:
        p.kind === 'spore_pod'
          ? rng.pick([PAL.bileLight, PAL.bloodFresh, PAL.sporePale])
          : rng.pick([PAL.tallowBright, PAL.tallowMid, PAL.rustMid, PAL.slateLight]),
      life: rng.range(0.4, 0.9),
      maxLife: 0.9,
      gravity: 210,
      kind: p.kind === 'spore_pod' ? 'spore' : 'fire',
    });
  }

  for (const u of state.units) {
    if (u.hp <= 0 || u.faction !== enemyFaction) continue;
    if (u.altitude > 32 && !p.canHitAir) continue;
    const dist = Math.abs(u.x - p.x);
    if (dist <= p.splashRadius) {
      const falloff = 1 - (dist / p.splashRadius) * 0.45;
      damageUnit(state, u, p.damage * falloff, p.armorPen, p.viralInflict * falloff, p.faction, rng);
    }
  }

  for (const node of state.buildNodes) {
    if (node.tower && node.tower.faction === enemyFaction) {
      if (Math.abs(node.x - p.x) <= p.splashRadius + 18) {
        damageTower(state, node.tower, p.damage * 0.95, p.armorPen, rng);
      }
    }
  }

  const enemyBase = p.faction === 'healthy' ? state.infectedBase : state.healthyBase;
  if (Math.abs(enemyBase.x - p.x) <= p.splashRadius + 38) {
    damageBase(state, enemyBase, p.damage * 0.85, rng);
  }

  // Incendiary bombs burn corpses & shrink mycelium!
  if (p.kind === 'fire_bomb' || p.kind === 'mortar') {
    for (const c of state.corpses) {
      if (!c.incinerated && Math.abs(c.x - p.x) <= p.splashRadius) {
        c.incinerated = true;
        c.burnedTimer = 2.5;
        state.stats.corpsesIncinerated += 1;
      }
    }
    if (p.kind === 'fire_bomb') {
      addMyceliumAt(state, p.x, -0.35);
    }
  } else if (p.kind === 'spore_pod') {
    addMyceliumAt(state, p.x, 0.16);
  }

  // Alert infected near explosions
  alertNearbyInfected(state, p.x, 260);
}
