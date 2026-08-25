import {
  Euler, Group, InstancedMesh, Matrix4, Mesh, PointLight, Quaternion, Vector3
} from 'three';
import { CONFIG } from '../config/gameConfig';
import type { RoadGenerator } from './RoadGenerator';
import { proceduralVegetationFactory } from './ProceduralVegetationFactory';
import { materials } from './WorldMaterials';
import { LandmarkBuildContext, type LandmarkBuildSink } from './roadside/RoadsideLandmarkBuilder';
import {
  landmarkGeometries, landmarkMaterials, type LandmarkGeometryKey, type LandmarkMaterialKey
} from './roadside/RoadsideLandmarkResources';
import type { RoadsideLandmarkPlacement } from './roadside/RoadsideLandmarkTypes';
import { dinerMotelBuilder } from './roadside/landmarks/DinerMotel';
import { gasStationBuilder } from './roadside/landmarks/GasStation';

const BATCH_CAPACITY = 160;
const tempPosition = new Vector3();
const tempScale = new Vector3();
const tempEuler = new Euler();
const tempQuaternion = new Quaternion();
const tempMatrix = new Matrix4();
const up = new Vector3(0, 1, 0);

interface StaticBatch { mesh: InstancedMesh; count: number }

/** Small fixed renderer that reuses the streamed landmark geometry/material library. */
class StartHubBatch implements LandmarkBuildSink {
  readonly group = new Group();
  private readonly batches = new Map<string, StaticBatch>();
  private readonly lights: PointLight[] = [];
  private readonly lightBaseIntensity = new Float32Array(4);
  private lightCursor = 0;

  constructor(name: string, lightBudget = 0) {
    this.group.name = name;
    for (let index = 0; index < Math.min(4, lightBudget); index++) {
      const light = new PointLight(0xffd891, 0, 24, 2);
      light.visible = false;
      light.castShadow = false;
      this.lights.push(light);
      this.group.add(light);
    }
  }

  primitive(geometry: LandmarkGeometryKey, material: LandmarkMaterialKey,
    x: number, y: number, z: number, sx: number, sy: number, sz: number,
    rx = 0, ry = 0, rz = 0): void {
    const batch = this.getBatch(geometry, material);
    if (batch.count >= BATCH_CAPACITY) return;
    tempPosition.set(x, y, z);
    tempEuler.set(rx, ry, rz);
    tempQuaternion.setFromEuler(tempEuler);
    tempScale.set(sx, sy, sz);
    tempMatrix.compose(tempPosition, tempQuaternion, tempScale);
    batch.mesh.setMatrixAt(batch.count++, tempMatrix);
  }

  light(x: number, y: number, z: number, color: number, intensity = 1): void {
    if (this.lightCursor >= this.lights.length) return;
    const light = this.lights[this.lightCursor];
    light.position.set(x, y, z);
    light.color.setHex(color);
    this.lightBaseIntensity[this.lightCursor] = intensity;
    this.lightCursor++;
  }

  finish(): void {
    for (const [key, batch] of this.batches) {
      batch.mesh.count = batch.count;
      batch.mesh.visible = batch.count > 0;
      batch.mesh.instanceMatrix.needsUpdate = true;
      batch.mesh.castShadow = /wall|roof|corrugated|wood/.test(key);
      batch.mesh.receiveShadow = true;
      if (batch.count > 0) {
        batch.mesh.computeBoundingBox();
        batch.mesh.computeBoundingSphere();
      }
    }
  }

  updateLighting(nightFactor: number): void {
    for (let index = 0; index < this.lights.length; index++) {
      const active = index < this.lightCursor && nightFactor > 0.08;
      this.lights[index].visible = active;
      this.lights[index].intensity = active ? this.lightBaseIntensity[index] * nightFactor * 105 : 0;
    }
  }

  private getBatch(geometry: LandmarkGeometryKey, material: LandmarkMaterialKey): StaticBatch {
    const key = `${geometry}:${material}`;
    const existing = this.batches.get(key);
    if (existing) return existing;
    const mesh = new InstancedMesh(landmarkGeometries[geometry], landmarkMaterials[material], BATCH_CAPACITY);
    mesh.name = `StartHub ${key}`;
    mesh.count = 0;
    const batch = { mesh, count: 0 };
    this.batches.set(key, batch);
    this.group.add(mesh);
    return batch;
  }
}

/** Authored, lightweight roadside hub around logical road distance zero. */
export class StartArea {
  readonly group = new Group();
  private readonly batches: StartHubBatch[] = [];

  constructor(road: RoadGenerator) {
    const sample = road.sample(0);
    this.group.position.copy(sample.position);
    this.group.rotation.y = sample.heading;
    this.group.name = 'Start roadside hub';

    this.buildGroundAndBackRoad();
    this.buildGasStation();
    this.buildMotel();
    this.buildTreeLines();
  }

  shiftOrigin(deltaZ: number): void { this.group.position.z += deltaZ; }

  updateLighting(nightFactor: number, roadDistance: number): void {
    const localNightFactor = roadDistance < 420 ? nightFactor : 0;
    for (const batch of this.batches) batch.updateLighting(localNightFactor);
  }

  private buildGroundAndBackRoad(): void {
    const ground = new Mesh(landmarkGeometries.box, materials.grass);
    ground.name = 'Start hub terrain continuation';
    ground.position.set(0, -0.19, 380);
    ground.scale.set(720, 0.3, 840);
    ground.receiveShadow = true;
    this.group.add(ground);

    const decor = new StartHubBatch('Start hub road and props');
    const roadLength = 760;
    const roadCenter = 380;
    const halfRoad = CONFIG.road.width * 0.5;
    const shoulder = CONFIG.road.shoulderWidth;
    decor.primitive('box', 'asphalt', 0, -0.015, roadCenter, CONFIG.road.width, 0.12, roadLength);
    decor.primitive('box', 'gravel', -halfRoad - shoulder * 0.5, -0.04, roadCenter,
      shoulder, 0.1, roadLength);
    decor.primitive('box', 'gravel', halfRoad + shoulder * 0.5, -0.04, roadCenter,
      shoulder, 0.1, roadLength);
    decor.primitive('box', 'cream', -halfRoad + 0.2, 0.055, roadCenter, 0.11, 0.025, roadLength);
    decor.primitive('box', 'cream', halfRoad - 0.2, 0.055, roadCenter, 0.11, 0.025, roadLength);
    for (let z = 6; z < 750; z += 12) decor.primitive('box', 'cream', 0, 0.06, z, 0.16, 0.028, 3.3);

    // The old highway visibly continues behind a physical-looking closure.
    const blockerZ = 86;
    decor.primitive('cylinder', 'wood', 0, 1.0, blockerZ, 1.45, 18.5, 1.45, 0, 0, Math.PI / 2);
    decor.primitive('cylinder', 'wood', -4.8, 2.0, blockerZ - 0.7, 0.52, 6.4, 0.52, 0, 0, -0.84);
    decor.primitive('cylinder', 'wood', 4.1, 1.75, blockerZ + 0.9, 0.44, 5.6, 0.44, 0, 0, 0.92);
    for (const x of [-3.1, 3.1]) {
      decor.primitive('box', 'corrugated', x, 0.72, blockerZ - 8.2, 4.8, 1.05, 0.22);
      decor.primitive('box', 'cream', x, 0.75, blockerZ - 8.34, 3.7, 0.13, 0.03);
    }
    for (const x of [-5.0, -1.7, 1.7, 5.0]) {
      decor.primitive('cone', 'sign', x, 0.42, blockerZ - 11.2, 0.62, 0.84, 0.62);
    }
    decor.primitive('cylinder', 'fence', 0, 1.65, blockerZ - 14.4, 0.14, 3.3, 0.14);
    decor.primitive('box', 'sign', 0, 2.75, blockerZ - 14.4, 3.8, 1.3, 0.18);

    // Sparse old-highway furniture supplies scale without creating a town.
    for (let z = 28; z <= 540; z += 64) {
      decor.primitive('cylinder', 'wood', -39, 3.8, z, 0.34, 7.6, 0.34);
      decor.primitive('box', 'wood', -39, 7.15, z, 4.6, 0.18, 0.2);
      decor.primitive('cylinder', 'dark', -40.8, 6.75, z, 0.13, 0.55, 0.13);
      decor.primitive('cylinder', 'dark', -37.2, 6.75, z, 0.13, 0.55, 0.13);
    }
    for (let z = 112; z <= 600; z += 42) {
      decor.primitive('box', 'fence', 47, 0.65, z, 0.12, 1.3, 0.12);
      decor.primitive('box', 'fence', 47, 0.72, z, 0.1, 0.1, 42);
    }
    decor.finish();
    this.batches.push(decor);
    this.group.add(decor.group);
  }

  private buildGasStation(): void {
    const placement = this.createPlacement('gas_station', -1, 23, 24, 12, 2, 7_310_001);
    const batch = new StartHubBatch('Start hub gas station', 2);
    this.addLandmarkSurface(batch, placement);
    gasStationBuilder.build(new LandmarkBuildContext(placement, 'near', 0.72, batch));
    batch.finish();
    batch.group.position.set(placement.lateralOffset, -0.02, -placement.roadDistance);
    batch.group.rotation.y = Math.PI;
    this.batches.push(batch);
    this.group.add(batch.group);
  }

  private buildMotel(): void {
    const placement = this.createPlacement('diner_motel', 1, 36, 30, 10, 2, 7_310_002);
    const batch = new StartHubBatch('Start hub motel', 2);
    this.addLandmarkSurface(batch, placement);
    dinerMotelBuilder.build(new LandmarkBuildContext(placement, 'near', 0.62, batch));
    batch.finish();
    batch.group.position.set(placement.lateralOffset, -0.02, -placement.roadDistance);
    this.batches.push(batch);
    this.group.add(batch.group);
  }

  private buildTreeLines(): void {
    const variants = [proceduralVegetationFactory.catalog.trees[0].mid,
      proceduralVegetationFactory.catalog.trees[4].mid];
    const positions: [number, number, number, number][] = [];
    for (let z = 42, index = 0; z <= 660; z += 44, index++) {
      positions.push([-61 - (index % 3) * 5, z, 9.5 + (index % 4) * 1.1, index * 0.71]);
      positions.push([64 + (index % 2) * 7, z + 18, 10.2 + (index % 3), index * 0.83 + 1.2]);
    }
    for (let variantIndex = 0; variantIndex < variants.length; variantIndex++) {
      const instances = positions.filter((_, index) => index % variants.length === variantIndex);
      const variant = variants[variantIndex];
      const mesh = new InstancedMesh(variant.geometry, variant.material, instances.length);
      mesh.name = `Start hub tree line ${variant.id}`;
      instances.forEach(([x, z, height, yaw], index) => {
        tempPosition.set(x, -0.04, z);
        tempQuaternion.setFromAxisAngle(up, yaw);
        tempScale.set(height * 0.92, height, height * 0.92);
        tempMatrix.compose(tempPosition, tempQuaternion, tempScale);
        mesh.setMatrixAt(index, tempMatrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
  }

  private createPlacement(type: 'gas_station' | 'diner_motel', side: -1 | 1,
    footprintWidth: number, footprintDepth: number, roadDistance: number,
    variantId: number, landmarkId: number): RoadsideLandmarkPlacement {
    const roadEdge = CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth;
    const lateralOffset = side * (roadEdge + footprintWidth * 0.5 + 2.4);
    return {
      type, landmarkId, variantId, position: new Vector3(), roadDistance,
      lateralOffset, heading: side < 0 ? Math.PI : 0, side, regionType: 'forest',
      footprintWidth, footprintDepth, entranceDistance: roadDistance, surface: 'paved'
    };
  }

  private addLandmarkSurface(batch: StartHubBatch, placement: RoadsideLandmarkPlacement): void {
    batch.primitive('box', 'asphalt', 0, 0.02, 0, placement.footprintWidth, 0.12, placement.footprintDepth);
    const roadEdge = CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth;
    const connectorLength = Math.max(1.5,
      Math.abs(placement.lateralOffset) - roadEdge - placement.footprintWidth * 0.5 + 0.8);
    batch.primitive('box', 'asphalt', -placement.footprintWidth * 0.5 - connectorLength * 0.5 + 0.4,
      0.025, 0, connectorLength, 0.13, 7.4);
  }
}
