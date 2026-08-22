import { DEFAULT_VEHICLE_COLOR, isVehicleColor } from './VehicleColors';

export type TimeMode = 'day' | 'night' | 'auto';
export type CloudQuality = 'low' | 'medium' | 'high';

export interface GraphicsSettings {
  vehicleColor: string;
  renderScale: number; drawDistance: number; terrainDistance: number;
  treeNearDistance: number; treeMidDistance: number; treeFarDistance: number; bushDistance: number; grassDistance: number;
  vegetationDensity: number; grassDensity: number; bushDensity: number; treeDensity: number; objectDensity: number;
  shadows: boolean; shadowResolution: 512 | 1024 | 2048 | 4096; shadowDistance: number; shadowSoftness: number;
  vegetationShadows: boolean; headlightShadows: boolean; headlightDistance: number;
  ambientOcclusion: boolean; bloom: boolean; antiAliasing: boolean; sunGlare: number; lensFlare: number;
  clouds: boolean; cloudDensity: number; cloudCoverage: number; cloudOpacity: number; cloudSpeed: number; cloudQuality: CloudQuality;
  timeMode: TimeMode; cycleLengthMinutes: number;
  speedEffectsMaster: number; dynamicFov: number; speedStreaks: number; cameraShake: number; highSpeedCameraLag: number;
  bassReactiveCamera: boolean; bassEffectStrength: number; bassFovEffect: number;
}

export const DEFAULT_GRAPHICS_SETTINGS: Readonly<GraphicsSettings> = {
  vehicleColor: DEFAULT_VEHICLE_COLOR,
  renderScale: 1, drawDistance: 700, terrainDistance: 800,
  treeNearDistance: 95, treeMidDistance: 260, treeFarDistance: 600, bushDistance: 200, grassDistance: 65,
  vegetationDensity: 100, grassDensity: 100, bushDensity: 100, treeDensity: 100, objectDensity: 100,
  shadows: true, shadowResolution: 1024, shadowDistance: 70, shadowSoftness: 2,
  vegetationShadows: true, headlightShadows: false, headlightDistance: 85,
  ambientOcclusion: false, bloom: true, antiAliasing: true, sunGlare: 45, lensFlare: 25,
  clouds: true, cloudDensity: 55, cloudCoverage: 50, cloudOpacity: 60, cloudSpeed: 30, cloudQuality: 'medium',
  timeMode: 'day', cycleLengthMinutes: 20,
  speedEffectsMaster: 55, dynamicFov: 60, speedStreaks: 35, cameraShake: 5, highSpeedCameraLag: 45,
  bassReactiveCamera: false, bassEffectStrength: 35, bassFovEffect: 20
};

const STORAGE_KEY = 'quiet-mile.graphics.v2';

export function loadGraphicsSettings(): GraphicsSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<GraphicsSettings>;
    const settings = { ...DEFAULT_GRAPHICS_SETTINGS, ...parsed };
    settings.vehicleColor = isVehicleColor(parsed.vehicleColor) ? parsed.vehicleColor.toLowerCase() : DEFAULT_VEHICLE_COLOR;
    return settings;
  } catch { return { ...DEFAULT_GRAPHICS_SETTINGS }; }
}

export function saveGraphicsSettings(settings: GraphicsSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function resetGraphicsSettings(): GraphicsSettings {
  const settings = { ...DEFAULT_GRAPHICS_SETTINGS };
  saveGraphicsSettings(settings);
  return settings;
}
