import {
  ABILITY_SPECS,
  HEALTHY_BASE_X,
  MOUNTAIN_BASE_X,
  MOUNTAIN_LEFT_X,
  MOUNTAIN_RIGHT_X,
  TOWER_SPECS,
  UNIT_SPECS,
} from '../core/constants';
import {
  areFactionsHostile,
  getElevationOffsetY,
  getFactionEconomy,
  setCanterlotPlayerStance,
} from '../core/diplomacy';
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
  DiplomacyStance,
  ElevationLayer,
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
  notifyDiplomacyTransition,
  spawnCombatVfx,
  spawnFloatingText,
  spawnGoreBurst,
  spawnParticle,
  spawnProjectile,
} from './combat';

export function getFactionEco(state: WorldState, faction: PlayableFaction) {
  return getFactionEconomy(state, faction);
}

export function getFactionPop(state: WorldState, faction: PlayableFaction): number {
  let count = 0;
  for (const u of state.units) {
    if (u.faction === faction && u.hp > 0) count += 1;
  }
  return count;
}

export function changeCanterlotDiplomacy(
  state: WorldState,
  stance: DiplomacyStance,
): boolean {
  if (!state.canterlotBase) return false;
  const prev = state.diplomacy.canterlotRefugioStance;
  setCanterlotPlayerStance(state, stance);
  if (prev !== stance) {
    notifyDiplomacyTransition(state, stance, prev);
  }
  return true;
}

export function canTrainUnit(
  state: WorldState,
  faction: PlayableFaction,
  kind: UnitKind,
): { ok: boolean; reason?: string } {
  const spec = UNIT_SPECS[kind];
  if (spec.faction !== faction) return { ok: false, reason: 'Facción incorrecta' };
  if (faction === 'canterlot' && (!state.canterlotBase || state.canterlotBase.hp <= 0)) {
    return { ok: false, reason: 'La Aguja ha caído' };
  }
  if (state.outbreakPhase < spec.unlockPhase) {
    return { ok: false, reason: `Requiere Fase ${spec.unlockPhase}` };
  }
  const eco = getFactionEco(state, faction);
  if (eco.primary < spec.costPrimary) {
    return {
      ok: false,
      reason:
        faction === 'canterlot'
          ? 'Falta Oro de Bóveda'
          : faction === 'healthy'
            ? 'Faltan Suministros'
            : 'Falta Biomasa',
    };
  }
  if (eco.secondary < spec.costSecondary) {
    return {
      ok: false,
      reason:
        faction === 'canterlot'
          ? 'Falta Éter de Reliquia'
          : faction === 'healthy'
            ? 'Falta Cristal Ámbar'
            : 'Faltan Esporas',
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
    faction === 'canterlot'
      ? MOUNTAIN_BASE_X - rng.range(45, 95)
      : faction === 'healthy'
        ? HEALTHY_BASE_X + rng.range(28, 62)
        : state.infectedBase.x - rng.range(28, 62);
  const spawnElevation: ElevationLayer = faction === 'canterlot' ? 'mountain' : 'valley';

  // Infected spawned by AI gather calmly in the Nest until the Wave Director launches a cohesive wave!
  const isAiInfected = faction === 'infected' && state.playerFaction !== 'infected';
  const unit = spawnUnit(state, kind, spawnX, rng, {
    elevation: spawnElevation,
    alerted: faction !== 'infected' || !isAiInfected,
    stance:
      spec.canMine
        ? 'harvest'
        : faction === 'canterlot' || isAiInfected
          ? 'hold'
          : 'advance',
  });

  emitSound(
    state,
    faction === 'canterlot' ? 'canterlot_chime' : faction === 'healthy' ? 'ui_click' : 'build_flesh',
    spawnX,
    0.55,
  );
  if (spec.isHero) {
    pushChronicle(
      state,
      faction === 'canterlot'
        ? `⚜ ¡${spec.name} desciende de los salones sellados de Canterlot!`
        : faction === 'healthy'
          ? `⚔ ¡${spec.name} entra al campo para sostener la Cuarentena!`
          : `☠ ¡${spec.name} emerge del Nido haciendo temblar el suelo!`,
      faction === 'infected' ? 'horror' : 'info',
    );
    emitSound(state, faction === 'canterlot' ? 'canterlot_chime' : 'phase_shift', spawnX, 0.95);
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

  // STRICT CANTERLOT INHERITED LEGACY RULE:
  // Canterlot NEVER constructs arbitrary new buildings — it ONLY restores its fallen Day-0
  // Mountain landmarks OR descends to reactivate ancient buried Desert Obelisk Relics!
  if (faction === 'canterlot') {
    if (!node.legacyKind) {
      return {
        ok: false,
        reason: 'Canterlot solo restaura infraestructura heredada o reliquias antiguas',
      };
    }
    if (node.legacyKind !== kind) {
      return {
        ok: false,
        reason: `Este cimiento solo admite ${TOWER_SPECS[node.legacyKind].shortName}`,
      };
    }
    if (node.isDesertRelic) {
      const eliteNear = state.units.some(
        (u) =>
          u.faction === 'canterlot' &&
          u.hp > 0 &&
          u.elevation === 'valley' &&
          Math.abs(u.x - node.x) <= 240,
      );
      if (!eliteNear) {
        return { ok: false, reason: 'Desciende con una unidad de Canterlot cerca de la Reliquia' };
      }
    }
  } else {
    // Healthy & Infected cannot build on Canterlot's Mountain summit or ancient Desert Relics
    if (node.elevation === 'mountain' || node.isDesertRelic || node.legacyKind) {
      return { ok: false, reason: 'Ruina sellada de Canterlot — inaccesible para construir' };
    }
    // True territorial reach: home biome is free; fortifying the Neutral Desert requires nearby allied troops!
    const isHomeZone =
      (faction === 'healthy' && node.x <= state.biomeRefugioEnd) ||
      (faction === 'infected' && node.x >= state.biomeDesiertoEnd);
    const hasPresence = state.units.some(
      (u) => u.faction === faction && u.hp > 0 && u.elevation === 'valley' && Math.abs(u.x - node.x) < 320,
    );
    if (!isHomeZone && !hasPresence) {
      return { ok: false, reason: 'Acerca tropas aliadas a este nodo del Desierto' };
    }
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
  if (faction === 'canterlot' && node.isDesertRelic) {
    state.stats.relicsAwakened += 1;
    spawnFloatingText(state, node.x, 58, '✦ RELIQUIA ACTIVA', PAL.goldPale, 1.5, node.elevation);
    pushChronicle(
      state,
      `⚜ ¡Reliquia Solar despertada en ${node.label}! (+1.4 Éter/s y fuego cauterizador).`,
      'info',
    );
  } else if (faction === 'canterlot') {
    spawnFloatingText(state, node.x, 56, 'RESTAURADO', PAL.goldPale, 1.3, node.elevation);
    pushChronicle(state, `⚜ Infraestructura restaurada: ${spec.name} en ${node.label}.`, 'info');
  } else {
    pushChronicle(state, `Construido: ${spec.name} en ${node.label}.`, 'info');
  }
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
  emitSound(
    state,
    faction === 'canterlot' ? 'canterlot_chime' : faction === 'healthy' ? 'build_wood' : 'build_flesh',
    node.x,
    0.9,
  );
  spawnFloatingText(
    state,
    node.x,
    54,
    faction === 'canterlot' ? 'SOBRECARGA II' : 'NIVEL II',
    faction === 'canterlot' ? PAL.goldPale : PAL.tallowPale,
    1.25,
    node.elevation,
  );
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
  const cost = faction === 'canterlot' ? 30 : 25;
  if (eco.primary < cost) return false;

  eco.primary -= cost;
  node.tower.hp = Math.min(
    node.tower.maxHp,
    node.tower.hp + node.tower.maxHp * (faction === 'canterlot' ? 0.52 : 0.45),
  );
  emitSound(
    state,
    faction === 'canterlot' ? 'canterlot_chime' : faction === 'healthy' ? 'mine_clink' : 'build_flesh',
    node.x,
    0.7,
  );
  spawnFloatingText(
    state,
    node.x,
    48,
    'REPARADO',
    faction === 'canterlot' ? PAL.goldPale : PAL.parchment,
    1.0,
    node.elevation,
  );
  return true;
}

export function razeTower(
  state: WorldState,
  faction: PlayableFaction,
  nodeId: number,
): boolean {
  const node = state.buildNodes.find((n) => n.id === nodeId);
  if (!node?.tower || node.tower.faction !== faction) return false;
  if (faction === 'canterlot' && node.elevation === 'mountain') return false; // Legacy mountain monuments cannot be demolished!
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
    const elevY = getElevationOffsetY(u.elevation, u.x);
    const uy = 232 + u.z * 46 - u.altitude - elevY - 10;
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
        u.orderElevation = undefined;
        u.holdAnchorX = null;
        if (faction === 'infected') u.alerted = true;
      } else if (stance === 'hold') {
        u.orderX = null;
        u.orderElevation = undefined;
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
  targetElevation?: ElevationLayer,
): void {
  const clampedX = Math.max(120, Math.min(state.worldWidth - 120, worldX));
  const selected = state.units.filter((u) => u.faction === faction && u.selected && u.hp > 0);

  if (selected.length === 0) {
    if (faction === 'infected') {
      placePheromoneBeacon(state, clampedX, 'hunt');
    } else {
      spawnFloatingText(state, clampedX, 34, 'SELECCIONA TROPAS', PAL.ashLight, 0.85, targetElevation);
    }
    return;
  }

  const destElev: ElevationLayer =
    targetElevation ??
    (state.canterlotBase && clampedX >= MOUNTAIN_LEFT_X && clampedX <= MOUNTAIN_RIGHT_X && selected.every((u) => u.elevation === 'mountain')
      ? 'mountain'
      : 'valley');

  for (let i = 0; i < selected.length; i++) {
    const u = selected[i]!;
    const spread = ((i % 5) - 2) * 14;
    const minDest = destElev === 'mountain' ? MOUNTAIN_LEFT_X + 16 : 120;
    const maxDest = destElev === 'mountain' ? MOUNTAIN_RIGHT_X - 24 : state.worldWidth - 120;
    const dest = Math.max(minDest, Math.min(maxDest, clampedX + spread));
    u.orderX = dest;
    u.orderElevation = destElev;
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
    targetEnemyId ? '¡FUEGO CONCENTRADO!' : destElev === 'mountain' ? 'SUBIR A LA AGUJA' : 'AVANZAR',
    targetEnemyId ? PAL.bloodBright : faction === 'canterlot' ? PAL.goldPale : PAL.parchment,
    0.85,
    destElev,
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

  const clampedX = Math.max(180, Math.min(state.worldWidth - 180, targetX));

  if (abilityId === 'evacuation_bell') {
    state.bunker.alarmTimer = Math.max(state.bunker.alarmTimer, 18);
    applyMoraleDeltaNear(state, state.worldWidth * 0.5, state.worldWidth, 'healthy', 24);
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
        elevation: 'valley',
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
    emitSound(state, 'hysteria_shriek', state.infectedBase.x, 1.0);
    applyMoraleDeltaNear(state, state.worldWidth * 0.5, state.worldWidth, 'healthy', -8);
    for (const u of state.units) {
      if (u.faction === 'infected' && u.hp > 0 && (u.alerted || u.x < state.biomeDesiertoEnd + 80)) {
        u.alerted = true;
        u.frenzyTimer = Math.max(u.frenzyTimer, 5.2);
      }
    }
    pushChronicle(state, '☠ ¡GRITO DE HISTERIA! La horda del frente entra en frenesí.', 'horror');
  } else if (abilityId === 'burrow_eruption') {
    const eruptX = Math.max(state.biomeRefugioEnd + 60, clampedX);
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
  } else if (abilityId === 'gate_seal') {
    // CANTERLOT [Q]: Sello de la Puerta — fortifica Puerta Real, sana defensores y cauteriza asaltantes!
    const gateNode = state.buildNodes.find((n) => n.legacyKind === 'canterlot_gate');
    const gateX = gateNode?.x ?? 1945;
    emitSound(state, 'canterlot_chime', gateX, 1.0);
    if (gateNode) {
      const existingGate = gateNode.tower;
      if (existingGate) {
        existingGate.hp = Math.min(existingGate.maxHp, existingGate.hp + 280);
      } else {
        buildTowerOnNode(state, gateNode, 'canterlot_gate', true);
        if (gateNode.tower) {
          gateNode.tower.hp = Math.round(gateNode.tower.maxHp * 0.55);
        }
      }
    }
    spawnCombatVfx(state, {
      kind: 'howl_ring',
      x: gateX,
      y: 22,
      z: 0.45,
      elevation: 'mountain',
      facing: -1,
      life: 0.5,
      maxLife: 0.5,
      color: PAL.goldBright,
      radius: 150,
    });
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      if (u.faction === 'canterlot' && u.elevation === 'mountain') {
        u.hp = Math.min(u.maxHp, u.hp + 48);
        u.hasteTimer = Math.max(u.hasteTimer, 5.0);
      } else if (areFactionsHostile(state, 'canterlot', u.faction) && Math.abs(u.x - gateX) <= 155) {
        damageUnit(state, u, 65, 18, 0, 'canterlot', rng, undefined, { cauterize: true, isSplash: true });
      }
    }
    spawnFloatingText(state, gateX, 52, '⚜ SELLO REAL', PAL.goldPale, 1.4, 'mountain');
    pushChronicle(state, '⚜ ¡Sello de la Puerta activado! La entrada de la Aguja resplandece.', 'info');
  } else if (abilityId === 'relic_barrage') {
    // CANTERLOT [W]: Salva de Obeliscos — 4 lanzas solares desde la Aguja!
    emitSound(state, 'beam_purge', clampedX, 1.0);
    for (let k = -1.5; k <= 1.5; k += 1) {
      const bx = clampedX + k * 36;
      spawnProjectile(state, {
        faction: 'canterlot',
        kind: 'fire_bomb',
        x: bx - 18,
        y: 250 + Math.abs(k) * 24,
        z: 0.45,
        elevation: 'valley',
        vx: 20,
        vy: -190,
        gravity: 120,
        targetX: bx,
        targetY: 2,
        targetId: null,
        damage: 78,
        armorPen: 18,
        viralInflict: 0,
        splashRadius: 58,
        canHitAir: true,
        life: 1.8,
        maxLife: 1.8,
        color: PAL.goldBright,
        cauterize: true,
      });
    }
    pushChronicle(state, '⚜ ¡Salva de Obeliscos de Canterlot impacta el valle!', 'warn');
  } else if (abilityId === 'spire_deploy') {
    // CANTERLOT [E]: Despliegue de la Aguja — teletransporta hasta 3 élites al objetivo!
    let squad = state.units.filter((u) => u.faction === 'canterlot' && u.hp > 0 && u.selected);
    if (squad.length === 0) {
      squad = state.units
        .filter((u) => u.faction === 'canterlot' && u.hp > 0)
        .sort((a, b) => (a.elevation === 'mountain' ? -1 : 1) - (b.elevation === 'mountain' ? -1 : 1))
        .slice(0, 3);
    } else {
      squad = squad.slice(0, 3);
    }
    const toMountain =
      Boolean(state.canterlotBase) && clampedX >= MOUNTAIN_LEFT_X + 30 && clampedX <= MOUNTAIN_RIGHT_X - 30;
    const destElev: ElevationLayer = toMountain ? 'mountain' : 'valley';
    emitSound(state, 'canterlot_chime', clampedX, 1.0);
    for (let i = 0; i < squad.length; i++) {
      const u = squad[i]!;
      u.x = Math.max(140, Math.min(state.worldWidth - 140, clampedX + (i - 1) * 22));
      u.elevation = destElev;
      u.orderX = null;
      u.orderElevation = undefined;
      u.stance = 'hold';
      u.holdAnchorX = u.x;
      u.hasteTimer = Math.max(u.hasteTimer, 5.0);
      spawnCombatVfx(state, {
        kind: 'howl_ring',
        x: u.x,
        y: u.altitude + 14,
        z: u.z,
        elevation: destElev,
        facing: u.facing,
        life: 0.42,
        maxLife: 0.42,
        color: PAL.goldPale,
        radius: 36,
      });
    }
    spawnFloatingText(
      state,
      clampedX,
      44,
      toMountain ? '⚜ RETORNO A LA AGUJA' : '⚜ DESPLIEGUE REAL',
      PAL.goldPale,
      1.3,
      destElev,
    );
    pushChronicle(
      state,
      `⚜ Despliegue de la Aguja: ${squad.length} élites trasladados instantáneamente.`,
      'info',
    );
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
    case 'spire_commander':
      return {
        name: 'Juicio de la Aguja',
        shortName: 'JUICIO AGUJA',
        description: 'Nova áurea cauterizadora (165px, 88 daño), sana +65 HP y acelera a los élites.',
        cooldown: 22,
      };
    default:
      return null;
  }
}

export function getActiveFactionHero(
  state: WorldState,
  faction: PlayableFaction,
): CombatUnit | null {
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

  emitSound(state, faction === 'canterlot' ? 'canterlot_chime' : 'hero_skill', hero.x, 1.0);
  spawnFloatingText(
    state,
    hero.x,
    hero.altitude + 34,
    `✦ ${spec.name.toUpperCase()}`,
    faction === 'canterlot' ? PAL.goldPale : faction === 'healthy' ? PAL.tallowPale : PAL.bloodBright,
    1.5,
    hero.elevation,
  );

  if (hero.kind === 'hero_dawn') {
    let closestEnemy: CombatUnit | null = null;
    let bestD = 260;
    for (const e of state.units) {
      if (areFactionsHostile(state, 'healthy', e.faction) && e.hp > 0 && e.elevation === hero.elevation) {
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
      hero.x = Math.max(130, Math.min(state.worldWidth - 130, closestEnemy.x - dir * 20));
    }
    spawnCombatVfx(state, {
      kind: 'howl_ring',
      x: hero.x,
      y: 18,
      z: hero.z,
      elevation: hero.elevation,
      facing: hero.facing,
      life: 0.48,
      maxLife: 0.48,
      color: PAL.tallowPale,
      radius: 95,
    });
    if (hero.elevation === 'valley') addMyceliumAt(state, hero.x, -0.32, 95);
    applyMoraleDeltaNear(state, hero.x, 220, 'healthy', 24);
    for (const e of state.units) {
      if (
        areFactionsHostile(state, 'healthy', e.faction) &&
        e.hp > 0 &&
        e.elevation === hero.elevation &&
        Math.abs(e.x - hero.x) <= 95 &&
        e.altitude < 36
      ) {
        damageUnit(state, e, 62, 18, 0, 'healthy', rng, hero, { cauterize: true, isSplash: true });
      }
    }
    for (const c of state.corpses) {
      if (!c.incinerated && c.elevation === hero.elevation && Math.abs(c.x - hero.x) <= 95) {
        c.incinerated = true;
        c.burnedTimer = 2.2;
        state.stats.corpsesIncinerated += 1;
      }
    }
    pushChronicle(state, `⚔ ${UNIT_SPECS[hero.kind].name} ejecuta ¡Carga del Alba!`, 'info');
  } else if (hero.kind === 'hero_crown') {
    spawnCombatVfx(state, {
      kind: 'howl_ring',
      x: hero.x,
      y: 22,
      z: hero.z,
      elevation: hero.elevation,
      facing: hero.facing,
      life: 0.56,
      maxLife: 0.56,
      color: PAL.amberGlint,
      radius: 155,
    });
    if (hero.elevation === 'valley') addMyceliumAt(state, hero.x, -0.45, 155);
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
      if (areFactionsHostile(state, 'healthy', e.faction) && e.hp > 0 && Math.abs(e.x - hero.x) <= 140) {
        damageUnit(state, e, 52, 16, 0, 'healthy', rng, hero, { cauterize: true, isSplash: true });
      }
    }
    for (let i = 0; i < 18; i++) {
      spawnParticle(state, {
        x: hero.x + rng.range(-120, 120),
        y: rng.range(6, 28),
        z: rng.range(0.2, 0.8),
        elevation: hero.elevation,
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
  } else if (hero.kind === 'spire_commander') {
    // CANTERLOT APEX HERO [R]: Juicio de la Aguja!
    spawnCombatVfx(state, {
      kind: 'howl_ring',
      x: hero.x,
      y: 22,
      z: hero.z,
      elevation: hero.elevation,
      facing: hero.facing,
      life: 0.56,
      maxLife: 0.56,
      color: PAL.goldBright,
      radius: 165,
    });
    if (hero.elevation === 'valley') addMyceliumAt(state, hero.x, -0.5, 165);
    for (const ally of state.units) {
      if (ally.faction === 'canterlot' && ally.hp > 0 && Math.abs(ally.x - hero.x) <= 185) {
        ally.hp = Math.min(ally.maxHp, ally.hp + 65);
        ally.hasteTimer = Math.max(ally.hasteTimer, 6.0);
      }
    }
    for (const e of state.units) {
      if (areFactionsHostile(state, 'canterlot', e.faction) && e.hp > 0 && Math.abs(e.x - hero.x) <= 165) {
        damageUnit(state, e, 88, 22, 0, 'canterlot', rng, hero, { cauterize: true, isSplash: true });
      }
    }
    for (const c of state.corpses) {
      if (!c.incinerated && c.elevation === hero.elevation && Math.abs(c.x - hero.x) <= 165) {
        c.incinerated = true;
        c.burnedTimer = 2.0;
        state.stats.corpsesIncinerated += 1;
      }
    }
    for (let i = 0; i < 20; i++) {
      spawnParticle(state, {
        x: hero.x + rng.range(-130, 130),
        y: rng.range(6, 30),
        z: rng.range(0.2, 0.8),
        elevation: hero.elevation,
        vx: rng.range(-14, 14),
        vy: rng.range(34, 84),
        size: 2.5,
        color: rng.pick([PAL.goldPale, PAL.goldBright, PAL.royalCrimsonLight]),
        life: 0.72,
        maxLife: 0.72,
        gravity: -20,
        kind: 'spark',
      });
    }
    pushChronicle(state, `⚜ ${UNIT_SPECS[hero.kind].name} desata ¡Juicio de la Aguja!`, 'info');
  } else if (hero.kind === 'apex_moth') {
    let centerTargetX = hero.x - 110;
    let bestD = 320;
    for (const e of state.units) {
      if (areFactionsHostile(state, 'infected', e.faction) && e.hp > 0) {
        const d = Math.abs(e.x - hero.x);
        if (d < bestD) {
          bestD = d;
          centerTargetX = e.x;
        }
      }
    }
    for (let k = -1.5; k <= 1.5; k += 1) {
      const tx = Math.max(150, Math.min(state.worldWidth - 150, centerTargetX + k * 42));
      const dx = tx - hero.x;
      const dy = 6 - (hero.altitude + 10);
      const tFlight = 0.75 + Math.abs(k) * 0.08;
      spawnProjectile(state, {
        faction: 'infected',
        kind: 'spore_pod',
        x: hero.x,
        y: hero.altitude + 10,
        z: hero.z,
        elevation: hero.elevation,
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
      const spawnX = Math.max(150, Math.min(state.worldWidth - 150, hero.x + rng.range(-36, 36)));
      const brood = spawnUnit(state, 'erratic', spawnX, rng, {
        elevation: hero.elevation,
        alerted: true,
        stance: 'advance',
      });
      brood.hp = Math.round(brood.maxHp * 0.65);
      brood.frenzyTimer = 5.5;
    }
    pushChronicle(state, `☣ ${UNIT_SPECS[hero.kind].name} desata ¡Lluvia de Quistes!`, 'horror');
  } else if (hero.kind === 'apex_chimera') {
    spawnCombatVfx(state, {
      kind: 'howl_ring',
      x: hero.x,
      y: 22,
      z: hero.z,
      elevation: hero.elevation,
      facing: hero.facing,
      life: 0.52,
      maxLife: 0.52,
      color: PAL.bloodBright,
      radius: 125,
    });
    spawnGoreBurst(state, hero.x, 16, hero.z, 22, rng, true, hero.elevation);
    if (hero.elevation === 'valley') addMyceliumAt(state, hero.x, 0.32, 125);
    applyMoraleDeltaNear(state, hero.x, 220, 'healthy', -20);
    for (const e of state.units) {
      if (
        areFactionsHostile(state, 'infected', e.faction) &&
        e.hp > 0 &&
        e.elevation === hero.elevation &&
        Math.abs(e.x - hero.x) <= 125 &&
        e.altitude < 36
      ) {
        damageUnit(state, e, 92, 18, 18, 'infected', rng, hero, { isSplash: true });
      }
    }
    for (const node of state.buildNodes) {
      if (
        node.tower &&
        areFactionsHostile(state, 'infected', node.tower.faction) &&
        node.tower.elevation === hero.elevation &&
        Math.abs(node.x - hero.x) <= 135
      ) {
        damageTower(state, node.tower, 165, 20, rng);
      }
    }
    let healTotal = 55;
    for (const c of state.corpses) {
      if (!c.incinerated && c.elevation === hero.elevation && c.biomassRemaining > 0 && Math.abs(c.x - hero.x) <= 140) {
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
