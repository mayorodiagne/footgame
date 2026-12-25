export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const len = (x, z) => Math.sqrt(x * x + z * z);
export const dist = (ax, az, bx, bz) => len(ax - bx, az - bz);
export function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export const smooth = (t) => t * t * (3 - 2 * t);

// Distance d'un point à un segment (dans le plan du terrain). Renvoie la distance ;
// `segT` contient la position relative du point le plus proche.
export let segT = 0;
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = clamp(t, 0, 1);
  segT = t;
  return len(px - ax - dx * t, pz - az - dz * t);
}
