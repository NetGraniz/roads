import { MathUtils } from 'three';
import { CONFIG } from '../config/gameConfig';
import type { ControlState } from '../input/InputManager';
import type { RoadGenerator } from '../world/RoadGenerator';
import type { Vehicle } from './Vehicle';

const output: ControlState = { throttle: 0, brake: 0, steer: 0 };

export class AutopilotController {
  enabled = false;
  constructor(private readonly road: RoadGenerator) {}

  update(vehicle: Vehicle): ControlState {
    const lookAhead = 10 + Math.abs(vehicle.speed) * 0.7;
    const target = this.road.sample(vehicle.progress + lookAhead);
    const desiredYaw = Math.atan2(target.position.x - vehicle.position.x, -(target.position.z - vehicle.position.z));
    const headingError = MathUtils.euclideanModulo(desiredYaw - vehicle.yaw + Math.PI, Math.PI * 2) - Math.PI;
    output.steer = Math.max(-1, Math.min(1, headingError * 2.4));
    const far = this.road.sample(vehicle.progress + lookAhead * 1.8);
    const bend = Math.abs(MathUtils.euclideanModulo(far.heading - vehicle.yaw + Math.PI, Math.PI * 2) - Math.PI);
    const targetSpeed = CONFIG.autopilotSpeed * Math.max(0.48, 1 - bend * 1.35);
    output.throttle = vehicle.speed < targetSpeed - 1 ? 0.82 : 0;
    output.brake = vehicle.speed > targetSpeed + 1.5 ? Math.min(0.7, (vehicle.speed - targetSpeed) / 8) : 0;
    return output;
  }
}
