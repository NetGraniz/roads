import { hash01 } from './SeededRandom';

export type FieldCoverType = 'wheat' | 'meadow' | 'stubble' | 'fallow';

export interface FieldParcelSample {
  type: FieldCoverType;
  parcelId: number;
  alongIndex: number;
  lateralIndex: number;
  distanceToBoundary: number;
  boundaryStrength: number;
  interiorStrength: number;
}

const PARCEL_LENGTH = 340;
const PARCEL_WIDTH = 145;
const BORDER_WIDTH = 11;

const positiveModulo = (value: number, divisor: number): number => ((value % divisor) + divisor) % divisor;
const smoothstep = (value: number): number => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

/** Deterministic road-local agricultural parcel layout shared by terrain and vegetation. */
export class FieldParcelSystem {
  private readonly alongPhase: number;
  private readonly lateralPhase: number;
  private readonly warpPhaseA: number;
  private readonly warpPhaseB: number;

  constructor(readonly seed: number) {
    this.alongPhase = hash01(seed + 1901, 0, 0) * PARCEL_LENGTH;
    this.lateralPhase = hash01(seed + 1903, 0, 0) * PARCEL_WIDTH;
    this.warpPhaseA = hash01(seed + 1907, 0, 0) * Math.PI * 2;
    this.warpPhaseB = hash01(seed + 1913, 0, 0) * Math.PI * 2;
  }

  createSample(): FieldParcelSample {
    return { type: 'meadow', parcelId: 0, alongIndex: 0, lateralIndex: 0,
      distanceToBoundary: 0, boundaryStrength: 0, interiorStrength: 0 };
  }

  sample(roadDistance: number, lateral: number, target = this.createSample()): FieldParcelSample {
    const warpedAlong = roadDistance + this.alongPhase
      + Math.sin(lateral * 0.012 + this.warpPhaseA) * 17;
    const warpedLateral = lateral + this.lateralPhase
      + Math.sin(roadDistance * 0.0062 + this.warpPhaseB) * 13;
    const alongIndex = Math.floor(warpedAlong / PARCEL_LENGTH);
    const lateralIndex = Math.floor(warpedLateral / PARCEL_WIDTH);
    const localAlong = positiveModulo(warpedAlong, PARCEL_LENGTH);
    const localLateral = positiveModulo(warpedLateral, PARCEL_WIDTH);
    const distanceToBoundary = Math.min(localAlong, PARCEL_LENGTH - localAlong,
      localLateral, PARCEL_WIDTH - localLateral);
    const roll = hash01(this.seed + 1921, alongIndex, lateralIndex);
    target.type = roll < 0.38 ? 'wheat' : roll < 0.65 ? 'meadow' : roll < 0.86 ? 'stubble' : 'fallow';
    target.alongIndex = alongIndex;
    target.lateralIndex = lateralIndex;
    target.parcelId = (Math.imul(alongIndex, 73856093) ^ Math.imul(lateralIndex, 19349663)) >>> 0;
    target.distanceToBoundary = distanceToBoundary;
    target.boundaryStrength = 1 - smoothstep(distanceToBoundary / BORDER_WIDTH);
    target.interiorStrength = smoothstep((distanceToBoundary - BORDER_WIDTH * 0.65) / 14);
    return target;
  }

  /** Snaps scenery to a long parcel edge, creating continuous roadside-visible shelterbelts. */
  snapLateralToBoundary(roadDistance: number, lateral: number): number {
    const wave = Math.sin(roadDistance * 0.0062 + this.warpPhaseB) * 13;
    const warped = lateral + this.lateralPhase + wave;
    return Math.round(warped / PARCEL_WIDTH) * PARCEL_WIDTH - this.lateralPhase - wave;
  }

  runProbe(maxDistance = 250_000): { passed: boolean; deterministic: boolean; differentSeed: boolean; allCovers: boolean; borderSnap: boolean; coverCounts: Record<FieldCoverType, number> } {
    const same = new FieldParcelSystem(this.seed); const different = new FieldParcelSystem(this.seed + 1);
    const a = this.createSample(); const b = same.createSample(); const c = different.createSample();
    const coverCounts: Record<FieldCoverType, number> = { wheat: 0, meadow: 0, stubble: 0, fallow: 0 };
    let deterministic = true; let differentSeed = false; let borderSnap = true;
    for (let s = 0; s <= maxDistance; s += 173) {
      for (let lateral = -430; lateral <= 430; lateral += 71) {
        this.sample(s, lateral, a); same.sample(s, lateral, b); different.sample(s, lateral, c);
        deterministic &&= a.type === b.type && a.parcelId === b.parcelId
          && Math.abs(a.distanceToBoundary - b.distanceToBoundary) < 1e-9;
        differentSeed ||= a.type !== c.type || a.parcelId !== c.parcelId
          || Math.abs(a.distanceToBoundary - c.distanceToBoundary) > 1e-6;
        coverCounts[a.type]++;
        const snapped = this.snapLateralToBoundary(s, lateral);
        this.sample(s, snapped, b);
        borderSnap &&= b.distanceToBoundary < 0.0001;
      }
    }
    const allCovers = Object.values(coverCounts).every((count) => count > 0);
    return { passed: deterministic && differentSeed && allCovers && borderSnap,
      deterministic, differentSeed, allCovers, borderSnap, coverCounts };
  }
}
