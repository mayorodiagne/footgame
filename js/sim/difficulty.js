// La difficulté ne change que la réaction, la précision et les décisions de l'IA.
export const DIFFICULTY = [
  { // Amateur
    id: 0, react: 0.55, decide: 0.55, passErr: 0.11, shotErr: 3.3, noise: 0.45, press: 0.32,
    pressers: 1, standOff: 2, commit: 0.8, keeperReact: 0.43, keeperErr: 0.55, runs: 0.25, oneTwo: 0,
    through: 0.1, markTight: 0.35, lanes: 0, offsideSense: 0.45, shootRange: 30, vision: 0.45,
    // Face à un joueur humain, l'amateur laisse de l'espace, tacle peu et son gardien tarde.
    // contre : portée de son contre sur un tir (m) ; sortie : le gardien ne sort que tout près de lui [délai, avance (s), loin de sa ligne (m)] ;
    // indulgence : ce que coûte au joueur un tacle lancé ou répété.
    vsHuman: { standOff: 6, commit: 4, tackle: 0.03, duel: 0.5, keeperReact: 0.42, keeperErr: 1.1, gardien: 0.3, contre: 0.1, sortie: [1.2, 0.3, 6], indulgence: 0.3,
      // Les passes d'un joueur arrivent mieux depuis la version 10 : contre un joueur seul, l'équipe d'en face serre donc mieux ses hommes,
      // et un peu ses duels. Réagir plus vite gênerait surtout l'enfant qui ne fait pas de passes : pas en Amateur.
      equipe: { markTight: 0.75, duels: { duel: 0.62 } } },
  },
  { // Pro
    id: 1, react: 0.26, decide: 0.24, passErr: 0.042, shotErr: 1.1, noise: 0.16, press: 0.65,
    pressers: 1, standOff: 1.4, commit: 0.4, keeperReact: 0.47, keeperErr: 0.3, runs: 0.65, oneTwo: 0.25,
    through: 0.55, markTight: 0.65, lanes: 0.5, offsideSense: 0.75, shootRange: 21.5, vision: 0.8,
    // Face à un joueur humain : un peu plus de champ, des duels moins secs. gardien : réflexes du gardien de l'équipe dirigée (s) ;
    // contreIA : les mêmes, quand l'adversaire n'a pas de joueur, entre ceux des deux autres niveaux.
    // attire : jusqu'où un second défenseur monte sur le porteur et laisse un homme libre (0 : sa moitié du terrain, 1 : partout).
    vsHuman: { standOff: 2.2, commit: 0.8, tackle: 0.6, duel: 0.65, keeperReact: 0, keeperErr: 0, gardien: 0.33, contreIA: 0.27, attire: 0.1,
      equipe: { markTight: 0.8, react: 0.1, vision: 0.9 } },      // elle répond aux passes mieux reçues ; pas de duels plus fermes : l'enfant arrêté qui prépare sa passe perdrait le ballon
  },
  { // Légende
    id: 2, react: 0.11, decide: 0.12, passErr: 0.014, shotErr: 1.1, noise: 0.04, press: 1.0,
    pressers: 2, standOff: 0.95, commit: 0.2, keeperReact: 0.42, reflexeIA: 0.31, keeperErr: 0.15, runs: 1.0, oneTwo: 0.85,
    through: 0.9, markTight: 0.85, lanes: 1.0, offsideSense: 0.92, shootRange: 21, vision: 1.0,
    // reflexeIA : réaction du gardien quand l'ordinateur joue seul des deux côtés ; avec un joueur, keeperReact.
    vsHuman: { standOff: 1.6, commit: 0.55, tackle: 0.75, duel: 0.75, keeperReact: 0, keeperErr: 0, gardien: 0.2,
      equipe: { passErr: 0.008, react: 0.07, duels: { standOff: 1.3, duel: 0.85 } } },
  },
];
