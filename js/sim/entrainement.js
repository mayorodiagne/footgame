// Terrain d'entraînement : six ateliers courts. Ni arbitre, ni chronomètre, ni score : on essaie, le jeu dit ce qui
// s'est passé, et l'on recommence. Les joueurs qui ne servent pas à l'atelier sont hors du terrain (sentOff).
import { DT, HALF_L, HALF_W, GOAL_H, ACT, KICK } from './constants.js';
import { len } from '../core/math.js';
import { Rng } from '../core/rng.js';
import { ensureState } from './rules.js';
import { resetPossession } from './possession.js';
import { creerMains } from './sortie.js';
import { creerAppel } from './partenaire.js';
import { startKick, doShot, doLob, aimAway } from './actions.js';

export const PORTE = 1.6;            // demi-largeur d'une porte (m)
const G = HALF_L;                    // les places sont données en distance vers le but attaqué par le joueur

// Chaque atelier : `poser` place les joueurs, `suivre` regarde ce qui se passe.
const ATELIERS = {
  conduite: {
    poser(m, A) {
      entrer(m, A.moi, -24, 0, 1, 0);
      const cotes = A.essai % 2 ? [6, -5, 7, -7, 4, 0] : [-5, 6, -7, 7, -4, 0];
      A.portes = cotes.map((z, i) => ({ x: (-15 + i * 8.5) * A.d, z, faite: false }));
      balle(m, A.moi);
    },
    suivre(m, A) {
      const g = A.portes[A.etape], b = m.ball;
      const a = A.bx - g.x, c = b.x - g.x;
      if (a !== c && a * c <= 0) {
        const z = A.bz + (b.z - A.bz) * (a / (a - c));
        if (Math.abs(z - g.z) < PORTE && b.y < 1.5) {
          g.faite = true; A.etape++;
          if (A.etape === A.portes.length) { finir(m, 'fini', true, 2.2); return; }
          noter(A, 'porte', true);
        }
      }
    },
  },
  passe: {
    poser(m, A) {
      entrer(m, A.moi, 0, 0, 1, 0, true);
      const places = [[-9, 9], [7, -13], [17, 8], [25, -7], [5, 22]];
      places.forEach(([u, z], i) => entrer(m, A.t * 11 + [5, 7, 8, 9, 10][i], u, A.essai % 2 ? -z : z, 0, 0, true));
      balle(m, A.moi);
      viser(m, A);
    },
    suivre(m, A, e, ev) {
      // Reçue du pied, de la poitrine ou de la tête. Une remise de la tête n'est pas une passe ratée.
      if (e === 'headpass') A.remise = true;
      const o = e === 'received' && ev.player === A.cible ? ev.player : m.owner;
      if ((e && e !== 'received') || o < 0 || o === A.de) return;
      if (o === A.cible) { A.etape++; noter(A, 'recue', true, o); A.de = o; A.remise = false; viser(m, A); return; }
      if (!A.remise) noter(A, 'autre', false, o);
      A.de = o; A.remise = false;
    },
  },
  tir: {
    poser(m, A) {
      const [u, z] = [[G - 20, 0], [G - 17, -9], [G - 24, 6], [G - 13, 5]][A.essai % 4];
      entrer(m, A.moi, u, z, G, 0);
      entrer(m, (1 - A.t) * 11, G - 1.5, 0, u, z);
      balle(m, A.moi);
    },
    suivre(m, A, e) {
      if (e === 'shot') A.tir = m.time;
      if (e === 'save' || e === 'claim') { if (m.holder >= 0) finir(m, 'capte', false, 1.4); else { noter(A, 'repousse', false); A.tir = -1; } }      // repoussé : il peut encore le reprendre
      if (e === 'clear') finir(m, 'long', false, 1.8);
      if (e) return;
      if (m.holder >= 0) finir(m, 'capte', false, 1.4);      // conduit jusque dans ses gants
      else if (A.tir >= 0 && m.time - A.tir > 3) finir(m, 'rate', false, 0.6);
      else perdu(m, A, Infinity);
    },
  },
  appel: {
    poser(m, A) {
      const s = A.essai % 2 ? -1 : 1, adv = (1 - A.t) * 11;
      entrer(m, A.moi, G - 40, 3 * s, G, 0);
      entrer(m, A.t * 11 + 9, G - 27, -5 * s, G, 0, true);
      entrer(m, A.t * 11 + (s > 0 ? 8 : 10), G - 30, 13 * s, G, 0, true);
      entrer(m, adv, G - 2, 0, 0, 0);
      [[2, G - 22, -11 * s], [3, G - 21, 5 * s], [4, G - 22, 15 * s]].forEach(([n, u, z]) => entrer(m, adv + n, u, z, G - 40, 0));
      balle(m, A.moi);
    },
    suivre(m, A) {
      if (A.etape === 0 && m.seats[0].appel.pid >= 0) { A.etape = 1; A.ami = m.seats[0].appel.pid; noter(A, 'part', true, A.ami); }
      else if (A.etape === 1) {
        if (m.seats[0].appel.pid >= 0) A.ami = m.seats[0].appel.pid;
        if (m.owner === A.ami) { A.etape = 2; noter(A, 'servi', true, A.ami); }
      }
      perdu(m, A);
    },
  },
  gardien: {
    poser(m, A) {
      const cas = A.essai % 3, s = A.essai % 2 ? 1 : -1, adv = (1 - A.t) * 11, k = A.t * 11;
      A.cas = ['face', 'loin', 'centre'][cas];
      entrer(m, k, -G + 1.5, 0, 0, 0);
      if (cas === 0) {
        // Il revient du côté le plus loin de la caméra : au téléphone, les boutons ne le cachent pas.
        entrer(m, A.moi, -G + 28, -12, -G, 0);
        entrer(m, adv + 9, -G + 27, 5 * s, -G, 0);
        balle(m, adv + 9);
      } else if (cas === 1) {
        entrer(m, A.moi, -G + 30, -12, -G, 0);
        entrer(m, adv + 9, -G + 20, 4 * s, -G, 0);
        balle(m, adv + 9);
        A.attend = 1.3;
        A.ordre = (p) => { const x = -G * A.d - p.x, z = -p.z, l = len(x, z); startKick(m, p, ACT.SHOOT, KICK.shot, x / l, z / l, () => doShot(m, p, aimAway(m, p), 0.42 + A.rng.next() * 0.3, false)); };
      } else {
        entrer(m, A.moi, -G + 17, 6 * s, -G + 10, 26 * s);
        entrer(m, adv + 9, -G + 9, -2 * s, -G + 12, 24 * s, true);
        entrer(m, adv + (s > 0 ? 8 : 10), -G + 12, 25 * s, -G + 9, 0);
        balle(m, adv + (s > 0 ? 8 : 10));
        A.attend = 1.3;
        A.ordre = (p) => { const x = -G * A.d + 8 * A.d - p.x, z = -p.z, l = len(x, z); startKick(m, p, ACT.LOB, KICK.lob, x / l, z / l, () => doLob(m, p, adv + 9, x / l, z / l, 0.3 + A.rng.next() * 0.4, true)); };
      }
      if (m.seats[0].gardien === 'manuel') donner(m, k, true);
    },
    suivre(m, A, e) {
      if (e === 'save' || e === 'claim') { if (m.holder >= 0) finir(m, 'arret', true, 1.6); else noter(A, 'detourne', true); return; }
      if (e) return;
      if (m.holder >= 0) finir(m, 'arret', true, 1.6);
      else if (m.owner >= 0 && m.players[m.owner].team === A.t) { A.tient += DT; if (A.tient > 0.5) finir(m, 'recupere', true, 1.2); } else A.tient = 0;
      if (A.temps > 14) finir(m, 'temps', false, 0.8);
    },
  },
  defense: {
    poser(m, A) {
      const s = A.essai % 2 ? -1 : 1, adv = (1 - A.t) * 11;
      entrer(m, A.t * 11, -G + 1.5, 0, 0, 0);
      // Plus loin de la caméra que le ballon : au téléphone, les boutons ne cachent pas le joueur.
      entrer(m, A.moi, -G + 24, 3 * s - 6, 0, 0);
      entrer(m, adv + 9, -G + 35, 6 * s, -G, 0);
      balle(m, adv + 9);
    },
    suivre(m, A, e) {
      if (e) return;
      if (m.holder >= 0) finir(m, 'gardien', true, 1.4);
      else if (m.owner >= 0 && m.players[m.owner].team === A.t) { A.tient += DT; if (A.tient > 0.5) finir(m, 'recupere', true, 1.4); } else A.tient = 0;
      if (A.temps > 25) finir(m, 'temps', false, 0.8);
    },
  },
};
export const CLES = Object.keys(ATELIERS);
const MOI = { conduite: 10, passe: 6, tir: 9, appel: 6, gardien: 2, defense: 3 };

// Ouvre un atelier sur un match neuf : `cle` est l'une de CLES.
export function ouvrirAtelier(m, cle) {
  ensureState(m);
  const t = m.seats.length ? m.seats[0].team : 0;
  m.atelier = {
    cle: ATELIERS[cle] ? cle : 'conduite', t, d: m.dir(t), moi: 0, essai: 0, etape: 0, portes: [], cible: -1, de: -1, ami: -1, tir: -1, cas: '',
    note: { code: '', ok: false, pid: -1, n: 0 }, fin: 0, tient: 0, temps: 0, attend: 0, ordre: null, postes: new Uint8Array(22), bx: 0, bz: 0, seq: 0, pose: 0,
    rng: new Rng((m.config.seed ^ 0x5bd1e995) >>> 0),      // à part : le hasard du match n'en dépend pas
  };
  poser(m);
}

// Remet l'atelier en place. `suite` : une autre situation ; sinon la même.
export function recommencerAtelier(m, suite = false) { if (suite) m.atelier.essai++; poser(m); }

function poser(m) {
  const A = m.atelier;
  ensureState(m);
  for (let i = 0; i < 22; i++) sortirDuTerrain(m.players[i], i);
  A.moi = A.t * 11 + MOI[A.cle];
  Object.assign(A, { etape: 0, portes: [], cible: -1, de: A.moi, ami: -1, tir: -1, cas: '', fin: 0, tient: 0, temps: 0, attend: 0, ordre: null, remise: false, seul: 0 });
  A.postes.fill(0);
  m.phase = 'play'; m.phaseT = 0;
  resetPossession(m);
  m.restart = null; m.keeperFrozen = 0; m.cards.length = 0; m.goalScorer = -1;
  m.pendingOffside.active = false; m.adv.active = false; m.offsideMask.fill(0);
  m.ref.signal = 0; m.ref.card = 0;
  if (m.seats.length) m.seats[0].gants = false;
  ATELIERS[A.cle].poser(m, A);
  if (m.seats.length && !m.seats[0].gants) donner(m, A.moi);
  A.bx = m.ball.x; A.bz = m.ball.z; A.seq = m.eventSeq;
  A.pose++;
}

function sortirDuTerrain(p, i) {
  p.sentOff = true; p.human = -1;
  p.x = (p.team === 0 ? -1 : 1) * (8 + (i % 11)); p.z = HALF_W + 6; p.vx = 0; p.vz = 0;
  p.action = ACT.NONE; p.plan = null; p.prep = 0; p.striking = false;
  p.stun = p.touchCd = p.kickCd = p.tackleCd = p.tackleLoad = p.trapT = p.piedT = p.colle = p.abri = 0;
  p.stamina = 1; p.volte = p.marque = p.faceT = p.abriT = -9; p.abriFin = false;
  p.ai.ordre = ''; p.ai.runT = 0; p.ai.decisionT = 0; p.ai.mark = -1; p.ai.job = 'shape';
  p.gk = creerMains();
}

// Fait entrer un joueur, à `u` mètres du centre vers le but attaqué. `tenu` : il garde sa place tant que le ballon n'est pas pour lui.
function entrer(m, pid, u, z, versU, versZ, tenu = false) {
  const p = m.players[pid], A = m.atelier;
  p.sentOff = false;
  p.x = u * A.d; p.z = z; p.ai.tx = p.x; p.ai.tz = p.z;
  p.facing = Math.atan2(versZ - z, versU * A.d - p.x);
  if (tenu) A.postes[pid] = 1;
}

// Ballon dans les pieds de `pid`.
function balle(m, pid) {
  const p = m.players[pid], x = p.x + Math.cos(p.facing) * 0.5, z = p.z + Math.sin(p.facing) * 0.5;
  m.ball.reset(x, z);
  m.prevBX = x; m.prevBZ = z;
  m.owner = pid; m.lastTouch = pid; m.lastTeam = p.team; m.possTeam = p.team;
}

// Le joueur dirige `pid`.
function donner(m, pid, gants = false) {
  const s = m.seats[0];
  if (!s) return;
  for (const p of m.players) if (p.human === s.index) p.human = -1;
  s.pid = pid; s.initialised = true; m.players[pid].human = s.index; s.gants = gants;
  s.charge = ''; s.buffer.type = ''; s.jauge.type = ''; s.switchCd = 0.6; s.marque = -1; s.choix = false; s.geste = -1; s.cible = -1; s.vise = null; s.repos = 0; s.cap = -1;
  s.appel = creerAppel(); s.appel.avant = s.prev.call;
}

function viser(m, A) {
  const choix = [];
  for (let i = 0; i < 22; i++) if (A.postes[i] && i !== A.de && i !== A.cible && len(m.players[i].x - m.ball.x, m.players[i].z - m.ball.z) > 7) choix.push(i);
  if (choix.length) A.cible = choix[Math.min(choix.length - 1, Math.floor(A.rng.next() * choix.length))];
}

function noter(A, code, ok, pid = -1) { const n = A.note; n.code = code; n.ok = ok; n.pid = pid; n.n++; }

// L'essai est terminé : on laisse voir, puis tout se remet en place. `mort` : le ballon n'est plus en jeu.
function finir(m, code, ok, delai, mort = false) {
  const A = m.atelier;
  if (A.fin > 0) return;
  noter(A, code, ok);
  A.fin = delai;
  if (!mort) return;
  m.phase = 'dead'; m.phaseT = 0;
  m.owner = -1; m.holder = -1; m.receiver = -1; m.pass.active = false; m.shot.active = false;
  for (const p of m.players) { p.ai.tx = p.x + p.vx * 0.4; p.ai.tz = p.z + p.vz * 0.4; }
}

function perdu(m, A, limite = 40) {
  const chez = m.holder >= 0 ? m.players[m.holder].team : m.owner >= 0 ? m.players[m.owner].team : A.t;
  if (chez !== A.t) { A.tient += DT; if (A.tient > 0.3) finir(m, 'perdu', false, 1.2); } else A.tient = 0;
  // Plus personne ne joue le ballon : on n'attend pas.
  A.seul = m.holder < 0 && m.owner < 0 ? A.seul + DT : 0;
  if (A.seul > 3.5 || A.temps > limite) finir(m, 'rate', false, 0.6);
}

// Faute : l'arbitre n'est pas là, l'atelier s'arrête et reprend.
export function fauteAtelier(m, coupable, victime) {
  m.setAction(victime, ACT.FALL, 1.5);
  m.emit('foul', coupable.team, coupable.id, victime.id, 0, victime.x, victime.z);
  finir(m, 'faute', false, 1.8, true);
}

// Un figurant tient sa place, un tireur attend son tour. Vrai : l'ordinateur ne décide rien d'autre pour lui.
export function figurant(m, p) {
  const A = m.atelier;
  if (m.owner === p.id) return A.attend > 0;
  if (!A.postes[p.id] || m.receiver === p.id || p.ai.ordre) return false;
  // Ballon qui traîne : le plus proche va le chercher.
  if (m.owner >= 0 || m.holder >= 0 || m.receiver >= 0 || m.shot.active) return true;
  const b = m.ball, d = len(p.x - b.x, p.z - b.z);
  return m.players.some((q) => q !== p && !q.sentOff && q.team === p.team && len(q.x - b.x, q.z - b.z) < d);
}

// À chaque pas, à la place des lois du jeu.
export function suivreAtelier(m) {
  const A = m.atelier, b = m.ball, T = ATELIERS[A.cle];
  if (m.phase === 'dead' && b.speed() > 0 && m.phaseT > 0.25) { b.vx *= 1 - 2 * DT; b.vz *= 1 - 2 * DT; }
  if (A.fin > 0) {
    A.fin -= DT;
    if (A.fin <= 0) recommencerAtelier(m, true);
    return;
  }
  A.temps += DT;
  if (A.attend > 0) { A.attend -= DT; if (A.attend <= 0 && m.owner >= 0) A.ordre(m.players[m.owner]); }
  for (; A.seq < m.eventSeq && A.fin <= 0; A.seq++) { const e = m.eventAt(A.seq); if (e) T.suivre(m, A, e.type, e); }
  if (A.fin > 0) return;
  if (b.goalSide !== 0) { finir(m, b.goalSide === A.d ? 'but' : 'encaisse', b.goalSide === A.d, 2, true); return; }
  if (b.outKind !== 0) {
    const but = b.outKind === 2 && Math.sign(b.outX) === A.d;
    finir(m, but && A.tir >= 0 ? (b.y > GOAL_H ? 'dessus' : 'cote') : 'dehors', A.cle === 'defense' || A.cle === 'gardien', 1.3, true);
    return;
  }
  T.suivre(m, A, '');
  A.bx = b.x; A.bz = b.z;
}
