import { Vector3 } from 'three';
import type { RoadGenerator, RoadSample } from './RoadGenerator';

export const START_CLOSURE_BLOCKER_Z = 86;

interface StartCollisionBox {
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
}

// These volumes match the two visible barricades and the fallen trunk. The
// final narrow box sits behind the trunk, so it can only act as a safety net
// after the visible collision has already been reached.
const START_COLLISION_BOXES: readonly StartCollisionBox[] = [
  { centerX: -3.1, centerZ: START_CLOSURE_BLOCKER_Z - 8.2, halfWidth: 2.4, halfDepth: 0.22 },
  { centerX: 3.1, centerZ: START_CLOSURE_BLOCKER_Z - 8.2, halfWidth: 2.4, halfDepth: 0.22 },
  { centerX: 0, centerZ: START_CLOSURE_BLOCKER_Z, halfWidth: 9.25, halfDepth: 0.78 },
  { centerX: 0, centerZ: START_CLOSURE_BLOCKER_Z + 1.55, halfWidth: 6.2, halfDepth: 0.18 }
];

const VEHICLE_CAPSULE_RADIUS = 1.04;
const VEHICLE_CAPSULE_OFFSETS = [-1.45, 0, 1.45] as const;

/**
 * Lightweight start-hub-only collision resolver. The car footprint is a
 * three-circle capsule, while closure props are expanded oriented boxes in
 * the start road's local coordinate frame.
 */
export class StartAreaCollisionResolver {
  private readonly startSample: RoadSample;
  private readonly roadForward = new Vector3();
  private readonly worldNormal = new Vector3();
  private previousX = 0;
  private previousZ = 0;
  private currentX = 0;
  private currentZ = 0;
  private vehicleForwardX = 0;
  private vehicleForwardZ = 0;
  private hitTime = Number.POSITIVE_INFINITY;
  private hitNormalX = 0;
  private hitNormalZ = 0;

  constructor(private readonly road: RoadGenerator) {
    this.startSample = road.createSample();
  }

  resolve(previousPosition: Vector3, position: Vector3, velocity: Vector3, heading: number): boolean {
    this.road.sample(0, this.startSample);
    this.roadForward.set(this.startSample.tangent.x, 0, this.startSample.tangent.z).normalize();
    this.toLocal(previousPosition, true);
    this.toLocal(position, false);

    // Avoid collision work everywhere except the authored closure corridor.
    if (Math.max(this.previousZ, this.currentZ) < 60 || Math.min(this.previousZ, this.currentZ) > 106
      || Math.min(Math.abs(this.previousX), Math.abs(this.currentX)) > 16) return false;

    const vehicleForwardWorldX = -Math.sin(heading);
    const vehicleForwardWorldZ = -Math.cos(heading);
    this.vehicleForwardX = vehicleForwardWorldX * this.startSample.right.x
      + vehicleForwardWorldZ * this.startSample.right.z;
    this.vehicleForwardZ = -(vehicleForwardWorldX * this.roadForward.x
      + vehicleForwardWorldZ * this.roadForward.z);

    this.hitTime = Number.POSITIVE_INFINITY;
    this.hitNormalX = 0;
    this.hitNormalZ = 0;
    for (const box of START_COLLISION_BOXES) {
      for (const offset of VEHICLE_CAPSULE_OFFSETS) this.testCapsulePoint(box, offset);
    }
    if (!Number.isFinite(this.hitTime)) return false;

    const travelX = this.currentX - this.previousX;
    const travelZ = this.currentZ - this.previousZ;
    const contactTime = Math.max(0, this.hitTime - 0.002);
    this.currentX = this.previousX + travelX * contactTime + this.hitNormalX * 0.012;
    this.currentZ = this.previousZ + travelZ * contactTime + this.hitNormalZ * 0.012;
    position.x = this.startSample.position.x + this.startSample.right.x * this.currentX
      - this.roadForward.x * this.currentZ;
    position.z = this.startSample.position.z + this.startSample.right.z * this.currentX
      - this.roadForward.z * this.currentZ;

    this.worldNormal.set(
      this.startSample.right.x * this.hitNormalX - this.roadForward.x * this.hitNormalZ,
      0,
      this.startSample.right.z * this.hitNormalX - this.roadForward.z * this.hitNormalZ
    ).normalize();
    const inwardVelocity = velocity.dot(this.worldNormal);
    if (inwardVelocity < 0) velocity.addScaledVector(this.worldNormal, -inwardVelocity * 1.04);
    return true;
  }

  private toLocal(position: Vector3, previous: boolean): void {
    const dx = position.x - this.startSample.position.x;
    const dz = position.z - this.startSample.position.z;
    const x = dx * this.startSample.right.x + dz * this.startSample.right.z;
    const z = -(dx * this.roadForward.x + dz * this.roadForward.z);
    if (previous) { this.previousX = x; this.previousZ = z; }
    else { this.currentX = x; this.currentZ = z; }
  }

  private testCapsulePoint(box: StartCollisionBox, capsuleOffset: number): void {
    const previousX = this.previousX + this.vehicleForwardX * capsuleOffset;
    const previousZ = this.previousZ + this.vehicleForwardZ * capsuleOffset;
    const currentX = this.currentX + this.vehicleForwardX * capsuleOffset;
    const currentZ = this.currentZ + this.vehicleForwardZ * capsuleOffset;
    const minX = box.centerX - box.halfWidth - VEHICLE_CAPSULE_RADIUS;
    const maxX = box.centerX + box.halfWidth + VEHICLE_CAPSULE_RADIUS;
    const minZ = box.centerZ - box.halfDepth - VEHICLE_CAPSULE_RADIUS;
    const maxZ = box.centerZ + box.halfDepth + VEHICLE_CAPSULE_RADIUS;
    const deltaX = currentX - previousX;
    const deltaZ = currentZ - previousZ;

    let nearTime = 0;
    let farTime = 1;
    let normalX = 0;
    let normalZ = 0;

    if (Math.abs(deltaX) < 1e-7) {
      if (previousX < minX || previousX > maxX) return;
    } else {
      let near = (minX - previousX) / deltaX;
      let far = (maxX - previousX) / deltaX;
      let nearNormal = -1;
      if (near > far) { [near, far] = [far, near]; nearNormal = 1; }
      if (near > nearTime) { nearTime = near; normalX = nearNormal; normalZ = 0; }
      farTime = Math.min(farTime, far);
      if (nearTime > farTime) return;
    }

    if (Math.abs(deltaZ) < 1e-7) {
      if (previousZ < minZ || previousZ > maxZ) return;
    } else {
      let near = (minZ - previousZ) / deltaZ;
      let far = (maxZ - previousZ) / deltaZ;
      let nearNormal = -1;
      if (near > far) { [near, far] = [far, near]; nearNormal = 1; }
      if (near > nearTime) { nearTime = near; normalX = 0; normalZ = nearNormal; }
      farTime = Math.min(farTime, far);
      if (nearTime > farTime) return;
    }

    if (nearTime < 0 || nearTime > 1 || farTime < 0) return;
    if (normalX * deltaX + normalZ * deltaZ >= -1e-7) return;
    if (nearTime < this.hitTime) {
      this.hitTime = nearTime;
      this.hitNormalX = normalX;
      this.hitNormalZ = normalZ;
    }
  }
}
