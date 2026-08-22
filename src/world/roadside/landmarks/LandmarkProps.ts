import { hash01 } from '../../SeededRandom';
import type { LandmarkBuildContext } from '../RoadsideLandmarkBuilder';

export function bench(ctx: LandmarkBuildContext, x: number, z: number, yaw = 0): void {
  ctx.box('wood', x, .58, z, 2.4, .16, .55, yaw); ctx.box('wood', x, 1.05, z + .22, 2.4, .72, .14, yaw);
  ctx.box('dark', x - .85, .3, z, .12, .6, .45, yaw); ctx.box('dark', x + .85, .3, z, .12, .6, .45, yaw);
}
export function picnicTable(ctx: LandmarkBuildContext, x: number, z: number): void {
  ctx.box('wood', x, .76, z, 2.5, .16, 1.0); ctx.box('wood', x, .46, z - .92, 2.8, .14, .32);
  ctx.box('wood', x, .46, z + .92, 2.8, .14, .32); ctx.box('dark', x - .75, .36, z, .13, .72, 1.3);
  ctx.box('dark', x + .75, .36, z, .13, .72, 1.3);
}
export function trashBin(ctx: LandmarkBuildContext, x: number, z: number): void {
  ctx.cylinder('dark', x, .55, z, .35, 1.1); ctx.cylinder('metal', x, 1.12, z, .38, .08);
}
export function bollard(ctx: LandmarkBuildContext, x: number, z: number): void { ctx.cylinder('fence', x, .5, z, .1, 1); }
export function lamp(ctx: LandmarkBuildContext, x: number, z: number): void {
  ctx.cylinder('fence', x, 2.4, z, .08, 4.8); ctx.primitive('sphere', 'warmLight', x, 4.75, z, .46, .32, .46); ctx.light(x, 4.25, z);
}
export function fenceLine(ctx: LandmarkBuildContext, x: number, z: number, length: number, alongZ = true): void {
  const segments = Math.max(1, Math.ceil(length / 3));
  for (let i = 0; i <= segments; i++) {
    const offset = (i / segments - .5) * length;
    ctx.box('fence', x + (alongZ ? 0 : offset), .72, z + (alongZ ? offset : 0), .12, 1.44, .12);
  }
  ctx.box('fence', x, .62, z, alongZ ? .09 : length, .1, alongZ ? length : .09);
  ctx.box('fence', x, 1.05, z, alongZ ? .09 : length, .1, alongZ ? length : .09);
}
export function parkingLines(ctx: LandmarkBuildContext, x: number, z: number, count: number, spacing = 2.7): void {
  if (!ctx.midOrNear) return;
  for (let i = 0; i <= count; i++) ctx.box('cream', x, .1, z + (i - count * .5) * spacing, 3.8, .035, .09);
}
export function parkedCars(ctx: LandmarkBuildContext, x: number, z: number, maximum: number): void {
  if (!ctx.detail) return;
  const count = Math.min(maximum, Math.floor(maximum * ctx.objectDensity));
  for (let i = 0; i < count; i++) {
    const dz = z + (i - (count - 1) * .5) * 3.05;
    const material = (['carRed', 'carBlue', 'carGreen'] as const)[Math.floor(hash01(ctx.placement.landmarkId, i) * 3)];
    ctx.box(material, x, .55, dz, 3.7, .72, 1.65); ctx.box(material, x + .25, 1.05, dz, 1.75, .55, 1.45);
    for (const dx of [-1.15, 1.15]) for (const wheelZ of [-.78, .78]) ctx.cylinder('rubber', x + dx, .32, dz + wheelZ, .3, .18, Math.PI / 2);
  }
}
export function sign(ctx: LandmarkBuildContext, x: number, z: number, wide = 2.2): void {
  ctx.cylinder('fence', x, 1.6, z, .08, 3.2); ctx.box('sign', x, 2.75, z, wide, 1.25, .16);
}
