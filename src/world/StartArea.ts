import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3
} from 'three';
import type { RoadGenerator } from './RoadGenerator';

const parkingMaterial = new MeshStandardMaterial({ color: 0x343837, roughness: 0.96 });
const groundMaterial = new MeshStandardMaterial({ color: 0x789b66, roughness: 1 });
const lineMaterial = new MeshStandardMaterial({ color: 0xd8d6c9, roughness: 0.9 });
const woodMaterial = new MeshStandardMaterial({ color: 0x604936, roughness: 0.92 });
const roofMaterial = new MeshStandardMaterial({ color: 0x29433a, roughness: 0.82, metalness: 0.12 });
const stoneMaterial = new MeshStandardMaterial({ color: 0x77796f, roughness: 1 });
const kioskMaterial = new MeshStandardMaterial({ color: 0xb08d5e, roughness: 0.88 });

export class StartArea {
  readonly group = new Group();
  private readonly forward = new Vector3();

  constructor(road: RoadGenerator) {
    const sample = road.sample(0);
    this.forward.set(sample.tangent.x, 0, sample.tangent.z).normalize();
    this.group.position.copy(sample.position).addScaledVector(this.forward, -14);
    this.group.rotation.y = sample.heading;
    this.group.name = 'Start parking';

    this.addBox([190, 0.28, 100], [0, -0.18, 13], groundMaterial);
    this.addBox([30, 0.1, 42], [0, -0.015, 7], parkingMaterial);
    this.addBox([9.2, 0.1, 22], [0, 0, -19], parkingMaterial);

    for (const side of [-1, 1]) {
      for (let bay = 0; bay < 4; bay++) {
        this.addBox([0.09, 0.025, 4.7], [side * (5.1 + bay * 2.7), 0.055, 4.5], lineMaterial);
      }
      this.addBox([9.6, 0.025, 0.1], [side * 9.4, 0.055, 2.15], lineMaterial);
      this.addBox([9.6, 0.025, 0.1], [side * 9.4, 0.055, 6.85], lineMaterial);
    }
    for (let segment = 0; segment < 5; segment++) {
      this.addBox([0.12, 0.028, 2.2], [0, 0.06, -5 + segment * 4.2], lineMaterial);
    }

    this.buildShelter(-10.5, 18);
    this.buildKiosk(10.4, 18.5);
    for (const x of [-13.2, -11.4, 11.4, 13.2]) {
      const bollard = new Mesh(new CylinderGeometry(0.09, 0.12, 0.85, 8), stoneMaterial);
      bollard.position.set(x, 0.43, 11.7);
      this.group.add(bollard);
    }

    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.castShadow = object.material !== groundMaterial && object.material !== parkingMaterial && object.material !== lineMaterial;
        object.receiveShadow = true;
      }
    });
  }

  shiftOrigin(deltaZ: number): void { this.group.position.z += deltaZ; }

  private buildShelter(x: number, z: number): void {
    this.addBox([7.2, 0.28, 5.4], [x, 2.65, z], roofMaterial);
    for (const dx of [-2.8, 2.8]) for (const dz of [-1.9, 1.9]) {
      this.addBox([0.18, 2.6, 0.18], [x + dx, 1.3, z + dz], woodMaterial);
    }
    this.addBox([3.6, 0.16, 1.15], [x, 0.72, z], woodMaterial);
    this.addBox([3.8, 0.12, 0.32], [x, 0.45, z - 1.15], woodMaterial);
    this.addBox([3.8, 0.12, 0.32], [x, 0.45, z + 1.15], woodMaterial);
  }

  private buildKiosk(x: number, z: number): void {
    this.addBox([5.4, 2.6, 4.2], [x, 1.3, z], kioskMaterial);
    this.addBox([6, 0.24, 4.8], [x, 2.72, z], roofMaterial);
    this.addBox([2.6, 1.15, 0.08], [x, 1.45, z - 2.14], lineMaterial);
    this.addBox([1.1, 2.1, 0.08], [x + 1.75, 1.05, z - 2.14], woodMaterial);
  }

  private addBox(size: [number, number, number], position: [number, number, number],
    material: MeshStandardMaterial): Mesh {
    const result = new Mesh(new BoxGeometry(...size), material);
    result.position.set(...position);
    this.group.add(result);
    return result;
  }
}
