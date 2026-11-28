import { DIFFICULTY_MODS, UNIT_SPECS } from '../core/constants';
import { SeededRng } from '../core/rng';
import type { HealthyTowerKind, InfectedTowerKind, WorldState } from '../core/types';
import {
  canConstructTower,
  canTrainUnit,
  canTriggerAbility,
  constructTower,
  trainUnit,
  triggerAbility,
  upgradeTower,
} from './commands';
import { executeQuarantineSacrifice } from './contagion';

/**
 * Full Strategic RTS AI Commanders for BOTH Healthy and Infected factions.
 * Enables Player vs AI (either faction) AND lively AI vs AI Spectator matches!
 */
export function updateCommanderAI(state: WorldState, dt: number, rng: SeededRng): void {
  const diff = DIFFICULTY_MODS[state.difficulty];

  // Small difficulty resource scaling for AI-controlled factions
  if (state.playerFaction !== 'healthy') {
    if (diff.aiResourceMult !== 1) {
      state.healthyEco.primary += Math.max(0, (diff.aiResourceMult - 1) * 3.5) * dt;
      state.healthyEco.secondary += Math.max(0, (diff.aiResourceMult - 1) * 1.4) * dt;
    }
    state.healthyAiTimer -= dt;
    if (state.healthyAiTimer <= 0) {
      state.healthyAiTimer = diff.aiDecisionInterval * rng.range(0.8, 1.2);
      runHealthyCommanderStep(state, rng);
    }
  }

  if (state.playerFaction !== 'infected') {
    if (diff.aiResourceMult !== 1) {
      state.infectedEco.primary += Math.max(0, (diff.aiResourceMult - 1) * 3.8) * dt;
      state.infectedEco.secondary += Math.max(0, (diff.aiResourceMult - 1) * 1.5) * dt;
    }
    state.infectedAiTimer -= dt;
    if (state.infectedAiTimer <= 0) {
      state.infectedAiTimer = diff.aiDecisionInterval * rng.range(0.75, 1.15);
      runInfectedCommanderStep(state, rng);
    }
  }
}

function runHealthyCommanderStep(state: WorldState, rng: SeededRng): void {
  const healthyUnits = state.units.filter((u) => u.faction === 'healthy' && u.hp > 0);
  const infectedUnits = state.units.filter((u) => u.faction === 'infected' && u.hp > 0);

  // 1. Emergency Quarantine Sacrifice if a unit is >86% viral inside the Sanctuary with no medic close
  for (const u of healthyUnits) {
    if (u.viralLoad >= 86 && u.x < 1050 && !UNIT_SPECS[u.kind].isHero) {
      const medicNear = healthyUnits.some((m) => m.kind === 'medic' && Math.abs(m.x - u.x) < 110);
      if (!medicNear) {
        executeQuarantineSacrifice(state, u.id, rng);
        break;
      }
    }
  }

  // 2. Commander Abilities
  const threatInRefugio = infectedUnits.some((u) => u.x < 1220);
  if (threatInRefugio && canTriggerAbility(state, 'healthy', 'evacuation_bell').ok) {
    triggerAbility(state, 'healthy', 'evacuation_bell', 300, rng);
  }

  // Incendiary purge on biggest infected cluster
  if (canTriggerAbility(state, 'healthy', 'incendiary_purge').ok) {
    const clusterX = findBestClusterX(infectedUnits, 3, 130);
    if (clusterX !== null && clusterX < 2500) {
      triggerAbility(state, 'healthy', 'incendiary_purge', clusterX, rng);
    }
  }

  // Solar flare during night fighting
  if (state.isNight && canTriggerAbility(state, 'healthy', 'solar_flare').ok) {
    const frontline = healthyUnits.find((u) => u.state === 'fighting');
    if (frontline) {
      triggerAbility(state, 'healthy', 'solar_flare', frontline.x, rng);
    }
  }

  // 3. Build or upgrade strategic towers
  const emptyHealthyNodes = state.buildNodes.filter(
    (n) => !n.tower && n.x <= 2100 && canConstructTower(state, 'healthy', n.id, 'barricade').ok,
  );
  if (emptyHealthyNodes.length > 0 && state.healthyEco.primary >= 95 && rng.chance(0.52)) {
    const node = emptyHealthyNodes[0]!;
    const existingKinds = state.buildNodes
      .filter((n) => n.tower?.faction === 'healthy')
      .map((n) => n.tower!.kind);

    let pickKind: HealthyTowerKind = 'watchtower';
    if (!existingKinds.includes('barricade') && node.x >= 900) pickKind = 'barricade';
    else if (!existingKinds.includes('medbay') && node.x >= 900) pickKind = 'medbay';
    else if (state.outbreakPhase >= 2 && !existingKinds.includes('pyre_beacon')) pickKind = 'pyre_beacon';
    else if (state.outbreakPhase >= 2 && !existingKinds.includes('siege_mortar') && state.healthyEco.secondary >= 95) {
      pickKind = 'siege_mortar';
    } else {
      pickKind = rng.pick(['watchtower', 'barricade', 'medbay']);
    }

    if (canConstructTower(state, 'healthy', node.id, pickKind).ok) {
      constructTower(state, 'healthy', node.id, pickKind);
    }
  } else if (state.healthyEco.primary >= 190 && state.healthyEco.secondary >= 70) {
    const upgradeable = state.buildNodes.find(
      (n) => n.tower && n.tower.faction === 'healthy' && n.tower.level === 1,
    );
    if (upgradeable) upgradeTower(state, 'healthy', upgradeable.id);
  }

  // 4. Balanced Army Recruitment
  const count = (k: string) => healthyUnits.filter((u) => u.kind === k).length;
  const enemyAir = infectedUnits.filter((u) => UNIT_SPECS[u.kind].isFlying).length;

  let desired: Parameters<typeof trainUnit>[2] | null = null;
  if (count('sapper') < 2 && state.veins.some((v) => !v.corrupted && v.amberRemaining > 30)) {
    desired = 'sapper';
  } else if (state.outbreakPhase >= 3 && canTrainUnit(state, 'healthy', 'hero_crown').ok) {
    desired = 'hero_crown';
  } else if (state.outbreakPhase >= 2 && canTrainUnit(state, 'healthy', 'hero_dawn').ok) {
    desired = 'hero_dawn';
  } else if (count('medic') < Math.max(1, Math.floor(healthyUnits.length / 5))) {
    desired = 'medic';
  } else if (enemyAir > count('pegasus_lancer') && canTrainUnit(state, 'healthy', 'pegasus_lancer').ok) {
    desired = 'pegasus_lancer';
  } else if (count('guard') < 3) {
    desired = 'guard';
  } else if (state.outbreakPhase >= 2 && count('purifier') < 2 && canTrainUnit(state, 'healthy', 'purifier').ok) {
    desired = 'purifier';
  } else {
    desired = rng.pick(['guard', 'crossbow', 'pegasus_lancer', 'purifier', 'medic']);
  }

  if (desired && canTrainUnit(state, 'healthy', desired).ok) {
    trainUnit(state, 'healthy', desired, rng);
  }

  // 5. Coordinate offensive wave push when army is strong (keep 1-2 guarding Sanctuary)
  const combatReady = healthyUnits.filter((u) => u.kind !== 'sapper');
  if (combatReady.length >= 6) {
    for (let i = 0; i < combatReady.length; i++) {
      const u = combatReady[i]!;
      if (u.stance === 'hold' && i >= 2) {
        u.stance = 'advance';
        u.orderX = null;
      }
    }
  }
}

function runInfectedCommanderStep(state: WorldState, rng: SeededRng): void {
  const infectedUnits = state.units.filter((u) => u.faction === 'infected' && u.hp > 0);
  const healthyUnits = state.units.filter((u) => u.faction === 'healthy' && u.hp > 0);

  // 1. Commander Abilities (especially aggressive during Night!)
  if (
    (state.isNight || infectedUnits.length >= 8) &&
    canTriggerAbility(state, 'infected', 'hysteria_shriek').ok
  ) {
    triggerAbility(state, 'infected', 'hysteria_shriek', 2400, rng);
  }

  if (canTriggerAbility(state, 'infected', 'burrow_eruption').ok) {
    const targetCluster = findBestClusterX(healthyUnits, 2, 140);
    if (targetCluster !== null) {
      triggerAbility(state, 'infected', 'burrow_eruption', Math.max(760, targetCluster - 35), rng);
    }
  }

  if (canTriggerAbility(state, 'infected', 'miasma_cloud').ok) {
    const targetCluster = findBestClusterX(healthyUnits, 3, 140);
    if (targetCluster !== null) {
      triggerAbility(state, 'infected', 'miasma_cloud', targetCluster, rng);
    }
  }

  // 2. Grow Organic Structures across Nest & Desert nodes
  const emptyInfNodes = state.buildNodes
    .filter((n) => !n.tower && n.x >= 1500 && canConstructTower(state, 'infected', n.id, 'bone_wall').ok)
    .reverse(); // Expand westward from Nest into Desert!

  if (emptyInfNodes.length > 0 && state.infectedEco.primary >= 95 && rng.chance(0.5)) {
    const node = emptyInfNodes[0]!;
    const existingKinds = state.buildNodes
      .filter((n) => n.tower?.faction === 'infected')
      .map((n) => n.tower!.kind);

    let pickKind: InfectedTowerKind = 'bile_cyst';
    if (!existingKinds.includes('brood_burrow')) pickKind = 'brood_burrow';
    else if (!existingKinds.includes('bone_wall')) pickKind = 'bone_wall';
    else if (state.outbreakPhase >= 2 && !existingKinds.includes('spore_stalk')) pickKind = 'spore_stalk';
    else if (state.outbreakPhase >= 2 && !existingKinds.includes('siege_hive') && state.infectedEco.secondary >= 92) {
      pickKind = 'siege_hive';
    } else {
      pickKind = rng.pick(['bile_cyst', 'bone_wall', 'brood_burrow']);
    }

    if (canConstructTower(state, 'infected', node.id, pickKind).ok) {
      constructTower(state, 'infected', node.id, pickKind);
    }
  } else if (state.infectedEco.primary >= 180 && state.infectedEco.secondary >= 70) {
    const upgradeable = state.buildNodes.find(
      (n) => n.tower && n.tower.faction === 'infected' && n.tower.level === 1,
    );
    if (upgradeable) upgradeTower(state, 'infected', upgradeable.id);
  }

  // 3. Asymmetric Horde Spawning
  const count = (k: string) => infectedUnits.filter((u) => u.kind === k).length;
  const uncorruptedVeins = state.veins.some((v) => !v.corrupted);

  let desired: Parameters<typeof trainUnit>[2] | null = null;
  if (count('spore_weaver') < 2 && uncorruptedVeins) {
    desired = 'spore_weaver';
  } else if (state.outbreakPhase >= 3 && canTrainUnit(state, 'infected', 'apex_chimera').ok) {
    desired = 'apex_chimera';
  } else if (state.outbreakPhase >= 2 && canTrainUnit(state, 'infected', 'apex_moth').ok) {
    desired = 'apex_moth';
  } else if (count('erratic') < 4) {
    desired = 'erratic';
  } else if (count('bloater') < 2 && canTrainUnit(state, 'infected', 'bloater').ok) {
    desired = 'bloater';
  } else if (state.outbreakPhase >= 2 && count('howler') < 2 && canTrainUnit(state, 'infected', 'howler').ok) {
    desired = 'howler';
  } else if (state.outbreakPhase >= 2 && count('ripper') < 3 && canTrainUnit(state, 'infected', 'ripper').ok) {
    desired = 'ripper';
  } else {
    desired = rng.pick(['erratic', 'winged_stalker', 'bloater', 'ripper', 'spore_weaver', 'howler']);
  }

  if (desired && canTrainUnit(state, 'infected', desired).ok) {
    trainUnit(state, 'infected', desired, rng);
  }

  // 4. Launch coordinated raids while leaving 2-3 idle Nest infected doing wall-bonking/clowning!
  const idleNest = infectedUnits.filter((u) => !u.alerted && u.x > 2550);
  const raidThreshold = state.isNight ? 3 : 6;
  if (idleNest.length > raidThreshold) {
    const toSend = idleNest.slice(0, idleNest.length - 3);
    for (const u of toSend) {
      u.alerted = true;
      u.stance = 'advance';
      u.orderX = null;
    }
  }
}

function findBestClusterX(
  units: readonly { x: number }[],
  minCount: number,
  radius: number,
): number | null {
  let bestCount = minCount - 1;
  let bestX: number | null = null;
  for (const a of units) {
    let c = 0;
    for (const b of units) {
      if (Math.abs(a.x - b.x) <= radius) c += 1;
    }
    if (c > bestCount) {
      bestCount = c;
      bestX = a.x;
    }
  }
  return bestX;
}
