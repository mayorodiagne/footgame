// Conduite de balle : une suite de vraies touches. Entre deux touches le ballon roule librement et
// n'importe qui peut le prendre. Chaque touche est annoncée un court instant avant le contact : le
// temps que le pied aille au ballon (la réalisation s'en sert, voir F.PIED dans snapshot.js).
import { DT, ACT, GRAVITY, BALL_R } from './constants.js';
import { clamp, len } from '../core/math.js';
import { controlTouch } from './possession.js';

export const ANNONCE = 0.1;         // une touche de course se voit venir (s)
const PRESSE = 4 * DT;              // une touche de virage ou d'arrêt part au plus tôt
const PORTEE = 0.95;                // jambe tendue, buste en avant : au-delà il faut courir après
const ELAN = 3.5;                   // ce que gagne le joueur qui allonge la jambe vers le ballon (m/s)
const ARME = 1.5;           // pendant qu'il arme une frappe, foulée allongée vers le ballon (m/s)
const REPOS = 0.07;                 // jamais deux touches plus rapprochées
export const POURSUITE = 1.35;      // ballon plus loin : le joueur va le chercher

const PERDU = 1.1;                   // un ballon amorti qui retomberait plus loin que ça du joueur est repris (m)
const VIF = 4;                       // ballon vif, par rapport au joueur (m/s)
// Distance du ballon à l'instant de la touche : au bout du pied, un peu plus loin quand on va vite.
const pose = (v) => 0.37 + 0.016 * v;

// Ralentissement du ballon qui roule (mêmes valeurs que ball.js).
const frein = (b, v) => (b.wet ? 1.5 : 2.3) + 0.0084 * v * v;

// Adversaire le plus proche, de 0 (à 3 m ou plus) à 1 (au contact).
function serrage(m, p) {
  let near = 3;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const o = m.players[i];
    if (o.sentOff || o.action === ACT.FALL) continue;
    const d = len(o.x - p.x, o.z - p.z);
    if (d < near) { near = d; m.voisin = o; }
  }
  return clamp((3 - near) / 1.8, 0, 1);
}

// Où sera le joueur dans T secondes s'il garde la même consigne (m.avX, m.avZ).
function avancer(m, p, T) {
  const ml = Math.min(1, len(p.mx, p.mz)), top = ml > 0.05 ? m.topSpeed(p) : 0;
  const n = len(p.mx, p.mz) || 1, tx = (p.mx / n) * top * ml, tz = (p.mz / n) * top * ml;
  const ex = tx - p.vx, ez = tz - p.vz, e = len(ex, ez);
  const tc = Math.min(T, e / (19 * m.agility(p)));      // durée du changement d'allure
  const f = e > 0 ? (19 * m.agility(p) * tc) / e : 0;
  m.avX = p.x + p.vx * tc + ex * f * tc * 0.5 + (p.vx + ex * f) * (T - tc);
  m.avZ = p.z + p.vz * tc + ez * f * tc * 0.5 + (p.vz + ez * f) * (T - tc);
}

// Envoie le ballon en (x, z) en T secondes, en roulant.
function rouler(b, x, z, T) {
  const dx = x - b.x, dz = z - b.z, D = len(dx, dz);
  if (D < 0.01) { b.vx = 0; b.vz = 0; return; }
  const v = D / T, v0 = v + frein(b, v) * T * 0.5;
  b.vx = (dx / D) * v0; b.vz = (dz / D) * v0;
}

function programmer(m, p, nature) {
  const b = m.ball, rx = b.x - p.x, rz = b.z - p.z, wx = b.vx - p.vx, wz = b.vz - p.vz;
  if (len(rx, rz) > 1.8) return false;
  for (let t = PRESSE; t < 0.24; t += DT) {
    if (len(rx + wx * t, rz + wz * t) - ELAN * t > PORTEE) continue;
    p.piedT = t; p.piedNature = nature;
    return true;
  }
  return false;
}

// Consigne du porteur : la direction demandée, sauf si son ballon lui a échappé ; il va alors le chercher.
export function rejoindre(m, p, x, z) {
  const b = m.ball, moving = len(x, z) > 0.15, d = len(b.x - p.x, b.z - p.z);
  p.pose = !moving;      // direction lâchée : il veut poser le ballon, même s'il doit d'abord le rejoindre
  const tourne = moving && d > 1.05 && len(p.vx, p.vz) < 4 && p.piedT <= 0 && p.piedAge > 0.3 && x * (b.x - p.x) + z * (b.z - p.z) < -0.2 * d * len(x, z);
  if ((d < (moving ? POURSUITE : 0.8) && !tourne) || (p.piedT > 0 && d < 1.7)) return [x, z];
  // Là où il le rattrapera, en gros.
  const t = clamp(d / 6, 0.1, 0.8), ax = b.x + b.vx * t - p.x, az = b.z + b.vz * t - p.z, l = len(ax, az) || 1;
  if (!moving) return [ax / l, az / l];
  const n = len(x, z);
  // Il veut partir à l'opposé d'un ballon qu'il n'a plus au pied : il va d'abord le chercher, au lieu de tourner autour.
  const w = Math.max(clamp((d - POURSUITE) * 1.4, 0, 0.9), tourne ? clamp((d - 1.05) * 3, 0, 0.9) : 0);
  const rx = (x / n) * (1 - w) + (ax / l) * w, rz = (z / n) * (1 - w) + (az / l) * w, r = len(rx, rz) || 1;
  return [(rx / r) * Math.max(n, w), (rz / r) * Math.max(n, w)];
}

// Part des appuis disponible pour changer d'allure pendant que le pied va au ballon.
export const retenue = (p) => (p.piedT <= 0 || p.piedNature === 'course' ? 1 : p.piedNature === 'arret' ? 0.3 : 0.55);

// Ballon poussé en sprint : tant qu'il file devant, le porteur ne ralentit pas avant de l'avoir rattrapé.
export function tenirLeRythme(m, p) {
  const b = m.ball, ml = len(p.mx, p.mz);
  if (p.sprint || ml < 0.6 || len(b.x - p.x, b.z - p.z) < 0.85) return;
  if ((b.vx * p.mx + b.vz * p.mz) / ml > 5.2) p.sprint = true;
}

// Appelé à chaque pas, après les déplacements et avant que le ballon n'avance.
export function conduire(m) {
  const own = m.holder < 0 && m.owner >= 0 ? m.players[m.owner] : null;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.piedAge < 9) p.piedAge += DT;
    if (p !== own) p.piedT = 0;
  }
  if (!own || own.plan || m.locked(own) || own.action === ACT.FALL || own.kickCd > 0) { if (own) own.piedT = 0; return; }
  const p = own, b = m.ball;
  if (p.prep && p.piedT <= 0 && b.y < 0.5) allonger(p, b, ARME);      // il arme sa frappe : sa foulée s'allonge vers le ballon
  if (p.piedT > 0) {
    p.piedT -= DT;
    if (p.piedNature !== 'course') allonger(p, b);
    if (p.piedT > 1e-6) return;
    p.piedT = 0;
    if (b.y < 1.7 && len(b.x - p.x, b.z - p.z) < PORTEE + 0.2) toucher(m, p);
    return;
  }
  if (p.touchCd > 0 || p.piedAge < REPOS) return;
  if (b.y > 0.6) { rattraper(m, p); return; }
  decider(m, p);
}

// Ballon amorti en l'air, et le joueur a changé d'avis avant qu'il retombe : tant qu'il l'a contre lui, il le redirige,
// sans le retenir : le ballon continue de tomber.
function rattraper(m, p) {
  const b = m.ball;
  if (b.y > 1.5 || b.vy > 1.5 || len(b.x - p.x, b.z - p.z) > PORTEE) return;
  const T = (b.vy + Math.sqrt(b.vy * b.vy + 2 * GRAVITY * (b.y - BALL_R))) / GRAVITY;
  avancer(m, p, T);
  if (len(b.x + b.vx * T - m.avX, b.z + b.vz * T - m.avZ) > PERDU) toucher(m, p, true);
}

// Ballon un peu loin : le joueur se jette vers lui pour l'avoir au bout du pied.
function allonger(p, b, v = ELAN) {
  const dx = b.x - p.x, dz = b.z - p.z, d = len(dx, dz);
  if (d < 0.62 || d > 2) return;
  const k = Math.min(d - 0.6, v * DT) / d;
  p.x += dx * k; p.z += dz * k;
}

function decider(m, p) {
  const b = m.ball, rx = b.x - p.x, rz = b.z - p.z, d = len(rx, rz), ml = len(p.mx, p.mz), vb = len(b.vx, b.vz);
  if (p.pose || ml < 0.15) {
    // Arrêt : on ne touche plus un ballon déjà posé dans les pieds ; celui qui retombe est bloqué avant de rebondir.
    // Il protège son ballon en pivotant : la semelle le ramène du bon côté.
    if (vb > 0.25 || d > 0.62 || (b.y < 0.5 && b.vy < -1.5) || (enPivot(m, p) && rx * Math.cos(p.face) + rz * Math.sin(p.face) < 0.8 * d)) programmer(m, p, 'arret');
    return;
  }
  const dx = p.mx / ml, dz = p.mz / ml;
  // Sans y toucher, où seraient le ballon et le joueur dans un instant ?
  const H = 0.26, k = vb > 0.01 ? Math.max(0, 1 - (frein(b, vb) * H * 0.5) / vb) : 0;
  avancer(m, p, H);
  const fx = b.x + b.vx * H * k - m.avX, fz = b.z + b.vz * H * k - m.avZ;
  const devant = fx * dx + fz * dz, cote = Math.abs(fz * dx - fx * dz);
  // Il part de travers, dans les jambes, ou trop vite pour l'allure voulue : touche immédiate.
  if (cote > 0.28 || devant < 0.1 || (!p.sprint && devant > 0.95)) { programmer(m, p, 'virage'); return; }
  // Touche de course : au moment où le joueur rattrape son ballon.
  const s = rx * dx + rz * dz - pose(len(p.vx, p.vz)), u = (b.vx - p.vx) * dx + (b.vz - p.vz) * dz, a = frein(b, vb);
  const t = s <= 0 ? (u < 0.15 ? 0 : 9) : (u + Math.sqrt(u * u + 2 * a * s)) / a;
  if (t <= ANNONCE) { p.piedT = Math.max(t, PRESSE); p.piedNature = 'course'; }
}

// Le contact : le ballon part vers l'endroit où le joueur le retrouvera.
function toucher(m, p, encore = false) {
  if (!controlTouch(m, p)) return;
  const b = m.ball;
  b.curl = 0; b.dip = 0;
  p.piedAge = 0;
  // Ballon en l'air : amorti de la poitrine ou de la cuisse, il retombe devant le joueur.
  if (b.y > 0.6) {
    b.vy = encore ? Math.min(b.vy, -1) : -1;
    const T = (b.vy + Math.sqrt(b.vy * b.vy + 2 * GRAVITY * (b.y - BALL_R))) / GRAVITY, l = pose(len(p.vx, p.vz)) + 0.1;
    avancer(m, p, T);
    const vx = (m.avX + Math.cos(p.facing) * l - b.x) / T, vz = (m.avZ + Math.sin(p.facing) * l - b.z) / T, v = len(vx, vz), k = v > 9 ? 9 / v : 1;
    b.vx = vx * k; b.vz = vz * k;
    return;
  }
  b.vy = b.y > 0.35 ? Math.min(b.vy, -1.5) : 0;
  const ml = len(p.mx, p.mz);
  if (p.pose || ml < 0.15) { if (enPivot(m, p)) pivoter(m, p); else poser(m, p); return; }
  const dx = p.mx / ml, dz = p.mz / ml, top = m.topSpeed(p) * Math.min(1, ml);
  const rx = b.x - p.x, rz = b.z - p.z, d = len(rx, rz) || 1;
  const axe = (rx * dx + rz * dz) / d, long = p.vx * dx + p.vz * dz;
  const presse = serrage(m, p), sprint = p.sprint && top > 6.5 && !p.prep;      // il s'apprête à frapper : touche courte

  if (axe < -0.1 || (long < -1.5 && axe < 0.5)) {
    // Demi-tour : le ballon est tiré de côté, il contourne les appuis ; la touche suivante le relance.
    const T = 0.2;
    let cote = Math.sign(rz * dx - rx * dz) || 1;
    if (Math.abs(rz * dx - rx * dz) < 0.2) cote = presse > 0 && (m.voisin.z - p.z) * dx - (m.voisin.x - p.x) * dz > 0 ? -1 : 1;
    avancer(m, p, T);
    rouler(b, m.avX - dz * cote * 0.4 + dx * 0.1, m.avZ + dx * cote * 0.4 + dz * 0.1, T);
    return;
  }
  // Avance donnée au ballon : presque rien à l'allure normale, une vraie poussée en sprint.
  let avance = sprint ? 0.72 : 0.02 + 0.02 * top;
  avance *= (1 - (p.attrs.tech - 75) * 0.012) * m.rng.range(0.85, 1.15) * (sprint ? 1 : 1 - 0.5 * presse);
  let T = Math.sqrt((8 * avance) / frein(b, top));
  if (axe < 0.85 || long < top * 0.8) T = Math.min(T, 0.42);      // virage, démarrage : retouche rapide
  avancer(m, p, T);
  const l = pose(top);
  rouler(b, m.avX + dx * l, m.avZ + dz * l, T);
}

export const enPivot = (m, p) => p.pose && m.time - p.faceT < 0.03;

// Dos à l'adversaire : le ballon roule sous la semelle autour des appuis, jusque devant lui.
function pivoter(m, p) {
  const b = m.ball, dx = Math.cos(p.face), dz = Math.sin(p.face), rx = b.x - p.x, rz = b.z - p.z, d = len(rx, rz) || 1;
  const axe = (rx * dx + rz * dz) / d, l = pose(0) + 0.02;
  p.mx = 0; p.mz = 0;
  if (axe > 0.8 && len(p.vx, p.vz) < 0.8 && d < 0.55) { b.vx = 0; b.vz = 0; return; }
  let x = dx * l, z = dz * l;
  if (axe < 0.35) { const cote = Math.sign(rz * dx - rx * dz) || 1; x = -dz * cote * l + dx * 0.12; z = dx * cote * l + dz * 0.12; }
  const T = 0.13;
  avancer(m, p, T);
  rouler(b, m.avX + x, m.avZ + z, T);
}

// Arrêt en deux temps : le ballon est ralenti avec le joueur, puis immobilisé sous le pied.
function poser(m, p) {
  const b = m.ball, v = len(p.vx, p.vz), l = pose(0) + 0.02;
  const fx = Math.cos(p.facing), fz = Math.sin(p.facing);
  const T = v > 1.5 ? 0.16 : 0.12;
  p.mx = 0; p.mz = 0;
  avancer(m, p, T);
  const tx = m.avX + fx * l, tz = m.avZ + fz * l;
  if (v < 0.8 && len(tx - b.x, tz - b.z) < 0.14) { b.vx = 0; b.vz = 0; return; }
  rouler(b, tx, tz, T);
}

// Premier contrôle : appelé quand un joueur prend possession d'un ballon qui arrive.
export function accueillir(m, p) {
  const b = m.ball, rx = b.x - p.x, rz = b.z - p.z, d = len(rx, rz) || 1;
  const vers = -((b.vx - p.vx) * rx + (b.vz - p.vz) * rz) / d;
  p.piedNature = 'accueil';
  // Au sol, au bout du pied ; en l'air, contre le torse, ou au plus près si le ballon passe à côté.
  if (b.y > 0.6) {
    const v2 = (b.vx - p.vx) ** 2 + (b.vz - p.vz) ** 2;
    p.piedT = clamp(Math.min((d - 0.34) / Math.max(vers, 1), (d * vers) / Math.max(v2, 1)), 0, 0.12);
  } else {
    p.piedT = clamp((d - 0.5) / Math.max(vers, 1), 0, 0.12);
    // Un ballon vif qui passe à côté est pris au plus près, pas quand il est déjà parti.
    const v2 = (b.vx - p.vx) ** 2 + (b.vz - p.vz) ** 2;
    if (v2 > VIF * VIF) p.piedT = Math.min(p.piedT, (d * Math.max(vers, 0)) / v2);
  }
  if (p.piedT < DT) { p.piedT = 0; toucher(m, p); }
}
