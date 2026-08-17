import { Group } from 'three';
import { CONFIG } from '../config/gameConfig';
import { RoadGenerator } from './RoadGenerator';
import { WorldChunk } from './WorldChunk';

export class InfiniteWorld {
  readonly group = new Group();
  readonly road = new RoadGenerator();
  private readonly chunks: WorldChunk[] = [];
  private centerChunk = Number.NaN;

  constructor() {
    const count = CONFIG.chunksAhead + CONFIG.chunksBehind + 1;
    for (let i = 0; i < count; i++) {
      const chunk = new WorldChunk(this.road);
      this.chunks.push(chunk);
      this.group.add(chunk.group);
    }
    this.update(0);
  }

  update(progress: number): void {
    const center = Math.floor(progress / CONFIG.chunkLength);
    if (center === this.centerChunk) return;
    this.centerChunk = center;
    for (let i = 0; i < this.chunks.length; i++) this.chunks[i].update(center - CONFIG.chunksBehind + i);
  }

  getDebugStats(): { chunks: number; sceneObjects: number } {
    let count = 0;
    this.group.traverse(() => count++);
    return { chunks: this.chunks.length, sceneObjects: count };
  }
}
