import {
  BackSide, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Texture, WebGLRenderer
} from 'three';

export function createVehicleEnvironment(renderer: WebGLRenderer): Texture {
  const environmentScene = new Scene();
  const geometry = new SphereGeometry(24, 48, 24);
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDirection;
      void main() {
        float elevation = vDirection.y;
        vec3 ground = vec3(0.105, 0.145, 0.085);
        vec3 horizon = vec3(0.78, 0.84, 0.78);
        vec3 sky = vec3(0.27, 0.62, 0.82);
        float horizonBlend = smoothstep(-0.12, 0.1, elevation);
        vec3 color = mix(ground, horizon, horizonBlend);
        color = mix(color, sky, smoothstep(0.03, 0.72, elevation));
        float brightHorizon = exp(-pow(elevation * 8.0, 2.0)) * 0.22;
        color += vec3(brightHorizon);
        gl_FragColor = vec4(color, 1.0);
      }
    `
  });
  environmentScene.add(new Mesh(geometry, material));
  const generator = new PMREMGenerator(renderer);
  generator.compileEquirectangularShader();
  const target = generator.fromScene(environmentScene, 0.035, 0.1, 60);
  const texture = target.texture;
  geometry.dispose();
  material.dispose();
  generator.dispose();
  return texture;
}
