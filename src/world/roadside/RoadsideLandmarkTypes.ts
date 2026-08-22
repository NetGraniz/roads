import type { Vector3 } from 'three';
import type { WorldRegionType } from '../WorldRegionDirector';

export type RoadsideLandmarkType = 'none' | 'gas_station' | 'rest_area' | 'scenic_overlook'
  | 'farm' | 'diner_motel' | 'utility_area';
export type ActiveRoadsideLandmarkType = Exclude<RoadsideLandmarkType, 'none'>;
export type RoadsideLandmarkLod = 'near' | 'mid' | 'far';

export interface RoadsideLandmarkScheduleEntry {
  type: ActiveRoadsideLandmarkType;
  landmarkId: number;
  variantId: number;
  roadDistance: number;
  side: -1 | 1;
  regionType: WorldRegionType;
  footprintWidth: number;
  footprintDepth: number;
  entranceDistance: number;
  exitDistance?: number;
  surface: 'paved' | 'gravel';
}

export interface RoadsideLandmarkPlacement extends RoadsideLandmarkScheduleEntry {
  position: Vector3;
  lateralOffset: number;
  heading: number;
}

export interface RoadsideLandmarkProbeResult {
  passed: boolean;
  total: number;
  counts: Record<ActiveRoadsideLandmarkType, number>;
  averageSpacing: Record<ActiveRoadsideLandmarkType, number>;
  minimumSpacing: Record<ActiveRoadsideLandmarkType, number>;
  maximumSpacing: Record<ActiveRoadsideLandmarkType, number>;
  consecutiveDuplicates: number;
  regionEligibilityViolations: number;
  deterministic: boolean;
  differentSeed: boolean;
}

export const ACTIVE_LANDMARK_TYPES: readonly ActiveRoadsideLandmarkType[] = [
  'gas_station', 'rest_area', 'scenic_overlook', 'farm', 'diner_motel', 'utility_area'
];

export const LANDMARK_VARIANT_COUNTS: Readonly<Record<ActiveRoadsideLandmarkType, number>> = {
  gas_station: 4,
  rest_area: 4,
  scenic_overlook: 3,
  farm: 3,
  diner_motel: 3,
  utility_area: 3
};

export const LANDMARK_FOOTPRINTS: Readonly<Record<ActiveRoadsideLandmarkType,
  readonly [width: number, depth: number, surface: 'paved' | 'gravel']>> = {
  gas_station: [23, 24, 'paved'],
  rest_area: [19, 20, 'paved'],
  scenic_overlook: [21, 17, 'paved'],
  farm: [46, 38, 'gravel'],
  diner_motel: [36, 30, 'paved'],
  utility_area: [32, 27, 'gravel']
};
