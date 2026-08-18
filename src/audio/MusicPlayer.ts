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
    this.audio.volume = this.readNumber(STORAGE.volume, 0.55, 0, 1);
    this.volume.value = this.audio.volume.toString();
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
    this.progress.addEventListener('input', () => {
      if (Number.isFinite(this.audio.duration)) this.audio.currentTime = Number(this.progress.value) / 1000 * this.audio.duration;
    });
    this.volume.addEventListener('input', () => {
      this.audio.volume = Number(this.volume.value);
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
      this.renderTimeline();
      const second = Math.floor(this.audio.currentTime);
      if (second !== this.lastSavedSecond) {
        this.lastSavedSecond = second;
        localStorage.setItem(STORAGE.position, this.audio.currentTime.toFixed(1));
      }
    });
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
    this.currentIndex = (index + this.tracks.length) % this.tracks.length;
    const track = this.tracks[this.currentIndex];
    this.title.textContent = track.title;
    this.audio.src = new URL(track.src, document.baseURI).href;
    this.audio.load();
    localStorage.setItem(STORAGE.track, track.file);
    if (!restore) {
      this.restorePosition = 0;
      localStorage.setItem(STORAGE.position, '0');
    }
    this.renderList();
    if (play) void this.audio.play().catch(() => this.renderPlayback());
  }

  private async togglePlay(): Promise<void> {
    if (this.tracks.length === 0) return;
    if (this.audio.paused) await this.audio.play().catch(() => undefined);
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
      void this.audio.play();
    } else if (this.currentIndex < this.tracks.length - 1 || this.repeat === 'all' || this.shuffle) {
      this.next(true);
    } else {
      this.audio.currentTime = 0;
      this.renderPlayback();
    }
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
