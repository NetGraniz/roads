import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { CONFIG } from '../config/gameConfig';
import type { Vehicle } from '../vehicle/Vehicle';
import type { RoadGenerator } from '../world/RoadGenerator';

const MODES = [
  { distance: 8.2, height: 3.6, lookAhead: 10, lookHeight: 0.9 },
  { distance: 5.4, height: 2.5, lookAhead: 9, lookHeight: 0.75 },
  { distance: -1.45, height: 1.22, lookAhead: 18, lookHeight: 0.55 }
] as const;

export class CameraController {
  mode = 0;
  private readonly desiredPosition = new Vector3();
  private readonly desiredLook = new Vector3();
  private readonly lookTarget = new Vector3();
  private readonly forward = new Vector3();
  private initialized = false;

  constructor(readonly camera: PerspectiveCamera, private readonly road: RoadGenerator) {}

  toggle(vehicle?: Vehicle): void {
    this.mode = (this.mode + 1) % MODES.length;
    if (vehicle) this.snapTo(vehicle);
  }

  update(dt: number, vehicle: Vehicle): void {
    this.calculateTargets(vehicle);
    const distance = this.camera.position.distanceTo(vehicle.position);
    if (!this.initialized || distance > CONFIG.camera.teleportThreshold) {
      this.camera.position.copy(this.desiredPosition);
      this.lookTarget.copy(this.desiredLook);
      this.initialized = true;
    } else {
      const positionAlpha = 1 - Math.exp(-CONFIG.camera.positionDamping * dt);
      const lookAlpha = 1 - Math.exp(-CONFIG.camera.lookDamping * dt);
      this.camera.position.lerp(this.desiredPosition, positionAlpha);
      this.lookTarget.lerp(this.desiredLook, lookAlpha);
    }
    const floor = this.road.terrainHeight(this.camera.position.x, this.camera.position.z) + CONFIG.camera.terrainClearance;
    if (this.camera.position.y < floor) this.camera.position.y += (floor - this.camera.position.y) * (1 - Math.exp(-12 * dt));
    this.camera.lookAt(this.lookTarget);
    const speedRatio = Math.min(1, Math.abs(vehicle.speed) / CONFIG.vehicle.maxForwardSpeed);
    const targetFov = CONFIG.camera.baseFov + CONFIG.camera.speedFovBonus * speedRatio;
    this.camera.fov = MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-3.5 * dt));
    this.camera.updateProjectionMatrix();
    if (import.meta.env.DEV && distance > CONFIG.camera.teleportThreshold * 2) console.warn('Camera distance recovered', distance);
  }

  snapTo(vehicle: Vehicle): void {
    this.calculateTargets(vehicle);
    this.camera.position.copy(this.desiredPosition);
    this.lookTarget.copy(this.desiredLook);
    this.camera.lookAt(this.lookTarget);
    this.initialized = true;
  }

  shiftOrigin(deltaZ: number): void {
    this.camera.position.z += deltaZ;
    this.lookTarget.z += deltaZ;
    this.desiredPosition.z += deltaZ;
    this.desiredLook.z += deltaZ;
  }

  getLookTarget(): Vector3 { return this.lookTarget; }

  private calculateTargets(vehicle: Vehicle): void {
    const mode = MODES[this.mode];
    vehicle.getForward(this.forward);
    this.desiredPosition.copy(vehicle.position)
      .addScaledVector(this.forward, -mode.distance)
      .setY(vehicle.position.y + mode.height);
    this.desiredLook.copy(vehicle.position)
      .addScaledVector(this.forward, mode.lookAhead)
      .setY(vehicle.position.y + mode.lookHeight);
  }
}
