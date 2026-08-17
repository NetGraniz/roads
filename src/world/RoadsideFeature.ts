import {
  BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial
} from 'three';
import type { RoadGenerator, RoadsideFeaturePlacement, RoadsideFeatureType } from './RoadGenerator';

const padMaterial = new MeshStandardMaterial({ color: 0x57584f, roughness: 1 });
const foundationMaterial = new MeshStandardMaterial({ color: 0x526f43, roughness: 1 });
const wallMaterial = new MeshStandardMaterial({ color: 0xb7a980, roughness: 0.88 });
const roofMaterial = new MeshStandardMaterial({ color: 0x315247, roughness: 0.78, metalness: 0.12 });
const canopyMaterial = new MeshStandardMaterial({ color: 0xd5d0ba, roughness: 0.72 });
const darkMaterial = new MeshStandardMaterial({ color: 0x27302e, roughness: 0.8 });
const pumpMaterial = new MeshStandardMaterial({ color: 0x54746c, roughness: 0.66, metalness: 0.16 });
const woodMaterial = new MeshStandardMaterial({ color: 0x654b33, roughness: 0.94 });
const lightMaterial = new MeshStandardMaterial({ color: 0xe1b764, emissive: 0x5c3d10, emissiveIntensity: 0.25 });

export class RoadsideFeature {
  readonly group = new Group();
  private readonly station = new Group();
  private readonly rest = new Group();
  private readonly placement: RoadsideFeaturePlacement;
  private type: RoadsideFeatureType = 'none';
  private lodVisible = true;
  private roadDistance = -Infinity;
  private lateralPosition = 0;

  constructor(private readonly road: RoadGenerator) {
    this.placement = road.createRoadsideFeaturePlacement();
    this.buildStation();
    this.buildRestStop();
    this.group.add(this.station, this.rest);
    this.group.visible = false;
    this.group.name = 'Deterministic roadside feature';
    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
  }

  update(chunkIndex: number, _chunkStart: number): void {
    this.road.getRoadsideFeaturePlacement(chunkIndex, this.placement);
    this.type = this.placement.type;
    this.station.visible = this.type === 'station';
    this.rest.visible = this.type === 'rest';
    this.group.visible = this.type !== 'none' && this.lodVisible;
    if (this.type === 'none') return;

    this.roadDistance = this.placement.roadDistance;
    this.lateralPosition = this.placement.lateralPosition;
    this.group.position.copy(this.placement.position);
    this.group.rotation.set(0, this.placement.heading, 0);
    this.group.scale.setScalar(1);
  }

  setLod(distanceInChunks: number): void {
    this.lodVisible = distanceInChunks <= 8;
    this.group.visible = this.type !== 'none' && this.lodVisible;
  }

  getCount(): number { return this.type === 'none' ? 0 : 1; }
  getType(): RoadsideFeatureType { return this.type; }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof Mesh) object.geometry.dispose();
    });
  }

  keepSceneryClear(roadDistance: number, lateral: number): number {
    if (this.type === 'none' || Math.abs(roadDistance - this.roadDistance) > 15 ||
      Math.sign(lateral) !== Math.sign(this.lateralPosition) || Math.abs(lateral - this.lateralPosition) > 13) return lateral;
    return lateral + Math.sign(lateral) * 18;
  }

  private buildStation(): void {
    this.addBox(this.station, [19, 1.4, 20], [0, -0.72, 0], foundationMaterial);
    this.addBox(this.station, [19, 0.12, 20], [0, 0.02, 0], padMaterial);
    this.addBox(this.station, [2.2, 1.4, 8.4], [-9.9, -0.72, 0], foundationMaterial);
    this.addBox(this.station, [2.2, 0.12, 8.4], [-9.9, 0.02, 0], padMaterial);
    this.addBox(this.station, [8, 3.2, 6.4], [4.6, 1.62, 3.8], wallMaterial);
    this.addBox(this.station, [8.8, 0.28, 7.2], [4.6, 3.35, 3.8], roofMaterial);
    this.addBox(this.station, [8.4, 0.3, 6.2], [-3.1, 3.15, -1.5], canopyMaterial);
    this.addBox(this.station, [8.5, 0.24, 0.42], [-3.1, 2.92, -4.35], roofMaterial);
    for (const x of [-6.4, 0.2]) for (const z of [-3.7, 0.7]) {
      const column = new Mesh(new CylinderGeometry(0.13, 0.16, 3.05, 10), darkMaterial);
      column.position.set(x, 1.55, z);
      this.station.add(column);
    }
    for (const z of [-2.9, -0.1]) {
      this.addBox(this.station, [0.75, 1.45, 0.62], [-3.1, 0.78, z], pumpMaterial);
      this.addBox(this.station, [0.46, 0.28, 0.04], [-3.48, 1.02, z], lightMaterial);
    }
    this.addBox(this.station, [3.2, 1.5, 0.08], [4.6, 1.65, 0.56], darkMaterial);
    this.addBox(this.station, [1.1, 2.3, 0.08], [7.1, 1.16, 0.56], darkMaterial);
  }

  private buildRestStop(): void {
    this.addBox(this.rest, [16, 1.4, 17], [0, -0.72, 0], foundationMaterial);
    this.addBox(this.rest, [16, 0.1, 17], [0, 0.015, 0], padMaterial);
    this.addBox(this.rest, [1.8, 1.4, 8.4], [-8.15, -0.72, 0], foundationMaterial);
    this.addBox(this.rest, [1.8, 0.1, 8.4], [-8.15, 0.015, 0], padMaterial);
    this.addBox(this.rest, [7.2, 0.28, 5.4], [2.7, 2.65, 1.4], roofMaterial);
    for (const x of [-0.1, 5.5]) for (const z of [-0.5, 3.3]) {
      this.addBox(this.rest, [0.18, 2.6, 0.18], [x, 1.3, z], woodMaterial);
    }
    this.addBox(this.rest, [3.5, 0.16, 1.05], [2.7, 0.75, 1.4], woodMaterial);
    this.addBox(this.rest, [3.8, 0.12, 0.3], [2.7, 0.46, 0.25], woodMaterial);
    this.addBox(this.rest, [3.8, 0.12, 0.3], [2.7, 0.46, 2.55], woodMaterial);
    this.addBox(this.rest, [0.65, 1.1, 0.65], [-4.8, 0.56, 4.8], darkMaterial);
    this.addBox(this.rest, [2.8, 0.16, 0.75], [-3.5, 0.55, -3.6], woodMaterial);
  }

  private addBox(parent: Group, size: [number, number, number], position: [number, number, number],
    material: MeshStandardMaterial): void {
    const result = new Mesh(new BoxGeometry(...size), material);
    result.position.set(...position);
    parent.add(result);
  }
}
