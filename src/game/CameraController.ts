import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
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
  private readonly vehicleForward = new Vector3();
  private readonly cameraOffset = new Vector3();
  private followYaw = 0;
  private initialized = false;
  private freeCamera = false;
  private orbitYaw = 0;
  private orbitPitch = 0.28;
  private orbitDistance = 10;
  private orbitPointer: number | null = null;
  private pointerX = 0;
  private pointerY = 0;

  constructor(readonly camera: PerspectiveCamera, private readonly road: RoadGenerator) {}

  toggle(vehicle?: Vehicle): void {
    if (this.freeCamera) return;
    this.mode = (this.mode + 1) % MODES.length;
    if (vehicle) this.snapTo(vehicle);
  }

  toggleFreeCamera(vehicle: Vehicle): void {
    if (!import.meta.env.DEV) return;
    this.freeCamera = !this.freeCamera;
    if (this.freeCamera) {
      this.orbitYaw = vehicle.heading + Math.PI * 0.5;
      this.orbitPitch = 0.28;
    } else {
      this.snapTo(vehicle);
    }
  }

  bindOrbitControls(element: HTMLElement): void {
    element.addEventListener('pointerdown', (event) => {
      if (!this.freeCamera) return;
      this.orbitPointer = event.pointerId;
      this.pointerX = event.clientX;
      this.pointerY = event.clientY;
      element.setPointerCapture(event.pointerId);
    });
    element.addEventListener('pointermove', (event) => {
      if (!this.freeCamera || event.pointerId !== this.orbitPointer) return;
      this.orbitYaw -= (event.clientX - this.pointerX) * 0.006;
      this.orbitPitch = MathUtils.clamp(this.orbitPitch + (event.clientY - this.pointerY) * 0.004, -0.08, 1.05);
      this.pointerX = event.clientX;
      this.pointerY = event.clientY;
    });
    const endOrbit = (event: PointerEvent): void => { if (event.pointerId === this.orbitPointer) this.orbitPointer = null; };
    element.addEventListener('pointerup', endOrbit);
    element.addEventListener('pointercancel', endOrbit);
    element.addEventListener('wheel', (event) => {
      if (!this.freeCamera) return;
      event.preventDefault();
      this.orbitDistance = MathUtils.clamp(this.orbitDistance + event.deltaY * 0.01, 4.5, 22);
    }, { passive: false });
  }

  update(dt: number, vehicle: Vehicle): void {
    if (this.freeCamera) {
      this.updateFreeCamera(dt, vehicle);
      return;
    }
    this.updateFollowYaw(dt, vehicle.heading);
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
    this.constrainChasePosition(vehicle);
    const floor = this.road.terrainHeight(this.camera.position.x, this.camera.position.z) + CONFIG.camera.terrainClearance;
    if (this.camera.position.y < floor) this.camera.position.y += (floor - this.camera.position.y) * (1 - Math.exp(-12 * dt));
    this.camera.lookAt(this.lookTarget);
    const speedRatio = Math.min(1, Math.abs(vehicle.speed) / VEHICLE_CONFIG.maxForwardSpeed);
    const targetFov = CONFIG.camera.baseFov + CONFIG.camera.speedFovBonus * speedRatio;
    this.camera.fov = MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-3.5 * dt));
    this.camera.updateProjectionMatrix();
    if (import.meta.env.DEV && distance > CONFIG.camera.teleportThreshold * 2) console.warn('Camera distance recovered', distance);
  }

  snapTo(vehicle: Vehicle): void {
    this.followYaw = vehicle.heading;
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

  isFreeCameraEnabled(): boolean { return this.freeCamera; }

  private calculateTargets(vehicle: Vehicle): void {
    const mode = MODES[this.mode];
    this.forward.set(-Math.sin(this.followYaw), 0, -Math.cos(this.followYaw));
    vehicle.getForwardVector(this.vehicleForward);
    this.desiredPosition.copy(vehicle.position)
      .addScaledVector(this.forward, -mode.distance)
      .setY(vehicle.position.y + mode.height);
    this.desiredLook.copy(vehicle.position)
      .addScaledVector(this.vehicleForward, mode.lookAhead)
      .setY(vehicle.position.y + mode.lookHeight);
  }

  private updateFreeCamera(dt: number, vehicle: Vehicle): void {
    const horizontal = Math.cos(this.orbitPitch) * this.orbitDistance;
    this.desiredPosition.set(
      vehicle.position.x + Math.sin(this.orbitYaw) * horizontal,
      vehicle.position.y + 1.4 + Math.sin(this.orbitPitch) * this.orbitDistance,
      vehicle.position.z + Math.cos(this.orbitYaw) * horizontal
    );
    this.desiredLook.copy(vehicle.position).setY(vehicle.position.y + 0.65);
    const alpha = 1 - Math.exp(-8 * dt);
    this.camera.position.lerp(this.desiredPosition, alpha);
    this.lookTarget.lerp(this.desiredLook, alpha);
    this.camera.lookAt(this.lookTarget);
  }

  private updateFollowYaw(dt: number, vehicleYaw: number): void {
    if (!this.initialized) { this.followYaw = vehicleYaw; return; }
    const error = this.wrapAngle(vehicleYaw - this.followYaw);
    this.followYaw += error * (1 - Math.exp(-CONFIG.camera.yawDamping * dt));
    const remaining = this.wrapAngle(vehicleYaw - this.followYaw);
    if (Math.abs(remaining) > CONFIG.camera.maxYawLag) {
      this.followYaw = vehicleYaw - Math.sign(remaining) * CONFIG.camera.maxYawLag;
    }
  }

  private constrainChasePosition(vehicle: Vehicle): void {
    if (this.mode === 2) return;
    const mode = MODES[this.mode];
    this.cameraOffset.copy(this.camera.position).sub(vehicle.position);
    const horizontalDistance = Math.hypot(this.cameraOffset.x, this.cameraOffset.z);
    const maxDistance = mode.distance * 1.25;
    if (horizontalDistance > maxDistance) {
      const scale = maxDistance / horizontalDistance;
      this.camera.position.x = vehicle.position.x + this.cameraOffset.x * scale;
      this.camera.position.z = vehicle.position.z + this.cameraOffset.z * scale;
      this.cameraOffset.x *= scale;
      this.cameraOffset.z *= scale;
    }
    vehicle.getForwardVector(this.vehicleForward);
    if (this.cameraOffset.dot(this.vehicleForward) > -mode.distance * 0.35) {
      this.camera.position.x = vehicle.position.x - this.forward.x * mode.distance;
      this.camera.position.z = vehicle.position.z - this.forward.z * mode.distance;
    }
  }

  private wrapAngle(angle: number): number { return MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI; }
}
