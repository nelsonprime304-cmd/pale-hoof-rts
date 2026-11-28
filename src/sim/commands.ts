import {
  ABILITY_SPECS,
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
  spawnUnit,
} from '../core/state';
import type {
  AbilityId,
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
  spawnFloatingText,
  spawnGoreBurst,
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

  const unit = spawnUnit(state, kind, spawnX, rng, {
    alerted: faction === 'healthy' || state.isNight,
    stance: spec.canMine ? 'harvest' : 'advance',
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

  // Territorial reach check: cannot build deep inside enemy biome unless you have a nearby unit or tower!
  const isHomeZone =
    (faction === 'healthy' && node.x <= 1700) || (faction === 'infected' && node.x >= 1900);
  const hasPresence = state.units.some(
    (u) => u.faction === faction && u.hp > 0 && Math.abs(u.x - node.x) < 340,
  );
  if (!isHomeZone && !hasPresence) {
    return { ok: false, reason: 'Requiere tropas aliadas cerca del nodo' };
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
    addMyceliumAt(state, node.x, 0.35);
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
    if (u.x >= minX && u.x <= maxX && uy >= minY - 14 && uy <= maxY + 14) {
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
        if (faction === 'infected') u.alerted = true;
      } else if (stance === 'hold') {
        u.orderX = u.x;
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

  // If playing Infected and no units selected, right-click places a Pheromone Hunt Beacon!
  if (selected.length === 0) {
    if (faction === 'infected') {
      placePheromoneBeacon(state, clampedX, 'hunt');
    }
    return;
  }

  for (let i = 0; i < selected.length; i++) {
    const u = selected[i]!;
    const spread = ((i % 5) - 2) * 14;
    u.orderX = Math.max(120, Math.min(WORLD_WIDTH - 120, clampedX + spread));
    u.orderTargetId = targetEnemyId;
    if (targetEnemyId !== null) {
      u.stance = 'advance';
    } else if (u.stance === 'retreat') {
      u.stance = 'hold';
    }
    if (faction === 'infected') {
      u.alerted = true;
    }
  }

  if (faction === 'infected') {
    placePheromoneBeacon(state, clampedX, targetEnemyId ? 'hunt' : 'swarm');
  } else {
    spawnFloatingText(
      state,
      clampedX,
      36,
      targetEnemyId ? '¡FUEGO CONCENTRADO!' : 'MOVER',
      targetEnemyId ? PAL.bloodBright : PAL.parchment,
      0.8,
    );
  }
  emitSound(state, 'ui_click', clampedX, 0.4);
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
    pushChronicle(state, '☀ Faro Solar de Cuarentena encendido: oscuridad rasgada y contagio purgado.', 'info');
  } else if (abilityId === 'hysteria_shriek') {
    emitSound(state, 'hysteria_shriek', INFECTED_BASE_X, 1.0);
    applyMoraleDeltaNear(state, 1800, 3600, 'healthy', -12);
    for (const u of state.units) {
      if (u.faction === 'infected' && u.hp > 0) {
        u.alerted = true;
        u.frenzyTimer = Math.max(u.frenzyTimer, 6.5);
        u.stance = 'advance';
      }
    }
    pushChronicle(state, '☠ ¡GRITO DE HISTERIA! Toda la horda infectada entra en frenesí.', 'horror');
  } else if (abilityId === 'burrow_eruption') {
    const eruptX = Math.max(960, clampedX);
    emitSound(state, 'pustule_burst', eruptX, 1.0);
    addMyceliumAt(state, eruptX, 0.45);
    spawnGoreBurst(state, eruptX, 6, 0.5, 22, rng, true);
    for (let k = 0; k < 2; k++) {
      spawnUnit(state, 'erratic', eruptX + rng.range(-28, 28), rng, {
        alerted: true,
        stance: 'advance',
      });
    }
    spawnUnit(state, 'bloater', eruptX, rng, {
      alerted: true,
      stance: 'advance',
    });
    pushChronicle(state, '☠ ¡Eclosión Subterránea! Un túnel carnoso vomita infectados en el campo.', 'horror');
  } else if (abilityId === 'miasma_cloud') {
    emitSound(state, 'build_flesh', clampedX, 0.95);
    addMyceliumAt(state, clampedX, 0.4);
    state.zoneEffects.push({
      id: allocateId(state),
      kind: 'miasma_cloud',
      x: clampedX,
      radius: spec.radius,
      life: 11.0,
      maxLife: 11.0,
      tickTimer: 0.2,
    });
    pushChronicle(state, '☣ Una Nube de Miasma espesa envuelve el campo de batalla.', 'horror');
  }

  return true;
}
