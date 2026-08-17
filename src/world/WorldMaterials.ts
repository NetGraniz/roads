import { Color, MeshStandardMaterial } from 'three';

function proceduralStandard(color: number, roughness: number, kind: 'road' | 'terrain'): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color, roughness, metalness: 0, vertexColors: kind === 'terrain' });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vProceduralWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvProceduralWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vProceduralWorld;\nfloat hash21(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); }\nfloat valueNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x),f.y); }`)
      .replace('#include <color_fragment>', kind === 'road'
        ? `#include <color_fragment>\nfloat fine = valueNoise(vProceduralWorld.xz * 2.8) - .5;\nfloat broad = valueNoise(vProceduralWorld.xz * .075) - .5;\ndiffuseColor.rgb *= 1.0 + fine * .035 + broad * .075;`
        : `#include <color_fragment>\nfloat broad = valueNoise(vProceduralWorld.xz * .045);\nfloat detail = valueNoise(vProceduralWorld.xz * .32);\ndiffuseColor.rgb *= .88 + broad * .16 + detail * .035;`);
  };
  material.customProgramCacheKey = () => `procedural-${kind}-2`;
  return material;
}

export const materials = {
  road: proceduralStandard(0x292d2d, 0.94, 'road'),
  shoulder: new MeshStandardMaterial({ color: 0x827b69, roughness: 1 }),
  verge: new MeshStandardMaterial({ color: 0x8a9d72, roughness: 1, vertexColors: true }),
  grass: proceduralStandard(0x789b66, 1, 'terrain'),
  midGrass: proceduralStandard(0x6f9060, 1, 'terrain'),
  farGrass: proceduralStandard(0x657f58, 1, 'terrain'),
  line: new MeshStandardMaterial({ color: 0xdedccf, roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  rock: new MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true }),
  post: new MeshStandardMaterial({ color: 0xd7d5c9, roughness: 0.9 }),
  postTop: new MeshStandardMaterial({ color: 0x3f4949, roughness: 0.9 }),
  fog: new Color(0xadc8c4),
  horizon: new Color(0xc9d7c8)
};
