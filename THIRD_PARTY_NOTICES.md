# Third-party notices

The vehicle, road, terrain, structures, UI, and audio implementation are original project code. Runtime vegetation uses the audited CC0 Poly Haven assets listed below; every optimized GLB is bundled locally and the game performs no asset CDN requests.

Licenses below were verified from the installed npm packages on 2026-08-17.

| Package | Scope | Purpose | License |
| --- | --- | --- | --- |
| `three` 0.179.1 | Runtime | WebGL rendering and 3D math | MIT |
| `@types/three` 0.179.0 | Build only | TypeScript declarations for Three.js | MIT |
| `typescript` 5.9.2 | Build only | Static type checking and compilation | Apache-2.0 |
| `vite` 7.3.6 | Build only | Development server and production bundling | MIT |

Transitive build-only dependencies are recorded exactly in `package-lock.json`. Their installed license metadata is checked by `npm run licenses` when that script is present in a consuming fork; this release also received a direct lockfile license audit before publication.

The full license texts for npm packages are included in their package directories after `npm install` and are available from each package's upstream repository.

## CC0 vegetation assets

Poly Haven publishes these models under the [CC0 1.0 Universal license](https://creativecommons.org/publicdomain/zero/1.0/). Attribution is not legally required, but provenance is retained for auditability. Detailed source statistics and every generated local path are also recorded in `public/assets/vegetation/ASSET_LICENSES.md`.

| Asset | Authors / provider | Purpose | License | Source |
| --- | --- | --- | --- | --- |
| Fir Sapling | Rico Cilliers (modeling), Rob Tuytel (photography), Poly Haven | Five-variant conifer pool and NEAR/MID/FAR LOD source | CC0 | https://polyhaven.com/a/fir_sapling |
| Pine Sapling Small | Rico Cilliers (modeling), Rob Tuytel (photography), Poly Haven | Five-variant conifer pool and NEAR/MID/FAR LOD source | CC0 | https://polyhaven.com/a/pine_sapling_small |
| Shrub 02 | Rico Cilliers, Poly Haven | Roadside shrub variants | CC0 | https://polyhaven.com/a/shrub_02 |
| Shrub 03 | Rico Cilliers, Poly Haven | Roadside shrub variants | CC0 | https://polyhaven.com/a/shrub_03 |
| Shrub 04 | Rico Cilliers, Poly Haven | Roadside shrub variant | CC0 | https://polyhaven.com/a/shrub_04 |
| Fern 02 | Rico Cilliers (modeling), Rob Tuytel (scanning), Poly Haven | Four fern variants | CC0 | https://polyhaven.com/a/fern_02 |
| Grass Bermuda 01 | Rico Cilliers, Poly Haven | Three roadside grass variants | CC0 | https://polyhaven.com/a/grass_bermuda_01 |
| Grass Medium 02 | Rico Cilliers, Poly Haven | One roadside grass variant | CC0 | https://polyhaven.com/a/grass_medium_02 |

The source glTF packages were converted offline with glTF Transform CLI 4.4.2 (MIT). The CLI is not a project dependency and is not shipped or executed by the application.

## Installed transitive dependencies

These packages are not imported by the game directly. They support type declarations or the local Vite toolchain. Platform-specific optional packages may differ by operating system.

| Package | Version | Purpose | License |
| --- | --- | --- | --- |
| `@dimforge/rapier3d-compat` | 0.12.0 | Optional Three.js declaration compatibility | Apache-2.0 |
| `@esbuild/win32-x64` | 0.28.2 | Platform binary for esbuild | MIT |
| `@rollup/rollup-win32-x64-gnu` | 4.62.4 | Optional platform binary for Rollup | MIT |
| `@rollup/rollup-win32-x64-msvc` | 4.62.4 | Platform binary for Rollup | MIT |
| `@tweenjs/tween.js` | 23.1.3 | Optional Three.js declaration compatibility | MIT |
| `@types/estree` | 1.0.9 | Build-tool AST declarations | MIT |
| `@types/stats.js` | 0.17.4 | Optional Three.js declarations | MIT |
| `@types/webxr` | 0.5.24 | WebXR declarations referenced by Three.js types | MIT |
| `@webgpu/types` | 0.1.71 | WebGPU declarations referenced by Three.js types | BSD-3-Clause |
| `esbuild` | 0.28.2 | Vite dependency pre-bundling and transforms | MIT |
| `fdir` | 6.5.0 | Vite filesystem traversal | MIT |
| `fflate` | 0.8.3 | Optional Three.js loader declarations | MIT |
| `meshoptimizer` | 0.22.0 | Optional Three.js loader declarations | MIT |
| `nanoid` | 3.3.18 | PostCSS source identifiers | MIT |
| `picocolors` | 1.1.1 | Build-tool terminal formatting | ISC |
| `picomatch` | 4.0.5 | Build-tool pattern matching | MIT |
| `postcss` | 8.5.26 | Vite CSS processing | MIT |
| `rollup` | 4.62.4 | Production module bundling | MIT |
| `source-map-js` | 1.2.1 | CSS source maps | BSD-3-Clause |
| `tinyglobby` | 0.2.17 | Vite file matching | MIT |
