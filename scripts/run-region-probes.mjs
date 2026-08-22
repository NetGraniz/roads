import { build } from 'esbuild';

globalThis.matchMedia ??= () => ({ matches: false });
globalThis.navigator ??= { maxTouchPoints: 0, userAgent: 'region-probe' };
globalThis.requestIdleCallback ??= () => 1;
globalThis.cancelIdleCallback ??= () => undefined;
globalThis.window ??= globalThis;

const source = `
  import { CONFIG } from './src/config/gameConfig.ts';
  import { InfiniteWorld } from './src/world/InfiniteWorld.ts';
  import { RoadGenerator } from './src/world/RoadGenerator.ts';
  import { runRegionScheduleProbe } from './src/world/WorldRegionDirector.ts';
  export function run() {
    const road = new RoadGenerator(CONFIG.seed);
    const world = new InfiniteWorld();
    const schedule = runRegionScheduleProbe(CONFIG.seed, 1_000_000);
    const continuity = road.runRegionContinuityProbe(1_000_000);
    const bridgeSurface = road.runBridgeSurfaceProbe();
    const riverCorridor = road.runRiverCorridorProbe();
    const lifecycle = world.runRegionLifecycleProbe(500_000);
    return { schedule, continuity, bridgeSurface, riverCorridor, lifecycle,
      passed: schedule.passed && continuity && bridgeSurface && riverCorridor && lifecycle.passed };
  }
`;

const bundle = await build({
  stdin: { contents: source, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent',
  define: {
    'import.meta.env.DEV': 'false',
    'import.meta.env.PROD': 'true'
  }
});
const encoded = Buffer.from(bundle.outputFiles[0].text).toString('base64');
try {
  const module = await import(`data:text/javascript;base64,${encoded}`);
  const result = module.run();
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  process.exitCode = 1;
}
