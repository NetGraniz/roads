import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color,
  Group, IcosahedronGeometry, InstancedMesh, MathUtils, Matrix4, Mesh, Quaternion, Vector3
} from 'three';
import { CONFIG, type GraphicsProfile } from '../config/gameConfig';
import { hash01 } from './SeededRandom';
import { RoadGenerator, type RoadSample } from './RoadGenerator';
import { RoadsideLandmarkRenderer, type RoadsideLandmarkRenderStats } from './roadside/RoadsideLandmarkRenderer';
import type { ProceduralVegetationFactory } from './ProceduralVegetationFactory';
import { VegetationChunkRenderer, type VegetationRenderStats } from './VegetationChunkRenderer';
import { materials } from './WorldMaterials';
import type { GraphicsSettings } from '../config/GraphicsSettings';
import type { FieldParcelSample } from './FieldParcelSystem';

const tempMatrix = new Matrix4();
const tempPosition = new Vector3();
const tempScale = new Vector3();
const tempQuat = new Quaternion();
const tempCameraPosition = new Vector3();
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

const sharedGeometry = {
  dash: new BoxGeometry(0.16, 0.035, 3.2),
  rock: new IcosahedronGeometry(0.72, 0),
  post: new BoxGeometry(0.12, 1.0, 0.12),
  bridgeRail: new BoxGeometry(0.14, 0.14, 6.15),
  bridgeBeam: new BoxGeometry(0.3, 0.38, 6.15),
  bridgePier: new BoxGeometry(1, 1, 1)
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
  private readonly water = new Mesh(terrainGeometry(CONFIG.road.chunkSegments, 2), materials.water);
  private readonly bridgeDeck = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.bridgeConcrete);
  private readonly bridgeRails = new InstancedMesh(sharedGeometry.bridgeRail, materials.bridgeRail, 24);
  private readonly bridgeBeams = new InstancedMesh(sharedGeometry.bridgeBeam, materials.bridgeSteel, 36);
  private readonly bridgePiers = new InstancedMesh(sharedGeometry.bridgePier, materials.bridgeConcrete, 2);
  private readonly dashes = new InstancedMesh(sharedGeometry.dash, materials.line, 12);
  private readonly leftEdge = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.line);
  private readonly rightEdge = new Mesh(ribbonGeometry(CONFIG.road.chunkSegments), materials.line);
  private readonly rocks = new InstancedMesh(sharedGeometry.rock, materials.rock, CONFIG.world.rockDensity * 3);
  private readonly posts = new InstancedMesh(sharedGeometry.post, materials.post, 18);
  private readonly sampleA: RoadSample;
  private readonly sampleB: RoadSample;
  private readonly fieldSample: FieldParcelSample;
  private readonly roadsideFeature: RoadsideLandmarkRenderer;
  private readonly vegetation: VegetationChunkRenderer;
  private vegetationScale = 1;
  private objectScale = 1;
  private bridgeActive = false;
  index = Number.NaN;

  constructor(private readonly roadGenerator: RoadGenerator, factory: ProceduralVegetationFactory) {
    this.sampleA = roadGenerator.sample(0);
    this.sampleB = roadGenerator.sample(0);
    this.fieldSample = roadGenerator.fieldParcels.createSample();
    this.roadsideFeature = new RoadsideLandmarkRenderer(roadGenerator);
    this.vegetation = new VegetationChunkRenderer(roadGenerator, this.roadsideFeature, factory);
    this.group.add(this.leftFarTerrain, this.rightFarTerrain, this.leftMidTerrain, this.rightMidTerrain,
      this.leftTerrain, this.rightTerrain, this.leftSkirt, this.rightSkirt, this.water,
      this.bridgeDeck, this.bridgeRails, this.bridgeBeams, this.bridgePiers,
      this.leftVerge, this.rightVerge, this.leftShoulder, this.rightShoulder, this.road,
      this.dashes, this.leftEdge, this.rightEdge, this.vegetation.group, this.rocks, this.posts);
    this.group.add(this.roadsideFeature.group);
    [this.road, this.leftShoulder, this.rightShoulder, this.leftVerge, this.rightVerge, this.leftTerrain, this.rightTerrain].forEach((mesh) => {
      mesh.receiveShadow = true;
    });
    this.bridgeDeck.receiveShadow = true;
    this.bridgeRails.castShadow = this.bridgeBeams.castShadow = this.bridgePiers.castShadow = true;
  }

  setQuality(profile: GraphicsProfile): void {
    const vegetationChanged = this.vegetation.setQuality(profile);
    if (this.vegetationScale === profile.vegetationScale && !vegetationChanged) return;
    this.vegetationScale = profile.vegetationScale;
    this.index = Number.NaN;
  }

  setManualSettings(settings: GraphicsSettings): void {
    this.vegetation.setManualSettings(settings);
    this.objectScale = Math.min(3, settings.objectDensity / 100);
    this.roadsideFeature.setObjectDensity(this.objectScale);
    this.index = Number.NaN;
  }

  setLod(distanceInChunks: number): void {
    this.rocks.visible = distanceInChunks <= 4;
    this.roadsideFeature.setLod(distanceInChunks);
  }

  updateVegetationLod(cameraPosition: Vector3, force = false): void {
    // Vegetation source matrices use the chunk's local coordinate space. A
    // floating-origin shift lives on the chunk group until it is recycled.
    tempCameraPosition.copy(cameraPosition).sub(this.group.position);
    this.vegetation.updateCameraLod(tempCameraPosition, force);
  }

  /** Move already-built render data during a floating-origin transaction. */
  shiftOrigin(deltaZ: number): void { this.group.position.z += deltaZ; }

  update(index: number, force = false): void {
    if (!force && index === this.index) return;
    // Newly generated geometry is already expressed in the road generator's
    // current render coordinates, so discard any shift carried by a pooled
    // chunk before writing it.
    this.group.position.set(0, 0, 0);
    this.group.rotation.set(0, 0, 0);
    this.group.scale.set(1, 1, 1);
    this.group.visible = true;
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
    this.updateWater(start);
    this.updateBridge(start);
    this.updateMarkings(start);
    this.roadsideFeature.update(index);
    this.updateScenery(start);
  }

  getBounds(target: Box3): Box3 {
    target.makeEmpty();
    for (const mesh of [this.leftFarTerrain, this.rightFarTerrain, this.leftMidTerrain, this.rightMidTerrain,
      this.leftTerrain, this.rightTerrain, this.leftSkirt, this.rightSkirt,
      this.leftVerge, this.rightVerge, this.leftShoulder, this.rightShoulder, this.road, this.bridgeDeck]) {
      if (mesh.geometry.boundingBox) target.union(mesh.geometry.boundingBox);
    }
    return target;
  }

  getVegetationInstanceCount(): number {
    return this.vegetation.getInstanceCount() + this.rocks.count;
  }

  getVegetationStats(): VegetationRenderStats { return this.vegetation.getStats(); }

  getRoadsideFeatureCount(): number { return this.roadsideFeature.getCount(); }
  getRoadsideLandmarkStats(): RoadsideLandmarkRenderStats { return this.roadsideFeature.getStats(); }
  updateRoadsideLighting(nightFactor: number): void { this.roadsideFeature.updateLighting(nightFactor); }
  getBridgeSectionCount(): number { return this.bridgeActive ? 1 : 0; }

  getVegetationLogicalPositions(): number[] {
    const positions = this.vegetation.getLogicalPositions();
    const originZ = this.roadGenerator.getOriginOffsetZ();
    for (const mesh of [this.rocks]) {
      const count = Math.min(mesh.count, 5);
      for (let i = 0; i < count; i++) {
        mesh.getMatrixAt(i, tempMatrix);
        positions.push(tempMatrix.elements[12], tempMatrix.elements[14] - originZ);
      }
    }
    return positions;
  }

  getVegetationDebugCoordinates(): string {
    return this.vegetation.getDebugCoordinates();
  }

  dispose(): void {
    for (const mesh of [this.road, this.leftShoulder, this.rightShoulder, this.leftVerge, this.rightVerge,
      this.leftTerrain, this.rightTerrain, this.leftMidTerrain, this.rightMidTerrain,
      this.leftFarTerrain, this.rightFarTerrain, this.leftSkirt, this.rightSkirt, this.water,
      this.leftEdge, this.rightEdge, this.bridgeDeck]) mesh.geometry.dispose();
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
      const longitudinal = Math.floor(i / row);
      const cross = i % row;
      const s = start + longitudinal / CONFIG.road.chunkSegments * CONFIG.road.chunkLength;
      const region = this.roadGenerator.regions.sample(s);
      const slope = 1 - Math.max(0, normals.getY(i));
      const height = positions.getY(i);
      const variation = hash01(this.roadGenerator.seed + 1, this.index, i);
      const forestHue = 0.275 - slope * 0.055 + variation * 0.018;
      const fieldsBlend = region.type === 'fields' ? region.blend : 0;
      const coastBlend = region.type === 'coast' ? region.blend : 0;
      const riverBlend = region.type === 'river_bridge' ? region.blend : 0;
      let specialHue = forestHue; let specialSaturation = 0.33 - slope * .08;
      let specialLightness = .23 + variation * .06;
      if (fieldsBlend > 0) {
        const offset = left + (right - left) * cross / crossSegments;
        const parcel = this.roadGenerator.fieldParcels.sample(s, offset, this.fieldSample);
        if (parcel.type === 'wheat') { specialHue = .125 + variation * .012; specialSaturation = .55; specialLightness = .39 + variation * .055; }
        else if (parcel.type === 'meadow') { specialHue = .255 + variation * .018; specialSaturation = .39; specialLightness = .29 + variation * .055; }
        else if (parcel.type === 'stubble') { specialHue = .105 + variation * .014; specialSaturation = .34; specialLightness = .31 + variation * .05; }
        else { specialHue = .195 + variation * .018; specialSaturation = .27; specialLightness = .265 + variation * .05; }
        specialHue = MathUtils.lerp(specialHue, .245, parcel.boundaryStrength * .75);
        specialSaturation = MathUtils.lerp(specialSaturation, .32, parcel.boundaryStrength);
        specialLightness = MathUtils.lerp(specialLightness, .235, parcel.boundaryStrength * .78);
      } else if (coastBlend > 0) {
        specialHue = .165 - slope * .04 + variation * .018; specialSaturation = .29;
        specialLightness = .325 + variation * .065;
      } else if (riverBlend > 0) {
        specialHue = .235 - slope * .035 + variation * .012; specialSaturation = .31;
        specialLightness = .285 + variation * .055;
      }
      const specialBlend = Math.max(fieldsBlend, coastBlend, riverBlend);
      color.setHSL(MathUtils.lerp(forestHue, specialHue, specialBlend),
        MathUtils.lerp(.33 - slope * .08, specialSaturation, specialBlend),
        MathUtils.lerp(.23 + variation * .06, specialLightness, specialBlend)
          + Math.max(-.02, Math.min(.02, height * .003)) - slope * .055);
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

  private updateWater(start: number): void {
    const region = this.roadGenerator.regions.sample(start + CONFIG.road.chunkLength * 0.5);
    if ((region.type !== 'coast' && region.type !== 'river_bridge') || region.blend <= 0.015) {
      this.water.visible = false;
      return;
    }
    const positions = this.water.geometry.getAttribute('position') as BufferAttribute;
    const row = 3;
    const inner = MathUtils.lerp(CONFIG.world.farTerrainRadius - 4, 28, region.blend);
    for (let longitudinal = 0; longitudinal <= CONFIG.road.chunkSegments; longitudinal++) {
      const s = start + longitudinal / CONFIG.road.chunkSegments * CONFIG.road.chunkLength;
      const sample = this.roadGenerator.sample(s, this.sampleA);
      for (let cross = 0; cross < row; cross++) {
        const riverHalfWidth = region.type === 'river_bridge' ? this.roadGenerator.getRiverWaterHalfWidth(s) : 0;
        const lateral = region.type === 'coast'
          ? region.waterSide * MathUtils.lerp(inner, CONFIG.world.farTerrainRadius + 120, cross / (row - 1))
          : MathUtils.lerp(-riverHalfWidth, riverHalfWidth, cross / (row - 1));
        positions.setXYZ(longitudinal * row + cross,
          sample.position.x + sample.right.x * lateral, this.roadGenerator.getWaterLevel(s),
          sample.position.z + sample.right.z * lateral);
      }
    }
    positions.needsUpdate = true;
    this.water.geometry.computeVertexNormals();
    this.water.geometry.computeBoundingBox();
    this.water.geometry.computeBoundingSphere();
    this.water.visible = true;
    this.water.renderOrder = -1;
  }

  private updateBridge(start: number): void {
    const center = start + CONFIG.road.chunkLength * 0.5;
    const region = this.roadGenerator.regions.sample(center);
    this.bridgeActive = region.type === 'river_bridge' && start >= region.bridgeStart &&
      start + CONFIG.road.chunkLength <= region.bridgeEnd + 0.01;
    this.bridgeDeck.visible = this.bridgeActive;
    if (!this.bridgeActive) {
      this.bridgeRails.count = this.bridgeBeams.count = this.bridgePiers.count = 0;
      this.bridgeRails.visible = this.bridgeBeams.visible = this.bridgePiers.visible = false;
      return;
    }
    const deckHalfWidth = CONFIG.road.width * 0.5 + CONFIG.road.shoulderWidth;
    this.updateRibbon(this.bridgeDeck.geometry, start, -deckHalfWidth, deckHalfWidth, -0.3);
    for (let segment = 0; segment < 12; segment++) {
      const s = start + 3 + segment * 6;
      this.setBridgeBox(this.bridgeRails, segment * 2, s, -deckHalfWidth + 0.18, 0.78, tempScale.set(1, 1, 1));
      this.setBridgeBox(this.bridgeRails, segment * 2 + 1, s, deckHalfWidth - 0.18, 0.78, tempScale.set(1, 1, 1));
      for (let beam = 0; beam < 3; beam++) {
        this.setBridgeBox(this.bridgeBeams, segment * 3 + beam, s, (beam - 1) * 4.2, -0.56, tempScale.set(1, 1, 1));
      }
    }
    this.bridgeRails.count = 24;
    this.bridgeBeams.count = 36;
    const bridgeChunk = Math.round(region.bridgeStart / CONFIG.road.chunkLength);
    const supportChunk = (this.index - bridgeChunk) % 2 === 1;
    this.bridgePiers.count = supportChunk ? 2 : 0;
    if (supportChunk) {
      const sample = this.roadGenerator.sample(center, this.sampleA);
      for (let pier = 0; pier < 2; pier++) {
        const lateral = pier === 0 ? -3.45 : 3.45;
        tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
        const riverBed = this.roadGenerator.terrainHeight(tempPosition.x, tempPosition.z);
        const height = Math.max(1, sample.position.y - 0.48 - riverBed);
        tempPosition.y = riverBed + height * 0.5;
        tempQuat.setFromAxisAngle(up, sample.heading);
        tempMatrix.compose(tempPosition, tempQuat, tempScale.set(1.15, height, 1.15));
        this.bridgePiers.setMatrixAt(pier, tempMatrix);
      }
    }
    for (const mesh of [this.bridgeRails, this.bridgeBeams, this.bridgePiers]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.count > 0) { mesh.computeBoundingBox(); mesh.computeBoundingSphere(); }
    }
  }

  private setBridgeBox(mesh: InstancedMesh, index: number, s: number, lateral: number,
    heightOffset: number, instanceScale: Vector3): void {
    const sample = this.roadGenerator.sample(s, this.sampleB);
    tempPosition.copy(sample.position).addScaledVector(sample.right, lateral);
    tempPosition.y += heightOffset;
    tempQuat.setFromAxisAngle(up, sample.heading);
    tempMatrix.compose(tempPosition, tempQuat, instanceScale);
    mesh.setMatrixAt(index, tempMatrix);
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
    this.vegetation.update(this.index, start);
    const region = this.roadGenerator.regions.sample(start + CONFIG.road.chunkLength * 0.5);
    const fieldsBlend = region.type === 'fields' ? region.blend : 0;
    const coastBlend = region.type === 'coast' ? region.blend : 0;
    const riverBlend = region.type === 'river_bridge' ? region.blend : 0;
    const rockCount = Math.max(0, Math.round(CONFIG.world.rockDensity * this.objectScale *
      (1 - fieldsBlend * 0.65) * (1 + coastBlend * 0.8) * (1 - riverBlend * 0.78)));
    this.rocks.count = rockCount;
    for (let i = 0; i < rockCount; i++) {
      const s = start + hash01(this.roadGenerator.seed + 4, this.index, i * 3) * CONFIG.road.chunkLength;
      const side = hash01(this.roadGenerator.seed + 4, this.index, i * 3 + 1) > 0.5 ? 1 : -1;
      let lateral = side * (9 + hash01(this.roadGenerator.seed + 4, this.index, i * 3 + 2) * 72);
      lateral = this.roadsideFeature.keepSceneryClear(s, lateral);
      lateral = this.roadGenerator.adjustSceneryLateral(s, lateral);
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
    this.posts.count = this.bridgeActive ? 0 : 18;
    if (!this.bridgeActive) {
      for (let i = 0; i < 9; i++) {
        const s = start + 4 + i * 8;
        this.setRoadInstance(this.posts, i * 2, s, -CONFIG.road.width / 2 - 1.15, tempScale.set(1, 1, 1));
        this.setRoadInstance(this.posts, i * 2 + 1, s, CONFIG.road.width / 2 + 1.15, tempScale.set(1, 1, 1));
      }
    }
    for (const mesh of [this.rocks, this.posts]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingBox(); mesh.computeBoundingSphere();
    }
  }

}
