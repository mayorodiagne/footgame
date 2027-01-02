// Assemblage du jeu : boucle à pas fixe, rendu interpolé, réalisation, sons et menus.
import { affiche, camps, chargerEquipes, dernierChoix } from './equipes.js';
import { Match } from './sim/match.js';
import { DT, HALF_L, HALF_W, ACT } from './sim/constants.js';
import { choosePassTarget, hauteurTir } from './sim/actions.js';
import { chargePower, viseeAidee } from './sim/control.js';
import { recommencerAtelier } from './sim/entrainement.js';
import { reprendre } from './sauvegarde.js';
import { GameRenderer } from './render/renderer.js';
import { planRalenti } from './render/camera.js';
import { FRAME_SIZE, STRIDE, BALL_AT, F, captureFrame, lerpFrame, ReplayBuffer } from './render/snapshot.js';
import { InputManager } from './input/input.js';
import { AudioEngine } from './audio/audio.js';
import { Voices } from './commentary/voices.js';
import { Commentator } from './commentary/commentator.js';
import { Hud } from './tv/hud.js';
import { Mood } from './tv/mood.js';
import { Menus } from './ui/menus.js';
import { loadSettings, addResult } from './ui/storage.js';
import { mainMenu, pauseMenu, endMenu } from './ui/screens.js';
import { garde, garder, oublier } from './ui/reprise.js';
import { rappelDemandes } from './ui/changements.js';
import { regleeOuConnue } from './ui/ecrans-manettes.js';
import { PleinEcran, TOUCHE, possible } from './ui/plein-ecran.js';
import { NOMS_TACTILES, momentManette, nomsTactiles, situation } from './ui/touches.js';
import { installTestApi } from './testapi.js';
import { Veille } from './veille.js';
import { GENS } from './sim/banc.js';

const INTRO_TIME = 11;
const GARDE = 5;                 // le match en cours est gardé toutes les cinq secondes (ui/reprise.js)
const SKIP_CODES = new Set(['KeyF', 'KeyG', 'KeyH', 'KeyR', 'KeyK', 'KeyL', 'Semicolon', 'KeyO', 'Space', 'Enter', 'NumpadEnter']);
const KICK_EVENTS = { pass: 0.35, lob: 0.6, cross: 0.65, shot: 1, throw: 0.15, headpass: 0.25, header: 0.45, penaltyshot: 0.9, clear: 0.5 };

class App {
  constructor() {
    this.settings = loadSettings();
    this.canvas = document.getElementById('game');
    const { codes, team } = camps(dernierChoix(this.settings.setup));
    this.equipes = affiche(codes); this.settings.setup.team = team;
    // Les voix et le stade demandent leurs fichiers avant les personnages, bien plus lourds : sur un réseau lent, le son est là au coup d'envoi.
    this.speech = new Voices(this.settings, this.equipes);
    this.audio = new AudioEngine(this.settings.volumes, this.equipes);
    this.renderer = new GameRenderer(this.canvas, this.equipes);
    this.renderer.setQuality(this.settings.quality);
    this.veille = new Veille(this);
    this.renderer.players.enJeu = () => this.state === 'replay' || this.match?.phase === 'play';
    this.input = new InputManager();
    this.input.reglages = this.settings.manettes;
    this.input.contexte = (i) => (this.match && this.match.seats[i] ? momentManette(this.match, this.match.seats[i]) : 'attaque');
    this.commentator = new Commentator(this.speech);
    this.hud = new Hud(document.getElementById('hud'), this.equipes);
    this.hud.libelles = (src) => this.input.libelles(src);
    this.hud.touches = (i, tire) => (this.touchRoot.hidden ? this.input.toucheChangement(this.input.sources[i], tire) : 'Appel');
    this.hud.mode = this.settings.aide;
    this.avisEl = document.getElementById('avis');
    this.avisT = 0;
    this.menus = new Menus(document.getElementById('menu'));
    this.pleinEcran = new PleinEcran(this);
    this.mood = new Mood();
    this.chants = [{ force: 0, mesure: 0 }, { force: 0, mesure: 0 }];
    this.replayBuffer = new ReplayBuffer(12);
    this.prev = new Float32Array(FRAME_SIZE);
    this.curr = new Float32Array(FRAME_SIZE);
    this.view = new Float32Array(FRAME_SIZE);
    this.boardInfo = { s0: 0, s1: 0, clock: '', banner: '' };
    this.hudOpts = { replaying: false, hideLabels: false };
    this.viewInfo = { frame: this.view, seats: [], mood: this.mood, replaySide: 1, focusPid: 9, penaltyDir: 1, animDt: undefined, atelier: null };
    this.match = null;
    this.state = 'menu';          // menu, intro, play, pause, replay, end
    this.mode = 'solo';
    this.speed = 1;
    this.manual = false;          // tests : la simulation n'avance que sur demande
    this.seed = 0;
    this.matchesPlayed = 0;
    this.acc = 0;
    this.last = performance.now();
    this.eventSeq = 0;
    this.netSeq = 0;
    this.replay = null;
    this.rebuildControls = null;
    this.sourcesDraft = null;
    this.gardeT = 0;              // temps joué depuis la dernière fois qu'on a gardé le match
    this.garde = false;           // vrai : c'est ce match qui est gardé
    this.perdues = [null, null];      // manette perdue, par joueur : elle lui revient
    this.rendues = new Set();         // manettes qui viennent de revenir sur l'écran des commandes : l'appui qui les réveille ne choisit rien
    this.frameTimes = new Float32Array(600);
    this.frameCount = 0;

    let spoken = null;
    this.commentator.onLine = (who, text) => {
      spoken = { who, text };
      // Sans son pour cette réplique, le sous-titre s'affiche quoi qu'il arrive.
      const show = this.settings.subtitles || !this.speech.audible();
      this.hud.subtitle(who, show ? text : '');
      this.audio.duck(!!text);
    };
    this.commentator.onQuiet = () => { spoken = null; this.hud.subtitle('', ''); this.audio.duck(false); };
    this.speech.clips.onSilent = () => { if (spoken) this.hud.subtitle(spoken.who, spoken.text); };
    this.speech.clips.shownText = () => (this.hud.el.subtitles.hidden ? '' : this.hud.el.subtitles.textContent);

    this.applyVolumes();
    this.bindEvents();
    this.setupTouch();
    this.startDemo();
    mainMenu(this);
    installTestApi(this);
    this.annoncer();
    requestAnimationFrame((t) => this.frame(t));
  }

  applyVolumes() {
    this.audio.applyVolumes();
    this.speech.volume = this.settings.volumes.voice;
  }

  bindEvents() {
    const unlock = () => { this.audio.unlock(); this.speech.unlock(); };
    // Au doigt, seuls la fin du toucher et le relâchement débloquent le son sur mobile.
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(type, unlock);
    window.addEventListener('resize', () => this.renderer.resize());
    // La télé ferme parfois la page sans autre avertissement.
    window.addEventListener('pagehide', () => this.sauverMatch());
    document.addEventListener('freeze', () => this.sauverMatch());
    this.menus.onMove = () => this.audio.uiMove();
    this.menus.onSelectSound = () => this.audio.uiSelect();
    this.input.onKey = (code, e) => this.onKey(code, e);
    this.input.onNav = (dir, index) => { if (this.veille.eveillee) this.onNav(dir, index); };      // image rendue à la télé : aucun appui n'agit sans qu'on le voie
    this.input.onAppui = (index, utile) => this.veille.eveillee && !!this.menus.spec?.capte?.({ type: 'appui', index, utile });      // `utile` : un bouton du jeu, et non PS ou Create
    this.input.onBlur = () => { if (this.state === 'play' || this.state === 'replay' || this.state === 'intro') this.pause(); };
    this.input.onRefaire = () => { if (this.veille.eveillee) this.refaire(); };
    this.input.onPadChange = (connected, index, pad, servait) => this.padChange(connected, index, pad, servait);
    this.canvas.addEventListener('pointerdown', () => this.skip());
    document.getElementById('hud').addEventListener('pointerdown', () => this.skip());
  }

  setupTouch() {
    const root = document.getElementById('touch');
    this.input.buildTouch(root, () => this.pause(), () => this.refaire());
    this.touchRoot = root;
    this.isTouch = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    window.addEventListener('touchstart', () => { this.isTouch = true; this.updateTouch(); }, { passive: true });
  }

  updateTouch() {
    const solo = this.match && this.match.seats.length === 1;
    this.touchRoot.hidden = !(this.isTouch && solo && (this.state === 'play' || this.state === 'replay' || this.state === 'intro'));
    document.body.classList.toggle('touching', !this.touchRoot.hidden);
    document.body.classList.toggle('entrainement', !!this.match?.atelier);
  }

  onKey(code, e) {
    if (code === TOUCHE.code && possible()) { e.preventDefault(); if (!e.repeat) this.pleinEcran.basculer(); return; }
    if (code === 'Escape' && this.pleinEcran.vientDeSortir) { e.preventDefault(); return; }
    if (this.menus.open) { if (this.menus.spec.capte?.({ type: 'touche', code, repete: e.repeat })) { e.preventDefault(); return; } this.menus.key(code, e); return; }
    if (code === 'Escape') { e.preventDefault(); if (!e.repeat) this.pause(); return; }
    if (code === 'Backspace' && this.match?.atelier) { e.preventDefault(); if (!e.repeat) this.refaire(); return; }
    if (!e.repeat && SKIP_CODES.has(code)) this.skip();
  }

  onNav(dir, index) {
    this.audio.unlock();
    if (this.menus.spec?.capte?.({ type: 'nav', dir, index })) return;
    if (this.menus.open) { if (dir === 'start') { if (this.state === 'pause') this.resume(); } else this.menus.nav(dir); return; }
    if (dir === 'start') this.pause();
    else if (dir === 'ok' || dir === 'back') this.skip();
  }

  // Message bref, dans les menus comme en match.
  avis(texte, duree = 3.2) {
    this.avisEl.textContent = texte; this.avisEl.hidden = false; this.avisT = duree;
  }

  // La manette du joueur `s` n'est plus là : il passe au clavier libre, et on retient à qui la rendre.
  auClavier(sources, s, id, index) {
    this.perdues[s] = { id, index };
    sources[s] = sources[1 - s] === 'kb1' ? 'kb2' : 'kb1';
  }

  // Une manette arrive : est-ce celle qu'un joueur a perdue, parfois avec un autre numéro ? Rend son numéro de joueur, ou -1.
  aQui(pad, index, sources) {
    const P = this.perdues, meme = [0, 1].filter((s) => P[s] && (P[s].id === pad.id || (!P[s].id && !sources.includes(`pad${index}`))));
    return meme.find((k) => P[k].index === index) ?? meme[0] ?? -1;
  }

  // Sur l'écran des commandes, une manette rendue à son joueur arrive souvent un bouton enfoncé : ce premier appui ne valide et ne change rien.
  accueillir(src) { if (this.menus.spec?.className === 'controls') this.rendues.add(src); }

  // Une manette qui n'est plus là ne laisse personne sans commande.
  sansFantome(sources) {
    for (const s of [0, 1]) if (/^pad/.test(sources[s]) && !this.input.connectedPads().some((p) => `pad${p.index}` === sources[s])) this.auClavier(sources, s, null, +sources[s].slice(3));
  }

  padChange(connected, index, pad, servait = true) {
    if (!connected) this.rendues.delete(`pad${index}`);
    const enMatch = this.match && !this.demo && this.state !== 'menu', joue = enMatch && this.state !== 'end';
    const nom = this.input.nomPad(index, pad, true), I = this.input, src = `pad${index}`;
    let note = '';
    if (enMatch && this.match.seats.length > 1) {
      if (!connected) {
        const s = I.sources.indexOf(src);
        if (s >= 0) {
          this.auClavier(I.sources, s, pad?.id, index);
          this.rebuildControls = null;          // un choix de commandes en cours ne vaut plus
          note = `${nom} débranchée : le joueur ${s + 1} passe au clavier. Il la retrouvera dès qu'elle revient.`;
          if (joue) { this.pause(note); return; }
        }
        // Choisie sur l'écran « Commandes », pas encore validée : le joueur y reprend son clavier, ou celui qui est libre.
        const D = this.rebuildControls ? this.sourcesDraft : null, d = D ? D.indexOf(src) : -1;
        if (d >= 0) {
          const sien = I.sources[d], autre = D[1 - d];
          D[d] = /^kb/.test(sien) && sien !== autre ? sien : autre === 'kb1' ? 'kb2' : 'kb1';
          this.chosen = [...D];
        }
      } else {
        // La manette perdue revient : elle retrouve son joueur, y compris sur l'écran « Commandes » s'il est ouvert.
        const s = this.aQui(pad, index, I.sources);
        if (s >= 0) {
          I.sources[s] = src; this.perdues[s] = null; this.accueillir(src);
          if (this.sourcesDraft && this.sourcesDraft[1 - s] !== src) { this.sourcesDraft[s] = src; this.chosen = [...this.sourcesDraft]; }
          note = `${nom} : le joueur ${s + 1} la retrouve`;
        }
      }
    } else if (joue) {
      // Seul : une manette posée qui s'endort ne coupe pas la partie de celui qui joue au clavier.
      if (!connected && servait) { this.perdues[0] = { id: pad?.id, index }; this.pause(`${nom} débranchée. Rallumez-la pour continuer, ou jouez au clavier.`); return; }
      if (connected && this.perdues[0]?.id === pad.id) { this.perdues[0] = null; if (this.state === 'pause') note = `${nom} est de retour`; }
    } else if (this.sourcesDraft && this.rebuildControls) {
      // Avant le match : la manette d'un joueur disparaît, il passe au clavier libre et l'autre garde la sienne.
      // Elle lui revient dès qu'elle se rallume, même après le coup d'envoi. Une autre va au premier joueur resté au clavier.
      const D = this.sourcesDraft, s = D.indexOf(src);
      if (!connected && s >= 0) this.auClavier(D, s, pad?.id, index);
      else if (connected && s < 0) {
        const sien = this.aQui(pad, index, D), libre = sien >= 0 ? sien : this.menus.spec?.className === 'controls' ? -1 : D.findIndex((x) => x.startsWith('kb'));
        if (libre >= 0) { D[libre] = src; this.perdues[libre] = null; this.accueillir(src); }
        if (sien >= 0) note = `${nom} : le joueur ${sien + 1} la retrouve`;
      }
      this.chosen = [...D];
    }
    if (connected && note && this.state === 'pause' && this.menus.spec?.className === 'pause') pauseMenu(this, `${note}. ${I.libelles(src).pass} pour reprendre.`);
    const inconnue = connected && !regleeOuConnue(this, pad);
    this.avis(note || (connected ? `${nom} branchée${inconnue ? '. Boutons inconnus : Options, Manettes, Régler les boutons' : ''}` : `${nom} débranchée`), note.length > 60 || inconnue ? 6 : 3.2);
    // Une manette rendue pendant la pause : le cadre va sur « Valider », pour qu'un appui de plus n'échange pas les joueurs.
    if (this.rebuildControls && this.menus.spec?.className === 'controls') this.rebuildControls(this.rendues.has(src) ? 'Valider' : '');
    else this.menus.spec?.padChange?.(connected, index);
  }

  pendingSources(inMatch) {
    if (inMatch) {
      if (!this.sourcesDraft || !this.rebuildControls) { this.sourcesDraft = [...this.input.sources]; this.chosen = [...this.input.sources]; }
      return this.sourcesDraft;
    }
    if (!this.sourcesDraft || !this.rebuildControls) {
      const pads = this.input.connectedPads().map((p) => `pad${p.index}`);
      this.sourcesDraft = pads.length >= 2 ? [pads[0], pads[1]] : pads.length === 1 ? [pads[0], 'kb2'] : ['kb1', 'kb2'];
      this.perdues = [null, null];
      this.chosen = [...this.sourcesDraft];
    }
    return this.sourcesDraft;
  }

  // ------------------------------------------------------------- Les équipes
  // Une autre affiche, sans recharger la page. Rien de la précédente ne reste, ni à l'image ni au son.
  afficher(codes) {
    const deux = affiche(codes);
    if (deux.every((e, i) => e === this.equipes[i])) { this.completer(); return; }
    this.equipes = deux;
    this.commentator.stop();
    for (const partie of [this.speech, this.audio, this.renderer, this.hud]) partie.equiper(deux);
    if (this.demo) this.startDemo();
    this.annoncer();
  }

  // Les mêmes équipes, ou un nouveau match : un fichier manqué la dernière fois est redemandé.
  completer() {
    this.audio.completer();
    if (this.renderer.completer()) this.annoncer();
  }

  // Une affiche est prête, joueurs détaillés et public compris, ou l'on se passe d'eux : tele.js règle alors sa qualité d'image.
  async annoncer() {
    const deux = this.equipes, [personnages] = await Promise.all([this.renderer.players.humainsPrets, this.renderer.publicPret]);
    this.veille.verifier(1500);
    if (this.equipes === deux) window.dispatchEvent(new CustomEvent('footgame:affiche', { detail: { equipes: deux.map((e) => e.code), personnages } }));
  }

  // ------------------------------------------------------------- Cycle d'un match
  newSeed() {
    // Hors simulation : la graine choisie ici suffit ensuite à rejouer le match.
    return this.seed || ((Date.now() ^ (++this.matchesPlayed * 2654435761)) >>> 0);
  }

  load(match) {
    document.body.classList.remove('ended');
    this.match = match;
    this.garde = false; this.gardeT = 0;
    this.replayBuffer.clear(); this.changeA = 0;      // première image après le dernier changement : un ralenti ne remonte pas avant
    this.renderer.players.placer(match);
    this.replay = null;
    this.mood.reset();
    this.hud.reset();
    this.eventSeq = 0;
    this.netSeq = match.ball.netHit.seq;
    this.acc = 0;
    this.lastPhase = '';
    this.goalHandled = false;
    this.posee = match.atelier ? match.atelier.pose : 0;
    this.viewInfo.atelier = match.atelier;
    this.endShown = false;
    this.halfShown = false;
    this.commentator.reset(match);
    this.commentator.started = false;
    this.commentator.afterGoal = false;
    captureFrame(match, this.curr);
    this.prev.set(this.curr);
    this.view.set(this.curr);
    this.viewInfo.replaySide = 1;
  }

  startDemo() {
    this.demo = true;
    const seed = (Date.now() >>> 0) || 1;
    this.load(new Match({ seed, equipes: this.equipes.map((e) => e.code), difficulty: [2, 2], duration: 10, night: true, weather: 'clear' }));
    this.renderer.setWeather('clear', true);
    this.renderer.director.cut('menu');
    // On avance un peu pour que le ballon soit déjà en jeu.
    for (let i = 0; i < 300; i++) this.match.step();
    this.eventSeq = this.match.eventSeq;
    captureFrame(this.match, this.curr);
    this.prev.set(this.curr);
    this.hud.show(false);
  }

  config(mode) {
    const s = this.settings.setup;
    const team = s.team;
    const humans = mode === 'solo' || mode === 'entrainement' ? [{ team }]
      : mode === 'duel' ? [{ team }, { team: 1 - team }]
        : mode === 'coop' ? [{ team }, { team }]
          : s.players === 2 ? [{ team }, { team: 1 - team }] : [{ team }];
    return {
      seed: this.newSeed(), equipes: this.equipes.map((e) => e.code), difficulty: [s.difficulty, s.difficulty], duration: s.duration,
      night: s.night, weather: s.weather, offside: s.offside, drawRule: s.drawRule, changements: this.settings.changements,
      humans, shootoutOnly: mode === 'shootout',
    };
  }

  startMatch(mode, sources, options = {}) {
    if (options.equipes) this.afficher(options.equipes); else this.completer();
    this.mode = mode;
    // Une manette éteinte pendant les menus revient aussi à son joueur en plein match, s'il est resté au clavier.
    this.perdues = this.perdues.map((p, s) => (sources.length > 1 && sources[s].startsWith('kb') ? p : null));
    this.input.clear();
    this.input.sources = sources.length === 1 ? ['all', 'kb2'] : sources.slice();
    if (sources.length > 1) this.sansFantome(this.input.sources);
    this.lastStart = { mode, sources: sources.slice() };
    const cfg = { ...this.config(mode), ...options };
    if (cfg.humans) cfg.humans = cfg.humans.map((h, i) => ({ passes: this.settings.passes[i], gardien: this.settings.gardien, ...h }));
    this.demo = false;
    this.menus.hide();
    this.commentator.stop();
    this.speech.start();
    this.load(options.photo ? reprendre(cfg, options.photo) : new Match(cfg));
    this.renderer.setWeather(cfg.weather, cfg.night);
    this.hud.show(true);
    this.audio.unlock();
    this.audio.suspend(false);
    this.audio.nouveauMatch();
    this.speech.pause(false);
    this.veille.verifier(2000);
    if (options.photo) this.rentrer();
    else if (mode === 'shootout' || options.skipIntro) this.kickOff();
    else this.startIntro();
    this.updateTouch();
  }

  // ------------------------------------------------------------- Match gardé
  /** Garde le match en cours, pour le reprendre au prochain lancement. tele.js l'appelle avant de quitter la page. Rend vrai si le match est gardé. */
  sauverMatch() {
    const m = this.match;
    if (this.demo || !m || m.over || this.state === 'menu' || this.state === 'end' || this.state === 'intro' || (this.state === 'pause' && this.resumeState === 'intro')) return false;
    this.gardeT = 0;
    // Une manette éteinte reste celle de son joueur : c'est elle qu'on garde, pas le clavier qui la remplace.
    const S = this.input.sources, siennes = S.map((s, i) => { const p = this.perdues[i] && `pad${this.perdues[i].index}`; return p && p !== S[1 - i] ? p : s; });
    if (garder(m, this.mode, this.lastStart.sources.length > 1 ? (siennes[0] === siennes[1] ? S : siennes) : ['all'])) this.garde = true;
    return this.garde;
  }

  // Fini, ou quitté de plein gré : il n'y a plus rien à reprendre.
  oublierMatch() { if (this.garde) oublier(); this.garde = false; }

  /** Le match gardé, en pause ; « Reprendre » le relance sur une remise en jeu. */
  reprendreMatch() {
    const g = garde();
    if (!g) { mainMenu(this); return false; }
    const e = g.etat, R = e.reglages, s = this.settings.setup;
    // Ses réglages redeviennent ceux du jeu : « Recommencer » et « Revanche » rejouent la même affiche.
    Object.assign(s, { equipes: [e.equipes[e.humains[0].team], e.equipes[1 - e.humains[0].team]], team: e.humains[0].team, difficulty: R.difficulty[0], duration: R.duration, night: R.night, weather: R.weather, offside: R.offside, drawRule: R.drawRule, players: g.mode === 'shootout' ? e.humains.length : s.players });
    this.startMatch(g.mode, g.sources, { equipes: e.equipes, humans: e.humains, ...R, photo: e });
    return true;
  }

  // Reprise : ni entrée des joueurs, ni coup d'envoi raconté. Le terrain est prêt, on attend « Reprendre ».
  rentrer() {
    const m = this.match;
    this.state = 'play';
    this.garde = true;
    this.eventSeq = m.reprisA;
    this.commentator.started = true;
    this.hud.overlay('');
    this.audio.stopMusic();
    this.renderer.director.cut(m.sp.type === 'penalty' ? 'penalty' : 'broadcast');
    this.pause('Le match vous attend. Il repart sur une remise en jeu.');
  }

  // Terrain d'entraînement : un atelier (sim/entrainement.js), sans entrée des joueurs, sans commentaires, sans bilan.
  startAtelier(cle) { this.atelier = cle; this.startMatch('entrainement', ['all'], { skipIntro: true, atelier: cle, offside: false }); }

  // Remet l'atelier en place, tout de suite.
  refaire() {
    if (this.state !== 'play' || !this.match.atelier) return;
    recommencerAtelier(this.match);
    this.input.clear();
  }

  pauseAtelier() { pauseMenu(this); }

  // Réglages d'un joueur changés dans les Options : ils valent tout de suite, même pendant un match.
  reglerJoueurs() {
    if (this.demo || !this.match) return;
    this.match.config.changements = this.settings.changements;
    this.match.seats.forEach((s, i) => { s.passes = this.settings.passes[i]; s.gardien = this.settings.gardien; if (s.gardien !== 'manuel') s.gants = false; });
  }

  startIntro() {
    this.state = 'intro';
    this.introT = 0;
    this.lineupShown = false;
    this.renderer.director.cut('intro');
    this.audio.anthem();
    this.audio.clapping(0.9);
    this.commentator.intro(INTRO_TIME);
    this.renderer.crowd.showTifo(0, INTRO_TIME);
    this.renderer.crowd.showTifo(1, INTRO_TIME);
    this.mood.cheer(0, 6); this.mood.cheer(1, 6);
    this.hud.banner(`<div><b>${this.equipes.map((e) => e.nom.toUpperCase()).join(' – ')}</b><span>L'entrée des joueurs</span></div>`, 3.5, 'lower', 9);
  }

  // Les joueurs sortent du tunnel et s'alignent face à la tribune principale.
  introFrame(t) {
    const f = this.view;
    f.set(this.curr);
    const walk = Math.min(1, t / 6.5);
    for (let i = 0; i < 23; i++) {
      const k = i * STRIDE;
      const ref = i === 22;
      const team = i < 11 ? 0 : 1;
      const slot = i % 11;
      const delay = ref ? 0 : (slot + 1) * 0.022;
      const w = Math.max(0, Math.min(1, (walk - delay) / (1 - 0.25)));
      const x = ref ? 0 : (team === 0 ? -1 : 1) * (2.2 + slot * 1.25);
      const z0 = -HALF_W - 3.5, z1 = -1;
      const z = z0 + (z1 - z0) * w;
      const moving = w > 0 && w < 1;
      f[k] = moving ? x * (0.15 + 0.85 * Math.min(1, w * 2.2)) : w === 0 ? x * 0.15 : x;
      f[k + 1] = z;
      f[k + 2] = Math.PI / 2;
      f[k + 3] = moving ? (z - z0) * 4.2 : 0;
      f[k + 4] = moving ? 2.2 : 0;
      f[k + 5] = ACT.NONE; f[k + 9] = 0; f[k + 13] = 1; f[k + F.TRAP] = 0; f[k + F.CONTACT] = 0; f[k + F.PREP] = 0; f[k + F.APPEL] = 0;
    }
    f[BALL_AT] = 0; f[BALL_AT + 1] = 0.11; f[BALL_AT + 2] = 1.2;
    f[BALL_AT + 3] = 0; f[BALL_AT + 5] = 0;
  }

  kickOff() {
    this.state = 'play';
    if (!this.match.atelier) this.commentator.kickoff();
    this.hud.overlay('');
    this.audio.stopMusic();
    this.renderer.director.cut('broadcast');
    captureFrame(this.match, this.curr);
    this.prev.set(this.curr);
    this.acc = 0;
    this.input.clear();
    this.updateTouch();
  }

  pause(note = '') {
    // Manette débranchée pendant une pause : le message doit paraître quand même.
    if (this.state === 'pause') { if (note) { this.rebuildControls = null; pauseMenu(this, note); } return; }
    if (this.demo || !this.match || this.state === 'end' || this.state === 'menu') return;
    this.resumeState = this.state;
    this.state = 'pause';
    this.input.clear();
    for (const seat of this.match.seats) { seat.charge = ''; seat.buffer.type = ''; }
    this.sauverMatch();
    this.speech.pause(true);
    this.audio.suspend(true);
    pauseMenu(this, note);
    this.updateTouch();
  }

  resume() {
    if (this.state !== 'pause') return;
    this.menus.hide();
    this.rebuildControls = null;
    this.input.clear();
    this.state = this.resumeState;
    this.audio.suspend(false);
    this.speech.pause(false);
    this.last = performance.now();
    this.updateTouch();
    const attente = this.match.phase === 'change' ? '' : rappelDemandes(this.match);
    if (attente) this.hud.banner(attente, 3, 'lower small', 4);
  }

  restart() {
    const l = this.lastStart;
    if (l.mode === 'entrainement') { this.startAtelier(this.atelier); return; }
    this.oublierMatch();
    this.commentator.stop();
    this.audio.suspend(false);
    this.speech.pause(false);
    // À deux, chacun garde la commande qu'il a en ce moment.
    const perdues = this.perdues;
    this.startMatch(l.mode, l.sources.length > 1 ? this.input.sources : l.sources);
    this.perdues = perdues;
  }

  quit() {
    this.oublierMatch();
    this.commentator.stop();
    this.audio.stopMusic();
    this.audio.suspend(false);
    this.speech.pause(false);
    this.input.clear();
    this.perdues = [null, null];
    this.rebuildControls = null;
    this.state = 'menu';
    this.startDemo();
    mainMenu(this);
    this.updateTouch();
  }

  skip() {
    if (this.menus.open) return;
    if (this.state === 'intro' && this.introT > 0.4) this.kickOff();
    else if (this.state === 'replay' && this.replay.t > 0.35) this.endReplay();
  }

  // ------------------------------------------------------------- Simulation
  simStep(inputs) {
    const m = this.match;
    const states = inputs || this.input.read(m.seats.length);
    m.step(states);
    const swap = this.prev; this.prev = this.curr; this.curr = swap;
    captureFrame(m, this.curr);
    this.replayBuffer.push(m);
    if (m.ball.bounce > 3 && !this.demo) this.audio.bounce(m.ball.bounce);
    if (m.ball.netHit.seq !== this.netSeq) {
      this.netSeq = m.ball.netHit.seq;
      this.renderer.stadium.netImpact(m.ball.netHit);
      if (!this.demo) this.audio.net();
    }
    this.consumeEvents();
    this.afterStep();
  }

  consumeEvents() {
    const m = this.match;
    while (this.eventSeq < m.eventSeq) {
      const e = m.eventAt(this.eventSeq++);
      if (e) this.onMatchEvent(e);
    }
  }

  onMatchEvent(e) {
    const m = this.match, a = this.audio;
    if (e.type === 'goal' || e.type === 'so_goal') { this.mood.goal(e.team); this.goalHandled = false; }
    if (!m.atelier) this.renderer.players.reagir(m, e);
    if (e.type === 'change') { this.renderer.players.placer(m); this.changeA = this.replayBuffer.count; }
    else if (e.type === 'offre') this.renderer.players.annoncer(e.team * GENS + e.value);
    if (this.demo) return;
    if (m.atelier) { this.bruitAtelier(m, e); return; }
    this.hud.onEvent(m, e);
    this.commentator.onEvent(m, e);
    if (KICK_EVENTS[e.type] !== undefined) a.kick(KICK_EVENTS[e.type]);
    this.secousse(m, e);
    switch (e.type) {
      case 'restart': if (e.value === 0) { a.whistle('short'); a.surge(); } break;
      case 'taken': if (e.value !== 1) a.kick(0.4); if (e.value >= 4) a.whistle('short'); break;
      case 'goal':
        a.roar(e.team); a.whistle('long');
        this.renderer.crowd.showTifo(e.team, 9);
        break;
      case 'so_goal': a.roar(e.team); break;
      case 'so_miss': if (e.value) a.roar(1 - e.team); else a.ooh(e.team); break;
      case 'post': a.post(); a.ooh(-1, 1.1); this.renderer.director.shake = 0.3; break;
      case 'miss': a.ooh(e.team, e.value ? 1 : 0.45); break;
      // Capté : un bruit mat, les gants, et la tribune applaudit. Repoussé : la claque sur le ballon, et le « oh » du stade.
      case 'save':
        if (e.value) { a.bounce(6); a.clapping(1, e.team); } else { a.kick(0.5); a.ooh(1 - e.team, 1); a.clapping(0.35, e.team); }
        break;
      case 'claim': a.bounce(5); a.clapping(0.5, e.team); break;
      case 'skill': a.clapping(0.4, e.team); a.ole(e.team, 0.45); break;
      // Une équipe qui mène en fin de match et enchaîne les passes : sa tribune lance un « olé » à chacune.
      case 'received':
        this.suite = this.suite?.team === e.team ? { team: e.team, n: this.suite.n + 1 } : { team: e.team, n: 1 };
        if (this.suite.n >= 6 && m.score[e.team] > m.score[1 - e.team] && m.clock > 60 * 60) a.ole(e.team, 0.6);
        break;
      case 'interception': this.suite = null; break;
      case 'foul': a.whistle('short'); a.boo(1 - e.team, e.value ? 0.9 : 0.55); break;
      case 'offside': a.whistle('short'); break;
      case 'penalty': a.whistle('long'); a.surge(0.7); a.boo(1 - e.team, 0.8); this.mood.cheer(e.team, 2.5); break;
      case 'yellow': case 'red': a.boo(e.team, 0.8); break;
      case 'disallowed': a.whistle('short'); a.boo(e.team, 1); break;
      case 'corner': this.mood.cheer(e.team, 0.6); a.clapping(0.5, e.team); break;
      case 'throwin': case 'goalkick': break;
      case 'halftime': case 'etstart': case 'etbreak': a.whistle('end'); a.clapping(0.8); break;
      case 'fulltime':
        a.whistle('end'); a.clapping(1); a.surge(0.6);
        if (e.team >= 0) this.mood.goal(e.team, 7);
        break;
      default: break;
    }
  }

  // À l'entraînement : le bruit du ballon et des gestes, sans commentaires, sans bandeaux et sans clameur.
  bruitAtelier(m, e) {
    const a = this.audio;
    if (KICK_EVENTS[e.type] !== undefined) a.kick(KICK_EVENTS[e.type]);
    if (e.type === 'post') a.post();
    else if (e.type === 'foul') a.whistle('short');
    else if (e.type === 'save' || e.type === 'claim') { if (m.holder >= 0) a.bounce(6); else a.kick(0.5); }
    this.secousse(m, e);
  }

  // La manette répond aux gestes de son joueur, au poteau et aux buts.
  secousse(m, e) {
    for (let i = 0; i < m.seats.length; i++) {
      const s = m.seats[i], moi = e.player === s.pid;
      const genre = e.type === 'goal' || e.type === 'so_goal' ? 'but' : e.type === 'post' ? 'poteau' : e.type === 'save' && e.team === s.team && (moi || e.player === m.keeperOf(s.team).id) ? 'arret'
        : moi && e.type === 'shot' ? 'frappe' : (e.type === 'tackle' && (moi || e.other === s.pid)) || (moi && e.type === 'dispossess') ? 'tacle' : '';
      if (genre) this.input.vibrer(i, genre);
    }
  }

  afterStep() {
    const m = this.match;
    // L'atelier vient de se remettre en place : un nouveau plan, pas une caméra qui traverse le terrain.
    if (m.atelier && m.atelier.pose !== this.posee) { if (this.posee) this.renderer.fondu(); this.posee = m.atelier.pose; this.renderer.director.cut('broadcast'); }
    if (m.phase !== this.lastPhase) {
      this.onPhase(m.phase, this.lastPhase);
      this.lastPhase = m.phase;
    }
    // Demandé, pas encore fait : le visage de celui qui va entrer se prépare.
    for (const t of [0, 1]) for (const d of m.banc.demandes[t]) this.renderer.players.annoncer(t * GENS + d.entre);
    if (this.demo) {
      if (m.over) this.startDemo();
      return;
    }
    if (!this.goalHandled && ((m.phase === 'goal' && m.phaseT >= 2.4) || (m.phase === 'sowait' && m.phaseT >= 0.9 && m.so.results[m.so.turn][m.so.results[m.so.turn].length - 1] === 1))) {
      this.goalHandled = true;
      this.startReplay(m.phase === 'sowait' ? m.phaseT + 2 : m.phaseT, m.phase === 'sowait');
    }
  }

  onPhase(phase, before) {
    const m = this.match;
    const cam = this.renderer.director;
    if (before === 'change') { this.renderer.players.placer(m); this.changeA = this.replayBuffer.count; }
    if (this.demo) return;
    if (phase === 'halftime') {
      this.hud.clearBanner();
      const title = m.period === 1 ? 'Mi-temps' : m.period === 2 ? 'Fin du temps réglementaire' : 'Mi-temps de la prolongation';
      this.hud.overlay(`${this.hud.statsHtml(m, title)}<p class="skip">Passe ou tir pour continuer</p>`);
    } else if (before === 'halftime') {
      this.hud.overlay('');
      cam.cut('broadcast');
    }
    if (phase === 'setpiece') { this.renderer.fondu(); if (m.sp.type === 'kickoff') this.hud.finBut(); }
    if (phase === 'change') { this.renderer.fondu(); cam.cut('change'); this.hud.finBut(); }
    if (phase === 'goal') cam.cut('celebrate');
    else if (phase === 'setpiece') cam.cut(m.sp.type === 'penalty' ? 'penalty' : 'broadcast');
    else if (phase === 'dead' && cam.mode === 'penalty') cam.cut('broadcast');
    else if (phase === 'play' && before === 'sowait') cam.cut('penalty');
    if (phase === 'over') { this.overT = 0; this.oublierMatch(); }
  }

  // ------------------------------------------------------------- Ralenti
  startReplay(sinceGoal, short) {
    const rb = this.replayBuffer;
    const goalAt = rb.count - 1 - Math.round(sinceGoal * 60);
    const passes = short
      ? [{ mode: 'replayGoal', from: goalAt - 110, to: goalAt + 30, speed: 0.5 }]
      : [
        { mode: 'replaySide', from: goalAt - 270, to: goalAt + 20, speed: 0.75 },
        { mode: 'replayGoal', from: goalAt - 110, to: goalAt + 45, speed: 0.45 },
      ];
    const lo = rb.count - rb.size + 2;
    // On ne remonte pas au-delà de la dernière remise en jeu : les joueurs y ont changé de place.
    const im = new Float32Array(FRAME_SIZE);
    let debut = Math.max(lo, 0, this.changeA), avant = null;
    for (let i = Math.max(debut, passes[0].from); i < goalAt; i++) {
      rb.read(i, im);
      const ici = [im[BALL_AT], im[BALL_AT + 2]];
      if (avant && Math.hypot(ici[0] - avant[0], ici[1] - avant[1]) > 1.5) debut = i;
      avant = ici;
    }
    const m = this.match, buteur = (short || m.goalScorer < 0 ? m.sp.taker : m.goalScorer) * STRIDE;
    for (const p of passes) {
      p.from = Math.min(Math.max(p.from, debut), goalAt - 20); p.to = Math.max(p.to, p.from + 30);
      const n = p.to - p.from + 1, ballon = new Float32Array(n * 3), lui = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        rb.read(p.from + i, im);
        ballon.set([im[BALL_AT], im[BALL_AT + 1], im[BALL_AT + 2]], i * 3); lui.set([im[buteur], im[buteur + 1]], i * 2);
      }
      p.plan = planRalenti(p.mode, Math.sign(m.goalX) || 1, this.renderer.director.camera.aspect, ballon, lui);
    }
    this.renderer.fondu();
    this.replay = { passes, i: 0, pos: passes[0].from, t: 0, side: Math.sign(this.match.goalX) || 1 };
    this.state = 'replay';
    this.viewInfo.replaySide = this.replay.side;
    this.renderer.director.cut(passes[0].mode);
    this.hud.el.replay.hidden = false;
    this.hud.el.banner.classList.add('dim');
    this.updateTouch();
  }

  updateReplay(dt) {
    const r = this.replay;
    let p = r.passes[r.i];
    r.t += dt;
    r.pos += dt * 60 * p.speed;
    if (r.pos >= p.to) {
      r.i++;
      if (r.i >= r.passes.length) { this.replayBuffer.read(p.to, this.view); this.endReplay(); return; }
      this.renderer.fondu();
      p = r.passes[r.i];
      r.pos = p.from;
      this.renderer.director.cut(p.mode);
    }
    this.replayBuffer.read(r.pos, this.view);
    this.viewInfo.animDt = dt * p.speed;
    this.viewInfo.plan = p.plan; this.viewInfo.planAt = r.pos - p.from;
  }

  endReplay() {
    this.renderer.fondu();
    this.state = 'play';
    this.replay = null;
    this.viewInfo.animDt = undefined;
    this.hud.el.replay.hidden = true;
    this.hud.el.banner.classList.remove('dim');
    this.renderer.director.cut(this.match.phase === 'sowait' ? 'penalty' : 'broadcast');
    this.input.clear();
    this.acc = 0;
    this.updateTouch();
  }

  showEnd() {
    const m = this.match;
    this.endShown = true;
    this.state = 'end';
    document.body.classList.add('ended');
    this.hud.clearBanner();
    const seat = m.seats[0];
    if (seat) {
      const result = m.winner < 0 ? 'n' : m.winner === seat.team ? 'v' : 'd';
      addResult(this.settings, this.mode, m.config.difficulty[0], result);
    }
    const title = m.winner < 0 ? 'Match nul' : `Victoire ${m.equipes[m.winner].mots.de_e}`;
    this.hud.overlay('');
    this.input.clear();
    endMenu(this, this.hud.statsHtml(m, m.period === 5 && this.mode === 'shootout' ? `Tirs au but : ${title.toLowerCase()}` : title) + this.hud.motmHtml(m));
    this.updateTouch();
  }

  // ------------------------------------------------------------- Boucle d'affichage
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const raw = (now - this.last) / 1000;
    this.last = now;
    if (!this.veille.image(now)) return;
    if (raw > 0 && raw < 1) { this.frameTimes[this.frameCount % this.frameTimes.length] = raw * 1000; this.frameCount++; }
    const dt = Math.min(0.1, Math.max(0, raw));
    this.input.poll();
    this.menus.spec?.tick?.(dt);
    if (this.avisT > 0 && (this.avisT -= dt) <= 0) this.avisEl.hidden = true;
    this.tick(dt);
    this.veille.controler(now);
  }

  tick(dt) {
    const m = this.match;
    const view = this.viewInfo;
    const paused = this.state === 'pause';

    if (this.state === 'play' || this.state === 'menu' || this.state === 'end') {
      if (!this.manual) {
        this.acc += dt * (this.demo ? 0.9 : this.speed);
        let n = 0;
        const max = Math.max(6, Math.ceil(this.speed * 6));
        while (this.acc >= DT && n < max && (this.state === 'play' || this.state === 'menu' || this.state === 'end')) {
          this.acc -= DT;
          this.simStep(this.demo ? [] : this.state === 'end' ? [] : null);
          n++;
        }
        if (n >= max) this.acc = 0;
      } else this.acc = DT;
      if (this.state !== 'replay') lerpFrame(this.prev, 0, this.curr, 0, Math.min(1, this.acc / DT), this.view);
    } else if (this.state === 'intro') {
      this.introT += dt;
      this.introFrame(this.introT);
      if (this.introT > 4.2 && !this.lineupShown) { this.lineupShown = true; this.hud.lineups(this.match); }
      if (this.introT > INTRO_TIME) this.kickOff();
    }
    if (this.state === 'replay') this.updateReplay(dt);
    if (!this.manual && (this.state === 'play' || this.state === 'replay') && (this.gardeT += dt) > GARDE) this.sauverMatch();

    const match = this.match;
    if (!paused) {
      this.mood.update(dt, match);
      if (!this.demo && !match.atelier) this.commentator.update(dt, this.state === 'play' ? match : null);
    }
    this.audio.update(this.mood, !this.demo && !paused);
    this.renderer.crowd.chants = this.audio.rythme(this.chants);

    // Fin du match : on laisse célébrer avant l'écran de statistiques.
    if (!this.demo && match.over && this.state === 'play') {
      this.overT = (this.overT || 0) + dt;
      if (this.overT > 3.5) this.showEnd();
    }

    this.updateView();
    const animDt = paused ? 0 : dt;
    if (view.animDt !== undefined && paused) view.animDt = 0;
    const board = this.boardInfo;
    board.s0 = match.score[0]; board.s1 = match.score[1];
    board.clock = match.period === 5 ? `TAB ${match.so.score[0]}-${match.so.score[1]}` : `${String(Math.floor(match.clock / 60)).padStart(2, '0')}'`;
    board.banner = match.atelier ? 'ENTRAÎNEMENT' : this.state === 'replay' ? 'RALENTI' : match.phase === 'goal' ? 'BUT !' : '';
    this.renderer.stadium.updateScreen(board);
    this.renderer.render(animDt, this.view, view);
    if (!this.demo) {
      const opts = this.hudOpts;
      opts.replaying = this.state === 'replay';
      opts.hideLabels = this.state === 'intro' || match.phase === 'halftime';
      this.hud.update(animDt, match, this.renderer, this.view, opts);
      this.hud.updateAtelier(animDt, match, this.input.sources, !this.touchRoot.hidden);
      this.hud.updateHint(match, this.input.sources, this.state === 'play', !this.touchRoot.hidden);
      this.hud.updateAide(animDt, match, this.input.sources, this.state === 'play', !this.touchRoot.hidden);
      if (!this.touchRoot.hidden) this.input.nommerTactile(this.touchRoot, nomsTactiles(match.banc.offre[match.seats[0].team] ? 'arret' : situation(match, match.seats[0]), match.seats[0].gardien) || this.input.nomsTactiles || NOMS_TACTILES.attaque);
    }
  }

  // Caméra, repères au sol et visée.
  updateView() {
    const m = this.match;
    const view = this.viewInfo;
    view.seats.length = 0;
    for (let i = 0; i < m.seats.length; i++) view.seats.push(m.seats[i].pid);
    view.focusPid = m.goalScorer >= 0 ? m.goalScorer : 9;
    view.penaltyDir = m.dir(m.sp.team);

    const markers = this.renderer.markers;
    markers.hide();
    if (this.demo || this.state !== 'play' || m.over || m.phase === 'halftime' || m.phase === 'goal') return;
    for (let i = 0; i < m.seats.length; i++) {
      const seat = m.seats[i];
      const p = m.players[seat.pid];
      if (p.sentOff) continue;
      const x = this.view[seat.pid * STRIDE], z = this.view[seat.pid * STRIDE + 1];
      let hx = null, hz = null, ax = null, az = null;
      // Pendant l'appui, le receveur est celui que donnerait la force du moment ; sinon, celui d'un appui bref.
      let sur = false;
      if (seat.cible >= 0) { sur = true; hx = this.view[seat.cible * STRIDE]; hz = this.view[seat.cible * STRIDE + 1]; }
      else if (m.phase === 'play' && m.owner === p.id && !seat.charge) {
        let dx = seat.prev.x, dz = seat.prev.z;
        if (Math.hypot(dx, dz) < 0.12) { dx = Math.cos(p.facing); dz = Math.sin(p.facing); }
        const l = Math.hypot(dx, dz) || 1;
        const t = seat.passes === 'manuelle' ? -1 : viseeAidee(m, seat, p, choosePassTarget(m, p, dx / l, dz / l, 0.12, p.sprint), dx / l, dz / l);
        if (t >= 0) { hx = this.view[t * STRIDE]; hz = this.view[t * STRIDE + 1]; }
      }
      if (m.phase === 'setpiece' && m.sp.taker === seat.pid) {
        if (m.sp.type === 'penalty') {
          const d = m.dir(m.sp.team);
          const t = markers.targets[i];
          t.visible = true;
          t.position.set(d * HALF_L, m.sp.aimH > 0.3 ? 1.85 : m.sp.aimH < -0.3 ? 0.3 : 0.8, m.sp.aimZ * 3.15);
        } else { ax = m.sp.aimX; az = m.sp.aimZ; }
      }
      // Au penalty, la flèche au-dessus du tireur masquerait le but : seul le cercle au sol reste.
      const spotTaker = m.phase === 'setpiece' && m.sp.type === 'penalty' && m.sp.taker === seat.pid;
      // Tir en préparation : le point visé dans le but, à la hauteur que donne la force.
      if (seat.vise && seat.vise.but) {
        const t = markers.targets[i];
        t.visible = true;
        t.position.set(m.dir(p.team) * HALF_L, Math.min(2.1, hauteurTir(chargePower(seat))), seat.vise.z);
      } else if (seat.vise) {
        const l = Math.hypot(seat.prev.x, seat.prev.z);
        if (l > 0.12) { ax = seat.prev.x / l; az = seat.prev.z / l; } else { ax = Math.cos(p.facing); az = Math.sin(p.facing); }
      }
      markers.place(i, x, z, hx, hz, ax, az, !spotTaker, sur);
      // Partenaire à qui l'on a donné un ordre, gardien qu'on fait sortir.
      if (m.phase !== 'play') continue;
      const ami = seat.appel.pid;
      if (ami >= 0 && m.players[ami].ai.ordre) {
        const q = m.players[ami], v = Math.hypot(q.vx, q.vz) > 1.5;
        markers.ordre(i, false, this.view[ami * STRIDE], this.view[ami * STRIDE + 1], seat.appel.pilote ? seat.appel.x : v ? q.vx : 0, seat.appel.pilote ? seat.appel.z : v ? q.vz : 0);
      }
      const k = m.keeperOf(seat.team);
      if (k.gk.sort > 0 && seat.pid !== k.id && seat.geste > 0) markers.ordre(i, true, this.view[k.id * STRIDE], this.view[k.id * STRIDE + 1], k.vx, k.vz);
    }
  }
}

// Les équipes d'abord ; un échec s'affiche comme toute erreur de démarrage (index.html).
chargerEquipes().then(() => { new App(); }).catch((e) => setTimeout(() => { throw e; }));
