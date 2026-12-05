export function formatLocationDistance(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return "";
  if (distanceKm <= 5) return "Até 5 km";
  if (distanceKm <= 10) return "5–10 km";
  if (distanceKm <= 25) return "10–25 km";
  if (distanceKm <= 50) return "25–50 km";
  if (distanceKm <= 100) return "50–100 km";
  return "100+ km";
}
