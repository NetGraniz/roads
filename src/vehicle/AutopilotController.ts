import { MathUtils } from 'three';
import { CONFIG, VEHICLE_CONFIG } from '../config/gameConfig';
import { kmhToMps } from '../config/speedUnits';
import type { RoadGenerator, RoadSample } from '../world/RoadGenerator';
import type { Vehicle } from './Vehicle';
import type { VehicleControls } from './VehicleControls';

export class AutopilotController {
  enabled = false;
  private readonly output: VehicleControls = { throttle: 0, brake: 0, steering: 0 };
  private readonly target: RoadSample;
  private readonly mid: RoadSample;
  private readonly far: RoadSample;

  constructor(private readonly road: RoadGenerator) {
    this.target = road.createSample(); this.mid = road.createSample(); this.far = road.createSample();
  }

  update(vehicle: Vehicle, requestedSpeed: number = CONFIG.autopilot.cruiseSpeed): VehicleControls {
    const speed = Math.abs(vehicle.speed);
    const lookAhead = Math.min(120, Math.max(10, 10 + speed * 1.25));
    this.road.sample(vehicle.roadDistance + lookAhead, this.target);
    this.road.sample(vehicle.roadDistance + lookAhead * 1.7, this.mid);
    this.road.sample(vehicle.roadDistance + lookAhead * 2.5, this.far);
    const targetX = this.target.position.x - vehicle.position.x;
    const targetZ = this.target.position.z - vehicle.position.z;
    const desiredHeading = Math.atan2(-targetX, -targetZ);
    const headingError = this.wrapAngle(desiredHeading - vehicle.heading);
    const lateralCorrection = Math.atan2(vehicle.lateralDistance, Math.max(8, lookAhead));
    this.output.steering = MathUtils.clamp(-headingError * 2.15 - lateralCorrection * 0.72, -1, 1);

    const bend = Math.max(Math.abs(this.wrapAngle(this.mid.heading - vehicle.heading)), Math.abs(this.wrapAngle(this.far.heading - this.mid.heading)) * 1.4);
    const curvaturePenalty = Math.min(1, bend / 0.42);
    const cruiseSpeed = MathUtils.clamp(requestedSpeed, kmhToMps(CONFIG.cruise.minimumKph), kmhToMps(CONFIG.cruise.maximumKph));
    const cornerSpeed = Math.min(cruiseSpeed, CONFIG.autopilot.minimumCornerSpeed);
    const targetSpeed = cruiseSpeed + (cornerSpeed - cruiseSpeed) * curvaturePenalty;
    const error = targetSpeed - vehicle.speed;
    const speedRatio = MathUtils.clamp(speed / VEHICLE_CONFIG.maxForwardSpeed, 0, 1);
    const engineFalloff = Math.max(0.36, 1 - speedRatio * 0.55);
    const holdThrottle = MathUtils.clamp((VEHICLE_CONFIG.rollingResistance
      + VEHICLE_CONFIG.aerodynamicDrag * speed * speed)
      / (VEHICLE_CONFIG.maxEngineForce * engineFalloff) + 0.025, 0.06, 0.96);
    this.output.throttle = error > -0.35 ? Math.min(1, holdThrottle + Math.max(0, error) / 13) : 0;
    this.output.brake = error < -0.8 ? Math.min(0.82, -error / 9) : 0;
    return this.output;
  }

  private wrapAngle(angle: number): number { return MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI; }
}
