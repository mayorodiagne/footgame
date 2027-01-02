// Contact joueur / ballon : contrôles, touches de dribble, duels, déviations.
// Le porteur, lui, touche son ballon dans conduite.js.
import { DT, ACT } from './constants.js';
import { clamp, len, segDist } from '../core/math.js';
import { keeperContact, holdBall, mainPermise } from './keeper.js';
import { offsideTouch } from './rules.js';
import { aerialChance } from './actions.js';
import { accueillir } from './conduite.js';
import { elan } from './defense.js';
import { force } from './forme.js';

export function resetPossession(m) {
  m.owner = -1;
  m.holder = -1;           // gardien qui tient le ballon
  m.lastTouch = -1;
  m.lastTeam = 0;
  m.prevTouch = -1;
  m.possTeam = 0;
  m.possChangeT = 0;
  m.receiver = -1;
  m.receiverT = 0;
  m.receiverX = 0; m.receiverZ = 0;
  m.pass = { active: false, from: -1, team: 0, t: 0, tete: false };      // tete : un ballon joué de la tête, chacun peut le disputer
  m.shot = { active: false, by: -1, team: 0, t: 0, onTarget: false, blocked: false };
  m.assistFrom = -1;
  m.offsideMask = m.offsideMask || new Uint8Array(22);
  m.offsideMask.fill(0);
  m.prevBX = 0; m.prevBZ = 0;
}

const TRAP_TIME = 0.24;       // durée de l'animation de contrôle (s)

export function controlTouch(m, p) {
  // Enregistre une touche volontaire et met à jour passes, possession et passeur décisif.
  if (m.offsideMask[p.id] && offsideTouch(m, p)) return false;
  const pass = m.pass;
  if (p.team !== m.lastTeam) {
    m.offsideMask.fill(0);
    if (pass.active) m.emit('interception', p.team, p.id, pass.from);
    m.assistFrom = -1;
  } else if (pass.active && p.id !== pass.from) {
    m.stats[p.team].passOk++;
    m.players[pass.from].passOk++;
    m.assistFrom = pass.from;
    m.emit('received', p.team, p.id, pass.from);
  }
  if (p.id !== pass.from) pass.active = false;
  if (m.shot.active && p.team !== m.shot.team) { shotBlocked(m, p); m.shot.active = false; }
  if (m.possTeam !== p.team) {
    m.possChangeT = m.time;
    m.emit('possession', p.team, p.id);
  }
  if (m.lastTouch !== p.id) p.ai.since = m.time;
  if (m.owner !== p.id && p.human < 0) {
    p.ai.decisionT = m.diff[p.team].react * m.rng.range(0.8, 1.4);
  }
  auPied(m, p);
  if (m.lastTouch !== p.id) { m.prevTouch = m.lastTouch; p.trapT = TRAP_TIME; }
  m.lastTouch = p.id;
  m.lastTeam = p.team;
  m.owner = p.id;
  m.possTeam = p.team;
  m.receiver = -1;
  if (m.restart) { m.restart.touched = true; if (p.id !== m.restart.taker) m.restart.other = true; }
  permettre(m, p);
  return true;
}

// Penalty : le tireur ne rejoue pas son ballon tant que personne d'autre, gardien ou joueur, ne l'a touché. Aux tirs au but, il n'a droit qu'à une frappe.
function permettre(m, p) {
  if (p.interdit || m.period === 5) return;
  for (let i = 0; i < 22; i++) m.players[i].interdit = false;
}

// Passe en retrait : le gardien qui la touche du pied, contrôle raté compris, ne peut plus la prendre à la main.
function auPied(m, p) {
  if (p.role !== 'GK') { m.players[0].gk.feet = false; m.players[11].gk.feet = false; }
  else if (m.lastTeam === p.team && m.lastTouch !== p.id) p.gk.feet = true;
}

// Un tir contré par un joueur de champ n'est pas un tir cadré (il reste crédité s'il entre).
function shotBlocked(m, p) {
  const s = m.shot;
  if (p.role === 'GK' || !s.onTarget || s.blocked || s.t > 2) return;
  s.blocked = true;
  m.stats[s.team].onTarget--;
  m.players[s.by].onTarget--;
}

// Ballon dévié sans contrôle (contre, amorti raté).
export function deflectTouch(m, p) {
  if (m.offsideMask[p.id] && offsideTouch(m, p)) return false;
  if (m.lastTouch !== p.id) m.prevTouch = m.lastTouch;
  if (p.role !== 'GK' || m.pass.active) auPied(m, p);
  if (p.team !== m.lastTeam) {
    m.offsideMask.fill(0);
    if (m.pass.active) m.emit('interception', p.team, p.id, m.pass.from);
  }
  m.pass.active = false;
  if (m.shot.active && p.team !== m.shot.team) shotBlocked(m, p);
  m.lastTouch = p.id;
  m.lastTeam = p.team;
  m.owner = -1;
  if (m.restart) { m.restart.touched = true; if (p.id !== m.restart.taker) m.restart.other = true; }
  permettre(m, p);
  return true;
}

function canTouch(p) {
  return !p.sentOff && !p.interdit && p.action !== ACT.FALL && p.action !== ACT.SLIDE && p.action !== ACT.DIVE
    && p.action !== ACT.TACKLE && !p.plan && p.kickCd <= 0;
}

function footDist(p, m) {
  const b = m.ball;
  const fx = p.x + Math.cos(p.facing) * 0.3, fz = p.z + Math.sin(p.facing) * 0.3;
  const d1 = segDist(fx, fz, m.prevBX, m.prevBZ, b.x, b.z);
  const d2 = segDist(p.x, p.z, m.prevBX, m.prevBZ, b.x, b.z);
  return Math.min(d1, d2);
}

export function updatePossession(m) {
  const b = m.ball;
  if (m.receiverT > 0) { m.receiverT -= DT; if (m.receiverT <= 0) m.receiver = -1; }
  m.pass.t += DT;
  m.shot.t += DT;
  if (m.shot.active && m.shot.t > 3.5) m.shot.active = false;
  m.stats[m.possTeam].poss += DT;

  if (m.holder >= 0) { holdBall(m); m.prevBX = b.x; m.prevBZ = b.z; return; }

  // Gardiens d'abord : un arrêt ne doit jamais être traversé.
  if (keeperContact(m)) { m.prevBX = b.x; m.prevBZ = b.z; return; }
  if (b.goalSide !== 0 || b.outKind !== 0) { m.prevBX = b.x; m.prevBZ = b.z; return; }

  if (b.y > 0.85 && b.y < 2.75) {
    if (aerialChance(m)) { m.prevBX = b.x; m.prevBZ = b.z; return; }
  }

  const owner = m.owner >= 0 ? m.players[m.owner] : null;
  if (owner && (owner.sentOff || owner.action === ACT.FALL || len(owner.x - b.x, owner.z - b.z) > 3.6)) m.owner = -1;

  if (b.y < 1.55) {
    let best = null, bestD = 99;
    // Ballon libre et pas trop vif : le plus proche le prend dès qu'il l'a à portée de jambe.
    const libre = !owner && !m.pass.active && !m.shot.active && b.y < 0.6 && len(b.vx, b.vz) < 9 ? plusProche(m) : null;
    if (libre) { libre.colle += DT; if (libre.colle > 0.3) libre.touchCd = 0; }
    for (let i = 0; i < 22; i++) if (m.players[i] !== libre) m.players[i].colle = 0;
    for (let i = 0; i < 22; i++) {
      const p = m.players[i];
      if (p === owner || !canTouch(p)) continue;
      // Un partenaire ne prend pas le ballon dans les pieds du porteur.
      if (owner && owner.team === p.team && (p.ai.ordre || len(p.x - b.x, p.z - b.z) > len(owner.x - b.x, owner.z - b.z) - 0.4)) continue;
      // Dans sa surface, un ballon qui n'est pas la passe d'un coéquipier se prend à la main.
      if (p.role === 'GK' && mainPermise(m, p)) continue;
      const dx = p.x - b.x, dz = p.z - b.z;
      if (dx > 3 || dx < -3 || dz > 3 || dz < -3) continue;
      if (p.touchCd > 0) continue;
      const d = footDist(p, m);
      let reach = 0.66;
      if (m.receiver === p.id) reach = 0.98;
      else if (p === libre && !vientAuPied(b, p, reach)) reach = LIBRE;
      else if (p.role === 'GK') reach = 0.8;
      else if (m.shot.active && p.team !== m.shot.team && m.players[m.shot.by].human >= 0) reach = m.diff[p.team].vsHuman?.contre ?? reach;
      else if (m.pass.active && p.team !== m.pass.team) {
        // Temps de réaction : un ballon qui vient d'être frappé se coupe moins bien.
        reach = (0.34 + 0.2 * m.diff[p.team].vision) * (m.pass.t < m.diff[p.team].react ? 0.6 : 1);
      }
      const foot = p.team !== m.lastTeam && m.pass.active;
      if (d > reach || (foot && m.pass.t < 0.08 && d > 0.3)) continue;
      const score = d - (m.receiver === p.id ? 0.15 : 0);
      if (score < bestD) { bestD = score; best = p; }
    }
    if (best) resolveTouch(m, best);
  }
  m.prevBX = b.x; m.prevBZ = b.z;
}

// Le ballon arrive tout seul dans ses pieds : inutile de tendre la jambe, le contrôle se fait plus près.
function vientAuPied(b, p, reach) {
  const dx = p.x - b.x, dz = p.z - b.z, d = len(dx, dz) || 1, vx = b.vx - p.vx, vz = b.vz - p.vz;
  return (vx * dx + vz * dz) / d > 1.5 && Math.abs(vx * dz - vz * dx) / (len(vx, vz) || 1) < reach * 0.8;
}

// Celui qui est au plus près d'un ballon libre, à moins de LIBRE.
const LIBRE = 0.9;
function plusProche(m) {
  const b = m.ball;
  let near = LIBRE, best = null;
  for (let i = 0; i < 22; i++) {
    const p = m.players[i], d = len(p.x - b.x, p.z - b.z);
    if (d < near && canTouch(p) && p.role !== 'GK') { near = d; best = p; }
  }
  return best;
}

function resolveTouch(m, p) {
  const b = m.ball;
  const own = m.owner >= 0 ? m.players[m.owner] : null;
  if (own && own.team !== p.team) {
    const od = len(own.x - b.x, own.z - b.z);
    if (od < 2.4) {
      const pd = len(p.x - b.x, p.z - b.z);
      if (pd > od + 0.2) return;
      // Duel : la protection du ballon compte.
      const shield = len(p.x - own.x, p.z - own.z) < pd ? 0.3 : 1;
      let q = 0.65 + (p.attrs.def - 75) * 0.008 - (own.attrs.tech - 75) * 0.013 + (p.attrs.power - own.attrs.power) * 0.002;
      q *= shield * (1 - 0.68 * elan(m, p));      // en pleine course, on passe à côté
      if (own.human >= 0 && p.human < 0 && m.diff[p.team].vsHuman) q *= m.diff[p.team].vsHuman.duel;
      q *= force(p, own);
      if (!m.rng.chance(clamp(q, 0.06, 0.85))) {
        p.touchCd = 0.5;
        p.stun = Math.max(p.stun, 0.16);
        return;
      }
      own.touchCd = 0.45;
      own.stun = Math.max(own.stun, 0.2);
      p.tackles++;
      m.emit('dispossess', p.team, p.id, own.id);
    }
  }

  const rel = len(b.vx - p.vx, b.vz - p.vz);
  if (m.lastTouch !== p.id && rel > 9.5) {
    let q = 0.97 - (rel - 9.5) * 0.034 + (p.attrs.tech - 75) * 0.006 + (b.y > 0.7 ? -0.12 : 0);
    if (m.receiver === p.id) q += 0.2;
    else if (p.team === m.lastTeam) q -= 0.05;
    else q -= 0.3 - 0.12 * m.diff[p.team].vision;
    if (!m.rng.chance(clamp(q, 0.06, 0.99))) {
      let nx = b.x - p.x, nz = b.z - p.z;
      const nl = len(nx, nz) || 1;
      nx /= nl; nz /= nl;
      const vn = b.vx * nx + b.vz * nz;
      if (vn < 0) { b.vx -= 1.5 * vn * nx; b.vz -= 1.5 * vn * nz; }
      b.vx = b.vx * 0.3 + m.rng.range(-1.5, 1.5);
      b.vz = b.vz * 0.3 + m.rng.range(-1.5, 1.5);
      b.vy = m.rng.range(0, 2.5);
      b.curl = 0; b.dip = 0;
      p.touchCd = 0.35;
      deflectTouch(m, p);
      return;
    }
  }
  if (!controlTouch(m, p)) return;
  const side = len(p.mx, p.mz) < 0.2 && len(p.vx, p.vz) < 5 ? openSide(m, p) : null;
  if (side) p.facing = Math.atan2(side[1], side[0]);
  accueillir(m, p);
}

// Contrôle orienté sans ordre : le receveur emmène le ballon à l'opposé de l'adversaire le plus
// proche, plutôt vers l'avant.
function openSide(m, p) {
  const d0 = m.dir(p.team);
  let ax = 0, az = 0, near = 5;
  for (let i = 0; i < 22; i++) {
    const o = m.players[i];
    if (o.team === p.team || o.sentOff) continue;
    const d = len(o.x - p.x, o.z - p.z);
    if (d < near && d > 0.01) { near = d; ax = (p.x - o.x) / d; az = (p.z - o.z) / d; }
  }
  if (near >= 5) return null;       // personne autour : le ballon est simplement posé
  ax += d0 * 0.6;
  const l = len(ax, az) || 1;
  return [ax / l, az / l];
}
