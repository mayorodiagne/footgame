// Défendre : marquer le porteur (rester entre lui et le but, de face), puis lui prendre le ballon.
// Mêmes règles pour l'ordinateur et pour le joueur. Un tacle debout va chercher le ballon là où il sera ;
// il réussit surtout sur un ballon découvert, juste après une touche, quand le défenseur est posé.
import { DT, HALF_L, BOX_DEPTH, BOX_HALF_W, ACT, SOUFFLE_REVENU } from './constants.js';
import { clamp, len, segDist, segT } from '../core/math.js';
import { controlTouch, deflectTouch } from './possession.js';
import { foulCheck } from './rules.js';
import { dirigee } from './ai.js';
import { force } from './forme.js';

export const JAMBE = 0.88;          // du bassin au bout du pied tendu (m)
const PAS = 5.5;                    // le pas du tacle vers le ballon (m/s)
const TOT = 3 * DT, TARD = 0.2;     // contact au plus tôt, au plus tard, après l'appui (s)
const LARGE = 0.24;                 // le pied prend le ballon à cette distance près (m)
const CORPS = 0.3;                  // une jambe adverse sur le chemin du pied (m)
const DISTANCE = 1.25;               // du ballon, quand on marque (m)
const PROTEGE = [-0.36, 0, 0.4];    // un porteur Légende couvre mieux son ballon, un Amateur moins bien
const DECOUVERT = [0.53, 0.66, 0.72];      // ballon assez loin du pied pour être piqué tout seul, selon le niveau du porteur
const CHOISI = [0, 0.19, 0.48];     // un tacle choisi pendant qu'on marque est plus net qu'un tacle en courant ; il reste plus dur en Pro qu'en Amateur, et en Légende qu'en Pro (DF27)
// Ce que laisse un tacle : temps où le porteur battu ne touche plus le ballon, puis où il est freiné (s) ; chance de tout manquer quand le ballon n'est pas pris ;
// temps où le porteur ne reprend pas un ballon effleuré (s) ; élan de ce ballon vers l'avant. Bien posé, un tacle laisse plus : c'est ce qui le paie en Légende, où il réussit moins souvent.
const BRUT = { perdu: 0.6, freine: 0.4, manque: 0.42, devie: 0.25, avant: 0.4 };
const NET = [BRUT, { perdu: 0.8, freine: 0.6, manque: 0.3, devie: 0.5, avant: 1 }, { perdu: 1.4, freine: 1.2, manque: 0.15, devie: 1, avant: 1.5 }];
const ARRET = 1.2;                   // porteur à l'arrêt, ou presque (m/s)
const APPUIS = 0.45;                // il est « posé » ce temps après avoir marqué (s)

// Où en est le ballon du porteur : 0 collé au pied et protégé, 1 tout à fait découvert.
export function decouvert(m, c) {
  if (!c) return 1;
  const b = m.ball, d = len(b.x - c.x, b.z - c.z);
  // Le pied qui revient déjà au ballon le protège.
  const loin = clamp((d - 0.5) / 0.4, 0, 1), libre = c.piedT > 0 ? 0 : clamp(1 - (c.piedAge - 0.05) / 0.35, 0.35, 1);
  return clamp(0.62 * loin + 0.38 * libre * (d > 0.42 ? 1 : 0.4) + (d > 1 ? 0.2 : 0), 0, 1);
}

// Lancé dans sa course, un défenseur se jette ; posé (à l'arrêt, au pas, ou en train de marquer), il choisit son moment.
// Marquage rapide (Sprint, ou L2 et R2) : il suit mieux, mais tient moins bien ses appuis, même quand il ralentit.
export const elan = (m, p) => {
  const v = clamp((len(p.vx, p.vz) - 2.4) / 2.6, 0, 1);
  if (m.time - p.marque >= APPUIS) return v;
  return m.time - p.vite < 0.3 ? Math.max(0.3, 0.8 * v) : 0;
};

// Début d'un tacle debout : le pied part vers le point où il rencontrera le ballon.
export function piquer(m, p) {
  const b = m.ball, vx = p.vx * 0.5, vz = p.vz * 0.5;
  let t = TOT, dx = 0, dz = 0, d = 0;
  for (; t <= TARD; t += DT) {
    dx = b.x + b.vx * t - p.x - vx * t; dz = b.z + b.vz * t - p.z - vz * t; d = len(dx, dz);
    if (d <= JAMBE + (t < TOT + DT / 2 ? -0.12 : 0) + PAS * t) break;      // ballon loin : la jambe met un peu plus de temps
  }
  if (d > 4 || d < 0.01) { dx = Math.cos(p.facing); dz = Math.sin(p.facing); d = 1; }
  dx /= d; dz /= d;
  p.elan = elan(m, p);
  m.setAction(p, ACT.TACKLE, t + 0.26, dx, dz);
  p.contact = Math.min(t, TARD);
  // Un pas vers le ballon, juste ce qu'il faut pour l'avoir au bout du pied.
  const pas = clamp((d - JAMBE * 0.8) / p.contact, 0, PAS);
  p.vx = vx + dx * pas; p.vz = vz + dz * pas;
  p.tackleCd = 0.6;
  p.facing = Math.atan2(dz, dx);
}

// Pendant l'élan, le pied suit le ballon ; il le prend dès qu'il est à portée. Vrai à l'instant du contact.
export function tendreLaJambe(m, p) {
  const b = m.ball, dx = b.x - p.x, dz = b.z - p.z, d = len(dx, dz) || 1;
  if (p.actionT < p.contact) { p.actionX = dx / d; p.actionZ = dz / d; p.facing = Math.atan2(dz, dx); }
  if (d <= JAMBE + (p.actionT < TOT + DT / 2 ? 0.07 : LARGE - 0.04) && p.actionT >= TOT - 1e-6) { p.contact = p.actionT; return true; }
  return p.actionT >= p.contact - 1e-6;
}

// Le joueur tacle en marquant, bien sur ses appuis : c'est plus net, et s'il manque il se reprend plus vite. L'Amateur n'a pas changé.
export const pose = (m, p, c) => c && c.human < 0 && m.diff[c.team].id > 0 && p.human >= 0 && p.elan === 0 && !p.essouffle && m.time - p.marque < APPUIS;

const dansSaSurface = (m, p) => -m.dir(p.team) * p.x > HALF_L - BOX_DEPTH - 1 && Math.abs(p.z) < BOX_HALF_W + 1;

// Le pied arrive : ballon gagné, dévié, manqué, ou faute.
export function toucherTacle(m, p, rater) {
  const b = m.ball, own = m.owner >= 0 ? m.players[m.owner] : null, c = own && own.team !== p.team ? own : null;
  const d = len(b.x - p.x, b.z - p.z);
  p.resolved = true;
  const atteint = m.holder < 0 && b.y < 0.75 && d <= JAMBE + LARGE;
  // Un adversaire sur le chemin du pied : c'est lui qui prend le coup.
  const px = p.x + p.actionX * Math.min(d, JAMBE), pz = p.z + p.actionZ * Math.min(d, JAMBE);
  let homme = null, hd = CORPS;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const q = m.players[i];
    if (q.sentOff || q.action === ACT.FALL) continue;
    const e = segDist(q.x, q.z, p.x, p.z, px, pz);
    if (e < hd && len(q.x - p.x, q.z - p.z) < d + 0.05) { hd = e; homme = q; }
  }
  const dos = c ? p.actionX * Math.cos(c.facing) + p.actionZ * Math.sin(c.facing) : 0;      // 1 : dans le dos, -1 : de face
  // indulgence en Amateur pour un tacle lancé, sauf en marquage rapide : suivre de près doit coûter en précision.
  const doux = p.human >= 0 && c ? m.diff[c.team].vsHuman?.indulgence ?? 1 : 1, rep = p.tackleRep * doux, jete = p.elan * (m.time - p.vite < 0.5 ? 1 : doux);
  let faute = homme ? 0.1 + 0.3 * clamp(dos, 0, 1) : c && d < 1.3 ? 0.025 : 0;
  faute += c ? 0.07 * rep + 0.05 * jete : 0;
  // Un partenaire fait plus de fautes qu'un joueur, sauf dans leur propre surface : un penalty ne se donne pas à la place d'un enfant.
  if (p.human < 0 && !(dansSaSurface(m, p) && dirigee(m, p.team))) faute *= 2.4 - 0.3 * m.diff[p.team].id;
  if ((homme || c) && m.rng.chance(clamp(faute, 0, 0.9))) { foulCheck(m, p, homme || c, false, dos); return; }
  if (homme || !atteint) { rater(m, p, jete); return; }
  const e = decouvert(m, c), net = pose(m, p, c), suite = net ? NET[m.diff[c.team].id] : BRUT;
  let q = c ? 0.22 + 0.78 * e + (p.attrs.def - c.attrs.tech) * 0.006 : 0.96;
  if (dos > 0.5) q -= 0.35; else q += dos < -0.5 ? 0.08 : 0.05;
  q -= 0.24 * rep + 0.4 * jete;
  q *= force(p, c);
  if (c && p.human < 0) q *= 0.77 + 0.13 * m.diff[p.team].id;
  else if (c && c.human < 0) q += (net ? CHOISI[m.diff[c.team].id] : 0) - PROTEGE[m.diff[c.team].id];      // un porteur Légende couvre mieux son ballon
  if (m.rng.chance(clamp(q, 0.04, 0.96)) && controlTouch(m, p)) {
    // Ballon gagné : il le garde au pied, ou le pousse dans l'espace, du côté opposé à celui qu'il vient de battre.
    const l = c ? len(b.x - c.x, b.z - c.z) || 1 : 1, ex = c ? (b.x - c.x) / l : p.actionX, ez = c ? (b.z - c.z) / l : p.actionZ;
    b.vx = p.vx * 0.5 + ex * 1.6; b.vz = p.vz * 0.5 + ez * 1.6; b.vy = 0; b.curl = 0; b.dip = 0;
    p.touchCd = 0.06; p.tackles++;
    p.actionDur = Math.min(p.actionDur, p.actionT + 0.1 + 0.2 * rep); p.tackleCd = 0.5;
    m.emit('tackle', p.team, p.id, c ? c.id : -1, 0);
    if (c) { c.touchCd = suite.perdu; c.stun = suite.freine; c.plan = null; }
    return;
  }
  if (m.rng.chance(suite.manque + 0.25 * rep + 0.45 * jete)) { rater(m, p, jete); return; }
  // Effleuré : le ballon part de côté, à qui le prendra.
  if (!deflectTouch(m, p)) return;
  const cote = m.rng.chance(0.5) ? 1 : -1, v = 3 + m.rng.range(0, 3);
  b.vx = (p.actionX * suite.avant - p.actionZ * cote * 0.9) * v; b.vz = (p.actionZ * suite.avant + p.actionX * cote * 0.9) * v; b.vy = m.rng.range(0, 1);
  p.touchCd = 0.2;
  p.actionDur = Math.min(p.actionDur, p.actionT + 0.2 + 0.4 * rep);
  if (c) { c.touchCd = Math.max(c.touchCd, suite.devie); c.plan = null; }
  m.emit('deflect', p.team, p.id, c ? c.id : -1, 0);
}

// Tacle glissé : il porte loin et va couper la route du ballon, surtout de côté. Il demande de l'élan, prend moins souvent
// le ballon que le tacle debout quand on est tout près, et laisse le joueur à terre s'il le manque.
// vite : vitesse de départ (m/s) ; frein : par seconde ; repli, bout, sort : la jambe se tend de 0,45 à 1,15 m en 0,14 s ;
// tard : contact au plus tard (s) ; vire : correction de route (rad/s) ; large, corps : ce que le pied touche (m).
const G = { vite: 8, frein: 2.2, bout: 1.15, repli: 0.45, sort: 0.14, tard: 0.3, vire: 6, large: 0.48, corps: 0.32 };
const jambe = (t) => G.repli + clamp((t - 0.03) / G.sort, 0, 1) * (G.bout - G.repli);
export function glisser(m, p) {
  const b = m.ball, v = len(p.vx, p.vz), lance = clamp((v - 2) / 3, 0, 1), V = G.vite * (0.85 + 0.15 * lance);
  // Le pied et le ballon arrivent ensemble : premier instant où la glissade atteint la route du ballon.
  let t = 0.05, dx = 0, dz = 0, d = 0;
  for (; t <= G.tard; t += DT) {
    dx = b.x + b.vx * t - p.x; dz = b.z + b.vz * t - p.z; d = len(dx, dz);
    if (d <= V * t * (1 - G.frein * t / 2) + jambe(t)) break;
  }
  if (d > 4 || d < 0.01) { dx = Math.cos(p.facing); dz = Math.sin(p.facing); d = 1; }
  dx /= d; dz /= d;
  m.setAction(p, ACT.SLIDE, 0.95, dx, dz);
  p.elan = lance; p.contact = Math.min(t, G.tard);
  p.vx = dx * V; p.vz = dz * V;
  p.tackleCd = 1.2;
  p.facing = Math.atan2(dz, dx);
  // De face et de près, le porteur le voit venir et l'évite une fois sur trois. evite : ce porteur, ou -1.
  const c = m.owner >= 0 && m.players[m.owner].team !== p.team ? m.players[m.owner] : null;
  p.evite = c && len(c.x - p.x, c.z - p.z) < 4 && m.rng.chance(0.33 * clamp((-provenance(p, c) - 0.6) / 0.3, 0, 1)) ? c.id : -1;
  if (p.evite >= 0) eviter(m, p, c);
}

// D'où vient le tacleur : 1 de derrière, 0 de côté, -1 de face.
const provenance = (p, c) => ((c.x - p.x) * Math.cos(c.facing) + (c.z - p.z) * Math.sin(c.facing)) / (len(c.x - p.x, c.z - p.z) || 1);

// Le porteur soulève son ballon et passe à côté du tacleur, du côté où il allait ; il n'y retouche qu'une fois passé.
function eviter(m, p, c) {
  const b = m.ball, va = p.actionX * c.mz - p.actionZ * c.mx, cote = Math.sign(Math.abs(va) > 0.25 ? va : p.actionX * (b.z - p.z) - p.actionZ * (b.x - p.x)) || 1;
  b.vx = c.vx * 0.9 - p.actionZ * cote * 3; b.vz = c.vz * 0.9 + p.actionX * cote * 3; b.vy = 2.2; b.curl = 0; b.dip = 0;
  c.touchCd = Math.max(c.touchCd, 0.2); c.piedT = 0;
}

// Fauché en pleine course : son élan l'emporte plus loin, ou à côté s'il faisait face ; il ne tombe pas sur le tacleur.
function emporter(p, c) {
  const v = clamp(len(c.vx, c.vz), 4.5, 7), l = len(c.x - p.x, c.z - p.z) || 1, ux = (c.x - p.x) / l, uz = (c.z - p.z) / l;
  let x = Math.cos(c.facing), z = Math.sin(c.facing);
  if (x * ux + z * uz < -0.3) { const cote = Math.sign(x * -uz + z * ux) || 1; x = -uz * cote; z = ux * cote; }
  c.vx = x * v; c.vz = z * v;
}

// Pendant la glissade : ce que le pied rencontre d'abord, le ballon ou les jambes, décide de l'issue.
export function glissade(m, p, rater) {
  if (p.actionT < 0.03) return;
  if (p.actionT > p.contact + 0.08) { rater(m, p, 0, true); return; }
  if (p.evite >= 0 && (m.owner < 0 || m.owner === p.evite)) return;
  const b = m.ball;
  // Il corrige un peu sa route tant que le ballon est devant lui.
  if (p.actionT < p.contact) {
    const r = Math.max(0.03, p.contact - p.actionT), tx = b.x + b.vx * r - p.x, tz = b.z + b.vz * r - p.z;
    const e = Math.atan2(p.actionX * tz - p.actionZ * tx, p.actionX * tx + p.actionZ * tz);
    if (Math.abs(e) < 1.2) {
      const k = clamp(e, -G.vire * DT, G.vire * DT), co = Math.cos(k), si = Math.sin(k), v = len(p.vx, p.vz), ax = p.actionX * co - p.actionZ * si;
      p.actionZ = p.actionX * si + p.actionZ * co; p.actionX = ax;
      p.vx = ax * v; p.vz = p.actionZ * v; p.facing = Math.atan2(p.actionZ, ax);
    }
  }
  const bout = jambe(p.actionT), fx = p.x + p.actionX * bout, fz = p.z + p.actionZ * bout;
  let auBallon = 99, homme = null, aLHomme = 99;
  if (m.holder < 0 && b.y < 0.55 && segDist(b.x, b.z, p.x - p.actionX * 0.45, p.z - p.actionZ * 0.45, fx, fz) < G.large) auBallon = segT * bout;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const q = m.players[i];
    if (q.sentOff || q.id === p.evite || q.action === ACT.FALL || segDist(q.x, q.z, p.x, p.z, fx, fz) >= G.corps) continue;
    if (segT * bout < aLHomme) { aLHomme = segT * bout; homme = q; }
  }
  if (auBallon > 50 && !homme) return;
  p.resolved = true;
  const own = m.owner >= 0 ? m.players[m.owner] : null, c = own && own.team !== p.team ? own : homme;
  const dos = c ? provenance(p, c) : 0, rep = p.tackleRep;
  const dur = c ? Math.max(dos, p.actionX * Math.cos(c.facing) + p.actionZ * Math.sin(c.facing)) : 0;      // pour l'arbitre : il vient de derrière, ou va dans le même sens que lui
  const derriere = clamp((dos - 0.1) / 0.45, 0, 1), ia = p.human < 0 ? 1.15 - 0.2 * m.diff[p.team].id : 1;
  if (auBallon > aLHomme + 0.16) {
    // Les jambes d'abord : plus d'une fois sur deux une faute par derrière ; de côté ou de face, le porteur saute le plus souvent par-dessus.
    if (m.rng.chance(clamp((0.36 + 0.22 * derriere + 0.18 * rep) * ia, 0, 0.95))) { emporter(p, homme); foulCheck(m, p, homme, true, dur); } else rater(m, p, 0, true);
    return;
  }
  // Le ballon d'abord. Lancé, il peut encore emporter l'homme.
  const pris = c && len(c.x + c.vx * 0.12 - fx - p.actionX * 0.35, c.z + c.vz * 0.12 - fz - p.actionZ * 0.35) < 0.95;
  if (pris && m.rng.chance(0.1 + 0.28 * derriere + 0.18 * rep)) {
    b.vx = p.actionX * 4; b.vz = p.actionZ * 4; b.vy = 0.8;      // le ballon part devant le pied
    emporter(p, c); foulCheck(m, p, c, true, dur);
    return;
  }
  const face = clamp((-dos - 0.6) / 0.3, 0, 1);      // de face, à 45° près
  let q = 0.45 + 0.2 * p.elan - 0.3 * face - 0.25 * derriere - 0.2 * clamp((0.12 - p.actionT) / 0.06, 0, 1);      // lancé, il est plus net ; de tout près, il se gêne
  if (c) q += (p.attrs.def - c.attrs.tech) * 0.008;
  if (!own || own.team === p.team) q += 0.3;
  if (p.human < 0) q *= 0.77 + 0.13 * m.diff[p.team].id;
  else if (c && c.human < 0) q -= 0.5 * face * Math.max(0, PROTEGE[m.diff[c.team].id]);
  q = q * force(p, c && c.team !== p.team ? c : null) - 0.22 * rep;
  const adv = c && c.team !== p.team ? c : null, gagne = m.rng.chance(clamp(q, 0.03, 0.9));
  if (!deflectTouch(m, p)) return;
  if (gagne) {
    // Ballon gagné : il le ramène devant lui et se relève avec.
    const v = len(p.vx, p.vz) * m.rng.range(0.4, 0.75);
    b.vx = p.actionX * v + m.rng.range(-0.5, 0.5); b.vz = p.actionZ * v + m.rng.range(-0.5, 0.5); b.vy = 0; b.curl = 0; b.dip = 0;
    p.tackles++; p.touchCd = 0.1;
    p.actionDur = Math.min(p.actionDur, p.actionT + 0.3 + 0.3 * rep); p.tackleCd = 0.55;
    m.emit('tackle', p.team, p.id, c ? c.id : -1, 1);
    if (adv) { adv.touchCd = 0.6; adv.stun = 0.35; adv.plan = null; if (len(adv.x - fx, adv.z - fz) < 1.5) { emporter(p, adv); m.setAction(adv, ACT.FALL, 0.8); } }
    return;
  }
  // Effleuré : le ballon part de côté, ou repart d'où il vient si le tacleur était en face, à qui le prendra.
  const cote = m.rng.chance(0.5) ? 1 : -1, v = 4 + m.rng.range(0, 4), devant = 0.45 + 0.5 * face, large = 0.9 - 0.5 * face;
  b.vx = (p.actionX * devant - p.actionZ * cote * large) * v; b.vz = (p.actionZ * devant + p.actionX * cote * large) * v; b.vy = m.rng.range(0, 1.4);
  p.touchCd = 0.25;
  p.actionDur = Math.min(p.actionDur, p.actionT + 0.5 + 0.45 * rep); p.tackleCd = Math.min(p.tackleCd, 0.55);
  if (adv) { adv.touchCd = Math.max(adv.touchCd, 0.3); adv.plan = null; }
  m.emit('deflect', p.team, p.id, c ? c.id : -1, 1);
}

// Le porteur tourne le dos et cache le ballon : le défenseur le contourne, du côté où il est déjà, sans lui rentrer dedans.
// Rend le point où aller, ou null si le chemin du ballon est libre.
const AUTOUR = { x: 0, z: 0 }, PATIENT = 1.5, TENTE = 1.2;
export function contourner(m, p, c) {
  const b = m.ball, bx = b.x - p.x, bz = b.z - p.z, db = len(bx, bz) || 1, cx = c.x - p.x, cz = c.z - p.z;
  const long = (cx * bx + cz * bz) / db, large = (cx * bz - cz * bx) / db;
  if (len(cx, cz) > 1.8 || long < 0 || long > db || Math.abs(large) > 0.45) return null;
  // Le porteur bouge et vient de tourner : il reste derrière lui, le ballon va revenir de son côté. Tourner autour de lui ne sert à rien.
  const v = len(c.vx, c.vz);
  if (m.time - c.volte < PATIENT && v > 0.6) {
    // Porteur lent qui va et vient sur place : attendre sans fin lui laisserait le ballon. Il attend, puis tente sa chance tout droit, et recommence.
    if (m.time - p.attendVu > 0.5 || m.time - p.attendT > 2 * TENTE) p.attendT = m.time;
    p.attendVu = m.time;
    if (v < 2.5 && m.time - p.attendT > TENTE) return null;
    const l = len(cx, cz) || 1;
    AUTOUR.x = c.x + c.vx * 0.12 - (cx / l) * 0.85; AUTOUR.z = c.z + c.vz * 0.12 - (cz / l) * 0.85;
    return AUTOUR;
  }
  const k = (large > 0 ? -0.95 : 0.95) / db;
  AUTOUR.x = c.x + c.vx * 0.12 + bz * k; AUTOUR.z = c.z + c.vz * 0.12 - bx * k;
  return AUTOUR;
}

// Marquer : entre le porteur et le but, de face, à sa vitesse. Rend la consigne de déplacement.
// `vite` : pour suivre un porteur lancé ; il tient alors moins bien ses appuis et s'essouffle. À bout de souffle, il court sans pouvoir sprinter et sans retrouver ses appuis, jusqu'à ce que son souffle revienne.
const M = { x: 0, z: 0, sprint: false };
export function marquer(m, p, c, vite, distance = DISTANCE) {
  if (p.stamina < 0.05) p.essouffle = true; else if (p.stamina > SOUFFLE_REVENU) p.essouffle = false;
  const b = m.ball, gx = -m.dir(p.team) * HALF_L;
  let nx = gx - b.x, nz = -b.z, n = len(nx, nz) || 1;
  // Porteur arrêté : il vient à portée de jambe du côté où il est ; de dos, il le contourne.
  const db = len(p.x - b.x, p.z - b.z), arret = len(c.vx, c.vz) < ARRET && db < 2.2, tour = arret ? contourner(m, p, c) : null;
  if (arret) { nx = (p.x - b.x) / (db || 1); nz = (p.z - b.z) / (db || 1); n = 1; distance = 0.85; }
  // Il recule avec lui, en comptant l'écart de vitesse qu'il lui reste à combler.
  const A = 0.22, x = tour ? tour.x - p.x : b.x + (c.vx - p.vx) * A + (nx / n) * distance - p.x, z = tour ? tour.z - p.z : b.z + (c.vz - p.vz) * A + (nz / n) * distance - p.z, d = len(x, z);
  const dc = len(c.x - p.x, c.z - p.z);
  if (dc < 4.5) { p.marque = m.time; p.regard = c.id; if (vite) p.vite = m.time; }
  // Il suit un porteur qui conduit ; un porteur lancé en plein sprint demande un marquage rapide (Sprint).
  M.sprint = (vite && !p.essouffle) || dc > 5;
  // Consigne proportionnelle : la vitesse du porteur, plus de quoi combler l'écart.
  const top = m.maxSpeed(p, M.sprint), vx = c.vx + x * 4.2, vz = c.vz + z * 4.2, v = len(vx, vz) || 1, k = Math.min(v, top) / top / v;
  M.x = d < 0.12 && len(c.vx, c.vz) < 0.5 ? 0 : vx * k; M.z = d < 0.12 && len(c.vx, c.vz) < 0.5 ? 0 : vz * k;
  return M;
}

// Le joueur qui marque ce porteur de près, ou null.
export function marqueur(m, c) {
  for (let i = (1 - c.team) * 11; i < (1 - c.team) * 11 + 11; i++) {
    const o = m.players[i];
    if (m.time - o.marque < 0.2 && o.regard === c.id && !o.sentOff && len(o.x - c.x, o.z - c.z) < 3.4) return o;
  }
  return null;
}

// Ballon trop poussé, ou porteur qui ralentit : le marqueur le pique du bout du pied, sans se jeter.
export function occasion(m, p, c) {
  if (p.tackleCd > 0 || p.stun > 0 || p.action !== ACT.NONE || m.ball.y > 0.5) return false;
  const b = m.ball, d = len(b.x + b.vx * 0.06 - p.x, b.z + b.vz * 0.06 - p.z);
  if (d > JAMBE + 0.32) return false;
  const e = decouvert(m, c), dc = len(b.x - c.x, b.z - c.z);
  if (e > DECOUVERT[m.diff[c.team].id] || (dc > 0.55 && d < dc)) return true;
  // Il ralentit ou s'arrête, et rien ne cache plus le ballon.
  const v = len(c.vx, c.vz);
  return d < 1 && ((v < 1.6 && e > 0.3) || (v < ARRET && c.piedAge > 0.25 && !contourner(m, p, c)));
}
