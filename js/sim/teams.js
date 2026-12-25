// Effectifs. Chaque poste a le même total d'attributs dans les deux équipes : seule la
// répartition change (style de jeu). Les notes ne mesurent pas la valeur des joueurs réels.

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

// Décalages de style à somme nulle.
const STYLE = {
  SEN: [3, -2, -2, 0, 2, 0, -1, 0],
  FRA: [-2, 1, 2, 0, 0, 0, -1, 0],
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

// Onze de départ du France – Sénégal du Mondial 2026 (16 juin), avec leurs numéros,
// replacés dans le 4-3-3 du jeu. Source : page Wikipédia du groupe I.
// Silhouettes approximatives : teinte de peau, cheveux (style 0 ras, 1 court, 2 afro, 3 locks,
// 4 mi-longs, 5 chauve), taille.
const SEN_PLAYERS = [
  ['Édouard', 'Mendy', 16, 0x4a2c1d, 0x0d0b0a, 0, 1.94],
  ['Krépin', 'Diatta', 15, 0x5b3722, 0x0d0b0a, 1, 1.75],
  ['Kalidou', 'Koulibaly', 3, 0x3b2115, 0x0d0b0a, 1, 1.87],
  ['Moussa', 'Niakhaté', 19, 0x6b4128, 0x0d0b0a, 1, 1.90],
  ['El Hadji Malick', 'Diouf', 25, 0x472919, 0x0d0b0a, 1, 1.77],
  ['Idrissa', 'Gueye', 5, 0x3f2417, 0x0d0b0a, 0, 1.74],
  ['Lamine', 'Camara', 8, 0x54321f, 0x0d0b0a, 1, 1.75],
  ['Pape', 'Gueye', 26, 0x62402a, 0x161008, 3, 1.89],
  ['Ismaïla', 'Sarr', 18, 0x4a2c1d, 0x0d0b0a, 1, 1.85],
  ['Nicolas', 'Jackson', 11, 0x35200f, 0x0d0b0a, 0, 1.86],
  ['Sadio', 'Mané', 10, 0x3f2417, 0x0d0b0a, 1, 1.74],
];
const FRA_PLAYERS = [
  ['Mike', 'Maignan', 16, 0x6b4128, 0x0d0b0a, 0, 1.91],
  ['Jules', 'Koundé', 5, 0x6b4128, 0x0d0b0a, 3, 1.80],
  ['Dayot', 'Upamecano', 4, 0x472919, 0x0d0b0a, 1, 1.86],
  ['William', 'Saliba', 17, 0x54321f, 0x0d0b0a, 1, 1.92],
  ['Théo', 'Hernandez', 19, 0xd9a47e, 0x2b1a0e, 1, 1.84],
  ['Aurélien', 'Tchouaméni', 8, 0x5b3722, 0x0d0b0a, 0, 1.87],
  ['Adrien', 'Rabiot', 14, 0xe3b38d, 0x3a2414, 4, 1.88],
  ['Ousmane', 'Dembélé', 7, 0x5b3722, 0x0d0b0a, 1, 1.78],
  ['Michael', 'Olise', 11, 0x8a5a3b, 0x0d0b0a, 2, 1.84],
  ['Kylian', 'Mbappé', 10, 0x8a5a3b, 0x0d0b0a, 0, 1.79],
  ['Désiré', 'Doué', 20, 0x6b4128, 0x0d0b0a, 1, 1.81],
];

export const TEAMS = [
  {
    code: 'SEN', name: 'Sénégal', short: 'SEN', players: SEN_PLAYERS,
    kit: { shirt: 0xf4f6f2, shorts: 0xf4f6f2, socks: 0xf4f6f2, trim: 0x00853f, trim2: 0xfdef42, trim3: 0xe31b23, number: '#0b6b35' },
    gkKit: { shirt: 0xff7a00, shorts: 0x222222, socks: 0xff7a00, trim: 0x111111, trim2: 0x111111, trim3: 0x111111, number: '#111111' },
    color: '#0f9d4f', accent: '#fdef42',
  },
  {
    code: 'FRA', name: 'France', short: 'FRA', players: FRA_PLAYERS,
    kit: { shirt: 0x1c3fa8, shorts: 0xf4f6f8, socks: 0xd81e2c, trim: 0xf4f6f8, trim2: 0xd81e2c, trim3: 0xf4f6f8, number: '#ffffff' },
    gkKit: { shirt: 0x8e2de2, shorts: 0x2a0a4a, socks: 0x8e2de2, trim: 0xffffff, trim2: 0xffffff, trim3: 0xffffff, number: '#ffffff' },
    color: '#2a56d8', accent: '#ffffff',
  },
];

export const REF_KIT = { shirt: 0x101114, shorts: 0x101114, socks: 0x101114, trim: 0x3df2ff, trim2: 0x3df2ff, trim3: 0x3df2ff, number: '#3df2ff' };

export function buildSquad(teamIndex) {
  const team = TEAMS[teamIndex];
  return team.players.map((p, slot) => {
    const role = FORMATION[slot].role;
    const attrs = {};
    // Même « torsion » par poste dans les deux équipes, tournée d'un cran pour varier les profils.
    const tw = TWIST[slot];
    for (let i = 0; i < ATTR_KEYS.length; i++) {
      attrs[ATTR_KEYS[i]] = BASE[role][i] + STYLE[team.code][i] + tw[i];
    }
    // Deux joueurs du même nom : initiale à l'écran, prénom dans les commentaires.
    const shared = team.players.filter((q) => q[1] === p[1]).length > 1;
    return {
      first: p[0], last: p[1], number: p[2], role, attrs,
      short: shared ? `${p[0][0]}. ${p[1]}` : p[1],
      call: shared ? `${p[0]} ${p[1]}` : p[1],
      look: { skin: p[3], hair: p[4], hairStyle: p[5], height: p[6] },
    };
  });
}
