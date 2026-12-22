import type { Apartment } from './contentTypes';

export function resolveHomeApartment(apartments: Apartment[], homeId?: string | null): Apartment | null {
  if (!apartments.length) return null;
  return apartments.find((a) => a.id === homeId) ?? apartments[0];
}
