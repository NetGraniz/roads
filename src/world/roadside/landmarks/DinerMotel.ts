import type { RoadsideLandmarkBuilder } from '../RoadsideLandmarkBuilder';
import { lamp, parkedCars, parkingLines, sign, trashBin } from './LandmarkProps';

export const dinerMotelBuilder: RoadsideLandmarkBuilder = {
  build(ctx): void {
    if (ctx.variant === 0) {
      ctx.box('cream', 4, 1.8, 3.5, 15, 3.6, 8); ctx.gable('roof', 4, 4.0, 3.5, 16, 1.2, 9);
      ctx.box('glass', -.02, 1.75, -.55, 6.2, 2.15, .12); ctx.box('sign', 4.5, 3.25, -.56, 4.4, .8, .13);
    } else {
      const width = ctx.variant === 2 ? 24 : 20;
      ctx.box('wall', 5, 1.65, 5, width, 3.3, 7); ctx.box('roof', 5, 3.48, 5, width + .8, .35, 7.8);
      for (let i = 0; i < (ctx.variant === 2 ? 6 : 5); i++) {
        const z = -3 + i * 3.2; ctx.box('dark', -5.05, 1.35, z, .12, 2.25, 1.0); ctx.box('glass', -5.06, 2.15, z + .9, .1, .75, .8);
      }
    }
    sign(ctx, -10.5, 10.2, 3.1); parkingLines(ctx, -4.5, -3.0, ctx.variant === 2 ? 6 : 5);
    if (ctx.midOrNear) { lamp(ctx, -11, -10); lamp(ctx, 10.5, -10); }
    if (ctx.detail) { parkedCars(ctx, -4.5, -3.0, ctx.variant === 2 ? 5 : 3); trashBin(ctx, 11.5, 9); }
  }
};
