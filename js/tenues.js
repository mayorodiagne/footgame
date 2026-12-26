// Qui porte quoi. L'équipe qui reçoit garde son maillot ; l'autre met sa tenue extérieure si le sien y ressemble trop.
// L'arbitre est en noir, sauf quand une équipe ou un gardien l'est aussi.
import { ARBITRES } from './sim/teams.js';

export const SEUIL = 38;               // écart au-dessous duquel deux tenues se confondent de loin (0 : identiques, 100 : noir et blanc)
const exterieures = new WeakMap();

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
// Couleur ressentie (CIE Lab) : deux couleurs éloignées ici ne se confondent pas à l'œil.
function lab(hexa) {
  const r = lin((hexa >> 16) & 255), g = lin((hexa >> 8) & 255), b = lin(hexa & 255);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Écart entre deux couleurs, telles que l'œil les voit. */
export const ecart = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

const teintes = (k) => (k.rayures === undefined ? [k.shirt] : [k.shirt, k.rayures]);

/** Écart entre deux maillots ; rayés, c'est leur couleur la plus proche qui compte. */
export const ecartMaillots = (a, b) => Math.min(...teintes(a).flatMap((x) => teintes(b).map((y) => ecart(x, y))));

/** Écart entre deux tenues : le maillot surtout, un peu le short. */
export const ecartTenues = (a, b) => 0.75 * ecartMaillots(a, b) + 0.25 * ecart(a.shorts, b.shorts);

function enExterieur(e) {
  if (!exterieures.has(e)) exterieures.set(e, { ...e, ...e.exterieur, corps: 'corps_ext' });
  return exterieures.get(e);
}

/** Les deux équipes d'une affiche, celle qui reçoit d'abord, dans la tenue qu'elles porteront. */
export function habiller([a, b]) {
  if (!b.exterieur || ecartTenues(a.kit, b.kit) >= SEUIL) return [a, b];
  const autre = enExterieur(b);
  return [a, ecartTenues(a.kit, autre.kit) > ecartTenues(a.kit, b.kit) ? autre : b];
}

/** La tenue de l'arbitre : la première qui ne ressemble à personne sur le terrain, sinon la plus différente. */
export function tenueArbitre(equipes) {
  const loin = (t) => Math.min(...equipes.flatMap((e) => [e.kit, e.gkKit]).map((k) => ecartMaillots(t.kit, k)));
  return ARBITRES.find((t) => loin(t) >= SEUIL) ?? [...ARBITRES].sort((x, y) => loin(y) - loin(x))[0];
}
