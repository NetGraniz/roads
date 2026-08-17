# Vegetation asset candidate audit

This file records the candidate review completed before any source asset was downloaded. Runtime assets must be copied locally and must not make network requests.

All selected assets come from Poly Haven and are published under CC0. Original URLs and reported source statistics were checked against the official asset pages and the official Poly Haven API.

## Selected source assets

| Asset | Provider / authors | License | Original URL | Downloaded format | Reported original triangles | Original texture resolution | Expected 1K glTF payload |
| --- | --- | --- | --- | --- | ---: | ---: | ---: |
| Fir Sapling | Poly Haven — Rico Cilliers, Rob Tuytel | CC0 | https://polyhaven.com/a/fir_sapling | glTF 2.0 (1K source), converted to GLB | 433K; three variations | up to 8K | 25,423,602 bytes |
| Pine Sapling Small | Poly Haven — Rico Cilliers, Rob Tuytel | CC0 | https://polyhaven.com/a/pine_sapling_small | glTF 2.0 (1K source), converted to GLB | 398K | up to 8K | 21,891,339 bytes |
| Shrub 02 | Poly Haven — Rico Cilliers | CC0 | https://polyhaven.com/a/shrub_02 | glTF 2.0 (1K source), converted to GLB | 52K | up to 4K | 1,966,425 bytes |
| Shrub 03 | Poly Haven — Rico Cilliers | CC0 | https://polyhaven.com/a/shrub_03 | glTF 2.0 (1K source), converted to GLB | 17K | up to 4K | 1,628,793 bytes |
| Shrub 04 | Poly Haven — Rico Cilliers | CC0 | https://polyhaven.com/a/shrub_04 | glTF 2.0 (1K source), converted to GLB | 48K; four branches | up to 4K | 1,907,514 bytes |
| Fern 02 | Poly Haven — Rico Cilliers, Rob Tuytel | CC0 | https://polyhaven.com/a/fern_02 | glTF 2.0 (1K source), converted to GLB | 6K; four clumps | up to 8K | 1,146,361 bytes |
| Grass Bermuda 01 | Poly Haven — Rico Cilliers | CC0 | https://polyhaven.com/a/grass_bermuda_01 | glTF 2.0 (1K source), converted to GLB | 224K | up to 8K | 1,450,530 bytes |
| Grass Medium 02 | Poly Haven — Rico Cilliers | CC0 | https://polyhaven.com/a/grass_medium_02 | glTF 2.0 (1K source), converted to GLB | 1M source scatter | up to 4K | 801,474 bytes |

The two conifer sources are intended to provide multiple reusable mesh variants. Adult and young placement classes use different deterministic scale ranges without duplicating geometry or materials.

## Rejected candidates

| Asset | Reason rejected |
| --- | --- |
| Pine Tree 01 | The 1K glTF payload is about 958 MB and the source is reported at 17M triangles. Not suitable for a browser driving game. |
| Fir Tree 01 | The 1K glTF payload is about 487 MB and the source is reported at 8M triangles. Not suitable for runtime delivery. |
| Fir Sapling Medium | 2M triangles and about 78 MB for the 1K glTF payload; lower-value than the selected multi-variant source. |
| Pine Sapling Medium | Reported at 10M triangles and about 268 MB for the 1K glTF payload. |
| Grass Medium 01 | Reported at 2M triangles; the selected grass assets cover the same visual role at a lower transfer cost. |

## Web preparation policy

- Download only the 1K glTF packages for the selected sources.
- Preserve the original URLs, author names, source statistics, and CC0 status in the repository manifests.
- Convert to local GLB files and remove unused data.
- Use alpha testing for cutout foliage, shared geometry/materials, deterministic instancing, and near/mid/far LOD tiers.
- Do not ship the original 4K/8K source textures.
