import type { RoadsideLandmarkBuilder } from '../RoadsideLandmarkBuilder';
import { bench, parkingLines, sign, trashBin } from './LandmarkProps';

export const scenicOverlookBuilder: RoadsideLandmarkBuilder = {
  build(ctx): void {
    parkingLines(ctx, -3.7, -2.2, 3);
    for (let z = -7; z <= 7; z += 2.35) {
      ctx.box('metal', 9.4, .6, z, .13, .92, 2.12);
      if (z < 7) ctx.box('metal', 9.38, .86, z + 1.17, .12, .17, 2.3);
    }
    if (!ctx.midOrNear) return;
    bench(ctx, 6.5, -3.8, Math.PI / 2); if (ctx.variant !== 0) bench(ctx, 6.5, 3.5, Math.PI / 2);
    sign(ctx, 4.1, 7.0, 1.65);
    if (ctx.detail) trashBin(ctx, 2.5, -6.5);
  }
};
