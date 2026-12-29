const AU = 1.496e11, LIGHT_YEAR = 9.461e15, LIGHT = 1.0793e9;

/** Three digits at most, in the unit a person would use for it. */
export function formatAltitude(m: number): string {
  const short = (v: number) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1));
  if (m >= LIGHT_YEAR * 0.1) return `${short(m / LIGHT_YEAR)} ly`;
  if (m >= AU * 0.5) return `${short(m / AU)} AU`;
  if (m >= 1e9) return `${short(m / 1e9)}M km`;
  if (m >= 8500) return `${Math.round(m / 1000).toLocaleString('en-US')} km`;
  if (m >= 1800) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m)} m`;
}

export function formatSpeed(kmh: number): string {
  if (kmh >= LIGHT * 0.1) return `${(kmh / LIGHT).toFixed(1)}× light`;
  if (kmh >= 1e6) return `${(kmh / 1e6).toFixed(1)}M km/h`;
  return `${Math.round(kmh).toLocaleString('en-US')} km/h`;
}
