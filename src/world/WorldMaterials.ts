import { Color, MeshStandardMaterial } from 'three';

interface WindShader { uniforms: { uWindTime: { value: number } } }
const windShaders: WindShader[] = [];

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

function addWind(material: MeshStandardMaterial, amplitude: number): MeshStandardMaterial {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    shader.uniforms.uWindTime = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nfloat windPhase = position.x * 1.7 + position.z * 1.3;\n#ifdef USE_INSTANCING\nwindPhase += instanceMatrix[3].x * .17 + instanceMatrix[3].z * .11;\n#endif\nfloat windWeight = smoothstep(0.0, 2.5, max(position.y, 0.0));\ntransformed.x += sin(uWindTime * .72 + windPhase) * ${amplitude.toFixed(3)} * windWeight;`);
    windShaders.push(shader as unknown as WindShader);
  };
  material.customProgramCacheKey = () => `wind-${amplitude}-${previous.toString().length}`;
  return material;
}

export function updateWind(timeSeconds: number): void {
  for (const shader of windShaders) shader.uniforms.uWindTime.value = timeSeconds;
}

export const materials = {
  road: proceduralStandard(0x292d2d, 0.94, 'road'),
  shoulder: new MeshStandardMaterial({ color: 0x827b69, roughness: 1 }),
  verge: new MeshStandardMaterial({ color: 0x8a9d72, roughness: 1, vertexColors: true }),
  grass: proceduralStandard(0x789b66, 1, 'terrain'),
  midGrass: proceduralStandard(0x6f9060, 1, 'terrain'),
  farGrass: proceduralStandard(0x657f58, 1, 'terrain'),
  line: new MeshStandardMaterial({ color: 0xdedccf, roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  trunk: new MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true }),
  leaves: addWind(new MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, vertexColors: true, emissive: 0x183d28, emissiveIntensity: 0.42 }), 0.055),
  forest: new MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true, emissive: 0x102c1d, emissiveIntensity: 0.34 }),
  grassBlades: addWind(new MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true, side: 2, emissive: 0x142b16, emissiveIntensity: 0.18 }), 0.11),
  fern: addWind(new MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true, side: 2, emissive: 0x17361d, emissiveIntensity: 0.2 }), 0.07),
  bush: new MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true, emissive: 0x15351e, emissiveIntensity: 0.22 }),
  flower: new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true }),
  rock: new MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true }),
  post: new MeshStandardMaterial({ color: 0xd7d5c9, roughness: 0.9 }),
  postTop: new MeshStandardMaterial({ color: 0x3f4949, roughness: 0.9 }),
  fog: new Color(0xadc8c4),
  horizon: new Color(0xc9d7c8)
};
