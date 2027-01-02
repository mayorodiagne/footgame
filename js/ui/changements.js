// Pause → Changements : les onze sur le terrain, le banc dessous. On choisit qui sort, puis qui entre. Rien ne se fait
// avant la reprise : le changement attend le prochain arrêt du jeu, et s'annule d'un second choix sur le même joueur.
import { LIGNE, LIGNE_LABELS } from '../sim/teams.js';
import { TEAM_SIZE } from '../sim/constants.js';
import { annuler, demander, possibles, refus, remplacants, reste } from '../sim/banc.js';
import { barres } from '../sim/forme.js';
import { fleche, pile } from '../tv/hud.js';
import { ORDRES } from './menus.js';
import { pauseMenu } from './screens.js';

export const CHOIX = [{ value: 'proposes', label: 'Proposés' }, { value: 'auto', label: 'Automatiques' }, { value: 'menu', label: 'Par le menu seulement' }];
const REFUS = {
  fini: 'Il n\'y a plus de changement à ce moment du match.', sorti: 'Un joueur sorti ne revient pas.', exclu: 'Un joueur exclu n\'est pas remplacé.',
  gardien: 'Le gardien remplaçant ne remplace que le gardien.', deja: 'Ce changement est déjà demandé.', compte: 'Tous les changements sont faits.',
};
// Ligne de grille de chaque emplacement : gardien, quatre défenseurs, trois milieux, trois attaquants, de gauche à droite.
const PLACES = [[4, 1], [7, 2], [5, 2], [3, 2], [1, 2], [4, 3], [6, 3], [2, 3], [6, 4], [4, 4], [2, 4]];
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/** Les lignes du menu Pause : une par équipe d'enfant. */
export const ligneChangements = (app) => {
  const m = app.match, T = [...new Set(m.seats.map((s) => s.team))].sort();
  if (!possibles(m) || T.some((t) => m.gens[t].length === TEAM_SIZE)) return [];
  return T.map((t) => ({ label: T.length > 1 ? `Changements : ${app.equipes[t].nom}` : 'Changements', hint: reste(m, t) ? pluriel(reste(m, t), 'possible') : 'Tous faits', onSelect: () => changementsMenu(app, t) }));
};

/** `sort` : l'emplacement choisi pour sortir, ou -1 ; `cadre` : où poser le cadre. */
export function changementsMenu(app, t, sort = -1, cadre = '') {
  const m = app.match, M = app.menus, D = m.banc.demandes[t], n = reste(m, t), moi = (s, c) => changementsMenu(app, t, s, c);
  const joueur = (slot) => m.players[t * TEAM_SIZE + slot];
  const carte = (nom, numero, forme, n3, note = '') => `<b>${numero}</b><span class="nom">${nom}</span>${fleche(forme)}${pile(n3)}${note}`;

  const terrain = PLACES.map(([rang, col], slot) => {
    const p = joueur(slot), d = D.find((x) => x.slot === slot), g = d && m.gens[t][d.entre];
    return {
      id: `t${slot}`, type: 'jeton',
      rendre: (el) => {
        el.style.gridArea = `${rang} / ${(col - 1) * 7 + 1} / span 2 / span 7`;
        el.classList.toggle('sort', slot === sort || !!d); el.classList.toggle('exclu', p.sentOff);
        return carte(p.short, p.number, p.forme, barres(p), p.sentOff ? '<small>exclu</small>' : g ? `<small>▲ ${g.short}</small>` : '');
      },
      onSelect: () => {
        if (d) { annuler(m, t, slot); moi(-1, `t${slot}`); return; }
        if (p.sentOff) { app.avis(REFUS.exclu); return; }
        if (!n) { app.avis(REFUS.compte); return; }
        if (slot === sort) { moi(-1, `t${slot}`); return; }
        const L = remplacants(m, t, slot).filter((x) => !refus(m, t, slot, x.n));
        if (!L.length) { app.avis(slot ? 'Plus personne sur le banc.' : 'Le second gardien n\'est plus sur le banc.'); return; }
        moi(slot, `b${L[0].n}`);
      },
    };
  });

  // Le banc : ceux du même poste d'abord quand on a choisi qui sort.
  const banc = m.gens[t].slice(TEAM_SIZE), ordre = sort < 0 ? [] : remplacants(m, t, sort).map((g) => g.n), rang = (g) => (ordre.indexOf(g.n) + 99) % 99 + (ordre.includes(g.n) ? 0 : 99);
  const assis = (sort < 0 ? banc : [...banc].sort((a, b) => rang(a) - rang(b))).map((g, i) => {
    const entre = D.some((x) => x.entre === g.n), non = g.etat !== 'banc' || entre;
    return {
      id: `b${g.n}`, type: 'jeton',
      rendre: (el) => {
        el.style.setProperty('--place', `10 / ${i * 4 + 1} / span 1 / span 4`); el.style.setProperty('--debout', i < 4 ? `10 / ${i * 7 + 1} / span 1 / span 7` : `11 / ${i * 7 - 23} / span 1 / span 7`);      // téléphone debout : deux rangées
        el.classList.add('banc'); el.classList.toggle('exclu', non || (sort >= 0 && !!refus(m, t, sort, g.n))); el.classList.toggle('poste', sort >= 0 && !non && g.ligne === LIGNE[joueur(sort).role]);
        return carte(g.short, g.number, g.forme, 3, `<small>${entre ? 'va entrer' : g.etat === 'terrain' ? 'entré' : g.etat === 'sorti' ? 'sorti' : LIGNE_LABELS[g.ligne]}</small>`);
      },
      onSelect: () => {
        if (sort < 0) { app.avis(non ? REFUS[entre ? 'deja' : 'sorti'] : 'Choisissez d\'abord, sur le terrain, le joueur qui sort.'); return; }
        const p = joueur(sort), raison = demander(m, t, sort, g.n);
        if (raison) { app.avis(REFUS[raison]); return; }
        if (g.ligne !== LIGNE[p.role]) app.avis(`${g.short} n'est pas à son poste : ${LIGNE_LABELS[g.ligne].toLowerCase()}, il jouera ${LIGNE_LABELS[LIGNE[p.role]].toLowerCase()}.`, 5);
        moi(-1, `t${sort}`);
      },
    };
  });

  const quand = ['play', 'dead', 'setpiece', 'goal', 'change'].includes(m.phase) ? 'au prochain arrêt du jeu' : 'à la reprise';
  M.show({
    title: 'Changements', className: 'changements', garde: true, prudent: true, focus: cadre || `t${[...m.players.slice(t * TEAM_SIZE + 1, (t + 1) * TEAM_SIZE)].filter((p) => !p.sentOff).sort((a, b) => a.energie - b.energie)[0].slot}`,
    subtitle: sort >= 0 ? `Qui remplace <b>${joueur(sort).short}</b> ? ${LIGNE_LABELS[LIGNE[joueur(sort).role]]} : ceux de son poste sont devant.`
      : `${app.equipes[t].nom} : ${D.length ? `${pluriel(D.length, 'changement')} ${quand}, ` : ''}${n ? `encore ${pluriel(n, 'possible')}` : 'plus aucun possible'}. ${n ? 'Qui sort ?' : ''}`,
    items: [
      ...terrain, ...assis,
      { id: 'Valider', label: D.length ? 'Valider et reprendre' : 'Reprendre le match', primary: true, rendre: (el) => { el.style.gridArea = '12 / 1 / span 1 / span 14'; return `<span class="label">${D.length ? 'Valider et reprendre' : 'Reprendre le match'}</span>`; }, onSelect: () => app.resume() },
      { id: 'Retour', label: 'Retour', rendre: (el) => { el.style.gridArea = '12 / 15 / span 1 / span 14'; return '<span class="label">Retour</span>'; }, onSelect: () => pauseMenu(app) },
    ],
    footer: 'Flèches ou stick : se déplacer · Passe, Entrée ou OK : choisir · Encore sur le même joueur : annuler',
    onBack: () => (sort >= 0 ? moi(-1, `t${sort}`) : pauseMenu(app)),
    padChange: () => {},
    // Les joueurs sont posés sur un terrain : on va vers le plus proche dans la direction voulue.
    capte: (e) => {
      const ordre = e.type === 'nav' ? e.dir : e.type === 'touche' ? ORDRES[e.code] : '', d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[ordre];
      if (!d) return false;
      const C = M.rows.map((r) => { const b = r.el.getBoundingClientRect(); return [(b.left + b.right) / 2, (b.top + b.bottom) / 2]; }), [x, y] = C[M.index];
      let mieux = -1, cout = 1e9;
      C.forEach(([cx, cy], i) => { const a = (cx - x) * d[0] + (cy - y) * d[1], b = Math.abs((cx - x) * d[1]) + Math.abs((cy - y) * d[0]); if (a > 6 && a + 2.4 * b < cout) { cout = a + 2.4 * b; mieux = i; } });
      if (mieux >= 0) { M.focus(mieux); app.audio.uiMove(); }
      return true;
    },
  });
}

/** Au retour en jeu, ce qui a été demandé et qui attend. */
export function rappelDemandes(m) {
  const L = m.seats.length ? [...new Set(m.seats.map((s) => s.team))].flatMap((t) => m.banc.demandes[t].map((d) => [m.players[t * TEAM_SIZE + d.slot].short, m.gens[t][d.entre].short])) : [];
  return L.length ? `<div><b>${L.length > 1 ? 'Changements demandés' : 'Changement demandé'}</b>${L.map(([a, b]) => `<span>${b} remplacera ${a}</span>`).join('')}<span>au prochain arrêt du jeu</span></div>` : '';
}
