import {
  ABILITY_SPECS,
  BIOME_DESIERTO_END,
  BIOME_REFUGIO_END,
  HEALTHY_BASE_X,
  INFECTED_BASE_X,
  TOWER_SPECS,
  UNIT_SPECS,
  WORLD_WIDTH,
} from '../core/constants';
import { PAL } from '../core/palette';
import { SeededRng } from '../core/rng';
import {
  allocateId,
  buildTowerOnNode,
  emitSound,
  pushChronicle,
  pushThreatAlert,
  spawnUnit,
} from '../core/state';
import type {
  AbilityId,
  CombatUnit,
  PlayableFaction,
  TowerKind,
  UnitKind,
  UnitStance,
  WorldState,
} from '../core/types';
import {
  addMyceliumAt,
  alertNearbyInfected,
  applyMoraleDeltaNear,
  damageTower,
  damageUnit,
  spawnCombatVfx,
  spawnFloatingText,
  spawnGoreBurst,
  spawnParticle,
  spawnProjectile,
} from './combat';

export function getFactionEco(state: WorldState, faction: PlayableFaction) {
  return faction === 'healthy' ? state.healthyEco : state.infectedEco;
}

export function getFactionPop(state: WorldState, faction: PlayableFaction): number {
  let count = 0;
  for (const u of state.units) {
    if (u.faction === faction && u.hp > 0) count += 1;
  }
  return count;
}

export function canTrainUnit(
  state: WorldState,
  faction: PlayableFaction,
  kind: UnitKind,
): { ok: boolean; reason?: string } {
  const spec = UNIT_SPECS[kind];
  if (spec.faction !== faction) return { ok: false, reason: 'Facción incorrecta' };
  if (state.outbreakPhase < spec.unlockPhase) {
    return { ok: false, reason: `Requiere Fase ${spec.unlockPhase}` };
  }
  const eco = getFactionEco(state, faction);
  if (eco.primary < spec.costPrimary) {
    return {
      ok: false,
      reason: faction === 'healthy' ? 'Faltan Suministros' : 'Falta Biomasa',
    };
  }
  if (eco.secondary < spec.costSecondary) {
    return {
      ok: false,
      reason: faction === 'healthy' ? 'Falta Cristal Ámbar' : 'Faltan Esporas',
    };
  }
  if (getFactionPop(state, faction) >= eco.populationCap) {
    return { ok: false, reason: 'Límite de población alcanzado' };
  }
  if (spec.isHero && state.units.some((u) => u.kind === kind && u.hp > 0)) {
    return { ok: false, reason: 'Este Héroe Ápex ya está en el campo' };
  }
  return { ok: true };
}

export function trainUnit(
  state: WorldState,
  faction: PlayableFaction,
  kind: UnitKind,
  rng: SeededRng,
): boolean {
  const check = canTrainUnit(state, faction, kind);
  if (!check.ok) return false;

  const spec = UNIT_SPECS[kind];
  const eco = getFactionEco(state, faction);
  eco.primary -= spec.costPrimary;
  eco.secondary -= spec.costSecondary;

  const spawnX =
    faction === 'healthy'
      ? HEALTHY_BASE_X + rng.range(28, 62)
      : INFECTED_BASE_X - rng.range(28, 62);

  // Infected spawned by AI gather calmly in the Nest until the Wave Director launches a cohesive wave!
  const isAiInfected = faction === 'infected' && state.playerFaction !== 'infected';
  const unit = spawnUnit(state, kind, spawnX, rng, {
    alerted: faction === 'healthy' || !isAiInfected,
    stance: spec.canMine ? 'harvest' : isAiInfected ? 'hold' : 'advance',
  });

  emitSound(state, faction === 'healthy' ? 'ui_click' : 'build_flesh', spawnX, 0.5);
  if (spec.isHero) {
    pushChronicle(
      state,
      faction === 'healthy'
        ? `⚔ ¡${spec.name} entra al campo para sostener la Cuarentena!`
        : `☠ ¡${spec.name} emerge del Nido haciendo temblar el suelo!`,
      faction === 'healthy' ? 'info' : 'horror',
    );
    emitSound(state, 'phase_shift', spawnX, 0.9);
  }
  void unit;
  return true;
}

export function canConstructTower(
  state: WorldState,
  faction: PlayableFaction,
  nodeId: number,
  kind: TowerKind,
): { ok: boolean; reason?: string } {
  const node = state.buildNodes.find((n) => n.id === nodeId);
  if (!node) return { ok: false, reason: 'Nodo inválido' };
  if (node.tower) return { ok: false, reason: 'Nodo ocupado' };

  const spec = TOWER_SPECS[kind];
  if (spec.faction !== faction) return { ok: false, reason: 'Estructura de otra facción' };
  if (state.outbreakPhase < spec.unlockPhase) {
    return { ok: false, reason: `Requiere Fase ${spec.unlockPhase}` };
  }

  // True territorial reach: home biome is free; fortifying the Neutral Desert requires nearby allied troops!
  const isHomeZone =
    (faction === 'healthy' && node.x <= BIOME_REFUGIO_END) ||
    (faction === 'infected' && node.x >= BIOME_DESIERTO_END);
  const hasPresence = state.units.some(
    (u) => u.faction === faction && u.hp > 0 && Math.abs(u.x - node.x) < 320,
  );
  if (!isHomeZone && !hasPresence) {
    return { ok: false, reason: 'Acerca tropas aliadas a este nodo del Desierto' };
  }

  const eco = getFactionEco(state, faction);
  if (eco.primary < spec.costPrimary || eco.secondary < spec.costSecondary) {
    return { ok: false, reason: 'Recursos insuficientes' };
  }
  return { ok: true };
}

export function constructTower(
  state: WorldState,
  faction: PlayableFaction,
  nodeId: number,
  kind: TowerKind,
): boolean {
  const check = canConstructTower(state, faction, nodeId, kind);
  if (!check.ok) return false;

  const node = state.buildNodes.find((n) => n.id === nodeId)!;
  const spec = TOWER_SPECS[kind];
  const eco = getFactionEco(state, faction);
  eco.primary -= spec.costPrimary;
  eco.secondary -= spec.costSecondary;

  buildTowerOnNode(state, node, kind);
  if (faction === 'infected') {
    addMyceliumAt(state, node.x, 0.35, 75);
  }
  pushChronicle(state, `Construido: ${spec.name} en ${node.label}.`, 'info');
  return true;
}

export function upgradeTower(
  state: WorldState,
  faction: PlayableFaction,
  nodeId: number,
): boolean {
  const node = state.buildNodes.find((n) => n.id === nodeId);
  if (!node?.tower || node.tower.faction !== faction || node.tower.level >= 2) return false;
  const spec = TOWER_SPECS[node.tower.kind];
  const costP = Math.round(spec.costPrimary * 0.8);
  const costS = Math.round(spec.costSecondary * 0.8 + 18);
  const eco = getFactionEco(state, faction);
  if (eco.primary < costP || eco.secondary < costS) return false;

  eco.primary -= costP;
  eco.secondary -= costS;
  node.tower.level = 2;
  node.tower.maxHp = Math.round(spec.maxHp * 1.45);
  node.tower.hp = node.tower.maxHp;
  emitSound(state, faction === 'healthy' ? 'build_wood' : 'build_flesh', node.x, 0.9);
  spawnFloatingText(state, node.x, 54, 'NIVEL II', PAL.tallowPale, 1.2);
  return true;
}

export function repairTower(
  state: WorldState,
  faction: PlayableFaction,
  nodeId: number,
): boolean {
  const node = state.buildNodes.find((n) => n.id === nodeId);
  if (!node?.tower || node.tower.faction !== faction) return false;
  if (node.tower.hp >= node.tower.maxHp) return false;
  const eco = getFactionEco(state, faction);
  if (eco.primary < 25) return false;

  eco.primary -= 25;
  node.tower.hp = Math.min(node.tower.maxHp, node.tower.hp + node.tower.maxHp * 0.45);
  emitSound(state, faction === 'healthy' ? 'mine_clink' : 'build_flesh', node.x, 0.7);
  spawnFloatingText(state, node.x, 48, 'REPARADO', PAL.parchment, 1.0);
  return true;
}

export function razeTower(
  state: WorldState,
  faction: PlayableFaction,
  nodeId: number,
): boolean {
  const node = state.buildNodes.find((n) => n.id === nodeId);
  if (!node?.tower || node.tower.faction !== faction) return false;
  const spec = TOWER_SPECS[node.tower.kind];
  const eco = getFactionEco(state, faction);
  eco.primary += Math.round(spec.costPrimary * 0.4);
  node.tower = null;
  emitSound(state, 'build_wood', node.x, 0.6);
  return true;
}

export function selectUnitsInRect(
  state: WorldState,
  faction: PlayableFaction,
  x1: number,
  x2: number,
  y1: number,
  y2: number,
  additive: boolean,
): number {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);

  let count = 0;
  for (const u of state.units) {
    if (!additive) u.selected = false;
    if (u.faction !== faction || u.hp <= 0) continue;
    const uy = 232 + u.z * 46 - u.altitude - 10;
    if (u.x >= minX && u.x <= maxX && uy >= minY - 16 && uy <= maxY + 16) {
      u.selected = true;
      count += 1;
    }
  }
  if (count > 0) {
    const first = state.units.find((u) => u.selected);
    if (first) state.inspected = { kind: 'unit', id: first.id };
  }
  return count;
}

export function setSelectedStance(
  state: WorldState,
  faction: PlayableFaction,
  stance: UnitStance,
): void {
  for (const u of state.units) {
    if (u.faction === faction && u.selected && u.hp > 0) {
      u.stance = stance;
      if (stance === 'advance') {
        u.orderX = null;
        u.holdAnchorX = null;
        if (faction === 'infected') u.alerted = true;
      } else if (stance === 'hold') {
        u.orderX = null;
        u.holdAnchorX = u.x;
      }
    }
  }
}

export function issueRightClickOrder(
  state: WorldState,
  faction: PlayableFaction,
  worldX: number,
  targetEnemyId: number | null,
): void {
  const clampedX = Math.max(120, Math.min(WORLD_WIDTH - 120, worldX));
  const selected = state.units.filter((u) => u.faction === faction && u.selected && u.hp > 0);

  if (selected.length === 0) {
    if (faction === 'infected') {
      placePheromoneBeacon(state, clampedX, 'hunt');
    } else {
      spawnFloatingText(state, clampedX, 34, 'SELECCIONA TROPAS', PAL.ashLight, 0.85);
    }
    return;
  }

  for (let i = 0; i < selected.length; i++) {
    const u = selected[i]!;
    const spread = ((i % 5) - 2) * 14;
    const dest = Math.max(120, Math.min(WORLD_WIDTH - 120, clampedX + spread));
    u.orderX = dest;
    u.orderTargetId = targetEnemyId;
    if (targetEnemyId !== null) {
      u.stance = 'advance';
      u.holdAnchorX = null;
    } else {
      u.stance = 'hold';
      u.holdAnchorX = dest;
    }
    if (faction === 'infected') {
      u.alerted = true;
    }
  }

  spawnFloatingText(
    state,
    clampedX,
    36,
    targetEnemyId ? '¡FUEGO CONCENTRADO!' : 'AVANZAR',
    targetEnemyId ? PAL.bloodBright : PAL.parchment,
    0.85,
  );
  emitSound(state, 'ui_click', clampedX, 0.45);
}

export function placePheromoneBeacon(
  state: WorldState,
  x: number,
  kind: 'hunt' | 'swarm' | 'feast',
): void {
  state.beacons = [
    {
      id: allocateId(state),
      x,
      kind,
      life: 16,
      maxLife: 16,
    },
  ];
  alertNearbyInfected(state, x, 560);
  spawnFloatingText(state, x, 36, 'FEROMONA', PAL.bileLight, 0.9);
  emitSound(state, 'build_flesh', x, 0.45);
}

export function canTriggerAbility(
  state: WorldState,
  faction: PlayableFaction,
  abilityId: AbilityId,
): { ok: boolean; reason?: string } {
  const spec = ABILITY_SPECS[abilityId];
  if (spec.faction !== faction) return { ok: false, reason: 'Otra facción' };
  if (state.abilityCooldowns[abilityId] > 0) {
    return { ok: false, reason: `Recarga ${Math.ceil(state.abilityCooldowns[abilityId])}s` };
  }
  const eco = getFactionEco(state, faction);
  if (eco.primary < spec.costPrimary || eco.secondary < spec.costSecondary) {
    return { ok: false, reason: 'Recursos insuficientes' };
  }
  return { ok: true };
}

export function triggerAbility(
  state: WorldState,
  faction: PlayableFaction,
  abilityId: AbilityId,
  targetX: number,
  rng: SeededRng,
): boolean {
  const check = canTriggerAbility(state, faction, abilityId);
  if (!check.ok) return false;

  const spec = ABILITY_SPECS[abilityId];
  const eco = getFactionEco(state, faction);
  eco.primary -= spec.costPrimary;
  eco.secondary -= spec.costSecondary;
  state.abilityCooldowns[abilityId] = spec.cooldown;
  state.targetingAbility = null;

  const clampedX = Math.max(180, Math.min(WORLD_WIDTH - 180, targetX));

  if (abilityId === 'evacuation_bell') {
    state.bunker.alarmTimer = Math.max(state.bunker.alarmTimer, 18);
    applyMoraleDeltaNear(state, 1800, 3600, 'healthy', 24);
    emitSound(state, 'evacuation_bell', HEALTHY_BASE_X, 1.0);
    pushChronicle(state, '🔔 ¡Campana de Evacuación! Los civiles corren al Búnker y sube la moral.', 'warn');
  } else if (abilityId === 'incendiary_purge') {
    emitSound(state, 'fire_purge', clampedX, 1.0);
    for (let k = -2; k <= 2; k++) {
      const bx = clampedX + k * 34;
      spawnProjectile(state, {
        faction: 'healthy',
        kind: 'fire_bomb',
        x: bx - 40,
        y: 230 + Math.abs(k) * 20,
        z: 0.45,
        vx: 45,
        vy: -135,
        gravity: 160,
        targetX: bx,
        targetY: 2,
        targetId: null,
        damage: 58,
        armorPen: 14,
        viralInflict: 0,
        splashRadius: 56,
        canHitAir: false,
        life: 2.0,
        maxLife: 2.0,
        color: PAL.tallowBright,
        cauterize: true,
      });
    }
    state.zoneEffects.push({
      id: allocateId(state),
      kind: 'incendiary_fire',
      x: clampedX,
      radius: spec.radius,
      life: 7.5,
      maxLife: 7.5,
      tickTimer: 0.2,
    });
    pushChronicle(state, '🔥 Purga Incendiaria lanzada sobre el frente.', 'warn');
  } else if (abilityId === 'solar_flare') {
    emitSound(state, 'beam_purge', clampedX, 1.0);
    state.zoneEffects.push({
      id: allocateId(state),
      kind: 'solar_ward',
      x: clampedX,
      radius: spec.radius,
      life: 11.0,
      maxLife: 11.0,
      tickTimer: 0.2,
    });
    applyMoraleDeltaNear(state, clampedX, spec.radius + 60, 'healthy', 32);
    for (const u of state.units) {
      if (u.faction === 'healthy' && u.hp > 0 && Math.abs(u.x - clampedX) <= spec.radius) {
        u.viralLoad = Math.max(0, u.viralLoad - 35);
      }
    }
    // Solar Flare also begins purifying corrupted veins inside its light!
    for (const v of state.veins) {
      if (v.corrupted && Math.abs(v.x - clampedX) <= spec.radius) {
        v.corruptProgress = Math.max(0, v.corruptProgress - 55);
        if (v.corruptProgress <= 0) {
          v.corrupted = false;
          spawnFloatingText(state, v.x, 28, 'VETA PURIFICADA', PAL.amberGlint, 1.4);
        }
      }
    }
    pushChronicle(state, '☀ Faro Solar de Cuarentena encendido: oscuridad rasgada y contagio purgado.', 'info');
  } else if (abilityId === 'hysteria_shriek') {
    emitSound(state, 'hysteria_shriek', INFECTED_BASE_X, 1.0);
    applyMoraleDeltaNear(state, 1800, 3600, 'healthy', -8);
    // Buffs active frontline / alerted infected without breaking calm wall-bonking goofballs deep inside the Nest!
    for (const u of state.units) {
      if (u.faction === 'infected' && u.hp > 0 && (u.alerted || u.x < 2520)) {
        u.alerted = true;
        u.frenzyTimer = Math.max(u.frenzyTimer, 5.2);
      }
    }
    pushChronicle(state, '☠ ¡GRITO DE HISTERIA! La horda del frente entra en frenesí.', 'horror');
  } else if (abilityId === 'burrow_eruption') {
    // Fair territorial rule: cannot teleport straight inside the Sanctuary (must erupt in Desert/frontier x >= 1220!)
    // AND uses a 2.8s visual + seismic telegraph before bursting out!
    const eruptX = Math.max(BIOME_REFUGIO_END + 60, clampedX);
    emitSound(state, 'burrow_rumble', eruptX, 1.0);
    addMyceliumAt(state, eruptX, 0.28, 60);
    state.zoneEffects.push({
      id: allocateId(state),
      kind: 'burrow_telegraph',
      x: eruptX,
      radius: 44,
      life: 2.8,
      maxLife: 2.8,
      tickTimer: 0.12,
      spawnedCount: 0,
      scorched: false,
    });
    pushThreatAlert(state, eruptX, '⚠ ECLOSIÓN SUBTERRÁNEA', 'horror', 5.5);
    pushChronicle(
      state,
      '⚠ ¡El suelo se agrieta en el frente! Túnel subterráneo emergiendo (2.8s).',
      'horror',
    );
  } else if (abilityId === 'miasma_cloud') {
    const miasmaX = state.playerFaction === 'infected' ? clampedX : Math.max(1080, clampedX);
    emitSound(state, 'build_flesh', miasmaX, 0.95);
    addMyceliumAt(state, miasmaX, 0.35, spec.radius * 0.7);
    state.zoneEffects.push({
      id: allocateId(state),
      kind: 'miasma_cloud',
      x: miasmaX,
      radius: spec.radius,
      life: 11.0,
      maxLife: 11.0,
      tickTimer: 0.2,
    });
    pushThreatAlert(state, miasmaX, '☣ NUBE DE MIASMA', 'warn', 4.5);
    pushChronicle(state, '☣ Una Nube de Miasma espesa envuelve el campo de batalla.', 'horror');
  }

  void rng;
  return true;
}

export interface HeroSkillSpec {
  name: string;
  shortName: string;
  description: string;
  cooldown: number;
}

export function getHeroSkillSpec(kind: UnitKind): HeroSkillSpec | null {
  switch (kind) {
    case 'hero_dawn':
      return {
        name: 'Carga del Alba',
        shortName: 'CARGA ALBA',
        description: 'Embiste al enemigo cercano con onda cauterizadora (62 daño, 95px) y +24 moral.',
        cooldown: 28,
      };
    case 'hero_crown':
      return {
        name: 'Edicto Solar',
        shortName: 'EDICTO SOLAR',
        description: 'Pilar sagrado (155px): purga -55% carga viral, sana +50 HP y quema micelio.',
        cooldown: 28,
      };
    case 'apex_moth':
      return {
        name: 'Lluvia de Quistes',
        shortName: 'QUISTES',
        description: 'Lanza 4 bombas de esporas corrosivas e invoca 2 Erráticos en frenesí.',
        cooldown: 25,
      };
    case 'apex_chimera':
      return {
        name: 'Bramido del Abismo',
        shortName: 'BRAMIDO',
        description: 'Onda ósea (125px, 92 daño / 165 a torres) y devora cadáveres para sanar.',
        cooldown: 25,
      };
    default:
      return null;
  }
}

export function getActiveFactionHero(
  state: WorldState,
  faction: PlayableFaction,
): CombatUnit | null {
  // Prefer selected hero if player has one selected; otherwise any living Apex hero of that faction
  const selectedHero = state.units.find(
    (u) => u.faction === faction && u.hp > 0 && u.selected && UNIT_SPECS[u.kind].isHero,
  );
  if (selectedHero) return selectedHero;
  return (
    state.units.find(
      (u) => u.faction === faction && u.hp > 0 && UNIT_SPECS[u.kind].isHero,
    ) ?? null
  );
}

export function canTriggerHeroSkill(
  state: WorldState,
  faction: PlayableFaction,
): { ok: boolean; hero?: CombatUnit; spec?: HeroSkillSpec; reason?: string } {
  const hero = getActiveFactionHero(state, faction);
  if (!hero) return { ok: false, reason: 'Sin Héroe Ápex en el campo' };
  const spec = getHeroSkillSpec(hero.kind);
  if (!spec) return { ok: false, reason: 'Sin técnica activa' };
  if (hero.heroSkillCooldown > 0) {
    return {
      ok: false,
      hero,
      spec,
      reason: `Recarga ${Math.ceil(hero.heroSkillCooldown)}s`,
    };
  }
  return { ok: true, hero, spec };
}

export function triggerHeroSkill(
  state: WorldState,
  faction: PlayableFaction,
  rng: SeededRng,
): boolean {
  const check = canTriggerHeroSkill(state, faction);
  if (!check.ok || !check.hero || !check.spec) return false;

  const hero = check.hero;
  const spec = check.spec;
  hero.heroSkillCooldown = spec.cooldown;
  hero.alerted = true;

  emitSound(state, 'hero_skill', hero.x, 1.0);
  spawnFloatingText(
    state,
    hero.x,
    hero.altitude + 34,
    `✦ ${spec.name.toUpperCase()}`,
    faction === 'healthy' ? PAL.tallowPale : PAL.bloodBright,
    1.5,
  );

  if (hero.kind === 'hero_dawn') {
    // Surge toward nearest enemy within 260px, unleash cauterizing shockwave & inspire allies
    let closestEnemy: CombatUnit | null = null;
    let bestD = 260;
    for (const e of state.units) {
      if (e.faction === 'infected' && e.hp > 0) {
        const d = Math.abs(e.x - hero.x);
        if (d < bestD) {
          bestD = d;
          closestEnemy = e;
        }
      }
    }
    if (closestEnemy) {
      const dir: 1 | -1 = closestEnemy.x >= hero.x ? 1 : -1;
      hero.facing = dir;
      hero.x = Math.max(130, Math.min(WORLD_WIDTH - 130, closestEnemy.x - dir * 20));
    }
    spawnCombatVfx(state, {
      kind: 'howl_ring',
      x: hero.x,
      y: 18,
      z: hero.z,
      facing: hero.facing,
      life: 0.48,
      maxLife: 0.48,
      color: PAL.tallowPale,
      radius: 95,
    });
    addMyceliumAt(state, hero.x, -0.32, 95);
    applyMoraleDeltaNear(state, hero.x, 220, 'healthy', 24);
    for (const e of state.units) {
      if (e.faction === 'infected' && e.hp > 0 && Math.abs(e.x - hero.x) <= 95 && e.altitude < 36) {
        damageUnit(state, e, 62, 18, 0, 'healthy', rng, hero, { cauterize: true, isSplash: true });
      }
    }
    for (const c of state.corpses) {
      if (!c.incinerated && Math.abs(c.x - hero.x) <= 95) {
        c.incinerated = true;
        c.burnedTimer = 2.2;
        state.stats.corpsesIncinerated += 1;
      }
    }
    pushChronicle(state, `⚔ ${UNIT_SPECS[hero.kind].name} ejecuta ¡Carga del Alba!`, 'info');
  } else if (hero.kind === 'hero_crown') {
    // Golden Sanctuary Pillar: purge -55% viral, heal +50 HP, cauterize nearby Infected, cleanse mycelium
    spawnCombatVfx(state, {
      kind: 'howl_ring',
      x: hero.x,
      y: 22,
      z: hero.z,
      facing: hero.facing,
      life: 0.56,
      maxLife: 0.56,
      color: PAL.amberGlint,
      radius: 155,
    });
    addMyceliumAt(state, hero.x, -0.45, 155);
    for (const ally of state.units) {
      if (ally.faction === 'healthy' && ally.hp > 0 && Math.abs(ally.x - hero.x) <= 155) {
        ally.hp = Math.min(ally.maxHp, ally.hp + 50);
        if (ally.state !== 'mutating') {
          ally.viralLoad = Math.max(0, ally.viralLoad - 55);
        }
        ally.morale = Math.min(100, ally.morale + 20);
      }
    }
    for (const e of state.units) {
      if (e.faction === 'infected' && e.hp > 0 && Math.abs(e.x - hero.x) <= 140) {
        damageUnit(state, e, 52, 16, 0, 'healthy', rng, hero, { cauterize: true, isSplash: true });
      }
    }
    for (let i = 0; i < 18; i++) {
      spawnParticle(state, {
        x: hero.x + rng.range(-120, 120),
        y: rng.range(6, 28),
        z: rng.range(0.2, 0.8),
        vx: rng.range(-14, 14),
        vy: rng.range(30, 75),
        size: 2.5,
        color: rng.pick([PAL.tallowPale, PAL.amberGlint, PAL.parchment]),
        life: 0.7,
        maxLife: 0.7,
        gravity: -18,
        kind: 'heal',
      });
    }
    pushChronicle(state, `☀ ${UNIT_SPECS[hero.kind].name} pronuncia el ¡Edicto Solar!`, 'info');
  } else if (hero.kind === 'apex_moth') {
    // Rain 4 corrosive spore bombs + hatch 2 frenzied Erráticos
    let centerTargetX = hero.x - 110;
    let bestD = 320;
    for (const e of state.units) {
      if (e.faction === 'healthy' && e.hp > 0) {
        const d = Math.abs(e.x - hero.x);
        if (d < bestD) {
          bestD = d;
          centerTargetX = e.x;
        }
      }
    }
    for (let k = -1.5; k <= 1.5; k += 1) {
      const tx = Math.max(150, Math.min(WORLD_WIDTH - 150, centerTargetX + k * 42));
      const dx = tx - hero.x;
      const dy = 6 - (hero.altitude + 10);
      const tFlight = 0.75 + Math.abs(k) * 0.08;
      spawnProjectile(state, {
        faction: 'infected',
        kind: 'spore_pod',
        x: hero.x,
        y: hero.altitude + 10,
        z: hero.z,
        vx: dx / tFlight,
        vy: (dy + 0.5 * 145 * tFlight * tFlight) / tFlight,
        gravity: 145,
        targetX: tx,
        targetY: 4,
        targetId: null,
        damage: 46,
        armorPen: 12,
        viralInflict: 20,
        splashRadius: 48,
        canHitAir: false,
        life: 1.6,
        maxLife: 1.6,
        color: PAL.bileLight,
        attackerId: hero.id,
      });
    }
    const infPop = getFactionPop(state, 'infected');
    const canAdd = Math.min(2, Math.max(0, state.infectedEco.populationCap + 2 - infPop));
    for (let s = 0; s < canAdd; s++) {
      const spawnX = Math.max(150, Math.min(WORLD_WIDTH - 150, hero.x + rng.range(-36, 36)));
      const brood = spawnUnit(state, 'erratic', spawnX, rng, {
        alerted: true,
        stance: 'advance',
      });
      brood.hp = Math.round(brood.maxHp * 0.65);
      brood.frenzyTimer = 5.5;
    }
    pushChronicle(state, `☣ ${UNIT_SPECS[hero.kind].name} desata ¡Lluvia de Quistes!`, 'horror');
  } else if (hero.kind === 'apex_chimera') {
    // Bone-spike abyssal roar: heavy AoE + siege damage + devour corpses for +115 HP
    spawnCombatVfx(state, {
      kind: 'howl_ring',
      x: hero.x,
      y: 22,
      z: hero.z,
      facing: hero.facing,
      life: 0.52,
      maxLife: 0.52,
      color: PAL.bloodBright,
      radius: 125,
    });
    spawnGoreBurst(state, hero.x, 16, hero.z, 22, rng, true);
    addMyceliumAt(state, hero.x, 0.32, 125);
    applyMoraleDeltaNear(state, hero.x, 220, 'healthy', -20);
    for (const e of state.units) {
      if (e.faction === 'healthy' && e.hp > 0 && Math.abs(e.x - hero.x) <= 125 && e.altitude < 36) {
        damageUnit(state, e, 92, 18, 18, 'infected', rng, hero, { isSplash: true });
      }
    }
    for (const node of state.buildNodes) {
      if (node.tower && node.tower.faction === 'healthy' && Math.abs(node.x - hero.x) <= 135) {
        damageTower(state, node.tower, 165, 20, rng);
      }
    }
    let healTotal = 55;
    for (const c of state.corpses) {
      if (!c.incinerated && c.biomassRemaining > 0 && Math.abs(c.x - hero.x) <= 140) {
        c.biomassRemaining = 0;
        healTotal += 30;
      }
    }
    hero.hp = Math.min(hero.maxHp, hero.hp + Math.min(125, healTotal));
    hero.frenzyTimer = Math.max(hero.frenzyTimer, 5.5);
    pushChronicle(state, `☠ ${UNIT_SPECS[hero.kind].name} ruge ¡Bramido del Abismo!`, 'horror');
  }

  return true;
}
