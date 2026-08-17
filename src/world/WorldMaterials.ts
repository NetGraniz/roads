import { Color, MeshLambertMaterial, MeshStandardMaterial } from 'three';

export const materials = {
  road: new MeshStandardMaterial({ color: 0x32383b, roughness: 0.92, metalness: 0.02 }),
  shoulder: new MeshStandardMaterial({ color: 0x9a947f, roughness: 1 }),
  grass: new MeshLambertMaterial({ color: 0x71955b, vertexColors: true }),
  line: new MeshStandardMaterial({ color: 0xf2ebd1, roughness: 0.8 }),
  trunk: new MeshLambertMaterial({ color: 0x6d5138 }),
  leaves: new MeshLambertMaterial({ color: 0x3f7145 }),
  rock: new MeshLambertMaterial({ color: 0x747874 }),
  post: new MeshLambertMaterial({ color: 0xe9e7dc }),
  postTop: new MeshLambertMaterial({ color: 0x49545a }),
  fog: new Color(0x9ed3df)
};
