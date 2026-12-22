export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export const NEPAL_DEFAULT_CENTER: GeoCoordinates = {
  lat: 28.3949,
  lng: 84.124,
};

export const NEPAL_DEFAULT_ZOOM = 7;

export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Computes great-circle distance in kilometers between two coordinates using the Haversine formula.
 */
export function calculateDistanceKm(from: GeoCoordinates, to: GeoCoordinates): number {
  const earthRadiusKm = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.sin(dLng / 2) * Math.sin(dLng / 2) * Math.cos(lat1) * Math.cos(lat2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '—';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

/**
 * Builds a safe external Google Maps directions URL using coordinates or address text.
 * Used strictly for non-emergency facility directions.
 */
export function buildDirectionsUrl(params: {
  latitude: number | null;
  longitude: number | null;
  name: string;
  address?: string | null;
  municipality?: string | null;
  countryCode?: string;
}): string {
  if (isValidCoordinate(params.latitude, params.longitude)) {
    const dest = `${params.latitude},${params.longitude}`;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
  }
  const query = [params.name, params.address, params.municipality, params.countryCode]
    .filter(Boolean)
    .join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
