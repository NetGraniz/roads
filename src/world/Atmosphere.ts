import {
  AmbientLight, BackSide, CameraHelper, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3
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
  private readonly constantSunOffset = new Vector3(-58, 92, 46);
  private readonly snappedAnchor = new Vector3();
  private readonly shadowHelper: CameraHelper;
  private shadowRadius = 60;
  private shadowMapSize = 1024;

  constructor(scene: Scene, profile: GraphicsProfile) {
    scene.background = new Color(0xadc8c4);
    scene.fog = new Fog(0xadc8c4, 95, profile.fogFar);
    const hemisphere = new HemisphereLight(0xc8e1e5, 0x4a4935, 1.05);
    const ambient = new AmbientLight(0xc8d0c2, 0.42);
    this.sun.position.copy(this.constantSunOffset);
    this.sun.castShadow = profile.shadows;
    this.sun.shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
    this.sun.shadow.camera.left = -profile.shadowRadius;
    this.sun.shadow.camera.right = profile.shadowRadius;
    this.sun.shadow.camera.top = profile.shadowRadius;
    this.sun.shadow.camera.bottom = -profile.shadowRadius;
    this.sun.shadow.camera.near = 8;
    this.sun.shadow.camera.far = 210;
    this.sun.shadow.bias = -0.00009;
    this.sun.shadow.normalBias = 0.045;
    this.shadowRadius = profile.shadowRadius;
    this.shadowMapSize = profile.shadowSize;
    this.shadowHelper = new CameraHelper(this.sun.shadow.camera);
    this.shadowHelper.visible = false;
    this.sky.frustumCulled = false;
    this.group.add(this.sky, hemisphere, ambient, this.sun, this.sun.target, this.shadowHelper);
    scene.add(this.group);
  }

  update(position: Vector3): void {
    this.sky.position.copy(position);
    const worldUnitsPerTexel = this.shadowRadius * 2 / this.shadowMapSize;
    this.snappedAnchor.set(
      Math.round(position.x / worldUnitsPerTexel) * worldUnitsPerTexel,
      position.y,
      Math.round(position.z / worldUnitsPerTexel) * worldUnitsPerTexel
    );
    this.sun.position.copy(this.snappedAnchor).add(this.constantSunOffset);
    this.sun.target.position.copy(this.snappedAnchor);
    if (this.shadowHelper.visible) this.shadowHelper.update();
  }

  applyProfile(profile: GraphicsProfile, scene: Scene): void {
    this.sun.castShadow = profile.shadows;
    if (this.shadowMapSize !== profile.shadowSize) {
      this.shadowMapSize = profile.shadowSize;
      this.sun.shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.shadowRadius = profile.shadowRadius;
    this.sun.shadow.camera.left = -profile.shadowRadius;
    this.sun.shadow.camera.right = profile.shadowRadius;
    this.sun.shadow.camera.top = profile.shadowRadius;
    this.sun.shadow.camera.bottom = -profile.shadowRadius;
    this.sun.shadow.camera.updateProjectionMatrix();
    if (scene.fog instanceof Fog) scene.fog.far = profile.fogFar;
  }

  setDebugEnabled(enabled: boolean): void { this.shadowHelper.visible = import.meta.env.DEV && enabled; }

  getDebugState(): { sun: Vector3; target: Vector3; bounds: string } {
    return {
      sun: this.sun.position,
      target: this.sun.target.position,
      bounds: `${(-this.shadowRadius).toFixed(0)}..${this.shadowRadius.toFixed(0)} @ ${this.shadowMapSize}`
    };
  }
}
