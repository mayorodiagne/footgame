// Vrai plein écran : la page entière, sans barre d'adresse ni onglets. Celui du Mac ou de Windows laisse la barre du navigateur.
//
// C'est le navigateur qui décide. Il n'accepte qu'après un clic ou une touche, parfois pas après un bouton de manette ; et Échap en fait
// sortir sans rien demander au jeu. Quelle que soit la façon d'en sortir, un match en cours se met en pause.
const D = globalThis.document, page = D?.documentElement;      // absents des séries sans affichage, qui lisent les menus
const SORTIE = 500;             // l'appui sur Échap qui fait sortir arrive parfois aussi au jeu, juste après : il ne ferme pas la pause (ms)
export const TOUCHE = { code: 'Digit1', nom: '1' };      // loin des touches des deux joueurs : elle ne part pas toute seule en jouant

const actif = () => !!(D?.fullscreenElement || D?.webkitFullscreenElement);
const demander = () => page.requestFullscreen || page.webkitRequestFullscreen;
const quitter = () => D.exitFullscreen || D.webkitExitFullscreen;
// À la télé, le jeu est déjà seul à l'écran : rien de changé.
const tele = () => page.classList.contains('tele') || new URLSearchParams(location.search).get('tv') === '1';
export const possible = () => !!D && !!((D.fullscreenEnabled || D.webkitFullscreenEnabled) && demander() && quitter()) && !tele();
const libelle = () => (actif() ? 'Quitter le plein écran' : 'Plein écran');

/** La ligne à mettre dans un menu : aucune si le navigateur ne sait pas faire. */
export const lignePleinEcran = (app) => (possible() ? [{ id: 'Plein écran', label: libelle(), hint: app.isTouch ? '' : `Touche ${TOUCHE.nom}`, pleinEcran: true, onSelect: () => app.pleinEcran.basculer() }] : []);

export class PleinEcran {
  constructor(app) {
    this.app = app; this.etat = actif(); this.sortie = -1e9;
    for (const n of ['fullscreenchange', 'webkitfullscreenchange']) D.addEventListener(n, () => this.change());
    for (const n of ['fullscreenerror', 'webkitfullscreenerror']) D.addEventListener(n, () => this.refuse());
  }

  basculer() {
    if (!possible()) return;
    const sortir = actif(), refus = () => { if (!sortir) this.refuse(); };
    // Les vieux Safari ne rendent pas de promesse : c'est `fullscreenerror` qui dit le refus.
    try { (sortir ? quitter().call(D) : demander().call(page, { navigationUI: 'hide' }))?.catch?.(refus); } catch { refus(); }
  }

  refuse() { this.app.avis(`Le navigateur attend un clic ou la touche ${TOUCHE.nom} du clavier pour passer en plein écran.`, 5); }

  change() {
    if (actif() === this.etat) return;
    const { app } = this; this.etat = actif();
    app.renderer.resize();
    if (!this.etat) { this.sortie = performance.now(); app.pause(); }
    for (const r of app.menus.rows) if (r.item.pleinEcran) { r.item.label = libelle(); app.menus.render(r); }
  }

  /** Vrai juste après une sortie. */
  get vientDeSortir() { return performance.now() - this.sortie < SORTIE; }
}
