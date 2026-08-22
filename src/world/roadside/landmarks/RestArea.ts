import type { RoadsideLandmarkBuilder } from '../RoadsideLandmarkBuilder';
import { bench, lamp, parkedCars, parkingLines, picnicTable, trashBin } from './LandmarkProps';

export const restAreaBuilder: RoadsideLandmarkBuilder = {
  build(ctx): void {
    parkingLines(ctx, -3.8, -2.4, ctx.variant === 3 ? 4 : 3);
    if (ctx.variant > 0) {
      ctx.box('wood', 4.4, 2.55, 2.7, 7.4, .3, 5.6); ctx.gable('roof', 4.4, 2.9, 2.7, 8.0, .8, 6.2);
      for (const x of [1.2, 7.6]) for (const z of [.3, 5.1]) ctx.box('wood', x, 1.25, z, .18, 2.5, .18);
    }
    if (!ctx.midOrNear) return;
    if (ctx.variant === 0 || ctx.variant === 2) { bench(ctx, 5.2, -4.6, Math.PI / 2); bench(ctx, 6.1, 5.9, Math.PI / 2); }
    if (ctx.variant !== 0) { picnicTable(ctx, 4.5, 1.8); if (ctx.variant === 3) picnicTable(ctx, 4.5, 4.4); }
    lamp(ctx, -7.5, 6.4); if (ctx.variant >= 2) lamp(ctx, 8, -6.4);
    if (ctx.detail) { trashBin(ctx, 1.0, 6.8); parkedCars(ctx, -3.8, -2.4, ctx.variant === 3 ? 2 : 1); }
    if (ctx.placement.regionType === 'coast' || ctx.placement.regionType === 'river_bridge') {
      for (let z = -7; z <= 7; z += 2.8) ctx.box('metal', 9.1, .58, z, .14, .85, 2.5);
    }
  }
};
