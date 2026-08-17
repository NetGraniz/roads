# Vegetation asset licenses and optimization record

All assets in this directory are stored locally, are used without network requests, and originate from Poly Haven under CC0 1.0 Universal. See https://polyhaven.com/license and https://creativecommons.org/publicdomain/zero/1.0/.

The downloaded source packages were the official 1K glTF variants. They were deduplicated, welded, pruned, quantized, simplified where appropriate, and packed as GLB with glTF Transform CLI 4.4.2 (MIT). Original 4K/8K texture packages are not included. Embedded runtime textures are 1024×1024 JPEGs. The official 1K alpha PNG for each source is stored in `alpha/` and shared by all instances and LODs from that source.

| Asset | Author / provider | License | Original URL | Original triangles | Source texture maximum | Downloaded 1K glTF bytes | Local optimized paths |
| --- | --- | --- | --- | ---: | ---: | ---: | --- |
| Fir Sapling | Rico Cilliers, Rob Tuytel / Poly Haven | CC0 | https://polyhaven.com/a/fir_sapling | 433,021 measured | 8K | 25,423,602 | `trees/fir_sapling_web.glb` (25,401 tris), `trees/fir_sapling_mid.glb` (11,193 tris), `trees/fir_sapling_far.glb` (4,429 tris) |
| Pine Sapling Small | Rico Cilliers, Rob Tuytel / Poly Haven | CC0 | https://polyhaven.com/a/pine_sapling_small | 398,144 measured | 8K | 21,891,339 | `trees/pine_sapling_small_web.glb` (23,159 tris), `trees/pine_sapling_small_mid.glb` (10,397 tris), `trees/pine_sapling_small_far.glb` (4,138 tris) |
| Shrub 02 | Rico Cilliers / Poly Haven | CC0 | https://polyhaven.com/a/shrub_02 | 27,254 measured in downloaded glTF; source page reports 52K | 4K | 1,966,425 | `shrubs/shrub_02_web.glb` |
| Shrub 03 | Rico Cilliers / Poly Haven | CC0 | https://polyhaven.com/a/shrub_03 | 8,287 measured in downloaded glTF; source page reports 17K | 4K | 1,628,793 | `shrubs/shrub_03_web.glb` |
| Shrub 04 | Rico Cilliers / Poly Haven | CC0 | https://polyhaven.com/a/shrub_04 | 27,327 measured in downloaded glTF; source page reports 48K | 4K | 1,907,514 | `shrubs/shrub_04_web.glb` |
| Fern 02 | Rico Cilliers, Rob Tuytel / Poly Haven | CC0 | https://polyhaven.com/a/fern_02 | 6,232 measured | 8K | 1,146,361 | `ferns/fern_02_web.glb` |
| Grass Bermuda 01 | Rico Cilliers / Poly Haven | CC0 | https://polyhaven.com/a/grass_bermuda_01 | 941 measured in downloaded glTF; source page reports 224K scatter | 8K | 1,450,530 | `grass/grass_bermuda_01_web.glb` |
| Grass Medium 02 | Rico Cilliers / Poly Haven | CC0 | https://polyhaven.com/a/grass_medium_02 | 7,842 measured in downloaded glTF; source page reports 1M scatter | 4K | 801,474 | `grass/grass_medium_02_web.glb` |

## Aggregate size

- Downloaded selected 1K glTF packages: 56,216,038 bytes; official source alpha PNGs add 766,064 bytes (56,982,102 bytes total input).
- Runtime GLB files including tree LOD tiers: 36,359,884 bytes.
- Runtime alpha maps: 766,064 bytes; total runtime vegetation payload: 37,125,948 bytes.
- The NEAR tree geometry was reduced from 831,165 source triangles to 48,560 triangles across both source collections.
- MID tree geometry totals 21,590 triangles; FAR tree geometry totals 8,567 triangles.

CC0 waives copyright and related rights to the extent permitted by law. No Editorial Only, Non-Commercial, CC BY-NC, extracted-game, or unclear-license assets are included.
