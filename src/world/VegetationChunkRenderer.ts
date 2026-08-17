import {
  Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Quaternion, Vector3
} from 'three';
import { CONFIG, type GraphicsProfile } from '../config/gameConfig';
import { hash01 } from './SeededRandom';
import type { RoadGenerator, RoadSample } from './RoadGenerator';
import type { RoadsideFeature } from './RoadsideFeature';
import type { VegetationAssetManager, VegetationVariant } from './VegetationAssetManager';

interface TreeBatches {
  near: InstancedMesh;
  mid: InstancedMesh;
  far: InstancedMesh;
}

interface BatchSet {
  variants: readonly VegetationVariant[];
  meshes: InstancedMesh[];
  counts: number[];
}

const matrix = new Matrix4();
const position = new Vector3();
const scale = new Vector3();
const rotation = new Quaternion();
const up = new Vector3(0, 1, 0);
const tint = new Color();

/** Per-chunk instance buffers. Geometry and materials remain owned by the shared asset manager. */
export class VegetationChunkRenderer {
  readonly group = new Group();
  private readonly treeBatches: TreeBatches[];
  private readonly treeCounts: number[];
  private readonly shrubs: BatchSet;
  private readonly ferns: BatchSet;
  private readonly grass: BatchSet;
  private readonly sample: RoadSample;
  private readonly logicalPositions: number[] = [];
  private vegetationScale = 1;
  private shadows = true;
  private quality: GraphicsProfile['quality'] = 'high';
  private index = 0;
  private logicalCount = 0;

  constructor(
    private readonly road: RoadGenerator,
    private readonly roadsideFeature: RoadsideFeature,
    assets: VegetationAssetManager
  ) {
    this.sample = road.sample(0);
    const catalog = assets.catalog;
    const treeCapacity = CONFIG.world.treeDensity + CONFIG.world.forestWallDensity;
    this.treeCounts = catalog.trees.map(() => 0);
    this.treeBatches = catalog.trees.map((variant) => ({
      near: this.createMesh(variant.near, treeCapacity),
      mid: this.createMesh(variant.mid, treeCapacity),
      far: this.createMesh(variant.far, treeCapacity)
    }));
    this.shrubs = this.createBatchSet(catalog.shrubs, CONFIG.world.bushDensity);
    this.ferns = this.createBatchSet(catalog.ferns, CONFIG.world.fernDensity);
    this.grass = this.createBatchSet(catalog.grass, CONFIG.world.grassDensity);
    for (const batch of this.treeBatches) this.group.add(batch.near, batch.mid, batch.far);
    this.group.add(...this.shrubs.meshes, ...this.ferns.meshes, ...this.grass.meshes);
  }

  setQuality(profile: GraphicsProfile): boolean {
    const changed = this.vegetationScale !== profile.vegetationScale || this.shadows !== profile.shadows || this.quality !== profile.quality;
    this.vegetationScale = profile.vegetationScale;
    this.shadows = profile.shadows;
    this.quality = profile.quality;
    return changed;
  }

  setLod(distanceInChunks: number): void {
    const stagger = hash01(this.road.seed + 501, this.index, 0);
    const nearLimit = 1 + (stagger > 0.82 ? 1 : 0);
    const midLimit = 3 + (stagger > 0.48 ? 1 : 0);
    for (const batch of this.treeBatches) {
      batch.near.visible = distanceInChunks <= nearLimit;
      batch.mid.visible = distanceInChunks > nearLimit && distanceInChunks <= midLimit;
      batch.far.visible = distanceInChunks > midLimit && distanceInChunks <= 7;
      batch.near.castShadow = this.shadows && distanceInChunks <= 1;
      batch.mid.castShadow = this.shadows && this.quality === 'high' && distanceInChunks === 2;
      batch.far.castShadow = false;
    }
    const nearGround = distanceInChunks <= (this.quality === 'high' ? 2 : 1);
    for (const mesh of this.shrubs.meshes) {
      mesh.visible = nearGround;
      mesh.castShadow = this.shadows && this.quality === 'high' && distanceInChunks <= 1;
    }
    for (const mesh of this.ferns.meshes) mesh.visible = nearGround;
    for (const mesh of this.grass.meshes) mesh.visible = distanceInChunks <= 1;
  }

  update(index: number, start: number): void {
    this.index = index;
    this.logicalPositions.length = 0;
    this.logicalCount = 0;
    this.treeCounts.fill(0);
    this.resetBatch(this.shrubs);
    this.resetBatch(this.ferns);
    this.resetBatch(this.grass);

    const treeCount = Math.max(12, Math.round(CONFIG.world.treeDensity * this.vegetationScale));
    const distantTreeCount = Math.max(10, Math.round(CONFIG.world.forestWallDensity * this.vegetationScale));
    for (let i = 0; i < treeCount; i++) this.placeTree(i, start, false);
    for (let i = 0; i < distantTreeCount; i++) this.placeTree(i, start, true);
    const grassCount = Math.max(24, Math.round(CONFIG.world.grassDensity * this.vegetationScale));
    const fernCount = Math.max(8, Math.round(CONFIG.world.fernDensity * this.vegetationScale));
    const shrubCount = Math.max(8, Math.round(CONFIG.world.bushDensity * this.vegetationScale));
    for (let i = 0; i < grassCount; i++) this.placeGroundPlant(this.grass, 31, i, start, 4.9, 11.5, 0.24, 0.72);
    for (let i = 0; i < fernCount; i++) this.placeGroundPlant(this.ferns, 47, i, start, 6.2, 15, 0.48, 1.05);
    for (let i = 0; i < shrubCount; i++) this.placeGroundPlant(this.shrubs, 61, i, start, 8.2, 25, 0.85, 2.1);
    this.flush();
  }

  getInstanceCount(): number { return this.logicalCount; }

  getLogicalPositions(): number[] { return this.logicalPositions.slice(); }

  getDebugCoordinates(): string {
    return this.logicalPositions.length >= 2
      ? `${this.logicalPositions[0].toFixed(3)},${(this.logicalPositions[1] + this.road.getOriginOffsetZ()).toFixed(3)},origin=${this.road.getOriginOffsetZ().toFixed(3)}`
      : 'empty';
  }

  private createBatchSet(variants: readonly VegetationVariant[], capacity: number): BatchSet {
    return { variants, meshes: variants.map((variant) => this.createMesh(variant, capacity)), counts: variants.map(() => 0) };
  }

  private createMesh(variant: VegetationVariant, capacity: number): InstancedMesh {
    const mesh = new InstancedMesh(variant.geometry, variant.material, capacity);
    mesh.name = `Vegetation:${variant.id}`;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.receiveShadow = true;
    mesh.count = 0;
    return mesh;
  }

  private resetBatch(batch: BatchSet): void { batch.counts.fill(0); }

  private placeTree(i: number, start: number, distant: boolean): void {
    const salt = distant ? 210 : 17;
    const key = i * 7 + salt;
    const s = start + hash01(this.road.seed + salt, this.index, key) * CONFIG.road.chunkLength;
    const side = hash01(this.road.seed + salt, this.index, key + 1) > 0.5 ? 1 : -1;
    const nearBand = hash01(this.road.seed + salt, this.index, key + 2);
    let lateral = distant
      ? side * (34 + hash01(this.road.seed + salt, this.index, key + 3) * (nearBand < 0.7 ? 110 : 390))
      : side * (8.2 + hash01(this.road.seed + salt, this.index, key + 3) * 54);
    lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
    this.road.sample(s, this.sample);
    position.copy(this.sample.position).addScaledVector(this.sample.right, lateral);
    position.y = this.road.terrainHeight(position.x, position.z);
    const young = !distant && hash01(this.road.seed + 302, this.index, key) < 0.27;
    const variantPool = young ? Math.min(4, this.treeBatches.length) : this.treeBatches.length;
    const variantIndex = Math.floor(hash01(this.road.seed + 301, this.index, key) * variantPool) % variantPool;
    const targetHeight = distant
      ? 9 + hash01(this.road.seed + 303, this.index, key) * 7
      : young ? 2.6 + hash01(this.road.seed + 304, this.index, key) * 2.8
        : 8 + hash01(this.road.seed + 305, this.index, key) * 6.5;
    const width = 0.86 + hash01(this.road.seed + 306, this.index, key) * 0.28;
    rotation.setFromAxisAngle(up, hash01(this.road.seed + 307, this.index, key) * Math.PI * 2);
    matrix.compose(position, rotation, scale.set(targetHeight * width, targetHeight, targetHeight * width));
    const instanceIndex = this.treeCounts[variantIndex]++;
    const batch = this.treeBatches[variantIndex];
    const brightness = 0.9 + hash01(this.road.seed + 308, this.index, key) * 0.14;
    tint.setRGB(brightness * 0.98, brightness, brightness * 0.97);
    for (const mesh of [batch.near, batch.mid, batch.far]) {
      mesh.setMatrixAt(instanceIndex, matrix);
      mesh.setColorAt(instanceIndex, tint);
    }
    this.record(position);
  }

  private placeGroundPlant(batch: BatchSet, salt: number, i: number, start: number,
    minLateral: number, maxLateral: number, minHeight: number, maxHeight: number): void {
    const key = salt * 997 + i * 7;
    const s = start + hash01(this.road.seed + key, this.index, 0) * CONFIG.road.chunkLength;
    const side = hash01(this.road.seed + key, this.index, 1) > 0.5 ? 1 : -1;
    let lateral = side * (minLateral + hash01(this.road.seed + key, this.index, 2) * (maxLateral - minLateral));
    lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
    this.road.sample(s, this.sample);
    position.copy(this.sample.position).addScaledVector(this.sample.right, lateral);
    position.y = this.road.terrainHeight(position.x, position.z);
    const variantIndex = Math.floor(hash01(this.road.seed + key, this.index, 3) * batch.variants.length) % batch.variants.length;
    const targetHeight = minHeight + hash01(this.road.seed + key, this.index, 4) * (maxHeight - minHeight);
    const width = 0.78 + hash01(this.road.seed + key, this.index, 5) * 0.42;
    rotation.setFromAxisAngle(up, hash01(this.road.seed + key, this.index, 6) * Math.PI * 2);
    matrix.compose(position, rotation, scale.set(targetHeight * width, targetHeight, targetHeight * width));
    const instanceIndex = batch.counts[variantIndex]++;
    const mesh = batch.meshes[variantIndex];
    mesh.setMatrixAt(instanceIndex, matrix);
    const brightness = 0.9 + hash01(this.road.seed + key + 13, this.index, i) * 0.13;
    tint.setRGB(brightness * 0.97, brightness, brightness * 0.94);
    mesh.setColorAt(instanceIndex, tint);
    this.record(position);
  }

  private record(value: Vector3): void {
    this.logicalCount++;
    if (this.logicalPositions.length < 20) this.logicalPositions.push(value.x, value.z - this.road.getOriginOffsetZ());
  }

  private flush(): void {
    for (let i = 0; i < this.treeBatches.length; i++) {
      const count = this.treeCounts[i];
      for (const mesh of [this.treeBatches[i].near, this.treeBatches[i].mid, this.treeBatches[i].far]) this.flushMesh(mesh, count);
    }
    for (const batch of [this.shrubs, this.ferns, this.grass]) {
      for (let i = 0; i < batch.meshes.length; i++) this.flushMesh(batch.meshes[i], batch.counts[i]);
    }
  }

  private flushMesh(mesh: InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (count > 0) {
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
    }
  }
}
