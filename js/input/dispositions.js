// Dispositions de manette : ce que fait chaque bouton selon le moment. Les boutons sont désignés par leur place
// (voir ORIGINE dans manettes.js) : pass en bas, shoot à droite, lob à gauche, skill en haut, call = L1, sprint = R1, sprint2 = R2, l2 = L2.
// Un bouton garde le sens qu'il avait quand on l'a pressé, même si le ballon change de camp entre-temps ; seule la passe tenue devient marquage.
import { DT } from '../sim/constants.js';

export const DISPOSITIONS = [{ value: 'fc', label: 'Type EA FC' }, { value: 'efootball', label: 'Type eFootball' }];
export const FACES = ['pass', 'shoot', 'lob', 'skill'];
export const BOUTONS_JEU = [...FACES, 'call', 'sprint', 'sprint2', 'l2'];

const TABLES = {
  fc: {
    attaque: { pass: 'passe', shoot: 'tir', lob: 'centre', skill: 'profondeur' },
    defense: { pass: 'marquer', shoot: 'tacle', lob: 'glisse', skill: 'gardien' },
    danger: { pass: 'passe', shoot: 'tir', lob: 'centre', skill: 'gardien' },
    gardien: { pass: 'passe', shoot: 'tir', lob: 'tir', skill: 'poser' },
  },
  efootball: {
    attaque: { pass: 'passe', shoot: 'centre', lob: 'tir', skill: 'profondeur' },
    defense: { pass: 'marquer', shoot: 'glisse', lob: 'tacle', skill: 'gardien' },
    danger: { pass: 'passe', shoot: 'centre', lob: 'tir', skill: 'gardien' },
    gardien: { pass: 'passe', shoot: 'tir', lob: 'tir', skill: 'poser' },
  },
};
export const table = (dispo, moment) => (TABLES[dispo] || TABLES.fc)[moment === 'arret' ? 'attaque' : moment];
// Bouton qui fait `ordre` à ce moment-là.
export const bouton = (dispo, moment, ordre) => FACES.find((k) => table(dispo, moment)[k] === ordre);

const BREF = 0.3;          // L1 et R1 : plus court, c'est un ordre ; plus long ou avec un autre bouton, un modificateur (s)
const DEUX = 0.45;         // second appui de R1 : un deuxième partenaire vient aussi (s)
const POUSSE = 0.6, LACHE = 0.3;      // stick droit : coup donné, stick revenu

export class Traducteur {
  constructor() { this.t = 0; this.sens = {}; this.avant = {}; this.debut = { call: -9, sprint: -9 }; this.pris = { call: true, sprint: true }; this.viens = -9; this.coup = false; }

  // `b` : boutons tenus ; `s` : sticks ; `moment` : voir situation() dans touches.js ; ajoute les ordres à `out`.
  traduire(b, s, moment, dispo, out) {
    this.t += DT;
    const T = table(dispo, moment || 'attaque'), defense = moment === 'defense', balle = moment === 'attaque' || moment === 'danger' || moment === 'gardien';
    const front = (k) => b[k] && !this.avant[k], fin = (k) => !b[k] && this.avant[k];
    for (const k of ['call', 'sprint']) if (front(k)) { this.debut[k] = this.t; this.pris[k] = !balle; }

    for (const k of FACES) {
      if (front(k)) this.sens[k] = T[k];
      else if (!b[k]) { this.sens[k] = ''; continue; }
      const neuf = front(k);
      switch (this.sens[k]) {
        case 'passe':
          // Ballon perdu, bouton encore tenu : il marque, comme la touche du clavier. Le jeu ne doit pas le croire relâché.
          out.pass = true; if (defense) out.contenir = true; else this.modifier(b, out, moment);
          break;
        case 'tir': out.shoot = true; this.modifier(b, out, moment); break;
        case 'centre': out.lob = true; break;
        case 'profondeur':
          // Avec L1, elle passe par-dessus : le choix se fait à l'appui.
          if (neuf && b.call) { this.sens[k] = 'lobee'; this.pris.call = true; out.lob = true; } else out.pass = true;
          out.profondeur = true; break;
        case 'lobee': out.lob = true; out.profondeur = true; break;
        case 'marquer': out.contenir = true; break;
        case 'tacle': if (neuf) out.tacle = true; break;
        case 'glisse': if (neuf) out.glisse = true; break;
        case 'gardien': case 'poser': out.skill = true; break;
        default:
      }
    }

    // L1 et R1 : un appui bref donne un ordre, dès qu'on relâche.
    if (balle) {
      if (fin('call') && !this.pris.call && this.t - this.debut.call < BREF) out.appel = 'espace';
      if (fin('sprint') && !this.pris.sprint && this.t - this.debut.sprint < BREF) {
        out.appel = this.t - this.viens < DEUX ? 'vient2' : 'vient';
        this.viens = out.appel === 'vient' ? this.t : -9;
      }
    } else if (defense) {
      if (front('call')) out.changer = true;
      if (b.sprint) out.presser = dispo === 'efootball' ? 2 : 1;      // toute l'équipe, ou un partenaire
    }
    if (b.call) out.remplacer = true;      // ballon arrêté, L1 ne sert à rien d'autre : tenu, il dit oui à un changement proposé (sim/banc.js)
    if (b.sprint2) out.sprint = true;
    if (b.l2) { if (defense) out.jockey = true; else if (moment === 'attaque') out.proteger = true; }

    // Stick droit : avec L1 ou R1 il dirige un partenaire ; seul, geste technique, ou choix du joueur en défense.
    const l = Math.hypot(s.rx, s.rz);
    if (moment === 'arret' && l > 0.25) { out.ex = s.rx; out.ez = s.rz; }      // coup de pied arrêté : il déplace le tireur (elan.js)
    if (balle && (b.call || b.sprint)) {
      if (l > 0.25) { out.rx = s.rx; out.rz = s.rz; this.pris.call = this.pris.sprint = true; this.coup = true; }
    } else if (l > POUSSE && !this.coup) {
      this.coup = true;
      if (defense) { out.cx = s.rx / l; out.cz = s.rz / l; } else if (moment === 'attaque') { out.gx = s.rx / l; out.gz = s.rz / l; }
    } else if (l < LACHE) this.coup = false;

    for (const k of BOUTONS_JEU) this.avant[k] = !!b[k];
  }

  // Pendant une passe ou un tir : R1 appuyée ou enroulée, L1 une-deux ou piqué. À la main du gardien, R1 l'appuie.
  modifier(b, out, moment) {
    if (moment === 'arret') return;
    if (b.sprint) { out.appuye = true; this.pris.sprint = true; }
    if (b.call) { out.special = true; this.pris.call = true; }
  }

  raz() { this.sens = {}; this.pris.call = this.pris.sprint = true; this.coup = true; this.avant = {}; }
}
