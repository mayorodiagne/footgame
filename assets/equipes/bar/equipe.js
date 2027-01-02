// Barcelone, saison 2011-2012 : tout ce qui est propre à cette équipe. Des données seulement ; les règles et le dessin sont dans js/.
// Onze et numéros de la saison (page Wikipédia « Saison 2011-2012 du FC Barcelone »), placés dans le 4-3-3 du jeu.
// Les couleurs du club seulement : ni écusson, ni sponsor, ni visage de vrai joueur.
export default {
  code: 'bar', nom: 'Barcelone', court: 'BAR',
  // Décalages de style à somme nulle : pace, tech, pass, shot, power, def, head, keep.
  style: [-2, 2, 3, 0, -2, -1, 0, 0],
  // Prénom, nom, numéro, puis une silhouette approximative : teinte de peau, cheveux
  // (style 0 ras, 1 court, 2 afro, 3 locks, 4 mi-longs, 5 chauve), taille.
  onze: [
    ['Víctor', 'Valdés', 1, 0xcca084, 0x2c1d13, 0, 1.83],
    ['Dani', 'Alves', 2, 0x8c6246, 0x100d0b, 1, 1.73],
    ['Gerard', 'Piqué', 3, 0xd9a988, 0x3a281c, 1, 1.93],
    ['Carles', 'Puyol', 5, 0xd6a27c, 0x4a3524, 4, 1.78],
    ['Éric', 'Abidal', 22, 0x5a3b2a, 0x100d0b, 0, 1.86],
    ['Sergio', 'Busquets', 16, 0xcca084, 0x100d0b, 1, 1.89],
    ['', 'Xavi', 6, 0xd29f78, 0x2c1d13, 1, 1.70],
    ['Andrés', 'Iniesta', 8, 0xdcb59b, 0x5c3e26, 1, 1.71],
    ['Alexis', 'Sánchez', 9, 0xb08466, 0x100d0b, 1, 1.69],
    ['Lionel', 'Messi', 10, 0xdba98a, 0x3f2b1d, 1, 1.70],
    ['David', 'Villa', 7, 0xcca084, 0x100d0b, 1, 1.75],
  ],
  // Le banc : mêmes colonnes, puis la ligne (GK, DF, MF, FW). Effectif et numéros de la même page Wikipédia que le onze.
  banc: [
    ['José Manuel', 'Pinto', 13, 0xc68e68, 0x100d0b, 3, 1.85, 'GK'],
    ['Javier', 'Mascherano', 14, 0xcca084, 0x2c1d13, 0, 1.74, 'DF'],
    ['', 'Adriano', 21, 0x8c6246, 0x100d0b, 0, 1.72, 'DF'],
    ['Cesc', 'Fàbregas', 4, 0xdcb59b, 0x3a281c, 1, 1.75, 'MF'],
    ['Seydou', 'Keita', 15, 0x472919, 0x0d0b0a, 0, 1.83, 'MF'],
    ['', 'Pedro', 17, 0xd6a27c, 0x2c1d13, 1, 1.69, 'FW'],
    ['Isaac', 'Cuenca', 23, 0xd9a988, 0x3a281c, 1, 1.79, 'FW'],
  ],
  vedettes: [10, 6, 8],                                      // sur l'écran de choix ; la première donne son numéro au maillot
  // Ce qui distingue un joueur d'un autre au même poste, par numéro, à somme nulle (même ordre que le style).
  dons: { 10: [4, 9, 3, 1, -8, 0, -9, 0], 6: [-4, 3, 11, 0, -4, 0, -6, 0], 8: [0, 7, 4, -2, -5, 0, -4, 0] },
  kit: { shirt: 0x14409c, rayures: 0x9c1238, shorts: 0x14409c, socks: 0x14409c, trim: 0x9c1238, trim2: 0x9c1238, trim3: 0x9c1238, number: '#ffd21f' },
  gkKit: { shirt: 0xf5d90a, shorts: 0x1b1b1f, socks: 0xf5d90a, trim: 0x1b1b1f, trim2: 0x1b1b1f, trim3: 0x1b1b1f, number: '#111111' },
  couleur: '#b3123f',
  carte: { fond: '#c2184a', bord: '#6fa0ff' },              // son point sur la mini-carte
  // En déplacement, quand son maillot ressemble trop à celui de l'équipe qui reçoit (js/tenues.js).
  exterieur: {
    kit: { shirt: 0x17181d, shorts: 0x17181d, socks: 0x17181d, trim: 0xffc61a, trim2: 0xffc61a, trim3: 0xffc61a, number: '#ffc61a' },
    carte: { fond: '#17181d', bord: '#ffffff' },
  },
  drapeau: { bandes: ['#14409c', '#b3123f', '#14409c'], etoile: '' },
  // Comment les commentateurs la nomment.
  mots: { e: 'le Barça', de_e: 'du Barça', a_e: 'au Barça', les: 'les Catalans', des: 'des Catalans', aux: 'aux Catalans', adj: 'catalan', surnom: 'les Catalans' },
  tribunes: {
    tifo: 'ALLEZ LE BARÇA !',
    hauts: [0x14409c, 0xa3153f, 0x14409c, 0xa3153f, 0x1d4fb8, 0xf2c230, 0xf2f4f8],
    peaux: [0xe8b995, 0xd9a47e, 0xc08a63, 0xd9a47e, 0x8a5a3b],
    echarpe: [0.95, 0.76, 0.12],
    banc: { haut: 0xa3153f, peaux: [0xe3b38d, 0xd29f78, 0x8a5a3b, 0xe3b38d, 0xd29f78] },
  },
  // Le tempo (battements par minute) fait bouger le public en rythme.
  chants: { chant_bar_1: 116, chant_bar_2: 112 },
};
