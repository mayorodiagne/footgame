// Contenu des écrans : menu principal, réglages, commandes, options, bilan, pause, fin.
import { DIFFICULTY_NAMES } from '../sim/constants.js';
import { MODE_NAMES, saveSettings } from './storage.js';
import { AIDES, conseils, tableau } from './touches.js';
import { PAS_VUE, manettesMenu, rejoindreMenu } from './ecrans-manettes.js';
import { PASSES, GARDIENS } from '../sim/control.js';
import { PASSES_NOMS, entrainementMenu, pauseAtelier } from './entrainement.js';
import { equipesMenu } from './ecran-equipes.js';
import { CHOIX, ligneChangements } from './changements.js';
import { garde, titreReprise } from './reprise.js';
import { TOUCHE, lignePleinEcran, possible } from './plein-ecran.js';

const DURATIONS = [4, 6, 10].map((v) => ({ value: v, label: `${v} minutes` }));
const DIFFS = DIFFICULTY_NAMES.map((label, value) => ({ value, label }));

const choice = (label, obj, key, options, onChange) => ({
  type: 'choice', label, options, value: obj[key],
  onChange: (v) => { obj[key] = v; onChange && onChange(v); },
});

// Les parties : le nom au menu, l'aide, et le titre des écrans qui suivent.
const MODES = {
  solo: ['1 joueur', 'Contre l\'ordinateur', '1 joueur'], duel: ['2 joueurs : face à face', 'Chacun son équipe', 'Face à face'],
  coop: ['2 joueurs : en équipe', 'Ensemble contre l\'ordinateur', 'En équipe'], shootout: ['Tirs au but', 'La séance, à 1 ou 2', 'Tirs au but'],
};

// `mode` : celui d'où l'on revient, pour retrouver sa ligne.
export function mainMenu(app, mode = '') {
  app.rebuildControls = null;          // au prochain choix, chacun reprend une commande libre
  const g = garde();
  app.menus.show({
    className: 'main', focus: MODES[mode]?.[0],
    title: 'Foot<em>game</em>',
    subtitle: `${app.equipes[0].nom} – ${app.equipes[1].nom} : le grand soir`,
    items: [
      ...(g ? [{ id: titreReprise(g), label: titreReprise(g).replace(/ ([-:\d])/g, '\u00a0$1').replace('- ', '-\u00a0'), primary: true, onSelect: () => app.reprendreMatch() }] : []),
      ...Object.entries(MODES).map(([cle, [label, hint]], i) => ({ label, hint, primary: !i && !g, onSelect: () => equipesMenu(app, cle) })),
      { label: 'Entraînement', hint: 'Six ateliers courts', onSelect: () => entrainementMenu(app, () => mainMenu(app)) },
      { label: 'Commandes', onSelect: () => commandsMenu(app, () => mainMenu(app)) },
      { label: 'Options', onSelect: () => optionsMenu(app, () => mainMenu(app)) },
      ...lignePleinEcran(app),
      { label: 'Bilan', onSelect: () => recordMenu(app) },
    ],
    footer: 'Flèches ou ZQSD pour choisir · Entrée pour valider · Échap pour revenir · Souris et manette acceptées',
  });
}

// Qui a quelle équipe, écrit jusqu'au coup d'envoi.
const quiJoue = (app, mode) => {
  const s = app.settings.setup, E = [app.equipes[s.team].nom, app.equipes[1 - s.team].nom];
  return mode === 'duel' || (mode === 'shootout' && s.players === 2) ? `Joueur 1 : ${E[0]} · Joueur 2 : ${E[1]}` : `Vous jouez avec : ${E[0]}, contre : ${E[1]}`;
};

export function setupMenu(app, mode) {
  const s = app.settings.setup;
  const items = [];
  const save = () => saveSettings(app.settings);
  if (mode === 'shootout') items.push(choice('Joueurs', s, 'players', [{ value: 1, label: '1 joueur' }, { value: 2, label: '2 joueurs' }], () => { save(); app.menus.root.querySelector('.sub').textContent = quiJoue(app, mode); }));
  items.push(choice(mode === 'duel' ? 'Niveau des coéquipiers' : 'Difficulté', s, 'difficulty', DIFFS, save));
  if (mode !== 'shootout') items.push(choice('Durée du match', s, 'duration', DURATIONS, save));
  items.push(choice('Moment', s, 'night', [{ value: false, label: 'Jour' }, { value: true, label: 'Nuit' }], save));
  items.push(choice('Temps', s, 'weather', [{ value: 'clear', label: 'Clair' }, { value: 'rain', label: 'Pluie' }], save));
  if (mode !== 'shootout') {
    items.push(choice('Hors-jeu', s, 'offside', [{ value: true, label: 'Activé' }, { value: false, label: 'Désactivé' }], save));
    items.push(choice('En cas d\'égalité', s, 'drawRule', [{ value: 'draw', label: 'Match nul' }, { value: 'et', label: 'Prolongation et tirs au but' }], save));
  }
  // Le bouton a la main : un seul appui suffit pour jouer comme la dernière fois.
  const go = mode === 'shootout' ? 'Commencer la séance' : 'Coup d\'envoi', retour = () => equipesMenu(app, mode);
  items.push({
    label: go, primary: true,
    onSelect: () => {
      save();
      const two = mode === 'duel' || mode === 'coop' || (mode === 'shootout' && s.players === 2);
      if (two) controlsMenu(app, mode);
      else app.startMatch(mode, ['all']);
    },
  });
  items.push({ label: 'Retour', onSelect: retour });
  app.menus.show({ title: MODES[mode][2], subtitle: quiJoue(app, mode), items, onBack: retour, className: 'setup', garde: true, focus: go });
}

// « Manette 1 », et son nom quand on le connaît.
export function deviceLabel(src, app = null) {
  if (src === 'kb1') return 'Clavier : ZQSD';
  if (src === 'kb2') return 'Clavier : flèches';
  if (src === 'all') return 'Clavier et manette';
  return app ? app.input.nomPad(+src.slice(3)) : `Manette ${+src.slice(3) + 1}`;
}

function availableDevices(app) {
  const list = ['kb1', 'kb2', ...app.input.connectedPads().map((p) => `pad${p.index}`)];
  return list.map((value) => ({ value, label: deviceLabel(value, app) }));
}

// Une colonne de touches par commande, puis ce qu'elles font en attaque, en défense et avec le gardien.
export const keyTable = (app, sources) => tableau(colonnes(app, sources), app.settings.gardien);

function colonnes(app, sources) {
  const seul = sources.length === 1;
  return sources.map((src, i) => ({
    titre: seul || sources.length > 2 ? 'Touches' : `Joueur ${i + 1}`,
    sous: src === 'tactile' ? 'Écran' : deviceLabel(src === 'all' ? app.input.dernier : src, app),
    L: app.input.libelles(src),
  }));
}

// Les commandes de cet appareil : écran tactile, sinon les deux claviers ; puis les manettes vues.
const commandesVues = (app) => [...(app.isTouch && !app.input.connectedPads().length ? ['tactile'] : ['kb1', 'kb2']), ...app.input.connectedPads().slice(0, 1).map((p) => `pad${p.index}`)];

export function commandsMenu(app, back) {
  app.menus.show({
    title: 'Commandes',
    html: keyTable(app, commandesVues(app)) + conseils(colonnes(app, commandesVues(app))) + '<p class="tips">En mode 1 joueur, les deux jeux de touches et la manette fonctionnent. Pause : Échap, ou le petit bouton de droite de la manette.' + (possible() && !app.isTouch ? ` Plein écran : touche ${TOUCHE.nom}, Échap pour en sortir.` : '') + '</p>',
    items: [{ label: 'Retour', primary: true, onSelect: back }],
    onBack: back,
    className: 'commands', padChange: () => commandsMenu(app, back),
  });
}

export function controlsMenu(app, mode, inMatch = false, back = null, focus = '') {
  const sources = app.pendingSources(inMatch);
  const devices = availableDevices(app);
  const rebuild = (cadre = '') => controlsMenu(app, mode, inMatch, back, cadre);
  const set = (i) => (value) => {
    const o = 1 - i;
    // L'autre joueur garde le périphérique qu'il avait choisi, sauf s'il vient d'être pris.
    if (app.chosen[o] !== value) sources[o] = app.chosen[o];
    else sources[o] = sources[i];
    sources[i] = value;
    app.chosen[i] = value;
    if (!inMatch) app.perdues[i] = null;          // choisi à la main : plus rien à lui rendre ; l'autre attend toujours sa manette
    app.rebuildControls = rebuild;
    rebuild();
  };
  const fini = (pris) => {
    app.pendingSources(inMatch).splice(0, 2, ...pris);
    app.chosen = [...pris];
    if (!inMatch) app.perdues = [null, null];
    app.rebuildControls = rebuild;
    controlsMenu(app, mode, inMatch, back, inMatch ? 'Valider' : 'C\'est parti !');
  };
  const goBack = back ? () => { app.rebuildControls = null; back(); } : () => setupMenu(app, mode);
  const items = [0, 1].map((i) => ({ type: 'choice', label: `Joueur ${i + 1}`, options: devices, value: sources[i], onChange: set(i) }));
  items.push({
    label: inMatch ? 'Valider' : 'C\'est parti !', primary: true,
    onSelect: () => {
      app.rebuildControls = null;
      if (inMatch) { for (const s of [0, 1]) if (sources[s] !== app.input.sources[s]) app.perdues[s] = null; app.input.sources = [...sources]; app.sansFantome(app.input.sources); goBack(); }
      else app.startMatch(mode, [...sources]);
    },
  });
  items.push({ label: 'Retour', onSelect: goBack });
  items.splice(2, 0, { label: 'Appuyer pour rejoindre', hint: 'Chacun prend sa commande', onSelect: () => { if (inMatch) app.rebuildControls = null; rejoindreMenu(app, fini, () => rebuild()); } });
  const keep = app.rebuildControls !== null && app.menus.spec?.className === 'controls';
  if (!keep) app.rendues.clear();
  if (!keep && !inMatch) focus ||= 'C\'est parti !';
  app.rebuildControls = rebuild;
  app.menus.show({
    title: 'Qui joue avec quoi ?',
    subtitle: `${mode === 'coop' ? 'Deux joueurs, une seule équipe' : inMatch ? 'Branchez une manette à tout moment' : quiJoue(app, mode)}${app.input.connectedPads().length ? '' : `. ${PAS_VUE}`}`,
    html: keyTable(app, sources) + (inMatch ? conseils(colonnes(app, sources)) : ''),
    items,
    onBack: goBack,
    className: 'controls', focus,
    // Une manette que personne n'a encore choisie rejoint en appuyant sur un de ses boutons.
    capte: (e) => {
      const src = `pad${e.index}`;
      if (app.rendues.has(src)) {
        if (e.type !== 'appui' || e.utile) app.rendues.delete(src);
        // Second bouton pressé pendant que PS est encore tenu : il n'arrive que comme un ordre.
        if (e.type === 'appui' || /^(ok|back|start)$/.test(e.dir)) { app.audio.uiSelect(); return true; }
      }
      if (e.type !== 'appui' || sources.includes(src)) return false;
      const i = [1, 0].find((s) => sources[s].startsWith('kb'));
      if (i === undefined) return false;
      app.audio.uiSelect(); set(i)(src);
      return true;
    },
  }, keep);
}

export function optionsMenu(app, back, keep = false) {
  const st = app.settings;
  const save = () => saveSettings(st);
  const vol = (label, key) => ({
    type: 'slider', label, value: st.volumes[key],
    onChange: (v) => { st.volumes[key] = v; app.applyVolumes(); save(); },
  });
  const voices = app.speech.synth.voices;
  const synth = st.voiceMode === 'synth';
  // La voix d'un match ne change pas en cours de route : le choix vaut pour le suivant.
  const inMatch = app.state === 'pause';
  const voiceOpts = [{ value: '', label: 'Automatique' }, ...voices.map((v) => ({ value: v.voiceURI, label: v.name.replace(/\s*\(.*français.*\)/i, '') }))];
  const voiceItem = (label, who) => choice(label, st.voices, who, voices.length ? voiceOpts : [{ value: '', label: 'Aucune voix française' }], () => { save(); app.speech.preview(who); });
  const source = choice('Voix des commentaires', st, 'voiceMode', [{ value: 'recorded', label: 'Enregistrées' }, { value: 'synth', label: 'Synthèse du navigateur' }],
    () => { save(); optionsMenu(app, back, true); });
  const listen = [['com', 'commentateur'], ['cons', 'consultant']].flatMap(([who, name]) => [
    ...(synth ? [voiceItem(`Voix du ${name}`, who)] : []),
    { label: `Écouter le ${name}`, onSelect: () => app.speech.preview(who) },
  ]);
  const note = !synth ? 'Voix enregistrées du duo' : voices.length ? `${voices.length} voix françaises détectées` : 'Aucune voix française installée : les sous-titres seront affichés';
  app.menus.show({
    title: 'Options',
    subtitle: inMatch && st.voiceMode !== app.speech.mode ? 'La nouvelle voix des commentaires servira au prochain match' : note,
    items: [
      vol('Volume du stade', 'stadium'), vol('Volume des effets', 'sfx'), vol('Volume des commentaires', 'voice'), vol('Volume de la musique', 'music'),
      source, ...listen,
      choice('Sous-titres', st, 'subtitles', [{ value: true, label: 'Activés' }, { value: false, label: 'Désactivés' }], save),
      choice('Qualité graphique', st, 'quality', [{ value: 'low', label: 'Basse' }, { value: 'medium', label: 'Moyenne' }, { value: 'high', label: 'Haute' }], (v) => { app.renderer.setQuality(v); save(); }),
      ...[0, 1].map((i) => choice(`Aide aux passes, joueur ${i + 1}`, st.passes, i, PASSES.map((value) => ({ value, label: PASSES_NOMS[value] })), () => { app.reglerJoueurs(); save(); })),
      choice('Gardien', st, 'gardien', GARDIENS.map((value) => ({ value, label: { auto: 'Automatique', aide: 'Aidé', manuel: 'Manuel' }[value] })), () => { app.reglerJoueurs(); save(); }),
      choice('Changements', st, 'changements', CHOIX, () => { app.reglerJoueurs(); save(); }),
      choice('Aide aux touches', st, 'aide', AIDES, (v) => { app.hud.mode = v; save(); }),
      { label: 'Manettes', hint: 'Bluetooth, essai, vibrations', onSelect: () => manettesMenu(app, () => optionsMenu(app, back)) },
      { label: 'Retour', primary: true, onSelect: back },
    ],
    onBack: back,
    className: 'options',
  }, keep);
}

export function recordMenu(app) {
  const rec = app.settings.record;
  const rows = Object.keys(MODE_NAMES).map((mode) => DIFFICULTY_NAMES.map((d, i) => {
    const r = rec[`${mode}.${i}`];
    return `<tr><td>${MODE_NAMES[mode]}</td><td>${d}</td><td>${r ? r.v : 0}</td><td>${r ? r.n : 0}</td><td>${r ? r.d : 0}</td></tr>`;
  }).join('')).join('');
  app.menus.show({
    title: 'Bilan',
    html: `<table class="record"><tr><th>Mode</th><th>Difficulté</th><th>Victoires</th><th>Nuls</th><th>Défaites</th></tr>${rows}</table><p class="tips">En face à face, le bilan est celui du joueur 1.</p>`,
    items: [
      { label: 'Retour', primary: true, onSelect: () => mainMenu(app) },
      { label: 'Effacer le bilan', onSelect: () => { app.settings.record = {}; saveSettings(app.settings); recordMenu(app); } },
    ],
    onBack: () => mainMenu(app),
    className: 'record',
  });
}

// Abandonner le match en cours : on demande d'abord, et « Non » est déjà choisi.
function confirmer(app, titre, oui, faire, retour) {
  app.menus.show({
    title: titre,
    subtitle: app.mode === 'shootout' ? 'La séance en cours sera perdue.' : 'Le match en cours sera perdu.',
    items: [{ label: 'Non', primary: true, onSelect: retour }, { label: oui, onSelect: faire }],
    onBack: retour,
    className: 'pause', prudent: true, garde: true, padChange: () => {},
  });
}

export function pauseMenu(app, note = '') {
  if (app.match?.atelier) { pauseAtelier(app, note, { commandes: commandsMenu, options: optionsMenu }); return; }
  const self = () => pauseMenu(app);
  const two = app.match && app.match.seats.length > 1;
  app.menus.show({
    title: 'Pause',
    subtitle: note || `${app.equipes[0].nom} ${app.match.score[0]} - ${app.match.score[1]} ${app.equipes[1].nom}`,
    html: keyTable(app, two ? app.input.sources : [app.input.dernier]),
    items: [
      { label: 'Reprendre', primary: true, onSelect: () => app.resume() },
      ...ligneChangements(app),
      { label: 'Commandes', onSelect: () => (two ? controlsMenu(app, app.mode, true, self) : commandsMenu(app, self)) },
      { label: 'Options', onSelect: () => optionsMenu(app, self) },
      ...lignePleinEcran(app),
      { label: 'Recommencer', onSelect: () => confirmer(app, 'Recommencer le match ?', 'Oui, recommencer', () => app.restart(), self) },
      { label: 'Quitter', onSelect: () => confirmer(app, 'Quitter le match ?', 'Oui, quitter', () => app.quit(), self) },
    ],
    onBack: () => app.resume(),
    className: 'pause', prudent: true, garde: true, padChange: () => {},
  });
}

export function endMenu(app, html) {
  app.menus.show({
    html,
    items: [
      { label: 'Revanche', primary: true, onSelect: () => app.restart() },
      { label: 'Menu principal', onSelect: () => app.quit() },
    ],
    onBack: () => app.quit(),
    className: 'end', prudent: true, garde: true, attente: 600,
  });
}
