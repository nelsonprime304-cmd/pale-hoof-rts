import {
  AIR_CRUISE_ALT,
  BIOME_DESIERTO_END,
  BIOME_REFUGIO_END,
  BUILD_NODE_LAYOUT,
  BUNKER_X,
  CANTERLOT_BUILD_NODE_LAYOUT,
  CANTERLOT_COAT_PRESETS,
  CANTERLOT_DESIERTO_END,
  CANTERLOT_INFECTED_BASE_X,
  CANTERLOT_MINERAL_VEIN_LAYOUT,
  CANTERLOT_NAMES,
  CANTERLOT_REFUGIO_END,
  CANTERLOT_WORLD_WIDTH,
  DIFFICULTY_MODS,
  HEALTHY_BASE_X,
  HEALTHY_COAT_PRESETS,
  HEALTHY_NAMES,
  INFECTED_BASE_X,
  INFECTED_COAT_PRESETS,
  INFECTED_NAMES,
  MINERAL_VEIN_LAYOUT,
  MOUNTAIN_BASE_X,
  MYCELIUM_SEG_WIDTH,
  NEST_BONK_WALL_XS,
  SCENARIO_CONFIGS,
  TOWER_SPECS,
  UNIT_SPECS,
  WORLD_WIDTH,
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
  ElevationLayer,
  GameMode,
  MapPreset,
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
    elevation?: ElevationLayer;
    alerted?: boolean;
    stance?: CombatUnit['stance'];
    name?: string;
  },
): CombatUnit {
  const spec = UNIT_SPECS[kind];
  const preset =
    spec.faction === 'healthy'
      ? rng.pick(HEALTHY_COAT_PRESETS)
      : spec.faction === 'canterlot'
        ? rng.pick(CANTERLOT_COAT_PRESETS)
        : rng.pick(INFECTED_COAT_PRESETS);

  // Heroes & iconic elite units get tailored gothic palettes
  let coat: string = preset.coat;
  let dark: string = preset.dark;
  let mane: string = preset.mane;
  let eye: string =
    spec.faction === 'healthy'
      ? PAL.tallowPale
      : spec.faction === 'canterlot'
        ? PAL.goldPale
        : PAL.bloodBright;

  if (kind === 'hero_applejack') {
    coat = PAL.coatWheat;
    dark = PAL.coatWheatDark;
    mane = PAL.tallowPale;
    eye = PAL.bileLight;
  } else if (kind === 'hero_dawn') {
    coat = PAL.coatSlate;
    dark = PAL.coatSlateDark;
    mane = PAL.bloodFresh;
    eye = PAL.parchment;
  } else if (kind === 'hero_crown') {
    coat = PAL.coatIvory;
    dark = PAL.slateDark;
    mane = PAL.parchment;
    eye = PAL.tallowBright;
  } else if (kind === 'apex_moth') {
    coat = PAL.coatCream;
    dark = PAL.infCoatSickDark;
    mane = PAL.coatRose;
    eye = PAL.sporePale;
  } else if (kind === 'apex_pinkie') {
    coat = PAL.coatRose;
    dark = PAL.infCoatBruiseDark;
    mane = PAL.royalCrimsonLight;
    eye = PAL.bloodBright;
  } else if (kind === 'apex_chimera') {
    coat = PAL.coatIvory;
    dark = PAL.fleshDark;
    mane = PAL.coatPlumDark;
    eye = PAL.bloodBright;
  } else if (kind === 'hero_shining') {
    coat = PAL.marbleLight;
    dark = PAL.marbleMid;
    mane = PAL.coatSlateDark;
    eye = PAL.goldPale;
  } else if (kind === 'hero_cadance') {
    coat = PAL.coatRose;
    dark = PAL.coatRoseDark;
    mane = PAL.goldMid;
    eye = PAL.goldPale;
  } else if (kind === 'hero_twilight') {
    coat = PAL.coatPlum;
    dark = PAL.coatPlumDark;
    mane = PAL.ironDark;
    eye = PAL.goldBright;
  } else if (kind === 'spire_commander') {
    coat = PAL.coatSlateDark;
    dark = PAL.abyss;
    mane = PAL.ironLight;
    eye = PAL.bone;
  } else if (kind === 'marble_sentinel') {
    coat = PAL.marbleMid;
    dark = PAL.marbleDark;
    mane = PAL.goldMid;
    eye = PAL.goldBright;
  }

  const name =
    opts?.name ??
    (spec.isHero
      ? spec.name
      : spec.faction === 'healthy'
        ? rng.pick(HEALTHY_NAMES)
        : spec.faction === 'canterlot'
          ? rng.pick(CANTERLOT_NAMES)
          : rng.pick(INFECTED_NAMES));

  const z = opts?.z ?? rng.range(0.16, 0.86);
  const nestShift = state.worldWidth - WORLD_WIDTH;
  const startInNestIdle = spec.faction === 'infected' && x > 2500 + nestShift && !opts?.alerted;
  const stance = opts?.stance ?? (spec.canMine ? 'harvest' : 'advance');
  const elevation: ElevationLayer = opts?.elevation ?? 'valley';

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
    bonkWallX: startInNestIdle ? rng.pick(NEST_BONK_WALL_XS) + nestShift : null,
    bonkCooldown: rng.range(0.5, 2.5),
    coatColor: coat,
    coatDark: dark,
    maneColor: mane,
    eyeColor: eye,
    kills: 0,
    alerted: opts?.alerted ?? spec.faction !== 'infected',
    diveState: 'cruising',
    speechGlyph: null,
    speechTimer: 0,
    slowTimer: 0,
    holdAnchorX: stance === 'hold' ? x : null,
    holdAnchorElevation: stance === 'hold' ? elevation : undefined,
    lastAttackProgress: 0,
    facingLockTimer: 0,
    veteranRank: 0,
    heroSkillCooldown: 0,
    elevation,
    hasteTimer: 0,
  };

  state.units.push(unit);
  if (spec.faction === 'healthy') {
    state.stats.healthyTrained += 1;
  } else if (spec.faction === 'canterlot') {
    state.stats.canterlotTrained += 1;
  } else {
    state.stats.infectedSpawned += 1;
  }
  return unit;
}

export function buildTowerOnNode(
  state: WorldState,
  node: BuildNode,
  kind: TowerKind,
  silent = false,
): boolean {
  if (node.tower) return false;
  const spec = TOWER_SPECS[kind];
  node.tower = {
    id: allocateId(state),
    nodeId: node.id,
    kind,
    faction: spec.faction,
    x: node.x,
    elevation: node.elevation,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    level: 1,
    attackTimer: 0.4,
    spawnTimer: spec.spawnInterval ? spec.spawnInterval * 0.6 : 0,
    auraTimer: 0,
    hitFlash: 0,
    animTime: 0,
  };
  if (!silent) {
    state.stats.towersBuilt += 1;
    emitSound(
      state,
      spec.faction === 'canterlot'
        ? 'canterlot_chime'
        : spec.faction === 'healthy'
          ? 'build_wood'
          : 'build_flesh',
      node.x,
      0.9,
    );
  }
  return true;
}

function createInitialProps(rng: SeededRng, nestShift: number): BackgroundProp[] {
  const isThreeWay = nestShift > 0;
  const desertProps: BackgroundProp[] = isThreeWay
    ? [
        // Western Desert props (strictly >= 65px clear of Node 1340, Vein 1430, Relic 1560 & Ramp 1760!)
        { kind: 'desert_spire', x: 1255, z: 0.12, variant: 0, shakeTimer: 0 },
        { kind: 'desert_ribcage', x: 1495, z: 0.22, variant: 0, shakeTimer: 0 },
        { kind: 'ruined_wagon', x: 1665, z: 0.24, variant: 0, shakeTimer: 0 },
        // Eastern Desert props (strictly >= 65px clear of Crags 2610, Relic 2740, Vein 2880 & Node 2980!)
        { kind: 'desert_ribcage', x: 2660, z: 0.24, variant: 1, shakeTimer: 0 },
        { kind: 'ruined_wagon', x: 2810, z: 0.26, variant: 1, shakeTimer: 0 },
        { kind: 'desert_spire', x: 3065, z: 0.12, variant: 1, shakeTimer: 0 },
      ]
    : [
        // Classic 2-way Neutral Desert props (clear of all build nodes & mineral veins)
        { kind: 'desert_spire', x: 1245, z: 0.12, variant: 0, shakeTimer: 0 },
        { kind: 'ruined_wagon', x: 1485, z: 0.26, variant: 0, shakeTimer: 0 },
        { kind: 'desert_ribcage', x: 1605, z: 0.22, variant: 0, shakeTimer: 0 },
        { kind: 'desert_spire', x: 1855, z: 0.1, variant: 1, shakeTimer: 0 },
        { kind: 'desert_ribcage', x: 2115, z: 0.28, variant: 1, shakeTimer: 0 },
        { kind: 'ruined_wagon', x: 2375, z: 0.24, variant: 1, shakeTimer: 0 },
      ];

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

    ...desertProps,

    // Infected Biome gothic ruins & walls (shifted right on 4400px 3-way map so idle erratics bonk real walls!)
    { kind: 'flesh_arch', x: 2560 + nestShift, z: 0.16, variant: 0, shakeTimer: 0 },
    { kind: 'ruin_wall', x: NEST_BONK_WALL_XS[0] + nestShift, z: 0.24, variant: 0, shakeTimer: 0 },
    { kind: 'hanging_cocoon', x: 2845 + nestShift, z: 0.2, variant: 0, shakeTimer: 0 },
    { kind: 'ruin_wall', x: NEST_BONK_WALL_XS[1] + nestShift, z: 0.22, variant: 1, shakeTimer: 0 },
    { kind: 'bone_pile', x: 2980 + nestShift, z: 0.35, variant: 0, shakeTimer: 0 },
    { kind: 'flesh_arch', x: 3095 + nestShift, z: 0.14, variant: 1, shakeTimer: 0 },
    { kind: 'ruin_wall', x: NEST_BONK_WALL_XS[2] + nestShift, z: 0.25, variant: 0, shakeTimer: 0 },
    { kind: 'hanging_cocoon', x: 3210 + nestShift, z: 0.18, variant: 1, shakeTimer: 0 },
    { kind: 'ruin_wall', x: NEST_BONK_WALL_XS[3] + nestShift, z: 0.24, variant: 1, shakeTimer: 0 },
    { kind: 'bone_pile', x: 3305 + nestShift, z: 0.34, variant: 1, shakeTimer: 0 },
  ];

  for (const p of props) {
    if (rng.chance(0.01)) p.variant = p.variant ^ 1;
  }
  return props;
}

export function createInitialWorldState(options: {
  mode: GameMode;
  mapPreset?: MapPreset;
  scenario: ScenarioId;
  difficulty: DifficultyId;
  seed?: number;
}): WorldState {
  const seed = options.seed ?? ((Date.now() & 0xffffff) ^ 0x51a7c3);
  const rng = new SeededRng(seed);
  const sc = SCENARIO_CONFIGS[options.scenario];
  const mapPreset: MapPreset =
    options.mode === 'canterlot'
      ? 'canterlot_3way'
      : options.mapPreset ?? 'classic_2way';
  const isThreeWay = mapPreset === 'canterlot_3way';
  const playerFaction: PlayableFaction | null =
    options.mode === 'spectator' ? null : options.mode;

  const worldWidth = isThreeWay ? CANTERLOT_WORLD_WIDTH : WORLD_WIDTH;
  const biomeRefugioEnd = isThreeWay ? CANTERLOT_REFUGIO_END : BIOME_REFUGIO_END;
  const biomeDesiertoEnd = isThreeWay ? CANTERLOT_DESIERTO_END : BIOME_DESIERTO_END;
  const infectedBaseX = isThreeWay ? CANTERLOT_INFECTED_BASE_X : INFECTED_BASE_X;
  const nestShift = isThreeWay ? CANTERLOT_WORLD_WIDTH - WORLD_WIDTH : 0;

  // Dynamic mycelium grid across full worldWidth
  const mycCount = Math.ceil(worldWidth / MYCELIUM_SEG_WIDTH);
  const myceliumGrid = new Array<number>(mycCount).fill(0);
  for (let i = 0; i < mycCount; i++) {
    const segCenter = (i + 0.5) * MYCELIUM_SEG_WIDTH;
    if (segCenter >= biomeDesiertoEnd + 80) {
      myceliumGrid[i] = Math.min(1, 0.55 + (segCenter - (biomeDesiertoEnd + 80)) / 900);
    } else if (segCenter >= biomeDesiertoEnd - 20) {
      myceliumGrid[i] = 0.25;
    }
  }

  const nodeLayout = isThreeWay ? CANTERLOT_BUILD_NODE_LAYOUT : BUILD_NODE_LAYOUT;
  const buildNodes: BuildNode[] = nodeLayout.map((n, idx) => ({
    id: idx + 1,
    x: n.x,
    biome: n.biome,
    elevation: n.elevation,
    label: n.label,
    tower: null,
    legacyKind: n.legacyKind,
    isDesertRelic: n.isDesertRelic,
  }));

  const veinLayout = isThreeWay ? CANTERLOT_MINERAL_VEIN_LAYOUT : MINERAL_VEIN_LAYOUT;
  const veins: MineralVein[] = veinLayout.map((v, idx) => ({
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
    gate_seal: 0,
    relic_barrage: isOutbreak ? 14 : 6,
    spire_deploy: isOutbreak ? 10 : 4,
  };

  const state: WorldState = {
    seed,
    mode: options.mode,
    mapPreset,
    playerFaction,
    scenario: options.scenario,
    difficulty: options.difficulty,
    worldWidth,
    biomeRefugioEnd,
    biomeDesiertoEnd,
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

    activeDialogue: null,
    dialogueQueue: [],
    triggeredDialogues: [],
    dialogueCooldown: 2.5,
    dialogueScanTimer: 1.5,
    lunarEvent: 'none',
    lunarEventNightIndex: 0,
    celestiaEvent: {
      triggered: false,
      active: false,
      timer: 0,
      duration: 7.5,
      beamX: biomeRefugioEnd + 400,
      tickTimer: 0,
      autoTriggerTimer: 16,
      invokedBy: null,
    },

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
      populationCap: isThreeWay ? 42 : 32,
    },
    canterlotEco: {
      primary: sc.canterlotPrimary,
      secondary: sc.canterlotSecondary,
      primaryRate: 0,
      secondaryRate: 0,
      populationCap: 9,
    },
    healthyBase: {
      faction: 'healthy',
      name: 'Bastión del Refugio',
      x: HEALTHY_BASE_X,
      elevation: 'valley',
      hp: 3700,
      maxHp: 3700,
      attackTimer: 0,
      hitFlash: 0,
      lightRadius: 185,
    },
    infectedBase: {
      faction: 'infected',
      name: 'Corazón del Nido',
      x: infectedBaseX,
      elevation: 'valley',
      hp: isThreeWay ? 4300 : 3700,
      maxHp: isThreeWay ? 4300 : 3700,
      attackTimer: 0,
      hitFlash: 0,
      lightRadius: 68,
    },
    canterlotBase: isThreeWay
      ? {
          faction: 'canterlot',
          name: 'Trono de la Aguja (Canterlot)',
          x: MOUNTAIN_BASE_X,
          elevation: 'mountain',
          hp: 4500,
          maxHp: 4500,
          attackTimer: 0,
          hitFlash: 0,
          lightRadius: 215,
        }
      : null,
    bunker: {
      x: BUNKER_X,
      doorOpen: 0,
      shelteredIds: [],
      alarmTimer: 0,
    },
    diplomacy: {
      canterlotRefugioTrust: 0,
      canterlotRefugioStance: 'neutral',
      playerOverrideStance: null,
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
    props: createInitialProps(rng, nestShift),
    combatVfx: [],
    threatAlerts: [],

    caravan: null,
    amberSurgeVeinId: null,
    amberSurgeTimer: 0,
    desertEventTimer: isOutbreak ? 78 : 42,
    desertEventToggle: 0,
    faunaRespawnTimer: 12,

    healthyAiTimer: 3.5,
    infectedAiTimer: 4.5,
    canterlotAiTimer: 4.0,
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
      canterlotTrained: 0,
      healthyLost: 0,
      infectedSlain: 0,
      canterlotLost: 0,
      civiliansAlive: 12,
      civiliansLost: 0,
      liveMutations: 0,
      quarantineExecutions: 0,
      corpsesIncinerated: 0,
      amberHarvested: 0,
      biomassHarvested: 0,
      veinsCorrupted: 0,
      towersBuilt: 0,
      relicsAwakened: 0,
      maxPhaseReached: sc.startPhase,
      caravansCaptured: 0,
      dialoguesHeard: 0,
      celestiaAwakened: false,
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
  const faunaSpecs: Array<{ kind: DesertFauna['kind']; x: number; name: string }> = isThreeWay
    ? [
        { kind: 'ash_beetle', x: 1320, name: 'Escarabajo de Ceniza' },
        { kind: 'ash_beetle', x: 1710, name: 'Escarabajo de Ceniza' },
        { kind: 'ash_beetle', x: 2320, name: 'Escarabajo de Ceniza' },
        { kind: 'ash_beetle', x: 2860, name: 'Escarabajo de Ceniza' },
        { kind: 'amber_scorpion', x: 1470, name: 'Escorpión de Ámbar' },
        { kind: 'amber_scorpion', x: 1995, name: 'Escorpión de Ámbar' },
        { kind: 'amber_scorpion', x: 2475, name: 'Escorpión de Ámbar' },
        { kind: 'amber_scorpion', x: 2910, name: 'Escorpión de Ámbar' },
        { kind: 'carrion_vulture', x: 1580, name: 'Buitre Carroñero' },
        { kind: 'carrion_vulture', x: 2200, name: 'Buitre Carroñero' },
        { kind: 'carrion_vulture', x: 2780, name: 'Buitre Carroñero' },
      ]
    : [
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
      ? Math.max(biomeRefugioEnd + 60, Math.min(biomeDesiertoEnd - 60, fs.x + startFacing * rng.range(240, 420)))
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

  // Healthy starting detachment
  spawnUnit(state, 'sapper', 420, rng, { stance: 'harvest' });
  spawnUnit(state, 'guard', 680, rng, { stance: 'hold' });
  spawnUnit(state, 'guard', 730, rng, { stance: 'hold' });
  spawnUnit(state, 'crossbow', 640, rng, { stance: 'hold' });
  spawnUnit(state, 'medic', 595, rng, { stance: 'hold' });
  spawnUnit(state, 'pegasus_lancer', 760, rng, { stance: 'hold' });

  // Infected starting nest pack (calm & seemingly harmless in their own biome during opening!)
  spawnUnit(state, 'erratic', 2740 + nestShift, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'erratic', 2925 + nestShift, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'erratic', 3115 + nestShift, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'erratic', 3245 + nestShift, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'spore_weaver', 2890 + nestShift, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'winged_stalker', 2860 + nestShift, rng, { alerted: false, stance: 'hold' });
  spawnUnit(state, 'bloater', 3040 + nestShift, rng, { alerted: false, stance: 'hold' });

  // Force first idle nest erratics right into goofy wall_bonking & clowning so players see it immediately!
  const nestErratics = state.units.filter((u) => u.kind === 'erratic');
  if (nestErratics[0]) {
    nestErratics[0].state = 'wall_bonking';
    nestErratics[0].bonkWallX = NEST_BONK_WALL_XS[0] + nestShift;
    nestErratics[0].x = NEST_BONK_WALL_XS[0] + nestShift - 16;
    nestErratics[0].z = 0.1;
    nestErratics[0].facing = 1;
  }
  if (nestErratics[1]) {
    nestErratics[1].state = 'clowning';
    nestErratics[1].stateTimer = 6;
  }
  if (nestErratics[2]) {
    nestErratics[2].state = 'wall_bonking';
    nestErratics[2].bonkWallX = NEST_BONK_WALL_XS[2] + nestShift;
    nestErratics[2].x = NEST_BONK_WALL_XS[2] + nestShift - 16;
    nestErratics[2].z = 0.1;
    nestErratics[2].facing = 1;
  }

  // Canterlot Remnants Inherited Day-0 Mountain Infrastructure & Small Elite Garrison!
  if (isThreeWay) {
    for (const node of state.buildNodes) {
      if (node.elevation === 'mountain' && node.legacyKind) {
        buildTowerOnNode(state, node, node.legacyKind, true);
      }
    }
    spawnUnit(state, 'solar_halberdier', 2025, rng, { elevation: 'mountain', stance: 'hold' });
    spawnUnit(state, 'solar_halberdier', 2060, rng, { elevation: 'mountain', stance: 'hold' });
    spawnUnit(state, 'vault_marksman', 2160, rng, { elevation: 'mountain', stance: 'hold' });
    spawnUnit(state, 'reliquary_keeper', 2230, rng, { elevation: 'mountain', stance: 'hold' });
    if (options.scenario === 'total_collapse') {
      spawnUnit(state, 'spire_commander', 2195, rng, { elevation: 'mountain', stance: 'hold' });
      spawnUnit(state, 'royal_seraph', 2085, rng, { elevation: 'mountain', stance: 'hold' });
    }
  }

  // Scenario-specific forward defenses & extra forces
  const healthyNodes = state.buildNodes.filter((n) => n.biome === 'refugio');
  const nestNodes = state.buildNodes.filter((n) => n.biome === 'nido');
  const desertNodes = state.buildNodes.filter((n) => n.biome === 'desierto' && !n.isDesertRelic);

  if (options.scenario === 'blood_moon_siege' || options.scenario === 'total_collapse') {
    if (healthyNodes[1]) buildTowerOnNode(state, healthyNodes[1], 'barricade');
    if (healthyNodes[0]) buildTowerOnNode(state, healthyNodes[0], 'watchtower');
    if (nestNodes[0]) buildTowerOnNode(state, nestNodes[0], 'bone_wall');
    if (nestNodes[1]) buildTowerOnNode(state, nestNodes[1], 'bile_cyst');
    spawnUnit(state, 'purifier', 780, rng, { stance: 'hold' });
    spawnUnit(state, 'sapper', 460, rng, { stance: 'harvest' });
    spawnUnit(state, 'ripper', 2680 + nestShift, rng, { alerted: false, stance: 'hold' });
    spawnUnit(state, 'howler', 2780 + nestShift, rng, { alerted: false, stance: 'hold' });
  }

  if (options.scenario === 'total_collapse') {
    if (desertNodes[0]) buildTowerOnNode(state, desertNodes[0], 'watchtower');
    if (desertNodes[desertNodes.length - 1]) buildTowerOnNode(state, desertNodes[desertNodes.length - 1]!, 'brood_burrow');
    spawnUnit(state, 'hero_dawn', 860, rng, { stance: 'hold' });
    spawnUnit(state, 'apex_moth', 2740 + nestShift, rng, { alerted: false, stance: 'hold' });
  }

  // Chronicle intro
  const diffName = DIFFICULTY_MODS[options.difficulty].name;
  pushChronicle(
    state,
    isThreeWay
      ? `${sc.name} (${diffName}) · PEÑÓN DE CANTERLOT: 3 facciones activas. Los Remanentes vigilan desde la Aguja (Neutrales con el Refugio).`
      : `${sc.name} (${diffName}). Los civiles mantienen el Refugio mientras la plaga bulle al Este.`,
    'info',
  );
  if (options.mode === 'spectator') {
    pushChronicle(
      state,
      isThreeWay
        ? 'Modo Espectador IA 3 Bandos activo. Usa F1–F4 o el minimapa para observar el valle y la Aguja.'
        : 'Modo Espectador IA vs IA activo. Usa WASD o el minimapa para observar los 3 biomas.',
      'warn',
    );
  }

  return state;
}
