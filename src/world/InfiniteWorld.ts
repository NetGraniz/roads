import { Box3, Box3Helper, Group } from 'three';
import { CONFIG, type GraphicsProfile } from '../config/gameConfig';
import { RoadGenerator } from './RoadGenerator';
import { WorldChunk } from './WorldChunk';

export interface WorldDebugStats {
  chunks: number;
  sceneObjects: number;
  currentChunk: number;
  activeStart: number;
  activeEnd: number;
}

export class InfiniteWorld {
  readonly group = new Group();
  readonly road = new RoadGenerator();
  private readonly chunks: WorldChunk[] = [];
  private readonly debugGroup = new Group();
  private readonly debugHelpers: Box3Helper[] = [];
  private centerChunk = Number.NaN;
  private debugEnabled = false;

  constructor() {
    const count = CONFIG.world.chunksAhead + CONFIG.world.chunksBehind + 1;
    for (let i = 0; i < count; i++) {
      const chunk = new WorldChunk(this.road);
      this.chunks.push(chunk);
      this.group.add(chunk.group);
      const helper = new Box3Helper(new Box3(), i === CONFIG.world.chunksBehind ? 0xffe16b : 0x74d9e6);
      helper.visible = false;
      this.debugHelpers.push(helper);
      this.debugGroup.add(helper);
    }
    this.group.add(this.debugGroup);
    this.update(0, true);
  }

  update(roadDistance: number, force = false): void {
    const current = Math.max(0, Math.floor(roadDistance / CONFIG.road.chunkLength));
    if (!force && current === this.centerChunk) return;
    this.centerChunk = current;
    const start = current - CONFIG.world.chunksBehind;
    for (let i = 0; i < this.chunks.length; i++) {
      const chunkIndex = start + i;
      this.chunks[i].update(chunkIndex);
      this.chunks[i].setLod(Math.abs(chunkIndex - current));
    }
    if (import.meta.env.DEV && !this.hasChunk(current)) console.error('Invariant failed: vehicle chunk is not active', current);
    if (this.debugEnabled) this.updateDebugBounds();
  }

  shiftOrigin(deltaZ: number, roadDistance: number): void {
    this.road.shiftOrigin(deltaZ);
    this.update(roadDistance, true);
  }

  setQuality(profile: GraphicsProfile): void {
    for (const chunk of this.chunks) chunk.setQuality(profile);
    this.update(this.centerChunk * CONFIG.road.chunkLength, true);
  }

  hasChunk(index: number): boolean { return this.chunks.some((chunk) => chunk.index === index); }

  setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
    for (const helper of this.debugHelpers) helper.visible = enabled;
    if (enabled) this.updateDebugBounds();
  }

  runStreamingProbe(maxDistance = 50_000): boolean {
    const expected = this.chunks.length;
    for (let distance = 0; distance <= maxDistance; distance += CONFIG.road.chunkLength * 3.25) {
      this.update(distance, true);
      const current = Math.floor(distance / CONFIG.road.chunkLength);
      if (this.chunks.length !== expected || !this.hasChunk(current)) return false;
    }
    this.update(0, true);
    return true;
  }

  getDebugStats(): WorldDebugStats {
    let count = 0;
    this.group.traverse(() => count++);
    return {
      chunks: this.chunks.length,
      sceneObjects: count,
      currentChunk: this.centerChunk,
      activeStart: this.centerChunk - CONFIG.world.chunksBehind,
      activeEnd: this.centerChunk + CONFIG.world.chunksAhead
    };
  }

  private updateDebugBounds(): void {
    for (let i = 0; i < this.chunks.length; i++) this.chunks[i].getBounds(this.debugHelpers[i].box);
  }
}
