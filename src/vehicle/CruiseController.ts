import { MathUtils } from 'three';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
import { kmhToMps, mpsToKmh } from '../config/speedUnits';
import type { VehicleControls } from './VehicleControls';

export interface CruiseState {
  enabled: boolean;
  targetKph: number;
  accelerating: boolean;
}

const storageKey = 'quiet-mile-cruise-speed';

export class CruiseController {
  enabled = true;
  targetKph: number = CONFIG.cruise.defaultKph;
  accelerating = false;
  private readonly output: VehicleControls = { throttle: 0, brake: 0, steering: 0 };
  private readonly persistPreference: boolean;

  constructor(loadPreference = true) {
    this.persistPreference = loadPreference;
    if (!loadPreference) return;
    const saved = Number(localStorage.getItem(storageKey));
    if (Number.isFinite(saved)) this.targetKph = this.clampTarget(saved);
  }

  toggle(): void { this.enabled = !this.enabled; }
  enable(): void { this.enabled = true; }
  disable(): void { this.enabled = false; this.accelerating = false; }

  setTargetKph(value: number): void {
    this.targetKph = this.clampTarget(value);
    if (this.persistPreference) localStorage.setItem(storageKey, this.targetKph.toString());
  }

  adjustTargetKph(delta: number): void { this.setTargetKph(this.targetKph + delta); }
  get targetSpeedMps(): number { return kmhToMps(this.targetKph); }
  get state(): CruiseState { return { enabled: this.enabled, targetKph: this.targetKph, accelerating: this.accelerating }; }

  update(vehicle: { speed: number }, manual: VehicleControls): VehicleControls {
    this.output.steering = manual.steering;
    this.accelerating = manual.throttle > 0.08;
    if (manual.brake > 0.08) {
      this.disable();
      this.output.throttle = manual.throttle;
      this.output.brake = manual.brake;
      return this.output;
    }
    if (!this.enabled) {
      this.output.throttle = manual.throttle;
      this.output.brake = manual.brake;
      return this.output;
    }
    if (this.accelerating) {
      this.output.throttle = Math.max(manual.throttle, this.holdThrottle(vehicle.speed));
      this.output.brake = 0;
      return this.output;
    }

    const error = this.targetSpeedMps - vehicle.speed;
    if (error < -0.25) {
      this.output.throttle = 0;
      this.output.brake = MathUtils.clamp(-error / 9, 0, 0.78);
    } else {
      this.output.throttle = MathUtils.clamp(this.holdThrottle(vehicle.speed) + Math.max(0, error) / 12, 0, 1);
      this.output.brake = 0;
    }
    return this.output;
  }

  private holdThrottle(speed: number): number {
    const forwardSpeed = Math.max(0, speed);
    const ratio = MathUtils.clamp(forwardSpeed / VEHICLE_CONFIG.maxForwardSpeed, 0, 1);
    const engineFalloff = Math.max(0.36, 1 - ratio * 0.55);
    const requiredForce = VEHICLE_CONFIG.rollingResistance
      + VEHICLE_CONFIG.aerodynamicDrag * forwardSpeed * forwardSpeed;
    return MathUtils.clamp(requiredForce / (VEHICLE_CONFIG.maxEngineForce * engineFalloff) + 0.025, 0.06, 0.96);
  }

  private clampTarget(value: number): number {
    const stepped = Math.round(value / CONFIG.cruise.stepKph) * CONFIG.cruise.stepKph;
    return MathUtils.clamp(stepped, CONFIG.cruise.minimumKph, CONFIG.cruise.maximumKph);
  }
}

export function runCruiseControllerProbe(): boolean {
  const cruise = new CruiseController(false);
  const idle: VehicleControls = { throttle: 0, brake: 0, steering: 0 };
  cruise.setTargetKph(999);
  const clampsHigh = cruise.targetKph === CONFIG.cruise.maximumKph;
  cruise.setTargetKph(-20);
  const clampsLow = cruise.targetKph === CONFIG.cruise.minimumKph;
  cruise.setTargetKph(100);
  cruise.enable();
  const accelerates = cruise.update({ speed: 10 }, idle).throttle > 0.2;
  const slows = cruise.update({ speed: 40 }, idle).brake > 0;
  const override = cruise.update({ speed: 20 }, { throttle: 1, brake: 0, steering: 0.3 });
  const gasOverride = override.throttle === 1 && override.brake === 0 && override.steering === 0.3;
  cruise.update({ speed: 20 }, { throttle: 0, brake: 1, steering: 0 });
  const reachesMaximum = simulateCruiseTargetForProbe(CONFIG.cruise.maximumKph) >= CONFIG.cruise.maximumKph - 2;
  const holdsLowSpeed = Math.abs(simulateCruiseTargetForProbe(30) - 30) < 2;
  return clampsHigh && clampsLow && accelerates && slows && gasOverride && !cruise.enabled
    && reachesMaximum && holdsLowSpeed;
}

function simulateCruiseTargetForProbe(targetKph: number): number {
  const cruise = new CruiseController(false);
  cruise.setTargetKph(targetKph);
  let speed = 0;
  const dt = 1 / 60;
  for (let step = 0; step < 90 / dt; step++) {
    const control = cruise.update({ speed }, { throttle: 0, brake: 0, steering: 0 });
    const ratio = MathUtils.clamp(speed / VEHICLE_CONFIG.maxForwardSpeed, 0, 1);
    const engineFalloff = Math.max(0.36, 1 - ratio * 0.55);
    const resistance = speed > 0.01 ? VEHICLE_CONFIG.rollingResistance : 0;
    const force = control.throttle * VEHICLE_CONFIG.maxEngineForce * engineFalloff
      - control.brake * VEHICLE_CONFIG.maxBrakeForce
      - resistance - VEHICLE_CONFIG.aerodynamicDrag * speed * speed;
    speed = MathUtils.clamp(speed + force / VEHICLE_CONFIG.mass * dt, 0, VEHICLE_CONFIG.maxForwardSpeed * 1.04);
  }
  return mpsToKmh(speed);
}
