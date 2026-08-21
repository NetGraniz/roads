import { MathUtils } from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { VEHICLE_CONFIG } from '../config/gameConfig';

const START_SPEED_MPS = 80 / 3.6;

export function getNormalizedSpeedEffect(speedMps: number): number {
  const speed = Math.abs(speedMps);
  const speed150 = 150 / 3.6;
  const speed250 = 250 / 3.6;
  if (speed <= START_SPEED_MPS) return 0;
  if (speed <= speed150) return MathUtils.smoothstep(speed, START_SPEED_MPS, speed150) * 0.25;
  if (speed <= speed250) return 0.25 + MathUtils.smoothstep(speed, speed150, speed250) * 0.25;
  return 0.5 + MathUtils.smoothstep(speed, speed250, VEHICLE_CONFIG.maxForwardSpeed) * 0.5;
}

export function getSpeedContribution(speedEffect: number, setting: number, master: number): number {
  return speedEffect * MathUtils.clamp(setting / 100, 0, 1) * MathUtils.clamp(master / 100, 0, 1);
}

export interface SpeedStreakDebugState {
  intensity: number;
  animationTime: number;
  enabled: boolean;
}

export class SpeedStreakPass extends ShaderPass {
  private animationTime = 0;
  private intensity = 0;

  constructor() {
    super({
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uSpeed: { value: 0 },
        uAspect: { value: 1 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uIntensity;
        uniform float uSpeed;
        uniform float uAspect;
        varying vec2 vUv;

        const float PI = 3.14159265359;
        const float TAU = 6.28318530718;

        float hash11(float value) {
          return fract(sin(value * 127.1 + 311.7) * 43758.5453123);
        }

        float streakLayer(vec2 point, float radius, float angle, float cells, float layer) {
          float angularPosition = (angle + PI) / TAU * cells;
          float cell = floor(angularPosition);
          float angularLine = 1.0 - smoothstep(0.025, 0.105, abs(fract(angularPosition) - 0.5));
          float seed = hash11(cell + layer * 73.0);
          float travel = uTime * (0.42 + uSpeed * (1.8 + layer * 0.65));
          float radial = fract(radius * (6.0 + layer * 2.1) - travel + seed * 5.0);
          float lengthScale = mix(0.06, 0.28, uSpeed);
          float dash = 1.0 - smoothstep(lengthScale, lengthScale + 0.08, radial);
          float sparse = step(0.42 + layer * 0.08, seed);
          return angularLine * dash * sparse;
        }

        void main() {
          vec4 base = texture2D(tDiffuse, vUv);
          vec2 point = vUv - vec2(0.5, 0.52);
          point.x *= uAspect;
          float radius = length(point);
          float angle = atan(point.y, point.x);
          float peripheral = smoothstep(0.30, 0.56, radius);
          float edgeFade = 1.0 - smoothstep(0.88, 1.15, radius);
          float streaks = streakLayer(point, radius, angle, 54.0, 0.0);
          streaks += streakLayer(point, radius, angle + 0.031, 79.0, 1.0) * 0.55;
          float glow = streaks * peripheral * edgeFade * uIntensity;
          vec3 streakColor = mix(vec3(0.60, 0.82, 0.90), vec3(0.90, 0.97, 1.0), uSpeed);
          gl_FragColor = vec4(base.rgb + streakColor * glow * 0.34, base.a);
        }
      `
    });
    this.enabled = false;
  }

  update(dt: number, speedEffect: number, setting: number, master: number, aspect: number): void {
    this.intensity = getSpeedContribution(speedEffect, setting, master);
    this.enabled = this.intensity > 0.001;
    if (!this.enabled) return;
    this.animationTime += dt;
    this.uniforms.uTime.value = this.animationTime;
    this.uniforms.uIntensity.value = this.intensity;
    this.uniforms.uSpeed.value = speedEffect;
    this.uniforms.uAspect.value = aspect;
  }

  getDebugState(): SpeedStreakDebugState {
    return { intensity: this.intensity, animationTime: this.animationTime, enabled: this.enabled };
  }
}

export interface SpeedEffectsProbeResult {
  speed50: number; speed150: number; speed250: number; speed375: number;
  masterZero: boolean; effectsIndependent: boolean; passed: boolean;
}

export function runSpeedEffectsProbe(): SpeedEffectsProbeResult {
  const low = getNormalizedSpeedEffect(50 / 3.6);
  const medium = getNormalizedSpeedEffect(150 / 3.6);
  const high = getNormalizedSpeedEffect(250 / 3.6);
  const maximum = getNormalizedSpeedEffect(375 / 3.6);
  const masterZero = [100, 100, 100, 100].every((setting) => getSpeedContribution(maximum, setting, 0) === 0);
  const isolated = [0, 1, 2, 3].every((activeIndex) =>
    [0, 1, 2, 3].every((index) => {
      const contribution = getSpeedContribution(maximum, index === activeIndex ? 100 : 0, 100);
      return index === activeIndex ? contribution > 0.999 : contribution === 0;
    }));
  const passed = low === 0 && medium > 0 && high > medium && maximum > 0.999 && masterZero && isolated;
  return { speed50: low, speed150: medium, speed250: high, speed375: maximum,
    masterZero, effectsIndependent: isolated, passed };
}
