import { Euler, Group, InstancedMesh, Matrix4, PointLight, Quaternion, Vector3 } from 'three';
import { CONFIG } from '../../config/gameConfig';
import type { RoadGenerator } from '../RoadGenerator';
import { LandmarkBuildContext, type LandmarkBuildSink, type RoadsideLandmarkBuilder } from './RoadsideLandmarkBuilder';
import {
  landmarkGeometries, landmarkMaterials, type LandmarkGeometryKey, type LandmarkMaterialKey
} from './RoadsideLandmarkResources';
import type {
  ActiveRoadsideLandmarkType, RoadsideLandmarkLod, RoadsideLandmarkPlacement
} from './RoadsideLandmarkTypes';
import { dinerMotelBuilder } from './landmarks/DinerMotel';
import { farmBuilder } from './landmarks/Farm';
import { gasStationBuilder } from './landmarks/GasStation';
import { restAreaBuilder } from './landmarks/RestArea';
import { scenicOverlookBuilder } from './landmarks/ScenicOverlook';
import { utilityAreaBuilder } from './landmarks/UtilityArea';

const BATCH_CAPACITY = 180;
const tempPosition = new Vector3(); const tempScale = new Vector3();
const tempQuaternion = new Quaternion(); const tempEuler = new Euler(); const tempMatrix = new Matrix4();
const BUILDERS: Readonly<Record<ActiveRoadsideLandmarkType, RoadsideLandmarkBuilder>> = {
  gas_station: gasStationBuilder, rest_area: restAreaBuilder, scenic_overlook: scenicOverlookBuilder,
  farm: farmBuilder, diner_motel: dinerMotelBuilder, utility_area: utilityAreaBuilder
};

interface LandmarkBatch { mesh: InstancedMesh; count: number }
export interface RoadsideLandmarkRenderStats {
  active: number; lights: number; drawCalls: number; type: ActiveRoadsideLandmarkType | 'none';
  landmarkId: number; variantId: number; roadDistance: number;
}

/** Chunk-owned renderer using shared geometry/material batches. No resource is created per prop. */
export class RoadsideLandmarkRenderer implements LandmarkBuildSink {
  readonly group = new Group();
  private readonly placement: RoadsideLandmarkPlacement;
  private readonly batches = new Map<string, LandmarkBatch>();
  private readonly lights = [new PointLight(), new PointLight(), new PointLight(), new PointLight()];
  private readonly lightBaseIntensity = new Float32Array(4);
  private type: ActiveRoadsideLandmarkType | 'none' = 'none';
  private lod: RoadsideLandmarkLod = 'near';
  private objectDensity = 1;
  private nightFactor = 0;
  private lightCursor = 0;

  constructor(private readonly road: RoadGenerator) {
    this.placement = road.createRoadsideLandmarkPlacement(); this.group.name = 'RoadsideLandmarkRenderer';
    for (const light of this.lights) {
      light.visible = false; light.distance = 24; light.decay = 2; light.castShadow = false; this.group.add(light);
    }
    this.group.visible = false;
  }

  update(chunkIndex: number): void {
    if (!this.road.getRoadsideLandmarkPlacement(chunkIndex, this.placement)) { this.deactivate(); return; }
    this.type = this.placement.type; this.group.position.copy(this.placement.position);
    this.group.rotation.set(0, this.placement.heading, 0); this.group.scale.set(1, 1, 1); this.group.visible = true;
    this.rebuild();
  }

  setObjectDensity(value: number): void {
    const density = Math.max(0, Math.min(3, value)); if (Math.abs(density - this.objectDensity) < .001) return;
    this.objectDensity = density; if (this.type !== 'none') this.rebuild();
  }

  setLod(distanceInChunks: number): void {
    let next = this.lod;
    if (this.lod === 'near') next = distanceInChunks > 4.2 ? 'mid' : 'near';
    else if (this.lod === 'mid') next = distanceInChunks < 3.4 ? 'near' : distanceInChunks > 9.2 ? 'far' : 'mid';
    else next = distanceInChunks < 8.3 ? 'mid' : 'far';
    const visible = distanceInChunks <= 14;
    if (next !== this.lod) { this.lod = next; if (this.type !== 'none') this.rebuild(); }
    this.group.visible = this.type !== 'none' && visible;
  }

  updateLighting(nightFactor: number): void {
    this.nightFactor = nightFactor;
    for (let index = 0; index < this.lights.length; index++) {
      const light = this.lights[index]; const active = index < this.lightCursor && this.lod === 'near' && this.group.visible;
      light.visible = active && nightFactor > .08; light.intensity = active ? this.lightBaseIntensity[index] * nightFactor * 120 : 0;
    }
  }

  keepSceneryClear(roadDistance: number, lateral: number): number {
    return this.road.adjustLandmarkScenery(roadDistance, lateral);
  }

  getCount(): number { return this.type === 'none' ? 0 : 1; }
  getStats(): RoadsideLandmarkRenderStats {
    let drawCalls = 0; for (const batch of this.batches.values()) if (batch.mesh.visible && batch.count > 0) drawCalls++;
    let lights = 0; for (const light of this.lights) if (light.visible) lights++;
    return { active: this.getCount(), lights, drawCalls, type: this.type,
      landmarkId: this.type === 'none' ? -1 : this.placement.landmarkId,
      variantId: this.type === 'none' ? -1 : this.placement.variantId,
      roadDistance: this.type === 'none' ? -1 : this.placement.roadDistance };
  }

  primitive(geometry: LandmarkGeometryKey, material: LandmarkMaterialKey,
    x: number, y: number, z: number, sx: number, sy: number, sz: number,
    rx = 0, ry = 0, rz = 0): void {
    const batch = this.getBatch(geometry, material); if (batch.count >= BATCH_CAPACITY) return;
    tempPosition.set(x, y, z); tempEuler.set(rx, ry, rz); tempQuaternion.setFromEuler(tempEuler); tempScale.set(sx, sy, sz);
    tempMatrix.compose(tempPosition, tempQuaternion, tempScale); batch.mesh.setMatrixAt(batch.count++, tempMatrix);
  }

  light(x: number, y: number, z: number, color: number, intensity = 1): void {
    if (this.lightCursor >= this.lights.length || this.lod !== 'near') return;
    const light = this.lights[this.lightCursor]; light.position.set(x, y, z); light.color.setHex(color);
    this.lightBaseIntensity[this.lightCursor] = intensity; this.lightCursor++;
  }

  dispose(): void { this.deactivate(); this.group.clear(); this.batches.clear(); }

  private rebuild(): void {
    for (const batch of this.batches.values()) { batch.count = 0; batch.mesh.count = 0; batch.mesh.visible = false; }
    this.lightCursor = 0;
    const surfaceMaterial: LandmarkMaterialKey = this.placement.surface === 'paved' ? 'asphalt' : 'gravel';
    this.primitive('box', surfaceMaterial, 0, .02, 0, this.placement.footprintWidth, .12, this.placement.footprintDepth);
    const roadEdge = CONFIG.road.width * .5 + CONFIG.road.shoulderWidth;
    const connectorLength = Math.max(1.5, Math.abs(this.placement.lateralOffset) - roadEdge - this.placement.footprintWidth * .5 + .8);
    this.primitive('box', surfaceMaterial, -this.placement.footprintWidth * .5 - connectorLength * .5 + .4,
      .025, 0, connectorLength, .13, 7.4);
    BUILDERS[this.placement.type].build(new LandmarkBuildContext(this.placement, this.lod, this.objectDensity, this));
    for (const [key, batch] of this.batches) {
      batch.mesh.count = batch.count; batch.mesh.visible = batch.count > 0; batch.mesh.instanceMatrix.needsUpdate = true;
      batch.mesh.castShadow = this.lod === 'near' && /wall|roof|corrugated|wood/.test(key);
      batch.mesh.receiveShadow = true;
      if (batch.count > 0) { batch.mesh.computeBoundingBox(); batch.mesh.computeBoundingSphere(); }
    }
    this.updateLighting(this.nightFactor);
  }

  private getBatch(geometry: LandmarkGeometryKey, material: LandmarkMaterialKey): LandmarkBatch {
    const key = `${geometry}:${material}`; const existing = this.batches.get(key); if (existing) return existing;
    const mesh = new InstancedMesh(landmarkGeometries[geometry], landmarkMaterials[material], BATCH_CAPACITY);
    mesh.name = `Landmark ${key}`; mesh.count = 0; mesh.visible = false; mesh.frustumCulled = true;
    const batch = { mesh, count: 0 }; this.batches.set(key, batch); this.group.add(mesh); return batch;
  }

  private deactivate(): void {
    this.type = 'none'; this.group.visible = false; this.lightCursor = 0;
    for (const light of this.lights) { light.visible = false; light.intensity = 0; }
    for (const batch of this.batches.values()) { batch.count = 0; batch.mesh.count = 0; batch.mesh.visible = false; }
  }
}
