import type { LandmarkGeometryKey, LandmarkMaterialKey } from './RoadsideLandmarkResources';
import type { RoadsideLandmarkLod, RoadsideLandmarkPlacement } from './RoadsideLandmarkTypes';

export interface RoadsideLandmarkBuilder {
  build(context: LandmarkBuildContext): void;
}

export interface LandmarkBuildSink {
  primitive(geometry: LandmarkGeometryKey, material: LandmarkMaterialKey,
    x: number, y: number, z: number, sx: number, sy: number, sz: number,
    rx?: number, ry?: number, rz?: number): void;
  light(x: number, y: number, z: number, color: number, intensity?: number): void;
}

export class LandmarkBuildContext {
  constructor(readonly placement: RoadsideLandmarkPlacement, readonly lod: RoadsideLandmarkLod,
    readonly objectDensity: number, private readonly sink: LandmarkBuildSink) {}
  get variant(): number { return this.placement.variantId; }
  get detail(): boolean { return this.lod === 'near'; }
  get midOrNear(): boolean { return this.lod !== 'far'; }
  primitive(geometry: LandmarkGeometryKey, material: LandmarkMaterialKey,
    x: number, y: number, z: number, sx: number, sy: number, sz: number,
    rx = 0, ry = 0, rz = 0): void { this.sink.primitive(geometry, material, x, y, z, sx, sy, sz, rx, ry, rz); }
  box(material: LandmarkMaterialKey, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0): void {
    this.primitive('box', material, x, y, z, sx, sy, sz, 0, ry, 0);
  }
  cylinder(material: LandmarkMaterialKey, x: number, y: number, z: number, radius: number, height: number, rz = 0): void {
    this.primitive('cylinder', material, x, y, z, radius * 2, height, radius * 2, 0, 0, rz);
  }
  gable(material: LandmarkMaterialKey, x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
    this.primitive('gable', material, x, y, z, sx, sy, sz);
  }
  light(x: number, y: number, z: number, color = 0xffd891, intensity = 1): void { this.sink.light(x, y, z, color, intensity); }
}
