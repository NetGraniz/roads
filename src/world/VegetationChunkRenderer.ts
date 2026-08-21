import { Color, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { CONFIG, type GraphicsProfile } from '../config/gameConfig';
import { hash01 } from './SeededRandom';
import type { RoadGenerator, RoadSample } from './RoadGenerator';
import type { RoadsideFeature } from './RoadsideFeature';
import type { GroundLodVariant, ProceduralVegetationFactory, TreeLodVariant, VegetationGeometry } from './ProceduralVegetationFactory';
import type { GraphicsSettings } from '../config/GraphicsSettings';

interface TreeBatch {
  variant: TreeLodVariant; near: InstancedMesh; mid: InstancedMesh; far: InstancedMesh; count: number;
}
interface GroundBatch {
  variant: GroundLodVariant; near: InstancedMesh; mid: InstancedMesh; count: number;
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
  private readonly dead: GroundBatch[];
  private readonly sample: RoadSample;
  private readonly logicalPositions: number[] = [];
  private vegetationScale = 1;
  private treeScale = 1;
  private bushScale = 1;
  private grassScale = 1;
  private vegetationLodChunks = 7;
  private shadowLodChunks = 70 / CONFIG.road.chunkLength + 0.5;
  private shadows = true;
  private quality: GraphicsProfile['quality'] = 'high';
  private index = 0;
  private logicalCount = 0;
  private lod: 'near' | 'mid' | 'far' | 'hidden' = 'near';

  constructor(private readonly road: RoadGenerator, private readonly roadsideFeature: RoadsideFeature,
    factory: ProceduralVegetationFactory) {
    this.sample = road.sample(0);
    const catalog = factory.catalog;
    const treeCapacity = (CONFIG.world.treeDensity + CONFIG.world.forestWallDensity) * 3;
    this.trees = catalog.trees.map((variant) => ({ variant,
      near: this.createMesh(variant.near, treeCapacity), mid: this.createMesh(variant.mid, treeCapacity),
      far: this.createMesh(variant.far, treeCapacity), count: 0 }));
    this.shrubs = catalog.shrubs.map((variant) => this.createGroundBatch(variant, CONFIG.world.bushDensity * 3));
    this.ferns = catalog.ferns.map((variant) => this.createGroundBatch(variant, CONFIG.world.fernDensity * 3));
    this.grass = catalog.grass.map((variant) => this.createGroundBatch(variant, CONFIG.world.grassDensity * 3));
    this.dead = catalog.dead.map((variant) => this.createGroundBatch(variant, 2));
    for (const batch of this.trees) this.group.add(batch.near, batch.mid, batch.far);
    for (const batch of [...this.shrubs, ...this.ferns, ...this.grass, ...this.dead]) this.group.add(batch.near, batch.mid);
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
    this.vegetationLodChunks = Math.max(1, Math.ceil(settings.vegetationDistance / CONFIG.road.chunkLength));
    this.shadowLodChunks = settings.shadowDistance / CONFIG.road.chunkLength + 0.5;
  }

  setLod(distanceInChunks: number): void {
    const stagger = hash01(this.road.seed + 501, this.index, 0);
    const maxChunks = this.vegetationLodChunks;
    const nearBase = Math.max(0.7, maxChunks * 0.24);
    const midBase = Math.max(nearBase, maxChunks * 0.58);
    const nearLimit = Math.min(maxChunks, nearBase + (stagger - 0.5) * 0.34);
    const midLimit = Math.min(maxChunks, midBase + (stagger - 0.5) * 0.46);
    const withinDistance = distanceInChunks <= maxChunks;
    this.lod = !withinDistance ? 'hidden' : distanceInChunks <= nearLimit ? 'near' : distanceInChunks <= midLimit ? 'mid' : 'far';
    for (let variantIndex = 0; variantIndex < this.trees.length; variantIndex++) {
      const batch = this.trees[variantIndex];
      const variantShift = hash01(this.road.seed + 907, this.index, variantIndex);
      const localNear = Math.min(maxChunks, nearLimit + (variantShift - 0.5) * 0.22);
      const localMid = Math.min(maxChunks, midLimit + (variantShift - 0.5) * 0.3);
      batch.near.visible = withinDistance && distanceInChunks <= localNear;
      batch.mid.visible = withinDistance && distanceInChunks > localNear && distanceInChunks <= localMid;
      batch.far.visible = withinDistance && distanceInChunks > localMid;
      const castShadow = this.shadows && withinDistance && distanceInChunks <= this.shadowLodChunks;
      batch.near.castShadow = castShadow;
      batch.mid.castShadow = castShadow && (this.quality === 'high' || variantIndex % 2 === 0);
      batch.far.castShadow = false;
    }
    const showGroundNear = withinDistance && distanceInChunks <= (this.quality === 'high' ? 1 : 0);
    const showGroundMid = withinDistance && distanceInChunks > 0 && distanceInChunks <= (this.quality === 'high' ? 2 : 1);
    this.setGroundVisibility(this.shrubs, showGroundNear, showGroundMid, this.shadows && distanceInChunks === 0);
    this.setGroundVisibility(this.ferns, showGroundNear, showGroundMid, false);
    this.setGroundVisibility(this.grass, distanceInChunks === 0, this.quality === 'high' && distanceInChunks === 1, false);
    this.setGroundVisibility(this.dead, showGroundNear, showGroundMid, this.shadows && distanceInChunks === 0);
  }

  update(index: number, start: number): void {
    this.index = index; this.logicalPositions.length = 0; this.logicalCount = 0;
    for (const batch of this.trees) batch.count = 0;
    for (const batch of [...this.shrubs, ...this.ferns, ...this.grass, ...this.dead]) batch.count = 0;
    const edgeTrees = Math.max(0, Math.round(CONFIG.world.treeDensity * this.treeScale));
    const forestTrees = Math.max(0, Math.round(CONFIG.world.forestWallDensity * this.treeScale));
    for (let i = 0; i < edgeTrees; i++) this.placeTree(i, start, false);
    for (let i = 0; i < forestTrees; i++) this.placeTree(i, start, true);
    const grassCount = Math.max(0, Math.round(CONFIG.world.grassDensity * this.grassScale));
    const fernCount = Math.max(0, Math.round(CONFIG.world.fernDensity * this.bushScale));
    const shrubCount = Math.max(0, Math.round(CONFIG.world.bushDensity * this.bushScale));
    for (let i = 0; i < grassCount; i++) this.placeGroundPlant(this.grass, 31, i, start, 4.9, 11.2, 0.32, 0.95, true);
    for (let i = 0; i < fernCount; i++) this.placeGroundPlant(this.ferns, 47, i, start, 6, 17, 0.52, 1.12, true);
    for (let i = 0; i < shrubCount; i++) this.placeGroundPlant(this.shrubs, 61, i, start, 7.6, 31, 0.72, 1.85, false);
    for (let i = 0; i < 2; i++) if (hash01(this.road.seed + 811, this.index, i) < 0.34)
      this.placeGroundPlant(this.dead, 83, i, start, 12, 58, 1.2, 4.2, false);
    this.flush();
  }

  getInstanceCount(): number { return this.logicalCount; }
  getStats(): VegetationRenderStats {
    const treeCount = this.trees.reduce((sum, batch) => sum + batch.count, 0);
    const count = (batches: readonly GroundBatch[]): number => batches.reduce((sum, batch) => sum + batch.count, 0);
    return { total: this.logicalCount, treesNear: this.lod === 'near' ? treeCount : 0,
      treesMid: this.lod === 'mid' ? treeCount : 0, treesFar: this.lod === 'far' ? treeCount : 0,
      shrubs: count(this.shrubs), grass: count(this.grass), ferns: count(this.ferns), dead: count(this.dead) };
  }
  getLogicalPositions(): number[] { return this.logicalPositions.slice(); }
  getDebugCoordinates(): string {
    return this.logicalPositions.length >= 2
      ? `${this.logicalPositions[0].toFixed(3)},${(this.logicalPositions[1] + this.road.getOriginOffsetZ()).toFixed(3)},origin=${this.road.getOriginOffsetZ().toFixed(3)}` : 'empty';
  }

  private createGroundBatch(variant: GroundLodVariant, capacity: number): GroundBatch {
    return { variant, near: this.createMesh(variant.near, capacity), mid: this.createMesh(variant.mid, capacity), count: 0 };
  }
  private createMesh(variant: VegetationGeometry, capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(variant.geometry, variant.material, capacity);
    mesh.name = `ProceduralVegetation:${variant.id}`; mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.receiveShadow = true; mesh.count = 0; return mesh;
  }
  private setGroundVisibility(batches: readonly GroundBatch[], near: boolean, mid: boolean, shadow: boolean): void {
    for (const batch of batches) { batch.near.visible = near; batch.mid.visible = !near && mid;
      batch.near.castShadow = shadow; batch.mid.castShadow = false; }
  }

  private placeTree(i: number, start: number, distant: boolean): void {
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
    lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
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
    for (const mesh of [batch.near, batch.mid, batch.far]) { mesh.setMatrixAt(instanceIndex, matrix); mesh.setColorAt(instanceIndex, tint); }
    this.record(position);
  }

  private placeGroundPlant(batches: GroundBatch[], salt: number, i: number, start: number,
    minLateral: number, maxLateral: number, minHeight: number, maxHeight: number, alignToSlope: boolean): void {
    const key = salt * 997 + i * 7;
    const s = start + hash01(this.road.seed + key, this.index, 0) * CONFIG.road.chunkLength;
    const side = hash01(this.road.seed + key, this.index, 1) > 0.5 ? 1 : -1;
    let lateral = side * (minLateral + hash01(this.road.seed + key, this.index, 2) * (maxLateral - minLateral));
    lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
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
    for (const mesh of [batch.near, batch.mid]) { mesh.setMatrixAt(instanceIndex, matrix); mesh.setColorAt(instanceIndex, tint); }
    this.record(position);
  }
  private record(value: Vector3): void { this.logicalCount++;
    if (this.logicalPositions.length < 24) this.logicalPositions.push(value.x, value.z - this.road.getOriginOffsetZ()); }
  private flush(): void {
    for (const batch of this.trees) {
      this.flushMesh(batch.near, batch.count);
      this.flushMesh(batch.mid, batch.count, batch.near);
      this.flushMesh(batch.far, batch.count, batch.near);
    }
    for (const batch of [...this.shrubs, ...this.ferns, ...this.grass, ...this.dead]) {
      this.flushMesh(batch.near, batch.count);
      this.flushMesh(batch.mid, batch.count, batch.near);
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
