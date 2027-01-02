// Les gestes d'arrêt du gardien. Le geste vient de la situation ; le ballon part ensuite comme ce geste l'envoie.
// Deux mains : il peut garder le ballon. Une main va plus loin, mais ne garde jamais. De près, il n'a pas le temps de plonger : il se fait grand.
import { ACT, GOAL_H, GOAL_HALF_W, HALF_L } from './constants.js';
import { clamp, len } from '../core/math.js';
import { bonMoment } from './sortie.js';

export const GESTE = Object.freeze({ RIEN: 0, MAINS: 1, PAUMES: 2, BAS: 3, HAUT: 4, HANDBALL: 5, PIED: 6, BLOC: 7, POINGS: 8 });
// Les réglages, mesurés ensemble (mesures/gestes.mjs) : le gardien arrête autant de tirs qu'en version 10.
export const REGLE = {
  jointes: 0.2,                         // deux mains jointes vont moins loin qu'une seule, bras allongé (m)
  net: 0.3,                             // droit sur lui, il a le temps de mettre les mains après (s)
  loin: 2.4,                            // plus loin que cela de son corps, une seule main (m)
  pres: 9, vif: 0.48,                   // handball : tireur à moins de (m), ballon arrivé en moins de (s)
  sorti: 2.2, face: 7,                  // bloc : il est sorti de plus de (m), le tireur est à moins de (m)
  tot: 0.6,                             // pied : ballon arrivé en moins de (s)
  contre: 0.6, sec: 0.7, tend: 0.42,                // handball de plus loin : ballon à moins de (m) de son corps, arrivé en moins de (s)
  ligne: 8, retombe: 0.5,               // et il est à moins de (m) de sa ligne ; part des ballons hauts qui retombent alors devant lui
  mou: 12,                              // tir parti de moins de (m) : une main ne fait que dévier le ballon
  corps: 0.45,                          // tir trop vif pour réagir : son corps n'arrête que ce qui passe à moins de (m)
  lent: 11, place: 11,                  // handball et pied, puis bloc : ballon plus rapide que (m/s)
  sursaut: 0.5,                        // il s'ouvre après cette part de son temps de réaction
  jambe: 0.07, main: 0.07, bras: 0.07, // ce que le geste ajoute à la largeur du corps : bas, à mi-hauteur, haut (m)
  bloc: -0.08,                           // et un genou au sol, de chaque côté : il se fait large, mais plus bas (m)
};
const LUCARNE = 1.3;                    // plus haut, c'est la main du dessus (m)
export const OUVERT = 0.18;             // bras et jambe écartés après (s)
const SUR_LUI = 0.9;                    // handball, pied, bloc : le ballon passe à moins de (m) de lui ; plus loin, il plonge
const A_LA_MAIN = 0.55;                 // gardien dirigé : et à moins de (m), ce que bras et jambes ouverts couvrent vraiment
const BAS_PIED = 0.5;                   // pied : ballon plus bas que (m)
const A_TEMPS = 0.06;                   // ce qu'il lui faut au moins pour s'ouvrir, une fois qu'il a réagi (s)
const ICI = 0.2;                        // il s'ouvre quand le ballon est à ce temps-là de lui (s)
export const MOU = 10;                  // ballon plus lent que (m/s) : il le ramasse, toujours à deux mains
const VOIT = 0.05;                      // il a vu partir le tir (s)
const DISPUTE = 1.5;                    // un adversaire plus près que cela : les poings (m)

// Chacun a ses habitudes : l'un garde les deux mains un peu plus longtemps, l'autre tend le bras plus tôt. Jamais au hasard : c'est lui.
export const style = (k) => ((k.number * 7 + Math.round(k.look.height * 100)) % 21) / 10 - 1;

/** Ce que deux mains jointes peuvent couvrir, quand une main seule irait à `loin` mètres. `pret` : l'appui est venu au bon moment, il y met les deux mains tant qu'elles y vont. */
export const aDeuxMains = (k, loin, pret = false) => Math.min(loin - REGLE.jointes + 0.05 * style(k), pret ? 9 : REGLE.loin + 0.12 * style(k));
export const dUneMain = (y) => (y > LUCARNE ? GESTE.HAUT : GESTE.BAS);

// Le tir vient de partir : d'où, et dans combien de temps il est là.
export function mesurerTir(m, k, p) { const b = m.ball; k.gk.tirD = len(b.x - k.x, b.z - k.z); k.gk.tirT = p.t; k.gk.delai = Math.max(VOIT, k.gk.react * REGLE.sursaut); }

// Trop près pour plonger : lequel de ces gestes, ou 0. `p` : où et quand le ballon passe à sa hauteur ; `tirD`, `tirT` : d'où le tir est parti, et le temps qu'il lui laissait.
function choisir(m, k, t, p, tirD, tirT) {
  const adz = Math.abs(p.z - k.z), sorti = HALF_L + k.x * m.dir(t);
  if (k.action !== ACT.NONE || !m.shot.active || m.shot.team === t || m.ball.speed() < REGLE.place || p.t <= 0.01 || adz > SUR_LUI || p.y > 2.15) return 0;
  if (sorti > REGLE.sorti && tirD < REGLE.face && p.y < 1) return GESTE.BLOC;       // face à face : il fait barrage, même sur lui
  if (m.ball.speed() < REGLE.lent) return 0;
  if (adz < 0.28 && p.y > 0.5 && p.y < 1.75 && tirT > REGLE.net) return 0;             // droit sur lui, et il le voit venir : ses deux mains
  const bas = p.y < BAS_PIED && adz > 0.25;
  // De plus loin aussi, si le tir est vif et passe tout près de lui.
  if ((tirD < REGLE.pres && tirT < REGLE.vif) || (adz < REGLE.contre && tirT < REGLE.sec)) return bas && adz > REGLE.tend + 0.1 * style(k) ? GESTE.PIED : GESTE.HANDBALL;      // en bas et un peu plus loin, il n'a plus que le pied
  return bas && (tirT < REGLE.tot || k.gk.surpris === 'contre-pied') ? GESTE.PIED : 0;
}
/** Handball, pied ou bloc. Rend vrai s'il fait ce geste, ou s'il l'attend. */
export function reflexe(m, k, t, p) {
  // À côté du but, il laisse filer. Trop vite pour lui : il n'a que son corps, il se fait grand si le ballon vient dessus ; sinon il réagit comme il peut (keeper.js).
  const dehors = Math.abs(p.ligneZ) > GOAL_HALF_W + 0.25 || p.ligneY > GOAL_H + 0.2, vite = k.gk.tirT - k.gk.delai <= A_TEMPS;
  const geste = dehors || bonMoment(m, k) || (vite && Math.abs(p.z - k.z) > REGLE.corps) ? 0 : choisir(m, k, t, p, k.gk.tirD, k.gk.tirT);
  if (!geste) { if (k.gk.geste >= GESTE.HANDBALL && k.action === ACT.NONE) k.gk.geste = 0; return false; }
  k.mx = 0; k.mz = 0; k.gk.geste = geste;      // choisi tout de suite : à l'image, le corps ne part pas dans l'autre sens
  if (p.t <= ICI && (vite || m.time - k.gk.vu >= k.gk.delai)) parer(m, k, geste, p.z >= k.z ? 1 : -1, p.y);
  return true;
}

/** Gardien dirigé : l'enfant a choisi le côté et le moment, le jeu choisit le geste. Faux : trop loin, il plonge. */
export function aLaMain(m, k, cote, p) {
  const q = m.shot.by >= 0 ? m.players[m.shot.by] : null, geste = q && p.t <= ICI + 0.05 ? choisir(m, k, k.team, p, len(q.x - k.x, q.z - k.z), m.shot.t + p.t) : 0;
  // Ce geste ne va pas plus loin que ses bras ouverts : au-delà, il plonge, comme l'enfant l'a demandé.
  if (!geste || Math.abs(p.z - k.z) > A_LA_MAIN) return false;
  parer(m, k, geste, cote, p.y);
  return true;
}

export function parer(m, k, geste, cote, y) {
  m.setAction(k, ACT.PARADE, geste === GESTE.BLOC ? 0.7 : 0.55, 0, cote);
  k.vx = 0; k.vz = 0; k.gk.geste = geste; k.gk.diveSide = cote; k.gk.diveY = clamp(y, 0.1, 2.2); k.facing = m.dir(k.team) > 0 ? 0 : Math.PI;
}

/** Debout, bras ou jambe écartés : ce qu'il couvre de côté, à cette hauteur (m). */
export function couvre(k, u, y) {
  const o = clamp(k.actionT / OUVERT, 0, 1), g = k.gk.geste;
  if (g === GESTE.PIED) return u > 0 && y < 0.6 ? 0.52 + REGLE.jambe * o : 0.52;
  if (g === GESTE.BLOC) return y < 0.65 ? 0.52 + REGLE.bloc * o : y < 1.25 ? 0.52 + REGLE.bloc * 0.6 * o : 0.45;
  return u < 0 ? 0.52 : 0.52 + (y < 0.6 ? REGLE.jambe : y < 1.5 ? REGLE.main : REGLE.bras) * o;
}

/** Un adversaire saute avec lui : il frappe des poings, il n'essaie pas de garder. */
export function dispute(m, k) {
  for (let i = (1 - k.team) * 11 + 1; i < (1 - k.team) * 11 + 11; i++) { const o = m.players[i]; if (!o.sentOff && len(o.x - k.x, o.z - k.z) < DISPUTE) return true; }
  return false;
}

/** Le ballon part comme ce geste l'envoie. Faux : ce n'est pas à ce geste d'en décider (deux mains, voir keeper.js). */
export function renvoyer(m, k, t, speed) {
  const b = m.ball, d0 = m.dir(t), g = k.gk.geste, depth = Math.abs(b.x + d0 * HALF_L), r = m.rng, s = Math.abs(b.z) > 0.6 ? Math.sign(b.z) : b.z - k.z >= 0 ? 1 : -1, cote = b.z - k.z >= 0 ? 1 : -1;
  // Passer derrière le poteau : la vitesse de côté qu'il faut avant la ligne.
  const sortie = (v) => (GOAL_HALF_W + 0.7 - s * b.z) / Math.max(0.05, depth / v);
  // Tir de près, gardien resté sur sa ligne : il n'a pas le temps d'orienter sa main, le ballon part de côté mais mollement, et le tireur peut y revenir.
  // Sorti fermer l'angle, il dévie franchement.
  const mou = k.gk.tirD < REGLE.mou && HALF_L + k.x * d0 < REGLE.ligne && m.time - k.gk.parti > 2;
  if (g === GESTE.HAUT && mou && r.chance(REGLE.retombe)) {      // de près, il ne fait que la ralentir : elle retombe sur le côté
    b.vx = d0 * r.range(2, 5); b.vz = s * r.range(2, 4.5); b.vy = r.range(1, 3);
  } else if (g === GESTE.HAUT) {
    const v = clamp(speed * 0.3, 4.5, 7), temps = depth / v, monte = (GOAL_H + 0.4 - b.y) / Math.max(0.05, temps) + 4.9 * temps;
    if (depth > 0.3 && monte < 9 && s * b.z < GOAL_HALF_W + 0.2) { b.vx = -d0 * v; b.vy = Math.max(monte, 2.5); b.vz = s * r.range(0.8, 2.6); }      // la claquette, par-dessus la barre
    else { b.vx = -d0 * 3.5; b.vz = s * clamp(sortie(3.5) * 1.15, 7, 20); b.vy = r.range(2.5, 4.5); }
  } else if (g === GESTE.BAS) {
    const il = sortie(3.2);
    if (mou) { b.vx = d0 * r.range(2.5, 6); b.vz = cote * r.range(2, 4.5); b.vy = r.range(0.5, 2.2); }
    else if (il < 13 && s === cote) { b.vx = -d0 * 3.2; b.vz = s * Math.max(il * 1.15, 6.5); b.vy = r.range(0.8, 2.4); }                                 // derrière le poteau
    else { b.vx = d0 * r.range(1.5, 4); b.vz = cote * r.range(7.5, 10.5); b.vy = r.range(0.8, 2.6); }                                              // vers l'aile
  } else if (g === GESTE.POINGS) {
    b.vx = d0 * r.range(8.5, 11.5); b.vz = (Math.abs(b.vz) > 2 ? Math.sign(b.vz) : s) * r.range(3.5, 7); b.vy = r.range(4.5, 6.5);
  } else if (g === GESTE.HANDBALL || g === GESTE.PIED || g === GESTE.BLOC) {
    // Un contre : le ballon repart vite, de côté s'il a touché le bout du geste, devant s'il a touché le corps.
    const v = 5 + speed * 0.3, u = clamp(Math.abs(b.z - k.z) / 0.8, 0.25, 1);
    // Tir de loin : il amortit parfois le ballon, qui tombe devant lui, et il le ramasse.
    if (k.gk.tirD > REGLE.pres && r.chance(0.25)) { b.vx = d0 * r.range(0.9, 1.7); b.vz = cote * r.range(0.1, 0.8); b.vy = r.range(-0.5, 1); }
    else { b.vx = d0 * v * (1.05 - 0.65 * u); b.vz = cote * v * (0.25 + 0.7 * u); b.vy = g === GESTE.HANDBALL ? r.range(1.5, 5) : r.range(0.5, 3); }
  } else return false;
  b.curl = 0; b.dip = 0; b.x += d0 * 0.1; m.shot.active = false;
  return true;
}
