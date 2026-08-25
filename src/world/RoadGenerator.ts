import { Vector3 } from 'three';
import { CONFIG } from '../config/gameConfig';
import { hash01 } from './SeededRandom';
import { WorldRegionDirector, type WorldRegionSample } from './WorldRegionDirector';
import { FieldParcelSystem } from './FieldParcelSystem';
import { RoadsideLandmarkDirector } from './roadside/RoadsideLandmarkDirector';
import type { RoadsideLandmarkPlacement, RoadsideLandmarkScheduleEntry } from './roadside/RoadsideLandmarkTypes';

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

export interface GroundSurface {
  height: number;
  paved: boolean;
}

export class RoadGenerator {
  readonly regions: WorldRegionDirector;
  readonly fieldParcels: FieldParcelSystem;
  readonly landmarks: RoadsideLandmarkDirector;
  private readonly phases: number[];
  private readonly regionSample: WorldRegionSample;
  private readonly featureSample: RoadSample;
  private readonly landmarkPlacement: RoadsideLandmarkPlacement;
  private readonly nearbyLandmarks: RoadsideLandmarkScheduleEntry[] = [];
  private originOffsetZ = 0;

  constructor(readonly seed: number = CONFIG.seed) {
    this.regions = new WorldRegionDirector(seed);
    this.fieldParcels = new FieldParcelSystem(seed);
    this.landmarks = new RoadsideLandmarkDirector(seed, this.regions);
    this.phases = [0, 1, 2, 3, 4].map((i) => hash01(seed, i) * Math.PI * 2);
    this.regionSample = this.regions.sample(0);
    this.featureSample = this.createSample();
    this.landmarkPlacement = this.createRoadsideLandmarkPlacement();
  }

  createSample(): RoadSample {
    return { position: new Vector3(), tangent: new Vector3(), right: new Vector3(), normal: new Vector3(), heading: 0, curvature: 0 };
  }

  createProjection(): RoadProjection {
    return { ...this.createSample(), roadDistance: 0, chunkIndex: 0, lateralOffset: 0 };
  }

  createRoadsideLandmarkPlacement(): RoadsideLandmarkPlacement {
    return { type: 'gas_station', landmarkId: 0, variantId: 0, position: new Vector3(), roadDistance: 0,
      lateralOffset: 0, heading: 0, side: 1, regionType: 'forest', footprintWidth: 1, footprintDepth: 1,
      entranceDistance: 0, surface: 'paved' };
  }

  getRoadsideLandmarkPlacement(chunkIndex: number, target: RoadsideLandmarkPlacement): boolean {
    const entry = this.landmarks.getForChunk(chunkIndex);
    if (!entry) return false;
    this.resolveLandmarkPlacement(entry, target); return true;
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
    let result = this.naturalTerrainHeight(x, renderZ);
    result = this.flattenStartArea(x, renderZ, result);
    const s = Math.max(0, this.originOffsetZ - renderZ);
    this.landmarks.findNearby(s, 100, this.nearbyLandmarks);
    for (const entry of this.nearbyLandmarks) {
      this.resolveLandmarkPlacement(entry, this.landmarkPlacement);
      const signedDistance = this.roadsideShapeDistance(x, renderZ, this.landmarkPlacement);
      if (signedDistance >= 8) continue;
      const weight = signedDistance <= 0 ? 1 : this.smoothstep(1 - signedDistance / 8);
      result += (this.landmarkPlacement.position.y - result) * weight;
    }
    return result;
  }

  getDrivingSurface(x: number, renderZ: number, target: GroundSurface): GroundSurface {
    target.height = this.terrainHeight(x, renderZ);
    target.paved = false;
    if (this.startAreaPavedShapeDistance(x, renderZ) <= 0) {
      target.height = this.sample(0, this.featureSample).position.y + 0.04;
      target.paved = true;
      return target;
    }
    const s = Math.max(0, this.originOffsetZ - renderZ);
    const region = this.regions.sample(s, this.regionSample);
    if (region.type === 'river_bridge' && s >= region.bridgeStart && s <= region.bridgeEnd) {
      const road = this.sample(s, this.featureSample);
      const lateral = (x - road.position.x) * road.right.x + (renderZ - road.position.z) * road.right.z;
      if (Math.abs(lateral) <= CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth) {
        target.height = road.position.y + 0.02;
        target.paved = true;
        return target;
      }
    }
    this.landmarks.findNearby(s, 100, this.nearbyLandmarks);
    for (const entry of this.nearbyLandmarks) {
      this.resolveLandmarkPlacement(entry, this.landmarkPlacement);
      if (this.roadsideShapeDistance(x, renderZ, this.landmarkPlacement) <= 0) {
        target.height = this.landmarkPlacement.position.y + 0.08;
        target.paved = true;
        return target;
      }
    }
    return target;
  }

  getWaterLevel(roadDistance: number): number {
    const region = this.regions.sample(roadDistance, this.regionSample);
    return region.type === 'coast' ? -5.8 : -6.5;
  }

  getRiverWaterHalfWidth(roadDistance: number): number {
    const region = this.regions.sample(roadDistance, this.regionSample);
    if (region.type !== 'river_bridge') return 0;
    const strength = region.blend * this.bridgeValleyInfluence(roadDistance, region);
    return 180 + strength * 470;
  }

  adjustSceneryLateral(roadDistance: number, lateral: number): number {
    const region = this.regions.sample(roadDistance, this.regionSample);
    let adjusted = lateral;
    if (roadDistance < 190) {
      const hubInfluence = 1 - this.smoothstep((roadDistance - 78) / 112);
      const clearance = 12 + hubInfluence * 49;
      const side = adjusted < 0 ? -1 : 1;
      adjusted = side * Math.max(Math.abs(adjusted), clearance);
    }
    if (region.type === 'coast' && region.blend > 0.15 && Math.sign(lateral) === region.waterSide) {
      adjusted = -region.waterSide * Math.max(10, Math.abs(lateral));
    }
    if (region.type === 'river_bridge') {
      const strength = region.blend * this.bridgeValleyInfluence(roadDistance, region);
      if (strength > 0.04) {
        const side = adjusted < 0 ? -1 : 1;
        const exclusionDistance = 170 + strength * 550;
        adjusted = side * Math.max(Math.abs(adjusted), exclusionDistance);
      }
    }
    return this.adjustLandmarkScenery(roadDistance, adjusted);
  }

  adjustLandmarkScenery(roadDistance: number, lateral: number): number {
    this.landmarks.findNearby(roadDistance, 80, this.nearbyLandmarks);
    let adjusted = lateral;
    for (const entry of this.nearbyLandmarks) {
      if (Math.sign(adjusted) !== entry.side || Math.abs(roadDistance - entry.roadDistance) > entry.footprintDepth * .5 + 12) continue;
      const center = this.getLandmarkLateralOffset(entry);
      const edge = Math.abs(center) + entry.footprintWidth * .5 + 10;
      if (Math.abs(adjusted) < edge) adjusted = entry.side * edge;
    }
    return adjusted;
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

  runRoadsideSurfaceProbe(maxDistance = 150_000): boolean {
    const placement = this.createRoadsideLandmarkPlacement();
    const surface: GroundSurface = { height: 0, paved: false };
    const sample = this.createSample();
    const point = new Vector3();
    let found = 0;
    for (const entry of this.landmarks.getSchedule(maxDistance)) {
      this.resolveLandmarkPlacement(entry, placement);
      found++;
      this.getDrivingSurface(placement.position.x, placement.position.z, surface);
      if (!surface.paved || Math.abs(surface.height - (placement.position.y + 0.08)) > 0.01) return false;
      this.sample(placement.roadDistance, sample);
      const halfWidth = placement.footprintWidth * .5;
      point.copy(placement.position).addScaledVector(sample.right, placement.side * (-halfWidth - 0.35));
      this.getDrivingSurface(point.x, point.z, surface);
      if (!surface.paved) return false;
    }
    return found >= 8;
  }

  runBridgeSurfaceProbe(): boolean {
    const bridge = this.regions.nextSpecial(0, 'river_bridge');
    const surface: GroundSurface = { height: 0, paved: false };
    const sample = this.createSample();
    for (let s = bridge.bridgeStart + 2; s < bridge.bridgeEnd; s += 83) {
      this.sample(s, sample);
      this.getDrivingSurface(sample.position.x, sample.position.z, surface);
      if (!surface.paved || Math.abs(surface.height - (sample.position.y + 0.02)) > 0.02) return false;
      if (sample.position.y - this.terrainHeight(sample.position.x, sample.position.z) < 5) return false;
    }
    return Math.abs((bridge.bridgeEnd - bridge.bridgeStart) - 1008) < 0.01;
  }

  runRiverCorridorProbe(): boolean {
    const region = this.regions.nextSpecial(0, 'river_bridge');
    const sample = this.createSample();
    const checkpoints = [region.bridgeStart + 36, (region.bridgeStart + region.bridgeEnd) * 0.5, region.bridgeEnd - 36];
    for (const distance of checkpoints) {
      if (this.getRiverWaterHalfWidth(distance) < 640) return false;
      if (Math.abs(this.adjustSceneryLateral(distance, 25)) < 700 ||
        Math.abs(this.adjustSceneryLateral(distance, -25)) < 700) return false;
      this.sample(distance, sample);
      for (const side of [-1, 1]) {
        const x = sample.position.x + sample.right.x * side * 500;
        const z = sample.position.z + sample.right.z * side * 500;
        if (this.terrainHeight(x, z) > this.getWaterLevel(distance) - 0.5) return false;
      }
    }
    return true;
  }

  runRegionContinuityProbe(maxDistance = 1_000_000): boolean {
    const sampleA = this.createSample();
    const sampleB = this.createSample();
    const schedule = this.regions.getSchedule(maxDistance);
    for (const region of schedule) {
      const checkpoints = [region.startDistance, region.startDistance + region.transitionDistance,
        region.endDistance - region.transitionDistance, region.endDistance];
      if (region.type === 'river_bridge') checkpoints.push(region.bridgeStart, region.bridgeEnd);
      for (const checkpoint of checkpoints) {
        for (let offset = -12; offset < 12; offset += 2) {
          this.sample(Math.max(0, checkpoint + offset), sampleA);
          this.sample(Math.max(0, checkpoint + offset + 2), sampleB);
          if (sampleA.position.distanceTo(sampleB.position) > 2.2 || sampleA.tangent.dot(sampleB.tangent) < 0.992 ||
            Math.abs(sampleA.curvature) > 0.0045) return false;
        }
      }
    }
    return true;
  }

  shiftOrigin(deltaZ: number): void { this.originOffsetZ += deltaZ; }
  getOriginOffsetZ(): number { return this.originOffsetZ; }

  private naturalTerrainHeight(x: number, renderZ: number): number {
    const s = Math.max(0, this.originOffsetZ - renderZ);
    const roadX = this.x(s);
    const base = this.height(s);
    const distance = Math.abs(x - roadX);
    const groundedRoadEdge = CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth;
    const blend = Math.min(1, Math.max(0, (distance - groundedRoadEdge) / 18));
    const logicalZ = renderZ - this.originOffsetZ;
    const forestHills = 4.2 * Math.sin(x * 0.031 + logicalZ * 0.012 + this.phases[3])
      + 2.4 * Math.sin(x * 0.073 - logicalZ * 0.019 + this.phases[4]);
    const region = this.regions.sample(s, this.regionSample);
    const fieldsHills = 1.35 * Math.sin(x * 0.014 + logicalZ * 0.004 + this.phases[3])
      + 0.55 * Math.sin(x * 0.035 - logicalZ * 0.007 + this.phases[4]);
    const hills = region.type === 'fields'
      ? forestHills + (fieldsHills - forestHills) * region.blend
      : forestHills;
    let terrain = base - 0.02 + hills * blend;
    if (region.type === 'coast') {
      const signedWaterDistance = (x - roadX) * region.waterSide;
      const shore = this.smoothstep((signedWaterDistance - 18) / 68);
      const coastLand = base - 0.02 + forestHills * blend * (1 - shore * 0.72);
      const seaFloor = this.getWaterLevel(s) - 4.5 - 1.2 * Math.sin(x * 0.018 + logicalZ * 0.006);
      const coastTerrain = coastLand + (seaFloor - coastLand) * shore;
      terrain += (coastTerrain - terrain) * region.blend;
    }
    if (region.type === 'river_bridge') {
      const valleyInfluence = this.bridgeValleyInfluence(s, region) * region.blend;
      const lateral = Math.abs(x - roadX);
      const waterHalfWidth = 180 + valleyInfluence * 470;
      const bankStart = waterHalfWidth * 0.78;
      const bank = this.smoothstep((lateral - bankStart) / 275);
      const valleyFloor = this.getWaterLevel(s) - 3.8 + Math.sin(x * 0.024 + logicalZ * 0.005) * 0.7;
      const valleyTerrain = valleyFloor + (base + forestHills * blend - valleyFloor) * bank;
      terrain += (valleyTerrain - terrain) * valleyInfluence;
    }
    return terrain;
  }

  private flattenStartArea(x: number, renderZ: number, naturalHeight: number): number {
    const distance = this.startAreaTerrainShapeDistance(x, renderZ);
    if (distance >= 10) return naturalHeight;
    const targetHeight = this.sample(0, this.featureSample).position.y - 0.02;
    const weight = distance <= 0 ? 1 : this.smoothstep(1 - distance / 10);
    return naturalHeight + (targetHeight - naturalHeight) * weight;
  }

  private startAreaTerrainShapeDistance(x: number, renderZ: number): number {
    const sample = this.sample(0, this.featureSample);
    const forwardX = sample.tangent.x / Math.hypot(sample.tangent.x, sample.tangent.z);
    const forwardZ = sample.tangent.z / Math.hypot(sample.tangent.x, sample.tangent.z);
    const dx = x - sample.position.x;
    const dz = renderZ - sample.position.z;
    const localX = dx * sample.right.x + dz * sample.right.z;
    const localZ = -(dx * forwardX + dz * forwardZ);
    return Math.min(
      this.rectangleDistance(localX, localZ - 380, 7.1, 380),
      this.rectangleDistance(localX + 20.8, localZ + 12, 13.5, 15),
      this.rectangleDistance(localX - 27.3, localZ + 10, 20.5, 18)
    );
  }

  private startAreaPavedShapeDistance(x: number, renderZ: number): number {
    const sample = this.sample(0, this.featureSample);
    const horizontalLength = Math.hypot(sample.tangent.x, sample.tangent.z);
    const forwardX = sample.tangent.x / horizontalLength;
    const forwardZ = sample.tangent.z / horizontalLength;
    const dx = x - sample.position.x;
    const dz = renderZ - sample.position.z;
    const localX = dx * sample.right.x + dz * sample.right.z;
    const localZ = -(dx * forwardX + dz * forwardZ);
    return Math.min(
      this.rectangleDistance(localX, localZ - 380, 6.9, 380),
      this.rectangleDistance(localX + 20.8, localZ + 12, 11.5, 12),
      this.rectangleDistance(localX - 27.3, localZ + 10, 18, 15),
      this.rectangleDistance(localX + 13.9, localZ + 12, 7.1, 4.2),
      this.rectangleDistance(localX - 17.1, localZ + 10, 10.5, 4.2)
    );
  }

  private roadsideShapeDistance(x: number, renderZ: number, placement: RoadsideLandmarkPlacement): number {
    const sample = this.sample(placement.roadDistance, this.featureSample);
    const horizontalLength = Math.hypot(sample.tangent.x, sample.tangent.z);
    const forwardX = sample.tangent.x / horizontalLength;
    const forwardZ = sample.tangent.z / horizontalLength;
    const dx = x - placement.position.x;
    const dz = renderZ - placement.position.z;
    const localX = (dx * sample.right.x + dz * sample.right.z) * placement.side;
    const localZ = dx * forwardX + dz * forwardZ;
    const halfWidth = placement.footprintWidth * .5;
    const halfDepth = placement.footprintDepth * .5;
    const roadEdge = -Math.abs(placement.lateralOffset) + CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth;
    const connectorCenter = (roadEdge - halfWidth) * 0.5;
    const connectorHalfWidth = Math.abs(roadEdge + halfWidth) * 0.5 + 0.5;
    return Math.min(
      this.rectangleDistance(localX, localZ, halfWidth, halfDepth),
      this.rectangleDistance(localX - connectorCenter, localZ, connectorHalfWidth, 4.2)
    );
  }

  private resolveLandmarkPlacement(entry: RoadsideLandmarkScheduleEntry, target: RoadsideLandmarkPlacement): void {
    Object.assign(target, entry);
    target.lateralOffset = this.getLandmarkLateralOffset(entry);
    const sample = this.sample(entry.roadDistance, this.featureSample);
    target.position.copy(sample.position).addScaledVector(sample.right, target.lateralOffset);
    target.position.y = sample.position.y - .02;
    target.heading = sample.heading + (entry.side < 0 ? Math.PI : 0);
  }

  private getLandmarkLateralOffset(entry: RoadsideLandmarkScheduleEntry): number {
    const roadEdge = CONFIG.road.width * .5 + CONFIG.road.shoulderWidth;
    const extra = entry.type === 'farm' ? 22 + hash01(this.seed + 977, entry.landmarkId, 0) * 32
      : entry.type === 'scenic_overlook' ? 1.4 : 2.4;
    return entry.side * (roadEdge + entry.footprintWidth * .5 + extra);
  }

  private rectangleDistance(x: number, z: number, halfWidth: number, halfDepth: number): number {
    const dx = Math.abs(x) - halfWidth;
    const dz = Math.abs(z) - halfDepth;
    return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
  }

  private smoothstep(value: number): number {
    const clamped = Math.min(1, Math.max(0, value));
    return clamped * clamped * (3 - 2 * clamped);
  }

  private distanceSquared2D(position: Vector3, distance: number): number {
    const dx = position.x - this.x(distance);
    const dz = position.z - (-distance + this.originOffsetZ);
    return dx * dx + dz * dz;
  }
  private x(s: number): number {
    const forest = this.forestX(s);
    const region = this.regions.sample(s, this.regionSample);
    if (region.type === 'fields') {
      const fields = 25 * Math.sin(s * 0.00165 + this.phases[0]) + 4 * Math.sin(s * 0.0042 + this.phases[1]);
      return forest + (fields - forest) * region.blend;
    }
    if (region.type === 'coast') {
      const coast = forest + 20 * Math.sin(s * 0.00225 + this.phases[1]) + 6 * Math.sin(s * 0.0044 + this.phases[2]);
      return forest + (coast - forest) * region.blend;
    }
    if (region.type === 'river_bridge') {
      const center = (region.bridgeStart + region.bridgeEnd) * 0.5;
      const slope = Math.max(-0.018, Math.min(0.018, this.forestDx(center) * 0.12));
      const bridgeLine = this.forestX(center) + slope * (s - center);
      return forest + (bridgeLine - forest) * region.blend;
    }
    return forest;
  }
  private dx(s: number): number { return (this.x(s + 0.5) - this.x(Math.max(0, s - 0.5))) / (s > 0.5 ? 1 : 0.5); }
  private ddx(s: number): number { return (this.dx(s + 1) - this.dx(Math.max(0, s - 1))) / (s > 1 ? 2 : 1); }
  private height(s: number): number {
    const forest = this.forestHeight(s);
    const region = this.regions.sample(s, this.regionSample);
    if (region.type === 'fields') {
      const fields = 1.15 * Math.sin(s * 0.0021 + this.phases[3]) + 0.38 * Math.sin(s * 0.006 + this.phases[4]);
      return forest + (fields - forest) * region.blend;
    }
    if (region.type === 'coast') {
      const coast = 2.8 + 2.6 * Math.sin(s * 0.00155 + this.phases[3]) + 0.85 * Math.sin(s * 0.0038 + this.phases[4]);
      return forest + (coast - forest) * region.blend;
    }
    if (region.type === 'river_bridge') {
      const bridgeHeight = 6.6 + 0.18 * Math.sin(s * 0.0012 + this.phases[4]);
      return forest + (bridgeHeight - forest) * region.blend;
    }
    return forest;
  }
  private heightSlope(s: number): number { return (this.height(s + 0.5) - this.height(Math.max(0, s - 0.5))) / (s > 0.5 ? 1 : 0.5); }
  private forestX(s: number): number {
    return 18 * Math.sin(s * 0.0038 + this.phases[0]) + 8 * Math.sin(s * 0.009 + this.phases[1])
      + 3 * Math.sin(s * 0.017 + this.phases[2]);
  }
  private forestDx(s: number): number {
    return 18 * 0.0038 * Math.cos(s * 0.0038 + this.phases[0])
      + 8 * 0.009 * Math.cos(s * 0.009 + this.phases[1])
      + 3 * 0.017 * Math.cos(s * 0.017 + this.phases[2]);
  }
  private forestHeight(s: number): number {
    return 1.8 * Math.sin(s * 0.005 + this.phases[3]) + 0.8 * Math.sin(s * 0.014 + this.phases[4]);
  }
  private bridgeValleyInfluence(s: number, region: WorldRegionSample): number {
    if (region.bridgeStart < 0) return 0;
    return this.smoothstep((s - (region.bridgeStart - 1_200)) / 1_200)
      * this.smoothstep(((region.bridgeEnd + 1_200) - s) / 1_200);
  }
}
