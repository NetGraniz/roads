export interface ControlState { throttle: number; brake: number; steer: number }
export interface InputActions {
  toggleAutopilot: () => void;
  reset: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  toggleDebug: () => void;
}

const blockedKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class InputManager {
  readonly control: ControlState = { throttle: 0, brake: 0, steer: 0 };
  private readonly keys = new Set<string>();
  private touchSteer = 0;
  private touchThrottle = 0;
  private touchBrake = 0;

  constructor(private readonly actions: InputActions) {
    addEventListener('keydown', this.onKeyDown, { passive: false });
    addEventListener('keyup', this.onKeyUp, { passive: false });
    addEventListener('blur', () => this.keys.clear());
  }

  update(dt: number): ControlState {
    const keySteer = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
      - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const targetSteer = Math.abs(this.touchSteer) > 0.01 ? this.touchSteer : keySteer;
    const targetThrottle = Math.max(this.touchThrottle, this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0);
    const targetBrake = Math.max(this.touchBrake, this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.keys.has('Space') ? 1 : 0);
    this.control.steer = this.damp(this.control.steer, targetSteer, targetSteer === 0 ? 10 : 7, dt);
    this.control.throttle = this.damp(this.control.throttle, targetThrottle, 9, dt);
    this.control.brake = this.damp(this.control.brake, targetBrake, 12, dt);
    return this.control;
  }

  bindTouch(steering: HTMLElement, throttle: HTMLElement, brake: HTMLElement): void {
    let steerPointer: number | null = null;
    const steer = (event: PointerEvent): void => {
      const rect = steering.getBoundingClientRect();
      this.touchSteer = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2.3));
    };
    steering.addEventListener('pointerdown', (event) => { steerPointer = event.pointerId; steering.setPointerCapture(event.pointerId); steer(event); });
    steering.addEventListener('pointermove', (event) => { if (event.pointerId === steerPointer) steer(event); });
    const endSteer = (event: PointerEvent): void => { if (event.pointerId === steerPointer) { steerPointer = null; this.touchSteer = 0; } };
    steering.addEventListener('pointerup', endSteer); steering.addEventListener('pointercancel', endSteer);
    this.bindButton(throttle, (value) => { this.touchThrottle = value; });
    this.bindButton(brake, (value) => { this.touchBrake = value; });
  }

  hasManualInput(): boolean { return this.control.throttle > 0.15 || this.control.brake > 0.15 || Math.abs(this.control.steer) > 0.15; }

  private damp(current: number, target: number, lambda: number, dt: number): number {
    return current + (target - current) * (1 - Math.exp(-lambda * dt));
  }
  private bindButton(element: HTMLElement, set: (value: number) => void): void {
    element.addEventListener('pointerdown', (event) => { element.setPointerCapture(event.pointerId); set(1); });
    const end = (): void => set(0);
    element.addEventListener('pointerup', end); element.addEventListener('pointercancel', end); element.addEventListener('lostpointercapture', end);
  }
  private onKeyDown = (event: KeyboardEvent): void => {
    if (blockedKeys.has(event.code)) event.preventDefault();
    if (!event.repeat) {
      if (event.code === 'KeyP') this.actions.toggleAutopilot();
      if (event.code === 'KeyR') this.actions.reset();
      if (event.code === 'KeyM') this.actions.toggleMute();
      if (event.code === 'KeyC') this.actions.toggleCamera();
      if (event.code === 'F3') { event.preventDefault(); this.actions.toggleDebug(); }
    }
    this.keys.add(event.code);
  };
  private onKeyUp = (event: KeyboardEvent): void => { if (blockedKeys.has(event.code)) event.preventDefault(); this.keys.delete(event.code); };
}
