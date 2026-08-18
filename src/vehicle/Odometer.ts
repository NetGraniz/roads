import { Vector3 } from 'three';

const DEFAULT_STORAGE_KEY = 'quiet-mile-total-distance-meters';
const PERSIST_INTERVAL_METERS = 100;

export interface OdometerState {
  tripMeters: number;
  totalMeters: number;
}

export interface OdometerProbeResult {
  actualMovement: boolean;
  resetProtection: boolean;
  persistence: boolean;
  passed: boolean;
}

export class Odometer {
  private readonly previousPosition = new Vector3();
  private tripMetersValue = 0;
  private totalMetersValue = 0;
  private unpersistedMeters = 0;

  constructor(
    initialPosition: Vector3,
    private readonly storage: Storage | null = localStorage,
    private readonly storageKey = DEFAULT_STORAGE_KEY
  ) {
    this.previousPosition.copy(initialPosition);
    this.totalMetersValue = this.readTotal();
  }

  get state(): OdometerState {
    return { tripMeters: this.tripMetersValue, totalMeters: this.totalMetersValue };
  }

  record(position: Vector3): number {
    const travelled = position.distanceTo(this.previousPosition);
    this.previousPosition.copy(position);
    if (!Number.isFinite(travelled) || travelled <= 0) return 0;
    this.tripMetersValue += travelled;
    this.totalMetersValue += travelled;
    this.unpersistedMeters += travelled;
    if (this.unpersistedMeters >= PERSIST_INTERVAL_METERS) this.flush();
    return travelled;
  }

  /** Re-anchors measurement after reset, inspection placement, or a floating-origin shift. */
  sync(position: Vector3): void {
    this.previousPosition.copy(position);
  }

  flush(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, this.totalMetersValue.toFixed(3));
      this.unpersistedMeters = 0;
    } catch {
      // Storage can be unavailable in privacy modes; trip distance still works in memory.
    }
  }

  private readTotal(): number {
    if (!this.storage) return 0;
    try {
      const stored = this.storage.getItem(this.storageKey);
      if (stored === null) return 0;
      const value = Number(stored);
      return Number.isFinite(value) && value >= 0 ? value : 0;
    } catch {
      return 0;
    }
  }
}

export function runOdometerProbe(storage: Storage = localStorage): OdometerProbeResult {
  const key = 'quiet-mile-odometer-probe';
  storage.removeItem(key);
  const position = new Vector3();
  const odometer = new Odometer(position, storage, key);
  position.set(3, 0, 4);
  odometer.record(position);
  const actualMovement = Math.abs(odometer.state.tripMeters - 5) < 0.0001;
  position.set(10_000, 200, -8_000);
  odometer.sync(position);
  position.x += 6;
  odometer.record(position);
  const resetProtection = Math.abs(odometer.state.tripMeters - 11) < 0.0001;
  odometer.flush();
  const restored = new Odometer(position, storage, key);
  const persistence = Math.abs(restored.state.totalMeters - 11) < 0.001;
  storage.removeItem(key);
  return { actualMovement, resetProtection, persistence, passed: actualMovement && resetProtection && persistence };
}
