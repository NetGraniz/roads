import { MathUtils } from 'three';
import { CONFIG } from '../config/gameConfig';
import { kmhToMps, mpsToKmh } from '../config/speedUnits';

export interface TransmissionState {
  gear: number;
  rpm: number;
  driveMultiplier: number;
  justShifted: boolean;
  shiftDirection: -1 | 0 | 1;
  backfire: boolean;
}

export class Transmission {
  gear = 1;
  rpm = 900;
  private shiftTimer = 0;
  private readonly state: TransmissionState = {
    gear: 1, rpm: 900, driveMultiplier: CONFIG.transmission.torqueMultipliers[0],
    justShifted: false, shiftDirection: 0, backfire: false
  };

  update(dt: number, speedMps: number, throttle: number): TransmissionState {
    const speedKph = mpsToKmh(Math.max(0, speedMps));
    this.state.justShifted = false;
    this.state.shiftDirection = 0;
    this.state.backfire = false;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);

    if (this.shiftTimer === 0) {
      if (this.gear < CONFIG.transmission.gearCount
        && speedKph >= CONFIG.transmission.upshiftKph[this.gear - 1]) {
        this.beginShift(1, throttle, speedKph);
      } else if (this.gear > 1
        && speedKph <= CONFIG.transmission.downshiftKph[this.gear - 1]) {
        this.beginShift(-1, throttle, speedKph);
      }
    }

    const lowerSpeed = this.gear === 1 ? 0 : CONFIG.transmission.downshiftKph[this.gear - 1];
    const upperSpeed = this.gear === CONFIG.transmission.gearCount
      ? CONFIG.cruise.maximumKph : CONFIG.transmission.upshiftKph[this.gear - 1];
    const gearProgress = MathUtils.clamp((speedKph - lowerSpeed) / Math.max(1, upperSpeed - lowerSpeed), 0, 1);
    this.rpm = 900 + gearProgress * 5600;
    const shiftProgress = 1 - this.shiftTimer / CONFIG.transmission.shiftDuration;
    const torqueRecovery = this.shiftTimer > 0
      ? MathUtils.lerp(0.24, 1, shiftProgress * shiftProgress * (3 - 2 * shiftProgress)) : 1;

    this.state.gear = this.gear;
    this.state.rpm = this.rpm;
    this.state.driveMultiplier = CONFIG.transmission.torqueMultipliers[this.gear - 1] * torqueRecovery;
    return this.state;
  }

  reset(): void {
    this.gear = 1;
    this.rpm = 900;
    this.shiftTimer = 0;
    this.state.gear = 1;
    this.state.rpm = 900;
    this.state.justShifted = false;
    this.state.shiftDirection = 0;
    this.state.backfire = false;
  }

  private beginShift(direction: -1 | 1, throttle: number, speedKph: number): void {
    this.gear = MathUtils.clamp(this.gear + direction, 1, CONFIG.transmission.gearCount);
    this.shiftTimer = CONFIG.transmission.shiftDuration;
    this.state.justShifted = true;
    this.state.shiftDirection = direction;
    this.state.backfire = direction > 0 && throttle > 0.42 && speedKph > 18;
  }
}

export function runTransmissionProbe(): boolean {
  const transmission = new Transmission();
  const dt = 1 / 60;
  const expectedGears: Array<[number, number]> = [[0, 1], [44, 2], [79, 3], [120, 4], [170, 5], [235, 6]];
  for (const [speedKph, expectedGear] of expectedGears) {
    for (let step = 0; step < 30; step++) transmission.update(dt, kmhToMps(speedKph), 0.8);
    if (transmission.gear !== expectedGear) return false;
  }
  for (let step = 0; step < 180; step++) transmission.update(dt, kmhToMps(20), 0);
  return transmission.gear === 1 && transmission.rpm >= 900 && transmission.rpm <= 6500;
}
