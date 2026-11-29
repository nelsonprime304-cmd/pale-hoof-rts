import { DIFFICULTY_MODS, MOUNTAIN_LEFT_X, UNIT_SPECS } from '../core/constants';
import { areFactionsHostile } from '../core/diplomacy';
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
  repairTower,
  trainUnit,
  triggerAbility,
  triggerHeroSkill,
  upgradeTower,
} from './commands';
import { executeQuarantineSacrifice } from './contagion';

/**
 * Full Strategic RTS AI Commanders for Healthy, Infected, AND Canterlot (when 3-way map active),
 * plus an authentic Wave Director so battles have dramatic buildup, breathing room,
 * Desert clashes, and intense Night surges.
 */
export function updateCommanderAI(state: WorldState, dt: number, rng: SeededRng): void {
  const diff = DIFFICULTY_MODS[state.difficulty];

  if (state.playerFaction !== 'healthy' && state.healthyBase.hp > 0) {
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

  if (state.playerFaction !== 'infected' && state.infectedBase.hp > 0) {
    const deltaMult = diff.aiResourceMult - 1;
    if (deltaMult !== 0) {
      state.infectedEco.primary = Math.max(0, state.infectedEco.primary + deltaMult * 3.4 * dt);
      state.infectedEco.secondary = Math.max(0, state.infectedEco.secondary + deltaMult * 1.1 * dt);
    }

    updateInfectedWaveDirector(state, dt, rng);

    state.infectedAiTimer -= dt;
    if (state.infectedAiTimer <= 0) {
      state.infectedAiTimer = diff.aiDecisionInterval * rng.range(0.85, 1.2);
      runInfectedCommanderStep(state, rng);
    }
  }

  if (state.canterlotBase && state.canterlotBase.hp > 0 && state.playerFaction !== 'canterlot') {
    state.canterlotAiTimer -= dt;
    if (state.canterlotAiTimer <= 0) {
      state.canterlotAiTimer = diff.aiDecisionInterval * rng.range(0.9, 1.25);
      runCanterlotCommanderStep(state, rng);
    }
  }
}

function updateInfectedWaveDirector(state: WorldState, dt: number, rng: SeededRng): void {
  const nestEdgeX = state.biomeDesiertoEnd + 60;
  state.ambientWaveTimer -= dt;

  if (!state.waveWarned && state.ambientWaveTimer <= 6 && state.ambientWaveTimer > 0) {
    state.waveWarned = true;
    const readyCount = state.units.filter(
      (u) => u.faction === 'infected' && u.hp > 0 && u.x > nestEdgeX,
    ).length;
    if (readyCount >= 4) {
      pushThreatAlert(state, nestEdgeX + 180, 'OLEADA DEL NIDO', 'warn', 5.5);
      pushChronicle(
        state,
        '⚠ Los aullidos crecen en el Nido: una oleada infectada se prepara para cruzar el Desierto.',
        'warn',
      );
      emitSound(state, 'phase_shift', nestEdgeX + 180, 0.5);
    }
  }

  if (state.ambientWaveTimer <= 0) {
    const baseCooldown = state.isNight ? 22 : 31;
    state.ambientWaveTimer = baseCooldown * rng.range(0.88, 1.15);
    state.waveWarned = false;

    const nestUnits = state.units.filter(
      (u) => u.faction === 'infected' && u.hp > 0 && u.x > nestEdgeX,
    );
    const keepIdle = state.isNight ? 2 : 3;
    const erratics = nestUnits.filter((u) => u.kind === 'erratic');
    const reservedIds = new Set(erratics.slice(0, keepIdle).map((u) => u.id));

    const threeWayBonus = state.canterlotBase ? 3 : 0;
    const waveSize = Math.min(
      nestUnits.length,
      (state.isNight ? 7 : 5) + state.outbreakPhase + threeWayBonus,
    );
    const siegeMountain =
      Boolean(state.canterlotBase && state.canterlotBase.hp > 0) &&
      state.time >= 80 &&
      rng.chance(0.45);
    let dispatched = 0;
    let mountainRaiders = 0;
    for (const u of nestUnits) {
      if (dispatched >= waveSize) break;
      if (reservedIds.has(u.id)) continue;
      u.alerted = true;
      u.stance = 'advance';
      if (siegeMountain && mountainRaiders < 3 && u.kind !== 'spore_weaver') {
        u.orderX = 1985;
        u.orderElevation = 'mountain';
        mountainRaiders += 1;
      } else {
        u.orderX = null;
        u.orderElevation = undefined;
      }
      u.holdAnchorX = null;
      dispatched += 1;
    }
  }
}

function runHealthyCommanderStep(state: WorldState, rng: SeededRng): void {
  const healthyUnits = state.units.filter((u) => u.faction === 'healthy' && u.hp > 0);
  const hostileUnits = state.units.filter(
    (u) => u.hp > 0 && areFactionsHostile(state, 'healthy', u.faction),
  );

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
  const threatInRefugio = hostileUnits.some(
    (u) => u.elevation === 'valley' && u.x < state.biomeRefugioEnd - 20,
  );
  if (threatInRefugio && canTriggerAbility(state, 'healthy', 'evacuation_bell').ok) {
    triggerAbility(state, 'healthy', 'evacuation_bell', 300, rng);
  }

  const healthyHero = getActiveFactionHero(state, 'healthy');
  if (healthyHero && canTriggerHeroSkill(state, 'healthy').ok) {
    const enemyNearHero = hostileUnits.some((e) => Math.abs(e.x - healthyHero.x) <= 210);
    if (enemyNearHero) {
      triggerHeroSkill(state, 'healthy', rng);
    }
  }

  if (canTriggerAbility(state, 'healthy', 'incendiary_purge').ok) {
    const clusterX = findBestClusterX(hostileUnits.filter((u) => u.elevation === 'valley'), 3, 130);
    if (clusterX !== null && clusterX < state.biomeDesiertoEnd + 80) {
      triggerAbility(state, 'healthy', 'incendiary_purge', clusterX, rng);
    }
  }

  if (state.isNight && canTriggerAbility(state, 'healthy', 'solar_flare').ok) {
    const frontline = healthyUnits.find((u) => u.state === 'fighting');
    if (frontline) {
      triggerAbility(state, 'healthy', 'solar_flare', frontline.x, rng);
    }
  }

  // 3. Build or upgrade strategic towers (valley nodes only)
  const emptyHealthyNodes = state.buildNodes.filter(
    (n) =>
      !n.tower &&
      n.elevation === 'valley' &&
      !n.legacyKind &&
      n.x <= state.biomeDesiertoEnd - 250 &&
      canConstructTower(state, 'healthy', n.id, 'barricade').ok,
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
  const enemyAir = hostileUnits.filter((u) => UNIT_SPECS[u.kind].isFlying).length;

  let desired: Parameters<typeof trainUnit>[2] | null = null;
  if (count('sapper') < 2 && state.veins.some((v) => !v.corrupted && v.amberRemaining > 30)) {
    desired = 'sapper';
  } else if (state.outbreakPhase >= 3 && canTrainUnit(state, 'healthy', 'hero_crown').ok) {
    desired = 'hero_crown';
  } else if (state.outbreakPhase >= 2 && canTrainUnit(state, 'healthy', 'hero_dawn').ok) {
    desired = 'hero_dawn';
  } else if (state.time >= 42 && canTrainUnit(state, 'healthy', 'hero_applejack').ok) {
    desired = 'hero_applejack';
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
        u.orderElevation = undefined;
        u.holdAnchorX = null;
      }
    }
  }
}

function runInfectedCommanderStep(state: WorldState, rng: SeededRng): void {
  const infectedUnits = state.units.filter((u) => u.faction === 'infected' && u.hp > 0);
  const hostileUnits = state.units.filter(
    (u) => u.hp > 0 && areFactionsHostile(state, 'infected', u.faction),
  );
  const nestEdgeX = state.biomeDesiertoEnd + 80;
  const activeFrontline = infectedUnits.filter((u) => u.alerted && u.x < nestEdgeX);

  // 1. Commander Abilities & Active Hero Signature Skill
  const infHero = getActiveFactionHero(state, 'infected');
  if (infHero && canTriggerHeroSkill(state, 'infected').ok) {
    const enemyNearHero = hostileUnits.some((e) => Math.abs(e.x - infHero.x) <= 220);
    if (enemyNearHero) {
      triggerHeroSkill(state, 'infected', rng);
    }
  }

  if (
    activeFrontline.length >= 4 &&
    (state.isNight || activeFrontline.some((u) => u.state === 'fighting')) &&
    canTriggerAbility(state, 'infected', 'hysteria_shriek').ok
  ) {
    triggerAbility(state, 'infected', 'hysteria_shriek', state.biomeDesiertoEnd - 300, rng);
  }

  if (canTriggerAbility(state, 'infected', 'burrow_eruption').ok) {
    const desertHostiles = hostileUnits.filter(
      (u) => u.elevation === 'valley' && u.x >= state.biomeRefugioEnd - 80,
    );
    const targetCluster = findBestClusterX(desertHostiles, 2, 160);
    if (targetCluster !== null) {
      triggerAbility(state, 'infected', 'burrow_eruption', Math.max(state.biomeRefugioEnd + 80, targetCluster), rng);
    } else if (activeFrontline.length >= 3) {
      triggerAbility(state, 'infected', 'burrow_eruption', state.biomeRefugioEnd + 360, rng);
    }
  }

  if (canTriggerAbility(state, 'infected', 'miasma_cloud').ok) {
    const fightingValley = hostileUnits.filter(
      (u) => u.elevation === 'valley' && u.x >= state.biomeRefugioEnd - 100,
    );
    const targetCluster = findBestClusterX(fightingValley, 3, 150);
    if (targetCluster !== null) {
      triggerAbility(state, 'infected', 'miasma_cloud', targetCluster, rng);
    }
  }

  // 2. Grow Organic Structures across Nest & contested Desert valley nodes
  const emptyInfNodes = state.buildNodes
    .filter(
      (n) =>
        !n.tower &&
        n.elevation === 'valley' &&
        !n.legacyKind &&
        n.x >= state.biomeRefugioEnd + 340 &&
        canConstructTower(state, 'infected', n.id, 'bone_wall').ok,
    )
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
  } else if (state.time >= 48 && canTrainUnit(state, 'infected', 'apex_pinkie').ok) {
    desired = 'apex_pinkie';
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

  // Contest active Desert Supply Caravans with a small hunting pack
  if (state.caravan && state.time >= 45) {
    const cx = state.caravan.x;
    const alreadyContesting = infectedUnits.filter((u) => Math.abs(u.x - cx) < 260).length;
    if (alreadyContesting < 3) {
      let sent = 0;
      for (const u of infectedUnits) {
        if (sent >= 3) break;
        if (u.x > state.biomeDesiertoEnd - 60 && u.kind !== 'spore_weaver') {
          u.alerted = true;
          u.stance = 'advance';
          u.orderX = cx;
          u.orderElevation = 'valley';
          sent += 1;
        }
      }
    }
  }
}

/**
 * Strategic AI for the 3rd Faction — Los Remanentes de Canterlot:
 * - Strictly repairs, overcharges, and restores ONLY its inherited Mountain landmarks & buried Desert Relics.
 * - Maintains an ultra-high-quality 9-unit garrison atop La Aguja de Canterlot.
 * - Sends surgical 2-3 elite strike squads down the single ramp to awaken Desert Relics,
 *   contest Caravans, and purge Infected pushes (only attacking Refugio if diplomacy turned 'hostile'!).
 */
function runCanterlotCommanderStep(state: WorldState, rng: SeededRng): void {
  const elites = state.units.filter((u) => u.faction === 'canterlot' && u.hp > 0);
  const hostiles = state.units.filter(
    (u) => u.hp > 0 && areFactionsHostile(state, 'canterlot', u.faction),
  );

  // 1. Restore fallen Mountain Legacy structures OR repair damaged ones OR overcharge to Lv.II
  for (const node of state.buildNodes) {
    if (node.elevation === 'mountain' && node.legacyKind) {
      if (!node.tower && canConstructTower(state, 'canterlot', node.id, node.legacyKind).ok) {
        constructTower(state, 'canterlot', node.id, node.legacyKind);
        break;
      }
      if (node.tower && node.tower.hp < node.tower.maxHp * 0.65 && state.canterlotEco.primary >= 60) {
        repairTower(state, 'canterlot', node.id);
        break;
      }
    }
  }

  // Activate any buried Desert Obelisk Relic if one of our elites is already standing nearby!
  for (const node of state.buildNodes) {
    if (node.isDesertRelic && !node.tower && node.legacyKind === 'desert_obelisk') {
      if (canConstructTower(state, 'canterlot', node.id, 'desert_obelisk').ok) {
        constructTower(state, 'canterlot', node.id, 'desert_obelisk');
        break;
      }
    }
  }

  // Overcharge legacy structures to Level II when vault overflows
  if (state.canterlotEco.primary >= 290 && state.canterlotEco.secondary >= 95) {
    const upgradeable = state.buildNodes.find(
      (n) => n.tower && n.tower.faction === 'canterlot' && n.tower.level === 1,
    );
    if (upgradeable) upgradeTower(state, 'canterlot', upgradeable.id);
  }

  // 2. Royal Decrees & Active Hero [R] Skill
  const spireHero = getActiveFactionHero(state, 'canterlot');
  if (spireHero && canTriggerHeroSkill(state, 'canterlot').ok) {
    const enemyNear = hostiles.some((e) => Math.abs(e.x - spireHero.x) <= 180);
    if (enemyNear) triggerHeroSkill(state, 'canterlot', rng);
  }

  const threatOnMountain = hostiles.some(
    (u) => u.elevation === 'mountain' || (u.x >= MOUNTAIN_LEFT_X - 140 && u.x <= MOUNTAIN_LEFT_X + 60),
  );
  if (threatOnMountain && canTriggerAbility(state, 'canterlot', 'gate_seal').ok) {
    triggerAbility(state, 'canterlot', 'gate_seal', 1945, rng);
  }

  if (canTriggerAbility(state, 'canterlot', 'relic_barrage').ok) {
    const valleyHostiles = hostiles.filter((u) => u.elevation === 'valley');
    const clusterX = findBestClusterX(valleyHostiles, 3, 130);
    if (clusterX !== null) {
      triggerAbility(state, 'canterlot', 'relic_barrage', clusterX, rng);
    }
  }

  // 3. Elite & Canonical Royal Hero Recruitment (tiny cap = 9, extreme quality!)
  const count = (k: string) => elites.filter((u) => u.kind === k).length;
  let desired: Parameters<typeof trainUnit>[2] | null = null;
  if (state.outbreakPhase >= 2 && canTrainUnit(state, 'canterlot', 'spire_commander').ok) {
    desired = 'spire_commander';
  } else if (state.outbreakPhase >= 2 && canTrainUnit(state, 'canterlot', 'hero_twilight').ok) {
    desired = 'hero_twilight';
  } else if (state.outbreakPhase >= 2 && canTrainUnit(state, 'canterlot', 'hero_cadance').ok) {
    desired = 'hero_cadance';
  } else if (state.time >= 35 && canTrainUnit(state, 'canterlot', 'hero_shining').ok) {
    desired = 'hero_shining';
  } else if (count('reliquary_keeper') < 1 && canTrainUnit(state, 'canterlot', 'reliquary_keeper').ok) {
    desired = 'reliquary_keeper';
  } else if (count('solar_halberdier') < 2 && canTrainUnit(state, 'canterlot', 'solar_halberdier').ok) {
    desired = 'solar_halberdier';
  } else if (count('vault_marksman') < 2 && canTrainUnit(state, 'canterlot', 'vault_marksman').ok) {
    desired = 'vault_marksman';
  } else if (count('royal_seraph') < 1 && canTrainUnit(state, 'canterlot', 'royal_seraph').ok) {
    desired = 'royal_seraph';
  } else if (state.outbreakPhase >= 2 && count('marble_sentinel') < 1 && canTrainUnit(state, 'canterlot', 'marble_sentinel').ok) {
    desired = 'marble_sentinel';
  } else {
    desired = rng.pick(['solar_halberdier', 'vault_marksman', 'royal_seraph', 'marble_sentinel']);
  }

  if (desired && canTrainUnit(state, 'canterlot', desired).ok) {
    trainUnit(state, 'canterlot', desired, rng);
  }

  // 4. Surgical Valley Sorties (always leave at least 2 defenders perched on the Mountain!)
  const summitElites = elites.filter((u) => u.elevation === 'mountain' && u.orderX === null);
  const valleyElites = elites.filter((u) => u.elevation === 'valley');
  if (state.time >= 26 && summitElites.length >= 4 && valleyElites.length < 3) {
    // Pick objective priority: Dormant Desert Relic -> Active Caravan -> Infected frontline!
    const dormantRelic = state.buildNodes.find((n) => n.isDesertRelic && !n.tower);
    let objectiveX: number | null = null;
    if (dormantRelic) {
      objectiveX = dormantRelic.x;
    } else if (state.caravan) {
      objectiveX = state.caravan.x;
    } else if (hostiles.length > 0) {
      const desertHostile = hostiles.find(
        (h) => h.elevation === 'valley' && h.x >= state.biomeRefugioEnd - 120 && h.x <= state.biomeDesiertoEnd + 200,
      );
      objectiveX = desertHostile ? desertHostile.x : state.biomeDesiertoEnd - 220;
    }

    if (objectiveX !== null) {
      const sortie = summitElites.slice(0, 2);
      for (const u of sortie) {
        u.orderX = objectiveX;
        u.orderElevation = 'valley';
        u.stance = 'hold';
        u.holdAnchorX = objectiveX;
      }
    }
  } else if (state.time >= 135 && elites.length >= 7 && valleyElites.length >= 2) {
    // Mid/late-game: let valley vanguard push toward Infected Nest (or Refugio if hostile!)
    for (const u of valleyElites) {
      if (u.orderX === null && u.stance === 'hold') {
        u.stance = 'advance';
        u.holdAnchorX = null;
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
