// La forme du jour et la fatigue. La forme est tirée avant le match et ne change plus. L'énergie part à 1 et baisse avec les courses ;
// elle ne remplace pas le souffle (`stamina`), la petite réserve du sprint, qui revient vite.
// Ni l'une ni l'autre ne touche la réponse des commandes : temps de réaction, virages et contrôle au pied restent les mêmes.
import { TEAM_SIZE } from './constants.js';
import { Rng } from '../core/rng.js';
import { clamp, len } from '../core/math.js';

export const FORMES = { haut: 2, bas: 2, banc: { haut: 2, bas: 1 }, notes: 2, endurance: 0.1 };      // joueurs en forme et pas dans leur jour, points d'attribut, part d'énergie gagnée ou perdue
export const SEUILS = { vert: 0.74, orange: 0.65 };                      // couleur et barres : 3 au-dessus de `vert`, 1 sous `orange`
// Points d'énergie perdus par kilomètre affiché : en marchant, puis par m/s au-dessus de 5, puis en plein sprint.
const COUT = { pas: 0.6, course: 2.5, sprint: 1.5, puissance: 0.008, gardien: 0.6 };
const PLEIN = 0.7, VIDE = 0.3;                                          // la baisse commence à 70 % (personne ou presque avant la pause) et atteint tout son effet à 30 %
const PAUSE = 0.05;                                                     // ce qu'il reprend à la mi-temps, et seulement là
const FOND = [0.45, 0.2];                                               // sous le premier, il s'économise ; il ne passe jamais sous le second
export const EFFET = { vitesse: 0.06, souffle: 0.35, precision: 0.15, duel: 0.1, enfant: 0.5, face: 0.5 };

// Le même compte de chaque côté ; les vedettes jamais en bas, le gardien titulaire toujours au milieu.
// Son propre hasard, tiré de la graine du match : rien d'autre ne change dans le match.
export function tirerFormes(m) {
  for (let t = 0; t < 2; t++) {
    const r = new Rng(Math.imul(m.config.seed + 1, 0x9e3779b1) ^ (0x5bd1e995 * (t + 1))), vedettes = m.equipes[t].vedettes, onze = m.gens[t].slice(1, TEAM_SIZE), banc = m.gens[t].slice(TEAM_SIZE);
    const tirer = (L, n, f) => { for (L = L.filter((g) => g.forme === 0); n > 0 && L.length; n--) L.splice(r.int(L.length), 1)[0].forme = f; };
    tirer(onze.filter((g) => !vedettes.includes(g.number)), FORMES.bas, -1); tirer(onze, FORMES.haut, 1);
    tirer(banc, FORMES.banc.bas, -1); tirer(banc, FORMES.banc.haut, 1);
    for (let s = 0; s < TEAM_SIZE; s++) { const p = m.players[t * TEAM_SIZE + s]; p.forme = m.gens[t][s].forme; p.attrs = enForme(p.attrs, p.forme); }
  }
}
/** Les qualités d'un joueur, avec sa forme du jour. */
export const enForme = (attrs, forme) => Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, v + FORMES.notes * forme]));

/** Ce qu'il perd en `dt` secondes affichées, à la vitesse où il court. */
export function depense(p, dt) {
  const v = len(p.vx, p.vz), x = Math.max(0, v - 5);
  return dt * (COUT.pas * v + COUT.course * x + COUT.sprint * x * x) * (p.role === 'GK' ? COUT.gardien : 1)
    * (1 - (p.attrs.power - 75) * COUT.puissance) * (1 - p.forme * FORMES.endurance) * clamp((p.energie - FOND[1]) / (FOND[0] - FOND[1]), 0, 1) / 1e5;
}

/** Appelé chaque fois que l'horloge affichée avance de `dt` secondes : un match de 4 ou de 10 minutes fatigue pareil. */
export function fatiguer(m, dt) {
  if (!m.fatigue) return;
  for (let i = 0; i < m.players.length; i++) { const p = m.players[i]; if (!p.sentOff) { p.energie -= depense(p, dt); user(m, p); } }
}

/** À la mi-temps. */
export function souffler(m) {
  if (m.fatigue) for (const p of m.players) { p.energie = Math.min(1, p.energie + PAUSE); user(m, p); }
}

// `usure` : 0 tant qu'il est frais, 1 quand il est vidé. En Amateur, l'équipe d'un enfant n'en subit que la moitié ; `face` : l'adversaire d'un enfant.
export function user(m, p) {
  const joue = (t) => m.seats.some((s) => s.team === t);
  p.usure = clamp((PLEIN - p.energie) / (PLEIN - VIDE), 0, 1) * (m.config.difficulty[p.team] > 0 ? 1 : joue(p.team) ? EFFET.enfant : joue(1 - p.team) ? EFFET.face : 1);
}

/** Passes et tirs : ce qui multiplie son erreur. */
export const imprecis = (p) => 1 + EFFET.precision * p.usure;
/** Duels : ce qui multiplie sa chance, contre cet adversaire-là. */
export const force = (p, adv) => (1 - EFFET.duel * p.usure) * (adv ? 1 + EFFET.duel * adv.usure : 1);
/** 3, 2 ou 1 barre. */
export const barres = (p) => (p.energie >= SEUILS.vert ? 3 : p.energie >= SEUILS.orange ? 2 : 1);
