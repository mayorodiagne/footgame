// Sénégal : tout ce qui est propre à cette équipe. Des données seulement ; les règles et le dessin sont dans js/.
// Onze de départ du France – Sénégal du Mondial 2026 (16 juin), avec leurs numéros, replacé dans le 4-3-3 du jeu.
// Source : page Wikipédia du groupe I.
export default {
  code: 'sen', nom: 'Sénégal', court: 'SEN',
  // Décalages de style à somme nulle : pace, tech, pass, shot, power, def, head, keep.
  style: [3, -2, -2, 0, 2, 0, -1, 0],
  // Prénom, nom, numéro, puis une silhouette approximative : teinte de peau, cheveux
  // (style 0 ras, 1 court, 2 afro, 3 locks, 4 mi-longs, 5 chauve), taille.
  onze: [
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
  ],
  // Le banc : mêmes colonnes, puis la ligne (GK, DF, MF, FW). Liste des 26 du Mondial 2026 (Wikipédia, « 2026 FIFA World Cup squads ») ; Diarra, Ciss, Mbaye et Ndiaye sont entrés ce jour-là.
  banc: [
    ['Mory', 'Diaw', 23, 0x472919, 0x0d0b0a, 1, 1.97, 'GK'],
    ['Abdoulaye', 'Seck', 4, 0x35200f, 0x0d0b0a, 0, 1.92, 'DF'],
    ['Ismail', 'Jakobs', 14, 0x8a5a3b, 0x161008, 2, 1.84, 'DF'],
    ['Habib', 'Diarra', 21, 0x54321f, 0x0d0b0a, 1, 1.79, 'MF'],
    ['Pathé', 'Ciss', 6, 0x3b2115, 0x0d0b0a, 0, 1.86, 'MF'],
    ['Ibrahim', 'Mbaye', 20, 0x6b4128, 0x0d0b0a, 2, 1.78, 'FW'],
    ['Iliman', 'Ndiaye', 13, 0x62402a, 0x0d0b0a, 1, 1.80, 'FW'],
  ],
  vedettes: [10, 3, 18],                                     // sur l'écran de choix ; la première donne son numéro au maillot
  recoit: ['fra'],                                           // à domicile contre elle, quel que soit le camp du joueur
  kit: { shirt: 0xf4f6f2, shorts: 0xf4f6f2, socks: 0xf4f6f2, trim: 0x00853f, trim2: 0xfdef42, trim3: 0xe31b23, number: '#0b6b35' },
  gkKit: { shirt: 0xff7a00, shorts: 0x222222, socks: 0xff7a00, trim: 0x111111, trim2: 0x111111, trim3: 0x111111, number: '#111111' },
  couleur: '#0f9d4f',
  carte: { fond: '#f4f6f2', bord: '#0f9d4f' },              // son point sur la mini-carte
  // En déplacement, quand son maillot ressemble trop à celui de l'équipe qui reçoit (js/tenues.js).
  exterieur: {
    kit: { shirt: 0xfdd62a, shorts: 0xfdd62a, socks: 0xfdd62a, trim: 0x00853f, trim2: 0x00853f, trim3: 0xe31b23, number: '#0b6b35' },
    carte: { fond: '#ffd21f', bord: '#e31b23' },
  },
  drapeau: { bandes: ['#00853f', '#fdef42', '#e31b23'], etoile: '#00853f' },
  // Comment les commentateurs la nomment.
  mots: { e: 'le Sénégal', de_e: 'du Sénégal', a_e: 'au Sénégal', les: 'les Sénégalais', des: 'des Sénégalais', aux: 'aux Sénégalais', adj: 'sénégalais', surnom: 'les Lions' },
  tribunes: {
    tifo: 'ICI, LES LIONS !',
    hauts: [0xf2f4ee, 0xf2f4ee, 0x0f9d4f, 0x0a7a3a, 0xf7d417, 0xd8202c, 0xf2f4ee],
    peaux: [0x3b2115, 0x4a2c1d, 0x5b3722, 0x6b4128, 0x8a5a3b],
    echarpe: [0.95, 0.85, 0.1],
    banc: { haut: 0x0f9d4f, peaux: [0x5b3722] },
  },
  // Le tempo (battements par minute) fait bouger le public en rythme.
  chants: { chant_sen_1: 116, chant_sen_2: 112 },
};
