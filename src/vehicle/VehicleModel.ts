import {
  AdditiveBlending, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CircleGeometry, ConeGeometry,
  CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, LatheGeometry, Material, MathUtils, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector2, Vector3
} from 'three';
import { VEHICLE_CONFIG } from '../config/gameConfig';

type Key = readonly [position: number, value: number];
type SurfaceSampler = (u: number, v: number, target: Vector3) => Vector3;

const BODY_FRONT = -2.52;
const BODY_REAR = 2.52;
const FRONT_AXLE_Z = -1.4;
const REAR_AXLE_Z = 1.42;
const WHEEL_Y = -0.2;
const ARCH_RADIUS = 0.49;
const PROFILE_SUBDIVISIONS = 3;

const paintMaterial = new MeshPhysicalMaterial({
  color: 0x8e1f17, metalness: 0.58, roughness: 0.22,
  clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.35
});
const darkPaintMaterial = new MeshPhysicalMaterial({
  color: 0x29100d, metalness: 0.48, roughness: 0.28,
  clearcoat: 0.82, clearcoatRoughness: 0.14, envMapIntensity: 1.05
});
const chromeMaterial = new MeshStandardMaterial({ color: 0xb9c0c1, metalness: 0.9, roughness: 0.2, envMapIntensity: 1.5 });
const darkChromeMaterial = new MeshStandardMaterial({ color: 0x34393a, metalness: 0.78, roughness: 0.26, envMapIntensity: 1.1 });
const trimMaterial = new MeshStandardMaterial({ color: 0x101313, metalness: 0.18, roughness: 0.62 });
const grilleMaterial = new MeshStandardMaterial({ color: 0x080a0a, metalness: 0.3, roughness: 0.48, side: DoubleSide });
const rubberMaterial = new MeshStandardMaterial({ color: 0x0a0b0b, metalness: 0, roughness: 0.92 });
const treadMaterial = new MeshStandardMaterial({ color: 0x151717, metalness: 0, roughness: 0.98 });
const rimMaterial = new MeshStandardMaterial({ color: 0xaab0af, metalness: 0.86, roughness: 0.2, envMapIntensity: 1.4 });
const innerRimMaterial = new MeshStandardMaterial({ color: 0x4b5152, metalness: 0.78, roughness: 0.34, envMapIntensity: 1.05 });
const brakeMaterial = new MeshStandardMaterial({ color: 0x555b5b, metalness: 0.72, roughness: 0.38 });
const caliperMaterial = new MeshStandardMaterial({ color: 0x8d291c, metalness: 0.2, roughness: 0.5 });
const interiorMaterial = new MeshStandardMaterial({ color: 0x171514, roughness: 0.8 });
const upholsteryMaterial = new MeshStandardMaterial({ color: 0x352d29, roughness: 0.72 });
const gaugeMaterial = new MeshStandardMaterial({ color: 0x060707, metalness: 0.12, roughness: 0.35, emissive: 0x7ba6a2, emissiveIntensity: 0 });
const glassMaterial = new MeshPhysicalMaterial({
  color: 0x20383d, metalness: 0, roughness: 0.1, transmission: 0.18,
  transparent: true, opacity: 0.62, clearcoat: 0.8, clearcoatRoughness: 0.08,
  depthWrite: false, side: DoubleSide, envMapIntensity: 1.15
});
const headlightLensMaterial = new MeshPhysicalMaterial({
  color: 0xe9e4cf, metalness: 0, roughness: 0.1, clearcoat: 1,
  emissive: 0x6c6546, emissiveIntensity: 0.3, side: DoubleSide
});
const tailLensMaterial = new MeshPhysicalMaterial({
  color: 0xa91e18, metalness: 0.05, roughness: 0.22, clearcoat: 0.9,
  emissive: 0x66100c, emissiveIntensity: 0.68, side: DoubleSide
});
const amberMaterial = new MeshPhysicalMaterial({
  color: 0xcf771d, roughness: 0.25, clearcoat: 0.8,
  emissive: 0x5c2706, emissiveIntensity: 0.42, side: DoubleSide
});
const contactShadowMaterial = new MeshBasicMaterial({
  color: 0x040606, transparent: true, opacity: 0.25, depthWrite: false, side: DoubleSide
});
const flameOuterMaterial = new MeshBasicMaterial({
  color: 0xff6817, transparent: true, opacity: 0.88, depthWrite: false, blending: AdditiveBlending
});
const flameCoreMaterial = new MeshBasicMaterial({
  color: 0xffe4a8, transparent: true, opacity: 0.95, depthWrite: false, blending: AdditiveBlending
});
const silhouetteMaterial = new MeshBasicMaterial({ color: 0x000000, side: DoubleSide });

const widthKeys: readonly Key[] = [
  [BODY_FRONT, 0.76], [-2.34, 0.93], [-1.75, 1.0], [-1.4, 1.04], [-0.75, 1.0],
  [0.3, 0.98], [1.0, 1.04], [1.42, 1.09], [2.08, 1.0], [2.4, 0.91], [BODY_REAR, 0.8]
];
const beltKeys: readonly Key[] = [
  [BODY_FRONT, 0.34], [-2.2, 0.49], [-1.45, 0.55], [-0.62, 0.54],
  [0.75, 0.56], [1.45, 0.61], [2.15, 0.54], [BODY_REAR, 0.41]
];
const topKeys: readonly Key[] = [
  [BODY_FRONT, 0.36], [-2.18, 0.51], [-1.45, 0.61], [-0.72, 0.62],
  [0.72, 0.62], [1.45, 0.66], [2.15, 0.58], [BODY_REAR, 0.43]
];

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function sampleKeys(position: number, keys: readonly Key[]): number {
  if (position <= keys[0][0]) return keys[0][1];
  if (position >= keys[keys.length - 1][0]) return keys[keys.length - 1][1];
  let index = 0;
  while (index < keys.length - 2 && position > keys[index + 1][0]) index++;
  const left = keys[index];
  const right = keys[index + 1];
  const t = (position - left[0]) / (right[0] - left[0]);
  return catmull(
    keys[Math.max(0, index - 1)][1], left[1], right[1], keys[Math.min(keys.length - 1, index + 2)][1], t
  );
}

function bodyWidthAt(z: number): number { return sampleKeys(z, widthKeys); }
function bodyBeltAt(z: number): number { return sampleKeys(z, beltKeys); }
function bodyTopAt(z: number): number { return sampleKeys(z, topKeys); }

function bodyProfile(z: number): Vector2[] {
  const width = bodyWidthAt(z);
  const bottom = -0.35 + 0.025 * Math.cos(z * 0.7);
  const belt = bodyBeltAt(z);
  const top = bodyTopAt(z);
  const landmarks = [
    new Vector2(-width * 0.74, bottom), new Vector2(-width * 0.93, bottom + 0.055),
    new Vector2(-width, bottom + 0.17), new Vector2(-width, belt - 0.18),
    new Vector2(-width * 0.995, belt - 0.055), new Vector2(-width * 0.93, belt + 0.045),
    new Vector2(-width * 0.7, top), new Vector2(0, top + 0.022), new Vector2(width * 0.7, top),
    new Vector2(width * 0.93, belt + 0.045), new Vector2(width * 0.995, belt - 0.055),
    new Vector2(width, belt - 0.18), new Vector2(width, bottom + 0.17),
    new Vector2(width * 0.93, bottom + 0.055), new Vector2(width * 0.74, bottom)
  ];
  const result: Vector2[] = [];
  for (let index = 0; index < landmarks.length; index++) {
    const a = landmarks[index];
    const b = landmarks[(index + 1) % landmarks.length];
    for (let step = 0; step < PROFILE_SUBDIVISIONS; step++) {
      const t = step / PROFILE_SUBDIVISIONS;
      const eased = t * t * (3 - 2 * t);
      result.push(new Vector2(MathUtils.lerp(a.x, b.x, eased), MathUtils.lerp(a.y, b.y, eased)));
    }
  }
  return result;
}

function buildBodyGeometry(): BufferGeometry {
  const longitudinalSegments = 96;
  const profiles: Vector2[][] = [];
  const positions: number[] = [];
  for (let longitudinal = 0; longitudinal <= longitudinalSegments; longitudinal++) {
    const z = MathUtils.lerp(BODY_FRONT, BODY_REAR, longitudinal / longitudinalSegments);
    const profile = bodyProfile(z);
    profiles.push(profile);
    for (const point of profile) positions.push(point.x, point.y, z);
  }
  const profileCount = profiles[0].length;
  const indices: number[] = [];
  const insideWheelOpening = (a: number, b: number, c: number, d: number): boolean => {
    const cx = (positions[a * 3] + positions[b * 3] + positions[c * 3] + positions[d * 3]) * 0.25;
    const cy = (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1] + positions[d * 3 + 1]) * 0.25;
    const cz = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2] + positions[d * 3 + 2]) * 0.25;
    if (Math.abs(cx) < bodyWidthAt(cz) * 0.86 || cy > WHEEL_Y + ARCH_RADIUS + 0.025) return false;
    return [FRONT_AXLE_Z, REAR_AXLE_Z].some((axle) => {
      const dz = (cz - axle) / ARCH_RADIUS;
      const dy = (cy - WHEEL_Y) / ARCH_RADIUS;
      return dz * dz + dy * dy < 1;
    });
  };
  for (let longitudinal = 0; longitudinal < longitudinalSegments; longitudinal++) {
    for (let side = 0; side < profileCount; side++) {
      const next = (side + 1) % profileCount;
      const a = longitudinal * profileCount + side;
      const b = longitudinal * profileCount + next;
      const c = (longitudinal + 1) * profileCount + side;
      const d = (longitudinal + 1) * profileCount + next;
      if (!insideWheelOpening(a, b, c, d)) indices.push(a, c, b, c, d, b);
    }
  }
  for (const end of [0, longitudinalSegments]) {
    const center = positions.length / 3;
    positions.push(0, 0.04, end === 0 ? BODY_FRONT : BODY_REAR);
    for (let side = 0; side < profileCount; side++) {
      const next = (side + 1) % profileCount;
      if (end === 0) indices.push(center, side, next);
      else indices.push(center, end * profileCount + next, end * profileCount + side);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function parametricGeometry(uSegments: number, vSegments: number, sample: SurfaceSampler, flipWinding = false): BufferGeometry {
  const positions: number[] = [];
  const target = new Vector3();
  for (let uIndex = 0; uIndex <= uSegments; uIndex++) {
    for (let vIndex = 0; vIndex <= vSegments; vIndex++) {
      sample(uIndex / uSegments, vIndex / vSegments, target);
      positions.push(target.x, target.y, target.z);
    }
  }
  const indices: number[] = [];
  const stride = vSegments + 1;
  for (let u = 0; u < uSegments; u++) {
    for (let v = 0; v < vSegments; v++) {
      const a = u * stride + v;
      const b = (u + 1) * stride + v;
      const c = a + 1;
      const d = b + 1;
      if (flipWinding) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function mesh(geometry: BufferGeometry, material: Material, name?: string): Mesh {
  const result = new Mesh(geometry, material);
  if (name) result.name = name;
  result.castShadow = material !== glassMaterial && material !== contactShadowMaterial
    && material !== flameOuterMaterial && material !== flameCoreMaterial;
  result.receiveShadow = material !== glassMaterial && material !== flameOuterMaterial && material !== flameCoreMaterial;
  return result;
}

function curve(points: readonly Vector3[], radius: number, material: Material, tubularSegments = 32, radialSegments = 7): Mesh {
  return mesh(new TubeGeometry(new CatmullRomCurve3([...points]), tubularSegments, radius, radialSegments, false), material);
}

function circlePanel(radius: number, material: Material, position: Vector3, facingRear = false): Mesh {
  const result = mesh(new CircleGeometry(radius, 32), material);
  result.position.copy(position);
  if (facingRear) result.rotation.y = Math.PI;
  return result;
}

function addArch(parent: Group, side: number, axleZ: number): void {
  const points: Vector3[] = [];
  const width = bodyWidthAt(axleZ) + 0.018;
  for (let index = 0; index <= 24; index++) {
    const angle = index / 24 * Math.PI;
    points.push(new Vector3(side * width, WHEEL_Y + Math.sin(angle) * ARCH_RADIUS, axleZ - Math.cos(angle) * ARCH_RADIUS));
  }
  parent.add(curve(points, 0.026, darkPaintMaterial, 48, 8));
}

function addPanelGap(parent: Group, points: readonly Vector3[]): void {
  parent.add(curve(points, 0.007, trimMaterial, Math.max(12, points.length * 5), 5));
}

function createTyreGeometry(radius: number, width: number): LatheGeometry {
  const half = width * 0.5;
  const profile = [
    new Vector2(radius - 0.1, -half * 0.7), new Vector2(radius - 0.045, -half),
    new Vector2(radius + 0.018, -half * 0.94), new Vector2(radius + 0.05, -half * 0.6),
    new Vector2(radius + 0.055, 0), new Vector2(radius + 0.05, half * 0.6),
    new Vector2(radius + 0.018, half * 0.94), new Vector2(radius - 0.045, half),
    new Vector2(radius - 0.1, half * 0.7), new Vector2(radius - 0.125, 0),
    new Vector2(radius - 0.1, -half * 0.7)
  ];
  const geometry = new LatheGeometry(profile, 64);
  geometry.rotateZ(Math.PI / 2);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function prepareWheelGeometry<T extends BufferGeometry>(geometry: T): T {
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Open barrel surface with normals facing into the wheel cavity. */
function createInnerBarrelGeometry(radius: number, width: number): BufferGeometry {
  const geometry = new CylinderGeometry(radius, radius, width, 48, 2, true);
  const index = geometry.getIndex();
  if (index) {
    for (let triangle = 0; triangle < index.count; triangle += 3) {
      const second = index.getX(triangle + 1);
      index.setX(triangle + 1, index.getX(triangle + 2));
      index.setX(triangle + 2, second);
    }
    index.needsUpdate = true;
  }
  geometry.rotateZ(Math.PI / 2);
  return prepareWheelGeometry(geometry);
}

export class VehicleModel {
  readonly group = new Group();
  readonly wheels: Group[] = [];
  readonly frontPivots: Group[] = [];
  readonly triangleCount: number;
  readonly bodyTriangleCount: number;
  private readonly bodyShell = new Group();
  private readonly exteriorTrim = new Group();
  private readonly glass = new Group();
  private readonly interior = new Group();
  private readonly undercarriage = new Group();
  private readonly exhaustFlames: Group[] = [];
  private readonly steeringWheel = new Group();
  private readonly originalMaterials = new Map<Mesh, Material | Material[]>();
  private backfireTime = 0;
  private backfireStrength = 0;
  private wireframeEnabled = false;
  private silhouetteEnabled = false;

  constructor() {
    this.group.name = 'VehicleVisual';
    this.bodyShell.name = 'BodyShell';
    this.exteriorTrim.name = 'ExteriorTrim';
    this.glass.name = 'Glass';
    this.interior.name = 'Interior';
    this.undercarriage.name = 'Undercarriage';
    this.group.add(this.bodyShell, this.exteriorTrim, this.glass, this.interior, this.undercarriage);
    this.buildBody();
    this.bodyTriangleCount = this.countTriangles(this.bodyShell);
    this.buildExteriorTrim();
    this.buildGlass();
    this.buildInterior();
    this.buildWheels();
    this.buildUndercarriage();
    this.buildContactShadow();
    this.triangleCount = this.countTriangles(this.group);
  }

  setNightLighting(nightFactor: number, braking: number): void {
    headlightLensMaterial.emissiveIntensity = .25 + nightFactor * 4.2;
    tailLensMaterial.emissiveIntensity = .45 + nightFactor * 2.2 + braking * 3.5;
    gaugeMaterial.emissiveIntensity = nightFactor * .85;
  }

  private buildBody(): void {
    this.bodyShell.add(mesh(buildBodyGeometry(), paintMaterial, 'MainBody'));
    const roof = parametricGeometry(64, 24, (u, v, target) => {
      const z = MathUtils.lerp(-0.57, 1.61, u);
      const roofCenter = sampleKeys(z, [[-0.57, 0.69], [-0.34, 1.16], [0.03, 1.3], [0.82, 1.31], [1.25, 1.19], [1.61, 0.7]]);
      const halfWidth = sampleKeys(z, [[-0.57, 0.73], [-0.34, 0.64], [0.05, 0.62], [0.85, 0.64], [1.25, 0.59], [1.61, 0.7]]);
      const across = v * 2 - 1;
      target.set(across * halfWidth, roofCenter - 0.095 * Math.pow(Math.abs(across), 2.35), z);
      return target;
    });
    this.bodyShell.add(mesh(roof, paintMaterial, 'CurvedRoof'));
    for (const side of [-1, 1]) {
      addArch(this.bodyShell, side, FRONT_AXLE_Z);
      addArch(this.bodyShell, side, REAR_AXLE_Z);
      this.buildPillars(side);
      const sideX = side * 1.012;
      addPanelGap(this.bodyShell, [new Vector3(sideX, 0.55, -0.59), new Vector3(sideX, 0.31, -0.62), new Vector3(sideX, -0.17, -0.61), new Vector3(sideX, -0.29, -0.52)]);
      addPanelGap(this.bodyShell, [new Vector3(sideX, 0.56, 1.34), new Vector3(sideX, 0.28, 1.38), new Vector3(sideX, -0.17, 1.37), new Vector3(sideX, -0.29, 1.3)]);
      this.exteriorTrim.add(curve([new Vector3(side * 1.024, 0.34, 0.77), new Vector3(side * 1.032, 0.34, 0.88)], 0.018, chromeMaterial, 8, 7));
    }
    this.addHoodAndTrunkGaps();
  }

  private buildPillars(side: number): void {
    this.bodyShell.add(curve([
      new Vector3(side * 0.79, 0.58, -0.59), new Vector3(side * 0.7, 0.95, -0.44),
      new Vector3(side * 0.63, 1.19, -0.3)
    ], 0.045, paintMaterial, 20, 8));
    this.bodyShell.add(curve([
      new Vector3(side * 0.75, 0.57, 0.42), new Vector3(side * 0.66, 0.91, 0.44),
      new Vector3(side * 0.63, 1.24, 0.44)
    ], 0.052, trimMaterial, 18, 8));
    const cPillar = parametricGeometry(24, 8, (u, v, target) => {
      const z = MathUtils.lerp(1.07, 1.68, u);
      const lowerY = MathUtils.lerp(0.57, 0.62, u);
      const upperY = sampleKeys(z, [[1.07, 1.24], [1.3, 1.1], [1.68, 0.68]]);
      const y = MathUtils.lerp(lowerY, upperY, v);
      const halfWidth = sampleKeys(z, [[1.07, 0.67], [1.3, 0.68], [1.68, 0.74]]);
      target.set(side * (halfWidth + 0.035 * (1 - v)), y, z);
      return target;
    }, side > 0);
    this.bodyShell.add(mesh(cPillar, paintMaterial, side < 0 ? 'LeftCPillar' : 'RightCPillar'));
  }

  private addHoodAndTrunkGaps(): void {
    for (const side of [-1, 1]) {
      const hoodPoints: Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const z = MathUtils.lerp(-2.28, -0.65, i / 12);
        hoodPoints.push(new Vector3(side * bodyWidthAt(z) * 0.69, bodyTopAt(z) + 0.028, z));
      }
      addPanelGap(this.bodyShell, hoodPoints);
      const trunkPoints: Vector3[] = [];
      for (let i = 0; i <= 9; i++) {
        const z = MathUtils.lerp(1.66, 2.29, i / 9);
        trunkPoints.push(new Vector3(side * bodyWidthAt(z) * 0.69, bodyTopAt(z) + 0.025, z));
      }
      addPanelGap(this.bodyShell, trunkPoints);
    }
    addPanelGap(this.bodyShell, [new Vector3(-0.68, 0.535, -2.27), new Vector3(0, 0.55, -2.3), new Vector3(0.68, 0.535, -2.27)]);
    addPanelGap(this.bodyShell, [new Vector3(-0.66, 0.55, 2.28), new Vector3(0, 0.57, 2.31), new Vector3(0.66, 0.55, 2.28)]);
  }

  private buildExteriorTrim(): void {
    this.buildFrontFascia();
    this.buildRearFascia();
    for (const side of [-1, 1]) {
      this.exteriorTrim.add(curve([
        new Vector3(side * 1.018, -0.23, -0.82), new Vector3(side * 1.01, -0.26, 0.1),
        new Vector3(side * 1.035, -0.24, 0.82)
      ], 0.025, trimMaterial, 32, 7));
      this.exteriorTrim.add(curve([
        new Vector3(side * 0.75, 1.17, -0.34), new Vector3(side * 0.66, 1.31, 0.25),
        new Vector3(side * 0.66, 1.27, 0.96), new Vector3(side * 0.64, 1.15, 1.25)
      ], 0.018, chromeMaterial, 36, 6));
    }
  }

  private buildFrontFascia(): void {
    const surround = parametricGeometry(36, 8, (u, v, target) => {
      const x = MathUtils.lerp(-0.94, 0.94, u);
      const y = MathUtils.lerp(0.04, 0.47, v);
      target.set(x, y, -2.515 + 0.055 * x * x);
      return target;
    });
    this.exteriorTrim.add(mesh(surround, darkPaintMaterial, 'FrontFascia'));
    const grille = parametricGeometry(36, 6, (u, v, target) => {
      const x = MathUtils.lerp(-0.87, 0.87, u);
      const y = MathUtils.lerp(0.1, 0.4, v);
      target.set(x, y, -2.535 + 0.045 * x * x);
      return target;
    });
    this.exteriorTrim.add(mesh(grille, grilleMaterial, 'RecessedGrille'));
    for (let row = 0; row < 6; row++) {
      const y = 0.12 + row * 0.052;
      this.exteriorTrim.add(curve([new Vector3(-0.84, y, -2.557), new Vector3(0, y, -2.575), new Vector3(0.84, y, -2.557)], 0.009, darkChromeMaterial, 30, 5));
    }
    for (const x of [-0.67, -0.3, 0.3, 0.67]) this.addHeadlight(x);
    this.exteriorTrim.add(curve([
      new Vector3(-0.98, -0.03, -2.48), new Vector3(-0.52, -0.08, -2.56),
      new Vector3(0, -0.09, -2.58), new Vector3(0.52, -0.08, -2.56), new Vector3(0.98, -0.03, -2.48)
    ], 0.045, chromeMaterial, 48, 9));
    for (const x of [-0.83, 0.83]) this.exteriorTrim.add(circlePanel(0.075, amberMaterial, new Vector3(x, -0.13, -2.505), true));
  }

  private addHeadlight(x: number): void {
    const cavity = mesh(new CylinderGeometry(0.155, 0.17, 0.09, 32, 1, false), grilleMaterial);
    cavity.rotation.x = Math.PI / 2;
    cavity.position.set(x, 0.27, -2.55);
    const bezel = mesh(new TorusGeometry(0.15, 0.018, 9, 36), chromeMaterial);
    bezel.position.set(x, 0.27, -2.605);
    const reflector = circlePanel(0.125, chromeMaterial, new Vector3(x, 0.27, -2.612), true);
    const lens = circlePanel(0.112, headlightLensMaterial, new Vector3(x, 0.27, -2.62), true);
    this.exteriorTrim.add(cavity, bezel, reflector, lens);
  }

  private buildRearFascia(): void {
    const rearPanel = parametricGeometry(36, 8, (u, v, target) => {
      const x = MathUtils.lerp(-0.93, 0.93, u);
      const y = MathUtils.lerp(0.03, 0.47, v);
      target.set(x, y, 2.515 - 0.05 * x * x);
      return target;
    });
    this.exteriorTrim.add(mesh(rearPanel, grilleMaterial, 'RearPanel'));
    for (const side of [-1, 1]) {
      for (let index = 0; index < 3; index++) {
        const x = side * (0.48 + index * 0.19);
        const housing = mesh(new TorusGeometry(0.092, 0.014, 8, 28), darkChromeMaterial);
        housing.position.set(x, 0.29, 2.537);
        const lens = circlePanel(0.078, tailLensMaterial, new Vector3(x, 0.29, 2.545));
        this.exteriorTrim.add(housing, lens);
      }
    }
    this.exteriorTrim.add(curve([
      new Vector3(-0.99, -0.05, 2.47), new Vector3(-0.52, -0.1, 2.55),
      new Vector3(0, -0.11, 2.57), new Vector3(0.52, -0.1, 2.55), new Vector3(0.99, -0.05, 2.47)
    ], 0.045, chromeMaterial, 48, 9));
    this.buildExhaust();
  }

  private buildExhaust(): void {
    for (const x of [-0.62, 0.62]) {
      const pipe = mesh(new CylinderGeometry(0.064, 0.07, 0.42, 20, 1, true), chromeMaterial);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(x, -0.28, 2.48);
      const inner = circlePanel(0.052, grilleMaterial, new Vector3(x, -0.28, 2.705));
      this.exteriorTrim.add(pipe, inner);
      const flame = new Group();
      flame.position.set(x, -0.28, 2.77);
      flame.visible = false;
      const outer = mesh(new ConeGeometry(0.105, 0.52, 14, 1, true), flameOuterMaterial);
      outer.rotation.x = Math.PI / 2;
      const core = mesh(new ConeGeometry(0.052, 0.35, 12, 1, true), flameCoreMaterial);
      core.rotation.x = Math.PI / 2;
      core.position.z = -0.045;
      flame.add(outer, core);
      this.exteriorTrim.add(flame);
      this.exhaustFlames.push(flame);
    }
  }

  private buildGlass(): void {
    const windshield = parametricGeometry(30, 16, (u, v, target) => {
      const across = u * 2 - 1;
      const y = MathUtils.lerp(0.61, 1.18, v);
      const z = MathUtils.lerp(-0.61, -0.31, v) - 0.025 - 0.018 * (1 - across * across);
      const width = MathUtils.lerp(0.76, 0.61, v);
      target.set(across * width, y + 0.018 * (1 - across * across), z);
      return target;
    });
    this.glass.add(mesh(windshield, glassMaterial, 'Windshield'));
    const rearWindow = parametricGeometry(30, 16, (u, v, target) => {
      const across = u * 2 - 1;
      const y = MathUtils.lerp(0.62, 1.17, v);
      const z = MathUtils.lerp(1.67, 1.27, v) + 0.025 + 0.018 * (1 - across * across);
      const width = MathUtils.lerp(0.72, 0.59, v);
      target.set(across * width, y + 0.015 * (1 - across * across), z);
      return target;
    });
    this.glass.add(mesh(rearWindow, glassMaterial, 'RearWindow'));
    for (const side of [-1, 1]) {
      this.glass.add(mesh(parametricGeometry(28, 12, (u, v, target) => {
        const z = MathUtils.lerp(-0.52, 0.39, u);
        const upper = sampleKeys(z, [[-0.52, 0.77], [-0.28, 1.14], [0.39, 1.21]]);
        target.set(side * (0.78 - 0.105 * v + 0.008 * Math.sin(u * Math.PI)), MathUtils.lerp(0.61, upper, v), z);
        return target;
      }), glassMaterial, side < 0 ? 'LeftFrontSideWindow' : 'RightFrontSideWindow'));
      this.glass.add(mesh(parametricGeometry(24, 12, (u, v, target) => {
        const z = MathUtils.lerp(0.5, 1.29, u);
        const upper = sampleKeys(z, [[0.5, 1.22], [0.98, 1.2], [1.29, 1.05]]);
        target.set(side * (0.78 - 0.11 * v + 0.01 * Math.sin(u * Math.PI)), MathUtils.lerp(0.61, upper, v), z);
        return target;
      }), glassMaterial, side < 0 ? 'LeftQuarterWindow' : 'RightQuarterWindow'));
    }
  }

  private buildInterior(): void {
    const dashboard = parametricGeometry(30, 10, (u, v, target) => {
      const x = MathUtils.lerp(-0.68, 0.68, u);
      target.set(x, 0.72 + 0.065 * (1 - x * x / 0.47), MathUtils.lerp(-0.55, -0.24, v));
      return target;
    });
    this.interior.add(mesh(dashboard, interiorMaterial, 'Dashboard'));
    for (const x of [-0.43, -0.25, 0.2]) {
      const bezel = mesh(new TorusGeometry(x === 0.2 ? 0.055 : 0.075, 0.012, 8, 28), chromeMaterial);
      bezel.position.set(x, 0.79, -0.565);
      this.interior.add(bezel, circlePanel(x === 0.2 ? 0.047 : 0.065, gaugeMaterial, new Vector3(x, 0.79, -0.573), true));
    }
    this.buildSteeringWheel();
    this.addBucketSeat(-0.38, 0.02);
    this.addBucketSeat(0.38, 0.02);
    this.addRearBench();
    const console = mesh(new CapsuleGeometry(0.1, 0.52, 6, 14), interiorMaterial, 'CenterConsole');
    console.rotation.x = Math.PI / 2;
    console.position.set(0, 0.48, 0.18);
    console.scale.set(1, 1, 0.78);
    this.interior.add(console);
    for (const side of [-1, 1]) {
      const doorPanel = parametricGeometry(20, 8, (u, v, target) => {
        target.set(side * 0.93, MathUtils.lerp(0.02, 0.52, v), MathUtils.lerp(-0.48, 1.2, u));
        return target;
      });
      this.interior.add(mesh(doorPanel, upholsteryMaterial, side < 0 ? 'LeftInnerDoor' : 'RightInnerDoor'));
    }
  }

  private addBucketSeat(x: number, z: number): void {
    const seat = new Group();
    seat.name = x < 0 ? 'DriverSeat' : 'PassengerSeat';
    const cushion = mesh(new CapsuleGeometry(0.16, 0.34, 6, 14), upholsteryMaterial);
    cushion.rotation.x = Math.PI / 2;
    cushion.scale.set(1.28, 1, 0.72);
    cushion.position.y = 0.42;
    const back = mesh(new CapsuleGeometry(0.18, 0.42, 7, 14), upholsteryMaterial);
    back.scale.set(1.25, 1, 0.62);
    back.rotation.x = -0.14;
    back.position.set(0, 0.72, 0.18);
    const bolsterLeft = mesh(new CapsuleGeometry(0.055, 0.38, 5, 10), interiorMaterial);
    bolsterLeft.position.set(-0.19, 0.7, 0.16);
    bolsterLeft.rotation.x = -0.14;
    const bolsterRight = bolsterLeft.clone();
    bolsterRight.position.x = 0.19;
    seat.add(cushion, back, bolsterLeft, bolsterRight);
    seat.position.set(x, 0, z);
    this.interior.add(seat);
  }

  private addRearBench(): void {
    const bench = new Group();
    bench.name = 'RearBench';
    const cushion = mesh(new CapsuleGeometry(0.2, 0.75, 6, 16), upholsteryMaterial);
    cushion.rotation.z = Math.PI / 2;
    cushion.scale.set(1, 1, 0.68);
    cushion.position.set(0, 0.43, 0.91);
    const back = mesh(new CapsuleGeometry(0.2, 0.75, 6, 16), upholsteryMaterial);
    back.rotation.z = Math.PI / 2;
    back.scale.set(1, 1, 0.64);
    back.position.set(0, 0.7, 1.11);
    bench.add(cushion, back);
    this.interior.add(bench);
  }

  private buildSteeringWheel(): void {
    this.steeringWheel.name = 'SteeringWheel';
    const rim = mesh(new TorusGeometry(0.16, 0.022, 10, 36), trimMaterial);
    const hub = mesh(new CylinderGeometry(0.045, 0.05, 0.06, 20), darkChromeMaterial);
    hub.rotation.x = Math.PI / 2;
    for (const angle of [-2.18, -0.96, Math.PI / 2]) {
      const spoke = mesh(new CylinderGeometry(0.012, 0.016, 0.12, 8), darkChromeMaterial);
      spoke.position.set(Math.cos(angle) * 0.075, Math.sin(angle) * 0.075, 0);
      spoke.rotation.z = angle - Math.PI / 2;
      this.steeringWheel.add(spoke);
    }
    this.steeringWheel.add(rim, hub);
    this.steeringWheel.position.set(-0.38, 0.82, -0.48);
    this.steeringWheel.rotation.x = -0.22;
    this.interior.add(this.steeringWheel);
  }

  private buildWheels(): void {
    for (const z of [FRONT_AXLE_Z, REAR_AXLE_Z]) {
      for (const side of [-1, 1]) {
        const mount = new Group();
        mount.name = z < 0
          ? (side < 0 ? 'FrontLeftSteeringPivot' : 'FrontRightSteeringPivot')
          : (side < 0 ? 'RearLeftWheelMount' : 'RearRightWheelMount');
        mount.position.set(side * 0.94, WHEEL_Y, z);
        const width = z > 0 ? 0.44 : 0.39;
        const rotating = this.createWheel(side, width);
        rotating.name = 'WheelRotatingGroup';
        mount.add(rotating);
        const caliper = mesh(new CapsuleGeometry(0.04, 0.12, 5, 10), caliperMaterial, 'BrakeCaliper');
        caliper.position.set(side * (width * 0.22), 0.06, 0.15);
        mount.add(caliper);
        this.group.add(mount);
        this.wheels.push(rotating);
        if (z < 0) this.frontPivots.push(mount);
      }
    }
  }

  private createWheel(side: number, width: number): Group {
    const wheel = new Group();
    wheel.add(mesh(createTyreGeometry(VEHICLE_CONFIG.wheelRadius, width), rubberMaterial, 'RoundedTyre'));
    for (let groove = -2; groove <= 2; groove++) {
      const band = mesh(prepareWheelGeometry(new TorusGeometry(VEHICLE_CONFIG.wheelRadius + 0.054, 0.007, 6, 64)), treadMaterial);
      band.rotation.y = Math.PI / 2;
      band.position.x = groove * width * 0.16;
      wheel.add(band);
    }
    const rim = new Group();
    rim.name = 'Rim';
    const tyreHalfWidth = width * 0.5;
    const rimWidth = width - 0.12;
    const outerFaceX = side * (tyreHalfWidth - 0.048);
    const innerFaceX = outerFaceX - side * rimWidth;
    const barrelCenterX = (outerFaceX + innerFaceX) * 0.5;
    const spokePlaneX = outerFaceX - side * 0.032;
    const hubPlaneX = outerFaceX - side * 0.082;

    const barrel = mesh(createInnerBarrelGeometry(0.208, rimWidth), innerRimMaterial, 'InnerBarrel');
    barrel.position.x = barrelCenterX;
    const outerLip = mesh(prepareWheelGeometry(new TorusGeometry(0.202, 0.015, 10, 56)), rimMaterial, 'OuterLip');
    outerLip.rotation.y = Math.PI / 2;
    outerLip.position.x = outerFaceX - side * 0.012;
    const innerLip = mesh(prepareWheelGeometry(new TorusGeometry(0.202, 0.011, 8, 48)), innerRimMaterial, 'InnerLip');
    innerLip.rotation.y = Math.PI / 2;
    innerLip.position.x = innerFaceX + side * 0.012;
    rim.add(barrel, outerLip, innerLip);

    const brakeDisc = mesh(prepareWheelGeometry(new CylinderGeometry(0.182, 0.182, 0.022, 48)), brakeMaterial, 'BrakeDisc');
    brakeDisc.rotation.z = Math.PI / 2;
    brakeDisc.position.x = hubPlaneX - side * 0.035;
    rim.add(brakeDisc);
    for (let index = 0; index < 5; index++) {
      const angle = index / 5 * Math.PI * 2;
      const radialY = Math.cos(angle);
      const radialZ = Math.sin(angle);
      const spokeGeometry = prepareWheelGeometry(new TubeGeometry(new CatmullRomCurve3([
        new Vector3(hubPlaneX, radialY * 0.052, radialZ * 0.052),
        new Vector3(spokePlaneX - side * 0.008, radialY * 0.12, radialZ * 0.12),
        new Vector3(spokePlaneX, radialY * 0.184, radialZ * 0.184)
      ]), 10, 0.018, 8, false));
      rim.add(mesh(spokeGeometry, rimMaterial, 'WheelSpoke'));
      const lug = mesh(prepareWheelGeometry(new CylinderGeometry(0.014, 0.014, 0.024, 8)), darkChromeMaterial, 'LugNut');
      lug.rotation.z = Math.PI / 2;
      lug.position.set(hubPlaneX + side * 0.016, radialY * 0.055, radialZ * 0.055);
      rim.add(lug);
    }
    const hub = mesh(prepareWheelGeometry(new CylinderGeometry(0.057, 0.057, 0.052, 24)), darkChromeMaterial, 'WheelHub');
    hub.rotation.z = Math.PI / 2;
    hub.position.x = hubPlaneX;
    rim.add(hub);
    wheel.add(rim);
    return wheel;
  }

  private buildUndercarriage(): void {
    const floor = parametricGeometry(30, 12, (u, v, target) => {
      const z = MathUtils.lerp(-1.65, 1.65, u);
      const x = MathUtils.lerp(-0.72, 0.72, v);
      target.set(x, -0.34 + 0.035 * Math.cos(x / 0.72 * Math.PI), z);
      return target;
    });
    this.undercarriage.add(mesh(floor, trimMaterial, 'FloorPan'));
    const differential = mesh(new SphereGeometry(0.18, 20, 12), darkChromeMaterial, 'RearDifferential');
    differential.scale.set(1.35, 0.82, 0.9);
    differential.position.set(0, -0.34, REAR_AXLE_Z);
    this.undercarriage.add(differential);
    const axle = mesh(new CylinderGeometry(0.045, 0.045, 1.75, 14), trimMaterial, 'RearAxle');
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, -0.31, REAR_AXLE_Z);
    this.undercarriage.add(axle);
    for (const side of [-1, 1]) {
      this.undercarriage.add(curve([
        new Vector3(side * 0.28, -0.32, -0.85), new Vector3(side * 0.31, -0.37, 0.45),
        new Vector3(side * 0.47, -0.32, 1.72), new Vector3(side * 0.61, -0.28, 2.47)
      ], 0.025, darkChromeMaterial, 44, 7));
    }
  }

  private buildContactShadow(): void {
    const shadow = mesh(new CircleGeometry(1, 48), contactShadowMaterial, 'ContactShadow');
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.08, 2.52, 1);
    shadow.position.y = -0.565;
    shadow.renderOrder = 1;
    this.group.add(shadow);
  }

  triggerBackfire(intensity: number): void {
    this.backfireTime = 0.17;
    this.backfireStrength = Math.max(this.backfireStrength, intensity);
  }

  updateEffects(dt: number): void {
    this.backfireTime = Math.max(0, this.backfireTime - dt);
    const active = this.backfireTime > 0;
    const envelope = this.backfireTime / 0.17;
    const flicker = 0.88 + Math.sin(this.backfireTime * 155) * 0.12;
    for (let index = 0; index < this.exhaustFlames.length; index++) {
      const flame = this.exhaustFlames[index];
      flame.visible = active;
      if (!active) continue;
      const alternating = index === 0 ? 1 : 0.9;
      flame.scale.setScalar(this.backfireStrength * flicker * alternating);
      flame.scale.z *= 0.55 + envelope * 0.85;
    }
    if (!active) this.backfireStrength = 0;
  }

  updateSteeringWheel(steeringAngle: number): void {
    this.steeringWheel.rotation.z = -steeringAngle * 2.4;
  }

  toggleWireframe(): boolean {
    this.wireframeEnabled = !this.wireframeEnabled;
    this.group.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material instanceof MeshStandardMaterial || material instanceof MeshPhysicalMaterial || material instanceof MeshBasicMaterial) material.wireframe = this.wireframeEnabled;
      }
    });
    return this.wireframeEnabled;
  }

  setSilhouette(enabled: boolean): void {
    if (enabled === this.silhouetteEnabled) return;
    this.silhouetteEnabled = enabled;
    this.group.traverse((object) => {
      if (!(object instanceof Mesh) || object.material === contactShadowMaterial) return;
      if (enabled) {
        this.originalMaterials.set(object, object.material);
        object.material = silhouetteMaterial;
      } else {
        const original = this.originalMaterials.get(object);
        if (original) object.material = original;
      }
    });
    if (!enabled) this.originalMaterials.clear();
  }

  private countTriangles(root: Group): number {
    let triangles = 0;
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      triangles += object.geometry.index ? object.geometry.index.count / 3 : object.geometry.getAttribute('position').count / 3;
    });
    return Math.round(triangles);
  }
}
