import {
  BufferGeometry, DoubleSide, FrontSide, Material, Matrix4, Mesh,
  MeshStandardMaterial, Texture, TextureLoader, Vector3
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface VegetationVariant {
  readonly id: string;
  readonly geometry: BufferGeometry;
  readonly material: Material | Material[];
}

export interface TreeLodVariant {
  readonly id: string;
  readonly near: VegetationVariant;
  readonly mid: VegetationVariant;
  readonly far: VegetationVariant;
}

export interface VegetationCatalog {
  readonly trees: readonly TreeLodVariant[];
  readonly shrubs: readonly VegetationVariant[];
  readonly ferns: readonly VegetationVariant[];
  readonly grass: readonly VegetationVariant[];
}

interface LoadedVariantSet {
  variants: Map<string, VegetationVariant>;
  materials: Map<string, Material>;
}

const TREE_ROOT = '/assets/vegetation/trees';
const SHRUB_ROOT = '/assets/vegetation/shrubs';
const FERN_ROOT = '/assets/vegetation/ferns';
const GRASS_ROOT = '/assets/vegetation/grass';

/** Loads every source once and exposes normalized, shared geometry/material variants. */
export class VegetationAssetManager {
  private readonly loader = new GLTFLoader();
  private readonly textureLoader = new TextureLoader();
  private catalogValue?: VegetationCatalog;
  private loading?: Promise<void>;

  get catalog(): VegetationCatalog {
    if (!this.catalogValue) throw new Error('Vegetation assets have not finished loading');
    return this.catalogValue;
  }

  load(): Promise<void> {
    this.loading ??= this.loadCatalog();
    return this.loading;
  }

  getTreeVariant(index: number): TreeLodVariant {
    return this.catalog.trees[index % this.catalog.trees.length];
  }

  getShrubVariant(index: number): VegetationVariant {
    return this.catalog.shrubs[index % this.catalog.shrubs.length];
  }

  getFernVariant(index: number): VegetationVariant {
    return this.catalog.ferns[index % this.catalog.ferns.length];
  }

  getGrassVariant(index: number): VegetationVariant {
    return this.catalog.grass[index % this.catalog.grass.length];
  }

  private async loadCatalog(): Promise<void> {
    const alphaRoot = '/assets/vegetation/alpha';
    const [firAlpha, pineAlpha, shrub02Alpha, shrub03Alpha, shrub04Alpha, fernAlpha, bermudaAlpha, mediumGrassAlpha] = await Promise.all([
      this.loadAlpha(`${alphaRoot}/fir_sapling_twigs_alpha_1k.png`),
      this.loadAlpha(`${alphaRoot}/pine_sapling_small_twig_alpha_1k.png`),
      this.loadAlpha(`${alphaRoot}/shrub_02_alpha_1k.png`),
      this.loadAlpha(`${alphaRoot}/shrub_03_alpha_1k.png`),
      this.loadAlpha(`${alphaRoot}/shrub_04_alpha_1k.png`),
      this.loadAlpha(`${alphaRoot}/fern_02_alpha_1k.png`),
      this.loadAlpha(`${alphaRoot}/grass_bermuda_01_alpha_1k.png`),
      this.loadAlpha(`${alphaRoot}/grass_medium_02_alpha_1k.png`)
    ]);
    const firNear = await this.loadSet(`${TREE_ROOT}/fir_sapling_web.glb`, 'fir', undefined, firAlpha);
    const pineNear = await this.loadSet(`${TREE_ROOT}/pine_sapling_small_web.glb`, 'pine', undefined, pineAlpha);
    const sharedTreeMaterials = new Map([...firNear.materials, ...pineNear.materials]);
    const [firMid, firFar, pineMid, pineFar, shrub02, shrub03, shrub04, ferns, bermuda, mediumGrass] = await Promise.all([
      this.loadSet(`${TREE_ROOT}/fir_sapling_mid.glb`, 'fir', sharedTreeMaterials),
      this.loadSet(`${TREE_ROOT}/fir_sapling_far.glb`, 'fir', sharedTreeMaterials),
      this.loadSet(`${TREE_ROOT}/pine_sapling_small_mid.glb`, 'pine', sharedTreeMaterials),
      this.loadSet(`${TREE_ROOT}/pine_sapling_small_far.glb`, 'pine', sharedTreeMaterials),
      this.loadSet(`${SHRUB_ROOT}/shrub_02_web.glb`, 'shrub02', undefined, shrub02Alpha),
      this.loadSet(`${SHRUB_ROOT}/shrub_03_web.glb`, 'shrub03', undefined, shrub03Alpha),
      this.loadSet(`${SHRUB_ROOT}/shrub_04_web.glb`, 'shrub04', undefined, shrub04Alpha),
      this.loadSet(`${FERN_ROOT}/fern_02_web.glb`, 'fern', undefined, fernAlpha),
      this.loadSet(`${GRASS_ROOT}/grass_bermuda_01_web.glb`, 'bermuda', undefined, bermudaAlpha),
      this.loadSet(`${GRASS_ROOT}/grass_medium_02_web.glb`, 'grassMedium', undefined, mediumGrassAlpha)
    ]);

    const firTrees = this.zipLods(firNear, firMid, firFar);
    const pineTrees = this.zipLods(pineNear, pineMid, pineFar);
    const shrubs = [...shrub02.variants.values()].slice(0, 2)
      .concat([...shrub03.variants.values()].slice(0, 2), [...shrub04.variants.values()].slice(0, 1));
    const grass = this.pickVariants(bermuda, ['medium_a', 'medium_c', 'small_a'])
      .concat(this.pickVariants(mediumGrass, ['_a']).slice(0, 1));

    this.catalogValue = {
      trees: [...firTrees, ...pineTrees].slice(0, 5),
      shrubs,
      ferns: [...ferns.variants.values()].slice(0, 4),
      grass
    };
    if (this.catalogValue.trees.length < 3 || shrubs.length < 3 || this.catalogValue.ferns.length < 2 || grass.length < 2) {
      throw new Error('Vegetation catalog did not contain the required variant count');
    }
  }

  private async loadSet(url: string, prefix: string, materialOverrides?: Map<string, Material>, alphaMap?: Texture): Promise<LoadedVariantSet> {
    const gltf = await this.loader.loadAsync(url);
    const variants = new Map<string, VegetationVariant>();
    const materials = new Map<string, Material>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((object) => {
      if (!(object instanceof Mesh) || !(object.geometry instanceof BufferGeometry)) return;
      const name = object.name || object.geometry.name || `variant_${variants.size}`;
      const material = this.resolveMaterials(object.material, materialOverrides);
      for (const entry of Array.isArray(material) ? material : [material]) {
        this.prepareMaterial(entry, alphaMap);
        materials.set(entry.name, entry);
      }
      variants.set(name, {
        id: `${prefix}:${name}`,
        geometry: this.normalizeGeometry(object),
        material
      });
    });
    if (variants.size === 0) throw new Error(`No mesh variants found in ${url}`);
    return { variants, materials };
  }

  private resolveMaterials(source: Material | Material[], overrides?: Map<string, Material>): Material | Material[] {
    const resolve = (material: Material): Material => overrides?.get(material.name) ?? material;
    return Array.isArray(source) ? source.map(resolve) : resolve(source);
  }

  private prepareMaterial(material: Material, alphaMap?: Texture): void {
    if (!(material instanceof MeshStandardMaterial)) return;
    const foliage = /twig|fern|shrub|grass|leaf/i.test(material.name);
    material.transparent = false;
    material.depthWrite = true;
    material.alphaTest = foliage ? Math.max(material.alphaTest, 0.42) : 0;
    material.alphaMap = foliage ? alphaMap ?? material.alphaMap : null;
    material.side = foliage ? DoubleSide : FrontSide;
    material.roughness = Math.max(0.78, material.roughness);
    for (const texture of this.materialTextures(material)) texture.anisotropy = 2;
    material.needsUpdate = true;
  }

  private materialTextures(material: MeshStandardMaterial): Texture[] {
    return [material.map, material.alphaMap, material.normalMap, material.roughnessMap, material.metalnessMap, material.aoMap]
      .filter((texture): texture is Texture => texture instanceof Texture);
  }

  private async loadAlpha(url: string): Promise<Texture> {
    const texture = await this.textureLoader.loadAsync(url);
    texture.flipY = false;
    texture.name = `CC0 alpha: ${url}`;
    return texture;
  }

  private normalizeGeometry(mesh: Mesh): BufferGeometry {
    const geometry = mesh.geometry.clone();
    const transform = mesh.matrixWorld.clone();
    transform.elements[12] = 0;
    transform.elements[13] = 0;
    transform.elements[14] = 0;
    geometry.applyMatrix4(transform);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (!bounds) throw new Error(`Unable to compute vegetation bounds for ${mesh.name}`);
    const center = bounds.getCenter(new Vector3());
    const height = Math.max(0.001, bounds.max.y - bounds.min.y);
    const normalize = new Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z)
      .premultiply(new Matrix4().makeScale(1 / height, 1 / height, 1 / height));
    geometry.applyMatrix4(normalize);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }

  private zipLods(near: LoadedVariantSet, mid: LoadedVariantSet, far: LoadedVariantSet): TreeLodVariant[] {
    return [...near.variants].flatMap(([name, nearVariant]) => {
      const midVariant = mid.variants.get(name);
      const farVariant = far.variants.get(name);
      return midVariant && farVariant ? [{ id: nearVariant.id, near: nearVariant, mid: midVariant, far: farVariant }] : [];
    });
  }

  private pickVariants(set: LoadedVariantSet, fragments: readonly string[]): VegetationVariant[] {
    const candidates = [...set.variants.entries()];
    return fragments.flatMap((fragment) => {
      const match = candidates.find(([name]) => name.endsWith(fragment) || name.includes(fragment));
      return match ? [match[1]] : [];
    });
  }
}

export const vegetationAssetManager = new VegetationAssetManager();
