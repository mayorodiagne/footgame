// Ce que le gardien fait hors de sa ligne et avec ses mains : sorties, ballons aériens, prises, relances.
// Mêmes règles pour l'ordinateur et pour le joueur ; la touche Geste (en défense) ajoute la maîtrise :
//   tenue          il avance ; attaquant seul ou ballon à sa portée, il va au bout ; relâchée, il revient
//   appui bref     au moment où le ballon arrive, il le capte au lieu de le repousser
import { DT, HALF_L, HALF_W, BOX_DEPTH, BOX_HALF_W, ACT } from './constants.js';
import { clamp, len, lerp } from '../core/math.js';
import { PRED_N, PRED_DT } from './match.js';
import { doTackle, doPass, doLob, startKick, choosePassTarget } from './actions.js';
import { inOwnBox } from './keeper.js';
import { rejoindre } from './conduite.js';
import { GESTE } from './parades.js';

export const SORT = 0.13;           // appui plus long : il sort (s)
export const MOMENT = 0.32;         // appui bref : au plus tôt ce temps avant le contact (s)
const HAUT = 2.62;                  // ballon pris bras tendus, en sautant (m)
const LOIN = 26;                    // il ne s'éloigne pas davantage de sa ligne (m)
const REPLI = 0.25;        // se retourner avant de courir vers son but (s)
const AVANCE = 6.5, PRES = 20;      // attaquant à plus de PRES + 4 m du but : il ne va pas plus loin qu'AVANCE (m)
const RETARD = 1 - Math.exp(-DT / 0.12);
export const ARRET = 3.2;
const APPUIS = 0.84;    // plus loin que ça (m), il a le temps de s'arrêter ; son freinage, par pas
const DETENTE = 0.32;               // le saut commence ce temps avant la prise (s)

export function creerMains() {
  return { react: 0, threat: false, holdT: 0, diveVX: 0, diveVZ: 0, diveY: 0, diveSide: 0, feet: false, err: 0, lecture: 0,
    appui: -9, bon: false, bien: false, cote: 0, sort: 0, parti: -9, fige: -9, prend: 0, vise: false, viseX: 0, viseZ: 0, piedsT: 0, vu: 0, dz: 0, manque: 0, battu: -9, surpris: '', croit: 0, pied: -1, sursaut: -9, geste: 0, tirD: 99, tirT: 9, delai: 0 };
}

// La touche du joueur : front de l'appui, puis maintien.
export function commanderGardien(m, seat, input, presse) {
  const k = m.keeperOf(seat.team), gk = k.gk;
  if (presse) {
    gk.bon = m.time - gk.appui > 0.5;      // marteler la touche ne donne rien
    gk.appui = m.time; seat.geste = 0;
    gk.cote = Math.abs(input.z) > 0.3 ? Math.sign(input.z) : 0;
  }
  if (!input.skill || seat.geste < 0) { seat.geste = -1; return; }
  seat.geste += DT;
  if (seat.geste > SORT) gk.sort = 0.05;
}

export function freiner(k) { k.vx *= APPUIS; k.vz *= APPUIS; }

export function bonMoment(m, k) {
  const a = m.time - k.gk.appui;
  return k.gk.bon && a >= 0 && a <= MOMENT;
}

// Chance de garder le ballon dans les mains. `ecart` : 0 sur lui, 1 au bout du plongeon.
export function chancePrise(m, k, speed, ecart, y, plonge, tir, lance = false) {
  let p = 0.97 - Math.max(0, speed - 17.5) * 0.075 - ecart * (plonge ? 0.42 : 0.12) + (k.attrs.keep - 82) * 0.01;
  const lucarne = plonge && y > 1.6 && ecart > 0.4;
  if (lucarne) p -= 0.22;
  if (speed < 9 && !plonge) p = 0.99;
  else if (!tir) {
    // Ballon aérien disputé.
    for (let i = (1 - k.team) * 11 + 1; i < (1 - k.team) * 11 + 11; i++) {
      const o = m.players[i];
      if (!o.sentOff && len(o.x - k.x, o.z - k.z) < 1.3) { p -= 0.22; break; }
    }
  }
  if (lance && tir) p -= 0.4;                 // en pleine course il fait barrage, il ne capte pas
  if (bonMoment(m, k)) p += 0.34 * clamp((33 - speed) / 7, 0, 1) * (lucarne ? 0.6 : 1);
  return clamp(p, 0.03, 0.99);
}

function aller(k, x, z, sprint, urgence = 1) {
  const dx = x - k.x, dz = z - k.z, d = len(dx, dz);
  if (d < 0.18) { k.mx = 0; k.mz = 0; return; }
  const s = clamp(d / 1.2, 0.25, 1) * urgence;
  k.mx = (dx / d) * s; k.mz = (dz / d) * s; k.sprint = sprint;
}

// Où et quand il peut prendre le ballon : résultat dans rv.
const rv = { t: 9, x: 0, y: 0, z: 0 };
function rendezVous(m, k, t0) {
  const pr = m.pred, sp = m.maxSpeed(k, true) * 0.92, d0 = m.dir(k.team);
  rv.t = 9;
  for (let i = 0; i < PRED_N; i++) {
    const t = i * PRED_DT, x = pr[i * 3], y = pr[i * 3 + 1], z = pr[i * 3 + 2];
    if (-x * d0 > HALF_L - 0.2) break;
    if (y > HAUT) continue;
    if (len(x - k.x, z - k.z) <= sp * Math.max(0, t - t0) + 0.55) { rv.t = t; rv.x = x; rv.y = y; rv.z = z; return rv; }
  }
  return rv;
}

function leurTemps(m, t) {
  const b = m.ball;
  let mini = 99;
  for (let i = (1 - t) * 11 + 1; i < (1 - t) * 11 + 11; i++) {
    const o = m.players[i];
    if (o.sentOff || o.action === ACT.FALL || len(o.x - b.x, o.z - b.z) > 34) continue;
    mini = Math.min(mini, m.timeToBall(o), teteDe(m, o));
  }
  return mini;
}

// Un adversaire peut aussi y aller de la tête, plus tôt que du pied.
function teteDe(m, o) {
  const pr = m.pred, sp = m.maxSpeed(o, true) * 0.92;
  for (let i = 0; i < PRED_N; i++) {
    const y = pr[i * 3 + 1];
    if (y > 2.45 || y < 1.1) continue;
    if (len(pr[i * 3] - o.x - o.vx * 0.1, pr[i * 3 + 2] - o.z - o.vz * 0.1) <= sp * Math.max(0, i * PRED_DT - 0.1) + 0.85) return i * PRED_DT;
  }
  return 99;
}

// Il saute, mains hautes, pour que ses gants soient au ballon au bon instant.
export function sauter(m, k, dans, haut, ou) {
  const b = m.ball, x = b.x - k.x, z = b.z - k.z, l = len(x, z) || 1;
  m.setAction(k, ACT.CLAIM, dans + 0.42, x / l, z / l);
  k.contact = dans; k.actionY = clamp(haut - 2.0, 0, 0.62);
  k.gk.viseX = ou.x; k.gk.viseZ = ou.z;
  k.facing = Math.atan2(z, x);
}

// Son élan l'emmène au point de rencontre ; ensuite il retombe sur place.
export function enLAir(k) {
  if (k.actionT < k.contact) aller(k, k.gk.viseX, k.gk.viseZ, true); else { k.mx = 0; k.mz = 0; }
}

function versLePoint(m, k) {
  k.gk.prend = 0.12;                  // « j'ai ! » : ses défenseurs s'effacent
  aller(k, rv.x, rv.z, true);
  // Il arrive en même temps que le ballon, pas avant : sinon il l'attend au point de chute.
  if (rv.y > 1.75 && rv.t <= DETENTE) sauter(m, k, Math.max(0.06, rv.t), rv.y, rv);
}

// Il se couche dans les pieds de l'attaquant ; s'il manque le ballon, le but est ouvert.
export function seCoucher(m, k) {
  const b = m.ball, d = len(b.x - k.x, b.z - k.z) || 1, nx = (b.x + b.vx * 0.08 - k.x) / d, nz = (b.z + b.vz * 0.08 - k.z) / d;
  m.setAction(k, ACT.DIVE, 0.75, nx, nz);
  k.vx = nx * 5.6; k.vz = nz * 5.6;
  k.gk.diveSide = nz >= 0 ? 1 : -1; k.gk.diveY = 0.3; k.gk.geste = GESTE.MAINS;      // à deux mains, quel qu'ait été son geste d'avant
  k.tackleCd = 1.2;
}

// Sortie demandée par le joueur : jusqu'au ballon, où qu'il soit près de la surface.
export function sortir(m, k, t) {
  const b = m.ball, d0 = m.dir(t), gx = -d0 * HALF_L, o = m.owner >= 0 ? m.players[m.owner] : null;
  const dk = len(b.x - k.x, b.z - k.z), dedans = inOwnBox(m, t, b.x, b.z);
  // L'attaquant arme : il s'arrête sur ses appuis, prêt à plonger. De tout près, il est trop tard : il se jette.
  if (o && o.team !== t && dk > ARRET && arme(o)) {
    k.gk.fige = m.time; k.gk.vise = false; k.mx = 0; k.mz = 0;
    freiner(k);
    return;
  }
  if (dk > PORTEE && !(o ? seulDevant(m, k, t, o) : ballonPourLui(m, k, t))) { avancer(m, k, t); return; }
  k.gk.parti = m.time;
  if (o && o.team !== t) {
    if (dk < 2.1 && k.tackleCd <= 0) {
      if (dedans) { seCoucher(m, k); return; }
      if (dk < 1.5) { doTackle(m, k, false); return; }
    }
    const a = clamp(dk / 9, 0, 0.4), g = k.gk;
    // Sur la ligne entre le ballon et le but : il ferme l'angle en avançant. Il lit la course du porteur
    // avec un temps de retard : un crochet au dernier moment le prend à contre-pied.
    // Attaquant encore loin : il n'avance que de quelques mètres, sinon un ballon piqué suffit.
    const D = len(b.x - gx, b.z), avance = lerp(LOIN, AVANCE, clamp((D - PRES) / 4, 0, 1)), f = Math.max(0.08, 1 - avance / D);
    const x = lerp(b.x + o.vx * a, gx, f), z = lerp(b.z + o.vz * a, 0, f);
    if (!g.vise) { g.vise = true; g.viseX = x; g.viseZ = z; }
    g.viseX += (x - g.viseX) * RETARD; g.viseZ += (z - g.viseZ) * RETARD;
    aller(k, borne(g.viseX, d0), g.viseZ, true);
    return;
  }
  rendezVous(m, k, 0);
  if (rv.t < 9) { const x = borne(rv.x, d0); if (x === rv.x) versLePoint(m, k); else aller(k, x, rv.z, true); }
  else aller(k, borne(b.x + b.vx * 0.5, d0), clamp(b.z + b.vz * 0.5, -HALF_W, HALF_W), true);
}
// Aller au bout ne vaut que si l'attaquant est seul : ni défenseur entre le ballon et le but, ni partenaire démarqué à servir.
const PORTEE = 3.2, COULOIR = 5, LIBRE = 3, ZONE = 22;
function seulDevant(m, k, t, o) {
  const d0 = m.dir(t), b = m.ball, gx = -d0 * HALF_L, D = len(b.x - gx, b.z) || 1, ux = (gx - b.x) / D, uz = -b.z / D;
  for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
    const q = m.players[i], rx = q.x - b.x, rz = q.z - b.z, s = rx * ux + rz * uz;
    if (!q.sentOff && q.action !== ACT.FALL && s > 0.8 && s < D && Math.abs(rx * uz - rz * ux) < COULOIR) return false;
  }
  for (let i = (1 - t) * 11 + 1; i < (1 - t) * 11 + 11; i++) {
    const q = m.players[i];
    if (q === o || q.sentOff || len(q.x - gx, q.z) > ZONE || len(q.x - b.x, q.z - b.z) < 4) continue;
    let libre = true;
    for (let j = t * 11 + 1; j < t * 11 + 11 && libre; j++) { const r = m.players[j]; if (!r.sentOff && len(r.x - q.x, r.z - q.z) < LIBRE) libre = false; }
    if (libre) return false;
  }
  return true;
}

// Ballon libre ou passe : il y va s'il y est avant l'adversaire.
function ballonPourLui(m, k, t) {
  rendezVous(m, k, 0);
  return rv.t < 9 && rv.t <= leurTemps(m, t) + 0.1;
}

// Position prudente : quelques pas devant sa ligne, sur l'angle, prêt à plonger ou à finir sa sortie.
function avancer(m, k, t) {
  const b = m.ball, gx = -m.dir(t) * HALF_L, D = len(b.x - gx, b.z) || 1, a = clamp(D * 0.16, 1.2, 4.6);
  k.gk.vise = false;
  aller(k, gx + ((b.x - gx) / D) * a, (b.z / D) * a, len(gx - k.x, k.z) > a + 3);
}
const arme = (o) => o.prep === 2 || (!!o.plan && (o.plan.action === ACT.SHOOT || o.plan.action === ACT.VOLLEY || o.plan.action === ACT.HEADER));
const borne = (x, d0) => -d0 * Math.max(-x * d0, HALF_L - LOIN);

// Lobé : il se retourne et court là où le ballon redescend, sinon vers sa ligne. Faux si c'est sans espoir de l'attraper en courant.
export function revenir(m, k, t) {
  const d0 = m.dir(t);
  rendezVous(m, k, REPLI);
  if (rv.t < 9) { versLePoint(m, k); return true; }
  const pr = m.pred;
  for (let i = 0; i < PRED_N; i++) if (-pr[i * 3] * d0 > HALF_L - 0.8) { aller(k, pr[i * 3], pr[i * 3 + 2], true); return true; }
  return false;
}

// Sortie décidée par le gardien : ballon libre ou centre qu'il est sûr d'avoir avant l'adversaire.
export function sortirSeul(m, k, t) {
  const b = m.ball, d0 = m.dir(t), diff = m.diff[t], passe = m.pass.active && m.pass.team !== t;
  if (-b.x * d0 < 8 || (passe && m.pass.t < diff.react * 0.08)) return false;
  const aerien = b.y > 1.2 || b.vy > 2;
  if (!aerien && !passe) return false;                        // ballon libre au sol : règle d'origine (keeper.js)
  rendezVous(m, k, 0);
  // Face à un joueur, le gardien Amateur ne sort que sur un ballon tout proche.
  const pres = m.seats.some((q) => q.team !== t) ? diff.vsHuman?.sortie : null;
  if (rv.t > (pres ? pres[0] : 2.2) || !inOwnBox(m, t, rv.x, rv.z, -0.6)) return false;
  const u = HALF_L + rv.x * d0;                               // distance à la ligne de but
  // En l'air il reste près de son but ; au sol il va jusqu'au bord de la surface.
  if (rv.y > 1.2 && (u > 10.5 || Math.abs(rv.z) > 10.5)) return false;
  const t1 = rv.t, x = rv.x, y = rv.y, z = rv.z;
  const eux = leurTemps(m, t);
  if (t1 > eux - (pres ? pres[1] : 0) || (pres && !aerien && u > pres[2])) return false;
  rv.t = t1; rv.x = x; rv.y = y; rv.z = z;
  versLePoint(m, k);
  return true;
}

// Ballon en main : il ne sort pas de sa surface.
export function resterDansLaSurface(m, k) {
  const d0 = m.dir(k.team), u = k.x * d0;
  if ((u > -HALF_L + BOX_DEPTH - 1.1 && k.mx * d0 > 0) || (u < -HALF_L + 0.9 && k.mx * d0 < 0)) k.mx = 0;
  if (Math.abs(k.z) > BOX_HALF_W - 1.1 && k.mz * k.z > 0) k.mz = 0;
}

// ---------------------------------------------------------------- Relances
const MAIN = { contact: 0.28, follow: 0.38 }, BRAS = { contact: 0.32, follow: 0.42 };

// À la main vers `cible` : le ballon roule, ou part par-dessus l'épaule s'il doit aller loin ou vite.
export function relancerMain(m, k, cible, dx, dz, power, appuyee, apres) {
  const q = cible >= 0 ? m.players[cible] : null;
  const ax = q ? q.x + q.vx * 0.4 - k.x : dx, az = q ? q.z + q.vz * 0.4 - k.z : dz, D = len(ax, az) || 1;
  const haut = D > 17 && (appuyee || D > 25);
  const ok = startKick(m, k, ACT.RELANCE, haut ? BRAS : MAIN, ax / D, az / D, () => {
    doPass(m, k, cible, dx, dz, power, false, appuyee);
    apres && apres();
  }, { guide: false, maxY: 3 });
  if (ok) k.actionY = haut ? 1 : 0;
  return ok;
}

// Le ballon est posé : à partir de là il se joue au pied, et l'adversaire peut le prendre.
export function poserAuSol(m, k) {
  if (m.holder !== k.id || k.plan || k.gk.holdT < 0.7) return false;
  const c = Math.cos(k.facing), s = Math.sin(k.facing), b = m.ball;
  m.holder = -1; m.owner = k.id;
  k.gk.feet = true; k.gk.piedsT = 0;
  k.kickCd = Math.max(k.kickCd, 0.24);      // une passe demandée aussitôt attend que le ballon soit au sol
  m.setAction(k, ACT.RELANCE, 0.42, c, s);
  k.actionY = 2; k.contact = 0;
  b.reset(clamp(k.x + c * 0.45, -HALF_L + 0.3, HALF_L - 0.3), k.z + s * 0.45, 0.5);
  b.kick(k.vx, -2, k.vz);
  m.prevBX = b.x; m.prevBZ = b.z;
  m.emit('pose', k.team, k.id);
  return true;
}

// Ballon au pied (passe en retrait, sortie hors de la surface) sans joueur aux commandes : il dégage ou relance.
export function jouerAuPied(m, k, t) {
  const b = m.ball, d0 = m.dir(t);
  [k.mx, k.mz] = rejoindre(m, k, 0, 0);
  if (k.plan || k.kickCd > 0) return;
  k.gk.piedsT += DT;
  let near = 99;
  for (let i = (1 - t) * 11 + 1; i < (1 - t) * 11 + 11; i++) { const o = m.players[i]; if (!o.sentOff) near = Math.min(near, len(o.x - b.x, o.z - b.z)); }
  if ((near > 7 && k.gk.piedsT < 0.7) || len(b.x - k.x, b.z - k.z) > 1.5 || b.y > 0.6) return;
  k.gk.piedsT = 0;
  const presse = near < 6, dz = Math.sign(k.z || 1) * 0.5, l = len(d0, dz);
  const c = presse ? -1 : choosePassTarget(m, k, d0 / l, dz / l, 0.3, false);
  if (c >= 0) startKick(m, k, ACT.PASS, { contact: 0.08, follow: 0.24 }, d0 / l, dz / l, () => { doPass(m, k, c, d0, dz, 0.3, false); m.emit('distribute', t, k.id, c); });
  else startKick(m, k, ACT.LOB, { contact: 0.1, follow: 0.3 }, d0 / l, dz / l, () => { doLob(m, k, -1, d0 / l, dz / l, presse ? 0.7 : 0.9); m.emit('distribute', t, k.id, -1); });
}
