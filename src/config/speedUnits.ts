/** All simulation velocities use metres per second; km/h exists only at UI/config boundaries. */
export function kmhToMps(speedKmh: number): number { return speedKmh / 3.6; }

export function mpsToKmh(speedMps: number): number { return speedMps * 3.6; }
