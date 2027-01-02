// France : tout ce qui est propre à cette équipe. Des données seulement ; les règles et le dessin sont dans js/.
// Onze de départ du France – Sénégal du Mondial 2026 (16 juin), avec leurs numéros, replacé dans le 4-3-3 du jeu.
// Source : page Wikipédia du groupe I.
export default {
  code: 'fra', nom: 'France', court: 'FRA',
  // Décalages de style à somme nulle : pace, tech, pass, shot, power, def, head, keep.
  style: [-2, 1, 2, 0, 0, 0, -1, 0],
  // Prénom, nom, numéro, puis une silhouette approximative : teinte de peau, cheveux
  // (style 0 ras, 1 court, 2 afro, 3 locks, 4 mi-longs, 5 chauve), taille.
  onze: [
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
  ],
  // Le banc : mêmes colonnes, puis la ligne (GK, DF, MF, FW). Liste des 26 du Mondial 2026 (Wikipédia, « 2026 FIFA World Cup squads ») ; Barcola et Cherki sont entrés ce jour-là.
  banc: [
    ['Brice', 'Samba', 1, 0x4a2c1d, 0x0d0b0a, 0, 1.87, 'GK'],
    ['Ibrahima', 'Konaté', 15, 0x472919, 0x0d0b0a, 1, 1.94, 'DF'],
    ['Lucas', 'Digne', 3, 0xe3b38d, 0x3a2414, 1, 1.78, 'DF'],
    ['Rayan', 'Cherki', 24, 0xc68e68, 0x1b120c, 1, 1.77, 'MF'],
    ['N\'Golo', 'Kanté', 13, 0x3f2417, 0x0d0b0a, 0, 1.68, 'MF'],
    ['Bradley', 'Barcola', 12, 0x8a5a3b, 0x0d0b0a, 1, 1.82, 'FW'],
    ['Marcus', 'Thuram', 9, 0x6b4128, 0x0d0b0a, 3, 1.92, 'FW'],
  ],
  vedettes: [10, 7, 16],                                     // sur l'écran de choix ; la première donne son numéro au maillot
  kit: { shirt: 0x1c3fa8, shorts: 0xf4f6f8, socks: 0xd81e2c, trim: 0xf4f6f8, trim2: 0xd81e2c, trim3: 0xf4f6f8, number: '#ffffff' },
  gkKit: { shirt: 0x8e2de2, shorts: 0x2a0a4a, socks: 0x8e2de2, trim: 0xffffff, trim2: 0xffffff, trim3: 0xffffff, number: '#ffffff' },
  couleur: '#2a56d8',
  carte: { fond: '#4f86ff', bord: '' },                     // son point sur la mini-carte
  // En déplacement, quand son maillot ressemble trop à celui de l'équipe qui reçoit (js/tenues.js).
  exterieur: {
    kit: { shirt: 0xf2f4f6, shorts: 0xf2f4f6, socks: 0xf2f4f6, trim: 0x1c3fa8, trim2: 0x1c3fa8, trim3: 0xd81e2c, number: '#1c3fa8' },
    carte: { fond: '#f2f4f6', bord: '#4f86ff' },
  },
  drapeau: { bandes: ['#0055a4', '#ffffff', '#ef4135'], etoile: '' },
  // Comment les commentateurs la nomment.
  mots: { e: 'la France', de_e: 'de la France', a_e: 'à la France', les: 'les Français', des: 'des Français', aux: 'aux Français', adj: 'français', surnom: 'les Coqs' },
  tribunes: {
    tifo: 'DEBOUT LES COQS !',
    hauts: [0x1f48b8, 0x1f48b8, 0x2a5ad0, 0x14307e, 0xf2f4f8, 0xd8202c, 0x1f48b8],
    peaux: [0xe8b995, 0xd9a47e, 0xc08a63, 0x8a5a3b, 0x5b3722],
    echarpe: [0.9, 0.12, 0.16],
    banc: { haut: 0x2a56d8, peaux: [0xe3b38d, 0x8a5a3b, 0xe3b38d, 0xe3b38d, 0x8a5a3b, 0xe3b38d, 0xe3b38d, 0x8a5a3b] },
  },
  // Le tempo (battements par minute) fait bouger le public en rythme.
  chants: { chant_fra_1: 112, chant_fra_2: 116 },
};
