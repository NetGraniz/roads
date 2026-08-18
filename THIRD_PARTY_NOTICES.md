# Third-party notices

The vehicle, road, terrain, vegetation, structures, UI, and audio implementation are original project code. Vegetation geometry, materials, color variation, and wind animation are generated directly by the application and use no third-party models or textures.

Licenses below were verified from the installed npm packages on 2026-08-17.

| Package | Scope | Purpose | License |
| --- | --- | --- | --- |
| `three` 0.179.1 | Runtime | WebGL rendering and 3D math | MIT |
| `@types/three` 0.179.0 | Build only | TypeScript declarations for Three.js | MIT |
| `typescript` 5.9.2 | Build only | Static type checking and compilation | Apache-2.0 |
| `vite` 7.3.6 | Build only | Development server and production bundling | MIT |

Transitive build-only dependencies are recorded exactly in `package-lock.json`. Their installed license metadata is checked by `npm run licenses` when that script is present in a consuming fork; this release also received a direct lockfile license audit before publication.

The full license texts for npm packages are included in their package directories after `npm install` and are available from each package's upstream repository.

## Music

| Track | Artists | Provider | Usage information | Local path |
| --- | --- | --- | --- | --- |
| `flowers in my head` | DIECXLD, Prod.94 | NoCopyrightSounds | Non-commercial project use confirmed by the project owner; [track page and required credit](https://ncs.io/flowersinmyhead) | `public/music/DIECXLD, Prod.94 - flowers in my head [NCS Release].mp3` |
| `Give It To Me` | Tisoki, Cesqeaux | NoCopyrightSounds | Non-commercial project use confirmed by the project owner; [track page and required credit](https://ncs.io/giveittome) | `public/music/Tisoki, Cesqeaux - Give It To Me [NCS Release].mp3` |
| `Ignite` | Nat James, 22 Void Beats, VERB | NoCopyrightSounds | Non-commercial project use confirmed by the project owner; [track page and required credit](https://ncs.io/verb-22voidbeats-natjames) | `public/music/Nat James, 22 Void Beats, VERB - Ignite [NCS Release].mp3` |
| `Wonder (ft. Rarin & Bri Tolani)` | Rarin, Bri Tolani, Unknown Brain | NoCopyrightSounds | Non-commercial project use confirmed by the project owner; [track page and required credit](https://ncs.io/Wonder) | `public/music/Rarin, Bri Tolani, Unknown Brain - Wonder (ft. Rarin & Bri Tolani) [NCS Release].mp3` |
| `Mortals x Royalty Mashup` | Egzod, Neoni, Maestro Chives, Warriyo | NoCopyrightSounds | Non-commercial project use confirmed by the project owner; [track page and required credit](https://ncs.io/MortalsxRoyalty) | `public/music/Egzod, Neoni, Maestro Chives, Warriyo - Mortals x Royalty Mashup [NCS Release].mp3` |
| `Carry On` | Anna Yvette, Lost Sky | NoCopyrightSounds | Non-commercial project use confirmed by the project owner; [track page and required credit](https://ncs.io/CarryOn) | `public/music/Anna Yvette, Lost Sky - Carry On [NCS Release].mp3` |
| `Mortals (Hindi)` | Zeus X Crona, Warriyo, Panther | NoCopyrightSounds | Non-commercial project use confirmed by the project owner; [track page and required credit](https://ncs.io/MortalsHindi) | `public/music/Zeus X Crona, Warriyo, Panther - Mortals (Hindi) [NCS Release].mp3` |
| `Vienna (feat. PhiloSofie)` | James Mercy, PhiloSofie | NoCopyrightSounds | Non-commercial project use confirmed by the project owner; [track page and required credit](https://ncs.io/Vienna) | `public/music/James Mercy, PhiloSofie - Vienna (feat. PhiloSofie) [NCS Release].mp3` |

Music provided by NoCopyrightSounds. Free download/stream: https://ncs.io/flowersinmyhead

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
