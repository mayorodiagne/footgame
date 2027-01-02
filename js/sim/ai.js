// Intelligence artificielle collective et individuelle (4-3-3).
// Règle d'or : un ou deux joueurs vont au ballon, les autres tiennent leur poste,
// marquent ou proposent une solution.
import { DT, HALF_L, HALF_W, ACT, KICK } from './constants.js';
import { clamp, len } from '../core/math.js';
import { FORMATION } from './teams.js';
import {
  canKick, doPass, doLob, doShot, doTackle, doSkill, laneRisk, openness,
  offsideLine, inCrossZone, aimAway, startKick,
} from './actions.js';
import { marqueur, contourner } from './defense.js';
import { rejoindre, tenirLeRythme } from './conduite.js';
import { suivreOrdre, libre } from './partenaire.js';
import { figurant } from './entrainement.js';

// Tentatives de tacle par seconde, à portée : ballon découvert, ballon protégé.
const SEUL = [4.5, 4, 3.8];      // le joueur plus près que ça du ballon s'en occupe ; sinon un partenaire presse (m)
export const TACLE_IA = Object.freeze({ ouvert: 8, couvert: 3.4 });
export const KEEP_OUT = 6;      // rayon autour du ballon réservé aux joueurs désignés
const ABSENT = 1.5;             // manette posée : aucune commande depuis ce temps (s)
const LACHE = 0.5;              // un duel que le joueur ne tient plus depuis ce temps (s) : un partenaire s'en mêle
// Ballon sur l'aile, près de notre but : un homme sur le porteur, un en couverture, les autres rentrent. `hommes` : attaquants pris un par un, à moins de
// `portee` du but et `large` de l'axe ;
// `postes` : places gardées devant le but, [distance de la ligne, vers le côté du ballon] (m).
const AILE = { fond: 30, bord: 12, hommes: 4, portee: 30, large: 19, postes: [[5.5, 2.5], [9, -1.5], [6.5, -6]], tenu: 3.5, marge: 2.5 };
// Une équipe soignée (`soin`) ne laisse pas son but ouvert : celle de la Légende, et celle d'un joueur en Pro. L'ordinateur Amateur ou Pro garde
// ses défauts : c'est ce qui laisse sa chance à un enfant. En Amateur, deux enfants face à face gardent aussi un jeu ouvert.
export function dirigee(m, t) {
  for (let i = 0; i < m.seats.length; i++) if (m.seats[i].team === t) return true;
  return false;
}
// Joueur dirigé dont la manette est posée : son équipe joue comme s'il n'était pas là.
// Un joueur qui ne donne pas de direction, ou qui commande un partenaire : le jeu peut courir pour lui.
const auRepos = (s) => s.appel.pilote || len(s.prev.x, s.prev.z) < 0.12;
/** La passe était pour lui, et il vient au ballon de lui-même : pendant une seconde et demie, sauf s'il l'a laissé filer d'un geste net (control.js). */
export const vaRecevoir = (m, s, p) => m.receiver === p.id && m.owner < 0 && m.holder < 0 && m.time - s.recoit < 1.5 && !(s.ecarte && !auRepos(s));
/** Le ballon lui arrive droit dessus (à moins de 60 cm, dans les deux secondes) et aucun adversaire ne peut l'avoir avant. */
function arrive(m, p) {
  const b = m.ball, v2 = b.vx * b.vx + b.vz * b.vz, x = p.x - b.x, z = p.z - b.z, t = (x * b.vx + z * b.vz) / Math.max(v2, 1e-6);
  if (v2 < 9 || t < 0 || t > 2 || len(x - b.vx * t, z - b.vz * t) > 0.6) return false;
  for (let i = (1 - p.team) * 11, n = i + 11; i < n; i++) if (!m.players[i].sentOff && m.timeToBall(m.players[i]) < t + 0.3) return false;
  return true;
}
const HESITE = 0.25;            // avance qu'il faut pour prendre le ballon à celui qui y court déjà (s)
const parti = (m, p) => p.human >= 0 && m.seats[p.human].inactif > ABSENT;

export function createTeamAI() {
  return { presser: -1, second: -1, chaser: -1, dispute: -1, cover: -1, lastPresser: -1, pressRequest: 0, equipe: 0, tient: 0, tientVu: 0, duelT: -9, duelVu: -9, soin: false, aile: false, habitude: 0, serreVu: -9, runCd: 1, markUsed: new Uint8Array(22), oppDone: new Uint8Array(22) };
}

// Une commande, n'importe laquelle : stick, bouton tenu ou bref, clavier, tactile ou manette. `manette` et `clavier` n'en sont pas, ils disent d'où elles viennent.
function commande(input) {
  for (const k in input) { const v = input[k]; if (v && k !== 'manette' && k !== 'clavier' && (typeof v !== 'number' || Math.abs(v) > 0.15)) return true; }
  return false;
}

export function updateAI(m) {
  for (let i = 0; i < m.seats.length; i++) { const s = m.seats[i]; s.inactif = commande(m.inputs[i]) ? 0 : s.inactif + DT; }
  for (let t = 0; t < 2; t++) {
    const a = m.ai[t];
    if (a.pressRequest > 0) a.pressRequest -= DT;
    if (a.equipe > 0) a.equipe -= DT;
    if (a.runCd > 0) a.runCd -= DT;
  }
  const phase = m.phase;
  const dynamic = phase === 'play' || (phase === 'setpiece' && (m.sp.type === 'throwin' || m.sp.type === 'goalkick') && !m.sp.shootout);
  if (dynamic) {
    if (m.steps % 6 === 0) planTeam(m, 0);
    else if (m.steps % 6 === 3) planTeam(m, 1);
  }
  for (let i = 0; i < 22; i++) {
    const p = m.players[i];
    if (p.sentOff || p.role === 'GK') continue;
    if (p.ai.runT > 0) p.ai.runT -= DT;
    if (p.ai.decisionT > 0) p.ai.decisionT -= DT;
    if (p.human >= 0) p.ai.ordre = '';
    if (p.human >= 0 && (phase === 'play' || phase === 'setpiece')) continue;
    // Partenaire commandé par un joueur : il obéit avant tout.
    if (p.ai.ordre && suivreOrdre(m, p)) continue;
    if (m.atelier && phase === 'play' && figurant(m, p)) { if (m.owner !== p.id) holdSpot(m, p); continue; }
    if (phase === 'play') {
      if (m.owner === p.id) driveCarrier(m, p);
      else steer(m, p);
    } else if (phase === 'setpiece') {
      // Pendant la course du gardien, chacun attend le ballon à sa place : le partenaire montré ne rentre pas dans sa propre surface.
      if (m.sp.taker === p.id || (m.sp.course && m.sp.type === 'goalkick')) { p.mx = 0; p.mz = 0; }
      else holdSpot(m, p);
    } else if (phase === 'goal') {
      celebrate(m, p);
    } else if (phase === 'dead' || phase === 'change') {
      if (!m.banc.scene || m.banc.scene.pid !== p.id) idleDrift(m, p);
    } else { p.mx = 0; p.mz = 0; }
  }
  if (phase === 'play') { crowdControl(m, 0); crowdControl(m, 1); }
}

const near = new Int32Array(11);
const nearScore = new Float64Array(11);

// Garde-fou anti-essaim : jamais plus de trois joueurs d'une équipe autour du ballon.
// Les moins prioritaires (ni porteur, ni receveur, ni désignés) sont écartés.
function crowdControl(m, t) {
  const b = m.ball;
  let n = 0;
  for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
    const p = m.players[i];
    if (p.sentOff) continue;
    // Position anticipée pour freiner avant d'arriver.
    const d = Math.min(len(p.x - b.x, p.z - b.z), len(p.x + p.vx * 0.35 - b.x - b.vx * 0.2, p.z + p.vz * 0.35 - b.z - b.vz * 0.2));
    if (d >= 5) continue;
    let s = d;
    if (p.human >= 0) s -= 30;
    else if (m.owner === i) s -= 20;
    else if (m.receiver === i) s -= 15;
    else if (p.ai.ordre) s -= 12;
    else if (p.ai.job === 'press' || p.ai.job === 'chase') s -= 10;
    else if (p.ai.job === 'second') s -= 5;
    let k = n++;
    while (k > 0 && nearScore[k - 1] > s) { nearScore[k] = nearScore[k - 1]; near[k] = near[k - 1]; k--; }
    nearScore[k] = s; near[k] = i;
  }
  for (let k = 2; k < n; k++) {
    const p = m.players[near[k]];
    if (p.human >= 0 || p.ai.ordre || m.owner === p.id || m.receiver === p.id) continue;
    let nx = p.x - b.x, nz = p.z - b.z;
    const d = len(nx, nz) || 1;
    nx /= d; nz /= d;
    p.mx = nx; p.mz = nz; p.sprint = d < 3.6;
  }
}

function idleDrift(m, p) {
  goTo(p, p.ai.tx, p.ai.tz, false, 0.35);
}

function celebrate(m, p) {
  const s = m.players[m.goalScorer >= 0 ? m.goalScorer : 0];
  if (p.team === m.goalTeam) {
    if (p === s) goTo(p, Math.sign(m.goalX) * (HALF_L - 6), (s.z >= 0 ? 1 : -1) * (HALF_W - 4), m.phaseT < 2.2, 0.9);
    else {
      const ang = p.slot * 0.9;
      goTo(p, s.x + Math.cos(ang) * 1.6, s.z + Math.sin(ang) * 1.6, m.phaseT > 0.4, 0.85);
    }
    if (p.action === ACT.NONE && len(p.vx, p.vz) < 2) m.setAction(p, ACT.CELEBRATE, 1.4);
  } else {
    p.mx = 0; p.mz = 0;
    if (p.action === ACT.NONE && len(p.vx, p.vz) < 1.5) m.setAction(p, ACT.DEJECT, 2);
  }
}

function goTo(p, x, z, sprint, urgency = 1) {
  const dx = x - p.x, dz = z - p.z, d = len(dx, dz);
  const moving = p.vx !== 0 || p.vz !== 0;
  if (d < (moving ? 0.5 : 1.4)) { p.mx = 0; p.mz = 0; return; }
  const brake = Math.sqrt(2 * 12 * Math.max(0, d - 0.3)) / 6.1;
  const s = Math.min(clamp(d / 3.5, 0.3, 1) * urgency, Math.max(0.25, brake));
  p.mx = (dx / d) * s; p.mz = (dz / d) * s;
  p.sprint = sprint && d > 4;
}

function holdSpot(m, p) {
  goTo(p, p.ai.tx, p.ai.tz, false, 1);
}

// ---------------------------------------------------------------- Plan collectif
export function anchor(m, p, attack, ballU, ballV) {
  let slot = p.slot;
  // Un central expulsé est remplacé par le milieu défensif.
  if (slot === 5) {
    if (m.players[p.team * 11 + 2].sentOff) slot = 2;
    else if (m.players[p.team * 11 + 3].sentOff) slot = 3;
  }
  const f = FORMATION[slot];
  let u, v;
  const defender = slot >= 1 && slot <= 4, forward = slot >= 8;
  if (attack) {
    u = f.u * 0.62 + ballU * 0.56 + 0.2;
    v = f.v * 0.94 + ballV * 0.12;
    if (defender) {
      const cap = slot === 2 || slot === 3 ? 0.08 : 0.5;
      u = Math.min(u, Math.max(ballU - 0.12, -0.6), cap);
    }
    if (slot === 5) u = Math.min(u, ballU + 0.02, 0.3);
  } else {
    u = f.u * 0.56 + ballU * 0.56 - 0.1;
    v = f.v * 0.64 + ballV * 0.36;
    if (defender) u = clamp(Math.min(u, ballU - 0.08), -0.8, 0.25);
    if (forward) u = Math.max(u, -0.3 + (slot === 9 ? 0.12 : 0));
  }
  u = clamp(u, -0.86, 0.9);
  v = clamp(v, -0.94, 0.94);
  const d = m.dir(p.team);
  p.ai.tx = u * HALF_L * d;
  p.ai.tz = v * HALF_W * d;
}

function planTeam(m, t) {
  const team = m.ai[t];
  const d = m.dir(t);
  const b = m.ball;
  const diff = m.diff[t];
  const first = t * 11, last = first + 11;
  const owner = m.holder >= 0 ? m.players[m.holder] : m.owner >= 0 ? m.players[m.owner] : null;
  const passTeam = m.pass.active ? m.pass.team : -1;
  const attack = owner ? owner.team === t : passTeam >= 0 ? passTeam === t : m.possTeam === t;
  const loose = !owner && !m.pass.active;
  const ballU = b.x * d / HALF_L, ballV = b.z * d / HALF_W;

  for (let i = first + 1; i < last; i++) {
    const p = m.players[i];
    p.ai.job = 'shape'; p.ai.vite = false;
    p.ai.mark = -1;
    anchor(m, p, attack, ballU, ballV);
  }
  const avant = team.dispute;
  team.presser = -1; team.second = -1; team.chaser = -1; team.cover = -1; team.dispute = -1;

  // Humain de l'équipe proche du ballon : l'IA ne se jette pas en plus.
  team.soin = m.diff[t].id === 2 || m.diff[t].id === 1 && dirigee(m, t);
  if (attack) team.aile = false;
  let humanNear = 99, humanMarque = false, tenant = null;
  for (let i = 0; i < m.seats.length; i++) {
    const s = m.seats[i];
    if (s.team !== t) continue;
    const p = m.players[s.pid];
    if (parti(m, p)) continue;
    const dd = len(p.x - b.x, p.z - b.z);
    if (dd < humanNear) { humanNear = dd; tenant = p; humanMarque = m.time - m.players[s.pid].marque < 0.3; }
  }

  const inFlight = m.pass.active && m.receiver >= 0;
  const notreSix = m.phase === 'setpiece' && m.sp.type === 'goalkick' && m.sp.team === t;      // ballon posé pour notre gardien : personne n'y va
  if (!notreSix && (loose || (inFlight && passTeam !== t) || (!owner && !inFlight))) {
    // Ballon libre ou passe adverse : un seul chasseur.
    let best = -1, bt = 99, ix = 0, iz = 0;
    for (let i = first + 1; i < last; i++) {
      const p = m.players[i];
      if (p.sentOff || !libre(p) || p.action === ACT.FALL) continue;
      const v = m.timeToBall(p);
      if (v < bt) { bt = v; best = i; ix = m.ipX; iz = m.ipZ; }
    }
    // Le joueur dirigé compte s'il va au ballon. Stick au repos, il y court de lui-même quand il est le mieux placé (control.js) ; parti ailleurs,
    // un partenaire y va tout de suite à sa place.
    // À une remise en jeu, le ballon est à son tireur : rien ne dépend du stick.
    const aPersonne = m.phase === 'play' && (loose || !inFlight || (m.pass.tete && passTeam !== t));
    let human = 99, seul = -1, st = 99;
    for (let i = 0; i < m.seats.length; i++) {
      const s = m.seats[i], p = m.players[s.pid];
      if (p.team !== t || p.sentOff || p.interdit) continue;
      const v = m.timeToBall(p), repos = auRepos(s), x = m.ipX - p.x, z = m.ipZ - p.z, sx = s.prev.x, sz = s.prev.z;
      if (aPersonne && m.receiver === p.id && repos && arrive(m, p)) { human = Math.min(human, v); continue; }      // le ballon lui arrive dans les pieds : il l'attend
      const recoit = vaRecevoir(m, s, p) && !parti(m, p);      // la passe était pour lui : il y va, stick tenu ou non (control.js)
      if (aPersonne && p.role !== 'GK' && (repos || recoit) && !m.locked(p) && v < st && (loose || !inFlight || v < m.pass.t + 1.1)) { st = v; seul = p.id; }
      if (parti(m, p) || (aPersonne && !repos && !recoit && len(x, z) > 1.5 && sx * x + sz * z < 0.35 * len(x, z) * len(sx, sz))) continue;
      if (!aPersonne || !(repos || recoit)) human = Math.min(human, v);
    }
    // En passe adverse, on n'intercepte que si c'est jouable.
    const worth = best >= 0 && (loose || !inFlight || bt < m.pass.t + 1.1), prend = m.keeperOf(t).gk.prend > 0;
    // Un seul des deux y va ; celui qui court déjà continue, sauf si l'autre est nettement mieux placé.
    if (seul >= 0 && !prend && st < human && st < bt + (avant === seul ? HESITE : 0) - (avant >= 0 && avant !== seul ? HESITE : 0)) team.dispute = seul;
    else if (worth && human > bt - 0.25 && !prend) {
      team.chaser = best; team.dispute = best;
      const p = m.players[best];
      p.ai.job = 'chase';
      p.ai.tx = ix; p.ai.tz = iz;
    }
  }
  if (attack) planAttack(m, t, owner);
  else planDefence(m, t, owner, humanNear, humanMarque, tenant);

  spaceOut(m, t);
  // Personne d'autre ne vient s'agglutiner autour du ballon.
  for (let i = first + 1; i < last; i++) {
    const p = m.players[i];
    const j = p.ai.job;
    if (j === 'press' || j === 'chase' || j === 'second' || m.receiver === i) continue;
    const dx = p.ai.tx - b.x, dz = p.ai.tz - b.z, dd = len(dx, dz);
    const keep = j === 'mark' || j === 'cover' ? 4.5 : KEEP_OUT;
    if (dd < keep) {
      const nx = dd > 0.1 ? dx / dd : -d, nz = dd > 0.1 ? dz / dd : 0;
      p.ai.tx = clamp(b.x + nx * keep, -HALF_L + 1, HALF_L - 1);
      p.ai.tz = clamp(b.z + nz * keep, -HALF_W + 1, HALF_W - 1);
      // Si la ligne renvoie sur place (bord du terrain), on s'écarte vers l'intérieur.
      if (len(p.ai.tx - b.x, p.ai.tz - b.z) < keep - 1) p.ai.tz = b.z - Math.sign(b.z || 1) * keep;
    }
  }
}

function spaceOut(m, t) {
  for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
    const a = m.players[i];
    if (a.sentOff) continue;
    for (let j = i + 1; j < t * 11 + 11; j++) {
      const c = m.players[j];
      if (c.sentOff) continue;
      const dx = c.ai.tx - a.ai.tx, dz = c.ai.tz - a.ai.tz, d = len(dx, dz);
      if (d >= 5) continue;
      const nx = d > 0.1 ? dx / d : 0, nz = d > 0.1 ? dz / d : 1;
      const push = (5 - d) * 0.5;
      a.ai.tx -= nx * push; a.ai.tz -= nz * push;
      c.ai.tx += nx * push; c.ai.tz += nz * push;
    }
  }
}

function nearestFree(m, t, x, z, maxD, used, depuis = 1, jusque = 10) {
  let best = -1, bd = maxD;
  for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
    const p = m.players[i];
    if (used[i] || p.sentOff || !libre(p) || p.slot < depuis || p.slot > jusque) continue;
    const d = len(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// Le mieux placé des défenseurs et des milieux prend cet adversaire, entre lui et le but.
function prendre(m, t, opp, gx, tight, vite = false) {
  const b = m.ball, diff = m.diff[t], used = m.ai[t].markUsed;
  const o = m.players[opp];
  let best = -1, bd = 17;
  for (let i = t * 11 + 1; i < t * 11 + 8; i++) {
    const p = m.players[i];
    if (used[i] || p.sentOff || !libre(p)) continue;
    const dd = len(p.ai.tx - o.x, p.ai.tz - o.z) * 0.6 + len(p.x - o.x, p.z - o.z) * 0.4;
    if (dd < bd) { bd = dd; best = i; }
  }
  if (best < 0) return false;
  used[best] = 1;
  const p = m.players[best];
  p.ai.job = 'mark'; p.ai.vite = vite;
  p.ai.mark = opp;
  const nx = gx - o.x, nz = -o.z, n = len(nx, nz) || 1;
  const bx = b.x - o.x, bz = b.z - o.z, bn = len(bx, bz) || 1;
  const goalSide = 2.6 - tight * 1.3;
  const lane = diff.lanes * 0.9;
  const mx = o.x + o.vx * 0.3 + (nx / n) * goalSide + (bx / bn) * lane;
  const mz = o.z + o.vz * 0.3 + (nz / n) * goalSide + (bz / bn) * lane;
  p.ai.tx += (mx - p.ai.tx) * tight;
  p.ai.tz += (mz - p.ai.tz) * tight;
  return true;
}

// Les places devant le but : chacune est tenue, par un homme déjà là, le joueur compris, ou par le défenseur ou le milieu libre le plus proche.
function garderLeBut(m, t, gx) {
  const b = m.ball, d = m.dir(t), used = m.ai[t].markUsed, cote = Math.sign(b.z) || 1;
  for (let k = 0; k < AILE.postes.length; k++) {
    const x = gx + d * AILE.postes[k][0], z = cote * AILE.postes[k][1]; let best = -1, bd = 24, la = false;
    for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
      const p = m.players[i]; if (p.sentOff) continue;
      if (p.human >= 0) { la ||= !parti(m, p) && len(p.x - x, p.z - z) < AILE.tenu; continue; }
      if (p.slot > 7) continue;
      if (used[i]) { la ||= p.ai.job !== 'press' && len(p.ai.tx - x, p.ai.tz - z) < AILE.tenu; continue; }
      const e = len(p.x - x, p.z - z); if (libre(p) && e < bd) { bd = e; best = i; }
    }
    if (la || best < 0) continue;
    used[best] = 1; const p = m.players[best]; p.ai.job = 'recover'; p.ai.vite = true; p.ai.tx = x; p.ai.tz = z;
  }
}

// Ballon sur l'aile près de notre but, ou passe adverse qui arrive dans nos trente-cinq derniers mètres : chaque attaquant devant le but a son
// homme, et les places devant le but sont tenues, avant que d'autres ne sortent aider sur le côté. Vrai si le ballon est sur l'aile.
function garderLaSurface(m, t, gx, carrier) {
  const team = m.ai[t], b = m.ball, d = m.dir(t), done = team.oppDone;
  const vise = !carrier && m.receiver >= 0 ? m.players[m.receiver] : null, u = Math.min(b.x * d, vise ? vise.x * d : 99);
  if (u > -HALF_L * 0.33) return team.aile = false;
  const marge = team.aile ? AILE.marge : 0, aile = team.aile = HALF_L + u < AILE.fond + marge && Math.abs(b.z) > AILE.bord - marge;      // sans marge, un porteur qui longe la limite faisait hésiter toute la défense
  if (!aile && !vise) return false;
  for (let n = 0; n < AILE.hommes; n++) {
    let opp = -1, od = AILE.portee;
    for (let i = (1 - t) * 11 + 1; i < (1 - t) * 11 + 11; i++) {
      const o = m.players[i], e = len(o.x - gx, o.z);
      if (!done[i] && !o.sentOff && o !== carrier && Math.abs(o.z) < AILE.large && e < od) { od = e; opp = i; }
    }
    if (opp < 0) break;
    done[opp] = 1;
    prendre(m, t, opp, gx, 1, true);
  }
  garderLeBut(m, t, gx);
  return aile;
}

function planDefence(m, t, owner, humanNear, humanMarque, tenant) {
  const team = m.ai[t];
  const d = m.dir(t);
  const b = m.ball;
  const diff = m.diff[t];
  const gx = -d * HALF_L;
  const used = team.markUsed;
  used.fill(0);
  if (team.chaser >= 0) used[team.chaser] = 1;
  const ballU = b.x * d / HALF_L, soin = team.soin, done = team.oppDone;
  done.fill(0);

  const carrier = owner && owner.team !== t && m.holder < 0 ? owner : null;
  if (!carrier) team.tient = 0;
  if (carrier) {
    // Pressing : le mieux placé, de préférence entre le ballon et notre but.
    let best = -1, bs = 999;
    for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
      const p = m.players[i];
      if (p.sentOff || !libre(p) || p.action === ACT.FALL) continue;
      let s = len(p.x - b.x, p.z - b.z);
      if ((p.x - b.x) * d > 0.5) s += 3.5;
      if (i === team.lastPresser) s -= 2;
      if (p.stun > 0) s += 3;
      if (s < bs) { bs = s; best = i; }
    }
    // En Légende, un partenaire presse aussi, sauf si le joueur marque : c'est alors son duel.
    let humanDoes = humanNear < SEUL[diff.id] && (diff.id < 2 || humanMarque) && team.pressRequest <= 0, couvre = false;
    // Le duel est au joueur tant qu'il le tient : entre le porteur et le but, et en mouvement. Dépassé mais lancé vers le ballon, un
    // partenaire se place derrière lui, sans toucher au ballon ; immobile ou parti ailleurs, un partenaire prend le porteur et le lui rend dès qu'il revient.
    if (humanNear < SEUL[diff.id]) { if (m.time - team.duelVu > 0.3) team.duelT = m.time; team.duelVu = m.time; }      // un duel qui commence : il a sa demi-seconde
    if (humanDoes && !humanMarque) {
      const rx = b.x - tenant.x, rz = b.z - tenant.z;
      const lance = (tenant.vx * rx + tenant.vz * rz) / (len(rx, rz) || 1) > 0.6, devant = len(tenant.x - gx, tenant.z) < len(carrier.x - gx, carrier.z) + 0.4;
      if (tenant.action !== ACT.NONE || devant && (lance || len(tenant.vx, tenant.vz) > 0.8)) team.duelT = m.time;
      if (m.time - team.duelT > LACHE) { if (!lance) humanDoes = false; else couvre = diff.id > 0 || !dirigee(m, 1 - t); }      // en Amateur, pas contre un autre joueur : un dribble réussi reste une occasion
    } else team.duelT = m.time;
    const gu = -(b.x - gx) * -d;
    const wait = diff.id === 0 && gu > 50 && bs > 16;   // l'amateur ne presse pas haut
    if (best >= 0 && !humanDoes && !wait) {
      team.presser = best; team.lastPresser = best; used[best] = 1;
      m.players[best].ai.job = 'press';
    }
    const aile = soin && garderLaSurface(m, t, gx, carrier);
    if (couvre) {
      const nx = gx - carrier.x, nz = -carrier.z, n = len(nx, nz) || 1, x = carrier.x + carrier.vx * 0.4 + (nx / n) * 2.6, z = carrier.z + carrier.vz * 0.4 + (nz / n) * 2.6;
      const s = nearestFree(m, t, x, z, 16, used);
      if (s >= 0) { used[s] = 1; const p = m.players[s]; p.ai.job = 'second'; p.ai.tx = x; p.ai.tz = z; }
    }
    // Contre un joueur, la défense Pro de l'ordinateur se laisse attirer : un second défenseur vient aider sur le porteur et laisse un homme
    // libre. Pas en face à face : la défense y est celle d'un joueur.
    const attire = diff.vsHuman.attire !== undefined && ballU < diff.vsHuman.attire && m.seats.length > 0 && !m.seats.some((q) => q.team === t);
    const two = team.pressRequest > 0 || !aile && ((diff.pressers > 1 && ballU < 0.45) || ballU < -0.68 || attire);
    // Pressing d'équipe : un homme de plus, sur l'autre solution de passe.
    let prise = null;
    for (let n = two ? team.equipe > 0 ? 2 : 1 : 0; n > 0; n--) {
      // Le second homme vient du milieu : un défenseur qui sort laisse le but ouvert derrière lui. Un attaquant, seulement s'il est le plus près et derrière le ballon.
      const milieu = soin && team.pressRequest <= 0, px = b.x - d * 3, pz = b.z * 0.8;
      let s = nearestFree(m, t, px, pz, team.pressRequest > 0 ? 45 : 16, used, milieu ? 5 : 1);
      if (milieu && s >= 0 && m.players[s].slot > 7 && (m.players[s].x - b.x) * d > 0) s = nearestFree(m, t, px, pz, 16, used, 5, 7);
      if (s >= 0) {
        used[s] = 1; if (!prise) team.second = s;
        const p = m.players[s];
        p.ai.job = team.pressRequest > 0 || diff.id === 2 ? 'second' : 'cover';
        const nx = gx - carrier.x, nz = -carrier.z, n = len(nx, nz) || 1;
        p.ai.tx = carrier.x + (nx / n) * 3; p.ai.tz = carrier.z + (nz / n) * 3 - Math.sign(carrier.z || 1) * 2;
        let opt = null, od = 18;
        for (let i = (1 - t) * 11 + 1; i < (1 - t) * 11 + 11; i++) {
          const o = m.players[i];
          if (o === carrier || o === prise || o.sentOff) continue;
          const dd = len(o.x - carrier.x, o.z - carrier.z);
          if (dd > 4 && dd < od) { od = dd; opt = o; }
        }
        prise = opt;
        if (opt && diff.lanes > 0) {
          const f = clamp(5 / od, 0.3, 0.65);
          p.ai.tx = carrier.x + (opt.x - carrier.x) * f; p.ai.tz = carrier.z + (opt.z - carrier.z) * f;
        }
      }
    }
    // Le joueur marque depuis une seconde : un partenaire se rapproche et ferme la passe la plus facile, sans lui prendre son duel.
    team.tient = humanDoes && humanMarque ? team.tient + Math.min(m.time - team.tientVu, 0.3) : 0;
    if (diff.id > 0 && team.tient > 1) {
      const s = nearestFree(m, t, b.x - d * 2, b.z * 0.9, 16, used);
      if (s >= 0) {
        used[s] = 1;
        const p = m.players[s], nx = gx - carrier.x, nz = -carrier.z, n = len(nx, nz) || 1;
        p.ai.job = 'second';
        let opt = null, od = 16;
        for (let i = (1 - t) * 11 + 1; i < (1 - t) * 11 + 11; i++) {
          const o = m.players[i], dd = len(o.x - carrier.x, o.z - carrier.z);
          if (o !== carrier && !o.sentOff && dd > 3 && dd < od) { od = dd; opt = o; }
        }
        const k = opt ? 1 : 2;      // à 2 m du porteur, entre notre but et cette passe
        p.ai.tx = carrier.x + carrier.vx * 0.3 + (nx / n) * k; p.ai.tz = carrier.z + carrier.vz * 0.3 + (nz / n) * k;
        if (opt) { p.ai.tx += (opt.x - carrier.x) / od; p.ai.tz += (opt.z - carrier.z) / od; }
        // Il laisse sa place au joueur qui marque.
        const ex = p.ai.tx - tenant.x, ez = p.ai.tz - tenant.z, e = len(ex, ez);
        if (e < 1.5) {
          const cote = Math.sign((p.x - tenant.x) * -nz + (p.z - tenant.z) * nx) || 1;
          p.ai.tx = tenant.x + (-nz / n) * cote * 1.5; p.ai.tz = tenant.z + (nx / n) * cote * 1.5;
        }
      }
    }
    // Couverture dans l'axe.
    const cx = b.x + (gx - b.x) * 0.3, cz = b.z * 0.65;
    const c = nearestFree(m, t, cx, cz, 18, used);
    if (c >= 0) {
      used[c] = 1; team.cover = c;
      const p = m.players[c];
      p.ai.job = 'cover';
      const nx = gx - b.x, nz = -b.z, n = len(nx, nz) || 1;
      const off = clamp(n * 0.3, 6, 11);
      p.ai.tx = b.x + (nx / n) * off; p.ai.tz = b.z + (nz / n) * off;
    }
  }

  if (!carrier && soin && m.pass.active && m.pass.team !== t) garderLaSurface(m, t, gx, null);      // la passe ou le centre est en l'air
  team.tientVu = m.time;

  // Repli : à la perte du ballon, ceux qui sont restés devant reviennent vite derrière lui.
  if (m.time - m.possChangeT < 3.5) {
    for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
      const p = m.players[i];
      if (used[i] || p.sentOff || !libre(p) || p.slot === 9) continue;
      if ((p.x - b.x) * d > 1) p.ai.job = 'recover';
    }
  }

  // Marquage : les adversaires les plus dangereux d'abord.
  const tight = diff.markTight;
  for (let k = 0; k < 6; k++) {
    let opp = -1, ou = 1e9;
    for (let i = (1 - t) * 11 + 1; i < (1 - t) * 11 + 11; i++) {
      const o = m.players[i];
      if (done[i] || o.sentOff || (carrier && o === carrier)) continue;
      const u = o.x * d + Math.abs(o.z) * 0.25;
      if (u < ou) { ou = u; opp = i; }
    }
    if (opp < 0 || ou > 16) break;
    done[opp] = 1;
    prendre(m, t, opp, gx, tight);
  }
}

function planAttack(m, t, owner) {
  const team = m.ai[t];
  const d = m.dir(t);
  const b = m.ball;
  const diff = m.diff[t];
  const carrier = owner && owner.team === t ? owner : null;
  const ballU = b.x * d / HALF_L;
  const line = offsideLine(m, t);
  const wide = Math.abs(b.z) > 14;
  const finalThird = ballU > 0.42;
  const side = b.z >= 0 ? 1 : -1;
  const used = team.markUsed;
  used.fill(0);
  if (carrier) used[carrier.id] = 1;
  if (team.chaser >= 0) used[team.chaser] = 1;
  if (m.receiver >= 0) used[m.receiver] = 1;

  // Soutien : le milieu le plus proche propose une solution en retrait.
  if (carrier) {
    let best = -1, bd = 30;
    for (let i = t * 11 + 5; i < t * 11 + 8; i++) {
      const p = m.players[i];
      if (used[i] || p.sentOff || !libre(p)) continue;
      const dd = len(p.x - carrier.x, p.z - carrier.z);
      if (dd < bd) { bd = dd; best = i; }
    }
    if (best >= 0) {
      const p = m.players[best];
      used[best] = 1;
      p.ai.job = 'support';
      p.ai.tx = carrier.x - d * 6;
      p.ai.tz = carrier.z - (carrier.z >= 0 ? 1 : -1) * 10;
    }
    // Seconde solution : à hauteur, là où la ligne de passe est la plus dégagée.
    let second = -1, sd = 26;
    for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
      const p = m.players[i];
      if (used[i] || p.sentOff || !libre(p) || p.slot === 2 || p.slot === 3) continue;
      const dd = len(p.x - carrier.x, p.z - carrier.z);
      if (dd < sd) { sd = dd; second = i; }
    }
    if (second >= 0) {
      const p = m.players[second];
      let bx = 0, bz = 0, br = 99;
      for (const [ox, oz] of [[3, 11], [3, -11], [-2, 13], [-2, -13], [9, 8], [9, -8]]) {
        const x = clamp(carrier.x + d * ox, -HALF_L + 3, HALF_L - 6), z = clamp(carrier.z + oz, -HALF_W + 3, HALF_W - 3);
        const r = laneRisk(m, carrier.x, carrier.z, x, z, t) + len(x - p.x, z - p.z) * 0.035 - ox * d * d * 0.02;
        if (r < br) { br = r; bx = x; bz = z; }
      }
      used[second] = 1;
      p.ai.job = 'support';
      p.ai.tx = bx; p.ai.tz = bz;
    }
  }

  for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
    const p = m.players[i];
    if (used[i] || p.sentOff) continue;
    const slot = p.slot;
    const fs = FORMATION[slot].v * d;       // côté du joueur en coordonnées terrain
    if (slot === 8 || slot === 10) {
      // Ailiers : largeur, puis second poteau quand le centre vient de l'autre côté.
      if (finalThird && wide && Math.sign(fs) !== side) {
        p.ai.tx = d * (HALF_L - 7.5); p.ai.tz = -side * 5.5;
      } else {
        p.ai.tx = d * clamp(Math.max(ballU * HALF_L + 9, p.ai.tx * d), -20, Math.min(line - 0.6, HALF_L - 6));
        p.ai.tz = Math.sign(fs) * (finalThird ? 25 : 28);
      }
    } else if (slot === 9) {
      if (finalThird && wide) { p.ai.tx = d * (HALF_L - 8.5); p.ai.tz = side * 2; }
      else {
        p.ai.tx = d * clamp(ballU * HALF_L + 16, -5, Math.min(line - 0.7, HALF_L - 11));
        p.ai.tz = b.z * 0.25;
      }
    } else if ((slot === 6 || slot === 7) && finalThird) {
      // Un milieu arrive à l'entrée de la surface.
      p.ai.tx = d * (HALF_L - (Math.sign(fs) === side ? 22 : 17));
      p.ai.tz = Math.sign(fs) * (Math.sign(fs) === side ? 14 : 4);
    } else if ((slot === 1 || slot === 4) && ballU > 0 && Math.sign(fs) === side) {
      p.ai.tx = d * clamp(ballU * HALF_L + 4, -10, HALF_L - 16);
      p.ai.tz = Math.sign(fs) * 30;
    }
    if (carrier && slot >= 5) {
      // Garder ses distances avec le porteur.
      const dx = p.ai.tx - carrier.x, dz = p.ai.tz - carrier.z, dd = len(dx, dz);
      if (dd < 8) { p.ai.tx = carrier.x + (dx / (dd || 1)) * 8; p.ai.tz = carrier.z + (dz / (dd || 1)) * 8; }
    }
  }

  // Appels en profondeur.
  if (carrier && team.runCd <= 0 && ballU > -0.45) {
    team.runCd = 0.8 + m.rng.next() * 1.3;
    if (m.rng.chance(diff.runs * (gere(m, t) ? 0.4 : 1))) {
      const slot = m.rng.chance(0.75) ? 8 + m.rng.int(3) : 6 + m.rng.int(2);
      const p = m.players[t * 11 + slot];
      if (!p.sentOff && p !== carrier && libre(p) && p.x * d > carrier.x * d - 6) {
        p.ai.runT = 2.3;
        p.ai.runX = d * clamp(line + 12, -10, HALF_L - 7);
        p.ai.runZ = clamp(p.z * 0.75 + m.rng.range(-6, 6), -26, 26);
      }
    }
  }
  for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
    const p = m.players[i];
    if (p.ai.runT > 0 && i !== team.chaser && i !== m.receiver && (!carrier || carrier.id !== i) && libre(p)) {
      p.ai.job = 'run';
      p.ai.tx = p.ai.runX; p.ai.tz = p.ai.runZ;
    }
    // Les appels respectent la ligne de hors-jeu (selon le niveau).
    if (i !== m.receiver && m.config.offside && p.ai.tx * d > line - 0.4 && diff.offsideSense > ((p.id * 37 + (m.steps >> 8)) % 100) / 100) {
      p.ai.tx = d * (line - 0.6);
    }
  }
}

// ---------------------------------------------------------------- Mouvement individuel
function steer(m, p) {
  const b = m.ball;
  const a = p.ai;
  if (m.receiver === p.id && m.pass.active) {
    m.timeToBall(p);
    let x = m.ipX, z = m.ipZ;
    if (len(x - p.x, z - p.z) < 0.4) { x = b.x; z = b.z; }
    goTo(p, x, z, len(x - p.x, z - p.z) > 2.5, 1);
    if (len(x - p.x, z - p.z) > 0.25) {
      const dx = x - p.x, dz = z - p.z, d = len(dx, dz);
      p.mx = dx / d; p.mz = dz / d;
    }
    return;
  }
  if (a.job === 'press' && m.owner >= 0 && m.players[m.owner].team !== p.team) { press(m, p); return; }
  if (a.job === 'chase') {
    m.timeToBall(p);
    const x = m.ipX, z = m.ipZ;
    const dx = x - p.x, dz = z - p.z, d = len(dx, dz);
    if (d > 0.3) { p.mx = dx / d; p.mz = dz / d; p.sprint = d > 2.5; }
    else { p.mx = (b.x - p.x); p.mz = (b.z - p.z); }
    return;
  }
  const dist = len(a.tx - p.x, a.tz - p.z);
  // Celui qui couvre court aussi : au petit trot, il se laissait dépasser par un porteur lancé.
  const sprint = (a.job === 'run' && dist > 2) || dist > 11 || ((a.job === 'mark' || a.job === 'recover') && dist > (a.vite ? 2 : 4)) || (a.job === 'cover' && dist > 3 && m.ai[p.team].soin);
  goTo(p, a.tx, a.tz, sprint, a.job === 'shape' ? 0.85 : 1);
  // Contournement du ballon : ne pas traîner dans les pieds du porteur.
  const bx = p.x - b.x, bz = p.z - b.z, bd = len(bx, bz);
  if (bd < 4.2 && a.job !== 'second' && m.receiver !== p.id) {
    const k = (4.2 - bd) / 4.2 * 1.6;
    p.mx += (bx / (bd || 1)) * k;
    p.mz += (bz / (bd || 1)) * k;
  }
}

export function press(m, p) {
  const diff = m.diff[p.team];
  const c = m.players[m.owner];
  const b = m.ball;
  const gx = -m.dir(p.team) * HALF_L;
  let nx = gx - c.x, nz = -c.z;
  const n = len(nx, nz) || 1;
  nx /= n; nz /= n;
  const dc = len(p.x - c.x, p.z - c.z);
  const db = len(p.x - b.x, p.z - b.z);
  // Ballon découvert : poussé devant, ou plus près du défenseur que du corps qui le protège.
  const cb = len(c.x - b.x, c.z - b.z);
  const exposed = cb > 0.8 || (cb > 0.42 && db < dc - 0.3);
  const soft = c.human >= 0 ? diff.vsHuman : null;
  const standOff = soft ? soft.standOff : diff.standOff;
  if (dc < standOff + 1.2) p.ai.patience = (p.ai.patience || 0) + DT;
  else p.ai.patience = Math.max(0, (p.ai.patience || 0) - DT * 2);
  const go = p.ai.patience > (soft ? soft.commit : diff.commit) || (exposed && diff.id > 0 && db < 3.5);
  let x, z;
  // Le porteur lui tourne le dos : il le contourne au lieu de lui rentrer dedans.
  const tour = contourner(m, p, c);
  if (go) {
    x = b.x + b.vx * 0.12; z = b.z + b.vz * 0.12;
    if (tour) { x = tour.x; z = tour.z; }
  }
  else {
    if (dc < 4) { p.marque = m.time; p.regard = c.id; }      // il attend son moment, de face, en pas chassés
    const off = dc > 7 ? 1.2 : standOff;
    x = c.x + c.vx * 0.35 + nx * off; z = c.z + c.vz * 0.35 + nz * off;
  }
  const dx = x - p.x, dz = z - p.z, d = len(dx, dz);
  if (d > 0.2) {
    const s = go ? 1 : clamp(d / 1.6, 0.35, 1);
    p.mx = (dx / d) * s; p.mz = (dz / d) * s;
    p.sprint = d > 3.5 && diff.press > 0.45;
  }
  // La jambe ne porte pas loin : on juge la distance du ballon à l'instant où elle arrivera.
  const reach = len(b.x + b.vx * 0.12 - p.x - p.vx * 0.08, b.z + b.vz * 0.12 - p.z - p.vz * 0.08);
  // Le bon défenseur attend le bon ballon : le niveau Légende ne se jette que sur un ballon
  // découvert, ou vraiment à sa portée.
  const clean = diff.id < 2 || exposed || reach < 0.8;
  if (reach < (diff.id === 2 ? 1.05 : 1.2) && db < 2.2 && p.tackleCd <= 0 && p.stun <= 0 && clean && (go || exposed)) {
    if (m.rng.chance((tour ? 0.15 : 1) * diff.press * (soft ? soft.tackle : 1) * DT * (exposed ? TACLE_IA.ouvert : TACLE_IA.couvert))) doTackle(m, p, false);
  } else if (diff.id > 0 && db > 1.4 && db < 2.6 && dc < 2.8 && p.tackleCd <= 0) {
    // Tacle glissé quand l'adversaire s'échappe, jamais dans le dos.
    const behind = (p.x - c.x) * Math.cos(c.facing) + (p.z - c.z) * Math.sin(c.facing);
    if (behind > -0.5 && len(c.vx, c.vz) > 4 && m.rng.chance(DT * (diff.id === 2 ? 0.07 : 0.16 * diff.press))) doTackle(m, p, true);
  }
}

// ---------------------------------------------------------------- Porteur du ballon
function driveCarrier(m, p) {
  if (p.plan) {
    // Élan en cours : le joueur garde sa course.
    const sp = len(p.vx, p.vz);
    if (sp > 0.5) { p.mx = p.vx / sp; p.mz = p.vz / sp; }
    return;
  }
  if (p.ai.decisionT <= 0 && canKick(m, p)) decide(m, p);
  if (m.owner !== p.id || p.plan) return;
  const a = p.ai;
  let mx = a.dribX || m.dir(p.team), mz = a.dribZ || 0;
  // Rester sur le terrain.
  if (Math.abs(p.z) > HALF_W - 3 && mz * p.z > 0) mz = -mz * 0.3;
  if (Math.abs(p.x) > HALF_L - 3 && mx * p.x > 0) { mx = 0; mz = -Math.sign(p.z || 1); }
  [mx, mz] = rejoindre(m, p, mx, mz);
  const l = len(mx, mz) || 1;
  const sp = a.dribSpeed || 1;
  p.mx = (mx / l) * sp; p.mz = (mz / l) * sp;
  p.sprint = a.dribSprint;
  tenirLeRythme(m, p);
}

function openAngle(p, gx) {
  const a = Math.atan2(3.66 - p.z, Math.abs(gx - p.x));
  const b = Math.atan2(-3.66 - p.z, Math.abs(gx - p.x));
  return Math.abs(a - b);
}

function blockers(m, p, gx) {
  let n = 0;
  const vx = gx - p.x, vz = -p.z, l = len(vx, vz) || 1;
  for (let i = (1 - p.team) * 11 + 1; i < (1 - p.team) * 11 + 11; i++) {
    const o = m.players[i];
    if (o.sentOff) continue;
    const t = ((o.x - p.x) * vx + (o.z - p.z) * vz) / (l * l);
    if (t <= 0 || t > 1) continue;
    const d = len(o.x - p.x - vx * t, o.z - p.z - vz * t);
    if (d < 1.2) n += 1 - d / 2.4;
  }
  return n;
}

// Trois buts d'avance ou plus : une équipe de l'ordinateur gère. Elle garde le ballon et ne tire que bien placée.
function gere(m, t) {
  return m.score[t] - m.score[1 - t] >= 3 && !m.seats.some((s) => s.team === t);
}

const PRES = 4;
const PRUDENT = 0.72;
const DOUTE = [1.2, 0.3, 0.15];
const DEFI = [0.5, 0.35, 0.3];
// Un porteur marqué par un joueur, selon le niveau : il cherche TETU secondes à passer son homme, puis redonne le ballon. Un Amateur s'entête.
// Si on marque son équipe sans arrêt, elle s'y habitue (en HABITUDE secondes de marquage) et joue tout de suite ; elle l'oublie en OUBLI secondes.
const TETU = [0, 3, 3.5], HABITUDE = [0, 7, 10], OUBLI = 60;
const DEVANT = [-9, 0, 0];           // le marqueur ne le freine que s'il est encore devant lui (m)
const PERCE = [0, 0.6, 0.01];        // chance, à chaque décision, de tenter de l'éliminer d'un crochet ; en Légende il préfère presque toujours la passe
const DEUX = [0, 0.8, 0.2], SERRE = 1.7;   // la même chance quand deux adversaires sont à moins de SERRE mètres : passer entre eux ouvre le terrain
const PRIS = [0, 0, 0.7];             // et, pris à deux, il tient d'autant moins à garder le ballon
const ELAN = 1.4;                     // durée de l'accélération, geste compris (s)

// 0 : il s'accroche à son duel ; 1 : garder le ballon n'a plus d'avantage pour lui.
function lassitude(m, p, niveau) {
  const eq = m.ai[p.team], trou = m.time - eq.serreVu;
  eq.habitude = clamp(eq.habitude + (trou > 1.2 ? -trou / OUBLI : trou / HABITUDE[niveau]), 0, 1); eq.serreVu = m.time;
  if (m.time - p.ai.serreVu > 1.2) p.ai.serre = m.time;
  p.ai.serreVu = m.time;
  return clamp(m.time - p.ai.serre - TETU[niveau] * (1 - eq.habitude), 0, 1);
}

// Pour éliminer son marqueur, un crochet du côté où il y a le moins d'adversaires devant lui, et jamais vers la touche toute proche.
function percer(m, p) {
  const d = m.dir(p.team);
  let plus = p.z > HALF_W - 7 ? 2 : 0, moins = p.z < 7 - HALF_W ? 2 : 0;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const o = m.players[i], x = (o.x - p.x) * d, z = o.z - p.z;
    if (o.sentOff || x < -1 || x > 9 || Math.abs(z) > 9) continue;
    if (z > 0) plus += 1 / (1 + len(x, z)); else moins += 1 / (1 + len(x, z));
  }
  const cote = plus < moins ? 1 : -1;
  if (!doSkill(m, p, d * 0.2, cote)) return false;
  p.ai.perce = m.time + ELAN; p.ai.perceZ = cote; p.ai.skillT = m.time; p.ai.decisionT = 0.34; p.ai.dribX = d * 0.4; p.ai.dribZ = cote * 0.9;
  return true;
}

// Le geste fait, il file devant lui.
function accelerer(m, p) {
  p.ai.dribX = m.dir(p.team) * 0.95; p.ai.dribZ = p.ai.perceZ * 0.25; p.ai.dribSprint = true; p.ai.dribSpeed = 1; p.ai.decisionT = 0.1;
}
// Un joueur dirigé, le plus proche du porteur, lui barre la route à moins de PRES mètres.
function devant(m, p) {
  let near = PRES, o = null;
  for (let i = (1 - p.team) * 11 + 1; i < (1 - p.team) * 11 + 11; i++) {
    const q = m.players[i], d = len(q.x - p.x, q.z - p.z);
    if (!q.sentOff && d < near) { near = d; o = q; }
  }
  return !!o && o.human >= 0 && (o.x - p.x) * m.dir(p.team) > 0.5;
}

// `diff` : le niveau de l'équipe ; les tests s'en servent aussi pour un joueur moyen simulé.
export function decide(m, p, diff = m.diff[p.team]) {
  const calme = gere(m, p.team) ? 1 : 0;
  const rng = m.rng;
  const d0 = m.dir(p.team);
  const gx = d0 * HALF_L;
  const dg = len(gx - p.x, p.z);
  const u = p.x * d0;
  const noise = diff.noise;
  let press = 12, pressAng = 0, autour = 0;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const o = m.players[i];
    if (o.sentOff) continue;
    const d = len(o.x - p.x, o.z - p.z);
    if (d < SERRE) autour++;
    if (d < press) { press = d; pressAng = (o.x - p.x) * d0 / (d || 1); }
  }
  p.ai.decisionT = diff.decide * rng.range(0.8, 1.6) * (press < 2.6 ? 0.55 : 1);
  // Marqué de face par un joueur : les passes derrière le marqueur sont fermées, les autres se cherchent, il doit d'abord l'éliminer.
  // Un joueur seul devant lui sans le marquer : il tente souvent de l'éliminer balle au pied au lieu de donner le ballon tout de suite.
  const o1 = marqueur(m, p), ferme = o1 && o1.human >= 0 && (o1.x - p.x) * d0 > DEVANT[diff.id] ? o1 : null, defi = !ferme && u < 6 && devant(m, p);
  const las = ferme && diff.id > 0 ? lassitude(m, p, diff.id) : 0, doute = ferme ? DOUTE[diff.id] * (1 - las) : defi ? DEFI[diff.id] : 0;
  if (m.time < p.ai.perce && (dg > 18 || ferme)) { accelerer(m, p); return; }
  const fermee = (dx, dz, d) => (ferme && (dx * (ferme.x - p.x) + dz * (ferme.z - p.z)) / (d * (len(ferme.x - p.x, ferme.z - p.z) || 1)) > 0.35 ? 0.5 : doute);
  // Sans pression, on garde un peu le ballon avant de le lâcher.
  const settle = press > 3.5 && m.time - p.ai.since < 0.9 ? 0.28 : 0;

  // 0 dribble, 1 passe, 2 tir, 3 centre, 4 passe en profondeur, 5 dégagement
  let space = 14;
  for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
    const o = m.players[i];
    if (o.sentOff) continue;
    const ex = (o.x - p.x) * d0, ez = o.z - p.z;
    if (ex > -0.5 && ex < space && Math.abs(ez) < 1.6 + ex * 0.45) space = ex;
  }
  let best = 0;
  let bestS = 0.36 + Math.max(0, space - 1.5) / 12.5 * 0.55 + (p.role === 'RW' || p.role === 'LW' ? 0.08 : 0)
    - (press < 1.8 ? 0.22 : 0) - (u < -20 ? 0.2 : 0) + (u > 8 ? 0.08 : 0) + (u > 28 && space > 4 ? 0.2 : 0) + (ferme ? 0.45 - (0.65 + (autour > 1 ? PRIS[diff.id] : 0)) * las : 0) - calme * clamp((u - 5) / 15, 0, 1) * 0.25 + settle + rng.gauss() * noise;
  let bestId = -1;

  const ang = openAngle(p, gx);
  if (dg < diff.shootRange + 5 && ang > 0.16) {
    const bl = blockers(m, p, gx);
    let s = (diff.shootRange - dg) / 9 + ang * 1.3 - bl * 0.22 + 0.26 + (dg < 15 ? 0.45 : 0) + (press > 5 && dg < 23 ? 0.12 : 0) - (dg > 22 ? (dg - 22) * 0.16 : 0)
      // Un bon frappeur que personne ne gêne tente sa chance de loin.
      + (dg > 22 && press > 2 && p.attrs.shot >= 74 ? 1 : 0);
    s += rng.gauss() * noise * 0.7 - calme * (dg > 12 ? 0.65 : 0.25);
    if (s > bestS) { bestS = s; best = 2; }
  }
  if (inCrossZone(m, p) && u > 31) {
    let n = 0;
    for (let i = p.team * 11 + 5; i < p.team * 11 + 11; i++) {
      const q = m.players[i];
      if (q !== p && !q.sentOff && q.x * d0 > HALF_L - 20 && Math.abs(q.z) < 16) n++;
    }
    const s = (n > 0 ? 0.82 + n * 0.14 : 0.3) + (u > 42 ? 0.25 : 0) + rng.gauss() * noise;
    if (s > bestS) { bestS = s; best = 3; }
  }

  const line = offsideLine(m, p.team);
  const myShot = ang - dg * 0.012;
  for (let i = p.team * 11; i < p.team * 11 + 11; i++) {
    const q = m.players[i];
    if (q === p || q.sentOff) continue;
    const dx = q.x - p.x, dz = q.z - p.z, d = len(dx, dz);
    if (d < 4 || d > 42) continue;
    const adv = dx * d0;
    const offside = m.config.offside && q.x * d0 > line + 0.2;
    const lane = laneRisk(m, p.x, p.z, q.x, q.z, p.team);
    let s = 0.3 + adv * (calme ? 0.004 : 0.022) + calme * 0.06 + Math.min(openness(m, q), 8) * 0.05 - lane * (0.65 + diff.vision * 0.8)
      - Math.abs(d - 15) * 0.008;
    const qdg = len(gx - q.x, q.z);
    if (qdg < 22 && openAngle(q, gx) - qdg * 0.012 > myShot + 0.05) s += 0.38 * diff.vision;
    if (press < 2.8 && !doute) s += 0.2;
    if (ferme || doute) s -= fermee(dx, dz, d);
    if (offside && rng.next() < diff.offsideSense) s -= 2;
    if (q.role === 'GK') s -= u < -28 && press < 2.5 ? 0.35 : 1.4;
    if (i === p.ai.from && q.ai.runT > 0) s += 0.45 * diff.oneTwo;
    s += rng.gauss() * noise;
    if (s > bestS) { bestS = s; best = 1; bestId = i; }

    // Ballon dans la course.
    if (q.role !== 'GK' && adv > 2 && u > -25 && !offside && (q.x * d0 > u - 2) && rng.next() < diff.through * (calme ? 0.3 : 1)) {
      const tx = q.x + d0 * 10 + q.vx * 0.5, tz = q.z * 0.92 + q.vz * 0.5;
      if (tx * d0 < HALF_L - 6) {
        let oppD = 30;
        for (let k = (1 - p.team) * 11; k < (1 - p.team) * 11 + 11; k++) {
          const o = m.players[k];
          const od = len(o.x - tx, o.z - tz) + (o.role === 'GK' ? 3 : 0);
          if (!o.sentOff && od < oppD) oppD = od;
        }
        const mine = len(q.x - tx, q.z - tz);
        const s2 = 0.54 + (oppD - mine) * 0.075 + (tx * d0 - u) * 0.009
          - laneRisk(m, p.x, p.z, tx, tz, p.team) * 0.9 - (ferme ? 0.5 : doute) + rng.gauss() * noise;
        if (s2 > bestS) { bestS = s2; best = 4; bestId = i; }
      }
    }
  }

  if (u < -30 && press < 2.6) {
    const s = 0.72 + (press < 1.6 ? 0.25 : 0) + rng.gauss() * noise;
    if (s > bestS) { bestS = s; best = 5; }
  }

  // Un crochet à la fois : deux coup sur coup feraient tourner le porteur sur lui-même.
  if (press < 2.3 && pressAng > 0.3 && p.attrs.tech > 73 && p.action === ACT.NONE && m.time - p.ai.skillT > 2.5 && rng.chance(0.12 + 0.1 * diff.id)) {
    const sz = p.z > 0 ? -1 : 1;
    if (doSkill(m, p, d0 * 0.3, sz)) { p.ai.skillT = m.time; p.ai.decisionT = 0.35; p.ai.dribX = d0 * 0.6; p.ai.dribZ = sz * 0.8; return; }
  }

  if (best === 1) {
    const q = m.players[bestId];
    const dx = q.x - p.x, dz = q.z - p.z, d = len(dx, dz) || 1;
    const lofted = d > 30 || (d > 16 && laneRisk(m, p.x, p.z, q.x, q.z, p.team) > 0.7);
    const id = bestId;
    // Ligne un peu fermée ou longue distance au sol : passe appuyée.
    const driven = !lofted && d > 14 && laneRisk(m, p.x, p.z, q.x, q.z, p.team) > 0.3 && rng.chance(diff.vision * 0.5);
    startKick(m, p, lofted ? ACT.LOB : ACT.PASS, lofted ? KICK.lob : driven ? KICK.driven : KICK.pass, dx / d, dz / d, () => {
      const ok = lofted ? doLob(m, p, id, dx / d, dz / d, 0.5) : doPass(m, p, id, dx / d, dz / d, clamp((d - 8) / 30, 0.1, 0.9), false, driven);
      if (ok) afterPass(m, p, q);
    });
  } else if (best === 4) {
    const q = m.players[bestId];
    const dx = q.x - p.x, dz = q.z - p.z, d = len(dx, dz) || 1;
    const id = bestId;
    q.ai.runT = 2; q.ai.runX = q.x + d0 * 14; q.ai.runZ = q.z * 0.9;
    startKick(m, p, ACT.PASS, KICK.pass, dx / d, dz / d, () => {
      if (doPass(m, p, id, dx / d, dz / d, 0.45, true)) afterPass(m, p, q);
    });
  } else if (best === 2) {
    const power = clamp(0.52 + dg / 65 + rng.range(-0.1, 0.1), 0.35, 0.89);
    const finesse = Math.abs(p.z) > 7 && dg > 14 && rng.chance(0.35 + 0.2 * diff.id);
    // Gardien loin de sa ligne : ballon piqué par-dessus.
    const k = m.keeperOf(1 - p.team);
    const chip = Math.abs(k.x - gx) > 7 && dg > 11 && dg < 26 && rng.chance(0.25 * diff.id);
    const aim = aimAway(m, p), pw = chip ? 0.4 : finesse ? 0.55 : power;
    const g = len(gx - p.x, aim - p.z) || 1;
    startKick(m, p, ACT.SHOOT, chip ? KICK.chip : { contact: KICK.shot.contact + pw * 0.07, follow: KICK.shot.follow },
      (gx - p.x) / g, (aim - p.z) / g, () => doShot(m, p, aim, pw, finesse && !chip, chip ? 'chip' : 'foot'));
  } else if (best === 3) {
    const pw = rng.range(0.15, 0.85);
    startKick(m, p, ACT.LOB, KICK.lob, 0, -Math.sign(p.z || 1), () => doLob(m, p, -1, d0, 0, pw, true));
  } else if (best === 5) {
    const z = Math.sign(p.z || 1) * 0.5;
    const pw = rng.range(0.6, 1);
    startKick(m, p, ACT.LOB, KICK.lob, d0 * 0.86, z, () => doLob(m, p, -1, d0 * 0.86, z, pw));
  } else {
    // Conduite de balle : vers le but en évitant les adversaires.
    let tx = gx - p.x, tz = -p.z;
    const wing = p.role === 'RW' || p.role === 'LW' || p.role === 'RB' || p.role === 'LB';
    if (wing && u < 36 && Math.abs(p.z) > 12) { tx = d0 * 20; tz = Math.sign(p.z) * 27 - p.z; }
    let n = len(tx, tz) || 1;
    tx /= n; tz /= n;
    for (let i = (1 - p.team) * 11; i < (1 - p.team) * 11 + 11; i++) {
      const o = m.players[i];
      if (o.sentOff) continue;
      const ex = p.x - o.x, ez = p.z - o.z, d = len(ex, ez);
      if (d < 7 && d > 0.05 && -(ex * tx + ez * tz) > 0) {
        const k = (7 - d) / 7 * (1.1 + diff.vision * 0.5);
        tx += (ex / d) * k * 0.6; tz += (ez / d) * k * 1.3;
      }
    }
    n = len(tx, tz) || 1;
    p.ai.dribX = tx / n; p.ai.dribZ = tz / n;
    p.ai.dribSprint = space > 7 && diff.press > 0.4;
    p.ai.dribSpeed = press < 2 && diff.id === 0 ? 0.7 : 1;
    // Bien marqué, il ralentit et cherche l'ouverture au lieu de foncer dans le défenseur.
    if (las > 0 && p.role !== 'GK' && rng.chance((autour > 1 ? DEUX : PERCE)[diff.id]) && percer(m, p)) return;
    if (ferme) { p.ai.dribSprint = false; p.ai.dribSpeed = PRUDENT; } else if (defi && diff.id === 0) { p.ai.dribSprint = false; p.ai.dribSpeed = Math.min(p.ai.dribSpeed, 0.88); }
    if (p.role === 'GK') { p.ai.dribX = d0; p.ai.dribZ = 0; }
  }
}

function afterPass(m, p, q) {
  q.ai.from = p.id;
  // Une-deux : le passeur file devant.
  if (p.slot >= 5 && p.x * m.dir(p.team) > -10 && m.rng.chance(m.diff[p.team].oneTwo * 0.55)) {
    const d0 = m.dir(p.team);
    p.ai.runT = 2.1;
    p.ai.runX = d0 * clamp(p.x * d0 + 15, -20, HALF_L - 8);
    p.ai.runZ = clamp(p.z * 0.8, -25, 25);
  }
}
