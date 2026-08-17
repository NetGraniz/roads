import {
  BoxGeometry, BufferGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, TorusGeometry, Vector3
} from 'three';
import { VEHICLE_CONFIG } from '../config/gameConfig';

interface BodySection {
  z: number;
  width: number;
  bottom: number;
  shoulder: number;
  topWidth: number;
  top: number;
}

const bodyMaterial = new MeshPhysicalMaterial({
  color: 0x9b2f20, metalness: 0.58, roughness: 0.24,
  clearcoat: 0.95, clearcoatRoughness: 0.11
});
const bodyDarkMaterial = new MeshPhysicalMaterial({
  color: 0x35140f, metalness: 0.48, roughness: 0.3, clearcoat: 0.78, clearcoatRoughness: 0.14
});
const chromeMaterial = new MeshStandardMaterial({ color: 0xc8ccca, metalness: 0.88, roughness: 0.2 });
const blackTrimMaterial = new MeshStandardMaterial({ color: 0x111414, metalness: 0.22, roughness: 0.58 });
const grilleMaterial = new MeshStandardMaterial({ color: 0x090b0b, metalness: 0.35, roughness: 0.48 });
const rubberMaterial = new MeshStandardMaterial({ color: 0x0b0d0d, metalness: 0, roughness: 0.96 });
const rimMaterial = new MeshStandardMaterial({ color: 0x9da19f, metalness: 0.82, roughness: 0.24 });
const brakeMaterial = new MeshStandardMaterial({ color: 0x5e6260, metalness: 0.72, roughness: 0.42 });
const caliperMaterial = new MeshStandardMaterial({ color: 0x9b3825, metalness: 0.2, roughness: 0.55 });
const interiorMaterial = new MeshStandardMaterial({ color: 0x171413, roughness: 0.86 });
const interiorAccentMaterial = new MeshStandardMaterial({ color: 0x44352e, roughness: 0.72 });
const glassMaterial = new MeshPhysicalMaterial({
  color: 0x182b32, roughness: 0.16, metalness: 0.05, transparent: true,
  opacity: 0.72, transmission: 0.12, thickness: 0.08, side: DoubleSide, depthWrite: false
});
const headlightMaterial = new MeshPhysicalMaterial({
  color: 0xe9e1c8, roughness: 0.18, metalness: 0.05, clearcoat: 0.8,
  emissive: 0x5b522d, emissiveIntensity: 0.34
});
const tailMaterial = new MeshStandardMaterial({
  color: 0x861b17, emissive: 0x5b0b09, emissiveIntensity: 0.86, roughness: 0.38
});
const reverseMaterial = new MeshStandardMaterial({
  color: 0xd8d4c4, emissive: 0x47443a, emissiveIntensity: 0.25, roughness: 0.35
});
const amberMaterial = new MeshStandardMaterial({
  color: 0xd07922, emissive: 0x62300a, emissiveIntensity: 0.5, roughness: 0.42
});
const contactShadowMaterial = new MeshBasicMaterial({
  color: 0x050808, transparent: true, opacity: 0.27, depthWrite: false, side: DoubleSide
});

function loftGeometry(sections: readonly BodySection[]): BufferGeometry {
  const profileCount = 8;
  const positions: number[] = [];
  for (const section of sections) {
    const lowerWidth = section.width * 0.9;
    const points = [
      [-lowerWidth, section.bottom],
      [-section.width, section.bottom + 0.13],
      [-section.width, section.shoulder],
      [-section.topWidth, section.top],
      [section.topWidth, section.top],
      [section.width, section.shoulder],
      [section.width, section.bottom + 0.13],
      [lowerWidth, section.bottom]
    ];
    for (const [x, y] of points) positions.push(x, y, section.z);
  }
  const indices: number[] = [];
  for (let section = 0; section < sections.length - 1; section++) {
    for (let side = 0; side < profileCount; side++) {
      const nextSide = (side + 1) % profileCount;
      const a = section * profileCount + side;
      const b = section * profileCount + nextSide;
      const c = (section + 1) * profileCount + side;
      const d = (section + 1) * profileCount + nextSide;
      indices.push(a, b, c, c, b, d);
    }
  }
  for (const end of [0, sections.length - 1]) {
    const centerIndex = positions.length / 3;
    const section = sections[end];
    positions.push(0, (section.bottom + section.top) * 0.5, section.z);
    for (let side = 0; side < profileCount; side++) {
      const next = (side + 1) % profileCount;
      if (end === 0) indices.push(centerIndex, next, side);
      else indices.push(centerIndex, end * profileCount + side, end * profileCount + next);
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

function quadGeometry(a: Vector3, b: Vector3, c: Vector3, d: Vector3): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z
  ], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function mesh(geometry: BufferGeometry, material: MeshStandardMaterial | MeshPhysicalMaterial | MeshBasicMaterial): Mesh {
  const result = new Mesh(geometry, material);
  result.castShadow = material !== glassMaterial && material !== contactShadowMaterial;
  result.receiveShadow = material !== glassMaterial;
  return result;
}

function addBox(parent: Group, size: [number, number, number], position: [number, number, number],
  material: MeshStandardMaterial | MeshPhysicalMaterial, rotation: [number, number, number] = [0, 0, 0]): Mesh {
  const result = mesh(new BoxGeometry(...size, 2, 2, 2), material);
  result.position.set(...position);
  result.rotation.set(...rotation);
  parent.add(result);
  return result;
}

export class VehicleModel {
  readonly group = new Group();
  readonly wheels: Group[] = [];
  readonly frontPivots: Group[] = [];
  readonly triangleCount: number;

  constructor() {
    this.buildBody();
    this.buildFascias();
    this.buildInteriorAndGlass();
    this.buildWheels();
    this.buildContactShadow();
    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.castShadow = object.material !== glassMaterial && object.material !== contactShadowMaterial;
        object.receiveShadow = object.material !== glassMaterial;
      }
    });
    this.triangleCount = this.countTriangles();
  }

  private buildBody(): void {
    const lowerBody = mesh(loftGeometry([
      { z: -2.46, width: 0.86, bottom: -0.3, shoulder: 0.18, topWidth: 0.72, top: 0.42 },
      { z: -2.25, width: 0.98, bottom: -0.32, shoulder: 0.35, topWidth: 0.84, top: 0.52 },
      { z: -1.62, width: 1.03, bottom: -0.33, shoulder: 0.48, topWidth: 0.91, top: 0.59 },
      { z: -0.72, width: 1.04, bottom: -0.34, shoulder: 0.52, topWidth: 0.91, top: 0.59 },
      { z: 0.55, width: 1.05, bottom: -0.34, shoulder: 0.54, topWidth: 0.92, top: 0.6 },
      { z: 1.45, width: 1.09, bottom: -0.32, shoulder: 0.58, topWidth: 0.95, top: 0.63 },
      { z: 2.16, width: 1.02, bottom: -0.29, shoulder: 0.52, topWidth: 0.84, top: 0.57 },
      { z: 2.38, width: 0.9, bottom: -0.22, shoulder: 0.4, topWidth: 0.75, top: 0.48 }
    ]), bodyMaterial);
    this.group.add(lowerBody);

    const cabin = mesh(loftGeometry([
      { z: -0.72, width: 0.86, bottom: 0.48, shoulder: 0.56, topWidth: 0.69, top: 0.72 },
      { z: -0.4, width: 0.82, bottom: 0.51, shoulder: 0.84, topWidth: 0.62, top: 1.18 },
      { z: 0.48, width: 0.83, bottom: 0.52, shoulder: 0.94, topWidth: 0.65, top: 1.24 },
      { z: 0.9, width: 0.77, bottom: 0.51, shoulder: 0.82, topWidth: 0.58, top: 1.09 },
      { z: 1.18, width: 0.68, bottom: 0.5, shoulder: 0.65, topWidth: 0.52, top: 0.72 }
    ]), bodyMaterial);
    this.group.add(cabin);

    addBox(this.group, [1.67, 0.08, 1.42], [0, 0.64, -1.38], bodyMaterial, [-0.035, 0, 0]);
    addBox(this.group, [0.68, 0.08, 0.92], [0, 0.71, -1.47], bodyDarkMaterial, [-0.035, 0, 0]);
    addBox(this.group, [0.48, 0.06, 0.48], [0, 0.77, -1.54], grilleMaterial, [-0.035, 0, 0]);
    addBox(this.group, [1.78, 0.07, 0.82], [0, 0.68, 1.63], bodyMaterial, [0.025, 0, 0]);
    addBox(this.group, [0.08, 0.2, 2.0], [-1.045, -0.1, 0.1], blackTrimMaterial);
    addBox(this.group, [0.08, 0.2, 2.0], [1.045, -0.1, 0.1], blackTrimMaterial);
    for (const side of [-1, 1]) {
      addBox(this.group, [0.07, 0.12, 0.24], [side * 0.93, 0.68, -0.48], bodyDarkMaterial, [0, 0, side * 0.12]);
      addBox(this.group, [0.035, 0.045, 0.22], [side * 1.075, 0.35, 0.3], chromeMaterial);
      addBox(this.group, [0.035, 0.06, 0.18], [side * 1.07, 0.13, -1.92], amberMaterial);
      addBox(this.group, [0.035, 0.06, 0.18], [side * 1.07, 0.15, 1.95], tailMaterial);
    }
    for (const x of [-1.055, 1.055]) {
      for (const z of [-1.47, 1.43]) {
        const cavity = mesh(new CircleGeometry(0.445, 40), grilleMaterial);
        cavity.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2;
        cavity.position.set(x, -0.2, z);
        this.group.add(cavity);
        const arch = mesh(new TorusGeometry(0.445, 0.055, 10, 48, Math.PI), bodyDarkMaterial);
        arch.rotation.y = Math.PI / 2;
        arch.rotation.x = Math.PI / 2;
        arch.position.set(x, -0.2, z);
        this.group.add(arch);
      }
    }
  }

  private buildFascias(): void {
    addBox(this.group, [1.82, 0.34, 0.1], [0, 0.23, -2.44], grilleMaterial);
    addBox(this.group, [2.0, 0.11, 0.14], [0, -0.06, -2.5], chromeMaterial);
    addBox(this.group, [1.72, 0.16, 0.12], [0, -0.21, -2.42], blackTrimMaterial);
    const headlightGeometry = new CylinderGeometry(0.155, 0.17, 0.09, 32);
    headlightGeometry.rotateX(Math.PI / 2);
    for (const x of [-0.72, -0.34, 0.34, 0.72]) {
      const light = mesh(headlightGeometry, headlightMaterial);
      light.position.set(x, 0.28, -2.51);
      this.group.add(light);
    }
    for (let i = -4; i <= 4; i++) addBox(this.group, [0.025, 0.25, 0.035], [i * 0.18, 0.23, -2.505], chromeMaterial);
    for (const x of [-0.88, 0.88]) addBox(this.group, [0.18, 0.09, 0.07], [x, 0.02, -2.53], amberMaterial);

    addBox(this.group, [1.88, 0.33, 0.1], [0, 0.25, 2.37], grilleMaterial);
    addBox(this.group, [2.02, 0.12, 0.14], [0, -0.08, 2.46], chromeMaterial);
    for (const side of [-1, 1]) {
      for (let segment = 0; segment < 3; segment++) {
        addBox(this.group, [0.17, 0.16, 0.07], [side * (0.5 + segment * 0.19), 0.3, 2.44], tailMaterial);
      }
    }
    addBox(this.group, [0.36, 0.18, 0.07], [0, 0.23, 2.45], blackTrimMaterial);
    addBox(this.group, [0.12, 0.08, 0.075], [-0.24, 0.23, 2.5], reverseMaterial);
    addBox(this.group, [0.12, 0.08, 0.075], [0.24, 0.23, 2.5], reverseMaterial);
    const exhaustGeometry = new CylinderGeometry(0.065, 0.075, 0.42, 18, 1, true);
    exhaustGeometry.rotateX(Math.PI / 2);
    for (const x of [-0.62, 0.62]) {
      const exhaust = mesh(exhaustGeometry, chromeMaterial);
      exhaust.position.set(x, -0.27, 2.42);
      this.group.add(exhaust);
    }
  }

  private buildInteriorAndGlass(): void {
    addBox(this.group, [1.46, 0.12, 1.8], [0, 0.43, 0.2], interiorMaterial);
    addBox(this.group, [1.48, 0.28, 0.3], [0, 0.69, -0.5], interiorMaterial, [-0.08, 0, 0]);
    addBox(this.group, [0.22, 0.17, 0.06], [-0.38, 0.79, -0.68], blackTrimMaterial);
    addBox(this.group, [0.2, 0.15, 0.06], [-0.1, 0.79, -0.68], blackTrimMaterial);
    for (const x of [-0.38, 0.38]) {
      addBox(this.group, [0.43, 0.16, 0.5], [x, 0.54, 0.02], interiorAccentMaterial);
      addBox(this.group, [0.42, 0.62, 0.16], [x, 0.78, 0.25], interiorAccentMaterial, [-0.16, 0, 0]);
    }
    addBox(this.group, [0.33, 0.18, 0.92], [0, 0.55, 0.22], interiorMaterial);
    addBox(this.group, [1.25, 0.18, 0.5], [0, 0.58, 0.78], interiorAccentMaterial);
    addBox(this.group, [1.2, 0.43, 0.15], [0, 0.76, 0.98], interiorAccentMaterial, [0.16, 0, 0]);
    const steeringWheel = mesh(new TorusGeometry(0.16, 0.025, 10, 32), blackTrimMaterial);
    steeringWheel.position.set(-0.38, 0.8, -0.52);
    steeringWheel.rotation.x = -0.2;
    this.group.add(steeringWheel);

    const windshield = mesh(quadGeometry(
      new Vector3(-0.76, 0.61, -0.7), new Vector3(0.76, 0.61, -0.7),
      new Vector3(0.59, 1.16, -0.39), new Vector3(-0.59, 1.16, -0.39)
    ), glassMaterial);
    const rearWindow = mesh(quadGeometry(
      new Vector3(-0.58, 1.13, 0.53), new Vector3(0.58, 1.13, 0.53),
      new Vector3(0.7, 0.61, 1.12), new Vector3(-0.7, 0.61, 1.12)
    ), glassMaterial);
    this.group.add(windshield, rearWindow);
    for (const side of [-1, 1]) {
      const x = side * 0.805;
      const sideGlass = mesh(quadGeometry(
        new Vector3(x, 0.61, -0.59), new Vector3(x, 1.13, -0.32),
        new Vector3(x, 1.12, 0.48), new Vector3(x, 0.61, 0.95)
      ), glassMaterial);
      this.group.add(sideGlass);
      addBox(this.group, [0.035, 0.58, 0.055], [x, 0.86, 0.53], blackTrimMaterial, [-0.5, 0, 0]);
      addBox(this.group, [0.035, 0.07, 1.52], [x, 0.59, 0.17], blackTrimMaterial);
    }
  }

  private buildWheels(): void {
    for (const z of [-1.47, 1.43]) {
      for (const x of [-1.08, 1.08]) {
        const pivot = new Group();
        pivot.position.set(Math.sign(x) * 0.96, -0.2, z);
        const wheel = this.createWheel(Math.sign(x));
        pivot.add(wheel);
        this.group.add(pivot);
        this.wheels.push(wheel);
        if (z < 0) this.frontPivots.push(pivot);
      }
    }
  }

  private createWheel(side: number): Group {
    const wheel = new Group();
    const tyreGeometry = new TorusGeometry(VEHICLE_CONFIG.wheelRadius - 0.125, 0.13, 32, 96);
    tyreGeometry.rotateY(Math.PI / 2);
    const tyre = mesh(tyreGeometry, rubberMaterial);
    wheel.add(tyre);
    const rimGeometry = new CylinderGeometry(0.225, 0.225, 0.135, 48, 2);
    rimGeometry.rotateZ(Math.PI / 2);
    const rim = mesh(rimGeometry, rimMaterial);
    rim.position.x = side * 0.13;
    wheel.add(rim);
    const discGeometry = new CylinderGeometry(0.18, 0.18, 0.025, 48);
    discGeometry.rotateZ(Math.PI / 2);
    const disc = mesh(discGeometry, brakeMaterial);
    disc.position.x = side * 0.105;
    wheel.add(disc);
    for (let i = 0; i < 5; i++) {
      const spoke = mesh(new BoxGeometry(0.055, 0.26, 0.045, 1, 3, 1), rimMaterial);
      spoke.position.x = side * 0.155;
      spoke.rotation.x = i / 5 * Math.PI * 2;
      wheel.add(spoke);
    }
    const caliper = mesh(new BoxGeometry(0.045, 0.14, 0.07), caliperMaterial);
    caliper.position.set(side * 0.12, 0.06, 0.12);
    wheel.add(caliper);
    return wheel;
  }

  private buildContactShadow(): void {
    const shadow = mesh(new CircleGeometry(1, 48), contactShadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.08, 2.35, 1);
    shadow.position.y = -0.56;
    shadow.renderOrder = 1;
    this.group.add(shadow);
  }

  private countTriangles(): number {
    let triangles = 0;
    this.group.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      triangles += object.geometry.index ? object.geometry.index.count / 3 : object.geometry.getAttribute('position').count / 3;
    });
    return Math.round(triangles);
  }
}
