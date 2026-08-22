import { Color, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { CONFIG, type GraphicsProfile } from '../config/gameConfig';
import { hash01 } from './SeededRandom';
import type { RoadGenerator, RoadSample } from './RoadGenerator';
import type { RoadsideLandmarkRenderer } from './roadside/RoadsideLandmarkRenderer';
import type { GroundLodVariant, ProceduralVegetationFactory, TreeLodVariant, VegetationGeometry } from './ProceduralVegetationFactory';
import type { GraphicsSettings } from '../config/GraphicsSettings';
import type { FieldParcelSample } from './FieldParcelSystem';

interface InstanceSource {
  matrices: Float32Array; colors: Float32Array; positions: Float32Array; lodStates: Uint8Array;
}
interface TreeBatch extends InstanceSource {
  variant: TreeLodVariant; near: InstancedMesh; mid: InstancedMesh; far: InstancedMesh;
  count: number; nearCount: number; midCount: number; farCount: number;
}
interface GroundBatch extends InstanceSource {
  variant: GroundLodVariant; near: InstancedMesh; mid: InstancedMesh;
  count: number; nearCount: number; midCount: number;
}
export interface VegetationRenderStats {
  total: number; treesNear: number; treesMid: number; treesFar: number;
  shrubs: number; grass: number; ferns: number; dead: number;
}

const matrix = new Matrix4();
const position = new Vector3();
const scale = new Vector3();
const rotation = new Quaternion();
const euler = new Euler();
const tint = new Color();

/** Fixed deterministic instance buffers for one pooled world chunk. */
export class VegetationChunkRenderer {
  readonly group = new Group();
  private readonly trees: TreeBatch[];
  private readonly shrubs: GroundBatch[];
  private readonly ferns: GroundBatch[];
  private readonly grass: GroundBatch[];
  private readonly wheat: GroundBatch[];
  private readonly dead: GroundBatch[];
  private readonly sample: RoadSample;
  private readonly fieldSample: FieldParcelSample;
  private readonly logicalPositions: number[] = [];
  private vegetationScale = 1;
  private treeScale = 1;
  private bushScale = 1;
  private grassScale = 1;
  private vegetationDistance = 500;
  private treeNearDistance = 95;
  private treeMidDistance = 260;
  private bushDistance = 200;
  private grassDistance = 65;
  private shadowDistance = 70;
  private shadows = true;
  private quality: GraphicsProfile['quality'] = 'high';
  private index = 0;
  private logicalCount = 0;
  private lodDirty = true;

  constructor(private readonly road: RoadGenerator, private readonly roadsideFeature: RoadsideLandmarkRenderer,
    factory: ProceduralVegetationFactory) {
    this.sample = road.sample(0);
    this.fieldSample = road.fieldParcels.createSample();
    const catalog = factory.catalog;
    const treeCapacity = (CONFIG.world.treeDensity + CONFIG.world.forestWallDensity) * 3;
    this.trees = catalog.trees.map((variant) => this.createTreeBatch(variant, treeCapacity));
    this.shrubs = catalog.shrubs.map((variant) => this.createGroundBatch(variant, CONFIG.world.bushDensity * 3));
    this.ferns = catalog.ferns.map((variant) => this.createGroundBatch(variant, CONFIG.world.fernDensity * 3));
    this.grass = catalog.grass.map((variant) => this.createGroundBatch(variant, CONFIG.world.grassDensity * 3));
    this.wheat = catalog.wheat.map((variant) => this.createGroundBatch(variant, CONFIG.world.grassDensity * 2));
    this.dead = catalog.dead.map((variant) => this.createGroundBatch(variant, 2));
    for (const batch of this.trees) this.group.add(batch.near, batch.mid, batch.far);
    for (const batch of [...this.shrubs, ...this.ferns, ...this.grass, ...this.wheat, ...this.dead]) this.group.add(batch.near, batch.mid);
  }

  setQuality(profile: GraphicsProfile): boolean {
    const changed = this.vegetationScale !== profile.vegetationScale || this.shadows !== profile.shadows || this.quality !== profile.quality;
    this.vegetationScale = profile.vegetationScale; this.shadows = profile.shadows; this.quality = profile.quality;
    return changed;
  }

  setManualSettings(settings: GraphicsSettings): void {
    const master = settings.vegetationDensity / 100;
    this.vegetationScale = 1;
    this.treeScale = Math.min(3, master * settings.treeDensity / 100);
    this.bushScale = Math.min(3, master * settings.bushDensity / 100);
    this.grassScale = Math.min(3, master * settings.grassDensity / 100);
    this.shadows = settings.shadows && settings.vegetationShadows;
    this.vegetationDistance = settings.treeFarDistance;
    this.treeNearDistance = Math.max(80, Math.min(settings.treeNearDistance, settings.treeMidDistance - 20));
    this.treeMidDistance = Math.min(settings.treeMidDistance, settings.treeFarDistance - 30);
    this.bushDistance = settings.bushDistance;
    this.grassDistance = settings.grassDistance;
    this.shadowDistance = settings.shadowDistance;
    this.lodDirty = true;
  }

  updateCameraLod(cameraPosition: Vector3, force = false): void {
    const classifyDirectly = force || this.lodDirty;
    const nearDistance = this.treeNearDistance;
    const midDistance = Math.max(nearDistance + 20, this.treeMidDistance);
    for (let variantIndex = 0; variantIndex < this.trees.length; variantIndex++) {
      const batch = this.trees[variantIndex];
      let changed = classifyDirectly;
      for (let sourceIndex = 0; sourceIndex < batch.count; sourceIndex++) {
        const offset = (hash01(this.road.seed + 907, this.index, variantIndex * 211 + sourceIndex) - .5) * 16;
        const distance = this.horizontalDistance(batch.positions, sourceIndex, cameraPosition);
        const lod = this.treeLod(distance, nearDistance + offset, midDistance + offset,
          this.vegetationDistance + offset, batch.lodStates[sourceIndex], classifyDirectly);
        if (lod !== batch.lodStates[sourceIndex]) changed = true;
        batch.lodStates[sourceIndex] = lod;
      }
      if (changed) {
        batch.nearCount = batch.midCount = batch.farCount = 0;
        for (let sourceIndex = 0; sourceIndex < batch.count; sourceIndex++) {
          const lod = batch.lodStates[sourceIndex];
          if (lod === 0) this.copyInstance(batch, sourceIndex, batch.near, batch.nearCount++);
          else if (lod === 1) this.copyInstance(batch, sourceIndex, batch.mid, batch.midCount++);
          else if (lod === 2) this.copyInstance(batch, sourceIndex, batch.far, batch.farCount++);
        }
        this.commitMesh(batch.near, batch.nearCount);
        this.commitMesh(batch.mid, batch.midCount);
        this.commitMesh(batch.far, batch.farCount);
      }
      batch.near.castShadow = this.shadows && this.shadowDistance > 0;
      batch.mid.castShadow = this.shadows && this.shadowDistance > nearDistance &&
        (this.quality === 'high' || variantIndex % 2 === 0);
      batch.far.castShadow = false;
    }
    const shrubFar = Math.min(this.vegetationDistance, this.bushDistance);
    const fernFar = Math.min(this.vegetationDistance, Math.max(90, this.vegetationDistance * .28));
    const grassFar = Math.min(this.vegetationDistance, this.grassDistance);
    this.updateGroundLod(this.shrubs, cameraPosition, Math.min(85, shrubFar * .52), shrubFar, classifyDirectly, true);
    this.updateGroundLod(this.ferns, cameraPosition, Math.min(62, fernFar * .55), fernFar, classifyDirectly, false);
    this.updateGroundLod(this.grass, cameraPosition, Math.min(38, grassFar * .58), grassFar, classifyDirectly, false);
    this.updateGroundLod(this.wheat, cameraPosition, Math.min(52, grassFar * .62), Math.min(this.vegetationDistance, Math.max(grassFar, 115)), classifyDirectly, false);
    this.updateGroundLod(this.dead, cameraPosition, Math.min(80, shrubFar * .5), shrubFar, classifyDirectly, true);
    this.lodDirty = false;
  }

  update(index: number, start: number): void {
    this.index = index; this.logicalPositions.length = 0; this.logicalCount = 0; this.lodDirty = true;
    for (const batch of this.trees) { batch.count = 0; batch.lodStates.fill(3); }
    for (const batch of [...this.shrubs, ...this.ferns, ...this.grass, ...this.wheat, ...this.dead]) batch.count = 0;
    const region = this.road.regions.sample(start + CONFIG.road.chunkLength * 0.5);
    const fieldsBlend = region.type === 'fields' ? region.blend : 0;
    const coastBlend = region.type === 'coast' ? region.blend : 0;
    const riverBlend = region.type === 'river_bridge' ? region.blend : 0;
    const treeRegionScale = (1 + (0.42 - 1) * coastBlend) * (1 - riverBlend * 0.97);
    const forestRegionScale = (1 + (0.28 - 1) * coastBlend) * (1 - riverBlend * 0.99);
    const grassRegionScale = (1 + (1.35 - 1) * fieldsBlend) * (1 + (0.72 - 1) * coastBlend) * (1 - riverBlend * 0.55);
    const bushRegionScale = (1 + (0.72 - 1) * fieldsBlend) * (1 + (1.15 - 1) * coastBlend) * (1 - riverBlend * 0.88);
    const edgeTrees = Math.max(0, Math.round(CONFIG.world.treeDensity * this.treeScale * treeRegionScale * (1 - fieldsBlend)));
    const forestTrees = Math.max(0, Math.round(CONFIG.world.forestWallDensity * this.treeScale * forestRegionScale * (1 - fieldsBlend)));
    for (let i = 0; i < edgeTrees; i++) this.placeTree(i, start, false);
    for (let i = 0; i < forestTrees; i++) this.placeTree(i, start, true);
    const fieldTrees = Math.max(0, Math.round(9 * this.treeScale * fieldsBlend));
    for (let i = 0; i < fieldTrees; i++) this.placeTree(i + 1400, start, i % 3 === 0, true);
    const grassCount = Math.max(0, Math.round(CONFIG.world.grassDensity * this.grassScale * grassRegionScale));
    const fernCount = Math.max(0, Math.round(CONFIG.world.fernDensity * this.bushScale * bushRegionScale * (1 - fieldsBlend * .92)));
    const shrubCount = Math.max(0, Math.round(CONFIG.world.bushDensity * this.bushScale * bushRegionScale * (1 - fieldsBlend)));
    for (let i = 0; i < grassCount; i++) this.placeGroundPlant(this.grass, 31, i, start, 4.9, 11.2, 0.32, 0.95, true);
    for (let i = 0; i < fernCount; i++) this.placeGroundPlant(this.ferns, 47, i, start, 6, 17, 0.52, 1.12, true);
    for (let i = 0; i < shrubCount; i++) this.placeGroundPlant(this.shrubs, 61, i, start, 7.6, 31, 0.72, 1.85, false);
    const hedgeCount = Math.max(0, Math.round(18 * this.bushScale * fieldsBlend));
    for (let i = 0; i < hedgeCount; i++) this.placeFieldBorderPlant(this.shrubs, 1703, i, start, 0.48, 1.28);
    const wheatCandidates = Math.max(0, Math.round(78 * this.grassScale * fieldsBlend));
    for (let i = 0; i < wheatCandidates; i++) this.placeWheatPatch(i, start);
    for (let i = 0; i < 2; i++) if (hash01(this.road.seed + 811, this.index, i) < 0.34)
      this.placeGroundPlant(this.dead, 83, i, start, 12, 58, 1.2, 4.2, false);
    this.flush();
  }

  getInstanceCount(): number { return this.logicalCount; }
  getStats(): VegetationRenderStats {
    const treeNear = this.trees.reduce((sum, batch) => sum + batch.nearCount, 0);
    const treeMid = this.trees.reduce((sum, batch) => sum + batch.midCount, 0);
    const treeFar = this.trees.reduce((sum, batch) => sum + batch.farCount, 0);
    const count = (batches: readonly GroundBatch[]): number => batches.reduce((sum, batch) => sum + batch.count, 0);
    return { total: this.logicalCount, treesNear: treeNear,
      treesMid: treeMid, treesFar: treeFar,
      shrubs: count(this.shrubs), grass: count(this.grass) + count(this.wheat), ferns: count(this.ferns), dead: count(this.dead) };
  }
  getLogicalPositions(): number[] { return this.logicalPositions.slice(); }
  getDebugCoordinates(): string {
    return this.logicalPositions.length >= 2
      ? `${this.logicalPositions[0].toFixed(3)},${(this.logicalPositions[1] + this.road.getOriginOffsetZ()).toFixed(3)},origin=${this.road.getOriginOffsetZ().toFixed(3)}` : 'empty';
  }

  private createTreeBatch(variant: TreeLodVariant, capacity: number): TreeBatch {
    return { variant, near: this.createMesh(variant.near, capacity), mid: this.createMesh(variant.mid, capacity),
      far: this.createMesh(variant.far, capacity), count: 0, nearCount: 0, midCount: 0, farCount: 0,
      ...this.createSource(capacity) };
  }
  private createGroundBatch(variant: GroundLodVariant, capacity: number): GroundBatch {
    return { variant, near: this.createMesh(variant.near, capacity), mid: this.createMesh(variant.mid, capacity),
      count: 0, nearCount: 0, midCount: 0, ...this.createSource(capacity) };
  }
  private createSource(capacity: number): InstanceSource {
    return { matrices: new Float32Array(capacity * 16), colors: new Float32Array(capacity * 3),
      positions: new Float32Array(capacity * 3), lodStates: new Uint8Array(capacity).fill(3) };
  }
  private createMesh(variant: VegetationGeometry, capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(variant.geometry, variant.material, capacity);
    mesh.name = `ProceduralVegetation:${variant.id}`; mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.receiveShadow = true; mesh.count = 0; return mesh;
  }
  private placeTree(i: number, start: number, distant: boolean, fieldBorder = false): void {
    const salt = distant ? 210 : 17;
    const clusterIndex = Math.floor(i / (distant ? 4 : 3));
    const clusterSeed = clusterIndex * 13 + salt;
    const centerS = start + hash01(this.road.seed + salt, this.index, clusterSeed) * CONFIG.road.chunkLength;
    const s = Math.max(start, Math.min(start + CONFIG.road.chunkLength,
      centerS + (hash01(this.road.seed + salt, this.index, i * 7 + 1) - 0.5) * (distant ? 28 : 18)));
    const side = hash01(this.road.seed + salt, this.index, clusterSeed + 2) > 0.5 ? 1 : -1;
    const baseLateral = distant ? 38 + hash01(this.road.seed + salt, this.index, clusterSeed + 3) * 170
      : 9.5 + hash01(this.road.seed + salt, this.index, clusterSeed + 3) * 52;
    let lateral = side * Math.max(7.8, baseLateral + (hash01(this.road.seed + salt, this.index, i * 7 + 4) - 0.5) * (distant ? 24 : 13));
    if (fieldBorder) {
      const candidate = side * (45 + hash01(this.road.seed + 1669, this.index, i) * 175);
      lateral = this.road.fieldParcels.snapLateralToBoundary(s, candidate);
      if (Math.abs(lateral) < 30) lateral += Math.sign(lateral || side) * 145;
      lateral += (hash01(this.road.seed + 1673, this.index, i) - .5) * 3.2;
    }
    lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
    lateral = this.road.adjustSceneryLateral(s, lateral);
    this.road.sample(s, this.sample); position.copy(this.sample.position).addScaledVector(this.sample.right, lateral);
    position.y = this.road.terrainHeight(position.x, position.z) - 0.045;
    const speciesRoll = hash01(this.road.seed + 301, this.index, i + salt * 2);
    let variantIndex: number;
    if (speciesRoll < 0.28) variantIndex = Math.floor(speciesRoll / 0.28 * 3);
    else if (speciesRoll < 0.63) variantIndex = 3 + Math.floor((speciesRoll - 0.28) / 0.35 * 3);
    else if (!distant && speciesRoll < 0.82) variantIndex = 6 + Math.floor((speciesRoll - 0.63) / 0.19 * 2);
    else variantIndex = 8 + Math.floor(hash01(this.road.seed + 303, this.index, i) * 2);
    variantIndex = Math.min(this.trees.length - 1, variantIndex);
    const batch = this.trees[variantIndex]; const young = batch.variant.family === 'young';
    const targetHeight = distant ? 8.5 + hash01(this.road.seed + 304, this.index, i) * 8
      : young ? 2.8 + hash01(this.road.seed + 305, this.index, i) * 3.1 : 8 + hash01(this.road.seed + 306, this.index, i) * 7;
    const width = 0.86 + hash01(this.road.seed + 307, this.index, i) * 0.27;
    euler.set((hash01(this.road.seed + 308, this.index, i) - 0.5) * 0.035,
      hash01(this.road.seed + 310, this.index, i) * Math.PI * 2,
      (hash01(this.road.seed + 309, this.index, i) - 0.5) * 0.035, 'YXZ');
    rotation.setFromEuler(euler); matrix.compose(position, rotation, scale.set(targetHeight * width, targetHeight, targetHeight * width));
    const instanceIndex = batch.count++;
    const brightness = 0.91 + hash01(this.road.seed + 311, this.index, i) * 0.14;
    tint.setRGB(brightness * 0.97, brightness, brightness * (batch.variant.family === 'spruce' ? 1.01 : 0.95));
    this.storeInstance(batch, instanceIndex, matrix, tint, position);
    this.record(position);
  }

  private placeGroundPlant(batches: GroundBatch[], salt: number, i: number, start: number,
    minLateral: number, maxLateral: number, minHeight: number, maxHeight: number, alignToSlope: boolean): void {
    const key = salt * 997 + i * 7;
    const s = start + hash01(this.road.seed + key, this.index, 0) * CONFIG.road.chunkLength;
    const side = hash01(this.road.seed + key, this.index, 1) > 0.5 ? 1 : -1;
    let lateral = side * (minLateral + hash01(this.road.seed + key, this.index, 2) * (maxLateral - minLateral));
    lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
    lateral = this.road.adjustSceneryLateral(s, lateral);
    this.road.sample(s, this.sample); position.copy(this.sample.position).addScaledVector(this.sample.right, lateral);
    position.y = this.road.terrainHeight(position.x, position.z) - 0.025;
    const variantIndex = Math.floor(hash01(this.road.seed + key, this.index, 3) * batches.length) % batches.length;
    const targetHeight = minHeight + hash01(this.road.seed + key, this.index, 4) * (maxHeight - minHeight);
    const width = 0.78 + hash01(this.road.seed + key, this.index, 5) * 0.42;
    const slopeX = alignToSlope ? this.road.terrainHeight(position.x + 0.4, position.z) - this.road.terrainHeight(position.x - 0.4, position.z) : 0;
    const slopeZ = alignToSlope ? this.road.terrainHeight(position.x, position.z + 0.4) - this.road.terrainHeight(position.x, position.z - 0.4) : 0;
    euler.set(Math.max(-0.12, Math.min(0.12, slopeZ * 0.34)), hash01(this.road.seed + key, this.index, 6) * Math.PI * 2,
      Math.max(-0.12, Math.min(0.12, -slopeX * 0.34)), 'YXZ');
    rotation.setFromEuler(euler); matrix.compose(position, rotation, scale.set(targetHeight * width, targetHeight, targetHeight * width));
    const batch = batches[variantIndex]; const instanceIndex = batch.count++;
    const brightness = 0.9 + hash01(this.road.seed + key + 13, this.index, i) * 0.14;
    tint.setRGB(brightness * 0.98, brightness, brightness * 0.93);
    this.storeInstance(batch, instanceIndex, matrix, tint, position);
    this.record(position);
  }

  private placeFieldBorderPlant(batches: GroundBatch[], salt: number, i: number, start: number,
    minHeight: number, maxHeight: number): void {
    const key = salt * 997 + i * 11;
    const s = start + hash01(this.road.seed + key, this.index, 0) * CONFIG.road.chunkLength;
    const side = hash01(this.road.seed + key, this.index, 1) > .5 ? 1 : -1;
    const candidate = side * (34 + hash01(this.road.seed + key, this.index, 2) * 145);
    let lateral = this.road.fieldParcels.snapLateralToBoundary(s, candidate);
    if (Math.abs(lateral) < 20) lateral += Math.sign(lateral || side) * 145;
    lateral += (hash01(this.road.seed + key, this.index, 3) - .5) * 2.4;
    this.placeGroundPlantAt(batches, key, i, s, lateral, minHeight, maxHeight, false);
  }

  private placeWheatPatch(i: number, start: number): void {
    const key = 1823 * 997 + i * 13;
    const s = start + hash01(this.road.seed + key, this.index, 0) * CONFIG.road.chunkLength;
    const side = hash01(this.road.seed + key, this.index, 1) > .5 ? 1 : -1;
    const lateral = side * (8.5 + hash01(this.road.seed + key, this.index, 2) * 118);
    this.road.fieldParcels.sample(s, lateral, this.fieldSample);
    if (this.fieldSample.type !== 'wheat' || this.fieldSample.interiorStrength < .55) return;
    this.placeGroundPlantAt(this.wheat, key, i, s, lateral, .74, 1.05, true, 2.1, 3.6);
  }

  private placeGroundPlantAt(batches: GroundBatch[], key: number, i: number, s: number, inputLateral: number,
    minHeight: number, maxHeight: number, alignToSlope: boolean, minWidth = .78, maxWidth = 1.2): void {
    let lateral = this.roadsideFeature.keepSceneryClear(s, inputLateral);
    lateral = this.road.adjustSceneryLateral(s, lateral);
    this.road.sample(s, this.sample); position.copy(this.sample.position).addScaledVector(this.sample.right, lateral);
    position.y = this.road.terrainHeight(position.x, position.z) - .025;
    const variantIndex = Math.floor(hash01(this.road.seed + key, this.index, 4) * batches.length) % batches.length;
    const targetHeight = minHeight + hash01(this.road.seed + key, this.index, 5) * (maxHeight - minHeight);
    const width = minWidth + hash01(this.road.seed + key, this.index, 6) * (maxWidth - minWidth);
    const slopeX = alignToSlope ? this.road.terrainHeight(position.x + .4, position.z) - this.road.terrainHeight(position.x - .4, position.z) : 0;
    const slopeZ = alignToSlope ? this.road.terrainHeight(position.x, position.z + .4) - this.road.terrainHeight(position.x, position.z - .4) : 0;
    euler.set(Math.max(-.12, Math.min(.12, slopeZ * .34)), hash01(this.road.seed + key, this.index, 7) * Math.PI * 2,
      Math.max(-.12, Math.min(.12, -slopeX * .34)), 'YXZ');
    rotation.setFromEuler(euler); matrix.compose(position, rotation, scale.set(targetHeight * width, targetHeight, targetHeight * width));
    const batch = batches[variantIndex];
    if (batch.count >= batch.matrices.length / 16) return;
    const brightness = .92 + hash01(this.road.seed + key + 17, this.index, i) * .14;
    tint.setRGB(brightness, brightness * .98, brightness * .88);
    this.storeInstance(batch, batch.count++, matrix, tint, position); this.record(position);
  }
  private record(value: Vector3): void { this.logicalCount++;
    if (this.logicalPositions.length < 24) this.logicalPositions.push(value.x, value.z - this.road.getOriginOffsetZ()); }
  private flush(): void {
    for (const batch of this.trees) {
      batch.nearCount = batch.midCount = 0; batch.farCount = batch.count;
      for (let i = 0; i < batch.count; i++) this.copyInstance(batch, i, batch.far, i);
      this.flushMesh(batch.near, 0);
      this.flushMesh(batch.mid, 0);
      this.flushMesh(batch.far, batch.count);
      this.copyConservativeBounds(batch.far, batch.near);
      this.copyConservativeBounds(batch.far, batch.mid);
    }
    for (const batch of [...this.shrubs, ...this.ferns, ...this.grass, ...this.wheat, ...this.dead]) {
      batch.nearCount = batch.midCount = 0;
      // Compute one conservative bound from every source transform, retain it
      // after hiding the mesh, and share it with both LOD destinations. This
      // prevents stale frustum-culling bounds after instances are rebatched.
      for (let i = 0; i < batch.count; i++) this.copyInstance(batch, i, batch.near, i);
      this.flushMesh(batch.near, batch.count);
      batch.near.count = 0; batch.near.visible = false;
      this.flushMesh(batch.mid, 0);
      this.copyConservativeBounds(batch.near, batch.mid);
    }
  }
  private storeInstance(batch: InstanceSource, index: number, value: Matrix4, valueColor: Color, valuePosition: Vector3): void {
    value.toArray(batch.matrices, index * 16); valueColor.toArray(batch.colors, index * 3);
    batch.positions[index * 3] = valuePosition.x; batch.positions[index * 3 + 1] = valuePosition.y;
    batch.positions[index * 3 + 2] = valuePosition.z;
  }
  private copyInstance(batch: InstanceSource, sourceIndex: number, target: InstancedMesh, targetIndex: number): void {
    matrix.fromArray(batch.matrices, sourceIndex * 16); tint.fromArray(batch.colors, sourceIndex * 3);
    target.setMatrixAt(targetIndex, matrix); target.setColorAt(targetIndex, tint);
  }
  private horizontalDistance(values: Float32Array, index: number, camera: Vector3): number {
    const dx = values[index * 3] - camera.x; const dz = values[index * 3 + 2] - camera.z;
    return Math.hypot(dx, dz);
  }
  private treeLod(distance: number, near: number, mid: number, far: number, previous: number, direct: boolean): number {
    if (direct) return distance <= near ? 0 : distance <= mid ? 1 : distance <= far ? 2 : 3;
    if (previous === 0) return distance <= near + 12 ? 0 : distance <= mid ? 1 : distance <= far ? 2 : 3;
    if (previous === 1) return distance < near - 10 ? 0 : distance <= mid + 16 ? 1 : distance <= far ? 2 : 3;
    if (previous === 2) return distance < mid - 14 ? 1 : distance <= far + 22 ? 2 : 3;
    return distance < far - 18 ? 2 : 3;
  }
  private updateGroundLod(batches: GroundBatch[], camera: Vector3, near: number, far: number,
    direct: boolean, shadow: boolean): void {
    for (const batch of batches) {
      let changed = direct;
      for (let sourceIndex = 0; sourceIndex < batch.count; sourceIndex++) {
        const distance = this.horizontalDistance(batch.positions, sourceIndex, camera);
        const previous = batch.lodStates[sourceIndex];
        const lod = direct ? (distance <= near ? 0 : distance <= far ? 1 : 3)
          : previous === 0 ? (distance <= near + 7 ? 0 : distance <= far ? 1 : 3)
            : previous === 1 ? (distance < near - 6 ? 0 : distance <= far + 12 ? 1 : 3)
              : distance < far - 10 ? 1 : 3;
        if (lod !== batch.lodStates[sourceIndex]) changed = true;
        batch.lodStates[sourceIndex] = lod;
      }
      if (changed) {
        batch.nearCount = batch.midCount = 0;
        for (let sourceIndex = 0; sourceIndex < batch.count; sourceIndex++) {
          const lod = batch.lodStates[sourceIndex];
          if (lod === 0) this.copyInstance(batch, sourceIndex, batch.near, batch.nearCount++);
          else if (lod === 1) this.copyInstance(batch, sourceIndex, batch.mid, batch.midCount++);
        }
        this.commitMesh(batch.near, batch.nearCount); this.commitMesh(batch.mid, batch.midCount);
      }
      batch.near.castShadow = shadow && this.shadows && this.shadowDistance > 0; batch.mid.castShadow = false;
    }
  }
  private commitMesh(mesh: InstancedMesh, count: number): void {
    mesh.count = count; mesh.visible = count > 0; mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  private copyConservativeBounds(source: InstancedMesh, target: InstancedMesh): void {
    if (source.boundingBox) {
      if (target.boundingBox) target.boundingBox.copy(source.boundingBox);
      else target.boundingBox = source.boundingBox.clone();
    }
    if (source.boundingSphere) {
      if (target.boundingSphere) target.boundingSphere.copy(source.boundingSphere);
      else target.boundingSphere = source.boundingSphere.clone();
    }
  }
  private flushMesh(mesh: InstancedMesh, count: number, boundsSource?: InstancedMesh): void {
    mesh.count = count; mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (count <= 0) return;
    if (boundsSource?.boundingBox && boundsSource.boundingSphere) {
      if (mesh.boundingBox) mesh.boundingBox.copy(boundsSource.boundingBox);
      else mesh.boundingBox = boundsSource.boundingBox.clone();
      if (mesh.boundingSphere) mesh.boundingSphere.copy(boundsSource.boundingSphere);
      else mesh.boundingSphere = boundsSource.boundingSphere.clone();
    } else {
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
    }
  }
}
