// Terrain d'entraînement : le choix de l'atelier, ce qu'il faut faire, avec les touches du joueur, et ce qui vient de se passer.
import { CLES } from '../sim/entrainement.js';
import { bouton } from '../input/dispositions.js';
import { TOUCH_LABELS } from '../input/input.js';
import { lignePleinEcran } from './plein-ecran.js';

export const NOMS = {
  conduite: ['Conduite', 'Des portes à franchir, ballon au pied'],
  passe: ['Passe', 'Direction et force, d\'un partenaire à l\'autre'],
  tir: ['Tir et jauge', 'Placé, enroulé, piqué, au ras du sol'],
  appel: ['Appel d\'un partenaire', 'Le faire partir, puis le servir'],
  gardien: ['Gardien', 'Attaquant seul, tir de loin, centre'],
  defense: ['Défense', 'Marquer de face, puis prendre le ballon'],
};
export const PASSES_NOMS = { assistee: 'Assistée', moyenne: 'Moyenne', manuelle: 'Manuelle' };

// Touche qui donne cet ordre avec la commande du joueur.
const CLAVIER = { passe: 'pass', tir: 'shoot', centre: 'lob', geste: 'skill', appel: 'call', sprint: 'sprint', marquer: 'pass', tacle: 'shoot', gardien: 'skill', stick: 'move', appuye: 'skill', special: 'call' };
const MOMENT = { passe: 'attaque', tir: 'attaque', centre: 'attaque', profondeur: 'attaque', marquer: 'defense', tacle: 'defense', glisse: 'defense', gardien: 'defense' };
const PLACE = { appel: 'call', sprint: 'sprint2', appuye: 'sprint', special: 'call' };
// Au doigt, chaque bouton porte le nom de ce qu'il fait à ce moment-là.
const DOIGT = { marquer: 'Changer', tacle: 'Tacle', gardien: 'Gardien' };
export function touche(L, ordre) {
  if (L === TOUCH_LABELS && (DOIGT[ordre] || ordre === 'glisse')) return ordre === 'glisse' ? '<kbd>Sprint</kbd> + <kbd>Tacle</kbd>' : `<kbd>${DOIGT[ordre]}</kbd>`;
  if (!L.manette) return ordre === 'glisse' ? `<kbd>${L.sprint}</kbd> + <kbd>${L.shoot}</kbd>` : `<kbd>${L[CLAVIER[ordre]]}</kbd>`;
  const nom = ordre === 'stick' ? L.move : ordre === 'geste' ? L.ami || '—' : L.places[MOMENT[ordre] ? bouton(L.manette, MOMENT[ordre], ordre) : PLACE[ordre]];
  return `<kbd>${nom}</kbd>`;
}

// Deux ou trois lignes, pas plus : on lit en jouant.
export function consigne(m, L) {
  const A = m.atelier, S = m.seats[0], T = (o) => touche(L, o);
  switch (A.cle) {
    case 'conduite': return [`Passez dans les portes : ${T('stick')}`, `${T('sprint')} pour courir : lâchez-le avant de tourner`, `${T('geste')} : geste technique · ${T('tir')} tenu, puis ${T('passe')} : feinte`];
    case 'passe': return ['Servez le joueur entouré d\'orange', S.passes === 'manuelle' ? `${T('passe')} : le ballon part où vous visez, aussi loin que dure l'appui` : `${T('passe')} : bref, tout près · tenu, plus loin`, `${T('centre')} : ballon levé · aide aux passes : ${PASSES_NOMS[S.passes].toLowerCase()}`];
    case 'tir': return [`Tenez ${T('tir')} et relâchez dans le vert · rouge : trop fort`, `Encore ${T('tir')} aussitôt relâché : au ras du sol`, `Avec ${T('appuye')} : enroulé · avec ${T('special')} : piqué`];
    case 'appel': return [`${T('appel')} : un partenaire part vers le but`, `${L.manette ? T('profondeur') : `${T('passe')} avec ${T('sprint')}`} : dans sa course`, 'Passez tôt : un défenseur vient fermer la ligne de passe'];
    case 'gardien': {
      const cas = { face: 'Attaquant seul', loin: 'Tir de loin', centre: 'Centre' }[A.cas];
      if (S.gardien === 'auto') return [`${cas} : le gardien joue seul`, 'Pause, Options, Gardien : Aidé ou Manuel pour le commander'];
      const doigt = L === TOUCH_LABELS, D = (nom) => `<kbd>${nom}</kbd>`;      // les gants enfilés, les boutons du téléphone changent de nom
      if (S.gardien === 'manuel') return [`${cas} : ${S.gants ? `placez-le avec ${T('stick')}` : `${T('gardien')} pour prendre le gardien`}`, `${doigt ? D('Plonger') : T('tacle')} avec haut ou bas : il plonge de ce côté`, doigt ? `${D('Revenir')} : un joueur de champ` : `${T('gardien')} encore, ou ${T('marquer')} : revenir à un joueur de champ`];
      return [`${cas} : tenez ${T('gardien')}, il sort · relâchez, il revient`, `${T('gardien')} bref quand le ballon arrive : il le capte`];
    }
    default: return [`Tenez ${T('marquer')} : votre défenseur marque de face`, `${T('tacle')} quand le ballon s'éloigne du pied`, `${T('glisse')} : tacle glissé, lancé et de côté`];
  }
}

const TEXTES = {
  fini: 'Parcours terminé', but: 'But !', capte: 'Capté par le gardien', repousse: 'Repoussé : suivez le ballon', long: 'Longue frappe : tournez-vous vers le but', rate: 'Manqué',
  dessus: 'Au-dessus : relâchez plus tôt', cote: 'À côté', dehors: 'Le ballon est sorti', perdu: 'Ballon perdu', arret: 'Arrêté !', detourne: 'Repoussé !', recupere: 'Ballon récupéré',
  encaisse: 'But encaissé', temps: 'On recommence', faute: 'Faute : attendez que le ballon s\'éloigne', gardien: 'Votre gardien a le ballon',
};
export function resultat(m) {
  const A = m.atelier, n = A.note, nom = n.pid >= 0 ? m.players[n.pid].short : '';
  if (n.code === 'porte') return `Porte ${A.etape} sur ${A.portes.length}`;
  if (n.code === 'recue') return `Bien reçu par ${nom}`;
  if (n.code === 'autre') return `C'est ${nom} qui l'a reçue`;
  if (n.code === 'part') return `${nom} part : passez dans sa course`;
  if (n.code === 'servi') return `${nom} est servi : au but !`;
  return TEXTES[n.code] || '';
}

export function entrainementMenu(app, back, focus = '') {
  app.menus.show({
    title: 'Entraînement',
    subtitle: 'Six ateliers courts. Rien n\'est compté : recommencez autant que vous voulez.',
    items: [
      ...CLES.map((cle, i) => ({ label: NOMS[cle][0], hint: NOMS[cle][1], primary: i === 0, onSelect: () => app.startAtelier(cle) })),
      { label: 'Retour', onSelect: back },
    ],
    onBack: back,
    className: 'setup', focus,
  });
}

// Pause pendant un atelier.
export function pauseAtelier(app, note, { commandes, options }) {
  const cle = app.match.atelier.cle, suivant = CLES[(CLES.indexOf(cle) + 1) % CLES.length], self = () => app.pauseAtelier();
  app.menus.show({
    title: 'Pause',
    subtitle: note || `Entraînement : ${NOMS[cle][0]}`,
    items: [
      { label: 'Reprendre', primary: true, onSelect: () => app.resume() },
      { label: 'Recommencer', onSelect: () => { app.resume(); app.refaire(); } },
      { label: 'Atelier suivant', hint: NOMS[suivant][0], onSelect: () => app.startAtelier(suivant) },
      { label: 'Choisir un atelier', onSelect: () => entrainementMenu(app, self, NOMS[cle][0]) },
      { label: 'Commandes', onSelect: () => commandes(app, self) },
      { label: 'Options', onSelect: () => options(app, self) },
      ...lignePleinEcran(app),
      { label: 'Quitter', onSelect: () => app.quit() },
    ],
    onBack: () => app.resume(),
    className: 'pause', prudent: true, garde: true, padChange: () => {},
  });
}
