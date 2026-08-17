export const CONFIG = {
  seed: 731_947,
  roadWidth: 9.2,
  shoulderWidth: 2.3,
  chunkLength: 72,
  chunkSegments: 24,
  chunksAhead: 9,
  chunksBehind: 2,
  terrainHalfWidth: 92,
  maxSpeed: 38,
  reverseSpeed: 6,
  acceleration: 8.5,
  braking: 17,
  drag: 0.018,
  rollingResistance: 1.15,
  offroadResistance: 7.5,
  steeringMax: 0.56,
  steeringRate: 2.5,
  wheelbase: 2.65,
  cameraDistance: 9.2,
  cameraHeight: 4.4,
  autopilotSpeed: 27,
  treeDensity: 28,
  rockDensity: 14
} as const;

export const IS_COARSE_POINTER = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
