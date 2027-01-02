// Gestes avec le ballon : passes assistées, tirs, centres, têtes, tacles, gestes techniques.
import { DT, HALF_L, HALF_W, GOAL_HALF_W, GRAVITY, ACT, KICK } from './constants.js';
import { clamp, len, lerp, segDist, angleDiff } from '../core/math.js';
import { controlTouch, deflectTouch } from './possession.js';
import { foulCheck } from './rules.js';
import { FORMES, force, imprecis } from './forme.js';
import { glissade, glisser, piquer, pose, tendreLaJambe, toucherTacle } from './defense.js';

const AIR_K = 0.0105;
const ROLL_K = 0.0084;

export function canKick(m, p) {
  if (p.sentOff || m.holder >= 0 && m.holder !== p.id) return false;
  if (p.plan || p.action === ACT.FALL || p.action === ACT.SLIDE || p.action === ACT.DIVE) return false;
  if (m.holder === p.id) return true;
  const b = m.ball;
  if (b.y > 1.0) return false;
  const reach = m.owner === p.id ? 1.75 : 1.05;
  return len(b.x - p.x, b.z - p.z) <= reach && p.kickCd <= 0;
}

// Marque les partenaires en position de hors-jeu au moment où le ballon est joué.
export function markOffside(m, kicker) {
  m.offsideMask.fill(0);
  if (!m.config.offside) return;
  if (m.restart && m.restart.fresh && (m.restart.type === 'throwin' || m.restart.type === 'corner' || m.restart.type === 'goalkick')) return;
  const t = kicker.team, d = m.dir(t);
  let last = -999, second = -999;
  for (let i = 0; i < 22; i++) {
    const q = m.players[i];
    if (q.team === t || q.sentOff) continue;
    const u = q.x * d;
    if (u > last) { second = last; last = u; } else if (u > second) second = u;
  }
  const line = Math.max(second, m.ball.x * d, 0);
  for (let i = 0; i < 22; i++) {
    const q = m.players[i];
    if (q.team !== t || q === kicker || q.sentOff) continue;
    if (q.x * d > line + 0.15) m.offsideMask[q.id] = 1;
  }
}

// La force retenue au relâchement est celle du geste : la jauge la montre jusqu'à 0,4 s après la frappe.
export const JAUGE_APRES = 0.4;
export function frapper(seat, p) {
  const j = seat.jauge;
  if (j.type) { j.partie = true; j.pid = p.id; j.reste = JAUGE_APRES; }
}

// Lance un geste : l'animation commence tout de suite, le ballon ne part qu'au contact.
// `strike` exécute alors la frappe avec la situation du moment.
const REJOINT = 0.1;        // temps laissé au pied pour rejoindre un ballon poussé devant (s)
const FENTE = 5;           // vitesse que la dernière foulée ajoute vers le ballon (m/s)
export function startKick(m, p, action, timing, dx, dz, strike, { guide = true, maxY = 1.3 } = {}) {
  if (p.plan) return false;
  // Ballon poussé devant (sprint) : le geste attend que le pied l'ait rejoint.
  const loin = guide && m.holder !== p.id && m.ball.y < 0.5 ? len(m.ball.x - p.x, m.ball.z - p.z) - 0.5 : 0;
  const contact = Math.max(timing.contact, Math.min(REJOINT, loin / 6));
  m.setAction(p, action, contact + timing.follow, dx, dz);
  p.contact = contact;
  if (len(dx, dz) > 0.1) p.facing = Math.atan2(dz, dx);
  p.plan = { action, contact, dx, dz, strike, guide, maxY, touche: m.lastTouch };
  return true;
}

// Pendant l'élan, le joueur amène le ballon sur son pied d'appel.
function guideBall(m, p, plan, left) {
  const b = m.ball;
  const d = len(b.x - p.x, b.z - p.z);
  if (b.y > 0.5 || d > 2.2) return;
  // Il allonge la foulée vers le ballon au lieu de l'attendre.
  if (d > 0.6) { const k = Math.min(d - 0.6, FENTE * DT) / d; p.x += (b.x - p.x) * k; p.z += (b.z - p.z) * k; }
  const tx = p.x + p.vx * left + plan.dx * 0.42, tz = p.z + p.vz * left + plan.dz * 0.42;
  let vx = (tx - b.x) / Math.max(left, DT), vz = (tz - b.z) / Math.max(left, DT);
  const v = len(vx, vz);
  if (v > 13) { vx *= 13 / v; vz *= 13 / v; }
  b.vx = vx; b.vz = vz; b.curl = 0; b.dip = 0;
  if (b.vy > 0) b.vy = 0;
}

// Tête et volée : le joueur va chercher le ballon pendant son élan, pour le prendre là où il est
// et non à un mètre de lui.
function reachFor(m, p, left) {
  const b = m.ball;
  const dx = b.x + b.vx * left - p.x, dz = b.z + b.vz * left - p.z, d = len(dx, dz);
  if (d < 0.3 || d > 2.6) return;
  const k = Math.min(d - 0.3, 7 * DT) / d;
  p.x += dx * k; p.z += dz * k;
}

// Contacts des gestes en cours. Un geste interrompu (tacle, sifflet, ballon pris) ne part pas.
export function updateKicks(m) {
  const b = m.ball;
  // Deux joueurs en l'air au même instant : aucune équipe ne passe toujours la première.
  for (let n = 0, de = (m.steps & 1) * 11; n < 22; n++) {
    const p = m.players[(n + de) % 22];
    const plan = p.plan;
    if (!plan) continue;
    if (p.action !== plan.action || p.sentOff || (m.holder >= 0 && m.holder !== p.id)
      || (m.owner >= 0 && m.players[m.owner].team !== p.team)) { p.plan = null; continue; }
    const left = plan.contact - p.actionT;
    if (left > 1e-6) {
      if (m.holder !== p.id) {
        if (plan.guide) guideBall(m, p, plan, left);
        else reachFor(m, p, left);
      }
      continue;
    }
    p.plan = null;
    if (m.holder !== p.id && (len(b.x - p.x, b.z - p.z) > 1.6 || b.y > plan.maxY)) continue;   // dans le vide
    // Tête ou volée en duel : un autre vient de toucher le ballon, ou il est hors de portée ; le geste part dans le vide.
    if (!plan.guide && ((m.lastTouch !== plan.touche && m.lastTouch !== p.id) || len(b.x - p.x, b.z - p.z) > 1)) continue;
    p.striking = true;
    plan.strike();
    p.striking = false;
  }
}

// Prépare une frappe : vérifie le hors-jeu, attribue la touche, lance l'animation.
function beginKick(m, p, action, timing, dx, dz) {
  const wasHolding = m.holder === p.id;
  if (wasHolding) {
    m.holder = -1;
    const parDessus = p.action === ACT.RELANCE && p.actionY === 1;
    m.ball.x = p.x + dx * (parDessus ? 0.45 : 0.7); m.ball.z = p.z + dz * (parDessus ? 0.45 : 0.7); m.ball.y = parDessus ? 1.95 : 0.35;
    m.prevBX = m.ball.x; m.prevBZ = m.ball.z;
  }
  if (!controlTouch(m, p)) return false;
  markOffside(m, p);
  m.owner = -1;
  p.kickCd = 0.35;
  p.touchCd = 0.35;
  if (p.striking) {
    // L'élan a déjà lancé l'animation : on la poursuit sans la recommencer.
    if (p.action !== ACT.RELANCE) p.action = action;
    p.actionX = dx; p.actionZ = dz; p.actionDur = p.actionT + timing.follow;
  } else {
    // Frappe immédiate (coup de pied arrêté) : l'animation part de l'instant du contact.
    m.setAction(p, action, timing.contact + timing.follow, dx, dz);
    p.actionT = timing.contact;
    p.contact = timing.contact;
  }
  if (len(dx, dz) > 0.1) p.facing = Math.atan2(dz, dx);
  if (m.restart) m.restart.fresh = false;
  return true;
}

function pressureOn(m, p, radius = 2.6) {
  let v = 0;
  for (let i = 0; i < 22; i++) {
    const q = m.players[i];
    if (q.team === p.team || q.sentOff) continue;
    const d = len(q.x - p.x, q.z - p.z);
    if (d < radius) v += 1 - d / radius;
  }
  return Math.min(v, 1.2);
}

function errorAngle(m, p, stat, base) {
  const human = p.human >= 0;
  const diff = m.diff[p.team];
  let s = base * (1.9 - stat / 90);
  s += human ? 0.008 : diff.passErr;
  s *= 1 + pressureOn(m, p) * (human ? 0.5 : 0.9);
  if (m.ball.wet) s *= 1.15;
  return m.rng.gauss() * s * imprecis(p);
}

export function laneRisk(m, fx, fz, tx, tz, team) {
  let risk = 0;
  for (let i = 0; i < 22; i++) {
    const o = m.players[i];
    if (o.team === team || o.sentOff) continue;
    const d = segDist(o.x, o.z, fx, fz, tx, tz);
    const along = len(tx - fx, tz - fz);
    const thr = 1.35 + along * 0.09;
    if (d < thr) {
      const v = 1 - d / thr;
      risk += v * (o.role === 'GK' ? 1.4 : 1);
    }
  }
  return risk;
}

export function openness(m, q) {
  let best = 12;
  for (let i = 0; i < 22; i++) {
    const o = m.players[i];
    if (o.team === q.team || o.sentOff) continue;
    const d = len(o.x - q.x, o.z - q.z);
    if (d < best) best = d;
  }
  return best;
}

// Choisit le coéquipier le plus logique selon la direction et la puissance demandées.
export function choosePassTarget(m, p, dx, dz, power, through) {
  const d0 = m.dir(p.team);
  const want = 8 + power * 30 + (through ? 7 : 0);
  let best = -1, bestS = -1e9;
  for (let pass = 0; pass < 2 && best < 0; pass++) {
    const minCos = pass === 0 ? 0.7 : 0.2;
    for (let i = 0; i < 22; i++) {
      const q = m.players[i];
      if (q.team !== p.team || q === p || q.sentOff || q.action === ACT.FALL) continue;
      const ex = q.x + q.vx * 0.5 - p.x, ez = q.z + q.vz * 0.5 - p.z;
      const d = len(ex, ez);
      if (d < 2.5 || d > 60) continue;
      // On vise le coéquipier là où on le voit, ou là où sa course le mène : le plus favorable.
      const nx = q.x - p.x, nz = q.z - p.z, nd = len(nx, nz) || 1;
      const cos = Math.max((ex * dx + ez * dz) / d, (nx * dx + nz * dz) / nd);
      if (cos < minCos) continue;
      let s = -Math.acos(clamp(cos, -1, 1)) * 5;
      s -= Math.abs(d - want) / Math.max(want, 14) * 1.1;
      s -= laneRisk(m, p.x, p.z, p.x + ex, p.z + ez, p.team) * 1.25;
      s += Math.min(openness(m, q), 6) * 0.07;
      if (q.role === 'GK') s -= 0.7;
      if (through) s += clamp((q.x - p.x) * d0 / 20, -0.6, 0.8);
      if (m.config.offside && isOffsideNow(m, q)) s -= 1.2;
      if (s > bestS) { bestS = s; best = q.id; }
    }
  }
  return best;
}

export function offsideLine(m, team) {
  const d = m.dir(team);
  let last = -999, second = -999;
  for (let i = 0; i < 22; i++) {
    const q = m.players[i];
    if (q.team === team || q.sentOff) continue;
    const u = q.x * d;
    if (u > last) { second = last; last = u; } else if (u > second) second = u;
  }
  return Math.max(second, m.ball.x * d, 0);
}

export function isOffsideNow(m, q) {
  return q.x * m.dir(q.team) > offsideLine(m, q.team) + 0.2;
}

// Vitesse initiale d'une passe au sol pour arriver à `ve` après `D` mètres.
function groundSpeed(m, D, ve) {
  const mu = m.ball.wet ? 1.5 : 2.3;
  const v = Math.sqrt(Math.max(0, (Math.exp(2 * ROLL_K * D) * (mu + ROLL_K * ve * ve) - mu) / ROLL_K));
  return clamp(v, 6, 31);
}

// Passe au sol. `targetId` peut valoir -1 (ballon dans l'espace selon la direction).
// `aide` : 1, le ballon va où le jeu l'a calculé ; moins, il part d'autant vers le point visé par le joueur.
export function doPass(m, p, targetId, dx, dz, power, through, driven = false, aide = 1) {
  const d0 = m.dir(p.team);
  const b = m.ball;
  let tx, tz;
  const q = targetId >= 0 ? m.players[targetId] : null;
  // Passe appuyée : arrive beaucoup plus vite, plus difficile à couper mais à contrôler.
  const ve = 7.8 + power * 4.5 + (driven ? 5 : 0);
  if (q) {
    let t = 0.5;
    tx = q.x; tz = q.z;
    for (let k = 0; k < 3; k++) {
      const lead = Math.min(t, 1.6) * 0.92;
      tx = q.x + q.vx * lead;
      tz = q.z + q.vz * lead;
      if (through) {
        const run = 3.5 + power * 9;
        tx += d0 * run;
        tz += q.vz * 0.3 - q.z * 0.05;
      }
      const D = len(tx - b.x, tz - b.z);
      t = D / ((groundSpeed(m, D, ve) + ve) * 0.5);
    }
    if (through) { tx = clamp(tx, -HALF_L + 6, HALF_L - 6); }
    if (aide < 1) { const D = 9 + power * 30 + (through ? 7 : 0); tx = lerp(b.x + dx * D, tx, aide); tz = lerp(b.z + dz * D, tz, aide); }
  } else {
    const D = 9 + power * 30 + (through && aide < 1 ? 7 : 0);
    tx = b.x + dx * D; tz = b.z + dz * D;
  }
  tx = clamp(tx, -HALF_L + 0.8, HALF_L - 0.8);
  tz = clamp(tz, -HALF_W + 0.8, HALF_W - 0.8);
  let ax = tx - b.x, az = tz - b.z;
  const D = len(ax, az) || 1;
  ax /= D; az /= D;
  if (!beginKick(m, p, ACT.PASS, driven ? KICK.driven : KICK.pass, ax, az)) return false;
  const facingBack = 1 - (ax * Math.cos(p.facing) + az * Math.sin(p.facing));
  const err = errorAngle(m, p, p.attrs.pass, 0.012 * (1 + facingBack * 0.5));
  const c = Math.cos(err), s = Math.sin(err);
  const vx = ax * c - az * s, vz = ax * s + az * c;
  let v = groundSpeed(m, D, ve);
  if (p.human < 0) v *= 1 + m.rng.gauss() * m.diff[p.team].passErr * 0.8;
  b.kick(vx * v, 0, vz * v, 0, 0);
  // Lancé par-dessus l'épaule : il part tendu de la main, touche le sol en route et finit en roulant.
  if (p.action === ACT.RELANCE && p.actionY === 1) b.vy = 1.5;
  else b.y = Math.min(b.y, 0.2);
  finishPass(m, p, q, tx, tz, D / ((v + ve) * 0.5), 'pass', through ? 1 : 0);
  return true;
}

function finishPass(m, p, q, tx, tz, flight, type, value) {
  m.pass.active = true; m.pass.from = p.id; m.pass.team = p.team; m.pass.t = 0; m.pass.tete = type === 'headpass';
  m.stats[p.team].passes++;
  m.receiver = q ? q.id : -1;
  m.receiverT = q ? flight + 1.2 : 0;
  m.receiverX = tx; m.receiverZ = tz;
  m.shot.active = false;
  m.emit(type, p.team, p.id, q ? q.id : -1, value);
}

// Balle levée vers (tx,tz) avec hauteur d'arrivée `endY` en `T` secondes.
function loft(m, tx, tz, T, endY, curl) {
  const b = m.ball;
  let ax = tx - b.x, az = tz - b.z;
  const D = len(ax, az) || 1;
  ax /= D; az /= D;
  const vh = (Math.exp(AIR_K * D) - 1) / (AIR_K * T);
  const vy = ((endY - b.y) + 0.5 * GRAVITY * T * T) / T * (1 + AIR_K * D * 0.45);
  // Effet léger : on vise à côté pour que la courbe revienne sur la cible.
  const off = curl !== 0 ? -curl * 0.16 * 0.42 * T : 0;
  const c = Math.cos(off), s = Math.sin(off);
  b.kick((ax * c - az * s) * vh, vy, (ax * s + az * c) * vh, curl, 0);
}

function boxTarget(m, p) {
  const d0 = m.dir(p.team);
  let best = null, bestS = -1e9;
  for (let i = 0; i < 22; i++) {
    const q = m.players[i];
    if (q.team !== p.team || q === p || q.sentOff || q.role === 'GK') continue;
    const u = q.x * d0;
    if (u < HALF_L - 22 || Math.abs(q.z) > 19) continue;
    const s = Math.min(openness(m, q), 5) * 0.25 - Math.abs(HALF_L - 9 - u) * 0.07 - Math.abs(q.z) * 0.035
      + (q.attrs.head - 70) * 0.02 + m.rng.next() * 0.3;
    if (s > bestS) { bestS = s; best = q; }
  }
  return best;
}

export function inCrossZone(m, p) {
  return p.x * m.dir(p.team) > 24 && Math.abs(p.z) > 13;
}

// Touche H / M en attaque : centre depuis les ailes, sinon passe lobée.
export function doLob(m, p, targetId, dx, dz, power, forceCross = false, course = false, aide = 1) {
  const d0 = m.dir(p.team);
  const b = m.ball;
  const cross = forceCross || (inCrossZone(m, p) && aide > 0);
  let q = null, tx, tz, T, endY, curl = 0, type = 'lob';
  if (cross) {
    type = 'cross';
    q = targetId >= 0 ? m.players[targetId] : boxTarget(m, p);
    if (q) {
      tx = q.x + q.vx * 0.6 + d0 * 0.6; tz = q.z + q.vz * 0.6;
    } else {
      tx = d0 * (HALF_L - 9); tz = -Math.sign(b.z || 1) * 3;
    }
    // La puissance déplace le point de chute : court = premier poteau, long = second.
    tz += (power - 0.5) * -6 * Math.sign(b.z || 1);
    tx = d0 * clamp(tx * d0, HALF_L - 18, HALF_L - 4.5);
    tz = clamp(tz, -12, 12);
    const D = len(tx - b.x, tz - b.z);
    T = clamp(0.6 + D * 0.026, 0.8, 1.7);
    endY = 1.55;
    curl = (b.z > 0 ? 1 : -1) * d0 * 0.55;
  } else {
    q = targetId >= 0 ? m.players[targetId] : null;
    if (q) {
      const D = len(q.x - b.x, q.z - b.z);
      T = clamp(0.55 + D * 0.028, 0.8, 2.1);
      // `course` : par-dessus la défense, devant lui.
      tx = q.x + q.vx * T * 0.8 + d0 * (course ? 7 : 1.5); tz = q.z + q.vz * T * 0.8;
      if (aide < 1) { const L = 14 + power * 36; tx = lerp(b.x + dx * L, tx, aide); tz = lerp(b.z + dz * L, tz, aide); }
    } else {
      const D = 14 + power * 36;
      tx = b.x + dx * D; tz = b.z + dz * D;
      T = clamp(0.55 + D * 0.028, 0.8, 2.2);
    }
    tx = clamp(tx, -HALF_L + 2, HALF_L - 3);
    tz = clamp(tz, -HALF_W + 1.5, HALF_W - 1.5);
    endY = 0.25;
  }
  let ax = tx - b.x, az = tz - b.z;
  const D = len(ax, az) || 1;
  ax /= D; az /= D;
  if (!beginKick(m, p, ACT.LOB, KICK.lob, ax, az)) return false;
  const err = errorAngle(m, p, p.attrs.pass, 0.022);
  const c = Math.cos(err), s = Math.sin(err);
  const k = 1 + m.rng.gauss() * (p.human >= 0 ? 0.025 : 0.02 + m.diff[p.team].passErr * 0.7);
  const ex = b.x + (ax * c - az * s) * D * k, ez = b.z + (ax * s + az * c) * D * k;
  loft(m, ex, ez, T, endY, curl);
  finishPass(m, p, q, tx, tz, T, type, 0);
  return true;
}

// Échelle de la jauge de tir : ce que donne chaque force, au sol comme en l'air.
//   appui bref : frappe faible, au sol, qui meurt en 15 à 25 m ; milieu : tir placé, 20 à 24 m/s ;
//   haut : frappe lourde, 28 à 32 m/s, plus haute et moins précise ; au-delà de TROP : elle s'envole souvent.
export const FAIBLE = 0.3, TROP = 0.9;
export const forceTir = (power) => 9 + 24 * power;
// Hauteur visée dans le but selon la force (m).
export const hauteurTir = (power) => (power < 0.34 ? 0.15 + power : power < 0.75 ? 0.5 + (power - 0.34) * 2 : 1.32 + (power - 0.75) * 3.2);
export const ZONE_TIR = 35;      // au-delà (ou dos au but), la touche tir est une longue frappe

// Frappe. `aimZ` : point visé sur la ligne de but (m) ; `power` 0..1 ; `finesse` : enroulé.
// `rasant` : second appui sur Tir, le ballon reste au ras du sol.
export function doShot(m, p, aimZ, power, finesse, kind = 'foot', rasant = false) {
  const chip = kind === 'chip';
  const d0 = m.dir(p.team);
  const b = m.ball;
  const gx = d0 * HALF_L;
  const dist = len(gx - b.x, b.z);
  const volley = kind === 'volley' || (!chip && b.y > 0.45);
  const sinceRestart = m.restart && m.restart.fresh ? m.restart.type : null;

  let tz = clamp(aimZ, -GOAL_HALF_W + 0.25, GOAL_HALF_W - 0.25);
  let ty = hauteurTir(power);
  let speed = forceTir(power) + (p.attrs.power - 75) * 0.07;
  let curl = 0;
  const side = Math.sign(tz - b.z * 0.25) || 1;
  if (finesse) {
    speed *= 0.93;
    // Le ballon part vers l'extérieur et revient vers la cible.
    curl = -side * d0 * 1.25;
    ty = Math.max(0.6, Math.min(ty, 1.9));
  }

  // Piqué : le ballon passe par-dessus le gardien sorti et retombe.
  let chipT = 0;
  if (chip) {
    chipT = clamp(0.55 + dist * 0.045 + power * 0.25, 0.7, 1.9);
    ty = 0.9 + power * 0.9;
    speed = dist / chipT;
  } else if (power > TROP) {
    // Trop de force : le corps part en arrière. De près, le ballon passe presque toujours au-dessus.
    ty += (power - TROP) * m.rng.range(-8, 28) * clamp(1.35 - dist / 40, 0.6, 1.05);
  }

  // Équilibre : frapper en pivotant ou en pleine course dégrade la précision.
  let ax = gx - b.x, az = tz - b.z;
  const al = len(ax, az) || 1;
  ax /= al; az /= al;
  const turn = Math.abs(angleDiff(Math.atan2(az, ax), p.facing));
  const press = pressureOn(m, p, 2.4);
  const human = p.human >= 0;
  const diff = m.diff[p.team];
  let sig = 0.026 * (1.95 - p.attrs.shot / 90);
  sig *= 1 + Math.max(0, dist - 11) / 26;
  sig *= 1 + press * 0.75;
  sig *= 1 + Math.max(0, turn - 0.9) * 0.55;
  if (len(p.vx, p.vz) > 7) sig *= 1.2;
  if (volley) sig *= 1.55;
  sig *= 0.75 + 0.45 * power;                      // plus c'est fort, moins c'est précis
  if (power > 0.82) sig *= 1 + (power - 0.82) * 3.5;
  if (finesse) sig *= 0.82;
  sig *= human ? 0.82 : diff.shotErr;
  // Frappe lointaine bien dosée par un joueur : elle garde plus de précision. Rien ne change sous 20 m.
  const loin = human && !chip && !volley ? clamp((dist - 20) / 4, 0, 1) * clamp((power - 0.45) / 0.2, 0, 1) * clamp((0.93 - power) / 0.05, 0, 1) : 0;
  sig *= 1 - 0.4 * loin;
  if (m.ball.wet) sig *= 1.1;
  sig *= imprecis(p);
  if (turn > 1.9) speed *= 0.8;

  const timing = volley ? KICK.volley : chip ? KICK.chip : KICK.shot;
  if (!beginKick(m, p, volley ? ACT.VOLLEY : ACT.SHOOT, timing, ax, az)) return false;

  // La vitesse au départ est celle de la jauge ; la durée du vol compte la résistance de l'air.
  const T = chip ? chipT : (Math.exp(AIR_K * al) - 1) / (AIR_K * speed);
  const errA = m.rng.gauss() * sig;
  const errV = m.rng.gauss() * sig * 0.85 + (press > 0.6 ? m.rng.range(0, 0.02) : 0);
  const off = (curl !== 0 ? -curl * 0.16 * 0.46 * T : 0) + errA;
  const c = Math.cos(off), s = Math.sin(off), vh = chip ? speed * (1 + AIR_K * al * 0.5) : speed;
  const vx = (ax * c - az * s) * vh, vz = (ax * s + az * c) * vh;
  // Frappe lointaine appuyée : elle plonge en fin de course ; il faut alors viser plus haut au départ.
  const dip = !chip && !finesse && power > 0.62 && dist > 19 ? 2 + (power - 0.62) * 8 : 0;
  let vy = ((ty - b.y) + 0.5 * (GRAVITY + dip) * T * T) / T;
  // Une frappe n'est pas un lob : trop faible pour la distance, elle retombe avant le but.
  if (!chip) vy = Math.min(vy, speed * (power < 0.15 ? 0 : 0.05 + 0.32 * power));
  vy += errV * speed;
  if (!chip && (power < 0.15 || (ty < 0.5 && dist < 16)) && b.y < 0.3) vy = Math.max(0, errV * speed * (power < 0.15 ? 0.3 : 1)) + (power < 0.15 ? 0 : 0.4);
  b.kick(vx, rasant ? auSol(m) : vy, vz, curl, rasant ? 0 : dip);
  m.shot.rasable = false; m.shot.force = power;
  if (rasant && power > TROP) devier(m, b);

  m.pass.active = false;
  m.receiver = -1;
  const onTarget = predictOnTarget(m, d0);
  m.shot.active = true; m.shot.by = p.id; m.shot.team = p.team; m.shot.t = 0;
  m.shot.onTarget = onTarget; m.shot.blocked = false;
  m.stats[p.team].shots++;
  p.shots++;
  if (onTarget) { m.stats[p.team].onTarget++; p.onTarget++; }
  if (sinceRestart === 'penalty') m.emit('penaltyshot', p.team, p.id, -1, onTarget ? 1 : 0);
  m.emit('shot', p.team, p.id, -1, Math.round(dist), b.x, b.z);
  return true;
}

// Tir rasant. Le ballon part au pied à peine le bouton relâché : le second appui compte encore juste après, tant qu'il n'a pas quitté
// le joueur. Il garde sa direction et sa vitesse, il ne monte plus.
const RASER = 0.11;           // après la frappe (s)
const auSol = (m) => m.rng.range(0.2, 1.1);
const devier = (m, b) => { const a = m.rng.range(-0.14, 0.14), c = Math.cos(a), s = Math.sin(a), x = b.vx; b.vx = x * c - b.vz * s; b.vz = x * s + b.vz * c; };      // trop fort : au sol non plus, il ne va pas où l'on veut
export function raser(m, p) {
  if (p.plan) { if (!p.plan.tir) return false; p.plan.tir.rasant = true; return true; }
  const s = m.shot, b = m.ball;
  if (!s.active || !s.rasable || s.by !== p.id || s.t > RASER || m.lastTouch !== p.id || b.goalSide || b.outKind) return false;
  s.rasable = false;
  b.vy = Math.min(b.vy, b.y > 0.3 ? -0.6 : auSol(m)); b.dip = 0;
  if (s.force > TROP) devier(m, b);
  const on = predictOnTarget(m, m.dir(p.team));
  if (on !== s.onTarget) { const d = on ? 1 : -1; s.onTarget = on; m.stats[p.team].onTarget += d; p.onTarget += d; }
  return true;
}

// Feinte de tir ou de centre : il arme, et ne frappe pas. Un défenseur de l'ordinateur devant lui tend la jambe, le gardien
// peut se figer. Répétée, elle trompe de moins en moins.
const MORD = [0.8, 0.6, 0.42], FIGE = [0.6, 0.4, 0.25];      // Amateur, Pro, Légende
export function feinter(m, p, type) {
  const b = m.ball, tir = type === 'shoot', d0 = m.dir(p.team);
  if (m.owner !== p.id || m.locked(p) || p.action === ACT.FEINTE || p.plan || len(b.x - p.x, b.z - p.z) > 1.75 || b.y > 0.6) return false;
  const gx = d0 * HALF_L - p.x, gz = -p.z, g = len(gx, gz) || 1, but = tir && g < ZONE_TIR;
  const dx = but ? gx / g : Math.cos(p.facing), dz = but ? gz / g : Math.sin(p.facing);
  m.setAction(p, ACT.FEINTE, 0.36, dx, dz);
  p.actionY = tir ? 1 : 0; p.contact = 0.2;
  p.feinteN = m.time - p.feinteT < 5 ? p.feinteN + 1 : 0; p.feinteT = m.time;
  const cru = (tir && !but ? 0.4 : 1) / (1 + p.feinteN);
  let mordu = -1;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const o = m.players[i];
    if (o.sentOff || o.human >= 0 || o.action !== ACT.NONE || o.stun > 0) continue;
    const x = o.x - p.x, z = o.z - p.z, d = len(x, z) || 1, id = m.diff[o.team].id;
    if (o.role === 'GK') { if (but && g < 25 && m.rng.chance(FIGE[id] * cru)) o.stun = 0.4; continue; }
    if (d > 5 || (x * dx + z * dz) / d < -0.2 || !m.rng.chance(MORD[id] * cru * (d < 2.2 ? 1 : d < 3.5 ? 0.8 : 0.45))) continue;
    m.setAction(o, ACT.TACKLE, 0.42, -x / d, -z / d);
    o.resolved = true;            // la jambe est tendue vers rien : ni tacle, ni faute
    o.vx *= 0.4; o.vz *= 0.4;
    o.stun = 0.45; o.tackleCd = Math.max(o.tackleCd, 0.6); o.touchCd = Math.max(o.touchCd, 0.35);
    mordu = o.id;
  }
  m.emit('feinte', p.team, p.id, mordu, tir ? 1 : 0);
  return true;
}

// Longue frappe, loin du but ou dos au but : dans la direction tenue, de 15 à plus de 60 m selon la force.
export function doLong(m, p, dx, dz, power) {
  const b = m.ball;
  if (!beginKick(m, p, ACT.SHOOT, KICK.shot, dx, dz)) return false;
  const err = errorAngle(m, p, p.attrs.pass, 0.024) * (power > TROP ? 1.8 : 1), c = Math.cos(err), s = Math.sin(err);
  const ax = dx * c - dz * s, az = dx * s + dz * c;
  if (power < 0.2) { const v = forceTir(power); b.kick(ax * v, 0, az * v, 0, 0); }
  else {
    const D = 4 + 46 * power;
    loft(m, b.x + ax * D, b.z + az * D, clamp(0.6 + D * 0.044, 1.2, 3.2), 0.2, 0);
  }
  m.pass.active = false; m.shot.active = false; m.receiver = -1;
  m.emit('clear', p.team, p.id);
  return true;
}

export function predictOnTarget(m, d0) {
  const q = m.predBall, b = m.ball;
  q.x = b.x; q.y = b.y; q.z = b.z; q.vx = b.vx; q.vy = b.vy; q.vz = b.vz;
  q.curl = b.curl; q.dip = b.dip; q.goalSide = 0; q.outKind = 0; q.outside = false;
  const n = q.netHit.seq;
  let on = false;
  for (let i = 0; i < 90; i++) {
    q.step(1 / 30);
    if (q.goalSide !== 0) { on = q.goalSide === d0; break; }
    if (q.outKind !== 0 || q.hitPost > 0 || q.vx * d0 < 1) break;
  }
  q.netHit.seq = n;
  return on;
}

// Tête : but, déviation vers un partenaire ou dégagement.
export function doHeader(m, p, mode, aimZ, vers = -1) {
  const d0 = m.dir(p.team);
  const b = m.ball;
  let tx, tz, speed, ty;
  let target = -1;
  if (mode === 'shot') {
    tx = d0 * HALF_L; tz = clamp(aimZ, -3.2, 3.2); ty = m.rng.range(0.2, 1.5);
    speed = 13 + (p.attrs.head - 75) * 0.08 + m.rng.range(0, 3);
  } else if (mode === 'pass') {
    target = vers >= 0 ? vers : choosePassTarget(m, p, Math.cos(p.facing), Math.sin(p.facing), 0.2, false);
    const q = target >= 0 ? m.players[target] : null;
    tx = q ? q.x + q.vx * 0.5 : p.x + d0 * 9; tz = q ? q.z + q.vz * 0.5 : p.z;
    // Remise de la tête courte et rabattue vers le sol.
    const reachD = len(tx - b.x, tz - b.z);
    if (reachD > 9) { tx = b.x + (tx - b.x) * 9 / reachD; tz = b.z + (tz - b.z) * 9 / reachD; }
    ty = 0.1; speed = 12;
  } else {
    tx = p.x + d0 * 22; tz = p.z + Math.sign(p.z || 1) * m.rng.range(4, 14); ty = 3; speed = 15;
  }
  let ax = tx - b.x, az = tz - b.z;
  const al = len(ax, az) || 1;
  ax /= al; az /= al;
  if (!beginKick(m, p, ACT.HEADER, KICK.header, ax, az)) return false;
  m.lastHeader = m.time;
  p.actionY = Math.max(0, b.y - 1.75);
  const sig = 0.06 * (1.9 - p.attrs.head / 90) * (1 + pressureOn(m, p, 2) * 0.8) * (p.human >= 0 ? 0.85 : m.diff[p.team].shotErr) * imprecis(p);
  const e = m.rng.gauss() * sig;
  const c = Math.cos(e), s = Math.sin(e);
  const T = al / speed;
  const vy = clamp(((ty - b.y) + 0.5 * GRAVITY * T * T) / T + m.rng.gauss() * sig * speed * 0.6, -7, 8);
  b.kick((ax * c - az * s) * speed, vy, (ax * s + az * c) * speed, 0, 0);
  m.emit('header', p.team, p.id, target, mode === 'shot' ? 1 : 0);
  if (mode === 'shot') {
    m.pass.active = false;
    const on = predictOnTarget(m, d0);
    m.shot.active = true; m.shot.by = p.id; m.shot.team = p.team; m.shot.t = 0; m.shot.onTarget = on; m.shot.blocked = m.shot.rasable = false;
    m.stats[p.team].shots++; p.shots++;
    if (on) { m.stats[p.team].onTarget++; p.onTarget++; }
    m.emit('shot', p.team, p.id, -1, Math.round(al), b.x, b.z);
  } else if (mode === 'pass') {
    finishPass(m, p, target >= 0 ? m.players[target] : null, tx, tz, T, 'headpass', 0);
  } else {
    m.emit('clear', p.team, p.id);
  }
  return true;
}

// Cherche un joueur capable de jouer un ballon en hauteur (tête ou volée). Le geste part
// un instant avant le contact, sur la position que le ballon aura alors.
export function aerialChance(m) {
  const b = m.ball;
  const lead = KICK.header.contact;
  const bx = b.x + b.vx * lead, bz = b.z + b.vz * lead, by = b.y + b.vy * lead - 0.5 * GRAVITY * lead * lead;
  if (by < 0.85 || by > 2.75 || m.time - m.lastHeader < 0.15) return false;      // une tête à la fois
  let best = null, bestD = 1.05;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.sentOff || p.interdit || p.plan || p.kickCd > 0 || p.touchCd > 0 || p.role === 'GK') continue;
    if (p.action === ACT.FALL || p.action === ACT.SLIDE || (p.human < 0 && m.keeperOf(p.team).gk.prend > 0)) continue;
    const dx = p.x + p.vx * lead - bx, dz = p.z + p.vz * lead - bz;
    if (dx > 1.2 || dx < -1.2 || dz > 1.2 || dz < -1.2) continue;
    let d = len(dx, dz);
    if (m.receiver === p.id) d -= 0.25;
    if (p.human >= 0 && m.seats[p.human].buffer.type) d -= 0.3;
    if (d < bestD) { bestD = d; best = p; }
  }
  if (!best) return false;
  const p = best;
  // Un ballon qui monte encore vite (départ de centre) ne se joue pas de la tête.
  if (b.vy > 2.5 && m.receiver !== p.id) return false;
  const d0 = m.dir(p.team);
  const goalDist = len(d0 * HALF_L - p.x, p.z);
  const ownDist = len(-d0 * HALF_L - p.x, p.z);
  // Ordre mémorisé d'un joueur : sa jauge part avec la frappe, sa passe va au receveur marqué.
  const seat = p.human >= 0 ? m.seats[p.human] : null, ordre = seat ? seat.buffer.type : '', cible = seat && ordre ? seat.cible : -1;
  const parti = () => { if (ordre) frapper(seat, p); };
  const head = (mode, aim) => {
    const ok = startKick(m, p, ACT.HEADER, KICK.header, Math.cos(p.facing), Math.sin(p.facing), () => { parti(); doHeader(m, p, mode, aim, mode === 'pass' ? cible : -1); }, { guide: false, maxY: 3 });
    if (ok) p.actionY = Math.max(0, by - 1.75);      // hauteur de la détente
    return ok;
  };
  const volley = (aim, power, vers = Math.atan2(aim - p.z, d0 * HALF_L - p.x)) => startKick(m, p, ACT.VOLLEY, KICK.volley, Math.cos(vers), Math.sin(vers), () => { parti(); doShot(m, p, aim, power, false, 'volley'); }, { guide: false, maxY: 2 });
  if (seat) {
    const buf = seat.buffer;
    if (buf.type === 'shoot') {
      const inp = m.inputs[p.human];
      const aim = Math.abs(inp.z) > 0.3 ? inp.z * 3 : -Math.sign(p.z || 1) * 2.2;
      buf.type = '';
      if (goalDist < 24) return by < 1.35 ? volley(aim, buf.power) : head('shot', aim);
      return head('clear', 0);
    }
    if (buf.type === 'pass' || buf.type === 'lob') { buf.type = ''; return head('pass', 0); }
    // Sans ordre : contrôle de la poitrine si le ballon descend doucement.
    if (by < 1.5 && len(b.vx, b.vz) < 14) return false;
    if (by > 1.5 && by < 2.4) return head(ownDist < 28 ? 'clear' : 'pass', 0);
    return false;
  }
  let marked = false;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const o = m.players[i];
    if (!o.sentOff && len(o.x - p.x, o.z - p.z) < 2.6) { marked = true; break; }
  }
  // Loin des buts et sans adversaire, on laisse le ballon retomber pour le contrôler.
  if (goalDist >= 17 && ownDist >= 30 && (!marked || by < 1.6 || m.time - m.lastHeader < 1.4)) return false;
  if (ownDist < 30 && by < 1.3 && !marked) return false;
  if (by < 1.25) {
    // Reprise de volée près du but, sinon on laisse le contrôle se faire.
    if (goalDist < 17 && Math.abs(p.z) < 14 && m.lastTeam === p.team && m.rng.chance(0.55)) return volley(aimAway(m, p), 0.55);
    return false;
  }
  // Sans joueur dans le match : de plus de 11 m une tête ne marque presque jamais, il remet une fois sur deux à un partenaire.
  if (goalDist < 11 || (goalDist < 17 && (m.seats.length || m.rng.chance(0.5)))) return head('shot', aimAway(m, p));
  if (ownDist < 30) return head('clear', 0);
  return head('pass', 0);
}

export function aimAway(m, p) {
  const k = m.keeperOf(1 - p.team);
  let side = k.z > p.z * 0.15 ? -1 : 1;
  if (m.rng.chance(m.diff[p.team].keeperErr * 0.6)) side = -side;
  return side * (GOAL_HALF_W - 0.45 - m.rng.next() * 0.65);
}

// Côte à côte avec le porteur, lancé dans la même direction : c'est une charge à l'épaule.
function shoulderTarget(m, p) {
  const o = m.owner >= 0 ? m.players[m.owner] : null;
  if (!o || o.team === p.team || o.action === ACT.FALL) return null;
  const dx = o.x - p.x, dz = o.z - p.z, d = len(dx, dz);
  if (d > 1.3 || d < 0.05) return null;
  const vp = len(p.vx, p.vz), vo = len(o.vx, o.vz);
  if (vp < 2.5 || vo < 2.5) return null;
  if ((p.vx * o.vx + p.vz * o.vz) / (vp * vo) < 0.75) return null;
  return Math.abs(dx * o.vx + dz * o.vz) / (d * vo) < 0.65 ? o : null;
}

export function doTackle(m, p, slide) {
  if (p.tackleCd > 0 || p.sentOff || m.locked(p) || p.action === ACT.HEADER) return false;
  const b = m.ball;
  p.plan = null;
  // Se jeter coup sur coup déséquilibre : chaque tacle rapproché du précédent coûte plus cher.
  p.tackleRep = Math.min(2, p.tackleLoad);
  p.tackleLoad = Math.min(3, p.tackleLoad + 1);
  const side = slide ? null : shoulderTarget(m, p);
  if (side) {
    const dx = side.x - p.x, dz = side.z - p.z, d = len(dx, dz) || 1;
    m.setAction(p, ACT.SHOULDER, 0.42, dx / d, dz / d);
    p.tackleCd = 0.8;
    m.emit('tacklestart', p.team, p.id, side.id, 2);
    return true;
  }
  if (!slide) { piquer(m, p); m.emit('tacklestart', p.team, p.id, -1, 0); return true; }
  glisser(m, p);
  m.emit('tacklestart', p.team, p.id, -1, 1);
  return true;
}

const MANQUE = { debout: 0.42, pose: 0.17, glisse: 0.95 };      // tacle dans le vide : le temps de reprendre ses appuis, ou de se relever (s)

// Ce que coûte, par tacle rapproché : temps de déséquilibre en plus, netteté du contact en moins.
const REPEAT = Object.freeze({ down: 0.45, grip: 0.22 });
export const TACKLE_RECOVERY = 2.2;      // secondes pour retrouver ses appuis, par tacle

// Tacle dans le vide : le temps de se relever ou de reprendre ses appuis.
function missTackle(m, p, jete = 0, slide = false) {
  p.resolved = true;
  const c = m.owner >= 0 && m.players[m.owner].team !== p.team ? m.players[m.owner] : null;
  const down = (slide ? MANQUE.glisse : pose(m, p, c) ? MANQUE.pose : MANQUE.debout) + REPEAT.down * p.tackleRep + 0.35 * jete;
  p.actionDur = Math.max(p.actionDur, p.actionT + down);
  p.tackleCd = Math.max(p.tackleCd, down + 0.25);
  m.emit('tacklemiss', p.team, p.id, -1, slide ? 1 : 0);
}

function resolveShoulder(m, p) {
  const b = m.ball;
  const o = m.owner >= 0 ? m.players[m.owner] : null;
  p.resolved = true;
  if (!o || o.team === p.team || len(o.x - p.x, o.z - p.z) > 1.5) { m.emit('tacklemiss', p.team, p.id, -1, 2); return; }
  // Charge dans le dos : ce n'est plus épaule contre épaule.
  const behind = ((p.x - o.x) * Math.cos(o.facing) + (p.z - o.z) * Math.sin(o.facing)) < -0.55;
  if (behind && m.rng.chance(0.5)) { foulCheck(m, p, o, false, 1); return; }
  let q = 0.46 + (p.attrs.power - o.attrs.power) * 0.012 + (p.attrs.def - o.attrs.tech) * 0.004
    + (len(p.vx, p.vz) - len(o.vx, o.vz)) * 0.05;
  q -= FORMES.notes * 0.016 * (p.forme - o.forme);      // la forme du jour ne joue pas dans une charge : 0,012 sur la puissance, 0,004 sur la défense et la technique
  if (p.human < 0) q *= 0.8 + 0.08 * m.diff[p.team].id;
  q *= force(p, o);
  q -= REPEAT.grip * p.tackleRep;
  if (m.rng.chance(clamp(q, 0.05, 0.85)) && controlTouch(m, p)) {
    const vp = len(p.vx, p.vz) || 1;
    b.vx = p.vx + (p.vx / vp) * 1.2; b.vz = p.vz + (p.vz / vp) * 1.2; b.vy = 0;
    p.touchCd = 0.12;
    o.touchCd = 0.6; o.stun = 0.4; o.vx *= 0.55; o.vz *= 0.55;
    p.tackles++;
    m.emit('tackle', p.team, p.id, o.id, 2);
  } else {
    p.stun = 0.35 + REPEAT.down * p.tackleRep; p.vx *= 0.6; p.vz *= 0.6;
    m.emit('tacklemiss', p.team, p.id, o.id, 2);
  }
}

// L'issue d'un tacle se décide au contact : tacle debout et glissé dans defense.js.
export function updateTackles(m) {
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.resolved) continue;
    if (p.action === ACT.SHOULDER) { if (p.actionT >= 0.1) resolveShoulder(m, p); continue; }
    if (p.action === ACT.TACKLE) { if (tendreLaJambe(m, p)) toucherTacle(m, p, missTackle); continue; }
    if (p.action === ACT.SLIDE) glissade(m, p, missTackle);
  }
}

// Geste technique selon la direction demandée par rapport au corps.
export function doSkill(m, p, dx, dz) {
  if (m.owner !== p.id || m.locked(p) || p.action === ACT.SKILL) return false;
  const b = m.ball;
  if (len(b.x - p.x, b.z - p.z) > 1.7 || b.y > 0.6) return false;
  const fx = Math.cos(p.facing), fz = Math.sin(p.facing);
  const l = len(dx, dz);
  let kind = 0;      // 0 passement de jambes, 1 crochet, 2 grand pont, 3 retourné (semelle)
  if (l > 0.3) {
    dx /= l; dz /= l;
    const dot = dx * fx + dz * fz;
    kind = dot > 0.7 ? 2 : dot < -0.5 ? 3 : 1;
  }
  let opp = null, od = 3.4;
  for (let i = 0; i < 22; i++) {
    const o = m.players[i];
    if (o.team === p.team || o.sentOff) continue;
    const d = len(o.x - p.x, o.z - p.z);
    if (d < od) { od = d; opp = o; }
  }
  p.piedT = 0;                 // le geste remplace la touche annoncée
  m.setAction(p, ACT.SKILL, 0.34, kind === 0 ? fx : dx, kind === 0 ? fz : dz);
  p.actionY = kind;
  if (kind === 1) {
    b.vx = dx * 5.6 + p.vx * 0.3; b.vz = dz * 5.6 + p.vz * 0.3;
    p.vx = dx * 5.2; p.vz = dz * 5.2;
    p.facing = Math.atan2(dz, dx);
  } else if (kind === 2) {
    const sp = Math.max(len(p.vx, p.vz), 4);
    b.vx = fx * (sp + 5.5); b.vz = fz * (sp + 5.5);
    p.vx = fx * (sp + 1.2); p.vz = fz * (sp + 1.2);
  } else if (kind === 3) {
    b.vx = dx * 4; b.vz = dz * 4;
    p.vx = dx * 3.5; p.vz = dz * 3.5;
    p.facing = Math.atan2(dz, dx);
  }
  p.touchCd = 0.18;
  if (opp) {
    const q = 0.55 + (p.attrs.tech - opp.attrs.def) * 0.012 - (opp.human < 0 ? m.diff[opp.team].id * 0.1 : 0);
    if (m.rng.chance(clamp(q, 0.15, 0.85))) {
      opp.stun = 0.45; opp.tackleCd = Math.max(opp.tackleCd, 0.5); opp.touchCd = Math.max(opp.touchCd, 0.35);
      m.emit('skill', p.team, p.id, opp.id, kind);
    }
  }
  return true;
}
