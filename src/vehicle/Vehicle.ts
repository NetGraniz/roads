import { Group, MathUtils, Object3D, SpotLight, Vector3 } from 'three';
import type { GraphicsSettings } from '../config/GraphicsSettings';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
import type { GroundSurface, RoadGenerator, RoadProjection, RoadSample } from '../world/RoadGenerator';
import { StartAreaCollisionResolver } from '../world/StartAreaCollision';
import type { VehicleControls } from './VehicleControls';
import { VehicleModel } from './VehicleModel';
import { Transmission } from './Transmission';
import type { BackfireEvent, VehicleAudioState } from '../audio/VehicleAudioState';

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
  readonly hoodCameraMount = new Object3D();
  readonly position = new Vector3();
  readonly renderPosition = new Vector3();
  readonly velocity = new Vector3();
  readonly projection: RoadProjection;
  speed = 0;
  longitudinalVelocity = 0;
  lateralVelocity = 0;
  steeringAngle = 0;
  yawRate = 0;
  heading = 0;
  renderHeading = 0;
  roadDistance = 0;
  lateralDistance = 0;
  currentChunkIndex = 0;
  gear = 1;
  rpm = 900;
  onRoad = true;
  lastSafeRoadDistance = 0;
  private readonly visualRoot = new Group();
  private readonly hoodCameraLookTarget = new Object3D();
  private readonly vehicleModel = new VehicleModel();
  private readonly transmission = new Transmission();
  private readonly resetSample: RoadSample;
  private readonly groundSurface: GroundSurface = { height: 0, paved: false };
  private readonly startAreaCollision: StartAreaCollisionResolver;
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private readonly previousPhysicsPosition = new Vector3();
  private previousPhysicsHeading = 0;
  private previousSteeringAngle = 0;
  private wheelRotation = 0;
  private previousWheelRotation = 0;
  private bodyPitch = 0;
  private previousBodyPitch = 0;
  private bodyRoll = 0;
  private previousBodyRoll = 0;
  private bodyJoltOffset = 0;
  private previousBodyJoltOffset = 0;
  private safeTick = 0;
  private longitudinalAcceleration = 0;
  private reverseEngaged = false;
  private shiftJoltTime = 0;
  private shiftJoltDirection = 0;
  private backfirePending = 0;
  private backfireShiftDirection: -1 | 1 = 1;
  private brakeIntensity = 0;
  private audioThrottle = 0;
  private audioSteering = 0;
  private suspensionTravel = 0;
  private readonly headlights: SpotLight[] = [];
  private lastHeadlightDistance = -1;

  constructor(private readonly road: RoadGenerator) {
    this.group.name = 'VehiclePhysicsRoot';
    this.visualRoot.name = 'VehicleVisualRoot';
    this.hoodCameraMount.name = 'HoodCameraMount';
    this.hoodCameraLookTarget.name = 'HoodCameraLookTarget';
    this.hoodCameraMount.position.set(0, 0.83, -0.72);
    this.hoodCameraLookTarget.position.set(0, -0.02, -18);
    this.hoodCameraMount.add(this.hoodCameraLookTarget);
    this.projection = road.createProjection();
    this.resetSample = road.createSample();
    this.startAreaCollision = new StartAreaCollisionResolver(road);
    this.group.add(this.visualRoot);
    this.visualRoot.add(this.vehicleModel.group, this.hoodCameraMount);
    this.createHeadlights();
    this.reset(0);
    this.placeAtStartParking();
  }

  setBodyColor(color: string): void { this.vehicleModel.setBodyColor(color); }

  update(dt: number, control: VehicleControls): void {
    this.previousPhysicsPosition.copy(this.position);
    this.previousPhysicsHeading = this.heading;
    this.previousSteeringAngle = this.steeringAngle;
    this.previousWheelRotation = this.wheelRotation;
    this.previousBodyPitch = this.bodyPitch;
    this.previousBodyRoll = this.bodyRoll;
    this.previousBodyJoltOffset = this.bodyJoltOffset;
    const config = VEHICLE_CONFIG;
    this.brakeIntensity = control.brake;
    this.audioThrottle = MathUtils.clamp(control.throttle, 0, 1);
    this.audioSteering = MathUtils.clamp(control.steering, -1, 1);
    this.getForwardVector(this.forward);
    this.getRightVector(this.right);
    this.longitudinalVelocity = this.velocity.dot(this.forward);
    this.lateralVelocity = this.velocity.dot(this.right);

    const steeringFalloff = 1 / (1 + (Math.abs(this.longitudinalVelocity) / 16) ** 2);
    const maxSteering = config.maxSteeringAngleHighSpeed
      + (config.maxSteeringAngleLowSpeed - config.maxSteeringAngleHighSpeed) * steeringFalloff;
    const targetSteering = MathUtils.clamp(control.steering, -1, 1) * maxSteering;
    const steeringResponse = Math.abs(control.steering) < 0.001 ? config.steeringReturnResponse : config.steeringResponse;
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
        this.backfireShiftDirection = transmission.shiftDirection || 1;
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
    const yawLimit = this.onRoad ? config.maxRoadYawRate : config.maxGrassYawRate;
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
    if (this.roadDistance < 110 && this.startAreaCollision.resolve(
      this.previousPhysicsPosition, this.position, this.velocity, this.heading
    )) this.yawRate *= 0.42;
    this.road.getClosestRoadSample(this.position, this.roadDistance, this.projection);
    this.roadDistance = this.projection.roadDistance;
    this.currentChunkIndex = this.projection.chunkIndex;
    this.lateralDistance = this.projection.lateralOffset;
    const onCarriageway = Math.abs(this.lateralDistance) <= CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth * 0.35;
    this.keepInsideTerrain(dt);

    this.road.getDrivingSurface(this.position.x, this.position.z, this.groundSurface);
    this.onRoad = onCarriageway || this.groundSurface.paved;
    const surfaceY = onCarriageway ? this.projection.position.y : this.groundSurface.height;
    this.suspensionTravel = surfaceY + config.groundOffset - this.position.y;
    this.position.y += (surfaceY + config.groundOffset - this.position.y) * (1 - Math.exp(-12 * dt));
    this.group.position.copy(this.position);
    this.group.rotation.y = this.heading;

    const horizontalTangent = Math.hypot(this.projection.tangent.x, this.projection.tangent.z);
    const roadPitch = this.onRoad ? Math.atan2(this.projection.tangent.y, horizontalTangent) : 0;
    this.shiftJoltTime = Math.max(0, this.shiftJoltTime - dt);
    const joltEnvelope = this.shiftJoltTime / 0.3;
    const joltPulse = Math.sin((1 - joltEnvelope) * Math.PI) * joltEnvelope * this.shiftJoltDirection;
    const targetPitch = roadPitch + MathUtils.clamp(this.longitudinalAcceleration * 0.007, -0.04, 0.04) - joltPulse * 0.012;
    const targetRoll = MathUtils.clamp(-this.yawRate * this.longitudinalVelocity * 0.006, -0.085, 0.085);
    this.bodyPitch += (targetPitch - this.bodyPitch) * (1 - Math.exp(-7 * dt));
    this.bodyRoll += (targetRoll - this.bodyRoll) * (1 - Math.exp(-6 * dt));
    this.bodyJoltOffset = 0;

    this.wheelRotation -= this.longitudinalVelocity * dt / config.wheelRadius;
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
    this.audioThrottle = this.audioSteering = this.suspensionTravel = 0;
    this.brakeIntensity = 0;
    this.bodyPitch = this.previousBodyPitch = 0;
    this.bodyRoll = this.previousBodyRoll = 0;
    this.bodyJoltOffset = this.previousBodyJoltOffset = 0;
    this.previousSteeringAngle = 0;
    this.velocity.set(0, 0, 0);
    this.roadDistance = this.lastSafeRoadDistance = safeDistance;
    this.currentChunkIndex = Math.floor(safeDistance / CONFIG.road.chunkLength);
    this.lateralDistance = 0;
    this.onRoad = true;
    this.road.getClosestRoadSample(this.position, safeDistance, this.projection);
    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.heading, 0);
    this.syncRenderTransform();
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
    this.syncRenderTransform();
  }

  shiftOrigin(deltaZ: number): void {
    this.position.z += deltaZ;
    this.previousPhysicsPosition.z += deltaZ;
    this.renderPosition.z += deltaZ;
    this.projection.position.z += deltaZ;
    this.group.position.copy(this.renderPosition);
  }

  getForwardVector(target: Vector3): Vector3 { return target.set(-Math.sin(this.heading), 0, -Math.cos(this.heading)); }
  getRenderForwardVector(target: Vector3): Vector3 { return target.set(-Math.sin(this.renderHeading), 0, -Math.cos(this.renderHeading)); }
  getHoodCameraPose(position: Vector3, lookTarget: Vector3): void {
    this.group.updateWorldMatrix(true, true);
    this.hoodCameraMount.getWorldPosition(position);
    this.hoodCameraLookTarget.getWorldPosition(lookTarget);
  }
  getRightVector(target: Vector3): Vector3 { return target.set(Math.cos(this.heading), 0, -Math.sin(this.heading)); }
  getVisualTriangleCount(): number { return this.vehicleModel.triangleCount; }
  getBodyTriangleCount(): number { return this.vehicleModel.bodyTriangleCount; }
  toggleVehicleWireframe(): boolean { return this.vehicleModel.toggleWireframe(); }
  setVehicleSilhouette(enabled: boolean): void { this.vehicleModel.setSilhouette(enabled); }
  consumeBackfireEvent(target: BackfireEvent): boolean {
    if (this.backfirePending <= 0) return false;
    target.intensity = this.backfirePending;
    target.rpm = this.rpm;
    target.gear = this.gear;
    target.shiftDirection = this.backfireShiftDirection;
    this.backfirePending = 0;
    return true;
  }

  getAudioState(target: VehicleAudioState): VehicleAudioState {
    const speed = Math.abs(this.longitudinalVelocity);
    const speedFactor = MathUtils.clamp((speed - 3) / 32, 0, 1);
    target.speedMps = this.speed;
    target.rpm = this.rpm;
    target.gear = this.gear;
    target.throttle = this.audioThrottle;
    target.brake = this.brakeIntensity;
    target.steering = this.audioSteering;
    target.longitudinalAcceleration = this.longitudinalAcceleration;
    target.longitudinalSlip = MathUtils.clamp(
      Math.max(0, this.brakeIntensity - (this.onRoad ? .68 : .32)) * 2.4 * speedFactor,
      0, 1
    );
    target.lateralSlip = MathUtils.clamp(Math.abs(this.lateralVelocity) / Math.max(2, speed * .12), 0, 1);
    target.suspensionTravel = this.suspensionTravel;
    target.listenerSide = 0;
    target.surface = this.onRoad ? 'asphalt' : 'grass';
    return target;
  }

  updateLighting(nightFactor: number, settings: GraphicsSettings): void {
    this.vehicleModel.setNightLighting(nightFactor, this.brakeIntensity);
    for (const light of this.headlights) {
      light.visible = nightFactor > .08;
      light.intensity = nightFactor * 750;
      light.distance = settings.headlightDistance;
      light.castShadow = settings.shadows && settings.headlightShadows;
      if (this.lastHeadlightDistance !== settings.headlightDistance) {
        light.shadow.camera.far = settings.headlightDistance;
        light.shadow.camera.updateProjectionMatrix();
      }
    }
    this.lastHeadlightDistance = settings.headlightDistance;
  }

  updateRender(alpha: number): void {
    const blend = MathUtils.clamp(alpha, 0, 1);
    this.renderPosition.copy(this.previousPhysicsPosition).lerp(this.position, blend);
    const headingDelta = MathUtils.euclideanModulo(this.heading - this.previousPhysicsHeading + Math.PI, Math.PI * 2) - Math.PI;
    this.renderHeading = this.previousPhysicsHeading + headingDelta * blend;
    this.group.position.copy(this.renderPosition);
    this.group.rotation.y = this.renderHeading;
    this.visualRoot.rotation.x = MathUtils.lerp(this.previousBodyPitch, this.bodyPitch, blend);
    this.visualRoot.rotation.z = MathUtils.lerp(this.previousBodyRoll, this.bodyRoll, blend);
    this.visualRoot.position.z = MathUtils.lerp(this.previousBodyJoltOffset, this.bodyJoltOffset, blend);
    const renderedWheelRotation = MathUtils.lerp(this.previousWheelRotation, this.wheelRotation, blend);
    for (const wheel of this.vehicleModel.wheels) wheel.rotation.x = renderedWheelRotation;
    this.updateFrontWheelSteering(MathUtils.lerp(this.previousSteeringAngle, this.steeringAngle, blend));
  }

  private createHeadlights(): void {
    for (const x of [-.61,.61]) {
      const light = new SpotLight(0xffe7c2,0,85,Math.PI*.105,.68,1.25);
      light.position.set(x,.42,-2.52); light.castShadow=false;
      light.shadow.mapSize.set(512,512); light.shadow.camera.near=.6; light.shadow.camera.far=85;
      light.shadow.bias=-.0002;light.shadow.normalBias=.035;
      const target = new Object3D(); target.position.set(x,-.62,-38);
      this.vehicleModel.group.add(light,target); light.target=target; this.headlights.push(light);
    }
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
    this.syncRenderTransform();
  }

  private syncRenderTransform(): void {
    this.previousPhysicsPosition.copy(this.position);
    this.previousPhysicsHeading = this.heading;
    this.renderPosition.copy(this.position);
    this.renderHeading = this.heading;
    this.group.position.copy(this.position);
    this.group.rotation.y = this.heading;
    this.previousSteeringAngle = this.steeringAngle;
    this.previousWheelRotation = this.wheelRotation;
    this.previousBodyPitch = this.bodyPitch;
    this.previousBodyRoll = this.bodyRoll;
    this.previousBodyJoltOffset = this.bodyJoltOffset;
    this.visualRoot.rotation.x = this.bodyPitch;
    this.visualRoot.rotation.z = this.bodyRoll;
    this.visualRoot.position.z = this.bodyJoltOffset;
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

  private updateFrontWheelSteering(steering: number): void {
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
