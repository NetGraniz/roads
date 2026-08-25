import { Box3, Box3Helper, Group, Vector3 } from 'three';
import { CONFIG, type GraphicsProfile } from '../config/gameConfig';
import { RoadGenerator } from './RoadGenerator';
import { StartArea } from './StartArea';
import { proceduralVegetationFactory } from './ProceduralVegetationFactory';
import { WorldChunk } from './WorldChunk';
import type { GraphicsSettings } from '../config/GraphicsSettings';
import { updateLandmarkNightMaterials } from './roadside/RoadsideLandmarkResources';
import { ACTIVE_LANDMARK_TYPES, type ActiveRoadsideLandmarkType } from './roadside/RoadsideLandmarkTypes';

export interface WorldDebugStats {
  chunks: number;
  pooledChunks: number;
  sceneObjects: number;
  currentChunk: number;
  activeStart: number;
  activeEnd: number;
  originOffsetZ: number;
  vegetationInstances: number;
  vegetationLayoutFingerprint: number;
  roadsideFeatures: number;
  landmarkLights: number;
  landmarkDrawCalls: number;
  treesNear: number;
  treesMid: number;
  treesFar: number;
  shrubs: number;
  grassPlants: number;
  ferns: number;
  oldestActiveChunk: number;
  newestActiveChunk: number;
  expectedActiveChunks: number;
  bridgeSections: number;
}

export interface ChunkLeakSnapshot {
  currentChunk: number; activeChunks: number; pooledChunks: number; sceneObjects: number;
  oldestActiveChunk: number; newestActiveChunk: number;
}

export interface ChunkLeakProbeResult {
  afterTwoMinutes: ChunkLeakSnapshot;
  afterThirtyMinutes: ChunkLeakSnapshot;
  passed: boolean;
}

export interface RegionLifecycleProbeResult {
  passed: boolean;
  distanceTested: number;
  regionsSeen: string[];
  maximumActiveChunks: number;
  maximumSceneObjects: number;
  maximumBridgeSections: number;
}

export interface RoadsideLandmarkDebug {
  currentType: ActiveRoadsideLandmarkType | 'none'; landmarkId: number; variantId: number; roadDistance: number;
  nextType: ActiveRoadsideLandmarkType; distanceToNext: number; active: number; lights: number; drawCalls: number;
}
export interface RoadsideLandmarkLifecycleProbeResult {
  passed: boolean; distanceTested: number; typesSeen: ActiveRoadsideLandmarkType[];
  maximumActive: number; maximumLights: number; maximumSceneObjects: number;
  floatingOriginStable: boolean; nightCleanup: boolean;
}

/** Transactional streaming keyed by stable logical chunk indices. */
export class InfiniteWorld {
  readonly group = new Group();
  readonly road = new RoadGenerator();
  private readonly startArea = new StartArea(this.road);
  private readonly activeChunks = new Map<number, WorldChunk>();
  private readonly pool: WorldChunk[] = [];
  private readonly debugGroup = new Group();
  private readonly debugHelpers = new Map<number, Box3Helper>();
  private centerChunk = Number.NaN;
  private activeStart = 0;
  private activeEnd = 0;
  private debugEnabled = false;
  private profile: GraphicsProfile | null = null;
  private lastProbeFailure = '';
  private chunksAhead: number = CONFIG.world.chunksAhead;
  private chunksBehind: number = CONFIG.world.chunksBehind;
  private manualSettings: GraphicsSettings | null = null;
  private lastRoadDistance = 0;
  private prefetchedChunk: { index: number; chunk: WorldChunk } | null = null;
  private prefetchIndex = Number.NaN;
  private prefetchHandle: number | null = null;
  private prefetchUsesIdleCallback = false;
  private prefetchToken = 0;
  private lastChunkBuildMs = 0;
  private lodCursor = 0;

  constructor() {
    this.group.add(this.startArea.group, this.debugGroup);
    this.update(0, true);
  }

  update(roadDistance: number, force = false): void {
    this.lastRoadDistance = roadDistance;
    const current = Math.max(0, Math.floor(roadDistance / CONFIG.road.chunkLength));
    if (!force && current === this.centerChunk) {
      this.updateLods(roadDistance);
      this.schedulePrefetch(this.activeEnd + 1);
      return;
    }
    if (force) this.discardPrefetch();
    this.centerChunk = current;
    this.activeStart = Math.max(0, current - this.chunksBehind);
    this.activeEnd = current + this.chunksAhead;

    // Transaction phase 1: complete the safety range before releasing anything.
    this.ensureRequiredChunks(this.activeStart, this.activeEnd, force);
    this.assertVehicleChunk(current);
    // Transaction phase 2: now far chunks may enter the pool.
    this.releaseFarChunks(this.activeStart, this.activeEnd, current);
    this.assertStreamingRange(current);
    this.updateLods(roadDistance);
    this.assertVehicleChunk(current);
    if (this.debugEnabled) this.updateDebugBounds();
    this.schedulePrefetch(this.activeEnd + 1);
  }

  shiftOrigin(deltaZ: number, roadDistance: number): void {
    this.discardPrefetch();
    this.road.shiftOrigin(deltaZ);
    this.startArea.shiftOrigin(deltaZ);
    // Logical indices and geometry do not change. Move every active chunk in
    // the same transaction instead of rebuilding the entire visible world in
    // one frame. Pooled chunks reset their group transform when regenerated.
    for (const chunk of this.activeChunks.values()) chunk.shiftOrigin(deltaZ);
    this.lastRoadDistance = roadDistance;
    this.updateLods(roadDistance);
  }

  getLastChunkBuildMs(): number { return this.lastChunkBuildMs; }

  /** Update exact camera-distance vegetation LOD without touching streaming. */
  updateCameraLods(cameraPosition: Vector3, force = false): void {
    if (force) {
      for (const chunk of this.activeChunks.values()) chunk.updateVegetationLod(cameraPosition, true);
      this.lodCursor = 0;
      return;
    }
    if (this.activeChunks.size === 0) return;
    const target = this.lodCursor++ % this.activeChunks.size;
    let cursor = 0;
    for (const chunk of this.activeChunks.values()) {
      if (cursor++ !== target) continue;
      chunk.updateVegetationLod(cameraPosition);
      break;
    }
  }

  updateRoadsideLighting(nightFactor: number): void {
    updateLandmarkNightMaterials(nightFactor);
    this.startArea.updateLighting(nightFactor, this.lastRoadDistance);
    for (const chunk of this.activeChunks.values()) chunk.updateRoadsideLighting(nightFactor);
  }

  setQuality(profile: GraphicsProfile): void {
    this.discardPrefetch();
    this.profile = profile;
    for (const chunk of this.activeChunks.values()) chunk.setQuality(profile);
    for (const chunk of this.pool) chunk.setQuality(profile);
    if (Number.isFinite(this.centerChunk)) this.update(this.centerChunk * CONFIG.road.chunkLength, true);
  }

  setManualSettings(settings: GraphicsSettings): void {
    this.discardPrefetch();
    this.manualSettings = settings;
    const streamDistance = Math.max(settings.drawDistance, settings.treeFarDistance);
    this.chunksAhead = Math.max(CONFIG.world.chunksAhead, Math.ceil(streamDistance / CONFIG.road.chunkLength) + 2);
    this.chunksBehind = Math.max(CONFIG.world.chunksBehind, Math.ceil(settings.drawDistance * 0.32 / CONFIG.road.chunkLength));
    for (const chunk of this.activeChunks.values()) chunk.setManualSettings(settings);
    for (const chunk of this.pool) chunk.setManualSettings(settings);
    this.update(this.lastRoadDistance, true);
  }

  hasChunk(index: number): boolean { return this.activeChunks.has(index); }

  runDensityStabilityProbe(): boolean {
    if (!this.manualSettings || this.activeChunks.size === 0) return false;
    const original = this.manualSettings;
    const chunk = this.activeChunks.values().next().value as WorldChunk | undefined;
    if (!chunk) return false;
    const base = chunk.getVegetationLogicalPositions();
    const dense: GraphicsSettings = { ...original, vegetationDensity: 300, treeDensity: 300, bushDensity: 300, grassDensity: 300 };
    const chunkIndex = chunk.index;
    chunk.setManualSettings(dense);
    chunk.update(chunkIndex, true);
    const expanded = chunk.getVegetationLogicalPositions();
    const stable = base.length > 0 && base.every((value, index) => Math.abs(value - expanded[index]) < .001);
    chunk.setManualSettings(original);
    chunk.update(chunkIndex, true);
    return stable && expanded.length >= base.length;
  }

  setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
    this.debugGroup.visible = enabled;
    if (enabled) this.updateDebugBounds();
  }

  runStreamingProbe(maxDistance = 55_000): boolean {
    const initialOrigin = this.road.getOriginOffsetZ();
    let passed = true;
    this.lastProbeFailure = '';
    const vegetationPositions = new Map<number, number[]>();
    const vegetationCoordinates = new Map<number, string>();
    for (let distance = 0; distance <= maxDistance; distance += CONFIG.road.chunkLength * 0.85) {
      this.update(distance);
      const current = Math.floor(distance / CONFIG.road.chunkLength);
      if (!this.hasChunk(current) || this.activeChunks.size < CONFIG.world.chunksAhead + 1) {
        this.lastProbeFailure = `chunk-range@${current}`; passed = false; break;
      }
      for (const [index, chunk] of this.activeChunks) {
        const positions = chunk.getVegetationLogicalPositions();
        const previous = vegetationPositions.get(index);
        const jumped = previous !== undefined && previous.some((value, i) => Math.abs(value - positions[i]) > 0.08);
        if (jumped) {
          this.lastProbeFailure = `vegetation@${index}:${vegetationCoordinates.get(index)}->${chunk.getVegetationDebugCoordinates()}`; passed = false; break;
        }
        vegetationPositions.set(index, positions);
        vegetationCoordinates.set(index, chunk.getVegetationDebugCoordinates());
      }
      if (!passed) break;
      if (distance > 0 && Math.floor(distance / CONFIG.world.floatingOriginThreshold) >
        Math.floor((distance - CONFIG.road.chunkLength) / CONFIG.world.floatingOriginThreshold)) {
        this.road.shiftOrigin(137.25);
        for (const [index, chunk] of this.activeChunks) chunk.update(index, true);
        if (!this.hasChunk(current)) { this.lastProbeFailure = `origin-shift@${current}`; passed = false; break; }
      }
    }
    this.road.shiftOrigin(initialOrigin - this.road.getOriginOffsetZ());
    for (const [index, chunk] of this.activeChunks) chunk.update(index, true);
    this.update(0, true);
    return passed && this.hasChunk(0);
  }

  getLastProbeFailure(): string { return this.lastProbeFailure; }

  /** Accelerated chunk lifecycle test equivalent to 30 minutes at 90 km/h. */
  runChunkLeakProbe(): ChunkLeakProbeResult {
    const originalDistance = this.lastRoadDistance;
    const metresPerSecond = 90 / 3.6;
    const step = CONFIG.road.chunkLength * .85;
    const advanceTo = (target: number, start: number): void => {
      for (let distance = start; distance <= target; distance += step) this.update(distance);
      this.update(target);
    };
    const twoMinuteDistance = metresPerSecond * 120;
    const thirtyMinuteDistance = metresPerSecond * 1800;
    advanceTo(twoMinuteDistance, 0);
    const afterTwoMinutes = this.chunkLeakSnapshot();
    advanceTo(thirtyMinuteDistance, twoMinuteDistance + step);
    const afterThirtyMinutes = this.chunkLeakSnapshot();
    const expected = this.chunksAhead + this.chunksBehind + 1;
    const passed = afterTwoMinutes.activeChunks === afterThirtyMinutes.activeChunks &&
      afterTwoMinutes.sceneObjects === afterThirtyMinutes.sceneObjects &&
      afterThirtyMinutes.oldestActiveChunk >= afterThirtyMinutes.currentChunk - this.chunksBehind &&
      afterThirtyMinutes.activeChunks <= expected;
    this.update(originalDistance, true);
    return { afterTwoMinutes, afterThirtyMinutes, passed };
  }

  runRegionLifecycleProbe(maxDistance = 1_000_000): RegionLifecycleProbeResult {
    const originalDistance = this.lastRoadDistance;
    const originalOrigin = this.road.getOriginOffsetZ();
    const regionsSeen = new Set<string>();
    let maximumActiveChunks = 0;
    let maximumSceneObjects = 0;
    let maximumBridgeSections = 0;
    let passed = true;
    const step = CONFIG.road.chunkLength * 12;
    for (let distance = 0; distance <= maxDistance; distance += step) {
      const originDistance = distance - this.road.getOriginOffsetZ();
      if (originDistance > CONFIG.world.floatingOriginThreshold) this.shiftOrigin(originDistance, distance);
      this.update(distance);
      const region = this.road.regions.sample(distance);
      regionsSeen.add(region.type);
      const stats = this.getDebugStats();
      maximumActiveChunks = Math.max(maximumActiveChunks, stats.chunks);
      maximumSceneObjects = Math.max(maximumSceneObjects, stats.sceneObjects);
      maximumBridgeSections = Math.max(maximumBridgeSections, stats.bridgeSections);
      if (stats.chunks !== stats.expectedActiveChunks || stats.bridgeSections > 14 ||
        stats.oldestActiveChunk < stats.activeStart || stats.newestActiveChunk > stats.activeEnd) {
        passed = false;
        break;
      }
    }
    passed = passed && ['forest', 'fields', 'coast', 'river_bridge'].every((type) => regionsSeen.has(type)) &&
      maximumBridgeSections > 0;
    this.shiftOrigin(originalOrigin - this.road.getOriginOffsetZ(), originalDistance);
    this.update(originalDistance, true);
    return {
      passed, distanceTested: maxDistance, regionsSeen: [...regionsSeen], maximumActiveChunks,
      maximumSceneObjects, maximumBridgeSections
    };
  }

  getDebugStats(): WorldDebugStats {
    let sceneObjects = 0;
    let vegetationInstances = 0;
    let vegetationLayoutFingerprint = 2166136261;
    let roadsideFeatures = 0;
    let landmarkLights = 0; let landmarkDrawCalls = 0;
    let bridgeSections = 0;
    let treesNear = 0; let treesMid = 0; let treesFar = 0;
    let shrubs = 0; let grassPlants = 0; let ferns = 0;
    let oldestActiveChunk = Number.POSITIVE_INFINITY;
    let newestActiveChunk = Number.NEGATIVE_INFINITY;
    this.group.traverse(() => sceneObjects++);
    for (const [index, chunk] of [...this.activeChunks].sort((a, b) => a[0] - b[0])) {
      oldestActiveChunk = Math.min(oldestActiveChunk, index);
      newestActiveChunk = Math.max(newestActiveChunk, index);
      vegetationInstances += chunk.getVegetationInstanceCount();
      roadsideFeatures += chunk.getRoadsideFeatureCount();
      const landmark = chunk.getRoadsideLandmarkStats();
      landmarkLights += landmark.lights; landmarkDrawCalls += landmark.drawCalls;
      bridgeSections += chunk.getBridgeSectionCount();
      const vegetation = chunk.getVegetationStats();
      treesNear += vegetation.treesNear; treesMid += vegetation.treesMid; treesFar += vegetation.treesFar;
      shrubs += vegetation.shrubs; grassPlants += vegetation.grass; ferns += vegetation.ferns;
      vegetationLayoutFingerprint ^= index;
      vegetationLayoutFingerprint = Math.imul(vegetationLayoutFingerprint, 16777619);
      for (const value of chunk.getVegetationLogicalPositions()) {
        vegetationLayoutFingerprint ^= Math.round(value * 10);
        vegetationLayoutFingerprint = Math.imul(vegetationLayoutFingerprint, 16777619);
      }
    }
    return {
      chunks: this.activeChunks.size,
      pooledChunks: this.pool.length,
      sceneObjects,
      currentChunk: this.centerChunk,
      activeStart: this.activeStart,
      activeEnd: this.activeEnd,
      originOffsetZ: this.road.getOriginOffsetZ(),
      vegetationInstances,
      vegetationLayoutFingerprint: vegetationLayoutFingerprint >>> 0,
      roadsideFeatures, landmarkLights, landmarkDrawCalls, bridgeSections, treesNear, treesMid, treesFar, shrubs, grassPlants, ferns,
      oldestActiveChunk: Number.isFinite(oldestActiveChunk) ? oldestActiveChunk : -1,
      newestActiveChunk: Number.isFinite(newestActiveChunk) ? newestActiveChunk : -1,
      expectedActiveChunks: Math.max(0, this.activeEnd - this.activeStart + 1)
    };
  }

  runRoadsideLandmarkLifecycleProbe(maxDistance = 500_000): RoadsideLandmarkLifecycleProbeResult {
    const originalDistance = this.lastRoadDistance; const originalOrigin = this.road.getOriginOffsetZ();
    const typesSeen = new Set<ActiveRoadsideLandmarkType>(); let maximumActive = 0; let maximumLights = 0;
    let maximumSceneObjects = 0; let floatingOriginStable = true; let nightCleanup = true;
    const schedule = this.road.landmarks.getSchedule(maxDistance);
    for (let index = 0; index < schedule.length; index++) {
      const entry = schedule[index]; this.update(entry.roadDistance, true); this.updateRoadsideLighting(1);
      const before = this.getRoadsideLandmarkDebug(entry.roadDistance); const stats = this.getDebugStats();
      typesSeen.add(entry.type); maximumActive = Math.max(maximumActive, before.active);
      maximumLights = Math.max(maximumLights, before.lights); maximumSceneObjects = Math.max(maximumSceneObjects, stats.sceneObjects);
      if (before.lights > before.active * 4 || stats.chunks !== stats.expectedActiveChunks) nightCleanup = false;
      if (index > 0 && index % 18 === 0) {
        const currentId = before.currentType === 'none' ? entry.landmarkId : before.landmarkId;
        this.shiftOrigin(173.5, entry.roadDistance); this.update(entry.roadDistance);
        const after = this.getRoadsideLandmarkDebug(entry.roadDistance);
        if (after.currentType !== 'none' && after.landmarkId !== currentId) floatingOriginStable = false;
      }
    }
    this.updateRoadsideLighting(0);
    for (const chunk of this.activeChunks.values()) if (chunk.getRoadsideLandmarkStats().lights !== 0) nightCleanup = false;
    this.shiftOrigin(originalOrigin - this.road.getOriginOffsetZ(), originalDistance); this.update(originalDistance, true);
    const completeTypes = ACTIVE_LANDMARK_TYPES.every((type) => typesSeen.has(type));
    const passed = completeTypes && floatingOriginStable && nightCleanup && maximumActive <= 2 && maximumLights <= 8;
    return { passed, distanceTested: maxDistance, typesSeen: [...typesSeen], maximumActive,
      maximumLights, maximumSceneObjects, floatingOriginStable, nightCleanup };
  }

  getRoadsideLandmarkDebug(roadDistance: number): RoadsideLandmarkDebug {
    let currentType: ActiveRoadsideLandmarkType | 'none' = 'none'; let landmarkId = -1; let variantId = -1;
    let landmarkDistance = -1; let closest = Number.POSITIVE_INFINITY; let active = 0; let lights = 0; let drawCalls = 0;
    for (const chunk of this.activeChunks.values()) {
      const stats = chunk.getRoadsideLandmarkStats(); active += stats.active; lights += stats.lights; drawCalls += stats.drawCalls;
      const distance = Math.abs(stats.roadDistance - roadDistance);
      if (stats.active && distance < closest && distance < 450) {
        closest = distance; currentType = stats.type; landmarkId = stats.landmarkId;
        variantId = stats.variantId; landmarkDistance = stats.roadDistance;
      }
    }
    const next = this.road.landmarks.next(roadDistance);
    return { currentType, landmarkId, variantId, roadDistance: landmarkDistance,
      nextType: next.type, distanceToNext: next.roadDistance - roadDistance, active, lights, drawCalls };
  }

  private ensureRequiredChunks(start: number, end: number, force: boolean): void {
    for (let index = start; index <= end; index++) {
      let chunk = this.activeChunks.get(index);
      if (!chunk) {
        chunk = this.takePrefetched(index);
        if (!chunk) {
          chunk = this.acquireChunk();
          this.buildChunk(chunk, index);
        }
        this.activeChunks.set(index, chunk);
        this.group.add(chunk.group);
      } else if (force) this.buildChunk(chunk, index);
    }
  }

  private releaseFarChunks(start: number, end: number, current: number): void {
    for (const [index, chunk] of [...this.activeChunks]) {
      if (index >= start && index <= end) continue;
      if (index === current) {
        if (import.meta.env.DEV) console.error('CRITICAL: refused to release vehicle chunk', current);
        continue;
      }
      this.activeChunks.delete(index);
      this.group.remove(chunk.group);
      chunk.group.visible = false;
      this.recycleChunk(chunk);
      const helper = this.debugHelpers.get(index);
      if (helper) { this.debugGroup.remove(helper); this.debugHelpers.delete(index); }
    }
  }

  private acquireChunk(): WorldChunk {
    const chunk = this.pool.pop() ?? new WorldChunk(this.road, proceduralVegetationFactory);
    chunk.group.visible = true;
    if (this.profile) chunk.setQuality(this.profile);
    if (this.manualSettings) chunk.setManualSettings(this.manualSettings);
    return chunk;
  }

  private updateLods(roadDistance: number): void {
    const logicalPosition = roadDistance / CONFIG.road.chunkLength;
    for (const [index, chunk] of this.activeChunks) {
      const distanceInChunks = Math.abs(index + 0.5 - logicalPosition);
      chunk.setLod(distanceInChunks);
    }
  }

  private assertStreamingRange(current: number): void {
    if (!import.meta.env.DEV) return;
    const expected = Math.max(0, this.activeEnd - this.activeStart + 1);
    let oldest = Number.POSITIVE_INFINITY;
    let newest = Number.NEGATIVE_INFINITY;
    for (const index of this.activeChunks.keys()) {
      oldest = Math.min(oldest, index);
      newest = Math.max(newest, index);
    }
    if (this.activeChunks.size > expected) {
      console.error('CHUNK LEAK', {
        current, expected, active: this.activeChunks.size, range: [oldest, newest],
        requiredRange: [this.activeStart, this.activeEnd], pooled: this.pool.length
      });
    }
    if (oldest < this.activeStart) console.error('STALE CHUNK STILL ACTIVE', { current, oldest, minimum: this.activeStart });
    if (this.activeChunks.size !== expected || newest > this.activeEnd) {
      console.error('CHUNK LIFECYCLE INVARIANT FAILED', {
        current, expected, active: this.activeChunks.size, range: [oldest, newest],
        requiredRange: [this.activeStart, this.activeEnd]
      });
    }
  }

  private chunkLeakSnapshot(): ChunkLeakSnapshot {
    const stats = this.getDebugStats();
    return {
      currentChunk: stats.currentChunk,
      activeChunks: stats.chunks,
      pooledChunks: stats.pooledChunks,
      sceneObjects: stats.sceneObjects,
      oldestActiveChunk: stats.oldestActiveChunk,
      newestActiveChunk: stats.newestActiveChunk
    };
  }

  private schedulePrefetch(index: number): void {
    if (this.activeChunks.has(index) || this.prefetchedChunk?.index === index ||
      (this.prefetchHandle !== null && this.prefetchIndex === index)) return;
    this.discardPrefetch();
    this.prefetchIndex = index;
    const token = ++this.prefetchToken;
    const prepare = (deadline?: IdleDeadline): void => {
      // Never force a relatively expensive chunk rebuild into a busy frame.
      // The previous timeout made this callback run every 450 ms even with no
      // idle budget, which presented as a periodic vehicle/camera hitch.
      if (deadline && deadline.timeRemaining() < 10) {
        this.prefetchHandle = requestIdleCallback(prepare);
        return;
      }
      this.prefetchHandle = null;
      if (token !== this.prefetchToken || this.activeChunks.has(index)) return;
      const chunk = this.acquireChunk();
      this.buildChunk(chunk, index);
      chunk.group.visible = false;
      if (token === this.prefetchToken && !this.activeChunks.has(index)) this.prefetchedChunk = { index, chunk };
      else this.recycleChunk(chunk);
    };
    if (typeof requestIdleCallback === 'function') {
      this.prefetchUsesIdleCallback = true;
      this.prefetchHandle = requestIdleCallback(prepare);
    } else {
      this.prefetchUsesIdleCallback = false;
      this.prefetchHandle = window.setTimeout(prepare, 24);
    }
  }

  private takePrefetched(index: number): WorldChunk | undefined {
    if (this.prefetchedChunk?.index === index) {
      const chunk = this.prefetchedChunk.chunk;
      this.prefetchedChunk = null;
      this.prefetchIndex = Number.NaN;
      chunk.group.visible = true;
      return chunk;
    }
    if (this.prefetchIndex === index) this.discardPrefetch();
    return undefined;
  }

  private discardPrefetch(): void {
    this.prefetchToken++;
    if (this.prefetchHandle !== null) {
      if (this.prefetchUsesIdleCallback && typeof cancelIdleCallback === 'function') cancelIdleCallback(this.prefetchHandle);
      else clearTimeout(this.prefetchHandle);
      this.prefetchHandle = null;
    }
    if (this.prefetchedChunk) this.recycleChunk(this.prefetchedChunk.chunk);
    this.prefetchedChunk = null;
    this.prefetchIndex = Number.NaN;
  }

  private recycleChunk(chunk: WorldChunk): void {
    chunk.group.visible = false;
    if (this.pool.length < 2) this.pool.push(chunk);
    else chunk.dispose();
  }

  private buildChunk(chunk: WorldChunk, index: number): void {
    const started = performance.now();
    chunk.update(index, true);
    this.lastChunkBuildMs = performance.now() - started;
  }

  private assertVehicleChunk(current: number): void {
    if (import.meta.env.DEV && !this.activeChunks.has(current)) console.error('CRITICAL: vehicle chunk missing', current);
  }

  private updateDebugBounds(): void {
    for (const [index, chunk] of this.activeChunks) {
      let helper = this.debugHelpers.get(index);
      if (!helper) {
        helper = new Box3Helper(new Box3(), index === this.centerChunk ? 0xffe16b : 0x74d9e6);
        this.debugHelpers.set(index, helper);
        this.debugGroup.add(helper);
      }
      chunk.getBounds(helper.box);
      helper.visible = true;
    }
  }
}
