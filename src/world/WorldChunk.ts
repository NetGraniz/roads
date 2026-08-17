import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry,
  Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3
} from 'three';
import { CONFIG } from '../config/gameConfig';
import { hash01 } from './SeededRandom';
import { RoadGenerator, type RoadSample } from './RoadGenerator';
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

const TERRAIN_CROSS_SEGMENTS = 10;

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

export class WorldChunk {
  readonly group = new Group();
  private readonly road = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.road);
  private readonly leftShoulder = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.shoulder);
  private readonly rightShoulder = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.shoulder);
  private readonly leftTerrain = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, TERRAIN_CROSS_SEGMENTS), materials.grass);
  private readonly rightTerrain = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, TERRAIN_CROSS_SEGMENTS), materials.grass);
  private readonly dashes = new InstancedMesh(new BoxGeometry(0.16, 0.035, 3.2), materials.line, 12);
  private readonly edgeLines = new InstancedMesh(new BoxGeometry(0.12, 0.04, 3), materials.line, 48);
  private readonly trunks = new InstancedMesh(new CylinderGeometry(0.14, 0.22, 1.4, 6), materials.trunk, CONFIG.world.treeDensity);
  private readonly crowns = new InstancedMesh(new ConeGeometry(1.15, 2.8, 7), materials.leaves, CONFIG.world.treeDensity);
  private readonly rocks = new InstancedMesh(new IcosahedronGeometry(0.72, 0), materials.rock, CONFIG.world.rockDensity);
  private readonly posts = new InstancedMesh(new BoxGeometry(0.12, 1.0, 0.12), materials.post, 18);
  private readonly sampleA: RoadSample;
  private readonly sampleB: RoadSample;
  index = Number.NaN;

  constructor(private readonly roadGenerator: RoadGenerator) {
    this.sampleA = roadGenerator.sample(0);
    this.sampleB = roadGenerator.sample(0);
    this.group.add(this.leftTerrain, this.rightTerrain, this.leftShoulder, this.rightShoulder, this.road,
      this.dashes, this.edgeLines, this.trunks, this.crowns, this.rocks, this.posts);
    [this.road, this.leftShoulder, this.rightShoulder, this.leftTerrain, this.rightTerrain].forEach((mesh) => {
      mesh.receiveShadow = true;
    });
    this.trunks.castShadow = this.crowns.castShadow = true;
  }

  update(index: number): void {
    if (index === this.index) return;
    this.index = index;
    const start = index * CONFIG.road.chunkLength;
    this.updateRibbon(this.road.geometry, start, -CONFIG.road.width / 2, CONFIG.road.width / 2, 0.02);
    this.updateRibbon(this.leftShoulder.geometry, start, -CONFIG.road.width / 2 - CONFIG.road.shoulderWidth, -CONFIG.road.width / 2, 0);
    this.updateRibbon(this.rightShoulder.geometry, start, CONFIG.road.width / 2, CONFIG.road.width / 2 + CONFIG.road.shoulderWidth, 0);
    this.updateTerrain(this.leftTerrain.geometry, start, -CONFIG.world.terrainHalfWidth, -CONFIG.road.width / 2 - CONFIG.road.shoulderWidth);
    this.updateTerrain(this.rightTerrain.geometry, start, CONFIG.road.width / 2 + CONFIG.road.shoulderWidth, CONFIG.world.terrainHalfWidth);
    this.updateMarkings(start);
    this.updateScenery(start);
  }

  getBounds(target: Box3): Box3 {
    target.makeEmpty();
    for (const mesh of [this.leftTerrain, this.rightTerrain, this.leftShoulder, this.rightShoulder, this.road]) {
      if (mesh.geometry.boundingBox) target.union(mesh.geometry.boundingBox);
    }
    return target;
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
        color.setHSL(0.27 + hash01(this.roadGenerator.seed, this.index, i) * 0.025, 0.26, 0.39 + hash01(this.roadGenerator.seed + 1, this.index, i) * 0.07);
        colors.setXYZ(i, color.r, color.g, color.b);
      }
      colors.needsUpdate = true;
    }
  }

  private updateTerrain(geometry: BufferGeometry, start: number, left: number, right: number): void {
    const positions = geometry.getAttribute('position') as BufferAttribute;
    const row = TERRAIN_CROSS_SEGMENTS + 1;
    for (let longitudinal = 0; longitudinal <= CONFIG.road.chunkSegments; longitudinal++) {
      const s = start + longitudinal / CONFIG.road.chunkSegments * CONFIG.road.chunkLength;
      const sample = this.roadGenerator.sample(s, this.sampleA);
      for (let cross = 0; cross <= TERRAIN_CROSS_SEGMENTS; cross++) {
        const offset = left + (right - left) * cross / TERRAIN_CROSS_SEGMENTS;
        const x = sample.position.x + sample.right.x * offset;
        const z = sample.position.z + sample.right.z * offset;
        positions.setXYZ(longitudinal * row + cross, x, this.roadGenerator.terrainHeight(x, z) - 0.04, z);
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
    for (let i = 0; i < colors.count; i++) {
      color.setHSL(0.27 + hash01(this.roadGenerator.seed, this.index, i) * 0.025, 0.26,
        0.39 + hash01(this.roadGenerator.seed + 1, this.index, i) * 0.07);
      colors.setXYZ(i, color.r, color.g, color.b);
    }
    colors.needsUpdate = true;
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
    for (let i = 0; i < 24; i++) {
      const s = start + 1.5 + i * 3;
      this.setRoadInstance(this.edgeLines, i * 2, s, -CONFIG.road.width / 2 + 0.28, tempScale.set(1, 1, 1));
      this.setRoadInstance(this.edgeLines, i * 2 + 1, s, CONFIG.road.width / 2 - 0.28, tempScale.set(1, 1, 1));
    }
    this.dashes.instanceMatrix.needsUpdate = this.edgeLines.instanceMatrix.needsUpdate = true;
    this.dashes.computeBoundingBox(); this.dashes.computeBoundingSphere();
    this.edgeLines.computeBoundingBox(); this.edgeLines.computeBoundingSphere();
  }

  private updateScenery(start: number): void {
    for (let i = 0; i < CONFIG.world.treeDensity; i++) {
      const s = start + hash01(this.roadGenerator.seed, this.index, i * 5) * CONFIG.road.chunkLength;
      const side = hash01(this.roadGenerator.seed, this.index, i * 5 + 1) > 0.5 ? 1 : -1;
      const lateral = side * (11 + hash01(this.roadGenerator.seed, this.index, i * 5 + 2) * 60);
      const sample = this.roadGenerator.sample(s, this.sampleA);
      tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
      tempPosition.y = this.roadGenerator.terrainHeight(tempPosition.x, tempPosition.z);
      const size = 0.78 + hash01(this.roadGenerator.seed, this.index, i * 5 + 3) * 0.75;
      tempMatrix.compose(tempPosition.setY(tempPosition.y + 0.7 * size), tempQuat.identity(), tempScale.set(size, size, size));
      this.trunks.setMatrixAt(i, tempMatrix);
      tempPosition.y += 1.75 * size;
      tempMatrix.compose(tempPosition, tempQuat.identity(), tempScale.set(size, size, size));
      this.crowns.setMatrixAt(i, tempMatrix);
    }
    for (let i = 0; i < CONFIG.world.rockDensity; i++) {
      const s = start + hash01(this.roadGenerator.seed + 4, this.index, i * 3) * CONFIG.road.chunkLength;
      const side = hash01(this.roadGenerator.seed + 4, this.index, i * 3 + 1) > 0.5 ? 1 : -1;
      const lateral = side * (9 + hash01(this.roadGenerator.seed + 4, this.index, i * 3 + 2) * 72);
      const sample = this.roadGenerator.sample(s, this.sampleA);
      tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
      tempPosition.y = this.roadGenerator.terrainHeight(tempPosition.x, tempPosition.z) + 0.35;
      const size = 0.35 + hash01(this.roadGenerator.seed + 8, this.index, i) * 0.9;
      tempQuat.setFromAxisAngle(up, hash01(this.roadGenerator.seed + 9, this.index, i) * Math.PI);
      tempMatrix.compose(tempPosition, tempQuat, tempScale.set(size, size * 0.7, size * 1.15));
      this.rocks.setMatrixAt(i, tempMatrix);
    }
    for (let i = 0; i < 9; i++) {
      const s = start + 4 + i * 8;
      this.setRoadInstance(this.posts, i * 2, s, -CONFIG.road.width / 2 - 1.15, tempScale.set(1, 1, 1));
      this.setRoadInstance(this.posts, i * 2 + 1, s, CONFIG.road.width / 2 + 1.15, tempScale.set(1, 1, 1));
    }
    this.trunks.instanceMatrix.needsUpdate = this.crowns.instanceMatrix.needsUpdate = true;
    this.rocks.instanceMatrix.needsUpdate = this.posts.instanceMatrix.needsUpdate = true;
    for (const mesh of [this.trunks, this.crowns, this.rocks, this.posts]) {
      mesh.computeBoundingBox(); mesh.computeBoundingSphere();
    }
  }
}
