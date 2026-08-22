import {
  BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Material,
  MeshStandardMaterial, Vector3
} from 'three';

export interface VegetationGeometry {
  readonly id: string;
  readonly geometry: BufferGeometry;
  readonly material: Material | Material[];
  readonly triangles: number;
}

export interface TreeLodVariant {
  readonly id: string;
  readonly family: 'pine' | 'spruce' | 'young' | 'deciduous';
  readonly near: VegetationGeometry;
  readonly mid: VegetationGeometry;
  readonly far: VegetationGeometry;
}

export interface GroundLodVariant {
  readonly id: string;
  readonly near: VegetationGeometry;
  readonly mid: VegetationGeometry;
}

export interface ProceduralVegetationCatalog {
  readonly trees: readonly TreeLodVariant[];
  readonly shrubs: readonly GroundLodVariant[];
  readonly ferns: readonly GroundLodVariant[];
  readonly grass: readonly GroundLodVariant[];
  readonly wheat: readonly GroundLodVariant[];
  readonly dead: readonly GroundLodVariant[];
}

type LodLevel = 'near' | 'mid' | 'far';
type TreeKind = TreeLodVariant['family'];

interface MaterialBucket {
  positions: number[];
  wind: number[];
}

interface MutableUniform { value: number }

const Y = new Vector3(0, 1, 0);
const scratchA = new Vector3();
const scratchB = new Vector3();
const scratchC = new Vector3();
const scratchD = new Vector3();

class Random {
  private state: number;
  constructor(seed: number) { this.state = seed >>> 0; }
  next(): number {
    this.state += 0x6d2b79f5;
    let value = this.state;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  }
  range(min: number, max: number): number { return min + (max - min) * this.next(); }
}

/** Builds one non-indexed geometry with contiguous material groups. */
class GeometryBuilder {
  private readonly buckets: MaterialBucket[];

  constructor(materialCount: number) {
    this.buckets = Array.from({ length: materialCount }, () => ({ positions: [], wind: [] }));
  }

  addTriangle(a: Vector3, b: Vector3, c: Vector3, material: number, wa: number, wb = wa, wc = wa): void {
    const bucket = this.buckets[material];
    bucket.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    bucket.wind.push(wa, wb, wc);
  }

  addTube(points: readonly Vector3[], radii: readonly number[], sides: number, material: number, windScale: number): void {
    if (points.length < 2 || radii.length !== points.length) return;
    const rings: Vector3[][] = [];
    for (let ring = 0; ring < points.length; ring++) {
      const tangent = scratchA.copy(points[Math.min(points.length - 1, ring + 1)])
        .sub(points[Math.max(0, ring - 1)]).normalize();
      const helper = Math.abs(tangent.y) > 0.92 ? scratchB.set(1, 0, 0) : scratchB.copy(Y);
      const axisA = scratchC.crossVectors(tangent, helper).normalize();
      const axisB = scratchD.crossVectors(tangent, axisA).normalize();
      const vertices: Vector3[] = [];
      for (let side = 0; side < sides; side++) {
        const angle = side / sides * Math.PI * 2;
        vertices.push(points[ring].clone()
          .addScaledVector(axisA, Math.cos(angle) * radii[ring])
          .addScaledVector(axisB, Math.sin(angle) * radii[ring]));
      }
      rings.push(vertices);
    }
    for (let ring = 0; ring < rings.length - 1; ring++) {
      const w0 = windScale * ring / Math.max(1, rings.length - 1);
      const w1 = windScale * (ring + 1) / Math.max(1, rings.length - 1);
      for (let side = 0; side < sides; side++) {
        const next = (side + 1) % sides;
        this.addTriangle(rings[ring][side], rings[ring + 1][side], rings[ring][next], material, w0, w1, w0);
        this.addTriangle(rings[ring][next], rings[ring + 1][side], rings[ring + 1][next], material, w0, w1, w1);
      }
    }
  }

  addCluster(center: Vector3, axisInput: Vector3, length: number, width: number, depth: number,
    segments: number, rings: number, irregularity: number, random: Random, material: number, wind: number): void {
    const axis = axisInput.clone().normalize();
    const helper = Math.abs(axis.y) > 0.9 ? new Vector3(1, 0, 0) : Y;
    const sideA = new Vector3().crossVectors(axis, helper).normalize();
    const sideB = new Vector3().crossVectors(axis, sideA).normalize();
    const ringVertices: Vector3[][] = [];
    for (let ring = 0; ring <= rings; ring++) {
      const t = ring / rings;
      const envelope = Math.pow(Math.sin(t * Math.PI), 0.62);
      const vertices: Vector3[] = [];
      for (let segment = 0; segment < segments; segment++) {
        const angle = segment / segments * Math.PI * 2;
        const wobble = 1 + (random.next() - 0.5) * irregularity;
        vertices.push(center.clone()
          .addScaledVector(axis, (t - 0.5) * length)
          .addScaledVector(sideA, Math.cos(angle) * width * envelope * wobble)
          .addScaledVector(sideB, Math.sin(angle) * depth * envelope * wobble));
      }
      ringVertices.push(vertices);
    }
    for (let ring = 0; ring < rings; ring++) {
      for (let segment = 0; segment < segments; segment++) {
        const next = (segment + 1) % segments;
        this.addTriangle(ringVertices[ring][segment], ringVertices[ring + 1][segment], ringVertices[ring][next], material, wind);
        this.addTriangle(ringVertices[ring][next], ringVertices[ring + 1][segment], ringVertices[ring + 1][next], material, wind);
      }
    }
  }

  addBlade(points: readonly Vector3[], widths: readonly number[], material: number, windScale: number): void {
    if (points.length < 2) return;
    const tangent = scratchA.copy(points[points.length - 1]).sub(points[0]).normalize();
    const side = scratchB.crossVectors(tangent, Math.abs(tangent.y) > 0.9 ? scratchC.set(0, 0, 1) : Y).normalize();
    const left: Vector3[] = [];
    const right: Vector3[] = [];
    for (let i = 0; i < points.length; i++) {
      left.push(points[i].clone().addScaledVector(side, widths[i]));
      right.push(points[i].clone().addScaledVector(side, -widths[i]));
    }
    for (let i = 0; i < points.length - 1; i++) {
      const w0 = windScale * i / (points.length - 1);
      const w1 = windScale * (i + 1) / (points.length - 1);
      this.addTriangle(left[i], right[i], left[i + 1], material, w0, w0, w1);
      this.addTriangle(right[i], right[i + 1], left[i + 1], material, w0, w1, w1);
    }
  }

  build(name: string): BufferGeometry {
    const positions: number[] = [];
    const wind: number[] = [];
    const geometry = new BufferGeometry();
    let vertexStart = 0;
    this.buckets.forEach((bucket, materialIndex) => {
      positions.push(...bucket.positions);
      wind.push(...bucket.wind);
      const vertexCount = bucket.positions.length / 3;
      if (vertexCount > 0) geometry.addGroup(vertexStart, vertexCount, materialIndex);
      vertexStart += vertexCount;
    });
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('windWeight', new BufferAttribute(new Float32Array(wind), 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.name = name;
    return geometry;
  }
}

const treeDefinitions: readonly { id: string; family: TreeKind; seed: number }[] = [
  { id: 'PINE_A', family: 'pine', seed: 101 }, { id: 'PINE_B', family: 'pine', seed: 173 },
  { id: 'PINE_C', family: 'pine', seed: 257 }, { id: 'SPRUCE_A', family: 'spruce', seed: 331 },
  { id: 'SPRUCE_B', family: 'spruce', seed: 419 }, { id: 'SPRUCE_C', family: 'spruce', seed: 503 },
  { id: 'YOUNG_CONIFER_A', family: 'young', seed: 601 }, { id: 'YOUNG_CONIFER_B', family: 'young', seed: 683 },
  { id: 'BIRCH_A', family: 'deciduous', seed: 751 }, { id: 'ASPEN_A', family: 'deciduous', seed: 829 }
];

/** Generates all reusable meshes and shared materials once; no network or runtime model parsing. */
export class ProceduralVegetationFactory {
  readonly catalog: ProceduralVegetationCatalog;
  private readonly timeUniforms: MutableUniform[] = [];
  private readonly materials: {
    bark: MeshStandardMaterial; birch: MeshStandardMaterial; pine: MeshStandardMaterial;
    spruce: MeshStandardMaterial; leaves: MeshStandardMaterial; shrub: MeshStandardMaterial;
    grass: MeshStandardMaterial; dry: MeshStandardMaterial;
    wheat: MeshStandardMaterial;
  };

  constructor() {
    this.materials = {
      bark: this.createMaterial(0x4a3527, 0.98, 0.006, 'bark', false, true),
      birch: this.createMaterial(0xc8c1a2, 0.96, 0.005, 'birch-bark', false, true),
      pine: this.createMaterial(0x234d37, 0.95, 0.022, 'pine-needles'),
      spruce: this.createMaterial(0x173f35, 0.96, 0.019, 'spruce-needles'),
      leaves: this.createMaterial(0x416c3c, 0.94, 0.027, 'deciduous-leaves'),
      shrub: this.createMaterial(0x496e3d, 0.97, 0.042, 'shrub-leaves'),
      grass: this.createMaterial(0x71834c, 1, 0.075, 'grass', true),
      dry: this.createMaterial(0x756448, 1, 0.035, 'dry-vegetation', true),
      wheat: this.createMaterial(0xc49a3d, 0.98, 0.052, 'wheat', true)
    };
    this.catalog = {
      trees: treeDefinitions.map((definition) => this.createTreeVariant(definition.id, definition.family, definition.seed)),
      shrubs: Array.from({ length: 8 }, (_, index) => this.createShrubVariant(index)),
      ferns: Array.from({ length: 2 }, (_, index) => this.createFernVariant(index)),
      grass: Array.from({ length: 5 }, (_, index) => this.createGrassVariant(index)),
      wheat: Array.from({ length: 2 }, (_, index) => this.createWheatVariant(index)),
      dead: [this.createDeadVariant('DEAD_TREE_A', 901), this.createDeadVariant('DEAD_TREE_B', 947),
        this.createStumpVariant(), this.createFallenBranchVariant()]
    };
  }

  updateWind(timeSeconds: number): void {
    for (const uniform of this.timeUniforms) uniform.value = timeSeconds;
  }

  getTriangleSummary(): { nearTreeMin: number; nearTreeMax: number; midTreeMin: number; midTreeMax: number; farTreeMin: number; farTreeMax: number } {
    const values = (lod: LodLevel): number[] => this.catalog.trees.map((tree) => tree[lod].triangles);
    const range = (items: number[]): [number, number] => [Math.min(...items), Math.max(...items)];
    const near = range(values('near')); const mid = range(values('mid')); const far = range(values('far'));
    return { nearTreeMin: near[0], nearTreeMax: near[1], midTreeMin: mid[0], midTreeMax: mid[1], farTreeMin: far[0], farTreeMax: far[1] };
  }

  private createMaterial(color: number, roughness: number, windAmplitude: number, key: string,
    doubleSided = false, bark = false): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ color, roughness, metalness: 0, side: doubleSided ? DoubleSide : FrontSide });
    const time: MutableUniform = { value: 0 };
    this.timeUniforms.push(time);
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uVegetationTime = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float windWeight;\nuniform float uVegetationTime;\nvarying vec3 vVegetationLocal;')
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);\nvVegetationLocal = position;\n#ifdef USE_INSTANCING\nvec2 windAnchor = instanceMatrix[3].xz;\n#else\nvec2 windAnchor = vec2(0.0);\n#endif\nfloat windPhase = uVegetationTime * 0.82 + dot(windAnchor, vec2(0.071, 0.053)) + position.y * 1.7;\nfloat windWave = sin(windPhase) * 0.68 + sin(windPhase * 1.93 + 1.7) * 0.32;\ntransformed.x += windWave * windWeight * ${windAmplitude.toFixed(4)};\ntransformed.z += cos(windPhase * 0.77) * windWeight * ${(windAmplitude * 0.55).toFixed(4)};`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vVegetationLocal;')
        .replace('#include <color_fragment>', bark
          ? `#include <color_fragment>\nfloat barkBand = sin(vVegetationLocal.y * 73.0 + atan(vVegetationLocal.z, vVegetationLocal.x) * 4.0);\nfloat barkGrain = sin(vVegetationLocal.y * 19.0 + vVegetationLocal.x * 41.0);\ndiffuseColor.rgb *= 0.88 + barkBand * 0.045 + barkGrain * 0.025;`
          : `#include <color_fragment>\nfloat plantVariation = sin(dot(vVegetationLocal, vec3(19.7, 31.3, 13.1)));\ndiffuseColor.rgb *= 0.965 + plantVariation * 0.035;`);
    };
    material.customProgramCacheKey = () => `procedural-vegetation-${key}-4`;
    material.name = `Procedural ${key}`;
    return material;
  }

  private createTreeVariant(id: string, family: TreeKind, seed: number): TreeLodVariant {
    return {
      id, family,
      near: this.createTreeGeometry(id, family, seed, 'near'),
      mid: this.createTreeGeometry(id, family, seed, 'mid'),
      far: this.createTreeGeometry(id, family, seed, 'far')
    };
  }

  private createTreeGeometry(id: string, family: TreeKind, seed: number, lod: LodLevel): VegetationGeometry {
    const random = new Random(seed + (lod === 'near' ? 0 : lod === 'mid' ? 10_000 : 20_000));
    const isDeciduous = family === 'deciduous';
    const foliageMaterial = family === 'spruce' ? this.materials.spruce : family === 'pine' || family === 'young'
      ? this.materials.pine : this.materials.leaves;
    const barkMaterial = id === 'BIRCH_A' ? this.materials.birch : this.materials.bark;
    const builder = new GeometryBuilder(2);
    const trunkSegments = lod === 'near' ? 8 : lod === 'mid' ? 5 : 3;
    const trunkSides = lod === 'near' ? 7 : lod === 'mid' ? 6 : 4;
    const trunkPoints: Vector3[] = [];
    const trunkRadii: number[] = [];
    const trunkHeight = family === 'young' ? 0.82 : 1;
    let bendX = 0; let bendZ = 0;
    for (let segment = 0; segment <= trunkSegments; segment++) {
      const t = segment / trunkSegments;
      if (segment > 0) { bendX += random.range(-0.005, 0.005); bendZ += random.range(-0.005, 0.005); }
      trunkPoints.push(new Vector3(bendX * t, t * trunkHeight, bendZ * t));
      const base = family === 'young' ? 0.035 : isDeciduous ? 0.045 : 0.052;
      trunkRadii.push(base * (1 - t * 0.72) + 0.006);
    }
    builder.addTube(trunkPoints, trunkRadii, trunkSides, 0, 0.08);

    if (isDeciduous) this.addDeciduousCrown(builder, random, lod, id === 'BIRCH_A');
    else this.addConiferCrown(builder, random, lod, family);
    const geometry = builder.build(`${id}_${lod}`);
    return { id: `${id}_${lod}`, geometry, material: [barkMaterial, foliageMaterial], triangles: geometry.getAttribute('position').count / 3 };
  }

  private addConiferCrown(builder: GeometryBuilder, random: Random, lod: LodLevel, family: Exclude<TreeKind, 'deciduous'>): void {
    const spruce = family === 'spruce';
    const young = family === 'young';
    const branchCount = lod === 'near' ? (spruce ? 27 : young ? 18 : 23) : lod === 'mid' ? (spruce ? 15 : 12) : 7;
    const branchSides = lod === 'near' ? 5 : lod === 'mid' ? 4 : 3;
    const clustersPerBranch = lod === 'near' ? (spruce ? 3 : 2) : lod === 'mid' ? 1 : 1;
    for (let branch = 0; branch < branchCount; branch++) {
      const tBase = spruce ? 0.14 : young ? 0.2 : 0.25;
      const t = tBase + (branch / branchCount) * (0.79 - tBase) + random.range(-0.018, 0.018);
      const angle = branch * 2.39996 + random.range(-0.32, 0.32);
      const envelope = spruce ? Math.pow(1 - t, 0.62) : 0.48 + Math.sin(t * Math.PI) * 0.52;
      const length = (spruce ? 0.34 : young ? 0.22 : 0.28) * envelope * random.range(0.82, 1.16);
      const drop = spruce ? random.range(0.055, 0.11) : random.range(0.01, 0.065);
      const start = new Vector3(random.range(-0.006, 0.006), t, random.range(-0.006, 0.006));
      const middle = new Vector3(Math.cos(angle) * length * 0.55, t - drop * 0.42, Math.sin(angle) * length * 0.55);
      const end = new Vector3(Math.cos(angle) * length, t - drop, Math.sin(angle) * length);
      builder.addTube([start, middle, end], [0.011 * envelope + 0.005, 0.007, 0.0025], branchSides, 0, 0.56 + t * 0.3);
      const direction = end.clone().sub(start).normalize();
      for (let cluster = 0; cluster < clustersPerBranch; cluster++) {
        const along = clustersPerBranch === 1 ? 0.72 : 0.52 + cluster * 0.34;
        const center = start.clone().lerp(end, along).add(new Vector3(random.range(-0.015, 0.015), random.range(-0.008, 0.018), random.range(-0.015, 0.015)));
        const clusterLength = length * (lod === 'far' ? 0.72 : spruce ? 0.58 : 0.48);
        const width = (spruce ? 0.052 : 0.046) * random.range(0.82, 1.16);
        builder.addCluster(center, direction, clusterLength, width, width * random.range(0.72, 1),
          lod === 'near' ? 6 : lod === 'mid' ? 5 : 4, lod === 'near' ? 3 : 2, 0.34, random, 1, 0.65 + t * 0.35);
      }
    }
    const topCount = lod === 'near' ? 5 : lod === 'mid' ? 3 : 2;
    for (let i = 0; i < topCount; i++) {
      const angle = i / topCount * Math.PI * 2 + random.range(-0.3, 0.3);
      const center = new Vector3(Math.cos(angle) * 0.025, 0.82 + i * 0.025, Math.sin(angle) * 0.025);
      builder.addCluster(center, new Vector3(Math.cos(angle) * 0.3, 1, Math.sin(angle) * 0.3), 0.2, 0.055, 0.048,
        lod === 'near' ? 6 : 4, 2, 0.3, random, 1, 0.9);
    }
  }

  private addDeciduousCrown(builder: GeometryBuilder, random: Random, lod: LodLevel, slender: boolean): void {
    const mainBranches = lod === 'near' ? 8 : lod === 'mid' ? 5 : 3;
    const clusterCount = lod === 'near' ? (slender ? 16 : 20) : lod === 'mid' ? 9 : 5;
    for (let branch = 0; branch < mainBranches; branch++) {
      const height = random.range(0.42, 0.78);
      const angle = branch * 2.39996 + random.range(-0.45, 0.45);
      const length = random.range(slender ? 0.15 : 0.2, slender ? 0.25 : 0.31);
      const start = new Vector3(0, height, 0);
      const joint = new Vector3(Math.cos(angle) * length * 0.48, height + random.range(0.05, 0.11), Math.sin(angle) * length * 0.48);
      const end = new Vector3(Math.cos(angle) * length, height + random.range(0.12, 0.24), Math.sin(angle) * length);
      builder.addTube([start, joint, end], [0.018, 0.011, 0.003], lod === 'near' ? 5 : 4, 0, 0.54 + height * 0.35);
    }
    for (let cluster = 0; cluster < clusterCount; cluster++) {
      const angle = random.range(0, Math.PI * 2);
      const radius = Math.sqrt(random.next()) * (slender ? 0.2 : 0.29);
      const center = new Vector3(Math.cos(angle) * radius, random.range(0.55, 0.98) - radius * 0.18, Math.sin(angle) * radius);
      const axis = new Vector3(random.range(-0.4, 0.4), 1, random.range(-0.4, 0.4));
      builder.addCluster(center, axis, random.range(0.13, 0.23), random.range(0.08, slender ? 0.13 : 0.17),
        random.range(0.07, slender ? 0.12 : 0.16), lod === 'near' ? 6 : lod === 'mid' ? 5 : 4,
        lod === 'near' ? 3 : 2, 0.48, random, 1, random.range(0.68, 1));
    }
  }

  private createShrubVariant(index: number): GroundLodVariant {
    const id = index < 5 ? `SHRUB_${String.fromCharCode(65 + index)}` : `LOW_SHRUB_${String.fromCharCode(65 + index - 5)}`;
    return { id, near: this.createShrubGeometry(id, 1100 + index * 53, false, index >= 5), mid: this.createShrubGeometry(id, 1100 + index * 53, true, index >= 5) };
  }

  private createShrubGeometry(id: string, seed: number, simplified: boolean, low: boolean): VegetationGeometry {
    const random = new Random(seed + (simplified ? 5000 : 0));
    const builder = new GeometryBuilder(2);
    const branches = simplified ? 6 : low ? 11 : 15;
    for (let branch = 0; branch < branches; branch++) {
      const angle = branch * 2.39996 + random.range(-0.55, 0.55);
      const length = random.range(low ? 0.22 : 0.32, low ? 0.42 : 0.62);
      const start = new Vector3(random.range(-0.035, 0.035), 0, random.range(-0.035, 0.035));
      const end = new Vector3(Math.cos(angle) * length * random.range(0.55, 0.95), length * random.range(0.58, 1.08), Math.sin(angle) * length * random.range(0.55, 0.95));
      const joint = start.clone().lerp(end, 0.56).add(new Vector3(random.range(-0.04, 0.04), 0.02, random.range(-0.04, 0.04)));
      builder.addTube([start, joint, end], [0.018, 0.009, 0.002], simplified ? 3 : 4, 0, 0.75);
      const clusterCount = simplified ? 1 : 2;
      for (let cluster = 0; cluster < clusterCount; cluster++) {
        const center = joint.clone().lerp(end, 0.35 + cluster * 0.55);
        builder.addCluster(center, end.clone().sub(start), length * random.range(0.22, 0.36), length * random.range(0.13, 0.2),
          length * random.range(0.11, 0.18), simplified ? 4 : 6, simplified ? 2 : 3, 0.5, random, 1, 0.82);
      }
    }
    const geometry = builder.build(`${id}_${simplified ? 'mid' : 'near'}`);
    return { id: geometry.name, geometry, material: [this.materials.bark, this.materials.shrub], triangles: geometry.getAttribute('position').count / 3 };
  }

  private createFernVariant(index: number): GroundLodVariant {
    const create = (simplified: boolean): VegetationGeometry => {
      const random = new Random(1400 + index * 71 + (simplified ? 4000 : 0));
      const builder = new GeometryBuilder(1);
      const fronds = simplified ? 6 : 9 + index * 2;
      for (let frond = 0; frond < fronds; frond++) {
        const angle = frond / fronds * Math.PI * 2 + random.range(-0.18, 0.18);
        const length = random.range(0.52, 0.9);
        const points = Array.from({ length: simplified ? 3 : 5 }, (_, segment) => {
          const t = segment / (simplified ? 2 : 4);
          return new Vector3(Math.cos(angle) * length * t, Math.sin(t * Math.PI) * length * 0.24 + t * 0.08, Math.sin(angle) * length * t);
        });
        const widths = points.map((_, segment) => 0.075 * (1 - segment / points.length) + 0.008);
        builder.addBlade(points, widths, 0, 0.9);
        if (!simplified) {
          for (let leaflet = 1; leaflet < points.length - 1; leaflet++) {
            const center = points[leaflet];
            const sideAngle = angle + Math.PI / 2;
            for (const sign of [-1, 1]) {
              const tip = center.clone().add(new Vector3(Math.cos(sideAngle) * sign * 0.12, 0.015, Math.sin(sideAngle) * sign * 0.12));
              builder.addBlade([center, tip], [0.028, 0.004], 0, 1);
            }
          }
        }
      }
      const geometry = builder.build(`FERN_${index + 1}_${simplified ? 'mid' : 'near'}`);
      return { id: geometry.name, geometry, material: this.materials.grass, triangles: geometry.getAttribute('position').count / 3 };
    };
    return { id: `FERN_${index + 1}`, near: create(false), mid: create(true) };
  }

  private createGrassVariant(index: number): GroundLodVariant {
    const names = ['GRASS_SHORT', 'GRASS_MEDIUM', 'GRASS_TALL', 'ROAD_GRASS', 'DRY_GRASS'];
    const create = (simplified: boolean): VegetationGeometry => {
      const random = new Random(1600 + index * 79 + (simplified ? 3000 : 0));
      const builder = new GeometryBuilder(1);
      const bladeCount = simplified ? 5 : 8 + index;
      for (let blade = 0; blade < bladeCount; blade++) {
        const angle = random.range(0, Math.PI * 2);
        const heightBase = [0.42, 0.62, 0.86, 0.55, 0.73][index];
        const height = heightBase * random.range(0.72, 1.18);
        const root = new Vector3(Math.cos(angle) * random.range(0.015, 0.13), 0, Math.sin(angle) * random.range(0.015, 0.13));
        const lean = random.range(0.06, 0.19);
        const points = [root, root.clone().add(new Vector3(Math.cos(angle) * lean * 0.35, height * 0.52, Math.sin(angle) * lean * 0.35)),
          root.clone().add(new Vector3(Math.cos(angle) * lean, height, Math.sin(angle) * lean))];
        builder.addBlade(points, [random.range(0.018, 0.035), 0.013, 0.001], 0, 1);
      }
      const geometry = builder.build(`${names[index]}_${simplified ? 'mid' : 'near'}`);
      const material = index === 4 ? this.materials.dry : this.materials.grass;
      return { id: geometry.name, geometry, material, triangles: geometry.getAttribute('position').count / 3 };
    };
    return { id: names[index], near: create(false), mid: create(true) };
  }

  private createWheatVariant(index: number): GroundLodVariant {
    const create = (simplified: boolean): VegetationGeometry => {
      const random = new Random(1760 + index * 103 + (simplified ? 3200 : 0));
      const builder = new GeometryBuilder(1);
      const stalks = simplified ? 7 : 13 + index * 3;
      for (let stalk = 0; stalk < stalks; stalk++) {
        const angle = random.range(0, Math.PI * 2);
        const radius = Math.sqrt(random.next()) * 0.42;
        const root = new Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
        const height = random.range(0.72, 1.02);
        const lean = random.range(0.025, 0.09);
        const middle = root.clone().add(new Vector3(Math.cos(angle) * lean * 0.35, height * 0.57, Math.sin(angle) * lean * 0.35));
        const tip = root.clone().add(new Vector3(Math.cos(angle) * lean, height, Math.sin(angle) * lean));
        builder.addBlade([root, middle, tip], [0.014, 0.009, 0.002], 0, 1);
        if (!simplified || stalk % 2 === 0) {
          builder.addCluster(tip.clone().add(new Vector3(0, -0.045, 0)), new Vector3(0, 1, 0),
            random.range(0.085, 0.13), 0.018, 0.012, simplified ? 3 : 4, 2, 0.28, random, 0, 1);
        }
      }
      const geometry = builder.build(`WHEAT_${index + 1}_${simplified ? 'mid' : 'near'}`);
      return { id: geometry.name, geometry, material: this.materials.wheat,
        triangles: geometry.getAttribute('position').count / 3 };
    };
    return { id: `WHEAT_${index + 1}`, near: create(false), mid: create(true) };
  }

  private createDeadVariant(id: string, seed: number): GroundLodVariant {
    const create = (simplified: boolean): VegetationGeometry => {
      const random = new Random(seed + (simplified ? 1000 : 0));
      const builder = new GeometryBuilder(1);
      const points = [new Vector3(0, 0, 0), new Vector3(random.range(-0.03, 0.03), 0.48, random.range(-0.03, 0.03)), new Vector3(random.range(-0.06, 0.06), 1, random.range(-0.06, 0.06))];
      builder.addTube(points, [0.065, 0.038, 0.013], simplified ? 4 : 6, 0, 0.08);
      const branches = simplified ? 3 : 7;
      for (let branch = 0; branch < branches; branch++) {
        const t = 0.28 + branch / branches * 0.58;
        const angle = branch * 2.4 + random.range(-0.4, 0.4);
        const start = new Vector3(0, t, 0);
        const end = new Vector3(Math.cos(angle) * random.range(0.13, 0.27), t + random.range(-0.03, 0.1), Math.sin(angle) * random.range(0.13, 0.27));
        builder.addTube([start, end], [0.016, 0.002], simplified ? 3 : 4, 0, 0.25);
      }
      const geometry = builder.build(`${id}_${simplified ? 'mid' : 'near'}`);
      return { id: geometry.name, geometry, material: this.materials.bark, triangles: geometry.getAttribute('position').count / 3 };
    };
    return { id, near: create(false), mid: create(true) };
  }

  private createStumpVariant(): GroundLodVariant {
    const make = (sides: number, suffix: string): VegetationGeometry => {
      const builder = new GeometryBuilder(1);
      builder.addTube([new Vector3(0, 0, 0), new Vector3(0.02, 0.34, -0.01)], [0.2, 0.15], sides, 0, 0);
      const geometry = builder.build(`STUMP_A_${suffix}`);
      return { id: geometry.name, geometry, material: this.materials.bark, triangles: geometry.getAttribute('position').count / 3 };
    };
    return { id: 'STUMP_A', near: make(7, 'near'), mid: make(4, 'mid') };
  }

  private createFallenBranchVariant(): GroundLodVariant {
    const make = (sides: number, suffix: string): VegetationGeometry => {
      const builder = new GeometryBuilder(1);
      builder.addTube([new Vector3(-0.45, 0.07, 0), new Vector3(0, 0.1, 0.03), new Vector3(0.5, 0.04, -0.04)], [0.055, 0.04, 0.008], sides, 0, 0);
      builder.addTube([new Vector3(0.05, 0.09, 0.02), new Vector3(0.22, 0.24, 0.13)], [0.018, 0.002], Math.max(3, sides - 1), 0, 0);
      const geometry = builder.build(`FALLEN_BRANCH_A_${suffix}`);
      return { id: geometry.name, geometry, material: this.materials.bark, triangles: geometry.getAttribute('position').count / 3 };
    };
    return { id: 'FALLEN_BRANCH_A', near: make(6, 'near'), mid: make(3, 'mid') };
  }
}

export const proceduralVegetationFactory = new ProceduralVegetationFactory();
