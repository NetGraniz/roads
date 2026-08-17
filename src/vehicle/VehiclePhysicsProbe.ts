import { Vector3 } from 'three';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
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
  const lowSpeedAngle = Math.abs(rightTurn.steeringAngle);

  const leftTurn = vehicleAtSpeed(road, 8);
  const leftHeading = leftTurn.heading;
  simulate(leftTurn, { throttle: 0.25, brake: 0, steering: -1 }, 1.4);

  const highSpeed = vehicleAtSpeed(road, 31);
  simulate(highSpeed, { throttle: 0, brake: 0, steering: 1 }, 0.8);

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
    highSpeedSteering: Math.abs(highSpeed.steeringAngle) < lowSpeedAngle * 0.55 && Math.abs(highSpeed.yawRate) <= VEHICLE_CONFIG.maxRoadYawRate,
    offroadResistance: !offroad.onRoad && Math.abs(offroad.speed) < 15,
    coastingInertia: coasting.speed > 15 && coasting.speed < 20,
    brakingAndReverse: braking.speed > 0 && braking.speed < 14 && reverse.speed < -1 && reverse.speed >= -VEHICLE_CONFIG.maxReverseSpeed * 1.12,
    sCurveStable: Number.isFinite(sCurve.heading) && Number.isFinite(sCurve.speed) && Math.abs(sCurve.yawRate) <= VEHICLE_CONFIG.maxRoadYawRate,
    autopilotControlsOnly: autopilotVehicle.position.equals(beforePosition) && autopilotVehicle.heading === beforeHeading
      && autoControls.throttle >= 0 && autoControls.throttle <= 1
      && autoControls.brake >= 0 && autoControls.brake <= 1
      && autoControls.steering >= -1 && autoControls.steering <= 1,
    frameRateIndependent: ratesMatch
  };
}
