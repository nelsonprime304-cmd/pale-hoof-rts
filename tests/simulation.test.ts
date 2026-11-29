import { describe, expect, it } from 'vitest';
import {
  BIOME_REFUGIO_END,
  BUNKER_X,
  CANTERLOT_UNIT_ORDER,
  CANTERLOT_WORLD_WIDTH,
  HEALTHY_UNIT_ORDER,
  INFECTED_UNIT_ORDER,
  MOUNTAIN_BASE_X,
  MOUNTAIN_RIGHT_X,
  RAMP_FOOT_X,
  getBiomeAt,
} from '../src/core/constants';
import { areFactionsHostile } from '../src/core/diplomacy';
import { SeededRng } from '../src/core/rng';
import { createInitialWorldState, spawnUnit } from '../src/core/state';
import {
  canConstructTower,
  canTriggerCelestiaJudgment,
  changeCanterlotDiplomacy,
  constructTower,
  issueRightClickOrder,
  setSelectedStance,
  trainUnit,
  triggerAbility,
  triggerCelestiaJudgment,
  triggerHeroSkill,
  upgradeTower,
} from '../src/sim/commands';
import { damageUnit } from '../src/sim/combat';
import { executeQuarantineSacrifice } from '../src/sim/contagion';
import { CANONICAL_CAST } from '../src/sim/dialogue';
import { stepSimulation } from '../src/sim/simulation';

function advanceSeconds(
  state: ReturnType<typeof createInitialWorldState>,
  rng: SeededRng,
  seconds: number,
): void {
  const dt = 1 / 30;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    stepSimulation(state, dt, rng);
  }
}

describe('PALE HOOF: LAST QUARANTINE — Core RTS Simulation', () => {
  it('initializes all 3 living biomes with civilians, desert veins/fauna, and calm idle nest infected', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 42,
    });

    expect(getBiomeAt(state.healthyBase.x)).toBe('refugio');
    expect(getBiomeAt(state.veins[0]!.x)).toBe('desierto');
    expect(getBiomeAt(state.infectedBase.x)).toBe('nido');

    expect(state.civilians.length).toBe(12);
    expect(state.veins.length).toBe(4);
    expect(state.fauna.length).toBe(9);
    expect(state.buildNodes.length).toBe(8);

    // Verify opening cooldowns protect the player from second-2 burrow/hysteria ambush!
    expect(state.abilityCooldowns.burrow_eruption).toBeGreaterThanOrEqual(60);
    expect(state.abilityCooldowns.hysteria_shriek).toBeGreaterThanOrEqual(50);

    const bonking = state.units.filter((u) => u.state === 'wall_bonking');
    const clowning = state.units.filter((u) => u.state === 'clowning');
    expect(bonking.length).toBeGreaterThanOrEqual(2);
    expect(clowning.length).toBeGreaterThanOrEqual(1);
    expect(bonking[0]!.alerted).toBe(false);
  });

  it('guarantees a fair, peaceful opening 30 seconds in Refugio (no surprise infected teleporting in front of base!)', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 1234,
    });
    const rng = new SeededRng(state.seed);

    advanceSeconds(state, rng, 30);

    // Zero infected should have entered the Sanctuary during the first 30 seconds!
    const intruders = state.units.filter((u) => u.faction === 'infected' && u.x < BIOME_REFUGIO_END + 100);
    expect(intruders.length).toBe(0);
    // Civilians remain calm working and hauling crates!
    expect(state.bunker.shelteredIds.length).toBe(0);
    // Still in Phase I with breathing room to build towers & explore the Desert!
    expect(state.outbreakPhase).toBe(1);
  });

  it('triggers Sanctuary civilians to panic and flee into the Safe Bunker when Infected breach Refugio, then emerge when safe', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 101,
    });
    const rng = new SeededRng(state.seed);

    const startSupplies = state.healthyEco.primary;
    advanceSeconds(state, rng, 4);
    expect(state.healthyEco.primary).toBeGreaterThan(startSupplies + 20);
    expect(state.bunker.shelteredIds.length).toBe(0);

    // Breach Refugio perimeter with a durable Infected Ripper so the breach persists while civilians gallop to the Bunker
    const intruder = spawnUnit(state, 'ripper', 1020, rng, { alerted: true, stance: 'hold' });
    intruder.hp = 1200;
    intruder.maxHp = 1200;
    advanceSeconds(state, rng, 1.5);

    const fleeingOrSheltered = state.civilians.filter(
      (c) => c.state === 'fleeing_to_bunker' || c.state === 'sheltered',
    );
    expect(fleeingOrSheltered.length).toBeGreaterThanOrEqual(8);

    advanceSeconds(state, rng, 12);
    expect(state.bunker.shelteredIds.length).toBeGreaterThanOrEqual(6);
    const shelteredCiv = state.civilians.find((c) => c.sheltered);
    expect(shelteredCiv?.x).toBe(BUNKER_X);

    intruder.hp = 0;
    state.bunker.alarmTimer = 0;
    for (const u of state.units) {
      if (u.faction === 'infected' && u.x < 1400) u.hp = 0;
    }
    advanceSeconds(state, rng, 12);
    expect(state.bunker.shelteredIds.length).toBeLessThan(12);
  });

  it('runs seemingly harmless Infected wall-bonking in Nest and snaps instantly into lethal alerted predator when Healthy units approach', () => {
    const state = createInitialWorldState({
      mode: 'infected',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 202,
    });
    const rng = new SeededRng(state.seed);

    const bonker = state.units.find((u) => u.state === 'wall_bonking')!;
    expect(bonker).toBeDefined();
    expect(bonker.alerted).toBe(false);

    let sawBonkSound = false;
    for (let s = 0; s < 120; s++) {
      stepSimulation(state, 1 / 30, rng);
      if (state.soundQueue.some((ev) => ev.kind === 'wall_bonk')) {
        sawBonkSound = true;
      }
      state.soundQueue.length = 0;
    }
    expect(sawBonkSound).toBe(true);
    expect(bonker.alerted).toBe(false);

    spawnUnit(state, 'guard', bonker.x - 85, rng, { stance: 'advance' });
    advanceSeconds(state, rng, 1.0);
    expect(bonker.alerted).toBe(true);
    expect(bonker.state === 'moving' || bonker.state === 'fighting' || bonker.state === 'frenzy').toBe(true);
  });

  it('supports reversible Desert Vein mining, Vein Corruption, and Purifier Vein Cleansing', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 303,
    });
    const rng = new SeededRng(state.seed);

    const vein0 = state.veins[0]!;
    const sapper = spawnUnit(state, 'sapper', vein0.x - 18, rng, { stance: 'harvest' });
    // Clear nearby scorpion so sapper mines smoothly
    for (const f of state.fauna) f.hp = 0;

    const startAmber = vein0.amberRemaining;
    advanceSeconds(state, rng, 4);
    expect(vein0.amberRemaining).toBeLessThan(startAmber);
    expect(sapper.carryOre).toBeGreaterThan(15);

    // Corrupt east vein with a Spore Weaver!
    const vein3 = state.veins[3]!;
    const weaver = spawnUnit(state, 'spore_weaver', vein3.x + 15, rng, { alerted: true, stance: 'advance' });
    advanceSeconds(state, rng, 8);
    expect(vein3.corrupted).toBe(true);
    expect(state.stats.veinsCorrupted).toBeGreaterThanOrEqual(1);

    // Purify the corrupted vein back into Amber with a Healthy Purifier!
    weaver.hp = 0;
    spawnUnit(state, 'purifier', vein3.x - 45, rng, { stance: 'hold' });
    advanceSeconds(state, rng, 7);
    expect(vein3.corrupted).toBe(false);
  });

  it('simulates live Viral Load incubation into grotesque live Mutation AND supports Quarantine Sacrifice execution', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 404,
    });
    const rng = new SeededRng(state.seed);

    for (const u of state.units) {
      if (u.kind === 'medic') u.hp = 0;
    }

    const victim1 = spawnUnit(state, 'guard', 1500, rng, { stance: 'hold' });
    const victim2 = spawnUnit(state, 'crossbow', 1200, rng, { stance: 'hold' });

    victim1.viralLoad = 95;
    advanceSeconds(state, rng, 8);
    expect(state.stats.liveMutations).toBeGreaterThanOrEqual(1);
    expect(state.units.some((u) => u.faction === 'infected' && u.name.includes('(Mutado)'))).toBe(true);

    victim2.viralLoad = 75;
    const purged = executeQuarantineSacrifice(state, victim2.id, rng);
    expect(purged).toBe(true);
    expect(victim2.hp).toBe(0);
    expect(state.stats.quarantineExecutions).toBe(1);
  });

  it('telegraphs Burrow Eruption for 2.8s before emerging, enforces territorial limits, and supports towers/upgrades', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'blood_moon_siege',
      difficulty: 'cuarentena',
      seed: 505,
    });
    const rng = new SeededRng(state.seed);
    state.healthyEco.primary = 500;
    state.healthyEco.secondary = 250;
    state.infectedEco.primary = 500;
    state.infectedEco.secondary = 250;
    // Reset cooldowns explicitly for deterministic ability test
    for (const k of Object.keys(state.abilityCooldowns) as Array<keyof typeof state.abilityCooldowns>) {
      state.abilityCooldowns[k] = 0;
    }

    // Build & upgrade a Healthy Watchtower on a Desert node with allied troop presence
    const desertNode = state.buildNodes.find((n) => !n.tower && n.biome === 'desierto')!;
    spawnUnit(state, 'guard', desertNode.x - 40, rng, { stance: 'hold' });
    expect(constructTower(state, 'healthy', desertNode.id, 'watchtower')).toBe(true);
    expect(upgradeTower(state, 'healthy', desertNode.id)).toBe(true);
    expect(desertNode.tower?.level).toBe(2);

    // Burrow Eruption creates a 2.8s telegraph (zero instant pop-in!) and clamps outside Sanctuary!
    const prevInfCount = state.units.filter((u) => u.faction === 'infected').length;
    expect(triggerAbility(state, 'infected', 'burrow_eruption', 600, rng)).toBe(true);
    const telegraph = state.zoneEffects.find((z) => z.kind === 'burrow_telegraph');
    expect(telegraph).toBeDefined();
    expect(telegraph!.x).toBeGreaterThanOrEqual(BIOME_REFUGIO_END + 60);
    expect(state.units.filter((u) => u.faction === 'infected').length).toBe(prevInfCount);

    // After 3.2s telegraph completes -> 2 balanced units emerge & burrow_hole decal appears!
    advanceSeconds(state, rng, 3.2);
    expect(state.units.filter((u) => u.faction === 'infected').length).toBeGreaterThanOrEqual(prevInfCount + 2);
    expect(state.decals.some((d) => d.kind === 'burrow_hole')).toBe(true);

    expect(trainUnit(state, 'healthy', 'hero_dawn', rng)).toBe(true);
    expect(state.units.some((u) => u.kind === 'hero_dawn')).toBe(true);
  });

  it('runs a full 100-second AI vs AI Spectator match smoothly with rhythmic waves, corpses, and zero NaN drift', () => {
    const state = createInitialWorldState({
      mode: 'spectator',
      scenario: 'blood_moon_siege',
      difficulty: 'cuarentena',
      seed: 777,
    });
    const rng = new SeededRng(state.seed);

    advanceSeconds(state, rng, 100);

    expect(Number.isFinite(state.healthyBase.hp)).toBe(true);
    expect(Number.isFinite(state.infectedBase.hp)).toBe(true);
    expect(state.stats.healthyTrained).toBeGreaterThan(6);
    expect(state.stats.infectedSpawned).toBeGreaterThan(6);
    expect(state.stats.healthyLost + state.stats.infectedSlain).toBeGreaterThan(0);
    expect(state.time).toBeGreaterThan(99);
    for (const u of state.units) {
      expect(Number.isFinite(u.x)).toBe(true);
      expect(Number.isFinite(u.hp)).toBe(true);
    }
  });

  it('executes tactical orders as true RTS Attack-Move (units fight enemies along the route instead of passively marching past)', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 909,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];

    const guard = spawnUnit(state, 'guard', 1400, rng, { stance: 'hold' });
    const crossbow = spawnUnit(state, 'crossbow', 1360, rng, { stance: 'hold' });
    guard.selected = true;
    crossbow.selected = true;

    const enemy = spawnUnit(state, 'erratic', 1520, rng, { alerted: true, stance: 'hold' });

    // Issue tactical order past the enemy (x = 2000) -> squad must engage and kill the Errático along the way!
    issueRightClickOrder(state, 'healthy', 2000, null);
    advanceSeconds(state, rng, 5);

    expect(enemy.hp).toBeLessThanOrEqual(0);
    expect(guard.hp).toBeGreaterThan(100);
  });

  it('prevents rapid sprite spinning (facing oscillation) on units, civilians, and fauna, and keeps Desert wildlife independent', () => {
    const state = createInitialWorldState({
      mode: 'spectator',
      scenario: 'total_collapse',
      difficulty: 'cuarentena',
      seed: 1234,
    });
    const rng = new SeededRng(state.seed);

    // Track per-entity facing flips inside rolling 1-second windows over 45 seconds of heavy battle!
    const lastFacing = new Map<number, number>();
    const flipsInWindow = new Map<number, number>();
    let maxFlipsPerSec = 0;

    for (let sec = 0; sec < 45; sec++) {
      flipsInWindow.clear();
      for (let f = 0; f < 30; f++) {
        stepSimulation(state, 1 / 30, rng);
        for (const e of [...state.units, ...state.civilians, ...state.fauna]) {
          const prev = lastFacing.get(e.id);
          if (prev !== undefined && prev !== e.facing) {
            const count = (flipsInWindow.get(e.id) ?? 0) + 1;
            flipsInWindow.set(e.id, count);
            if (count > maxFlipsPerSec) maxFlipsPerSec = count;
          }
          lastFacing.set(e.id, e.facing);
        }
      }
    }

    // No unit, civilian, or animal should EVER rapidly spin/flip more than 4 times in 1 second!
    expect(maxFlipsPerSec).toBeLessThanOrEqual(4);

    // Every surviving Amber Scorpion stays strictly near its own home burrow (never chasing ponies across the Desert!)
    for (const scorp of state.fauna.filter((f) => f.kind === 'amber_scorpion')) {
      expect(Math.abs(scorp.x - scorp.homeX)).toBeLessThanOrEqual(80);
    }
  });

  it('promotes individual combat ponies through Veterancy Ranks (★ / ★★ / ★★★) on melee & ranged kills', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 1414,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];

    const champion = spawnUnit(state, 'guard', 1500, rng, { stance: 'hold' });
    const baseMaxHp = champion.maxHp;

    // Feed 12 weakened Erráticos so Healthy champion earns Rank 1 (3), Rank 2 (7), and Rank 3 (12)
    for (let k = 0; k < 12; k++) {
      const prey = spawnUnit(state, 'erratic', 1524, rng, { alerted: true, stance: 'hold' });
      prey.hp = 8;
      advanceSeconds(state, rng, 1.2);
    }

    expect(champion.kills).toBe(12);
    expect(champion.veteranRank).toBe(3);
    expect(champion.maxHp).toBeGreaterThanOrEqual(Math.round(baseMaxHp * 1.28));
    expect(state.chronicle.some((c) => c.text.includes('LEYENDA'))).toBe(true);
  });

  it('executes active Apex Hero Signature Skills ([R]) for Healthy & Infected heroes with cooldown enforcement', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'total_collapse',
      difficulty: 'cuarentena',
      seed: 1515,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];

    // 1. Healthy Hero: Arcanista de la Corona -> Edicto Solar purges viral load & heals allies
    const crown = spawnUnit(state, 'hero_crown', 1500, rng, { stance: 'hold' });
    const sickGuard = spawnUnit(state, 'guard', 1560, rng, { stance: 'hold' });
    sickGuard.viralLoad = 80;
    sickGuard.hp = 60;
    const foe = spawnUnit(state, 'erratic', 1580, rng, { alerted: true, stance: 'hold' });

    expect(triggerHeroSkill(state, 'healthy', rng)).toBe(true);
    expect(crown.heroSkillCooldown).toBeGreaterThanOrEqual(25);
    expect(sickGuard.viralLoad).toBeLessThanOrEqual(30);
    expect(sickGuard.hp).toBeGreaterThan(100);
    expect(foe.hp).toBeLessThan(foe.maxHp);
    // Cannot double-cast while on cooldown
    expect(triggerHeroSkill(state, 'healthy', rng)).toBe(false);

    // 2. Infected Hero: Coloso Quimérico -> Bramido del Abismo damages enemies & heals
    const chimera = spawnUnit(state, 'apex_chimera', 1620, rng, { alerted: true, stance: 'hold' });
    chimera.hp = 400;
    const prevGuardHp = sickGuard.hp;
    expect(triggerHeroSkill(state, 'infected', rng)).toBe(true);
    expect(chimera.heroSkillCooldown).toBeGreaterThanOrEqual(25);
    expect(sickGuard.hp).toBeLessThan(prevGuardHp);
    expect(chimera.hp).toBeGreaterThan(430);
  });

  it('spawns dynamic Desert Supply Caravans (capturable for resource bounty) and 2x Amber Vein Surges', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 1616,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];
    for (const f of state.fauna) f.hp = 0;

    // Trigger first Desert event -> Lost Supply Caravan
    state.desertEventTimer = 0.05;
    advanceSeconds(state, rng, 0.2);
    expect(state.caravan).not.toBeNull();

    const caravanX = state.caravan!.x;
    const prevSum = state.healthyEco.primary;
    const prevAmber = state.healthyEco.secondary;

    // Station 2 Healthy Guards on the Caravan to claim it in ~4 seconds
    spawnUnit(state, 'guard', caravanX - 18, rng, { stance: 'hold' });
    spawnUnit(state, 'guard', caravanX + 18, rng, { stance: 'hold' });
    advanceSeconds(state, rng, 5.0);

    expect(state.caravan).toBeNull();
    expect(state.stats.caravansCaptured).toBe(1);
    expect(state.healthyEco.primary).toBeGreaterThan(prevSum + 90);
    expect(state.healthyEco.secondary).toBeGreaterThan(prevAmber + 33);

    // Trigger second Desert event -> 2x Amber Vein Surge!
    state.desertEventTimer = 0.05;
    advanceSeconds(state, rng, 0.2);
    expect(state.amberSurgeVeinId).not.toBeNull();
    expect(state.amberSurgeTimer).toBeGreaterThan(20);
  });

  it('repopulates killed Amber Scorpions naturally via per-species Desert ecological quotas', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 1717,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];

    // Wipe out all Amber Scorpions while keeping Beetles & Vultures alive (the exact v0.1 bug scenario!)
    const initialBeetles = state.fauna.filter((f) => f.kind === 'ash_beetle').length;
    const initialVultures = state.fauna.filter((f) => f.kind === 'carrion_vulture').length;
    state.fauna = state.fauna.filter((f) => f.kind !== 'amber_scorpion');
    expect(state.fauna.filter((f) => f.kind === 'amber_scorpion').length).toBe(0);
    expect(initialBeetles + initialVultures).toBeGreaterThanOrEqual(6);

    // Advance 52 seconds -> ecological respawn timer naturally repopulates quiet desert scorpion burrows!
    advanceSeconds(state, rng, 52);
    const respawnedScorps = state.fauna.filter((f) => f.kind === 'amber_scorpion');
    expect(respawnedScorps.length).toBeGreaterThanOrEqual(2);
    for (const s of respawnedScorps) {
      expect(s.x).toBeGreaterThan(state.biomeRefugioEnd);
      expect(s.x).toBeLessThan(state.biomeDesiertoEnd);
    }
  });

  it('initializes the 3-way Peñón de Canterlot map (4400px) with elevated Day-0 legacy landmarks, 2 buried Desert Relics, and 9-cap elite roster', () => {
    const state = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 2020,
    });

    expect(state.mapPreset).toBe('canterlot_3way');
    expect(state.worldWidth).toBe(CANTERLOT_WORLD_WIDTH);
    expect(state.canterlotBase).not.toBeNull();
    expect(state.canterlotBase!.elevation).toBe('mountain');
    expect(state.canterlotEco.populationCap).toBe(9);
    expect(state.diplomacy.canterlotRefugioStance).toBe('neutral');

    const mountainNodes = state.buildNodes.filter((n) => n.elevation === 'mountain');
    expect(mountainNodes.length).toBe(3);
    expect(mountainNodes.every((n) => n.tower !== null && n.tower.faction === 'canterlot')).toBe(true);

    const desertRelics = state.buildNodes.filter((n) => n.isDesertRelic);
    expect(desertRelics.length).toBe(2);
    expect(desertRelics.every((n) => n.tower === null && n.legacyKind === 'desert_obelisk')).toBe(true);

    const elites = state.units.filter((u) => u.faction === 'canterlot');
    expect(elites.length).toBe(4);
    expect(elites.every((u) => u.elevation === 'mountain')).toBe(true);
  });

  it('enforces strict Canterlot Inherited Legacy Infrastructure (forbids arbitrary valley builds, allows Mountain restoration & Desert Relic awakening)', () => {
    const state = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 2121,
    });
    const rng = new SeededRng(state.seed);
    state.canterlotEco.primary = 800;
    state.canterlotEco.secondary = 300;
    state.healthyEco.primary = 800;
    state.healthyEco.secondary = 300;

    // 1. Canterlot CANNOT build on arbitrary valley nodes
    const regularValleyNode = state.buildNodes.find(
      (n) => n.elevation === 'valley' && !n.legacyKind && !n.tower,
    )!;
    expect(canConstructTower(state, 'canterlot', regularValleyNode.id, 'solar_obelisk').ok).toBe(false);
    expect(constructTower(state, 'canterlot', regularValleyNode.id, 'solar_obelisk')).toBe(false);

    // 2. Desert Relic CANNOT be awakened without a valley Canterlot unit within 240px
    const relicNode = state.buildNodes.find((n) => n.isDesertRelic)!;
    expect(canConstructTower(state, 'canterlot', relicNode.id, 'desert_obelisk').ok).toBe(false);

    // Healthy ALSO cannot build on Canterlot Desert Relics
    spawnUnit(state, 'guard', relicNode.x - 20, rng, { elevation: 'valley', stance: 'hold' });
    expect(canConstructTower(state, 'healthy', relicNode.id, 'watchtower').ok).toBe(false);

    // 3. Once a Canterlot elite descends near the Desert Relic, it CAN be awakened!
    spawnUnit(state, 'solar_halberdier', relicNode.x + 30, rng, { elevation: 'valley', stance: 'hold' });
    expect(constructTower(state, 'canterlot', relicNode.id, 'desert_obelisk')).toBe(true);
    expect(relicNode.tower?.kind).toBe('desert_obelisk');
    expect(state.stats.relicsAwakened).toBe(1);

    // 4. Destroyed Day-0 Mountain landmark CAN be restored ONLY to its original legacyKind!
    const gateNode = state.buildNodes.find((n) => n.legacyKind === 'canterlot_gate')!;
    gateNode.tower = null;
    expect(canConstructTower(state, 'canterlot', gateNode.id, 'solar_obelisk').ok).toBe(false);
    expect(constructTower(state, 'canterlot', gateNode.id, 'canterlot_gate')).toBe(true);
    expect(state.buildNodes.find((n) => n.id === gateNode.id)?.tower?.kind).toBe('canterlot_gate');
  });

  it('routes ground Canterlot elites down the single stone Mountain Ramp (RAMP_FOOT_X) while flyers cross directly', () => {
    const state = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 2222,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];

    const halberd = spawnUnit(state, 'solar_halberdier', 2080, rng, {
      elevation: 'mountain',
      stance: 'hold',
    });
    halberd.selected = true;

    // Order ground elite to valley east of mountain (x = 2650, valley): MUST route WEST to RAMP_FOOT_X (1760) first!
    issueRightClickOrder(state, 'canterlot', 2650, null, 'valley');
    advanceSeconds(state, rng, 2.0);
    expect(halberd.x).toBeLessThan(2050); // Heading west toward the single ramp!

    // Let it finish descending the ramp into the valley
    let transitionedNearRamp = false;
    for (let i = 0; i < 300; i++) {
      const prevElev = halberd.elevation;
      stepSimulation(state, 1 / 30, rng);
      if (prevElev === 'mountain' && halberd.elevation === 'valley') {
        expect(Math.abs(halberd.x - RAMP_FOOT_X)).toBeLessThanOrEqual(45);
        transitionedNearRamp = true;
        break;
      }
    }
    expect(transitionedNearRamp).toBe(true);
    expect(halberd.elevation).toBe('valley');
  });

  it('evolves Canterlot <-> Refugio diplomacy organically (Neutral -> Hostile on clash, Neutral -> Truce on purging Plague near Refugio) plus manual override', () => {
    // 1. Clash turns Neutral -> Hostile
    const stateA = createInitialWorldState({
      mode: 'spectator',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 2323,
    });
    const rngA = new SeededRng(stateA.seed);
    expect(stateA.diplomacy.canterlotRefugioStance).toBe('neutral');
    expect(areFactionsHostile(stateA, 'healthy', 'canterlot')).toBe(false);

    const elite = spawnUnit(stateA, 'solar_halberdier', 1650, rngA, { elevation: 'valley', stance: 'hold' });
    const guard = spawnUnit(stateA, 'guard', 1620, rngA, { elevation: 'valley', stance: 'hold' });
    // Repeated friendly fire/aggression drops trust past -30 -> Hostile!
    for (let i = 0; i < 3; i++) {
      damageUnit(stateA, elite, 20, 4, 0, 'healthy', rngA, guard);
    }
    expect(stateA.diplomacy.canterlotRefugioStance).toBe('hostile');
    expect(areFactionsHostile(stateA, 'healthy', 'canterlot')).toBe(true);

    // 2. Purging Infected near Refugio elevates Neutral -> Truce!
    const stateB = createInitialWorldState({
      mode: 'spectator',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 2424,
    });
    const rngB = new SeededRng(stateB.seed);
    const protector = spawnUnit(stateB, 'solar_halberdier', stateB.biomeRefugioEnd + 60, rngB, {
      elevation: 'valley',
      stance: 'hold',
    });
    for (let k = 0; k < 8; k++) {
      const pest = spawnUnit(stateB, 'erratic', stateB.biomeRefugioEnd + 85, rngB, {
        elevation: 'valley',
        alerted: true,
        stance: 'hold',
      });
      damageUnit(stateB, pest, 500, 20, 0, 'canterlot', rngB, protector);
    }
    expect(stateB.diplomacy.canterlotRefugioTrust).toBeGreaterThanOrEqual(45);
    expect(stateB.diplomacy.canterlotRefugioStance).toBe('truce');
    expect(areFactionsHostile(stateB, 'healthy', 'canterlot')).toBe(false);

    // 3. Manual player override toggles stance cleanly
    expect(changeCanterlotDiplomacy(stateB, 'hostile')).toBe(true);
    expect(stateB.diplomacy.canterlotRefugioStance).toBe('hostile');
    expect(areFactionsHostile(stateB, 'healthy', 'canterlot')).toBe(true);
  });

  it('runs a full 120-second 3-way Peñón de Canterlot Spectator match cleanly with all 3 factions active and zero NaN', () => {
    const state = createInitialWorldState({
      mode: 'spectator',
      scenario: 'blood_moon_siege',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 2525,
    });
    const rng = new SeededRng(state.seed);

    advanceSeconds(state, rng, 120);

    expect(Number.isFinite(state.healthyBase.hp)).toBe(true);
    expect(Number.isFinite(state.infectedBase.hp)).toBe(true);
    expect(Number.isFinite(state.canterlotBase!.hp)).toBe(true);
    expect(state.stats.healthyTrained).toBeGreaterThan(4);
    expect(state.stats.infectedSpawned).toBeGreaterThan(4);
    expect(state.stats.canterlotTrained).toBeGreaterThanOrEqual(1);
    const canterlotPop = state.units.filter((u) => u.faction === 'canterlot' && u.hp > 0).length;
    expect(canterlotPop).toBeLessThanOrEqual(state.canterlotEco.populationCap);
    for (const u of state.units) {
      expect(Number.isFinite(u.x)).toBe(true);
      expect(Number.isFinite(u.hp)).toBe(true);
    }
  });

  it('v0.3: provides symmetrical 9-unit decks across all 3 factions and 11 canonical cast entries with bespoke hero [R] skills & passives', () => {
    expect(HEALTHY_UNIT_ORDER.length).toBe(9);
    expect(INFECTED_UNIT_ORDER.length).toBe(9);
    expect(CANTERLOT_UNIT_ORDER.length).toBe(9);
    expect(CANONICAL_CAST.length).toBe(11);

    const state = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'total_collapse',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3030,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];
    state.outbreakPhase = 4;
    state.healthyEco.primary = 2000;
    state.healthyEco.secondary = 800;
    state.infectedEco.primary = 2000;
    state.infectedEco.secondary = 800;
    state.canterlotEco.primary = 2000;
    state.canterlotEco.secondary = 800;

    // Train & test Applejack [R] Coz del Huerto
    const aj = spawnUnit(state, 'hero_applejack', 1500, rng, { stance: 'hold' });
    aj.selected = true;
    const targetInf = spawnUnit(state, 'ripper', 1560, rng, { alerted: true, stance: 'hold' });
    const prevRipperHp = targetInf.hp;
    expect(triggerHeroSkill(state, 'healthy', rng)).toBe(true);
    expect(aj.heroSkillCooldown).toBeGreaterThanOrEqual(20);
    expect(targetInf.hp).toBeLessThan(prevRipperHp);

    // Test Pinkie Pie [R] Fiesta de Sangre
    const pinkie = spawnUnit(state, 'apex_pinkie', 1620, rng, { alerted: true, stance: 'hold' });
    pinkie.selected = true;
    const prevAjHp = aj.hp;
    expect(triggerHeroSkill(state, 'infected', rng)).toBe(true);
    expect(pinkie.heroSkillCooldown).toBeGreaterThanOrEqual(20);
    expect(pinkie.frenzyTimer).toBeGreaterThan(2);
    expect(aj.hp).toBeLessThan(prevAjHp);

    // Test Shining Armor [R] Égida de Canterlot (shield + haste)
    const shining = spawnUnit(state, 'hero_shining', 1520, rng, { elevation: 'valley', stance: 'hold' });
    shining.selected = true;
    expect(triggerHeroSkill(state, 'canterlot', rng)).toBe(true);
    expect(shining.hasteTimer).toBeGreaterThan(2);
    expect(shining.heroSkillCooldown).toBeGreaterThanOrEqual(20);
    shining.selected = false;

    // Test Princess Cadance [R] Cántico del Relicario (heals Refugio ally & boosts diplomacy trust!)
    const cadance = spawnUnit(state, 'hero_cadance', 1510, rng, { elevation: 'valley', stance: 'hold' });
    cadance.selected = true;
    aj.hp = 120;
    aj.viralLoad = 70;
    const prevTrust = state.diplomacy.canterlotRefugioTrust;
    expect(triggerHeroSkill(state, 'canterlot', rng)).toBe(true);
    expect(aj.hp).toBeGreaterThan(180);
    expect(aj.viralLoad).toBeLessThan(40);
    expect(state.diplomacy.canterlotRefugioTrust).toBeGreaterThan(prevTrust);
    cadance.selected = false;

    // Test Twilight Sparkle [R] Purga de la Archivista (cleanses corrupted vein & purges viral load!)
    const vein = state.veins[0]!;
    vein.corrupted = true;
    const twilight = spawnUnit(state, 'hero_twilight', vein.x - 40, rng, { elevation: 'valley', stance: 'hold' });
    twilight.selected = true;
    expect(triggerHeroSkill(state, 'canterlot', rng)).toBe(true);
    expect(vein.corrupted).toBe(false);
    expect(twilight.heroSkillCooldown).toBeGreaterThanOrEqual(20);
  });

  it('v0.3: triggers reactive ex-friend battlefield dialogues, diplomacy-dependent branches, and fallen hero last words', () => {
    // 1. Applejack vs Fluttershy tragic 2-beat encounter
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3131,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];
    state.dialogueCooldown = 0;
    state.dialogueScanTimer = 0;

    const aj = spawnUnit(state, 'hero_applejack', 1500, rng, { stance: 'hold' });
    spawnUnit(state, 'apex_moth', 1600, rng, { alerted: true, stance: 'hold' });
    advanceSeconds(state, rng, 0.5);

    expect(state.activeDialogue).not.toBeNull();
    expect(state.activeDialogue!.speakerId).toBe('applejack');
    expect(state.activeDialogue!.listenerId).toBe('fluttershy');
    expect(state.dialogueQueue.length).toBe(1);
    expect(state.dialogueQueue[0]!.speakerId).toBe('fluttershy');

    // 2. Twilight <-> Applejack Peaceful vs Hostile diplomacy branch
    const statePeace = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3132,
    });
    const rngP = new SeededRng(statePeace.seed);
    statePeace.units = [];
    statePeace.dialogueCooldown = 0;
    statePeace.dialogueScanTimer = 0;
    spawnUnit(statePeace, 'hero_twilight', 1500, rngP, { elevation: 'valley', stance: 'hold' });
    spawnUnit(statePeace, 'hero_applejack', 1560, rngP, { elevation: 'valley', stance: 'hold' });
    advanceSeconds(statePeace, rngP, 0.5);
    expect(statePeace.triggeredDialogues).toContain('enc_twi_aj_peace');

    const stateWar = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3133,
    });
    const rngW = new SeededRng(stateWar.seed);
    stateWar.units = [];
    stateWar.dialogueCooldown = 0;
    stateWar.dialogueScanTimer = 0;
    changeCanterlotDiplomacy(stateWar, 'hostile');
    spawnUnit(stateWar, 'hero_twilight', 1500, rngW, { elevation: 'valley', stance: 'hold' });
    spawnUnit(stateWar, 'hero_applejack', 1560, rngW, { elevation: 'valley', stance: 'hold' });
    advanceSeconds(stateWar, rngW, 0.5);
    expect(stateWar.triggeredDialogues).toContain('enc_twi_aj_hostile');

    // 3. Fallen hero tragic last words
    state.activeDialogue = null;
    state.dialogueQueue = [];
    damageUnit(state, aj, 9999, 50, 0, 'infected', rng);
    expect(state.triggeredDialogues).toContain('fall_hero_applejack');
    const getFallDlg = () => state.activeDialogue;
    expect(getFallDlg()?.speakerId).toBe('applejack');
  });

  it('v0.3: triggers Luna Nocturnal Events (Vigilia Lunar & Marea de Pesadilla) on nightfall and clears at dawn', () => {
    const state = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3232,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];

    // Advance just before dusk (dayTime 0.58 -> crosses darkness >= 0.55 on night #1 -> Vigilia Lunar!)
    state.dayTime = 0.58;
    state.isNight = false;
    advanceSeconds(state, rng, 3.0);
    expect(state.isNight).toBe(true);
    expect(state.lunarEvent).toBe('vigilia_lunar');
    expect(state.activeDialogue?.speakerId).toBe('luna');

    // Advance past dawn -> lunarEvent resets cleanly to 'none'
    state.dayTime = 0.05;
    advanceSeconds(state, rng, 1.0);
    expect(state.isNight).toBe(false);
    expect(state.lunarEvent).toBe('none');

    // Night #2 alternates to Marea de Pesadilla!
    state.dayTime = 0.58;
    advanceSeconds(state, rng, 3.0);
    expect(state.isNight).toBe(true);
    expect(state.lunarEvent).toBe('marea_pesadilla');
  });

  it('v0.3: unlocks Princess Celestia Solar Judgment in Phase IV / base crisis, sweeps valley burning mycelium & healing allies once per match', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3333,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];

    // Locked during peaceful Phase I
    expect(canTriggerCelestiaJudgment(state, 'healthy').ok).toBe(false);

    // Unlock via Phase IV
    state.outbreakPhase = 4;
    expect(canTriggerCelestiaJudgment(state, 'healthy').ok).toBe(true);

    // Plant Infected enemy, wounded sick Refugio ally, corrupted vein, and mycelium across beam path
    const inf = spawnUnit(state, 'ripper', 1900, rng, { alerted: true, stance: 'hold' });
    const ally = spawnUnit(state, 'guard', 1430, rng, { stance: 'hold' });
    ally.hp = 60;
    ally.viralLoad = 75;
    state.veins[0]!.corrupted = true;
    const prevInfHp = inf.hp;

    expect(triggerCelestiaJudgment(state, rng, 'healthy')).toBe(true);
    expect(state.celestiaEvent.active).toBe(true);
    expect(state.celestiaEvent.triggered).toBe(true);
    expect(state.stats.celestiaAwakened).toBe(true);
    expect(state.activeDialogue?.speakerId).toBe('celestia');

    // Cannot trigger a second time in the same match
    expect(canTriggerCelestiaJudgment(state, 'healthy').ok).toBe(false);
    expect(triggerCelestiaJudgment(state, rng, 'healthy')).toBe(false);

    // Let the 7.5s Solar Cathedral Pillar sweep across the valley
    advanceSeconds(state, rng, 8.0);
    expect(state.celestiaEvent.active).toBe(false);
    expect(inf.hp).toBeLessThan(prevInfHp);
    expect(ally.hp).toBeGreaterThan(100);
    expect(ally.viralLoad).toBeLessThan(40);
    expect(state.veins[0]!.corrupted).toBe(false);
  });

  it('v0.3.1: blocks valley ranged troops from sniping grounded Canterlot mountain units/towers/base through granite cliff', () => {
    const state = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3401,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];
    // Clear mountain obelisks so they don't shoot back during this directional cliff-snipe check
    for (const n of state.buildNodes) {
      if (n.elevation === 'mountain') n.tower = null;
    }

    // Place valley Spore Weaver directly underneath Canterlot Summit Base and a grounded Solar Halberdier
    const weaver = spawnUnit(state, 'spore_weaver', MOUNTAIN_BASE_X - 40, rng, {
      elevation: 'valley',
      alerted: true,
      stance: 'hold',
    });
    weaver.holdAnchorX = weaver.x;
    weaver.holdAnchorElevation = 'valley';

    const elite = spawnUnit(state, 'solar_halberdier', MOUNTAIN_BASE_X - 30, rng, {
      elevation: 'mountain',
      stance: 'hold',
    });
    elite.holdAnchorX = elite.x;
    elite.holdAnchorElevation = 'mountain';

    const initBaseHp = state.canterlotBase!.hp;
    const initEliteHp = elite.hp;

    advanceSeconds(state, rng, 5.0);

    // Valley weaver MUST NOT damage the grounded summit elite or the summit base through 66px of cliff rock!
    expect(elite.hp).toBe(initEliteHp);
    expect(state.canterlotBase!.hp).toBe(initBaseHp);
  });

  it('v0.3.1: clamps flying unit corpses dying beyond eastern cliff edge safely to valley (zero floating corpses)', () => {
    const state = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3402,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];
    state.corpses = [];

    // Spawn a flying Winged Stalker tagged 'mountain' past the eastern cliff drop-off
    const flyer = spawnUnit(state, 'winged_stalker', MOUNTAIN_RIGHT_X + 60, rng, {
      elevation: 'mountain',
      alerted: true,
      stance: 'hold',
    });
    damageUnit(state, flyer, 9999, 50, 0, 'canterlot', rng);

    expect(state.corpses.length).toBeGreaterThanOrEqual(1);
    for (const c of state.corpses) {
      expect(c.elevation).toBe('valley');
    }
  });

  it('v0.3.1: Celestia Solar Judgment respects diplomacy hostility and unlocks Twilight Sparkle responder dialogue', () => {
    const state = createInitialWorldState({
      mode: 'canterlot',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
      seed: 3403,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];
    state.outbreakPhase = 4;

    // Declare hostility between Canterlot & Refugio, deploy Twilight Sparkle (without Luna)
    changeCanterlotDiplomacy(state, 'hostile');
    spawnUnit(state, 'hero_twilight', 2100, rng, { elevation: 'mountain', stance: 'hold' });
    const hostileRefugio = spawnUnit(state, 'guard', 1430, rng, { elevation: 'valley', stance: 'hold' });
    hostileRefugio.hp = 60;
    hostileRefugio.viralLoad = 70;

    // Canterlot invokes Celestia Judgment -> Twilight Sparkle responds, and hostile Refugio troop is NOT healed!
    expect(triggerCelestiaJudgment(state, rng, 'canterlot')).toBe(true);
    expect(state.activeDialogue?.speakerId).toBe('celestia');
    expect(state.activeDialogue?.listenerId).toBe('twilight_sparkle');
    expect(state.dialogueQueue[0]?.speakerId).toBe('twilight_sparkle');

    advanceSeconds(state, rng, 8.0);
    expect(hostileRefugio.hp).toBeLessThanOrEqual(60);
    expect(hostileRefugio.viralLoad).toBeGreaterThanOrEqual(60);
  });

  it('v0.3.1: setSelectedStance("harvest") returns Sappers to auto-mining without altering soldiers', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 3404,
    });
    const rng = new SeededRng(state.seed);
    state.units = [];

    const sapper = spawnUnit(state, 'sapper', 600, rng, { stance: 'hold' });
    const guard = spawnUnit(state, 'guard', 620, rng, { stance: 'hold' });
    sapper.selected = true;
    sapper.orderX = 900;
    guard.selected = true;

    setSelectedStance(state, 'healthy', 'harvest');
    expect(sapper.stance).toBe('harvest');
    expect(sapper.orderX).toBeNull();
    expect(guard.stance).toBe('hold');
  });
});
