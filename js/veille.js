// Veille : rend la mémoire de la carte graphique dès qu'on quitte le jeu, et remet l'image en place au retour.
//
// Une télé ne reprend pas toujours cette mémoire d'elle-même : au deuxième lancement il n'en restait plus, et l'écran était
// noir jusqu'à ce qu'on l'éteigne. Parfois, à l'inverse, elle la reprend sans prévenir : le jeu continuait sur un fond noir.
//
//   éveil → dort (on a quitté : plus rien sur la carte graphique) → revient (l'image se reconstruit) → éveil
//   éveil → revient, quand c'est le navigateur qui a repris l'image. Quitter pendant un retour ramène à « dort ».
//   Sans retour de l'image : recharge (page neuve, deux fois au plus), puis panne (on le dit).
const ATTENTE = 300000;         // ordinateur, téléphone : page cachée depuis cinq minutes
const ATTENTE_TELE = 1200;      // télé qui s'est déjà dite cachée à tort : on regarde d'abord si des images s'affichent encore
const CONTINU = 1000;           // des images sans interruption pendant ce temps : on n'a pas quitté le jeu (ms). Si elles cessent ensuite, `guetter` le voit
const RETOUR = 5000, SECOURS = 9000;       // temps passé à l'écran sans image rendue : on redemande, puis on recharge (ms)
const ESSAIS = 'footgame.secours', FAUSSE = 'footgame.veille';
// tele.js masque `document.hidden` : la vraie réponse se lit à la source.
const lireCachee = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden')?.get;
const cachee = () => (lireCachee ? lireCachee.call(document) : document.hidden);
const lire = (s, k) => { try { return s().getItem(k); } catch { return null; } };
const ecrire = (s, k, v) => { try { s().setItem(k, v); return true; } catch { return false; } };      // faux : stockage refusé
const session = () => sessionStorage, local = () => localStorage;

export class Veille {
  constructor(app) {
    this.app = app; this.etat = 'eveil'; this.vues = 0; this.derniere = performance.now(); this.perdu = false;
    this.precedente = 0;          // image précédente, et début de la suite d'images sans interruption
    this.debut = 0; this.partie = false;      // vrai : les images se sont arrêtées, on avait donc bien quitté
    this.attend = 0;              // temps passé à l'écran à attendre l'image (ms)
    this.controle = 0;            // instant du prochain contrôle de l'image, 0 : aucun
    this.noires = 0;              // reconstructions de suite restées noires
    this.journal = [];            // ce qui est arrivé, pour les tests et pour tele.js
    this.tele = document.documentElement.classList.contains('tele');
    const toile = app.canvas;
    this.tenir();
    toile.addEventListener('webglcontextlost', () => { this.perdu = true; if (this.etat === 'eveil') this.reprise(); else if (this.etat === 'revient') this.demander(); });
    toile.addEventListener('webglcontextrestored', () => { this.perdu = false; this.rendue(); });
    // Avant tele.js, qui retient ces annonces : `window` les voit passer en premier.
    window.addEventListener('visibilitychange', () => { if (cachee()) this.cacher(); else this.reveiller('visible'); }, true);
    window.addEventListener('pagehide', () => this.dormir('quitté'));
    window.addEventListener('pageshow', (e) => { if (e.persisted) this.reveiller('retour'); });
    document.addEventListener('freeze', () => this.dormir('gelé'));
    document.addEventListener('resume', () => this.reveiller('dégelé'));
    // Derrière le voile, aucune touche n'agit sur un menu qu'on ne voit pas (manettes : `eveillee`, dans main.js).
    window.addEventListener('keydown', (e) => {
      if (this.eveillee || e.ctrlKey || e.metaKey || e.altKey) return;
      e.stopImmediatePropagation(); if (/^(Enter|Space|Arrow|Tab)/.test(e.code) || e.keyCode === 13) e.preventDefault();
      if (this.etat === 'panne' && (e.keyCode === 13 || e.code === 'Enter' || e.code === 'KeyK' || e.code === 'Space')) this.recharger();
    }, true);
  }

  // La commande qui rend et reprend l'image ne s'obtient que tant que l'image est là.
  tenir() { const gl = this.app.renderer.renderer.getContext(); if (!gl.isContextLost()) this.image3d = gl.getExtension('WEBGL_lose_context'); }

  get eveillee() { return this.etat === 'eveil'; }

  noter(quoi) { this.journal.push([Math.round(performance.now()), quoi]); if (this.journal.length > 40) this.journal.shift(); }

  // Tout de suite sur une télé : elle peut figer la page dans la seconde qui suit.
  cacher() {
    if (this.tele && lire(local, FAUSSE) !== 'fausse') this.dormir('caché'); else this.guetter();
  }

  // Page dite cachée, mais on n'en est pas sûr : tant qu'elle le dit, on regarde si des images s'affichent encore.
  guetter() {
    clearTimeout(this.minuteur);
    this.minuteur = setTimeout(() => {
      if (!cachee() || (this.etat !== 'eveil' && this.etat !== 'revient')) return;
      if (performance.now() - this.derniere < 1000) { this.guetter(); return; }
      if (this.tele) ecrire(local, FAUSSE, '');       // elle disait vrai : la prochaine fois, on la croit tout de suite
      this.dormir('caché');
    }, this.tele ? ATTENTE_TELE : ATTENTE);
  }

  // Plus rien sur la carte graphique, plus un son. Le match, lui, attend en pause.
  dormir(raison) {
    const revenait = this.etat === 'revient';
    if (this.etat !== 'eveil' && !revenait) return;
    clearTimeout(this.minuteur);
    const { app } = this;
    this.noter(`dort : ${raison}`);
    this.etat = 'dort'; this.vues = 0; this.precedente = this.debut = performance.now(); this.partie = false; this.annoncee = raison === 'caché'; this.fausse = false;
    const jouait = !revenait && app.state !== 'pause';
    app.input.clear(); app.pause(); this.jouait = jouait && app.state === 'pause';
    app.audio.suspend(true); app.speech.pause(true); app.speech.clips.alleger();
    this.afficher('On reprend…');
    window.dispatchEvent(new CustomEvent('footgame:veille'));
    if (!revenait && !this.perdu) this.image3d?.loseContext();       // en plein retour, l'image est déjà perdue, ou `rendue` la rendra
  }

  reveiller(raison) {
    if (!cachee() || this.etat === 'dort') clearTimeout(this.minuteur);
    if (this.etat !== 'dort') return;
    this.noter(`revient : ${raison}`);
    this.attendre();
    if (this.perdu) this.demander();       // sinon, dès que la perte est annoncée
    else if (!this.app.renderer.renderer.getContext().isContextLost()) this.rendue();      // rien n'avait pu être rendu
  }

  attendre() { this.etat = 'revient'; this.attend = 0; this.precedente = performance.now(); this.redemande = false; }

  // L'image ne peut être rendue qu'une fois sortie de l'annonce de sa perte.
  demander() { setTimeout(() => { if (this.etat === 'revient' && this.perdu) this.image3d?.restoreContext(); }, 0); }

  // Le navigateur a repris l'image sans qu'on ait rien demandé : il la rend d'ordinaire de lui-même.
  reprise() {
    this.noter('image perdue');
    if (cachee() && performance.now() - this.derniere > 1000) { this.dormir('image perdue'); return; }      // personne ne regarde : on attend le retour
    this.app.pause(); this.jouait = this.fausse = false;
    this.attendre();
    this.afficher('L\'image revient…');
  }

  // Une image vide est là : on y remet tout ce qui avait été peint une fois pour toutes.
  rendue() {
    const { app } = this;
    this.tenir();
    if (this.etat === 'dort') { this.image3d?.loseContext(); return; }       // on est reparti entre-temps : la mémoire n'est pas pour nous
    if (this.etat !== 'revient') return;
    this.noter('image rendue');
    app.renderer.reconstruire();
    window.dispatchEvent(new CustomEvent('footgame:image'));       // tele.js repeint ce qu'il avait peint
    this.etat = 'eveil';
    app.input.clear();
    app.last = performance.now();
    // On n'avait pas quitté le jeu : le match repart tout seul.
    if (this.fausse && this.jouait) app.resume();
    this.fausse = false;
    if (app.state !== 'pause') { app.audio.suspend(false); app.speech.pause(false); }
    this.cacherVoile = 2;                                          // le voile tombe quand le jeu s'est redessiné
    this.verifier(1000);
    if (cachee()) this.guetter();
  }

  // Au début de chaque image. Faux : il n'y a rien à dessiner pour l'instant.
  image(t) {
    this.derniere = t;
    if (this.etat === 'eveil') {
      if (this.cacherVoile > 0 && --this.cacherVoile === 0) this.voile.hidden = true;
      return true;
    }
    const ecart = t - this.precedente;
    this.precedente = t;
    if (this.etat === 'dort') {
      // Une page vraiment cachée ne reçoit plus d'images. Si elles reprennent, on est revenu ; si elles n'ont jamais cessé, la télé s'est trompée.
      // Rendre l'image peut faire hésiter une télé lente : un trou de moins de deux secondes ne prouve pas qu'on ait quitté le jeu.
      if (ecart > 400) { this.vues = 0; this.debut = t; if (ecart > 2000) this.partie = true; }
      if (++this.vues < 12 || ((!this.partie || cachee()) && t - this.debut < CONTINU)) return false;
      if (this.annoncee && !this.partie && cachee()) { this.noter('fausse alerte'); ecrire(local, FAUSSE, 'fausse'); this.fausse = true; }
      this.reveiller('des images arrivent');
    } else if (this.etat === 'revient' || this.etat === 'recharge') {
      // Seul compte le temps passé à l'écran : une absence ne fait pas croire que l'image ne revient pas.
      this.attend += Math.min(250, Math.max(0, ecart));
      if (this.attend > SECOURS) { if (this.etat === 'recharge') this.panne(); else this.secours(); }
      else if (this.etat === 'revient' && this.attend > RETOUR && !this.redemande) { this.redemande = true; this.noter('redemandée'); this.demander(); }
    } else if (this.app.input.connectedPads().some((p) => p.buttons[0]?.pressed)) this.recharger();
    return false;
  }

  // Le contrôle : l'image dessinée est-elle toute noire ? Peu de fois, car il fait attendre la carte graphique.
  verifier(dans) { this.controle = performance.now() + dans; }
  controler(t) {
    if (!this.controle || t < this.controle) return;
    this.controle = 0;
    if (this.app.renderer.renderer.getContext().isContextLost()) { this.verifier(1000); return; }      // image reprise, pas noire : `reprise` s'en charge
    if (!this.app.renderer.noire()) { this.noires = 0; ecrire(session, ESSAIS, '0'); return; }
    this.noter('image noire');
    if (++this.noires > 1) { this.secours(); return; }
    // Une carte graphique à court de mémoire dessine du noir sans rien dire : on rend tout, et on recommence.
    this.dormir('image noire'); this.reveiller('image noire');
  }

  // L'image ne revient pas : une page neuve, deux fois au plus ; ensuite on le dit, au lieu d'un écran noir.
  // Sans mémoire d'une page à l'autre, on le dit tout de suite : elle se rechargerait sans fin.
  secours() {
    const n = +(lire(session, ESSAIS) || 0);
    this.noter(`secours ${n + 1}`);
    if (n >= 2 || !ecrire(session, ESSAIS, String(n + 1))) { this.panne(); return; }
    this.attendre(); this.etat = 'recharge';                       // la page ne part pas tout de suite : on ne compte qu'une fois
    this.app.pause(); this.afficher('L\'image revient…');
    window.dispatchEvent(new CustomEvent('footgame:secours'));     // tele.js peut démarrer plus léger
    this.recharger();
  }

  panne() {
    if (this.etat !== 'recharge') ecrire(session, ESSAIS, '0');       // une page neuve est peut-être déjà en route : elle doit savoir la combientième elle est
    this.etat = 'panne'; this.app.pause();
    // Rien n'est gardé pour rien : ni mémoire, ni son.
    this.app.audio.suspend(true); this.app.speech.pause(true);
    if (!this.perdu) this.image3d?.loseContext();
    this.afficher('L\'image n\'est pas revenue. Appuyez sur OK pour relancer le jeu.', true);
  }

  recharger() { location.reload(); }

  afficher(texte, arret = false) {
    if (!this.voile) { this.voile = document.createElement('div'); this.voile.id = 'veille'; this.voile.setAttribute('role', 'status'); document.body.append(this.voile); this.voile.addEventListener('pointerup', () => { if (this.etat === 'panne') this.recharger(); }); }
    this.voile.textContent = texte; this.voile.classList.toggle('arret', arret); this.voile.hidden = false; this.cacherVoile = 0;
  }
}
