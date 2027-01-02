// Real Madrid, saison 2011-2012 : tout ce qui est propre à cette équipe. Des données seulement ; les règles et le dessin sont dans js/.
// Onze et numéros de la saison (page Wikipédia « Saison 2011-2012 du Real Madrid »), placés dans le 4-3-3 du jeu.
// Les couleurs du club seulement : ni écusson, ni sponsor, ni visage de vrai joueur.
export default {
  code: 'rma', nom: 'Real Madrid', court: 'RMA',
  // Décalages de style à somme nulle : pace, tech, pass, shot, power, def, head, keep.
  style: [0, -2, -1, 0, 3, 0, 0, 0],
  // Prénom, nom, numéro, puis une silhouette approximative : teinte de peau, cheveux
  // (style 0 ras, 1 court, 2 afro, 3 locks, 4 mi-longs, 5 chauve), taille.
  onze: [
    ['Iker', 'Casillas', 1, 0xcca084, 0x2c1d13, 1, 1.85],
    ['Álvaro', 'Arbeloa', 17, 0xdcb59b, 0x5c3e26, 1, 1.84],
    ['', 'Pepe', 3, 0x7c553d, 0x100d0b, 0, 1.88],
    ['Sergio', 'Ramos', 4, 0xcca084, 0x100d0b, 1, 1.84],
    ['', 'Marcelo', 12, 0x7c553d, 0x100d0b, 3, 1.74],
    ['Xabi', 'Alonso', 14, 0xd99f80, 0x4a2f20, 1, 1.83],
    ['Sami', 'Khedira', 6, 0xb08466, 0x100d0b, 1, 1.89],
    ['Mesut', 'Özil', 10, 0xcca084, 0x2c1d13, 1, 1.80],
    ['Ángel', 'Di María', 22, 0xcca084, 0x100d0b, 1, 1.80],
    ['Karim', 'Benzema', 9, 0xb08466, 0x100d0b, 0, 1.85],
    ['Cristiano', 'Ronaldo', 7, 0xb08466, 0x2c1d13, 1, 1.87],
  ],
  // Le banc : mêmes colonnes, puis la ligne (GK, DF, MF, FW). Effectif et numéros de la même page Wikipédia que le onze.
  banc: [
    ['Antonio', 'Adán', 13, 0xdcb59b, 0x3a281c, 1, 1.90, 'GK'],
    ['Ricardo', 'Carvalho', 2, 0xcca084, 0x2c1d13, 1, 1.83, 'DF'],
    ['Raphaël', 'Varane', 19, 0x7c553d, 0x100d0b, 0, 1.91, 'DF'],
    ['', 'Kaká', 8, 0xdcb59b, 0x3a281c, 1, 1.86, 'MF'],
    ['Esteban', 'Granero', 11, 0xd6a27c, 0x3a281c, 4, 1.80, 'MF'],
    ['Gonzalo', 'Higuaín', 20, 0xcca084, 0x2c1d13, 1, 1.84, 'FW'],
    ['José', 'Callejón', 21, 0xd29f78, 0x2c1d13, 1, 1.79, 'FW'],
  ],
  vedettes: [7, 4, 1],                                       // sur l'écran de choix ; la première donne son numéro au maillot
  // Ce qui distingue un joueur d'un autre au même poste, par numéro, à somme nulle (même ordre que le style).
  dons: { 7: [1, 1, -8, 14, 5, -16, 3, 0], 4: [1, 0, -4, 0, 1, -6, 8, 0], 1: [1, -3, -2, 0, 0, 0, 0, 4] },
  kit: { shirt: 0xf4f5f7, shorts: 0xf4f5f7, socks: 0xf4f5f7, trim: 0xc79a1e, trim2: 0xc79a1e, trim3: 0xc79a1e, number: '#1c2a5e' },
  gkKit: { shirt: 0x17b7c4, shorts: 0x0b3d47, socks: 0x17b7c4, trim: 0xf2f4f6, trim2: 0xf2f4f6, trim3: 0xf2f4f6, number: '#ffffff' },
  couleur: '#b98a12',
  carte: { fond: '#f4f5f7', bord: '#c79a1e' },              // son point sur la mini-carte
  // En déplacement, quand son maillot ressemble trop à celui de l'équipe qui reçoit (js/tenues.js).
  exterieur: {
    kit: { shirt: 0x17181d, shorts: 0x17181d, socks: 0x17181d, trim: 0xe9edf2, trim2: 0xe9edf2, trim3: 0xe9edf2, number: '#ffffff' },
    carte: { fond: '#17181d', bord: '#ffffff' },
  },
  drapeau: { bandes: ['#f4f5f7', '#c79a1e', '#f4f5f7'], etoile: '' },
  // Comment les commentateurs la nomment.
  mots: { e: 'le Real', de_e: 'du Real', a_e: 'au Real', les: 'les Madrilènes', des: 'des Madrilènes', aux: 'aux Madrilènes', adj: 'madrilène', surnom: 'les Madrilènes' },
  tribunes: {
    tifo: 'ALLEZ LE REAL !',
    hauts: [0xf4f5f7, 0xf4f5f7, 0xf4f5f7, 0xe8e2f2, 0x4a3b8f, 0xd9ab2b, 0xf4f5f7],
    peaux: [0xe8b995, 0xd9a47e, 0xc08a63, 0xd9a47e, 0x8a5a3b],
    echarpe: [0.36, 0.27, 0.66],
    banc: { haut: 0x33408f, peaux: [0xe3b38d, 0xd29f78, 0xe3b38d, 0x8a5a3b, 0xd29f78] },
  },
  // Le tempo (battements par minute) fait bouger le public en rythme.
  chants: { chant_rma_1: 112, chant_rma_2: 116 },
};
