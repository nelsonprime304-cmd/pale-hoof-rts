import {
  ABILITY_SPECS,
  BG_LIFE_Y,
  CANTERLOT_UNIT_ORDER,
  HEALTHY_BASE_X,
  HEALTHY_TOWER_ORDER,
  HEALTHY_UNIT_ORDER,
  INFECTED_TOWER_ORDER,
  INFECTED_UNIT_ORDER,
  MOUNTAIN_BASE_X,
  MOUNTAIN_ELEVATION_PX,
  MOUNTAIN_RIGHT_X,
  RAMP_FOOT_X,
  RAMP_TOP_X,
  ROAD_TOP_Y,
  UNIT_SPECS,
  VIEW_H,
  VIEW_W,
  zToScreenY,
} from '../core/constants';
import { areFactionsHostile, getElevationOffsetY, getEntityGroundY } from '../core/diplomacy';
import type { SeededRng } from '../core/rng';
import type {
  AbilityId,
  CameraState,
  ElevationLayer,
  PlayableFaction,
  WorldState,
} from '../core/types';
import { type DragBoxState, getZoom2xSrcY } from '../render/renderer';
import {
  canTriggerAbility,
  constructTower,
  issueRightClickOrder,
  selectUnitsInRect,
  trainUnit,
  triggerAbility,
  triggerCelestiaJudgment,
  triggerHeroSkill,
} from '../sim/commands';
import { executeQuarantineSacrifice } from '../sim/contagion';

export interface InputCallbacks {
  getState: () => WorldState;
  getCamera: () => CameraState;
  getRng: () => SeededRng;
  getEdgeAlerts: () => readonly { x: number; y: number; w: number; h: number; targetWorldX: number }[];
  isInGame: () => boolean;
  onUnlockAudio: () => void;
  onCloseManualIfOpen: () => boolean;
  onTogglePauseMenu: () => void;
  onHudDirty: () => void;
}

/**
 * Complete PC + Mobile RTS Input Controller:
 * - WASD / Arrows / Middle-Drag / Minimap click-drag / Touch drag camera panning
 * - Crisp 1x / 2x Zoom via Z or Mouse Wheel (100% synced with GameRenderer vertical crop)
 * - Left-click inspect (units, civilians, fauna, build nodes, veins, bases — elevation-aware!) & Box Selection
 * - Right-click / long-press contextual Move / Focus-Fire / Pheromone orders (valley & elevated mountain)
 * - Space Tactical Pause, 1..9 Unit Hotkeys, Q/W/E Abilities, R Hero Skill, T Celestia Judgment, F1/F2/F3/F4 Jumps, X Purge
 */
export class InputController {
  private keys = new Set<string>();
  public dragBox: DragBoxState = { active: false, startX: 0, startY: 0, curX: 0, curY: 0 };
  public hoverWorldX = 640;
  public touchOrderMode = false;

  private middleDragging = false;
  private middleLastClientX = 0;
  private minimapDragging = false;
  private lmbDown = false;
  private lmbStartClientX = 0;
  private lmbStartClientY = 0;

  // Touch state for mobile play
  private touchActive = false;
  private touchMoved = false;
  private touchStartX = 0;
  private touchStartY = 0;
  private touchLastX = 0;
  private longPressTimer: number | null = null;
  private longPressFired = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private minimap: HTMLCanvasElement,
    private cb: InputCallbacks,
  ) {
    this.bindEvents();
  }

  public resetTransientInput(): void {
    this.keys.clear();
    this.touchOrderMode = false;
    this.middleDragging = false;
    this.minimapDragging = false;
    this.lmbDown = false;
    this.dragBox.active = false;
    this.touchActive = false;
    this.touchMoved = false;
    this.longPressFired = false;
    if (this.longPressTimer !== null) {
      window.clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private clientToInternal(clientX: number, clientY: number): { ix: number; iy: number; worldX: number } {
    const rect = this.canvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(1, rect.width);
    const ny = (clientY - rect.top) / Math.max(1, rect.height);
    const cam = this.cb.getCamera();

    if (cam.zoom === 1) {
      const ix = nx * VIEW_W;
      const iy = ny * VIEW_H;
      return { ix, iy, worldX: cam.x + ix };
    } else {
      // Exact match to GameRenderer 2x zoom dynamic summit/valley vertical crop!
      const srcY = getZoom2xSrcY(this.cb.getState(), cam.x);
      const ix = nx * (VIEW_W / 2);
      const iy = srcY + ny * (VIEW_H / 2);
      return { ix, iy, worldX: cam.x + ix };
    }
  }

  private bindEvents(): void {
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.middleDragging = false;
      this.minimapDragging = false;
      this.lmbDown = false;
      this.dragBox.active = false;
    });

    window.addEventListener('keydown', (e) => {
      this.cb.onUnlockAudio();
      const code = e.code;

      if (code === 'Escape' && this.cb.onCloseManualIfOpen()) {
        return;
      }
      if (!this.cb.isInGame()) return;

      const state = this.cb.getState();

      if (code === 'Escape') {
        if (state.targetingAbility) {
          state.targetingAbility = null;
          this.cb.onHudDirty();
        } else if (state.selectedNodeId !== null) {
          state.selectedNodeId = null;
          this.cb.onHudDirty();
        } else {
          this.cb.onTogglePauseMenu();
        }
        return;
      }

      if (state.paused || state.winner) return;

      this.keys.add(code);

      if (code === 'Space') {
        e.preventDefault();
        state.tacticalPause = !state.tacticalPause;
        this.cb.onHudDirty();
        return;
      }

      if (code === 'KeyZ') {
        this.toggleZoom();
        return;
      }

      // Quick biome camera jumps (F1 Refugio, F2 Desierto, F3 Nido, F4 La Aguja)
      const cam = this.cb.getCamera();
      const viewSpan = VIEW_W / cam.zoom;
      if (code === 'F1') {
        e.preventDefault();
        cam.x = 0;
        return;
      }
      if (code === 'F2') {
        e.preventDefault();
        const desertFocus = state.canterlotBase
          ? 1560
          : (state.biomeRefugioEnd + state.biomeDesiertoEnd) * 0.5;
        cam.x = Math.max(0, Math.min(state.worldWidth - viewSpan, desertFocus - viewSpan * 0.45));
        return;
      }
      if (code === 'F3') {
        e.preventDefault();
        cam.x = Math.max(0, state.worldWidth - viewSpan);
        return;
      }
      if (code === 'F4' && state.canterlotBase) {
        e.preventDefault();
        cam.x = Math.max(0, Math.min(state.worldWidth - viewSpan, MOUNTAIN_BASE_X - viewSpan * 0.65));
        return;
      }

      // Speed controls (- / = or BracketLeft / BracketRight)
      if (code === 'BracketLeft') {
        state.speed = state.speed === 2 ? 1.5 : 1;
        this.cb.onHudDirty();
        return;
      }
      if (code === 'BracketRight') {
        state.speed = state.speed === 1 ? 1.5 : 2;
        this.cb.onHudDirty();
        return;
      }

      const faction = state.playerFaction;
      if (!faction) return;

      // Digit hotkeys: construct/restore tower ONLY if an empty buildable Node is selected; otherwise fall through to train units (1..9)
      if (code.startsWith('Digit')) {
        const num = Number(code.replace('Digit', ''));
        if (state.selectedNodeId !== null) {
          const node = state.buildNodes.find((n) => n.id === state.selectedNodeId);
          if (node && !node.tower) {
            if (faction === 'canterlot' && node.legacyKind && num === 1) {
              constructTower(state, faction, node.id, node.legacyKind);
              this.cb.onHudDirty();
              return;
            }
            if (
              faction !== 'canterlot' &&
              node.elevation === 'valley' &&
              !node.isDesertRelic &&
              !node.legacyKind &&
              num >= 1 &&
              num <= 5
            ) {
              const tOrder = faction === 'healthy' ? HEALTHY_TOWER_ORDER : INFECTED_TOWER_ORDER;
              const tKind = tOrder[num - 1];
              if (tKind) {
                constructTower(state, faction, state.selectedNodeId, tKind);
                this.cb.onHudDirty();
              }
              return;
            }
          }
        }
        if (num >= 1 && num <= 9) {
          const order =
            faction === 'canterlot'
              ? CANTERLOT_UNIT_ORDER
              : faction === 'healthy'
                ? HEALTHY_UNIT_ORDER
                : INFECTED_UNIT_ORDER;
          const kind = order[num - 1];
          if (kind) {
            trainUnit(state, faction, kind, this.cb.getRng());
            this.cb.onHudDirty();
          }
        }
        return;
      }

      // Commander Ability / Royal Decree hotkeys Q / W / E
      if (code === 'KeyQ' || code === 'KeyW' || code === 'KeyE') {
        const healthyAbs: AbilityId[] = ['evacuation_bell', 'incendiary_purge', 'solar_flare'];
        const infAbs: AbilityId[] = ['hysteria_shriek', 'burrow_eruption', 'miasma_cloud'];
        const canterlotAbs: AbilityId[] = ['gate_seal', 'relic_barrage', 'spire_deploy'];
        const list =
          faction === 'canterlot'
            ? canterlotAbs
            : faction === 'healthy'
              ? healthyAbs
              : infAbs;
        const idx = code === 'KeyQ' ? 0 : code === 'KeyW' ? 1 : 2;
        const abId = list[idx]!;
        const spec = ABILITY_SPECS[abId];
        if (spec.needsTargetX) {
          if (state.targetingAbility === abId) {
            state.targetingAbility = null;
          } else if (canTriggerAbility(state, faction, abId).ok) {
            state.targetingAbility = abId;
          } else {
            state.targetingAbility = null;
          }
        } else {
          triggerAbility(state, faction, abId, this.hoverWorldX, this.cb.getRng());
        }
        this.cb.onHudDirty();
        return;
      }

      // Active Apex Hero Signature Skill hotkey [R]
      if (code === 'KeyR') {
        if (triggerHeroSkill(state, faction, this.cb.getRng())) {
          this.cb.onHudDirty();
        }
        return;
      }

      // Phase IV / Siege Crisis Awakening of Princess Celestia hotkey [T]
      if (code === 'KeyT') {
        if (triggerCelestiaJudgment(state, this.cb.getRng(), faction)) {
          this.cb.onHudDirty();
        }
        return;
      }

      // Grim Quarantine Sacrifice hotkey X on inspected infected Healthy unit
      if (code === 'KeyX' && faction === 'healthy' && state.inspected.kind === 'unit') {
        if (executeQuarantineSacrifice(state, state.inspected.id, this.cb.getRng())) {
          this.cb.onHudDirty();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Main canvas mouse controls
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      this.cb.onUnlockAudio();
      if (!this.cb.isInGame()) return;
      const state = this.cb.getState();
      if (state.paused || state.winner) return;

      const pos = this.clientToInternal(e.clientX, e.clientY);
      this.hoverWorldX = pos.worldX;

      // Middle click drag pans camera smoothly
      if (e.button === 1) {
        e.preventDefault();
        this.middleDragging = true;
        this.middleLastClientX = e.clientX;
        return;
      }

      // Right-click: cancel ability targeting OR issue RTS contextual order!
      if (e.button === 2) {
        if (state.targetingAbility) {
          state.targetingAbility = null;
          this.cb.onHudDirty();
          return;
        }
        if (state.playerFaction) {
          const enemy = this.findHostileUnitAt(state, pos.worldX, pos.iy, state.playerFaction);
          const elev = enemy ? enemy.elevation : this.detectClickElevation(state, pos.worldX, pos.iy);
          issueRightClickOrder(state, state.playerFaction, pos.worldX, enemy ? enemy.id : null, elev);
          this.cb.onHudDirty();
        }
        return;
      }

      // Left-click: deploy targeted ability (elevation-aware!) OR start selection / box drag
      if (e.button === 0) {
        if (state.targetingAbility && state.playerFaction) {
          const targetElev = this.detectClickElevation(state, pos.worldX, pos.iy);
          triggerAbility(state, state.playerFaction, state.targetingAbility, pos.worldX, this.cb.getRng(), targetElev);
          this.cb.onHudDirty();
          return;
        }
        this.lmbDown = true;
        this.lmbStartClientX = e.clientX;
        this.lmbStartClientY = e.clientY;
        this.dragBox.startX = pos.ix;
        this.dragBox.startY = pos.iy;
        this.dragBox.curX = pos.ix;
        this.dragBox.curY = pos.iy;
        this.dragBox.active = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.cb.isInGame()) return;
      const state = this.cb.getState();
      const cam = this.cb.getCamera();
      const viewSpan = VIEW_W / cam.zoom;

      if (this.middleDragging) {
        const dx = e.clientX - this.middleLastClientX;
        this.middleLastClientX = e.clientX;
        const pxPerClient = viewSpan / Math.max(1, this.canvas.getBoundingClientRect().width);
        cam.x = Math.max(0, Math.min(state.worldWidth - viewSpan, cam.x - dx * pxPerClient));
        return;
      }

      if (this.minimapDragging) {
        this.panCameraFromMinimap(e.clientX);
        return;
      }

      const pos = this.clientToInternal(e.clientX, e.clientY);
      this.hoverWorldX = pos.worldX;

      if (this.lmbDown) {
        const dist = Math.hypot(e.clientX - this.lmbStartClientX, e.clientY - this.lmbStartClientY);
        if (dist > 7) {
          this.dragBox.active = true;
          this.dragBox.curX = pos.ix;
          this.dragBox.curY = pos.iy;
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 1) this.middleDragging = false;
      if (e.button === 0) {
        this.minimapDragging = false;
        if (this.lmbDown && this.cb.isInGame()) {
          const state = this.cb.getState();
          const cam = this.cb.getCamera();
          const pos = this.clientToInternal(e.clientX, e.clientY);
          if (this.dragBox.active && state.playerFaction) {
            selectUnitsInRect(
              state,
              state.playerFaction,
              cam.x + this.dragBox.startX,
              cam.x + this.dragBox.curX,
              this.dragBox.startY,
              this.dragBox.curY,
              e.shiftKey,
            );
            state.selectedNodeId = null;
          } else if (!this.tryClickEdgeAlert(e.clientX, e.clientY)) {
            this.handleSingleClickInspect(state, pos.worldX, pos.iy, e.shiftKey);
          }
          this.cb.onHudDirty();
        }
        this.lmbDown = false;
        this.dragBox.active = false;
      }
    });

    // Mouse wheel toggles crisp 1x <-> 2x pixel zoom
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.cb.isInGame()) return;
        e.preventDefault();
        const cam = this.cb.getCamera();
        const desired: 1 | 2 = e.deltaY < 0 ? 2 : 1;
        if (cam.zoom !== desired) {
          this.setZoom(desired);
        }
      },
      { passive: false },
    );

    // Interactive Minimap click & drag panning
    this.minimap.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.cb.isInGame()) return;
      this.cb.onUnlockAudio();
      this.minimapDragging = true;
      this.panCameraFromMinimap(e.clientX);
    });

    this.minimap.addEventListener(
      'touchstart',
      (e) => {
        if (!this.cb.isInGame() || e.touches.length === 0) return;
        e.preventDefault();
        this.cb.onUnlockAudio();
        this.panCameraFromMinimap(e.touches[0]!.clientX);
      },
      { passive: false },
    );
    this.minimap.addEventListener(
      'touchmove',
      (e) => {
        if (!this.cb.isInGame() || e.touches.length === 0) return;
        e.preventDefault();
        this.panCameraFromMinimap(e.touches[0]!.clientX);
      },
      { passive: false },
    );

    // Touch controls for main Battlefield Canvas
    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        this.cb.onUnlockAudio();
        if (!this.cb.isInGame()) return;
        if (e.touches.length !== 1) {
          // Cancel pending long-press cleanly on multi-touch
          if (this.longPressTimer !== null) {
            window.clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
          }
          this.touchActive = false;
          return;
        }
        const state = this.cb.getState();
        if (state.paused || state.winner) return;

        e.preventDefault();
        const t = e.touches[0]!;
        this.touchActive = true;
        this.touchMoved = false;
        this.longPressFired = false;
        this.touchStartX = t.clientX;
        this.touchStartY = t.clientY;
        this.touchLastX = t.clientX;

        const pos = this.clientToInternal(t.clientX, t.clientY);
        this.hoverWorldX = pos.worldX;

        if (this.longPressTimer !== null) window.clearTimeout(this.longPressTimer);
        this.longPressTimer = window.setTimeout(() => {
          if (!this.touchActive || this.touchMoved) return;
          const curState = this.cb.getState();
          // Never issue a move/pheromone order when the player is holding to aim an ability!
          if (curState.targetingAbility) return;
          this.longPressFired = true;
          if (curState.playerFaction) {
            const enemy = this.findHostileUnitAt(curState, pos.worldX, pos.iy, curState.playerFaction);
            const elev = enemy ? enemy.elevation : this.detectClickElevation(curState, pos.worldX, pos.iy);
            issueRightClickOrder(
              curState,
              curState.playerFaction,
              pos.worldX,
              enemy ? enemy.id : null,
              elev,
            );
            this.cb.onHudDirty();
          }
        }, 380);
      },
      { passive: false },
    );

    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (!this.touchActive || !this.cb.isInGame()) return;
        if (e.touches.length !== 1) {
          if (this.longPressTimer !== null) {
            window.clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
          }
          return;
        }
        e.preventDefault();
        const t = e.touches[0]!;
        const dxTotal = Math.hypot(t.clientX - this.touchStartX, t.clientY - this.touchStartY);
        if (dxTotal > 9) {
          this.touchMoved = true;
          if (this.longPressTimer !== null) {
            window.clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
          }
        }
        if (this.touchMoved) {
          const dx = t.clientX - this.touchLastX;
          this.touchLastX = t.clientX;
          const state = this.cb.getState();
          const cam = this.cb.getCamera();
          const viewSpan = VIEW_W / cam.zoom;
          const pxPerClient = viewSpan / Math.max(1, this.canvas.getBoundingClientRect().width);
          cam.x = Math.max(0, Math.min(state.worldWidth - viewSpan, cam.x - dx * pxPerClient));
        }
      },
      { passive: false },
    );

    const cancelTouch = () => {
      if (this.longPressTimer !== null) {
        window.clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
      this.touchActive = false;
    };

    this.canvas.addEventListener('touchcancel', cancelTouch, { passive: true });

    this.canvas.addEventListener(
      'touchend',
      (e) => {
        if (this.longPressTimer !== null) {
          window.clearTimeout(this.longPressTimer);
          this.longPressTimer = null;
        }
        if (!this.touchActive || !this.cb.isInGame()) return;
        this.touchActive = false;

        if (this.touchMoved || this.longPressFired) return;
        const touch = e.changedTouches[0];
        if (!touch) return;
        const state = this.cb.getState();
        if (state.paused || state.winner) return;

        if (this.tryClickEdgeAlert(touch.clientX, touch.clientY)) return;

        const pos = this.clientToInternal(touch.clientX, touch.clientY);
        this.hoverWorldX = pos.worldX;

        if (state.targetingAbility && state.playerFaction) {
          const targetElev = this.detectClickElevation(state, pos.worldX, pos.iy);
          triggerAbility(state, state.playerFaction, state.targetingAbility, pos.worldX, this.cb.getRng(), targetElev);
          this.cb.onHudDirty();
          return;
        }

        if (this.touchOrderMode && state.playerFaction) {
          const enemy = this.findHostileUnitAt(state, pos.worldX, pos.iy, state.playerFaction);
          const elev = enemy ? enemy.elevation : this.detectClickElevation(state, pos.worldX, pos.iy);
          issueRightClickOrder(
            state,
            state.playerFaction,
            pos.worldX,
            enemy ? enemy.id : null,
            elev,
          );
          this.touchOrderMode = false;
          this.cb.onHudDirty();
          return;
        }

        this.handleSingleClickInspect(state, pos.worldX, pos.iy, false);
        this.cb.onHudDirty();
      },
      { passive: false },
    );
  }

  private detectClickElevation(state: WorldState, worldX: number, iy: number): ElevationLayer {
    if (!state.canterlotBase) return 'valley';
    // Ascending stone ramp polygon (RAMP_FOOT_X -> RAMP_TOP_X): follow actual slope surface
    if (worldX >= RAMP_FOOT_X - 8 && worldX <= RAMP_TOP_X) {
      const t = Math.max(0, Math.min(1, (worldX - RAMP_FOOT_X) / Math.max(1, RAMP_TOP_X - RAMP_FOOT_X)));
      const rampSurfaceY = ROAD_TOP_Y - t * MOUNTAIN_ELEVATION_PX;
      if (iy <= rampSurfaceY + 14) {
        return 'mountain';
      }
      return 'valley';
    }
    // Elevated Summit Plateau (RAMP_TOP_X -> MOUNTAIN_RIGHT_X): iy <= 198 hits Summit/Aguja; iy > 198 hits Valley road underneath!
    if (worldX > RAMP_TOP_X && worldX <= MOUNTAIN_RIGHT_X + 18 && iy <= 198) {
      return 'mountain';
    }
    return 'valley';
  }

  private tryClickEdgeAlert(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(1, rect.width);
    const ny = (clientY - rect.top) / Math.max(1, rect.height);
    const state = this.cb.getState();
    for (const box of this.cb.getEdgeAlerts()) {
      if (nx >= box.x && nx <= box.x + box.w && ny >= box.y && ny <= box.y + box.h) {
        const cam = this.cb.getCamera();
        const viewSpan = VIEW_W / cam.zoom;
        cam.x = Math.max(0, Math.min(state.worldWidth - viewSpan, box.targetWorldX - viewSpan * 0.5));
        return true;
      }
    }
    return false;
  }

  public toggleZoom(): void {
    const cam = this.cb.getCamera();
    this.setZoom(cam.zoom === 1 ? 2 : 1);
  }

  private setZoom(next: 1 | 2): void {
    const state = this.cb.getState();
    const cam = this.cb.getCamera();
    const oldSpan = VIEW_W / cam.zoom;
    const center = cam.x + oldSpan * 0.5;
    cam.zoom = next;
    const newSpan = VIEW_W / cam.zoom;
    cam.x = Math.max(0, Math.min(state.worldWidth - newSpan, center - newSpan * 0.5));
    this.cb.onHudDirty();
  }

  private panCameraFromMinimap(clientX: number): void {
    const rect = this.minimap.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const state = this.cb.getState();
    const cam = this.cb.getCamera();
    const viewSpan = VIEW_W / cam.zoom;
    cam.x = Math.max(0, Math.min(state.worldWidth - viewSpan, nx * state.worldWidth - viewSpan * 0.5));
  }

  private handleSingleClickInspect(
    state: WorldState,
    worldX: number,
    iy: number,
    additive: boolean,
  ): void {
    const hitUnit = this.findUnitAt(state, worldX, iy, null);
    if (hitUnit) {
      if (!additive) {
        for (const u of state.units) u.selected = false;
      }
      if (state.playerFaction && hitUnit.faction === state.playerFaction) {
        hitUnit.selected = true;
      }
      state.selectedNodeId = null;
      state.inspected = { kind: 'unit', id: hitUnit.id };
      return;
    }

    // Elevation-aware Build Node & Tall Tower hitbox (picks closest vertical match across Mountain & Valley!)
    let bestNode: WorldState['buildNodes'][number] | null = null;
    let bestNodeDist = Infinity;
    for (const node of state.buildNodes) {
      const elevY = getElevationOffsetY(node.elevation, node.x);
      const baseY = ROAD_TOP_Y - elevY;
      if (Math.abs(node.x - worldX) <= 28 && iy >= baseY - 72 && iy <= baseY + 26) {
        const d = Math.hypot(node.x - worldX, baseY - 22 - iy);
        if (d < bestNodeDist) {
          bestNodeDist = d;
          bestNode = node;
        }
      }
    }
    if (bestNode) {
      if (!additive) for (const u of state.units) u.selected = false;
      state.selectedNodeId = bestNode.id;
      state.inspected = { kind: 'node', id: bestNode.id };
      return;
    }

    for (const civ of state.civilians) {
      if (civ.sheltered || civ.state === 'dead') continue;
      const cy = BG_LIFE_Y + civ.z * 14 - 12;
      if (Math.abs(civ.x - worldX) <= 16 && Math.abs(cy - iy) <= 18) {
        state.selectedNodeId = null;
        state.inspected = { kind: 'civilian', id: civ.id };
        return;
      }
    }

    for (const f of state.fauna) {
      const fy = zToScreenY(f.z) - f.altitude - 8;
      if (Math.abs(f.x - worldX) <= 18 && Math.abs(fy - iy) <= 18) {
        state.selectedNodeId = null;
        state.inspected = { kind: 'fauna', id: f.id };
        return;
      }
    }

    for (const v of state.veins) {
      const vy = zToScreenY(v.z) - 8;
      if (Math.abs(v.x - worldX) <= 20 && Math.abs(vy - iy) <= 20) {
        state.selectedNodeId = null;
        state.inspected = { kind: 'vein', id: v.id };
        return;
      }
    }

    if (Math.abs(HEALTHY_BASE_X - worldX) <= 44 && iy > 90 && iy < 260) {
      state.selectedNodeId = null;
      state.inspected = { kind: 'base', id: 1 };
      return;
    }
    if (Math.abs(state.infectedBase.x - worldX) <= 46 && iy > 90 && iy < 260) {
      state.selectedNodeId = null;
      state.inspected = { kind: 'base', id: 2 };
      return;
    }
    if (
      state.canterlotBase &&
      Math.abs(state.canterlotBase.x - worldX) <= 48 &&
      iy > 25 &&
      iy < 210
    ) {
      state.selectedNodeId = null;
      state.inspected = { kind: 'base', id: 3 };
      return;
    }

    if (!additive) {
      for (const u of state.units) u.selected = false;
    }
    state.selectedNodeId = null;
    state.inspected = { kind: null, id: 0 };
  }

  private findHostileUnitAt(
    state: WorldState,
    worldX: number,
    iy: number,
    actorFaction: PlayableFaction,
  ) {
    let best = null;
    let bestDist = Infinity;
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      if (!areFactionsHostile(state, actorFaction, u.faction)) continue;
      const spec = UNIT_SPECS[u.kind];
      const centerOffY = u.kind === 'apex_chimera' ? 26 : spec.isHero ? 18 : 13;
      const uy = getEntityGroundY(u.z, u.elevation, u.x) - u.altitude - centerOffY;
      const hitRadius = spec.radius + (u.kind === 'apex_chimera' ? 16 : 12);
      const d = Math.hypot(u.x - worldX, uy - iy);
      if (d <= hitRadius && d < bestDist) {
        bestDist = d;
        best = u;
      }
    }
    return best;
  }

  private findUnitAt(
    state: WorldState,
    worldX: number,
    iy: number,
    factionFilter: PlayableFaction | null,
  ) {
    let best = null;
    let bestDist = Infinity;
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      if (factionFilter && u.faction !== factionFilter) continue;
      const spec = UNIT_SPECS[u.kind];
      const centerOffY = u.kind === 'apex_chimera' ? 26 : spec.isHero ? 18 : 13;
      const uy = getEntityGroundY(u.z, u.elevation, u.x) - u.altitude - centerOffY;
      const hitRadius = spec.radius + (u.kind === 'apex_chimera' ? 16 : 12);
      const d = Math.hypot(u.x - worldX, uy - iy);
      if (d <= hitRadius && d < bestDist) {
        bestDist = d;
        best = u;
      }
    }
    return best;
  }

  /**
   * Smooth frame-based camera keyboard panning (works even during Tactical Pause!).
   */
  updateCamera(dt: number): void {
    const state = this.cb.getState();
    const cam = this.cb.getCamera();
    const viewSpan = VIEW_W / cam.zoom;
    const speed = cam.zoom === 2 ? 320 : 480;

    let move = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move += 1;
    if (move !== 0) {
      cam.x = Math.max(0, Math.min(state.worldWidth - viewSpan, cam.x + move * speed * dt));
    }
  }
}
