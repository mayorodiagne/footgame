// L'élan du tireur, sur coup franc, sortie de but, penalty et corner : il attend à quelques pas du ballon. Sur coup franc et sortie de
// but, le joueur peut le faire reculer, avancer ou le décaler ; au penalty et au corner, l'élan est toujours le même. Au relâchement il court, prend appui et frappe : le ballon part quand son pied le touche.
import { DT, HALF_L, HALF_W, GOAL_HALF_W, ACT, KICK } from './constants.js';
import { clamp, len } from '../core/math.js';

const RECUL = { goalkick: 5.4, direct: 5.2, freekick: 5.2, penalty: 4.4, corner: 2.4 };      // place de départ (m) : trois à quatre pas ; au corner, deux, avant les panneaux
const COTE = 0.42;               // droitier : il part un peu à gauche de l'axe (rad)
export const PRES = 1.4, LOIN = 7.5, OUVERT = 1.25;      // jusqu'où on le déplace : distance au ballon (m), et angle de chaque côté (rad)
const PAS = 0.32;                // il se replace en marchant (part de sa course)
const POSE = 0.5;                // du bassin au ballon, au moment de frapper (m)
const ARME = { pass: 0.15, lob: 0.2, shoot: 0.2 };       // la jambe part ce temps avant le ballon (s)
const ACTE = { pass: ACT.PASS, lob: ACT.LOB, shoot: ACT.SHOOT };

const DEVANT = 0.6, FILET = GOAL_HALF_W + 0.5;      // il reste devant la ligne du but, ou à côté du filet (m)

export const avecElan = (sp) => sp.type in RECUL;
export const reglable = (sp) => sp.type === 'goalkick' || sp.type === 'freekick';

const TOURNE = [0, 0.15, -0.15, 0.3, -0.3, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1, 1.5, -1.5, 1.9, -1.9], BORD = 2;      // de combien l'élan tourne pour trouver une place (rad) ; jusqu'où il sort du terrain (m)

/** Une place libre : ni dans le but ni dans son filet, et avant les panneaux. Ballon en face du but, il reste devant la ligne. */
function libre(sp, x, z) {
  const ax = Math.abs(x), az = Math.abs(z);
  return (ax <= Math.max(HALF_L - DEVANT, Math.abs(sp.x)) || (Math.abs(sp.z) >= FILET && az >= FILET)) && ax <= HALF_L + BORD && az <= HALF_W + BORD;
}

/** Le tireur attend derrière le ballon, en face de sa cible naturelle : le but, ou l'autre camp. */
export function poserElan(m) {
  const sp = m.sp, p = m.players[sp.taker], d = m.dir(sp.team), gx = d * HALF_L - sp.x, l = len(gx, sp.z) || 1;
  sp.course = 0; sp.choisi = -2; sp.effet = 0;
  if (!avecElan(sp)) return;
  const but = sp.type === 'freekick' && l < 45;
  sp.axeX = but ? gx / l : d; sp.axeZ = but ? -sp.z / l : 0;
  const corner = sp.type === 'corner';      // il vient de derrière la touche, du côté du terrain : le poteau de corner n'est pas sur son chemin
  if (corner) { sp.axeX = d * 0.5; sp.axeZ = -Math.sign(sp.z) * 0.87; }
  sp.recul = RECUL[sp.type === 'freekick' && l < 33 ? 'direct' : sp.type];
  const c = corner ? 1 : Math.cos(COTE), s = corner ? 0 : Math.sin(COTE);
  const x0 = sp.axeX, z0 = sp.axeZ, ici = (R) => libre(sp, sp.x - (sp.axeX * c - sp.axeZ * s) * R, sp.z - (sp.axeX * s + sp.axeZ * c) * R);
  const tourner = (a) => { sp.axeX = x0 * Math.cos(a) - z0 * Math.sin(a); sp.axeZ = x0 * Math.sin(a) + z0 * Math.cos(a); };
  // Tout près d'un but ou des panneaux, son élan tourne juste assez : d'abord pour pouvoir aussi reculer d'un pas, sinon pour partir d'une place libre.
  if (!corner && ![1, 0].some((place) => TOURNE.some((a) => { tourner(a); return ici(sp.recul) && ici(sp.recul + 1.5 * place); }))) tourner(0);
  p.x = sp.placeX = sp.x - (sp.axeX * c - sp.axeZ * s) * sp.recul; p.z = sp.placeZ = sp.z - (sp.axeX * s + sp.axeZ * c) * sp.recul;
  p.ai.tx = p.x; p.ai.tz = p.z; p.facing = Math.atan2(sp.z - p.z, sp.x - p.x);
}

/** Le joueur déplace son tireur : (x, z), direction demandée ; il marche, sans quitter l'arrière du ballon. */
export function reglerElan(p, x, z) { const l = Math.max(1, len(x, z)); p.mx = (x / l) * PAS; p.mz = (z / l) * PAS; }

/** Au plus près de (x, z), derrière le ballon et ni trop près ni trop loin. */
function autour(sp, x, z) {
  x -= sp.x; z -= sp.z; const R = clamp(len(x, z), PRES, LOIN), a = clamp(Math.atan2(-(sp.axeX * z - sp.axeZ * x), -(sp.axeX * x + sp.axeZ * z)), -OUVERT, OUVERT), c = Math.cos(a), s = Math.sin(a);
  return [clamp(sp.x - (sp.axeX * c - sp.axeZ * s) * R, -HALF_L - BORD, HALF_L + BORD), clamp(sp.z - (sp.axeX * s + sp.axeZ * c) * R, -HALF_W - BORD, HALF_W + BORD)];
}

/** Il va où on le pousse ; contre le but, il longe, et s'arrête s'il ne peut pas. */
function borner(sp, p) {
  for (const [x, z] of [autour(sp, p.x, p.z), autour(sp, p.x, sp.placeZ), autour(sp, sp.placeX, p.z)]) if (libre(sp, x, z) && len(x - sp.placeX, z - sp.placeZ) < 0.15) { p.x = sp.placeX = x; p.z = sp.placeZ = z; return; }
  p.x = sp.placeX; p.z = sp.placeZ;
}

/** L'ordre est donné : il part. `cible` : le partenaire montré au joueur, qui ne change plus pendant la course. */
export function lancerElan(m, kind, power, cible) {
  const sp = m.sp, p = m.players[sp.taker], r = len(sp.x - p.x, sp.z - p.z), L = Math.max(0, r - POSE);
  sp.course = DT; sp.duree = 0.3 + L / 5.4; sp.geste = kind; sp.force = power; sp.choisi = cible;
  sp.departX = p.x; sp.departZ = p.z; sp.ux = (sp.x - p.x) / (r || 1); sp.uz = (sp.z - p.z) / (r || 1); sp.long = L;
  // Plus d'élan, un peu plus de force et un peu moins de précision ; trop court, moins de force.
  sp.effet = clamp((r - sp.recul) / 2.8, -1, 1);
  // Au penalty, il court face au but : son corps ne dit pas de quel côté il va tirer.
  const penalty = sp.type === 'penalty'; sp.visX = penalty ? m.dir(sp.team) : sp.aimX; sp.visZ = penalty ? 0 : sp.aimZ;
}

/** Un pas de la course. Rend vrai à l'instant où le pied touche le ballon. */
export function avancerElan(m) {
  const sp = m.sp, p = m.players[sp.taker], t = Math.min(sp.course, sp.duree), u = t / sp.duree, arme = ARME[sp.geste];
  const fait = sp.long * u ** 1.6, v = (sp.long * 1.6 * u ** 0.6) / sp.duree;
  p.x = sp.departX + sp.ux * fait; p.z = sp.departZ + sp.uz * fait; p.vx = sp.ux * v; p.vz = sp.uz * v; p.mx = sp.ux; p.mz = sp.uz;
  // Il court vers le ballon et s'ouvre vers sa cible au dernier appui.
  const vise = Math.atan2(sp.visZ, sp.visX), court = Math.atan2(sp.uz, sp.ux), o = clamp((t - sp.duree + 0.3) / 0.3, 0, 1), e = Math.atan2(Math.sin(vise - court), Math.cos(vise - court));
  p.facing = court + e * o * o * (3 - 2 * o);
  if (p.action !== ACTE[sp.geste] && t >= sp.duree - arme) { m.setAction(p, ACTE[sp.geste], arme + KICK[sp.geste === 'shoot' ? 'shot' : sp.geste].follow, sp.visX, sp.visZ); p.contact = arme; p.actionT = t - sp.duree + arme; }
  if (t >= sp.duree) return true;
  sp.course += DT;
  return false;
}

/** Entre deux ordres : le tireur reste où on l'a mis, tourné vers le ballon et sa cible. */
export function tenirElan(m) {
  const sp = m.sp, p = m.players[sp.taker];
  if (!p.mx && !p.mz) { p.vx = 0; p.vz = 0; return; }
  borner(sp, p);
}
