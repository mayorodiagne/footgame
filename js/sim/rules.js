// Lois du jeu et déroulement : remises en jeu, hors-jeu, fautes, cartons, buts,
// périodes, temps additionnel, prolongation et tirs au but.
import { avancerElan, avecElan, lancerElan, poserElan, reglable, reglerElan, tenirElan } from './elan.js';
import {
  DT, HALF_L, HALF_W, GOAL_HALF_W, GOAL_H, BOX_DEPTH, BOX_HALF_W, SPOT_DIST, CIRCLE_R,
  BALL_R, GRAVITY, ACT,
} from './constants.js';
import { clamp, len } from '../core/math.js';
import { anchor } from './ai.js';
import {
  doPass, doLob, doLong, TROP, ZONE_TIR, forceTir, doShot, choosePassTarget, markOffside, predictOnTarget, openness,
} from './actions.js';
import { controlTouch, deflectTouch } from './possession.js';
import { assignSeat, bestSwitch, chargeDuration, viserBut, retenirForce } from './control.js';
import { fauteAtelier } from './entrainement.js';
import { fatiguer, imprecis, souffler } from './forme.js';
import { GESTE } from './parades.js';
import { annuler, arretDuJeu, ecouterOffres, enAttente, faireChangements, fermerOffres, fermerScene, onLit, onRepond, ouvrirScene, rendreOffres, suivreScene } from './banc.js';

const DECIDE = 10.8;             // coup franc, sortie de but : il court au plus tard à ce moment, même si le joueur règle encore (s)
export const GOAL_FLAGS = { OPENER: 1, EQUALIZER: 2, GOAHEAD: 4, LATE: 8, OWN: 16, BIGLEAD: 32, EXTEND: 64, REDUCE: 128 };
const PERIOD_END = [0, 45, 90, 105, 120];
const PERIOD_START = [0, 0, 45, 90, 105];
export const HALFTIME_TIME = 9;
export const GOAL_TIME = 4.2;

export function ensureState(m) {
  if (m.pendingOffside) return;
  m.pendingOffside = { active: false, pid: -1, t: 0, x: 0, z: 0 };
  m.adv = { active: false, t: 0, team: 0, x: 0, z: 0, pen: false };
  m.cards = [];
  m.restart = null;
  m.restartData = { type: 'kickoff', team: 0, taker: -1, fresh: false, touched: false, indirect: false, other: false };
  m.next = { type: '', team: 0, x: 0, z: 0, delay: 1, indirect: false };
  m.goalTeam = 0; m.goalScorer = -1; m.goalX = HALF_L;
  m.stuckT = 0; m.wallT = 0; m.postSeq = false;
  m.order = [[], []];
  m.firstKickoff = 0;
}

// ------------------------------------------------------------- Remises en jeu
export function startKickoff(m, team, initial = false) {
  ensureState(m);
  if (initial) m.firstKickoff = team;
  setPiece(m, 'kickoff', team, 0, 0, false);
}

export function toDead(m, type, team, x, z, delay = 0.9, indirect = false) {
  const n = m.next;
  n.type = type; n.team = team; n.x = x; n.z = z; n.delay = delay; n.indirect = indirect;
  m.phase = 'dead';
  m.phaseT = 0;
  m.holder = -1;
  m.owner = -1;
  m.receiver = -1;
  m.pass.active = false;
  m.shot.active = false;
  m.offsideMask.fill(0);
  m.pendingOffside.active = false;
  m.adv.active = false;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.action === ACT.HOLD) p.action = ACT.NONE;
    p.ai.tx = p.x + p.vx * 0.4; p.ai.tz = p.z + p.vz * 0.4;
  }
  arretDuJeu(m, n);
}

// Le jeu va reprendre : les changements demandés d'abord, avec leur scène. Un penalty n'attend pas.
function remettre(m, type, team, x, z, indirect = false) {
  // Les cartons en attente d'abord : un second jaune annule le changement de celui qui le reçoit.
  if (type !== 'penalty' && enAttente(m)) flushCards(m);
  // En face, l'autre joueur est en train de dire oui : on lui laisse finir, la remise attend déjà (updateRules).
  if (type === 'penalty' || !enAttente(m) || onRepond(m)) { setPiece(m, type, team, x, z, indirect); return; }
  const n = m.next;
  n.type = type; n.team = team; n.x = x; n.z = z; n.indirect = indirect;
  rendreOffres(m); ouvrirScene(m);
}

function place(p, x, z, faceX, faceZ) {
  p.x = x; p.z = z; p.vx = 0; p.vz = 0;
  p.ai.tx = x; p.ai.tz = z; p.ai.runT = 0; p.ai.decisionT = 0; p.ai.ordre = '';
  if (p.action !== ACT.NONE) p.action = ACT.NONE;
  p.facing = Math.atan2(faceZ - z, faceX - x);
}

function pickTaker(m, team, scoreFn) {
  let best = -1, bs = -1e9;
  for (let i = team * 11; i < team * 11 + 11; i++) {
    const p = m.players[i];
    if (p.sentOff) continue;
    const s = scoreFn(p);
    if (s > bs) { bs = s; best = i; }
  }
  return best;
}

export function setPiece(m, type, team, x, z, indirect = false, shootout = false) {
  const sp = m.sp;
  const d = m.dir(team);
  flushCards(m);
  for (let i = 0; i < 22; i++) m.players[i].interdit = false;
  sp.type = type; sp.team = team; sp.x = x; sp.z = z; sp.t = 0; sp.indirect = indirect; sp.shootout = shootout;
  sp.aimX = d; sp.aimZ = 0; sp.aimH = 0; sp.keepX = 0; sp.keepZ = 0; sp.wall = 0; sp.montre = -2;
  m.phase = 'setpiece';
  m.phaseT = 0;
  m.holder = -1; m.owner = -1; m.receiver = -1;
  m.pass.active = false; m.shot.active = false;
  m.offsideMask.fill(0);
  m.pendingOffside.active = false;
  m.adv.active = false;
  m.stuckT = 0;
  m.restart = null;
  m.possTeam = team; m.lastTeam = team;
  m.ball.reset(x, z, type === 'throwin' ? 2.05 : BALL_R);
  m.prevBX = x; m.prevBZ = z;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    p.kickCd = 0; p.touchCd = 0; p.tackleCd = 0; p.stun = 0; p.tackleLoad = 0; p.tackleRep = 0;
    if (p.action !== ACT.NONE && p.action !== ACT.CELEBRATE) p.action = ACT.NONE;
    if (type === 'kickoff') p.action = ACT.NONE;
    p.ai.patience = 0;
  }
  for (let t = 0; t < 2; t++) { m.ai[t].pressRequest = 0; m.ai[t].runCd = 1.5; }

  arrange(m);
  poserElan(m);

  const taker = m.players[sp.taker];
  m.lastTouch = sp.taker;
  // Attribution des joueurs humains.
  let claimed = false;
  for (let i = 0; i < m.seats.length; i++) {
    const seat = m.seats[i];
    seat.charge = seat.garde = ''; seat.buffer.type = ''; seat.gants = false;
    const cur = m.players[seat.pid];
    if (seat.team === team) {
      if (!claimed) { assignSeat(m, seat, sp.taker); claimed = true; }
      else {
        const n = bestSwitch(m, seat, false);
        if (n >= 0 && n !== sp.taker) assignSeat(m, seat, n);
      }
    } else if (type === 'penalty') {
      const other = m.seats.length > 1 && m.seats[1 - i].team === seat.team && i === 1;
      if (!other) assignSeat(m, seat, (1 - team) * 11);
      else if (cur.role === 'GK') { const n = bestSwitch(m, seat, true); if (n >= 0) assignSeat(m, seat, n); }      // il avait les gants : c'est le joueur 1 qui choisit le côté
    } else if (cur.sentOff || cur.role === 'GK') {
      const n = bestSwitch(m, seat, true);
      if (n >= 0) assignSeat(m, seat, n);
    }
  }
  sp.repos = 0;
  sp.auto = taker.human >= 0 ? (avecElan(sp) ? 4.7 : 6) : type === 'penalty' ? 0.8 : type === 'kickoff' ? 1.2 : type === 'throwin' ? 0.9 : type === 'corner' ? 0.9 : 0.5;      // la course du tireur prend le reste
  if (type === 'penalty' && m.players[(1 - team) * 11].human >= 0) sp.auto = Math.max(sp.auto, 1.4);
  m.emit(type === 'penalty' && shootout ? 'so_ready' : 'restart', team, sp.taker, -1, RESTART_CODE[type], x, z);
}

export const RESTART_CODE = { kickoff: 0, throwin: 1, corner: 2, goalkick: 3, freekick: 4, penalty: 5 };

function arrange(m) {
  const sp = m.sp;
  const team = sp.team;
  const d = m.dir(team);
  const x = sp.x, z = sp.z;
  const opp = 1 - team;
  const first = team * 11, ofirst = opp * 11;

  if (sp.type === 'kickoff') {
    sp.taker = pickTaker(m, team, (p) => (p.role === 'ST' ? 100 : p.slot));
    const partner = pickTaker(m, team, (p) => (p.id === sp.taker ? -1e8 : p.slot === 7 ? 100 : p.slot));
    for (let i = 0; i < 22; i++) {
      const p = m.players[i];
      if (p.sentOff) continue;
      const pd = m.dir(p.team);
      const f = m.formation(p.slot);
      let u = p.team === team ? clamp(f.u * 0.62 - 0.2, -0.95, -0.05) : clamp(f.u * 0.55 - 0.34, -0.95, -0.2);
      let v = f.v * 0.82;
      if (p.role === 'GK') { u = -0.95; v = 0; }
      let px = u * HALF_L * pd, pz = v * HALF_W * pd;
      if (p.team !== team && len(px, pz) < CIRCLE_R + 0.6) px = -pd * (CIRCLE_R + 1);
      place(p, px, pz, 0, 0);
      p.stamina = Math.min(1, p.stamina + 0.3);
      p.essouffle = false;
    }
    place(m.players[sp.taker], -d * 0.45, 0.1, d * 10, 0);
    place(m.players[partner], -d * 1.2, d * 7, 0, 0);
    return;
  }

  if (sp.type === 'throwin') {
    sp.taker = pickTaker(m, team, (p) => {
      if (p.role === 'GK') return -1e8;
      return -len(p.x - x, p.z - z) + (p.role === 'RB' || p.role === 'LB' ? 9 : 0);
    });
    place(m.players[sp.taker], x, z + Math.sign(z) * 0.25, x + d * 4, 0);
    // Deux solutions proches, adversaires à distance réglementaire.
    let n = 0;
    for (let k = 0; k < 2; k++) {
      let best = -1, bd = 999;
      for (let i = first + 1; i < first + 11; i++) {
        const p = m.players[i];
        if (p.sentOff || i === sp.taker || p.ai.job === 'throwoffer') continue;
        const dd = len(p.x - x, p.z - z);
        if (dd < bd) { bd = dd; best = i; }
      }
      if (best >= 0) {
        const p = m.players[best];
        p.ai.job = 'throwoffer';
        const ox = clamp(x + d * (n === 0 ? 7 : -5), -HALF_L + 2, HALF_L - 2);
        place(p, ox, z - Math.sign(z) * (n === 0 ? 8 : 5), x, z);
        n++;
      }
    }
    for (let i = 0; i < 22; i++) {
      const p = m.players[i];
      if (p.team === opp && len(p.x - x, p.z - z) < 3) p.z = z - Math.sign(z) * 3.5;
    }
    return;
  }

  // Disposition de base selon la position du ballon.
  const ballU = x * d / HALF_L;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.sentOff || p.role === 'GK') continue;
    const pd = m.dir(p.team);
    anchor(m, p, p.team === team, x * pd / HALF_L, z * pd / HALF_W);
    place(p, p.ai.tx, p.ai.tz, x, z);
  }
  for (let t = 0; t < 2; t++) {
    const k = m.players[t * 11];
    if (!k.sentOff) place(k, -m.dir(t) * (HALF_L - 1.2), clamp(z * 0.08, -2, 2), x, z);
  }
  const gx = d * HALF_L;
  const side = z >= 0 ? 1 : -1;

  if (sp.type === 'goalkick') {
    sp.taker = m.players[first].sentOff ? pickTaker(m, team, (p) => (p.role === 'CB' ? 10 : 0)) : first;
    place(m.players[sp.taker], x - d * 1.6, z, x + d * 20, z);
    const spots = [[2, 7, 15], [3, 7, -15], [1, 14, 30], [4, 14, -30], [5, 19, 0]];
    for (let k = 0; k < spots.length; k++) {
      const p = m.players[first + spots[k][0]];
      if (!p.sentOff && p.id !== sp.taker) place(p, -d * (HALF_L - spots[k][1]), spots[k][2] * d, x, z);
    }
    for (let i = ofirst + 1; i < ofirst + 11; i++) {
      const p = m.players[i];
      if (p.x * d < -HALF_L + BOX_DEPTH + 2) p.x = d * (-HALF_L + BOX_DEPTH + 2.5);
    }
    return;
  }

  if (sp.type === 'corner') {
    sp.taker = pickTaker(m, team, (p) => (p.role === 'GK' ? -1e8 : p.attrs.pass + (p.role === 'CB' ? -20 : 0) + (p.role === 'ST' ? -30 : 0)));
    place(m.players[sp.taker], x + d * 0.5, z + side * 0.6, gx - d * 9, 0);
    const att = [[7, 1.5], [6.2, -3.8], [9.5, 4], [11.5, -1.5], [8, -7.5]];
    let n = 0, shortDone = false, edgeDone = false, markN = 0;
    const order = [9, 2, 3, 6, 10, 8, 5, 7, 1, 4];
    for (let k = 0; k < order.length; k++) {
      const p = m.players[first + order[k]];
      if (p.sentOff || p.id === sp.taker) continue;
      if (n < att.length) { place(p, d * (HALF_L - att[n][0]), att[n][1] * side, x, z); n++; }
      else if (!shortDone) { place(p, d * (HALF_L - 6), side * (HALF_W - 9), x, z); shortDone = true; }
      else if (!edgeDone) { place(p, d * (HALF_L - 20), side * 3, x, z); edgeDone = true; }
      else place(p, d * clamp(2 - k, -8, 8), (p.slot % 2 ? 10 : -10), x, z);
    }
    const zones = [[0.8, 3.1], [5, 2.5]];
    let zi = 0, edge = 0, up = 0;
    for (let i = ofirst + 1; i < ofirst + 11; i++) {
      const p = m.players[i];
      if (p.sentOff) continue;
      if (markN < n) {
        place(p, d * (HALF_L - att[markN][0] + 1.1), att[markN][1] * side - Math.sign(att[markN][1]) * 0.5, x, z);
        markN++;
      } else if (zi < zones.length) { place(p, d * (HALF_L - zones[zi][0]), zones[zi][1] * side, x, z); zi++; }
      else if (edge < 2) { place(p, d * (HALF_L - 17), side * (edge ? -6 : 12), x, z); edge++; }
      else { place(p, d * (HALF_L - 40 - up * 6), up ? -12 : 4, x, z); up++; }
    }
    return;
  }

  if (sp.type === 'freekick') {
    const dg = len(gx - x, z);
    const direct = dg < 33;
    sp.taker = pickTaker(m, team, (p) => {
      if (p.role === 'GK') return x * d < -HALF_L + 18 && !indirectDanger(sp) ? 200 : -1e8;
      return direct ? p.attrs.shot + p.attrs.pass * 0.4 : -len(p.x - x, p.z - z) + p.attrs.pass * 0.15;
    });
    const tk = m.players[sp.taker];
    let ax = gx - x, az = -z;
    const al = len(ax, az) || 1;
    ax /= al; az /= al;
    place(tk, x - ax * 1.4, z - az * 1.4, gx, 0);
    // Placement dans la surface pour les coups francs excentrés ou proches.
    if (ballU > 0.3 && direct) {
      const att = [[13, 2], [12, -4], [14, 6], [13.5, -1.5]];
      let n = 0;
      for (const slot of BOX_ORDER) {
        const p = m.players[first + slot];
        if (p.sentOff || p.id === sp.taker || n >= att.length) continue;
        if (Math.abs(z) < 12 && n >= 2) break;
        place(p, d * (HALF_L - att[n][0]), att[n][1], x, z);
        const q = m.players[ofirst + MARK_ORDER[n]];
        if (!q.sentOff) place(q, d * (HALF_L - att[n][0] + 1.3), att[n][1], x, z);
        n++;
      }
    }
    // Le mur.
    if (direct && dg > 6) {
      const n = Math.abs(z) > 22 ? 2 : dg < 20 ? 5 : dg < 26 ? 4 : 3;
      const tz = clamp(z * 0.1, -1.6, 1.6);
      let wx = gx - x, wz = tz - z;
      const wl = len(wx, wz) || 1;
      wx /= wl; wz /= wl;
      const dist = Math.min(CIRCLE_R, wl - 0.8);
      let k = 0;
      for (const slot of WALL_ORDER) {
        if (k >= n) break;
        const p = m.players[ofirst + slot];
        if (p.sentOff) continue;
        const off = (k - (n - 1) / 2) * 0.86;
        place(p, x + wx * dist - wz * off, z + wz * dist + wx * off, x, z);
        p.ai.job = 'wall';
        k++;
      }
      sp.wall = n;
      const kp = m.players[ofirst];
      place(kp, gx - d * 0.7, -Math.sign(z || 1) * 1.3, x, z);
    }
    keepDistance(m);
    return;
  }

  // Penalty (et tirs au but).
  const spotX = d * (HALF_L - SPOT_DIST);
  sp.x = spotX; sp.z = 0;
  m.ball.reset(spotX, 0);
  m.prevBX = spotX; m.prevBZ = 0;
  if (sp.shootout) {
    sp.taker = m.order[team][m.so.taken[team] % m.order[team].length];
  } else {
    sp.taker = pickTaker(m, team, (p) => (p.role === 'GK' ? -1e8 : p.attrs.shot));
  }
  let a = 0, b = 0;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.sentOff || p.id === sp.taker) continue;
    if (p.role === 'GK') {
      if (p.team !== team) place(p, gx - d * 0.15, 0, spotX, 0);
      else if (sp.shootout) place(p, gx - d * 14, 18, spotX, 0);
      else place(p, -gx + d * 4, 0, spotX, 0);
      continue;
    }
    if (sp.shootout) {
      const n = p.team === 0 ? a++ : b++;
      place(p, (p.team === 0 ? -1 : 1) * (1 + (n % 5) * 1.3), ((n / 5) | 0) * 1.4 - 1, spotX, 0);
    } else {
      const n = p.team === team ? a++ : b++;
      place(p, d * (HALF_L - BOX_DEPTH - 4 - (n % 3) * 2.2), (p.team === team ? 1 : -1) * (2 + n * 2.3), spotX, 0);
    }
  }
  place(m.players[sp.taker], spotX - d * 2.3, -0.7, spotX, 0);
}

const BOX_ORDER = [9, 2, 3, 10, 8, 7, 6];
const MARK_ORDER = [2, 3, 1, 4];
const WALL_ORDER = [6, 7, 5, 8, 10, 9, 4, 1];

function indirectDanger(sp) { return sp.indirect && false; }

// Sortie de but : l'adversaire attend hors de la surface que le ballon soit joué.
function horsSurface(p, d) {
  const u = p.x * d + HALF_L, dx = BOX_DEPTH + 0.5 - u, dz = BOX_HALF_W + 0.5 - Math.abs(p.z);
  if (dx <= 0 || dz <= 0) return;
  if (dx < dz) { p.x += d * dx; if (p.vx * d < 0) p.vx = 0; } else { p.z += Math.sign(p.z) * dz; if (p.vz * p.z < 0) p.vz = 0; }
}

function keepDistance(m) {
  const sp = m.sp;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.sentOff || p.team === sp.team || p.role === 'GK') continue;
    if (sp.type === 'goalkick') { horsSurface(p, m.dir(sp.team)); continue; }
    const dx = p.x - sp.x, dz = p.z - sp.z, dd = len(dx, dz);
    if (dd < CIRCLE_R - 0.05) {
      const gx = m.dir(sp.team) * HALF_L;
      let nx = dd > 0.1 ? dx / dd : Math.sign(gx - sp.x), nz = dd > 0.1 ? dz / dd : 0;
      let px = sp.x + nx * CIRCLE_R, pz = sp.z + nz * CIRCLE_R;
      if (Math.abs(px) > HALF_L - 0.5 || Math.abs(pz) > HALF_W - 0.5) {
        nx = -sp.x; nz = -sp.z;
        const l = len(nx, nz) || 1;
        px = sp.x + (nx / l) * CIRCLE_R; pz = sp.z + (nz / l) * CIRCLE_R;
      }
      p.x = px; p.z = pz; p.ai.tx = px; p.ai.tz = pz;
    }
  }
}

// À la touche, aucun adversaire à moins de deux mètres du lanceur.
function reculTouche(m) {
  const sp = m.sp, R = 2.2;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.sentOff || p.team === sp.team) continue;
    const dx = p.x - sp.x, dz = p.z - sp.z, d = len(dx, dz);
    if (d >= R) continue;
    const dedans = -Math.sign(sp.z);
    let nx = d > 0.1 ? dx / d : 0, nz = d > 0.1 ? dz / d : dedans;
    if (nz * dedans < 0.3) { nz = 0.3 * dedans; const l = len(nx, nz); nx /= l; nz /= l; }   // jamais le long de la ligne ni dehors
    p.x = clamp(sp.x + nx * R, -HALF_L, HALF_L); p.z = sp.z + nz * R; p.vx = 0; p.vz = 0;
  }
}

// ------------------------------------------------------------- Exécution
export function humanRestart(m, seat, input, pressPass, pressShoot, pressLob, relPass, relShoot, relLob) {
  const sp = m.sp;
  const ix = clamp(input.x, -1, 1), iz = clamp(input.z, -1, 1);
  const moving = len(ix, iz) > 0.2;
  if (seat.pid !== sp.taker) {
    const p = m.players[seat.pid];
    if (sp.type === 'penalty' && p.role === 'GK') { sp.keepX = ix; sp.keepZ = iz; }
    else if (sp.type === 'throwin' || sp.type === 'goalkick') {
      const mx = moving ? ix : 0, mz = moving ? iz : 0;
      p.mx = mx; p.mz = mz; p.sprint = input.sprint;
    }
    return;
  }
  // Il court : l'ordre est donné, un appui de plus n'y change rien. Une touche encore tenue au contact servira à l'action suivante (control.js).
  const neuf = pressPass ? 'pass' : pressShoot ? 'shoot' : pressLob ? 'lob' : '';
  if (neuf) seat.garde = neuf; else if (seat.garde && !input[seat.garde]) seat.garde = '';
  if (sp.course) return;
  // Stick droit, ou Course tenue avec une direction : le tireur se déplace, sa cible ne change pas.
  const elan = avecElan(sp), deplace = reglable(sp), droit = deplace && len(input.ex || 0, input.ez || 0) > 0.25, regle = deplace && (droit || (moving && input.sprint));
  if (deplace) { if (droit) reglerElan(m.players[sp.taker], input.ex, input.ez); else if (regle) reglerElan(m.players[sp.taker], ix, iz); else m.players[sp.taker].mx = m.players[sp.taker].mz = 0; }
  if (regle && !droit) ;
  else if (moving) {
    if (sp.type === 'penalty') {
      sp.aimZ = ix * m.dir(sp.team);
      sp.aimH = -iz;
    } else {
      const l = len(ix, iz);
      sp.aimX = ix / l; sp.aimZ = iz / l;
    }
  } else if (sp.type === 'penalty') { sp.aimZ = 0; sp.aimH = 0; }
  const p = m.players[sp.taker];
  if (sp.type !== 'penalty') p.facing = Math.atan2(sp.aimZ, sp.aimX);
  // Il vise, se déplace ou appuie : le départ automatique attend.
  if (elan && (moving || droit || seat.garde)) sp.repos = 0;
  if (sp.t < 0.45) return;
  // Appuyé un peu trop tôt, et encore tenu : l'appui compte.
  if (elan && !neuf && !seat.charge && seat.garde && sp.t < 0.45 + 1.5 * DT) { seat.charge = seat.garde; seat.chargeT = 0; }
  if (pressPass) { seat.charge = 'pass'; seat.chargeT = 0; }
  else if (pressShoot) { seat.charge = 'shoot'; seat.chargeT = 0; }
  else if (pressLob) { seat.charge = 'lob'; seat.chargeT = 0; }
  if (!seat.charge) return;
  if (neuf) sp.montre = -2;
  seat.chargeT += DT;
  const done = (seat.charge === 'pass' && relPass) || (seat.charge === 'shoot' && relShoot) || (seat.charge === 'lob' && relLob);
  if (done || seat.chargeT > chargeDuration(seat.charge) + 0.5) {
    const kind = seat.charge;
    const power = clamp(seat.chargeT / chargeDuration(kind), 0.05, 1);
    seat.charge = seat.garde = '';      // cet appui a servi, même si le doigt reste posé
    retenirForce(seat, kind, power, true);
    frapper(m, kind, power, sp.montre);
  } else {
    const [dx, dz] = sens(sp), power = clamp(seat.chargeT / chargeDuration(seat.charge), 0.05, 1);
    seat.cible = sp.montre = cibleRemise(m, p, seat.charge, dx, dz, power);
    if (seat.charge === 'shoot' && sp.type === 'freekick') seat.vise = viserBut(m, p, { x: sp.aimX, z: sp.aimZ });
  }
}

function aiRestart(m) {
  const sp = m.sp;
  const p = m.players[sp.taker];
  const d = m.dir(sp.team);
  const dg = len(d * HALF_L - sp.x, sp.z);
  const rng = m.rng;
  const human = p.human >= 0;
  let kind = 'pass', power = 0.4;
  if (!human) { sp.aimX = d; sp.aimZ = -Math.sign(sp.z || (rng.next() - 0.5)) * 0.4; }
  if (sp.type === 'corner') {
    kind = rng.chance(0.85) ? 'lob' : 'pass';
    power = rng.range(0.15, 0.85);
    if (kind === 'pass') { sp.aimX = -d * 0.4; sp.aimZ = -Math.sign(sp.z); }
  } else if (sp.type === 'freekick') {
    if (!sp.indirect && dg < 29 && Math.abs(sp.z) < 19) { kind = 'shoot'; power = rng.range(0.5, 0.7); }
    else if (dg < 45 && sp.x * d > 8) { kind = 'lob'; power = rng.range(0.3, 0.8); }
  } else if (sp.type === 'goalkick') {
    let open = false;
    for (let i = sp.team * 11 + 1; i < sp.team * 11 + 5; i++) if (!m.players[i].sentOff && openness(m, m.players[i]) > 9) open = true;
    kind = open && rng.chance(0.7) ? 'pass' : 'lob';
    power = kind === 'lob' ? rng.range(0.6, 0.95) : 0.35;
  } else if (sp.type === 'penalty') {
    kind = 'shoot';
    power = rng.range(0.4, 0.72);
    const sig = m.diff[sp.team].shotErr;
    sp.aimZ = (rng.chance(0.5) ? 1 : -1) * rng.range(0.55, 0.92);
    if (rng.chance(0.1)) sp.aimZ = rng.range(-0.3, 0.3);
    sp.aimH = rng.chance(0.3) ? 0.8 : rng.chance(0.5) ? -1 : 0;
    sp.aimZ += rng.gauss() * 0.06 * sig;
    // Frappe mal maîtrisée : à côté.
    if (rng.chance(0.03 + 0.03 * sig)) sp.aimZ = Math.sign(sp.aimZ || 1) * rng.range(1.22, 1.4);
  }
  frapper(m, kind, power);
}

// Coup franc, sortie de but : il prend son élan, et le ballon part au contact. Les autres remises partent tout de suite.
// `montre` : le partenaire montré au joueur pendant l'appui ; c'est lui qui reçoit.
function frapper(m, kind, power, montre = -2) {
  const sp = m.sp;
  if (!avecElan(sp)) { sp.choisi = montre; execute(m, kind, power); sp.choisi = -2; return; }
  const [dx, dz] = sens(sp);
  lancerElan(m, kind, power, montre > -2 ? montre : cibleRemise(m, m.players[sp.taker], kind, dx, dz, power));
}

// Direction d'une remise ; la touche part toujours vers l'intérieur du terrain.
function sens(sp) {
  let dx = sp.aimX, dz = sp.aimZ, l = len(dx, dz) || 1;
  dx /= l; dz /= l;
  if (sp.type === 'throwin' && dz * sp.z > -0.15) { dz = -Math.sign(sp.z) * 0.6; l = len(dx, dz) || 1; dx /= l; dz /= l; }
  return [dx, dz];
}

// Receveur d'une remise en jeu : le même pour le repère au sol pendant l'appui et pour la frappe.
function cibleRemise(m, p, kind, dx, dz, power) {
  const sp = m.sp, d = m.dir(sp.team);
  if (kind === 'shoot' || sp.type === 'penalty') return -1;
  if (sp.type === 'throwin') return choosePassTarget(m, p, dx, dz, kind === 'pass' ? 0.15 : 0.6, false);
  if (sp.type === 'corner') return kind === 'pass' ? choosePassTarget(m, p, dx, dz, 0.3, false) : -1;
  if (sp.type === 'kickoff') return choosePassTarget(m, p, -d, dz * 0.6, 0.25, false);
  if (kind === 'lob' && sp.type === 'freekick' && sp.x * d > 10) return -1;
  return choosePassTarget(m, p, dx, dz, power, false);
}

export function execute(m, kind, power) {
  const sp = m.sp;
  const p = m.players[sp.taker];
  const d = m.dir(sp.team);
  const b = m.ball;
  m.phase = 'play';
  m.phaseT = 0;
  const r = m.restartData;
  r.type = sp.type; r.team = sp.team; r.taker = sp.taker; r.fresh = true; r.touched = false; r.indirect = sp.indirect; r.other = false;
  m.restart = r;
  b.reset(sp.x, sp.z, sp.type === 'throwin' ? 2.05 : BALL_R);
  m.prevBX = b.x; m.prevBZ = b.z;
  p.kickCd = 0; p.touchCd = 0;
  m.owner = p.id;
  m.lastTouch = p.id;
  m.emit('taken', sp.team, p.id, -1, RESTART_CODE[sp.type]);

  if (sp.type === 'penalty') { takePenalty(m, p, power); return; }
  const [dx, dz] = sens(sp);
  if (sp.type === 'throwin') {
    throwIn(m, p, cibleRemise(m, p, kind, dx, dz, power), dx, dz, kind === 'pass' ? 0.2 : 0.75);
    return;
  }
  if (sp.type === 'corner') {
    if (kind === 'pass') doPass(m, p, cibleRemise(m, p, kind, dx, dz, power), dx, dz, 0.3, false);
    else doLob(m, p, -1, dx, dz, power, true);
    handover(m, p);
    return;
  }
  if (sp.type === 'kickoff') {
    let t = cibleRemise(m, p, kind, dx, dz, power);
    if (t < 0) t = pickTaker(m, sp.team, (q) => (q.id === p.id ? -1e8 : -len(q.x, q.z)));
    const q = m.players[t];
    doPass(m, p, t, (q.x - p.x) / 9, (q.z - p.z) / 9, 0.25, false);
    handover(m, p);
    return;
  }
  if (sp.type === 'freekick' && kind === 'shoot') {
    const dg = len(d * HALF_L - b.x, b.z);
    if (dg <= ZONE_TIR && dx * d > -0.4) { freeKickShot(m, p, power); return; }
    doLong(m, p, dx, dz, power);
    return;
  }
  const t = sp.choisi > -2 ? sp.choisi : cibleRemise(m, p, kind, dx, dz, power);
  if (kind === 'pass') doPass(m, p, t, dx, dz, power, false);
  else {
    doLob(m, p, t, dx, dz, power, sp.type === 'freekick' && sp.x * d > 18);
  }
  handover(m, p);
}

// Après une remise en jeu, le joueur humain passe sur le receveur.
function handover(m, p) {
  if (p.human < 0 || m.receiver < 0) return;
  const seat = m.seats[p.human];
  for (let i = 0; i < m.seats.length; i++) if (m.seats[i] !== seat && m.seats[i].pid === m.receiver) return;
  assignSeat(m, seat, m.receiver);
  seat.switchCd = 0.8;
}

function throwIn(m, p, target, dx, dz, power) {
  const b = m.ball;
  const q = target >= 0 ? m.players[target] : null;
  let tx, tz;
  if (q) { tx = q.x + q.vx * 0.5; tz = q.z + q.vz * 0.5; }
  else { tx = b.x + dx * (8 + power * 14); tz = b.z + dz * (8 + power * 14); }
  tz = clamp(tz, -HALF_W + 1, HALF_W - 1);
  tx = clamp(tx, -HALF_L + 1, HALF_L - 1);
  let ax = tx - b.x, az = tz - b.z;
  const D = clamp(len(ax, az), 4, 30);
  const l = len(ax, az) || 1;
  ax /= l; az /= l;
  if (!controlTouch(m, p)) return;
  markOffside(m, p);
  m.owner = -1;
  p.kickCd = 0.5;
  m.setAction(p, ACT.THROW, 0.4, ax, az);
  p.facing = Math.atan2(az, ax);
  const T = 0.3 + D * 0.028;
  const vh = D / T * 1.04;
  b.kick(ax * vh, (0.25 - b.y + 0.5 * GRAVITY * T * T) / T, az * vh);
  m.pass.active = true; m.pass.from = p.id; m.pass.team = p.team; m.pass.t = 0; m.pass.tete = false;
  m.stats[p.team].passes++;
  m.receiver = q ? q.id : -1;
  m.receiverT = q ? T + 1.2 : 0;
  m.emit('throw', p.team, p.id, m.receiver);
  if (m.restart) m.restart.fresh = false;
  handover(m, p);
}

function freeKickShot(m, p, power) {
  const sp = m.sp;
  const b = m.ball;
  const d = m.dir(p.team);
  const gx = d * HALF_L;
  let aim = p.human >= 0 ? viserBut(m, p, { x: sp.aimX, z: sp.aimZ }).z : Math.sign(b.z || (m.rng.next() - 0.5)) * -2.6;
  if (p.human < 0 && m.rng.chance(0.4)) aim = -aim;
  let ax = gx - b.x, az = aim - b.z;
  const D = len(ax, az) || 1;
  ax /= D; az /= D;
  if (!controlTouch(m, p)) return;
  markOffside(m, p);
  m.owner = -1;
  p.kickCd = 0.5;
  if (p.striking) { p.action = ACT.SHOOT; p.actionX = ax; p.actionZ = az; p.actionDur = p.actionT + 0.34; } else m.setAction(p, ACT.SHOOT, 0.5, ax, az);
  p.facing = Math.atan2(az, ax);
  const speed = (forceTir(power) + (p.attrs.power - 75) * 0.07) * (1 + 0.03 * sp.effet);
  const T = D / speed * (1 + 0.006 * D);
  const curl = -Math.sign(aim - b.z * 0.2) * d * 0.9;
  const dip = 7;
  const sig = 0.022 * (1.9 - p.attrs.shot / 90) * (p.human >= 0 ? 0.9 : m.diff[p.team].shotErr) * (power > 0.8 ? 1.8 : 1) * (1 + 0.12 * Math.abs(sp.effet)) * imprecis(p);
  const off = -curl * 0.16 * 0.46 * T + m.rng.gauss() * sig;
  const c = Math.cos(off), s = Math.sin(off);
  const vh = D / T * (1 + 0.0055 * D);
  const ty = 1.25 + (power - 0.5) * 1.7 + Math.max(0, power - TROP) * m.rng.range(-4, 26);
  // Trop faible, le ballon retombe avant le mur ou meurt dans ses pieds.
  const vy = Math.min((ty - b.y + 0.5 * (GRAVITY + dip) * T * T) / T, speed * (power < 0.15 ? 0 : 0.05 + 0.8 * power)) + m.rng.gauss() * sig * speed * (power < 0.15 ? 0.1 : 0.7);
  b.kick((ax * c - az * s) * vh, vy, (ax * s + az * c) * vh, curl, dip);
  // Le mur saute.
  for (let i = 0; i < 22; i++) {
    const q = m.players[i];
    if (q.ai.job === 'wall' && q.team !== p.team) { m.setAction(q, ACT.HEADER, 0.6, -ax, -az); q.actionY = 0.45; q.touchCd = 1; q.kickCd = 1; }
  }
  m.wallT = 0.9;
  m.pass.active = false; m.receiver = -1;
  const on = predictOnTarget(m, d);
  m.shot.active = true; m.shot.by = p.id; m.shot.team = p.team; m.shot.t = 0; m.shot.onTarget = on; m.shot.blocked = m.shot.rasable = false;
  m.stats[p.team].shots++; p.shots++;
  if (on) { m.stats[p.team].onTarget++; p.onTarget++; }
  if (m.restart) m.restart.fresh = false;
  m.emit('shot', p.team, p.id, -1, Math.round(D), b.x, b.z);
}

function wallBlock(m) {
  const b = m.ball;
  if (b.y > 2.3) return;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.ai.job !== 'wall' || p.sentOff || p.team === m.sp.team) continue;
    const dx = b.x - p.x, dz = b.z - p.z;
    const d = len(dx, dz);
    if (d > 0.55) continue;
    const nx = dx / (d || 1), nz = dz / (d || 1);
    const vn = b.vx * nx + b.vz * nz;
    if (vn >= 0) continue;
    b.vx -= 1.6 * vn * nx; b.vz -= 1.6 * vn * nz;
    b.vx *= 0.45; b.vz *= 0.45; b.vy = Math.abs(b.vy) * 0.3 + 1.5; b.curl = 0; b.dip = 0;
    deflectTouch(m, p);
    m.wallT = 0;
    m.emit('block', p.team, p.id, m.shot.by);
    m.shot.active = false;
    return;
  }
}

function takePenalty(m, p, power) {
  const sp = m.sp;
  const b = m.ball;
  const d = m.dir(p.team);
  const gx = d * HALF_L;
  const human = p.human >= 0;
  const aimZ = clamp(sp.aimZ, -1.45, 1.45) * 3.15;
  let ty = sp.aimH > 0.3 ? 1.85 : sp.aimH < -0.3 ? 0.25 : 0.75;
  if (power > TROP) ty += (power - TROP) * m.rng.range(-2, 24);
  const speed = 16 + power * 18;
  let ax = gx - b.x, az = aimZ;
  const D = len(ax, az) || 1;
  ax /= D; az /= D;
  if (!controlTouch(m, p)) return;
  m.owner = -1;
  p.kickCd = 0.6;
  if (p.striking) { p.action = ACT.SHOOT; p.actionX = ax; p.actionZ = az; p.actionDur = p.actionT + 0.34; } else m.setAction(p, ACT.SHOOT, 0.5, ax, az);
  p.facing = Math.atan2(az, ax);
  const sig = (human ? 0.012 : 0.016 * m.diff[p.team].shotErr) * (power > 0.8 ? 2.6 : 1) * (1.8 - p.attrs.shot / 100);
  const e = m.rng.gauss() * sig;
  const c = Math.cos(e), s = Math.sin(e);
  const T = D / speed * 1.06;
  const vy = Math.max(0, (ty - b.y + 0.5 * GRAVITY * T * T) / T + m.rng.gauss() * sig * speed * 0.8);
  b.kick((ax * c - az * s) * speed * 1.06, vy, (ax * s + az * c) * speed * 1.06, 0, 0);

  // Le gardien choisit son côté au moment de la frappe.
  const k = m.players[(1 - p.team) * 11];
  if (!k.sentOff) {
    let guess;
    if (k.human >= 0) guess = Math.abs(sp.keepX) > 0.3 ? Math.sign(sp.keepX * d) : 0;
    else {
      const read = 0.18 + 0.1 * m.diff[k.team].id;
      const right = Math.abs(aimZ) < 0.9 ? 0 : Math.sign(aimZ);
      guess = m.rng.chance(read) ? right : (m.rng.chance(0.14) ? 0 : (m.rng.chance(0.5) ? 1 : -1));
    }
    k.gk.threat = false;
    k.gk.react = 0;
    k.kickCd = 0;
    if (guess !== 0) {
      m.setAction(k, ACT.DIVE, 0.95, 0, guess);
      // Entre deux joueurs, partir du bon côté doit payer : près d'un tir sur deux.
      const elan = human && k.human >= 0 ? 3.1 : 2.7;
      k.vx = 0; k.vz = guess * (elan + (k.attrs.keep - 82) * 0.04);
      k.gk.diveSide = guess;
      k.gk.geste = GESTE.MAINS;
      k.gk.diveY = k.human >= 0 ? (sp.keepZ < -0.3 ? 1.7 : 0.5) : (m.rng.chance(0.65) ? 0.55 : 1.6);
      k.facing = d > 0 ? Math.PI : 0;
    } else {
      m.setAction(k, ACT.HOLD, 0.7);
      k.action = ACT.NONE;
    }
    m.keeperFrozen = 0.75;
  }
  m.pass.active = false; m.receiver = -1;
  const on = predictOnTarget(m, d);
  m.shot.active = true; m.shot.by = p.id; m.shot.team = p.team; m.shot.t = 0; m.shot.onTarget = on; m.shot.blocked = m.shot.rasable = false;
  if (!sp.shootout) {
    m.stats[p.team].shots++; p.shots++;
    if (on) { m.stats[p.team].onTarget++; p.onTarget++; }
  }
  if (m.restart) m.restart.fresh = false;
  p.interdit = true;      // une seule frappe : il ne retouche pas ce ballon (possession.js)
  m.emit('penaltyshot', p.team, p.id, -1, on ? 1 : 0);
}

// ------------------------------------------------------------- Infractions
export function offsideTouch(m, p) {
  m.offsideMask.fill(0);
  if (!m.config.offside) return false;
  const d = m.dir(p.team);
  if (p.x * d > HALF_L - 24) {
    // Drapeau retardé : l'action se termine, le but serait refusé.
    const o = m.pendingOffside;
    o.active = true; o.pid = p.id; o.t = 2.4; o.x = p.x; o.z = p.z;
    return false;
  }
  callOffside(m, p.id, p.x, p.z);
  return true;
}

function callOffside(m, pid, x, z) {
  const p = m.players[pid];
  m.stats[p.team].offsides++;
  m.stoppage += 6;
  signal(m, 'offside');
  m.emit('offside', p.team, pid, -1, 0, x, z);
  toDead(m, 'freekick', 1 - p.team, clamp(x, -HALF_L + 1, HALF_L - 1), clamp(z, -HALF_W + 1, HALF_W - 1), 0.9, true);
}

function signal(m, type, card = 0) {
  m.ref.signal = type;
  m.ref.signalT = 1.8;
  m.ref.card = card;
}

export function inBox(m, team, x, z) {
  // Surface défendue par `team`.
  const u = -x * m.dir(team);
  return u > HALF_L - BOX_DEPTH && u <= HALF_L + 0.2 && Math.abs(z) < BOX_HALF_W;
}

export function foulCheck(m, offender, victim, slide, behind) {
  if (m.atelier) { fauteAtelier(m, offender, victim); return; }
  const t = offender.team;
  const d = m.dir(victim.team);
  const x = victim.x, z = victim.z;
  offender.fouls++;
  m.stats[t].fouls++;
  m.stoppage += 8;

  let cover = 0;
  for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
    const q = m.players[i];
    if (q !== offender && !q.sentOff && q.x * d > x * d + 1) cover++;
  }
  const hasBall = m.owner === victim.id || len(victim.x - m.ball.x, victim.z - m.ball.z) < 2;
  const dogso = hasBall && cover === 0 && x * d > 12 && Math.abs(z) < 20;
  const promising = hasBall && cover <= 2 && x * d > 0;
  // Une faute commise en se jetant coup sur coup est jugée plus durement.
  const severity = (slide ? 0.42 : 0.18) + (behind > 0.5 ? 0.3 : 0) + offender.tackleRep * 0.15 + len(offender.vx, offender.vz) * 0.018 + m.rng.next() * 0.36;
  let card = 0;
  if ((dogso && offender.role !== 'GK' && (slide || behind > 0.5)) || severity > 1.21) card = 2;
  else if (severity > 0.92 || dogso || (promising && m.rng.chance(!slide && offender.human >= 0 ? 0.06 : 0.18))) card = 1;
  if (offender.role === 'GK' && card === 2) card = 1;
  const penalty = inBox(m, t, x, z);

  // Avantage : l'attaque continue si elle reste favorable.
  if (!penalty && card < 2 && x * d > -5 && m.owner === victim.id && m.rng.chance(0.45)) {
    victim.stun = 0.3;
    m.adv.active = true; m.adv.t = 1.8; m.adv.team = victim.team; m.adv.x = x; m.adv.z = z;
    if (card) m.cards.push(offender.id);
    signal(m, 'advantage');
    m.emit('advantage', victim.team, victim.id, offender.id);
    return;
  }
  m.setAction(victim, ACT.FALL, 1.5);
  signal(m, penalty ? 'penalty' : 'foul', card);
  m.emit('foul', t, offender.id, victim.id, card, x, z);
  if (card) giveCard(m, offender, card);
  if (penalty) {
    m.emit('penalty', victim.team, victim.id, offender.id, 0, x, z);
    toDead(m, 'penalty', victim.team, d * (HALF_L - SPOT_DIST), 0, 1.6);
  } else {
    let fx = clamp(x, -HALF_L + 1, HALF_L - 1), fz = clamp(z, -HALF_W + 1, HALF_W - 1);
    toDead(m, 'freekick', victim.team, fx, fz, card ? 1.8 : 1.0);
  }
}

export function giveCard(m, p, card) {
  if (p.sentOff) return;
  if (card === 1) {
    p.yellow++;
    m.stats[p.team].yellows++;
    m.stoppage += 15;
    m.emit('yellow', p.team, p.id, -1, p.yellow);
    if (p.yellow >= 2 && p.role !== 'GK') sendOff(m, p, 1);
  } else sendOff(m, p, 0);
}

function sendOff(m, p, second) {
  p.sentOff = true;
  annuler(m, p.team, p.slot);      // un exclu n'est pas remplacé
  m.stats[p.team].reds++;
  m.stoppage += 25;
  m.emit('red', p.team, p.id, -1, second);
  m.ref.card = 2;
  if (m.owner === p.id) m.owner = -1;
  p.x = (p.team === 0 ? -1 : 1) * 8;
  p.z = HALF_W + 6;
  p.vx = 0; p.vz = 0;
  p.action = ACT.NONE;
  if (p.human >= 0) {
    const seat = m.seats[p.human];
    p.human = -1;
    const n = bestSwitch(m, seat, true);
    if (n >= 0) assignSeat(m, seat, n);
  }
}

function flushCards(m) {
  if (!m.cards || m.cards.length === 0) return;
  for (let i = 0; i < m.cards.length; i++) {
    const p = m.players[m.cards[i]];
    signal(m, 'card', 1);
    giveCard(m, p, 1);
  }
  m.cards.length = 0;
}

// ------------------------------------------------------------- Buts
function scoreGoal(m) {
  const b = m.ball;
  const side = b.goalSide;
  const team = m.dir(0) === side ? 0 : 1;
  const r = m.restart;

  if (m.period === 5) return;

  // Pas de but direct sur touche, ni sur coup franc indirect.
  if (r && !r.other && m.lastTouch === r.taker && (r.type === 'throwin' || r.indirect)) {
    const own = team !== r.team;
    m.emit('disallowed', team, r.taker, -1, 1);
    signal(m, 'nogoal');
    if (own) toDead(m, 'corner', team, side * (HALF_L - 0.3), Math.sign(b.z || 1) * (HALF_W - 0.3), 1.4);
    else toDead(m, 'goalkick', 1 - team, side * (HALF_L - 5.5), Math.sign(b.z || 1) * 5, 1.4);
    return;
  }
  const off = m.pendingOffside;
  if (off.active && m.players[off.pid].team === team) {
    m.stats[team].offsides++;
    signal(m, 'offside');
    m.emit('disallowed', team, off.pid, -1, 0);
    toDead(m, 'freekick', 1 - team, clamp(off.x, -HALF_L + 1, HALF_L - 1), off.z, 2.2, true);
    return;
  }

  let scorer = m.lastTouch >= 0 ? m.players[m.lastTouch] : m.players[team * 11 + 9];
  let own = false;
  if (scorer.team !== team) {
    if (m.shot.team === team && m.shot.t < 2.8 && m.shot.onTarget && m.shot.by >= 0) scorer = m.players[m.shot.by];
    else own = true;
  }
  let assist = -1;
  if (!own && m.assistFrom >= 0 && m.assistFrom !== scorer.id && m.players[m.assistFrom].team === team) assist = m.assistFrom;
  const before = m.score[team] - m.score[1 - team];
  const total = m.score[0] + m.score[1];
  m.score[team]++;
  const after = before + 1;
  let flags = 0;
  if (total === 0) flags |= GOAL_FLAGS.OPENER;
  if (after === 0) flags |= GOAL_FLAGS.EQUALIZER;
  if (after === 1 && total > 0) flags |= GOAL_FLAGS.GOAHEAD;
  if (m.minute() >= 80) flags |= GOAL_FLAGS.LATE;
  if (own) flags |= GOAL_FLAGS.OWN;
  if (after >= 3) flags |= GOAL_FLAGS.BIGLEAD;
  else if (after >= 2) flags |= GOAL_FLAGS.EXTEND;
  if (after < 0) flags |= GOAL_FLAGS.REDUCE;
  if (!own) {
    scorer.goals++;
    // Un but compte toujours comme un tir cadré.
    const counted = m.shot.by === scorer.id && m.shot.t < 4;
    if (!counted) { m.stats[team].shots++; scorer.shots++; }
    if (!counted || !m.shot.onTarget || m.shot.blocked) { m.stats[team].onTarget++; scorer.onTarget++; }
  }
  if (assist >= 0) m.players[assist].assists++;
  m.scorers.push({ team, pid: scorer.id, qui: scorer.qui, minute: m.minute(), own });
  m.goalTeam = team;
  m.goalScorer = own ? team * 11 + 9 : scorer.id;
  m.goalX = side * HALF_L;
  m.phase = 'goal';
  m.phaseT = 0;
  m.holder = -1; m.owner = -1; m.receiver = -1;
  m.pass.active = false;
  m.pendingOffside.active = false;
  m.adv.active = false;
  m.stoppage += 40;
  signal(m, 'goal');
  m.emit('goal', team, scorer.id, assist, flags);
  m.shot.active = false;
}

// ------------------------------------------------------------- Déroulement
function handleOut(m) {
  const b = m.ball;
  const last = m.lastTeam;
  if (m.shot.active) {
    const near = Math.abs(b.outZ) < GOAL_HALF_W + 2.6 && b.y < GOAL_H + 1.6 && b.outKind === 2;
    m.emit('miss', m.shot.team, m.shot.by, -1, near ? 1 : 0);
  }
  if (b.outKind === 1) {
    const x = clamp(b.outX, -HALF_L + 0.6, HALF_L - 0.6), z = Math.sign(b.outZ) * HALF_W;
    m.emit('throwin', 1 - last, m.lastTouch, -1, 0, x, z);
    toDead(m, 'throwin', 1 - last, x, z, 0.7);
    return;
  }
  const s = Math.sign(b.outX);
  const defending = m.dir(0) === -s ? 0 : 1;
  const zs = Math.sign(b.outZ || 1);
  if (last === defending) {
    const x = s * (HALF_L - 0.3), z = zs * (HALF_W - 0.3);
    m.stats[1 - defending].corners++;
    m.emit('corner', 1 - defending, m.lastTouch, -1, 0, x, z);
    toDead(m, 'corner', 1 - defending, x, z, 1.1);
  } else {
    const x = s * (HALF_L - 5.5), z = zs * 5.5;
    m.emit('goalkick', defending, m.lastTouch, -1, 0, x, z);
    toDead(m, 'goalkick', defending, x, z, 1.1);
  }
}

function addedMinutes(m) {
  return clamp(Math.round(m.stoppage / 50) + 1, 1, 5);
}

function checkClock(m) {
  if (m.period > 4) return false;
  const base = PERIOD_END[m.period] * 60;
  if (m.clock < base) return false;
  if (m.added === 0) {
    m.added = addedMinutes(m);
    m.emit('added', -1, -1, -1, m.added);
  }
  const end = base + m.added * 60;
  if (m.clock < end) return false;
  if (m.phase === 'setpiece' && m.sp.type === 'penalty') return false;
  if (m.phase === 'dead' && m.next.type === 'penalty') return false;
  if (m.restart && m.restart.type === 'penalty' && m.shot.active) return false;
  const hard = m.clock > end + Math.max(100, m.clockRate * 7);
  if (m.phase === 'play' && !hard) {
    // L'arbitre laisse finir une action dangereuse.
    const u = m.ball.x * m.dir(m.possTeam);
    if (u > 20 || m.adv.active || m.pendingOffside.active || m.shot.active) return false;
  }
  endPeriod(m);
  return true;
}

function endPeriod(m) {
  flushCards(m);
  m.holder = -1; m.owner = -1; m.receiver = -1;
  m.pass.active = false; m.shot.active = false;
  m.pendingOffside.active = false; m.adv.active = false;
  for (let i = 0; i < m.seats.length; i++) { m.seats[i].charge = ''; m.seats[i].buffer.type = ''; }
  for (let i = 0; i < 22; i++) { const p = m.players[i]; if (p.action !== ACT.NONE) p.action = ACT.NONE; }
  signal(m, 'whistle');
  const draw = m.score[0] === m.score[1];
  if (m.period === 1) {
    m.phase = 'halftime'; m.phaseT = 0;
    m.emit('halftime');
  } else if (m.period === 2) {
    if (draw && m.config.drawRule === 'et') { m.phase = 'halftime'; m.phaseT = 0; m.emit('etstart'); }
    else finish(m);
  } else if (m.period === 3) {
    m.phase = 'halftime'; m.phaseT = 0;
    m.emit('etbreak');
  } else if (draw) {
    startShootout(m);
  } else finish(m);
}

function startPeriod(m, period) {
  m.period = period;
  m.clock = PERIOD_START[period] * 60;
  m.added = 0;
  m.stoppage = 0;
  for (let i = 0; i < 22; i++) { m.players[i].stamina = 1; m.players[i].essouffle = false; }
  if (period === 2) souffler(m);
  arretDuJeu(m, { type: 'kickoff', team: 0, x: 0, z: 0 });
  faireChangements(m);                // à la pause, sans scène
  const team = period % 2 === 1 ? m.firstKickoff : 1 - m.firstKickoff;
  m.emit('period', team, -1, -1, period);
  setPiece(m, 'kickoff', team, 0, 0);
}

function finish(m) {
  m.over = true;
  m.phase = 'over';
  m.phaseT = 0;
  if (m.period === 5) m.winner = m.so.score[0] > m.so.score[1] ? 0 : 1;
  else m.winner = m.score[0] > m.score[1] ? 0 : m.score[1] > m.score[0] ? 1 : -1;
  m.emit('fulltime', m.winner);
}

function anyHumanPress(m) {
  for (let i = 0; i < m.seats.length; i++) {
    const inp = m.inputs[i];
    if (inp.pass || inp.shoot || inp.lob) return true;
  }
  return false;
}

// ------------------------------------------------------------- Tirs au but
function ordreTireurs(m) {
  for (let t = 0; t < 2; t++) {
    m.order[t] = m.players.slice(t * 11 + 1, t * 11 + 11).filter((p) => !p.sentOff)
      .sort((a, b) => b.attrs.shot - a.attrs.shot || a.id - b.id).map((p) => p.id);
  }
}

export function startShootout(m) {
  ensureState(m);
  m.period = 5;
  const so = m.so;
  so.score[0] = 0; so.score[1] = 0;
  so.results[0].length = 0; so.results[1].length = 0;
  so.taken[0] = 0; so.taken[1] = 0;
  so.turn = m.rng.chance(0.5) ? 0 : 1;
  so.first = so.turn;
  ordreTireurs(m);
  m.emit('shootout', so.turn);
  nextKick(m);
}

// Pour une séance reprise (sauvegarde.js) : le tir suivant, ou la fin si tout était déjà joué. L'ordre des tireurs se retrouve de lui-même.
export const finirTirs = (m) => finish(m);
export function tirSuivant(m) { ordreTireurs(m); nextKick(m); }

function nextKick(m) {
  so_reset(m);
  const team = m.so.turn;
  setPiece(m, 'penalty', team, 0, 0, false, true);
}

function so_reset(m) {
  m.so.t = 0;
  m.so.resolved = false;
  m.so.touched = false; m.so.contact = false; m.so.recul = 0;
}

function updateShootoutKick(m) {
  const so = m.so;
  const b = m.ball;
  so.t += DT;
  let result = -1, saved = 0;
  const d = m.dir(so.turn), k = m.keeperOf(1 - so.turn);
  if (m.lastTeam !== so.turn) so.touched = true;
  if (so.touched || b.hitPost > 0) so.contact = true;
  if (b.hitPost > 2.5 && m.time - m.lastPost > 0.6) { m.lastPost = m.time; m.emit('post', so.turn, m.sp.taker, -1, Math.round(b.hitPost)); }
  so.recul = b.vx * d < -0.3 ? so.recul + DT : 0;
  if (b.goalSide !== 0) result = 1;
  else if (b.outKind !== 0) result = 0;
  else if (m.holder >= 0) { result = 0; saved = 1; }
  // Il a touché le montant, la barre ou le gardien et repart vers le terrain, ou s'arrête : c'est raté, tout de suite. Tant qu'il va vers la ligne,
  // le but peut encore compter ; le gardien couché derrière lui peut aussi le renvoyer dedans.
  else if (so.contact && so.recul > 0.05 && (so.recul > 0.35 || k.sentOff || (k.x - b.x) * d > 0.6)) result = 0;
  else if (so.t > 0.15 && (m.owner >= 0 || b.speed() < 0.4)) result = 0;
  else if (so.t > 6) result = 0;
  if (result < 0) return;
  if (so.touched && result === 0) saved = 1;
  const team = so.turn;
  so.results[team].push(result);
  so.taken[team]++;
  so.score[team] += result;
  m.holder = -1;
  m.shot.active = false;
  m.goalTeam = result ? team : 1 - team;
  m.goalScorer = result ? m.sp.taker : (1 - team) * 11;
  m.goalX = m.dir(team) * HALF_L;
  m.emit(result ? 'so_goal' : 'so_miss', team, m.sp.taker, (1 - team) * 11, saved);
  // Il a regardé son tir ; il réagit.
  const tireur = m.players[m.sp.taker];
  if (!tireur.sentOff) m.setAction(tireur, result ? ACT.CELEBRATE : ACT.DEJECT, result ? 1.6 : 2);
  m.phase = 'sowait';
  m.phaseT = 0;
}

// Pendant un tir au but, seuls le ballon et le gardien jouent : le tireur finit son élan et regarde, les autres attendent, et aucune touche ne compte.
export function regarderTir(m) {
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.role === 'GK') continue;
    p.interdit = true; p.plan = null; p.mx = 0; p.mz = 0; p.sprint = false;
  }
}

export function shootoutWinner(so) {
  const [a, b] = so.score;
  const na = so.taken[0], nb = so.taken[1];
  if (na <= 5 && nb <= 5) {
    if (a > b + (5 - nb)) return 0;
    if (b > a + (5 - na)) return 1;
  }
  if (na >= 5 && na === nb && a !== b) return a > b ? 0 : 1;
  return -1;
}

export function updateRules(m) {
  const b = m.ball;
  if (m.phase === 'play' || m.phase === 'setpiece' || m.phase === 'dead') {
    if (m.period < 5) { m.clock += DT * m.clockRate; fatiguer(m, DT * m.clockRate); }
  }
  // Ballon arrêté : on lit la réponse à une proposition. Un changement accepté passe avant la remise en jeu.
  if (m.phase === 'dead' || m.phase === 'setpiece') {
    ecouterOffres(m);
    if (enAttente(m) && !onRepond(m) && m.phase === 'setpiece' && m.sp.type !== 'penalty' && !m.sp.course) { const { type, team, x, z, indirect } = m.sp; remettre(m, type, team, x, z, indirect); }
  } else fermerOffres(m);
  if (m.wallT > 0) { m.wallT -= DT; if (m.phase === 'play') wallBlock(m); }

  switch (m.phase) {
    case 'play': updatePlay(m); break;
    case 'setpiece': {
      const sp = m.sp;
      sp.t += DT;
      const p = m.players[sp.taker];
      if (sp.course) {
        if (avancerElan(m)) { sp.course = 0; p.striking = true; execute(m, sp.geste, sp.force); p.striking = false; sp.choisi = -2; }
        else keepDistance(m);
        break;
      }
      if (avecElan(sp)) tenirElan(m); else { p.vx = 0; p.vz = 0; }
      if (sp.type === 'throwin') { p.x = sp.x; p.z = sp.z + Math.sign(sp.z) * 0.25; b.y = 2.05; }
      if (sp.type === 'throwin') reculTouche(m);
      else if (sp.type !== 'kickoff') keepDistance(m);
      if (m.period < 5 && sp.type !== 'penalty' && checkClock(m)) break;
      // Avec un élan, on compte depuis le dernier geste du joueur, et il part de toute façon au bout de DECIDE.
      sp.repos += DT;
      if (((avecElan(sp) && p.human >= 0 ? sp.repos : sp.t) >= sp.auto || (avecElan(sp) && sp.t >= DECIDE)) && !(p.human >= 0 && m.seats[p.human].charge) && !(p.human < 0 && onLit(m))) aiRestart(m);
      break;
    }
    case 'dead':
      if (b.speed() > 0 && m.phaseT > 0.25) { const k = 1 - 2 * DT; b.vx *= k; b.vz *= k; }
      if (checkClock(m)) break;
      if (m.phaseT >= m.next.delay) remettre(m, m.next.type, m.next.team, m.next.x, m.next.z, m.next.indirect);
      break;
    case 'goal':
      if (m.phaseT > GOAL_TIME || (m.phaseT > 1.2 && anyHumanPress(m))) { arretDuJeu(m, { type: 'kickoff', team: 1 - m.goalTeam, x: 0, z: 0 }); remettre(m, 'kickoff', 1 - m.goalTeam, 0, 0); }
      break;
    case 'change':
      if (suivreScene(m, anyHumanPress(m))) { fermerScene(m); setPiece(m, m.next.type, m.next.team, m.next.x, m.next.z, m.next.indirect); }
      break;
    case 'halftime':
      if (m.phaseT > HALFTIME_TIME || (m.phaseT > 1.5 && anyHumanPress(m))) startPeriod(m, m.period + 1);
      break;
    case 'sowait': {
      if (m.phaseT > 2.3) {
        const w = shootoutWinner(m.so);
        if (w >= 0) finish(m);
        else {
          m.so.turn = 1 - m.so.turn;
          nextKick(m);
        }
      }
      break;
    }
    default: break;
  }
}

function updatePlay(m) {
  const b = m.ball;
  if (m.keeperFrozen > 0) m.keeperFrozen -= DT;
  if (m.period === 5) { updateShootoutKick(m); return; }

  if (b.hitPost > 2.5 && m.time - (m.lastPost) > 0.6) {
    m.lastPost = m.time;
    m.emit('post', m.shot.active ? m.shot.team : m.lastTeam, m.shot.active ? m.shot.by : m.lastTouch, -1, Math.round(b.hitPost));
  }
  if (b.goalSide !== 0) { scoreGoal(m); return; }
  if (b.outKind !== 0) { handleOut(m); return; }

  // Avantage : sifflé a posteriori s'il ne profite pas.
  const a = m.adv;
  if (a.active) {
    a.t -= DT;
    if (m.lastTeam !== a.team) {
      a.active = false;
      signal(m, 'foul');
      m.emit('foul', 1 - a.team, -1, -1, 0, a.x, a.z);
      toDead(m, 'freekick', a.team, clamp(a.x, -HALF_L + 1, HALF_L - 1), clamp(a.z, -HALF_W + 1, HALF_W - 1), 0.9);
      return;
    }
    if (a.t <= 0) a.active = false;
  }
  const o = m.pendingOffside;
  if (o.active) {
    o.t -= DT;
    const team = m.players[o.pid].team;
    if (m.lastTeam !== team) o.active = false;
    else if (o.t <= 0 && !m.shot.active) { o.active = false; callOffside(m, o.pid, o.x, o.z); return; }
  }

  // Sécurité : ballon immobile que personne ne vient jouer.
  if (m.holder < 0 && m.owner < 0 && b.speed() < 0.3) m.stuckT += DT;
  else m.stuckT = 0;
  if (m.stuckT > 7) {
    m.stuckT = 0;
    m.emit('stuck');
    toDead(m, 'freekick', 1 - m.lastTeam, clamp(b.x, -HALF_L + 2, HALF_L - 2), clamp(b.z, -HALF_W + 2, HALF_W - 2), 0.5, true);
    return;
  }
  checkClock(m);
}
