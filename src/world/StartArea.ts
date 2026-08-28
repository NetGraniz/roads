import {
  BufferAttribute, BufferGeometry, Color, Euler, Group, InstancedMesh, Matrix4, Mesh,
  type Material, PointLight, Quaternion, Vector3
} from 'three';
import { CONFIG } from '../config/gameConfig';
import type { RoadGenerator } from './RoadGenerator';
import { proceduralVegetationFactory, type VegetationGeometry } from './ProceduralVegetationFactory';
import { hash01 } from './SeededRandom';
import { materials } from './WorldMaterials';
import { LandmarkBuildContext, type LandmarkBuildSink } from './roadside/RoadsideLandmarkBuilder';
import {
  landmarkGeometries, landmarkMaterials, type LandmarkGeometryKey, type LandmarkMaterialKey
} from './roadside/RoadsideLandmarkResources';
import type { RoadsideLandmarkPlacement } from './roadside/RoadsideLandmarkTypes';
import { dinerMotelBuilder } from './roadside/landmarks/DinerMotel';
import { gasStationBuilder } from './roadside/landmarks/GasStation';
import { START_CLOSURE_BLOCKER_Z } from './StartAreaCollision';

const BATCH_CAPACITY = 160;
const tempPosition = new Vector3();
const tempScale = new Vector3();
const tempEuler = new Euler();
const tempQuaternion = new Quaternion();
const tempMatrix = new Matrix4();
const up = new Vector3(0, 1, 0);

interface StaticBatch { mesh: InstancedMesh; count: number }
interface VegetationPlacement {
  variant: VegetationGeometry;
  x: number;
  z: number;
  height: number;
  width: number;
  yaw: number;
  castShadow: boolean;
}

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
    // Start-hub paving is part of the road surface, so it must use the exact
    // procedural road material instead of the similarly coloured landmark one.
    const sharedMaterial = material === 'asphalt' ? materials.road : landmarkMaterials[material];
    const mesh = new InstancedMesh(landmarkGeometries[geometry], sharedMaterial, BATCH_CAPACITY);
    mesh.name = `StartHub ${key}`;
    mesh.count = 0;
    const batch = { mesh, count: 0 };
    this.batches.set(key, batch);
    this.group.add(mesh);
    return batch;
  }
}

/** Applies measured category corrections without scaling the player car, doors, cones, or the whole hub. */
class MetricStartHubSink implements LandmarkBuildSink {
  constructor(private readonly sink: LandmarkBuildSink, private readonly structurePlanScale: number,
    private readonly parkedCarAnchorX: number, private readonly parkedCarAnchorZ: number) {}

  primitive(geometry: LandmarkGeometryKey, material: LandmarkMaterialKey,
    x: number, y: number, z: number, sx: number, sy: number, sz: number,
    rx = 0, ry = 0, rz = 0): void {
    const structure = geometry === 'gable'
      || (geometry === 'box' && sy >= 3 && sx >= 7)
      || (material === 'roof' && sx >= 7)
      || (material === 'cream' && sx >= 9 && sy < 0.7);
    const canopyColumn = geometry === 'cylinder' && material === 'dark' && sy >= 3;
    const fuelPump = geometry === 'box' && material === 'metal' && sy >= 1.4 && sy <= 1.8 && sx < 1;
    const signBoard = geometry === 'box' && material === 'sign' && sx >= 2 && sy >= 0.8;
    const signPost = geometry === 'cylinder' && material === 'fence' && sy >= 3 && sy <= 3.6;
    const parkedCar = material === 'carRed' || material === 'carBlue' || material === 'carGreen';
    const parkedCarWheel = material === 'rubber';

    if (parkedCar || parkedCarWheel) {
      const planX = parkedCar ? 1.22 : 1.1;
      const planZ = parkedCar ? 1.09 : 1.1;
      this.sink.primitive(geometry, material,
        this.parkedCarAnchorX + (x - this.parkedCarAnchorX) * 1.22,
        y * 1.1,
        this.parkedCarAnchorZ + (z - this.parkedCarAnchorZ) * 1.09,
        sx * planX, sy * 1.1, sz * planZ, rx, ry, rz);
      return;
    }

    if (structure) {
      this.sink.primitive(geometry, material, x * 1.025, y * 1.16, z * 1.025,
        sx * this.structurePlanScale, sy * 1.16, sz * this.structurePlanScale, rx, ry, rz);
      return;
    }
    if (canopyColumn) {
      this.sink.primitive(geometry, material, x * 1.025, y * 1.18, z * 1.025,
        sx, sy * 1.18, sz, rx, ry, rz);
      return;
    }
    if (fuelPump) {
      this.sink.primitive(geometry, material, x, y * 1.08, z, sx, sy * 1.08, sz, rx, ry, rz);
      return;
    }
    if (signBoard) {
      this.sink.primitive(geometry, material, x, y * 1.14, z,
        sx * 1.12, sy * 1.14, sz, rx, ry, rz);
      return;
    }
    if (signPost) {
      this.sink.primitive(geometry, material, x, y * 1.14, z, sx, sy * 1.14, sz, rx, ry, rz);
      return;
    }
    this.sink.primitive(geometry, material, x, y, z, sx, sy, sz, rx, ry, rz);
  }

  light(x: number, y: number, z: number, color: number, intensity = 1): void {
    this.sink.light(x, y, z, color, intensity);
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

    this.buildGroundAndBackRoad(road);
    this.buildGasStation();
    this.buildMotel();
    this.buildForestFrame(road);
  }

  shiftOrigin(deltaZ: number): void { this.group.position.z += deltaZ; }

  updateLighting(nightFactor: number, roadDistance: number): void {
    const localNightFactor = roadDistance < 420 ? nightFactor : 0;
    for (const batch of this.batches) batch.updateLighting(localNightFactor);
  }

  private buildGroundAndBackRoad(road: RoadGenerator): void {
    this.group.add(this.createBackTerrain(road));

    const roadStart = -0.75;
    const roadEnd = 760;
    const halfRoad = CONFIG.road.width * 0.5;
    const gravelWidth = Math.min(1.05, CONFIG.road.shoulderWidth);
    const fullSpan: readonly [number, number][] = [[roadStart, roadEnd]];
    this.group.add(
      this.createBackRibbon(road, -halfRoad, halfRoad, fullSpan, 0.04, materials.road, 'Start hub shared road asphalt'),
      this.createBackRibbon(road, -halfRoad - gravelWidth, -halfRoad, fullSpan, 0.02,
        materials.shoulder, 'Start hub left shoulder'),
      this.createBackRibbon(road, halfRoad, halfRoad + gravelWidth, fullSpan, 0.02,
        materials.shoulder, 'Start hub right shoulder'),
      this.createBackRibbon(road, -halfRoad + 0.2, -halfRoad + 0.31, fullSpan, 0.085,
        materials.line, 'Start hub left edge line'),
      this.createBackRibbon(road, halfRoad - 0.31, halfRoad - 0.2, fullSpan, 0.085,
        materials.line, 'Start hub right edge line')
    );
    const dashSpans: [number, number][] = [];
    for (let z = 3; z < 758; z += 6) dashSpans.push([z - 1.6, z + 1.6]);
    this.group.add(this.createBackRibbon(road, -0.08, 0.08, dashSpans, 0.085,
      materials.line, 'Start hub center dashes'));

    const decor = new StartHubBatch('Start hub road and props');

    // The old highway visibly continues behind a physical-looking closure.
    const blockerZ = START_CLOSURE_BLOCKER_Z;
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
    gasStationBuilder.build(new LandmarkBuildContext(placement, 'near', 0.72,
      new MetricStartHubSink(batch, 1.12, 5.3, -5.7)));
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
    dinerMotelBuilder.build(new LandmarkBuildContext(placement, 'near', 0.62,
      new MetricStartHubSink(batch, 1.08, -4.5, -3.0)));
    batch.finish();
    batch.group.position.set(placement.lateralOffset, -0.02, -placement.roadDistance);
    this.batches.push(batch);
    this.group.add(batch.group);
  }

  private createBackTerrain(road: RoadGenerator): Mesh {
    const crossSegments = 56;
    const longSegments = 64;
    const row = crossSegments + 1;
    const positions = new Float32Array((longSegments + 1) * row * 3);
    const colors = new Float32Array((longSegments + 1) * row * 3);
    const indices: number[] = [];
    const sample = road.sample(0);
    const forwardLength = Math.hypot(sample.tangent.x, sample.tangent.z);
    const forwardX = sample.tangent.x / forwardLength;
    const forwardZ = sample.tangent.z / forwardLength;
    const tint = new Color();
    for (let longitudinal = 0; longitudinal <= longSegments; longitudinal++) {
      const longitudinalT = longitudinal / longSegments;
      const z = Math.pow(longitudinalT, 1.32) * 820;
      for (let cross = 0; cross <= crossSegments; cross++) {
        const crossT = cross / crossSegments * 2 - 1;
        const x = Math.sign(crossT) * Math.pow(Math.abs(crossT), 1.55) * 520;
        const worldX = sample.position.x + sample.right.x * x - forwardX * z;
        const worldZ = sample.position.z + sample.right.z * x - forwardZ * z;
        const y = road.terrainHeight(worldX, worldZ) - sample.position.y - 0.035;
        const vertex = longitudinal * row + cross;
        positions.set([x, y, z], vertex * 3);
        const variation = hash01(road.seed + 4_711, longitudinal, cross);
        tint.setHSL(0.272 + variation * 0.018, 0.31 + variation * 0.04, 0.255 + variation * 0.055);
        colors.set([tint.r, tint.g, tint.b], vertex * 3);
      }
    }
    for (let longitudinal = 0; longitudinal < longSegments; longitudinal++) {
      for (let cross = 0; cross < crossSegments; cross++) {
        const a = longitudinal * row + cross;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, c, b, c, d, b);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const normals = geometry.getAttribute('normal') as BufferAttribute;
    let averageNormalY = 0;
    for (let index = 0; index < normals.count; index++) averageNormalY += normals.getY(index);
    if (averageNormalY <= 0) throw new Error('Start hub terrain winding produced downward-facing normals');
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = 'Start hub procedural back terrain';
    const terrain = new Mesh(geometry, materials.grass);
    terrain.name = 'Start hub procedural terrain continuation';
    terrain.receiveShadow = true;
    return terrain;
  }

  private createBackRibbon(road: RoadGenerator, left: number, right: number,
    spans: readonly (readonly [number, number])[], terrainLift: number,
    material: Material, name: string): Mesh {
    const positions: number[] = [];
    const indices: number[] = [];
    const sample = road.sample(0);
    const forwardLength = Math.hypot(sample.tangent.x, sample.tangent.z);
    const forwardX = sample.tangent.x / forwardLength;
    const forwardZ = sample.tangent.z / forwardLength;
    let vertexBase = 0;
    for (const [start, end] of spans) {
      const segments = Math.max(1, Math.ceil((end - start) / 7.5));
      for (let segment = 0; segment <= segments; segment++) {
        const z = start + (end - start) * segment / segments;
        for (const x of [left, right]) {
          const worldX = sample.position.x + sample.right.x * x - forwardX * z;
          const worldZ = sample.position.z + sample.right.z * x - forwardZ * z;
          const y = road.terrainHeight(worldX, worldZ) - sample.position.y + terrainLift;
          positions.push(x, y, z);
        }
      }
      for (let segment = 0; segment < segments; segment++) {
        const a = vertexBase + segment * 2;
        indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
      }
      vertexBase += (segments + 1) * 2;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = `${name} geometry`;
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildForestFrame(road: RoadGenerator): void {
    const catalog = proceduralVegetationFactory.catalog;
    const trees: VegetationPlacement[] = [];
    const adultVariants = [0, 2, 3, 4, 8];
    let placementIndex = 0;
    for (let z = -42; z <= 800; z += 30) {
      const depth = Math.max(0, z);
      const columnCount = depth < 145 ? 3 : depth < 390 ? 4 : 5;
      for (const side of [-1, 1] as const) {
        for (let column = 0; column < columnCount; column++, placementIndex++) {
          if (hash01(road.seed + 8_913, placementIndex, column) < 0.14) continue;
          const jitter = (hash01(road.seed + 8_929, placementIndex, side) - 0.5) * 12;
          const innerEdge = z <= 12 ? (side < 0 ? 45 : 53) : 30;
          const x = side * (innerEdge + column * 58 + jitter);
          const localZ = z + (hash01(road.seed + 8_941, placementIndex, column) - 0.5) * 25;
          const distance = Math.hypot(x, localZ - 14);
          const young = hash01(road.seed + 8_951, placementIndex, column) > 0.86;
          const variantIndex = young
            ? 6
            : adultVariants[Math.floor(hash01(road.seed + 8_969, placementIndex, column) * adultVariants.length)];
          const variant = catalog.trees[Math.min(catalog.trees.length - 1, variantIndex)];
          const lod = distance < 95 ? 'near' : distance < 285 ? 'mid' : 'far';
          const height = young ? 3.2 + hash01(road.seed + 8_973, placementIndex, column) * 2.8
            : 8.7 + hash01(road.seed + 8_981, placementIndex, column) * 6.7;
          const width = height * (0.84 + hash01(road.seed + 8_987, placementIndex, column) * 0.2);
          trees.push({ variant: variant[lod], x, z: localZ, height, width,
            yaw: hash01(road.seed + 8_993, placementIndex, column) * Math.PI * 2,
            castShadow: lod === 'near' && placementIndex % 2 === 0 });
        }
      }
    }
    const youngVariant = catalog.trees[6];
    for (let index = 0; index < 44; index++) {
      const side = hash01(road.seed + 9_001, index) < 0.5 ? -1 : 1;
      const z = 18 + hash01(road.seed + 9_007, index) * 455;
      const nearClosure = z > 58 && z < 112;
      const x = side * ((nearClosure ? 23 : 16) + hash01(road.seed + 9_013, index) * 9);
      const distance = Math.hypot(x, z - 14);
      const height = 3.0 + hash01(road.seed + 9_017, index) * 2.7;
      trees.push({ variant: distance < 170 ? youngVariant.near : youngVariant.mid,
        x, z, height, width: height * (0.82 + hash01(road.seed + 9_019, index) * 0.2),
        yaw: hash01(road.seed + 9_023, index) * Math.PI * 2, castShadow: false });
    }
    this.addVegetationInstances(road, trees, 'forest trees');

    const shrubs: VegetationPlacement[] = [];
    const shrubVariants = [0, 2, 5];
    for (let index = 0; index < 58; index++) {
      const side = hash01(road.seed + 9_101, index) < 0.5 ? -1 : 1;
      const z = -28 + hash01(road.seed + 9_107, index) * 360;
      const nearClosure = z > 58 && z < 112;
      const innerEdge = z < 12 ? (side < 0 ? 40 : 50) : nearClosure ? 23 : 13;
      const x = side * (innerEdge + hash01(road.seed + 9_113, index) * (z < 12 ? 28 : 13));
      const variant = catalog.shrubs[shrubVariants[Math.floor(hash01(road.seed + 9_121, index) * shrubVariants.length)]];
      const height = 0.75 + hash01(road.seed + 9_127, index) * 1.15;
      shrubs.push({ variant: Math.hypot(x, z) < 130 ? variant.near : variant.mid,
        x, z, height, width: height * (1.05 + hash01(road.seed + 9_133, index) * 0.45),
        yaw: hash01(road.seed + 9_139, index) * Math.PI * 2, castShadow: false });
    }
    this.addVegetationInstances(road, shrubs, 'forest shrubs');

    const undergrowth: VegetationPlacement[] = [];
    const grassVariants = [0, 3];
    for (let index = 0; index < 72; index++) {
      const side = hash01(road.seed + 9_211, index) < 0.5 ? -1 : 1;
      const z = 10 + hash01(road.seed + 9_223, index) * 430;
      const x = side * (12 + hash01(road.seed + 9_229, index) * 14);
      const variant = catalog.grass[grassVariants[Math.floor(hash01(road.seed + 9_241, index) * grassVariants.length)]];
      const height = 0.55 + hash01(road.seed + 9_253, index) * 0.55;
      undergrowth.push({ variant: Math.hypot(x, z) < 105 ? variant.near : variant.mid,
        x, z, height, width: height * (0.9 + hash01(road.seed + 9_257, index) * 0.45),
        yaw: hash01(road.seed + 9_263, index) * Math.PI * 2, castShadow: false });
    }
    this.addVegetationInstances(road, undergrowth, 'forest undergrowth');
  }

  private addVegetationInstances(road: RoadGenerator, placements: VegetationPlacement[], label: string): void {
    const grouped = new Map<string, VegetationPlacement[]>();
    for (const placement of placements) {
      const existing = grouped.get(placement.variant.id);
      if (existing) existing.push(placement);
      else grouped.set(placement.variant.id, [placement]);
    }
    const sample = road.sample(0);
    const forwardLength = Math.hypot(sample.tangent.x, sample.tangent.z);
    const forwardX = sample.tangent.x / forwardLength;
    const forwardZ = sample.tangent.z / forwardLength;
    const tint = new Color();
    for (const [id, instances] of grouped) {
      const variant = instances[0].variant;
      const mesh = new InstancedMesh(variant.geometry, variant.material, instances.length);
      mesh.name = `Start hub ${label} ${id}`;
      instances.forEach((instance, index) => {
        const worldX = sample.position.x + sample.right.x * instance.x - forwardX * instance.z;
        const worldZ = sample.position.z + sample.right.z * instance.x - forwardZ * instance.z;
        const y = road.terrainHeight(worldX, worldZ) - sample.position.y - 0.045;
        tempPosition.set(instance.x, y, instance.z);
        tempQuaternion.setFromAxisAngle(up, instance.yaw);
        tempScale.set(instance.width, instance.height, instance.width);
        tempMatrix.compose(tempPosition, tempQuaternion, tempScale);
        mesh.setMatrixAt(index, tempMatrix);
        const brightness = 0.91 + hash01(road.seed + 9_901, index, id.length) * 0.13;
        tint.setRGB(brightness * 0.97, brightness, brightness * 0.95);
        mesh.setColorAt(index, tint);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.receiveShadow = true;
      mesh.castShadow = instances[0].castShadow;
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
