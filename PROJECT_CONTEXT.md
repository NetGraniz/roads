# Project Context: Roads

## Repository and active branch

- Repository: `NetGraniz/roads`
- Active development branch: `feature/start-roadside-hub`
- Do not switch to, edit, merge into, or otherwise change `main` while working on this task.
- Keep work scoped to the start roadside hub unless the user explicitly expands it.

## Project

`roads` is a procedural endless driving game built with Three.js, TypeScript, and Vite.

Before making changes, read the existing implementation and determine the root cause of each issue. Pay particular attention to:

- `src/world/StartArea.ts`
- `src/world/InfiniteWorld.ts`
- `src/world/WorldChunk.ts`
- `src/world/RoadGenerator.ts`
- `src/world/WorldMaterials.ts`
- `src/world/roadside/`
- `src/vehicle/`
- `src/ui/`

Do not rewrite working systems without a demonstrated need.

## Start roadside hub invariants

The following features are already implemented and must be preserved:

- a gas station on one side of the road;
- a motel on the other side;
- a decorative continuation of the road behind the starting point;
- a fallen tree and `ROAD CLOSED` treatment blocking the reverse direction;
- procedural forest around the start area;
- the main endless world extending forward.

## Current known issues

1. Parts of the start-area asphalt look visually different from the main procedural road.
2. Road and shoulder geometry can appear to float above the terrain.
3. The fallen tree and `ROAD CLOSED` barrier must physically stop the vehicle; the car must not pass through them.
4. The gas station, motel, and some roadside props look too small relative to the vehicle.
5. Treat the vehicle scale as correct. Adjust the environment, not the car.
6. Preserve natural procedural terrain and a dense forest background.
7. Do not restore a giant flat ground plane.

## Systems that must not regress

- world streaming;
- floating origin;
- cruise control;
- autopilot;
- camera behavior;
- UI;
- roadside landmark system.

## Validation

After changes, run:

```bash
npm run typecheck
npm run build
```

When validating a full environment restoration, also start the development server with `npm run dev` and confirm that Vite serves the project.
