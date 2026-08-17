import {
  AmbientLight, BackSide, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3
} from 'three';
import type { GraphicsProfile } from '../config/gameConfig';

const skyMaterial = new ShaderMaterial({
  side: BackSide,
  depthWrite: false,
  fog: false,
  uniforms: {
    topColor: { value: new Color(0x79abc0) },
    horizonColor: { value: new Color(0xd9d5bd) },
    sunColor: { value: new Color(0xffe2a6) },
    sunDirection: { value: new Vector3(-0.46, 0.57, -0.68).normalize() }
  },
  vertexShader: `varying vec3 vDirection; void main(){ vDirection=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `varying vec3 vDirection; uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 sunColor; uniform vec3 sunDirection;
    void main(){ float h=smoothstep(-.12,.72,vDirection.y); vec3 color=mix(horizonColor,topColor,h); float haze=pow(max(dot(normalize(vDirection),sunDirection),0.0),24.0)*.15; gl_FragColor=vec4(color+sunColor*haze,1.0); }`
});

export class Atmosphere {
  readonly group = new Group();
  readonly sun = new DirectionalLight(0xffe5bd, 2.15);
  private readonly sky = new Mesh(new SphereGeometry(900, 24, 12), skyMaterial);
  private readonly target = new Vector3();

  constructor(scene: Scene, profile: GraphicsProfile) {
    scene.background = new Color(0xadc8c4);
    scene.fog = new Fog(0xadc8c4, 95, profile.fogFar);
    const hemisphere = new HemisphereLight(0xc8e1e5, 0x4a4935, 1.05);
    const ambient = new AmbientLight(0xc8d0c2, 0.42);
    this.sun.position.set(-58, 92, 46);
    this.sun.castShadow = profile.shadows;
    this.sun.shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
    this.sun.shadow.camera.left = -52;
    this.sun.shadow.camera.right = 52;
    this.sun.shadow.camera.top = 52;
    this.sun.shadow.camera.bottom = -52;
    this.sun.shadow.camera.near = 8;
    this.sun.shadow.camera.far = 210;
    this.sun.shadow.bias = -0.00012;
    this.sun.shadow.normalBias = 0.035;
    this.sky.frustumCulled = false;
    this.group.add(this.sky, hemisphere, ambient, this.sun, this.sun.target);
    scene.add(this.group);
  }

  update(position: Vector3): void {
    this.sky.position.copy(position);
    this.target.copy(position);
    this.sun.position.set(position.x - 58, position.y + 92, position.z + 46);
    this.sun.target.position.copy(this.target);
  }

  applyProfile(profile: GraphicsProfile, scene: Scene): void {
    this.sun.castShadow = profile.shadows;
    this.sun.shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
    this.sun.shadow.map?.dispose();
    if (scene.fog instanceof Fog) scene.fog.far = profile.fogFar;
  }
}
