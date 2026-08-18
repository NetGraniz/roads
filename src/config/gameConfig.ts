import { kmhToMps } from './speedUnits';

export const CONFIG = {
  seed: 731_947,
  road: { width: 9.2, shoulderWidth: 2.3, chunkLength: 72, chunkSegments: 24 },
  world: {
    chunksAhead: 14, chunksBehind: 5,
    nearTerrainRadius: 88, midTerrainRadius: 280, farTerrainRadius: 820,
    floatingOriginThreshold: 1800, treeDensity: 36, rockDensity: 18,
    grassDensity: 120, fernDensity: 28, bushDensity: 20, forestWallDensity: 18
  },
  camera: {
    baseFov: 61, speedFovBonus: 5, positionDamping: 10, lookDamping: 9,
    yawDamping: 8, maxYawLag: 0.16,
    teleportThreshold: 35, terrainClearance: 1.2, far: 1400,
    orbitMinPitch: -0.17, orbitMaxPitch: 0.96,
    orbitMinDistance: 4.5, orbitMaxDistance: 12,
    orbitAutoCenterDelay: 2.2, orbitAutoCenterDamping: 1.35
  },
  cruise: { minimumKph: 5, maximumKph: 375, stepKph: 5, defaultKph: 90 },
  transmission: {
    gearCount: 6,
    upshiftKph: [42, 76, 116, 166, 226],
    downshiftKph: [0, 29, 59, 94, 137, 190],
    torqueMultipliers: [1.32, 1.19, 1.08, 1, 0.96, 0.93],
    shiftDuration: 0.24
  },
  autopilot: { cruiseSpeed: kmhToMps(90), minimumCornerSpeed: kmhToMps(47) },
  physics: { fixedDt: 1 / 60, maxFrameDelta: 0.1 }
} as const;

export interface VehicleConfig {
  mass: number;
  wheelBase: number;
  frontAxleDistance: number;
  rearAxleDistance: number;
  trackWidth: number;
  wheelRadius: number;
  groundOffset: number;
  maxEngineForce: number;
  maxBrakeForce: number;
  rollingResistance: number;
  grassRollingResistance: number;
  aerodynamicDrag: number;
  maxForwardSpeed: number;
  maxReverseSpeed: number;
  maxSteeringAngleLowSpeed: number;
  maxSteeringAngleHighSpeed: number;
  steeringResponse: number;
  steeringResponseHighSpeed: number;
  steeringReturnResponse: number;
  steeringReturnResponseHighSpeed: number;
  yawResponse: number;
  maxRoadYawRate: number;
  maxGrassYawRate: number;
  maxLateralAcceleration: number;
  lateralGripAsphalt: number;
  lateralGripGrass: number;
  terrainRecoveryStart: number;
  terrainHardLimit: number;
}

export const VEHICLE_CONFIG: VehicleConfig = {
  mass: 1420,
  wheelBase: 3.42,
  frontAxleDistance: 1.47,
  rearAxleDistance: 1.95,
  trackWidth: 1.88,
  wheelRadius: 0.35,
  groundOffset: 0.62,
  maxEngineForce: 12500,
  maxBrakeForce: 13200,
  rollingResistance: 270,
  grassRollingResistance: 2700,
  aerodynamicDrag: 0.42,
  maxForwardSpeed: kmhToMps(375),
  maxReverseSpeed: 7,
  maxSteeringAngleLowSpeed: 0.57,
  maxSteeringAngleHighSpeed: 0.0567,
  steeringResponse: 6.8,
  steeringResponseHighSpeed: 1.35,
  steeringReturnResponse: 9.5,
  steeringReturnResponseHighSpeed: 2.4,
  yawResponse: 7.2,
  maxRoadYawRate: 0.78,
  maxGrassYawRate: 0.48,
  maxLateralAcceleration: 5.2,
  lateralGripAsphalt: 6.4,
  lateralGripGrass: 2.35,
  terrainRecoveryStart: 58,
  terrainHardLimit: 78
};

export const IS_COARSE_POINTER = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsProfile {
  quality: GraphicsQuality;
  pixelRatio: number;
  shadowSize: number;
  shadows: boolean;
  vegetationScale: number;
  fogFar: number;
  shadowRadius: number;
}

export const GRAPHICS_PROFILES: Record<GraphicsQuality, GraphicsProfile> = {
  low: { quality: 'low', pixelRatio: 1, shadowSize: 512, shadows: false, vegetationScale: 0.42, fogFar: 470, shadowRadius: 48 },
  medium: { quality: 'medium', pixelRatio: 1.5, shadowSize: 1024, shadows: true, vegetationScale: 0.7, fogFar: 590, shadowRadius: 60 },
  high: { quality: 'high', pixelRatio: 2, shadowSize: 2048, shadows: true, vegetationScale: 1, fogFar: 720, shadowRadius: 72 }
};

export function detectGraphicsQuality(): GraphicsQuality {
  const saved = localStorage.getItem('quiet-mile-quality');
  if (saved === 'low' || saved === 'medium' || saved === 'high') return saved;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  if (IS_COARSE_POINTER && (memory <= 4 || cores <= 4)) return 'low';
  if (IS_COARSE_POINTER || memory <= 6 || cores <= 6) return 'medium';
  return 'high';
}
