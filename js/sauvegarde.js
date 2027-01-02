// Reprendre un match là où on l'a laissé : une photo légère de son état, puis une remise en jeu simple.
// Le jeu en cours n'est pas gardé (positions, course du ballon) : on repart d'une touche, d'un coup de pied de but, de la
// remise en jeu qu'on attendait… Le score, la minute, les cartons, la fatigue et les statistiques sont exactement ceux d'avant.
import { HALF_L, HALF_W, BOX_DEPTH, BOX_HALF_W, ACT, DT } from './sim/constants.js';
import { Ball } from './sim/ball.js';
import { Match } from './sim/match.js';
import { assignSeat, bestSwitch } from './sim/control.js';
import { RESTART_CODE, setPiece, shootoutWinner, finirTirs, tirSuivant } from './sim/rules.js';
import { GENS, bancLisible, photoBanc, remettreBanc } from './sim/banc.js';
import { user } from './sim/forme.js';

export const FORMAT = 2;                // à changer dès que cette photo change : une ancienne est alors ignorée
const JOUEUR = ['stamina', 'essouffle', 'yellow', 'sentOff', 'goals', 'assists', 'shots', 'onTarget', 'passOk', 'tackles', 'saves', 'fouls', 'energie'];
const REGLAGES = ['difficulty', 'duration', 'offside', 'drawRule', 'weather', 'night', 'shootoutOnly'];
const FIN = [0, 45, 90, 105, 120, 120];
const borne = (v, a, b) => (v < a ? a : v > b ? b : v);

// Un penalty ou un tir au but déjà frappé : son sort est-il joué ? On laisse filer une copie du ballon, montants et filet compris.
// Rend « but » (personne ne peut plus l'arrêter), « dehors », « rien » (poteau, arrêt), ou « » tant que le gardien a son mot à dire.
function sort(m, team, arrete, reste) {
  const d = m.dir(team), k = m.keeperOf(1 - team), b = Object.assign(new Ball(), m.ball, { netHit: { ...m.ball.netHit } });
  const passe = arrete || b.x * d > k.x * d + 0.6;
  let recul = 0;
  for (let t = 0; t < reste; t += DT) {
    b.step(DT);
    if (b.goalSide) return passe ? 'but' : '';
    if (b.outKind) return 'dehors';
    // Tir au but qui a touché quelque chose et repart vers le terrain, ou s'arrête : il est raté (updateShootoutKick, dans rules.js).
    if (m.period === 5) { recul = b.vx * d < -0.3 ? recul + DT : 0; if ((arrete || b.hitPost > 0 || recul > 0) && (recul > 0.35 || b.speed() < 0.4)) return 'rien'; }
  }
  return 'rien';
}
const sixMetres = (m, team, z) => ({ type: 'goalkick', team, x: -m.dir(team) * (HALF_L - 5.5), z: (z < 0 ? -1 : 1) * 5.5, indirect: false });

// Par quoi le match repartira.
function remise(m) {
  if (m.period === 5) return { type: 'tirs', team: m.so.turn, x: 0, z: 0, indirect: false };
  if (m.phase === 'halftime') return { type: 'halftime', team: 0, x: 0, z: 0, indirect: false };
  if (m.phase === 'goal') return { type: 'kickoff', team: 1 - m.goalTeam, x: 0, z: 0, indirect: false };
  // Pendant la scène d'un changement, la remise attend aussi : les joueurs sont déjà échangés, on repart d'elle.
  if (m.phase === 'dead' || m.phase === 'change') { const { type, team, x, z, indirect } = m.next; return { type, team, x: borne(x, -HALF_L, HALF_L), z: borne(z, -HALF_W, HALF_W), indirect }; }
  if (m.phase === 'setpiece') { const { type, team, x, z, indirect } = m.sp; return { type, team, x, z, indirect, prete: true }; }
  // Penalty tiré, que personne d'autre n'a encore touché : à retirer tant qu'il va au but ; à côté, c'est un six mètres ; sur le poteau, le jeu continue.
  const r = m.restart;
  if (r && r.type === 'penalty' && !r.other && m.shot.active) {
    const s = sort(m, r.team, false, 3);
    if (s === 'dehors') return sixMetres(m, 1 - r.team, m.ball.z);
    if (s !== 'rien') return { type: 'penalty', team: r.team, x: 0, z: 0, indirect: false };
  }
  // Avantage laissé : la faute est sifflée.
  if (m.adv.active) return { type: 'freekick', team: m.adv.team, x: borne(m.adv.x, 1 - HALF_L, HALF_L - 1), z: borne(m.adv.z, 1 - HALF_W, HALF_W - 1), indirect: false };
  // En jeu : le ballon revient à l'équipe qui l'avait. Près de son but, c'est son gardien qui relance ; ailleurs, une touche à sa hauteur.
  const b = m.ball, tient = m.holder >= 0 ? m.holder : m.owner, team = tient >= 0 ? m.players[tient].team : m.lastTeam, d = m.dir(team);
  if (m.holder >= 0 || (b.x * d < -HALF_L + BOX_DEPTH && Math.abs(b.z) < BOX_HALF_W)) return sixMetres(m, team, b.z);
  return { type: 'throwin', team, x: borne(b.x, 3 - HALF_L, HALF_L - 3), z: (b.z < 0 ? -1 : 1) * HALF_W, indirect: false };
}

// La séance de tirs au but. Un tir dont le sort est joué est compté tout de suite, sans attendre le coup de sifflet : il ne se retire jamais.
function seance(m) {
  const so = m.so, T = { score: [...so.score], results: so.results.map((r) => [...r]), taken: [...so.taken], turn: so.turn, first: so.first, faits: m.phase === 'sowait' };
  if (m.phase !== 'play') return T;
  const t = so.turn, arrete = so.contact || m.lastTeam !== t || m.holder >= 0, s = m.holder >= 0 ? 'rien' : sort(m, t, arrete, 6 - so.t);
  if (s) { const but = s === 'but' ? 1 : 0; T.results[t].push(but); T.taken[t]++; T.score[t] += but; T.faits = true; }
  return T;
}

/** Tout ce qu'il faut pour reprendre ce match, en quelques kilo-octets ; null s'il n'y a rien à garder. */
export function photographier(m) {
  if (!m || m.over || m.atelier) return null;
  const c = m.config, reglages = {};
  for (const k of REGLAGES) reglages[k] = c[k];
  return {
    v: FORMAT, reglages, equipes: m.equipes.map((e) => e.code), humains: m.seats.map((s) => ({ team: s.team })),
    score: [...m.score], period: m.period, clock: m.clock, added: m.added, stoppage: m.stoppage, minute: m.minute(), premier: m.firstKickoff,
    stats: m.stats.map((s) => ({ ...s })), buteurs: m.scorers.map((s) => ({ ...s })), cartons: [...m.cards],
    joueurs: m.players.map((p) => JOUEUR.map((k) => (typeof p[k] === 'number' ? Math.round(p[k] * 1000) / 1000 : p[k]))),
    banc: photoBanc(m),
    tirs: m.period === 5 ? seance(m) : null,
    remise: remise(m),
  };
}

const nombre = (v, a, b) => typeof v === 'number' && v >= a && v <= b, entier = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const deux = (L, f) => Array.isArray(L) && L.length === 2 && L.every(f);

/** Une photo d'avant les changements (format 1) se reprend aussi : les onze sont là, et l'énergie est celle d'un joueur moyen à cette minute. */
export function moderniser(e) {
  if (e?.v !== 1 || !Array.isArray(e.joueurs) || !Array.isArray(e.buteurs)) return e;
  const reste = 1 - 0.36 * borne(e.minute / 90, 0, 1.4);
  return { ...e, v: FORMAT, banc: null, joueurs: e.joueurs.map((p, i) => [...p, i % 11 ? Math.round(reste * 1000) / 1000 : 0.97]), buteurs: e.buteurs.map((s) => ({ ...s, qui: Math.floor(s.pid / 11) * GENS + (s.pid % 11) })) };
}

/** Une photo abîmée, ou d'une autre version du jeu, ne se reprend pas. `connue` : cette équipe est-elle là ? */
export function lisible(e, connue = () => true) {
  try {
    const r = e.remise, R = e.reglages, T = e.tirs, modele = ['poss', 'shots', 'onTarget', 'passes', 'passOk', 'fouls', 'corners', 'offsides', 'yellows', 'reds', 'saves'];
    return e.v === FORMAT && deux(e.equipes, connue) && e.equipes[0] !== e.equipes[1]
      && deux(R.difficulty, (n) => entier(n, 0, 2)) && nombre(R.duration, 1, 90) && typeof R.offside === 'boolean' && typeof R.night === 'boolean' && typeof R.shootoutOnly === 'boolean'
      && ['draw', 'et'].includes(R.drawRule) && ['clear', 'rain'].includes(R.weather)
      && Array.isArray(e.humains) && e.humains.length <= 2 && e.humains.every((h) => entier(h.team, 0, 1))
      && deux(e.score, (n) => entier(n, 0, 99)) && entier(e.period, 1, 5) && nombre(e.clock, 0, 140 * 60) && entier(e.added, 0, 9) && nombre(e.stoppage, 0, 1e5) && entier(e.minute, 1, 140) && entier(e.premier, 0, 1)
      && deux(e.stats, (s) => modele.every((k) => nombre(s[k], 0, 1e6)))
      && Array.isArray(e.buteurs) && e.buteurs.every((s) => entier(s.team, 0, 1) && entier(s.pid, 0, 21) && entier(s.qui, 0, 2 * GENS - 1) && Math.floor(s.qui / GENS) === Math.floor(s.pid / 11) && entier(s.minute, 1, 140) && typeof s.own === 'boolean') && [0, 1].every((t) => e.buteurs.filter((s) => s.team === t).length === e.score[t])
      && Array.isArray(e.cartons) && e.cartons.every((i) => entier(i, 0, 21))
      && Array.isArray(e.joueurs) && e.joueurs.length === 22 && e.joueurs.every((p) => Array.isArray(p) && p.length === JOUEUR.length && p.every((v, i) => (i === 1 || i === 3 ? typeof v === 'boolean' : nombre(v, 0, i && i < JOUEUR.length - 1 ? 1e5 : 1))))
      && (e.banc === null || bancLisible(e.banc))
      && (r.type in RESTART_CODE || r.type === 'halftime' || r.type === 'tirs') && (r.type === 'tirs') === (e.period === 5) && !(r.type === 'halftime' && e.period > 3)
      && entier(r.team, 0, 1) && nombre(r.x, -HALF_L, HALF_L) && nombre(r.z, -HALF_W, HALF_W) && typeof r.indirect === 'boolean'
      && (e.period !== 5 || (deux(T.score, (n) => entier(n, 0, 99)) && deux(T.taken, (n) => entier(n, 0, 99)) && deux(T.results, (L) => Array.isArray(L) && L.every((v) => v === 0 || v === 1)) && [0, 1].every((t) => T.results[t].length === T.taken[t] && T.results[t].reduce((a, v) => a + v, 0) === T.score[t]) && entier(T.turn, 0, 1) && entier(T.first, 0, 1)));
  } catch { return false; }
}

/** Le match de la photo `e`, prêt à repartir. `config` : graine et réglages des joueurs. `m.reprisA` : premier événement à raconter. */
export function reprendre(config, e) {
  const r = e.remise, m = new Match({ ...e.reglages, ...config, equipes: [...e.equipes], humans: config.humans ?? e.humains, atelier: '' });
  m.score = [...e.score]; m.period = e.period; m.clock = e.clock; m.added = e.added; m.stoppage = e.stoppage; m.firstKickoff = e.premier;
  m.stats.forEach((s, t) => Object.assign(s, e.stats[t]));
  m.scorers = e.buteurs.map((s) => ({ ...s })); m.cards.push(...e.cartons);
  if (e.banc) remettreBanc(m, e.banc);
  const forme = () => m.players.forEach((p, i) => { p.stamina = e.joueurs[i][0]; p.essouffle = e.joueurs[i][1]; });
  m.players.forEach((p, i) => {
    JOUEUR.forEach((k, j) => { p[k] = e.joueurs[i][j]; });
    user(m, p);
    if (p.sentOff) { p.x = (p.team === 0 ? -1 : 1) * 8; p.z = HALF_W + 6; p.vx = p.vz = 0; p.action = ACT.NONE; }
  });
  for (const s of m.seats) if (m.players[s.pid].sentOff) { const n = bestSwitch(m, s, true); if (n >= 0) assignSeat(m, s, n); }
  m.reprisA = m.eventSeq;
  if (r.type === 'tirs') {
    const T = e.tirs, so = m.so;
    so.score = [...T.score]; so.results = T.results.map((L) => [...L]); so.taken = [...T.taken]; so.turn = T.turn; so.first = T.first;
    if (T.faits && shootoutWinner(so) >= 0) finirTirs(m);
    else { if (T.faits) so.turn = 1 - so.turn; tirSuivant(m); }
  } else if (r.type === 'halftime') { m.phase = 'halftime'; m.phaseT = 0; m.sp.team = 0; }
  else {
    setPiece(m, r.type, r.team, r.x, r.z, r.indirect);
    if (r.prete) forme();                // déjà en place quand on est parti : le souffle repris au coup d'envoi ne compte pas deux fois
  }
  return m;
}

/** « 63e », « mi-temps », « tirs au but 3-2 ». */
export function moment(e) {
  if (e.period === 5) return `tirs au but ${e.tirs.score.join('-')}`;
  if (e.remise.type === 'halftime') return e.period === 2 ? 'avant la prolongation' : 'mi-temps';
  const fin = FIN[e.period], plus = e.minute > fin ? `+${e.minute - fin}` : '', n = Math.min(e.minute, fin);
  return n === 1 ? '1re' : `${n}e${plus}`;
}
