import { CONFIG, IS_COARSE_POINTER } from '../config/gameConfig';
import { mpsToKmh } from '../config/speedUnits';
import type { CruiseState } from '../vehicle/CruiseController';
import type { GameAction, GamepadFamily, InputDevice } from '../input/InputManager';

export interface UIActions {
  dispatch: (action: GameAction, value?: number) => void;
}

export class UI {
  readonly steering: HTMLElement;
  readonly throttle: HTMLElement;
  readonly brake: HTMLElement;
  private readonly speed: HTMLElement;
  private readonly tripDistance: HTMLElement;
  private readonly totalDistance: HTMLElement;
  private readonly gearValue: HTMLElement;
  private readonly rpmFill: HTMLElement;
  private readonly autoStatus: HTMLElement;
  private readonly soundButton: HTMLButtonElement;
  private readonly touchSoundButton: HTMLButtonElement;
  private readonly autoTouchButton: HTMLButtonElement;
  private readonly startScreen: HTMLElement;
  private readonly orientationHint: HTMLElement;
  private readonly debugPanel: HTMLElement;
  private readonly cruisePanel: HTMLElement;
  private readonly cruiseToggle: HTMLButtonElement;
  private readonly cruiseTarget: HTMLElement;
  private readonly cruiseMode: HTMLElement;
  private readonly cruiseRange: HTMLInputElement;
  private readonly controlsCopy: HTMLElement;
  private readonly startButton: HTMLButtonElement;
  private readonly startInput: HTMLElement;
  private readonly startControlsPanel: HTMLElement;
  private readonly startControlsButton: HTMLButtonElement;
  private readonly startGamepadStatus: HTMLElement;
  private readonly startTotalDistance: HTMLElement;
  private readonly controlHints: HTMLElement;
  private inputDevice: InputDevice = IS_COARSE_POINTER ? 'touch' : 'keyboard';
  private gamepadFamily: GamepadFamily = 'generic';
  private controlHintsEnabled = true;
  private cruiseActive = false;
  private autopilotActive = false;

  constructor(private readonly root: HTMLElement, actions: UIActions) {
    root.classList.add('main-menu-open');
    root.innerHTML = `
      <div class="game-shell">
        <div class="canvas-host" id="canvas-host"></div>
        <div class="hud">
          <div class="drive-readout">
            <div class="speed"><strong id="speed">0</strong><span>KM/H</span><div class="gear-indicator"><small>GEAR</small><b id="gear-value">1</b><em>/6</em><i><u id="rpm-fill"></u></i></div></div>
            <div class="odometer" aria-label="Distance driven"><div><span>TRIP</span><strong id="trip-distance">0.0 km</strong></div><div><span>TOTAL</span><strong id="total-distance">0.0 km</strong></div></div>
          </div>
          <div class="status" id="auto-status"><i></i>AUTO OFF</div>
          <div class="cruise-panel" id="cruise-panel">
            <button class="cruise-toggle" id="cruise-toggle" aria-label="Toggle cruise control" aria-pressed="true"><i></i><span>CRUISE</span></button>
            <button class="cruise-step" id="cruise-minus" aria-label="Decrease cruise speed by 5 kilometres per hour">−</button>
            <div class="cruise-readout"><small>SET SPEED</small><strong id="cruise-target">${CONFIG.cruise.defaultKph}</strong><em>KM/H</em></div>
            <button class="cruise-step" id="cruise-plus" aria-label="Increase cruise speed by 5 kilometres per hour">+</button>
            <input id="cruise-range" class="cruise-range" type="range" min="${CONFIG.cruise.minimumKph}" max="${CONFIG.cruise.maximumKph}" step="${CONFIG.cruise.stepKph}" value="${CONFIG.cruise.defaultKph}" aria-label="Cruise-control target speed">
            <div class="cruise-mode" id="cruise-mode">CRUISE</div>
          </div>
          <div class="top-actions">
            <button id="camera" aria-label="Change camera">CAMERA</button>
            <button id="sound" aria-label="Toggle game audio">GAME SOUND ON</button>
            <button id="graphics" aria-label="Graphics settings">GRAPHICS</button>
            <button id="reset" aria-label="Return the car to the road">RESET</button>
          </div>
          <aside class="control-hints" id="control-hints" aria-label="Controls"></aside>
          <div class="touch-controls">
            <div id="steering" class="steering" aria-label="Steering control"><span>‹</span><b>STEER</b><span>›</span></div>
            <div class="pedals"><button id="brake" class="pedal brake">BRAKE</button><button id="throttle" class="pedal gas">GAS</button></div>
            <button id="reset-touch" class="reset-touch">RESET</button>
            <div class="mobile-action-stack">
              <div class="quick-controls">
                <button id="auto-touch" class="auto-touch">AUTO</button>
                <button id="camera-touch" class="camera-touch" aria-label="Change camera">CAMERA</button>
                <button id="sound-touch" class="sound-touch" aria-label="Toggle game audio">GAME SOUND ON</button>
              </div>
              <button id="graphics-touch" class="graphics-touch" aria-label="Graphics settings">SETTINGS</button>
            </div>
          </div>
        </div>
        <div class="orientation-hint" id="orientation-hint">Turn your device sideways<br><small>for a wider view of the road</small></div>
        <pre class="debug-panel" id="debug-panel"></pre>
        <div class="start-screen" id="start-screen">
          <div class="start-gradient" aria-hidden="true"></div>
          <section class="start-content" aria-label="Quiet Mile">
            <div class="eyebrow">ENDLESS PROCEDURAL DRIVE</div>
            <h1>Quiet Mile</h1>
            <p>A road without a finish line.<br>Drive at your own pace or let autopilot lead the way.</p>
            <div class="start-world-meta"><span>ENDLESS WORLD</span><span>PROCEDURAL</span><span>DAY / NIGHT</span></div>
            <button id="start" class="start-button"><span>START DRIVE</span><kbd id="start-input">ENTER</kbd></button>
            <div class="start-secondary-actions">
              <button id="start-graphics" type="button">GRAPHICS</button>
              <button id="start-controls" type="button" aria-expanded="false">CONTROLS</button>
            </div>
            <div class="start-controls-panel" id="start-controls-panel" hidden></div>
            <div class="controls-copy" id="controls-copy"></div>
            <div class="start-footer">
              <div class="start-gamepad-status" id="start-gamepad-status" hidden></div>
              <div class="start-total"><span>TOTAL DRIVEN</span><strong id="start-total-distance">0.0 KM</strong></div>
            </div>
          </section>
        </div>
      </div>`;
    this.steering = this.required('steering'); this.throttle = this.required('throttle'); this.brake = this.required('brake');
    this.speed = this.required('speed'); this.gearValue = this.required('gear-value'); this.rpmFill = this.required('rpm-fill');
    this.tripDistance = this.required('trip-distance'); this.totalDistance = this.required('total-distance');
    this.autoStatus = this.required('auto-status'); this.soundButton = this.required('sound') as HTMLButtonElement;
    this.touchSoundButton = this.required('sound-touch') as HTMLButtonElement;
    this.autoTouchButton = this.required('auto-touch') as HTMLButtonElement;
    this.startScreen = this.required('start-screen'); this.orientationHint = this.required('orientation-hint');
    this.debugPanel = this.required('debug-panel');
    this.cruisePanel = this.required('cruise-panel');
    this.cruiseToggle = this.required('cruise-toggle') as HTMLButtonElement;
    this.cruiseTarget = this.required('cruise-target');
    this.cruiseMode = this.required('cruise-mode');
    this.cruiseRange = this.required('cruise-range') as HTMLInputElement;
    this.controlsCopy = this.required('controls-copy');
    this.startButton = this.required('start') as HTMLButtonElement;
    this.startInput = this.required('start-input');
    this.startControlsPanel = this.required('start-controls-panel');
    this.startControlsButton = this.required('start-controls') as HTMLButtonElement;
    this.startGamepadStatus = this.required('start-gamepad-status');
    this.startTotalDistance = this.required('start-total-distance');
    this.controlHints = this.required('control-hints');
    this.startButton.addEventListener('click', () => actions.dispatch('start'));
    this.required('start-graphics').addEventListener('click', () => actions.dispatch('openGraphics'));
    this.startControlsButton.addEventListener('click', () => this.toggleStartControls());
    this.autoTouchButton.addEventListener('click', () => actions.dispatch('autopilot'));
    this.required('reset-touch').addEventListener('click', () => actions.dispatch('recover'));
    this.required('reset').addEventListener('click', () => actions.dispatch('recover'));
    this.soundButton.addEventListener('click', () => actions.dispatch('mute'));
    this.touchSoundButton.addEventListener('click', () => actions.dispatch('mute'));
    this.required('camera').addEventListener('click', () => actions.dispatch('camera'));
    this.required('camera-touch').addEventListener('click', () => actions.dispatch('camera'));
    this.required('graphics').addEventListener('click', () => actions.dispatch('pause'));
    this.required('graphics-touch').addEventListener('click', () => actions.dispatch('pause'));
    this.cruiseToggle.addEventListener('click', () => actions.dispatch('cruiseToggle'));
    this.bindRepeatButton(this.required('cruise-minus'), () => actions.dispatch('cruiseDown'));
    this.bindRepeatButton(this.required('cruise-plus'), () => actions.dispatch('cruiseUp'));
    this.cruiseRange.addEventListener('input', () => actions.dispatch('cruiseSet', Number(this.cruiseRange.value)));
    this.renderControlHints(); this.renderStartInput();
    this.onResize(); addEventListener('resize', this.onResize);
  }

  update(speedMps: number, auto: boolean, cruise: CruiseState, gear: number, rpm: number,
    tripMeters: number, totalMeters: number): void {
    this.speed.textContent = Math.round(mpsToKmh(Math.abs(speedMps))).toString();
    this.tripDistance.textContent = `${(tripMeters / 1000).toFixed(1)} km`;
    this.totalDistance.textContent = `${(totalMeters / 1000).toFixed(1)} km`;
    this.startTotalDistance.textContent = `${(totalMeters / 1000).toFixed(1)} KM`;
    this.gearValue.textContent = gear.toString();
    this.rpmFill.style.transform = `scaleX(${Math.max(0, Math.min(1, (rpm - 900) / 5600))})`;
    this.autoStatus.classList.toggle('active', auto);
    this.autoStatus.innerHTML = `<i></i>AUTO ${auto ? 'ON' : 'OFF'}`;
    this.autoTouchButton.textContent = `AUTO ${auto ? 'ON' : 'OFF'}`;
    this.autoTouchButton.setAttribute('aria-pressed', String(auto));
    const active = auto || cruise.enabled;
    const mode = auto ? (cruise.accelerating ? 'BOOST' : 'AUTO') : cruise.enabled ? (cruise.accelerating ? 'BOOST' : 'CRUISE') : 'READY';
    this.cruisePanel.classList.toggle('active', active);
    this.cruisePanel.classList.toggle('auto', auto);
    this.cruisePanel.classList.toggle('boost', cruise.accelerating);
    this.cruiseToggle.setAttribute('aria-pressed', cruise.enabled.toString());
    this.cruiseTarget.textContent = cruise.targetKph.toString();
    this.cruiseMode.textContent = mode;
    this.cruiseRange.value = cruise.targetKph.toString();
    const progress = (cruise.targetKph - CONFIG.cruise.minimumKph) / (CONFIG.cruise.maximumKph - CONFIG.cruise.minimumKph) * 100;
    this.cruisePanel.style.setProperty('--cruise-progress', `${progress}%`);
    if (this.cruiseActive !== cruise.enabled || this.autopilotActive !== auto) {
      this.cruiseActive = cruise.enabled; this.autopilotActive = auto;
      if (this.inputDevice === 'gamepad') this.renderControlHints();
    }
  }
  setMuted(muted: boolean): void {
    const label = muted ? 'GAME SOUND OFF' : 'GAME SOUND ON';
    this.soundButton.textContent = label;
    this.touchSoundButton.textContent = label;
    this.soundButton.setAttribute('aria-pressed', String(!muted));
    this.touchSoundButton.setAttribute('aria-pressed', String(!muted));
  }
  setInputDevice(device: InputDevice, family: GamepadFamily = this.gamepadFamily): void {
    if (device === this.inputDevice && family === this.gamepadFamily) return;
    this.inputDevice = device; this.gamepadFamily = family; this.root.dataset.inputDevice = device;
    this.controlsCopy.innerHTML = device === 'gamepad'
      ? '<b>Left stick — steer · RT accelerate · LT brake</b><span>L3 — cruise · R3 — autopilot · right stick — camera · D-pad — cruise and music</span>'
      : device === 'touch'
        ? '<b>Use the steering pad on the left</b><span>Gas and brake are on the right · set cruise from 5–375 km/h on the panel</span>'
        : '<b>WASD / arrow keys — drive</b><span>Accelerate to override cruise temporarily · brake disengages it · P — autopilot</span>';
    this.renderControlHints(); this.renderStartInput();
  }
  setControlHints(enabled: boolean): void {
    if (enabled === this.controlHintsEnabled) return;
    this.controlHintsEnabled = enabled;
    this.renderControlHints();
  }
  isStartScreenOpen(): boolean { return !this.startScreen.classList.contains('hidden'); }
  hideStartScreen(): void {
    this.startScreen.classList.add('hidden');
    const transitionDelay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 380;
    window.setTimeout(() => this.root.classList.remove('main-menu-open'), transitionDelay);
  }
  closeStartControls(): boolean {
    if (this.startControlsPanel.hidden) return false;
    this.startControlsPanel.hidden = true; this.startControlsButton.setAttribute('aria-expanded', 'false'); return true;
  }
  getStartMenuRoot(): HTMLElement { return this.startScreen; }
  setDebug(enabled: boolean): void { this.debugPanel.classList.toggle('visible', enabled); }
  updateDebug(text: string): void { this.debugPanel.textContent = text; }
  private renderControlHints(): void {
    const visible = this.controlHintsEnabled && this.inputDevice !== 'touch';
    this.controlHints.hidden = !visible; if (!visible) return;
    const keys = this.mappings();
    keys[3][1] += this.cruiseActive ? ' ON' : '';
    keys[4][1] += this.autopilotActive ? ' ON' : '';
    keys.push(...(this.inputDevice === 'gamepad'
      ? [['D↑ D↓','Cruise speed'],['D← D→','Music'],[this.gamepadFamily === 'playstation' ? 'Options' : this.gamepadFamily === 'xbox' ? 'START' : 'B9','Menu']]
      : [['+ / −','Cruise speed'],['[ / ]','Music'],['ESC','Menu']]));
    this.controlHints.innerHTML = `<strong>${this.inputDevice === 'gamepad' ? 'GAMEPAD' : 'KEYBOARD'}</strong>${keys
      .map(([key, label]) => `<div><kbd>${key}</kbd><span>${label}</span></div>`).join('')}`;
  }
  private mappings(): string[][] {
    if (this.inputDevice === 'touch') return [['TOUCH','Steer'],['GAS','Accelerate'],['BRAKE','Brake'],['CRUISE','Set speed'],['AUTO','Autopilot'],['CAMERA','Change view']];
    if (this.inputDevice !== 'gamepad') return [['W / ↑','Accelerate'],['S / ↓','Brake'],['A D / ← →','Steer'],['V','Cruise'],['P','Autopilot'],['C','Camera'],['R','Recover']];
    if (this.gamepadFamily === 'playstation') return [['R2','Accelerate'],['L2','Brake'],['LS','Steer'],['L3','Cruise'],['R3','Autopilot'],['Triangle','Camera'],['Circle','Recover']];
    if (this.gamepadFamily === 'xbox') return [['RT','Accelerate'],['LT','Brake'],['LS','Steer'],['L3','Cruise'],['R3','Autopilot'],['Y','Camera'],['B','Recover']];
    return [['B7','Accelerate'],['B6','Brake'],['LS','Steer'],['B10','Cruise'],['B11','Autopilot'],['B3','Camera'],['B1','Recover']];
  }
  private renderStartInput(): void {
    this.startInput.textContent = this.inputDevice === 'touch' ? 'TAP' : this.inputDevice !== 'gamepad' ? 'ENTER'
      : this.gamepadFamily === 'playstation' ? '×' : this.gamepadFamily === 'xbox' ? 'A' : 'B0';
    const family = this.gamepadFamily === 'playstation' ? 'PLAYSTATION CONTROLLER' : this.gamepadFamily === 'xbox' ? 'XBOX CONTROLLER' : 'GAMEPAD';
    this.startGamepadStatus.hidden = this.inputDevice !== 'gamepad';
    this.startGamepadStatus.innerHTML = `<i></i><span>GAMEPAD CONNECTED</span><small>${family}</small>`;
    this.controlsCopy.innerHTML = this.inputDevice === 'touch' ? '<b>TOUCH CONTROLS ENABLED</b><span>Steering on the left · gas and brake on the right</span>'
      : this.inputDevice === 'gamepad' ? `<b>${family}</b><span>A / Cross — start driving</span>`
      : '<b>KEYBOARD</b><span>Enter — start · WASD / arrow keys — drive</span>';
    this.startControlsPanel.innerHTML = this.mappings().map(([key,label]) => `<div><kbd>${key}</kbd><span>${label}</span></div>`).join('');
  }
  private toggleStartControls(): void {
    this.startControlsPanel.hidden = !this.startControlsPanel.hidden;
    this.startControlsButton.setAttribute('aria-expanded', String(!this.startControlsPanel.hidden));
  }
  private bindRepeatButton(element: HTMLElement, action: () => void): void {
    let delayTimer = 0;
    let repeatTimer = 0;
    element.addEventListener('click', action);
    element.addEventListener('pointerdown', () => {
      delayTimer = window.setTimeout(() => {
        action();
        repeatTimer = window.setInterval(action, 110);
      }, 430);
    });
    const stop = (): void => { clearTimeout(delayTimer); clearInterval(repeatTimer); };
    element.addEventListener('pointerup', stop);
    element.addEventListener('pointercancel', stop);
    element.addEventListener('lostpointercapture', stop);
  }
  private required(id: string): HTMLElement { const el = document.getElementById(id); if (!el) throw new Error(`Missing UI #${id}`); return el; }
  private onResize = (): void => { this.orientationHint.classList.toggle('visible', IS_COARSE_POINTER && innerHeight > innerWidth); };
}
