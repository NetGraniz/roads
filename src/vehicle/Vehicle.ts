import {
  BoxGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Vector3
} from 'three';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
import type { RoadGenerator, RoadProjection, RoadSample } from '../world/RoadGenerator';
import type { VehicleControls } from './VehicleControls';

const bodyMaterial = new MeshStandardMaterial({ color: 0xa95437, roughness: 0.34, metalness: 0.42 });
const darkMaterial = new MeshStandardMaterial({ color: 0x151918, roughness: 0.9 });
const trimMaterial = new MeshStandardMaterial({ color: 0x343938, roughness: 0.58, metalness: 0.5 });
const glassMaterial = new MeshPhysicalMaterial({ color: 0x284148, roughness: 0.26, metalness: 0.12, transparent: true, opacity: 0.88 });
const lightMaterial = new MeshStandardMaterial({ color: 0xf3e7bd, emissive: 0x5a512e, emissiveIntensity: 0.25 });
const rearLightMaterial = new MeshStandardMaterial({ color: 0x8f211b, emissive: 0x55100d, emissiveIntensity: 0.7, roughness: 0.5 });
const contactShadowMaterial = new MeshBasicMaterial({ color: 0x0a1010, transparent: true, opacity: 0.22, depthWrite: false, side: DoubleSide });

export interface VehicleState {
  position: Vector3;
  velocity: Vector3;
  heading: number;
  speed: number;
  longitudinalVelocity: number;
  lateralVelocity: number;
  steeringAngle: number;
  yawRate: number;
}

export class Vehicle implements VehicleState {
  readonly group = new Group();
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly projection: RoadProjection;
  speed = 0;
  longitudinalVelocity = 0;
  lateralVelocity = 0;
  steeringAngle = 0;
  yawRate = 0;
  heading = 0;
  roadDistance = 0;
  lateralDistance = 0;
  currentChunkIndex = 0;
  onRoad = true;
  lastSafeRoadDistance = 0;
  private readonly visualRoot = new Group();
  private readonly wheels: Mesh[] = [];
  private readonly frontPivots: Group[] = [];
  private readonly resetSample: RoadSample;
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private wheelRotation = 0;
  private safeTick = 0;
  private longitudinalAcceleration = 0;
  private reverseEngaged = false;

  constructor(private readonly road: RoadGenerator) {
    this.projection = road.createProjection();
    this.resetSample = road.createSample();
    this.group.add(this.visualRoot);
    this.buildModel();
    this.reset(0);
  }

  update(dt: number, control: VehicleControls): void {
    const config = VEHICLE_CONFIG;
    this.getForwardVector(this.forward);
    this.getRightVector(this.right);
    this.longitudinalVelocity = this.velocity.dot(this.forward);
    this.lateralVelocity = this.velocity.dot(this.right);

    const speedRatio = Math.min(1, Math.abs(this.longitudinalVelocity) / 30);
    const steerBlend = speedRatio * speedRatio * (3 - 2 * speedRatio);
    const maxSteering = MathUtils.lerp(config.maxSteeringAngleLowSpeed, config.maxSteeringAngleHighSpeed, steerBlend);
    const targetSteering = MathUtils.clamp(control.steering, -1, 1) * maxSteering;
    const steeringResponse = Math.abs(control.steering) < 0.001 ? config.steeringReturnResponse : config.steeringResponse;
    this.steeringAngle = MathUtils.lerp(this.steeringAngle, targetSteering, 1 - Math.exp(-steeringResponse * dt));

    const traction = this.onRoad ? 1 : 0.52;
    const resistance = this.onRoad ? config.rollingResistance : config.grassRollingResistance;
    const engineFalloff = Math.max(0.08, 1 - Math.abs(this.longitudinalVelocity) / config.maxForwardSpeed * 0.82);
    let longitudinalForce = MathUtils.clamp(control.throttle, 0, 1) * config.maxEngineForce * traction * engineFalloff;
    if (control.throttle > 0.05) this.reverseEngaged = false;
    if (control.reverse === true) this.reverseEngaged = true;
    if (control.brake > 0) {
      if (this.longitudinalVelocity > 0.3 && !this.reverseEngaged) {
        longitudinalForce -= control.brake * config.maxBrakeForce;
      } else {
        if (this.longitudinalVelocity <= 0.3) this.reverseEngaged = true;
        longitudinalForce -= control.brake * config.maxEngineForce * 0.46 * traction;
      }
    }
    const velocitySign = Math.sign(this.longitudinalVelocity);
    if (velocitySign !== 0) {
      longitudinalForce -= velocitySign * resistance;
      longitudinalForce -= config.aerodynamicDrag * this.longitudinalVelocity * Math.abs(this.longitudinalVelocity);
    }
    this.longitudinalAcceleration = longitudinalForce / config.mass;
    this.velocity.addScaledVector(this.forward, this.longitudinalAcceleration * dt);

    const grip = this.onRoad ? config.lateralGripAsphalt : config.lateralGripGrass;
    const lateralCorrection = this.lateralVelocity * (1 - Math.exp(-grip * dt));
    this.velocity.addScaledVector(this.right, -lateralCorrection);
    this.longitudinalVelocity = this.velocity.dot(this.forward);
    this.lateralVelocity = this.velocity.dot(this.right);

    const targetYawRate = Math.abs(this.longitudinalVelocity) > 0.12
      ? -this.longitudinalVelocity / config.wheelBase * Math.tan(this.steeringAngle) * (this.onRoad ? 1 : 0.72)
      : 0;
    const yawLimit = this.onRoad ? config.maxRoadYawRate : config.maxGrassYawRate;
    const limitedYawRate = MathUtils.clamp(targetYawRate, -yawLimit, yawLimit);
    this.yawRate = MathUtils.lerp(this.yawRate, limitedYawRate, 1 - Math.exp(-config.yawResponse * dt));
    if (Math.abs(this.longitudinalVelocity) < 0.08) this.yawRate *= Math.exp(-12 * dt);
    this.heading += this.yawRate * dt;

    const forwardLimit = config.maxForwardSpeed * 1.12;
    const reverseLimit = -config.maxReverseSpeed * 1.12;
    if (this.longitudinalVelocity > forwardLimit) this.velocity.addScaledVector(this.forward, forwardLimit - this.longitudinalVelocity);
    if (this.longitudinalVelocity < reverseLimit) this.velocity.addScaledVector(this.forward, reverseLimit - this.longitudinalVelocity);
    if (control.throttle < 0.02 && control.brake < 0.02 && this.velocity.lengthSq() < 0.008) this.velocity.set(0, 0, 0);

    this.position.addScaledVector(this.velocity, dt);
    this.road.getClosestRoadSample(this.position, this.roadDistance, this.projection);
    this.roadDistance = this.projection.roadDistance;
    this.currentChunkIndex = this.projection.chunkIndex;
    this.lateralDistance = this.projection.lateralOffset;
    this.onRoad = Math.abs(this.lateralDistance) <= CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth * 0.35;

    this.keepInsideTerrain(dt);

    const surfaceY = this.onRoad ? this.projection.position.y : this.road.terrainHeight(this.position.x, this.position.z);
    const targetY = surfaceY + config.groundOffset;
    this.position.y += (targetY - this.position.y) * (1 - Math.exp(-12 * dt));
    this.group.position.copy(this.position);
    this.group.rotation.y = this.heading;

    const horizontalTangent = Math.hypot(this.projection.tangent.x, this.projection.tangent.z);
    const roadPitch = this.onRoad ? Math.atan2(this.projection.tangent.y, horizontalTangent) : 0;
    const targetPitch = roadPitch + MathUtils.clamp(this.longitudinalAcceleration * 0.007, -0.04, 0.04);
    const lateralAcceleration = this.yawRate * this.longitudinalVelocity;
    const targetRoll = Math.max(-0.085, Math.min(0.085, -lateralAcceleration * 0.006));
    this.visualRoot.rotation.x += (targetPitch - this.visualRoot.rotation.x) * (1 - Math.exp(-7 * dt));
    this.visualRoot.rotation.z += (targetRoll - this.visualRoot.rotation.z) * (1 - Math.exp(-6 * dt));
    this.wheelRotation -= this.longitudinalVelocity * dt / config.wheelRadius;
    for (const wheel of this.wheels) wheel.rotation.x = this.wheelRotation;
    this.updateFrontWheelSteering();
    this.longitudinalVelocity = this.velocity.dot(this.getForwardVector(this.forward));
    this.lateralVelocity = this.velocity.dot(this.getRightVector(this.right));
    this.speed = this.longitudinalVelocity;

    if (++this.safeTick >= 20) {
      this.safeTick = 0;
      if (this.onRoad && Math.abs(this.lateralDistance) < CONFIG.road.width * 0.36) this.lastSafeRoadDistance = this.roadDistance;
    }
    if (import.meta.env.DEV && Math.abs(this.lateralDistance) > 120) console.warn('Vehicle is unexpectedly far from road', this.lateralDistance);
  }

  reset(roadDistance = this.lastSafeRoadDistance): void {
    const safeDistance = Math.max(0, roadDistance);
    const sample = this.road.sample(safeDistance, this.resetSample);
    this.position.copy(sample.position).setY(sample.position.y + VEHICLE_CONFIG.groundOffset + 0.04);
    this.heading = sample.heading;
    this.speed = 0;
    this.longitudinalVelocity = 0;
    this.lateralVelocity = 0;
    this.yawRate = 0;
    this.steeringAngle = 0;
    this.reverseEngaged = false;
    this.velocity.set(0, 0, 0);
    this.roadDistance = safeDistance;
    this.lastSafeRoadDistance = safeDistance;
    this.currentChunkIndex = Math.floor(safeDistance / CONFIG.road.chunkLength);
    this.lateralDistance = 0;
    this.onRoad = true;
    this.road.getClosestRoadSample(this.position, safeDistance, this.projection);
    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.heading, 0);
    this.visualRoot.rotation.set(0, 0, 0);
  }

  shiftOrigin(deltaZ: number): void {
    this.position.z += deltaZ;
    this.projection.position.z += deltaZ;
    this.group.position.copy(this.position);
  }

  getForwardVector(target: Vector3): Vector3 { return target.set(-Math.sin(this.heading), 0, -Math.cos(this.heading)); }
  getRightVector(target: Vector3): Vector3 { return target.set(Math.cos(this.heading), 0, -Math.sin(this.heading)); }

  private keepInsideTerrain(dt: number): void {
    const config = VEHICLE_CONFIG;
    const lateral = this.projection.lateralOffset;
    const absolute = Math.abs(lateral);
    if (absolute <= config.terrainRecoveryStart) return;
    const sign = Math.sign(lateral);
    const overflow = absolute - config.terrainRecoveryStart;
    const inwardSpeed = Math.min(12, 1.5 + overflow * 0.48);
    this.position.addScaledVector(this.projection.right, -sign * inwardSpeed * dt);
    this.velocity.multiplyScalar(Math.exp(-(0.35 + overflow * 0.018) * dt));
    this.yawRate *= Math.exp(-2.2 * dt);
    if (absolute > config.terrainHardLimit) {
      this.position.addScaledVector(this.projection.right, -sign * (absolute - config.terrainHardLimit));
    }
    this.road.getClosestRoadSample(this.position, this.roadDistance, this.projection);
    this.roadDistance = this.projection.roadDistance;
    this.currentChunkIndex = this.projection.chunkIndex;
    this.lateralDistance = this.projection.lateralOffset;
  }

  private updateFrontWheelSteering(): void {
    const steering = this.steeringAngle;
    if (Math.abs(steering) < 0.0001) {
      for (const pivot of this.frontPivots) pivot.rotation.y = 0;
      return;
    }
    const radius = VEHICLE_CONFIG.wheelBase / Math.tan(Math.abs(steering));
    const inner = Math.atan(VEHICLE_CONFIG.wheelBase / Math.max(0.3, radius - VEHICLE_CONFIG.trackWidth * 0.5));
    const outer = Math.atan(VEHICLE_CONFIG.wheelBase / (radius + VEHICLE_CONFIG.trackWidth * 0.5));
    const leftAngle = steering > 0 ? outer : -inner;
    const rightAngle = steering > 0 ? inner : -outer;
    this.frontPivots[0].rotation.y = -leftAngle;
    this.frontPivots[1].rotation.y = -rightAngle;
  }

  private buildModel(): void {
    const shadow = new Mesh(new CircleGeometry(1, 32), contactShadowMaterial);
    shadow.rotation.x = -Math.PI / 2; shadow.scale.set(1.25, 2.25, 1); shadow.position.y = -0.595; shadow.renderOrder = 1;
    this.visualRoot.add(shadow);
    const body = new Mesh(new BoxGeometry(2.05, 0.58, 4.15), bodyMaterial); body.position.y = 0.2;
    const nose = new Mesh(new BoxGeometry(1.86, 0.35, 1.08), bodyMaterial); nose.position.set(0, 0.47, -1.72);
    const cabin = new Mesh(new BoxGeometry(1.72, 0.78, 1.85), glassMaterial); cabin.position.set(0, 0.82, 0.08); cabin.scale.set(0.92, 1, 1);
    const roof = new Mesh(new BoxGeometry(1.58, 0.12, 1.55), bodyMaterial); roof.position.set(0, 1.27, 0.14);
    const bumper = new Mesh(new BoxGeometry(1.78, 0.18, 0.15), trimMaterial); bumper.position.set(0, 0.03, 2.11);
    const frontBumper = new Mesh(new BoxGeometry(1.7, 0.13, 0.12), trimMaterial); frontBumper.position.set(0, 0.05, -2.12);
    const sillGeometry = new BoxGeometry(0.12, 0.2, 2.55);
    for (const x of [-1.01, 1.01]) { const sill = new Mesh(sillGeometry, trimMaterial); sill.position.set(x, -0.02, 0.12); this.visualRoot.add(sill); }
    const lampGeometry = new BoxGeometry(0.45, 0.16, 0.08);
    for (const x of [-0.64, 0.64]) {
      const lamp = new Mesh(lampGeometry, lightMaterial); lamp.position.set(x, 0.42, -2.11); this.visualRoot.add(lamp);
      const rearLamp = new Mesh(lampGeometry, rearLightMaterial); rearLamp.position.set(x, 0.34, 2.1); this.visualRoot.add(rearLamp);
    }
    this.visualRoot.add(body, nose, cabin, roof, bumper, frontBumper);
    const wheelGeometry = new CylinderGeometry(VEHICLE_CONFIG.wheelRadius, VEHICLE_CONFIG.wheelRadius, 0.26, 14); wheelGeometry.rotateZ(Math.PI / 2);
    const rimGeometry = new CylinderGeometry(0.2, 0.2, 0.275, 12); rimGeometry.rotateZ(Math.PI / 2);
    for (const z of [-1.32, 1.34]) for (const x of [-1.08, 1.08]) {
      const pivot = new Group(); pivot.position.set(x, -0.23, z);
      const wheel = new Mesh(wheelGeometry, darkMaterial); wheel.castShadow = true;
      const rim = new Mesh(rimGeometry, trimMaterial); wheel.add(rim); pivot.add(wheel); this.visualRoot.add(pivot);
      this.wheels.push(wheel); if (z < 0) this.frontPivots.push(pivot);
    }
    this.visualRoot.traverse((object) => { if (object instanceof Mesh) object.castShadow = true; });
  }
}
