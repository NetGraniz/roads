import { MathUtils } from 'three';
import { CONFIG } from '../config/gameConfig';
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

  update(vehicle: Vehicle): VehicleControls {
    const speed = Math.abs(vehicle.speed);
    const lookAhead = Math.min(35, Math.max(8, 8 + speed * 0.72));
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
    const targetSpeed = CONFIG.autopilot.cruiseSpeed
      + (CONFIG.autopilot.minimumCornerSpeed - CONFIG.autopilot.cruiseSpeed) * curvaturePenalty;
    const error = targetSpeed - vehicle.speed;
    this.output.throttle = error > 0.5 ? Math.min(1, 0.38 + error / 16) : 0;
    this.output.brake = error < -1 ? Math.min(0.82, -error / 9) : 0;
    return this.output;
  }

  private wrapAngle(angle: number): number { return MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI; }
}
