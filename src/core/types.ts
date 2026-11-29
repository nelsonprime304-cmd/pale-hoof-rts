export type Faction = 'healthy' | 'infected' | 'canterlot' | 'neutral';
export type PlayableFaction = 'healthy' | 'infected' | 'canterlot';
export type GameMode = 'healthy' | 'infected' | 'canterlot' | 'spectator';
export type MapPreset = 'classic_2way' | 'canterlot_3way';
export type ElevationLayer = 'valley' | 'mountain';
export type DiplomacyStance = 'neutral' | 'truce' | 'hostile';
export type BiomeId = 'refugio' | 'desierto' | 'nido' | 'aguja';
export type ScenarioId = 'first_outbreak' | 'blood_moon_siege' | 'total_collapse';
export type DifficultyId = 'supervivencia' | 'cuarentena' | 'pesadilla';
export type WeatherType = 'clear' | 'sandstorm' | 'spore_rain';
export type PonyTribe = 'earth' | 'pegasus' | 'unicorn' | 'alicorn' | 'zebra' | 'chimera' | 'golem';

export type HeroPortraitId =
  | 'applejack'
  | 'rainbow_dash'
  | 'zecora'
  | 'shining_armor'
  | 'cadance'
  | 'twilight_sparkle'
  | 'luna'
  | 'fluttershy'
  | 'pinkie_pie'
  | 'rarity'
  | 'celestia';

export type LunarEventKind = 'none' | 'vigilia_lunar' | 'marea_pesadilla';

export type HealthyUnitKind =
  | 'sapper'
  | 'guard'
  | 'crossbow'
  | 'pegasus_lancer'
  | 'medic'
  | 'purifier'
  | 'hero_applejack'
  | 'hero_dawn'
  | 'hero_crown';

export type InfectedUnitKind =
  | 'erratic'
  | 'spore_weaver'
  | 'winged_stalker'
  | 'bloater'
  | 'ripper'
  | 'howler'
  | 'apex_moth'
  | 'apex_pinkie'
  | 'apex_chimera';

export type CanterlotUnitKind =
  | 'solar_halberdier'
  | 'vault_marksman'
  | 'royal_seraph'
  | 'reliquary_keeper'
  | 'marble_sentinel'
  | 'hero_shining'
  | 'hero_cadance'
  | 'hero_twilight'
  | 'spire_commander';

export type UnitKind = HealthyUnitKind | InfectedUnitKind | CanterlotUnitKind;

export type HealthyTowerKind =
  | 'barricade'
  | 'watchtower'
  | 'medbay'
  | 'pyre_beacon'
  | 'siege_mortar';

export type InfectedTowerKind =
  | 'bone_wall'
  | 'bile_cyst'
  | 'brood_burrow'
  | 'spore_stalk'
  | 'siege_hive';

export type CanterlotTowerKind =
  | 'canterlot_gate'
  | 'solar_obelisk'
  | 'relic_vault'
  | 'desert_obelisk';

export type TowerKind = HealthyTowerKind | InfectedTowerKind | CanterlotTowerKind;

export type UnitStance = 'advance' | 'hold' | 'retreat' | 'harvest';

export type UnitAIState =
  | 'idle'
  | 'moving'
  | 'fighting'
  | 'kiting'
  | 'diving'
  | 'mining'
  | 'returning_ore'
  | 'healing'
  | 'purging'
  | 'corrupting_vein'
  | 'feeding'
  | 'panicking'
  | 'wall_bonking'
  | 'clowning'
  | 'corpse_poking'
  | 'stumble_wander'
  | 'frenzy'
  | 'mutating';

export type CivilianAIState =
  | 'eating'
  | 'hauling_crates'
  | 'chatting'
  | 'patrol_worry'
  | 'fleeing_to_bunker'
  | 'sheltered'
  | 'emerging'
  | 'dead';

export type FaunaKind = 'ash_beetle' | 'amber_scorpion' | 'carrion_vulture';

export type FaunaAIState =
  | 'foraging'
  | 'guarding'
  | 'circling'
  | 'scavenging'
  | 'fleeing'
  | 'attacking';

export type AbilityId =
  | 'evacuation_bell'
  | 'incendiary_purge'
  | 'solar_flare'
  | 'hysteria_shriek'
  | 'burrow_eruption'
  | 'miasma_cloud'
  | 'gate_seal'
  | 'relic_barrage'
  | 'spire_deploy';

export interface UnitSpec {
  kind: UnitKind;
  faction: PlayableFaction;
  name: string;
  shortName: string;
  tribe: PonyTribe;
  stageLabel: string;
  role: string;
  description: string;
  hotkey: string;
  costPrimary: number; // Supplies (healthy), Biomass (infected), or Vault Gold (canterlot)
  costSecondary: number; // Amber (healthy), Spores (infected), or Relic Aether (canterlot)
  trainTime: number;
  unlockPhase: number; // 1..4
  isHero?: boolean;
  portraitId?: HeroPortraitId;
  heroTitle?: string;
  loreQuote?: string;
  isFlying?: boolean;
  maxHp: number;
  armor: number;
  speed: number;
  attackDamage: number;
  attackRange: number;
  attackCooldown: number;
  armorPen: number;
  viralInflict: number; // Viral load injected per hit
  sightRange: number;
  radius: number;
  biomassValue: number;
  moraleAura?: number;
  canHitAir?: boolean;
  canHeal?: boolean;
  canMine?: boolean;
  canCorruptVein?: boolean;
  rupturesOnDeath?: boolean;
  fearAura?: number;
  lightRadius?: number;
}

export interface TowerSpec {
  kind: TowerKind;
  faction: PlayableFaction;
  name: string;
  shortName: string;
  description: string;
  hotkey: string;
  costPrimary: number;
  costSecondary: number;
  unlockPhase: number;
  maxHp: number;
  armor: number;
  attackDamage: number;
  attackRange: number;
  attackCooldown: number;
  canHitAir: boolean;
  isWall?: boolean;
  healRate?: number;
  purgeRate?: number;
  incinerateRadius?: number;
  sporeRadius?: number;
  spawnKind?: InfectedUnitKind;
  spawnInterval?: number;
  splashRadius?: number;
  lightRadius: number;
  viralInflict?: number;
  isSiege?: boolean;
}

export interface AbilitySpec {
  id: AbilityId;
  faction: PlayableFaction;
  name: string;
  shortName: string;
  hotkey: string;
  description: string;
  costPrimary: number;
  costSecondary: number;
  cooldown: number;
  needsTargetX: boolean;
  radius: number;
}

export interface CombatUnit {
  id: number;
  name: string;
  kind: UnitKind;
  faction: PlayableFaction;
  tribe: PonyTribe;
  x: number;
  z: number; // Depth band [0..1] for 2.5D dispersion & draw order
  altitude: number; // 0 = ground, >0 = flying height in px
  vx: number;
  vz: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  morale: number; // 0..100
  viralLoad: number; // 0..100 (healthy only; triggers mutation at 100)
  mutationTimer: number; // >0 while violently transforming
  state: UnitAIState;
  stance: UnitStance;
  selected: boolean;
  orderX: number | null;
  orderElevation?: ElevationLayer;
  orderTargetId: number | null;
  orderNodeId: number | null;
  attackTimer: number;
  animTime: number;
  animPhase: number;
  stateTimer: number;
  coughTimer: number;
  hitFlash: number;
  frenzyTimer: number;
  carryOre: number;
  carryMax: number;
  targetVeinId: number | null;
  bonkWallX: number | null; // For idle infected wall-bonking in Nest biome
  bonkCooldown: number;
  coatColor: string;
  coatDark: string;
  maneColor: string;
  eyeColor: string;
  kills: number;
  alerted: boolean; // For infected: switches from "seemingly harmless" to lethal
  diveState: 'cruising' | 'diving' | 'recovering';
  speechGlyph: string | null;
  speechTimer: number;
  slowTimer: number;
  holdAnchorX: number | null;
  holdAnchorElevation?: ElevationLayer;
  lastAttackProgress: number;
  facingLockTimer: number;
  veteranRank: 0 | 1 | 2 | 3;
  heroSkillCooldown: number;
  elevation: ElevationLayer;
  hasteTimer: number; // Granted by Canterlot Reliquary Keeper aura!
}

export interface CivilianPony {
  id: number;
  name: string;
  tribe: PonyTribe;
  x: number;
  z: number; // Background depth behind combat plane
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  viralLoad: number;
  panic: number; // 0..100
  state: CivilianAIState;
  stateTimer: number;
  targetX: number;
  carryingCrate: boolean;
  partnerId: number | null;
  coatColor: string;
  coatDark: string;
  maneColor: string;
  animTime: number;
  speechGlyph: string | null;
  speechTimer: number;
  sheltered: boolean;
  facingLockTimer: number;
}

export interface DesertFauna {
  id: number;
  kind: FaunaKind;
  name: string;
  x: number;
  z: number;
  altitude: number;
  vx: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  state: FaunaAIState;
  homeX: number;
  targetX: number;
  targetZ: number;
  stateTimer: number;
  pauseTimer: number;
  fleeTimer: number;
  facingLockTimer: number;
  attackTimer: number;
  animTime: number;
  biomassValue: number;
  hitFlash: number;
}

export interface MineralVein {
  id: number;
  x: number;
  z: number;
  amberRemaining: number;
  amberMax: number;
  corrupted: boolean;
  corruptProgress: number; // 0..100
  sporeTickTimer: number;
  pulsePhase: number;
}

export interface BuildNode {
  id: number;
  x: number;
  biome: BiomeId;
  elevation: ElevationLayer;
  label: string;
  tower: TowerStructure | null;
  legacyKind?: CanterlotTowerKind; // Inherited Canterlot Day-0 landmark or buried Desert Relic!
  isDesertRelic?: boolean;
}

export interface TowerStructure {
  id: number;
  nodeId: number;
  kind: TowerKind;
  faction: PlayableFaction;
  x: number;
  elevation: ElevationLayer;
  hp: number;
  maxHp: number;
  level: 1 | 2;
  attackTimer: number;
  spawnTimer: number;
  auraTimer: number;
  hitFlash: number;
  animTime: number;
}

export interface MainBase {
  faction: PlayableFaction;
  name: string;
  x: number;
  elevation: ElevationLayer;
  hp: number;
  maxHp: number;
  attackTimer: number;
  hitFlash: number;
  lightRadius: number;
}

export interface SanctuaryBunker {
  x: number;
  doorOpen: number; // 0..1 animation state
  shelteredIds: number[];
  alarmTimer: number;
}

export interface Corpse {
  id: number;
  x: number;
  z: number;
  elevation: ElevationLayer;
  faction: Faction;
  tribe: PonyTribe | 'fauna';
  unitKind: UnitKind | FaunaKind | 'civilian';
  coatColor: string;
  coatDark: string;
  maneColor: string;
  facing: 1 | -1;
  variant: 0 | 1 | 2;
  isBackground?: boolean;
  biomassRemaining: number;
  maxBiomass: number;
  decayTimer: number;
  reanimateProgress: number; // 0..100 when on mycelium / spore rain
  incinerated: boolean;
  burnedTimer: number;
}

export interface Projectile {
  id: number;
  faction: PlayableFaction;
  kind: 'bolt' | 'beam' | 'mortar' | 'bile' | 'spore_pod' | 'fire_bomb' | 'gold_lance';
  x: number;
  y: number; // vertical screen/world height above ground
  z: number;
  elevation: ElevationLayer;
  vx: number;
  vy: number;
  gravity: number;
  targetX: number;
  targetY: number;
  targetId: number | null;
  damage: number;
  armorPen: number;
  viralInflict: number;
  splashRadius: number;
  canHitAir: boolean;
  life: number;
  maxLife: number;
  color: string;
  cauterize?: boolean;
  slowDuration?: number;
  attackerId?: number;
}

export interface Particle {
  x: number;
  y: number; // height above ground
  z: number;
  elevation?: ElevationLayer;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  kind: 'blood' | 'gore' | 'spore' | 'spark' | 'smoke' | 'fire' | 'dust' | 'bone' | 'cough' | 'heal';
}

export interface GoreDecal {
  x: number;
  z: number;
  elevation?: ElevationLayer;
  kind: 'blood_pool' | 'viscera' | 'scorch' | 'bile_stain' | 'bone_bits' | 'burrow_hole';
  size: number;
  seed: number;
  alpha: number;
}

export interface CombatVfx {
  id: number;
  kind: 'slash' | 'claw' | 'bite' | 'howl_ring' | 'heal_beam' | 'cauterize';
  x: number;
  y: number;
  z: number;
  elevation?: ElevationLayer;
  x2?: number;
  y2?: number;
  facing: 1 | -1;
  life: number;
  maxLife: number;
  color: string;
  radius?: number;
}

export interface ThreatAlert {
  id: number;
  x: number;
  label: string;
  severity: 'warn' | 'horror';
  life: number;
  maxLife: number;
}

export interface FloatingText {
  x: number;
  y: number;
  elevation?: ElevationLayer;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface PheromoneBeacon {
  id: number;
  x: number;
  kind: 'hunt' | 'swarm' | 'feast';
  life: number;
  maxLife: number;
}

export interface ActiveZoneEffect {
  id: number;
  kind: 'incendiary_fire' | 'miasma_cloud' | 'solar_ward' | 'burrow_telegraph';
  x: number;
  radius: number;
  life: number;
  maxLife: number;
  tickTimer: number;
  elevation?: ElevationLayer;
  spawnedCount?: number;
  scorched?: boolean;
}

export interface BackgroundProp {
  kind:
    | 'campfire'
    | 'mess_table'
    | 'crate_stack'
    | 'lantern_post'
    | 'quarantine_sign'
    | 'sanctuary_house'
    | 'desert_ribcage'
    | 'ruined_wagon'
    | 'desert_spire'
    | 'ruin_wall'
    | 'flesh_arch'
    | 'hanging_cocoon'
    | 'bone_pile';
  x: number;
  z: number;
  variant: number;
  shakeTimer: number;
}

export interface ChronicleEntry {
  id: number;
  time: number;
  text: string;
  severity: 'info' | 'warn' | 'danger' | 'horror';
}

export interface DesertCaravan {
  id: number;
  x: number;
  capture: number; // 0..100 toward capturingFaction
  capturingFaction: PlayableFaction | null;
  life: number;
  maxLife: number;
  pulsePhase: number;
  rewardPrimary: number;
  rewardSecondary: number;
}

export interface DiplomacyState {
  canterlotRefugioTrust: number; // -100 (Purga) .. 0 (Neutral) .. +100 (Tregua Armada)
  canterlotRefugioStance: DiplomacyStance;
  playerOverrideStance: DiplomacyStance | null;
}

export interface DialogueMessage {
  id: string;
  speakerId: HeroPortraitId;
  speakerName: string;
  speakerTitle: string;
  speakerFaction: Faction;
  listenerId?: HeroPortraitId;
  listenerName?: string;
  text: string;
  duration: number;
  tone: 'tragic' | 'horror' | 'solemn' | 'celestial';
}

export interface ActiveDialogue extends DialogueMessage {
  remaining: number;
}

export interface CelestiaEventState {
  triggered: boolean;
  active: boolean;
  timer: number;
  duration: number;
  beamX: number;
  tickTimer: number;
  autoTriggerTimer: number;
  invokedBy: PlayableFaction | null;
}

export interface SoundEvent {
  kind:
    | 'crossbow'
    | 'melee_clang'
    | 'flesh_tear'
    | 'bite'
    | 'pustule_burst'
    | 'mortar_boom'
    | 'beam_purge'
    | 'cough'
    | 'mutation'
    | 'wall_bonk'
    | 'clown_giggle'
    | 'civilian_panic'
    | 'evacuation_bell'
    | 'hysteria_shriek'
    | 'fire_purge'
    | 'build_wood'
    | 'build_flesh'
    | 'mine_clink'
    | 'heal_chime'
    | 'quarantine_exec'
    | 'ui_click'
    | 'phase_shift'
    | 'burrow_rumble'
    | 'threat_horn'
    | 'incinerate'
    | 'veteran_rank'
    | 'hero_skill'
    | 'objective_capture'
    | 'canterlot_chime'
    | 'diplomacy_shift'
    | 'dialogue_chime'
    | 'lunar_vigil'
    | 'celestia_awakening';
  x: number;
  volume?: number;
}

export interface MatchStats {
  healthyTrained: number;
  infectedSpawned: number;
  canterlotTrained: number;
  healthyLost: number;
  infectedSlain: number;
  canterlotLost: number;
  civiliansAlive: number;
  civiliansLost: number;
  liveMutations: number;
  quarantineExecutions: number;
  corpsesIncinerated: number;
  amberHarvested: number;
  biomassHarvested: number;
  veinsCorrupted: number;
  towersBuilt: number;
  relicsAwakened: number;
  maxPhaseReached: number;
  caravansCaptured: number;
  dialoguesHeard: number;
  celestiaAwakened: boolean;
}

export interface FactionEconomy {
  primary: number; // Supplies (healthy), Biomass (infected), Vault Gold (canterlot)
  secondary: number; // Amber (healthy), Spores (infected), Relic Aether (canterlot)
  primaryRate: number;
  secondaryRate: number;
  populationCap: number;
}

export interface CameraState {
  x: number; // Left edge of viewport in world pixel units
  zoom: 1 | 2;
  shake: number;
  shakeX: number;
  shakeY: number;
}

export interface SelectionInspection {
  kind: 'unit' | 'civilian' | 'fauna' | 'node' | 'vein' | 'base' | null;
  id: number;
}

export interface WorldState {
  seed: number;
  mode: GameMode;
  mapPreset: MapPreset;
  playerFaction: PlayableFaction | null;
  scenario: ScenarioId;
  difficulty: DifficultyId;
  worldWidth: number;
  biomeRefugioEnd: number;
  biomeDesiertoEnd: number;
  time: number; // Elapsed sim seconds
  tick: number;
  paused: boolean;
  tacticalPause: boolean;
  speed: 1 | 1.5 | 2;
  dayNumber: number;
  dayTime: number; // 0..1 (0.0=dawn, 0.25=noon, 0.55=dusk, 0.78=midnight)
  isNight: boolean;
  darkness: number; // 0 (full day) .. 1 (deep blood-moon night)
  outbreakPhase: 1 | 2 | 3 | 4;
  weather: WeatherType;
  weatherTimer: number;
  weatherIntensity: number;

  // v0.3 Narrative Dialogue, Lunar Night Events & Celestia Awakening
  activeDialogue: ActiveDialogue | null;
  dialogueQueue: DialogueMessage[];
  triggeredDialogues: string[];
  dialogueCooldown: number;
  dialogueScanTimer: number;
  lunarEvent: LunarEventKind;
  lunarEventNightIndex: number;
  celestiaEvent: CelestiaEventState;

  // Mycelium ground coverage (0..1 per segment across worldWidth)
  myceliumGrid: number[];
  myceliumPercent: number;

  // Factions, Main Bases & Emergent Diplomacy
  healthyEco: FactionEconomy;
  infectedEco: FactionEconomy;
  canterlotEco: FactionEconomy;
  healthyBase: MainBase;
  infectedBase: MainBase;
  canterlotBase: MainBase | null; // Active when mapPreset === 'canterlot_3way'
  bunker: SanctuaryBunker;
  diplomacy: DiplomacyState;

  // Ability cooldowns
  abilityCooldowns: Record<AbilityId, number>;
  targetingAbility: AbilityId | null;

  // Entities
  nextEntityId: number;
  units: CombatUnit[];
  civilians: CivilianPony[];
  fauna: DesertFauna[];
  veins: MineralVein[];
  buildNodes: BuildNode[];
  corpses: Corpse[];
  projectiles: Projectile[];
  particles: Particle[];
  decals: GoreDecal[];
  floatingTexts: FloatingText[];
  beacons: PheromoneBeacon[];
  zoneEffects: ActiveZoneEffect[];
  props: BackgroundProp[];
  combatVfx: CombatVfx[];
  threatAlerts: ThreatAlert[];

  // Dynamic Desert battlefield objectives & wildlife ecology
  caravan: DesertCaravan | null;
  amberSurgeVeinId: number | null;
  amberSurgeTimer: number;
  desertEventTimer: number;
  desertEventToggle: number;
  faunaRespawnTimer: number;

  // AI commander & wave director timers
  healthyAiTimer: number;
  infectedAiTimer: number;
  canterlotAiTimer: number;
  ambientWaveTimer: number;
  waveWarned: boolean;
  threatHornCooldown: number;

  // Inspection & UI feedback
  selectedNodeId: number | null;
  inspected: SelectionInspection;
  chronicle: ChronicleEntry[];
  soundQueue: SoundEvent[];
  stats: MatchStats;

  // Visual / audio user settings
  settings: {
    ditherLighting: boolean;
    screenShake: boolean;
    highGore: boolean;
  };

  // Victory / defeat
  winner: PlayableFaction | null;
  victoryReason: string | null;
}
