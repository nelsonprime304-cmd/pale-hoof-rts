import {
  AIR_CRUISE_ALT,
  BUILD_NODE_LAYOUT,
  BUNKER_X,
  DIFFICULTY_MODS,
  HEALTHY_BASE_X,
  HEALTHY_COAT_PRESETS,
  HEALTHY_NAMES,
  INFECTED_BASE_X,
  INFECTED_COAT_PRESETS,
  INFECTED_NAMES,
  MINERAL_VEIN_LAYOUT,
  MYCELIUM_SEGMENTS,
  MYCELIUM_SEG_WIDTH,
  NEST_BONK_WALL_XS,
  SCENARIO_CONFIGS,
  TOWER_SPECS,
  UNIT_SPECS,
} from './constants';
import { PAL } from './palette';
import { SeededRng } from './rng';
import type {
  AbilityId,
  BackgroundProp,
  BuildNode,
  CivilianPony,
  CombatUnit,
  DesertFauna,
  DifficultyId,
  GameMode,
  MineralVein,
  PlayableFaction,
  PonyTribe,
  ScenarioId,
  TowerKind,
  UnitKind,
  WorldState,
} from './types';

export function allocateId(state: WorldState): number {
  const id = state.nextEntityId;
  state.nextEntityId += 1;
  return id;
}

export function pushChronicle(
  state: WorldState,
  text: string,
  severity: 'info' | 'warn' | 'danger' | 'horror' = 'info',
): void {
  state.chronicle.unshift({
    id: allocateId(state),
    time: state.time,
    text,
    severity,
  });
  if (state.chronicle.length > 24) {
    state.chronicle.length = 24;
  }
}

export function emitSound(
  state: WorldState,
  kind: WorldState['soundQueue'][number]['kind'],
  x: number,
  volume = 1,
): void {
  if (state.soundQueue.length < 36) {
    state.soundQueue.push({ kind, x, volume });
  }
}

export function pushThreatAlert(
  state: WorldState,
  x: number,
  label: string,
  severity: 'warn' | 'horror' = 'horror',
  duration = 5.5,
): void {
  // Deduplicate nearby identical alert
  const existing = state.threatAlerts.find((a) => a.label === label && Math.abs(a.x - x) < 160);
  if (existing) {
    existing.life = Math.max(existing.life, duration);
    existing.x = x;
    return;
  }
  if (state.threatAlerts.length > 6) state.threatAlerts.shift();
  state.threatAlerts.push({
    id: allocateId(state),
    x,
    label,
    severity,
    life: duration,
    maxLife: duration,
  });
}

export function spawnUnit(
  state: WorldState,
  kind: UnitKind,
  x: number,
  rng: SeededRng,
  opts?: {
    z?: number;
    alerted?: boolean;
    stance?: CombatUnit['stance'];
    name?: string;
  },
): CombatUnit {
  const spec = UNIT_SPECS[kind];
  const preset =
    spec.faction === 'healthy'
      ? rng.pick(HEALTHY_COAT_PRESETS)
      : rng.pick(INFECTED_COAT_PRESETS);

  // Heroes get iconic tailored gothic palettes
  let coat: string = preset.coat;
  let dark: string = preset.dark;
  let mane: string = preset.mane;
  let eye: string = spec.faction === 'healthy' ? PAL.tallowPale : PAL.bloodBright;

  if (kind === 'hero_dawn') {
    coat = PAL.coatSlate;
    dark = PAL.coatSlateDark;
    mane = PAL.tallowMid;
    eye = PAL.parchment;
  } else if (kind === 'hero_crown') {
    coat = PAL.coatPlum;
    dark = PAL.coatPlumDark;
    mane = PAL.ironDark;
    eye = PAL.tallowBright;
  } else if (kind === 'apex_moth') {
    coat = PAL.infCoatSick;
    dark = PAL.infCoatSickDark;
    mane = PAL.bileLight;
    eye = PAL.sporePale;
  } else if (kind === 'apex_chimera') {
    coat = PAL.fleshDark;
    dark = PAL.bloodDry;
    mane = PAL.boneShadow;
    eye = PAL.bloodBright;
  }

  const name =
    opts?.name ??
    (spec.isHero
      ? spec.name
      : spec.faction === 'healthy'
        ? rng.pick(HEALTHY_NAMES)
        : rng.pick(INFECTED_NAMES));

  const z = opts?.z ?? rng.range(0.16, 0.86);
  const startInNestIdle = spec.faction === 'infected' && x > 2500 && !opts?.alerted;
  const stance = opts?.stance ?? (spec.canMine ? 'harvest' : 'advance');

  const unit: CombatUnit = {
    id: allocateId(state),
    name,
    kind,
    faction: spec.faction,
    tribe: spec.tribe,
    x,
    z,
    altitude: spec.isFlying ? AIR_CRUISE_ALT + rng.range(-8, 12) : 0,
    vx: 0,
    vz: 0,
    facing: spec.faction === 'healthy' ? 1 : -1,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    morale: spec.faction === 'healthy' ? 92 : 100,
    viralLoad: 0,
    mutationTimer: 0,
    state: startInNestIdle ? 'stumble_wander' : 'idle',
    stance,
    selected: false,
    orderX: null,
    orderTargetId: null,
    orderNodeId: null,
    attackTimer: rng.range(0, 0.3),
    animTime: rng.range(0, 8),
    animPhase: rng.range(0, Math.PI * 2),
    stateTimer: rng.range(1.2, 4.0),
    coughTimer: rng.range(1.5, 4.0),
    hitFlash: 0,
    frenzyTimer: 0,
    carryOre: 0,
    carryMax: 24,
    targetVeinId: null,
    bonkWallX: startInNestIdle ? rng.pick(NEST_BONK_WALL_XS) : null,
    bonkCooldown: rng.range(0.5, 2.5),
    coatColor: coat,
    coatDark: dark,
    maneColor: mane,
    eyeColor: eye,
    kills: 0,
    alerted: opts?.alerted ?? spec.faction === 'healthy',
    diveState: 'cruising',
    speechGlyph: null,
    speechTimer: 0,
    slowTimer: 0,
    holdAnchorX: stance === 'hold' ? x : null,
    lastAttackProgress: 0,
    facingLockTimer: 0,
    veteranRank: 0,
    heroSkillCooldown: 0,
  };

  state.units.push(unit);
  if (spec.faction === 'healthy') {
    state.stats.healthyTrained += 1;
  } else {
    state.stats.infectedSpawned += 1;
  }
  return unit;
}

export function buildTowerOnNode(
  state: WorldState,
  node: BuildNode,
  kind: TowerKind,
): boolean {
  if (node.tower) return false;
  const spec = TOWER_SPECS[kind];
  node.tower = {
    id: allocateId(state),
    nodeId: node.id,
    kind,
    faction: spec.faction,
    x: node.x,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    level: 1,
    attackTimer: 0.4,
    spawnTimer: spec.spawnInterval ? spec.spawnInterval * 0.6 : 0,
    auraTimer: 0,
    hitFlash: 0,
    animTime: 0,
  };
  state.stats.towersBuilt += 1;
  emitSound(state, spec.faction === 'healthy' ? 'build_wood' : 'build_flesh', node.x, 0.9);
  return true;
}

function createInitialProps(rng: SeededRng): BackgroundProp[] {
  const props: BackgroundProp[] = [
    // Refugio living village props
    { kind: 'sanctuary_house', x: 325, z: 0.1, variant: 0, shakeTimer: 0 },
    { kind: 'crate_stack', x: 385, z: 0.3, variant: 0, shakeTimer: 0 },
    { kind: 'campfire', x: 448, z: 0.35, variant: 0, shakeTimer: 0 },
    { kind: 'mess_table', x: 486, z: 0.32, variant: 0, shakeTimer: 0 },
    { kind: 'sanctuary_house', x: 635, z: 0.1, variant: 1, shakeTimer: 0 },
    { kind: 'crate_stack', x: 695, z: 0.34, variant: 1, shakeTimer: 0 },
    { kind: 'campfire', x: 758, z: 0.36, variant: 1, shakeTimer: 0 },
    { kind: 'mess_table', x: 805, z: 0.3, variant: 1, shakeTimer: 0 },
    { kind: 'lantern_post', x: 280, z: 0.25, variant: 0, shakeTimer: 0 },
    { kind: 'lantern_post', x: 580, z: 0.25, variant: 0, shakeTimer: 0 },
    { kind: 'lantern_post', x: 865, z: 0.25, variant: 0, shakeTimer: 0 },
    { kind: 'quarantine_sign', x: 1095, z: 0.28, variant: 0, shakeTimer: 0 },

    // Neutral Desert props
    { kind: 'desert_spire', x: 1245, z: 0.12, variant: 0, shakeTimer: 0 },
    { kind: 'ruined_wagon', x: 1515, z: 0.26, variant: 0, shakeTimer: 0 },
    { kind: 'desert_ribcage', x: 1620, z: 0.22, variant: 0, shakeTimer: 0 },
    { kind: 'desert_spire', x: 1855, z: 0.1, variant: 1, shakeTimer: 0 },
    { kind: 'desert_ribcage', x: 2125, z: 0.28, variant: 1, shakeTimer: 0 },
    { kind: 'ruined_wagon', x: 2365, z: 0.24, variant: 1, shakeTimer: 0 },

    // Infected Biome gothic ruins & walls (where idle infected bonk their heads!)
    { kind: 'flesh_arch', x: 2560, z: 0.16, variant: 0, shakeTimer: 0 },
    { kind: 'ruin_wall', x: NEST_BONK_WALL_XS[0], z: 0.24, variant: 0, shakeTimer: 0 },
    { kind: 'hanging_cocoon', x: 2845, z: 0.2, variant: 0, shakeTimer: 0 },
    { kind: 'ruin_wall', x: NEST_BONK_WALL_XS[1], z: 0.22, variant: 1, shakeTimer: 0 },
    { kind: 'bone_pile', x: 3015, z: 0.35, variant: 0, shakeTimer: 0 },
    { kind: 'flesh_arch', x: 3085, z: 0.14, variant: 1, shakeTimer: 0 },
    { kind: 'ruin_wall', x: NEST_BONK_WALL_XS[2], z: 0.25, variant: 0, shakeTimer: 0 },
    { kind: 'hanging_cocoon', x: 3200, z: 0.18, variant: 1, shakeTimer: 0 },
    { kind: 'ruin_wall', x: NEST_BONK_WALL_XS[3], z: 0.24, variant: 1, shakeTimer: 0 },
    { kind: 'bone_pile', x: 3315, z: 0.34, variant: 1, shakeTimer: 0 },
  ];

  // Add subtle jitter to variant seeds if desired
  for (const p of props) {
    if (rng.chance(0.01)) p.variant = p.variant ^ 1;
  }
  return props;
}

export function createInitialWorldState(options: {
  mode: GameMode;
  scenario: ScenarioId;
  difficulty: DifficultyId;
  seed?: number;
}): WorldState {
  const seed = options.seed ?? ((Date.now() & 0xffffff) ^ 0x51a7c3);
  const rng = new SeededRng(seed);
  const sc = SCENARIO_CONFIGS[options.scenario];
  const playerFaction: PlayableFaction | null =
    options.mode === 'spectator' ? null : options.mode;

  // Initialize mycelium coverage: thick in Infected biome (x >= 2460), zero in Refugio & Desert
  const myceliumGrid = new Array<number>(MYCELIUM_SEGMENTS).fill(0);
  for (let i = 0; i < MYCELIUM_SEGMENTS; i++) {
    const segCenter = (i + 0.5) * MYCELIUM_SEG_WIDTH;
    if (segCenter >= 2520) {
      myceliumGrid[i] = Math.min(1, 0.55 + (segCenter - 2520) / 900);
    } else if (segCenter >= 2420) {
      myceliumGrid[i] = 0.25;
    }
  }

  const buildNodes: BuildNode[] = BUILD_NODE_LAYOUT.map((n, idx) => ({
    id: idx + 1,
    x: n.x,
    biome: n.biome,
    label: n.label,
    tower: null,
  }));

  const veins: MineralVein[] = MINERAL_VEIN_LAYOUT.map((v, idx) => ({
    id: idx + 1,
    x: v.x,
    z: v.z,
    amberRemaining: v.amber,
    amberMax: v.amber,
    corrupted: false,
    corruptProgress: 0,
    sporeTickTimer: 0,
    pulsePhase: rng.range(0, Math.PI * 2),
  }));

  // Fair scenario-based opening ability cooldowns so the AI NEVER teleports/nukes your base at second 2!
  const isOutbreak = options.scenario === 'first_outbreak';
  const isSiege = options.scenario === 'blood_moon_siege';
  const abilityCooldowns: Record<AbilityId, number> = {
    evacuation_bell: 0,
    incendiary_purge: isOutbreak ? 32 : isSiege ? 16 : 8,
    solar_flare: isOutbreak ? 28 : isSiege ? 14 : 8,
    hysteria_shriek: isOutbreak ? 62 : isSiege ? 28 : 16,
    burrow_eruption: isOutbreak ? 75 : isSiege ? 32 : 18,
    miasma_cloud: isOutbreak ? 56 : isSiege ? 24 : 14,
  };

  const state: WorldState = {
    seed,
    mode: options.mode,
    playerFaction,
    scenario: options.scenario,
    difficulty: options.difficulty,
    time: 0,
    tick: 0,
    paused: false,
    tacticalPause: false,
    speed: 1,
    dayNumber: 1,
    dayTime: sc.startDayTime,
    isNight: sc.startDayTime >= 0.58 || sc.startDayTime < 0.06,
    darkness: 0,
    outbreakPhase: sc.startPhase,
    weather: sc.initialWeather,
    weatherTimer: 52,
    weatherIntensity: sc.initialWeather === 'clear' ? 0 : 0.7,

    myceliumGrid,
    myceliumPercent: 28,

    healthyEco: {
      primary: sc.healthyPrimary,
      secondary: sc.healthySecondary,
      primaryRate: 0,
      secondaryRate: 0,
      populationCap: 30,
    },
    infectedEco: {
      primary: sc.infectedPrimary,
      secondary: sc.infectedSecondary,
      primaryRate: 0,
      secondaryRate: 0,
      populationCap: 32,
    },
    healthyBase: {
      faction: 'healthy',
      name: 'Bastión del Refugio',
      x: HEALTHY_BASE_X,
      hp: 3700,
      maxHp: 3700,
      attackTimer: 0,
      hitFlash: 0,
      lightRadius: 185,
    },
    infectedBase: {
      faction: 'infected',
      name: 'Corazón del Nido',
      x: INFECTED_BASE_X,
      hp: 3700,
      maxHp: 3700,
      attackTimer: 0,
      hitFlash: 0,
      lightRadius: 68,
    },
    bunker: {
      x: BUNKER_X,
      doorOpen: 0,
      shelteredIds: [],
      alarmTimer: 0,
    },

    abilityCooldowns,
    targetingAbility: null,

    nextEntityId: 100,
    units: [],
    civilians: [],
    fauna: [],
    veins,
    buildNodes,
    corpses: [],
    projectiles: [],
    particles: [],
    decals: [],
    floatingTexts: [],
    beacons: [],
    zoneEffects: [],
    props: createInitialProps(rng),
    combatVfx: [],
    threatAlerts: [],

    caravan: null,
    amberSurgeVeinId: null,
    amberSurgeTimer: 0,
    desertEventTimer: isOutbreak ? 78 : 42,
    desertEventToggle: 0,

    healthyAiTimer: 3.5,
    infectedAiTimer: 4.5,
    ambientWaveTimer: isOutbreak ? 38 : isSiege ? 20 : 12,
    waveWarned: false,
    threatHornCooldown: 0,

    selectedNodeId: null,
    inspected: { kind: null, id: 0 },
    chronicle: [],
    soundQueue: [],
    stats: {
      healthyTrained: 0,
      infectedSpawned: 0,
      healthyLost: 0,
      infectedSlain: 0,
      civiliansAlive: 12,
      civiliansLost: 0,
      liveMutations: 0,
      quarantineExecutions: 0,
      corpsesIncinerated: 0,
      amberHarvested: 0,
      biomassHarvested: 0,
      veinsCorrupted: 0,
      towersBuilt: 0,
      maxPhaseReached: sc.startPhase,
      caravansCaptured: 0,
    },
    settings: {
      ditherLighting: true,
      screenShake: true,
      highGore: true,
    },
    winner: null,
    victoryReason: null,
  };

  // Populate 12 living background Sanctuary Civilians (eating, hauling crates, chatting, worrying)
  const tribes: PonyTribe[] = ['earth', 'earth', 'unicorn', 'pegasus'];
  const civilianRoles: CivilianPony['state'][] = [
    'hauling_crates',
    'hauling_crates',
    'hauling_crates',
    'hauling_crates',
    'eating',
    'eating',
    'eating',
    'chatting',
    'chatting',
    'chatting',
    'chatting',
    'patrol_worry',
  ];
  const civPositions = [355, 415, 670, 725, 466, 502, 795, 315, 338, 608, 632, 955];

  for (let i = 0; i < 12; i++) {
    const preset = HEALTHY_COAT_PRESETS[i % HEALTHY_COAT_PRESETS.length]!;
    const role = civilianRoles[i]!;
    const cx = civPositions[i]!;
    const carrying = role === 'hauling_crates' && i % 2 === 0;
    const civ: CivilianPony = {
      id: allocateId(state),
      name: `Civil ${HEALTHY_NAMES[(i + 7) % HEALTHY_NAMES.length]}`,
      tribe: tribes[i % tribes.length]!,
      x: cx,
      z: rng.range(0.05, 0.35),
      facing: i % 2 === 0 ? 1 : -1,
      hp: 55,
      maxHp: 55,
      viralLoad: 0,
      panic: 0,
      state: role,
      stateTimer: rng.range(4, 10),
      targetX: carrying ? HEALTHY_BASE_X + 38 : cx,
      carryingCrate: carrying,
      partnerId: null,
      coatColor: preset.coat,
      coatDark: preset.dark,
      maneColor: preset.mane,
      animTime: rng.range(0, 6),
      speechGlyph: null,
      speechTimer: 0,
      sheltered: false,
      facingLockTimer: 0,
    };
    state.civilians.push(civ);
  }
  // Pair chatting civilians face-to-face
  if (state.civilians[7] && state.civilians[8]) {
    state.civilians[7].partnerId = state.civilians[8].id;
    state.civilians[8].partnerId = state.civilians[7].id;
    state.civilians[7].facing = 1;
    state.civilians[8].facing = -1;
  }
  if (state.civilians[9] && state.civilians[10]) {
    state.civilians[9].partnerId = state.civilians[10].id;
    state.civilians[10].partnerId = state.civilians[9].id;
    state.civilians[9].facing = 1;
    state.civilians[10].facing = -1;
  }

  // Populate Neutral Desert Fauna (beetles, amber scorpions guarding veins, circling vultures)
  const faunaSpecs: Array<{ kind: DesertFauna['kind']; x: number; name: string }> = [
    { kind: 'ash_beetle', x: 1290, name: 'Escarabajo de Ceniza' },
    { kind: 'ash_beetle', x: 1640, name: 'Escarabajo de Ceniza' },
    { kind: 'ash_beetle', x: 2150, name: 'Escarabajo de Ceniza' },
    { kind: 'amber_scorpion', x: 1470, name: 'Escorpión de Ámbar' },
    { kind: 'amber_scorpion', x: 1815, name: 'Escorpión de Ámbar' },
    { kind: 'amber_scorpion', x: 2085, name: 'Escorpión de Ámbar' },
    { kind: 'carrion_vulture', x: 1550, name: 'Buitre Carroñero' },
    { kind: 'carrion_vulture', x: 1980, name: 'Buitre Carroñero' },
    { kind: 'carrion_vulture', x: 2290, name: 'Buitre Carroñero' },
  ];

  for (const fs of faunaSpecs) {
    const isVulture = fs.kind === 'carrion_vulture';
    const isScorpion = fs.kind === 'amber_scorpion';
    const fz = rng.range(0.18, 0.82);
    const startFacing: 1 | -1 = rng.chance(0.5) ? 1 : -1;
    const initTargetX = isVulture
      ? Math.max(1220, Math.min(2380, fs.x + startFacing * rng.range(240, 420)))
      : fs.x;
    state.fauna.push({
      id: allocateId(state),
      kind: fs.kind,
      name: fs.name,
      x: fs.x,
      z: fz,
      altitude: isVulture ? rng.range(66, 94) : 0,
      vx: 0,
      facing: startFacing,
      hp: isScorpion ? 80 : isVulture ? 48 : 30,
      maxHp: isScorpion ? 80 : isVulture ? 48 : 30,
      state: isVulture ? 'circling' : isScorpion ? 'guarding' : 'foraging',
      homeX: fs.x,
      targetX: initTargetX,
      targetZ: fz,
      stateTimer: rng.range(2.5, 6.0),
      pauseTimer: isVulture ? 0 : rng.range(1.0, 3.8),
      fleeTimer: 0,
      facingLockTimer: 0,
      attackTimer: 0,
      animTime: rng.range(0, 6),
      biomassValue: isScorpion ? 36 : isVulture ? 24 : 15,
      hitFlash: 0,
    });
  }

  // Initial combat squads & fortifications based on scenario
  // Healthy starting detachment
  spawnUnit(state, 'sapper', 420, rng, { stance: 'harvest' });
  spawnUnit(state, 'guard', 680, rng, { stance: 'hold' });
  spawnUnit(state, 'guard', 730, rng, { stance: 'hold' });
  spawnUnit(state, 'crossbow', 640, rng, { stance: 'hold' });
  spawnUnit(state, 'medic', 595, rng, { stance: 'hold' });
  spawnUnit(state, 'pegasus_lancer', 760, rng, { stance: 'hold' });

  // Infected starting nest pack (calm & seemingly harmless in their own biome during opening!)
  spawnUnit(state, 'erratic', 2740, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'erratic', 2925, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'erratic', 3115, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'erratic', 3245, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'spore_weaver', 2890, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'winged_stalker', 2860, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'bloater', 3040, rng, { alerted: false, stance: 'hold' });

  // Force first idle nest erratics right into goofy wall_bonking & clowning so players see it immediately!
  const nestErratics = state.units.filter((u) => u.kind === 'erratic');
  if (nestErratics[0]) {
    nestErratics[0].state = 'wall_bonking';
    nestErratics[0].bonkWallX = NEST_BONK_WALL_XS[0];
    nestErratics[0].x = NEST_BONK_WALL_XS[0] - 16;
    nestErratics[0].z = 0.1;
    nestErratics[0].facing = 1;
  }
  if (nestErratics[1]) {
    nestErratics[1].state = 'clowning';
    nestErratics[1].stateTimer = 6;
  }
  if (nestErratics[2]) {
    nestErratics[2].state = 'wall_bonking';
    nestErratics[2].bonkWallX = NEST_BONK_WALL_XS[2];
    nestErratics[2].x = NEST_BONK_WALL_XS[2] - 16;
    nestErratics[2].z = 0.1;
    nestErratics[2].facing = 1;
  }

  // Scenario-specific forward defenses & extra forces
  if (options.scenario === 'blood_moon_siege' || options.scenario === 'total_collapse') {
    buildTowerOnNode(state, state.buildNodes[1]!, 'barricade');
    buildTowerOnNode(state, state.buildNodes[0]!, 'watchtower');
    buildTowerOnNode(state, state.buildNodes[6]!, 'bone_wall');
    buildTowerOnNode(state, state.buildNodes[7]!, 'bile_cyst');
    spawnUnit(state, 'purifier', 780, rng, { stance: 'hold' });
    spawnUnit(state, 'sapper', 460, rng, { stance: 'harvest' });
    spawnUnit(state, 'ripper', 2680, rng, { alerted: false, stance: 'hold' });
    spawnUnit(state, 'howler', 2780, rng, { alerted: false, stance: 'hold' });
  }

  if (options.scenario === 'total_collapse') {
    buildTowerOnNode(state, state.buildNodes[2]!, 'watchtower');
    buildTowerOnNode(state, state.buildNodes[5]!, 'brood_burrow');
    spawnUnit(state, 'hero_dawn', 860, rng, { stance: 'hold' });
    spawnUnit(state, 'apex_moth', 2740, rng, { alerted: false, stance: 'hold' });
  }

  // Chronicle intro
  const diffName = DIFFICULTY_MODS[options.difficulty].name;
  pushChronicle(
    state,
    `${sc.name} (${diffName}). Los civiles mantienen el Refugio mientras la plaga bulle al Este.`,
    'info',
  );
  if (options.mode === 'spectator') {
    pushChronicle(
      state,
      'Modo Espectador IA vs IA activo. Usa WASD o el minimapa para observar los 3 biomas.',
      'warn',
    );
  }

  return state;
}
