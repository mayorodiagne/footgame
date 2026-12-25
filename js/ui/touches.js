// Ce que fait chaque touche selon le moment : l'aide à l'écran, les boutons tactiles et l'écran Commandes
// lisent les mêmes textes, avec les touches réelles du joueur.
import { inOwnBox } from '../sim/keeper.js';
import { FACES, bouton, table } from '../input/dispositions.js';

export const AIDES = [{ value: 'toujours', label: 'Toujours' }, { value: 'debut', label: 'Au début' }, { value: 'jamais', label: 'Jamais' }];

// [touche(s), ce qu'elle fait] ; '+' : deux touches ensemble.
const RAPPELS = {
  attaque: [['pass', 'Passe'], ['shoot', 'Tir'], ['lob', 'Centre, lob'], ['skill', 'Geste technique'], ['call', 'Appel · 2 fois : viens !']],
  defense: [['pass', 'Changer · tenir : marquer'], ['shoot', 'Tacle'], ['lob', 'Pressing'], ['skill', 'Gardien : tenir, il sort'], ['call', 'Envoyer un partenaire']],
  // Ballon qui traîne devant notre but : Geste commande encore le gardien.
  danger: [['pass', 'Passe'], ['shoot', 'Dégager'], ['skill', 'Gardien : tenir, il sort'], ['call', 'Appel · 2 fois : viens !']],
  gardien: [['pass', 'Relance à la main'], ['sprint+pass', 'Main appuyée'], ['shoot', 'Long dégagement'], ['skill', 'Poser au sol']],
};

export const NOMS_TACTILES = {
  attaque: { pass: ['Passe'], shoot: ['Tir'], lob: ['Centre', 'lob'], skill: ['Geste'], call: ['Appel', '2× : viens'], sprint: ['Sprint'] },
  defense: { pass: ['Changer', 'tenir : marquer'], shoot: ['Tacle'], lob: ['Pressing'], skill: ['Gardien', 'tenir'], call: ['Envoyer'], sprint: ['Sprint'] },
  danger: { pass: ['Passe'], shoot: ['Dégager'], lob: ['Centre', 'lob'], skill: ['Gardien', 'tenir'], call: ['Appel', '2× : viens'], sprint: ['Sprint'] },
  gardien: { pass: ['Main'], shoot: ['Dégager'], lob: ['Dégager', 'haut'], skill: ['Poser'], call: ['Appel'], sprint: ['Appuyée', '+ Main'] },
  arret: { pass: ['Passe'], shoot: ['Tir'], lob: ['Centre'], skill: ['Geste'], call: ['Appel'], sprint: ['Sprint'] },
};

// Où en est ce joueur ? '' : rien à rappeler.
export function situation(m, seat) {
  if (m.phase === 'setpiece') return 'arret';
  if (m.phase !== 'play' || m.players[seat.pid].sentOff) return '';
  if (m.holder >= 0) return m.holder === seat.pid ? 'gardien' : m.players[m.holder].team === seat.team ? 'attaque' : 'defense';
  if (m.owner >= 0) return m.players[m.owner].team === seat.team ? 'attaque' : 'defense';
  if ((m.pass.active ? m.pass.team : m.lastTeam) !== seat.team) return 'defense';
  return inOwnBox(m, seat.team, m.ball.x, m.ball.z, 4) ? 'danger' : 'attaque';
}

// Ce que la manette d'un joueur fait maintenant : le coup de pied arrêté de l'adversaire se défend.
export function momentManette(m, seat) {
  const s = situation(m, seat);
  return s === 'arret' && m.sp.team !== seat.team ? 'defense' : s;
}

// Manette : ces textes suivent la table qui fait agir les boutons (dispositions.js).
const COURTS = {
  passe: 'Passe', tir: 'Tir', centre: 'Centre, ballon levé', profondeur: 'Passe en profondeur',
  marquer: 'Marquer : tenir', tacle: 'Tacle', glisse: 'Tacle glissé', gardien: 'Gardien : tenir, il sort', poser: 'Poser au sol',
};
const COURTS_ICI = { danger: { tir: 'Dégager' }, gardien: { passe: 'Relance à la main', tir: 'Long dégagement' } };
// Ordres rappelés, puis L1 et R1.
const UTILES = {
  attaque: [['passe', 'tir', 'centre', 'profondeur'], [['call', 'Appel · avec stick droit : on le dirige']]],
  defense: [['marquer', 'tacle', 'gardien'], [['call', 'Changer de joueur'], ['sprint', { fc: 'Tenir : un partenaire presse', efootball: 'Tenir : pressing d\'équipe' }]]],
  danger: [['passe', 'tir', 'gardien'], []],
  gardien: [['passe', 'tir', 'poser'], [['sprint+pass', 'Main appuyée']]],
};
const nomOrdre = (quand, ordre) => COURTS_ICI[quand]?.[ordre] || COURTS[ordre];

function rappelManette(quand, L) {
  if (!UTILES[quand]) return [];
  const [ordres, autres] = UTILES[quand];
  return [...ordres.map((o) => [bouton(L.manette, quand, o), nomOrdre(quand, o)]), ...autres.map(([k, t]) => [k, typeof t === 'string' ? t : t[L.manette]])]
    .filter(([k]) => k.split('+').every((t) => L.places[t] !== '—'));
}

const touche = (L, k) => k.split('+').map((t) => `<kbd>${(L.places || L)[t]}</kbd>`).join('<i>+</i>');

export const rappel = (quand, L) => (L.manette ? rappelManette(quand, L) : RAPPELS[quand] || []).map(([k, texte]) => `<div>${touche(L, k)}<span>${texte}</span></div>`).join('');

// Écran Commandes : ce que fait chaque touche en attaque, en défense et avec le gardien.
const TABLE = [
  ['move', 'Se déplacer · à l\'arrêt, il protège son ballon', 'Se déplacer', 'Avancer, choisir le côté'],
  ['pass', 'Passe', 'Bref : changer de joueur · tenu : marquer de face', 'Relance à la main'],
  ['shoot', 'Tir', 'Tacle · épaule à côté du porteur', 'Long dégagement'],
  ['lob', 'Centre, lob', 'Pressing d\'un partenaire', 'Long dégagement'],
  ['skill', 'Geste technique', 'Gardien : tenir, il sort ; au bon moment, il capte', 'Poser au sol'],
  ['call', 'Appel d\'un partenaire · 2 fois : viens ! · tenu : on dirige sa course', 'Envoyer un partenaire · 2 fois : au pressing', 'Appel d\'un partenaire'],
  ['sprint', 'Sprint', 'Sprint · avec Tacle : glissé · avec Passe tenue : marquer plus vite, il s\'essouffle', 'Avec Passe : main appuyée'],
];

// colonnes : [{ titre, sous, L }], une par joueur ou par commande.
// Une manette a sa propre table : ses boutons ne se rangent pas comme ceux du clavier.
export function tableau(colonnes) {
  const claviers = colonnes.filter((c) => !c.L.manette), pads = colonnes.filter((c) => c.L.manette);
  const memes = pads.length === 2 && JSON.stringify(pads[0].L) === JSON.stringify(pads[1].L);
  return [
    ...(claviers.length ? [grille(claviers, TABLE.map(([k, ...t]) => [claviers.map((c) => c.L[k]), t]), '')] : []),
    ...(memes ? [grille([{ titre: 'Joueurs 1 et 2', sous: 'Manettes' }], tableManette(pads[0].L), ' manette')] : pads.map((c) => grille([c], tableManette(c.L), ' manette'))),
  ].join('');
}

const grille = (colonnes, lignes, classe) => `<div class="defile"><table class="keys${classe}"><tr>${colonnes.map((c) => `<th>${c.titre}<small>${c.sous}</small></th>`).join('')}<th>Attaque</th><th>Défense</th><th>Gardien<small>ballon en main</small></th></tr>
    ${lignes.map(([k, t]) => `<tr>${k.map((x) => `<td><kbd>${x}</kbd></td>`).join('')}${t.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>`;

function tableManette(L) {
  const P = L.places, a = (k, texte) => (P[k] === '—' ? '' : ` · avec ${P[k]} : ${texte}`);
  const LONGS = {
    passe: `Passe${a('sprint', 'appuyée')}${a('call', 'une-deux')}`, tir: `Tir${a('sprint', 'enroulé')}${a('call', 'piqué')}`, centre: 'Centre, ballon levé', profondeur: `Passe en profondeur${a('call', 'par-dessus')}`,
    marquer: `Tenu : marquer de face${a('sprint2', 'plus vite, il s\'essouffle')} · bref : changer de joueur`, tacle: 'Tacle debout · épaule à côté du porteur', glisse: 'Tacle glissé', gardien: 'Gardien : tenu, il sort ; au bon moment, il capte',
  };
  const MAIN = { passe: `Relance à la main${a('sprint', 'appuyée')}`, tir: 'Long dégagement', poser: 'Poser au sol' };
  const T = (quand) => table(L.manette, quand);
  return [
    ['Stick gauche', ['Se déplacer', 'Se déplacer', 'Avancer, choisir le côté']],
    ...FACES.map((k) => [P[k], [LONGS[T('attaque')[k]], LONGS[T('defense')[k]], MAIN[T('gardien')[k]]]]),
    [P.call, ['Bref : appel dans l\'espace · avec le stick droit : on dirige la course', 'Changer de joueur', 'Appel d\'un partenaire']],
    [P.sprint, ['Bref : viens ! · deux fois : deux partenaires', L.manette === 'efootball' ? 'Tenu : pressing d\'équipe' : 'Tenu : un partenaire presse', 'Avec la relance : plus forte']],
    [P.l2, ['Tenu : protéger le ballon', `Tenu : face au porteur, on le déplace au stick${a('sprint2', 'plus vite, il s\'essouffle')}`, '—']],
    [P.sprint2, ['Sprint', 'Sprint', '—']],
    [L.ami || '—', ['Geste technique', 'Choisir le joueur', '—']],
  ].filter(([k]) => k !== '—').map(([k, t]) => [[k], t]);
}

// Essai de la manette : ce que fait chaque bouton, en attaque puis en défense, en un ou deux mots.
const MOTS = { passe: 'Passe', tir: 'Tir', centre: 'Centre', profondeur: 'Profondeur', marquer: 'Marquer', tacle: 'Tacle', glisse: 'Glissé', gardien: 'Gardien' };
export function roles(L) {
  const R = { call: ['Appel', 'Changer'], sprint: ['Viens !', 'Pressing'], l2: ['Protéger', 'De face'], sprint2: ['Sprint', 'Sprint'], pause: ['Pause', ''] };
  for (const k of FACES) R[k] = [MOTS[table(L.manette, 'attaque')[k]], MOTS[table(L.manette, 'defense')[k]]];
  if (L.places.sprint === '—') R.sprint = R.sprint2;      // réglage sans gâchette droite : ce bouton sprinte
  return R;
}

const COMMUNS = `<p class="tips"><b>Passe</b> : la direction choisit le partenaire, la durée choisit le proche ou le lointain ; il est marqué au sol.
    <b>Tir</b> : appui bref = frappe faible au ras du sol ; milieu de la jauge = tir placé ; zone rouge = trop fort, le ballon s'envole.
    Loin du but ou dos au but, le tir devient une longue frappe dans la direction tenue.</p>
    <p class="tips"><b>Défendre</b> : marquez d'abord, de face, puis taclez quand le ballon s'éloigne du pied du porteur. Tacler de dos ou coup sur coup donne une faute ou un raté.
    Marquer retarde l'adversaire, mais ne suffit pas : en Pro et en Légende, son équipe s'y habitue et joue plus vite.
    <b>Gardien</b> : il joue seul ; tenir sa touche le fait avancer, et aller au bout si l'attaquant est seul ou le ballon à sa portée.</p>`;
const CLAVIER = `<p class="tips"><b>Clavier</b> : deux touches = diagonale, un tapotement d'une touche voisine = les angles entre les deux.
    Passe en sprintant = passe en profondeur ·
    Appel tenu pendant la passe = une-deux · pendant le tir = ballon piqué ·
    Geste tenu pendant la passe = passe appuyée · pendant le tir = frappe enroulée.</p>`;

// Conseils pour les commandes montrées.
export const conseils = (colonnes) => COMMUNS + (colonnes.some((c) => !c.L.manette) ? CLAVIER : '');
