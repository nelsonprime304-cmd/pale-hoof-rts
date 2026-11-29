import { DIFFICULTY_MODS, MOUNTAIN_LEFT_X, RAMP_FOOT_X, UNIT_SPECS } from '../core/constants';
import { areFactionsHostile, getFactionEconomy } from '../core/diplomacy';
import { SeededRng } from '../core/rng';
import { emitSound, pushChronicle, pushThreatAlert } from '../core/state';
import type {
  HealthyTowerKind,
  InfectedTowerKind,
  PlayableFaction,
  UnitKind,
  WorldState,
} from '../core/types';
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
 * featuring canonical Hero Savings Reservation (so all 10 heroes deploy reliably),
 * elevation-aware ability usage, and a responsive Infected Horde Wave Director.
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
      state.infectedEco.primary = Math.max(0, state.infectedEco.primary + deltaMult * 3.6 * dt);
      state.infectedEco.secondary = Math.max(0, state.infectedEco.secondary + deltaMult * 1.2 * dt);
    }

    updateInfectedWaveDirector(state, dt, rng);

    state.infectedAiTimer -= dt;
    if (state.infectedAiTimer <= 0) {
      // Horde AI thinks slightly faster so swarm production feels relentless
      state.infectedAiTimer = diff.aiDecisionInterval * rng.range(0.76, 1.05);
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

/**
 * Hero Savings Planner: returns an unlocked, unfielded hero the AI should either
 * train immediately OR hold funds for once economy passes ~45% of its cost.
 */
function pickHeroSavingGoal(
  state: WorldState,
  faction: PlayableFaction,
  candidates: ReadonlyArray<{ kind: UnitKind; minTime: number; minPhase: number }>,
): { kind: UnitKind; readyNow: boolean } | null {
  const eco = getFactionEconomy(state, faction);
  for (const c of candidates) {
    if (state.time < c.minTime || state.outbreakPhase < c.minPhase) continue;
    const alive = state.units.some((u) => u.faction === faction && u.kind === c.kind && u.hp > 0);
    if (alive) continue;
    if (canTrainUnit(state, faction, c.kind).ok) {
      return { kind: c.kind, readyNow: true };
    }
    const spec = UNIT_SPECS[c.kind];
    const hasPrimaryProgress = eco.primary >= spec.costPrimary * 0.45;
    const hasSecondaryProgress = spec.costSecondary <= 0 || eco.secondary >= spec.costSecondary * 0.42;
    if (hasPrimaryProgress && hasSecondaryProgress) {
      return { kind: c.kind, readyNow: false };
    }
  }
  return null;
}

function updateInfectedWaveDirector(state: WorldState, dt: number, rng: SeededRng): void {
  const nestEdgeX = state.biomeDesiertoEnd + 60;
  state.ambientWaveTimer -= dt;

  // Immediate Nest Defense Rally: if any hostile reaches El Nido's border, wake idle defenders!
  const invaderNearNest = state.units.some(
    (u) =>
      u.hp > 0 &&
      u.elevation === 'valley' &&
      areFactionsHostile(state, 'infected', u.faction) &&
      u.x >= state.biomeDesiertoEnd - 120,
  );
  if (invaderNearNest && state.time >= 32) {
    for (const u of state.units) {
      if (u.faction === 'infected' && u.hp > 0 && !u.alerted && u.x >= state.biomeDesiertoEnd - 40) {
        u.alerted = true;
        u.stance = 'advance';
        u.orderX = null;
        u.orderElevation = undefined;
      }
    }
  }

  if (!state.waveWarned && state.ambientWaveTimer <= 5.5 && state.ambientWaveTimer > 0) {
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
    const baseCooldown = state.isNight ? 16 : 23;
    state.ambientWaveTimer = baseCooldown * rng.range(0.88, 1.12);
    state.waveWarned = false;

    const nestUnits = state.units.filter(
      (u) => u.faction === 'infected' && u.hp > 0 && u.x > nestEdgeX,
    );
    const keepIdle = state.isNight ? 1 : 2;
    const erratics = nestUnits.filter((u) => u.kind === 'erratic');
    const reservedIds = new Set(erratics.slice(0, keepIdle).map((u) => u.id));

    const threeWayBonus = state.canterlotBase ? 4 : 1;
    const waveSize = Math.min(
      nestUnits.length,
      (state.isNight ? 9 : 6) + state.outbreakPhase * 2 + threeWayBonus,
    );
    const siegeMountain =
      Boolean(state.canterlotBase && state.canterlotBase.hp > 0) &&
      state.time >= 75 &&
      rng.chance(0.45);
    let dispatched = 0;
    let mountainRaiders = 0;
    for (const u of nestUnits) {
      if (dispatched >= waveSize) break;
      if (reservedIds.has(u.id)) continue;
      u.alerted = true;
      u.stance = 'advance';
      if (siegeMountain && mountainRaiders < 4 && u.kind !== 'spore_weaver') {
        u.orderX = 1985;
        u.orderElevation = 'mountain';
        mountainRaiders += 1;
      } else {
        u.orderX = null;
        u.orderElevation = undefined;
      }
      u.holdAnchorX = null;
      u.holdAnchorElevation = undefined;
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
      const medicNear = healthyUnits.some(
        (m) => m.kind === 'medic' && m.elevation === u.elevation && Math.abs(m.x - u.x) < 115,
      );
      if (!medicNear) {
        executeQuarantineSacrifice(state, u.id, rng);
        break;
      }
    }
  }

  // 2. Commander Abilities & Elevation-Aware Active Hero Signature Skill
  const threatInRefugio = hostileUnits.some(
    (u) => u.elevation === 'valley' && u.x < state.biomeRefugioEnd - 20,
  );
  if (threatInRefugio && canTriggerAbility(state, 'healthy', 'evacuation_bell').ok) {
    triggerAbility(state, 'healthy', 'evacuation_bell', 300, rng);
  }

  const healthyHero = getActiveFactionHero(state, 'healthy');
  if (healthyHero && canTriggerHeroSkill(state, 'healthy').ok) {
    const enemyNearHero = hostileUnits.some(
      (e) => e.elevation === healthyHero.elevation && Math.abs(e.x - healthyHero.x) <= 195,
    );
    if (enemyNearHero) {
      triggerHeroSkill(state, 'healthy', rng);
    }
  }

  const heroGoal = pickHeroSavingGoal(state, 'healthy', [
    { kind: 'hero_crown', minTime: 75, minPhase: 3 },
    { kind: 'hero_dawn', minTime: 55, minPhase: 2 },
    { kind: 'hero_applejack', minTime: 38, minPhase: 1 },
  ]);

  if (!heroGoal && canTriggerAbility(state, 'healthy', 'incendiary_purge').ok) {
    const clusterX = findBestClusterX(hostileUnits.filter((u) => u.elevation === 'valley'), 3, 130);
    if (clusterX !== null && clusterX < state.biomeDesiertoEnd + 80) {
      triggerAbility(state, 'healthy', 'incendiary_purge', clusterX, rng, 'valley');
    }
  }

  if (state.isNight && !heroGoal && canTriggerAbility(state, 'healthy', 'solar_flare').ok) {
    const frontline = healthyUnits.find((u) => u.state === 'fighting');
    if (frontline) {
      triggerAbility(state, 'healthy', 'solar_flare', frontline.x, rng, frontline.elevation);
    }
  }

  // 3. Build or upgrade strategic towers (hold funds if saving for an imminent canonical Hero!)
  const emptyHealthyNodes = state.buildNodes.filter(
    (n) =>
      !n.tower &&
      n.elevation === 'valley' &&
      !n.legacyKind &&
      n.x <= state.biomeDesiertoEnd - 250 &&
      canConstructTower(state, 'healthy', n.id, 'barricade').ok,
  );
  if (!heroGoal && emptyHealthyNodes.length > 0 && state.healthyEco.primary >= 100 && rng.chance(0.45)) {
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
  } else if (!heroGoal && state.healthyEco.primary >= 210 && state.healthyEco.secondary >= 85) {
    const upgradeable = state.buildNodes.find(
      (n) => n.tower && n.tower.faction === 'healthy' && n.tower.level === 1,
    );
    if (upgradeable) upgradeTower(state, 'healthy', upgradeable.id);
  }

  // 4. Balanced Army Recruitment with Hero Savings Reservation
  const count = (k: string) => healthyUnits.filter((u) => u.kind === k).length;
  const enemyAir = hostileUnits.filter((u) => UNIT_SPECS[u.kind].isFlying).length;

  let desired: Parameters<typeof trainUnit>[2] | null = null;
  if (heroGoal) {
    if (heroGoal.readyNow) {
      desired = heroGoal.kind;
    } else if (threatInRefugio && healthyUnits.length < 5 && canTrainUnit(state, 'healthy', 'guard').ok) {
      desired = 'guard';
    }
    // Otherwise hold spending 1-2 ticks so Applejack / Rainbow Dash / Zecora train cleanly!
  } else if (count('sapper') < 2 && state.veins.some((v) => !v.corrupted && v.amberRemaining > 30)) {
    desired = 'sapper';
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

  // 5. Coordinate offensive Desert expedition once force is built up (keep 2 guarding Sanctuary)
  const combatReady = healthyUnits.filter((u) => u.kind !== 'sapper');
  const attackThreshold = state.scenario === 'first_outbreak' ? 8 : 10;
  if (combatReady.length >= attackThreshold && state.time >= 36) {
    for (let i = 0; i < combatReady.length; i++) {
      const u = combatReady[i]!;
      if (u.stance === 'hold' && i >= 2) {
        u.stance = 'advance';
        u.orderX = null;
        u.orderElevation = undefined;
        u.holdAnchorX = null;
        u.holdAnchorElevation = undefined;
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

  // 1. Commander Abilities & Elevation-Aware Active Hero Signature Skill
  const infHero = getActiveFactionHero(state, 'infected');
  if (infHero && canTriggerHeroSkill(state, 'infected').ok) {
    const enemyNearHero = hostileUnits.some(
      (e) => e.elevation === infHero.elevation && Math.abs(e.x - infHero.x) <= 200,
    );
    if (enemyNearHero) {
      triggerHeroSkill(state, 'infected', rng);
    }
  }

  const heroGoal = pickHeroSavingGoal(state, 'infected', [
    { kind: 'apex_chimera', minTime: 76, minPhase: 3 },
    { kind: 'apex_moth', minTime: 58, minPhase: 2 },
    { kind: 'apex_pinkie', minTime: 44, minPhase: 1 },
  ]);

  if (
    !heroGoal &&
    activeFrontline.length >= 4 &&
    (state.isNight || activeFrontline.some((u) => u.state === 'fighting')) &&
    canTriggerAbility(state, 'infected', 'hysteria_shriek').ok
  ) {
    triggerAbility(state, 'infected', 'hysteria_shriek', state.biomeDesiertoEnd - 300, rng);
  }

  if (!heroGoal && canTriggerAbility(state, 'infected', 'burrow_eruption').ok) {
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

  if (!heroGoal && canTriggerAbility(state, 'infected', 'miasma_cloud').ok) {
    const fightingValley = hostileUnits.filter(
      (u) => u.elevation === 'valley' && u.x >= state.biomeRefugioEnd - 100,
    );
    const targetCluster = findBestClusterX(fightingValley, 3, 150);
    if (targetCluster !== null) {
      triggerAbility(state, 'infected', 'miasma_cloud', targetCluster, rng, 'valley');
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

  if (!heroGoal && emptyInfNodes.length > 0 && state.infectedEco.primary >= 100 && rng.chance(0.45)) {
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
  } else if (!heroGoal && state.infectedEco.primary >= 195 && state.infectedEco.secondary >= 80) {
    const upgradeable = state.buildNodes.find(
      (n) => n.tower && n.tower.faction === 'infected' && n.tower.level === 1,
    );
    if (upgradeable) upgradeTower(state, 'infected', upgradeable.id);
  }

  // 3. Asymmetric Horde Spawning with Hero Savings + Swarm Double-Spawn!
  const count = (k: string) => infectedUnits.filter((u) => u.kind === k).length;
  const uncorruptedVeins = state.veins.some((v) => !v.corrupted);
  const nestUnderAttack = hostileUnits.some(
    (u) => u.elevation === 'valley' && u.x >= state.biomeDesiertoEnd - 60,
  );

  let desired: Parameters<typeof trainUnit>[2] | null = null;
  if (heroGoal) {
    if (heroGoal.readyNow) {
      desired = heroGoal.kind;
    } else if (nestUnderAttack && infectedUnits.length < 6 && canTrainUnit(state, 'infected', 'erratic').ok) {
      desired = 'erratic';
    }
    // Hold spending briefly so Pinkie Pie / Fluttershy / Rarity actually emerge!
  } else if (count('spore_weaver') < 2 && uncorruptedVeins) {
    desired = 'spore_weaver';
  } else if (count('erratic') < 6) {
    desired = 'erratic';
  } else if (count('bloater') < 2 && canTrainUnit(state, 'infected', 'bloater').ok) {
    desired = 'bloater';
  } else if (state.outbreakPhase >= 2 && count('howler') < 2 && canTrainUnit(state, 'infected', 'howler').ok) {
    desired = 'howler';
  } else if (state.outbreakPhase >= 2 && count('ripper') < 4 && canTrainUnit(state, 'infected', 'ripper').ok) {
    desired = 'ripper';
  } else {
    desired = rng.pick(['erratic', 'winged_stalker', 'bloater', 'ripper', 'spore_weaver', 'howler']);
  }

  if (desired && canTrainUnit(state, 'infected', desired).ok) {
    trainUnit(state, 'infected', desired, rng);
    // True Swarm Tempo: when not saving for a hero and Biomass overflows, spawn a 2nd cheap minion!
    if (
      !heroGoal &&
      state.time >= 32 &&
      state.infectedEco.primary >= 75 &&
      canTrainUnit(state, 'infected', 'erratic').ok
    ) {
      trainUnit(state, 'infected', rng.chance(0.32) && canTrainUnit(state, 'infected', 'winged_stalker').ok ? 'winged_stalker' : 'erratic', rng);
    }
  }

  // Send 1 Spore Weaver calmly toward eastern Desert veins once opening grace passes (t >= 20s)
  if (state.time >= 20 && uncorruptedVeins) {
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
 * - Reserves 3 of its 9 elite cap slots specifically for Canonical Royal Heroes so Shining Armor,
 *   Cadance, Twilight Sparkle, and Princess Luna reliably descend from the Aguja!
 * - Sends surgical 2-3 elite strike squads down the single ramp to awaken Desert Relics,
 *   contest Caravans, and purge Infected pushes (only attacking Refugio if diplomacy turned 'hostile'!).
 */
function runCanterlotCommanderStep(state: WorldState, rng: SeededRng): void {
  const elites = state.units.filter((u) => u.faction === 'canterlot' && u.hp > 0);
  const hostiles = state.units.filter(
    (u) => u.hp > 0 && areFactionsHostile(state, 'canterlot', u.faction),
  );

  // 1. Restore fallen Mountain Legacy structures OR repair damaged ones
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

  const heroGoal = pickHeroSavingGoal(state, 'canterlot', [
    { kind: 'hero_shining', minTime: 34, minPhase: 1 },
    { kind: 'hero_cadance', minTime: 48, minPhase: 2 },
    { kind: 'hero_twilight', minTime: 56, minPhase: 2 },
    { kind: 'spire_commander', minTime: 64, minPhase: 2 },
  ]);

  // Overcharge legacy structures to Level II when vault overflows and not saving for a Royal Hero
  if (!heroGoal && state.canterlotEco.primary >= 320 && state.canterlotEco.secondary >= 110) {
    const upgradeable = state.buildNodes.find(
      (n) => n.tower && n.tower.faction === 'canterlot' && n.tower.level === 1,
    );
    if (upgradeable) upgradeTower(state, 'canterlot', upgradeable.id);
  }

  // 2. Royal Decrees & Elevation-Aware Active Hero [R] Skill
  const spireHero = getActiveFactionHero(state, 'canterlot');
  if (spireHero && canTriggerHeroSkill(state, 'canterlot').ok) {
    const enemyNear = hostiles.some(
      (e) => e.elevation === spireHero.elevation && Math.abs(e.x - spireHero.x) <= 185,
    );
    if (enemyNear) triggerHeroSkill(state, 'canterlot', rng);
  }

  const threatOnMountain = hostiles.some(
    (u) => u.elevation === 'mountain' || Math.abs(u.x - RAMP_FOOT_X) <= 75,
  );
  if (threatOnMountain && canTriggerAbility(state, 'canterlot', 'gate_seal').ok) {
    triggerAbility(state, 'canterlot', 'gate_seal', 1945, rng, 'mountain');
  }

  if (!heroGoal && canTriggerAbility(state, 'canterlot', 'relic_barrage').ok) {
    const valleyHostiles = hostiles.filter((u) => u.elevation === 'valley');
    const clusterX = findBestClusterX(valleyHostiles, 3, 130);
    if (clusterX !== null) {
      triggerAbility(state, 'canterlot', 'relic_barrage', clusterX, rng, 'valley');
    }
  }

  // 3. Elite & Canonical Royal Hero Recruitment (reserve 3 of 9 slots for Royal Heroes so cap never locks!)
  const count = (k: string) => elites.filter((u) => u.kind === k).length;
  const nonHeroElites = elites.filter((u) => !UNIT_SPECS[u.kind].isHero).length;
  const heroesAlive = elites.length - nonHeroElites;
  const reserveSlotsForHeroes = Math.max(0, 3 - heroesAlive);
  const regularPopLimit = Math.max(5, state.canterlotEco.populationCap - reserveSlotsForHeroes);

  let desired: Parameters<typeof trainUnit>[2] | null = null;
  if (heroGoal) {
    if (heroGoal.readyNow) {
      desired = heroGoal.kind;
    }
    // Wait for Gold/Aether so Royal Heroes actually recruit instead of locking 9/9 with regular elites!
  } else if (elites.length < regularPopLimit) {
    if (count('reliquary_keeper') < 1 && canTrainUnit(state, 'canterlot', 'reliquary_keeper').ok) {
      desired = 'reliquary_keeper';
    } else if (count('solar_halberdier') < 2 && canTrainUnit(state, 'canterlot', 'solar_halberdier').ok) {
      desired = 'solar_halberdier';
    } else if (count('vault_marksman') < 2 && canTrainUnit(state, 'canterlot', 'vault_marksman').ok) {
      desired = 'vault_marksman';
    } else if (count('royal_seraph') < 1 && canTrainUnit(state, 'canterlot', 'royal_seraph').ok) {
      desired = 'royal_seraph';
    } else if (
      state.outbreakPhase >= 2 &&
      count('marble_sentinel') < 1 &&
      canTrainUnit(state, 'canterlot', 'marble_sentinel').ok
    ) {
      desired = 'marble_sentinel';
    } else {
      desired = rng.pick(['solar_halberdier', 'vault_marksman', 'royal_seraph', 'marble_sentinel']);
    }
  }

  if (desired && canTrainUnit(state, 'canterlot', desired).ok) {
    trainUnit(state, 'canterlot', desired, rng);
  }

  // 4. Surgical Valley Sorties (always leave at least 2 defenders perched on the Mountain!)
  const summitElites = elites.filter((u) => u.elevation === 'mountain' && u.orderX === null);
  const valleyElites = elites.filter((u) => u.elevation === 'valley');
  if (state.time >= 26 && summitElites.length >= 4 && valleyElites.length < 3) {
    const dormantRelic = state.buildNodes.find((n) => n.isDesertRelic && !n.tower);
    let objectiveX: number | null = null;
    if (dormantRelic) {
      objectiveX = dormantRelic.x;
    } else if (state.caravan) {
      objectiveX = state.caravan.x;
    } else if (hostiles.length > 0) {
      const desertHostile = hostiles.find(
        (h) =>
          h.elevation === 'valley' &&
          h.x >= state.biomeRefugioEnd - 120 &&
          h.x <= state.biomeDesiertoEnd + 200,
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
        u.holdAnchorElevation = 'valley';
      }
    }
  } else if (state.time >= 135 && elites.length >= 6 && valleyElites.length >= 2) {
    // Mid/late-game: let valley vanguard push toward Infected Nest (or Refugio if hostile!)
    for (const u of valleyElites) {
      if (u.orderX === null && u.stance === 'hold') {
        u.stance = 'advance';
        u.holdAnchorX = null;
        u.holdAnchorElevation = undefined;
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
