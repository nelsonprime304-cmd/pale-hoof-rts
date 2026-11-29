import { BIOME_REFUGIO_END, DIFFICULTY_MODS, UNIT_SPECS } from '../core/constants';
import { SeededRng } from '../core/rng';
import { emitSound, pushChronicle, pushThreatAlert } from '../core/state';
import type { HealthyTowerKind, InfectedTowerKind, WorldState } from '../core/types';
import {
  canConstructTower,
  canTrainUnit,
  canTriggerAbility,
  canTriggerHeroSkill,
  constructTower,
  getActiveFactionHero,
  trainUnit,
  triggerAbility,
  triggerHeroSkill,
  upgradeTower,
} from './commands';
import { executeQuarantineSacrifice } from './contagion';

/**
 * Full Strategic RTS AI Commanders for BOTH Healthy and Infected factions,
 * plus an authentic Wave Director so battles have dramatic buildup, breathing room,
 * Desert clashes, and intense Night surges (no nonstop second-1 spam!).
 */
export function updateCommanderAI(state: WorldState, dt: number, rng: SeededRng): void {
  const diff = DIFFICULTY_MODS[state.difficulty];

  // Fair bidirectional difficulty economy scaling (Supervivencia = 0.85x, Cuarentena = 1.05x, Pesadilla = 1.32x)
  if (state.playerFaction !== 'healthy') {
    const deltaMult = diff.aiResourceMult - 1;
    if (deltaMult !== 0) {
      state.healthyEco.primary = Math.max(0, state.healthyEco.primary + deltaMult * 3.2 * dt);
      state.healthyEco.secondary = Math.max(0, state.healthyEco.secondary + deltaMult * 1.1 * dt);
    }
    state.healthyAiTimer -= dt;
    if (state.healthyAiTimer <= 0) {
      state.healthyAiTimer = diff.aiDecisionInterval * rng.range(0.85, 1.2);
      runHealthyCommanderStep(state, rng);
    }
  }

  if (state.playerFaction !== 'infected') {
    const deltaMult = diff.aiResourceMult - 1;
    if (deltaMult !== 0) {
      state.infectedEco.primary = Math.max(0, state.infectedEco.primary + deltaMult * 3.4 * dt);
      state.infectedEco.secondary = Math.max(0, state.infectedEco.secondary + deltaMult * 1.1 * dt);
    }

    // Rhythmic Infected Wave Director (telegraphs 6s before launching cohesive packs!)
    updateInfectedWaveDirector(state, dt, rng);

    state.infectedAiTimer -= dt;
    if (state.infectedAiTimer <= 0) {
      state.infectedAiTimer = diff.aiDecisionInterval * rng.range(0.85, 1.2);
      runInfectedCommanderStep(state, rng);
    }
  }
}

function updateInfectedWaveDirector(state: WorldState, dt: number, rng: SeededRng): void {
  state.ambientWaveTimer -= dt;

  // 6-second warning telegraph before wave departs the Nest!
  if (!state.waveWarned && state.ambientWaveTimer <= 6 && state.ambientWaveTimer > 0) {
    state.waveWarned = true;
    const readyCount = state.units.filter(
      (u) => u.faction === 'infected' && u.hp > 0 && u.x > 2460,
    ).length;
    if (readyCount >= 4) {
      pushThreatAlert(state, 2650, 'OLEADA DEL NIDO', 'warn', 5.5);
      pushChronicle(
        state,
        '⚠ Los aullidos crecen en el Nido: una oleada infectada se prepara para cruzar el Desierto.',
        'warn',
      );
      emitSound(state, 'phase_shift', 2650, 0.5);
    }
  }

  if (state.ambientWaveTimer <= 0) {
    const baseCooldown = state.isNight ? 22 : 31;
    state.ambientWaveTimer = baseCooldown * rng.range(0.88, 1.15);
    state.waveWarned = false;

    const nestUnits = state.units.filter(
      (u) => u.faction === 'infected' && u.hp > 0 && u.x > 2460,
    );
    // Always leave 3 Erráticos peacefully wall-bonking/clowning in the Nest during daytime!
    const keepIdle = state.isNight ? 2 : 3;
    const erratics = nestUnits.filter((u) => u.kind === 'erratic');
    const reservedIds = new Set(erratics.slice(0, keepIdle).map((u) => u.id));

    const waveSize = Math.min(
      nestUnits.length,
      (state.isNight ? 7 : 5) + state.outbreakPhase,
    );
    let dispatched = 0;
    for (const u of nestUnits) {
      if (dispatched >= waveSize) break;
      if (reservedIds.has(u.id)) continue;
      u.alerted = true;
      u.stance = 'advance';
      u.orderX = null;
      u.holdAnchorX = null;
      dispatched += 1;
    }
  }
}

function runHealthyCommanderStep(state: WorldState, rng: SeededRng): void {
  const healthyUnits = state.units.filter((u) => u.faction === 'healthy' && u.hp > 0);
  const infectedUnits = state.units.filter((u) => u.faction === 'infected' && u.hp > 0);

  // 1. Emergency Quarantine Sacrifice if critically infected inside Sanctuary with no Medic close
  for (const u of healthyUnits) {
    if (u.viralLoad >= 86 && u.x < 1050 && !UNIT_SPECS[u.kind].isHero) {
      const medicNear = healthyUnits.some((m) => m.kind === 'medic' && Math.abs(m.x - u.x) < 115);
      if (!medicNear) {
        executeQuarantineSacrifice(state, u.id, rng);
        break;
      }
    }
  }

  // 2. Commander Abilities & Active Hero Signature Skill
  const threatInRefugio = infectedUnits.some((u) => u.x < BIOME_REFUGIO_END - 20);
  if (threatInRefugio && canTriggerAbility(state, 'healthy', 'evacuation_bell').ok) {
    triggerAbility(state, 'healthy', 'evacuation_bell', 300, rng);
  }

  const healthyHero = getActiveFactionHero(state, 'healthy');
  if (healthyHero && canTriggerHeroSkill(state, 'healthy').ok) {
    const enemyNearHero = infectedUnits.some((e) => Math.abs(e.x - healthyHero.x) <= 210);
    if (enemyNearHero) {
      triggerHeroSkill(state, 'healthy', rng);
    }
  }

  if (canTriggerAbility(state, 'healthy', 'incendiary_purge').ok) {
    const clusterX = findBestClusterX(infectedUnits, 3, 130);
    if (clusterX !== null && clusterX < 2500) {
      triggerAbility(state, 'healthy', 'incendiary_purge', clusterX, rng);
    }
  }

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
  if (emptyHealthyNodes.length > 0 && state.healthyEco.primary >= 100 && rng.chance(0.45)) {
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
  } else if (state.healthyEco.primary >= 200 && state.healthyEco.secondary >= 75) {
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

  // 5. Coordinate offensive Desert expedition when army is strong (keep 2 guarding Sanctuary)
  const combatReady = healthyUnits.filter((u) => u.kind !== 'sapper');
  const attackThreshold = state.scenario === 'first_outbreak' ? 6 : 8;
  if (combatReady.length >= attackThreshold && state.time >= 20) {
    for (let i = 0; i < combatReady.length; i++) {
      const u = combatReady[i]!;
      if (u.stance === 'hold' && i >= 2) {
        u.stance = 'advance';
        u.orderX = null;
        u.holdAnchorX = null;
      }
    }
  }
}

function runInfectedCommanderStep(state: WorldState, rng: SeededRng): void {
  const infectedUnits = state.units.filter((u) => u.faction === 'infected' && u.hp > 0);
  const healthyUnits = state.units.filter((u) => u.faction === 'healthy' && u.hp > 0);
  const activeFrontline = infectedUnits.filter((u) => u.alerted && u.x < 2520);

  // 1. Commander Abilities & Active Hero Signature Skill
  const infHero = getActiveFactionHero(state, 'infected');
  if (infHero && canTriggerHeroSkill(state, 'infected').ok) {
    const enemyNearHero = healthyUnits.some((e) => Math.abs(e.x - infHero.x) <= 220);
    if (enemyNearHero) {
      triggerHeroSkill(state, 'infected', rng);
    }
  }

  if (
    activeFrontline.length >= 4 &&
    (state.isNight || activeFrontline.some((u) => u.state === 'fighting')) &&
    canTriggerAbility(state, 'infected', 'hysteria_shriek').ok
  ) {
    triggerAbility(state, 'infected', 'hysteria_shriek', 2000, rng);
  }

  if (canTriggerAbility(state, 'infected', 'burrow_eruption').ok) {
    // Only erupt in the Neutral Desert / frontier (never telefragging Refugio!)
    const desertHealthy = healthyUnits.filter((u) => u.x >= BIOME_REFUGIO_END - 80);
    const targetCluster = findBestClusterX(desertHealthy, 2, 160);
    if (targetCluster !== null) {
      triggerAbility(state, 'infected', 'burrow_eruption', Math.max(1240, targetCluster), rng);
    } else if (activeFrontline.length >= 3) {
      triggerAbility(state, 'infected', 'burrow_eruption', 1480, rng);
    }
  }

  if (canTriggerAbility(state, 'infected', 'miasma_cloud').ok) {
    const fightingHealthy = healthyUnits.filter((u) => u.x >= 1060);
    const targetCluster = findBestClusterX(fightingHealthy, 3, 150);
    if (targetCluster !== null) {
      triggerAbility(state, 'infected', 'miasma_cloud', targetCluster, rng);
    }
  }

  // 2. Grow Organic Structures across Nest & contested Desert nodes
  const emptyInfNodes = state.buildNodes
    .filter((n) => !n.tower && n.x >= 1500 && canConstructTower(state, 'infected', n.id, 'bone_wall').ok)
    .reverse();

  if (emptyInfNodes.length > 0 && state.infectedEco.primary >= 100 && rng.chance(0.45)) {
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
  } else if (state.infectedEco.primary >= 190 && state.infectedEco.secondary >= 75) {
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
  } else if (count('erratic') < 5) {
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

  // Send 1 Spore Weaver calmly toward eastern Desert veins once opening grace passes (t >= 18s)
  if (state.time >= 18 && uncorruptedVeins) {
    const idleWeaver = infectedUnits.find((u) => u.kind === 'spore_weaver' && !u.alerted);
    if (idleWeaver) {
      idleWeaver.alerted = true;
      idleWeaver.stance = 'advance';
    }
  }

  // Contest active Desert Supply Caravans with a small hunting pack so Caravans trigger real skirmishes!
  if (state.caravan && state.time >= 45) {
    const cx = state.caravan.x;
    const alreadyContesting = infectedUnits.filter((u) => Math.abs(u.x - cx) < 260).length;
    if (alreadyContesting < 3) {
      let sent = 0;
      for (const u of infectedUnits) {
        if (sent >= 3) break;
        if (u.x > 2350 && u.kind !== 'spore_weaver') {
          u.alerted = true;
          u.stance = 'advance';
          u.orderX = cx;
          sent += 1;
        }
      }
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
