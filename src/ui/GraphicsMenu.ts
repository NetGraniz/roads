import {
  loadGraphicsSettings, resetGraphicsSettings, saveGraphicsSettings,
  type GraphicsSettings
} from '../config/GraphicsSettings';
import { VEHICLE_COLORS } from '../config/VehicleColors';
import { loadGamepadSettings, resetGamepadSettings, saveGamepadSettings, type GamepadSettings } from '../input/GamepadSettings';
import type { GamepadDebugState } from '../input/InputManager';

type Key = keyof GraphicsSettings;
interface RangeSpec { key: Key; label: string; min: number; max: number; step: number; suffix?: string; heavy?: boolean }

const sections: readonly [string, readonly RangeSpec[]][] = [
  ['DISPLAY', [
    { key: 'renderScale', label: 'Render Scale', min: .5, max: 2, step: .25, suffix: '×' },
    { key: 'drawDistance', label: 'Draw Distance', min: 350, max: 1200, step: 50, suffix: ' m', heavy: true },
    { key: 'terrainDistance', label: 'Terrain Distance', min: 400, max: 1200, step: 50, suffix: ' m', heavy: true }
  ]],
  ['WORLD', [
    { key: 'objectDensity', label: 'Rock / Object Density', min: 0, max: 300, step: 10, suffix: '%', heavy: true }
  ]],
  ['VEGETATION', [
    { key: 'treeNearDistance', label: 'Tree Near Detail', min: 80, max: 180, step: 5, suffix: ' m', heavy: true },
    { key: 'treeMidDistance', label: 'Tree Mid Detail', min: 120, max: 450, step: 10, suffix: ' m', heavy: true },
    { key: 'treeFarDistance', label: 'Tree Far Distance', min: 300, max: 900, step: 25, suffix: ' m', heavy: true },
    { key: 'bushDistance', label: 'Bush Distance', min: 60, max: 300, step: 10, suffix: ' m', heavy: true },
    { key: 'grassDistance', label: 'Grass Distance', min: 20, max: 120, step: 5, suffix: ' m', heavy: true },
    { key: 'vegetationDensity', label: 'Vegetation Density', min: 0, max: 300, step: 10, suffix: '%', heavy: true },
    { key: 'grassDensity', label: 'Grass Density', min: 0, max: 300, step: 10, suffix: '%', heavy: true },
    { key: 'bushDensity', label: 'Bush Density', min: 0, max: 300, step: 10, suffix: '%', heavy: true },
    { key: 'treeDensity', label: 'Tree Density', min: 0, max: 300, step: 10, suffix: '%', heavy: true }
  ]],
  ['LIGHTING & SHADOWS', [
    { key: 'shadowDistance', label: 'Shadow Distance', min: 25, max: 160, step: 5, suffix: ' m' },
    { key: 'shadowSoftness', label: 'Shadow Softness', min: 0, max: 8, step: 1 },
    { key: 'headlightDistance', label: 'Headlight Distance', min: 30, max: 160, step: 5, suffix: ' m' }
  ]],
  ['POST PROCESSING', [
    { key: 'sunGlare', label: 'Sun Glare', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'lensFlare', label: 'Lens Flare', min: 0, max: 100, step: 5, suffix: '%' }
  ]],
  ['CLOUDS & SKY', [
    { key: 'cloudDensity', label: 'Cloud Density', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'cloudCoverage', label: 'Cloud Coverage', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'cloudOpacity', label: 'Cloud Opacity', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'cloudSpeed', label: 'Cloud Speed', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'cycleLengthMinutes', label: 'Day / Night Cycle', min: 5, max: 60, step: 5, suffix: ' min' }
  ]],
  ['SPEED EFFECTS', [
    { key: 'speedEffectsMaster', label: 'Speed Effects Master', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'dynamicFov', label: 'Dynamic FOV', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'speedStreaks', label: 'Speed Streaks', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'cameraShake', label: 'Camera Shake', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'highSpeedCameraLag', label: 'High Speed Camera Lag', min: 0, max: 100, step: 5, suffix: '%' }
  ]],
  ['MUSIC REACTIVE EFFECTS', [
    { key: 'bassEffectStrength', label: 'Bass Effect Strength', min: 0, max: 100, step: 5, suffix: '%' },
    { key: 'bassFovEffect', label: 'Bass FOV Effect', min: 0, max: 100, step: 5, suffix: '%' }
  ]]
];

const toggles: readonly [Key, string, string][] = [
  ['shadows', 'LIGHTING & SHADOWS', 'Shadows'], ['vegetationShadows', 'LIGHTING & SHADOWS', 'Vegetation Shadows'],
  ['headlightShadows', 'LIGHTING & SHADOWS', 'Headlight Shadows'], ['ambientOcclusion', 'POST PROCESSING', 'Ambient Occlusion'],
  ['bloom', 'POST PROCESSING', 'Bloom'], ['antiAliasing', 'POST PROCESSING', 'Anti-Aliasing'],
  ['clouds', 'CLOUDS & SKY', 'Clouds'], ['bassReactiveCamera', 'MUSIC REACTIVE EFFECTS', 'Bass Reactive Camera']
];

export class GraphicsMenu {
  readonly element = document.createElement('aside');
  settings = loadGraphicsSettings();
  gamepadSettings = loadGamepadSettings();
  private heavyTimer = 0;
  private gamepadStatus: HTMLElement | null = null;
  private lastGamepadStatus = '';

  constructor(private readonly root: HTMLElement, private readonly onChange: (settings: GraphicsSettings, heavy: boolean) => void,
    private readonly onGamepadChange: (settings: GamepadSettings) => void = () => undefined) {
    this.element.className = 'graphics-menu'; this.element.hidden = true;
    this.element.innerHTML = '<header><div><small>CONTROL CENTER</small><strong>SETTINGS</strong></div><button type="button" data-close aria-label="Close settings">×</button></header><div class="graphics-scroll"></div>';
    root.appendChild(this.element);
    const scroll = this.required<HTMLElement>('.graphics-scroll');
    for (const [title, ranges] of sections) {
      const section = document.createElement('section'); section.dataset.section = title;
      section.innerHTML = `<h3>${title}</h3>`; scroll.appendChild(section);
      for (const [key, toggleSection, label] of toggles) if (toggleSection === title) this.addToggle(section, key, label);
      if (title === 'DISPLAY') this.addSelect(section, 'renderScale', 'Render Scale Preset', [['0.5','50%'],['0.75','75%'],['1','100%'],['1.25','125%'],['1.5','150%'],['2','200%']]);
      if (title === 'LIGHTING & SHADOWS') this.addSelect(section, 'shadowResolution', 'Shadow Resolution', [['512','512'],['1024','1024'],['2048','2048'],['4096','4096']]);
      if (title === 'CLOUDS & SKY') {
        this.addSelect(section, 'timeMode', 'Time', [['day','DAY'],['night','NIGHT'],['auto','AUTO']]);
        this.addSelect(section, 'cloudQuality', 'Cloud Quality', [['low','LOW'],['medium','MEDIUM'],['high','HIGH']]);
      }
      ranges.filter((spec) => spec.key !== 'renderScale').forEach((spec) => this.addRange(section, spec));
    }
    this.addVehicleColorSection(scroll);
    this.addGamepadSection(scroll);
    const reset = document.createElement('button'); reset.className = 'graphics-reset'; reset.type = 'button'; reset.textContent = 'RESET GRAPHICS TO DEFAULT';
    reset.addEventListener('click', () => { this.settings = resetGraphicsSettings(); this.refresh(); this.onChange(this.settings, true); }); scroll.appendChild(reset);
    this.required<HTMLButtonElement>('[data-close]').addEventListener('click', () => this.close());
    this.element.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.element.addEventListener('wheel', (event) => event.stopPropagation());
  }

  toggle(force?: boolean): void { this.setOpen(force ?? this.element.hidden); }
  open(): void { this.setOpen(true); }
  close(): void { this.setOpen(false); }
  isOpen(): boolean { return !this.element.hidden; }

  updateGamepadStatus(state: GamepadDebugState): void {
    const text = state.connected
      ? `Connected · ${state.id}${state.standardMapping ? '' : ' · non-standard mapping'}`
      : 'Not Connected';
    if (text === this.lastGamepadStatus) return;
    this.lastGamepadStatus = text;
    if (this.gamepadStatus) { this.gamepadStatus.textContent = text; this.gamepadStatus.classList.toggle('connected', state.connected); }
  }

  private setOpen(open: boolean): void {
    this.element.hidden = !open;
    this.element.setAttribute('aria-hidden', String(!open));
    this.root.classList.toggle('graphics-open', open);
  }

  private addRange(section: HTMLElement, spec: RangeSpec): void {
    const label = document.createElement('label'); label.className = 'graphics-control';
    label.innerHTML = `<span>${spec.label}<output></output></span><input type="range" min="${spec.min}" max="${spec.max}" step="${spec.step}">`;
    const input = label.querySelector('input') as HTMLInputElement; const output = label.querySelector('output') as HTMLOutputElement;
    input.setAttribute('aria-label', spec.label);
    input.dataset.key = spec.key; input.value = String(this.settings[spec.key]);
    const render = (): void => { output.value = `${input.value}${spec.suffix ?? ''}`; }; render();
    input.addEventListener('input', () => { (this.settings as unknown as Record<string, unknown>)[spec.key] = Number(input.value); render(); this.changed(Boolean(spec.heavy)); });
    section.appendChild(label);
  }

  private addToggle(section: HTMLElement, key: Key, text: string): void {
    const label = document.createElement('label'); label.className = 'graphics-toggle';
    label.innerHTML = `<span>${text}</span><input type="checkbox"><i></i>`; const input = label.querySelector('input') as HTMLInputElement;
    input.dataset.key = key; input.checked = Boolean(this.settings[key]);
    input.addEventListener('change', () => { (this.settings as unknown as Record<string, unknown>)[key] = input.checked; this.changed(key === 'vegetationShadows'); }); section.appendChild(label);
  }

  private addSelect(section: HTMLElement, key: Key, text: string, options: readonly (readonly [string,string])[]): void {
    const label = document.createElement('label'); label.className = 'graphics-select'; label.innerHTML = `<span>${text}</span><select></select>`;
    const select = label.querySelector('select') as HTMLSelectElement; select.dataset.key = key;
    for (const [value, name] of options) select.add(new Option(name, value)); select.value = String(this.settings[key]);
    select.addEventListener('change', () => { const current = this.settings[key]; (this.settings as unknown as Record<string, unknown>)[key] = typeof current === 'number' ? Number(select.value) : select.value; this.changed(key === 'renderScale'); }); section.appendChild(label);
  }

  private changed(heavy: boolean): void {
    saveGraphicsSettings(this.settings); this.onChange(this.settings, false);
    if (!heavy) return; clearTimeout(this.heavyTimer); this.heavyTimer = window.setTimeout(() => this.onChange(this.settings, true), 280);
  }

  private addVehicleColorSection(parent: HTMLElement): void {
    const section = document.createElement('section'); section.dataset.section = 'VEHICLE COLOR';
    section.innerHTML = '<h3>VEHICLE COLOR</h3><div class="vehicle-color-heading"><span>BODY PAINT</span><output></output></div>';
    const output = section.querySelector('output') as HTMLOutputElement;
    const palette = document.createElement('div'); palette.className = 'vehicle-color-palette';
    palette.setAttribute('role', 'radiogroup'); palette.setAttribute('aria-label', 'Vehicle color');
    const showSelectedName = (): void => {
      output.value = VEHICLE_COLORS.find((option) => option.value === this.settings.vehicleColor)?.name ?? 'Dark Red';
    };
    for (const option of VEHICLE_COLORS) {
      const swatch = document.createElement('button'); swatch.type = 'button'; swatch.className = 'vehicle-color-swatch';
      swatch.dataset.vehicleColor = option.value; swatch.title = option.name;
      swatch.setAttribute('aria-label', option.name); swatch.setAttribute('role', 'radio');
      swatch.style.setProperty('--vehicle-color', option.value);
      swatch.addEventListener('pointerenter', () => { output.value = option.name; });
      swatch.addEventListener('focus', () => { output.value = option.name; });
      swatch.addEventListener('pointerleave', showSelectedName);
      swatch.addEventListener('click', () => {
        this.settings.vehicleColor = option.value; this.refreshVehicleColor(); this.changed(false);
      });
      palette.appendChild(swatch);
    }
    section.appendChild(palette); parent.appendChild(section); this.refreshVehicleColor();
  }

  private refreshVehicleColor(): void {
    const option = VEHICLE_COLORS.find((candidate) => candidate.value === this.settings.vehicleColor) ?? VEHICLE_COLORS[4];
    this.element.querySelectorAll<HTMLButtonElement>('[data-vehicle-color]').forEach((swatch) => {
      const selected = swatch.dataset.vehicleColor === option.value;
      swatch.classList.toggle('selected', selected); swatch.setAttribute('aria-checked', String(selected));
    });
    const output = this.element.querySelector<HTMLOutputElement>('[data-section="VEHICLE COLOR"] output');
    if (output) output.value = option.name;
  }

  private addGamepadSection(parent: HTMLElement): void {
    const section = document.createElement('section'); section.dataset.section = 'CONTROLS';
    section.innerHTML = '<h3>CONTROLS</h3><div class="gamepad-status"><strong>GAMEPAD</strong><span>Not Connected</span></div>';
    this.gamepadStatus = section.querySelector('.gamepad-status span');
    const addToggle = (key: 'enabled' | 'vibration' | 'controlHints', labelText: string): void => {
      const label = document.createElement('label'); label.className = 'graphics-toggle';
      label.innerHTML = `<span>${labelText}</span><input type="checkbox"><i></i>`;
      const input = label.querySelector('input') as HTMLInputElement; input.checked = this.gamepadSettings[key]; input.dataset.gamepadKey = key;
      input.addEventListener('change', () => { this.gamepadSettings[key] = input.checked; this.gamepadChanged(); });
      section.appendChild(label);
    };
    const addRange = (key: 'steeringDeadzone' | 'cameraDeadzone', labelText: string): void => {
      const label = document.createElement('label'); label.className = 'graphics-control';
      label.innerHTML = `<span>${labelText}<output></output></span><input type="range" min="0.05" max="0.30" step="0.01">`;
      const input = label.querySelector('input') as HTMLInputElement; const output = label.querySelector('output') as HTMLOutputElement;
      input.value = String(this.gamepadSettings[key]); input.dataset.gamepadKey = key;
      const render = (): void => { output.value = `${Math.round(Number(input.value) * 100)}%`; }; render();
      input.addEventListener('input', () => { this.gamepadSettings[key] = Number(input.value); render(); this.gamepadChanged(); });
      section.appendChild(label);
    };
    addToggle('enabled', 'Gamepad Enabled'); addRange('steeringDeadzone', 'Steering Deadzone');
    addRange('cameraDeadzone', 'Camera Deadzone'); addToggle('vibration', 'Vibration');
    addToggle('controlHints', 'Control Hints');
    const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'graphics-reset'; reset.textContent = 'RESET GAMEPAD TO DEFAULT';
    reset.addEventListener('click', () => { this.gamepadSettings = resetGamepadSettings(); this.refreshGamepad(); this.onGamepadChange(this.gamepadSettings); });
    section.appendChild(reset); parent.appendChild(section);
  }

  private refreshGamepad(): void {
    this.element.querySelectorAll<HTMLInputElement>('[data-gamepad-key]').forEach((input) => {
      const key = input.dataset.gamepadKey as keyof GamepadSettings;
      if (input.type === 'checkbox') input.checked = Boolean(this.gamepadSettings[key]);
      else { input.value = String(this.gamepadSettings[key]); input.dispatchEvent(new Event('input')); }
    });
  }

  private gamepadChanged(): void { saveGamepadSettings(this.gamepadSettings); this.onGamepadChange(this.gamepadSettings); }

  private refresh(): void {
    this.element.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]').forEach((input) => {
      const key = input.dataset.key as Key; if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = Boolean(this.settings[key]);
      else input.value = String(this.settings[key]); input.dispatchEvent(new Event('input'));
    });
    this.refreshVehicleColor();
  }

  private required<T extends Element>(selector: string): T { const el = this.element.querySelector<T>(selector); if (!el) throw new Error(`Missing graphics menu ${selector}`); return el; }
}
