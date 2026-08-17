import { MathUtils } from 'three';
import { CONFIG } from '../config/gameConfig';
import type { ControlState } from '../input/InputManager';
import type { RoadGenerator, RoadSample } from '../world/RoadGenerator';
import type { Vehicle } from './Vehicle';

export class AutopilotController {
  enabled = false;
  private readonly output: ControlState = { throttle: 0, brake: 0, steer: 0 };
  private readonly target: RoadSample;
  private readonly mid: RoadSample;
  private readonly far: RoadSample;

  constructor(private readonly road: RoadGenerator) {
    this.target = road.createSample(); this.mid = road.createSample(); this.far = road.createSample();
  }

  update(vehicle: Vehicle): ControlState {
    const speed = Math.abs(vehicle.speed);
    const lookAhead = Math.min(35, Math.max(8, 8 + speed * 0.72));
    this.road.sample(vehicle.roadDistance + lookAhead, this.target);
    this.road.sample(vehicle.roadDistance + lookAhead * 1.7, this.mid);
    this.road.sample(vehicle.roadDistance + lookAhead * 2.5, this.far);
    const desiredYaw = Math.atan2(this.target.position.x - vehicle.position.x, -(this.target.position.z - vehicle.position.z));
    const headingError = this.wrapAngle(desiredYaw - vehicle.yaw);
    const lateralCorrection = Math.atan2(-vehicle.lateralDistance, Math.max(8, lookAhead));
    this.output.steer = Math.max(-1, Math.min(1, (headingError + lateralCorrection * 0.72) * 2.15));

    const bend = Math.max(Math.abs(this.wrapAngle(this.mid.heading - vehicle.yaw)), Math.abs(this.wrapAngle(this.far.heading - this.mid.heading)) * 1.4);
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
