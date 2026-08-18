import { Vector3 } from 'three';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
import { kmhToMps, mpsToKmh } from '../config/speedUnits';
import { RoadGenerator } from '../world/RoadGenerator';
import { AutopilotController } from './AutopilotController';
import { Vehicle } from './Vehicle';
import type { VehicleControls } from './VehicleControls';

export interface PhysicsProbeResults {
  cameraIndependent: boolean;
  zeroSpeedSteering: boolean;
  lowSpeedRight: boolean;
  lowSpeedLeft: boolean;
  highSpeedSteering: boolean;
  offroadResistance: boolean;
  coastingInertia: boolean;
  brakingAndReverse: boolean;
  sCurveStable: boolean;
  autopilotControlsOnly: boolean;
  frameRateIndependent: boolean;
  speedCalibration: boolean;
  maximumSpeedReachable: boolean;
}

export interface SpeedCalibrationResult {
  targetKph: number;
  elapsedSeconds: number;
  expectedDistanceMeters: number;
  actualDistanceMeters: number;
  roadDistanceMeters: number;
  errorPercent: number;
  passed: boolean;
}

export interface SpeedCalibrationProbe {
  results: readonly SpeedCalibrationResult[];
  frameRateConsistency: boolean;
  passed: boolean;
}

export interface HighSpeedSteeringSample {
  speedKph: number;
  maximumAngleDegrees: number;
  resultingAngleDegrees: number;
  headingChangeDegrees: number;
  yawRateDegreesPerSecond: number;
}

export interface HighSpeedSteeringProbe {
  samples: readonly HighSpeedSteeringSample[];
  smoothLimits: boolean;
  stableAtMaximum: boolean;
  passed: boolean;
}

const idle: VehicleControls = { throttle: 0, brake: 0, steering: 0 };

function simulate(vehicle: Vehicle, controls: VehicleControls, seconds: number): void {
  const steps = Math.round(seconds / CONFIG.physics.fixedDt);
  for (let i = 0; i < steps; i++) vehicle.update(CONFIG.physics.fixedDt, controls);
}

function vehicleAtSpeed(road: RoadGenerator, speed: number): Vehicle {
  const vehicle = new Vehicle(road);
  vehicle.reset(100);
  vehicle.getForwardVector(vehicle.velocity).multiplyScalar(speed);
  return vehicle;
}

function renderRateResult(rate: number): { position: Vector3; speed: number; heading: number } {
  const road = new RoadGenerator(91_733);
  const vehicle = new Vehicle(road);
  vehicle.reset(100);
  const controls: VehicleControls = { throttle: 0.72, brake: 0, steering: 0.28 };
  let accumulator = 0;
  for (let frame = 0; frame < rate * 6; frame++) {
    accumulator += 1 / rate;
    while (accumulator + Number.EPSILON >= CONFIG.physics.fixedDt) {
      vehicle.update(CONFIG.physics.fixedDt, controls);
      accumulator -= CONFIG.physics.fixedDt;
    }
  }
  return { position: vehicle.position.clone(), speed: vehicle.speed, heading: vehicle.heading };
}

function calibrateSpeed(targetKph: number, renderRate = 60): SpeedCalibrationResult {
  const road = new RoadGenerator(44_117);
  const vehicle = new Vehicle(road);
  vehicle.reset(2_000);
  const roadSample = road.createSample();
  const previous = vehicle.position.clone();
  const startingRoadDistance = vehicle.roadDistance;
  const targetMps = kmhToMps(targetKph);
  const elapsedSeconds = 10;
  let actualDistanceMeters = 0;
  let accumulator = 0;
  for (let frame = 0; frame < renderRate * elapsedSeconds; frame++) {
    accumulator += 1 / renderRate;
    while (accumulator + Number.EPSILON >= CONFIG.physics.fixedDt) {
      road.sample(vehicle.roadDistance, roadSample);
      vehicle.heading = roadSample.heading;
      vehicle.getForwardVector(vehicle.velocity).multiplyScalar(targetMps);
      previous.copy(vehicle.position);
      vehicle.update(CONFIG.physics.fixedDt, idle);
      actualDistanceMeters += Math.hypot(vehicle.position.x - previous.x, vehicle.position.z - previous.z);
      accumulator -= CONFIG.physics.fixedDt;
    }
  }
  const expectedDistanceMeters = targetMps * elapsedSeconds;
  const errorPercent = (actualDistanceMeters - expectedDistanceMeters) / expectedDistanceMeters * 100;
  return {
    targetKph, elapsedSeconds, expectedDistanceMeters, actualDistanceMeters,
    roadDistanceMeters: vehicle.roadDistance - startingRoadDistance,
    errorPercent, passed: Math.abs(errorPercent) <= 2
  };
}

let cachedCalibration: SpeedCalibrationProbe | undefined;

/** Uses the same fixed-step world-position integration as Vehicle at controlled SI velocities. */
export function runSpeedCalibrationProbe(): SpeedCalibrationProbe {
  if (cachedCalibration) return cachedCalibration;
  const maximumKph = Math.round(mpsToKmh(VEHICLE_CONFIG.maxForwardSpeed));
  const targets = [60, 100, 120, maximumKph];
  const results = targets.map((speed) => calibrateSpeed(speed));
  const rateResults = [30, 60, 120].map((rate) => calibrateSpeed(100, rate).actualDistanceMeters);
  const spread = Math.max(...rateResults) - Math.min(...rateResults);
  const frameRateConsistency = spread / (kmhToMps(100) * 10) <= 0.02;
  cachedCalibration = { results, frameRateConsistency, passed: results.every((result) => result.passed) && frameRateConsistency };
  return cachedCalibration;
}

let cachedSteeringProbe: HighSpeedSteeringProbe | undefined;

export function runHighSpeedSteeringProbe(): HighSpeedSteeringProbe {
  if (cachedSteeringProbe) return cachedSteeringProbe;
  const road = new RoadGenerator(91_733);
  const samples = [100, 200, 300, 375].map((speedKph): HighSpeedSteeringSample => {
    const vehicle = vehicleAtSpeed(road, kmhToMps(speedKph));
    const initialHeading = vehicle.heading;
    simulate(vehicle, { throttle: 0, brake: 0, steering: 1 }, 1);
    return {
      speedKph,
      maximumAngleDegrees: Vehicle.getMaximumSteeringAngle(kmhToMps(speedKph)) * 180 / Math.PI,
      resultingAngleDegrees: Math.abs(vehicle.steeringAngle) * 180 / Math.PI,
      headingChangeDegrees: Math.abs(vehicle.heading - initialHeading) * 180 / Math.PI,
      yawRateDegreesPerSecond: Math.abs(vehicle.yawRate) * 180 / Math.PI
    };
  });
  const limits = samples.map((sample) => sample.maximumAngleDegrees);
  const smoothLimits = limits.every((value, index) => index === 0 || value < limits[index - 1]);
  const maximum = samples[samples.length - 1];
  const stableAtMaximum = maximum.maximumAngleDegrees >= 3 && maximum.maximumAngleDegrees <= 3.5
    && maximum.resultingAngleDegrees <= maximum.maximumAngleDegrees + 0.05
    && maximum.headingChangeDegrees < 4
    && maximum.yawRateDegreesPerSecond < 3.2;
  cachedSteeringProbe = { samples, smoothLimits, stableAtMaximum, passed: smoothLimits && stableAtMaximum };
  return cachedSteeringProbe;
}

export function runVehiclePhysicsProbe(): PhysicsProbeResults {
  const road = new RoadGenerator(91_733);
  const straight = vehicleAtSpeed(road, 0);
  const start = straight.position.clone();
  const initialForward = straight.getForwardVector(new Vector3()).clone();
  const initialRight = straight.getRightVector(new Vector3()).clone();
  simulate(straight, { throttle: 1, brake: 0, steering: 0 }, 3);
  const displacement = straight.position.clone().sub(start);

  const stopped = vehicleAtSpeed(road, 0);
  const stoppedHeading = stopped.heading;
  simulate(stopped, { throttle: 0, brake: 0, steering: 1 }, 1);

  const rightTurn = vehicleAtSpeed(road, 8);
  const rightHeading = rightTurn.heading;
  simulate(rightTurn, { throttle: 0.25, brake: 0, steering: 1 }, 1.4);

  const leftTurn = vehicleAtSpeed(road, 8);
  const leftHeading = leftTurn.heading;
  simulate(leftTurn, { throttle: 0.25, brake: 0, steering: -1 }, 1.4);

  const offroad = vehicleAtSpeed(road, 20);
  offroad.position.addScaledVector(offroad.projection.right, CONFIG.road.width * 0.5 + 7);
  simulate(offroad, idle, 3);

  const coasting = vehicleAtSpeed(road, 20);
  simulate(coasting, idle, 3);

  const braking = vehicleAtSpeed(road, 20);
  simulate(braking, { throttle: 0, brake: 1, steering: 0 }, 1);
  const reverse = vehicleAtSpeed(road, 0);
  simulate(reverse, { throttle: 0, brake: 1, steering: 0 }, 2);

  const sCurve = vehicleAtSpeed(road, 19);
  simulate(sCurve, { throttle: 0.25, brake: 0, steering: -0.72 }, 0.7);
  simulate(sCurve, idle, 0.35);
  simulate(sCurve, { throttle: 0.25, brake: 0, steering: 0.72 }, 0.7);
  simulate(sCurve, idle, 0.35);

  const autopilotVehicle = vehicleAtSpeed(road, 0);
  const autopilot = new AutopilotController(road);
  const beforePosition = autopilotVehicle.position.clone();
  const beforeHeading = autopilotVehicle.heading;
  const autoControls = autopilot.update(autopilotVehicle);

  const at30 = renderRateResult(30), at60 = renderRateResult(60), at120 = renderRateResult(120);
  const ratesMatch = at30.position.distanceTo(at60.position) < 0.001
    && at60.position.distanceTo(at120.position) < 0.001
    && Math.abs(at30.speed - at120.speed) < 0.001
    && Math.abs(at30.heading - at120.heading) < 0.001;

  return {
    cameraIndependent: displacement.dot(initialForward) > 8 && Math.abs(displacement.dot(initialRight)) < 0.15,
    zeroSpeedSteering: Math.abs(stopped.heading - stoppedHeading) < 0.0001 && Math.abs(stopped.steeringAngle) > 0.35,
    lowSpeedRight: rightTurn.heading < rightHeading - 0.12 && rightTurn.yawRate < 0,
    lowSpeedLeft: leftTurn.heading > leftHeading + 0.12 && leftTurn.yawRate > 0,
    highSpeedSteering: runHighSpeedSteeringProbe().passed,
    offroadResistance: !offroad.onRoad && Math.abs(offroad.speed) < 15,
    coastingInertia: coasting.speed > 15 && coasting.speed < 20,
    brakingAndReverse: braking.speed > 0 && braking.speed < 14 && reverse.speed < -1 && reverse.speed >= -VEHICLE_CONFIG.maxReverseSpeed * 1.12,
    sCurveStable: Number.isFinite(sCurve.heading) && Number.isFinite(sCurve.speed) && Math.abs(sCurve.yawRate) <= VEHICLE_CONFIG.maxRoadYawRate,
    autopilotControlsOnly: autopilotVehicle.position.equals(beforePosition) && autopilotVehicle.heading === beforeHeading
      && autoControls.throttle >= 0 && autoControls.throttle <= 1
      && autoControls.brake >= 0 && autoControls.brake <= 1
      && autoControls.steering >= -1 && autoControls.steering <= 1,
    frameRateIndependent: ratesMatch,
    speedCalibration: runSpeedCalibrationProbe().passed,
    maximumSpeedReachable: VEHICLE_CONFIG.maxEngineForce * 0.45 * CONFIG.transmission.torqueMultipliers[5]
      > VEHICLE_CONFIG.rollingResistance
        + VEHICLE_CONFIG.aerodynamicDrag * VEHICLE_CONFIG.maxForwardSpeed * VEHICLE_CONFIG.maxForwardSpeed
  };
}
