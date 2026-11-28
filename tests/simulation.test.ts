import { describe, expect, it } from 'vitest';
import { BUNKER_X, getBiomeAt } from '../src/core/constants';
import { SeededRng } from '../src/core/rng';
import { createInitialWorldState, spawnUnit } from '../src/core/state';
import {
  constructTower,
  trainUnit,
  triggerAbility,
  upgradeTower,
} from '../src/sim/commands';
import { executeQuarantineSacrifice } from '../src/sim/contagion';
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
  it('initializes all 3 living biomes with civilians, desert veins/fauna, and idle nest infected', () => {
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

    // Verify idle nest infected begin in seemingly harmless wall-bonking / clowning states
    const bonking = state.units.filter((u) => u.state === 'wall_bonking');
    const clowning = state.units.filter((u) => u.state === 'clowning');
    expect(bonking.length).toBeGreaterThanOrEqual(2);
    expect(clowning.length).toBeGreaterThanOrEqual(1);
    expect(bonking[0]!.alerted).toBe(false);
  });

  it('triggers Sanctuary civilians to panic and flee into the Safe Bunker when Infected approach, then emerge when safe', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 101,
    });
    const rng = new SeededRng(state.seed);

    // Calm phase: civilians work and generate Supplies
    const startSupplies = state.healthyEco.primary;
    advanceSeconds(state, rng, 4);
    expect(state.healthyEco.primary).toBeGreaterThan(startSupplies + 15);
    expect(state.bunker.shelteredIds.length).toBe(0);

    // Breach Refugio perimeter with an Infected Ripper!
    const intruder = spawnUnit(state, 'ripper', 940, rng, { alerted: true, stance: 'hold' });
    advanceSeconds(state, rng, 1.5);

    const fleeingOrSheltered = state.civilians.filter(
      (c) => c.state === 'fleeing_to_bunker' || c.state === 'sheltered',
    );
    expect(fleeingOrSheltered.length).toBeGreaterThanOrEqual(8);

    // Let them reach the Safe Bunker
    advanceSeconds(state, rng, 14);
    expect(state.bunker.shelteredIds.length).toBeGreaterThanOrEqual(6);
    const shelteredCiv = state.civilians.find((c) => c.sheltered);
    expect(shelteredCiv?.x).toBe(BUNKER_X);

    // Eliminate intruder & verify civilians eventually emerge back into the Refugio!
    intruder.hp = 0;
    state.bunker.alarmTimer = 0;
    // Also ensure no other infected entered Refugio during test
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

    // Let bonker slam its head into the ruined stone wall a couple times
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

    // Now send a Healthy Guard right into the Nest near the bonker -> instant terrifying snap!
    spawnUnit(state, 'guard', bonker.x - 85, rng, { stance: 'advance' });
    advanceSeconds(state, rng, 1.0);
    expect(bonker.alerted).toBe(true);
    expect(bonker.state === 'moving' || bonker.state === 'fighting' || bonker.state === 'frenzy').toBe(true);
  });

  it('supports asymmetric Desert Vein mining (Healthy Amber) and Vein Corruption (Infected Spores & Mycelium)', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 303,
    });
    const rng = new SeededRng(state.seed);

    const vein0 = state.veins[0]!;
    const sapper = spawnUnit(state, 'sapper', vein0.x - 18, rng, { stance: 'harvest' });
    const startAmber = vein0.amberRemaining;
    advanceSeconds(state, rng, 4);
    expect(vein0.amberRemaining).toBeLessThan(startAmber);
    expect(sapper.carryOre).toBeGreaterThan(15);

    // Corrupt east vein with a Spore Weaver!
    const vein3 = state.veins[3]!;
    spawnUnit(state, 'spore_weaver', vein3.x + 15, rng, { alerted: true, stance: 'advance' });
    advanceSeconds(state, rng, 8);
    expect(vein3.corrupted).toBe(true);
    expect(state.stats.veinsCorrupted).toBeGreaterThanOrEqual(1);
  });

  it('simulates live Viral Load incubation into grotesque live Mutation AND supports Quarantine Sacrifice execution', () => {
    const state = createInitialWorldState({
      mode: 'healthy',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      seed: 404,
    });
    const rng = new SeededRng(state.seed);

    // Remove medics so contagion can progress cleanly
    for (const u of state.units) {
      if (u.kind === 'medic') u.hp = 0;
    }

    const victim1 = spawnUnit(state, 'guard', 1500, rng, { stance: 'hold' });
    const victim2 = spawnUnit(state, 'crossbow', 1200, rng, { stance: 'hold' });

    // Victim 1 reaches 95% viral load -> mutates live into hostile Infected!
    victim1.viralLoad = 95;
    advanceSeconds(state, rng, 5);
    expect(state.stats.liveMutations).toBeGreaterThanOrEqual(1);
    expect(state.units.some((u) => u.faction === 'infected' && u.name.includes('(Mutado)'))).toBe(true);

    // Victim 2 at 75% viral load -> player executes grim Quarantine Sacrifice!
    victim2.viralLoad = 75;
    const purged = executeQuarantineSacrifice(state, victim2.id, rng);
    expect(purged).toBe(true);
    expect(victim2.hp).toBe(0);
    expect(state.stats.quarantineExecutions).toBe(1);
  });

  it('allows asymmetric tower construction, upgrades, and Commander Abilities for both factions', () => {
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

    // Build & upgrade a Healthy Watchtower on empty Desert node
    const emptyNode = state.buildNodes.find((n) => !n.tower && n.x < 1700)!;
    expect(constructTower(state, 'healthy', emptyNode.id, 'watchtower')).toBe(true);
    expect(emptyNode.tower?.kind).toBe('watchtower');
    expect(upgradeTower(state, 'healthy', emptyNode.id)).toBe(true);
    expect(emptyNode.tower?.level).toBe(2);

    // Trigger Evacuation Bell & Incendiary Purge
    expect(triggerAbility(state, 'healthy', 'evacuation_bell', 300, rng)).toBe(true);
    expect(state.bunker.alarmTimer).toBeGreaterThan(0);
    expect(triggerAbility(state, 'healthy', 'incendiary_purge', 1800, rng)).toBe(true);
    expect(state.zoneEffects.some((z) => z.kind === 'incendiary_fire')).toBe(true);

    // Trigger Infected Hysteria Shriek & Burrow Eruption
    const prevInfCount = state.units.filter((u) => u.faction === 'infected').length;
    expect(triggerAbility(state, 'infected', 'burrow_eruption', 1900, rng)).toBe(true);
    expect(state.units.filter((u) => u.faction === 'infected').length).toBe(prevInfCount + 3);
    expect(triggerAbility(state, 'infected', 'hysteria_shriek', 2200, rng)).toBe(true);
    expect(state.units.filter((u) => u.faction === 'infected').every((u) => u.frenzyTimer > 0)).toBe(true);

    // Train Hero Apex unit
    expect(trainUnit(state, 'healthy', 'hero_dawn', rng)).toBe(true);
    expect(state.units.some((u) => u.kind === 'hero_dawn')).toBe(true);
  });

  it('runs a full 100-second AI vs AI Spectator match smoothly with combat, towers, day/night & zero NaN drift', () => {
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
    expect(state.stats.infectedSpawned).toBeGreaterThan(8);
    expect(state.stats.healthyLost + state.stats.infectedSlain).toBeGreaterThan(0);
    expect(state.stats.towersBuilt).toBeGreaterThanOrEqual(4);
    expect(state.time).toBeGreaterThan(99);
    for (const u of state.units) {
      expect(Number.isFinite(u.x)).toBe(true);
      expect(Number.isFinite(u.hp)).toBe(true);
    }
  });
});
