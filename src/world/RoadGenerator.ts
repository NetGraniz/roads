import { Vector3 } from 'three';
import { CONFIG } from '../config/gameConfig';
import { hash01 } from './SeededRandom';

export interface RoadSample {
  position: Vector3;
  tangent: Vector3;
  right: Vector3;
  normal: Vector3;
  heading: number;
  curvature: number;
}

export interface RoadProjection extends RoadSample {
  roadDistance: number;
  chunkIndex: number;
  lateralOffset: number;
}

export class RoadGenerator {
  private readonly phases: number[];
  private originOffsetZ = 0;

  constructor(readonly seed: number = CONFIG.seed) {
    this.phases = [0, 1, 2, 3, 4].map((i) => hash01(seed, i) * Math.PI * 2);
  }

  createSample(): RoadSample {
    return { position: new Vector3(), tangent: new Vector3(), right: new Vector3(), normal: new Vector3(), heading: 0, curvature: 0 };
  }

  createProjection(): RoadProjection {
    return { ...this.createSample(), roadDistance: 0, chunkIndex: 0, lateralOffset: 0 };
  }

  sample(s: number, target = this.createSample()): RoadSample {
    const distance = Math.max(0, s);
    const dx = this.dx(distance);
    const slope = this.heightSlope(distance);
    target.position.set(this.x(distance), this.height(distance), -distance + this.originOffsetZ);
    target.tangent.set(dx, slope, -1).normalize();
    target.right.set(1, 0, dx).normalize();
    target.normal.crossVectors(target.right, target.tangent).normalize();
    // Y is up, local -Z is forward. Positive Y rotation points -Z toward -X.
    target.heading = -Math.atan2(dx, 1);
    target.curvature = this.ddx(distance) / Math.pow(1 + dx * dx, 1.5);
    return target;
  }

  getClosestRoadSample(worldPosition: Vector3, previousDistance: number, target: RoadProjection): RoadProjection {
    const zEstimate = Math.max(0, this.originOffsetZ - worldPosition.z);
    const center = Math.abs(zEstimate - previousDistance) < 140 ? (zEstimate + previousDistance) * 0.5 : zEstimate;
    let bestDistance = Math.max(0, center);
    let bestSquared = this.distanceSquared2D(worldPosition, bestDistance);
    for (let offset = -72; offset <= 72; offset += 6) {
      const candidate = Math.max(0, center + offset);
      const squared = this.distanceSquared2D(worldPosition, candidate);
      if (squared < bestSquared) { bestSquared = squared; bestDistance = candidate; }
    }
    let step = 3;
    for (let i = 0; i < 7; i++) {
      const left = Math.max(0, bestDistance - step);
      const right = bestDistance + step;
      const leftScore = this.distanceSquared2D(worldPosition, left);
      const rightScore = this.distanceSquared2D(worldPosition, right);
      if (leftScore < bestSquared) { bestSquared = leftScore; bestDistance = left; }
      if (rightScore < bestSquared) { bestSquared = rightScore; bestDistance = right; }
      step *= 0.5;
    }
    this.sample(bestDistance, target);
    target.roadDistance = bestDistance;
    target.chunkIndex = Math.floor(bestDistance / CONFIG.road.chunkLength);
    target.lateralOffset = (worldPosition.x - target.position.x) * target.right.x
      + (worldPosition.z - target.position.z) * target.right.z;
    return target;
  }

  terrainHeight(x: number, renderZ: number): number {
    const s = Math.max(0, this.originOffsetZ - renderZ);
    const roadX = this.x(s);
    const base = this.height(s);
    const distance = Math.abs(x - roadX);
    const groundedRoadEdge = CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth;
    const blend = Math.min(1, Math.max(0, (distance - groundedRoadEdge) / 18));
    const logicalZ = renderZ - this.originOffsetZ;
    const hills = 4.2 * Math.sin(x * 0.031 + logicalZ * 0.012 + this.phases[3])
      + 2.4 * Math.sin(x * 0.073 - logicalZ * 0.019 + this.phases[4]);
    return base - 0.02 + hills * blend;
  }

  getMaximumRoadGroundGap(maxDistance = 10_000): number {
    const sample = this.createSample();
    const offsets = [0, -CONFIG.road.width * 0.5, CONFIG.road.width * 0.5,
      -CONFIG.road.width * 0.5 - CONFIG.road.shoulderWidth,
      CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth];
    let maximum = 0;
    for (let distance = 0; distance <= maxDistance; distance += 41) {
      this.sample(distance, sample);
      for (const offset of offsets) {
        const x = sample.position.x + sample.right.x * offset;
        const z = sample.position.z + sample.right.z * offset;
        const roadSurface = sample.position.y + (Math.abs(offset) <= CONFIG.road.width * 0.5 ? 0.02 : 0);
        maximum = Math.max(maximum, Math.abs(roadSurface - this.terrainHeight(x, z)));
      }
    }
    return maximum;
  }

  shiftOrigin(deltaZ: number): void { this.originOffsetZ += deltaZ; }
  getOriginOffsetZ(): number { return this.originOffsetZ; }

  private distanceSquared2D(position: Vector3, distance: number): number {
    const dx = position.x - this.x(distance);
    const dz = position.z - (-distance + this.originOffsetZ);
    return dx * dx + dz * dz;
  }
  private x(s: number): number { return 18 * Math.sin(s * 0.0038 + this.phases[0]) + 8 * Math.sin(s * 0.009 + this.phases[1]) + 3 * Math.sin(s * 0.017 + this.phases[2]); }
  private dx(s: number): number { return 18 * 0.0038 * Math.cos(s * 0.0038 + this.phases[0]) + 8 * 0.009 * Math.cos(s * 0.009 + this.phases[1]) + 3 * 0.017 * Math.cos(s * 0.017 + this.phases[2]); }
  private ddx(s: number): number { return -18 * 0.0038 ** 2 * Math.sin(s * 0.0038 + this.phases[0]) - 8 * 0.009 ** 2 * Math.sin(s * 0.009 + this.phases[1]) - 3 * 0.017 ** 2 * Math.sin(s * 0.017 + this.phases[2]); }
  private height(s: number): number { return 1.8 * Math.sin(s * 0.005 + this.phases[3]) + 0.8 * Math.sin(s * 0.014 + this.phases[4]); }
  private heightSlope(s: number): number { return 1.8 * 0.005 * Math.cos(s * 0.005 + this.phases[3]) + 0.8 * 0.014 * Math.cos(s * 0.014 + this.phases[4]); }
}
