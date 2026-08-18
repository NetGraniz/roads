import { Group, MathUtils, Vector3 } from 'three';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
import type { GroundSurface, RoadGenerator, RoadProjection, RoadSample } from '../world/RoadGenerator';
import type { VehicleControls } from './VehicleControls';
import { VehicleModel } from './VehicleModel';
import { Transmission } from './Transmission';

const STEERING_SPEED_KPH = [0, 50, 100, 150, 200, 250, 300, 375] as const;
const STEERING_ANGLE_DEGREES = [32, 25, 17, 12, 8, 6, 4.5, 3.25] as const;

export interface VehicleState {
  position: Vector3;
  velocity: Vector3;
  heading: number;
  /** Signed longitudinal velocity in metres per second. */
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
  gear = 1;
  rpm = 900;
  onRoad = true;
  lastSafeRoadDistance = 0;
  private readonly visualRoot = new Group();
  private readonly vehicleModel = new VehicleModel();
  private readonly transmission = new Transmission();
  private readonly resetSample: RoadSample;
  private readonly groundSurface: GroundSurface = { height: 0, paved: false };
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private wheelRotation = 0;
  private safeTick = 0;
  private longitudinalAcceleration = 0;
  private reverseEngaged = false;
  private shiftJoltTime = 0;
  private shiftJoltDirection = 0;
  private backfirePending = 0;

  constructor(private readonly road: RoadGenerator) {
    this.projection = road.createProjection();
    this.resetSample = road.createSample();
    this.group.add(this.visualRoot);
    this.visualRoot.add(this.vehicleModel.group);
    this.reset(0);
    this.placeAtStartParking();
  }

  update(dt: number, control: VehicleControls): void {
    const config = VEHICLE_CONFIG;
    this.getForwardVector(this.forward);
    this.getRightVector(this.right);
    this.longitudinalVelocity = this.velocity.dot(this.forward);
    this.lateralVelocity = this.velocity.dot(this.right);

    const speedRatio = MathUtils.smoothstep(Math.abs(this.longitudinalVelocity), 19.44, config.maxForwardSpeed);
    const maxSteering = Vehicle.getMaximumSteeringAngle(Math.abs(this.longitudinalVelocity));
    const targetSteering = MathUtils.clamp(control.steering, -1, 1) * maxSteering;
    const steeringResponse = Math.abs(control.steering) < 0.001
      ? MathUtils.lerp(config.steeringReturnResponse, config.steeringReturnResponseHighSpeed, speedRatio)
      : MathUtils.lerp(config.steeringResponse, config.steeringResponseHighSpeed, speedRatio);
    this.steeringAngle = MathUtils.lerp(this.steeringAngle, targetSteering, 1 - Math.exp(-steeringResponse * dt));

    const traction = this.onRoad ? 1 : 0.52;
    const resistance = this.onRoad ? config.rollingResistance : config.grassRollingResistance;
    const transmission = this.transmission.update(dt, Math.abs(this.longitudinalVelocity), control.throttle);
    this.gear = transmission.gear;
    this.rpm = transmission.rpm;
    if (transmission.justShifted) {
      this.shiftJoltTime = 0.3;
      this.shiftJoltDirection = transmission.shiftDirection;
      if (transmission.backfire) {
        this.backfirePending = Math.max(this.backfirePending, 0.72 + control.throttle * 0.28);
        this.vehicleModel.triggerBackfire(this.backfirePending);
      }
    }
    const engineFalloff = Math.max(0.36, 1 - Math.abs(this.longitudinalVelocity) / config.maxForwardSpeed * 0.55);
    let longitudinalForce = MathUtils.clamp(control.throttle, 0, 1) * config.maxEngineForce
      * traction * engineFalloff * transmission.driveMultiplier;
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
    const surfaceYawLimit = this.onRoad ? config.maxRoadYawRate : config.maxGrassYawRate;
    const lateralAccelerationYawLimit = config.maxLateralAcceleration / Math.max(6, Math.abs(this.longitudinalVelocity));
    const yawLimit = Math.min(surfaceYawLimit, lateralAccelerationYawLimit);
    this.yawRate = MathUtils.lerp(
      this.yawRate,
      MathUtils.clamp(targetYawRate, -yawLimit, yawLimit),
      1 - Math.exp(-config.yawResponse * dt)
    );
    if (Math.abs(this.longitudinalVelocity) < 0.08) this.yawRate *= Math.exp(-12 * dt);
    this.heading += this.yawRate * dt;

    const forwardLimit = config.maxForwardSpeed;
    const reverseLimit = -config.maxReverseSpeed * 1.12;
    if (this.longitudinalVelocity > forwardLimit) this.velocity.addScaledVector(this.forward, forwardLimit - this.longitudinalVelocity);
    if (this.longitudinalVelocity < reverseLimit) this.velocity.addScaledVector(this.forward, reverseLimit - this.longitudinalVelocity);
    if (control.throttle < 0.02 && control.brake < 0.02 && this.velocity.lengthSq() < 0.008) this.velocity.set(0, 0, 0);

    this.position.addScaledVector(this.velocity, dt);
    this.road.getClosestRoadSample(this.position, this.roadDistance, this.projection);
    this.roadDistance = this.projection.roadDistance;
    this.currentChunkIndex = this.projection.chunkIndex;
    this.lateralDistance = this.projection.lateralOffset;
    const onCarriageway = Math.abs(this.lateralDistance) <= CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth * 0.35;
    this.keepInsideTerrain(dt);

    this.road.getDrivingSurface(this.position.x, this.position.z, this.groundSurface);
    this.onRoad = onCarriageway || this.groundSurface.paved;
    const surfaceY = onCarriageway ? this.projection.position.y : this.groundSurface.height;
    this.position.y += (surfaceY + config.groundOffset - this.position.y) * (1 - Math.exp(-12 * dt));
    this.group.position.copy(this.position);
    this.group.rotation.y = this.heading;

    const horizontalTangent = Math.hypot(this.projection.tangent.x, this.projection.tangent.z);
    const roadPitch = this.onRoad ? Math.atan2(this.projection.tangent.y, horizontalTangent) : 0;
    this.shiftJoltTime = Math.max(0, this.shiftJoltTime - dt);
    const joltEnvelope = this.shiftJoltTime / 0.3;
    const joltPulse = Math.sin((1 - joltEnvelope) * Math.PI) * joltEnvelope * this.shiftJoltDirection;
    const targetPitch = roadPitch + MathUtils.clamp(this.longitudinalAcceleration * 0.007, -0.04, 0.04) - joltPulse * 0.055;
    const targetRoll = MathUtils.clamp(-this.yawRate * this.longitudinalVelocity * 0.006, -0.085, 0.085);
    this.visualRoot.rotation.x += (targetPitch - this.visualRoot.rotation.x) * (1 - Math.exp(-7 * dt));
    this.visualRoot.rotation.z += (targetRoll - this.visualRoot.rotation.z) * (1 - Math.exp(-6 * dt));
    this.visualRoot.position.z = joltPulse * 0.11;

    this.wheelRotation -= this.longitudinalVelocity * dt / config.wheelRadius;
    for (const wheel of this.vehicleModel.wheels) wheel.rotation.x = this.wheelRotation;
    this.updateFrontWheelSteering();
    this.vehicleModel.updateEffects(dt);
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
    this.speed = this.longitudinalVelocity = this.lateralVelocity = this.yawRate = this.steeringAngle = 0;
    this.reverseEngaged = false;
    this.transmission.reset();
    this.gear = 1;
    this.rpm = 900;
    this.shiftJoltTime = 0;
    this.shiftJoltDirection = 0;
    this.backfirePending = 0;
    this.velocity.set(0, 0, 0);
    this.roadDistance = this.lastSafeRoadDistance = safeDistance;
    this.currentChunkIndex = Math.floor(safeDistance / CONFIG.road.chunkLength);
    this.lateralDistance = 0;
    this.onRoad = true;
    this.road.getClosestRoadSample(this.position, safeDistance, this.projection);
    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.heading, 0);
    this.visualRoot.rotation.set(0, 0, 0);
    this.visualRoot.position.set(0, 0, 0);
  }

  placeForInspection(roadDistance: number, lateralOffset: number): void {
    this.reset(roadDistance);
    this.position.addScaledVector(this.projection.right, lateralOffset);
    this.road.getDrivingSurface(this.position.x, this.position.z, this.groundSurface);
    const onCarriageway = Math.abs(lateralOffset) <= CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth * 0.35;
    const surfaceHeight = onCarriageway ? this.projection.position.y : this.groundSurface.height;
    this.position.y = surfaceHeight + VEHICLE_CONFIG.groundOffset;
    this.lateralDistance = lateralOffset;
    this.onRoad = onCarriageway || this.groundSurface.paved;
    this.group.position.copy(this.position);
  }

  shiftOrigin(deltaZ: number): void {
    this.position.z += deltaZ;
    this.projection.position.z += deltaZ;
    this.group.position.copy(this.position);
  }

  getForwardVector(target: Vector3): Vector3 { return target.set(-Math.sin(this.heading), 0, -Math.cos(this.heading)); }
  getRightVector(target: Vector3): Vector3 { return target.set(Math.cos(this.heading), 0, -Math.sin(this.heading)); }
  getVisualTriangleCount(): number { return this.vehicleModel.triangleCount; }
  getBodyTriangleCount(): number { return this.vehicleModel.bodyTriangleCount; }
  toggleVehicleWireframe(): boolean { return this.vehicleModel.toggleWireframe(); }
  setVehicleSilhouette(enabled: boolean): void { this.vehicleModel.setSilhouette(enabled); }
  consumeBackfire(): number {
    const intensity = this.backfirePending;
    this.backfirePending = 0;
    return intensity;
  }

  static getMaximumSteeringAngle(speedMps: number): number {
    const speedKph = Math.abs(speedMps) * 3.6;
    for (let index = 1; index < STEERING_SPEED_KPH.length; index++) {
      const upperSpeed = STEERING_SPEED_KPH[index];
      if (speedKph > upperSpeed) continue;
      const lowerSpeed = STEERING_SPEED_KPH[index - 1];
      const blend = MathUtils.smoothstep(speedKph, lowerSpeed, upperSpeed);
      return MathUtils.degToRad(MathUtils.lerp(STEERING_ANGLE_DEGREES[index - 1], STEERING_ANGLE_DEGREES[index], blend));
    }
    return VEHICLE_CONFIG.maxSteeringAngleHighSpeed;
  }

  private placeAtStartParking(): void {
    const sample = this.road.sample(0, this.resetSample);
    this.forward.set(sample.tangent.x, 0, sample.tangent.z).normalize();
    this.position.copy(sample.position).addScaledVector(this.forward, -14);
    this.position.y = sample.position.y + 0.04 + VEHICLE_CONFIG.groundOffset;
    this.heading = sample.heading;
    this.roadDistance = this.lastSafeRoadDistance = 0;
    this.currentChunkIndex = 0;
    this.velocity.set(0, 0, 0);
    this.road.getClosestRoadSample(this.position, 0, this.projection);
    this.lateralDistance = this.projection.lateralOffset;
    this.onRoad = true;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.heading, 0);
  }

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
    this.vehicleModel.updateSteeringWheel(steering);
    if (Math.abs(steering) < 0.0001) {
      for (const pivot of this.vehicleModel.frontPivots) pivot.rotation.y = 0;
      return;
    }
    const radius = VEHICLE_CONFIG.wheelBase / Math.tan(Math.abs(steering));
    const inner = Math.atan(VEHICLE_CONFIG.wheelBase / Math.max(0.3, radius - VEHICLE_CONFIG.trackWidth * 0.5));
    const outer = Math.atan(VEHICLE_CONFIG.wheelBase / (radius + VEHICLE_CONFIG.trackWidth * 0.5));
    const leftAngle = steering > 0 ? outer : -inner;
    const rightAngle = steering > 0 ? inner : -outer;
    this.vehicleModel.frontPivots[0].rotation.y = -leftAngle;
    this.vehicleModel.frontPivots[1].rotation.y = -rightAngle;
  }
}
