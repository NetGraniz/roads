import {
  AmbientLight, BackSide, CameraHelper, Color, DirectionalLight, Fog, Group, HemisphereLight,
  MathUtils, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3
} from 'three';
import type { GraphicsProfile } from '../config/gameConfig';
import type { GraphicsSettings } from '../config/GraphicsSettings';

const skyMaterial = new ShaderMaterial({
  side: BackSide, depthWrite: false, fog: false,
  uniforms: {
    topColor:{value:new Color(0x55afe2)}, horizonColor:{value:new Color(0xd9edf2)},
    nightTopColor:{value:new Color(0x010716)}, nightHorizonColor:{value:new Color(0x10233b)},
    sunColor:{value:new Color(0xffdc9b)}, sunDirection:{value:new Vector3(-.46,.57,-.68).normalize()},
    nightMix:{value:0}, elapsed:{value:0}, cloudsEnabled:{value:1}, cloudDensity:{value:.55},
    cloudCoverage:{value:.56}, cloudOpacity:{value:.62}, cloudSpeed:{value:.28}, cloudQuality:{value:4},
    sunGlare:{value:.45}, lensFlare:{value:.25}
  },
  vertexShader:`varying vec3 vDirection;void main(){vDirection=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}`,
  fragmentShader:`
varying vec3 vDirection;uniform vec3 topColor,horizonColor,nightTopColor,nightHorizonColor,sunColor,sunDirection;
uniform float nightMix,elapsed,cloudsEnabled,cloudDensity,cloudCoverage,cloudOpacity,cloudSpeed,cloudQuality,sunGlare,lensFlare;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.54;for(int i=0;i<5;i++){v+=noise(p)*a*step(float(i)+.5,cloudQuality);p=p*2.03+17.1;a*=.48;}return v;}
void main(){vec3 d=normalize(vDirection);float h=smoothstep(-.1,.72,d.y);vec3 day=mix(horizonColor,topColor,h),night=mix(nightHorizonColor,nightTopColor,h);vec3 c=mix(day,night,nightMix);
float sd=max(dot(d,sunDirection),0.);float disk=smoothstep(.99955,.99988,sd)*(1.-nightMix);float glow=pow(sd,128.)*sunGlare*.3*(1.-nightMix);c+=sunColor*(disk*1.45+glow);
float mask=smoothstep(.02,.22,d.y);vec2 uv=d.xz/max(.12,d.y+.28)*.72+vec2(elapsed*cloudSpeed*.006,elapsed*cloudSpeed*.002);float cloud=fbm(uv*1.35)+fbm(uv*.61+29.)*.34;cloud=smoothstep(cloudCoverage,cloudCoverage+.25,cloud)*cloudDensity*cloudsEnabled*mask;
vec3 cloudDay=mix(vec3(.68,.72,.73),vec3(1.,.97,.89),max(sunDirection.y,0.)),cloudNight=vec3(.045,.065,.09);c=mix(c,mix(cloudDay,cloudNight,nightMix),cloud*cloudOpacity);
vec2 cell=floor(d.xz/max(.06,d.y+.18)*420.);float star=step(.9965,hash(cell))*pow(max(d.y,0.),.45)*nightMix;c+=vec3(.72,.82,1.)*star;
c+=vec3(1.,.76,.5)*pow(sd,320.)*lensFlare*.07*(1.-nightMix);gl_FragColor=vec4(c,1.);}`
});

export class Atmosphere {
  readonly group=new Group(); readonly sun=new DirectionalLight(0xffe5bd,2.15); exposure=1;
  private readonly sky=new Mesh(new SphereGeometry(1100,48,24),skyMaterial);
  private readonly hemisphere=new HemisphereLight(0xc8e1e5,0x4a4935,1.05);
  private readonly ambient=new AmbientLight(0xc8d0c2,.42);
  private readonly sunOffset=new Vector3(); private readonly sunDirection=new Vector3(-.46,.57,-.68).normalize(); private readonly targetSunDirection=new Vector3(); private readonly snappedAnchor=new Vector3();
  private readonly shadowHelper:CameraHelper; private readonly fogDay=new Color(0xb2d5df); private readonly fogNight=new Color(0x071322); private readonly tempColor=new Color();
  private settings:GraphicsSettings|null=null; private elapsed=0; private shadowRadius=60; private shadowMapSize=1024; private nightFactor=0; private daylight=1; private cloudOcclusion=0;

  constructor(private readonly scene:Scene,profile:GraphicsProfile){
    scene.background=this.fogDay.clone();scene.fog=new Fog(this.fogDay,95,profile.fogFar);
    this.sun.position.set(-58,92,46);this.sun.castShadow=profile.shadows;this.sun.shadow.mapSize.set(profile.shadowSize,profile.shadowSize);
    this.sun.shadow.camera.near=4;this.sun.shadow.camera.far=280;this.sun.shadow.bias=-.00009;this.sun.shadow.normalBias=.045;
    this.shadowRadius=profile.shadowRadius;this.shadowMapSize=profile.shadowSize;this.configureShadowCamera();
    this.shadowHelper=new CameraHelper(this.sun.shadow.camera);this.shadowHelper.visible=false;this.sky.frustumCulled=false;
    this.group.add(this.sky,this.hemisphere,this.ambient,this.sun,this.sun.target,this.shadowHelper);scene.add(this.group);
  }

  applySettings(settings:GraphicsSettings):void{
    this.settings=settings;this.sun.castShadow=settings.shadows;
    if(this.shadowMapSize!==settings.shadowResolution){this.shadowMapSize=settings.shadowResolution;this.sun.shadow.mapSize.set(this.shadowMapSize,this.shadowMapSize);this.sun.shadow.map?.dispose();this.sun.shadow.map=null;}
    this.shadowRadius=settings.shadowDistance;this.sun.shadow.radius=settings.shadowSoftness;this.configureShadowCamera();
    const u=skyMaterial.uniforms;u.cloudsEnabled.value=settings.clouds?1:0;u.cloudDensity.value=settings.cloudDensity/100;
    u.cloudCoverage.value=MathUtils.lerp(.82,.30,settings.cloudCoverage/100);u.cloudOpacity.value=settings.cloudOpacity/100;u.cloudSpeed.value=settings.cloudSpeed/100;
    u.cloudQuality.value=settings.cloudQuality==='low'?2:settings.cloudQuality==='medium'?4:5;u.sunGlare.value=settings.sunGlare/100;u.lensFlare.value=settings.lensFlare/100;
    if(this.scene.fog instanceof Fog){const terrainSafe=Math.min(settings.terrainDistance*.88,700);this.scene.fog.near=Math.max(55,terrainSafe*.24);this.scene.fog.far=Math.min(settings.drawDistance*.94,terrainSafe);}
  }

  update(position:Vector3,dt=0):void{
    this.elapsed+=dt;const s=this.settings;const cycle=(s?.cycleLengthMinutes??20)*60;
    const phase=s?.timeMode==='night'?.72:s?.timeMode==='auto'?MathUtils.euclideanModulo(this.elapsed/cycle+.24,1):.25;
    const angle=phase*Math.PI*2,elevation=Math.sin(angle),targetDaylight=MathUtils.smoothstep(elevation,-.15,.18);
    this.daylight=MathUtils.lerp(this.daylight,targetDaylight,1-Math.exp(-.65*Math.max(dt,.001)));this.nightFactor=1-this.daylight;const daylight=this.daylight;
    const azimuth=angle*.72-.8,horizontal=Math.sqrt(Math.max(0,1-elevation*elevation));this.targetSunDirection.set(Math.cos(azimuth)*horizontal,elevation,Math.sin(azimuth)*horizontal).normalize();
    if(s?.timeMode==='day')this.targetSunDirection.set(-.22,.31,-.925).normalize();
    this.sunDirection.lerp(this.targetSunDirection,1-Math.exp(-.55*Math.max(dt,.001))).normalize();
    this.cloudOcclusion=s?.clouds?MathUtils.clamp((s.cloudCoverage/100-.46)*.48+(Math.sin(this.elapsed*.021*s.cloudSpeed/30)+1)*.055,0,.34):0;
    const direct=1-this.cloudOcclusion;this.sun.intensity=MathUtils.lerp(.06,3.05,daylight)*direct;
    this.sun.color.setRGB(1,MathUtils.lerp(.55,.94,daylight),MathUtils.lerp(.38,.84,daylight));this.hemisphere.intensity=MathUtils.lerp(.3,1.48,daylight)*(1-this.cloudOcclusion*.16);
    this.ambient.intensity=MathUtils.lerp(.3,.6,daylight);this.hemisphere.intensity=Math.max(this.hemisphere.intensity,.4);this.hemisphere.color.set(daylight>.35?0xd6efff:0x526b91);this.hemisphere.groundColor.set(daylight>.35?0x5f604c:0x111927);this.exposure=MathUtils.lerp(.8,1.16,daylight);
    skyMaterial.uniforms.nightMix.value=this.nightFactor;skyMaterial.uniforms.elapsed.value=this.elapsed;skyMaterial.uniforms.sunDirection.value.copy(this.sunDirection);
    if(this.scene.fog instanceof Fog)this.scene.fog.color.copy(this.tempColor.copy(this.fogNight).lerp(this.fogDay,daylight));if(this.scene.background instanceof Color)this.scene.background.copy(this.tempColor);
    this.sky.position.copy(position);const units=this.shadowRadius*2/this.shadowMapSize;this.snappedAnchor.set(Math.round(position.x/units)*units,position.y,Math.round(position.z/units)*units);
    this.sunOffset.copy(this.sunDirection).multiplyScalar(130);this.sun.position.copy(this.snappedAnchor).add(this.sunOffset);this.sun.target.position.copy(this.snappedAnchor);if(this.shadowHelper.visible)this.shadowHelper.update();
  }

  applyProfile(profile:GraphicsProfile,_scene:Scene):void{if(!this.settings){this.sun.castShadow=profile.shadows;this.shadowRadius=profile.shadowRadius;this.shadowMapSize=profile.shadowSize;this.configureShadowCamera();}}
  getNightFactor():number{return this.nightFactor;} getCloudOcclusion():number{return this.cloudOcclusion;}
  setDebugEnabled(enabled:boolean):void{this.shadowHelper.visible=import.meta.env.DEV&&enabled;}
  getDebugState():{sun:Vector3;target:Vector3;bounds:string}{return{sun:this.sun.position,target:this.sun.target.position,bounds:`${(-this.shadowRadius).toFixed(0)}..${this.shadowRadius.toFixed(0)} @ ${this.shadowMapSize}`};}
  private configureShadowCamera():void{const c=this.sun.shadow.camera;c.left=-this.shadowRadius;c.right=this.shadowRadius;c.top=this.shadowRadius;c.bottom=-this.shadowRadius;c.updateProjectionMatrix();}
}
