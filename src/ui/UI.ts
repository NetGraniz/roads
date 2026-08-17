import { IS_COARSE_POINTER, type GraphicsQuality } from '../config/gameConfig';

export interface UIActions {
  start: () => void | Promise<void>;
  toggleAuto: () => void;
  reset: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  setQuality: (quality: GraphicsQuality) => void;
}

export class UI {
  readonly steering: HTMLElement;
  readonly throttle: HTMLElement;
  readonly brake: HTMLElement;
  private readonly speed: HTMLElement;
  private readonly autoStatus: HTMLElement;
  private readonly soundButton: HTMLButtonElement;
  private readonly startScreen: HTMLElement;
  private readonly orientationHint: HTMLElement;
  private readonly debugPanel: HTMLElement;
  private readonly qualitySelect: HTMLSelectElement;

  constructor(root: HTMLElement, actions: UIActions) {
    root.innerHTML = `
      <div class="game-shell">
        <div class="canvas-host" id="canvas-host"></div>
        <div class="hud">
          <div class="speed"><strong id="speed">0</strong><span>КМ/Ч</span></div>
          <div class="status" id="auto-status"><i></i>AUTO OFF</div>
          <div class="top-actions">
            <button id="camera" aria-label="Сменить камеру">КАМЕРА</button>
            <button id="sound" aria-label="Включить или выключить звук">ЗВУК ON</button>
            <label class="quality"><span>КАЧЕСТВО</span><select id="quality" aria-label="Качество графики"><option value="low">LOW</option><option value="medium">MED</option><option value="high">HIGH</option></select></label>
            <button id="reset" aria-label="Вернуть автомобиль на дорогу">RESET</button>
          </div>
          <div class="touch-controls">
            <div id="steering" class="steering" aria-label="Рулевое управление"><span>‹</span><b>РУЛЬ</b><span>›</span></div>
            <div class="pedals"><button id="brake" class="pedal brake">ТОРМОЗ</button><button id="throttle" class="pedal gas">ГАЗ</button></div>
            <button id="auto-touch" class="auto-touch">AUTO</button>
            <button id="reset-touch" class="reset-touch">RESET</button>
          </div>
        </div>
        <div class="orientation-hint" id="orientation-hint">Поверните устройство горизонтально<br><small>так дорога раскрывается шире</small></div>
        <pre class="debug-panel" id="debug-panel"></pre>
        <div class="start-screen" id="start-screen">
          <div class="start-card">
            <div class="eyebrow">ПРОЦЕДУРНАЯ ПОЕЗДКА</div>
            <h1>Quiet Mile</h1>
            <p>Дорога без финиша. Езжайте в своём ритме или доверьте путь автопилоту.</p>
            <div class="controls-copy">${IS_COARSE_POINTER
              ? '<b>Касайтесь руля слева</b><span>Газ и тормоз — справа</span>'
              : '<b>WASD / стрелки — управление</b><span>Мышь — обзор · колесо — дистанция · P — автопилот · C — камера</span>'}</div>
            <button id="start" class="start-button">START DRIVE <span>→</span></button>
            <small>Звук создаётся в браузере. Игра не отправляет данные.</small>
          </div>
        </div>
      </div>`;
    this.steering = this.required('steering'); this.throttle = this.required('throttle'); this.brake = this.required('brake');
    this.speed = this.required('speed'); this.autoStatus = this.required('auto-status'); this.soundButton = this.required('sound') as HTMLButtonElement;
    this.startScreen = this.required('start-screen'); this.orientationHint = this.required('orientation-hint');
    this.debugPanel = this.required('debug-panel');
    this.qualitySelect = this.required('quality') as HTMLSelectElement;
    this.required('start').addEventListener('click', async () => { await actions.start(); this.startScreen.classList.add('hidden'); });
    this.required('auto-touch').addEventListener('click', actions.toggleAuto);
    this.required('reset-touch').addEventListener('click', actions.reset);
    this.required('reset').addEventListener('click', actions.reset);
    this.soundButton.addEventListener('click', actions.toggleMute);
    this.required('camera').addEventListener('click', actions.toggleCamera);
    this.qualitySelect.addEventListener('change', () => actions.setQuality(this.qualitySelect.value as GraphicsQuality));
    this.onResize(); addEventListener('resize', this.onResize);
  }

  update(speedMps: number, auto: boolean): void {
    this.speed.textContent = Math.round(Math.abs(speedMps) * 3.6).toString();
    this.autoStatus.classList.toggle('active', auto);
    this.autoStatus.innerHTML = `<i></i>AUTO ${auto ? 'ON' : 'OFF'}`;
  }
  setMuted(muted: boolean): void { this.soundButton.textContent = muted ? 'ЗВУК OFF' : 'ЗВУК ON'; }
  setQuality(quality: GraphicsQuality): void { this.qualitySelect.value = quality; }
  setDebug(enabled: boolean): void { this.debugPanel.classList.toggle('visible', enabled); }
  updateDebug(text: string): void { this.debugPanel.textContent = text; }
  private required(id: string): HTMLElement { const el = document.getElementById(id); if (!el) throw new Error(`Missing UI #${id}`); return el; }
  private onResize = (): void => { this.orientationHint.classList.toggle('visible', IS_COARSE_POINTER && innerHeight > innerWidth); };
}
