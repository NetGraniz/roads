export type WorldRegionType = 'forest' | 'fields' | 'coast' | 'river_bridge';
export type SpecialWorldRegionType = Exclude<WorldRegionType, 'forest'>;

export interface WorldRegionSample {
  type: WorldRegionType;
  regionId: number;
  startDistance: number;
  endDistance: number;
  localT: number;
  blend: number;
  transitionDistance: number;
  bridgeStart: number;
  bridgeEnd: number;
  waterSide: -1 | 1;
}

export interface RegionScheduleProbeResult {
  passed: boolean;
  specialRegions: number;
  minimumForestGap: number;
  minimumTypeGap: Record<SpecialWorldRegionType, number>;
  averageStartInterval: Record<SpecialWorldRegionType, number>;
  typeCounts: Record<SpecialWorldRegionType, number>;
  deterministic: boolean;
  differentSeed: boolean;
}

interface SpecialRegionRecord extends WorldRegionSample {
  type: SpecialWorldRegionType;
}

const SPECIAL_TYPES: readonly SpecialWorldRegionType[] = ['fields', 'coast', 'river_bridge'];
const MINIMUM_FOREST_GAP = 24_000;
const FIRST_REGION_RANGE: Record<SpecialWorldRegionType, readonly [number, number]> = {
  fields: [40_000, 70_000],
  river_bridge: [55_000, 85_000],
  coast: [120_000, 180_000]
};
const TYPE_COOLDOWN_RANGE: Record<SpecialWorldRegionType, readonly [number, number]> = {
  fields: [35_000, 65_000],
  river_bridge: [45_000, 78_000],
  coast: [190_000, 300_000]
};
const TYPE_HASH_SALT: Record<SpecialWorldRegionType, number> = {
  fields: 11,
  river_bridge: 23,
  coast: 37
};
const BRIDGE_CHUNK_LENGTH = 72;
const BRIDGE_CHUNKS = 14;

function hash01(seed: number, a: number, b = 0): number {
  let x = (seed ^ Math.imul(a + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0xc2b2ae35, 0x27d4eb2f)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function smoothstep(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** A deterministic, logical-distance-only schedule. It owns no render objects. */
export class WorldRegionDirector {
  readonly seed: number;
  private readonly regions: SpecialRegionRecord[] = [];

  constructor(seed: number) { this.seed = seed; }

  sample(roadDistance: number, target?: WorldRegionSample): WorldRegionSample {
    const distance = Math.max(0, roadDistance);
    this.ensureThrough(distance);
    let previous: SpecialRegionRecord | undefined;
    let next: SpecialRegionRecord | undefined;
    for (const region of this.regions) {
      if (region.endDistance >= distance) { next = region; break; }
      previous = region;
    }
    if (next && distance >= next.startDistance) {
      const transitionIn = smoothstep((distance - next.startDistance) / next.transitionDistance);
      const transitionOut = smoothstep((next.endDistance - distance) / next.transitionDistance);
      return this.copySample(next, target, Math.min(transitionIn, transitionOut), distance);
    }
    const forestStart = previous?.endDistance ?? 0;
    const forestEnd = next?.startDistance ?? Number.POSITIVE_INFINITY;
    const span = forestEnd - forestStart;
    const output = target ?? this.emptySample();
    output.type = 'forest';
    output.regionId = 0;
    output.startDistance = forestStart;
    output.endDistance = forestEnd;
    output.localT = Number.isFinite(span) && span > 0 ? (distance - forestStart) / span : 0;
    output.blend = 0;
    output.transitionDistance = 0;
    output.bridgeStart = -1;
    output.bridgeEnd = -1;
    output.waterSide = 1;
    return output;
  }

  nextSpecial(roadDistance: number, requestedType?: SpecialWorldRegionType): WorldRegionSample {
    const distance = Math.max(0, roadDistance);
    let searchDistance = distance;
    for (let attempts = 0; attempts < 32; attempts++) {
      this.ensureThrough(searchDistance + 170_000);
      const match = this.regions.find((region) => region.startDistance > distance &&
        (requestedType === undefined || region.type === requestedType));
      if (match) return this.copySample(match, undefined, 0);
      searchDistance = this.regions[this.regions.length - 1].endDistance;
    }
    throw new Error(`Unable to schedule next ${requestedType ?? 'special'} region`);
  }

  getSchedule(maxDistance: number): readonly WorldRegionSample[] {
    this.ensureThrough(maxDistance);
    return this.regions.filter((region) => region.startDistance <= maxDistance).map((region) => this.copySample(region, undefined, 1));
  }

  private ensureThrough(distance: number): void {
    while (this.regions.length === 0 || this.regions[this.regions.length - 1].startDistance <= distance) {
      const index = this.regions.length;
      const previousEnd = index === 0 ? 0 : this.regions[index - 1].endDistance;
      let type: SpecialWorldRegionType = 'fields';
      let requestedStart = Number.POSITIVE_INFINITY;
      for (const candidateType of SPECIAL_TYPES) {
        const candidateStart = this.nextStartForType(candidateType);
        if (candidateStart < requestedStart) {
          requestedStart = candidateStart;
          type = candidateType;
        }
      }
      const startDistance = Math.max(requestedStart, previousEnd + MINIMUM_FOREST_GAP);
      const durationRoll = hash01(this.seed + 4103, index, 1);
      const duration = type === 'fields' ? 6_000 + durationRoll * 9_000
        : type === 'coast' ? 8_000 + durationRoll * 7_000
          : 3_000 + durationRoll * 2_000;
      const transitionDistance = type === 'fields' ? 1_200 : type === 'coast' ? 1_400 : 900;
      const endDistance = startDistance + duration;
      const center = (startDistance + endDistance) * 0.5;
      const bridgeStart = type === 'river_bridge'
        ? Math.round((center - BRIDGE_CHUNK_LENGTH * BRIDGE_CHUNKS * 0.5) / BRIDGE_CHUNK_LENGTH) * BRIDGE_CHUNK_LENGTH
        : -1;
      this.regions.push({
        type, regionId: index + 1, startDistance, endDistance, localT: 0, blend: 0,
        transitionDistance, bridgeStart,
        bridgeEnd: bridgeStart < 0 ? -1 : bridgeStart + BRIDGE_CHUNK_LENGTH * BRIDGE_CHUNKS,
        waterSide: hash01(this.seed + 4111, index, 2) < 0.5 ? -1 : 1
      });
    }
  }

  private nextStartForType(type: SpecialWorldRegionType): number {
    let previous: SpecialRegionRecord | undefined;
    let occurrence = 0;
    for (const region of this.regions) {
      if (region.type !== type) continue;
      previous = region;
      occurrence++;
    }
    const range = previous ? TYPE_COOLDOWN_RANGE[type] : FIRST_REGION_RANGE[type];
    const roll = hash01(this.seed + 4201 + TYPE_HASH_SALT[type], occurrence, TYPE_HASH_SALT[type]);
    const spacing = range[0] + (range[1] - range[0]) * roll;
    return previous ? previous.endDistance + spacing : spacing;
  }

  private copySample(source: SpecialRegionRecord, target?: WorldRegionSample, blend = source.blend,
    distance = source.startDistance): WorldRegionSample {
    const output = target ?? this.emptySample();
    output.type = source.type;
    output.regionId = source.regionId;
    output.startDistance = source.startDistance;
    output.endDistance = source.endDistance;
    output.localT = (Math.max(source.startDistance, Math.min(source.endDistance, distance)) - source.startDistance) /
      (source.endDistance - source.startDistance);
    output.blend = blend;
    output.transitionDistance = source.transitionDistance;
    output.bridgeStart = source.bridgeStart;
    output.bridgeEnd = source.bridgeEnd;
    output.waterSide = source.waterSide;
    return output;
  }

  private emptySample(): WorldRegionSample {
    return {
      type: 'forest', regionId: 0, startDistance: 0, endDistance: Number.POSITIVE_INFINITY,
      localT: 0, blend: 0, transitionDistance: 0, bridgeStart: -1, bridgeEnd: -1, waterSide: 1
    };
  }
}

export function runRegionScheduleProbe(seed: number, maxDistance = 1_000_000): RegionScheduleProbeResult {
  const first = new WorldRegionDirector(seed).getSchedule(maxDistance);
  const repeated = new WorldRegionDirector(seed).getSchedule(maxDistance);
  const changed = new WorldRegionDirector(seed + 1).getSchedule(maxDistance);
  let minimumForestGap = Number.POSITIVE_INFINITY;
  const typeCounts: Record<SpecialWorldRegionType, number> = { fields: 0, coast: 0, river_bridge: 0 };
  const minimumTypeGap: Record<SpecialWorldRegionType, number> = {
    fields: Number.POSITIVE_INFINITY, coast: Number.POSITIVE_INFINITY, river_bridge: Number.POSITIVE_INFINITY
  };
  const intervalSums: Record<SpecialWorldRegionType, number> = { fields: 0, coast: 0, river_bridge: 0 };
  const intervalCounts: Record<SpecialWorldRegionType, number> = { fields: 0, coast: 0, river_bridge: 0 };
  const previousByType: Partial<Record<SpecialWorldRegionType, WorldRegionSample>> = {};
  for (let index = 0; index < first.length; index++) {
    const type = first[index].type as SpecialWorldRegionType;
    typeCounts[type]++;
    const previousEnd = index === 0 ? 0 : first[index - 1].endDistance;
    minimumForestGap = Math.min(minimumForestGap, first[index].startDistance - previousEnd);
    const sameTypePrevious = previousByType[type];
    if (sameTypePrevious) {
      minimumTypeGap[type] = Math.min(minimumTypeGap[type], first[index].startDistance - sameTypePrevious.endDistance);
      intervalSums[type] += first[index].startDistance - sameTypePrevious.startDistance;
      intervalCounts[type]++;
    }
    previousByType[type] = first[index];
  }
  const averageStartInterval: Record<SpecialWorldRegionType, number> = {
    fields: intervalSums.fields / Math.max(1, intervalCounts.fields),
    coast: intervalSums.coast / Math.max(1, intervalCounts.coast),
    river_bridge: intervalSums.river_bridge / Math.max(1, intervalCounts.river_bridge)
  };
  const fingerprint = (items: readonly WorldRegionSample[]): string => items
    .map((item) => `${item.type}:${item.startDistance.toFixed(3)}:${item.endDistance.toFixed(3)}`).join('|');
  const deterministic = fingerprint(first) === fingerprint(repeated);
  const differentSeed = fingerprint(first) !== fingerprint(changed);
  const allTypes = SPECIAL_TYPES.every((type) => typeCounts[type] > 1);
  const frequenciesPass = typeCounts.fields > typeCounts.coast && typeCounts.river_bridge > typeCounts.coast &&
    minimumTypeGap.fields >= TYPE_COOLDOWN_RANGE.fields[0] &&
    minimumTypeGap.river_bridge >= TYPE_COOLDOWN_RANGE.river_bridge[0] &&
    minimumTypeGap.coast >= TYPE_COOLDOWN_RANGE.coast[0];
  return {
    passed: first.length >= 12 && minimumForestGap >= MINIMUM_FOREST_GAP && allTypes && frequenciesPass &&
      deterministic && differentSeed,
    specialRegions: first.length, minimumForestGap, minimumTypeGap, averageStartInterval,
    typeCounts, deterministic, differentSeed
  };
}
