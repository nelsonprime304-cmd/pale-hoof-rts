import {
  ABILITY_SPECS,
  AI_STATE_LABELS,
  CANTERLOT_TOWER_ORDER,
  CANTERLOT_UNIT_ORDER,
  DIFFICULTY_MODS,
  HEALTHY_TOWER_ORDER,
  HEALTHY_UNIT_ORDER,
  INFECTED_TOWER_ORDER,
  INFECTED_UNIT_ORDER,
  MOUNTAIN_BASE_X,
  SCENARIO_CONFIGS,
  TOWER_SPECS,
  UNIT_SPECS,
} from '../core/constants';
import type { SeededRng } from '../core/rng';
import type {
  AbilityId,
  CameraState,
  DifficultyId,
  DiplomacyStance,
  GameMode,
  MapPreset,
  ScenarioId,
  TowerKind,
  UnitKind,
  WorldState,
} from '../core/types';
import {
  canConstructTower,
  canTrainUnit,
  canTriggerAbility,
  canTriggerHeroSkill,
  changeCanterlotDiplomacy,
  constructTower,
  getActiveFactionHero,
  getFactionPop,
  getHeroSkillSpec,
  razeTower,
  repairTower,
  setSelectedStance,
  trainUnit,
  triggerAbility,
  triggerHeroSkill,
  upgradeTower,
} from '../sim/commands';
import { getVeteranTitle } from '../sim/combat';
import { executeQuarantineSacrifice } from '../sim/contagion';

export interface HudCallbacks {
  getState: () => WorldState;
  getCamera: () => CameraState;
  getRng: () => SeededRng;
  onStartMatch: (opts: {
    mode: GameMode;
    scenario: ScenarioId;
    difficulty: DifficultyId;
    mapPreset: MapPreset;
  }) => void;
  onReturnTitle: () => void;
  onToggleZoom: () => void;
  onToggleMute: () => void;
  isMuted: () => boolean;
  onSetMusicVol: (v: number) => void;
  onSetSfxVol: (v: number) => void;
  isTouchOrderMode: () => boolean;
  onToggleTouchOrderMode: () => void;
}

/**
 * Manages the entire Gothic RTS UI shell:
 * - Animated Title & Skirmish Setup Screen (Classic 2-Way & Peñón de Canterlot 3-Way)
 * - Compact Top Resource / Day-Night / Outbreak Phase / Canterlot Telemetry & Diplomacy Bar
 * - Bottom Command Dock (Asymmetric Recruitment, Royal Decrees, Inherited Legacy Node Restoration, Diplomacy Override, Inspector, Chronicle)
 * - Pause/Settings Modal, Field Manual (Grimorio de Cuarentena + Novedades v0.2), and Victory/Defeat Report
 */
export class HudController {
  private setupMode: GameMode = 'healthy';
  private setupMapPreset: MapPreset = 'canterlot_3way';
  private setupScenario: ScenarioId = 'first_outbreak';
  private setupDifficulty: DifficultyId = 'cuarentena';
  private manualTab: 'healthy' | 'infected' | 'canterlot' | 'towers' | 'controls' | 'changelog' =
    'healthy';
  private lastDeckSignature = '';
  private lastSideSignature = '';
  private deckPointerDown = false;
  private lastToastEntryId = 0;
  private toastTimeout: number | null = null;

  constructor(private cb: HudCallbacks) {
    this.bindStaticButtons();
    this.renderSetupSelection();
    this.renderManualContent();
  }

  private el<T extends HTMLElement = HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`Missing DOM element #${id}`);
    return node as T;
  }

  public showToast(msg: string, severity: 'info' | 'warn' | 'horror' = 'warn'): void {
    const el = this.el('hud-toast');
    el.textContent = msg;
    el.className = `hud-toast ${severity}`;
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      el.classList.add('hidden');
    }, 3400);
  }

  private bindStaticButtons(): void {
    // Prevent DOM innerHTML refresh from swallowing mouse/touch taps mid-press inside the Command Deck!
    const deckEl = this.el('hud-command-deck');
    deckEl.addEventListener('pointerdown', () => {
      this.deckPointerDown = true;
    });
    const releaseDeckPointer = () => {
      if (this.deckPointerDown) {
        this.deckPointerDown = false;
      }
    };
    window.addEventListener('pointerup', releaseDeckPointer);
    window.addEventListener('pointercancel', releaseDeckPointer);

    // Title screen setup selectors
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setupMode = btn.dataset.mode as GameMode;
        if (this.setupMode === 'canterlot') {
          this.setupMapPreset = 'canterlot_3way';
        }
        this.renderSetupSelection();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-map]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.dataset.map as MapPreset;
        if (this.setupMode === 'canterlot' && chosen === 'classic_2way') {
          return;
        }
        this.setupMapPreset = chosen;
        this.renderSetupSelection();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setupScenario = btn.dataset.scenario as ScenarioId;
        this.renderSetupSelection();
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-difficulty]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setupDifficulty = btn.dataset.difficulty as DifficultyId;
        this.renderSetupSelection();
      });
    });

    this.el('btn-launch-game').addEventListener('click', () => {
      this.el('title-screen').classList.add('hidden');
      this.el('game-hud').classList.remove('hidden');
      this.el('victory-modal').classList.add('hidden');
      this.lastToastEntryId = 0;
      this.cb.onStartMatch({
        mode: this.setupMode,
        scenario: this.setupScenario,
        difficulty: this.setupDifficulty,
        mapPreset: this.setupMode === 'canterlot' ? 'canterlot_3way' : this.setupMapPreset,
      });
      this.forceRefresh();
    });

    this.el('btn-title-manual').addEventListener('click', () => {
      this.el('manual-modal').classList.remove('hidden');
    });

    // Critical Viral Alert quick-jump pill (instant Quarantine Triage on PC & mobile!)
    this.el('btn-viral-alert').addEventListener('click', () => {
      const state = this.cb.getState();
      const crit = state.units
        .filter((u) => u.faction === 'healthy' && u.hp > 0 && u.viralLoad >= 65)
        .sort((a, b) => b.viralLoad - a.viralLoad)[0];
      if (!crit) return;
      const cam = this.cb.getCamera();
      const span = 640 / cam.zoom;
      cam.x = Math.max(0, Math.min(state.worldWidth - span, crit.x - span * 0.5));
      for (const u of state.units) u.selected = false;
      if (state.playerFaction === 'healthy') crit.selected = true;
      state.selectedNodeId = null;
      state.inspected = { kind: 'unit', id: crit.id };
      this.forceRefresh();
    });

    // Top bar controls
    this.el('btn-tactical-pause').addEventListener('click', () => {
      const s = this.cb.getState();
      s.tacticalPause = !s.tacticalPause;
      this.forceRefresh();
    });
    this.el('btn-speed').addEventListener('click', () => {
      const s = this.cb.getState();
      s.speed = s.speed === 1 ? 1.5 : s.speed === 1.5 ? 2 : 1;
      this.forceRefresh();
    });
    this.el('btn-zoom').addEventListener('click', () => {
      this.cb.onToggleZoom();
      this.forceRefresh();
    });
    this.el('btn-mute').addEventListener('click', () => {
      this.cb.onToggleMute();
      this.forceRefresh();
    });
    this.el('btn-hud-manual').addEventListener('click', () => {
      this.el('manual-modal').classList.remove('hidden');
    });
    this.el('btn-hud-pause').addEventListener('click', () => {
      this.togglePauseModal();
    });

    // Biome quick-jump buttons above minimap
    this.el('btn-jump-refugio').addEventListener('click', () => {
      this.cb.getCamera().x = 0;
    });
    this.el('btn-jump-desierto').addEventListener('click', () => {
      const state = this.cb.getState();
      const cam = this.cb.getCamera();
      const span = 640 / cam.zoom;
      const targetX = state.canterlotBase
        ? 1560
        : (state.biomeRefugioEnd + state.biomeDesiertoEnd) * 0.5;
      cam.x = Math.max(0, Math.min(state.worldWidth - span, targetX - span * 0.45));
    });
    this.el('btn-jump-aguja').addEventListener('click', () => {
      const state = this.cb.getState();
      if (!state.canterlotBase) return;
      const cam = this.cb.getCamera();
      const span = 640 / cam.zoom;
      cam.x = Math.max(0, Math.min(state.worldWidth - span, MOUNTAIN_BASE_X - span * 0.65));
    });
    this.el('btn-jump-nido').addEventListener('click', () => {
      const state = this.cb.getState();
      const cam = this.cb.getCamera();
      cam.x = Math.max(0, state.worldWidth - 640 / cam.zoom);
    });

    // Pause Modal bindings
    this.el('btn-resume').addEventListener('click', () => this.togglePauseModal(false));
    this.el('btn-restart').addEventListener('click', () => {
      this.togglePauseModal(false);
      this.el('victory-modal').classList.add('hidden');
      this.cb.onStartMatch({
        mode: this.setupMode,
        scenario: this.setupScenario,
        difficulty: this.setupDifficulty,
        mapPreset: this.setupMode === 'canterlot' ? 'canterlot_3way' : this.setupMapPreset,
      });
      this.forceRefresh();
    });
    this.el('btn-to-title').addEventListener('click', () => {
      this.togglePauseModal(false);
      this.el('victory-modal').classList.add('hidden');
      this.el('game-hud').classList.add('hidden');
      this.el('title-screen').classList.remove('hidden');
      this.cb.onReturnTitle();
    });

    // Visual & Audio Settings sliders/toggles
    this.el<HTMLInputElement>('set-music-vol').addEventListener('input', (e) => {
      this.cb.onSetMusicVol(Number((e.target as HTMLInputElement).value));
    });
    this.el<HTMLInputElement>('set-sfx-vol').addEventListener('input', (e) => {
      this.cb.onSetSfxVol(Number((e.target as HTMLInputElement).value));
    });
    this.el<HTMLInputElement>('set-dither').addEventListener('change', (e) => {
      this.cb.getState().settings.ditherLighting = (e.target as HTMLInputElement).checked;
    });
    this.el<HTMLInputElement>('set-shake').addEventListener('change', (e) => {
      this.cb.getState().settings.screenShake = (e.target as HTMLInputElement).checked;
    });
    this.el<HTMLInputElement>('set-gore').addEventListener('change', (e) => {
      this.cb.getState().settings.highGore = (e.target as HTMLInputElement).checked;
    });

    // Manual modal tabs & close
    document.querySelectorAll<HTMLButtonElement>('[data-manual-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.manualTab = btn.dataset.manualTab as HudController['manualTab'];
        this.renderManualContent();
      });
    });
    this.el('btn-close-manual').addEventListener('click', () => {
      this.el('manual-modal').classList.add('hidden');
    });

    // Victory screen buttons
    this.el('btn-victory-rematch').addEventListener('click', () => {
      this.el('victory-modal').classList.add('hidden');
      this.cb.onStartMatch({
        mode: this.setupMode,
        scenario: this.setupScenario,
        difficulty: this.setupDifficulty,
        mapPreset: this.setupMode === 'canterlot' ? 'canterlot_3way' : this.setupMapPreset,
      });
      this.forceRefresh();
    });
    this.el('btn-victory-title').addEventListener('click', () => {
      this.el('victory-modal').classList.add('hidden');
      this.el('game-hud').classList.add('hidden');
      this.el('title-screen').classList.remove('hidden');
      this.cb.onReturnTitle();
    });
  }

  public togglePauseModal(force?: boolean): void {
    const modal = this.el('pause-modal');
    const state = this.cb.getState();
    const show = force !== undefined ? force : modal.classList.contains('hidden');
    modal.classList.toggle('hidden', !show);
    state.paused = show;
  }

  private renderSetupSelection(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === this.setupMode);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-map]').forEach((b) => {
      const isClassic = b.dataset.map === 'classic_2way';
      const locked = this.setupMode === 'canterlot' && isClassic;
      b.classList.toggle('active', b.dataset.map === this.setupMapPreset);
      b.classList.toggle('disabled', locked);
      b.title = locked ? 'Los Remanentes de Canterlot solo operan en el Peñón (3 Bandos)' : '';
    });
    document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((b) => {
      b.classList.toggle('active', b.dataset.scenario === this.setupScenario);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-difficulty]').forEach((b) => {
      b.classList.toggle('active', b.dataset.difficulty === this.setupDifficulty);
    });
    const sc = SCENARIO_CONFIGS[this.setupScenario];
    const diff = DIFFICULTY_MODS[this.setupDifficulty];
    const modeDesc =
      this.setupMode === 'healthy'
        ? 'Diriges el Refugio: gestiona civiles, extrae Ámbar en el Desierto, purga el contagio y sobrevive a la Plaga.'
        : this.setupMode === 'infected'
          ? 'Diriges la Plaga: corrompe vetas, devora fauna y cadáveres, desata el frenesí nocturno y devora el valle.'
          : this.setupMode === 'canterlot'
            ? 'Diriges los Remanentes de Canterlot en la cima del Peñón (1 sola rampa): solo 9 élites de calidad inmensa, infraestructura heredada del Día 0 y diplomacia viva con el Refugio.'
            : 'Modo Espectador IA vs IA: observa todas las facciones activas, civiles, fauna y diplomacia emergente con control total de cámara.';
    const mapDesc =
      this.setupMapPreset === 'canterlot_3way'
        ? 'Peñón de Canterlot (3 Bandos · 4400px)'
        : 'Clásico (2 Bandos · 3600px)';
    this.el('setup-summary').textContent = `${modeDesc} · ${mapDesc} · ${sc.subtitle} (${diff.name}).`;
  }

  public forceRefresh(): void {
    this.lastDeckSignature = '';
    this.lastSideSignature = '';
    this.updateHud();
  }

  /**
   * Efficiently refreshes HUD values and rebuilds contextual action panels only when needed.
   */
  public updateHud(): void {
    const state = this.cb.getState();
    const cam = this.cb.getCamera();

    // Top Resource & Status Telemetry (cheap text updates)
    const hPop = getFactionPop(state, 'healthy');
    const iPop = getFactionPop(state, 'infected');
    this.el('hud-h-primary').textContent = `${Math.floor(state.healthyEco.primary)} (+${state.healthyEco.primaryRate}/s)`;
    this.el('hud-h-secondary').textContent = `${Math.floor(state.healthyEco.secondary)}`;
    this.el('hud-h-civs').textContent = `${state.stats.civiliansAlive} (${state.bunker.shelteredIds.length} Búnker)`;
    this.el('hud-h-pop').textContent = `${hPop}/${state.healthyEco.populationCap}`;
    this.el('hud-h-base').textContent = `${Math.ceil(state.healthyBase.hp)}/${state.healthyBase.maxHp}`;

    this.el('hud-i-primary').textContent = `${Math.floor(state.infectedEco.primary)} (+${state.infectedEco.primaryRate}/s)`;
    this.el('hud-i-secondary').textContent = `${Math.floor(state.infectedEco.secondary)} (${state.myceliumPercent}%)`;
    this.el('hud-i-pop').textContent = `${iPop}/${state.infectedEco.populationCap}`;
    this.el('hud-i-base').textContent = `${Math.ceil(state.infectedBase.hp)}/${state.infectedBase.maxHp}`;

    // 3rd Faction (Canterlot) telemetry sub-strip & F4 Aguja jump button
    const hasCanterlot = Boolean(state.canterlotBase);
    this.el('canterlot-top-strip').classList.toggle('hidden', !hasCanterlot);
    this.el('btn-jump-aguja').classList.toggle('hidden', !hasCanterlot);
    this.el('minimap-jumps').classList.toggle('four-jumps', hasCanterlot);

    if (state.canterlotBase) {
      const cPop = getFactionPop(state, 'canterlot');
      this.el('hud-c-primary').textContent = `${Math.floor(state.canterlotEco.primary)} (+${state.canterlotEco.primaryRate}/s)`;
      this.el('hud-c-secondary').textContent = `${Math.floor(state.canterlotEco.secondary)} (+${state.canterlotEco.secondaryRate}/s)`;
      this.el('hud-c-pop').textContent = `${cPop}/${state.canterlotEco.populationCap}`;
      this.el('hud-c-base').textContent = `${Math.ceil(state.canterlotBase.hp)}/${state.canterlotBase.maxHp}`;

      const dip = state.diplomacy.canterlotRefugioStance;
      const trust = Math.round(state.diplomacy.canterlotRefugioTrust);
      const trustTxt = trust >= 0 ? `+${trust}` : `${trust}`;
      const dipLabel =
        dip === 'truce'
          ? `REFUGIO: TREGUA (${trustTxt})`
          : dip === 'hostile'
            ? `REFUGIO: HOSTIL (${trustTxt})`
            : `REFUGIO: NEUTRAL (${trustTxt})`;
      const dipEl = this.el('hud-c-diplomacy');
      dipEl.textContent = dipLabel;
      dipEl.className = `diplomacy-badge ${dip}`;
    }

    // Day/Night, Phase & Weather indicator
    const phaseRoman = ['I', 'II', 'III', 'IV'][state.outbreakPhase - 1] ?? 'I';
    const weatherLabel =
      state.weather === 'sandstorm'
        ? '🌪 TORMENTA DE ARENA'
        : state.weather === 'spore_rain'
          ? '☣ LLUVIA DE ESPORAS'
          : state.isNight
            ? '☾ LUNA DE SANGRE'
            : '☀ CENIZA DESPEJADA';
    this.el('hud-day-phase').textContent = `DÍA ${state.dayNumber} · FASE ${phaseRoman}`;
    this.el('hud-weather').textContent = weatherLabel;
    this.el('hud-weather').className = `weather-tag ${
      state.weather === 'spore_rain' || state.isNight
        ? 'danger'
        : state.weather === 'sandstorm'
          ? 'warn'
          : ''
    }`;

    // Critical Viral Alert Pill in top bar
    const critCount = state.units.filter(
      (u) => u.faction === 'healthy' && u.hp > 0 && u.viralLoad >= 65,
    ).length;
    const viralPill = this.el('btn-viral-alert');
    viralPill.classList.toggle('hidden', critCount === 0);
    if (critCount > 0) {
      viralPill.textContent = `☣ CRÍTICO (${critCount})`;
    }

    // Surface critical horror/danger chronicle events via ephemeral top Toast (visible even in mobile landscape!)
    const newest = state.chronicle[0];
    if (newest && newest.id !== this.lastToastEntryId) {
      this.lastToastEntryId = newest.id;
      if (newest.severity === 'horror' || newest.severity === 'danger') {
        this.showToast(newest.text, 'horror');
      }
    }

    this.el('btn-tactical-pause').textContent = state.tacticalPause ? '▶ REANUDAR' : '⏸ PAUSA [ESP]';
    this.el('btn-tactical-pause').classList.toggle('active', state.tacticalPause);
    this.el('btn-speed').textContent = `${state.speed}×`;
    this.el('btn-zoom').textContent = `ZOOM ${cam.zoom}×`;
    this.el('btn-mute').textContent = this.cb.isMuted() ? '🔇' : '🔊';

    // Show Victory / Defeat chronicle modal once match ends
    if (state.winner && this.el('victory-modal').classList.contains('hidden')) {
      this.showVictoryReport(state);
    }

    // Build separate signatures so Inspector/Chronicle updates NEVER thrash clickable Command Deck buttons!
    const selectedCount = state.units.filter((u) => u.selected && u.hp > 0).length;
    const inspectedUnit =
      state.inspected.kind === 'unit'
        ? state.units.find((u) => u.id === state.inspected.id)
        : null;
    const inspectedNode =
      state.selectedNodeId !== null
        ? state.buildNodes.find((n) => n.id === state.selectedNodeId)
        : null;
    const faction = state.playerFaction;
    const activeHero = faction ? getActiveFactionHero(state, faction) : null;

    // Exact affordability & lock bitmask so deck only rebuilds when a button state actually changes!
    let deckMask = '';
    if (faction) {
      if (inspectedNode) {
        if (inspectedNode.tower) {
          deckMask = `t:${inspectedNode.tower.kind}:${inspectedNode.tower.level}:${Math.floor(inspectedNode.tower.hp / 25)}`;
        } else if (faction === 'canterlot') {
          deckMask = inspectedNode.legacyKind
            ? `legacy:${inspectedNode.legacyKind}:${canConstructTower(state, faction, inspectedNode.id, inspectedNode.legacyKind).ok ? '1' : '0'}`
            : 'legacy:none';
        } else {
          const tOrder = faction === 'healthy' ? HEALTHY_TOWER_ORDER : INFECTED_TOWER_ORDER;
          deckMask = tOrder.map((k) => (canConstructTower(state, faction, inspectedNode.id, k).ok ? '1' : '0')).join('');
        }
      } else {
        const uOrder =
          faction === 'canterlot'
            ? CANTERLOT_UNIT_ORDER
            : faction === 'healthy'
              ? HEALTHY_UNIT_ORDER
              : INFECTED_UNIT_ORDER;
        const abList: AbilityId[] =
          faction === 'canterlot'
            ? ['gate_seal', 'relic_barrage', 'spire_deploy']
            : faction === 'healthy'
              ? ['evacuation_bell', 'incendiary_purge', 'solar_flare']
              : ['hysteria_shriek', 'burrow_eruption', 'miasma_cloud'];
        deckMask =
          uOrder.map((k) => (canTrainUnit(state, faction, k).ok ? '1' : '0')).join('') +
          ':' +
          abList.map((a) => `${canTriggerAbility(state, faction, a).ok ? 1 : 0}${Math.ceil(state.abilityCooldowns[a])}`).join(',');
      }
    }

    const deckSig = [
      state.mode,
      state.outbreakPhase,
      selectedCount,
      state.selectedNodeId ?? 'none',
      deckMask,
      state.targetingAbility ?? 'none',
      activeHero?.kind ?? 'nohero',
      Math.ceil(activeHero?.heroSkillCooldown ?? 0),
      state.diplomacy.canterlotRefugioStance,
      this.cb.isTouchOrderMode() ? 1 : 0,
    ].join('|');

    if (deckSig !== this.lastDeckSignature && !this.deckPointerDown) {
      this.lastDeckSignature = deckSig;
      this.renderCommandDeck(state);
    }

    const sideSig = [
      state.inspected.kind ?? 'none',
      state.inspected.id,
      inspectedUnit?.state ?? '',
      inspectedUnit?.elevation ?? '',
      inspectedUnit?.veteranRank ?? 0,
      inspectedUnit?.kills ?? 0,
      Math.floor((inspectedUnit?.viralLoad ?? 0) / 5),
      Math.floor((inspectedUnit?.hp ?? 0) / 10),
      Math.floor((inspectedUnit?.morale ?? 0) / 10),
      Math.floor((inspectedNode?.tower?.hp ?? 0) / 25),
      Math.floor((state.canterlotBase?.hp ?? 0) / 40),
      state.diplomacy.canterlotRefugioStance,
      state.amberSurgeVeinId ?? 0,
      state.chronicle[0]?.id ?? 0,
    ].join('|');

    if (sideSig !== this.lastSideSignature) {
      this.lastSideSignature = sideSig;
      this.renderInspector(state);
      this.renderChronicle(state);
    }
  }

  private renderCommandDeck(state: WorldState): void {
    const deck = this.el('hud-command-deck');
    const faction = state.playerFaction;

    if (!faction) {
      deck.innerHTML = `
        <div class="spectator-banner">
          <strong>MODO ESPECTADOR · ${state.canterlotBase ? '3 FACCIONES IA ACTIVAS' : 'IA vs IA'}</strong>
          <span>${state.canterlotBase ? 'Refugio, Plaga y Remanentes de Canterlot operan de forma autónoma con diplomacia viva. Toca cualquier poni, reliquia o nodo para inspeccionarlo.' : 'Ambos comandantes RTS operan de forma autónoma. Toca o haz clic en cualquier poni, civil, criatura del desierto o nodo para inspeccionar su mente en tiempo real.'}</span>
        </div>`;
      return;
    }

    // If a Tactical Build Node is selected, show the Node Construction / Legacy Restoration / Upgrade menu!
    if (state.selectedNodeId !== null) {
      const node = state.buildNodes.find((n) => n.id === state.selectedNodeId);
      if (node) {
        this.renderNodeBuildMenu(deck, state, node);
        return;
      }
    }

    // Otherwise show asymmetric Unit Recruitment + Commander Abilities / Royal Decrees + [R] Hero Skill + Stance/Diplomacy strip!
    const unitOrder =
      faction === 'canterlot'
        ? CANTERLOT_UNIT_ORDER
        : faction === 'healthy'
          ? HEALTHY_UNIT_ORDER
          : INFECTED_UNIT_ORDER;
    const abilities: AbilityId[] =
      faction === 'canterlot'
        ? ['gate_seal', 'relic_barrage', 'spire_deploy']
        : faction === 'healthy'
          ? ['evacuation_bell', 'incendiary_purge', 'solar_flare']
          : ['hysteria_shriek', 'burrow_eruption', 'miasma_cloud'];

    const pSym = faction === 'canterlot' ? 'Oro' : faction === 'healthy' ? 'Sum' : 'Bio';
    const sSym = faction === 'canterlot' ? 'Éter' : faction === 'healthy' ? 'Ámb' : 'Esp';
    const canterlotCls = faction === 'canterlot' ? 'canterlot-btn' : '';

    const unitButtons = unitOrder
      .map((kind) => {
        const spec = UNIT_SPECS[kind];
        const check = canTrainUnit(state, faction, kind);
        const locked = state.outbreakPhase < spec.unlockPhase;
        const costTxt =
          spec.costSecondary > 0
            ? `${spec.costPrimary}${pSym} · ${spec.costSecondary}${sSym}`
            : `${spec.costPrimary}${pSym}`;
        return `
          <button class="cmd-btn ${canterlotCls} ${spec.isHero ? 'hero-btn' : ''} ${!check.ok ? 'disabled' : ''}"
            data-train="${kind}" title="${spec.name}: ${spec.role}${check.reason ? ` (${check.reason})` : ''}">
            <span class="hk">[${spec.hotkey}]</span>
            <span class="lbl">${spec.shortName}</span>
            <span class="cost">${locked ? `FASE ${spec.unlockPhase}` : costTxt}</span>
          </button>`;
      })
      .join('');

    const abilityButtons = abilities
      .map((abId) => {
        const spec = ABILITY_SPECS[abId];
        const check = canTriggerAbility(state, faction, abId);
        const cd = Math.ceil(state.abilityCooldowns[abId]);
        const activeTarget = state.targetingAbility === abId;
        return `
          <button class="cmd-btn ability-btn ${canterlotCls} ${activeTarget ? 'targeting' : ''} ${!check.ok ? 'disabled' : ''}"
            data-ability="${abId}" title="${spec.name}: ${spec.description}">
            <span class="hk">[${spec.hotkey}]</span>
            <span class="lbl">${spec.shortName}</span>
            <span class="cost">${cd > 0 ? `${cd}s` : `${spec.costPrimary}${pSym}${spec.costSecondary ? `·${spec.costSecondary}${sSym}` : ''}`}</span>
          </button>`;
      })
      .join('');

    // Active Apex Hero Signature Skill button ([R]) whenever your Hero is on the battlefield!
    const activeHero = getActiveFactionHero(state, faction);
    const heroSkillSpec = activeHero ? getHeroSkillSpec(activeHero.kind) : null;
    const heroSkillCheck = activeHero ? canTriggerHeroSkill(state, faction) : { ok: false };
    const heroSkillBtn =
      activeHero && heroSkillSpec
        ? `<button class="cmd-btn ability-btn hero-skill-btn ${heroSkillCheck.ok ? 'ready' : 'disabled'}"
             id="btn-hero-skill" title="${heroSkillSpec.name} (${UNIT_SPECS[activeHero.kind].shortName}): ${heroSkillSpec.description}">
             <span class="hk">[R]</span>
             <span class="lbl">✦ ${heroSkillSpec.shortName}</span>
             <span class="cost">${activeHero.heroSkillCooldown > 0 ? `${Math.ceil(activeHero.heroSkillCooldown)}s` : 'LISTO'}</span>
           </button>`
        : '';

    const selectedCount = state.units.filter((u) => u.faction === faction && u.selected && u.hp > 0).length;
    const orderActive = this.cb.isTouchOrderMode();
    const dip = state.diplomacy.canterlotRefugioStance;
    const dipControls =
      faction === 'canterlot'
        ? `<span class="dip-label">Refugio:</span>
           <button class="mini-btn dip-btn ${dip === 'neutral' ? 'active-neutral' : ''}" data-dip="neutral" title="Postura Neutral con el Refugio">Neutral</button>
           <button class="mini-btn dip-btn ${dip === 'truce' ? 'active-truce' : ''}" data-dip="truce" title="Declarar Tregua protectora con el Refugio">Tregua</button>
           <button class="mini-btn dip-btn ${dip === 'hostile' ? 'active-hostile' : ''}" data-dip="hostile" title="Declarar Purga Hostil contra el Refugio">Hostil</button>`
        : '';

    const stanceRow =
      selectedCount > 0
        ? `<div class="stance-strip">
            <span>Escuadrón (${selectedCount}):</span>
            <button class="mini-btn" data-stance="advance">Avanzar</button>
            <button class="mini-btn" data-stance="hold">Mantener</button>
            <button class="mini-btn" data-stance="retreat">Retirada</button>
            <button class="mini-btn ${orderActive ? 'active' : ''}" id="btn-touch-order">${orderActive ? 'TOCA DESTINO...' : 'Mover / Atacar'}</button>
            ${dipControls}
          </div>`
        : `<div class="stance-strip">
            <button class="mini-btn" id="btn-select-army">${faction === 'canterlot' ? 'Selec. Élite' : 'Selec. Ejército'}</button>
            <button class="mini-btn ${orderActive ? 'active' : ''}" id="btn-touch-order">${faction === 'infected' ? (orderActive ? 'TOCA PARA FEROMONA...' : 'Baliza Feromona') : orderActive ? 'TOCA DESTINO...' : 'Orden Táctil'}</button>
            ${
              faction === 'canterlot'
                ? dipControls
                : `<span class="hint">${faction === 'healthy' ? 'Toca un Nodo para Torres · Arrastra mapa para mover cámara' : 'Toca Nodos para Quistes · Mantén pulsado para Feromona'}</span>`
            }
          </div>`;

    const gridColsCls = faction === 'canterlot' ? 'six-cols' : '';
    deck.innerHTML = `
      ${stanceRow}
      <div class="cmd-grid ${gridColsCls}">${unitButtons}</div>
      <div class="ability-row ${heroSkillBtn ? 'has-hero' : ''}">${abilityButtons}${heroSkillBtn}</div>
    `;

    deck.querySelector('#btn-select-army')?.addEventListener('click', () => {
      for (const u of state.units) {
        u.selected = u.faction === faction && u.hp > 0 && u.kind !== 'sapper';
      }
      state.selectedNodeId = null;
      this.forceRefresh();
    });
    deck.querySelector('#btn-touch-order')?.addEventListener('click', () => {
      this.cb.onToggleTouchOrderMode();
      this.forceRefresh();
    });

    deck.querySelectorAll<HTMLButtonElement>('[data-dip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextStance = btn.dataset.dip as DiplomacyStance;
        changeCanterlotDiplomacy(state, nextStance);
        this.forceRefresh();
      });
    });

    deck.querySelector('#btn-hero-skill')?.addEventListener('click', () => {
      const check = canTriggerHeroSkill(state, faction);
      if (!check.ok) {
        this.showToast(check.reason ?? 'Técnica en recarga', 'warn');
        return;
      }
      triggerHeroSkill(state, faction, this.cb.getRng());
      this.forceRefresh();
    });

    deck.querySelectorAll<HTMLButtonElement>('[data-train]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.train as UnitKind;
        const check = canTrainUnit(state, faction, kind);
        if (!check.ok) {
          this.showToast(`${UNIT_SPECS[kind].shortName}: ${check.reason ?? 'No disponible'}`, 'warn');
          return;
        }
        trainUnit(state, faction, kind, this.cb.getRng());
        this.forceRefresh();
      });
    });
    deck.querySelectorAll<HTMLButtonElement>('[data-ability]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const abId = btn.dataset.ability as AbilityId;
        const check = canTriggerAbility(state, faction, abId);
        if (!check.ok) {
          this.showToast(`${ABILITY_SPECS[abId].shortName}: ${check.reason ?? 'No disponible'}`, 'warn');
          return;
        }
        const spec = ABILITY_SPECS[abId];
        if (spec.needsTargetX) {
          state.targetingAbility = state.targetingAbility === abId ? null : abId;
          if (state.targetingAbility) {
            this.showToast(`Toca el terreno para lanzar ${spec.shortName}`, 'info');
          }
        } else {
          triggerAbility(state, faction, abId, 1800, this.cb.getRng());
        }
        this.forceRefresh();
      });
    });
    deck.querySelectorAll<HTMLButtonElement>('[data-stance]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setSelectedStance(state, faction, btn.dataset.stance as 'advance' | 'hold' | 'retreat');
        this.forceRefresh();
      });
    });
  }

  private renderNodeBuildMenu(
    deck: HTMLElement,
    state: WorldState,
    node: WorldState['buildNodes'][number],
  ): void {
    const faction = state.playerFaction!;
    const pSym = faction === 'canterlot' ? 'Oro' : faction === 'healthy' ? 'Sum' : 'Bio';
    const sSym = faction === 'canterlot' ? 'Éter' : faction === 'healthy' ? 'Ámb' : 'Esp';

    if (node.tower) {
      const t = node.tower;
      const spec = TOWER_SPECS[t.kind];
      const own = t.faction === faction;
      const upCostP = Math.round(spec.costPrimary * 0.8);
      const upCostS = Math.round(spec.costSecondary * 0.8 + 18);
      const repairCost = faction === 'canterlot' ? 30 : 25;
      const lockedLegacy = faction === 'canterlot' && node.elevation === 'mountain';

      deck.innerHTML = `
        <div class="stance-strip">
          <strong>${node.label} · ${spec.name} (Nv.${t.level})</strong>
          <button class="mini-btn" id="btn-close-node">Volver [ESC]</button>
        </div>
        <div class="node-manage">
          <div class="node-desc">${spec.description} · Salud: ${Math.ceil(t.hp)}/${t.maxHp}</div>
          <div class="node-actions">
            ${
              own
                ? `
                <button class="cmd-btn ${faction === 'canterlot' ? 'canterlot-btn' : ''} ${t.level >= 2 ? 'disabled' : ''}" id="btn-node-upgrade">
                  <span class="lbl">${t.level >= 2 ? 'NIVEL MÁX' : faction === 'canterlot' ? 'SOBRECARGA II' : 'MEJORAR NV.II'}</span>
                  <span class="cost">${upCostP}${pSym} · ${upCostS}${sSym}</span>
                </button>
                <button class="cmd-btn ${faction === 'canterlot' ? 'canterlot-btn' : ''} ${t.hp >= t.maxHp ? 'disabled' : ''}" id="btn-node-repair">
                  <span class="lbl">REPARAR</span>
                  <span class="cost">${repairCost}${pSym}</span>
                </button>
                ${
                  lockedLegacy
                    ? `<span class="legacy-note">⚜ Monumento heredado del Día 0 (no demolible)</span>`
                    : `<button class="cmd-btn danger-btn" id="btn-node-raze">
                        <span class="lbl">DEMOLER</span>
                        <span class="cost">+40% ${pSym}</span>
                      </button>`
                }`
                : `<span class="enemy-note">Estructura de ${t.faction === 'canterlot' ? 'Canterlot' : t.faction === 'healthy' ? 'Refugio' : 'la Plaga'}.</span>`
            }
          </div>
        </div>
      `;

      deck.querySelector('#btn-close-node')?.addEventListener('click', () => {
        state.selectedNodeId = null;
        this.forceRefresh();
      });
      deck.querySelector('#btn-node-upgrade')?.addEventListener('click', () => {
        if (!upgradeTower(state, faction, node.id)) {
          this.showToast('Recursos insuficientes o nivel máximo alcanzado', 'warn');
        }
        this.forceRefresh();
      });
      deck.querySelector('#btn-node-repair')?.addEventListener('click', () => {
        if (!repairTower(state, faction, node.id)) {
          this.showToast(`Salud completa o faltan ${repairCost} ${pSym}`, 'warn');
        }
        this.forceRefresh();
      });
      deck.querySelector('#btn-node-raze')?.addEventListener('click', () => {
        razeTower(state, faction, node.id);
        this.forceRefresh();
      });
      return;
    }

    // STRICT CANTERLOT INHERITED INFRASTRUCTURE MENU (never builds arbitrary new structures!)
    if (faction === 'canterlot') {
      if (node.legacyKind) {
        const spec = TOWER_SPECS[node.legacyKind];
        const check = canConstructTower(state, 'canterlot', node.id, node.legacyKind);
        const actionVerb = node.isDesertRelic ? '✦ DESPERTAR RELIQUIA' : `RESTAURAR ${spec.shortName}`;
        deck.innerHTML = `
          <div class="stance-strip">
            <strong>${node.isDesertRelic ? '✦ RELIQUIA ANTIGUA:' : '⚜ RUINA HEREDADA:'} ${node.label}</strong>
            <button class="mini-btn" id="btn-close-node">Volver [ESC]</button>
          </div>
          <div class="node-manage">
            <div class="node-desc">${spec.description}${check.reason ? ` · (${check.reason})` : ''}</div>
            <div class="node-actions">
              <button class="cmd-btn canterlot-btn ${!check.ok ? 'disabled' : ''}" data-build="${node.legacyKind}">
                <span class="hk">[1]</span>
                <span class="lbl">${actionVerb}</span>
                <span class="cost">${spec.costPrimary}${pSym} · ${spec.costSecondary}${sSym}</span>
              </button>
            </div>
          </div>
        `;
      } else {
        deck.innerHTML = `
          <div class="stance-strip">
            <strong>${node.label} · CIMIENTO DEL VALLE</strong>
            <button class="mini-btn" id="btn-close-node">Volver [ESC]</button>
          </div>
          <div class="node-manage">
            <div class="legacy-note">⚜ Los Remanentes de Canterlot no edifican fortalezas nuevas: solo reparan/restauran sus monumentos heredados en el Peñón o descienden a despertar las 2 Reliquias enterradas del Desierto.</div>
          </div>
        `;
      }

      deck.querySelector('#btn-close-node')?.addEventListener('click', () => {
        state.selectedNodeId = null;
        this.forceRefresh();
      });
      deck.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.dataset.build as TowerKind;
          const check = canConstructTower(state, faction, node.id, kind);
          if (!check.ok) {
            this.showToast(`${TOWER_SPECS[kind].shortName}: ${check.reason ?? 'No disponible'}`, 'warn');
            return;
          }
          constructTower(state, faction, node.id, kind);
          this.forceRefresh();
        });
      });
      return;
    }

    // Healthy & Infected cannot build on sealed Canterlot Mountain or Desert Relic ruins!
    if (node.elevation === 'mountain' || node.isDesertRelic || node.legacyKind) {
      deck.innerHTML = `
        <div class="stance-strip">
          <strong>${node.label}</strong>
          <button class="mini-btn" id="btn-close-node">Volver [ESC]</button>
        </div>
        <div class="node-manage">
          <div class="legacy-note">Ruina sellada de Canterlot — tus unidades no pueden edificar sobre esta arquitectura arcana.</div>
        </div>
      `;
      deck.querySelector('#btn-close-node')?.addEventListener('click', () => {
        state.selectedNodeId = null;
        this.forceRefresh();
      });
      return;
    }

    const towerOrder = faction === 'healthy' ? HEALTHY_TOWER_ORDER : INFECTED_TOWER_ORDER;
    const btns = towerOrder
      .map((kind) => {
        const spec = TOWER_SPECS[kind];
        const check = canConstructTower(state, faction, node.id, kind);
        return `
          <button class="cmd-btn ${!check.ok ? 'disabled' : ''}" data-build="${kind}"
            title="${spec.name}: ${spec.description}${check.reason ? ` (${check.reason})` : ''}">
            <span class="hk">[${spec.hotkey}]</span>
            <span class="lbl">${spec.shortName}</span>
            <span class="cost">${spec.costPrimary}${pSym} · ${spec.costSecondary}${sSym}</span>
          </button>`;
      })
      .join('');

    deck.innerHTML = `
      <div class="stance-strip">
        <strong>CONSTRUIR EN: ${node.label}</strong>
        <button class="mini-btn" id="btn-close-node">Volver [ESC]</button>
      </div>
      <div class="cmd-grid five-cols">${btns}</div>
    `;

    deck.querySelector('#btn-close-node')?.addEventListener('click', () => {
      state.selectedNodeId = null;
      this.forceRefresh();
    });
    deck.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.build as TowerKind;
        const check = canConstructTower(state, faction, node.id, kind);
        if (!check.ok) {
          this.showToast(`${TOWER_SPECS[kind].shortName}: ${check.reason ?? 'No disponible'}`, 'warn');
          return;
        }
        constructTower(state, faction, node.id, kind);
        this.forceRefresh();
      });
    });
  }

  private renderInspector(state: WorldState): void {
    const box = this.el('hud-inspector');
    const ins = state.inspected;

    if (ins.kind === 'unit') {
      const u = state.units.find((x) => x.id === ins.id && x.hp > 0);
      if (u) {
        const spec = UNIT_SPECS[u.kind];
        const aiText = AI_STATE_LABELS[u.state] ?? u.state;
        const canPurge =
          state.playerFaction === 'healthy' && u.faction === 'healthy' && u.viralLoad >= 25;
        const viralClass = u.viralLoad >= 65 ? 'viral-crit' : u.viralLoad >= 30 ? 'viral-warn' : '';
        const vetStars = u.veteranRank > 0 ? `<span class="vet-badge">${'★'.repeat(u.veteranRank)} ${getVeteranTitle(u.veteranRank)}</span>` : '';
        const vetBonus =
          u.veteranRank > 0
            ? ` · +${u.veteranRank * 10}% Daño, +${u.veteranRank} Arm`
            : '';
        const elevTag = state.canterlotBase
          ? u.elevation === 'mountain'
            ? ' · Peñón'
            : ' · Valle'
          : '';
        box.innerHTML = `
          <div class="ins-header ${u.faction}">
            <strong>${u.name} ${vetStars}</strong>
            <span>${spec.stageLabel}</span>
          </div>
          <div class="ins-state">IA: <em>${aiText}</em> · Bajas: <b>${u.kills}</b>${vetBonus}${elevTag}</div>
          <div class="ins-bars">
            <div class="bar-row"><span>VIDA</span><div class="bar"><i style="width:${Math.round((u.hp / u.maxHp) * 100)}%"></i></div><b>${Math.ceil(u.hp)}/${u.maxHp}</b></div>
            ${
              u.faction === 'healthy'
                ? `<div class="bar-row"><span>MORAL</span><div class="bar morale"><i style="width:${Math.round(u.morale)}%"></i></div><b>${Math.round(u.morale)}%</b></div>
                   <div class="bar-row ${viralClass}"><span>VIRUS</span><div class="bar viral"><i style="width:${Math.round(u.viralLoad)}%"></i></div><b>${Math.round(u.viralLoad)}%</b></div>`
                : u.faction === 'canterlot'
                  ? `<div class="bar-row"><span>MÁSCARA</span><b>${u.kind === 'marble_sentinel' ? 'INMUNE (MÁRMOL)' : `FILTRO 88% · VIRUS ${Math.round(u.viralLoad)}%`}</b></div>
                     ${u.hasteTimer > 0 ? `<div class="bar-row"><span>PRISA</span><b>✦ +30% VEL (${Math.ceil(u.hasteTimer)}s)</b></div>` : ''}`
                  : `<div class="bar-row"><span>ALERTA</span><b>${u.alerted ? (u.frenzyTimer > 0 ? '¡FRENESÍ!' : 'DEPREDADOR') : 'INOFENSIVO (NIDO)'}</b></div>`
            }
          </div>
          ${
            canPurge
              ? `<button class="purge-btn" id="btn-quarantine-purge">[X] SACRIFICIO DE CUARENTENA</button>`
              : `<div class="ins-desc">${spec.role}</div>`
          }
        `;
        box.querySelector('#btn-quarantine-purge')?.addEventListener('click', () => {
          executeQuarantineSacrifice(state, u.id, this.cb.getRng());
          this.forceRefresh();
        });
        return;
      }
    }

    if (ins.kind === 'node') {
      const node = state.buildNodes.find((n) => n.id === ins.id);
      if (node) {
        const t = node.tower;
        const headerFaction = t ? t.faction : node.legacyKind ? 'canterlot' : 'neutral';
        const badgeTxt = t
          ? `${TOWER_SPECS[t.kind].shortName} Nv.${t.level}`
          : node.isDesertRelic
            ? '✦ Reliquia Enterrada'
            : node.legacyKind
              ? '⚜ Ruina Real'
              : 'Nodo Libre';
        box.innerHTML = `
          <div class="ins-header ${headerFaction}"><strong>${node.label}</strong><span>${badgeTxt}</span></div>
          ${
            t
              ? `<div class="ins-bars"><div class="bar-row"><span>VIDA</span><div class="bar"><i style="width:${Math.round((t.hp / t.maxHp) * 100)}%"></i></div><b>${Math.ceil(t.hp)}/${t.maxHp}</b></div></div>
                 <div class="ins-desc">${TOWER_SPECS[t.kind].description}</div>`
              : node.isDesertRelic
                ? `<div class="ins-desc">Antiguo Obelisco Solar sepultado en la arena. Un Élite de Canterlot en el valle puede despertarlo para generar +1.4 Éter/s y defensa solar.</div>`
                : node.legacyKind
                  ? `<div class="ins-desc">Ruina heredada de Canterlot (${TOWER_SPECS[node.legacyKind].name}). Puede restaurarse con Oro de Bóveda.</div>`
                  : `<div class="ins-desc">Cimiento táctico vacío. En el Desierto requiere tropas aliadas cercanas para fortificarlo.</div>`
          }
        `;
        return;
      }
    }

    if (ins.kind === 'base') {
      const base =
        ins.id === 3 && state.canterlotBase
          ? state.canterlotBase
          : ins.id === 1
            ? state.healthyBase
            : state.infectedBase;
      const baseDesc =
        base.faction === 'canterlot'
          ? 'Último bastión sellado de la Corona en la cima del Peñón (solo accesible por la rampa única).'
          : base.faction === 'healthy'
            ? 'Si cae el Bastión, el Refugio sucumbe a la plaga.'
            : 'Destruye el Corazón del Nido para purgar el brote.';
      box.innerHTML = `
        <div class="ins-header ${base.faction}"><strong>${base.name}</strong><span>Torre Principal</span></div>
        <div class="ins-bars"><div class="bar-row"><span>VIDA</span><div class="bar"><i style="width:${Math.round((base.hp / base.maxHp) * 100)}%"></i></div><b>${Math.ceil(base.hp)}/${base.maxHp}</b></div></div>
        <div class="ins-desc">${baseDesc}</div>
      `;
      return;
    }

    if (ins.kind === 'civilian') {
      const c = state.civilians.find((x) => x.id === ins.id);
      if (c) {
        box.innerHTML = `
          <div class="ins-header healthy"><strong>${c.name}</strong><span>Civil del Refugio</span></div>
          <div class="ins-state">Rutina: <em>${AI_STATE_LABELS[c.state] ?? c.state}</em></div>
          <div class="ins-bars">
            <div class="bar-row"><span>VIDA</span><div class="bar"><i style="width:${Math.round((c.hp / c.maxHp) * 100)}%"></i></div><b>${Math.ceil(c.hp)}/${c.maxHp}</b></div>
            <div class="bar-row"><span>PÁNICO</span><div class="bar viral"><i style="width:${Math.round(c.panic)}%"></i></div><b>${Math.round(c.panic)}%</b></div>
          </div>
          <div class="ins-desc">Al juntar cajas produce Suministros. Huye al Búnker si se acercan enemigos.</div>
        `;
        return;
      }
    }

    if (ins.kind === 'fauna') {
      const f = state.fauna.find((x) => x.id === ins.id);
      if (f) {
        box.innerHTML = `
          <div class="ins-header neutral"><strong>${f.name}</strong><span>Fauna del Desierto</span></div>
          <div class="ins-state">Instinto: <em>${AI_STATE_LABELS[f.state] ?? f.state}</em></div>
          <div class="ins-bars">
            <div class="bar-row"><span>VIDA</span><div class="bar"><i style="width:${Math.round((f.hp / f.maxHp) * 100)}%"></i></div><b>${Math.ceil(f.hp)}/${f.maxHp}</b></div>
          </div>
          <div class="ins-desc">Otorga +${f.biomassValue} Biomasa (Infectados)${f.kind === 'amber_scorpion' ? ' o +15 Ámbar (Sanos)' : ''}. Se repuebla de forma natural.</div>
        `;
        return;
      }
    }

    if (ins.kind === 'vein') {
      const v = state.veins.find((x) => x.id === ins.id);
      if (v) {
        const surged = state.amberSurgeTimer > 0 && state.amberSurgeVeinId === v.id;
        box.innerHTML = `
          <div class="ins-header neutral"><strong>${v.corrupted ? 'Veta Corrupta (Esporas)' : 'Veta de Cristal Ámbar'}${surged ? ' ✦×2' : ''}</strong><span>Desierto Neutral</span></div>
          <div class="ins-state">${v.corrupted ? `Corrupción ${Math.round(v.corruptProgress)}% (Purificable)` : `Reserva: ${Math.ceil(v.amberRemaining)}/${v.amberMax}`}</div>
          <div class="ins-desc">${surged ? 'Afloramiento rico activo: extracción y producción de esporas duplicadas.' : v.corrupted ? 'Un Purificador, Faro Solar o Purga Incendiaria puede limpiarla de nuevo.' : 'Los Zapadores extraen Ámbar; los Tejedores pueden corromperla.'}</div>
        `;
        return;
      }
    }

    box.innerHTML = `
      <div class="ins-header neutral"><strong>INSPECTOR TÁCTICO</strong><span>${state.canterlotBase ? '4 Biomas · 3 Bandos' : '3 Biomas Vivos'}</span></div>
      <div class="ins-desc">
        Toca cualquier poni, élite de Canterlot, civil, fauna, reliquia, veta o nodo para inspeccionar su IA, Rango de Veteranía y estado.
      </div>
    `;
  }

  private renderChronicle(state: WorldState): void {
    const list = this.el('hud-chronicle');
    list.innerHTML = state.chronicle
      .slice(0, 4)
      .map((entry) => `<div class="chron-item ${entry.severity}">${entry.text}</div>`)
      .join('');
  }

  private showVictoryReport(state: WorldState): void {
    const modal = this.el('victory-modal');
    const isCanterlotWin = state.winner === 'canterlot';
    const isHealthyWin = state.winner === 'healthy';
    this.el('victory-title').textContent = isCanterlotWin
      ? '⚜ LA AGUJA PREVALECE · EDICTO DE CANTERLOT'
      : isHealthyWin
        ? 'CUARENTENA VICTORIOSA · EL NIDO ARDE'
        : 'EL VALLE HA CAÍDO · TRIUNFO DE LA PLAGA';
    this.el('victory-title').className = isCanterlotWin
      ? 'win-canterlot'
      : isHealthyWin
        ? 'win-healthy'
        : 'win-infected';
    this.el('victory-reason').textContent = state.victoryReason ?? '';

    const s = state.stats;
    const mins = Math.floor(state.time / 60);
    const secs = Math.floor(state.time % 60)
      .toString()
      .padStart(2, '0');

    const canterlotRow = state.canterlotBase
      ? `<div><span>Élite Canterlot / Reliquias</span><b>${s.canterlotTrained} (${s.canterlotLost} bajas) · ${s.relicsAwakened} Rel.</b></div>
         <div><span>Diplomacia Final</span><b>${state.diplomacy.canterlotRefugioStance.toUpperCase()} (${Math.round(state.diplomacy.canterlotRefugioTrust)})</b></div>`
      : '';

    this.el('victory-stats').innerHTML = `
      <div><span>Duración</span><b>${mins}:${secs} (Día ${state.dayNumber})</b></div>
      <div><span>Fase Máxima</span><b>Fase ${s.maxPhaseReached}</b></div>
      <div><span>Civiles Supervivientes</span><b>${s.civiliansAlive} / 12 (${s.civiliansLost} perdidos)</b></div>
      <div><span>Infectados Purgados</span><b>${s.infectedSlain}</b></div>
      <div><span>Bajas del Refugio</span><b>${s.healthyLost}</b></div>
      <div><span>Mutaciones en Vivo</span><b>${s.liveMutations}</b></div>
      <div><span>Sacrificios de Cuarentena</span><b>${s.quarantineExecutions}</b></div>
      <div><span>Cadáveres Incinerados</span><b>${s.corpsesIncinerated}</b></div>
      <div><span>Ámbar / Biomasa</span><b>${Math.round(s.amberHarvested)} / ${Math.round(s.biomassHarvested)}</b></div>
      <div><span>Torres / Caravanas</span><b>${s.towersBuilt} / ${s.caravansCaptured}</b></div>
      ${canterlotRow}
    `;

    modal.classList.remove('hidden');
  }

  private renderManualContent(): void {
    document.querySelectorAll<HTMLButtonElement>('[data-manual-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.manualTab === this.manualTab);
    });
    const body = this.el('manual-body');

    if (this.manualTab === 'healthy' || this.manualTab === 'infected' || this.manualTab === 'canterlot') {
      const list =
        this.manualTab === 'canterlot'
          ? CANTERLOT_UNIT_ORDER
          : this.manualTab === 'healthy'
            ? HEALTHY_UNIT_ORDER
            : INFECTED_UNIT_ORDER;
      const intro =
        this.manualTab === 'canterlot'
          ? `<div class="controls-doc" style="margin-bottom:10px;">
               <div><strong>⚜ Doctrina de los Remanentes de Canterlot:</strong> Facción de élite en el <strong>Peñón elevado (1 sola rampa)</strong> con límite de <strong>9 unidades</strong> pero calidad un orden de magnitud superior. Máscaras de peste doradas filtran 88% del contagio. <strong>Nunca construyen edificios improvisados</strong>: solo reparan/sobrecargan sus 3 monumentos del Día 0 o descienden a despertar 2 Reliquias del Desierto.</div>
             </div>`
          : '';
      body.innerHTML = `${intro}<div class="manual-grid">${list
        .map((k) => {
          const u = UNIT_SPECS[k];
          return `<div class="manual-card">
            <div class="mc-head"><strong>${u.name}</strong><span>${u.stageLabel}</span></div>
            <p>${u.description}</p>
            <div class="mc-stats">HP ${u.maxHp} · Daño ${u.attackDamage} · Arm ${u.armor} · Fase ${u.unlockPhase}</div>
          </div>`;
        })
        .join('')}</div>`;
    } else if (this.manualTab === 'towers') {
      const all = [...HEALTHY_TOWER_ORDER, ...INFECTED_TOWER_ORDER, ...CANTERLOT_TOWER_ORDER];
      body.innerHTML = `<div class="manual-grid">${all
        .map((k) => {
          const t = TOWER_SPECS[k];
          const facTxt =
            t.faction === 'canterlot'
              ? '⚜ Canterlot (Legado)'
              : t.faction === 'healthy'
                ? 'Refugio'
                : 'Nido';
          return `<div class="manual-card">
            <div class="mc-head"><strong>${t.name}</strong><span>${facTxt}</span></div>
            <p>${t.description}</p>
            <div class="mc-stats">HP ${t.maxHp} · Alcance ${t.attackRange} · Fase ${t.unlockPhase}</div>
          </div>`;
        })
        .join('')}</div>`;
    } else if (this.manualTab === 'changelog') {
      body.innerHTML = `
        <div class="controls-doc">
          <div><strong>⚜ v0.2 · LA AGUJA SELLADA (3.ª Facción, Peñón 2.5D y Ecología):</strong></div>
          <div><strong>⛰ Peñón de Canterlot 2.5D (Mapa de 3 Bandos · 4400px):</strong> Nueva montaña central elevada con <strong>una única rampa de piedra</strong> hacia la cima. Las tropas terrestres deben combatir por el cuello de botella; las unidades aéreas cruzan libremente.</div>
          <div><strong>⚜ Los Remanentes de Canterlot (6 Élites + 3 Decretos Reales):</strong> Límite de solo 9 unidades con calidad inmensa —<em>Alabardero Solar, Tirador de Bóveda, Serafín Real, Custodio Relicario, Centinela de Mármol y Comandante de la Aguja</em> (con técnica <code>[R] Juicio de la Aguja</code>)— y Decretos <code>[Q] Sello de la Puerta</code>, <code>[W] Salva de Obeliscos</code> y <code>[E] Despliegue de la Aguja</code>.</div>
          <div><strong>🏛 Infraestructura Heredada del Día 0:</strong> Canterlot jamás levanta fortificaciones nuevas; solo mantiene/sobrecarga su Puerta Real, Obelisco Solar y Bóveda Relicario, o desciende al valle a despertar <strong>2 Obeliscos del Desierto</strong> enterrados.</div>
          <div><strong>⚖ Diplomacia Viva (Canterlot ↔ Refugio):</strong> Empieza <em>Neutral</em> y evoluciona sola hacia <em>Tregua</em> (al purgar Plaga cerca del Refugio) o <em>Hostil</em> (al invadir el Peñón o dispararse), con control directo si juegas como Canterlot.</div>
          <div><strong>🦂 Ecología de Fauna del Desierto Reparada:</strong> Escorpiones de Ámbar, Escarabajos y Buitres ahora mantienen cuotas independientes por especie y repueblan madrigueras tranquilas cuando mueren defendiendo su territorio.</div>
          <hr style="border:0;border-top:1px solid #352a28;margin:4px 0;" />
          <div><strong>v0.1 · CENIZA Y HIERRO:</strong> Veteranía individual (★–★★★), técnicas activas <code>[R]</code> de Héroes Ápex, Caravanas de Canterlot, Afloramientos de Ámbar ×2 y Torres Nivel II rediseñadas.</div>
        </div>`;
    } else {
      body.innerHTML = `
        <div class="controls-doc">
          <div><strong>Controles Móvil (Táctil):</strong> Arrastra con un dedo el mapa o el minimapa · Toque corto selecciona/inspecciona ponis, Reliquias y Nodos · Usa <code>Selec. Ejército / Élite</code> + <code>Orden Táctil</code> o mantén pulsado ~0.4 s (arriba del Peñón o en el valle) para ordenar Mover/Atacar/Feromona · Usa <code>F4 · AGUJA</code> para saltar a la montaña.</div>
          <div><strong>Controles PC:</strong> <code>WASD</code> / <code>← →</code> / botón central · <code>F1/F2/F3/F4</code> Biomas y Aguja · <code>Z</code> o Rueda Zoom <code>1×/2×</code> · <code>Espacio</code> Pausa Táctica · <code>1–8</code> Tropas (o <code>1–5</code> Torres / <code>1</code> Restaurar Legado) · <code>Q/W/E</code> Habilidades/Decretos · <code>R</code> Técnica de Héroe Ápex · <code>X</code> Sacrificio de Cuarentena.</div>
          <div><strong>Sinergias Tácticas Clave:</strong> <strong>Guardias</strong> en <code>Mantener</code> ganan Muro de Escudos (+5 Armadura y -40% explosivo) · <strong>Purificadores, Faros y Obeliscos de Canterlot</strong> <em>cauterizan</em> Hinchados impidiendo que exploten · <strong>Custodios Relicario</strong> sanan y aceleran (+30%) a los élites de Canterlot · De noche, la <strong>Luz</strong> anula el bono nocturno de la Plaga.</div>
        </div>`;
    }
  }
}
