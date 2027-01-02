// Le match en cours, gardé dans le navigateur : une télé qui ferme le jeu, une touche de trop, et on le retrouve au lancement suivant.
import { equipes } from '../equipes.js';
import { FORMAT, lisible, moderniser, moment, photographier } from '../sauvegarde.js';

const CLE = 'footgame.match', AGE = 12 * 3600 * 1000;
const MODES = ['solo', 'duel', 'coop', 'shootout'];
const connue = (code) => equipes().some((e) => e.code === code);

/** Garde ce match. Rend vrai s'il l'est. */
export function garder(match, mode, sources) {
  const etat = MODES.includes(mode) && match.seats.length ? photographier(match) : null;
  if (!etat) return false;
  try { localStorage.setItem(CLE, JSON.stringify({ v: FORMAT, quand: Date.now(), mode, sources, etat })); return true; } catch { return false; }
}

/** Le match à reprendre, ou null : aucun, trop ancien, illisible, d'une autre version du jeu, ou d'une équipe absente. */
export function garde() {
  try {
    const g = JSON.parse(localStorage.getItem(CLE));
    if (g?.v === 1) { g.etat = moderniser(g.etat); g.v = FORMAT; }      // gardé par la version d'avant
    if (!g || g.v !== FORMAT || !MODES.includes(g.mode) || !(Date.now() - g.quand < AGE) || !lisible(g.etat, connue)) return null;
    const S = Array.isArray(g.sources) ? g.sources.filter((s) => /^(all|kb[12]|pad[0-3])$/.test(s)) : [], n = g.etat.humains.length;
    if (n < 1) return null;
    return { ...g, sources: n === 1 ? ['all'] : S.length === 2 && S[0] !== S[1] && !S.includes('all') ? S : ['kb1', 'kb2'] };
  } catch { return null; }
}

export function oublier() { try { localStorage.removeItem(CLE); } catch { /* stockage refusé : il n'y avait rien */ } }

/** « Reprendre : Untel 1 - 0 Untel, 63e » */
export function titreReprise(g) {
  const [a, b] = g.etat.equipes.map((c) => equipes().find((e) => e.code === c).nom), [x, y] = g.etat.score;
  return `Reprendre : ${a} ${x} - ${y} ${b}, ${moment(g.etat)}`;
}
