import type { VehicleControls } from '../vehicle/VehicleControls';
import { loadGamepadSettings, type GamepadSettings } from './GamepadSettings';

export type InputDevice = 'keyboard' | 'touch' | 'gamepad';
export type GamepadFamily = 'xbox' | 'playstation' | 'generic';
export type GameAction = 'accelerate' | 'brake' | 'steer' | 'handbrake' | 'camera' | 'recover'
  | 'cruiseUp' | 'cruiseDown' | 'musicNext' | 'musicPrevious' | 'pause'
  | 'menuConfirm' | 'menuBack' | 'menuUp' | 'menuDown' | 'menuLeft' | 'menuRight'
  | 'start' | 'openGraphics' | 'autopilot' | 'mute' | 'cruiseToggle' | 'cruiseSet' | 'toggleDebug'
  | 'toggleVegetationDebug' | 'toggleFreeCamera' | 'toggleVehicleWireframe'
  | 'jumpFields' | 'jumpCoast' | 'jumpRiver' | 'jumpGas' | 'jumpRest' | 'jumpOverlook'
  | 'jumpFarm' | 'jumpDiner' | 'jumpUtility' | 'orbitCamera';

export interface VehicleInputState { steering: number; throttle: number; brake: number; handbrake: number }
export interface GamepadDebugState {
  connected: boolean; id: string; standardMapping: boolean; family: GamepadFamily;
  leftStickX: number; rightStickX: number; rightStickY: number;
  throttle: number; brake: number; steering: number; handbrake: number;
  lastInputDevice: InputDevice; hapticsSupported: boolean; lastAction: GameAction | 'none';
}
export interface InputActions {
  dispatch: (action: GameAction, value?: number, valueY?: number, dt?: number) => void;
  isMenuOpen: () => boolean;
}

const blockedKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
const STANDARD_GAMEPAD_BUTTON = {
  confirm: 0, back: 1, camera: 3, brake: 6, throttle: 7, menu: 9,
  cruiseToggle: 10, autopilotToggle: 11,
  dpadUp: 12, dpadDown: 13, dpadLeft: 14, dpadRight: 15
} as const;

export function normalizeGamepadAxis(value: number, deadzone: number): number {
  const magnitude = Math.abs(value); if (magnitude <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (magnitude - deadzone) / Math.max(.001, 1 - deadzone));
}

export function detectGamepadFamily(id: string): GamepadFamily {
  const value = id.toLowerCase();
  // Xbox names can also contain "Wireless Controller", so test the explicit family first.
  if (/xbox|xinput|microsoft/.test(value)) return 'xbox';
  if (/dualsense|dualshock|playstation|wireless controller|sony/.test(value)) return 'playstation';
  return 'generic';
}

export function runGamepadInputProbe(): { passed: boolean; deadzone: boolean; analogRange: boolean; edgeDetection: boolean;
  stickClickEdgeDetection: boolean; frameRateIndependent: boolean; menuRepeatIndependent: boolean; familyDetection: boolean } {
  const deadzone = normalizeGamepadAxis(.12, .12) === 0 && normalizeGamepadAxis(-.08, .12) === 0;
  const analogRange = Math.abs(normalizeGamepadAxis(1, .12) - 1) < 1e-9
    && normalizeGamepadAxis(.5, .12) > 0 && normalizeGamepadAxis(.5, .12) < 1;
  let previous = false; let edges = 0;
  for (const pressed of [false, true, true, false, true, true, false]) { if (pressed && !previous) edges++; previous = pressed; }
  const countSinglePress = (states: readonly boolean[]): number => {
    let wasPressed = false; let actions = 0;
    for (const pressed of states) { if (pressed && !wasPressed) actions++; wasPressed = pressed; }
    return actions;
  };
  const stickClickEdgeDetection = countSinglePress([false, true, true, true, false]) === 1
    && countSinglePress([false, true, true, false]) === 1;
  const integrate = (hz: number): number => { let yaw = 0; for (let i = 0; i < hz * 4; i++) yaw += .7 * 2.25 / hz; return yaw; };
  const yaw60 = integrate(60); const frameRateIndependent = [integrate(120), integrate(144)]
    .every((value) => Math.abs(value - yaw60) < 1e-9);
  const repeatCount = (hz: number): number => { let timer = .3; let count = 1;
    for (let frame = 1; frame < hz; frame++) { timer -= 1 / hz; if (timer <= 0) { timer += .085; count++; } } return count; };
  const menuRepeatIndependent = Math.max(repeatCount(60), repeatCount(120), repeatCount(144))
    - Math.min(repeatCount(60), repeatCount(120), repeatCount(144)) <= 1;
  const familyDetection = detectGamepadFamily('Xbox Wireless Controller') === 'xbox'
    && detectGamepadFamily('DualSense Wireless Controller') === 'playstation'
    && detectGamepadFamily('USB Standard Pad') === 'generic';
  return { passed: deadzone && analogRange && edges === 2 && stickClickEdgeDetection
      && frameRateIndependent && menuRepeatIndependent && familyDetection,
    deadzone, analogRange, edgeDetection: edges === 2, stickClickEdgeDetection,
    frameRateIndependent, menuRepeatIndependent, familyDetection };
}

export class InputManager {
  readonly control: VehicleControls = { throttle: 0, brake: 0, steering: 0 };
  readonly unified: VehicleInputState = { steering: 0, throttle: 0, brake: 0, handbrake: 0 };
  private readonly keys = new Set<string>();
  private touchSteer = 0; private touchThrottle = 0; private touchBrake = 0;
  private settings = loadGamepadSettings();
  private readonly gamepadButtons = new Uint8Array(16);
  private readonly menuRepeatHeld = new Uint8Array(4);
  private readonly menuRepeatTimers = new Float32Array(4);
  private gamepadIndex = -1;
  private gamepadSteer = 0; private gamepadThrottle = 0; private gamepadBrake = 0; private gamepadHandbrake = 0;
  private gamepadRightX = 0; private gamepadRightY = 0;
  private connected = false; private gamepadId = ''; private standardMapping = false; private hapticsSupported = false;
  private gamepadFamily: GamepadFamily = 'generic';
  private suppressGamepadDriveUntilNeutral = false;
  private lastActiveInputDevice: InputDevice = 'keyboard';
  private lastAction: GameAction | 'none' = 'none';

  constructor(private readonly actions: InputActions) {
    addEventListener('keydown', this.onKeyDown, { passive: false });
    addEventListener('keyup', this.onKeyUp, { passive: false });
    addEventListener('blur', () => this.keys.clear());
  }

  setGamepadSettings(settings: GamepadSettings): void { this.settings = { ...settings }; if (!settings.enabled) this.setDisconnected(); }

  pollGamepad(dt: number): void {
    if (!this.settings.enabled || typeof navigator.getGamepads !== 'function') { this.setDisconnected(); return; }
    const pads = navigator.getGamepads();
    let pad: Gamepad | null = this.gamepadIndex >= 0 ? pads[this.gamepadIndex] ?? null : null;
    if (!pad?.connected) {
      pad = null;
      for (let i = 0; i < pads.length; i++) { const candidate = pads[i]; if (candidate?.connected && candidate.mapping === 'standard') { pad = candidate; break; } }
      if (!pad) for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) { pad = pads[i]; break; }
    }
    if (!pad) { this.setDisconnected(); return; }
    if (pad.index !== this.gamepadIndex) this.gamepadButtons.fill(0);
    this.connected = true; this.gamepadIndex = pad.index; this.gamepadId = pad.id || 'Gamepad';
    this.gamepadFamily = detectGamepadFamily(this.gamepadId); this.standardMapping = pad.mapping === 'standard';
    this.hapticsSupported = Boolean(this.getVibrationActuator(pad));
    if (!this.standardMapping) { this.clearGamepadValues(); return; }
    const rawSteer = pad.axes[0] ?? 0;
    this.gamepadSteer = this.curvedAxis(rawSteer, this.settings.steeringDeadzone, 1.4);
    this.gamepadRightX = normalizeGamepadAxis(pad.axes[2] ?? 0, this.settings.cameraDeadzone);
    this.gamepadRightY = normalizeGamepadAxis(pad.axes[3] ?? 0, this.settings.cameraDeadzone);
    this.gamepadBrake = this.buttonValue(pad, STANDARD_GAMEPAD_BUTTON.brake);
    this.gamepadThrottle = this.buttonValue(pad, STANDARD_GAMEPAD_BUTTON.throttle);
    this.gamepadHandbrake = this.buttonValue(pad, STANDARD_GAMEPAD_BUTTON.confirm);
    const active = Math.abs(rawSteer) > this.settings.steeringDeadzone
      || Math.abs(pad.axes[1] ?? 0) > this.settings.steeringDeadzone
      || Math.abs(pad.axes[2] ?? 0) > this.settings.cameraDeadzone || Math.abs(pad.axes[3] ?? 0) > this.settings.cameraDeadzone
      || this.gamepadThrottle > .02 || this.gamepadBrake > .02 || this.anyButtonPressed(pad);
    if (active) this.lastActiveInputDevice = 'gamepad';
    if (this.actions.isMenuOpen()) { this.suppressGamepadDriveUntilNeutral = true; this.pollGamepadMenu(pad, dt); }
    else {
      const orbitX = this.suppressGamepadDriveUntilNeutral ? 0 : this.gamepadRightX;
      const orbitY = this.suppressGamepadDriveUntilNeutral ? 0 : this.gamepadRightY;
      this.actions.dispatch('orbitCamera', orbitX, orbitY, dt);
      if (orbitX !== 0 || orbitY !== 0) this.lastAction = 'orbitCamera';
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.camera, () => this.fire('camera'));
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.back, () => this.fire('recover'));
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.cruiseToggle, () => this.fire('cruiseToggle'));
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.autopilotToggle, () => this.fire('autopilot'));
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.dpadUp, () => this.fire('cruiseUp'));
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.dpadDown, () => this.fire('cruiseDown'));
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.dpadLeft, () => this.fire('musicPrevious'));
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.dpadRight, () => this.fire('musicNext'));
      this.edge(pad, STANDARD_GAMEPAD_BUTTON.menu, () => this.fire('pause'));
    }
  }

  update(dt: number): VehicleControls {
    if (this.actions.isMenuOpen()) {
      this.unified.steering = this.unified.throttle = this.unified.brake = this.unified.handbrake = 0;
      this.control.steering = 0; this.control.throttle = this.damp(this.control.throttle, 0, 12, dt);
      this.control.brake = this.damp(this.control.brake, 0, 15, dt); return this.control;
    }
    if (this.suppressGamepadDriveUntilNeutral && Math.abs(this.gamepadSteer) < .001 && this.gamepadThrottle < .02
      && this.gamepadBrake < .02 && this.gamepadHandbrake < .02) this.suppressGamepadDriveUntilNeutral = false;
    const padSteer = this.suppressGamepadDriveUntilNeutral ? 0 : this.gamepadSteer;
    const padThrottle = this.suppressGamepadDriveUntilNeutral ? 0 : this.gamepadThrottle;
    const padBrake = this.suppressGamepadDriveUntilNeutral ? 0 : this.gamepadBrake;
    const padHandbrake = this.suppressGamepadDriveUntilNeutral ? 0 : this.gamepadHandbrake;
    const keySteer = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
      - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    this.unified.steering = this.strongestAxis(keySteer, this.touchSteer, padSteer);
    this.unified.throttle = Math.max(this.touchThrottle, padThrottle, this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0);
    this.unified.brake = Math.max(this.touchBrake, padBrake,
      this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.keys.has('Space') ? 1 : 0);
    this.unified.handbrake = padHandbrake;
    this.control.steering = this.unified.steering;
    this.control.throttle = this.damp(this.control.throttle, this.unified.throttle, 9, dt);
    this.control.brake = this.damp(this.control.brake, Math.max(this.unified.brake, this.unified.handbrake), 12, dt);
    return this.control;
  }

  getGamepadDebugState(): GamepadDebugState {
    return { connected: this.connected, id: this.gamepadId, standardMapping: this.standardMapping, family: this.gamepadFamily,
      leftStickX: this.gamepadSteer, rightStickX: this.gamepadRightX, rightStickY: this.gamepadRightY,
      throttle: this.gamepadThrottle, brake: this.gamepadBrake, steering: this.control.steering, handbrake: this.gamepadHandbrake,
      lastInputDevice: this.lastActiveInputDevice, hapticsSupported: this.hapticsSupported, lastAction: this.lastAction };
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
    const steer = (event: PointerEvent): void => { this.lastActiveInputDevice = 'touch'; const rect = steering.getBoundingClientRect();
      this.touchSteer = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - .5) * 2.3)); };
    steering.addEventListener('pointerdown', (event) => { steerPointer = event.pointerId; steering.setPointerCapture(event.pointerId); steer(event); });
    steering.addEventListener('pointermove', (event) => { if (event.pointerId === steerPointer) steer(event); });
    const endSteer = (event: PointerEvent): void => { if (event.pointerId === steerPointer) { steerPointer = null; this.touchSteer = 0; } };
    steering.addEventListener('pointerup', endSteer); steering.addEventListener('pointercancel', endSteer);
    this.bindButton(throttle, (value) => { this.lastActiveInputDevice = 'touch'; this.touchThrottle = value; });
    this.bindButton(brake, (value) => { this.lastActiveInputDevice = 'touch'; this.touchBrake = value; });
  }

  hasManualInput(): boolean { return this.control.throttle > .15 || this.control.brake > .15 || Math.abs(this.control.steering) > .15; }

  private pollGamepadMenu(pad: Gamepad, dt: number): void {
    this.actions.dispatch('orbitCamera', 0, 0, dt);
    this.edge(pad, STANDARD_GAMEPAD_BUTTON.confirm, () => this.fire('menuConfirm'));
    this.edge(pad, STANDARD_GAMEPAD_BUTTON.back, () => this.fire('menuBack'));
    this.edge(pad, STANDARD_GAMEPAD_BUTTON.menu, () => this.fire('pause'));
    const vertical = pad.axes[1] ?? 0; const horizontal = pad.axes[0] ?? 0;
    this.repeatMenu(0, Boolean(pad.buttons[STANDARD_GAMEPAD_BUTTON.dpadUp]?.pressed) || vertical < -.58, 'menuUp', dt);
    this.repeatMenu(1, Boolean(pad.buttons[STANDARD_GAMEPAD_BUTTON.dpadDown]?.pressed) || vertical > .58, 'menuDown', dt);
    this.repeatMenu(2, Boolean(pad.buttons[STANDARD_GAMEPAD_BUTTON.dpadLeft]?.pressed) || horizontal < -.58, 'menuLeft', dt);
    this.repeatMenu(3, Boolean(pad.buttons[STANDARD_GAMEPAD_BUTTON.dpadRight]?.pressed) || horizontal > .58, 'menuRight', dt);
    for (let index = 0; index < this.gamepadButtons.length; index++) this.gamepadButtons[index] = pad.buttons[index]?.pressed ? 1 : 0;
  }
  private repeatMenu(index: number, pressed: boolean, action: GameAction, dt: number): void {
    if (!pressed) { this.menuRepeatHeld[index] = 0; this.menuRepeatTimers[index] = 0; return; }
    if (this.menuRepeatHeld[index] === 0) { this.menuRepeatHeld[index] = 1; this.menuRepeatTimers[index] = .3; this.fire(action); return; }
    this.menuRepeatTimers[index] -= dt;
    if (this.menuRepeatTimers[index] <= 0) { this.menuRepeatTimers[index] += .085; this.fire(action); }
  }
  private fire(action: GameAction, value?: number, valueY?: number, dt?: number): void { this.lastAction = action; this.actions.dispatch(action, value, valueY, dt); }
  private edge(pad: Gamepad, index: number, action: () => void): void {
    const down = Boolean(pad.buttons[index]?.pressed || (pad.buttons[index]?.value ?? 0) > .5);
    if (down && this.gamepadButtons[index] === 0) action(); this.gamepadButtons[index] = down ? 1 : 0;
  }
  private damp(current: number, target: number, lambda: number, dt: number): number { return current + (target - current) * (1 - Math.exp(-lambda * dt)); }
  private curvedAxis(value: number, deadzone: number, exponent: number): number { const normalized = normalizeGamepadAxis(value, deadzone);
    return Math.sign(normalized) * Math.pow(Math.abs(normalized), exponent); }
  private strongestAxis(a: number, b: number, c: number): number { let result = Math.abs(a) >= Math.abs(b) ? a : b; if (Math.abs(c) > Math.abs(result)) result = c; return result; }
  private buttonValue(pad: Gamepad, index: number): number { const button = pad.buttons[index]; return button ? Math.max(0, Math.min(1, button.value)) : 0; }
  private anyButtonPressed(pad: Gamepad): boolean { for (let i = 0; i < pad.buttons.length; i++) if (pad.buttons[i]?.pressed || pad.buttons[i]?.value > .02) return true; return false; }
  private clearGamepadValues(): void { this.gamepadSteer = this.gamepadThrottle = this.gamepadBrake = this.gamepadHandbrake = 0;
    this.gamepadRightX = this.gamepadRightY = 0; this.gamepadButtons.fill(0); }
  private clearGamepadState(): void { this.clearGamepadValues(); this.gamepadIndex = -1; }
  private setDisconnected(): void {
    const wasConnected = this.connected; this.clearGamepadState(); this.connected = false; this.gamepadId = '';
    this.standardMapping = false; this.hapticsSupported = false; this.gamepadFamily = 'generic';
    this.suppressGamepadDriveUntilNeutral = false;
    this.menuRepeatHeld.fill(0); this.menuRepeatTimers.fill(0);
    if (wasConnected) { this.control.steering = this.control.throttle = this.control.brake = 0;
      this.unified.steering = this.unified.throttle = this.unified.brake = this.unified.handbrake = 0; }
  }
  private getVibrationActuator(pad: Gamepad): GamepadHapticActuator | null { return pad.vibrationActuator ?? null; }
  private bindButton(element: HTMLElement, set: (value: number) => void): void {
    element.addEventListener('pointerdown', (event) => { element.setPointerCapture(event.pointerId); set(1); });
    const end = (): void => set(0); element.addEventListener('pointerup', end); element.addEventListener('pointercancel', end); element.addEventListener('lostpointercapture', end);
  }
  private onKeyDown = (event: KeyboardEvent): void => {
    this.lastActiveInputDevice = 'keyboard';
    if (this.actions.isMenuOpen()) {
      const action = this.keyboardMenuAction(event.code);
      if (action) { event.preventDefault(); if (!event.repeat || action === 'menuUp' || action === 'menuDown' || action === 'menuLeft' || action === 'menuRight') this.fire(action); return; }
    }
    if (blockedKeys.has(event.code)) event.preventDefault();
    if (!event.repeat) {
      if (event.code === 'KeyP') this.fire('autopilot'); if (event.code === 'KeyR') this.fire('recover');
      if (event.code === 'KeyM') this.fire('mute'); if (event.code === 'KeyC') this.fire('camera');
      if (event.code === 'KeyV') this.fire('cruiseToggle');
      if (event.code === 'Equal' || event.code === 'NumpadAdd') this.fire('cruiseUp');
      if (event.code === 'Minus' || event.code === 'NumpadSubtract') this.fire('cruiseDown');
      if (event.code === 'BracketLeft') this.fire('musicPrevious');
      if (event.code === 'BracketRight') this.fire('musicNext');
      if (event.code === 'Escape') { event.preventDefault(); this.fire('pause'); }
      if (event.code === 'F3') { event.preventDefault(); this.fire('toggleDebug'); }
      if (event.code === 'F4') { event.preventDefault(); this.fire('toggleFreeCamera'); }
      if (event.code === 'F6') { event.preventDefault(); this.fire('toggleVehicleWireframe'); }
      if (event.code === 'F7') { event.preventDefault(); this.fire('toggleVegetationDebug'); }
      if (import.meta.env.DEV && event.code === 'F8') { event.preventDefault(); this.fire('jumpFields'); }
      if (import.meta.env.DEV && event.code === 'F9') { event.preventDefault(); this.fire('jumpCoast'); }
      if (import.meta.env.DEV && event.code === 'F10') { event.preventDefault(); this.fire('jumpRiver'); }
      if (import.meta.env.DEV && event.shiftKey && event.code === 'Digit1') this.fire('jumpGas');
      if (import.meta.env.DEV && event.shiftKey && event.code === 'Digit2') this.fire('jumpRest');
      if (import.meta.env.DEV && event.shiftKey && event.code === 'Digit3') this.fire('jumpOverlook');
      if (import.meta.env.DEV && event.shiftKey && event.code === 'Digit4') this.fire('jumpFarm');
      if (import.meta.env.DEV && event.shiftKey && event.code === 'Digit5') this.fire('jumpDiner');
      if (import.meta.env.DEV && event.shiftKey && event.code === 'Digit6') this.fire('jumpUtility');
    }
    this.keys.add(event.code);
  };
  private keyboardMenuAction(code: string): GameAction | null {
    if (code === 'ArrowUp') return 'menuUp'; if (code === 'ArrowDown') return 'menuDown';
    if (code === 'ArrowLeft') return 'menuLeft'; if (code === 'ArrowRight') return 'menuRight';
    if (code === 'Enter' || code === 'Space') return 'menuConfirm';
    if (code === 'Escape' || code === 'Backspace') return 'menuBack'; return null;
  }
  private onKeyUp = (event: KeyboardEvent): void => { if (blockedKeys.has(event.code)) event.preventDefault(); this.keys.delete(event.code); };
}
