export interface GamepadSettings {
  enabled: boolean;
  steeringDeadzone: number;
  cameraDeadzone: number;
  vibration: boolean;
  controlHints: boolean;
}

export const DEFAULT_GAMEPAD_SETTINGS: Readonly<GamepadSettings> = {
  enabled: true,
  steeringDeadzone: .12,
  cameraDeadzone: .15,
  vibration: true,
  controlHints: true
};

const STORAGE_KEY = 'quiet-mile.gamepad.v1';

export function loadGamepadSettings(): GamepadSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<GamepadSettings>;
    return { ...DEFAULT_GAMEPAD_SETTINGS, ...stored };
  } catch { return { ...DEFAULT_GAMEPAD_SETTINGS }; }
}

export function saveGamepadSettings(settings: GamepadSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function resetGamepadSettings(): GamepadSettings {
  const settings = { ...DEFAULT_GAMEPAD_SETTINGS };
  saveGamepadSettings(settings);
  return settings;
}
