import { CONFIG } from '../../config/gameConfig';
import { hash01 } from '../SeededRandom';
import { WorldRegionDirector, type WorldRegionSample } from '../WorldRegionDirector';
import {
  ACTIVE_LANDMARK_TYPES, LANDMARK_FOOTPRINTS, LANDMARK_VARIANT_COUNTS,
  type ActiveRoadsideLandmarkType, type RoadsideLandmarkProbeResult, type RoadsideLandmarkScheduleEntry
} from './RoadsideLandmarkTypes';

interface StreamState { eventIndex: number; nextDistance: number; generatedThrough: number }

const FIRST_RANGE: Readonly<Record<ActiveRoadsideLandmarkType, readonly [number, number]>> = {
  rest_area: [8_000, 14_000], gas_station: [20_000, 32_000], farm: [9_000, 18_000],
  scenic_overlook: [32_000, 58_000], diner_motel: [55_000, 95_000], utility_area: [30_000, 52_000]
};
const GAP_RANGE: Readonly<Record<ActiveRoadsideLandmarkType, readonly [number, number]>> = {
  rest_area: [8_000, 20_000], gas_station: [20_000, 50_000], farm: [8_000, 25_000],
  scenic_overlook: [35_000, 85_000], diner_motel: [50_000, 125_000], utility_area: [30_000, 70_000]
};
const SALT: Readonly<Record<ActiveRoadsideLandmarkType, number>> = {
  gas_station: 101, rest_area: 211, scenic_overlook: 307, farm: 419, diner_motel: 521, utility_area: 631
};
const MINIMUM_GLOBAL_SPACING = 2_500;
const SEARCH_STEP = 1_200;

/** Pure logical-distance scheduler. It owns no Three.js objects and ignores floating-origin/render coordinates. */
export class RoadsideLandmarkDirector {
  private readonly raw: RoadsideLandmarkScheduleEntry[] = [];
  private readonly accepted: RoadsideLandmarkScheduleEntry[] = [];
  private readonly states = new Map<ActiveRoadsideLandmarkType, StreamState>();
  private readonly regionSample: WorldRegionSample;
  private acceptedThrough = 0;

  constructor(readonly seed: number, private readonly regions: WorldRegionDirector) {
    this.regionSample = regions.sample(0);
    for (const type of ACTIVE_LANDMARK_TYPES) {
      const range = FIRST_RANGE[type];
      this.states.set(type, { eventIndex: 0,
        nextDistance: range[0] + hash01(seed + SALT[type], 0) * (range[1] - range[0]), generatedThrough: 0 });
    }
  }

  getSchedule(maxDistance: number): readonly RoadsideLandmarkScheduleEntry[] {
    this.ensureThrough(maxDistance);
    return this.accepted.filter((entry) => entry.roadDistance <= maxDistance);
  }

  getForChunk(chunkIndex: number, target?: RoadsideLandmarkScheduleEntry): RoadsideLandmarkScheduleEntry | null {
    const start = chunkIndex * CONFIG.road.chunkLength; const end = start + CONFIG.road.chunkLength;
    this.ensureThrough(end + 1);
    const entry = this.accepted.find((candidate) => candidate.roadDistance >= start && candidate.roadDistance < end);
    return entry ? this.copy(entry, target) : null;
  }

  findNearby(roadDistance: number, radius: number, target: RoadsideLandmarkScheduleEntry[]): RoadsideLandmarkScheduleEntry[] {
    target.length = 0; this.ensureThrough(roadDistance + radius);
    for (const entry of this.accepted) {
      if (entry.roadDistance < roadDistance - radius) continue;
      if (entry.roadDistance > roadDistance + radius) break;
      target.push(entry);
    }
    return target;
  }

  next(roadDistance: number, type?: ActiveRoadsideLandmarkType): RoadsideLandmarkScheduleEntry {
    let horizon = Math.max(roadDistance + 160_000, this.acceptedThrough + 160_000);
    for (let attempt = 0; attempt < 12; attempt++) {
      this.ensureThrough(horizon);
      const found = this.accepted.find((entry) => entry.roadDistance > roadDistance && (!type || entry.type === type));
      if (found) return this.copy(found);
      horizon += 160_000;
    }
    throw new Error(`Unable to schedule roadside landmark ${type ?? 'any'}`);
  }

  isRegionEligible(type: ActiveRoadsideLandmarkType, region: WorldRegionSample, distance: number): boolean {
    if (distance < 5_000) return false;
    if (region.type === 'fields') return type !== 'scenic_overlook' || hash01(this.seed + 809, Math.floor(distance / 1000)) < .12;
    if (region.type === 'coast') return type === 'scenic_overlook' || type === 'rest_area'
      || (type === 'gas_station' && hash01(this.seed + 811, Math.floor(distance / 1000)) < .22)
      || (type === 'diner_motel' && hash01(this.seed + 813, Math.floor(distance / 1000)) < .1);
    if (region.type === 'river_bridge') {
      const bridgeClearance = distance < region.bridgeStart - 180 || distance > region.bridgeEnd + 180;
      return bridgeClearance && (type === 'scenic_overlook' || type === 'rest_area' || type === 'utility_area');
    }
    if (type === 'farm') return false;
    if (type === 'scenic_overlook') return hash01(this.seed + 817, Math.floor(distance / 1400)) < .18;
    return true;
  }

  private ensureThrough(maxDistance: number): void {
    if (maxDistance <= this.acceptedThrough) return;
    const horizon = maxDistance + 2_000;
    for (const type of ACTIVE_LANDMARK_TYPES) this.extendStream(type, horizon);
    this.raw.sort((a, b) => a.roadDistance - b.roadDistance || a.landmarkId - b.landmarkId);
    this.accepted.length = 0;
    for (const candidate of this.raw) {
      if (candidate.roadDistance > horizon) break;
      const previous = this.accepted[this.accepted.length - 1];
      if (previous && candidate.roadDistance - previous.roadDistance < MINIMUM_GLOBAL_SPACING) continue;
      if (previous?.type === candidate.type && candidate.roadDistance - previous.roadDistance < 12_000) continue;
      this.accepted.push(candidate);
    }
    this.acceptedThrough = maxDistance;
  }

  private extendStream(type: ActiveRoadsideLandmarkType, horizon: number): void {
    const state = this.states.get(type); if (!state) return;
    while (state.nextDistance <= horizon) {
      const candidate = this.findEligibleDistance(type, state.nextDistance, state.eventIndex);
      const region = this.regions.sample(candidate, this.regionSample);
      const footprint = LANDMARK_FOOTPRINTS[type];
      const side = type === 'scenic_overlook' && (region.type === 'coast' || region.type === 'river_bridge')
        ? region.waterSide : hash01(this.seed + SALT[type], state.eventIndex, 3) < .5 ? -1 : 1;
      const idHash = hash01(this.seed + SALT[type], state.eventIndex, Math.floor(candidate));
      this.raw.push({ type, landmarkId: Math.floor(idHash * 0x7fffffff),
        variantId: Math.floor(hash01(this.seed + SALT[type], state.eventIndex, 5) * LANDMARK_VARIANT_COUNTS[type]),
        roadDistance: candidate, side, regionType: region.type, footprintWidth: footprint[0], footprintDepth: footprint[1],
        entranceDistance: candidate - footprint[1] * .62,
        exitDistance: type === 'rest_area' || type === 'scenic_overlook' ? undefined : candidate + footprint[1] * .62,
        surface: footprint[2] });
      state.eventIndex++;
      const gap = GAP_RANGE[type];
      state.nextDistance = candidate + gap[0] + hash01(this.seed + SALT[type], state.eventIndex, 7) * (gap[1] - gap[0]);
      state.generatedThrough = candidate;
    }
  }

  private findEligibleDistance(type: ActiveRoadsideLandmarkType, initial: number, eventIndex: number): number {
    let candidate = initial;
    for (let attempt = 0; attempt < 180; attempt++) {
      const region = this.regions.sample(candidate, this.regionSample);
      if (this.isRegionEligible(type, region, candidate)) return candidate;
      candidate += SEARCH_STEP + hash01(this.seed + SALT[type], eventIndex, attempt) * 720;
    }
    return candidate;
  }

  private copy(source: RoadsideLandmarkScheduleEntry, target?: RoadsideLandmarkScheduleEntry): RoadsideLandmarkScheduleEntry {
    if (!target) return { ...source };
    Object.assign(target, source); return target;
  }
}

function sameSchedule(a: readonly RoadsideLandmarkScheduleEntry[], b: readonly RoadsideLandmarkScheduleEntry[]): boolean {
  return a.length === b.length && a.every((entry, index) => {
    const other = b[index];
    return entry.type === other.type && entry.landmarkId === other.landmarkId && entry.variantId === other.variantId
      && Math.abs(entry.roadDistance - other.roadDistance) < 1e-6 && entry.side === other.side;
  });
}

export function runRoadsideLandmarkScheduleProbe(seed: number, regions: WorldRegionDirector,
  maxDistance = 1_000_000): RoadsideLandmarkProbeResult {
  const first = new RoadsideLandmarkDirector(seed, regions); const schedule = first.getSchedule(maxDistance);
  const secondRegions = new WorldRegionDirector(seed);
  const repeat = new RoadsideLandmarkDirector(seed, secondRegions).getSchedule(maxDistance);
  const otherRegions = new WorldRegionDirector(seed + 1);
  const different = new RoadsideLandmarkDirector(seed + 1, otherRegions).getSchedule(maxDistance);
  const counts = Object.fromEntries(ACTIVE_LANDMARK_TYPES.map((type) => [type, 0])) as Record<ActiveRoadsideLandmarkType, number>;
  const minimumSpacing = Object.fromEntries(ACTIVE_LANDMARK_TYPES.map((type) => [type, Number.POSITIVE_INFINITY])) as Record<ActiveRoadsideLandmarkType, number>;
  const maximumSpacing = Object.fromEntries(ACTIVE_LANDMARK_TYPES.map((type) => [type, 0])) as Record<ActiveRoadsideLandmarkType, number>;
  const spacingTotal = Object.fromEntries(ACTIVE_LANDMARK_TYPES.map((type) => [type, 0])) as Record<ActiveRoadsideLandmarkType, number>;
  const spacingCount = { ...counts }; const lastDistance = Object.fromEntries(ACTIVE_LANDMARK_TYPES.map((type) => [type, Number.NaN])) as Record<ActiveRoadsideLandmarkType, number>;
  let duplicates = 0; let violations = 0;
  for (let index = 0; index < schedule.length; index++) {
    const entry = schedule[index]; counts[entry.type]++;
    const region = regions.sample(entry.roadDistance);
    if (!first.isRegionEligible(entry.type, region, entry.roadDistance) || region.type !== entry.regionType) violations++;
    if (index > 0 && schedule[index - 1].type === entry.type) duplicates++;
    if (Number.isFinite(lastDistance[entry.type])) {
      const spacing = entry.roadDistance - lastDistance[entry.type]; spacingTotal[entry.type] += spacing; spacingCount[entry.type]++;
      minimumSpacing[entry.type] = Math.min(minimumSpacing[entry.type], spacing); maximumSpacing[entry.type] = Math.max(maximumSpacing[entry.type], spacing);
    }
    lastDistance[entry.type] = entry.roadDistance;
  }
  const averageSpacing = Object.fromEntries(ACTIVE_LANDMARK_TYPES.map((type) =>
    [type, spacingCount[type] ? spacingTotal[type] / spacingCount[type] : 0])) as Record<ActiveRoadsideLandmarkType, number>;
  for (const type of ACTIVE_LANDMARK_TYPES) if (!Number.isFinite(minimumSpacing[type])) minimumSpacing[type] = 0;
  const deterministic = sameSchedule(schedule, repeat); const differentSeed = !sameSchedule(schedule, different);
  const passed = schedule.length > 30 && ACTIVE_LANDMARK_TYPES.every((type) => counts[type] > 0)
    && violations === 0 && deterministic && differentSeed;
  return { passed, total: schedule.length, counts, averageSpacing, minimumSpacing, maximumSpacing,
    consecutiveDuplicates: duplicates, regionEligibilityViolations: violations, deterministic, differentSeed };
}
