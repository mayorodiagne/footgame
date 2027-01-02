// Effectifs. Chaque poste a le même total d'attributs dans toutes les équipes : seule la
// répartition change (style de jeu). Les notes ne mesurent pas la valeur des joueurs réels.
// Les joueurs de chaque équipe sont dans assets/equipes/<code>/equipe.js.

export const ATTR_KEYS = ['pace', 'tech', 'pass', 'shot', 'power', 'def', 'head', 'keep'];

// Formation 4-3-3. u : profondeur (-1 notre but, +1 but adverse) ; v : largeur (-1..1).
export const FORMATION = [
  { role: 'GK', u: -0.96, v: 0 },
  { role: 'RB', u: -0.56, v: 0.72 },
  { role: 'CB', u: -0.64, v: 0.24 },
  { role: 'CB', u: -0.64, v: -0.24 },
  { role: 'LB', u: -0.56, v: -0.72 },
  { role: 'DM', u: -0.30, v: 0 },
  { role: 'CM', u: -0.12, v: 0.40 },
  { role: 'CM', u: -0.12, v: -0.40 },
  { role: 'RW', u: 0.26, v: 0.76 },
  { role: 'ST', u: 0.36, v: 0 },
  { role: 'LW', u: 0.26, v: -0.76 },
];

export const ROLE_LABELS = {
  GK: 'Gardien', RB: 'Latéral droit', CB: 'Défenseur central', LB: 'Latéral gauche',
  DM: 'Milieu défensif', CM: 'Milieu', RW: 'Ailier droit', ST: 'Avant-centre', LW: 'Ailier gauche',
};

// Les lignes : un remplaçant est chez lui à tous les postes de la sienne.
export const LIGNE = { GK: 'GK', RB: 'DF', CB: 'DF', LB: 'DF', DM: 'MF', CM: 'MF', RW: 'FW', ST: 'FW', LW: 'FW' };
const PREMIER = { GK: 'GK', DF: 'CB', MF: 'CM', FW: 'ST' };           // hors de sa ligne, il garde les qualités de ce poste-là
export const LIGNE_LABELS = { GK: 'Gardien', DF: 'Défenseur', MF: 'Milieu', FW: 'Attaquant' };

//             pace tech pass shot power def head keep
const BASE = {
  GK: [60, 60, 66, 40, 72, 50, 60, 82],
  RB: [78, 70, 72, 56, 68, 76, 66, 20],
  CB: [70, 62, 68, 48, 78, 82, 80, 20],
  LB: [78, 70, 72, 56, 68, 76, 66, 20],
  DM: [70, 72, 78, 62, 76, 80, 72, 20],
  CM: [74, 80, 82, 72, 70, 68, 62, 20],
  RW: [86, 82, 74, 74, 66, 46, 58, 20],
  ST: [80, 76, 68, 84, 80, 40, 78, 20],
  LW: [86, 82, 74, 74, 66, 46, 58, 20],
};

// Variations individuelles (somme nulle), mêmes valeurs réordonnées selon le joueur.
const TWIST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [3, -1, -2, 0, 0, 0, 0, 0],
  [-2, 0, 0, 0, 3, 0, -1, 0],
  [0, -2, 3, 0, -1, 0, 0, 0],
  [2, 0, 0, -2, 0, 0, 0, 0],
  [0, 0, 2, -3, 0, 1, 0, 0],
  [0, 3, 0, 0, -3, 0, 0, 0],
  [-2, 0, 0, 3, 0, -1, 0, 0],
  [4, 0, -2, 0, -2, 0, 0, 0],
  [-2, -1, 0, 3, 0, 0, 0, 0],
  [0, 4, 0, -2, -2, 0, 0, 0],
];

// Les tenues de l'arbitre, par ordre de préférence (js/tenues.js), et l'image de chacune.
export const ARBITRES = [
  { image: 'corps_arb', kit: { shirt: 0x101114, shorts: 0x101114, socks: 0x101114, trim: 0x3df2ff, trim2: 0x3df2ff, trim3: 0x3df2ff } },
  { image: 'corps_arb_jaune', kit: { shirt: 0xf7d400, shorts: 0x14151a, socks: 0x14151a, trim: 0x14151a, trim2: 0x14151a, trim3: 0x14151a } },
  { image: 'corps_arb_rouge', kit: { shirt: 0xd5202e, shorts: 0x14151a, socks: 0x14151a, trim: 0x14151a, trim2: 0x14151a, trim3: 0x14151a } },
];

/** Les qualités d'un remplaçant à ce poste : le même total que le titulaire, avec sa propre torsion. */
export function notesBanc(equipe, n, role) {
  const p = equipe.banc[n], de = LIGNE[role] === p[7] ? role : PREMIER[p[7]], tw = equipe.dons?.[p[2]] ?? TWIST[1 + (n * 3) % 10], attrs = {};
  ATTR_KEYS.forEach((k, i) => { attrs[k] = BASE[de][i] + equipe.style[i] + tw[i]; });
  return attrs;
}

/** Le banc : même forme que les titulaires ; `ligne` au lieu d'un poste. Les qualités dépendent du poste où il entre. */
export const buildBanc = (equipe) => (equipe.banc ?? []).map((p) => ({ first: p[0], last: p[1], number: p[2], ligne: p[7], short: p[1], call: p[1], look: { skin: p[3], hair: p[4], hairStyle: p[5], height: p[6] } }));

export function buildSquad(equipe) {
  return equipe.onze.map((p, slot) => {
    const role = FORMATION[slot].role;
    const attrs = {};
    // Même « torsion » par poste dans toutes les équipes, tournée d'un cran pour varier les profils.
    // Une vedette a la sienne, écrite dans la fiche de son équipe : toujours à somme nulle.
    const tw = equipe.dons?.[p[2]] ?? TWIST[slot];
    for (let i = 0; i < ATTR_KEYS.length; i++) {
      attrs[ATTR_KEYS[i]] = BASE[role][i] + equipe.style[i] + tw[i];
    }
    // Deux joueurs du même nom : initiale à l'écran, prénom dans les commentaires.
    const shared = equipe.onze.filter((q) => q[1] === p[1]).length > 1;
    return {
      first: p[0], last: p[1], number: p[2], role, attrs,
      short: shared ? `${p[0][0]}. ${p[1]}` : p[1],
      call: shared ? `${p[0]} ${p[1]}` : p[1],
      look: { skin: p[3], hair: p[4], hairStyle: p[5], height: p[6] },
    };
  });
}
