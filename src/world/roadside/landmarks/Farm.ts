import type { RoadsideLandmarkBuilder } from '../RoadsideLandmarkBuilder';
import { fenceLine, sign } from './LandmarkProps';

export const farmBuilder: RoadsideLandmarkBuilder = {
  build(ctx): void {
    ctx.box('carRed', 5, 2.6, 3.5, 12, 5.2, 10); ctx.gable('roof', 5, 5.7, 3.5, 13, 2.3, 11);
    ctx.box('dark', -.95, 1.8, 3.5, .12, 3.6, 4.1); ctx.box('cream', 5, 3.4, -1.55, 2.1, 1.15, .12);
    if (ctx.variant >= 1) {
      const silos = ctx.variant === 1 ? 2 : 1;
      for (let i = 0; i < silos; i++) { const z = -10 + i * 5.2; ctx.cylinder('corrugated', 12.5, 3.5, z, 2.1, 7); ctx.primitive('cone', 'metal', 12.5, 7.55, z, 4.6, 1.5, 4.6); }
    }
    if (ctx.variant === 2) {
      ctx.box('corrugated', -8.5, 2.0, -7, 10, 4, 7); ctx.gable('roof', -8.5, 4.45, -7, 10.8, 1.3, 7.8);
    } else ctx.box('wood', -8, 1.55, -6, 7.5, 3.1, 5.4);
    fenceLine(ctx, -15.5, 0, 29, true); fenceLine(ctx, 15.5, 1, 27, true);
    if (!ctx.midOrNear) return;
    const baleCount = Math.floor((ctx.variant === 0 ? 8 : 5) * ctx.objectDensity);
    for (let i = 0; i < baleCount; i++) {
      const x = -11 + (i % 4) * 3.1; const z = 8 + Math.floor(i / 4) * 2.6;
      if (ctx.variant % 2 === 0) ctx.cylinder('hay', x, .72, z, .72, 1.25, Math.PI / 2);
      else ctx.box('hay', x, .58, z, 2.2, 1.16, 1.15);
    }
    if (ctx.detail) { sign(ctx, -15, -13, 1.7); ctx.box('carGreen', -2.5, .85, -10, 3.4, 1.25, 2.1); ctx.cylinder('rubber', -3.6, .42, -11, .42, .3, Math.PI / 2); ctx.cylinder('rubber', -1.4, .42, -11, .42, .3, Math.PI / 2); }
  }
};
