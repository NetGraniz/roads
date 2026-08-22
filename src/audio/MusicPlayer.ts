interface MusicTrack {
  file: string;
  title: string;
  src: string;
}

interface MusicManifest {
  version: number;
  tracks: MusicTrack[];
}

type RepeatMode = 'off' | 'all' | 'one';

export interface BassAnalysis {
  energy: number;
  fastEnergy: number;
  slowEnergy: number;
  rollingAverage: number;
  threshold: number;
  hit: boolean;
  hitStrength: number;
  cooldown: number;
  secondsSinceHit: number;
  audioContextState: AudioContextState | 'unavailable';
  playing: boolean;
  reset: boolean;
}

const STORAGE = {
  volume: 'quiet-mile.music.volume',
  shuffle: 'quiet-mile.music.shuffle',
  repeat: 'quiet-mile.music.repeat',
  track: 'quiet-mile.music.track',
  position: 'quiet-mile.music.position'
} as const;

export class MusicPlayer {
  private readonly audio = new Audio();
  private readonly panel: HTMLElement;
  private readonly title: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly progress: HTMLInputElement;
  private readonly elapsed: HTMLElement;
  private readonly duration: HTMLElement;
  private readonly volume: HTMLInputElement;
  private readonly shuffleButton: HTMLButtonElement;
  private readonly repeatButton: HTMLButtonElement;
  private readonly list: HTMLElement;
  private tracks: MusicTrack[] = [];
  private currentIndex = 0;
  private shuffle = this.readBoolean(STORAGE.shuffle, false);
  private repeat = this.readRepeat();
  private restorePosition = 0;
  private lastSavedSecond = -1;
  private isSeeking = false;
  private seekPointerId: number | null = null;
  private pendingSeekTime = 0;
  private seekCommitFrame: number | null = null;
  private seekAwaitingMedia = false;
  private seekFallbackTimer: number | null = null;
  private audioContext: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private musicGain: GainNode | null = null;
  private frequencyData: Uint8Array<ArrayBuffer> | null = null;
  private musicVolume = this.readNumber(STORAGE.volume, 0.55, 0, 1);
  private bassFastEnergy = 0;
  private bassSlowEnergy = 0;
  private bassAdaptiveThreshold = 0.04;
  private bassCooldown = 0;
  private bassRearmDelay = 0;
  private bassSecondsSinceHit = 0;
  private bassHitHold = 0;
  private heldHitStrength = 0;
  private readonly bassState: BassAnalysis = {
    energy: 0, fastEnergy: 0, slowEnergy: 0, rollingAverage: 0, threshold: 0.04,
    hit: false, hitStrength: 0, cooldown: 0, secondsSinceHit: 0,
    audioContextState: 'unavailable', playing: false, reset: false
  };
  private bassResetHold = 0;

  constructor(root: HTMLElement) {
    this.panel = document.createElement('section');
    this.panel.className = 'music-player';
    this.panel.setAttribute('aria-label', 'Local music player');
    this.panel.innerHTML = `
      <div class="music-header">
        <span class="music-note" aria-hidden="true">♫</span>
        <strong class="music-title">Loading music…</strong>
        <button class="music-collapse" type="button" aria-label="Collapse music player" aria-expanded="true">⌄</button>
      </div>
      <div class="music-body">
        <div class="music-controls">
          <button data-action="previous" type="button" aria-label="Previous track">◀</button>
          <button class="music-play" data-action="play" type="button" aria-label="Play">▶</button>
          <button data-action="next" type="button" aria-label="Next track">▶▶</button>
          <button class="music-shuffle" data-action="shuffle" type="button" aria-label="Shuffle" aria-pressed="false">SHUF</button>
          <button class="music-repeat" data-action="repeat" type="button" aria-label="Repeat mode">OFF</button>
        </div>
        <input class="music-progress" type="range" min="0" max="1000" value="0" aria-label="Track position">
        <div class="music-meta"><span class="music-elapsed">0:00</span><span class="music-duration">0:00</span></div>
        <div class="music-bottom">
          <label class="music-volume-label">VOL <input class="music-volume" type="range" min="0" max="1" step="0.01" aria-label="Music volume"></label>
          <button class="music-list-toggle" type="button" aria-label="Toggle track list" aria-expanded="false">TRACKS</button>
        </div>
        <div class="music-list" hidden></div>
      </div>`;
    root.appendChild(this.panel);

    this.title = this.required('.music-title');
    this.playButton = this.required('.music-play');
    this.progress = this.required('.music-progress');
    this.elapsed = this.required('.music-elapsed');
    this.duration = this.required('.music-duration');
    this.volume = this.required('.music-volume');
    this.shuffleButton = this.required('.music-shuffle');
    this.repeatButton = this.required('.music-repeat');
    this.list = this.required('.music-list');
    this.audio.preload = 'metadata';
    this.audio.volume = this.musicVolume;
    this.volume.value = this.musicVolume.toString();
    this.bindEvents();
    this.renderModes();
    void this.loadManifest();
  }

  private bindEvents(): void {
    this.panel.querySelector('[data-action="play"]')?.addEventListener('click', () => void this.togglePlay());
    this.panel.querySelector('[data-action="previous"]')?.addEventListener('click', () => this.previous());
    this.panel.querySelector('[data-action="next"]')?.addEventListener('click', () => this.next(true));
    this.shuffleButton.addEventListener('click', () => {
      this.shuffle = !this.shuffle;
      localStorage.setItem(STORAGE.shuffle, String(this.shuffle));
      this.renderModes();
    });
    this.repeatButton.addEventListener('click', () => {
      this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
      localStorage.setItem(STORAGE.repeat, this.repeat);
      this.renderModes();
    });
    this.progress.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      this.seekPointerId = event.pointerId;
      this.isSeeking = true;
      this.updateSeekFromPointer(event);
      try { this.progress.setPointerCapture(event.pointerId); } catch { /* native range still reports pointerup */ }
    });
    this.progress.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.seekPointerId) return;
      event.preventDefault();
      this.updateSeekFromPointer(event);
    });
    this.progress.addEventListener('pointerup', (event) => {
      if (event.pointerId !== this.seekPointerId) return;
      event.preventDefault();
      this.updateSeekFromPointer(event);
      this.seekPointerId = null;
      this.commitSeek();
    });
    this.progress.addEventListener('pointercancel', (event) => {
      if (event.pointerId !== this.seekPointerId) return;
      this.seekPointerId = null;
      this.isSeeking = false;
      this.renderTimeline();
    });
    this.progress.addEventListener('input', () => { if (!this.seekAwaitingMedia) this.previewSeek(); });
    this.progress.addEventListener('change', () => {
      if (this.seekAwaitingMedia) return;
      this.previewSeek();
      this.scheduleSeekCommit();
    });
    this.volume.addEventListener('input', () => {
      this.musicVolume = Number(this.volume.value);
      if (this.musicGain) this.musicGain.gain.value = this.musicVolume;
      else this.audio.volume = this.musicVolume;
      localStorage.setItem(STORAGE.volume, this.volume.value);
    });
    const collapse = this.required<HTMLButtonElement>('.music-collapse');
    collapse.addEventListener('click', () => {
      const collapsed = this.panel.classList.toggle('collapsed');
      collapse.textContent = collapsed ? '⌃' : '⌄';
      collapse.setAttribute('aria-expanded', String(!collapsed));
    });
    const listToggle = this.required<HTMLButtonElement>('.music-list-toggle');
    listToggle.addEventListener('click', () => {
      this.list.hidden = !this.list.hidden;
      listToggle.setAttribute('aria-expanded', String(!this.list.hidden));
    });
    this.panel.addEventListener('keydown', (event) => event.stopPropagation());
    this.panel.addEventListener('keyup', (event) => event.stopPropagation());
    this.audio.addEventListener('play', () => this.renderPlayback());
    this.audio.addEventListener('pause', () => this.renderPlayback());
    this.audio.addEventListener('loadedmetadata', () => {
      if (this.restorePosition > 0 && this.restorePosition < this.audio.duration) this.audio.currentTime = this.restorePosition;
      this.restorePosition = 0;
      this.renderTimeline();
    });
    this.audio.addEventListener('timeupdate', () => {
      if (this.isSeeking) return;
      this.renderTimeline();
      const second = Math.floor(this.audio.currentTime);
      if (second !== this.lastSavedSecond) {
        this.lastSavedSecond = second;
        localStorage.setItem(STORAGE.position, this.audio.currentTime.toFixed(1));
      }
    });
    this.audio.addEventListener('seeked', () => this.finishSeek());
    this.audio.addEventListener('ended', () => this.onEnded());
  }

  private async loadManifest(): Promise<void> {
    try {
      const url = new URL('music/playlist.generated.json', document.baseURI);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Music manifest returned ${response.status}`);
      const manifest = await response.json() as MusicManifest;
      this.tracks = Array.isArray(manifest.tracks) ? manifest.tracks : [];
    } catch (error) {
      console.warn('Unable to load local music manifest.', error);
      this.tracks = [];
    }
    if (this.tracks.length === 0) {
      this.title.textContent = 'No music tracks';
      this.setControlsDisabled(true);
      return;
    }
    const lastFile = localStorage.getItem(STORAGE.track);
    const savedIndex = this.tracks.findIndex((track) => track.file === lastFile);
    this.currentIndex = savedIndex >= 0 ? savedIndex : 0;
    this.restorePosition = this.readNumber(STORAGE.position, 0, 0, Number.MAX_SAFE_INTEGER);
    this.selectTrack(this.currentIndex, false, savedIndex >= 0);
    this.renderList();
  }

  private selectTrack(index: number, play: boolean, restore = false): void {
    if (this.tracks.length === 0) return;
    if (this.seekCommitFrame !== null) {
      cancelAnimationFrame(this.seekCommitFrame);
      this.seekCommitFrame = null;
    }
    if (this.seekFallbackTimer !== null) {
      clearTimeout(this.seekFallbackTimer);
      this.seekFallbackTimer = null;
    }
    this.seekPointerId = null;
    this.currentIndex = (index + this.tracks.length) % this.tracks.length;
    const track = this.tracks[this.currentIndex];
    this.title.textContent = track.title;
    this.audio.src = new URL(track.src, document.baseURI).href;
    this.audio.load();
    this.isSeeking = false;
    this.seekAwaitingMedia = false;
    this.pendingSeekTime = 0;
    this.progress.value = '0';
    this.elapsed.textContent = '0:00';
    this.duration.textContent = '0:00';
    this.lastSavedSecond = -1;
    this.resetBassDetector();
    localStorage.setItem(STORAGE.track, track.file);
    if (!restore) {
      this.restorePosition = 0;
      localStorage.setItem(STORAGE.position, '0');
    }
    this.renderList();
    if (play) void this.play().catch(() => this.renderPlayback());
  }

  previousTrack(): void { this.previous(); }
  nextTrack(): void { this.next(true); }

  private async togglePlay(): Promise<void> {
    if (this.tracks.length === 0) return;
    if (this.audio.paused) await this.play().catch(() => undefined);
    else this.audio.pause();
    this.renderPlayback();
  }

  private previous(): void {
    if (this.tracks.length === 0) return;
    if (this.audio.currentTime > 4) {
      this.audio.currentTime = 0;
      return;
    }
    this.selectTrack(this.currentIndex - 1, !this.audio.paused);
  }

  private next(play: boolean): void {
    if (this.tracks.length === 0) return;
    let nextIndex = this.currentIndex + 1;
    if (this.shuffle && this.tracks.length > 1) {
      do nextIndex = Math.floor(Math.random() * this.tracks.length); while (nextIndex === this.currentIndex);
    }
    this.selectTrack(nextIndex, play);
  }

  private onEnded(): void {
    if (this.repeat === 'one') {
      this.audio.currentTime = 0;
      void this.play();
    } else if (this.currentIndex < this.tracks.length - 1 || this.repeat === 'all' || this.shuffle) {
      this.next(true);
    } else {
      this.audio.currentTime = 0;
      this.renderPlayback();
    }
  }

  updateBass(dt: number): BassAnalysis {
    const state = this.bassState;
    state.reset = this.bassResetHold > 0;
    this.bassResetHold = Math.max(0, this.bassResetHold - dt);
    this.bassHitHold = Math.max(0, this.bassHitHold - dt);
    state.hit = this.bassHitHold > 0;
    state.hitStrength = state.hit ? this.heldHitStrength : 0;
    state.playing = !this.audio.paused && !this.audio.ended && this.audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    this.bassCooldown = Math.max(0, this.bassCooldown - dt);
    this.bassRearmDelay = Math.max(0, this.bassRearmDelay - dt);
    this.bassSecondsSinceHit += dt;
    state.audioContextState = this.audioContext?.state ?? 'unavailable';
    if (!state.playing || !this.analyser || !this.frequencyData || !this.audioContext) {
      state.energy *= Math.exp(-10 * dt);
      this.bassFastEnergy *= Math.exp(-10 * dt);
      this.bassSlowEnergy *= Math.exp(-1.8 * dt);
      this.bassAdaptiveThreshold += (0.04 - this.bassAdaptiveThreshold) * (1 - Math.exp(-1.6 * dt));
      this.writeBassDebugState(state);
      return state;
    }

    if (this.audioContext.state === 'suspended') void this.audioContext.resume();

    this.analyser.getByteFrequencyData(this.frequencyData);
    const hzPerBin = this.audioContext.sampleRate / this.analyser.fftSize;
    const first = Math.max(1, Math.floor(40 / hzPerBin));
    const last = Math.min(this.frequencyData.length - 1, Math.ceil(160 / hzPerBin));
    let sumSquares = 0;
    for (let index = first; index <= last; index++) {
      const normalized = this.frequencyData[index] / 255;
      sumSquares += normalized * normalized;
    }
    const energy = Math.sqrt(sumSquares / Math.max(1, last - first + 1));
    // A fast envelope follows individual kick/bass transients while the slow
    // envelope tracks the song's overall low-frequency level. The previous
    // single average eventually followed loud passages too closely and made
    // its own threshold unreachable.
    this.bassFastEnergy += (energy - this.bassFastEnergy) * (1 - Math.exp(-24 * dt));
    this.bassSlowEnergy += (energy - this.bassSlowEnergy) * (1 - Math.exp(-0.62 * dt));
    const recovery = Math.min(1, Math.max(0, (this.bassSecondsSinceHit - 1.2) / 1.8));
    const multiplier = 1.045 - recovery * 0.018;
    const minimum = 0.014 - recovery * 0.006;
    const targetThreshold = Math.min(0.9, Math.max(0.035, this.bassSlowEnergy * multiplier + minimum));
    const thresholdRate = targetThreshold > this.bassAdaptiveThreshold ? 1.8 : (0.72 + recovery * 1.25);
    this.bassAdaptiveThreshold += (targetThreshold - this.bassAdaptiveThreshold) *
      (1 - Math.exp(-thresholdRate * dt));
    const onset = this.bassFastEnergy - this.bassSlowEnergy;
    const threshold = this.bassAdaptiveThreshold;
    if (this.bassFastEnergy > threshold && energy > 0.052 && onset > 0.012 &&
      this.bassCooldown <= 0 && this.bassRearmDelay <= 0) {
      state.hit = true;
      state.hitStrength = Math.min(1, Math.max(0.16, (this.bassFastEnergy - threshold) / 0.14 + onset * 1.8));
      this.heldHitStrength = state.hitStrength;
      this.bassHitHold = .085;
      this.bassCooldown = 0.12;
      this.bassSecondsSinceHit = 0;
    }
    state.energy = energy;
    this.writeBassDebugState(state);
    return state;
  }

  private async play(): Promise<void> {
    this.ensureAudioGraph();
    this.resetBassDetector();
    if (this.audioContext?.state === 'suspended') await this.audioContext.resume();
    await this.audio.play();
  }

  private ensureAudioGraph(): void {
    if (this.source) return;
    this.audioContext = new AudioContext();
    this.source = this.audioContext.createMediaElementSource(this.audio);
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.5;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -5;
    this.musicGain = this.audioContext.createGain();
    this.musicGain.gain.value = this.musicVolume;
    this.audio.volume = 1;
    this.source.connect(this.analyser);
    this.analyser.connect(this.musicGain);
    this.musicGain.connect(this.audioContext.destination);
    this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
  }

  private resetBassDetector(): void {
    this.bassFastEnergy = 0;
    this.bassSlowEnergy = 0;
    this.bassAdaptiveThreshold = 0.04;
    this.bassCooldown = 0.12;
    this.bassRearmDelay = 0.3;
    this.bassSecondsSinceHit = 0;
    this.bassHitHold = 0;
    this.heldHitStrength = 0;
    this.bassState.energy = 0;
    this.bassState.fastEnergy = 0;
    this.bassState.slowEnergy = 0;
    this.bassState.rollingAverage = 0;
    this.bassState.threshold = 0.04;
    this.bassState.hit = false;
    this.bassState.hitStrength = 0;
    this.bassState.cooldown = this.bassCooldown;
    this.bassState.secondsSinceHit = 0;
    this.bassState.audioContextState = this.audioContext?.state ?? 'unavailable';
    // Hold reset across several render frames so a track/seek transition
    // cannot be missed between audio and camera updates.
    this.bassResetHold = 0.18;
  }

  private writeBassDebugState(state: BassAnalysis): void {
    state.fastEnergy = this.bassFastEnergy;
    state.slowEnergy = this.bassSlowEnergy;
    state.rollingAverage = this.bassSlowEnergy;
    state.threshold = this.bassAdaptiveThreshold;
    state.cooldown = this.bassCooldown;
    state.secondsSinceHit = this.bassSecondsSinceHit;
    state.audioContextState = this.audioContext?.state ?? 'unavailable';
  }

  private renderList(): void {
    this.list.replaceChildren();
    if (this.tracks.length === 0) return;
    this.tracks.forEach((track, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = track.title;
      button.classList.toggle('active', index === this.currentIndex);
      button.addEventListener('click', () => this.selectTrack(index, true));
      this.list.appendChild(button);
    });
  }

  private renderPlayback(): void {
    this.playButton.textContent = this.audio.paused ? '▶' : 'Ⅱ';
    this.playButton.setAttribute('aria-label', this.audio.paused ? 'Play' : 'Pause');
    this.panel.classList.toggle('playing', !this.audio.paused);
  }

  private renderTimeline(): void {
    const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    this.progress.value = duration > 0 ? String(Math.round(this.audio.currentTime / duration * 1000)) : '0';
    this.elapsed.textContent = this.formatTime(this.audio.currentTime);
    this.duration.textContent = this.formatTime(duration);
  }

  private previewSeek(): void {
    const duration = this.audio.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    this.isSeeking = true;
    this.pendingSeekTime = Number(this.progress.value) / 1000 * duration;
    this.elapsed.textContent = this.formatTime(this.pendingSeekTime);
  }

  private scheduleSeekCommit(): void {
    if (this.seekCommitFrame !== null) cancelAnimationFrame(this.seekCommitFrame);
    this.seekCommitFrame = requestAnimationFrame(() => {
      this.seekCommitFrame = null;
      this.previewSeek();
      this.commitSeek();
    });
  }

  private updateSeekFromPointer(event: PointerEvent): void {
    const bounds = this.progress.getBoundingClientRect();
    if (bounds.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    this.progress.value = String(Math.round(ratio * 1000));
    this.previewSeek();
  }

  private commitSeek(): void {
    if (!this.isSeeking) return;
    const duration = this.audio.duration;
    if (Number.isFinite(duration) && duration > 0) {
      const selectedTime = Math.min(duration, Math.max(0, this.pendingSeekTime));
      this.seekAwaitingMedia = true;
      this.audio.currentTime = selectedTime;
      this.resetBassDetector();
      localStorage.setItem(STORAGE.position, selectedTime.toFixed(1));
      this.progress.value = String(Math.round(selectedTime / duration * 1000));
      this.elapsed.textContent = this.formatTime(selectedTime);
      // HTMLMediaElement may expose the old currentTime until its asynchronous
      // seek completes. Keep the user's value locked until `seeked` fires.
      if (this.seekFallbackTimer !== null) clearTimeout(this.seekFallbackTimer);
      this.seekFallbackTimer = window.setTimeout(() => {
        this.seekFallbackTimer = null;
        if (!this.seekAwaitingMedia || this.audio.seeking) return;
        this.finishSeek();
      }, 350);
      return;
    }
    this.isSeeking = false;
    this.renderTimeline();
  }

  private finishSeek(): void {
    if (!this.seekAwaitingMedia) return;
    if (this.seekFallbackTimer !== null) {
      clearTimeout(this.seekFallbackTimer);
      this.seekFallbackTimer = null;
    }
    this.seekAwaitingMedia = false;
    this.isSeeking = false;
    this.renderTimeline();
  }

  private renderModes(): void {
    this.shuffleButton.classList.toggle('active', this.shuffle);
    this.shuffleButton.setAttribute('aria-pressed', String(this.shuffle));
    this.repeatButton.textContent = this.repeat.toUpperCase();
    this.repeatButton.classList.toggle('active', this.repeat !== 'off');
  }

  private setControlsDisabled(disabled: boolean): void {
    this.panel.querySelectorAll<HTMLButtonElement | HTMLInputElement>('.music-body button, .music-body input')
      .forEach((control) => { control.disabled = disabled; });
  }

  private formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  }

  private readBoolean(key: string, fallback: boolean): boolean {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  }

  private readRepeat(): RepeatMode {
    const value = localStorage.getItem(STORAGE.repeat);
    return value === 'all' || value === 'one' ? value : 'off';
  }

  private readNumber(key: string, fallback: number, min: number, max: number): number {
    const stored = localStorage.getItem(key);
    if (stored === null) return fallback;
    const value = Number(stored);
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  }

  private required<T extends Element = HTMLElement>(selector: string): T {
    const element = this.panel.querySelector<T>(selector);
    if (!element) throw new Error(`Music player element missing: ${selector}`);
    return element;
  }
}
