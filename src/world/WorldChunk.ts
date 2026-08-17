import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry,
  Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3
} from 'three';
import { CONFIG, type GraphicsProfile } from '../config/gameConfig';
import { hash01 } from './SeededRandom';
import { RoadGenerator, type RoadSample } from './RoadGenerator';
import { RoadsideFeature } from './RoadsideFeature';
import { materials } from './WorldMaterials';

const tempMatrix = new Matrix4();
const tempPosition = new Vector3();
const tempScale = new Vector3();
const tempQuat = new Quaternion();
const up = new Vector3(0, 1, 0);
const color = new Color();

function ribbonGeometry(segments: number): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array((segments + 1) * 2 * 3), 3));
  geometry.setIndex(Array.from({ length: segments * 6 }, (_, i) => {
    const q = Math.floor(i / 6); const k = i % 6;
    return [q * 2, q * 2 + 1, q * 2 + 2, q * 2 + 2, q * 2 + 1, q * 2 + 3][k];
  }));
  return geometry;
}

const NEAR_CROSS_SEGMENTS = 10;
const MID_CROSS_SEGMENTS = 6;
const FAR_CROSS_SEGMENTS = 5;

function terrainGeometry(longSegments: number, crossSegments: number): BufferGeometry {
  const geometry = new BufferGeometry();
  const row = crossSegments + 1;
  geometry.setAttribute('position', new BufferAttribute(new Float32Array((longSegments + 1) * row * 3), 3));
  const indices: number[] = [];
  for (let longitudinal = 0; longitudinal < longSegments; longitudinal++) {
    for (let cross = 0; cross < crossSegments; cross++) {
      const a = longitudinal * row + cross;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, c, c, b, d);
    }
  }
  geometry.setIndex(indices);
  return geometry;
}

function irregularConeGeometry(radius: number, height: number, segments: number, phase: number): BufferGeometry {
  const geometry = new ConeGeometry(radius, height, segments, 3);
  const positions = geometry.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const angle = Math.atan2(z, x);
    const variation = 1 + Math.sin(angle * 3 + phase) * 0.08 + Math.sin(angle * 5 - phase) * 0.045;
    positions.setX(i, x * variation);
    positions.setZ(i, z * variation);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

const sharedGeometry = {
  dash: new BoxGeometry(0.16, 0.035, 3.2),
  trunk: new CylinderGeometry(0.15, 0.24, 2.2, 7),
  crownLow: irregularConeGeometry(1.28, 2.7, 9, 0.4),
  crownMid: irregularConeGeometry(1.02, 2.4, 8, 1.7),
  crownTop: irregularConeGeometry(0.72, 2.0, 7, 2.8),
  forestWall: irregularConeGeometry(2.1, 6.5, 7, 1.1),
  grass: new ConeGeometry(0.16, 0.8, 3),
  fern: new ConeGeometry(0.55, 0.38, 7),
  bush: new IcosahedronGeometry(0.7, 0),
  flower: new IcosahedronGeometry(0.075, 0),
  rock: new IcosahedronGeometry(0.72, 0),
  post: new BoxGeometry(0.12, 1.0, 0.12)
};

export class WorldChunk {
  readonly group = new Group();
  private readonly road = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.road);
  private readonly leftShoulder = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.shoulder);
  private readonly rightShoulder = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.shoulder);
  private readonly leftVerge = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.verge);
  private readonly rightVerge = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.verge);
  private readonly leftTerrain = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, NEAR_CROSS_SEGMENTS), materials.grass);
  private readonly rightTerrain = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, NEAR_CROSS_SEGMENTS), materials.grass);
  private readonly leftMidTerrain = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, MID_CROSS_SEGMENTS), materials.midGrass);
  private readonly rightMidTerrain = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, MID_CROSS_SEGMENTS), materials.midGrass);
  private readonly leftFarTerrain = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, FAR_CROSS_SEGMENTS), materials.farGrass);
  private readonly rightFarTerrain = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, FAR_CROSS_SEGMENTS), materials.farGrass);
  private readonly leftSkirt = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.farGrass);
  private readonly rightSkirt = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.farGrass);
  private readonly dashes = new InstancedMesh(sharedGeometry.dash, materials.line, 12);
  private readonly leftEdge = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.line);
  private readonly rightEdge = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.line);
  private readonly trunks = new InstancedMesh(sharedGeometry.trunk, materials.trunk, CONFIG.world.treeDensity);
  private readonly crownLow = new InstancedMesh(sharedGeometry.crownLow, materials.leaves, CONFIG.world.treeDensity);
  private readonly crownMid = new InstancedMesh(sharedGeometry.crownMid, materials.leaves, CONFIG.world.treeDensity);
  private readonly crownTop = new InstancedMesh(sharedGeometry.crownTop, materials.leaves, CONFIG.world.treeDensity);
  private readonly forestWall = new InstancedMesh(sharedGeometry.forestWall, materials.forest, CONFIG.world.forestWallDensity);
  private readonly grassTufts = new InstancedMesh(sharedGeometry.grass, materials.grassBlades, CONFIG.world.grassDensity);
  private readonly ferns = new InstancedMesh(sharedGeometry.fern, materials.fern, CONFIG.world.fernDensity);
  private readonly bushes = new InstancedMesh(sharedGeometry.bush, materials.bush, CONFIG.world.bushDensity);
  private readonly flowers = new InstancedMesh(sharedGeometry.flower, materials.flower, CONFIG.world.flowerDensity);
  private readonly rocks = new InstancedMesh(sharedGeometry.rock, materials.rock, CONFIG.world.rockDensity);
  private readonly posts = new InstancedMesh(sharedGeometry.post, materials.post, 18);
  private readonly sampleA: RoadSample;
  private readonly sampleB: RoadSample;
  private readonly roadsideFeature: RoadsideFeature;
  private vegetationScale = 1;
  private shadows = true;
  index = Number.NaN;

  constructor(private readonly roadGenerator: RoadGenerator) {
    this.sampleA = roadGenerator.sample(0);
    this.sampleB = roadGenerator.sample(0);
    this.roadsideFeature = new RoadsideFeature(roadGenerator);
    this.group.add(this.leftFarTerrain, this.rightFarTerrain, this.leftMidTerrain, this.rightMidTerrain,
      this.leftTerrain, this.rightTerrain, this.leftSkirt, this.rightSkirt,
      this.leftVerge, this.rightVerge, this.leftShoulder, this.rightShoulder, this.road,
      this.dashes, this.leftEdge, this.rightEdge, this.trunks, this.crownLow, this.crownMid, this.crownTop, this.forestWall,
      this.grassTufts, this.ferns, this.bushes, this.flowers, this.rocks, this.posts);
    this.group.add(this.roadsideFeature.group);
    [this.road, this.leftShoulder, this.rightShoulder, this.leftVerge, this.rightVerge, this.leftTerrain, this.rightTerrain].forEach((mesh) => {
      mesh.receiveShadow = true;
    });
    for (const mesh of [this.trunks, this.crownLow, this.crownMid, this.crownTop, this.grassTufts, this.ferns, this.bushes]) {
      mesh.instanceMatrix.setUsage(35048);
    }
  }

  setQuality(profile: GraphicsProfile): void {
    if (this.vegetationScale === profile.vegetationScale && this.shadows === profile.shadows) return;
    this.vegetationScale = profile.vegetationScale;
    this.shadows = profile.shadows;
    this.index = Number.NaN;
  }

  setLod(distanceInChunks: number): void {
    const near = distanceInChunks <= 1;
    const mid = distanceInChunks <= 3;
    const treeRange = distanceInChunks <= 6;
    this.grassTufts.visible = this.flowers.visible = near;
    this.ferns.visible = this.bushes.visible = mid;
    this.trunks.visible = this.crownLow.visible = this.crownMid.visible = this.crownTop.visible = treeRange;
    const casts = this.shadows && near;
    this.trunks.castShadow = this.crownLow.castShadow = this.crownMid.castShadow = this.crownTop.castShadow = casts;
    this.roadsideFeature.setLod(distanceInChunks);
  }

  update(index: number, force = false): void {
    if (!force && index === this.index) return;
    this.index = index;
    const start = index * CONFIG.road.chunkLength;
    this.updateRibbon(this.road.geometry, start, -CONFIG.road.width / 2, CONFIG.road.width / 2, 0.02);
    const gravelWidth = Math.min(1.05, CONFIG.road.shoulderWidth);
    this.updateRibbon(this.leftShoulder.geometry, start, -CONFIG.road.width / 2 - gravelWidth, -CONFIG.road.width / 2, 0);
    this.updateRibbon(this.rightShoulder.geometry, start, CONFIG.road.width / 2, CONFIG.road.width / 2 + gravelWidth, 0);
    this.updateRibbon(this.leftVerge.geometry, start, -CONFIG.road.width / 2 - CONFIG.road.shoulderWidth, -CONFIG.road.width / 2 - gravelWidth, -0.015, true);
    this.updateRibbon(this.rightVerge.geometry, start, CONFIG.road.width / 2 + gravelWidth, CONFIG.road.width / 2 + CONFIG.road.shoulderWidth, -0.015, true);
    const verge = CONFIG.road.width / 2 + CONFIG.road.shoulderWidth;
    this.updateTerrain(this.leftTerrain.geometry, start, -CONFIG.world.nearTerrainRadius, -verge, NEAR_CROSS_SEGMENTS);
    this.updateTerrain(this.rightTerrain.geometry, start, verge, CONFIG.world.nearTerrainRadius, NEAR_CROSS_SEGMENTS);
    this.updateTerrain(this.leftMidTerrain.geometry, start, -CONFIG.world.midTerrainRadius, -CONFIG.world.nearTerrainRadius, MID_CROSS_SEGMENTS);
    this.updateTerrain(this.rightMidTerrain.geometry, start, CONFIG.world.nearTerrainRadius, CONFIG.world.midTerrainRadius, MID_CROSS_SEGMENTS);
    this.updateTerrain(this.leftFarTerrain.geometry, start, -CONFIG.world.farTerrainRadius, -CONFIG.world.midTerrainRadius, FAR_CROSS_SEGMENTS);
    this.updateTerrain(this.rightFarTerrain.geometry, start, CONFIG.world.midTerrainRadius, CONFIG.world.farTerrainRadius, FAR_CROSS_SEGMENTS);
    this.updateSkirt(this.leftSkirt.geometry, start, -CONFIG.world.farTerrainRadius);
    this.updateSkirt(this.rightSkirt.geometry, start, CONFIG.world.farTerrainRadius);
    this.updateMarkings(start);
    this.roadsideFeature.update(index, start);
    this.updateScenery(start);
  }

  getBounds(target: Box3): Box3 {
    target.makeEmpty();
    for (const mesh of [this.leftFarTerrain, this.rightFarTerrain, this.leftMidTerrain, this.rightMidTerrain,
      this.leftTerrain, this.rightTerrain, this.leftSkirt, this.rightSkirt,
      this.leftVerge, this.rightVerge, this.leftShoulder, this.rightShoulder, this.road]) {
      if (mesh.geometry.boundingBox) target.union(mesh.geometry.boundingBox);
    }
    return target;
  }

  getVegetationInstanceCount(): number {
    return this.trunks.count + this.crownLow.count + this.crownMid.count + this.crownTop.count +
      this.forestWall.count + this.grassTufts.count + this.ferns.count + this.bushes.count +
      this.flowers.count + this.rocks.count;
  }

  getRoadsideFeatureCount(): number { return this.roadsideFeature.getCount(); }

  getVegetationLogicalPositions(): number[] {
    const positions: number[] = [];
    const originZ = this.roadGenerator.getOriginOffsetZ();
    for (const mesh of [this.trunks, this.forestWall, this.bushes, this.rocks]) {
      const count = Math.min(mesh.count, 5);
      for (let i = 0; i < count; i++) {
        mesh.getMatrixAt(i, tempMatrix);
        positions.push(tempMatrix.elements[12], tempMatrix.elements[14] - originZ);
      }
    }
    return positions;
  }

  getVegetationDebugCoordinates(): string {
    this.bushes.getMatrixAt(0, tempMatrix);
    return `${tempMatrix.elements[12].toFixed(3)},${tempMatrix.elements[14].toFixed(3)},origin=${this.roadGenerator.getOriginOffsetZ().toFixed(3)}`;
  }

  dispose(): void {
    for (const mesh of [this.road, this.leftShoulder, this.rightShoulder, this.leftVerge, this.rightVerge,
      this.leftTerrain, this.rightTerrain, this.leftMidTerrain, this.rightMidTerrain,
      this.leftFarTerrain, this.rightFarTerrain, this.leftSkirt, this.rightSkirt,
      this.leftEdge, this.rightEdge]) mesh.geometry.dispose();
    this.roadsideFeature.dispose();
  }

  private updateRibbon(geometry: BufferGeometry, start: number, left: number, right: number, lift: number, terrain = false): void {
    const attr = geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i <= CONFIG.road.chunkSegments; i++) {
      const s = start + i / CONFIG.road.chunkSegments * CONFIG.road.chunkLength;
      const sample = this.roadGenerator.sample(s, this.sampleA);
      for (let side = 0; side < 2; side++) {
        const offset = side === 0 ? left : right;
        const x = sample.position.x + sample.right.x * offset;
        const z = sample.position.z + sample.right.z * offset;
        const y = terrain ? this.roadGenerator.terrainHeight(x, z) : sample.position.y + lift;
        attr.setXYZ(i * 2 + side, x, y, z);
      }
    }
    attr.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    if (terrain) {
      let colors = geometry.getAttribute('color') as BufferAttribute | undefined;
      if (!colors) { colors = new BufferAttribute(new Float32Array(attr.count * 3), 3); geometry.setAttribute('color', colors); }
      for (let i = 0; i < colors.count; i++) {
        color.setHSL(0.275 + hash01(this.roadGenerator.seed, this.index, i) * 0.02, 0.3, 0.27 + hash01(this.roadGenerator.seed + 1, this.index, i) * 0.055);
        colors.setXYZ(i, color.r, color.g, color.b);
      }
      colors.needsUpdate = true;
    }
  }

  private updateTerrain(geometry: BufferGeometry, start: number, left: number, right: number, crossSegments: number): void {
    const positions = geometry.getAttribute('position') as BufferAttribute;
    const row = crossSegments + 1;
    for (let longitudinal = 0; longitudinal <= CONFIG.road.chunkSegments; longitudinal++) {
      const s = start + longitudinal / CONFIG.road.chunkSegments * CONFIG.road.chunkLength;
      const sample = this.roadGenerator.sample(s, this.sampleA);
      for (let cross = 0; cross <= crossSegments; cross++) {
        const offset = left + (right - left) * cross / crossSegments;
        const x = sample.position.x + sample.right.x * offset;
        const z = sample.position.z + sample.right.z * offset;
        positions.setXYZ(longitudinal * row + cross, x, this.roadGenerator.terrainHeight(x, z) - 0.015, z);
      }
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    let colors = geometry.getAttribute('color') as BufferAttribute | undefined;
    if (!colors) {
      colors = new BufferAttribute(new Float32Array(positions.count * 3), 3);
      geometry.setAttribute('color', colors);
    }
    const normals = geometry.getAttribute('normal') as BufferAttribute;
    for (let i = 0; i < colors.count; i++) {
      const slope = 1 - Math.max(0, normals.getY(i));
      const height = positions.getY(i);
      const variation = hash01(this.roadGenerator.seed + 1, this.index, i);
      color.setHSL(0.275 - slope * 0.055 + variation * 0.018, 0.33 - slope * 0.08,
        0.23 + variation * 0.06 + Math.max(-0.02, Math.min(0.02, height * 0.003)) - slope * 0.055);
      colors.setXYZ(i, color.r, color.g, color.b);
    }
    colors.needsUpdate = true;
  }

  private updateSkirt(geometry: BufferGeometry, start: number, lateral: number): void {
    const positions = geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i <= CONFIG.road.chunkSegments; i++) {
      const s = start + i / CONFIG.road.chunkSegments * CONFIG.road.chunkLength;
      const sample = this.roadGenerator.sample(s, this.sampleA);
      const x = sample.position.x + sample.right.x * lateral;
      const z = sample.position.z + sample.right.z * lateral;
      const top = this.roadGenerator.terrainHeight(x, z);
      positions.setXYZ(i * 2, x, top, z);
      positions.setXYZ(i * 2 + 1, x, top - 28, z);
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }

  private setRoadInstance(mesh: InstancedMesh, i: number, s: number, lateral: number, scale: Vector3): void {
    const sample = this.roadGenerator.sample(s, this.sampleB);
    tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
    tempPosition.y += 0.08;
    tempQuat.setFromAxisAngle(up, sample.heading);
    tempMatrix.compose(tempPosition, tempQuat, scale);
    mesh.setMatrixAt(i, tempMatrix);
  }

  private updateMarkings(start: number): void {
    for (let i = 0; i < 12; i++) this.setRoadInstance(this.dashes, i, start + 3 + i * 6, 0, tempScale.set(1, 1, 1));
    this.updateRibbon(this.leftEdge.geometry, start, -CONFIG.road.width / 2 + 0.2, -CONFIG.road.width / 2 + 0.32, 0.065);
    this.updateRibbon(this.rightEdge.geometry, start, CONFIG.road.width / 2 - 0.32, CONFIG.road.width / 2 - 0.2, 0.065);
    this.dashes.instanceMatrix.needsUpdate = true;
    this.dashes.computeBoundingBox(); this.dashes.computeBoundingSphere();
  }

  private updateScenery(start: number): void {
    const treeCount = Math.max(12, Math.round(CONFIG.world.treeDensity * this.vegetationScale));
    const wallCount = Math.max(12, Math.round(CONFIG.world.forestWallDensity * this.vegetationScale));
    const grassCount = Math.max(24, Math.round(CONFIG.world.grassDensity * this.vegetationScale));
    const fernCount = Math.max(8, Math.round(CONFIG.world.fernDensity * this.vegetationScale));
    const bushCount = Math.max(8, Math.round(CONFIG.world.bushDensity * this.vegetationScale));
    const flowerCount = Math.round(CONFIG.world.flowerDensity * this.vegetationScale);
    this.trunks.count = this.crownLow.count = this.crownMid.count = this.crownTop.count = treeCount;
    this.forestWall.count = wallCount;
    this.grassTufts.count = grassCount;
    this.ferns.count = fernCount;
    this.bushes.count = bushCount;
    this.flowers.count = flowerCount;
    for (let i = 0; i < treeCount; i++) {
      const s = start + hash01(this.roadGenerator.seed, this.index, i * 5) * CONFIG.road.chunkLength;
      const side = hash01(this.roadGenerator.seed, this.index, i * 5 + 1) > 0.5 ? 1 : -1;
      const zone = hash01(this.roadGenerator.seed + 17, this.index, i);
      let lateral = side * (zone < 0.22 ? 7.5 + zone * 18 : 11.5 + hash01(this.roadGenerator.seed, this.index, i * 5 + 2) * 50);
      lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
      const sample = this.roadGenerator.sample(s, this.sampleA);
      tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
      tempPosition.y = this.roadGenerator.terrainHeight(tempPosition.x, tempPosition.z);
      const size = 0.72 + hash01(this.roadGenerator.seed, this.index, i * 5 + 3) * 1.05;
      const width = 0.75 + hash01(this.roadGenerator.seed + 11, this.index, i) * 0.42;
      const rotation = hash01(this.roadGenerator.seed + 12, this.index, i) * Math.PI * 2;
      tempQuat.setFromAxisAngle(up, rotation);
      tempMatrix.compose(tempPosition.setY(tempPosition.y + 1.1 * size), tempQuat, tempScale.set(size * width, size, size * width));
      this.trunks.setMatrixAt(i, tempMatrix);
      this.trunks.setColorAt(i, color.set(0x4b3a2b));
      color.setHSL(0.29 + hash01(this.roadGenerator.seed + 14, this.index, i) * 0.025, 0.34, 0.27 + hash01(this.roadGenerator.seed + 15, this.index, i) * 0.07);
      for (const [mesh, y, scale] of [[this.crownLow, 2.35, 1], [this.crownMid, 3.65, 0.88], [this.crownTop, 4.72, 0.67]] as const) {
        tempPosition.y = this.roadGenerator.terrainHeight(tempPosition.x, tempPosition.z) + y * size;
        tempMatrix.compose(tempPosition, tempQuat, tempScale.set(size * width * scale, size * scale, size * width * scale));
        mesh.setMatrixAt(i, tempMatrix);
        mesh.setColorAt(i, color);
      }
    }
    for (let i = 0; i < wallCount; i++) this.placeForestWall(i, start);
    for (let i = 0; i < grassCount; i++) this.placePlant(this.grassTufts, 31, i, start, 4.9, 10.5, 0.24, 0.8, 0.68, 0.34, 0.26);
    for (let i = 0; i < fernCount; i++) this.placePlant(this.ferns, 47, i, start, 6.1, 14, 0.18, 0.72, 0.65, 0.32, 0.25);
    for (let i = 0; i < bushCount; i++) this.placePlant(this.bushes, 61, i, start, 8.5, 23, 0.55, 1.35, 1.1, 0.31, 0.24);
    for (let i = 0; i < flowerCount; i++) this.placePlant(this.flowers, 79, i, start, 5.1, 8.8, 0.52, 0.18, 0.8, i % 3 === 0 ? 0.14 : 0.12, 0.78);
    const rockCount = Math.max(5, Math.round(CONFIG.world.rockDensity * this.vegetationScale));
    this.rocks.count = rockCount;
    for (let i = 0; i < rockCount; i++) {
      const s = start + hash01(this.roadGenerator.seed + 4, this.index, i * 3) * CONFIG.road.chunkLength;
      const side = hash01(this.roadGenerator.seed + 4, this.index, i * 3 + 1) > 0.5 ? 1 : -1;
      let lateral = side * (9 + hash01(this.roadGenerator.seed + 4, this.index, i * 3 + 2) * 72);
      lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
      const sample = this.roadGenerator.sample(s, this.sampleA);
      tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
      tempPosition.y = this.roadGenerator.terrainHeight(tempPosition.x, tempPosition.z) + 0.35;
      const size = 0.35 + hash01(this.roadGenerator.seed + 8, this.index, i) * 0.9;
      tempQuat.setFromAxisAngle(up, hash01(this.roadGenerator.seed + 9, this.index, i) * Math.PI);
      tempMatrix.compose(tempPosition, tempQuat, tempScale.set(size, size * 0.7, size * 1.15));
      this.rocks.setMatrixAt(i, tempMatrix);
      color.setHSL(0.27, 0.04, 0.34 + hash01(this.roadGenerator.seed + 10, this.index, i) * 0.1);
      this.rocks.setColorAt(i, color);
    }
    for (let i = 0; i < 9; i++) {
      const s = start + 4 + i * 8;
      this.setRoadInstance(this.posts, i * 2, s, -CONFIG.road.width / 2 - 1.15, tempScale.set(1, 1, 1));
      this.setRoadInstance(this.posts, i * 2 + 1, s, CONFIG.road.width / 2 + 1.15, tempScale.set(1, 1, 1));
    }
    for (const mesh of [this.trunks, this.crownLow, this.crownMid, this.crownTop, this.forestWall,
      this.grassTufts, this.ferns, this.bushes, this.flowers, this.rocks, this.posts]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingBox(); mesh.computeBoundingSphere();
    }
  }

  private placePlant(mesh: InstancedMesh, typeSalt: number, i: number, start: number, minLateral: number, maxLateral: number,
    yOffset: number, baseScale: number, width: number, hue: number, lightness: number): void {
    const key = 300 + typeSalt * 997 + i * 7;
    const s = start + hash01(this.roadGenerator.seed + key, this.index, 0) * CONFIG.road.chunkLength;
    const side = hash01(this.roadGenerator.seed + key, this.index, 1) > 0.5 ? 1 : -1;
    let lateral = side * (minLateral + hash01(this.roadGenerator.seed + key, this.index, 2) * (maxLateral - minLateral));
    lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
    const sample = this.roadGenerator.sample(s, this.sampleA);
    tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
    tempPosition.y = this.roadGenerator.terrainHeight(tempPosition.x, tempPosition.z) + yOffset;
    const size = baseScale * (0.72 + hash01(this.roadGenerator.seed + key, this.index, 3) * 0.72);
    tempQuat.setFromAxisAngle(up, hash01(this.roadGenerator.seed + key, this.index, 4) * Math.PI * 2);
    tempMatrix.compose(tempPosition, tempQuat, tempScale.set(size * width, size, size * width));
    mesh.setMatrixAt(i, tempMatrix);
    color.setHSL(hue + hash01(this.roadGenerator.seed + key, this.index, 5) * 0.025, 0.36, lightness + hash01(this.roadGenerator.seed + key, this.index, 6) * 0.08);
    mesh.setColorAt(i, color);
  }

  private placeForestWall(i: number, start: number): void {
    const s = start + hash01(this.roadGenerator.seed + 210, this.index, i * 3) * CONFIG.road.chunkLength;
    const side = i % 2 === 0 ? 1 : -1;
    const band = hash01(this.roadGenerator.seed + 215, this.index, i);
    let lateral = side * (band < 0.62
      ? 34 + hash01(this.roadGenerator.seed + 211, this.index, i) * 92
      : 150 + hash01(this.roadGenerator.seed + 216, this.index, i) * 360);
    lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
    const sample = this.roadGenerator.sample(s, this.sampleA);
    tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
    const size = 0.95 + hash01(this.roadGenerator.seed + 212, this.index, i) * 1.15;
    tempPosition.y = this.roadGenerator.terrainHeight(tempPosition.x, tempPosition.z) + 3.25 * size;
    tempQuat.setFromAxisAngle(up, hash01(this.roadGenerator.seed + 213, this.index, i) * Math.PI * 2);
    tempMatrix.compose(tempPosition, tempQuat, tempScale.set(size * 1.15, size, size));
    this.forestWall.setMatrixAt(i, tempMatrix);
    color.setHSL(0.31, 0.34, 0.21 + hash01(this.roadGenerator.seed + 214, this.index, i) * 0.06);
    this.forestWall.setColorAt(i, color);
  }
}
