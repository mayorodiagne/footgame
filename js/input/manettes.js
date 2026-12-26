// Manettes : reconnaître le modèle, nommer ses boutons comme ils sont gravés, lire une manette
// que le navigateur ne connaît pas (réglage guidé), faire vibrer.
import { inclinaison } from './stick.js';
import { BOUTONS_JEU, bouton } from './dispositions.js';

export const ACTIONS = ['pass', 'shoot', 'lob', 'skill', 'call'];

// Place des boutons d'une manette « standard » (Gamepad API) : 0 en bas, 1 à droite, 2 à gauche, 3 en haut.
export const ORIGINE = {
  pass: { b: 0 }, shoot: { b: 1 }, lob: { b: 2 }, skill: { b: 3 }, call: { b: 4 }, sprint: { b: 5 }, sprint2: { b: 7 }, l2: { b: 6 },
  pause: { b: 9 }, haut: { b: 12 }, bas: { b: 13 }, gauche: { b: 14 }, droite: { b: 15 },
  x: { a: 0, s: 1 }, z: { a: 1, s: 1 }, rx: { a: 2, s: 1 }, rz: { a: 3, s: 1 },
};
const BOUTONS = ['pass', 'shoot', 'lob', 'skill', 'call', 'sprint', 'sprint2', 'l2', 'pause', 'haut', 'bas', 'gauche', 'droite'];
const AXES = ['x', 'z', 'rx', 'rz'];

const GRAVURES = {
  ps: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'PS'],
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→', 'Xbox'],
  // Sur une Nintendo, les lettres sont inversées deux à deux : B est en bas, A à droite.
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'L3', 'R3', '↑', '↓', '←', '→', 'Home'],
};

// Le navigateur donne un nom et, selon les cas, les numéros du fabricant et du produit :
// « DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6) », « 54c-ce6-… », « Xbox Wireless Controller Extended Gamepad ».
function fabricant(id) {
  const m = /vendor:\s*([0-9a-f]{3,4})\s+product:\s*([0-9a-f]{3,4})/i.exec(id) || /^([0-9a-f]{2,4})-([0-9a-f]{2,4})-/i.exec(id);
  return m ? [m[1].padStart(4, '0').toLowerCase(), m[2].padStart(4, '0').toLowerCase()] : ['', ''];
}

export function famille(pad) {
  const id = pad.id || '', [v] = fabricant(id);
  if (v === '054c' || /dual\s?sense|dual\s?shock|playstation|\bps[345]\b/i.test(id)) return 'ps';
  if (v === '057e' || /nintendo|joy-?con|switch|pro controller/i.test(id)) return 'nintendo';
  if (v === '045e' || /xbox|xinput/i.test(id)) return 'xbox';
  return 'autre';
}

export function nomManette(pad) {
  const id = pad.id || '', [, produit] = fabricant(id);
  switch (famille(pad)) {
    case 'ps':
      if (/^(0ce6|0df2)$/.test(produit) || /dual\s?sense/i.test(id)) return 'DualSense';
      if (/^(05c4|09cc|0ba0)$/.test(produit) || /dual\s?shock\s*4/i.test(id)) return 'DualShock 4';
      return 'Manette PlayStation';
    case 'xbox': return 'Manette Xbox';
    case 'nintendo': return 'Manette Nintendo';
    default: {
      const net = id.replace(/\(.*$/, '').replace(/^[0-9a-f]{2,4}-[0-9a-f]{2,4}-/i, '').replace(/extended gamepad/i, '').replace(/[<>&"]/g, '').trim();
      return !net || /^manette/i.test(net) ? '' : net.slice(0, 28);
    }
  }
}

export const standard = (pad) => pad.mapping === 'standard';

// Une entrée : { b: bouton }, ou { a: axe, r: valeur au repos, v: valeur appuyée } pour les gâchettes et croix lues comme des axes.
export function entree(pad, e) {
  if (!e) return false;
  if (e.b !== undefined) {
    const b = pad.buttons[e.b];
    if (!b) return false;
    return e.b === 6 || e.b === 7 ? (b.value > 0 ? b.value > 0.4 : !!b.pressed) : !!b.pressed || b.value > 0.5;
  }
  const x = pad.axes[e.a];
  if (x === undefined) return false;
  // Croix lue comme un axe : au repos elle sort de l'intervalle, et chaque direction a sa valeur.
  return Math.abs(e.r) > 1.05 ? Math.abs(x - e.v) < 0.3 : (x - e.r) / (e.v - e.r) > 0.45;
}

const valeur = (pad, e) => (e ? (pad.axes[e.a] || 0) * e.s : 0);

export function creerEtatManette() {
  const o = { x: 0, z: 0, rx: 0, rz: 0, sprint: false, actif: false };
  for (const b of BOUTONS) o[b] = false;
  return o;
}

// Lit une manette avec son profil ; `mort` : zone morte des deux sticks.
export function lireManette(pad, profil, mort, out) {
  for (const b of BOUTONS) out[b] = entree(pad, profil[b]);
  // Réglage guidé d'avant les deux dispositions : son bouton Sprint sprinte toujours.
  if (!profil.sprint2) { out.sprint2 = out.sprint; out.sprint = false; }
  for (const [cx, cz] of [['x', 'z'], ['rx', 'rz']]) {
    const x = valeur(pad, profil[cx]), z = valeur(pad, profil[cz]), k = inclinaison(x, z, mort, Math.max(0.94, mort + 0.3));
    out[cx] = x * k; out[cz] = z * k;
  }
  out.actif = out.x !== 0 || out.z !== 0 || out.rx !== 0 || out.rz !== 0 || BOUTONS.some((b) => out[b]);
  return out;
}

// Profil relu depuis le stockage : rien d'autre que ce que le jeu sait lire.
export function profilValide(p) {
  if (!p || typeof p !== 'object') return null;
  const n = (v) => typeof v === 'number' && Number.isFinite(v), out = {};
  for (const k of BOUTONS) { const e = p[k]; if (e && n(e.b)) out[k] = { b: e.b }; else if (e && n(e.a) && n(e.r) && n(e.v)) out[k] = { a: e.a, r: e.r, v: e.v }; }
  for (const k of AXES) { const e = p[k]; if (e && n(e.a) && n(e.s)) out[k] = { a: e.a, s: Math.sign(e.s) || 1 }; }
  return ACTIONS.every((a) => out[a]) && out.x && out.z ? out : null;
}

// Nom d'un bouton tel qu'il est gravé ; sans gravure connue, son numéro.
function gravure(pad, e, fam) {
  if (!e) return '—';
  if (e.b === undefined) return `Axe ${e.a + 1}`;
  return standard(pad) || e.b > 16 ? GRAVURES[fam === 'autre' ? 'xbox' : fam][e.b] || `Bouton ${e.b + 1}` : `Bouton ${e.b + 1}`;
}

// Create, View ou − recommence un atelier, sauf si le réglage guidé a donné ce bouton au jeu.
export const CREATE = 8;
export function createLibre(profil) { for (const k of BOUTONS) if (profil[k]?.b === CREATE) return false; return true; }

// Libellés d'une manette pour l'aide, les tableaux et les messages. Sans réglage guidé, une manette
// inconnue est lue comme une manette standard et ses lettres sont une supposition : on montre celles de la famille.
// pass, shoot, lob et skill : les boutons qui passent, tirent, centrent et jouent en profondeur dans cette disposition.
// `places` : les mêmes boutons par leur place (bas, droite, gauche, haut), puis L1, R1, R2 et L2.
export function libelles(pad, profil, disposition = 'fc') {
  const fam = pad ? famille(pad) : 'xbox', regle = profil && profil !== ORIGINE, p = profil || ORIGINE;
  const G = GRAVURES[fam === 'autre' ? 'xbox' : fam];
  const nom = (k) => (pad && regle ? gravure(pad, p[k], fam) : G[ORIGINE[k].b]);
  const places = {};
  for (const k of BOUTONS_JEU) places[k] = regle && !p[k] ? '—' : nom(k);
  if (regle && !p.sprint2) { places.sprint2 = nom('sprint'); places.sprint = '—'; }      // un seul bouton à droite : il sprinte
  const par = (ordre) => places[bouton(disposition, 'attaque', ordre)];
  return {
    manette: disposition, places, refaire: (!pad || standard(pad)) && createLibre(p) ? G[CREATE] : '', move: 'Stick gauche', ami: p.rx || !regle ? 'Stick droit' : '',
    pass: par('passe'), shoot: par('tir'), lob: par('centre'), skill: par('profondeur'), call: places.call, sprint: places.sprint2, pause: p.pause || !regle ? nom('pause') : '—',
  };
}

// ---------------- Réglage guidé ----------------
export const ETAPES = [
  { k: 'x', stick: true, texte: 'Poussez le stick gauche vers la droite' },
  { k: 'z', stick: true, texte: 'Poussez le stick gauche vers le bas' },
  { k: 'pass', texte: 'Appuyez sur le bouton du bas', note: 'à droite de la manette : il servira à passer' },
  { k: 'shoot', texte: 'Appuyez sur le bouton de droite', note: 'le voisin du premier' },
  { k: 'lob', texte: 'Appuyez sur le bouton de gauche', note: 'l\'autre voisin' },
  { k: 'skill', texte: 'Appuyez sur le bouton du haut', note: 'le quatrième du groupe' },
  { k: 'call', texte: 'Appuyez sur le petit bouton arrière gauche', note: 'L1 ou LB : changer de joueur, appels' },
  { k: 'sprint', texte: 'Appuyez sur le petit bouton arrière droit', note: 'R1 ou RB : passe appuyée, pressing' },
  { k: 'l2', texte: 'Appuyez à fond sur la gâchette gauche', note: 'L2 ou LT : protéger, défendre de face', libre: true },
  { k: 'sprint2', texte: 'Appuyez à fond sur la gâchette droite', note: 'R2 ou RT : sprint ; sans elle, le petit bouton droit sprinte', libre: true },
  { k: 'pause', texte: 'Appuyez sur le bouton Pause', note: 'le petit bouton de droite', libre: true },
  { k: 'rx', stick: true, texte: 'Poussez le stick droit vers la droite', note: 'gestes techniques, choix du joueur', libre: true },
  { k: 'rz', stick: true, texte: 'Poussez le stick droit vers le bas', libre: true },
];
const CALME = 0.25;        // tout relâché aussi longtemps avant d'écouter l'étape suivante (s)

export class Reglage {
  constructor() { this.profil = {}; this.i = 0; this.repos = null; this.base = null; this.dernier = null; this.calme = 0; this.refus = ''; this.fini = false; }

  get etape() { return ETAPES[this.i]; }

  // À chaque image : renvoie vrai quand l'étape change ou qu'un message est à montrer.
  lire(pad, dt) {
    if (this.fini) return false;
    const axes = pad.axes, tenu = pad.buttons.findIndex((b) => b.pressed || b.value > 0.5);
    if (!this.repos) {
      // Repos : boutons relâchés et axes immobiles. Une gâchette au repos peut valoir -1.
      const bouge = !this.vus || axes.some((v, i) => Math.abs(v - this.vus[i]) > 0.06);
      if (bouge) this.vus = [...axes];
      this.calme = bouge || tenu >= 0 ? 0 : this.calme + dt;
      if (this.calme < CALME) return false;
      // Immobile ne veut pas dire relâché : chaque axe doit être revenu à son repos du début. Une gâchette
      // jamais touchée peut annoncer 0 puis se poser à -1 : son repos est alors relu.
      const d = this.dernier, B = this.base ??= [...axes];
      if (d && this.calme <= 3 && Math.abs(axes[d.a] - d.v) < 0.5) return this.dire('Relâchez tout, puis suivez la consigne');
      if (d && !d.stick) B[d.a] = axes[d.a];
      for (let i = 0; i < axes.length; i++) if (B[i] === 0 && axes[i] < -0.98 && !this.etape.stick && !AXES.some((k) => this.profil[k]?.a === i)) B[i] = axes[i];
      if (this.calme > 3) this.base = [...axes];      // plus rien ne bouge depuis longtemps : c'est bien le repos
      else if (axes.some((v, i) => Math.abs(v - B[i]) > 0.35)) return this.dire('Relâchez tout, puis suivez la consigne');
      this.repos = [...axes];
      return this.dire('');
    }
    const e = this.etape;
    let a = -1;
    for (let i = 0; i < axes.length; i++) if (Math.abs(axes[i] - this.repos[i]) > 0.6 && (a < 0 || Math.abs(axes[i] - this.repos[i]) > Math.abs(axes[a] - this.repos[a]))) a = i;
    let pris = null;
    if (e.stick) {
      if (a < 0) return tenu >= 0 ? this.dire('C\'est un bouton : poussez plutôt le stick') : false;
      if (AXES.some((k) => this.profil[k]?.a === a)) return this.dire('Ce mouvement est déjà pris : poussez dans l\'autre sens demandé');
      pris = { a, s: Math.sign(axes[a] - this.repos[a]) };
    } else if (tenu >= 0) {
      if (BOUTONS.some((k) => this.profil[k]?.b === tenu)) return this.dire('Ce bouton sert déjà : choisissez-en un autre');
      pris = { b: tenu };
    } else if (a >= 0) {
      if (AXES.some((k) => this.profil[k]?.a === a)) return this.dire('C\'est un stick : appuyez sur un bouton');
      // Attendre la fin de course d'une gâchette : sa valeur appuyée doit être franche.
      if (this.course !== undefined && Math.abs(axes[a] - this.course) < 0.02) {
        if (BOUTONS.some((k) => this.profil[k]?.a === a && Math.abs(this.profil[k].v - axes[a]) < 0.3)) return this.dire('Ce bouton sert déjà : choisissez-en un autre');
        pris = { a, r: this.repos[a], v: axes[a] };
      } else { this.course = axes[a]; return false; }
    } else return false;
    this.profil[e.k] = pris;
    this.dernier = pris.a === undefined ? null : { a: pris.a, v: axes[pris.a], stick: !!e.stick };
    this.suivante();
    return true;
  }

  dire(texte) { const neuf = this.refus !== texte; this.refus = texte; return neuf; }

  // Étape facultative laissée de côté.
  passer() { if (this.etape?.libre) this.suivante(); }

  suivante() {
    this.i++; this.repos = null; this.vus = null; this.calme = 0; this.refus = ''; this.course = undefined;
    // Un stick droit à moitié réglé ne sert pas.
    if (this.i >= ETAPES.length) { this.fini = true; if (!this.profil.rx || !this.profil.rz) { delete this.profil.rx; delete this.profil.rz; } }
  }
}

// ---------------- Vibrations ----------------
const SECOUSSES = {           // durée (ms), moteur lourd, moteur léger
  frappe: [70, 0.35, 0.5], poteau: [190, 1, 0.6], tacle: [110, 0.75, 0.4], but: [420, 0.8, 0.9], arret: [130, 0.6, 0.5], essai: [220, 0.7, 0.7],
};
export const VIBRE = { non: 0, faible: 0.45, normal: 1 };

export const peutVibrer = (pad) => typeof pad?.vibrationActuator?.playEffect === 'function' || typeof pad?.hapticActuators?.[0]?.pulse === 'function';

// Jamais bloquant : une manette ou un navigateur sans vibration ne change rien au jeu.
export function vibrer(pad, genre, reglage) {
  const force = VIBRE[reglage] ?? 1, s = SECOUSSES[genre];
  if (!pad || !s || !force) return false;
  try {
    const va = pad.vibrationActuator;
    let r = null;
    if (va && typeof va.playEffect === 'function') r = va.playEffect('dual-rumble', { startDelay: 0, duration: s[0], strongMagnitude: s[1] * force, weakMagnitude: s[2] * force });
    else if (pad.hapticActuators?.[0]?.pulse) r = pad.hapticActuators[0].pulse(Math.max(s[1], s[2]) * force, s[0]);
    else return false;
    r?.catch?.(() => {});
    return true;
  } catch { return false; }
}
