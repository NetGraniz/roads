import { Vector3 } from 'three';
import { CONFIG } from '../config/gameConfig';
import { hash01 } from './SeededRandom';

export interface RoadSample {
  position: Vector3;
  tangent: Vector3;
  right: Vector3;
  heading: number;
  curvature: number;
}

export class RoadGenerator {
  private readonly phases: number[];

  constructor(readonly seed = CONFIG.seed) {
    this.phases = [0, 1, 2, 3, 4].map((i) => hash01(seed, i) * Math.PI * 2);
  }

  sample(s: number, target?: RoadSample): RoadSample {
    const p = target?.position ?? new Vector3();
    const tangent = target?.tangent ?? new Vector3();
    const right = target?.right ?? new Vector3();
    const x = this.x(s);
    const dx = this.dx(s);
    const ddx = this.ddx(s);
    p.set(x, this.height(s), -s);
    tangent.set(dx, this.heightSlope(s), -1).normalize();
    right.set(1, 0, dx).normalize();
    return { position: p, tangent, right, heading: Math.atan2(dx, 1), curvature: ddx / Math.pow(1 + dx * dx, 1.5) };
  }

  terrainHeight(x: number, z: number): number {
    const s = -z;
    const roadX = this.x(s);
    const base = this.height(s);
    const distance = Math.abs(x - roadX);
    const blend = Math.min(1, Math.max(0, (distance - CONFIG.roadWidth * 0.7) / 18));
    const hills = 4.2 * Math.sin(x * 0.031 + z * 0.012 + this.phases[3])
      + 2.4 * Math.sin(x * 0.073 - z * 0.019 + this.phases[4]);
    return base - 0.32 + hills * blend;
  }

  private x(s: number): number {
    return 18 * Math.sin(s * 0.0038 + this.phases[0])
      + 8 * Math.sin(s * 0.009 + this.phases[1])
      + 3 * Math.sin(s * 0.017 + this.phases[2]);
  }
  private dx(s: number): number {
    return 18 * 0.0038 * Math.cos(s * 0.0038 + this.phases[0])
      + 8 * 0.009 * Math.cos(s * 0.009 + this.phases[1])
      + 3 * 0.017 * Math.cos(s * 0.017 + this.phases[2]);
  }
  private ddx(s: number): number {
    return -18 * 0.0038 ** 2 * Math.sin(s * 0.0038 + this.phases[0])
      - 8 * 0.009 ** 2 * Math.sin(s * 0.009 + this.phases[1])
      - 3 * 0.017 ** 2 * Math.sin(s * 0.017 + this.phases[2]);
  }
  private height(s: number): number {
    return 1.8 * Math.sin(s * 0.005 + this.phases[3]) + 0.8 * Math.sin(s * 0.014 + this.phases[4]);
  }
  private heightSlope(s: number): number {
    return 1.8 * 0.005 * Math.cos(s * 0.005 + this.phases[3]) + 0.8 * 0.014 * Math.cos(s * 0.014 + this.phases[4]);
  }
}
