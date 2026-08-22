import type { RoadsideLandmarkBuilder } from '../RoadsideLandmarkBuilder';
import { bollard, lamp, parkedCars, parkingLines, sign, trashBin } from './LandmarkProps';

export const gasStationBuilder: RoadsideLandmarkBuilder = {
  build(ctx): void {
    const large = ctx.variant >= 1; const shopWidth = large ? 9.5 : 7.4;
    ctx.box('wall', 5.2, 1.65, 4.1, shopWidth, 3.3, 7.1);
    ctx.gable('roof', 5.2, 3.48, 4.1, shopWidth + .8, 1.0, 7.8);
    ctx.box('glass', .85, 1.65, 4.1, .1, 1.7, 4.8);
    ctx.box('dark', 1.0, 1.1, 6.6, .12, 2.2, 1.1);
    ctx.box('cream', -3.3, 3.3, -1.6, 10.5 + (ctx.variant === 2 ? 3 : 0), .34, 7.2);
    ctx.box('roof', -3.3, 3.08, -5.18, 10.8, .28, .35);
    for (const x of [-7.5, .9]) for (const z of [-4.6, 1.35]) ctx.cylinder('dark', x, 1.55, z, .14, 3.1);
    const pumps = ctx.variant === 0 ? 2 : ctx.variant === 2 ? 4 : 3;
    for (let i = 0; i < pumps; i++) {
      const z = -4 + i * 2.6; ctx.box('metal', -3.3, .86, z, .75, 1.55, .65);
      ctx.box('sign', -3.68, 1.08, z, .05, .34, .42); bollard(ctx, -4.2, z - .55); bollard(ctx, -4.2, z + .55);
    }
    sign(ctx, -8.2, 7.7, 2.5);
    if (ctx.midOrNear) { parkingLines(ctx, 5.2, -5.7, 3); lamp(ctx, 8.8, -7.5); lamp(ctx, -8.0, -7.3); }
    if (ctx.detail) { parkedCars(ctx, 5.3, -5.7, ctx.variant === 2 ? 3 : 2); trashBin(ctx, .9, 7.0); trashBin(ctx, -7.7, 2.2); }
  }
};
