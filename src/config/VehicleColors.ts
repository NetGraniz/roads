export interface VehicleColorOption {
  readonly name: string;
  readonly value: string;
}

export const VEHICLE_COLORS: readonly VehicleColorOption[] = [
  { name: 'Black', value: '#101315' },
  { name: 'Graphite', value: '#343a3d' },
  { name: 'Silver', value: '#a5aaad' },
  { name: 'White', value: '#d7d6d0' },
  { name: 'Dark Red', value: '#8e1f17' },
  { name: 'Classic Red', value: '#b52a20' },
  { name: 'Burgundy', value: '#5d1720' },
  { name: 'Orange', value: '#b8511e' },
  { name: 'Yellow', value: '#c3a52f' },
  { name: 'British Green', value: '#193f2f' },
  { name: 'Dark Green', value: '#173027' },
  { name: 'Teal', value: '#1d5a5b' },
  { name: 'Dark Blue', value: '#172b49' },
  { name: 'Classic Blue', value: '#245486' },
  { name: 'Purple', value: '#4b315f' },
  { name: 'Bronze / Copper', value: '#8a5639' }
];

export const DEFAULT_VEHICLE_COLOR = '#8e1f17';

export function isVehicleColor(value: unknown): value is string {
  return typeof value === 'string' && VEHICLE_COLORS.some((option) => option.value === value.toLowerCase());
}
