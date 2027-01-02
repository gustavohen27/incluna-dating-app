export type ApproximateCoordinates = {
  latitude: number;
  longitude: number;
};

/**
 * Validates coordinates and limits external geocoding to two decimal places.
 * Keep this check on the server boundary; callers can bypass the browser UI.
 */
export function approximateCoordinates(
  latitude: number,
  longitude: number,
): ApproximateCoordinates | null {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  return {
    latitude: Math.round(latitude * 100) / 100,
    longitude: Math.round(longitude * 100) / 100,
  };
}
