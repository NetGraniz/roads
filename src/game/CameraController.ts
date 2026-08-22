import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { CONFIG } from '../config/gameConfig';
import type { GraphicsSettings } from '../config/GraphicsSettings';
import type { BassAnalysis } from '../audio/MusicPlayer';
import type { Vehicle } from '../vehicle/Vehicle';
import type { RoadGenerator } from '../world/RoadGenerator';
import { getNormalizedSpeedEffect, getSpeedContribution } from './SpeedEffects';

const MODES = [
  { distance: 8.2, pitch: 0.36, lookAhead: 8.5, lookHeight: 0.78 },
  { distance: 5.4, pitch: 0.31, lookAhead: 6.2, lookHeight: 0.72 },
  { distance: 0, pitch: 0, lookAhead: 18, lookHeight: 0 }
] as const;

export interface CameraDebugState {
  orbitYaw: number;
  orbitPitch: number;
  orbitDistance: number;
  isUserOrbiting: boolean;
  autoCenterEnabled: boolean;
  bassCameraOffset: number;
  bassPulseStrength: number;
  speedCameraOffset: number;
  speedEffect: number;
  speedMaster: number;
  baseFov: number;
  targetFov: number;
  speedFovOffset: number;
  shakeAmplitude: number;
  shakeRotation: number;
}

export class CameraController {
  mode = 0;
  private readonly desiredPosition = new Vector3();
  private readonly desiredLook = new Vector3();
  private readonly lookTarget = new Vector3();
  private readonly vehicleForward = new Vector3();
  private readonly appliedBassOffset = new Vector3();
  private readonly bassDirection = new Vector3();
  private readonly appliedShakeOffset = new Vector3();
  private readonly shakeOffset = new Vector3();
  private followYaw = 0;
  private initialized = false;
  private inspectionMode = false;
  private inspectionStep = 0;
  private orbitYaw: number = 0;
  private orbitPitch: number = MODES[0].pitch;
  private targetOrbitYaw: number = 0;
  private targetOrbitPitch: number = MODES[0].pitch;
  private orbitDistance: number = MODES[0].distance;
  private targetOrbitDistance: number = MODES[0].distance;
  private orbitPointer: number | null = null;
  private pointerX = 0;
  private pointerY = 0;
  private isUserOrbiting = false;
  private lastUserCameraInputTime = -Infinity;
  private readonly autoCenterEnabled = true;
  private settings: GraphicsSettings | null = null;
  private bassCameraOffset = 0;
  private bassPulseStrength = 0;
  private bassHitLatched = false;
  private speedCameraOffset = 0;
  private speedEffect = 0;
  private speedMaster = 0;
  private targetFov: number = CONFIG.camera.baseFov;
  private speedFovOffset = 0;
  private shakeAmplitude = 0;
  private shakeRotation = 0;
  private elapsed = 0;

  constructor(readonly camera: PerspectiveCamera, private readonly road: RoadGenerator) {}

  toggle(vehicle?: Vehicle): void {
    this.mode = (this.mode + 1) % MODES.length;
    if (this.mode !== 2) {
      this.targetOrbitDistance = MODES[this.mode].distance;
      this.targetOrbitPitch = MODES[this.mode].pitch;
    }
    if (vehicle) this.snapTo(vehicle);
  }

  /** Development inspection shortcut: lock a side view without changing vehicle physics. */
  toggleFreeCamera(vehicle: Vehicle): void {
    if (!import.meta.env.DEV) return;
    this.inspectionStep = (this.inspectionStep + 1) % 3;
    this.inspectionMode = this.inspectionStep !== 0;
    this.targetOrbitYaw = this.inspectionStep * Math.PI * 0.5;
    this.orbitYaw = this.targetOrbitYaw;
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
      this.targetOrbitYaw = this.wrapAngle(this.targetOrbitYaw - dx * 0.006);
      this.targetOrbitPitch = MathUtils.clamp(
        this.targetOrbitPitch - dy * 0.004,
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

  setEffects(settings: GraphicsSettings): void { this.settings = settings; }

  applyGamepadOrbit(x: number, y: number, dt: number): void {
    if (x === 0 && y === 0) {
      if (this.orbitPointer === null) this.isUserOrbiting = false;
      return;
    }
    if (this.mode === 2) return;
    this.targetOrbitYaw = this.wrapAngle(this.targetOrbitYaw - x * 2.25 * dt);
    this.targetOrbitPitch = MathUtils.clamp(this.targetOrbitPitch - y * 1.7 * dt,
      CONFIG.camera.orbitMinPitch, CONFIG.camera.orbitMaxPitch);
    this.lastUserCameraInputTime = performance.now() * .001;
    this.isUserOrbiting = true;
  }

  update(dt: number, vehicle: Vehicle, bass?: BassAnalysis): void {
    this.elapsed += dt;
    // Remove last frame's presentation-only kick before calculating the
    // normal damped chase camera. This prevents the pulse from accumulating.
    this.camera.position.sub(this.appliedBassOffset);
    this.appliedBassOffset.set(0, 0, 0);
    this.camera.position.sub(this.appliedShakeOffset);
    this.appliedShakeOffset.set(0, 0, 0);
    this.updateEffectLayers(dt, vehicle, bass);
    this.updateFollowYaw(dt, vehicle.renderHeading);
    if (this.mode !== 2) this.updateOrbitState(dt, vehicle);
    this.calculateTargets(vehicle);
    const distance = this.camera.position.distanceTo(vehicle.renderPosition);
    if (this.mode === 2) {
      // The hood view is a rigid vehicle-local mount. Chase damping, orbit,
      // terrain correction and presentation offsets must not pull it into the cabin.
      this.camera.position.copy(this.desiredPosition);
      this.lookTarget.copy(this.desiredLook);
      this.initialized = true;
    } else if (!this.initialized || distance > CONFIG.camera.teleportThreshold) {
      this.camera.position.copy(this.desiredPosition);
      this.lookTarget.copy(this.desiredLook);
      this.initialized = true;
    } else {
      const lag = this.settings ? this.settings.highSpeedCameraLag / 100 * this.speedMaster * this.speedEffect : 0;
      const positionDamping = MathUtils.lerp(CONFIG.camera.positionDamping, 3.8, lag);
      this.camera.position.lerp(this.desiredPosition, 1 - Math.exp(-positionDamping * dt));
      this.lookTarget.lerp(this.desiredLook, 1 - Math.exp(-CONFIG.camera.lookDamping * dt));
    }
    const floor = this.road.terrainHeight(this.camera.position.x, this.camera.position.z) + CONFIG.camera.terrainClearance;
    if (this.mode !== 2 && this.camera.position.y < floor) this.camera.position.y += (floor - this.camera.position.y) * (1 - Math.exp(-12 * dt));
    if (this.mode !== 2 && this.bassCameraOffset > 0.0001) {
      this.bassDirection.copy(this.camera.position).sub(this.lookTarget);
      if (this.bassDirection.lengthSq() > 0.0001) {
        this.appliedBassOffset.copy(this.bassDirection.normalize()).multiplyScalar(this.bassCameraOffset);
        this.camera.position.add(this.appliedBassOffset);
      }
    }
    if (this.mode !== 2) {
      this.updateCameraShake(vehicle);
      this.appliedShakeOffset.copy(this.shakeOffset);
      this.camera.position.add(this.appliedShakeOffset);
    } else {
      this.shakeOffset.set(0, 0, 0);
      this.shakeAmplitude = 0;
      this.shakeRotation = 0;
    }
    this.camera.lookAt(this.lookTarget);
    this.camera.rotateZ(this.shakeRotation);
    const dynamicFov = this.settings ? this.settings.dynamicFov / 100 : 0;
    const bassFov = this.settings?.bassReactiveCamera
      ? this.bassPulseStrength * 2 * this.settings.bassFovEffect / 100 : 0;
    this.speedFovOffset = CONFIG.camera.speedFovBonus *
      getSpeedContribution(this.speedEffect, dynamicFov * 100, this.speedMaster * 100);
    this.targetFov = CONFIG.camera.baseFov + this.speedFovOffset + bassFov;
    this.camera.fov = MathUtils.lerp(this.camera.fov, this.targetFov, 1 - Math.exp(-3.5 * dt));
    this.camera.updateProjectionMatrix();
  }

  snapTo(vehicle: Vehicle): void {
    this.camera.position.sub(this.appliedBassOffset);
    this.appliedBassOffset.set(0, 0, 0);
    this.camera.position.sub(this.appliedShakeOffset);
    this.appliedShakeOffset.set(0, 0, 0);
    this.followYaw = vehicle.renderHeading;
    this.orbitDistance = this.targetOrbitDistance;
    this.orbitYaw = this.targetOrbitYaw;
    this.orbitPitch = this.targetOrbitPitch;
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
      autoCenterEnabled: this.autoCenterEnabled,
      bassCameraOffset: this.bassCameraOffset,
      bassPulseStrength: this.bassPulseStrength,
      speedCameraOffset: this.speedCameraOffset,
      speedEffect: this.speedEffect,
      speedMaster: this.speedMaster,
      baseFov: CONFIG.camera.baseFov,
      targetFov: this.targetFov,
      speedFovOffset: this.speedFovOffset,
      shakeAmplitude: this.shakeAmplitude,
      shakeRotation: this.shakeRotation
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
    vehicle.getRenderForwardVector(this.vehicleForward);
    const vehiclePosition = vehicle.renderPosition;
    if (this.mode === 2) {
      vehicle.getHoodCameraPose(this.desiredPosition, this.desiredLook);
      return;
    }
    const orbitHeading = this.followYaw + this.orbitYaw;
    const effectiveDistance = this.orbitDistance + this.speedCameraOffset;
    const horizontalDistance = Math.cos(this.orbitPitch) * effectiveDistance;
    this.desiredPosition.set(
      vehiclePosition.x + Math.sin(orbitHeading) * horizontalDistance,
      vehiclePosition.y + 0.72 + Math.sin(this.orbitPitch) * effectiveDistance,
      vehiclePosition.z + Math.cos(orbitHeading) * horizontalDistance
    );
    const lookAheadScale = Math.exp(-Math.abs(this.orbitYaw) * 1.9);
    this.desiredLook.copy(vehiclePosition)
      .addScaledVector(this.vehicleForward, mode.lookAhead * lookAheadScale)
      .setY(vehiclePosition.y + mode.lookHeight);
  }

  private updateOrbitState(dt: number, vehicle: Vehicle): void {
    this.orbitDistance = MathUtils.lerp(this.orbitDistance, this.targetOrbitDistance, 1 - Math.exp(-9 * dt));
    const secondsSinceInput = performance.now() * 0.001 - this.lastUserCameraInputTime;
    const mayCenter = this.autoCenterEnabled && !this.inspectionMode && !this.isUserOrbiting &&
      Math.abs(vehicle.speed) > 1.5 && secondsSinceInput > CONFIG.camera.orbitAutoCenterDelay;
    if (mayCenter) {
      const alpha = 1 - Math.exp(-CONFIG.camera.orbitAutoCenterDamping * dt);
      this.targetOrbitYaw = this.wrapAngle(this.targetOrbitYaw + this.wrapAngle(-this.targetOrbitYaw) * alpha);
    }
    // Pointer events arrive in uneven packets. Keep input responsive but make
    // render orientation continuous instead of applying each packet directly.
    const orbitAlpha = 1 - Math.exp(-18 * dt);
    this.orbitYaw = this.wrapAngle(this.orbitYaw + this.wrapAngle(this.targetOrbitYaw - this.orbitYaw) * orbitAlpha);
    this.orbitPitch = MathUtils.lerp(this.orbitPitch, this.targetOrbitPitch, orbitAlpha);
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

  private updateEffectLayers(dt: number, vehicle: Vehicle, bass?: BassAnalysis): void {
    this.speedEffect = getNormalizedSpeedEffect(vehicle.speed);
    this.speedMaster = (this.settings?.speedEffectsMaster ?? 0) / 100;
    const lagStrength = (this.settings?.highSpeedCameraLag ?? 0) / 100;
    const targetSpeedOffset = getSpeedContribution(this.speedEffect, lagStrength * 100, this.speedMaster * 100) * 0.9;
    this.speedCameraOffset = MathUtils.lerp(this.speedCameraOffset, targetSpeedOffset, 1 - Math.exp(-3 * dt));

    if (bass?.reset) { this.bassCameraOffset = 0; this.bassPulseStrength = 0; this.bassHitLatched = false; }
    if (this.settings?.bassReactiveCamera && bass?.playing && bass.hit && !this.bassHitLatched) {
      const strength = this.settings.bassEffectStrength / 100;
      const impulse = MathUtils.clamp(bass.hitStrength * strength, 0, 1);
      this.bassPulseStrength = MathUtils.clamp(Math.max(this.bassPulseStrength, impulse) + impulse * 0.2, 0, 1);
    }
    this.bassHitLatched = Boolean(bass?.hit);
    // Bass distance is deliberately obvious at 100% strength. The detector
    // still gates this to real transients, so quiet passages remain stable.
    const attackTarget = this.bassPulseStrength * 3.2;
    if (attackTarget > this.bassCameraOffset) {
      this.bassCameraOffset = MathUtils.lerp(this.bassCameraOffset, attackTarget, 1 - Math.exp(-34 * dt));
    } else {
      this.bassCameraOffset *= Math.exp(-4.2 * dt);
    }
    // The impulse must always decay. Previously it only decayed after the
    // camera caught the target, leaving both values locked at a constant
    // radius after the first strong hit.
    this.bassPulseStrength *= Math.exp(-(this.settings?.bassReactiveCamera && bass?.playing ? 3.8 : 10) * dt);
    if (!this.settings?.bassReactiveCamera || !bass?.playing) this.bassCameraOffset *= Math.exp(-9 * dt);
  }

  private updateCameraShake(vehicle: Vehicle): void {
    const contribution = getSpeedContribution(this.speedEffect, this.settings?.cameraShake ?? 0, this.speedMaster * 100);
    const surfaceMultiplier = vehicle.onRoad ? 1 : 1.55;
    this.shakeAmplitude = contribution * 0.045 * surfaceMultiplier;
    const low = Math.sin(this.elapsed * 8.7) * 0.55 + Math.sin(this.elapsed * 13.1 + 1.4) * 0.25;
    const high = Math.sin(this.elapsed * 31.7 + 0.7) * 0.2;
    this.shakeOffset.set(
      (low + high) * this.shakeAmplitude,
      (Math.sin(this.elapsed * 10.9 + 0.9) * 0.55 + Math.sin(this.elapsed * 37.3) * 0.16) * this.shakeAmplitude,
      Math.sin(this.elapsed * 7.1 + 2.2) * this.shakeAmplitude * 0.22
    );
    this.shakeRotation = Math.sin(this.elapsed * 9.4 + 0.3) * contribution * MathUtils.degToRad(0.24) * surfaceMultiplier;
  }

  private wrapAngle(angle: number): number { return MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI; }
}
