// Clavier (par position physique, event.code), manettes (Gamepad API) et tactile.
// Produit pour chaque joueur un état abstrait lu par la simulation.
import { StickClavier, inclinaison } from './stick.js';
import { BOUTONS_JEU, Traducteur } from './dispositions.js';
import { ACTIONS, CREATE, ORIGINE, createLibre, creerEtatManette, lireManette, libelles, nomManette, vibrer } from './manettes.js';

export const KEYSETS = [
  {
    up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD',
    pass: 'KeyF', shoot: 'KeyG', lob: 'KeyH', skill: 'KeyR', call: 'KeyE', sprint: 'ShiftLeft',
  },
  {
    up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
    pass: 'KeyK', shoot: 'KeyL', lob: 'Semicolon', skill: 'KeyO', call: 'KeyI', sprint: 'ShiftRight',
  },
];

// Libellés tels qu'ils apparaissent sur un clavier français.
export const KEY_LABELS = [
  { refaire: 'Retour arrière', move: 'Z Q S D', up: 'Z', down: 'S', left: 'Q', right: 'D', pass: 'F', shoot: 'G', lob: 'H', skill: 'R', call: 'E', sprint: 'Maj gauche' },
  { refaire: 'Retour arrière', move: 'Flèches', up: '↑', down: '↓', left: '←', right: '→', pass: 'K', shoot: 'L', lob: 'M', skill: 'O', call: 'I', sprint: 'Maj droite' },
];
export const TOUCH_LABELS = { move: 'Stick', pass: 'Passe', shoot: 'Tir', lob: 'Centre', skill: 'Geste', call: 'Appel', sprint: 'Sprint' };

const GAME_KEYS = new Set();
for (const set of KEYSETS) for (const k of Object.values(set)) GAME_KEYS.add(k);
['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].forEach((k) => GAME_KEYS.add(k));

// Ce que lit la simulation. Clavier et tactile : les six touches. Manette : `manette` et des ordres précis (dispositions.js).
const REPOS = {
  x: 0, z: 0, pass: false, shoot: false, lob: false, skill: false, call: false, sprint: false, rx: 0, rz: 0,
  manette: false, profondeur: false, appuye: false, special: false, contenir: false, jockey: false, proteger: false, presser: 0,
  tacle: false, glisse: false, changer: false, appel: '', gx: 0, gz: 0, cx: 0, cz: 0, ex: 0, ez: 0, remplacer: false, ok: false,      // répondre à un changement proposé : L1, ou OK sur une télécommande
};
const LACHEES = { pass: false, shoot: false, lob: false, skill: false, call: false, sprint: false };
export const emptyState = () => ({ ...REPOS, clavier: { ...LACHEES } });
const FRONTS = [...BOUTONS_JEU, 'pause'];
const MARGE_NAV = 0.6;          // stick franchement poussé : navigation dans les menus

// Ce qui s'est passé entre deux lectures : un appui plus court qu'un pas compte ; relâché puis repressé, la lecture montre
// d'abord le relâchement, et la suivante l'appui. Deux appuis dans une même image longue se jouent l'un après l'autre.
// Quand le jeu ne lit plus (ralenti, pause), un seul est gardé.
const LECTURE = 300;            // au-delà, le jeu ne lit plus (ms)
class Memoire {
  constructor() { this.attente = new Map(); this.bas = new Set(); this.lus = new Set(); this.vus = new Set(); this.lues = new Set(); this.lu = 0; }
  presser(k) {
    if (this.bas.has(k)) return;
    this.bas.add(k);
    this.attente.set(k, Math.min((this.attente.get(k) || 0) + 1, performance.now() - this.lu < LECTURE ? 2 : 1));
  }
  lever(k) { this.bas.delete(k); }
  lire(k, tenu) {
    this.lues.add(k);
    const n = this.attente.get(k);
    if (n ? this.lus.has(k) : !tenu) return false;
    this.vus.add(k);
    return true;
  }
  fin() {
    // Une touche que personne ne lit n'attend pas : elle partirait plus tard, sans être voulue.
    for (const [k, n] of this.attente) if (this.vus.has(k) && n > 0) this.attente.set(k, n - 1); else if (!this.lues.has(k)) this.attente.delete(k);
    this.lues.clear();
    [this.lus, this.vus] = [this.vus, this.lus]; this.vus.clear(); this.lu = performance.now();
  }
  clear() { this.attente.clear(); this.bas.clear(); this.lus.clear(); this.vus.clear(); this.lues.clear(); }
}

export class InputManager {
  constructor() {
    this.down = new Set();
    this.memoire = new Memoire();
    this.states = [emptyState(), emptyState()];
    this.sticks = [new StickClavier(), new StickClavier()];
    this.croix = { x: 0, z: 0 };   // touches de direction et croix de la manette, avant le stick virtuel
    this.sources = ['all', 'kb2'];  // 'all' (1 joueur), 'kb1', 'kb2', 'pad0'…'pad3'
    this.pads = [];
    this.etats = new Map();        // index de la manette → ce qu'elle dit, fronts, touches à relâcher
    this.reglages = { mort: 0.22, vibre: 'normal', disposition: 'fc', profils: {} };
    this.contexte = () => 'attaque';      // moment du jeu pour ce joueur (main.js)
    this.telecommande = false;     // on joue avec la télécommande de la télé
    this.dernier = 'kb1';          // dernière commande utilisée : l'aide montre ses touches
    this.touch = { x: 0, z: 0, pass: false, shoot: false, lob: false, skill: false, call: false, sprint: false, memoire: new Memoire() };
    this.onKey = null;             // (code, event) pour les menus
    this.onNav = null;             // navigation manette : 'up','down','left','right','ok','back','start'
    this.onBlur = null;
    this.onPadChange = null;
    this.onRefaire = null;         // Create, View ou − : recommencer l'atelier
    this.onAppui = null;           // un bouton quelconque d'une manette : (index)

    window.addEventListener('keydown', (e) => this.keyDown(e));
    window.addEventListener('keyup', (e) => this.keyUp(e));
    window.addEventListener('blur', () => this.lostFocus());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.lostFocus(); });
    window.addEventListener('gamepadconnected', () => this.recenser());
    window.addEventListener('gamepaddisconnected', () => this.recenser());
    // Entre deux images aussi : un appui très bref ne se perd pas quand l'affichage ralentit.
    setInterval(() => { if (this.pads.length) this.poll(); }, 8);
  }

  keyDown(e) {
    const code = e.code;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (GAME_KEYS.has(code)) e.preventDefault();
    if (!e.repeat) {
      this.down.add(code);
      this.memoire.presser(code);
      const k = KEYSETS.findIndex((set) => Object.values(set).includes(code));
      if (k >= 0) this.dernier = k ? 'kb2' : 'kb1';
      // La touche OK d'une télécommande, que tele.js traduit en KeyK (un vrai clavier écrit « k »).
      if (code === 'KeyK') this.telecommande = e.key === code;
    }
    if (this.onKey) this.onKey(code, e);
  }

  keyUp(e) {
    this.down.delete(e.code);
    this.memoire.lever(e.code);
    if (GAME_KEYS.has(e.code)) e.preventDefault();
  }

  clear() {
    this.down.clear();
    this.memoire.clear();
    // Un bouton encore tenu ne compte pas : il faudra le relâcher puis le presser.
    // De même pour la direction : le stick poussé en pleine course ne se promène pas dans la pause. Croix et stick à part : un stick usé, qui dérive, laisse la croix répondre.
    for (const e of this.etats.values()) { e.memoire.clear(); e.trad.raz(); e.muetCroix = !!e.croix; e.muetStick = !!e.stick; for (const a of FRONTS) if (e.brut[a]) e.muet.add(a); }
    for (const s of this.sticks) s.raz();
    const t = this.touch;
    t.x = 0; t.z = 0; t.pass = t.shoot = t.lob = t.skill = t.call = t.sprint = false; t.memoire.clear();
  }

  lostFocus() {
    this.clear();
    if (this.onBlur) this.onBlur();
  }

  connectedPads() {
    const list = navigator.getGamepads ? navigator.getGamepads() : [];
    const out = [];
    for (let i = 0; i < list.length; i++) if (list[i] && list[i].connected) out.push(list[i]);
    return out;
  }

  profil(pad) { return this.reglages.profils[pad.id] || ORIGINE; }

  // Manettes apparues ou parties : par l'événement du navigateur, ou vues à la lecture (Bluetooth qui s'endort).
  recenser() {
    this.pads = this.connectedPads();
    for (const [index, e] of this.etats) {
      const pad = this.pads.find((p) => p.index === index);
      if (pad && pad.id === e.id) continue;
      this.etats.delete(index);
      const servait = this.dernier === `pad${index}`;
      if (servait) this.dernier = 'kb1';
      this.onPadChange && this.onPadChange(false, index, e.pad, servait);
    }
    for (const pad of this.pads) {
      if (this.etats.has(pad.index)) continue;
      this.etats.set(pad.index, { id: pad.id, pad, brut: creerEtatManette(), memoire: new Memoire(), muet: new Set(), avant: {}, muetCroix: true, muetStick: true, trad: new Traducteur(), dir: '', navAt: 0, tenu: false });
      this.onPadChange && this.onPadChange(true, pad.index, pad);
    }
  }

  // À chaque image et entre deux images : mémorise les fronts des boutons et navigue dans les menus.
  poll() {
    this.recenser();
    const t = performance.now();
    for (const pad of this.pads) {
      const e = this.etats.get(pad.index);
      if (!e) continue;
      e.pad = pad;
      const o = lireManette(pad, this.profil(pad), this.reglages.mort, e.brut), avant = e.avant;
      if (o.actif) this.dernier = `pad${pad.index}`;
      // La croix sert à naviguer : elle ne compte pas comme « appuyer sur un bouton ».
      const P = this.profil(pad), croix = [P.haut, P.bas, P.gauche, P.droite].map((c) => c?.b);
      const tenu = pad.buttons.some((b, i) => (b.pressed || b.value > 0.5) && !croix.includes(i)), presse = tenu && !e.tenu;
      e.tenu = tenu;
      if (presse && this.onAppui && this.onAppui(pad.index, FRONTS.some((a) => o[a]))) { for (const a of FRONTS) if (o[a]) e.muet.add(a); }
      const front = {};
      for (const a of FRONTS) {
        if (!o[a]) e.muet.delete(a);
        const oui = o[a] && !e.muet.has(a);
        front[a] = oui && !avant[a];
        if (avant[a] && !oui) e.memoire.lever(a);
        avant[a] = oui;
        if (front[a]) e.memoire.presser(a);
      }
      e.croix = o.haut ? 'up' : o.bas ? 'down' : o.gauche ? 'left' : o.droite ? 'right' : '';
      e.stick = o.z < -MARGE_NAV ? 'up' : o.z > MARGE_NAV ? 'down' : o.x < -MARGE_NAV ? 'left' : o.x > MARGE_NAV ? 'right' : '';
      if (!e.croix) e.muetCroix = false;
      if (!e.stick) e.muetStick = false;
      const dir = (!e.muetCroix && e.croix) || (!e.muetStick && e.stick) || '';
      if (dir && (dir !== e.dir || t >= e.navAt)) {
        e.navAt = t + (dir !== e.dir ? 400 : 160);
        this.onNav && this.onNav(dir, pad.index);
      }
      e.dir = dir;
      const refaire = pad.mapping === 'standard' && !!pad.buttons[CREATE]?.pressed && createLibre(P);
      if (refaire && !e.refaire) this.onRefaire && this.onRefaire();
      e.refaire = refaire;
      if (front.pause) this.onNav && this.onNav('start', pad.index);
      if (front.pass) this.onNav && this.onNav('ok', pad.index);
      if (front.shoot) this.onNav && this.onNav('back', pad.index);
    }
  }

  // Touches d'un joueur, telles qu'elles sont gravées. 'all' : la commande qu'il vient d'utiliser.
  /** Ce qu'il faut tenir pour accepter un changement ; `tire` : ce joueur a le ballon à jouer. '' : rien, avec cette commande-là. */
  toucheChangement(src, tire) {
    if (this.telecommande && (src === 'kb2' || (src === 'all' && this.dernier === 'kb2'))) return tire ? '' : 'OK';
    return this.libelles(src).call;
  }

  libelles(src) {
    if (src === 'all') src = this.dernier;
    if (src === 'tactile') return TOUCH_LABELS;
    if (src.startsWith('pad')) { const pad = this.pads.find((p) => p.index === +src.slice(3)); return libelles(pad, pad && this.profil(pad), this.reglages.disposition); }
    return KEY_LABELS[src === 'kb2' ? 1 : 0];
  }

  // Dans une liste « Manette 1 : DualSense », dans une phrase « DualSense (manette 1) ».
  nomPad(index, pad = this.pads.find((p) => p.index === index), phrase = false) {
    const nom = pad ? nomManette(pad) : '';
    if (phrase && nom) return `${nom} (manette ${index + 1})`;
    return `Manette ${index + 1}${nom ? ` : ${nom}` : ''}`;
  }

  // La manette du joueur vibre, si c'est bien avec elle qu'il joue.
  vibrer(siege, genre) {
    const src = this.sources[siege] === 'all' ? this.dernier : this.sources[siege] || '';
    return src.startsWith('pad') && vibrer(this.pads.find((p) => p.index === +src.slice(3)), genre, this.reglages.vibre);
  }

  key(code) { return this.memoire.lire(code, this.down.has(code)); }

  addKeyboard(out, set) {
    const c = this.croix;
    if (this.key(set.left)) c.x -= 1;
    if (this.key(set.right)) c.x += 1;
    if (this.key(set.up)) c.z -= 1;
    if (this.key(set.down)) c.z += 1;
    for (const a of ACTIONS) if (this.key(set[a])) out[a] = out.clavier[a] = true;
    if (this.down.has(set.sprint)) out.sprint = out.clavier.sprint = true;
    if (this.telecommande && set.pass === 'KeyK' && this.down.has('KeyK')) out.ok = true;
  }

  addPad(out, pad, siege) {
    const e = pad && this.etats.get(pad.index);
    if (!e) return;
    const o = e.brut, c = this.croix;
    if (o.gauche) c.x -= 1;
    if (o.droite) c.x += 1;
    if (o.haut) c.z -= 1;
    if (o.bas) c.z += 1;
    out.x += o.x; out.z += o.z;
    const b = {};
    for (const a of BOUTONS_JEU) b[a] = e.memoire.lire(a, o[a] && !e.muet.has(a));
    e.memoire.fin();
    out.manette = true;      // ses ordres sont déjà traduits ; ceux du clavier et du tactile restent à part, dans out.clavier
    e.trad.traduire(b, o, this.contexte(siege), this.reglages.disposition, out);
  }

  // Lit l'état des deux joueurs pour un pas de simulation.
  read(nSeats) {
    for (let s = 0; s < 2; s++) {
      const out = this.states[s];
      Object.assign(out, REPOS);
      Object.assign(out.clavier, LACHEES);
      if (s >= nSeats) continue;
      this.croix.x = 0; this.croix.z = 0;
      const src = this.sources[s];
      if (src === 'all') {
        this.addKeyboard(out, KEYSETS[0]);
        this.addKeyboard(out, KEYSETS[1]);
        for (const pad of this.pads) this.addPad(out, pad, s);
        const t = this.touch;
        const k = inclinaison(t.x, t.z);
        out.x += t.x * k; out.z += t.z * k;
        for (const a of ACTIONS) if (t.memoire.lire(a, t[a])) out[a] = out.clavier[a] = true;
        if (t.sprint) out.sprint = out.clavier.sprint = true;
        t.memoire.fin();
      } else if (src === 'kb1') this.addKeyboard(out, KEYSETS[0]);
      else if (src === 'kb2') this.addKeyboard(out, KEYSETS[1]);
      else this.addPad(out, this.pads.find((p) => p.index === +src.slice(3)), s);
      const stick = this.sticks[s];
      stick.lire(Math.sign(this.croix.x), Math.sign(this.croix.z));
      out.x += stick.x; out.z += stick.z;
      const l = Math.hypot(out.x, out.z);
      if (l > 1) { out.x /= l; out.z /= l; }
    }
    this.memoire.fin();
    return this.states;
  }

  // Les boutons tactiles disent ce qu'ils font maintenant : attaque, défense, gardien ballon en main.
  nommerTactile(root, noms) {
    if (this.nomsTactiles === noms) return;
    this.nomsTactiles = noms;
    for (const b of root.querySelectorAll('.pads button')) {
      const [nom, petit] = noms[b.dataset.a] || [''];
      b.classList.toggle('inactif', !nom);
      b.innerHTML = nom + (petit ? `<small>${petit}</small>` : '');
    }
  }

  // Commandes tactiles (mode 1 joueur).
  buildTouch(root, onPause, onRefaire) {
    root.innerHTML = `
      <div class="stick"><div class="knob"></div></div>
      <div class="pads">
        <button data-a="call">Appel</button>
        <button data-a="skill">Geste</button>
        <button data-a="lob">Centre<small>pressing</small></button>
        <button data-a="shoot">Tir<small>tacle</small></button>
        <button data-a="pass">Passe<small>changer</small></button>
        <button data-a="sprint">Sprint</button>
      </div>
      <button class="pausebtn" aria-label="Pause">❚❚</button>
      <button class="refairebtn">Recommencer</button>`;
    const stick = root.querySelector('.stick'), knob = root.querySelector('.knob');
    let id = null;
    const move = (e) => {
      const r = stick.getBoundingClientRect();
      let x = (e.clientX - r.left - r.width / 2) / (r.width * 0.38), y = (e.clientY - r.top - r.height / 2) / (r.height * 0.38);
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      knob.style.transform = `translate(${x * r.width * 0.32}px, ${y * r.height * 0.32}px)`;
      this.touch.x = x; this.touch.z = y; this.dernier = 'tactile';
    };
    const end = () => { id = null; knob.style.transform = ''; this.touch.x = 0; this.touch.z = 0; };
    stick.addEventListener('pointerdown', (e) => { id = e.pointerId; stick.setPointerCapture(id); move(e); e.preventDefault(); });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
    for (const b of root.querySelectorAll('.pads button')) {
      const a = b.dataset.a;
      const on = (e) => { e.preventDefault(); this.touch[a] = true; this.touch.memoire.presser(a); this.dernier = 'tactile'; b.classList.add('on'); };
      const off = (e) => { e.preventDefault(); if (this.touch[a]) this.touch.memoire.lever(a); this.touch[a] = false; b.classList.remove('on'); };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off);
      b.addEventListener('pointercancel', off);
      b.addEventListener('pointerleave', off);
    }
    root.querySelector('.pausebtn').addEventListener('click', onPause);
    root.querySelector('.refairebtn').addEventListener('click', onRefaire);
  }
}
