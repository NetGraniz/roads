export const CONFIG = {
  seed: 731_947,
  road: { width: 9.2, shoulderWidth: 2.3, chunkLength: 72, chunkSegments: 24 },
  world: {
    chunksAhead: 11, chunksBehind: 4, terrainHalfWidth: 92,
    floatingOriginThreshold: 1800, treeDensity: 28, rockDensity: 14
  },
  vehicle: {
    mass: 1180, wheelBase: 2.65, trackWidth: 1.78, wheelRadius: 0.38, groundOffset: 0.62,
    maxForwardSpeed: 40, maxReverseSpeed: 6, engineForce: 7200, reverseForce: 3900,
    brakeForce: 12800, dragCoefficient: 0.58, rollingResistance: 255,
    grassResistance: 1280, asphaltGrip: 7.8, grassGrip: 3.2,
    maxRoadYawRate: 0.72, maxGrassYawRate: 0.42,
    terrainRecoveryStart: 58, terrainHardLimit: 78
  },
  steering: { maxLowSpeedAngle: 0.58, maxHighSpeedAngle: 0.19, response: 7.5, yawResponse: 8.5 },
  camera: {
    baseFov: 61, speedFovBonus: 5, positionDamping: 10, lookDamping: 9,
    yawDamping: 8, maxYawLag: 0.16,
    teleportThreshold: 35, terrainClearance: 1.2, far: 1400
  },
  autopilot: { cruiseSpeed: 29, minimumCornerSpeed: 13 },
  physics: { fixedDt: 1 / 60, maxFrameDelta: 0.1 }
} as const;

export const IS_COARSE_POINTER = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
