export type VehicleSurfaceAudio = 'asphalt' | 'grass' | 'gravel';

export interface VehicleAudioState {
  speedMps: number;
  rpm: number;
  gear: number;
  throttle: number;
  brake: number;
  steering: number;
  longitudinalAcceleration: number;
  longitudinalSlip: number;
  lateralSlip: number;
  suspensionTravel: number;
  listenerSide: number;
  surface: VehicleSurfaceAudio;
}

export interface BackfireEvent {
  intensity: number;
  rpm: number;
  gear: number;
  shiftDirection: -1 | 1;
}
