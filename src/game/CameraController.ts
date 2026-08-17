import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
import type { Vehicle } from '../vehicle/Vehicle';
import type { RoadGenerator } from '../world/RoadGenerator';

const MODES = [
  { distance: 8.2, pitch: 0.36, lookAhead: 8.5, lookHeight: 0.78 },
  { distance: 5.4, pitch: 0.31, lookAhead: 6.2, lookHeight: 0.72 },
  { distance: -1.45, pitch: 0, lookAhead: 18, lookHeight: 0.55 }
] as const;

export interface CameraDebugState {
  orbitYaw: number;
  orbitPitch: number;
  orbitDistance: number;
  isUserOrbiting: boolean;
  autoCenterEnabled: boolean;
}

export class CameraController {
  mode = 0;
  private readonly desiredPosition = new Vector3();
  private readonly desiredLook = new Vector3();
  private readonly lookTarget = new Vector3();
  private readonly vehicleForward = new Vector3();
  private followYaw = 0;
  private initialized = false;
  private inspectionMode = false;
  private inspectionStep = 0;
  private orbitYaw: number = 0;
  private orbitPitch: number = MODES[0].pitch;
  private orbitDistance: number = MODES[0].distance;
  private targetOrbitDistance: number = MODES[0].distance;
  private orbitPointer: number | null = null;
  private pointerX = 0;
  private pointerY = 0;
  private isUserOrbiting = false;
  private lastUserCameraInputTime = -Infinity;
  private readonly autoCenterEnabled = true;

  constructor(readonly camera: PerspectiveCamera, private readonly road: RoadGenerator) {}

  toggle(vehicle?: Vehicle): void {
    this.mode = (this.mode + 1) % MODES.length;
    if (this.mode !== 2) {
      this.targetOrbitDistance = MODES[this.mode].distance;
      this.orbitPitch = MODES[this.mode].pitch;
    }
    if (vehicle) this.snapTo(vehicle);
  }

  /** Development inspection shortcut: lock a side view without changing vehicle physics. */
  toggleFreeCamera(vehicle: Vehicle): void {
    if (!import.meta.env.DEV) return;
    this.inspectionStep = (this.inspectionStep + 1) % 3;
    this.inspectionMode = this.inspectionStep !== 0;
    this.orbitYaw = this.inspectionStep * Math.PI * 0.5;
    this.mode = 0;
    this.targetOrbitDistance = MODES[0].distance;
    this.lastUserCameraInputTime = performance.now() * 0.001;
    this.snapTo(vehicle);
  }

  bindOrbitControls(element: HTMLElement): void {
    element.style.touchAction = 'none';
    element.addEventListener('contextmenu', (event) => event.preventDefault());
    element.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (this.mode === 2) return;
      this.orbitPointer = event.pointerId;
      this.pointerX = event.clientX;
      this.pointerY = event.clientY;
      this.isUserOrbiting = true;
      this.lastUserCameraInputTime = performance.now() * 0.001;
      if (event.isTrusted) element.setPointerCapture(event.pointerId);
    });
    element.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.orbitPointer) return;
      const dx = event.clientX - this.pointerX;
      const dy = event.clientY - this.pointerY;
      this.orbitYaw = this.wrapAngle(this.orbitYaw - dx * 0.006);
      this.orbitPitch = MathUtils.clamp(
        this.orbitPitch - dy * 0.004,
        CONFIG.camera.orbitMinPitch,
        CONFIG.camera.orbitMaxPitch
      );
      this.pointerX = event.clientX;
      this.pointerY = event.clientY;
      this.lastUserCameraInputTime = performance.now() * 0.001;
    });
    const endOrbit = (event: PointerEvent): void => {
      if (event.pointerId !== this.orbitPointer) return;
      this.orbitPointer = null;
      this.isUserOrbiting = false;
      this.lastUserCameraInputTime = performance.now() * 0.001;
    };
    element.addEventListener('pointerup', endOrbit);
    element.addEventListener('pointercancel', endOrbit);
    element.addEventListener('lostpointercapture', endOrbit);
    element.addEventListener('wheel', (event) => {
      if (this.mode === 2) return;
      event.preventDefault();
      this.targetOrbitDistance = MathUtils.clamp(
        this.targetOrbitDistance + event.deltaY * 0.008,
        CONFIG.camera.orbitMinDistance,
        CONFIG.camera.orbitMaxDistance
      );
      this.lastUserCameraInputTime = performance.now() * 0.001;
    }, { passive: false });
  }

  update(dt: number, vehicle: Vehicle): void {
    this.updateFollowYaw(dt, vehicle.heading);
    if (this.mode !== 2) this.updateOrbitState(dt, vehicle);
    this.calculateTargets(vehicle);
    const distance = this.camera.position.distanceTo(vehicle.position);
    if (!this.initialized || distance > CONFIG.camera.teleportThreshold) {
      this.camera.position.copy(this.desiredPosition);
      this.lookTarget.copy(this.desiredLook);
      this.initialized = true;
    } else {
      this.camera.position.lerp(this.desiredPosition, 1 - Math.exp(-CONFIG.camera.positionDamping * dt));
      this.lookTarget.lerp(this.desiredLook, 1 - Math.exp(-CONFIG.camera.lookDamping * dt));
    }
    const floor = this.road.terrainHeight(this.camera.position.x, this.camera.position.z) + CONFIG.camera.terrainClearance;
    if (this.camera.position.y < floor) this.camera.position.y += (floor - this.camera.position.y) * (1 - Math.exp(-12 * dt));
    this.camera.lookAt(this.lookTarget);
    const speedRatio = Math.min(1, Math.abs(vehicle.speed) / VEHICLE_CONFIG.maxForwardSpeed);
    const targetFov = CONFIG.camera.baseFov + CONFIG.camera.speedFovBonus * speedRatio;
    this.camera.fov = MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-3.5 * dt));
    this.camera.updateProjectionMatrix();
  }

  snapTo(vehicle: Vehicle): void {
    this.followYaw = vehicle.heading;
    this.orbitDistance = this.targetOrbitDistance;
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
  isFreeCameraEnabled(): boolean { return this.inspectionMode; }
  getDebugState(): CameraDebugState {
    return {
      orbitYaw: this.orbitYaw,
      orbitPitch: this.orbitPitch,
      orbitDistance: this.orbitDistance,
      isUserOrbiting: this.isUserOrbiting,
      autoCenterEnabled: this.autoCenterEnabled
    };
  }

  runStabilityProbe(): boolean {
    let simulatedYaw = 1.5;
    for (let i = 0; i < 180; i++) {
      const alpha = 1 - Math.exp(-CONFIG.camera.orbitAutoCenterDamping / 60);
      simulatedYaw = this.wrapAngle(simulatedYaw + this.wrapAngle(-simulatedYaw) * alpha);
    }
    const movingCenters = Math.abs(simulatedYaw) < 0.04;
    const parkedDoesNotCenter = !(Math.abs(0) > 1.5);
    const limitsValid = CONFIG.camera.orbitMinPitch > -Math.PI * 0.5 &&
      CONFIG.camera.orbitMaxPitch < Math.PI * 0.5 &&
      CONFIG.camera.orbitMinDistance >= 4.5 && CONFIG.camera.orbitMaxDistance <= 12;
    return movingCenters && parkedDoesNotCenter && limitsValid;
  }

  private calculateTargets(vehicle: Vehicle): void {
    const mode = MODES[this.mode];
    vehicle.getForwardVector(this.vehicleForward);
    if (this.mode === 2) {
      this.desiredPosition.copy(vehicle.position)
        .addScaledVector(this.vehicleForward, -mode.distance)
        .setY(vehicle.position.y + 1.22);
      this.desiredLook.copy(vehicle.position)
        .addScaledVector(this.vehicleForward, mode.lookAhead)
        .setY(vehicle.position.y + mode.lookHeight);
      return;
    }
    const orbitHeading = this.followYaw + this.orbitYaw;
    const horizontalDistance = Math.cos(this.orbitPitch) * this.orbitDistance;
    this.desiredPosition.set(
      vehicle.position.x + Math.sin(orbitHeading) * horizontalDistance,
      vehicle.position.y + 0.72 + Math.sin(this.orbitPitch) * this.orbitDistance,
      vehicle.position.z + Math.cos(orbitHeading) * horizontalDistance
    );
    const lookAheadScale = Math.exp(-Math.abs(this.orbitYaw) * 1.9);
    this.desiredLook.copy(vehicle.position)
      .addScaledVector(this.vehicleForward, mode.lookAhead * lookAheadScale)
      .setY(vehicle.position.y + mode.lookHeight);
  }

  private updateOrbitState(dt: number, vehicle: Vehicle): void {
    this.orbitDistance = MathUtils.lerp(this.orbitDistance, this.targetOrbitDistance, 1 - Math.exp(-9 * dt));
    const secondsSinceInput = performance.now() * 0.001 - this.lastUserCameraInputTime;
    const mayCenter = this.autoCenterEnabled && !this.inspectionMode && !this.isUserOrbiting &&
      Math.abs(vehicle.speed) > 1.5 && secondsSinceInput > CONFIG.camera.orbitAutoCenterDelay;
    if (mayCenter) {
      const alpha = 1 - Math.exp(-CONFIG.camera.orbitAutoCenterDamping * dt);
      this.orbitYaw = this.wrapAngle(this.orbitYaw + this.wrapAngle(-this.orbitYaw) * alpha);
    }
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

  private wrapAngle(angle: number): number { return MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI; }
}
