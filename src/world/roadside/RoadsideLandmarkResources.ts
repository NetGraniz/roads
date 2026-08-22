import {
  BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, Float32BufferAttribute,
  MeshStandardMaterial, SphereGeometry
} from 'three';

export type LandmarkGeometryKey = 'box' | 'cylinder' | 'cone' | 'sphere' | 'gable';
export type LandmarkMaterialKey = 'asphalt' | 'gravel' | 'concrete' | 'wall' | 'cream' | 'roof'
  | 'dark' | 'metal' | 'corrugated' | 'wood' | 'glass' | 'warmLight' | 'sign'
  | 'hay' | 'fence' | 'carRed' | 'carBlue' | 'carGreen' | 'rubber';

function gableGeometry(): BufferGeometry {
  const positions = [
    -.5,-.5,-.5, .5,-.5,-.5, .5,-.5,.5, -.5,-.5,.5,
    -.5,.1,-.5, -.5,.1,.5, 0,.5,-.5, 0,.5,.5, .5,.1,-.5, .5,.1,.5
  ];
  const indices = [0,1,2,0,2,3, 0,4,6,0,6,1, 1,6,8, 1,8,2, 3,2,9,3,9,5,
    2,8,9, 4,5,7,4,7,6, 6,7,9,6,9,8, 0,3,5,0,5,4];
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3)); geometry.setIndex(indices);
  geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere(); return geometry;
}

export const landmarkGeometries: Readonly<Record<LandmarkGeometryKey, BufferGeometry>> = {
  box: new BoxGeometry(1, 1, 1), cylinder: new CylinderGeometry(.5, .5, 1, 10),
  cone: new ConeGeometry(.5, 1, 8), sphere: new SphereGeometry(.5, 10, 6), gable: gableGeometry()
};

export const landmarkMaterials: Readonly<Record<LandmarkMaterialKey, MeshStandardMaterial>> = {
  asphalt: new MeshStandardMaterial({ color: 0x3d4140, roughness: .96 }),
  gravel: new MeshStandardMaterial({ color: 0x817b6c, roughness: 1 }),
  concrete: new MeshStandardMaterial({ color: 0x8c8e87, roughness: .9 }),
  wall: new MeshStandardMaterial({ color: 0xa99b7c, roughness: .82 }),
  cream: new MeshStandardMaterial({ color: 0xd0c4a5, roughness: .78 }),
  roof: new MeshStandardMaterial({ color: 0x31413e, roughness: .72, metalness: .16 }),
  dark: new MeshStandardMaterial({ color: 0x222827, roughness: .76, metalness: .2 }),
  metal: new MeshStandardMaterial({ color: 0x798282, roughness: .46, metalness: .72 }),
  corrugated: new MeshStandardMaterial({ color: 0x60706b, roughness: .62, metalness: .48 }),
  wood: new MeshStandardMaterial({ color: 0x624b35, roughness: .94 }),
  glass: new MeshStandardMaterial({ color: 0x3f5e61, roughness: .18, metalness: .08,
    emissive: 0x3a2912, emissiveIntensity: .05 }),
  warmLight: new MeshStandardMaterial({ color: 0xf0cc78, roughness: .35,
    emissive: 0x8b5818, emissiveIntensity: .12 }),
  sign: new MeshStandardMaterial({ color: 0x5a8077, roughness: .48, metalness: .15,
    emissive: 0x17352e, emissiveIntensity: .04 }),
  hay: new MeshStandardMaterial({ color: 0xb89b48, roughness: 1 }),
  fence: new MeshStandardMaterial({ color: 0x4c5552, roughness: .68, metalness: .52 }),
  carRed: new MeshStandardMaterial({ color: 0x70241f, roughness: .34, metalness: .48 }),
  carBlue: new MeshStandardMaterial({ color: 0x284660, roughness: .34, metalness: .48 }),
  carGreen: new MeshStandardMaterial({ color: 0x345345, roughness: .38, metalness: .42 }),
  rubber: new MeshStandardMaterial({ color: 0x111414, roughness: .94 })
};

export function updateLandmarkNightMaterials(nightFactor: number): void {
  landmarkMaterials.warmLight.emissiveIntensity = .12 + nightFactor * 3.1;
  landmarkMaterials.glass.emissiveIntensity = .05 + nightFactor * 1.35;
  landmarkMaterials.sign.emissiveIntensity = .04 + nightFactor * 1.8;
}
