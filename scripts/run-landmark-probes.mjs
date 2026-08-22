import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

globalThis.matchMedia ??= () => ({ matches: false });
globalThis.navigator ??= { maxTouchPoints: 0, userAgent: 'landmark-probe' };
globalThis.requestIdleCallback ??= () => 1;
globalThis.cancelIdleCallback ??= () => undefined;
globalThis.window ??= globalThis;

const source = `
  import { CONFIG } from './src/config/gameConfig.ts';
  import { InfiniteWorld } from './src/world/InfiniteWorld.ts';
  import { RoadGenerator } from './src/world/RoadGenerator.ts';
  import { runRoadsideLandmarkScheduleProbe } from './src/world/roadside/RoadsideLandmarkDirector.ts';
  export function run() {
    const road = new RoadGenerator(CONFIG.seed);
    const schedule = runRoadsideLandmarkScheduleProbe(CONFIG.seed, road.regions, 1_000_000);
    const surface = road.runRoadsideSurfaceProbe(200_000);
    const world = new InfiniteWorld();
    const lifecycle = world.runRoadsideLandmarkLifecycleProbe(500_000);
    return { schedule, surface, lifecycle,
      passed: schedule.passed && surface && lifecycle.passed };
  }
`;

const bundle = await build({
  absWorkingDir: projectRoot,
  stdin: { contents: source, resolveDir: projectRoot, loader: 'ts' }, bundle: true,
  platform: 'node', format: 'esm', write: false, logLevel: 'silent',
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.PROD': 'true' }
});
const encoded = Buffer.from(bundle.outputFiles[0].text).toString('base64');
try {
  const module = await import(`data:text/javascript;base64,${encoded}`);
  const result = module.run(); console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : String(error)); process.exitCode = 1;
}
