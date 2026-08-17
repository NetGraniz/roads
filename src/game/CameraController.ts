import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { CONFIG } from '../config/gameConfig';
import type { Vehicle } from '../vehicle/Vehicle';

const desired = new Vector3();
const target = new Vector3();

export class CameraController {
  mode = 0;
  constructor(readonly camera: PerspectiveCamera) {}

  toggle(): void { this.mode = (this.mode + 1) % 2; }

  update(dt: number, vehicle: Vehicle): void {
    const sin = Math.sin(vehicle.yaw), cos = Math.cos(vehicle.yaw);
    if (this.mode === 0) {
      desired.set(vehicle.position.x - sin * CONFIG.cameraDistance, vehicle.position.y + CONFIG.cameraHeight, vehicle.position.z + cos * CONFIG.cameraDistance);
      target.set(vehicle.position.x + sin * 5, vehicle.position.y + 1.0, vehicle.position.z - cos * 5);
    } else {
      desired.set(vehicle.position.x + sin * 0.15, vehicle.position.y + 1.28, vehicle.position.z - cos * 0.25);
      target.set(vehicle.position.x + sin * 18, vehicle.position.y + 0.7, vehicle.position.z - cos * 18);
    }
    const damping = 1 - Math.exp(-dt * (this.mode === 0 ? 4.2 : 8));
    this.camera.position.lerp(desired, damping);
    this.camera.lookAt(target);
    const fov = 55 + Math.min(8, Math.abs(vehicle.speed) / CONFIG.maxSpeed * 8);
    this.camera.fov = MathUtils.lerp(this.camera.fov, fov, damping * 0.5);
    this.camera.updateProjectionMatrix();
  }
}
