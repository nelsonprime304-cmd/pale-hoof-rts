import { MOUNTAIN_RIGHT_X, RAMP_FOOT_X } from '../core/constants';
import type { SoundEvent, WorldState } from '../core/types';

/**
 * Spatial Gothic-Organic Procedural Web Audio Engine (Zero external asset dependencies).
 * - Smoothly crossfades up to 4 distinct biome ambiences as the camera pans:
 *   Refugio (hearth fire) | Desierto (sand wind) | Peñón de Canterlot (high mountain cathedral gale) | Nido (wet organic pulse).
 * - Adaptive Dark Gothic Soundtrack (D harmonic minor organ/cello drone + sparse mournful bells + night war-drums).
 * - Full visceral SFX bank stereo-panned and distance-attenuated relative to camera position.
 */
export class GothicAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambGain: GainNode | null = null;

  private refugioGain: GainNode | null = null;
  private desertGain: GainNode | null = null;
  private canterlotGain: GainNode | null = null;
  private nestGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private initialized = false;
  private muted = false;
  private musicVolume = 0.45;
  private sfxVolume = 0.72;
  private musicTimer = 0;
  private noteIndex = 0;
  private sfxLastPlayed = new Map<string, number>();

  unlock(): void {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.005;
    comp.release.value = 0.14;
    comp.connect(ctx.destination);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.85;
    this.masterGain.connect(comp);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.musicVolume;
    this.musicGain.connect(this.masterGain);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this.sfxVolume;
    this.sfxGain.connect(this.masterGain);

    this.ambGain = ctx.createGain();
    this.ambGain.gain.value = 0.36 * this.sfxVolume;
    this.ambGain.connect(this.masterGain);

    this.noiseBuffer = this.createNoiseBuffer(ctx, 2.5);
    this.setupBiomeAmbience(ctx);
    this.initialized = true;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMusicVolume(v: number): void {
    this.musicVolume = Math.max(0, Math.min(1, v));
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.05);
    }
  }

  setSfxVolume(v: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.05);
    }
    if (this.ambGain && this.ctx) {
      this.ambGain.gain.setTargetAtTime(0.36 * this.sfxVolume, this.ctx.currentTime, 0.05);
    }
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private setupBiomeAmbience(ctx: AudioContext): void {
    if (!this.ambGain || !this.noiseBuffer) return;

    // 1. Refugio: Warm low campfire crackle & sheltering hearth hum
    const refSrc = ctx.createBufferSource();
    refSrc.buffer = this.noiseBuffer;
    refSrc.loop = true;
    const refFilter = ctx.createBiquadFilter();
    refFilter.type = 'bandpass';
    refFilter.frequency.value = 340;
    refFilter.Q.value = 1.4;
    this.refugioGain = ctx.createGain();
    this.refugioGain.gain.value = 0.28;
    refSrc.connect(refFilter);
    refFilter.connect(this.refugioGain);
    this.refugioGain.connect(this.ambGain);
    refSrc.start();

    // 2. Desierto Neutral: Dry hollow sweeping canyon wind
    const desSrc = ctx.createBufferSource();
    desSrc.buffer = this.noiseBuffer;
    desSrc.loop = true;
    const desFilter = ctx.createBiquadFilter();
    desFilter.type = 'bandpass';
    desFilter.frequency.value = 620;
    desFilter.Q.value = 3.2;
    const desLfo = ctx.createOscillator();
    desLfo.frequency.value = 0.16;
    const desLfoGain = ctx.createGain();
    desLfoGain.gain.value = 220;
    desLfo.connect(desLfoGain);
    desLfoGain.connect(desFilter.frequency);
    this.desertGain = ctx.createGain();
    this.desertGain.gain.value = 0.0;
    desSrc.connect(desFilter);
    desFilter.connect(this.desertGain);
    this.desertGain.connect(this.ambGain);
    desSrc.start();
    desLfo.start();

    // 3. Peñón de Canterlot (4th Biome): High cold marble-spire gale + subtle resonant cathedral hum
    const cantSrc = ctx.createBufferSource();
    cantSrc.buffer = this.noiseBuffer;
    cantSrc.loop = true;
    const cantFilter = ctx.createBiquadFilter();
    cantFilter.type = 'bandpass';
    cantFilter.frequency.value = 1160;
    cantFilter.Q.value = 4.6;
    const cantLfo = ctx.createOscillator();
    cantLfo.frequency.value = 0.09;
    const cantLfoGain = ctx.createGain();
    cantLfoGain.gain.value = 180;
    cantLfo.connect(cantLfoGain);
    cantLfoGain.connect(cantFilter.frequency);
    this.canterlotGain = ctx.createGain();
    this.canterlotGain.gain.value = 0.0;
    cantSrc.connect(cantFilter);
    cantFilter.connect(this.canterlotGain);
    this.canterlotGain.connect(this.ambGain);
    cantSrc.start();
    cantLfo.start();

    // 4. Zona Infectada (El Nido): Deep throbbing organic rumble + wet resonance
    const nestOsc = ctx.createOscillator();
    nestOsc.type = 'sawtooth';
    nestOsc.frequency.value = 46;
    const nestFilter = ctx.createBiquadFilter();
    nestFilter.type = 'lowpass';
    nestFilter.frequency.value = 120;
    const nestLfo = ctx.createOscillator();
    nestLfo.frequency.value = 0.85;
    const nestLfoGain = ctx.createGain();
    nestLfoGain.gain.value = 45;
    nestLfo.connect(nestLfoGain);
    nestLfoGain.connect(nestFilter.frequency);
    this.nestGain = ctx.createGain();
    this.nestGain.gain.value = 0.0;
    nestOsc.connect(nestFilter);
    nestFilter.connect(this.nestGain);
    this.nestGain.connect(this.ambGain);
    nestOsc.start();
    nestLfo.start();
  }

  /**
   * Called once per animation frame: updates biome spatial ambience, adaptive gothic music,
   * and drains all SoundEvents emitted by the simulation!
   */
  update(state: WorldState, camCenterX: number, dt: number): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') {
      state.soundQueue.length = 0;
      return;
    }

    const now = this.ctx.currentTime;

    // 1. Crossfade up to 4 spatial biome ambient layers smoothly by camera X!
    const refWeight = Math.max(0, Math.min(1, 1 - (camCenterX - (state.biomeRefugioEnd - 240)) / 420));
    const nestWeight = Math.max(0, Math.min(1, (camCenterX - (state.biomeDesiertoEnd - 220)) / 420));
    const canterlotCenter = (RAMP_FOOT_X + MOUNTAIN_RIGHT_X) * 0.5;
    const canterlotWeight = state.canterlotBase
      ? Math.max(0, Math.min(1, 1 - Math.abs(camCenterX - canterlotCenter) / 480))
      : 0;
    const desWeight = Math.max(0, 1 - refWeight - nestWeight) * (1 - canterlotWeight * 0.55);
    const stormBoost = state.weather === 'sandstorm' ? 1.85 : 1.0;

    this.refugioGain?.gain.setTargetAtTime(refWeight * 0.32, now, 0.25);
    this.desertGain?.gain.setTargetAtTime(desWeight * 0.42 * stormBoost, now, 0.25);
    this.canterlotGain?.gain.setTargetAtTime(canterlotWeight * 0.28, now, 0.3);
    this.nestGain?.gain.setTargetAtTime(nestWeight * 0.36, now, 0.25);

    // 2. Adaptive Gothic Soundtrack (D harmonic minor mournful strings/organ + combat war drums)
    if (!state.paused) {
      this.musicTimer -= dt;
      if (this.musicTimer <= 0) {
        const fightingUnits = state.units.filter((u) => u.state === 'fighting' || u.state === 'frenzy').length;
        const intense = state.isNight || fightingUnits >= 4 || state.outbreakPhase >= 3;
        this.musicTimer = intense ? 1.45 : 2.3;
        this.playGothicMusicStep(intense, state.isNight);
      }
    }

    // 3. Play queued SoundEvents spatially panned to camera!
    for (const ev of state.soundQueue) {
      this.playSoundEvent(ev, camCenterX);
    }
    state.soundQueue.length = 0;
  }

  private playGothicMusicStep(intense: boolean, isNight: boolean): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    // D harmonic minor gothic intervals: D2, F2, G2, A2, Bb2, C#3, D3, A1
    const bassNotes = [73.42, 73.42, 87.31, 69.3, 82.41, 65.41, 58.27, 55.0];
    const leadNotes = [293.66, 349.23, 329.63, 277.18, 293.66, 440.0, 466.16, 329.63];

    const step = this.noteIndex % bassNotes.length;
    this.noteIndex += 1;

    // Dark bowed cello / funeral organ drone
    const drone = this.ctx.createOscillator();
    drone.type = 'sawtooth';
    drone.frequency.value = bassNotes[step]! * (isNight ? 0.5 : 1);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = intense ? 320 : 210;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(intense ? 0.16 : 0.11, now + 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
    drone.connect(lp);
    lp.connect(g);
    g.connect(this.musicGain);
    drone.start(now);
    drone.stop(now + 2.5);

    // Sparse mournful gothic bell / cathedral chime on alternating beats
    if (step % 2 === 0) {
      const bell = this.ctx.createOscillator();
      bell.type = 'triangle';
      bell.frequency.value = leadNotes[step]!;
      const bg = this.ctx.createGain();
      bg.gain.setValueAtTime(0.001, now);
      bg.gain.linearRampToValueAtTime(0.07, now + 0.04);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
      bell.connect(bg);
      bg.connect(this.musicGain);
      bell.start(now);
      bell.stop(now + 2.2);
    }

    // Low war drum pulse during Night or intense combat
    if (intense) {
      const drum = this.ctx.createOscillator();
      drum.type = 'sine';
      drum.frequency.setValueAtTime(92, now);
      drum.frequency.exponentialRampToValueAtTime(34, now + 0.24);
      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime(0.24, now);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      drum.connect(dg);
      dg.connect(this.musicGain);
      drum.start(now);
      drum.stop(now + 0.34);
    }
  }

  private playSoundEvent(ev: SoundEvent, camCenterX: number): void {
    if (!this.ctx || !this.sfxGain) return;

    // Throttle rapid overlapping identical combat SFX to prevent audio mud
    const nowMs = performance.now();
    const minGap =
      ev.kind === 'mine_clink'
        ? 120
        : ev.kind === 'melee_clang' || ev.kind === 'bite' || ev.kind === 'crossbow' || ev.kind === 'flesh_tear'
          ? 65
          : 25;
    const prevMs = this.sfxLastPlayed.get(ev.kind) ?? 0;
    if (nowMs - prevMs < minGap) return;
    this.sfxLastPlayed.set(ev.kind, nowMs);

    const dist = Math.abs(ev.x - camCenterX);
    const globalSound =
      ev.kind === 'evacuation_bell' ||
      ev.kind === 'hysteria_shriek' ||
      ev.kind === 'threat_horn' ||
      ev.kind === 'ui_click' ||
      ev.kind === 'phase_shift' ||
      ev.kind === 'objective_capture' ||
      ev.kind === 'diplomacy_shift' ||
      ev.kind === 'dialogue_chime' ||
      ev.kind === 'lunar_vigil' ||
      ev.kind === 'celestia_awakening';
    const semiGlobal =
      ev.kind === 'burrow_rumble' ||
      ev.kind === 'mutation' ||
      ev.kind === 'hero_skill' ||
      ev.kind === 'canterlot_chime';

    const rawAtten = Math.max(0, 1 - dist / 780);
    const atten = globalSound ? 1 : semiGlobal ? Math.max(0.36, rawAtten) : rawAtten;
    if (atten <= 0.04) return;

    const vol = atten * (ev.volume ?? 1);
    const panVal = globalSound ? 0 : Math.max(-0.85, Math.min(0.85, (ev.x - camCenterX) / 420));
    const jit = 0.93 + Math.random() * 0.14; // subtle +-7% organic pitch variation

    const out = this.ctx.createGain();
    out.gain.value = vol;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = panVal;
      out.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      out.connect(this.sfxGain);
    }

    const now = this.ctx.currentTime;
    switch (ev.kind) {
      case 'crossbow':
        this.tone(out, 'triangle', 460 * jit, 130 * jit, 0.09, 0.22);
        this.noiseBurst(out, 1800, 0.06, 0.14);
        break;
      case 'melee_clang':
        this.tone(out, 'square', 920 * jit, 410 * jit, 0.11, 0.14);
        this.tone(out, 'triangle', 1420 * jit, 620 * jit, 0.13, 0.12);
        break;
      case 'flesh_tear':
      case 'bite':
        this.noiseBurst(out, 520 * jit, 0.14, 0.26);
        this.tone(out, 'sawtooth', 165 * jit, 58, 0.14, 0.2);
        break;
      case 'pustule_burst':
        this.noiseBurst(out, 360, 0.28, 0.38);
        this.tone(out, 'sawtooth', 140 * jit, 36, 0.28, 0.3);
        break;
      case 'mortar_boom':
        this.noiseBurst(out, 190, 0.45, 0.48);
        this.tone(out, 'sine', 115, 28, 0.45, 0.46);
        break;
      case 'beam_purge':
        this.tone(out, 'sawtooth', 520 * jit, 260, 0.24, 0.18);
        this.tone(out, 'triangle', 780 * jit, 440, 0.22, 0.14);
        break;
      case 'cough':
        this.noiseBurst(out, 740, 0.09, 0.18);
        this.tone(out, 'sawtooth', 190 * jit, 110, 0.09, 0.12);
        break;
      case 'mutation':
        this.tone(out, 'sawtooth', 95, 310, 0.42, 0.28);
        this.noiseBurst(out, 420, 0.45, 0.34);
        break;
      case 'burrow_rumble':
        // Seismic sub-bass earth cracking + wet organic tearing telegraph!
        this.tone(out, 'sine', 68, 28, 0.95, 0.44, 0);
        this.noiseBurst(out, 160, 0.85, 0.38);
        this.tone(out, 'sawtooth', 92, 46, 0.55, 0.22, 0.22);
        break;
      case 'threat_horn':
        // Deep ominous quarantine brass horn warning!
        this.tone(out, 'sawtooth', 146.8, 138, 0.65, 0.24, 0);
        this.tone(out, 'triangle', 220, 207, 0.65, 0.16, 0);
        this.tone(out, 'sawtooth', 130.8, 124, 0.7, 0.22, 0.35);
        break;
      case 'incinerate':
        this.noiseBurst(out, 680 * jit, 0.28, 0.22);
        this.tone(out, 'triangle', 260, 120, 0.22, 0.12);
        break;
      case 'wall_bonk':
        this.tone(out, 'triangle', 210 * jit, 74, 0.12, 0.34);
        this.noiseBurst(out, 480, 0.07, 0.16);
        break;
      case 'clown_giggle':
        this.tone(out, 'triangle', 540 * jit, 390, 0.07, 0.16, 0);
        this.tone(out, 'triangle', 480 * jit, 310, 0.08, 0.16, 0.09);
        this.tone(out, 'triangle', 420 * jit, 250, 0.09, 0.14, 0.19);
        break;
      case 'civilian_panic':
        this.tone(out, 'sawtooth', 620 * jit, 410, 0.22, 0.18);
        break;
      case 'evacuation_bell':
        this.tone(out, 'sine', 293.66, 290, 1.4, 0.34, 0);
        this.tone(out, 'triangle', 587.3, 580, 0.9, 0.16, 0);
        this.tone(out, 'sine', 293.66, 290, 1.4, 0.3, 0.55);
        break;
      case 'hysteria_shriek': {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.linearRampToValueAtTime(940, now + 0.22);
        osc.frequency.exponentialRampToValueAtTime(220, now + 0.85);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.01, now);
        g.gain.linearRampToValueAtTime(0.24, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.92);
        break;
      }
      case 'fire_purge':
        this.noiseBurst(out, 420, 0.65, 0.36);
        this.tone(out, 'sine', 150, 42, 0.45, 0.3);
        break;
      case 'build_wood':
        this.tone(out, 'triangle', 260, 120, 0.1, 0.24, 0);
        this.tone(out, 'triangle', 320, 150, 0.1, 0.22, 0.11);
        break;
      case 'build_flesh':
        this.noiseBurst(out, 320, 0.24, 0.28);
        this.tone(out, 'sine', 125, 62, 0.25, 0.26);
        break;
      case 'mine_clink':
        this.tone(out, 'square', 1320 * jit, 880, 0.06, 0.09);
        break;
      case 'heal_chime':
        this.tone(out, 'sine', 523 * jit, 659 * jit, 0.22, 0.12);
        break;
      case 'quarantine_exec':
        this.noiseBurst(out, 980, 0.14, 0.34);
        this.tone(out, 'sine', 140, 40, 0.2, 0.32);
        break;
      case 'phase_shift':
        this.tone(out, 'sawtooth', 146.8, 110, 0.9, 0.22);
        this.tone(out, 'triangle', 220, 164.8, 0.9, 0.18);
        break;
      case 'veteran_rank':
        // Solemn gothic medal fifth chime
        this.tone(out, 'triangle', 293.66, 293.66, 0.22, 0.18, 0);
        this.tone(out, 'triangle', 440.0, 440.0, 0.26, 0.18, 0.1);
        this.tone(out, 'sine', 587.33, 584.0, 0.42, 0.2, 0.2);
        break;
      case 'hero_skill':
        // Heavy cathedral impact + resonant heroic steel swell
        this.tone(out, 'sine', 120, 36, 0.55, 0.42, 0);
        this.noiseBurst(out, 460, 0.4, 0.28);
        this.tone(out, 'sawtooth', 220, 329.6, 0.48, 0.2, 0.05);
        this.tone(out, 'triangle', 440, 587.3, 0.52, 0.18, 0.12);
        break;
      case 'objective_capture':
        // Dark-medieval brass fanfare triad for Desert Caravan capture
        this.tone(out, 'triangle', 293.66, 293.66, 0.2, 0.22, 0);
        this.tone(out, 'triangle', 349.23, 349.23, 0.2, 0.22, 0.12);
        this.tone(out, 'triangle', 440.0, 440.0, 0.24, 0.24, 0.24);
        this.tone(out, 'sine', 587.33, 585.0, 0.58, 0.26, 0.36);
        break;
      case 'canterlot_chime':
        // Solemn high gothic cathedral fifth bell + tarnished brass shimmer (Canterlot Spire)
        this.tone(out, 'sine', 440.0 * jit, 437.0 * jit, 0.72, 0.24, 0);
        this.tone(out, 'triangle', 659.25 * jit, 655.0 * jit, 0.65, 0.16, 0.04);
        this.tone(out, 'sine', 880.0 * jit, 874.0 * jit, 0.52, 0.12, 0.12);
        break;
      case 'diplomacy_shift':
        // Dramatic low gothic cathedral organ minor chord + deep bell toll
        this.tone(out, 'sawtooth', 146.83, 145.5, 1.05, 0.22, 0);
        this.tone(out, 'triangle', 220.0, 218.0, 0.95, 0.18, 0.08);
        this.tone(out, 'sawtooth', 174.61, 173.0, 0.9, 0.15, 0.16);
        this.tone(out, 'sine', 293.66, 291.0, 1.25, 0.24, 0.28);
        break;
      case 'dialogue_chime':
        // Mournful soft harpsichord / cathedral whisper chime when ex-friends speak
        this.tone(out, 'triangle', 392.0, 388.0, 0.34, 0.11, 0);
        this.tone(out, 'sine', 466.16, 463.0, 0.44, 0.09, 0.09);
        break;
      case 'lunar_vigil':
        // Deep silver nocturnal bell toll + haunting harmonic minor cello swell
        this.tone(out, 'sine', 220.0, 218.0, 1.5, 0.28, 0);
        this.tone(out, 'triangle', 329.63, 326.0, 1.25, 0.18, 0.08);
        this.tone(out, 'sawtooth', 110.0, 108.0, 1.4, 0.14, 0.14);
        break;
      case 'celestia_awakening':
        // Monumental blazing cathedral pipe-organ chord + tectonic sunlit wind roar!
        this.noiseBurst(out, 340, 1.4, 0.34);
        this.tone(out, 'sawtooth', 146.83, 146.83, 2.2, 0.26, 0);
        this.tone(out, 'triangle', 220.0, 220.0, 2.1, 0.24, 0.06);
        this.tone(out, 'triangle', 293.66, 293.66, 2.0, 0.22, 0.14);
        this.tone(out, 'sine', 440.0, 438.0, 2.2, 0.26, 0.24);
        this.tone(out, 'sine', 587.33, 585.0, 2.1, 0.2, 0.36);
        break;
      case 'ui_click':
        this.tone(out, 'triangle', 420, 260, 0.04, 0.12);
        break;
    }
  }

  private tone(
    dest: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    gainAmt: number,
    delay = 0,
  ): void {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(gainAmt, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noiseBurst(dest: AudioNode, freq: number, dur: number, gainAmt: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = freq;
    flt.Q.value = 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainAmt, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    src.start(now);
    src.stop(now + dur + 0.02);
  }
}
