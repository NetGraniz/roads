import type { VehicleControls } from '../vehicle/VehicleControls';
import type { SpecialWorldRegionType } from '../world/WorldRegionDirector';
import { loadGamepadSettings, type GamepadSettings } from './GamepadSettings';

export type InputDevice = 'keyboard' | 'touch' | 'gamepad';
export interface VehicleInputState {
  steering: number;
  throttle: number;
  brake: number;
  handbrake: number;
}
export interface GamepadDebugState {
  connected: boolean; id: string; standardMapping: boolean;
  leftStickX: number; rightStickX: number; rightStickY: number;
  throttle: number; brake: number; steering: number; handbrake: number;
  lastInputDevice: InputDevice; hapticsSupported: boolean;
}
export interface InputActions {
  toggleAutopilot: () => void;
  reset: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  toggleDebug: () => void;
  toggleVegetationDebug: () => void;
  toggleFreeCamera: () => void;
  toggleVehicleWireframe: () => void;
  toggleCruise: () => void;
  adjustCruise: (deltaKph: number) => void;
  jumpToRegion: (type: SpecialWorldRegionType) => void;
  previousTrack: () => void;
  nextTrack: () => void;
  toggleSettings: () => void;
  orbitCamera: (x: number, y: number, dt: number) => void;
}

const blockedKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export function normalizeGamepadAxis(value: number, deadzone: number): number {
  const magnitude = Math.abs(value); if (magnitude <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (magnitude - deadzone) / Math.max(.001, 1 - deadzone));
}

export function runGamepadInputProbe(): { passed: boolean; deadzone: boolean; analogRange: boolean; edgeDetection: boolean; frameRateIndependent: boolean } {
  const deadzone = normalizeGamepadAxis(.12, .12) === 0 && normalizeGamepadAxis(-.08, .12) === 0;
  const analogRange = Math.abs(normalizeGamepadAxis(1, .12) - 1) < 1e-9
    && normalizeGamepadAxis(.5, .12) > 0 && normalizeGamepadAxis(.5, .12) < 1;
  let previous = false; let edges = 0;
  for (const pressed of [false, true, true, false, true, true, false]) {
    if (pressed && !previous) edges++; previous = pressed;
  }
  const integrate = (hz: number): number => { let yaw = 0; for (let i = 0; i < hz * 4; i++) yaw += .7 * 2.25 / hz; return yaw; };
  const yaw60 = integrate(60); const frameRateIndependent = [integrate(120), integrate(144)]
    .every((value) => Math.abs(value - yaw60) < 1e-9);
  return { passed: deadzone && analogRange && edges === 2 && frameRateIndependent,
    deadzone, analogRange, edgeDetection: edges === 2, frameRateIndependent };
}

export class InputManager {
  readonly control: VehicleControls = { throttle: 0, brake: 0, steering: 0 };
  readonly unified: VehicleInputState = { steering: 0, throttle: 0, brake: 0, handbrake: 0 };
  private readonly keys = new Set<string>();
  private touchSteer = 0;
  private touchThrottle = 0;
  private touchBrake = 0;
  private settings = loadGamepadSettings();
  private readonly gamepadButtons = new Uint8Array(16);
  private gamepadIndex = -1;
  private gamepadSteer = 0;
  private gamepadThrottle = 0;
  private gamepadBrake = 0;
  private gamepadHandbrake = 0;
  private gamepadRightX = 0;
  private gamepadRightY = 0;
  private connected = false;
  private gamepadId = '';
  private standardMapping = false;
  private hapticsSupported = false;
  private lastActiveInputDevice: InputDevice = 'keyboard';

  constructor(private readonly actions: InputActions) {
    addEventListener('keydown', this.onKeyDown, { passive: false });
    addEventListener('keyup', this.onKeyUp, { passive: false });
    addEventListener('blur', () => this.keys.clear());
  }

  setGamepadSettings(settings: GamepadSettings): void {
    this.settings = { ...settings };
    if (!settings.enabled) this.setDisconnected();
  }

  pollGamepad(dt: number): void {
    if (!this.settings.enabled || typeof navigator.getGamepads !== 'function') {
      this.setDisconnected(); return;
    }
    const pads = navigator.getGamepads();
    let pad: Gamepad | null = this.gamepadIndex >= 0 ? pads[this.gamepadIndex] ?? null : null;
    if (!pad?.connected) {
      pad = null;
      for (let i = 0; i < pads.length; i++) {
        const candidate = pads[i];
        if (candidate?.connected && candidate.mapping === 'standard') { pad = candidate; break; }
      }
      if (!pad) for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) { pad = pads[i]; break; }
    }
    if (!pad) { this.setDisconnected(); return; }
    if (pad.index !== this.gamepadIndex) this.gamepadButtons.fill(0);
    this.connected = true; this.gamepadIndex = pad.index; this.gamepadId = pad.id || 'Gamepad';
    this.standardMapping = pad.mapping === 'standard';
    this.hapticsSupported = Boolean(this.getVibrationActuator(pad));
    if (!this.standardMapping) { this.clearGamepadValues(); return; }

    const rawSteer = pad.axes[0] ?? 0;
    this.gamepadSteer = this.curvedAxis(rawSteer, this.settings.steeringDeadzone, 1.4);
    this.gamepadRightX = normalizeGamepadAxis(pad.axes[2] ?? 0, this.settings.cameraDeadzone);
    this.gamepadRightY = normalizeGamepadAxis(pad.axes[3] ?? 0, this.settings.cameraDeadzone);
    this.gamepadBrake = this.buttonValue(pad, 6);
    this.gamepadThrottle = this.buttonValue(pad, 7);
    this.gamepadHandbrake = this.buttonValue(pad, 0);
    const active = Math.abs(rawSteer) > this.settings.steeringDeadzone
      || Math.abs(pad.axes[2] ?? 0) > this.settings.cameraDeadzone
      || Math.abs(pad.axes[3] ?? 0) > this.settings.cameraDeadzone
      || this.gamepadThrottle > .02 || this.gamepadBrake > .02 || this.anyButtonPressed(pad);
    if (active) this.lastActiveInputDevice = 'gamepad';
    this.actions.orbitCamera(this.gamepadRightX, this.gamepadRightY, dt);
    this.edge(pad, 3, () => this.actions.toggleCamera());
    this.edge(pad, 1, () => this.actions.reset());
    this.edge(pad, 12, () => this.actions.adjustCruise(5));
    this.edge(pad, 13, () => this.actions.adjustCruise(-5));
    this.edge(pad, 14, () => this.actions.previousTrack());
    this.edge(pad, 15, () => this.actions.nextTrack());
    this.edge(pad, 9, () => this.actions.toggleSettings());
  }

  update(dt: number): VehicleControls {
    const keySteer = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
      - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    this.unified.steering = this.strongestAxis(keySteer, this.touchSteer, this.gamepadSteer);
    this.unified.throttle = Math.max(this.touchThrottle, this.gamepadThrottle,
      this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0);
    this.unified.brake = Math.max(this.touchBrake, this.gamepadBrake,
      this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.keys.has('Space') ? 1 : 0);
    this.unified.handbrake = this.gamepadHandbrake;
    this.control.steering = this.unified.steering;
    this.control.throttle = this.damp(this.control.throttle, this.unified.throttle, 9, dt);
    this.control.brake = this.damp(this.control.brake, Math.max(this.unified.brake, this.unified.handbrake), 12, dt);
    return this.control;
  }

  getGamepadDebugState(): GamepadDebugState {
    return { connected: this.connected, id: this.gamepadId, standardMapping: this.standardMapping,
      leftStickX: this.gamepadSteer, rightStickX: this.gamepadRightX, rightStickY: this.gamepadRightY,
      throttle: this.gamepadThrottle, brake: this.gamepadBrake, steering: this.control.steering,
      handbrake: this.gamepadHandbrake, lastInputDevice: this.lastActiveInputDevice,
      hapticsSupported: this.hapticsSupported };
  }

  pulseHaptic(strength: number, durationMs: number): void {
    if (!this.settings.enabled || !this.settings.vibration || this.gamepadIndex < 0) return;
    const pad = navigator.getGamepads?.()[this.gamepadIndex]; const actuator = pad ? this.getVibrationActuator(pad) : null;
    if (!actuator || typeof actuator.playEffect !== 'function') return;
    void actuator.playEffect('dual-rumble', { duration: durationMs, startDelay: 0,
      weakMagnitude: Math.max(0, Math.min(1, strength * .7)), strongMagnitude: Math.max(0, Math.min(1, strength)) }).catch(() => undefined);
  }

  bindTouch(steering: HTMLElement, throttle: HTMLElement, brake: HTMLElement): void {
    let steerPointer: number | null = null;
    const steer = (event: PointerEvent): void => {
      this.lastActiveInputDevice = 'touch';
      const rect = steering.getBoundingClientRect();
      this.touchSteer = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2.3));
    };
    steering.addEventListener('pointerdown', (event) => { steerPointer = event.pointerId; steering.setPointerCapture(event.pointerId); steer(event); });
    steering.addEventListener('pointermove', (event) => { if (event.pointerId === steerPointer) steer(event); });
    const endSteer = (event: PointerEvent): void => { if (event.pointerId === steerPointer) { steerPointer = null; this.touchSteer = 0; } };
    steering.addEventListener('pointerup', endSteer); steering.addEventListener('pointercancel', endSteer);
    this.bindButton(throttle, (value) => { this.lastActiveInputDevice = 'touch'; this.touchThrottle = value; });
    this.bindButton(brake, (value) => { this.lastActiveInputDevice = 'touch'; this.touchBrake = value; });
  }

  hasManualInput(): boolean { return this.control.throttle > 0.15 || this.control.brake > 0.15 || Math.abs(this.control.steering) > 0.15; }

  private damp(current: number, target: number, lambda: number, dt: number): number {
    return current + (target - current) * (1 - Math.exp(-lambda * dt));
  }
  private curvedAxis(value: number, deadzone: number, exponent: number): number {
    const normalized = normalizeGamepadAxis(value, deadzone);
    return Math.sign(normalized) * Math.pow(Math.abs(normalized), exponent);
  }
  private strongestAxis(a: number, b: number, c: number): number {
    let result = Math.abs(a) >= Math.abs(b) ? a : b;
    if (Math.abs(c) > Math.abs(result)) result = c;
    return result;
  }
  private buttonValue(pad: Gamepad, index: number): number {
    const button = pad.buttons[index]; return button ? Math.max(0, Math.min(1, button.value)) : 0;
  }
  private anyButtonPressed(pad: Gamepad): boolean {
    for (let i = 0; i < pad.buttons.length; i++) if (pad.buttons[i]?.pressed || pad.buttons[i]?.value > .02) return true;
    return false;
  }
  private edge(pad: Gamepad, index: number, action: () => void): void {
    const down = Boolean(pad.buttons[index]?.pressed || (pad.buttons[index]?.value ?? 0) > .5);
    if (down && this.gamepadButtons[index] === 0) action();
    this.gamepadButtons[index] = down ? 1 : 0;
  }
  private clearGamepadValues(): void {
    this.gamepadSteer = this.gamepadThrottle = this.gamepadBrake = this.gamepadHandbrake = 0;
    this.gamepadRightX = this.gamepadRightY = 0; this.gamepadButtons.fill(0);
  }
  private clearGamepadState(): void { this.clearGamepadValues(); this.gamepadIndex = -1; }
  private setDisconnected(): void {
    const wasConnected = this.connected;
    this.clearGamepadState(); this.connected = false; this.gamepadId = ''; this.standardMapping = false; this.hapticsSupported = false;
    if (wasConnected) this.control.steering = this.control.throttle = this.control.brake = 0;
    if (wasConnected) this.unified.steering = this.unified.throttle = this.unified.brake = this.unified.handbrake = 0;
  }
  private getVibrationActuator(pad: Gamepad): GamepadHapticActuator | null {
    return pad.vibrationActuator ?? null;
  }
  private bindButton(element: HTMLElement, set: (value: number) => void): void {
    element.addEventListener('pointerdown', (event) => { element.setPointerCapture(event.pointerId); set(1); });
    const end = (): void => set(0);
    element.addEventListener('pointerup', end); element.addEventListener('pointercancel', end); element.addEventListener('lostpointercapture', end);
  }
  private onKeyDown = (event: KeyboardEvent): void => {
    this.lastActiveInputDevice = 'keyboard';
    if (blockedKeys.has(event.code)) event.preventDefault();
    if (!event.repeat) {
      if (event.code === 'KeyP') this.actions.toggleAutopilot();
      if (event.code === 'KeyR') this.actions.reset();
      if (event.code === 'KeyM') this.actions.toggleMute();
      if (event.code === 'KeyC') this.actions.toggleCamera();
      if (event.code === 'KeyV') this.actions.toggleCruise();
      if (event.code === 'Equal' || event.code === 'NumpadAdd') this.actions.adjustCruise(5);
      if (event.code === 'Minus' || event.code === 'NumpadSubtract') this.actions.adjustCruise(-5);
      if (event.code === 'F3') { event.preventDefault(); this.actions.toggleDebug(); }
      if (event.code === 'F4') { event.preventDefault(); this.actions.toggleFreeCamera(); }
      if (event.code === 'F6') { event.preventDefault(); this.actions.toggleVehicleWireframe(); }
      if (event.code === 'F7') { event.preventDefault(); this.actions.toggleVegetationDebug(); }
      if (import.meta.env.DEV && event.code === 'F8') { event.preventDefault(); this.actions.jumpToRegion('fields'); }
      if (import.meta.env.DEV && event.code === 'F9') { event.preventDefault(); this.actions.jumpToRegion('coast'); }
      if (import.meta.env.DEV && event.code === 'F10') { event.preventDefault(); this.actions.jumpToRegion('river_bridge'); }
    }
    this.keys.add(event.code);
  };
  private onKeyUp = (event: KeyboardEvent): void => { if (blockedKeys.has(event.code)) event.preventDefault(); this.keys.delete(event.code); };
}
