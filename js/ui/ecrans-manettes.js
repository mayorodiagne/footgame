// Écrans des manettes : celles qui sont vues, essai en direct, réglage guidé, appairage, « appuyez pour rejoindre ».
import { ETAPES, Reglage, creerEtatManette, lireManette, nomManette, peutVibrer, standard, vibrer } from '../input/manettes.js';
import { KEYSETS } from '../input/input.js';
import { DISPOSITIONS, FACES } from '../input/dispositions.js';
import { saveSettings } from './storage.js';
import { roles } from './touches.js';

const MORTES = [[0.1, 'Très petite'], [0.16, 'Petite'], [0.22, 'Normale'], [0.3, 'Grande'], [0.4, 'Très grande']].map(([value, n]) => ({ value, label: `${n} (${Math.round(value * 100)} %)` }));
const VIBRATIONS = [{ value: 'non', label: 'Coupées' }, { value: 'faible', label: 'Faibles' }, { value: 'normal', label: 'Normales' }];
export const PAS_LUES = 'Ce navigateur ne sait pas lire les manettes : jouez au clavier, ou ouvrez le jeu dans Chrome, Safari, Firefox ou Edge à jour.';
export const PAS_VUE = 'Appuyez sur un bouton de la manette : certains navigateurs ne la montrent qu\'après un appui.';

const nomCourt = (app, pad) => nomManette(pad) || `Manette ${pad.index + 1}`;
export const regleeOuConnue = (app, pad) => standard(pad) || !!app.settings.manettes.profils[pad.id];

function etat(app, pad) {
  const p = app.settings.manettes.profils[pad.id];
  // Réglage fait avant que L2 et R2 ne servent.
  if (p) return p.l2 || pad.buttons.length < 8 ? 'boutons réglés par vous' : 'boutons réglés par vous, sans L2 : refaites le réglage guidé pour marquer et protéger avec L2';
  return standard(pad) ? 'reconnue' : 'non reconnue : réglez ses boutons';
}

export function manettesMenu(app, back, keep = false) {
  const M = app.settings.manettes, save = () => saveSettings(app.settings), pads = app.input.connectedPads();
  const self = (k) => manettesMenu(app, back, k);
  const items = [];
  for (const pad of pads) {
    const n = pads.length > 1 ? ` ${pad.index + 1}` : '';
    items.push({ label: `Essayer la manette${n}`, hint: nomCourt(app, pad), onSelect: () => essaiMenu(app, pad.index, self) });
    items.push({ label: `Régler les boutons${n}`, hint: 'Guidé, une minute', onSelect: () => reglageMenu(app, pad.index, self) });
    if (M.profils[pad.id]) items.push({ label: `Revenir aux réglages d'origine${n}`, onSelect: () => { delete M.profils[pad.id]; save(); self(true); } });
  }
  const mort = MORTES.some((o) => o.value === M.mort) ? MORTES : [...MORTES, { value: M.mort, label: `${Math.round(M.mort * 100)} %` }];
  items.push({ type: 'choice', label: 'Disposition des boutons', options: DISPOSITIONS, value: M.disposition, onChange: (v) => { M.disposition = v; save(); } });
  items.push({ type: 'choice', label: 'Zone morte des sticks', options: mort, value: M.mort, onChange: (v) => { M.mort = v; save(); } });
  items.push({
    type: 'choice', label: 'Vibrations', options: VIBRATIONS, value: M.vibre,
    onChange: (v) => { M.vibre = v; save(); for (const pad of app.input.connectedPads()) vibrer(pad, 'essai', v); },
  });
  items.push({ label: 'Appairer une manette Bluetooth', hint: 'Marche à suivre sur Mac', onSelect: () => appairageMenu(app, self) });
  items.push({ label: 'Retour', primary: true, onSelect: back });
  const muettes = pads.length && !pads.some(peutVibrer);
  app.menus.show({
    title: 'Manettes',
    html: pads.length
      ? `<ul class="manettes">${pads.map((p) => `<li><b>${app.input.nomPad(p.index, p)}</b><span>${etat(app, p)}</span></li>`).join('')}</ul>${muettes ? '<p class="tips">Ce navigateur ne propose pas les vibrations pour cette manette. Le jeu marche sans.</p>' : ''}`
      : `<p class="attente">${navigator.getGamepads ? PAS_VUE : PAS_LUES}</p>`,
    items, onBack: back, className: 'manettes', padChange: () => self(true),
  }, keep);
}

// Marche à suivre (Apple : support.apple.com/fr-fr/111100 et 111101).
export function appairageMenu(app, back) {
  app.menus.show({
    title: 'Appairer une manette',
    subtitle: 'Sur Mac, en Bluetooth',
    html: `<ol class="etapes">
      <li>Mettez la manette en appairage :
        <ul><li><b>DualSense</b> : tenez <kbd>PS</kbd> et <kbd>Create</kbd> jusqu'à ce que la lumière clignote.</li>
        <li><b>DualShock 4</b> : tenez <kbd>PS</kbd> et <kbd>Share</kbd> jusqu'à ce que la barre clignote.</li>
        <li><b>Xbox</b> : allumez-la avec le bouton <kbd>Xbox</kbd>, puis tenez le bouton d'appairage quelques secondes.</li></ul></li>
      <li>Ouvrez <b>Réglages Système &gt; Bluetooth</b>, puis connectez la manette dans la liste.</li>
      <li>Revenez au jeu et appuyez sur un bouton de la manette : son nom s'affiche.</li></ol>
      <p class="tips">Autre marque : appairez-la selon sa notice. Si ses boutons ne répondent pas comme prévu, « Régler les boutons » les apprend un par un.</p>`,
    items: [{ label: 'Retour', primary: true, onSelect: () => back(true) }],
    onBack: () => back(true), className: 'manettes', padChange: () => {},
  });
}

const PLACES = [...FACES, 'call', 'sprint', 'l2', 'sprint2', 'pause'];

// Essai en direct : tout s'allume, rien ne navigue. On sort en tenant le bouton Tir, ou avec Échap.
export function essaiMenu(app, index, back) {
  const vu = creerEtatManette();
  let tenu = 0, parti = false;
  const sortir = () => { if (!parti) { parti = true; app.input.clear(); back(true); } };
  const L = app.input.libelles(`pad${index}`), R = roles(L), nom = (k) => (k === 'pause' ? L.pause : L.places[k]);
  app.menus.show({
    title: 'Essai de la manette',
    subtitle: app.input.nomPad(index),
    html: `<div class="essai"><div class="sticks"><div class="rond" data-s="g"><i></i></div><small>Stick gauche</small><div class="rond" data-s="d"><i></i></div><small>Stick droit</small></div>
      <div class="boutons">${PLACES.map((k) => `<div data-k="${k}"><kbd>${nom(k)}</kbd><span>${R[k][0]}</span><small>${R[k][1]}</small></div>`).join('')}</div></div>
      <p class="tips">Stick lâché : le point doit rester au centre. Sinon, agrandissez la zone morte. Sous chaque bouton : ce qu'il fait en attaque, puis en défense. Pour sortir : tenez <kbd>${L.places.shoot}</kbd> une seconde, ou Échap.</p>`,
    items: [{ label: 'Retour', primary: true, onSelect: sortir }],
    onBack: sortir, className: 'manettes essaye', padChange: () => { if (!app.input.connectedPads().some((p) => p.index === index)) sortir(); },
    capte: (e) => e.type === 'nav' || e.type === 'appui',
    tick(dt) {
      const pad = app.input.connectedPads().find((p) => p.index === index);
      if (!pad) return;
      lireManette(pad, app.input.profil(pad), app.input.reglages.mort, vu);
      for (const k of PLACES) app.menus.root.querySelector(`[data-k=${k}]`).classList.toggle('on', vu[k]);
      for (const [s, x, z] of [['g', vu.x, vu.z], ['d', vu.rx, vu.rz]]) app.menus.root.querySelector(`[data-s=${s}] i`).style.transform = `translate(${(x * 34).toFixed(1)}px, ${(z * 34).toFixed(1)}px)`;
      tenu = vu.shoot ? tenu + dt : 0;
      if (tenu > 1) sortir();
    },
  });
}

export function reglageMenu(app, index, back) {
  const pad0 = app.input.connectedPads().find((p) => p.index === index);
  if (!pad0) { back(true); return; }
  const g = new Reglage(), id = pad0.id;
  const fin = () => { app.input.clear(); back(true); };
  const montre = () => {
    const e = g.etape, s = app.menus.root.querySelector('.guide');
    if (!s) return;
    s.innerHTML = `<small>Étape ${g.i + 1} sur ${ETAPES.length}</small><b>${e.texte}</b><span>${g.refus || e.note || ''}</span>`;
    s.classList.toggle('refus', !!g.refus);
    const passer = app.menus.rows.find((r) => r.item.id === 'passer');
    if (passer) passer.el.classList.toggle('inactif', !e.libre);
  };
  app.menus.show({
    title: 'Réglage des boutons',
    subtitle: app.input.nomPad(index),
    html: '<div class="guide" role="status"></div>',
    items: [
      { id: 'passer', label: 'Passer cette étape', hint: 'Touche Entrée', onSelect: () => { g.passer(); if (g.fini) garder(); else montre(); } },
      { label: 'Abandonner', hint: 'Échap', onSelect: fin },
    ],
    onBack: fin, className: 'manettes regle', padChange: () => { if (!app.input.connectedPads().some((p) => p.index === index)) fin(); },
    capte: (e) => e.type === 'nav' || e.type === 'appui',
    tick(dt) {
      const pad = app.input.connectedPads().find((p) => p.index === index);
      if (!pad || !g.lire(pad, dt)) return;
      if (g.fini) garder(); else montre();
    },
  });
  montre();
  function garder() {
    app.settings.manettes.profils[id] = g.profil;
    saveSettings(app.settings);
    app.avis('Boutons enregistrés pour ce modèle de manette');
    fin();
  }
}

// À deux : chacun prend sa commande en appuyant dessus.
export function rejoindreMenu(app, fini, back) {
  const pris = [];
  const nom = (src) => (src === 'kb1' ? 'Clavier : ZQSD' : src === 'kb2' ? 'Clavier : flèches' : app.input.nomPad(+src.slice(3)));
  const montre = () => {
    app.menus.root.querySelectorAll('.places > div').forEach((d, i) => {
      d.classList.toggle('pris', !!pris[i]);
      d.querySelector('span').textContent = pris[i] ? nom(pris[i]) : i === pris.length ? 'Appuyez sur un bouton…' : 'Ensuite…';
    });
  };
  const prend = (src) => {
    if (pris.includes(src) || pris.length > 1) return;
    pris.push(src); app.audio.uiSelect(); montre();
    if (pris.length === 2) { app.input.clear(); fini([...pris]); }
  };
  app.menus.show({
    title: 'Qui joue avec quoi ?',
    subtitle: 'Joueur 1 d\'abord : un bouton de sa manette, ou une de ses touches au clavier',
    html: `<div class="places"><div><b>Joueur 1</b><span></span></div><div><b>Joueur 2</b><span></span></div></div>
      <p class="tips">Au clavier : <kbd>F</kbd> pour ZQSD, <kbd>K</kbd> pour les flèches. Manette absente : ${PAS_VUE.charAt(0).toLowerCase()}${PAS_VUE.slice(1)}</p>`,
    items: [{ label: 'Retour', hint: 'Échap', onSelect: back }],
    onBack: back, className: 'manettes rejoindre',
    // Une manette qui s'éteint rend sa place.
    padChange: (connected, index) => { const i = pris.indexOf(`pad${index}`); if (!connected && i >= 0) { pris.splice(i, 1); montre(); } },
    capte(e) {
      if (e.repete) return false;
      if (e.type === 'appui') { prend(`pad${e.index}`); return true; }
      if (e.type === 'nav') return true;
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Tab') return false;
      const k = KEYSETS.findIndex((set) => Object.values(set).includes(e.code));
      if (k >= 0) prend(k ? 'kb2' : 'kb1');
      return true;
    },
  });
  montre();
}
