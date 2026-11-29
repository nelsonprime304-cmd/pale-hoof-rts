import { GothicAudioEngine } from './audio/gothicAudio';
import { MOUNTAIN_BASE_X, VIEW_H, VIEW_W } from './core/constants';
import { SeededRng } from './core/rng';
import { createInitialWorldState } from './core/state';
import type {
  CameraState,
  DifficultyId,
  GameMode,
  MapPreset,
  ScenarioId,
  WorldState,
} from './core/types';
import { InputController } from './input/inputController';
import { GameRenderer } from './render/renderer';
import { stepSimulation } from './sim/simulation';
import { HudController } from './ui/hudController';

const mainCanvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;

let inGame = false;
let state: WorldState = createInitialWorldState({
  mode: 'spectator',
  scenario: 'first_outbreak',
  difficulty: 'cuarentena',
  mapPreset: 'canterlot_3way',
});
let rng = new SeededRng(state.seed);
const camera: CameraState = {
  x: 1620,
  zoom: 1,
  shake: 0,
  shakeX: 0,
  shakeY: 0,
};

const renderer = new GameRenderer();
const audio = new GothicAudioEngine();

let titlePanDir = 1;

function resizeCanvas(): void {
  const stage = mainCanvas.parentElement as HTMLElement | null;
  if (!stage) return;

  if (inGame) {
    const topBar = document.getElementById('top-bar');
    const bottomDock = document.getElementById('bottom-dock');
    const topH = topBar ? Math.ceil(topBar.getBoundingClientRect().height) : 56;
    const botH = bottomDock ? Math.ceil(bottomDock.getBoundingClientRect().height) : 120;
    stage.style.top = `${topH}px`;
    stage.style.bottom = `${botH}px`;
    document.documentElement.style.setProperty('--top-bar-h', `${topH}px`);
    document.documentElement.style.setProperty('--bottom-dock-h', `${botH}px`);
  } else {
    stage.style.top = '0px';
    stage.style.bottom = '0px';
  }

  const rect = stage.getBoundingClientRect();
  // Keep exact 16:9 pixel-perfect aspect fit filling maximum available viewport
  const targetRatio = VIEW_W / VIEW_H;
  let w = Math.floor(rect.width);
  let h = Math.floor(rect.height);
  if (w / Math.max(1, h) > targetRatio) {
    w = Math.floor(h * targetRatio);
  } else {
    h = Math.floor(w / targetRatio);
  }
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  mainCanvas.style.width = `${Math.max(240, w)}px`;
  mainCanvas.style.height = `${Math.max(135, h)}px`;
  mainCanvas.width = Math.max(VIEW_W, Math.round(w * dpr));
  mainCanvas.height = Math.max(VIEW_H, Math.round(h * dpr));
}

function syncSettingsFromUi(): void {
  const dither = document.getElementById('set-dither') as HTMLInputElement | null;
  const shake = document.getElementById('set-shake') as HTMLInputElement | null;
  const gore = document.getElementById('set-gore') as HTMLInputElement | null;
  if (dither) state.settings.ditherLighting = dither.checked;
  if (shake) state.settings.screenShake = shake.checked;
  if (gore) state.settings.highGore = gore.checked;
}

function startNewMatch(opts: {
  mode: GameMode;
  scenario: ScenarioId;
  difficulty: DifficultyId;
  mapPreset?: MapPreset;
}): void {
  audio.unlock();
  input?.resetTransientInput();
  state = createInitialWorldState(opts);
  syncSettingsFromUi();
  rng = new SeededRng(state.seed);
  inGame = true;
  document.body.classList.add('in-game');
  resizeCanvas();
  requestAnimationFrame(resizeCanvas);
  camera.zoom = 1;
  camera.shake = 0;

  if (opts.mode === 'healthy') {
    camera.x = 60;
  } else if (opts.mode === 'infected') {
    camera.x = state.worldWidth - VIEW_W - 40;
  } else if (opts.mode === 'canterlot') {
    camera.x = Math.max(0, MOUNTAIN_BASE_X - VIEW_W * 0.68);
  } else {
    camera.x = state.canterlotBase ? Math.max(0, MOUNTAIN_BASE_X - VIEW_W * 0.58) : 1480;
  }
}

let input!: InputController;

const hud = new HudController({
  getState: () => state,
  getCamera: () => camera,
  getRng: () => rng,
  onStartMatch: startNewMatch,
  onReturnTitle: () => {
    inGame = false;
    input?.resetTransientInput();
    document.body.classList.remove('in-game');
    resizeCanvas();
    state = createInitialWorldState({
      mode: 'spectator',
      scenario: 'first_outbreak',
      difficulty: 'cuarentena',
      mapPreset: 'canterlot_3way',
    });
    rng = new SeededRng(state.seed);
    camera.zoom = 1;
    camera.x = 1620;
  },
  onToggleZoom: () => input.toggleZoom(),
  onToggleMute: () => audio.setMuted(!audio.isMuted()),
  isMuted: () => audio.isMuted(),
  onSetMusicVol: (v) => audio.setMusicVolume(v),
  onSetSfxVol: (v) => audio.setSfxVolume(v),
  isTouchOrderMode: () => Boolean(input?.touchOrderMode),
  onToggleTouchOrderMode: () => {
    if (input) input.touchOrderMode = !input.touchOrderMode;
  },
});

input = new InputController(mainCanvas, minimapCanvas, {
  getState: () => state,
  getCamera: () => camera,
  getRng: () => rng,
  getEdgeAlerts: () => renderer.edgeAlertHitboxes,
  isInGame: () => inGame,
  onUnlockAudio: () => audio.unlock(),
  onCloseManualIfOpen: () => hud.closeManualIfOpen(),
  onTogglePauseMenu: () => hud.togglePauseModal(),
  onHudDirty: () => hud.forceRefresh(),
});

window.addEventListener('resize', resizeCanvas);
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => resizeCanvas());
  const topEl = document.getElementById('top-bar');
  const botEl = document.getElementById('bottom-dock');
  if (topEl) ro.observe(topEl);
  if (botEl) ro.observe(botEl);
}
resizeCanvas();

// Main fixed-timestep simulation + 60fps crisp pixel-art render loop
const FIXED_DT = 1 / 60;
let lastTs = performance.now();
let accumulator = 0;
let hudTickTimer = 0;

function frame(now: number): void {
  const rawDt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
  lastTs = now;

  if (inGame) {
    input.updateCamera(rawDt);
  } else {
    // Gentle atmospheric tour across all living biomes (including El Peñón de Canterlot!) behind the Title Screen
    camera.x += titlePanDir * 38 * rawDt;
    if (camera.x >= state.worldWidth - VIEW_W - 20) {
      camera.x = state.worldWidth - VIEW_W - 20;
      titlePanDir = -1;
    } else if (camera.x <= 20) {
      camera.x = 20;
      titlePanDir = 1;
    }
  }

  // Trigger micro screen-shake on big sound events (explosions, pustule ruptures, mutations, burrow eruptions, hero skills, Celestia awakening)
  for (const ev of state.soundQueue) {
    if (
      ev.kind === 'mortar_boom' ||
      ev.kind === 'pustule_burst' ||
      ev.kind === 'mutation' ||
      ev.kind === 'burrow_rumble' ||
      ev.kind === 'hero_skill' ||
      ev.kind === 'celestia_awakening'
    ) {
      const camCenter = camera.x + (VIEW_W / camera.zoom) * 0.5;
      if (ev.kind === 'celestia_awakening' || Math.abs(ev.x - camCenter) < 520) {
        camera.shake = Math.min(
          6,
          camera.shake +
            (ev.kind === 'celestia_awakening'
              ? 5.0
              : ev.kind === 'mortar_boom' || ev.kind === 'hero_skill'
                ? 3.5
                : 2.3),
        );
      }
    }
  }

  if (camera.shake > 0) {
    camera.shake = Math.max(0, camera.shake - rawDt * 12);
    camera.shakeX = (Math.random() * 2 - 1) * camera.shake;
    camera.shakeY = (Math.random() * 2 - 1) * camera.shake;
  } else {
    camera.shakeX = 0;
    camera.shakeY = 0;
  }

  // Advance deterministic simulation
  const simMult = inGame ? state.speed : 0.75;
  accumulator += rawDt * simMult;
  let steps = 0;
  while (accumulator >= FIXED_DT && steps < 6) {
    stepSimulation(state, FIXED_DT, rng);
    accumulator -= FIXED_DT;
    steps += 1;
  }
  if (steps >= 6) accumulator = 0;

  // Spatial 3-biome audio & SFX playback
  const camCenterX = camera.x + (VIEW_W / camera.zoom) * 0.5;
  audio.update(state, camCenterX, rawDt);

  // Render crisp HD Pixel Art Frame & Interactive Minimap
  renderer.renderMainView(mainCanvas, state, camera, input.dragBox, input.hoverWorldX);
  if (inGame) {
    renderer.renderMinimap(minimapCanvas, state, camera);
    hudTickTimer += rawDt;
    if (hudTickTimer >= 0.12) {
      hudTickTimer = 0;
      hud.updateHud();
    }
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
