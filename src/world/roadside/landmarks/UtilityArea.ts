import type { RoadsideLandmarkBuilder } from '../RoadsideLandmarkBuilder';
import { fenceLine, lamp, sign } from './LandmarkProps';

export const utilityAreaBuilder: RoadsideLandmarkBuilder = {
  build(ctx): void {
    const hangar = ctx.variant === 0;
    ctx.box('corrugated', 5, hangar ? 2.7 : 2.1, 3, hangar ? 13 : 9, hangar ? 5.4 : 4.2, hangar ? 10 : 7);
    ctx.gable('roof', 5, hangar ? 5.8 : 4.55, 3, hangar ? 14 : 10, 1.3, hangar ? 11 : 8);
    ctx.box('dark', -1.55, 1.7, 3, .12, 3.3, hangar ? 5.2 : 3.2);
    const containers = ctx.variant === 1 ? 3 : 2;
    for (let i = 0; i < containers; i++) ctx.box(i % 2 ? 'carBlue' : 'carGreen', -7, 1.25, -7 + i * 4.1, 6.1, 2.5, 3.1);
    if (ctx.variant === 2) for (let i = 0; i < 4; i++) {
      const x = 7 + (i % 2) * 4; const z = -8 + Math.floor(i / 2) * 5;
      ctx.box('concrete', x, .55, z, .75, 1.1, .75); ctx.box('metal', x, 2.0, z, .28, 1.9, .28);
      ctx.box('fence', x, 3.0, z, 3.4, .08, .08, i % 2 ? Math.PI / 4 : -Math.PI / 4);
    }
    fenceLine(ctx, -13.5, 1.5, 23, true); fenceLine(ctx, 13.5, 1.5, 23, true);
    if (ctx.midOrNear) { sign(ctx, -12.5, 11, 2); lamp(ctx, -10, -10); }
    if (ctx.detail) for (let i = 0; i < Math.floor(8 * ctx.objectDensity); i++) {
      ctx.primitive('cone', i % 2 ? 'sign' : 'warmLight', -3 + (i % 4) * 1.4, .42, 8 + Math.floor(i / 4) * 1.5, .55, .85, .55);
    }
  }
};
